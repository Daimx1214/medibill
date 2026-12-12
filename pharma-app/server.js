const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const db = require('./database');

const app = express();
const PORT = process.env.PORT || 3000;
// Bind to this machine only by default. Set HOST=0.0.0.0 to allow other PCs on the network.
const HOST = process.env.HOST || '127.0.0.1';

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ---------------- HELPERS ----------------
const run = (sql, params = []) => new Promise((resolve, reject) => {
  db.run(sql, params, function (err) {
    if (err) reject(err); else resolve({ lastID: this.lastID, changes: this.changes });
  });
});
const get = (sql, params = []) => new Promise((resolve, reject) => {
  db.get(sql, params, (err, row) => (err ? reject(err) : resolve(row)));
});
const all = (sql, params = []) => new Promise((resolve, reject) => {
  db.all(sql, params, (err, rows) => (err ? reject(err) : resolve(rows)));
});

function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

// Wrap async route handlers so every error returns a JSON response
const h = (fn) => (req, res) => {
  fn(req, res).catch((err) => {
    if (!err.status) console.error(err);
    res.status(err.status || 500).json({ error: err.message });
  });
};

const num = (v, def = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : def;
};

// Local (Pakistan) date and time, not UTC
function localDate(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function localTime(d = new Date()) {
  return d.toTimeString().slice(0, 8);
}

// All writes go through one queue so transactions never overlap on the single SQLite connection
let writeQueue = Promise.resolve();
function queued(work) {
  const p = writeQueue.then(work);
  writeQueue = p.catch(() => {});
  return p;
}
function withTransaction(work) {
  return queued(async () => {
    await run('BEGIN TRANSACTION');
    try {
      const result = await work();
      await run('COMMIT');
      return result;
    } catch (err) {
      try { await run('ROLLBACK'); } catch (_) { /* ignore */ }
      throw err;
    }
  });
}

// Password hashing (scrypt). Old plain-text passwords are upgraded on next successful login.
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}
function verifyPassword(password, stored) {
  if (typeof stored !== 'string') return false;
  if (stored.startsWith('scrypt$')) {
    const [, salt, hash] = stored.split('$');
    const calc = crypto.scryptSync(String(password), salt, 64);
    const buf = Buffer.from(hash, 'hex');
    return buf.length === calc.length && crypto.timingSafeEqual(buf, calc);
  }
  return stored === String(password);
}

// ---------------- USER AUTHENTICATION & PASSWORD MANAGEMENT ----------------
app.post('/api/login', h(async (req, res) => {
  const { username, password } = req.body || {};
  if (!username) throw httpError(400, 'Username is required');
  const uname = String(username).toUpperCase();

  const user = await get('SELECT * FROM users WHERE UPPER(username) = ?', [uname]);
  if (user) {
    if (!verifyPassword(password, user.password)) throw httpError(401, 'Incorrect Password!');
    if (!user.password.startsWith('scrypt$')) {
      await queued(() => run('UPDATE users SET password = ? WHERE id = ?', [hashPassword(password), user.id]));
    }
    return res.json({ success: true, username: user.username.toUpperCase(), role: user.role, message: 'Login successful' });
  }

  // First run only: user row missing, allow default password and create the row
  if ((uname === 'ADMIN' || uname === 'OPERATOR') && password === '123') {
    const role = uname === 'ADMIN' ? 'Administrator' : 'Operator';
    await queued(() => run('INSERT OR IGNORE INTO users (username, password, role) VALUES (?, ?, ?)', [uname, hashPassword('123'), role]));
    return res.json({ success: true, username: uname, role, message: 'Login successful' });
  }

  throw httpError(401, 'Invalid Username or Password!');
}));

app.post('/api/change-password', h(async (req, res) => {
  const { username, old_password, new_password } = req.body || {};
  if (!username || !old_password || !new_password) {
    throw httpError(400, 'All fields (Username, Old Password, New Password) are required');
  }
  if (String(new_password).length < 3) throw httpError(400, 'New password must be at least 3 characters');
  const uname = String(username).toUpperCase();

  const user = await get('SELECT * FROM users WHERE UPPER(username) = ?', [uname]);
  if (!user) {
    if ((uname === 'ADMIN' || uname === 'OPERATOR') && old_password === '123') {
      const role = uname === 'ADMIN' ? 'Administrator' : 'Operator';
      await queued(() => run('INSERT INTO users (username, password, role) VALUES (?, ?, ?)', [uname, hashPassword(new_password), role]));
      return res.json({ success: true, message: `Password changed successfully for ${uname}` });
    }
    throw httpError(401, 'User not found or Old Password incorrect');
  }
  if (!verifyPassword(old_password, user.password)) throw httpError(401, 'Old Password is incorrect');

  await queued(() => run('UPDATE users SET password = ? WHERE id = ?', [hashPassword(new_password), user.id]));
  res.json({ success: true, message: `Password for ${uname} updated successfully` });
}));

// ---------------- COMPANY ENDPOINTS ----------------
app.get('/api/companies', h(async (req, res) => {
  res.json(await all('SELECT * FROM companies ORDER BY name ASC'));
}));

app.post('/api/companies', h(async (req, res) => {
  const { code, name, address, phone } = req.body || {};
  if (!name) throw httpError(400, 'Company Name is required');
  const r = await queued(() => run('INSERT INTO companies (code, name, address, phone) VALUES (?, ?, ?, ?)',
    [code || `CMP-${Date.now()}`, name, address || '', phone || '']));
  res.json({ id: r.lastID, message: 'Company created successfully' });
}));

// ---------------- PRODUCT ENDPOINTS ----------------
app.get('/api/products', h(async (req, res) => {
  const rows = await all(`
    SELECT p.*,
      (SELECT GROUP_CONCAT(batch_no || ' (Exp: ' || expiry_date || ', Qty: ' || stock_qty || ')', '; ')
         FROM batches WHERE product_id = p.id AND stock_qty > 0) AS batches_info
    FROM products p ORDER BY code ASC`);
  res.json(rows);
}));

app.post('/api/products', h(async (req, res) => {
  const b = req.body || {};
  if (!b.name) throw httpError(400, 'Product Name is required');
  const prodCode = b.code || `P-${Date.now()}`;
  const stock = Math.max(0, Math.floor(num(b.stock_qty)));
  const tp = num(b.purchase_rate);
  const rp = num(b.retail_price);

  const result = await withTransaction(async () => {
    const r = await run(`INSERT INTO products (code, name, company_id, company_name, unit, pack_size, purchase_rate, retail_price, stock_qty, min_stock, rack_no)
                         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [prodCode, b.name, b.company_id || null, b.company_name || '', b.unit || 'Box', b.pack_size || '1x10', tp, rp, stock, Math.floor(num(b.min_stock, 10)), b.rack_no || '']);
    if (stock > 0) {
      await run('INSERT INTO batches (product_id, batch_no, expiry_date, stock_qty, purchase_rate, retail_price) VALUES (?, ?, ?, ?, ?, ?)',
        [r.lastID, b.batch_no || 'OPENING', b.expiry_date || '', stock, tp, rp]);
    }
    return r.lastID;
  });
  res.json({ id: result, code: prodCode, message: 'Product added successfully' });
}));

app.put('/api/products/:id', h(async (req, res) => {
  const b = req.body || {};
  if (!b.name) throw httpError(400, 'Product Name is required');
  const r = await queued(() => run(`UPDATE products SET name=?, company_name=?, unit=?, pack_size=?, purchase_rate=?, retail_price=?, min_stock=?, rack_no=? WHERE id=?`,
    [b.name, b.company_name || '', b.unit || 'Box', b.pack_size || '', num(b.purchase_rate), num(b.retail_price), Math.floor(num(b.min_stock, 10)), b.rack_no || '', req.params.id]));
  if (!r.changes) throw httpError(404, 'Product not found');
  res.json({ message: 'Product updated successfully' });
}));

// ---------------- CUSTOMER ENDPOINTS ----------------
app.get('/api/customers', h(async (req, res) => {
  res.json(await all('SELECT * FROM customers ORDER BY name ASC'));
}));

app.post('/api/customers', h(async (req, res) => {
  const { code, name, area, phone, city, credit_limit, balance } = req.body || {};
  if (!name) throw httpError(400, 'Customer Name is required');
  const custCode = code || `CUST-${Date.now()}`;
  const opening = num(balance);
  const r = await queued(() => run('INSERT INTO customers (code, name, area, phone, city, credit_limit, balance, opening_balance) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [custCode, name, area || '', phone || '', city || '', num(credit_limit), opening, opening]));
  res.json({ id: r.lastID, code: custCode, message: 'Customer created successfully' });
}));

app.get('/api/customers/:id/previous-prices', h(async (req, res) => {
  const custId = req.params.id;
  const rows = await all(`
    SELECT sd.product_id, sd.rate, s.date, s.invoice_no
    FROM sale_details sd
    JOIN sales s ON s.id = sd.sale_id
    WHERE s.customer_id = ?
    ORDER BY s.date DESC, s.id DESC
  `, [custId]);

  const history = {};
  for (const r of rows) {
    if (!history[r.product_id]) {
      history[r.product_id] = {
        rate: r.rate,
        date: r.date,
        invoice_no: r.invoice_no
      };
    }
  }
  res.json(history);
}));

// ---------------- SUPPLIER ENDPOINTS ----------------
app.get('/api/suppliers', h(async (req, res) => {
  res.json(await all('SELECT * FROM suppliers ORDER BY name ASC'));
}));

app.post('/api/suppliers', h(async (req, res) => {
  const { code, name, phone, address, balance } = req.body || {};
  if (!name) throw httpError(400, 'Supplier Name is required');
  const suppCode = code || `SUPP-${Date.now()}`;
  const opening = num(balance);
  const r = await queued(() => run('INSERT INTO suppliers (code, name, phone, address, balance, opening_balance) VALUES (?, ?, ?, ?, ?, ?)',
    [suppCode, name, phone || '', address || '', opening, opening]));
  res.json({ id: r.lastID, code: suppCode, message: 'Supplier created successfully' });
}));

// ---------------- SALESMEN ENDPOINTS ----------------
app.get('/api/salesmen', h(async (req, res) => {
  res.json(await all('SELECT * FROM salesmen ORDER BY name ASC'));
}));

// ---------------- POS & SALES INVOICE ENDPOINTS ----------------
app.get('/api/sales', h(async (req, res) => {
  if (req.query.date) {
    return res.json(await all('SELECT * FROM sales WHERE date = ? ORDER BY id DESC', [req.query.date]));
  }
  res.json(await all('SELECT * FROM sales ORDER BY id DESC LIMIT 200'));
}));

app.get('/api/sales/:id', h(async (req, res) => {
  const sale = await get('SELECT * FROM sales WHERE id = ?', [req.params.id]);
  if (!sale) throw httpError(404, 'Sale Invoice not found');
  const items = await all('SELECT * FROM sale_details WHERE sale_id = ?', [req.params.id]);
  res.json({ ...sale, items });
}));

app.post('/api/sales', h(async (req, res) => {
  const b = req.body || {};
  const items = Array.isArray(b.items) ? b.items : [];
  if (items.length === 0) throw httpError(400, 'Invoice must contain at least one item');
  for (const it of items) {
    if (!it.product_id || !(num(it.qty) > 0)) throw httpError(400, 'Each item needs a product and a quantity above 0');
  }

  const result = await withTransaction(async () => {
    // Stock check (same product may appear on several lines)
    const need = {};
    items.forEach((it) => { need[it.product_id] = (need[it.product_id] || 0) + Math.floor(num(it.qty)); });
    for (const pid of Object.keys(need)) {
      const p = await get('SELECT name, stock_qty FROM products WHERE id = ?', [pid]);
      if (!p) throw httpError(400, `Product ID ${pid} not found`);
      if (p.stock_qty < need[pid]) {
        throw httpError(400, `Insufficient stock for ${p.name}. Available: ${p.stock_qty}, Required: ${need[pid]}`);
      }
    }

    // Totals are recalculated on the server, never trusted from the browser
    let gross = 0;
    let net = 0;
    const lines = items.map((it) => {
      const qty = Math.floor(num(it.qty));
      const rate = Math.max(0, num(it.rate));
      const disc = Math.min(Math.max(num(it.discount_per), 0), 100);
      const g = qty * rate;
      const n = g * (1 - disc / 100);
      gross += g;
      net += n;
      return { product_id: it.product_id, product_name: it.product_name || '', batch_no: it.batch_no || '', qty, rate, disc, net_total: n };
    });
    const discount = gross - net;
    const paidRaw = b.paid_amount;
    const paid = (paidRaw === undefined || paidRaw === null || paidRaw === '') ? net : Math.min(Math.max(0, num(paidRaw)), net);
    const due = Math.max(0, net - paid);
    if (due > 0.0001 && !b.customer_id) {
      throw httpError(400, 'Unpaid / credit balance needs a registered customer. Select a customer or receive full payment.');
    }

    const invoice_no = `INV-${Date.now()}`;
    const r = await run(`INSERT INTO sales (invoice_no, date, time, customer_id, customer_name, salesman_id, salesman_name, type, gross_amount, discount_amount, tax_amount, net_amount, paid_amount, due_amount, payment_mode)
                         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [invoice_no, localDate(), localTime(), b.customer_id || null, b.customer_name || 'Cash Customer', b.salesman_id || null, b.salesman_name || '',
        b.type || 'Counter', gross, discount, 0, net, paid, due, b.payment_mode || 'Cash']);

    for (const l of lines) {
      // Deduct from batches, earliest expiry first
      let remaining = l.qty;
      let firstBatch = null;
      const batches = await all(`SELECT id, batch_no, stock_qty FROM batches WHERE product_id = ? AND stock_qty > 0
                                 ORDER BY CASE WHEN expiry_date IS NULL OR expiry_date = '' THEN 1 ELSE 0 END, expiry_date ASC, id ASC`, [l.product_id]);
      for (const bt of batches) {
        if (remaining <= 0) break;
        const take = Math.min(bt.stock_qty, remaining);
        await run('UPDATE batches SET stock_qty = stock_qty - ? WHERE id = ?', [take, bt.id]);
        remaining -= take;
        if (!firstBatch) firstBatch = bt.batch_no;
      }
      await run(`INSERT INTO sale_details (sale_id, product_id, product_name, batch_no, qty, bonus, rate, discount_per, tax_per, net_total)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [r.lastID, l.product_id, l.product_name, l.batch_no || firstBatch || '', l.qty, 0, l.rate, l.disc, 0, l.net_total]);
      await run('UPDATE products SET stock_qty = stock_qty - ? WHERE id = ?', [l.qty, l.product_id]);
    }

    if (due > 0.0001) {
      await run('UPDATE customers SET balance = balance + ? WHERE id = ?', [due, b.customer_id]);
    }
    return { id: r.lastID, invoice_no, gross, discount, net, paid, due };
  });

  res.json({ ...result, message: 'Sale invoice saved successfully' });
}));

// ---------------- PURCHASES ENDPOINTS ----------------
app.get('/api/purchases', h(async (req, res) => {
  res.json(await all('SELECT * FROM purchases ORDER BY id DESC LIMIT 200'));
}));

app.post('/api/purchases', h(async (req, res) => {
  const b = req.body || {};
  const items = Array.isArray(b.items) ? b.items : [];
  if (items.length === 0) throw httpError(400, 'Purchase entry must contain items');
  for (const it of items) {
    if (!it.product_id || !(num(it.qty) > 0)) throw httpError(400, 'Each item needs a product and a quantity above 0');
  }

  const result = await withTransaction(async () => {
    let net = 0;
    const lines = items.map((it) => {
      const qty = Math.floor(num(it.qty));
      const bonus = Math.max(0, Math.floor(num(it.bonus)));
      const rate = Math.max(0, num(it.rate));
      const total = qty * rate;
      net += total;
      return { ...it, qty, bonus, rate, net_total: total };
    });
    const paidRaw = b.paid_amount;
    const paid = (paidRaw === undefined || paidRaw === null || paidRaw === '') ? net : Math.min(Math.max(0, num(paidRaw)), net);
    const due = Math.max(0, net - paid);
    if (due > 0.0001 && !b.supplier_id) {
      throw httpError(400, 'Unpaid purchase balance needs a supplier. Select a supplier or enter full payment.');
    }

    const purchase_no = `PUR-${Date.now()}`;
    const r = await run(`INSERT INTO purchases (purchase_no, date, supplier_id, supplier_name, invoice_no, gross_amount, discount_amount, tax_amount, net_amount, paid_amount)
                         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [purchase_no, localDate(), b.supplier_id || null, b.supplier_name || '', b.invoice_no || '', net, 0, 0, net, paid]);

    for (const l of lines) {
      const product = await get('SELECT id, retail_price FROM products WHERE id = ?', [l.product_id]);
      if (!product) throw httpError(400, `Product ID ${l.product_id} not found`);
      await run(`INSERT INTO purchase_details (purchase_id, product_id, product_name, batch_no, expiry_date, qty, bonus, rate, net_total)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [r.lastID, l.product_id, l.product_name || '', l.batch_no || '', l.expiry_date || '', l.qty, l.bonus, l.rate, l.net_total]);
      await run('INSERT INTO batches (product_id, batch_no, expiry_date, stock_qty, purchase_rate, retail_price) VALUES (?, ?, ?, ?, ?, ?)',
        [l.product_id, l.batch_no || purchase_no, l.expiry_date || '', l.qty + l.bonus, l.rate, product.retail_price]);
      await run('UPDATE products SET stock_qty = stock_qty + ?, purchase_rate = CASE WHEN ? > 0 THEN ? ELSE purchase_rate END WHERE id = ?',
        [l.qty + l.bonus, l.rate, l.rate, l.product_id]);
    }

    if (due > 0.0001) {
      await run('UPDATE suppliers SET balance = balance + ? WHERE id = ?', [due, b.supplier_id]);
    }
    return { id: r.lastID, purchase_no, net, paid, due };
  });

  res.json({ ...result, message: 'Purchase saved successfully' });
}));

// ---------------- CASH VOUCHERS ----------------
app.get('/api/vouchers', h(async (req, res) => {
  res.json(await all('SELECT * FROM vouchers ORDER BY id DESC LIMIT 200'));
}));

app.post('/api/vouchers', h(async (req, res) => {
  const b = req.body || {};
  const amount = num(b.amount);
  if (!['Receipt', 'Payment'].includes(b.type)) throw httpError(400, 'Voucher type must be Receipt or Payment');
  if (!b.party_id) throw httpError(400, b.type === 'Receipt' ? 'Select a customer' : 'Select a supplier');
  if (!(amount > 0)) throw httpError(400, 'Amount must be greater than 0');

  const partyType = b.type === 'Receipt' ? 'Customer' : 'Supplier';
  const table = b.type === 'Receipt' ? 'customers' : 'suppliers';

  const result = await withTransaction(async () => {
    const party = await get(`SELECT id, name FROM ${table} WHERE id = ?`, [b.party_id]);
    if (!party) throw httpError(404, `${partyType} not found`);
    const voucher_no = `${b.type === 'Receipt' ? 'CRV' : 'CPV'}-${Date.now()}`;
    await run('INSERT INTO vouchers (voucher_no, date, type, party_type, party_id, party_name, amount, narration) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [voucher_no, localDate(), b.type, partyType, party.id, party.name, amount, b.narration || '']);
    await run(`UPDATE ${table} SET balance = balance - ? WHERE id = ?`, [amount, party.id]);
    return { voucher_no };
  });
  res.json({ ...result, message: 'Voucher posted successfully' });
}));

// ---------------- LEDGERS & ACCOUNTS ----------------
app.get('/api/ledger/customer/:id', h(async (req, res) => {
  const id = req.params.id;
  const cust = await get('SELECT opening_balance FROM customers WHERE id = ?', [id]);
  if (!cust) throw httpError(404, 'Customer not found');
  const rows = await all(`
    SELECT 'Sale Invoice' AS type, invoice_no AS ref_no, date, created_at AS ts, net_amount AS debit, paid_amount AS credit
      FROM sales WHERE customer_id = ?
    UNION ALL
    SELECT 'Cash Receipt' AS type, voucher_no AS ref_no, date, created_at AS ts, 0 AS debit, amount AS credit
      FROM vouchers WHERE party_type = 'Customer' AND party_id = ?
    ORDER BY date ASC, ts ASC`, [id, id]);
  let running = num(cust.opening_balance);
  const out = [{ type: 'Opening Balance', ref_no: '-', date: '', debit: 0, credit: 0, balance: running }];
  rows.forEach((r) => { running += num(r.debit) - num(r.credit); out.push({ ...r, balance: running }); });
  res.json(out);
}));

app.get('/api/ledger/supplier/:id', h(async (req, res) => {
  const id = req.params.id;
  const supp = await get('SELECT opening_balance FROM suppliers WHERE id = ?', [id]);
  if (!supp) throw httpError(404, 'Supplier not found');
  // Column order is identical in both SELECTs (UNION matches columns by position)
  const rows = await all(`
    SELECT 'Purchase Bill' AS type, purchase_no AS ref_no, date, created_at AS ts, paid_amount AS debit, net_amount AS credit
      FROM purchases WHERE supplier_id = ?
    UNION ALL
    SELECT 'Cash Payment' AS type, voucher_no AS ref_no, date, created_at AS ts, amount AS debit, 0 AS credit
      FROM vouchers WHERE party_type = 'Supplier' AND party_id = ?
    ORDER BY date ASC, ts ASC`, [id, id]);
  let running = num(supp.opening_balance);
  const out = [{ type: 'Opening Balance', ref_no: '-', date: '', debit: 0, credit: 0, balance: running }];
  rows.forEach((r) => { running += num(r.credit) - num(r.debit); out.push({ ...r, balance: running }); });
  res.json(out);
}));

// ---------------- LIVE REPORTS ----------------
app.get('/api/reports/expiry', h(async (req, res) => {
  res.json(await all(`SELECT b.id, b.batch_no, b.expiry_date, b.stock_qty, p.name AS product_name, p.code
                      FROM batches b JOIN products p ON p.id = b.product_id
                      WHERE b.stock_qty > 0
                      ORDER BY CASE WHEN b.expiry_date IS NULL OR b.expiry_date = '' THEN 1 ELSE 0 END, b.expiry_date ASC`));
}));

app.get('/api/reports/top-products', h(async (req, res) => {
  res.json(await all(`SELECT sd.product_id, sd.product_name, p.company_name, SUM(sd.qty) AS qty_sold, SUM(sd.net_total) AS total_value
                      FROM sale_details sd LEFT JOIN products p ON p.id = sd.product_id
                      GROUP BY sd.product_id ORDER BY qty_sold DESC LIMIT 10`));
}));

app.get('/api/reports/top-customers', h(async (req, res) => {
  res.json(await all(`SELECT customer_name, COUNT(*) AS invoices, SUM(net_amount) AS total_value
                      FROM sales GROUP BY COALESCE(customer_id, customer_name) ORDER BY total_value DESC LIMIT 10`));
}));

app.get('/api/reports/salesmen', h(async (req, res) => {
  res.json(await all(`SELECT sm.id, sm.code, sm.name, sm.commission_rate, COUNT(s.id) AS invoices, COALESCE(SUM(s.net_amount), 0) AS total_sales
                      FROM salesmen sm LEFT JOIN sales s ON s.salesman_id = sm.id
                      GROUP BY sm.id ORDER BY total_sales DESC`));
}));

app.get('/api/reports/profit-loss', h(async (req, res) => {
  const s = await get('SELECT COALESCE(SUM(gross_amount),0) AS gross, COALESCE(SUM(discount_amount),0) AS discount, COALESCE(SUM(net_amount),0) AS net FROM sales');
  // Cost of goods sold uses the cost rate of the batch sold when available, else product cost rate
  const c = await get(`SELECT COALESCE(SUM(sd.qty * COALESCE(
                          (SELECT b.purchase_rate FROM batches b WHERE b.product_id = sd.product_id AND b.batch_no = sd.batch_no ORDER BY b.id LIMIT 1),
                          p.purchase_rate, 0)), 0) AS cogs
                       FROM sale_details sd LEFT JOIN products p ON p.id = sd.product_id`);
  res.json({ gross: s.gross, discount: s.discount, net: s.net, cogs: c.cogs, gross_profit: s.net - c.cogs });
}));

app.get('/api/reports/stock-register', h(async (req, res) => {
  res.json(await all(`
    SELECT pu.date AS date, pu.created_at AS ts, d.product_id, d.product_name, 'Purchase ' || pu.purchase_no AS type, d.qty + d.bonus AS in_qty, 0 AS out_qty
      FROM purchase_details d JOIN purchases pu ON pu.id = d.purchase_id
    UNION ALL
    SELECT s.date AS date, s.created_at AS ts, d.product_id, d.product_name, 'Sale ' || s.invoice_no AS type, 0 AS in_qty, d.qty AS out_qty
      FROM sale_details d JOIN sales s ON s.id = d.sale_id
    ORDER BY date DESC, ts DESC LIMIT 500`));
}));

// ---------------- MAINTENANCE ----------------
app.post('/api/backup', h(async (req, res) => {
  const dir = path.join(__dirname, '../DATA/backups');
  fs.mkdirSync(dir, { recursive: true });
  const stamp = `${localDate().replace(/-/g, '')}_${localTime().replace(/:/g, '')}`;
  const file = path.join(dir, `pharma_${stamp}.db`);
  // VACUUM INTO makes a consistent copy even while the app is running
  await queued(() => run(`VACUUM INTO '${file.replace(/'/g, "''")}'`));
  res.json({ success: true, file, message: 'Backup created successfully' });
}));

app.post('/api/maintenance/recalculate-balances', h(async (req, res) => {
  await withTransaction(async () => {
    await run(`UPDATE customers SET balance = COALESCE(opening_balance, 0)
                 + COALESCE((SELECT SUM(due_amount) FROM sales WHERE customer_id = customers.id), 0)
                 - COALESCE((SELECT SUM(amount) FROM vouchers WHERE party_type = 'Customer' AND party_id = customers.id), 0)`);
    await run(`UPDATE suppliers SET balance = COALESCE(opening_balance, 0)
                 + COALESCE((SELECT SUM(net_amount - paid_amount) FROM purchases WHERE supplier_id = suppliers.id), 0)
                 - COALESCE((SELECT SUM(amount) FROM vouchers WHERE party_type = 'Supplier' AND party_id = suppliers.id), 0)`);
  });
  res.json({ success: true, message: 'Customer and supplier balances recalculated from transactions' });
}));

// ---------------- PRIVACY & T&C ----------------
app.get('/api/legal/privacy', (req, res) => {
  res.json({
    title: 'Privacy Policy',
    content: 'MUSHTAQ MEDICINE COMPANY data is stored locally in DATA/pharma.db on this computer. No data is sent to any external server.'
  });
});

app.get('/api/legal/terms', (req, res) => {
  res.json({
    title: 'Terms & Conditions',
    content: 'This software is intended for pharmaceutical distribution, counter billing, batch records and inventory control.'
  });
});

// Unknown API routes return JSON 404 instead of HTML
app.use('/api', (req, res) => res.status(404).json({ error: 'API endpoint not found' }));

app.listen(PORT, HOST, () => {
  console.log('====================================================');
  console.log(` MUSHTAQ MEDICINE COMPANY Server Running on Port ${PORT}`);
  console.log(` URL: http://localhost:${PORT}`);
  console.log('====================================================');
});
