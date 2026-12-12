// LIAQUAT TRADERS - FRONTEND ENGINE
let currentPosItems = [];
let currentPurchaseItems = [];
let currentReturnItems = [];
let currentPurchaseReturnItems = [];
let allProductsList = [];
let allCustomersList = [];
let allSuppliersList = [];
let allCompaniesList = [];
let allSalesmenList = [];
let currentUserRole = 'NOT LOGGED IN'; // ADMIN, OPERATOR or NOT LOGGED IN

let selectedCustomerPrevPrices = {};
let selectedMedicineForPos = null;
let searchSelectedIndex = -1;
let currentSearchMatches = [];

// Modules an OPERATOR (counter staff) is not allowed to open
const OPERATOR_RESTRICTED_TABS = [
  'purchases', 'suppliers', 'salesmen', 'chart_accounts', 'supplier_ledger', 'cash_payment',
  'journal_voucher', 'trial_balance', 'trading_account', 'balance_update', 'voucher_history',
  'purchase_return', 'credit_note', 'debit_note', 'cash_book', 'party_balances', 'salesman_statement'
];

document.addEventListener('DOMContentLoaded', () => {
  loadProducts();
  loadCompanies();
  loadCustomers();
  loadSuppliers();
  loadSalesmen();
  setupKeyboardShortcuts();
  setupPosEnterKeyNavigation();
  setupPurchaseForm();
  setupReturnForm();
  window.addEventListener('afterprint', clearPrintMode);
  const pwd = document.getElementById('login-password');
  if (pwd) pwd.focus();
});

// ---------------- SMALL HELPERS ----------------
function esc(value) {
  return String(value === null || value === undefined ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function money(n) {
  return `Rs ${Number(n || 0).toLocaleString('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

// Local date (Pakistan time), not UTC
function localDate(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// fetch wrapper: returns parsed JSON or throws with the server error message
async function api(url, options) {
  const res = await fetch(url, options);
  let data = null;
  try { data = await res.json(); } catch (_) { /* non-JSON response */ }
  if (!res.ok) throw new Error((data && data.error) || `Request failed (${res.status})`);
  return data;
}

function postJson(url, body) {
  return api(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
}

function putJson(url, body) {
  return api(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
}

function deleteJson(url) {
  return api(url, { method: 'DELETE' });
}

function emptyRow(colspan, text) {
  return `<tr><td colspan="${colspan}" class="text-center">${esc(text)}</td></tr>`;
}

function clearPrintMode() {
  document.body.classList.remove('printing-invoice', 'printing-barcodes');
}

// ---------------- POS ENTER KEY NAVIGATION (FAST CASHIER BILLING) ----------------
function setupPosEnterKeyNavigation() {
  const searchInput = document.getElementById('pos-med-search');
  const rateInput = document.getElementById('pos-item-price');
  const batchInput = document.getElementById('pos-item-batch');
  const qtyInput = document.getElementById('pos-item-qty');
  const discInput = document.getElementById('pos-item-disc');
  const bonusInput = document.getElementById('pos-item-bonus');

  const goTo = (el) => { if (el) { el.focus(); if (el.select) el.select(); } };

  if (rateInput) rateInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); goTo(batchInput); } });
  if (batchInput) batchInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); goTo(qtyInput); } });
  if (qtyInput) qtyInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); goTo(discInput); } });
  if (discInput) discInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); goTo(bonusInput); } });
  if (bonusInput) {
    bonusInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (addPosItem() && searchInput) searchInput.focus();
      }
    });
  }
}

// ---------------- LOGIN AUTHENTICATION & ROLE-BASED ACCESS CONTROL ----------------
async function performSystemLogin() {
  const username = document.getElementById('login-username').value;
  const passwordInput = document.getElementById('login-password');
  const errDiv = document.getElementById('login-error');

  try {
    const data = await postJson('/api/login', { username, password: passwordInput.value });
    // Map the stored role text (e.g. "Administrator") to the internal role key
    currentUserRole = String(data.role || '').toLowerCase().startsWith('admin') ? 'ADMIN' : 'OPERATOR';
    passwordInput.value = '';
    if (errDiv) errDiv.style.display = 'none';
    closeModal('modal-login');
    applyUserRoleRestrictions(currentUserRole);
    openTab('pos');
  } catch (err) {
    if (errDiv) {
      errDiv.innerText = err.message;
      errDiv.style.display = 'block';
    } else {
      alert(err.message);
    }
    passwordInput.select();
  }
}

// LOGOUT / SWITCH USER
function performSystemLogout() {
  currentUserRole = 'NOT LOGGED IN';
  clearPosBill();
  currentPurchaseItems = [];
  renderPurchaseItems();
  const pwdInput = document.getElementById('login-password');
  if (pwdInput) pwdInput.value = '';
  const errDiv = document.getElementById('login-error');
  if (errDiv) errDiv.style.display = 'none';
  applyUserRoleRestrictions('NOT LOGGED IN');
  openModal('modal-login');
  if (pwdInput) pwdInput.focus();
}

// CHANGE USER PASSWORD
async function performChangePassword() {
  const username = document.getElementById('change-pwd-username').value;
  const oldInput = document.getElementById('change-pwd-old');
  const newInput = document.getElementById('change-pwd-new');
  const msgDiv = document.getElementById('change-pwd-msg');

  const showError = (text) => {
    if (msgDiv) {
      msgDiv.style.color = '#800000';
      msgDiv.innerText = text;
      msgDiv.style.display = 'block';
    } else {
      alert(text);
    }
  };

  if (!oldInput.value || !newInput.value) { showError('Please enter both current and new passwords.'); return; }

  try {
    const data = await postJson('/api/change-password', { username, old_password: oldInput.value, new_password: newInput.value });
    oldInput.value = '';
    newInput.value = '';
    if (msgDiv) msgDiv.style.display = 'none';
    closeModal('modal-change-password');
    alert(data.message);
  } catch (err) {
    showError(err.message);
  }
}

// APPLY ROLE RESTRICTIONS & VISUAL FEEDBACK
function applyUserRoleRestrictions(role) {
  const badge = document.getElementById('current-user-badge');
  const toolPurchasesBtn = document.querySelector("button[onclick=\"openTab('purchases')\"]");

  if (role === 'OPERATOR') {
    if (badge) {
      badge.innerText = 'USER: OPERATOR (COUNTER STAFF - RESTRICTED)';
      badge.style.backgroundColor = '#005580';
    }
    if (toolPurchasesBtn) {
      toolPurchasesBtn.style.opacity = '0.4';
      toolPurchasesBtn.style.cursor = 'not-allowed';
      toolPurchasesBtn.title = 'Access Restricted: ADMIN privileges required';
    }
    const activeTab = document.querySelector('.tab-content.active');
    if (activeTab && OPERATOR_RESTRICTED_TABS.includes(activeTab.id.replace('tab-', ''))) openTab('pos');
  } else if (role === 'ADMIN') {
    if (badge) {
      badge.innerText = 'USER: ADMIN (ADMINISTRATOR - FULL ACCESS)';
      badge.style.backgroundColor = '#006600';
    }
    if (toolPurchasesBtn) {
      toolPurchasesBtn.style.opacity = '1';
      toolPurchasesBtn.style.cursor = 'pointer';
      toolPurchasesBtn.title = '';
    }
  } else if (badge) {
    badge.innerText = 'USER: NOT LOGGED IN';
    badge.style.backgroundColor = '#800000';
  }
  if (badge) badge.style.color = '#ffffff';
}

function requireAdmin(actionName) {
  if (currentUserRole !== 'ADMIN') {
    alert(`ACCESS DENIED. ${actionName} requires ADMIN login.`);
    return false;
  }
  return true;
}

// ---------------- TABS NAVIGATION WITH ROLE PERMISSION CHECK ----------------
function openTab(tabId) {
  if (currentUserRole === 'NOT LOGGED IN') {
    openModal('modal-login');
    return;
  }

  if (currentUserRole === 'OPERATOR' && OPERATOR_RESTRICTED_TABS.includes(tabId)) {
    alert(`ACCESS DENIED.\n\nModule '${tabId.toUpperCase().replace(/_/g, ' ')}' requires ADMIN privileges.\nOPERATOR accounts can use Sales (F2), Products / Stock (F4, F6), Customers (F5), Daily Sales (F7), Customer Ledger (F8) and Barcode Printing (F10).`);
    return;
  }

  document.querySelectorAll('.tab-content').forEach((t) => t.classList.remove('active'));
  const activeTab = document.getElementById('tab-' + tabId);
  if (activeTab) activeTab.classList.add('active');

  if (tabId === 'pos') {
    setTimeout(() => {
      const bInput = document.getElementById('pos-barcode-input');
      if (bInput) bInput.focus();
    }, 100);
  }
  if (tabId === 'products') loadProducts();
  if (tabId === 'companies') loadCompanies();
  if (tabId === 'customers') loadCustomers();
  if (tabId === 'suppliers') loadSuppliers();
  if (tabId === 'salesmen') loadSalesmen();
  if (tabId === 'purchases') loadPurchasesData();
  if (tabId === 'cash_receipt' || tabId === 'cash_payment') { loadCustomers(); loadSuppliers(); }
  if (tabId === 'stock_report') loadStockReport();
  if (tabId === 'stock_register') loadStockRegister();
  if (tabId === 'daily_sales') loadDailySales();
  if (tabId === 'salesman_perf') loadSalesmanPerf();
  if (tabId === 'customer_ledger') { loadCustomers().then(loadCustomerLedger); }
  if (tabId === 'supplier_ledger') { loadSuppliers().then(loadSupplierLedger); }
  if (tabId === 'trading_account') loadProfitLoss();
  if (tabId === 'sales_history') loadSalesHistory();
  if (tabId === 'top_ten') loadTopTenReport();
  if (tabId === 'expiry_report') loadExpiryReport();
  if (tabId === 'barcode_stickers') populateBarcodeStickerSelect();
  if (tabId === 'voucher_history') loadVoucherHistory();
  if (tabId === 'sale_return') { loadCustomers(); loadProducts(); }
  if (tabId === 'purchase_return') { loadSuppliers(); loadProducts(); }
  if (tabId === 'credit_note') { loadCustomers(); loadSuppliers().then(() => loadNoteParties('cn')); }
  if (tabId === 'debit_note') { loadCustomers(); loadSuppliers().then(() => loadNoteParties('dn')); }
  if (tabId === 'stock_ledger') loadProducts();
  if (tabId === 'cash_book') loadCashBook();
  if (tabId === 'salesman_statement') loadSalesmen();
  if (tabId === 'party_balances') loadPartyBalances();
}

function refreshCurrentTab() {
  const activeTab = document.querySelector('.tab-content.active');
  if (activeTab) openTab(activeTab.id.replace('tab-', ''));
}

// ---------------- KEYBOARD SHORTCUTS ----------------
function setupKeyboardShortcuts() {
  const map = {
    F2: () => openTab('pos'),
    F3: () => openTab('purchases'),
    F4: () => openTab('products'),
    F5: () => openTab('customers'),
    F6: () => openTab('stock_report'),
    F7: () => openTab('daily_sales'),
    F8: () => openTab('customer_ledger'),
    F9: () => refreshCurrentTab(),
    F10: () => openTab('barcode_stickers')
  };
  document.addEventListener('keydown', (e) => {
    if (currentUserRole === 'NOT LOGGED IN') return; // shortcuts only after login
    if (e.altKey && (e.key === 'l' || e.key === 'L')) {
      e.preventDefault();
      performSystemLogout();
      return;
    }
    if (map[e.key]) {
      e.preventDefault();
      map[e.key]();
    }
  });
}

// ---------------- BARCODE SCANNER HANDLER (POS BILLING) ----------------
function findProductByScan(query) {
  const q = query.trim().toLowerCase();
  if (!q) return { product: null };
  const byCode = allProductsList.find((p) => String(p.code).toLowerCase() === q);
  if (byCode) return { product: byCode };
  const byName = allProductsList.find((p) => String(p.name).toLowerCase() === q);
  if (byName) return { product: byName };
  const partial = allProductsList.filter((p) => String(p.name).toLowerCase().includes(q));
  if (partial.length === 1) return { product: partial[0] };
  return { product: null, ambiguous: partial.length > 1 ? partial.length : 0 };
}

// Total units of a product already in the bill, including free bonus units
function qtyInBill(productId) {
  return currentPosItems.filter((i) => i.product_id === productId).reduce((s, i) => s + i.qty + (i.bonus || 0), 0);
}

function handleBarcodeScan(e) {
  if (e.key !== 'Enter') return;
  e.preventDefault();
  const barcodeInput = document.getElementById('pos-barcode-input');
  const msg = document.getElementById('barcode-scan-msg');
  const query = barcodeInput.value;
  if (!query.trim()) return;

  const { product: prod, ambiguous } = findProductByScan(query);
  if (!prod) {
    msg.innerText = ambiguous ? `${ambiguous} products match '${query}'. Type more of the name or scan the code.` : `Product Code '${query}' Not Found!`;
    msg.style.color = '#800000';
  } else if (qtyInBill(prod.id) + 1 > prod.stock_qty) {
    msg.innerText = `Out of stock: ${prod.name} (Available: ${prod.stock_qty})`;
    msg.style.color = '#800000';
  } else {
    const existing = currentPosItems.find((i) => i.product_id === prod.id && i.rate === prod.retail_price && i.discount_per === 0);
    if (existing) {
      existing.qty += 1;
      existing.net_total = existing.rate * existing.qty;
    } else {
      currentPosItems.push({ product_id: prod.id, product_name: prod.name, batch_no: '', rate: prod.retail_price, qty: 1, bonus: 0, discount_per: 0, net_total: prod.retail_price });
    }
    renderPosItems();
    msg.innerText = `Scanned: ${prod.name} (Added)`;
    msg.style.color = '#008000';
  }

  barcodeInput.value = '';
  barcodeInput.focus();
}

// ---------------- BARCODE STICKER GENERATOR ----------------
function populateBarcodeStickerSelect() {
  const select = document.getElementById('sticker-item-select');
  if (!select) return;
  const current = select.value;
  select.innerHTML = '<option value="">Select product for barcode printing...</option>' + allProductsList.map((p) =>
    `<option value="${p.id}">[${esc(p.code)}] ${esc(p.name)} - MRP: Rs ${esc(p.retail_price)}</option>`).join('');
  select.value = current;
}

function stickerHtml(prod, svgId, small) {
  return `
    <div class="barcode-sticker" style="width: ${small ? 180 : 230}px; ${small ? '' : 'border: 2px solid #000; padding: 6px;'}">
      <div style="font-weight: bold; font-size: ${small ? 10 : 11}px; text-transform: uppercase; color: #000080;">LIAQUAT TRADERS</div>
      <div style="font-size: ${small ? 9 : 10}px; margin: 2px 0;">${esc(prod.name)}</div>
      <svg id="${svgId}"></svg>
      <div style="font-weight: bold; font-size: ${small ? 10 : 11}px; margin-top: 2px;">MRP: ${money(prod.retail_price)}</div>
    </div>`;
}

function drawBarcode(selector, code, small) {
  if (!window.JsBarcode) return false;
  try {
    JsBarcode(selector, String(code), { format: 'CODE128', width: small ? 1.2 : 1.5, height: small ? 30 : 35, displayValue: true, fontSize: small ? 9 : 10, margin: 2 });
    return true;
  } catch (err) {
    return false;
  }
}

function previewBarcodeSticker() {
  const prodId = document.getElementById('sticker-item-select').value;
  const previewBox = document.getElementById('sticker-preview-box');
  const prod = allProductsList.find((p) => String(p.id) === prodId);
  if (!prod) {
    previewBox.innerHTML = '<span style="color: #666;">Select a product above to generate live barcode preview.</span>';
    return;
  }
  previewBox.innerHTML = stickerHtml(prod, 'barcode-svg-preview', false);
  if (!drawBarcode('#barcode-svg-preview', prod.code, false)) {
    previewBox.innerHTML += '<div style="color:#800000; font-weight:bold;">Barcode library not loaded (JsBarcode.all.min.js missing).</div>';
  }
}

function generateBarcodeStickers() {
  const prodId = document.getElementById('sticker-item-select').value;
  const prod = allProductsList.find((p) => String(p.id) === prodId);
  if (!prod) { alert('Please select a product item.'); return; }
  if (!window.JsBarcode) { alert('Barcode library (JsBarcode) is not loaded. JsBarcode.all.min.js file public folder me honi chahiye.'); return; }

  const qty = Math.min(Math.max(parseInt(document.getElementById('sticker-qty').value, 10) || 1, 1), 500);
  const sheetContent = document.getElementById('printable-barcodes-content');
  let html = '';
  for (let i = 0; i < qty; i++) html += stickerHtml(prod, `barcode-print-svg-${i}`, true);
  sheetContent.innerHTML = html;
  for (let i = 0; i < qty; i++) drawBarcode(`#barcode-print-svg-${i}`, prod.code, true);

  document.body.classList.add('printing-barcodes');
  window.print();
  clearPrintMode();
}

// ---------------- PRODUCTS CATALOG ----------------
async function loadProducts() {
  try {
    allProductsList = await api('/api/products');
    renderProductsTable(allProductsList);
    populateProductSelects();
    populateBarcodeStickerSelect();
  } catch (err) {
    console.error('Error loading products:', err);
  }
}

function renderProductsTable(products) {
  const tbody = document.getElementById('products-tbody');
  if (!tbody) return;
  if (!products || products.length === 0) { tbody.innerHTML = emptyRow(11, 'No products found in database.'); return; }

  tbody.innerHTML = products.map((p) => {
    const low = p.stock_qty <= p.min_stock;
    return `
    <tr>
      <td><strong>${esc(p.code)}</strong></td>
      <td>${esc(p.name)}</td>
      <td>${esc(p.company_name || 'N/A')}</td>
      <td>${esc(p.unit)}</td>
      <td>${esc(p.pack_size)}</td>
      <td>${money(p.purchase_rate)}</td>
      <td>${money(p.retail_price)}</td>
      <td style="font-weight:bold; color: ${low ? '#800000' : '#000'}">${esc(p.stock_qty)}</td>
      <td>${esc(p.rack_no || 'N/A')}</td>
      <td>${low ? '<span style="color:#800000; font-weight:bold;">Low Stock</span>' : 'In Stock'}</td>
      <td style="white-space:nowrap;">
        <button class="btn btn-secondary" style="padding:1px 6px; font-size:10px;" onclick="openEditProduct(${p.id})">Edit</button>
        <button class="btn btn-danger" style="padding:1px 6px; font-size:10px;" onclick="deleteProduct(${p.id})">Delete</button>
      </td>
    </tr>`;
  }).join('');
}

function filterProductsTable() {
  const query = document.getElementById('prod-search').value.toLowerCase();
  const filtered = allProductsList.filter((p) =>
    String(p.name).toLowerCase().includes(query) ||
    String(p.code).toLowerCase().includes(query) ||
    (p.company_name && p.company_name.toLowerCase().includes(query)));
  renderProductsTable(filtered);
}

function populateProductSelects() {
  const optionsHtml = '<option value="">Select medicine item...</option>' + allProductsList.map((p) =>
    `<option value="${p.id}">[${esc(p.code)}] ${esc(p.name)} (${esc(p.company_name || 'N/A')}) - Rs ${esc(p.retail_price)} | Stock: ${esc(p.stock_qty)}</option>`).join('');
  ['pos-item-select', 'pur-item-select', 'ret-item-select', 'pret-item-select', 'stock-ledger-product'].forEach((id) => {
    const sel = document.getElementById(id);
    if (!sel) return;
    const current = sel.value;
    sel.innerHTML = optionsHtml;
    sel.value = current;
  });
}

function openAddProduct() {
  document.getElementById('edit-prod-id').value = '';
  document.getElementById('product-modal-title').innerText = 'ADD NEW PRODUCT ITEM';
  document.getElementById('new-prod-stock-group').style.display = '';
  ['new-prod-name', 'new-prod-code', 'new-prod-rack', 'new-prod-company'].forEach((id) => { document.getElementById(id).value = ''; });
  document.getElementById('new-prod-unit').value = 'Box';
  document.getElementById('new-prod-pack').value = '1x10';
  document.getElementById('new-prod-tp').value = '0.00';
  document.getElementById('new-prod-rp').value = '0.00';
  document.getElementById('new-prod-stock').value = '0';
  document.getElementById('new-prod-min').value = '10';
  openModal('modal-add-product');
}

function openEditProduct(id) {
  const p = allProductsList.find((x) => x.id === id);
  if (!p) return;
  document.getElementById('edit-prod-id').value = p.id;
  document.getElementById('product-modal-title').innerText = 'EDIT PRODUCT ITEM';
  // Stock is changed through purchase/sale/return entries, not by editing here
  document.getElementById('new-prod-stock-group').style.display = 'none';
  document.getElementById('new-prod-name').value = p.name || '';
  document.getElementById('new-prod-code').value = p.code || '';
  document.getElementById('new-prod-rack').value = p.rack_no || '';
  document.getElementById('new-prod-company').value = p.company_name || '';
  document.getElementById('new-prod-unit').value = p.unit || 'Box';
  document.getElementById('new-prod-pack').value = p.pack_size || '';
  document.getElementById('new-prod-tp').value = p.purchase_rate;
  document.getElementById('new-prod-rp').value = p.retail_price;
  document.getElementById('new-prod-min').value = p.min_stock;
  openModal('modal-add-product');
}

async function saveNewProduct() {
  const val = (id) => document.getElementById(id).value;
  const name = val('new-prod-name').trim();
  if (!name) { alert('Please enter Product Name.'); return; }
  const editId = val('edit-prod-id');
  const payload = {
    name,
    code: val('new-prod-code').trim(),
    rack_no: val('new-prod-rack').trim(),
    company_name: val('new-prod-company').trim(),
    unit: val('new-prod-unit'),
    pack_size: val('new-prod-pack'),
    purchase_rate: parseFloat(val('new-prod-tp')) || 0,
    retail_price: parseFloat(val('new-prod-rp')) || 0,
    min_stock: parseInt(val('new-prod-min'), 10) || 10
  };

  try {
    if (editId) {
      await putJson(`/api/products/${editId}`, payload);
      alert('Product updated successfully!');
    } else {
      payload.stock_qty = parseInt(val('new-prod-stock'), 10) || 0;
      const r = await postJson('/api/products', payload);
      alert(`Product saved successfully!\nCode: ${r.code}`);
    }
    closeModal('modal-add-product');
    await loadProducts();
  } catch (err) { alert('Error saving product: ' + err.message); }
}

async function deleteProduct(id) {
  const p = allProductsList.find((x) => x.id === id);
  if (!confirm(`Delete product "${p ? p.name : id}"?\n\nNote: products with sale/purchase history cannot be deleted.`)) return;
  try {
    await deleteJson(`/api/products/${id}`);
    await loadProducts();
    alert('Product deleted successfully!');
  } catch (err) { alert(err.message); }
}

// ---------------- COMPANIES ----------------
async function loadCompanies() {
  try {
    allCompaniesList = await api('/api/companies');
    // Company name suggestions in the Add/Edit Product form
    const dl = document.getElementById('company-names-list');
    if (dl) dl.innerHTML = allCompaniesList.map((c) => `<option value="${esc(c.name)}">`).join('');
    const tbody = document.getElementById('companies-tbody');
    if (!tbody) return;
    if (allCompaniesList.length === 0) { tbody.innerHTML = emptyRow(5, 'No companies found.'); return; }
    tbody.innerHTML = allCompaniesList.map((c) => `
      <tr>
        <td><strong>${esc(c.code)}</strong></td>
        <td>${esc(c.name)}</td>
        <td>${esc(c.address || 'N/A')}</td>
        <td>${esc(c.phone || 'N/A')}</td>
        <td style="white-space:nowrap;">
          <button class="btn btn-secondary" style="padding:1px 6px; font-size:10px;" onclick="openEditCompany(${c.id})">Edit</button>
          <button class="btn btn-danger" style="padding:1px 6px; font-size:10px;" onclick="deleteCompany(${c.id})">Delete</button>
        </td>
      </tr>`).join('');
  } catch (err) { console.error('Error loading companies:', err); }
}

function openAddCompany() {
  document.getElementById('edit-cmp-id').value = '';
  document.getElementById('company-modal-title').innerText = 'ADD NEW COMPANY TITLE';
  ['new-cmp-name', 'new-cmp-addr', 'new-cmp-phone'].forEach((id) => { document.getElementById(id).value = ''; });
  openModal('modal-add-company');
}

function openEditCompany(id) {
  const c = allCompaniesList.find((x) => x.id === id);
  if (!c) return;
  document.getElementById('edit-cmp-id').value = c.id;
  document.getElementById('company-modal-title').innerText = 'EDIT COMPANY TITLE';
  document.getElementById('new-cmp-name').value = c.name || '';
  document.getElementById('new-cmp-addr').value = c.address || '';
  document.getElementById('new-cmp-phone').value = c.phone || '';
  openModal('modal-add-company');
}

async function saveNewCompany() {
  const name = document.getElementById('new-cmp-name').value.trim();
  if (!name) { alert('Please enter Company Name.'); return; }
  const editId = document.getElementById('edit-cmp-id').value;
  const payload = { name, address: document.getElementById('new-cmp-addr').value, phone: document.getElementById('new-cmp-phone').value };
  try {
    if (editId) { await putJson(`/api/companies/${editId}`, payload); alert('Company updated successfully!'); }
    else { await postJson('/api/companies', payload); alert('Company created successfully!'); }
    closeModal('modal-add-company');
    loadCompanies();
  } catch (err) { alert('Error saving company: ' + err.message); }
}

async function deleteCompany(id) {
  const c = allCompaniesList.find((x) => x.id === id);
  if (!confirm(`Delete company "${c ? c.name : id}"?`)) return;
  try {
    await deleteJson(`/api/companies/${id}`);
    loadCompanies();
    alert('Company deleted successfully!');
  } catch (err) { alert(err.message); }
}

// ---------------- CUSTOMERS ----------------
async function loadCustomers() {
  try {
    allCustomersList = await api('/api/customers');
    renderCustomersTable(allCustomersList);
    populateCustomerSelects();
  } catch (err) { console.error('Error loading customers:', err); }
}

function renderCustomersTable(customers) {
  const tbody = document.getElementById('customers-tbody');
  if (!tbody) return;
  if (!customers || customers.length === 0) { tbody.innerHTML = emptyRow(8, 'No customers registered.'); return; }
  tbody.innerHTML = customers.map((c) => `
    <tr>
      <td><strong>${esc(c.code)}</strong></td>
      <td>${esc(c.name)}</td>
      <td>${esc(c.area || 'N/A')}</td>
      <td>${esc(c.city || 'N/A')}</td>
      <td>${esc(c.phone || 'N/A')}</td>
      <td>${money(c.credit_limit)}</td>
      <td style="font-weight:bold; color: ${c.balance > 0 ? '#800000' : '#000'}">${money(c.balance)}</td>
      <td style="white-space:nowrap;">
        <button class="btn btn-secondary" style="padding:1px 6px; font-size:10px;" onclick="openEditCustomer(${c.id})">Edit</button>
        <button class="btn btn-danger" style="padding:1px 6px; font-size:10px;" onclick="deleteCustomer(${c.id})">Delete</button>
      </td>
    </tr>`).join('');
}

function fillSelect(id, placeholder, rows, labelFn) {
  const sel = document.getElementById(id);
  if (!sel) return;
  const current = sel.value;
  sel.innerHTML = `<option value="">${esc(placeholder)}</option>` + rows.map((r) => `<option value="${r.id}">${esc(labelFn(r))}</option>`).join('');
  sel.value = current;
}

function populateCustomerSelects() {
  fillSelect('pos-customer', 'Cash Customer', allCustomersList, (c) => `${c.name} (${c.city || 'Local'}) - Bal: Rs ${Number(c.balance).toFixed(2)}`);
  fillSelect('ledger-cust-select', 'Select Customer', allCustomersList, (c) => `${c.name} (${c.code})`);
  fillSelect('crv-party', 'Select Customer', allCustomersList, (c) => `${c.name} - Balance: Rs ${Number(c.balance).toFixed(2)}`);
  fillSelect('ret-customer', 'Cash Customer', allCustomersList, (c) => `${c.name} - Balance: Rs ${Number(c.balance).toFixed(2)}`);
}

async function loadCustomerLedger() {
  const select = document.getElementById('ledger-cust-select');
  const tbody = document.getElementById('customer-ledger-tbody');
  if (!select || !tbody) return;
  if (!select.value) { tbody.innerHTML = emptyRow(6, 'Select customer to view statement.'); return; }
  const from = (document.getElementById('ledger-cust-from') || {}).value || '';
  const to = (document.getElementById('ledger-cust-to') || {}).value || '';
  const qs = (from || to) ? `?from=${from}&to=${to}` : '';
  try {
    renderLedgerRows(tbody, await api(`/api/ledger/customer/${select.value}${qs}`));
  } catch (err) { tbody.innerHTML = emptyRow(6, 'Error: ' + err.message); }
}

function renderLedgerRows(tbody, rows) {
  if (!rows || rows.length <= 1) {
    tbody.innerHTML = (rows || []).map(ledgerRowHtml).join('') + emptyRow(6, 'No transactions recorded yet.');
    return;
  }
  tbody.innerHTML = rows.map(ledgerRowHtml).join('');
}

function ledgerRowHtml(r) {
  return `
    <tr>
      <td>${esc(r.date)}</td>
      <td>${esc(r.type)}</td>
      <td>${esc(r.ref_no)}</td>
      <td>${money(r.debit)}</td>
      <td>${money(r.credit)}</td>
      <td style="font-weight:bold;">${money(r.balance)}</td>
    </tr>`;
}

function openAddCustomer() {
  document.getElementById('edit-cust-id').value = '';
  document.getElementById('customer-modal-title').innerText = 'ADD NEW CUSTOMER / PARTY';
  ['new-cust-name', 'new-cust-area', 'new-cust-phone', 'new-cust-city'].forEach((id) => { document.getElementById(id).value = ''; });
  document.getElementById('new-cust-credit').value = '0';
  document.getElementById('new-cust-opening').value = '0';
  openModal('modal-add-customer');
}

function openEditCustomer(id) {
  const c = allCustomersList.find((x) => x.id === id);
  if (!c) return;
  document.getElementById('edit-cust-id').value = c.id;
  document.getElementById('customer-modal-title').innerText = 'EDIT CUSTOMER / PARTY';
  document.getElementById('new-cust-name').value = c.name || '';
  document.getElementById('new-cust-area').value = c.area || '';
  document.getElementById('new-cust-phone').value = c.phone || '';
  document.getElementById('new-cust-city').value = c.city || '';
  document.getElementById('new-cust-credit').value = c.credit_limit || 0;
  document.getElementById('new-cust-opening').value = c.opening_balance || 0;
  openModal('modal-add-customer');
}

async function saveNewCustomer() {
  const val = (id) => document.getElementById(id).value;
  const name = val('new-cust-name').trim();
  if (!name) { alert('Please enter Customer Name.'); return; }
  const editId = val('edit-cust-id');
  try {
    if (editId) {
      await putJson(`/api/customers/${editId}`, {
        name, area: val('new-cust-area'), phone: val('new-cust-phone'), city: val('new-cust-city'),
        credit_limit: parseFloat(val('new-cust-credit')) || 0,
        opening_balance: parseFloat(val('new-cust-opening')) || 0
      });
      alert('Customer updated successfully!');
    } else {
      await postJson('/api/customers', {
        name, area: val('new-cust-area'), phone: val('new-cust-phone'), city: val('new-cust-city'),
        credit_limit: parseFloat(val('new-cust-credit')) || 0,
        balance: parseFloat(val('new-cust-opening')) || 0
      });
      alert('Customer created successfully!');
    }
    closeModal('modal-add-customer');
    loadCustomers();
  } catch (err) { alert('Error saving customer: ' + err.message); }
}

async function deleteCustomer(id) {
  const c = allCustomersList.find((x) => x.id === id);
  if (!confirm(`Delete customer "${c ? c.name : id}"?\n\nNote: customers with invoices/vouchers cannot be deleted.`)) return;
  try {
    await deleteJson(`/api/customers/${id}`);
    loadCustomers();
    alert('Customer deleted successfully!');
  } catch (err) { alert(err.message); }
}

// ---------------- SUPPLIERS ----------------
async function loadSuppliers() {
  try {
    allSuppliersList = await api('/api/suppliers');
    renderSuppliersTable(allSuppliersList);
    fillSelect('pur-supplier', 'Select Supplier', allSuppliersList, (s) => s.name);
    fillSelect('pret-supplier', 'Select Supplier', allSuppliersList, (s) => `${s.name} - Payable: Rs ${Number(s.balance).toFixed(2)}`);
    fillSelect('ledger-supp-select', 'Select Supplier', allSuppliersList, (s) => `${s.name} (${s.code})`);
    fillSelect('cpv-party', 'Select Supplier', allSuppliersList, (s) => `${s.name} - Payable: Rs ${Number(s.balance).toFixed(2)}`);
  } catch (err) { console.error('Error loading suppliers:', err); }
}

function renderSuppliersTable(suppliers) {
  const tbody = document.getElementById('suppliers-tbody');
  if (!tbody) return;
  if (!suppliers.length) { tbody.innerHTML = emptyRow(6, 'No suppliers registered.'); return; }
  tbody.innerHTML = suppliers.map((s) => `
    <tr>
      <td><strong>${esc(s.code)}</strong></td>
      <td>${esc(s.name)}</td>
      <td>${esc(s.address || 'N/A')}</td>
      <td>${esc(s.phone || 'N/A')}</td>
      <td>${money(s.balance)}</td>
      <td style="white-space:nowrap;">
        <button class="btn btn-secondary" style="padding:1px 6px; font-size:10px;" onclick="openEditSupplier(${s.id})">Edit</button>
        <button class="btn btn-danger" style="padding:1px 6px; font-size:10px;" onclick="deleteSupplier(${s.id})">Delete</button>
      </td>
    </tr>`).join('');
}

async function loadSupplierLedger() {
  const select = document.getElementById('ledger-supp-select');
  const tbody = document.getElementById('supplier-ledger-tbody');
  if (!select || !tbody) return;
  if (!select.value) { tbody.innerHTML = emptyRow(6, 'Select supplier to view statement.'); return; }
  const from = (document.getElementById('ledger-supp-from') || {}).value || '';
  const to = (document.getElementById('ledger-supp-to') || {}).value || '';
  const qs = (from || to) ? `?from=${from}&to=${to}` : '';
  try {
    renderLedgerRows(tbody, await api(`/api/ledger/supplier/${select.value}${qs}`));
  } catch (err) { tbody.innerHTML = emptyRow(6, 'Error: ' + err.message); }
}

function openAddSupplier() {
  document.getElementById('edit-supp-id').value = '';
  document.getElementById('supplier-modal-title').innerText = 'ADD NEW SUPPLIER';
  ['new-supp-name', 'new-supp-address', 'new-supp-phone'].forEach((id) => { document.getElementById(id).value = ''; });
  document.getElementById('new-supp-opening').value = '0';
  openModal('modal-add-supplier');
}

function openEditSupplier(id) {
  const s = allSuppliersList.find((x) => x.id === id);
  if (!s) return;
  document.getElementById('edit-supp-id').value = s.id;
  document.getElementById('supplier-modal-title').innerText = 'EDIT SUPPLIER';
  document.getElementById('new-supp-name').value = s.name || '';
  document.getElementById('new-supp-address').value = s.address || '';
  document.getElementById('new-supp-phone').value = s.phone || '';
  document.getElementById('new-supp-opening').value = s.opening_balance || 0;
  openModal('modal-add-supplier');
}

async function saveNewSupplier() {
  const val = (id) => document.getElementById(id).value;
  const name = val('new-supp-name').trim();
  if (!name) { alert('Please enter Supplier Name.'); return; }
  const editId = val('edit-supp-id');
  try {
    if (editId) {
      await putJson(`/api/suppliers/${editId}`, {
        name, address: val('new-supp-address'), phone: val('new-supp-phone'),
        opening_balance: parseFloat(val('new-supp-opening')) || 0
      });
      alert('Supplier updated successfully!');
    } else {
      await postJson('/api/suppliers', {
        name, address: val('new-supp-address'), phone: val('new-supp-phone'),
        balance: parseFloat(val('new-supp-opening')) || 0
      });
      alert('Supplier registered successfully!');
    }
    closeModal('modal-add-supplier');
    loadSuppliers();
  } catch (err) { alert('Error saving supplier: ' + err.message); }
}

async function deleteSupplier(id) {
  const s = allSuppliersList.find((x) => x.id === id);
  if (!confirm(`Delete supplier "${s ? s.name : id}"?\n\nNote: suppliers with purchase bills/vouchers cannot be deleted.`)) return;
  try {
    await deleteJson(`/api/suppliers/${id}`);
    loadSuppliers();
    alert('Supplier deleted successfully!');
  } catch (err) { alert(err.message); }
}

// ---------------- SALESMEN ----------------
async function loadSalesmen() {
  try {
    allSalesmenList = await api('/api/salesmen');
    fillSelect('pos-salesman', 'House Account', allSalesmenList, (sm) => sm.name);
    fillSelect('sm-statement-select', 'Select Salesman', allSalesmenList, (sm) => `${sm.name} (${sm.code})`);
    const tbody = document.getElementById('salesmen-tbody');
    if (tbody) {
      tbody.innerHTML = allSalesmenList.length ? allSalesmenList.map((sm) => `
        <tr>
          <td><strong>${esc(sm.code)}</strong></td>
          <td>${esc(sm.name)}</td>
          <td>${esc(sm.phone || 'N/A')}</td>
          <td>${esc(sm.commission_rate)}%</td>
          <td style="white-space:nowrap;">
            <button class="btn btn-secondary" style="padding:1px 6px; font-size:10px;" onclick="openEditSalesman(${sm.id})">Edit</button>
            <button class="btn btn-danger" style="padding:1px 6px; font-size:10px;" onclick="deleteSalesman(${sm.id})">Delete</button>
          </td>
        </tr>`).join('') : emptyRow(5, 'No salesmen registered. Click "Add New Salesman" to add one.');
    }
  } catch (err) { console.error('Error loading salesmen:', err); }
}

function openAddSalesman() {
  document.getElementById('edit-sm-id').value = '';
  document.getElementById('salesman-modal-title').innerText = 'ADD NEW SALESMAN';
  ['new-sm-name', 'new-sm-phone'].forEach((id) => { document.getElementById(id).value = ''; });
  document.getElementById('new-sm-commission').value = '0';
  openModal('modal-add-salesman');
}

function openEditSalesman(id) {
  const sm = allSalesmenList.find((x) => x.id === id);
  if (!sm) return;
  document.getElementById('edit-sm-id').value = sm.id;
  document.getElementById('salesman-modal-title').innerText = 'EDIT SALESMAN';
  document.getElementById('new-sm-name').value = sm.name || '';
  document.getElementById('new-sm-phone').value = sm.phone || '';
  document.getElementById('new-sm-commission').value = sm.commission_rate || 0;
  openModal('modal-add-salesman');
}

async function saveNewSalesman() {
  const val = (id) => document.getElementById(id).value;
  const name = val('new-sm-name').trim();
  if (!name) { alert('Please enter Salesman Name.'); return; }
  const editId = val('edit-sm-id');
  const payload = { name, phone: val('new-sm-phone'), commission_rate: parseFloat(val('new-sm-commission')) || 0 };
  try {
    if (editId) { await putJson(`/api/salesmen/${editId}`, payload); alert('Salesman updated successfully!'); }
    else { await postJson('/api/salesmen', payload); alert('Salesman created successfully!'); }
    closeModal('modal-add-salesman');
    loadSalesmen();
  } catch (err) { alert('Error saving salesman: ' + err.message); }
}

async function deleteSalesman(id) {
  const sm = allSalesmenList.find((x) => x.id === id);
  if (!confirm(`Delete salesman "${sm ? sm.name : id}"?`)) return;
  try {
    await deleteJson(`/api/salesmen/${id}`);
    loadSalesmen();
    alert('Salesman deleted successfully!');
  } catch (err) { alert(err.message); }
}

// ---------------- POS BILLING & CUSTOMER ENGINE ----------------
async function onPosCustomerChange() {
  const custSelect = document.getElementById('pos-customer');
  const viewLedgerBtn = document.getElementById('pos-view-ledger-btn');
  const typeDisplay = document.getElementById('pos-type-display');
  const typeHidden = document.getElementById('pos-type');
  const badge = document.getElementById('pos-inv-type-badge');
  const prevDisplay = document.getElementById('pos-prev-price-display');

  const custId = custSelect.value;
  if (custId) {
    if (viewLedgerBtn) viewLedgerBtn.style.display = 'inline-block';
    if (typeDisplay) typeDisplay.value = 'Sale Invoice';
    if (typeHidden) typeHidden.value = 'Sale';
    if (badge) { badge.innerText = 'SALE INVOICE'; badge.style.backgroundColor = '#006600'; }

    try {
      selectedCustomerPrevPrices = await api(`/api/customers/${custId}/previous-prices`);
      const custObj = allCustomersList.find((c) => String(c.id) === String(custId));
      if (prevDisplay) prevDisplay.innerHTML = `<span style="color:#000080; font-weight:bold;">${esc(custObj ? custObj.name : 'Party')} Selected</span>`;
    } catch (err) {
      selectedCustomerPrevPrices = {};
      if (prevDisplay) prevDisplay.innerText = 'History Load Error';
    }
  } else {
    if (viewLedgerBtn) viewLedgerBtn.style.display = 'none';
    if (typeDisplay) typeDisplay.value = 'Counter Sale';
    if (typeHidden) typeHidden.value = 'Counter';
    if (badge) { badge.innerText = 'COUNTER SALE'; badge.style.backgroundColor = '#000080'; }
    selectedCustomerPrevPrices = {};
    if (prevDisplay) prevDisplay.innerText = 'No Party Selected';
  }

  if (selectedMedicineForPos) {
    updatePosMedicineDetails(selectedMedicineForPos);
  }
}

async function openSelectedPartyLedger() {
  const custId = document.getElementById('pos-customer').value;
  if (!custId) { alert('Please select a Customer / Party first.'); return; }
  const cust = allCustomersList.find((c) => String(c.id) === String(custId));
  if (!cust) { alert('Selected Customer not found.'); return; }

  document.getElementById('modal-ledger-cust-name').innerText = `${cust.name} (${cust.code})`;
  document.getElementById('modal-ledger-cust-info').innerText = `Phone: ${cust.phone || 'N/A'} | Area: ${cust.area || 'N/A'}, ${cust.city || ''} | Credit Limit: ${money(cust.credit_limit)}`;
  document.getElementById('modal-ledger-cust-balance').innerText = money(cust.balance);

  const tbody = document.getElementById('modal-customer-ledger-tbody');
  tbody.innerHTML = emptyRow(6, 'Loading ledger statement...');
  openModal('modal-view-party-ledger');

  try {
    const rows = await api(`/api/ledger/customer/${custId}`);
    renderLedgerRows(tbody, rows);
  } catch (err) {
    tbody.innerHTML = emptyRow(6, 'Error loading ledger: ' + err.message);
  }
}

function printPartyLedgerFromModal() {
  const custId = document.getElementById('pos-customer').value;
  if (custId) {
    closeModal('modal-view-party-ledger');
    document.getElementById('ledger-cust-select').value = custId;
    openTab('customer_ledger');
    setTimeout(() => window.print(), 300);
  }
}

// ---------------- MEDICINE SEARCH & AUTOCOMPLETE ENGINE ----------------
function onMedicineSearchFocus() {
  const input = document.getElementById('pos-med-search');
  renderMedicineSearchDropdown(input.value);
}

function onMedicineSearchInput(e) {
  renderMedicineSearchDropdown(e.target.value);
}

function renderMedicineSearchDropdown(queryText) {
  const dropdown = document.getElementById('med-search-dropdown');
  const q = String(queryText || '').trim().toLowerCase();

  if (!allProductsList || allProductsList.length === 0) {
    dropdown.style.display = 'none';
    currentSearchMatches = [];
    return;
  }

  currentSearchMatches = allProductsList.filter((p) => {
    if (!q) return true;
    const name = String(p.name).toLowerCase();
    const code = String(p.code).toLowerCase();
    return name.startsWith(q) || name.includes(q) || code.startsWith(q) || code.includes(q);
  });

  if (currentSearchMatches.length === 0) {
    dropdown.innerHTML = '<div style="padding:8px; color:#800000; font-weight:bold; text-align:center;">No matching medicines found</div>';
    dropdown.style.display = 'block';
    searchSelectedIndex = -1;
    return;
  }

  // Highlight the FIRST match so pressing Enter selects the medicine at the top
  searchSelectedIndex = 0;

  dropdown.innerHTML = currentSearchMatches.map((p, idx) => {
    const isSelected = idx === searchSelectedIndex ? 'selected' : '';
    const packInfo = p.pack_size ? ` (${esc(p.pack_size)})` : '';

    return `
      <div class="search-dropdown-item ${isSelected}" onclick="selectMedicineFromSearch(${p.id})">
        <span style="font-weight:bold;">[<span class="item-code">${esc(p.code)}</span>] ${esc(p.name)}${packInfo}</span>
      </div>`;
  }).join('');

  dropdown.style.display = 'block';
  scrollSelectedSearchItemIntoView();
}

function scrollSelectedSearchItemIntoView() {
  const dropdown = document.getElementById('med-search-dropdown');
  const selectedEl = dropdown.querySelector('.search-dropdown-item.selected');
  if (selectedEl) {
    selectedEl.scrollIntoView({ block: 'nearest' });
  }
}

function onMedicineSearchKeydown(e) {
  const dropdown = document.getElementById('med-search-dropdown');
  if (dropdown.style.display === 'none' || currentSearchMatches.length === 0) {
    if (e.key === 'Enter') {
      e.preventDefault();
      addPosItem();
    }
    return;
  }

  if (e.key === 'ArrowDown') {
    e.preventDefault();
    searchSelectedIndex = (searchSelectedIndex + 1) % currentSearchMatches.length;
    updateSearchDropdownSelection();
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    searchSelectedIndex = (searchSelectedIndex - 1 + currentSearchMatches.length) % currentSearchMatches.length;
    updateSearchDropdownSelection();
  } else if (e.key === 'Enter') {
    e.preventDefault();
    if (searchSelectedIndex >= 0 && searchSelectedIndex < currentSearchMatches.length) {
      selectMedicineFromSearch(currentSearchMatches[searchSelectedIndex].id);
    }
  } else if (e.key === 'Escape') {
    dropdown.style.display = 'none';
  }
}

function updateSearchDropdownSelection() {
  const dropdown = document.getElementById('med-search-dropdown');
  const items = dropdown.querySelectorAll('.search-dropdown-item');
  items.forEach((item, idx) => {
    if (idx === searchSelectedIndex) {
      item.classList.add('selected');
    } else {
      item.classList.remove('selected');
    }
  });
  scrollSelectedSearchItemIntoView();
}

function selectMedicineFromSearch(prodId) {
  const prod = allProductsList.find((p) => Number(p.id) === Number(prodId));
  if (!prod) return;

  selectedMedicineForPos = prod;
  document.getElementById('pos-med-search').value = prod.name;
  document.getElementById('med-search-dropdown').style.display = 'none';

  updatePosMedicineDetails(prod);

  const rateInput = document.getElementById('pos-item-price');
  if (rateInput) {
    rateInput.focus();
    rateInput.select();
  }
}

function updatePosMedicineDetails(prod) {
  if (!prod) return;
  // Available Stock Box - Requirement 6
  const stockBox = document.getElementById('pos-stock-display');
  if (stockBox) {
    stockBox.innerText = `${prod.stock_qty} ${prod.unit || 'Box'}`;
    stockBox.style.color = prod.stock_qty <= prod.min_stock ? '#800000' : '#000080';
  }

  // Customer Previous Selling Price Flag - Requirement 7
  const prevDisplay = document.getElementById('pos-prev-price-display');
  const prev = selectedCustomerPrevPrices[prod.id];
  const rateInput = document.getElementById('pos-item-price');
  const batchInput = document.getElementById('pos-item-batch');

  if (prev) {
    if (prevDisplay) {
      prevDisplay.innerHTML = `<span style="color:#000080; font-weight:bold;">Flag: ${money(prev.rate)}</span><br><span style="font-size:9px; color:#555;">(${esc(prev.date)})</span>`;
      prevDisplay.style.background = '#e6ffe6';
    }
    if (rateInput) rateInput.value = Number(prev.rate).toFixed(2);
  } else {
    const custId = document.getElementById('pos-customer').value;
    if (prevDisplay) {
      prevDisplay.innerText = custId ? 'No Prev Purchase' : 'No Party Selected';
      prevDisplay.style.background = '#fff0f5';
    }
    if (rateInput) rateInput.value = Number(prod.retail_price).toFixed(2);
  }

  if (batchInput) {
    // Blank batch = earliest-expiry batch is deducted automatically (FIFO)
    batchInput.value = prod.current_batch || '';
  }
}

// Close search dropdown on click outside
document.addEventListener('click', (e) => {
  const searchInput = document.getElementById('pos-med-search');
  const dropdown = document.getElementById('med-search-dropdown');
  if (dropdown && searchInput && !searchInput.contains(e.target) && !dropdown.contains(e.target)) {
    dropdown.style.display = 'none';
  }
});

// Returns true when a line was added
function addPosItem() {
  if (!selectedMedicineForPos) {
    const q = (document.getElementById('pos-med-search').value || '').trim();
    if (q) {
      const match = allProductsList.find((p) =>
        String(p.name).toLowerCase() === q.toLowerCase() ||
        String(p.code).toLowerCase() === q.toLowerCase());
      if (match) selectedMedicineForPos = match;
    }
  }

  if (!selectedMedicineForPos) {
    alert('Please search and select a medicine item.');
    const searchInput = document.getElementById('pos-med-search');
    if (searchInput) searchInput.focus();
    return false;
  }

  const prod = selectedMedicineForPos;
  const rate = parseFloat(document.getElementById('pos-item-price').value);
  const batchNo = (document.getElementById('pos-item-batch').value || '').trim();
  const qty = parseInt(document.getElementById('pos-item-qty').value, 10);
  const bonus = parseInt(document.getElementById('pos-item-bonus').value, 10) || 0;
  const disc = parseFloat(document.getElementById('pos-item-disc').value) || 0;

  if (!(rate >= 0)) { alert('Please enter a valid rate.'); return false; }
  if (!(qty > 0)) { alert('Quantity must be at least 1.'); return false; }
  if (bonus < 0) { alert('Bonus cannot be negative.'); return false; }
  if (disc < 0 || disc > 100) { alert('Discount must be between 0 and 100 %.'); return false; }
  if (qtyInBill(prod.id) + qty + bonus > prod.stock_qty) {
    alert(`Not enough stock for ${prod.name}.\nAvailable: ${prod.stock_qty}, already in bill: ${qtyInBill(prod.id)}.`);
    return false;
  }

  const gross = rate * qty;
  const netLineTotal = gross - gross * (disc / 100);

  const existing = currentPosItems.find((i) => i.product_id === prod.id && i.rate === rate && (i.batch_no || '') === batchNo);
  if (existing) {
    existing.qty += qty;
    existing.bonus = (existing.bonus || 0) + bonus;
    existing.discount_per = disc; // newly entered discount applies to the merged line
    existing.net_total = existing.rate * existing.qty * (1 - existing.discount_per / 100);
  } else {
    currentPosItems.push({
      product_id: prod.id,
      product_name: prod.name,
      rate,
      batch_no: batchNo,
      qty,
      bonus,
      discount_per: disc,
      net_total: netLineTotal
    });
  }

  renderPosItems();

  selectedMedicineForPos = null;
  document.getElementById('pos-med-search').value = '';
  document.getElementById('pos-stock-display').innerText = '--';
  const prevDisplay = document.getElementById('pos-prev-price-display');
  const custId = document.getElementById('pos-customer').value;
  if (prevDisplay) prevDisplay.innerText = custId ? 'Party Selected' : 'No Party Selected';
  document.getElementById('pos-item-price').value = '0.00';
  document.getElementById('pos-item-batch').value = '';
  document.getElementById('pos-item-qty').value = '1';
  document.getElementById('pos-item-disc').value = '0';
  document.getElementById('pos-item-bonus').value = '0';

  const searchInput = document.getElementById('pos-med-search');
  if (searchInput) searchInput.focus();
  return true;
}

// INLINE TABLE EDITING & RENDERING (NO EDIT BUTTON REQUIRED)
function renderPosItems() {
  const tbody = document.getElementById('pos-items-tbody');
  if (!tbody) return;

  if (currentPosItems.length === 0) {
    tbody.innerHTML = emptyRow(9, 'No items added to current sale invoice.');
  } else {
    // Header columns: S.No | Product Title | Rate (Rs) | Batch No | Qty | Bonus | Disc % | Net Amount (Rs) | Action
    tbody.innerHTML = currentPosItems.map((item, index) => `
      <tr>
        <td style="text-align:center;">${index + 1}</td>
        <td>
          <input type="text" class="inline-edit-input" value="${esc(item.product_name)}" oninput="updatePosItemInline(${index}, 'product_name', this.value)">
        </td>
        <td>
          <input type="number" step="0.01" min="0" class="inline-edit-input" value="${item.rate}" oninput="updatePosItemInline(${index}, 'rate', this.value)">
        </td>
        <td>
          <input type="text" class="inline-edit-input" value="${esc(item.batch_no || '')}" placeholder="FIFO Auto" oninput="updatePosItemInline(${index}, 'batch_no', this.value)">
        </td>
        <td>
          <input type="number" min="1" class="inline-edit-input" id="pos-qty-${index}" value="${item.qty}" oninput="updatePosItemInline(${index}, 'qty', this.value)">
        </td>
        <td>
          <input type="number" min="0" class="inline-edit-input" id="pos-bonus-${index}" value="${item.bonus || 0}" oninput="updatePosItemInline(${index}, 'bonus', this.value)">
        </td>
        <td>
          <input type="number" min="0" max="100" class="inline-edit-input" value="${item.discount_per}" oninput="updatePosItemInline(${index}, 'discount_per', this.value)">
        </td>
        <td id="pos-item-net-${index}" style="font-weight:bold; text-align:right;">${money(item.net_total)}</td>
        <td style="text-align:center;">
          <button class="btn btn-danger" style="padding:1px 6px; font-weight:bold; font-size:10px;" title="Delete Item" onclick="removePosItem(${index})">X</button>
        </td>
      </tr>`).join('');
  }
  calculatePosTotals();
}

function updatePosItemInline(index, field, value) {
  const item = currentPosItems[index];
  if (!item) return;

  if (field === 'product_name') {
    item.product_name = value;
  } else if (field === 'rate') {
    item.rate = Math.max(0, parseFloat(value) || 0);
  } else if (field === 'batch_no') {
    item.batch_no = value;
  } else if (field === 'qty' || field === 'bonus') {
    const prod = allProductsList.find((p) => p.id === item.product_id);
    const wanted = field === 'qty' ? Math.max(1, parseInt(value, 10) || 1) : Math.max(0, parseInt(value, 10) || 0);
    item[field] = wanted;
    // Clamp to available stock right away instead of letting the whole bill fail at save
    if (prod && qtyInBill(item.product_id) > prod.stock_qty) {
      const excess = qtyInBill(item.product_id) - prod.stock_qty;
      item[field] = Math.max(field === 'qty' ? 1 : 0, wanted - excess);
      const input = document.getElementById(field === 'qty' ? `pos-qty-${index}` : `pos-bonus-${index}`);
      if (input) input.value = item[field];
      alert(`Stock limit for ${prod.name}: available ${prod.stock_qty}. Quantity adjusted to what is in stock.`);
    }
  } else if (field === 'discount_per') {
    item.discount_per = Math.min(Math.max(parseFloat(value) || 0, 0), 100);
  }

  const gross = item.rate * item.qty;
  item.net_total = gross - gross * (item.discount_per / 100);

  const netTd = document.getElementById(`pos-item-net-${index}`);
  if (netTd) netTd.innerText = money(item.net_total);

  calculatePosTotals();
}

function removePosItem(index) {
  currentPosItems.splice(index, 1);
  renderPosItems();
}

function posTotals() {
  let gross = 0;
  let net = 0;
  currentPosItems.forEach((item) => { gross += item.rate * item.qty; net += item.net_total; });
  return { gross, net, disc: gross - net };
}

function calculatePosTotals() {
  const t = posTotals();
  document.getElementById('pos-gross').innerText = money(t.gross);
  document.getElementById('pos-discount').innerText = money(t.disc);
  document.getElementById('pos-net').innerText = money(t.net);
  calculatePosChange();
}

function calculatePosChange() {
  const { net } = posTotals();
  const paid = parseFloat(document.getElementById('pos-paid').value) || 0;
  document.getElementById('pos-change').innerText = money(Math.max(0, paid - net));
}

function clearPosBill() {
  currentPosItems = [];
  selectedMedicineForPos = null;
  renderPosItems();
  const searchInput = document.getElementById('pos-med-search');
  if (searchInput) searchInput.value = '';
  const stockDisplay = document.getElementById('pos-stock-display');
  if (stockDisplay) stockDisplay.innerText = '--';
  const paid = document.getElementById('pos-paid');
  if (paid) paid.value = '0';
}

async function saveAndPrintPosBill(printType) {
  if (currentPosItems.length === 0) { alert('Bill is empty. Please add items.'); return; }

  const custSelect = document.getElementById('pos-customer');
  const custId = custSelect.value;
  const custName = custId ? (allCustomersList.find((c) => String(c.id) === custId) || {}).name || 'Customer' : 'Cash Customer';

  const smSelect = document.getElementById('pos-salesman');
  const smId = smSelect.value;
  const smName = smId ? smSelect.options[smSelect.selectedIndex].text : '';

  const saleType = document.getElementById('pos-type').value;
  const payMode = document.getElementById('pos-payment-mode').value;
  const { net } = posTotals();
  const received = parseFloat(document.getElementById('pos-paid').value) || 0;

  // Cash sale: full amount is collected (received box is only for change calculation).
  // Credit sale: only the received amount is paid, rest goes to the customer's balance.
  let paidAmount;
  if (payMode === 'Cash') {
    if (received > 0 && received + 0.0001 < net) {
      alert(`Cash received (${money(received)}) is less than the bill (${money(net)}).\nChange Payment Mode to "Credit Account" to keep the remaining amount on the customer's account.`);
      return;
    }
    paidAmount = net;
  } else {
    if (!custId) { alert('Credit sale needs a registered customer. Please select a customer.'); return; }
    paidAmount = Math.min(received, net);
    // Credit-limit warning (warn only, the cashier/admin can still proceed)
    const cust = allCustomersList.find((c) => String(c.id) === String(custId));
    const due = net - paidAmount;
    if (cust && Number(cust.credit_limit) > 0 && Number(cust.balance) + due > Number(cust.credit_limit)) {
      const ok = confirm(`Credit limit warning!\n\n${cust.name} ka current balance: ${money(cust.balance)}\nIs bill ka udhaar: ${money(due)}\nCredit limit: ${money(cust.credit_limit)}\n\nLimit se zyada ho jayega. Phir bhi bill save karun?`);
      if (!ok) return;
    }
  }

  try {
    const result = await postJson('/api/sales', {
      customer_id: custId || null,
      customer_name: custName,
      salesman_id: smId || null,
      salesman_name: smName,
      type: saleType,
      items: currentPosItems,
      paid_amount: paidAmount,
      payment_mode: payMode
    });
    triggerInvoicePrint(result.invoice_no, custName, payMode, result.items || currentPosItems,
      result.gross, result.discount, result.net, printType, localDate(), result.paid, result.due);
    clearPosBill();
    loadProducts();
    loadCustomers();
  } catch (err) { alert('Error saving invoice: ' + err.message); }
}

function triggerInvoicePrint(invNo, customer, payment, items, gross, disc, net, printType, date, paid, due) {
  document.getElementById('print-inv-no').innerText = invNo;
  document.getElementById('print-date').innerText = date || localDate();
  document.getElementById('print-customer').innerText = customer;
  document.getElementById('print-payment').innerText = payment;
  document.getElementById('print-items-tbody').innerHTML = items.map((item) => `
    <tr>
      <td>${esc(item.product_name)}</td>
      <td>${esc(item.batch_no || '-')}</td>
      <td>${esc(item.expiry_date || '-')}</td>
      <td>${esc(item.qty)}</td>
      <td>${esc(item.bonus || 0)}</td>
      <td>${money(item.rate)}</td>
      <td>${esc(item.discount_per || 0)}%</td>
      <td>${money(item.net_total)}</td>
    </tr>`).join('');
  document.getElementById('print-gross').innerText = money(gross);
  document.getElementById('print-discount').innerText = money(disc);
  document.getElementById('print-net').innerText = money(net);
  document.getElementById('print-paid').innerText = money(paid === undefined ? net : paid);
  document.getElementById('print-due').innerText = money(due || 0);

  const area = document.getElementById('printable-area');
  area.classList.toggle('thermal', printType === 'Thermal');
  document.body.classList.add('printing-invoice');
  window.print();
  clearPrintMode();
}

// ---------------- SALE RETURNS (WAPSI) ----------------
function setupReturnForm() {
  const sel = document.getElementById('ret-item-select');
  if (sel) {
    sel.addEventListener('change', () => {
      const prod = allProductsList.find((p) => String(p.id) === sel.value);
      if (prod) document.getElementById('ret-item-price').value = Number(prod.retail_price).toFixed(2);
    });
  }
  const pretSel = document.getElementById('pret-item-select');
  if (pretSel) {
    pretSel.addEventListener('change', () => {
      const prod = allProductsList.find((p) => String(p.id) === pretSel.value);
      if (prod) document.getElementById('pret-item-price').value = Number(prod.purchase_rate).toFixed(2);
    });
  }
}

function addReturnItem() {
  const prodId = document.getElementById('ret-item-select').value;
  const prod = allProductsList.find((p) => String(p.id) === prodId);
  if (!prod) { alert('Please select a product.'); return; }
  const rate = parseFloat(document.getElementById('ret-item-price').value);
  const qty = parseInt(document.getElementById('ret-item-qty').value, 10);
  const disc = parseFloat(document.getElementById('ret-item-disc').value) || 0;
  if (!(rate >= 0)) { alert('Please enter a valid rate.'); return; }
  if (!(qty > 0)) { alert('Quantity must be at least 1.'); return; }
  if (disc < 0 || disc > 100) { alert('Discount must be between 0 and 100 %.'); return; }

  currentReturnItems.push({
    product_id: prod.id,
    product_name: prod.name,
    batch_no: document.getElementById('ret-item-batch').value.trim(),
    rate, qty, discount_per: disc,
    net_total: rate * qty * (1 - disc / 100)
  });
  renderReturnItems();
  document.getElementById('ret-item-select').value = '';
  document.getElementById('ret-item-batch').value = '';
  document.getElementById('ret-item-price').value = '0.00';
  document.getElementById('ret-item-qty').value = '1';
  document.getElementById('ret-item-disc').value = '0';
}

function removeReturnItem(idx) {
  currentReturnItems.splice(idx, 1);
  renderReturnItems();
}

function renderReturnItems() {
  const tbody = document.getElementById('ret-items-tbody');
  if (!tbody) return;
  let gross = 0, net = 0;
  currentReturnItems.forEach((i) => { gross += i.rate * i.qty; net += i.net_total; });
  document.getElementById('ret-gross').innerText = money(gross);
  document.getElementById('ret-discount').innerText = money(gross - net);
  document.getElementById('ret-net').innerText = money(net);
  if (currentReturnItems.length === 0) { tbody.innerHTML = emptyRow(8, 'No return items added.'); return; }
  tbody.innerHTML = currentReturnItems.map((item, idx) => `
    <tr>
      <td style="text-align:center;">${idx + 1}</td>
      <td>${esc(item.product_name)}</td>
      <td>${esc(item.batch_no || '-')}</td>
      <td>${money(item.rate)}</td>
      <td>${item.qty}</td>
      <td>${item.discount_per}%</td>
      <td style="font-weight:bold; text-align:right;">${money(item.net_total)}</td>
      <td style="text-align:center;"><button class="btn btn-danger" style="padding:1px 6px; font-size:10px;" onclick="removeReturnItem(${idx})">X</button></td>
    </tr>`).join('');
}

function clearReturnBill() {
  currentReturnItems = [];
  renderReturnItems();
}

async function saveSaleReturn() {
  if (currentReturnItems.length === 0) { alert('No return items added.'); return; }
  const custSelect = document.getElementById('ret-customer');
  const custId = custSelect.value;
  const refundMode = document.getElementById('ret-refund-mode').value;
  if (refundMode === 'Account' && !custId) {
    alert('Account adjustment ke liye customer select karna lazmi hai, ya Refund Mode "Cash Refund" kar dein.');
    return;
  }
  const custName = custId ? (allCustomersList.find((c) => String(c.id) === custId) || {}).name || 'Customer' : 'Cash Customer';
  try {
    const result = await postJson('/api/sale-returns', {
      customer_id: custId || null,
      customer_name: custName,
      invoice_ref: document.getElementById('ret-inv-ref').value.trim(),
      refund_mode: refundMode,
      items: currentReturnItems
    });
    alert(`Sale Return ${result.return_no} saved.\nReturn Amount: ${money(result.net)} (${refundMode === 'Cash' ? 'Cash refund' : 'Customer account adjusted'})\nStock wapas add ho gaya hai.`);
    currentReturnItems = [];
    renderReturnItems();
    document.getElementById('ret-inv-ref').value = '';
    loadProducts();
    loadCustomers();
  } catch (err) { alert('Error saving sale return: ' + err.message); }
}

// ---------------- PURCHASE RETURNS (SUPPLIER KO WAPSI) ----------------
function addPurchaseReturnItem() {
  const prodId = document.getElementById('pret-item-select').value;
  const prod = allProductsList.find((p) => String(p.id) === prodId);
  if (!prod) { alert('Please select a product.'); return; }
  const rate = parseFloat(document.getElementById('pret-item-price').value);
  const qty = parseInt(document.getElementById('pret-item-qty').value, 10);
  const disc = parseFloat(document.getElementById('pret-item-disc').value) || 0;
  if (!(rate >= 0)) { alert('Please enter a valid rate.'); return; }
  if (!(qty > 0)) { alert('Quantity must be at least 1.'); return; }
  if (qty > prod.stock_qty) { alert(`Stock sirf ${prod.stock_qty} hai, ${qty} wapas nahi ho sakta.`); return; }
  if (disc < 0 || disc > 100) { alert('Discount must be between 0 and 100 %.'); return; }

  currentPurchaseReturnItems.push({
    product_id: prod.id,
    product_name: prod.name,
    batch_no: document.getElementById('pret-item-batch').value.trim(),
    rate, qty, discount_per: disc,
    net_total: rate * qty * (1 - disc / 100)
  });
  renderPurchaseReturnItems();
  document.getElementById('pret-item-select').value = '';
  document.getElementById('pret-item-batch').value = '';
  document.getElementById('pret-item-price').value = '0.00';
  document.getElementById('pret-item-qty').value = '1';
  document.getElementById('pret-item-disc').value = '0';
}

function removePurchaseReturnItem(idx) {
  currentPurchaseReturnItems.splice(idx, 1);
  renderPurchaseReturnItems();
}

function renderPurchaseReturnItems() {
  const tbody = document.getElementById('pret-items-tbody');
  if (!tbody) return;
  let gross = 0, net = 0;
  currentPurchaseReturnItems.forEach((i) => { gross += i.rate * i.qty; net += i.net_total; });
  document.getElementById('pret-gross').innerText = money(gross);
  document.getElementById('pret-discount').innerText = money(gross - net);
  document.getElementById('pret-net').innerText = money(net);
  if (currentPurchaseReturnItems.length === 0) { tbody.innerHTML = emptyRow(8, 'No return items added.'); return; }
  tbody.innerHTML = currentPurchaseReturnItems.map((item, idx) => `
    <tr>
      <td style="text-align:center;">${idx + 1}</td>
      <td>${esc(item.product_name)}</td>
      <td>${esc(item.batch_no || '-')}</td>
      <td>${money(item.rate)}</td>
      <td>${item.qty}</td>
      <td>${item.discount_per}%</td>
      <td style="font-weight:bold; text-align:right;">${money(item.net_total)}</td>
      <td style="text-align:center;"><button class="btn btn-danger" style="padding:1px 6px; font-size:10px;" onclick="removePurchaseReturnItem(${idx})">X</button></td>
    </tr>`).join('');
}

function clearPurchaseReturnBill() {
  currentPurchaseReturnItems = [];
  renderPurchaseReturnItems();
}

async function savePurchaseReturn() {
  if (currentPurchaseReturnItems.length === 0) { alert('No return items added.'); return; }
  const suppId = document.getElementById('pret-supplier').value;
  const refundMode = document.getElementById('pret-refund-mode').value;
  if (refundMode === 'Account' && !suppId) {
    alert('Account adjustment ke liye supplier select karna lazmi hai, ya Refund Mode "Cash Refund" kar dein.');
    return;
  }
  const suppName = suppId ? (allSuppliersList.find((s) => String(s.id) === suppId) || {}).name || 'Supplier' : 'Supplier';
  try {
    const result = await postJson('/api/purchase-returns', {
      supplier_id: suppId || null,
      supplier_name: suppName,
      invoice_ref: document.getElementById('pret-inv-ref').value.trim(),
      refund_mode: refundMode,
      items: currentPurchaseReturnItems
    });
    alert(`Purchase Return ${result.return_no} saved.\nReturn Amount: ${money(result.net)} (${refundMode === 'Cash' ? 'Cash refund' : 'Supplier payable adjusted'})\nStock kam ho gaya hai.`);
    currentPurchaseReturnItems = [];
    renderPurchaseReturnItems();
    document.getElementById('pret-inv-ref').value = '';
    loadProducts();
    loadSuppliers();
  } catch (err) { alert('Error saving purchase return: ' + err.message); }
}

// ---------------- CREDIT / DEBIT NOTES ----------------
function loadNoteParties(prefix) {
  const type = document.getElementById(prefix + '-party-type').value;
  const list = type === 'Supplier' ? allSuppliersList : allCustomersList;
  fillSelect(prefix + '-party', 'Select ' + type, list, (p) => `${p.name} - Balance: Rs ${Number(p.balance).toFixed(2)}`);
}

async function postNote(type) {
  const prefix = type === 'Credit Note' ? 'cn' : 'dn';
  const partyType = document.getElementById(prefix + '-party-type').value;
  const partyId = document.getElementById(prefix + '-party').value;
  const amount = parseFloat(document.getElementById(prefix + '-amount').value);
  const narration = document.getElementById(prefix + '-narration').value.trim();
  if (!partyId) { alert(`Please select a ${partyType.toLowerCase()}.`); return; }
  if (!(amount > 0)) { alert('Amount must be greater than 0.'); return; }
  try {
    const r = await postJson('/api/vouchers', { type, party_type: partyType, party_id: Number(partyId), amount, narration });
    alert(`${type} ${r.voucher_no} posted successfully!\nParty ke ledger me entry aa gayi hai.`);
    document.getElementById(prefix + '-amount').value = '0.00';
    document.getElementById(prefix + '-narration').value = '';
    loadCustomers();
    loadSuppliers().then(() => loadNoteParties(prefix));
  } catch (err) { alert(`Error posting ${type}: ` + err.message); }
}

// ---------------- STOCK LEDGER / CASH BOOK / STATEMENTS ----------------
async function loadStockLedger() {
  const tbody = document.getElementById('stock-ledger-tbody');
  const summary = document.getElementById('stock-ledger-summary');
  const prodId = document.getElementById('stock-ledger-product').value;
  if (!prodId) { alert('Please select a product.'); return; }
  const from = document.getElementById('stock-ledger-from').value;
  const to = document.getElementById('stock-ledger-to').value;
  const qs = (from || to) ? `?from=${from}&to=${to}` : '';
  try {
    const r = await api(`/api/reports/stock-ledger/${prodId}${qs}`);
    summary.innerHTML = `<strong>${esc(r.product.name)}</strong> (${esc(r.product.code)}) &nbsp; Opening Stock: <strong>${r.opening_stock}</strong> &nbsp; Closing Stock: <strong>${r.closing_stock}</strong> &nbsp; Current Stock: <strong>${r.product.stock_qty}</strong>`;
    if (!r.rows.length) { tbody.innerHTML = emptyRow(6, 'No stock movement in this period.'); return; }
    tbody.innerHTML = r.rows.map((m) => `
      <tr>
        <td>${esc(m.date)}</td><td>${esc(m.ref)}</td><td>${esc(m.batch_no || '-')}</td>
        <td>${m.in_qty || ''}</td><td>${m.out_qty || ''}</td>
        <td style="font-weight:bold;">${m.balance}</td>
      </tr>`).join('');
  } catch (err) { tbody.innerHTML = emptyRow(6, 'Error: ' + err.message); }
}

async function loadCashBook() {
  const tbody = document.getElementById('cashbook-tbody');
  if (!tbody) return;
  const from = (document.getElementById('cashbook-from') || {}).value || '';
  const to = (document.getElementById('cashbook-to') || {}).value || '';
  const qs = (from || to) ? `?from=${from}&to=${to}` : '';
  try {
    const r = await api('/api/reports/cash-book' + qs);
    document.getElementById('cashbook-summary').innerHTML =
      `Opening Balance: <strong>${money(r.opening)}</strong> &nbsp; Total Cash In: <strong style="color:#006600;">${money(r.total_in)}</strong> &nbsp; Total Cash Out: <strong style="color:#800000;">${money(r.total_out)}</strong> &nbsp; Closing Balance: <strong>${money(r.closing)}</strong>`;
    if (!r.rows.length) { tbody.innerHTML = emptyRow(6, 'No cash entries in this period.'); return; }
    tbody.innerHTML = r.rows.map((e) => `
      <tr>
        <td>${esc(e.date)}</td><td>${esc(e.ref)}</td><td>${esc(e.description)}</td>
        <td>${e.cash_in ? money(e.cash_in) : ''}</td>
        <td>${e.cash_out ? money(e.cash_out) : ''}</td>
        <td style="font-weight:bold;">${money(e.balance)}</td>
      </tr>`).join('');
  } catch (err) { tbody.innerHTML = emptyRow(6, 'Error: ' + err.message); }
}

async function loadSalesmanStatement() {
  const tbody = document.getElementById('sm-statement-tbody');
  const smId = document.getElementById('sm-statement-select').value;
  if (!smId) { alert('Please select a salesman.'); return; }
  const from = document.getElementById('sm-statement-from').value;
  const to = document.getElementById('sm-statement-to').value;
  const qs = (from || to) ? `?from=${from}&to=${to}` : '';
  try {
    const r = await api(`/api/reports/salesman-statement/${smId}${qs}`);
    document.getElementById('sm-statement-summary').innerHTML =
      `<strong>${esc(r.salesman.name)}</strong> (Commission ${esc(r.salesman.commission_rate)}%) &nbsp; Invoices: <strong>${r.invoice_count}</strong> &nbsp; Total Sales: <strong>${money(r.total_sales)}</strong> &nbsp; Commission Earned: <strong>${money(r.commission_earned)}</strong> &nbsp; Commission Paid: <strong>${money(r.commission_paid)}</strong> &nbsp; Balance Payable: <strong style="color:#800000;">${money(r.commission_balance)}</strong>`;
    const invRows = r.invoices.map((i) => `
      <tr><td>${esc(i.date)}</td><td>${esc(i.invoice_no)}</td><td>${esc(i.customer_name)}</td><td>Sale (${esc(i.type)})</td><td>${money(i.net_amount)}</td></tr>`).join('');
    const payRows = r.payments.map((p) => `
      <tr><td>${esc(p.date)}</td><td>${esc(p.voucher_no)}</td><td>${esc(p.narration || '')}</td><td>Commission Payment</td><td>${money(p.amount)}</td></tr>`).join('');
    tbody.innerHTML = (invRows + payRows) || emptyRow(5, 'No sales or commission payments in this period.');
  } catch (err) { tbody.innerHTML = emptyRow(5, 'Error: ' + err.message); }
}

async function payCommission() {
  const smId = document.getElementById('sm-statement-select').value;
  if (!smId) { alert('Please select a salesman first.'); return; }
  const amount = parseFloat(document.getElementById('sm-commission-amount').value);
  if (!(amount > 0)) { alert('Commission amount must be greater than 0.'); return; }
  try {
    const r = await postJson('/api/vouchers', {
      type: 'Commission Payment', party_id: Number(smId), amount,
      narration: document.getElementById('sm-commission-narration').value.trim() || 'Commission paid'
    });
    alert(`Commission payment ${r.voucher_no} posted successfully!`);
    document.getElementById('sm-commission-amount').value = '0.00';
    document.getElementById('sm-commission-narration').value = '';
    loadSalesmanStatement();
  } catch (err) { alert('Error paying commission: ' + err.message); }
}

async function loadPartyBalances() {
  try {
    const r = await api('/api/reports/party-balances');
    document.getElementById('party-balances-summary').innerHTML =
      `Total Receivable (customers se lena): <strong style="color:#006600;">${money(r.total_receivable)}</strong> &nbsp; Total Payable (suppliers ko dena): <strong style="color:#800000;">${money(r.total_payable)}</strong>`;
    const ct = document.getElementById('party-cust-tbody');
    ct.innerHTML = r.customers.length ? r.customers.map((c) => `
      <tr><td><strong>${esc(c.code)}</strong></td><td>${esc(c.name)}</td><td>${esc(c.city || 'N/A')}</td><td>${esc(c.phone || 'N/A')}</td>
      <td style="font-weight:bold; color:${c.balance > 0 ? '#800000' : '#000'}">${money(c.balance)}</td></tr>`).join('')
      : emptyRow(5, 'No customers registered.');
    const st = document.getElementById('party-supp-tbody');
    st.innerHTML = r.suppliers.length ? r.suppliers.map((s) => `
      <tr><td><strong>${esc(s.code)}</strong></td><td>${esc(s.name)}</td><td>${esc(s.phone || 'N/A')}</td>
      <td style="font-weight:bold; color:${s.balance > 0 ? '#800000' : '#000'}">${money(s.balance)}</td></tr>`).join('')
      : emptyRow(4, 'No suppliers registered.');
  } catch (err) { console.error('Error loading party balances:', err); }
}

// ---------------- PURCHASES ----------------
function loadPurchasesData() {
  loadSuppliers();
  loadProducts();
}

function setupPurchaseForm() {
  const sel = document.getElementById('pur-item-select');
  if (!sel) return;
  sel.addEventListener('change', () => {
    const prod = allProductsList.find((p) => String(p.id) === sel.value);
    if (prod) document.getElementById('pur-rate').value = Number(prod.purchase_rate).toFixed(2);
  });
}

function addPurchaseLine() {
  const prodId = document.getElementById('pur-item-select').value;
  const prod = allProductsList.find((p) => String(p.id) === prodId);
  if (!prod) { alert('Please select a product.'); return; }

  const rate = parseFloat(document.getElementById('pur-rate').value);
  const qty = parseInt(document.getElementById('pur-qty').value, 10);
  const bonus = parseInt(document.getElementById('pur-bonus').value, 10) || 0;
  if (!(rate >= 0)) { alert('Please enter a valid trade price.'); return; }
  if (!(qty > 0)) { alert('Quantity must be at least 1.'); return; }
  if (bonus < 0) { alert('Bonus cannot be negative.'); return; }

  currentPurchaseItems.push({
    product_id: prod.id,
    product_name: prod.name,
    batch_no: document.getElementById('pur-batch').value.trim(),
    expiry_date: document.getElementById('pur-exp').value,
    rate,
    qty,
    bonus,
    net_total: rate * qty
  });
  renderPurchaseItems();

  document.getElementById('pur-item-select').value = '';
  document.getElementById('pur-batch').value = '';
  document.getElementById('pur-exp').value = '';
  document.getElementById('pur-rate').value = '0.00';
  document.getElementById('pur-qty').value = '1';
  document.getElementById('pur-bonus').value = '0';
}

function removePurchaseItem(idx) {
  currentPurchaseItems.splice(idx, 1);
  renderPurchaseItems();
}

function renderPurchaseItems() {
  const tbody = document.getElementById('pur-items-tbody');
  const totalEl = document.getElementById('pur-total');
  const grossEl = document.getElementById('pur-gross');
  if (!tbody) return;
  const gross = currentPurchaseItems.reduce((s, i) => s + i.net_total, 0);
  const discount = Math.min(Math.max(0, parseFloat((document.getElementById('pur-discount') || {}).value) || 0), gross);
  if (grossEl) grossEl.innerText = money(gross);
  if (totalEl) totalEl.innerText = money(gross - discount);
  if (currentPurchaseItems.length === 0) { tbody.innerHTML = emptyRow(9, 'No receiving items added.'); return; }
  tbody.innerHTML = currentPurchaseItems.map((item, idx) => `
    <tr>
      <td>${idx + 1}</td>
      <td><strong>${esc(item.product_name)}</strong></td>
      <td>${esc(item.batch_no || '(auto)')}</td>
      <td>${esc(item.expiry_date || '-')}</td>
      <td>${money(item.rate)}</td>
      <td>${item.qty}</td>
      <td>${item.bonus}</td>
      <td>${money(item.net_total)}</td>
      <td><button class="btn btn-danger" style="padding:1px 5px;" onclick="removePurchaseItem(${idx})">X</button></td>
    </tr>`).join('');
}

async function savePurchase() {
  if (!requireAdmin('Purchase entry')) return;
  if (currentPurchaseItems.length === 0) { alert('No items to receive.'); return; }

  const suppSelect = document.getElementById('pur-supplier');
  const suppId = suppSelect.value;
  const suppName = suppId ? suppSelect.options[suppSelect.selectedIndex].text : '';
  const paidRaw = document.getElementById('pur-paid').value;

  try {
    const result = await postJson('/api/purchases', {
      supplier_id: suppId || null,
      supplier_name: suppName,
      invoice_no: document.getElementById('pur-inv-no').value.trim(),
      items: currentPurchaseItems,
      discount_amount: parseFloat(document.getElementById('pur-discount').value) || 0,
      paid_amount: paidRaw === '' ? undefined : parseFloat(paidRaw)
    });
    alert(`Purchase ${result.purchase_no} saved.\nGross: ${money(result.gross)}  Discount: ${money(result.discount)}  Net: ${money(result.net)}\nPaid: ${money(result.paid)}  Payable: ${money(result.due)}`);
    currentPurchaseItems = [];
    document.getElementById('pur-discount').value = '0';
    renderPurchaseItems();
    document.getElementById('pur-inv-no').value = '';
    document.getElementById('pur-paid').value = '';
    loadProducts();
    loadSuppliers();
  } catch (err) { alert('Error saving purchase: ' + err.message); }
}

// ---------------- CASH VOUCHERS ----------------
async function postVoucher(type) {
  const prefix = type === 'Receipt' ? 'crv' : 'cpv';
  if (type === 'Payment' && !requireAdmin('Cash Payment Voucher')) return;
  const partyId = document.getElementById(`${prefix}-party`).value;
  const amount = parseFloat(document.getElementById(`${prefix}-amount`).value) || 0;
  const narration = document.getElementById(`${prefix}-narration`).value.trim();

  if (!partyId) { alert(type === 'Receipt' ? 'Please select a customer.' : 'Please select a supplier.'); return; }
  if (!(amount > 0)) { alert('Amount must be greater than 0.'); return; }

  try {
    const result = await postJson('/api/vouchers', { type, party_id: partyId, amount, narration });
    alert(`${result.voucher_no} posted. Amount: ${money(amount)}`);
    document.getElementById(`${prefix}-amount`).value = '0.00';
    document.getElementById(`${prefix}-narration`).value = '';
    loadCustomers();
    loadSuppliers();
  } catch (err) { alert('Error posting voucher: ' + err.message); }
}

// ---------------- REPORTS ----------------
async function loadStockReport() {
  try {
    const products = await api('/api/products');
    const tbody = document.getElementById('stock-report-tbody');
    if (!tbody) return;
    if (!products.length) { tbody.innerHTML = emptyRow(9, 'No products.'); return; }
    let totalValue = 0;
    tbody.innerHTML = products.map((p) => {
      const stockVal = p.stock_qty * p.purchase_rate;
      totalValue += stockVal;
      return `
        <tr>
          <td><strong>${esc(p.code)}</strong></td>
          <td>${esc(p.name)}</td>
          <td>${esc(p.company_name || 'N/A')}</td>
          <td>${esc(p.stock_qty)}</td>
          <td>${esc(p.min_stock)}</td>
          <td>${money(p.purchase_rate)}</td>
          <td>${money(p.retail_price)}</td>
          <td>${money(stockVal)}</td>
          <td>${p.stock_qty <= p.min_stock ? '<span style="color:#800000; font-weight:bold;">Low Stock Alert</span>' : 'OK'}</td>
        </tr>`;
    }).join('') + `<tr style="font-weight:bold; background:#e1e1e1;"><td colspan="7">TOTAL STOCK VALUE (at cost)</td><td>${money(totalValue)}</td><td></td></tr>`;
  } catch (err) { console.error('Error loading stock report:', err); }
}

async function loadStockRegister() {
  const tbody = document.getElementById('stock-register-tbody');
  if (!tbody) return;
  try {
    const rows = await api('/api/reports/stock-register');
    tbody.innerHTML = rows.length ? rows.map((r) => `
      <tr>
        <td>${esc(r.date)}</td>
        <td>${esc(r.product_name)}</td>
        <td>${esc(r.type)}</td>
        <td>${r.in_qty || ''}</td>
        <td>${r.out_qty || ''}</td>
      </tr>`).join('') : emptyRow(5, 'No stock movements yet (no purchases or sales recorded).');
  } catch (err) { tbody.innerHTML = emptyRow(5, 'Error: ' + err.message); }
}

async function loadDailySales() {
  const tbody = document.getElementById('daily-sales-tbody');
  if (!tbody) return;
  const dateInput = document.getElementById('daily-sales-date');
  if (dateInput && !dateInput.value) dateInput.value = localDate();
  const day = (dateInput && dateInput.value) || localDate();
  try {
    const sales = await api(`/api/sales?date=${day}`);
    if (sales.length === 0) { tbody.innerHTML = emptyRow(7, `No sales recorded on ${day}.`); return; }
    let gross = 0, disc = 0, net = 0, cash = 0, due = 0;
    sales.forEach((s) => {
      gross += s.gross_amount; disc += s.discount_amount; net += s.net_amount;
      cash += s.paid_amount; due += s.due_amount;
    });
    tbody.innerHTML = `
      <tr>
        <td>${day}</td>
        <td>${sales.length} Invoices</td>
        <td>${money(gross)}</td>
        <td>${money(disc)}</td>
        <td style="font-weight:bold;">${money(net)}</td>
        <td style="font-weight:bold; color:#006600;">${money(cash)}</td>
        <td style="font-weight:bold; color:#800000;">${money(due)}</td>
      </tr>`;
  } catch (err) { tbody.innerHTML = emptyRow(7, 'Error: ' + err.message); }
}

async function loadSalesmanPerf() {
  const tbody = document.getElementById('salesman-perf-tbody');
  if (!tbody) return;
  try {
    const rows = await api('/api/reports/salesmen');
    tbody.innerHTML = rows.length ? rows.map((r) => `
      <tr>
        <td>${esc(r.code)}</td>
        <td>${esc(r.name)}</td>
        <td>${r.invoices}</td>
        <td>${money(r.total_sales)}</td>
        <td>${money(r.total_sales * (r.commission_rate || 0) / 100)}</td>
      </tr>`).join('') : emptyRow(5, 'No salesmen registered.');
  } catch (err) { tbody.innerHTML = emptyRow(5, 'Error: ' + err.message); }
}

async function loadProfitLoss() {
  const tbody = document.getElementById('pl-tbody');
  if (!tbody) return;
  const from = (document.getElementById('pl-from') || {}).value || '';
  const to = (document.getElementById('pl-to') || {}).value || '';
  const qs = (from || to) ? `?from=${from}&to=${to}` : '';
  try {
    const r = await api('/api/reports/profit-loss' + qs);
    tbody.innerHTML = `
      <tr><td>Gross Sales (before discount)</td><td>${money(r.gross)}</td></tr>
      <tr><td>Less: Discount Allowed</td><td>(${money(r.discount)})</td></tr>
      <tr><td>Net Sales Revenue</td><td>${money(r.net)}</td></tr>
      <tr><td>Less: Sale Returns</td><td>(${money(r.returns)})</td></tr>
      <tr style="font-weight:bold;"><td>Net Sales after Returns</td><td>${money(r.net_after_returns)}</td></tr>
      <tr><td>Less: Cost of Goods Sold (at purchase TP)</td><td>(${money(r.cogs)})</td></tr>
      <tr style="font-weight:bold; background-color:#e1e1e1;"><td>GROSS PROFIT</td><td>${money(r.gross_profit)}</td></tr>
      <tr><td colspan="2" style="color:#444;">Expenses are not included (expense module is not built yet). ${from || to ? `Period: ${esc(from || 'start')} to ${esc(to || 'today')}.` : 'All-time figures.'}</td></tr>`;
  } catch (err) { tbody.innerHTML = emptyRow(2, 'Error: ' + err.message); }
}

async function loadTopTenReport() {
  const pBody = document.getElementById('top-products-tbody');
  const cBody = document.getElementById('top-customers-tbody');
  try {
    const [products, customers] = await Promise.all([api('/api/reports/top-products'), api('/api/reports/top-customers')]);
    if (pBody) {
      pBody.innerHTML = products.length ? products.map((p, i) => `
        <tr>
          <td>#${i + 1}</td>
          <td><strong>${esc(p.product_name)}</strong></td>
          <td>${esc(p.company_name || 'N/A')}</td>
          <td>${p.qty_sold}</td>
          <td>${money(p.total_value)}</td>
        </tr>`).join('') : emptyRow(5, 'No sales recorded yet.');
    }
    if (cBody) {
      cBody.innerHTML = customers.length ? customers.map((c, i) => `
        <tr>
          <td>#${i + 1}</td>
          <td><strong>${esc(c.customer_name)}</strong></td>
          <td>${c.invoices}</td>
          <td>${money(c.total_value)}</td>
        </tr>`).join('') : emptyRow(4, 'No sales recorded yet.');
    }
  } catch (err) { console.error('Error loading top ten report:', err); }
}

async function loadExpiryReport() {
  const tbody = document.getElementById('expiry-tbody');
  if (!tbody) return;
  try {
    const rows = await api('/api/reports/expiry');
    const today = localDate();
    const soon = new Date();
    soon.setDate(soon.getDate() + 90);
    const soonStr = localDate(soon);
    tbody.innerHTML = rows.length ? rows.map((b) => {
      let status = 'Valid';
      let color = '#000';
      if (!b.expiry_date) { status = 'No expiry date entered'; color = '#666'; }
      else if (b.expiry_date < today) { status = 'EXPIRED'; color = '#800000'; }
      else if (b.expiry_date <= soonStr) { status = 'Near Expiry (within 90 days)'; color = '#a05000'; }
      return `
        <tr>
          <td>${esc(b.product_name)}</td>
          <td>${esc(b.batch_no)}</td>
          <td>${esc(b.expiry_date || '-')}</td>
          <td>${b.stock_qty}</td>
          <td style="font-weight:bold; color:${color};">${status}</td>
        </tr>`;
    }).join('') : emptyRow(5, 'No batches in stock.');
  } catch (err) { tbody.innerHTML = emptyRow(5, 'Error: ' + err.message); }
}

async function loadSalesHistory() {
  const tbody = document.getElementById('sales-history-tbody');
  if (!tbody) return;
  const from = (document.getElementById('history-from') || {}).value || '';
  const to = (document.getElementById('history-to') || {}).value || '';
  const qs = (from || to) ? `?from=${from}&to=${to}` : '';
  try {
    const sales = await api('/api/sales' + qs);
    const countEl = document.getElementById('history-count');
    if (countEl) countEl.innerText = sales.length ? `Showing ${sales.length} invoice(s)` : '';
    if (sales.length === 0) { tbody.innerHTML = emptyRow(10, 'No sales recorded in this period.'); return; }
    tbody.innerHTML = sales.map((s) => `
      <tr>
        <td><strong>${esc(s.invoice_no)}</strong></td>
        <td>${esc(s.date)} ${esc(s.time || '')}</td>
        <td>${esc(s.customer_name)}</td>
        <td>${esc(s.salesman_name || 'House')}</td>
        <td>${esc(s.type)}</td>
        <td>${esc(s.payment_mode)}</td>
        <td>${money(s.net_amount)}</td>
        <td>${money(s.paid_amount)}</td>
        <td style="font-weight:bold; color:${s.due_amount > 0 ? '#800000' : '#000'}">${money(s.due_amount)}</td>
        <td><button class="btn btn-secondary" onclick="viewAndPrintInvoice(${s.id})">Print Invoice</button></td>
      </tr>`).join('');
  } catch (err) { tbody.innerHTML = emptyRow(10, 'Error: ' + err.message); }
}

async function loadVoucherHistory() {
  const tbody = document.getElementById('voucher-history-tbody');
  if (!tbody) return;
  const filter = (document.getElementById('voucher-filter') || {}).value || '';
  try {
    let rows = await api('/api/vouchers');
    if (filter) rows = rows.filter((v) => v.type === filter);
    if (rows.length === 0) { tbody.innerHTML = emptyRow(6, 'No vouchers recorded.'); return; }
    const total = rows.reduce((s, v) => s + Number(v.amount || 0), 0);
    tbody.innerHTML = rows.map((v) => `
      <tr>
        <td><strong>${esc(v.voucher_no)}</strong></td>
        <td>${esc(v.date)}</td>
        <td>${esc(v.type)}</td>
        <td>${esc(v.party_name || '')} (${esc(v.party_type || '')})</td>
        <td>${money(v.amount)}</td>
        <td>${esc(v.narration || '')}</td>
      </tr>`).join('') +
      `<tr style="font-weight:bold; background:#e1e1e1;"><td colspan="4">Showing ${rows.length} voucher(s) - Total</td><td>${money(total)}</td><td></td></tr>`;
  } catch (err) { tbody.innerHTML = emptyRow(6, 'Error: ' + err.message); }
}

async function viewAndPrintInvoice(saleId) {
  try {
    const sale = await api(`/api/sales/${saleId}`);
    triggerInvoicePrint(sale.invoice_no, sale.customer_name, sale.payment_mode,
      sale.items.map((i) => ({
        product_name: i.product_name, batch_no: i.batch_no, expiry_date: i.expiry_date,
        qty: i.qty, bonus: i.bonus, rate: i.rate, discount_per: i.discount_per, net_total: i.net_total
      })),
      sale.gross_amount, sale.discount_amount, sale.net_amount, 'A4', sale.date, sale.paid_amount, sale.due_amount);
  } catch (err) { alert('Error loading invoice: ' + err.message); }
}

// ---------------- MAINTENANCE ----------------
async function createBackup() {
  if (!requireAdmin('Database backup')) return;
  try {
    const r = await postJson('/api/backup', {});
    closeModal('modal-backup');
    alert(`Backup created successfully!\nFile: ${r.file}\nFolder: DATA/backups`);
  } catch (err) { alert('Backup failed: ' + err.message); }
}

async function runBalanceRecalc() {
  if (!requireAdmin('Balance updation')) return;
  if (!confirm('Recalculate all customer and supplier balances from transactions?')) return;
  try {
    const r = await postJson('/api/maintenance/recalculate-balances', {});
    loadCustomers();
    loadSuppliers();
    alert(r.message);
  } catch (err) { alert('Balance updation failed: ' + err.message); }
}

// ---------------- MODAL UTILITIES ----------------
function openModal(id) {
  const modal = document.getElementById(id);
  if (modal) modal.classList.add('active');
}

function closeModal(id) {
  const modal = document.getElementById(id);
  if (modal) modal.classList.remove('active');
}
