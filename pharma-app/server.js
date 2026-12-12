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

// Human serial numbers (INV-0001, PUR-0001, CRV-0001...) based on the table's
// highest id. Must be called inside a transaction so two saves never collide.
async function nextSerial(table, prefix) {
  const row = await get(`SELECT COALESCE(MAX(id), 0) AS max_id FROM ${table}`);
  return `${prefix}-${String(row.max_id + 1).padStart(4, '0')}`;
}

// Turn a SQLite UNIQUE-constraint failure into a clear message for the user
function friendlyDbError(err, what) {
  if (err && /UNIQUE constraint failed/.test(err.message || '')) {
    return httpError(400, `${what} already exists. Please use a different code.`);
  }
  return err;
}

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
  try {
    const r = await queued(() => run('INSERT INTO companies (code, name, address, phone) VALUES (?, ?, ?, ?)',
      [code || `CMP-${Date.now()}`, name, address || '', phone || '']));
    res.json({ id: r.lastID, message: 'Company created successfully' });
  } catch (err) { throw friendlyDbError(err, 'This company code'); }
}));

app.put('/api/companies/:id', h(async (req, res) => {
  const { name, address, phone } = req.body || {};
  if (!name) throw httpError(400, 'Company Name is required');
  const r = await queued(() => run('UPDATE companies SET name=?, address=?, phone=? WHERE id=?',
    [name, address || '', phone || '', req.params.id]));
  if (!r.changes) throw httpError(404, 'Company not found');
  res.json({ message: 'Company updated successfully' });
}));

app.delete('/api/companies/:id', h(async (req, res) => {
  await withTransaction(async () => {
    const cmp = await get('SELECT name FROM companies WHERE id = ?', [req.params.id]);
    if (!cmp) throw httpError(404, 'Company not found');
    const used = await get('SELECT COUNT(*) AS n FROM products WHERE company_id = ? OR company_name = ?', [req.params.id, cmp.name]);
    if (used.n > 0) throw httpError(400, `Cannot delete "${cmp.name}": ${used.n} product(s) use this company. Change those products first.`);
    await run('DELETE FROM companies WHERE id = ?', [req.params.id]);
  });
  res.json({ message: 'Company deleted successfully' });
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

  let result;
  try {
    result = await withTransaction(async () => {
      const r = await run(`INSERT INTO products (code, name, company_id, company_name, unit, pack_size, purchase_rate, retail_price, stock_qty, min_stock, rack_no)
                           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [prodCode, b.name, b.company_id || null, b.company_name || '', b.unit || 'Box', b.pack_size || '1x10', tp, rp, stock, Math.floor(num(b.min_stock, 10)), b.rack_no || '']);
      if (stock > 0) {
        await run('INSERT INTO batches (product_id, batch_no, expiry_date, stock_qty, purchase_rate, retail_price) VALUES (?, ?, ?, ?, ?, ?)',
          [r.lastID, b.batch_no || 'OPENING', b.expiry_date || '', stock, tp, rp]);
      }
      return r.lastID;
    });
  } catch (err) { throw friendlyDbError(err, `Product code "${prodCode}"`); }
  res.json({ id: result, code: prodCode, message: 'Product added successfully' });
}));

app.put('/api/products/:id', h(async (req, res) => {
  const b = req.body || {};
  if (!b.name) throw httpError(400, 'Product Name is required');
  const existing = await get('SELECT code FROM products WHERE id = ?', [req.params.id]);
  if (!existing) throw httpError(404, 'Product not found');
  const code = (b.code && String(b.code).trim()) || existing.code;
  try {
    await queued(() => run(`UPDATE products SET code=?, name=?, company_name=?, unit=?, pack_size=?, purchase_rate=?, retail_price=?, min_stock=?, rack_no=? WHERE id=?`,
      [code, b.name, b.company_name || '', b.unit || 'Box', b.pack_size || '', num(b.purchase_rate), num(b.retail_price), Math.floor(num(b.min_stock, 10)), b.rack_no || '', req.params.id]));
  } catch (err) { throw friendlyDbError(err, `Product code "${code}"`); }
  res.json({ message: 'Product updated successfully' });
}));

app.delete('/api/products/:id', h(async (req, res) => {
  await withTransaction(async () => {
    const prod = await get('SELECT name FROM products WHERE id = ?', [req.params.id]);
    if (!prod) throw httpError(404, 'Product not found');
    const sold = await get('SELECT COUNT(*) AS n FROM sale_details WHERE product_id = ?', [req.params.id]);
    const bought = await get('SELECT COUNT(*) AS n FROM purchase_details WHERE product_id = ?', [req.params.id]);
    const returned = await get('SELECT COUNT(*) AS n FROM sale_return_details WHERE product_id = ?', [req.params.id]);
    const pret = await get('SELECT COUNT(*) AS n FROM purchase_return_details WHERE product_id = ?', [req.params.id]);
    if (sold.n + bought.n + returned.n + pret.n > 0) {
      throw httpError(400, `Cannot delete "${prod.name}": it has sale/purchase history (${sold.n} sale, ${bought.n} purchase, ${returned.n + pret.n} return lines). History must stay for ledgers and reports.`);
    }
    await run('DELETE FROM batches WHERE product_id = ?', [req.params.id]);
    await run('DELETE FROM products WHERE id = ?', [req.params.id]);
  });
  res.json({ message: 'Product deleted successfully' });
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
  try {
    const r = await queued(() => run('INSERT INTO customers (code, name, area, phone, city, credit_limit, balance, opening_balance) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [custCode, name, area || '', phone || '', city || '', num(credit_limit), opening, opening]));
    res.json({ id: r.lastID, code: custCode, message: 'Customer created successfully' });
  } catch (err) { throw friendlyDbError(err, `Customer code "${custCode}"`); }
}));

app.put('/api/customers/:id', h(async (req, res) => {
  const { name, area, phone, city, credit_limit, opening_balance } = req.body || {};
  if (!name) throw httpError(400, 'Customer Name is required');
  await withTransaction(async () => {
    const cust = await get('SELECT opening_balance FROM customers WHERE id = ?', [req.params.id]);
    if (!cust) throw httpError(404, 'Customer not found');
    // If the opening balance is corrected, shift the current balance by the same difference
    const newOpening = opening_balance === undefined ? num(cust.opening_balance) : num(opening_balance);
    const delta = newOpening - num(cust.opening_balance);
    await run('UPDATE customers SET name=?, area=?, phone=?, city=?, credit_limit=?, opening_balance=?, balance = balance + ? WHERE id=?',
      [name, area || '', phone || '', city || '', num(credit_limit), newOpening, delta, req.params.id]);
  });
  res.json({ message: 'Customer updated successfully' });
}));

app.delete('/api/customers/:id', h(async (req, res) => {
  await withTransaction(async () => {
    const cust = await get('SELECT name, balance FROM customers WHERE id = ?', [req.params.id]);
    if (!cust) throw httpError(404, 'Customer not found');
    const sales = await get('SELECT COUNT(*) AS n FROM sales WHERE customer_id = ?', [req.params.id]);
    const vouchers = await get("SELECT COUNT(*) AS n FROM vouchers WHERE party_type = 'Customer' AND party_id = ?", [req.params.id]);
    const returns = await get('SELECT COUNT(*) AS n FROM sale_returns WHERE customer_id = ?', [req.params.id]);
    if (sales.n + vouchers.n + returns.n > 0) {
      throw httpError(400, `Cannot delete "${cust.name}": this customer has transaction history (${sales.n} invoices, ${vouchers.n} vouchers, ${returns.n} returns). Ledger history must stay.`);
    }
    if (Math.abs(num(cust.balance)) > 0.0001) {
      throw httpError(400, `Cannot delete "${cust.name}": balance is ${cust.balance}. Clear the balance first.`);
    }
    await run('DELETE FROM customers WHERE id = ?', [req.params.id]);
  });
  res.json({ message: 'Customer deleted successfully' });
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
  try {
    const r = await queued(() => run('INSERT INTO suppliers (code, name, phone, address, balance, opening_balance) VALUES (?, ?, ?, ?, ?, ?)',
      [suppCode, name, phone || '', address || '', opening, opening]));
    res.json({ id: r.lastID, code: suppCode, message: 'Supplier created successfully' });
  } catch (err) { throw friendlyDbError(err, `Supplier code "${suppCode}"`); }
}));

app.put('/api/suppliers/:id', h(async (req, res) => {
  const { name, phone, address, opening_balance } = req.body || {};
  if (!name) throw httpError(400, 'Supplier Name is required');
  await withTransaction(async () => {
    const supp = await get('SELECT opening_balance FROM suppliers WHERE id = ?', [req.params.id]);
    if (!supp) throw httpError(404, 'Supplier not found');
    const newOpening = opening_balance === undefined ? num(supp.opening_balance) : num(opening_balance);
    const delta = newOpening - num(supp.opening_balance);
    await run('UPDATE suppliers SET name=?, phone=?, address=?, opening_balance=?, balance = balance + ? WHERE id=?',
      [name, phone || '', address || '', newOpening, delta, req.params.id]);
  });
  res.json({ message: 'Supplier updated successfully' });
}));

app.delete('/api/suppliers/:id', h(async (req, res) => {
  await withTransaction(async () => {
    const supp = await get('SELECT name, balance FROM suppliers WHERE id = ?', [req.params.id]);
    if (!supp) throw httpError(404, 'Supplier not found');
    const purchases = await get('SELECT COUNT(*) AS n FROM purchases WHERE supplier_id = ?', [req.params.id]);
    const vouchers = await get("SELECT COUNT(*) AS n FROM vouchers WHERE party_type = 'Supplier' AND party_id = ?", [req.params.id]);
    const returns = await get('SELECT COUNT(*) AS n FROM purchase_returns WHERE supplier_id = ?', [req.params.id]);
    if (purchases.n + vouchers.n + returns.n > 0) {
      throw httpError(400, `Cannot delete "${supp.name}": this supplier has transaction history (${purchases.n} purchase bills, ${vouchers.n} vouchers, ${returns.n} returns). Ledger history must stay.`);
    }
    if (Math.abs(num(supp.balance)) > 0.0001) {
      throw httpError(400, `Cannot delete "${supp.name}": payable balance is ${supp.balance}. Clear the balance first.`);
    }
    await run('DELETE FROM suppliers WHERE id = ?', [req.params.id]);
  });
  res.json({ message: 'Supplier deleted successfully' });
}));

// ---------------- SALESMEN ENDPOINTS ----------------
app.get('/api/salesmen', h(async (req, res) => {
  res.json(await all('SELECT * FROM salesmen ORDER BY name ASC'));
}));

app.post('/api/salesmen', h(async (req, res) => {
  const { code, name, phone, commission_rate } = req.body || {};
  if (!name) throw httpError(400, 'Salesman Name is required');
  const smCode = code || `SM-${Date.now()}`;
  try {
    const r = await queued(() => run('INSERT INTO salesmen (code, name, phone, commission_rate) VALUES (?, ?, ?, ?)',
      [smCode, name, phone || '', num(commission_rate)]));
    res.json({ id: r.lastID, code: smCode, message: 'Salesman created successfully' });
  } catch (err) { throw friendlyDbError(err, `Salesman code "${smCode}"`); }
}));

app.put('/api/salesmen/:id', h(async (req, res) => {
  const { name, phone, commission_rate } = req.body || {};
  if (!name) throw httpError(400, 'Salesman Name is required');
  const r = await queued(() => run('UPDATE salesmen SET name=?, phone=?, commission_rate=? WHERE id=?',
    [name, phone || '', num(commission_rate), req.params.id]));
  if (!r.changes) throw httpError(404, 'Salesman not found');
  res.json({ message: 'Salesman updated successfully' });
}));

app.delete('/api/salesmen/:id', h(async (req, res) => {
  await withTransaction(async () => {
    const sm = await get('SELECT name FROM salesmen WHERE id = ?', [req.params.id]);
    if (!sm) throw httpError(404, 'Salesman not found');
    const sales = await get('SELECT COUNT(*) AS n FROM sales WHERE salesman_id = ?', [req.params.id]);
    if (sales.n > 0) {
      throw httpError(400, `Cannot delete "${sm.name}": ${sales.n} invoice(s) are recorded under this salesman.`);
    }
    await run('DELETE FROM salesmen WHERE id = ?', [req.params.id]);
  });
  res.json({ message: 'Salesman deleted successfully' });
}));

// ---------------- POS & SALES INVOICE ENDPOINTS ----------------
app.get('/api/sales', h(async (req, res) => {
  if (req.query.date) {
    return res.json(await all('SELECT * FROM sales WHERE date = ? ORDER BY id DESC', [req.query.date]));
  }
  const from = /^\d{4}-\d{2}-\d{2}$/.test(req.query.from || '') ? req.query.from : null;
  const to = /^\d{4}-\d{2}-\d{2}$/.test(req.query.to || '') ? req.query.to : null;
  if (from || to) {
    return res.json(await all('SELECT * FROM sales WHERE date BETWEEN ? AND ? ORDER BY id DESC LIMIT 1000',
      [from || '0000-01-01', to || '9999-12-31']));
  }
  res.json(await all('SELECT * FROM sales ORDER BY id DESC LIMIT 1000'));
}));

app.get('/api/sales/:id', h(async (req, res) => {
  const sale = await get('SELECT * FROM sales WHERE id = ?', [req.params.id]);
  if (!sale) throw httpError(404, 'Sale Invoice not found');
  // Expiry is looked up from the batch the line was sold from (for invoice reprints)
  const items = await all(`SELECT sd.*,
      (SELECT b.expiry_date FROM batches b WHERE b.product_id = sd.product_id AND b.batch_no = sd.batch_no ORDER BY b.id LIMIT 1) AS expiry_date
    FROM sale_details sd WHERE sd.sale_id = ?`, [req.params.id]);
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
    // Stock check (same product may appear on several lines; bonus also leaves stock)
    const need = {};
    items.forEach((it) => {
      need[it.product_id] = (need[it.product_id] || 0) + Math.floor(num(it.qty)) + Math.max(0, Math.floor(num(it.bonus)));
    });
    for (const pid of Object.keys(need)) {
      const p = await get('SELECT name, stock_qty FROM products WHERE id = ?', [pid]);
      if (!p) throw httpError(400, `Product ID ${pid} not found`);
      if (p.stock_qty < need[pid]) {
        throw httpError(400, `Insufficient stock for ${p.name}. Available: ${p.stock_qty}, Required: ${need[pid]}`);
      }
    }

    // Totals are recalculated on the server, never trusted from the browser.
    // Bonus quantity is free: it leaves stock but is not charged.
    let gross = 0;
    let net = 0;
    const lines = items.map((it) => {
      const qty = Math.floor(num(it.qty));
      const bonus = Math.max(0, Math.floor(num(it.bonus)));
      const rate = Math.max(0, num(it.rate));
      const disc = Math.min(Math.max(num(it.discount_per), 0), 100);
      const g = qty * rate;
      const n = g * (1 - disc / 100);
      gross += g;
      net += n;
      // "FIFO Auto" is only a screen hint, never a real batch number
      const batchNo = String(it.batch_no || '').trim();
      return {
        product_id: it.product_id, product_name: it.product_name || '',
        batch_no: /^fifo auto$/i.test(batchNo) ? '' : batchNo,
        qty, bonus, rate, disc, net_total: n
      };
    });
    const discount = gross - net;
    const paidRaw = b.paid_amount;
    const paid = (paidRaw === undefined || paidRaw === null || paidRaw === '') ? net : Math.min(Math.max(0, num(paidRaw)), net);
    const due = Math.max(0, net - paid);
    if (due > 0.0001 && !b.customer_id) {
      throw httpError(400, 'Unpaid / credit balance needs a registered customer. Select a customer or receive full payment.');
    }

    const invoice_no = await nextSerial('sales', 'INV');
    const r = await run(`INSERT INTO sales (invoice_no, date, time, customer_id, customer_name, salesman_id, salesman_name, type, gross_amount, discount_amount, tax_amount, net_amount, paid_amount, due_amount, payment_mode)
                         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [invoice_no, localDate(), localTime(), b.customer_id || null, b.customer_name || 'Cash Customer', b.salesman_id || null, b.salesman_name || '',
        b.type || 'Counter', gross, discount, 0, net, paid, due, b.payment_mode || 'Cash']);

    const savedLines = [];
    for (const l of lines) {
      // Deduct qty + bonus from batches, earliest expiry first. When the cashier
      // typed a specific batch, take from that batch first, then FIFO for the rest.
      let remaining = l.qty + l.bonus;
      let firstBatch = null;
      let firstExpiry = '';
      const batches = await all(`SELECT id, batch_no, expiry_date, stock_qty FROM batches WHERE product_id = ? AND stock_qty > 0
                                 ORDER BY CASE WHEN batch_no = ? THEN 0 ELSE 1 END,
                                          CASE WHEN expiry_date IS NULL OR expiry_date = '' THEN 1 ELSE 0 END, expiry_date ASC, id ASC`,
        [l.product_id, l.batch_no]);
      for (const bt of batches) {
        if (remaining <= 0) break;
        const take = Math.min(bt.stock_qty, remaining);
        await run('UPDATE batches SET stock_qty = stock_qty - ? WHERE id = ?', [take, bt.id]);
        remaining -= take;
        if (!firstBatch) { firstBatch = bt.batch_no; firstExpiry = bt.expiry_date || ''; }
      }
      // Record the batch actually deducted, so traceability and costing stay correct
      const recordedBatch = firstBatch || l.batch_no || '';
      await run(`INSERT INTO sale_details (sale_id, product_id, product_name, batch_no, qty, bonus, rate, discount_per, tax_per, net_total)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [r.lastID, l.product_id, l.product_name, recordedBatch, l.qty, l.bonus, l.rate, l.disc, 0, l.net_total]);
      await run('UPDATE products SET stock_qty = stock_qty - ? WHERE id = ?', [l.qty + l.bonus, l.product_id]);
      savedLines.push({
        product_id: l.product_id, product_name: l.product_name, batch_no: recordedBatch,
        expiry_date: firstExpiry, qty: l.qty, bonus: l.bonus, rate: l.rate,
        discount_per: l.disc, net_total: l.net_total
      });
    }

    if (due > 0.0001) {
      await run('UPDATE customers SET balance = balance + ? WHERE id = ?', [due, b.customer_id]);
    }
    return { id: r.lastID, invoice_no, gross, discount, net, paid, due, items: savedLines };
  });

  res.json({ ...result, message: 'Sale invoice saved successfully' });
}));

// ---------------- SALE RETURNS (WAPSI) ----------------
app.get('/api/sale-returns', h(async (req, res) => {
  res.json(await all('SELECT * FROM sale_returns ORDER BY id DESC LIMIT 1000'));
}));

app.post('/api/sale-returns', h(async (req, res) => {
  const b = req.body || {};
  const items = Array.isArray(b.items) ? b.items : [];
  if (items.length === 0) throw httpError(400, 'Return must contain at least one item');
  for (const it of items) {
    if (!it.product_id || !(num(it.qty) > 0)) throw httpError(400, 'Each item needs a product and a quantity above 0');
  }
  const refundMode = b.refund_mode === 'Cash' ? 'Cash' : 'Account';
  if (refundMode === 'Account' && !b.customer_id) {
    throw httpError(400, 'Account adjustment needs a registered customer. Select a customer or choose Cash Refund.');
  }

  const result = await withTransaction(async () => {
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
      const batchNo = String(it.batch_no || '').trim();
      return {
        product_id: it.product_id, product_name: it.product_name || '',
        batch_no: /^fifo auto$/i.test(batchNo) ? '' : batchNo,
        qty, rate, disc, net_total: n
      };
    });
    const discount = gross - net;

    const return_no = await nextSerial('sale_returns', 'SR');
    const r = await run(`INSERT INTO sale_returns (return_no, date, time, customer_id, customer_name, invoice_ref, gross_amount, discount_amount, net_amount, refund_mode)
                         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [return_no, localDate(), localTime(), b.customer_id || null, b.customer_name || 'Cash Customer',
        b.invoice_ref || '', gross, discount, net, refundMode]);

    for (const l of lines) {
      const product = await get('SELECT id, purchase_rate, retail_price FROM products WHERE id = ?', [l.product_id]);
      if (!product) throw httpError(400, `Product ID ${l.product_id} not found`);
      // Returned stock goes back into its batch. If that batch row no longer
      // exists (fully sold), recreate it with the old batch's expiry/cost.
      const batchNo = l.batch_no || 'RETURN';
      const existing = await get('SELECT id FROM batches WHERE product_id = ? AND batch_no = ? ORDER BY id LIMIT 1', [l.product_id, batchNo]);
      if (existing) {
        await run('UPDATE batches SET stock_qty = stock_qty + ? WHERE id = ?', [l.qty, existing.id]);
      } else {
        const old = await get('SELECT expiry_date, purchase_rate FROM batches WHERE product_id = ? AND batch_no = ? ORDER BY id LIMIT 1', [l.product_id, batchNo]);
        await run('INSERT INTO batches (product_id, batch_no, expiry_date, stock_qty, purchase_rate, retail_price) VALUES (?, ?, ?, ?, ?, ?)',
          [l.product_id, batchNo, old ? old.expiry_date : '', l.qty, old ? old.purchase_rate : product.purchase_rate, product.retail_price]);
      }
      await run('UPDATE products SET stock_qty = stock_qty + ? WHERE id = ?', [l.qty, l.product_id]);
      await run(`INSERT INTO sale_return_details (return_id, product_id, product_name, batch_no, qty, rate, discount_per, net_total)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [r.lastID, l.product_id, l.product_name, batchNo, l.qty, l.rate, l.disc, l.net_total]);
    }

    // Account adjustment reduces what the customer owes; cash refund does not touch the balance
    if (refundMode === 'Account') {
      await run('UPDATE customers SET balance = balance - ? WHERE id = ?', [net, b.customer_id]);
    }
    return { id: r.lastID, return_no, gross, discount, net, refund_mode: refundMode };
  });

  res.json({ ...result, message: 'Sale return saved successfully' });
}));

// ---------------- PURCHASES ENDPOINTS ----------------
app.get('/api/purchases', h(async (req, res) => {
  res.json(await all('SELECT * FROM purchases ORDER BY id DESC LIMIT 1000'));
}));

app.post('/api/purchases', h(async (req, res) => {
  const b = req.body || {};
  const items = Array.isArray(b.items) ? b.items : [];
  if (items.length === 0) throw httpError(400, 'Purchase entry must contain items');
  for (const it of items) {
    if (!it.product_id || !(num(it.qty) > 0)) throw httpError(400, 'Each item needs a product and a quantity above 0');
  }

  const result = await withTransaction(async () => {
    let gross = 0;
    const lines = items.map((it) => {
      const qty = Math.floor(num(it.qty));
      const bonus = Math.max(0, Math.floor(num(it.bonus)));
      const rate = Math.max(0, num(it.rate));
      const total = qty * rate;
      gross += total;
      return { ...it, qty, bonus, rate, net_total: total };
    });
    // Overall bill discount given by the supplier (amount in Rs)
    const discount = Math.min(Math.max(0, num(b.discount_amount)), gross);
    const net = gross - discount;
    const paidRaw = b.paid_amount;
    const paid = (paidRaw === undefined || paidRaw === null || paidRaw === '') ? net : Math.min(Math.max(0, num(paidRaw)), net);
    const due = Math.max(0, net - paid);
    if (due > 0.0001 && !b.supplier_id) {
      throw httpError(400, 'Unpaid purchase balance needs a supplier. Select a supplier or enter full payment.');
    }

    const purchase_no = await nextSerial('purchases', 'PUR');
    const r = await run(`INSERT INTO purchases (purchase_no, date, supplier_id, supplier_name, invoice_no, gross_amount, discount_amount, tax_amount, net_amount, paid_amount)
                         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [purchase_no, localDate(), b.supplier_id || null, b.supplier_name || '', b.invoice_no || '', gross, discount, 0, net, paid]);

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
    return { id: r.lastID, purchase_no, gross, discount, net, paid, due };
  });

  res.json({ ...result, message: 'Purchase saved successfully' });
}));

// ---------------- PURCHASE RETURNS (SUPPLIER KO WAPSI) ----------------
app.get('/api/purchase-returns', h(async (req, res) => {
  res.json(await all('SELECT * FROM purchase_returns ORDER BY id DESC LIMIT 1000'));
}));

app.post('/api/purchase-returns', h(async (req, res) => {
  const b = req.body || {};
  const items = Array.isArray(b.items) ? b.items : [];
  if (items.length === 0) throw httpError(400, 'Return must contain at least one item');
  for (const it of items) {
    if (!it.product_id || !(num(it.qty) > 0)) throw httpError(400, 'Each item needs a product and a quantity above 0');
  }
  const refundMode = b.refund_mode === 'Cash' ? 'Cash' : 'Account';
  if (refundMode === 'Account' && !b.supplier_id) {
    throw httpError(400, 'Account adjustment needs a supplier. Select a supplier or choose Cash Refund.');
  }

  const result = await withTransaction(async () => {
    // Stock check: cannot return more than is in stock
    const need = {};
    items.forEach((it) => { need[it.product_id] = (need[it.product_id] || 0) + Math.floor(num(it.qty)); });
    for (const pid of Object.keys(need)) {
      const p = await get('SELECT name, stock_qty FROM products WHERE id = ?', [pid]);
      if (!p) throw httpError(400, `Product ID ${pid} not found`);
      if (p.stock_qty < need[pid]) {
        throw httpError(400, `Cannot return ${need[pid]} of ${p.name}: only ${p.stock_qty} in stock.`);
      }
    }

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
      return {
        product_id: it.product_id, product_name: it.product_name || '',
        batch_no: String(it.batch_no || '').trim(), qty, rate, disc, net_total: n
      };
    });
    const discount = gross - net;

    const return_no = await nextSerial('purchase_returns', 'PR');
    const r = await run(`INSERT INTO purchase_returns (return_no, date, time, supplier_id, supplier_name, invoice_ref, gross_amount, discount_amount, net_amount, refund_mode)
                         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [return_no, localDate(), localTime(), b.supplier_id || null, b.supplier_name || '',
        b.invoice_ref || '', gross, discount, net, refundMode]);

    for (const l of lines) {
      // Deduct from the named batch first (if given), then earliest expiry
      let remaining = l.qty;
      let firstBatch = null;
      const batches = await all(`SELECT id, batch_no, stock_qty FROM batches WHERE product_id = ? AND stock_qty > 0
                                 ORDER BY CASE WHEN batch_no = ? THEN 0 ELSE 1 END,
                                          CASE WHEN expiry_date IS NULL OR expiry_date = '' THEN 1 ELSE 0 END, expiry_date ASC, id ASC`,
        [l.product_id, l.batch_no]);
      for (const bt of batches) {
        if (remaining <= 0) break;
        const take = Math.min(bt.stock_qty, remaining);
        await run('UPDATE batches SET stock_qty = stock_qty - ? WHERE id = ?', [take, bt.id]);
        remaining -= take;
        if (!firstBatch) firstBatch = bt.batch_no;
      }
      await run('UPDATE products SET stock_qty = stock_qty - ? WHERE id = ?', [l.qty, l.product_id]);
      await run(`INSERT INTO purchase_return_details (return_id, product_id, product_name, batch_no, qty, rate, discount_per, net_total)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [r.lastID, l.product_id, l.product_name, firstBatch || l.batch_no || '', l.qty, l.rate, l.disc, l.net_total]);
    }

    // Account adjustment reduces the payable; cash refund does not touch the balance
    if (refundMode === 'Account') {
      await run('UPDATE suppliers SET balance = balance - ? WHERE id = ?', [net, b.supplier_id]);
    }
    return { id: r.lastID, return_no, gross, discount, net, refund_mode: refundMode };
  });

  res.json({ ...result, message: 'Purchase return saved successfully' });
}));

// ---------------- CASH VOUCHERS ----------------
app.get('/api/vouchers', h(async (req, res) => {
  res.json(await all('SELECT * FROM vouchers ORDER BY id DESC LIMIT 1000'));
}));

app.post('/api/vouchers', h(async (req, res) => {
  const b = req.body || {};
  const amount = num(b.amount);
  const TYPES = ['Receipt', 'Payment', 'Credit Note', 'Debit Note', 'Commission Payment'];
  if (!TYPES.includes(b.type)) throw httpError(400, 'Unknown voucher type');
  if (!b.party_id) throw httpError(400, 'Select a party');
  if (!(amount > 0)) throw httpError(400, 'Amount must be greater than 0');

  // Which party the voucher belongs to, and how it moves that party's balance.
  // Customer balance = amount customer owes us. Supplier balance = amount we owe supplier.
  //  Receipt (customer pays)          -> customer balance down
  //  Payment (we pay supplier)        -> supplier balance down
  //  Credit Note to customer          -> customer balance down (allowance/discount given)
  //  Debit Note to customer           -> customer balance up   (extra charge)
  //  Debit Note to supplier           -> supplier balance down (allowance taken)
  //  Credit Note to supplier          -> supplier balance up   (extra payable)
  //  Commission Payment to salesman   -> recorded only, salesmen have no balance column
  let partyType;
  let table;
  let balanceDelta = 0;
  let prefix;
  if (b.type === 'Receipt') { partyType = 'Customer'; table = 'customers'; balanceDelta = -amount; prefix = 'CRV'; }
  else if (b.type === 'Payment') { partyType = 'Supplier'; table = 'suppliers'; balanceDelta = -amount; prefix = 'CPV'; }
  else if (b.type === 'Commission Payment') { partyType = 'Salesman'; table = 'salesmen'; prefix = 'SCP'; }
  else {
    partyType = b.party_type === 'Supplier' ? 'Supplier' : 'Customer';
    table = partyType === 'Supplier' ? 'suppliers' : 'customers';
    prefix = b.type === 'Credit Note' ? 'CN' : 'DN';
    if (b.type === 'Credit Note') balanceDelta = partyType === 'Customer' ? -amount : amount;
    else balanceDelta = partyType === 'Customer' ? amount : -amount;
  }

  const result = await withTransaction(async () => {
    const party = await get(`SELECT id, name FROM ${table} WHERE id = ?`, [b.party_id]);
    if (!party) throw httpError(404, `${partyType} not found`);
    const voucher_no = await nextSerial('vouchers', prefix);
    await run('INSERT INTO vouchers (voucher_no, date, type, party_type, party_id, party_name, amount, narration) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [voucher_no, localDate(), b.type, partyType, party.id, party.name, amount, b.narration || '']);
    if (balanceDelta !== 0) {
      await run(`UPDATE ${table} SET balance = balance + ? WHERE id = ?`, [balanceDelta, party.id]);
    }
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
      FROM vouchers WHERE party_type = 'Customer' AND party_id = ? AND type = 'Receipt'
    UNION ALL
    SELECT 'Sale Return' AS type, return_no AS ref_no, date, created_at AS ts, 0 AS debit, net_amount AS credit
      FROM sale_returns WHERE customer_id = ? AND refund_mode = 'Account'
    UNION ALL
    SELECT type, voucher_no AS ref_no, date, created_at AS ts,
           CASE WHEN type = 'Debit Note' THEN amount ELSE 0 END AS debit,
           CASE WHEN type = 'Credit Note' THEN amount ELSE 0 END AS credit
      FROM vouchers WHERE party_type = 'Customer' AND party_id = ? AND type IN ('Credit Note', 'Debit Note')
    ORDER BY date ASC, ts ASC`, [id, id, id, id]);
  const { from, to } = req.query;
  let running = num(cust.opening_balance);
  const out = [];
  rows.forEach((r) => {
    if (from && r.date < from) { running += num(r.debit) - num(r.credit); return; }
    if (to && r.date > to) return;
    if (out.length === 0) out.push({ type: 'Opening Balance', ref_no: '-', date: '', debit: 0, credit: 0, balance: running });
    running += num(r.debit) - num(r.credit);
    out.push({ ...r, balance: running });
  });
  if (out.length === 0) out.push({ type: 'Opening Balance', ref_no: '-', date: '', debit: 0, credit: 0, balance: running });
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
      FROM vouchers WHERE party_type = 'Supplier' AND party_id = ? AND type = 'Payment'
    UNION ALL
    SELECT 'Purchase Return' AS type, return_no AS ref_no, date, created_at AS ts, net_amount AS debit, 0 AS credit
      FROM purchase_returns WHERE supplier_id = ? AND refund_mode = 'Account'
    UNION ALL
    SELECT type, voucher_no AS ref_no, date, created_at AS ts,
           CASE WHEN type = 'Debit Note' THEN amount ELSE 0 END AS debit,
           CASE WHEN type = 'Credit Note' THEN amount ELSE 0 END AS credit
      FROM vouchers WHERE party_type = 'Supplier' AND party_id = ? AND type IN ('Credit Note', 'Debit Note')
    ORDER BY date ASC, ts ASC`, [id, id, id, id]);
  const { from, to } = req.query;
  let running = num(supp.opening_balance);
  const out = [];
  rows.forEach((r) => {
    if (from && r.date < from) { running += num(r.credit) - num(r.debit); return; }
    if (to && r.date > to) return;
    if (out.length === 0) out.push({ type: 'Opening Balance', ref_no: '-', date: '', debit: 0, credit: 0, balance: running });
    running += num(r.credit) - num(r.debit);
    out.push({ ...r, balance: running });
  });
  if (out.length === 0) out.push({ type: 'Opening Balance', ref_no: '-', date: '', debit: 0, credit: 0, balance: running });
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
  // Optional date range: /api/reports/profit-loss?from=2026-12-01&to=2026-12-31
  const from = /^\d{4}-\d{2}-\d{2}$/.test(req.query.from || '') ? req.query.from : '0000-01-01';
  const to = /^\d{4}-\d{2}-\d{2}$/.test(req.query.to || '') ? req.query.to : '9999-12-31';
  const s = await get(`SELECT COALESCE(SUM(gross_amount),0) AS gross, COALESCE(SUM(discount_amount),0) AS discount, COALESCE(SUM(net_amount),0) AS net
                       FROM sales WHERE date BETWEEN ? AND ?`, [from, to]);
  // Cost of goods sold uses the cost rate of the batch sold when available, else product cost rate.
  // Bonus quantity also leaves stock, so its cost is counted too.
  const c = await get(`SELECT COALESCE(SUM((sd.qty + sd.bonus) * COALESCE(
                          (SELECT b.purchase_rate FROM batches b WHERE b.product_id = sd.product_id AND b.batch_no = sd.batch_no ORDER BY b.id LIMIT 1),
                          p.purchase_rate, 0)), 0) AS cogs
                       FROM sale_details sd
                       JOIN sales s ON s.id = sd.sale_id
                       LEFT JOIN products p ON p.id = sd.product_id
                       WHERE s.date BETWEEN ? AND ?`, [from, to]);
  const ret = await get(`SELECT COALESCE(SUM(net_amount),0) AS returns FROM sale_returns WHERE date BETWEEN ? AND ?`, [from, to]);
  // Returned units go back to stock, so their cost comes out of COGS again.
  const rc = await get(`SELECT COALESCE(SUM(rd.qty * COALESCE(
                          (SELECT b.purchase_rate FROM batches b WHERE b.product_id = rd.product_id AND b.batch_no = rd.batch_no ORDER BY b.id LIMIT 1),
                          p.purchase_rate, 0)), 0) AS return_cogs
                        FROM sale_return_details rd
                        JOIN sale_returns sr ON sr.id = rd.return_id
                        LEFT JOIN products p ON p.id = rd.product_id
                        WHERE sr.date BETWEEN ? AND ?`, [from, to]);
  const netAfterReturns = s.net - ret.returns;
  const cogs = c.cogs - rc.return_cogs;
  res.json({
    gross: s.gross, discount: s.discount, net: s.net, returns: ret.returns,
    net_after_returns: netAfterReturns, cogs,
    gross_profit: netAfterReturns - cogs, from, to
  });
}));

app.get('/api/reports/stock-register', h(async (req, res) => {
  res.json(await all(`
    SELECT pu.date AS date, pu.created_at AS ts, d.product_id, d.product_name, 'Purchase ' || pu.purchase_no AS type, d.qty + d.bonus AS in_qty, 0 AS out_qty
      FROM purchase_details d JOIN purchases pu ON pu.id = d.purchase_id
    UNION ALL
    SELECT s.date AS date, s.created_at AS ts, d.product_id, d.product_name, 'Sale ' || s.invoice_no AS type, 0 AS in_qty, d.qty + d.bonus AS out_qty
      FROM sale_details d JOIN sales s ON s.id = d.sale_id
    UNION ALL
    SELECT sr.date AS date, sr.created_at AS ts, d.product_id, d.product_name, 'Sale Return ' || sr.return_no AS type, d.qty AS in_qty, 0 AS out_qty
      FROM sale_return_details d JOIN sale_returns sr ON sr.id = d.return_id
    UNION ALL
    SELECT pr.date AS date, pr.created_at AS ts, d.product_id, d.product_name, 'Purchase Return ' || pr.return_no AS type, 0 AS in_qty, d.qty AS out_qty
      FROM purchase_return_details d JOIN purchase_returns pr ON pr.id = d.return_id
    ORDER BY date DESC, ts DESC LIMIT 2000`));
}));

// Salesman statement: invoices, commission earned, commission paid, balance payable
app.get('/api/reports/salesman-statement/:id', h(async (req, res) => {
  const sm = await get('SELECT * FROM salesmen WHERE id = ?', [req.params.id]);
  if (!sm) throw httpError(404, 'Salesman not found');
  const { from, to } = req.query;
  const range = (col) => {
    const conds = [];
    const params = [];
    if (from) { conds.push(`${col} >= ?`); params.push(from); }
    if (to) { conds.push(`${col} <= ?`); params.push(to); }
    return { sql: conds.length ? ' AND ' + conds.join(' AND ') : '', params };
  };
  const rs = range('date');
  const invoices = await all(`SELECT invoice_no, date, customer_name, type, net_amount FROM sales
                              WHERE salesman_id = ?${rs.sql} ORDER BY date ASC, id ASC`, [req.params.id, ...rs.params]);
  const totalSales = invoices.reduce((s, i) => s + i.net_amount, 0);
  const commissionEarned = totalSales * (num(sm.commission_rate) / 100);
  const rp = range('date');
  const payments = await all(`SELECT voucher_no, date, amount, narration FROM vouchers
                              WHERE party_type = 'Salesman' AND party_id = ? AND type = 'Commission Payment'${rp.sql}
                              ORDER BY date ASC, id ASC`, [req.params.id, ...rp.params]);
  const commissionPaid = payments.reduce((s, p) => s + p.amount, 0);
  res.json({
    salesman: sm, invoices, payments,
    total_sales: totalSales, invoice_count: invoices.length,
    commission_earned: commissionEarned, commission_paid: commissionPaid,
    commission_balance: commissionEarned - commissionPaid
  });
}));

// Per-product stock ledger with running balance
app.get('/api/reports/stock-ledger/:productId', h(async (req, res) => {
  const product = await get('SELECT id, code, name, stock_qty FROM products WHERE id = ?', [req.params.productId]);
  if (!product) throw httpError(404, 'Product not found');
  const { from, to } = req.query;

  const movements = await all(`
    SELECT p.date AS date, p.created_at AS ts, 'Purchase ' || p.purchase_no AS ref, d.batch_no AS batch_no,
           (d.qty + d.bonus) AS in_qty, 0 AS out_qty
      FROM purchase_details d JOIN purchases p ON p.id = d.purchase_id WHERE d.product_id = ?
    UNION ALL
    SELECT s.date, s.created_at, 'Sale ' || s.invoice_no, d.batch_no, 0, (d.qty + d.bonus)
      FROM sale_details d JOIN sales s ON s.id = d.sale_id WHERE d.product_id = ?
    UNION ALL
    SELECT sr.date, sr.created_at, 'Sale Return ' || sr.return_no, d.batch_no, d.qty, 0
      FROM sale_return_details d JOIN sale_returns sr ON sr.id = d.return_id WHERE d.product_id = ?
    UNION ALL
    SELECT pr.date, pr.created_at, 'Purchase Return ' || pr.return_no, d.batch_no, 0, d.qty
      FROM purchase_return_details d JOIN purchase_returns pr ON pr.id = d.return_id WHERE d.product_id = ?
    ORDER BY date ASC, ts ASC`,
    [product.id, product.id, product.id, product.id]);

  // Opening stock entered at product creation has no movement row; derive it so
  // the running balance always reconciles with the product's current stock.
  const totalIn = movements.reduce((s, m) => s + m.in_qty, 0);
  const totalOut = movements.reduce((s, m) => s + m.out_qty, 0);
  let balance = product.stock_qty - (totalIn - totalOut);
  const openingAllTime = balance;

  let opening = balance;
  const rows = [];
  for (const m of movements) {
    if (from && m.date < from) { balance += m.in_qty - m.out_qty; opening = balance; continue; }
    if (to && m.date > to) break;
    balance += m.in_qty - m.out_qty;
    rows.push({ ...m, balance });
  }
  res.json({ product, opening_stock: from ? opening : openingAllTime, rows, closing_stock: rows.length ? rows[rows.length - 1].balance : (from ? opening : openingAllTime) });
}));

// Cash book / day book: every cash movement with running balance
app.get('/api/reports/cash-book', h(async (req, res) => {
  const { from, to } = req.query;
  const entries = await all(`
    SELECT date, created_at AS ts, 'Sale ' || invoice_no AS ref,
           'Sale to ' || customer_name || ' (' || type || ')' AS description,
           paid_amount AS cash_in, 0 AS cash_out FROM sales WHERE paid_amount > 0
    UNION ALL
    SELECT date, created_at, 'Purchase ' || purchase_no, 'Purchase from ' || supplier_name, 0, paid_amount
      FROM purchases WHERE paid_amount > 0
    UNION ALL
    SELECT date, created_at, voucher_no, type || ' - ' || party_name || CASE WHEN narration != '' THEN ' (' || narration || ')' ELSE '' END,
           amount, 0 FROM vouchers WHERE type = 'Receipt'
    UNION ALL
    SELECT date, created_at, voucher_no, type || ' - ' || party_name || CASE WHEN narration != '' THEN ' (' || narration || ')' ELSE '' END,
           0, amount FROM vouchers WHERE type IN ('Payment', 'Commission Payment')
    UNION ALL
    SELECT date, created_at, 'Sale Return ' || return_no, 'Cash refund to ' || customer_name, 0, net_amount
      FROM sale_returns WHERE refund_mode = 'Cash'
    UNION ALL
    SELECT date, created_at, 'Purchase Return ' || return_no, 'Cash refund from ' || supplier_name, net_amount, 0
      FROM purchase_returns WHERE refund_mode = 'Cash'
    ORDER BY date ASC, ts ASC`);

  let balance = 0;
  let opening = 0;
  const rows = [];
  let totalIn = 0;
  let totalOut = 0;
  for (const e of entries) {
    if (from && e.date < from) { balance += e.cash_in - e.cash_out; opening = balance; continue; }
    if (to && e.date > to) break;
    balance += e.cash_in - e.cash_out;
    totalIn += e.cash_in;
    totalOut += e.cash_out;
    rows.push({ ...e, balance });
  }
  res.json({ opening, rows, total_in: totalIn, total_out: totalOut, closing: opening + totalIn - totalOut });
}));

// Party-wise balance summary: who owes us, whom we owe
app.get('/api/reports/party-balances', h(async (req, res) => {
  const customers = await all('SELECT id, code, name, city, phone, balance FROM customers ORDER BY balance DESC, name ASC');
  const suppliers = await all('SELECT id, code, name, phone, balance FROM suppliers ORDER BY balance DESC, name ASC');
  res.json({
    customers, suppliers,
    total_receivable: customers.reduce((s, c) => s + c.balance, 0),
    total_payable: suppliers.reduce((s, x) => s + x.balance, 0)
  });
}));

// ---------------- MAINTENANCE ----------------
app.post('/api/backup', h(async (req, res) => {
  const dir = path.join(__dirname, '../DATA/backups');
  fs.mkdirSync(dir, { recursive: true });
  const stamp = `${localDate().replace(/-/g, '')}_${localTime().replace(/:/g, '')}`;
  const file = path.join(dir, `pharma_${stamp}.db`);
  // VACUUM INTO makes a consistent copy even while the app is running
  await queued(() => run(`VACUUM INTO '${file.replace(/'/g, "''")}'`));
  // Only the file name goes to the browser, never the server's absolute path
  res.json({ success: true, file: path.basename(file), message: 'Backup created successfully' });
}));

app.post('/api/maintenance/recalculate-balances', h(async (req, res) => {
  await withTransaction(async () => {
    await run(`UPDATE customers SET balance = COALESCE(opening_balance, 0)
                 + COALESCE((SELECT SUM(due_amount) FROM sales WHERE customer_id = customers.id), 0)
                 - COALESCE((SELECT SUM(amount) FROM vouchers WHERE party_type = 'Customer' AND party_id = customers.id AND type = 'Receipt'), 0)
                 - COALESCE((SELECT SUM(net_amount) FROM sale_returns WHERE customer_id = customers.id AND refund_mode = 'Account'), 0)
                 - COALESCE((SELECT SUM(amount) FROM vouchers WHERE party_type = 'Customer' AND party_id = customers.id AND type = 'Credit Note'), 0)
                 + COALESCE((SELECT SUM(amount) FROM vouchers WHERE party_type = 'Customer' AND party_id = customers.id AND type = 'Debit Note'), 0)`);
    await run(`UPDATE suppliers SET balance = COALESCE(opening_balance, 0)
                 + COALESCE((SELECT SUM(net_amount - paid_amount) FROM purchases WHERE supplier_id = suppliers.id), 0)
                 - COALESCE((SELECT SUM(amount) FROM vouchers WHERE party_type = 'Supplier' AND party_id = suppliers.id AND type = 'Payment'), 0)
                 - COALESCE((SELECT SUM(net_amount) FROM purchase_returns WHERE supplier_id = suppliers.id AND refund_mode = 'Account'), 0)
                 - COALESCE((SELECT SUM(amount) FROM vouchers WHERE party_type = 'Supplier' AND party_id = suppliers.id AND type = 'Debit Note'), 0)
                 + COALESCE((SELECT SUM(amount) FROM vouchers WHERE party_type = 'Supplier' AND party_id = suppliers.id AND type = 'Credit Note'), 0)`);
  });
  res.json({ success: true, message: 'Customer and supplier balances recalculated from transactions' });
}));

// ---------------- PRIVACY & T&C ----------------
app.get('/api/legal/privacy', (req, res) => {
  res.json({
    title: 'Privacy Policy',
    content: 'LIAQUAT TRADERS data is stored locally in DATA/pharma.db on this computer. No data is sent to any external server.'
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
  console.log(` LIAQUAT TRADERS Server Running on Port ${PORT}`);
  console.log(` URL: http://localhost:${PORT}`);
  console.log('====================================================');
});
