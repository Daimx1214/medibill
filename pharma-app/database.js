const path = require('path');
const fs = require('fs');
const sqlite3 = require('sqlite3').verbose();

// DATA directory (next to the pharma-app folder) holds the SQLite database
const dataDir = path.join(__dirname, '../DATA');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'pharma.db');
const db = new sqlite3.Database(dbPath);

db.serialize(() => {
  // Companies Table
  db.run(`CREATE TABLE IF NOT EXISTS companies (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT UNIQUE,
    name TEXT NOT NULL,
    address TEXT,
    phone TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);

  // Products Table
  db.run(`CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT UNIQUE,
    name TEXT NOT NULL,
    company_id INTEGER,
    company_name TEXT,
    unit TEXT DEFAULT 'Box',
    pack_size TEXT DEFAULT '1x10',
    purchase_rate REAL DEFAULT 0,
    retail_price REAL DEFAULT 0,
    stock_qty INTEGER DEFAULT 0,
    min_stock INTEGER DEFAULT 10,
    rack_no TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);

  // Batches Table
  db.run(`CREATE TABLE IF NOT EXISTS batches (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER,
    batch_no TEXT NOT NULL,
    expiry_date TEXT,
    stock_qty INTEGER DEFAULT 0,
    purchase_rate REAL DEFAULT 0,
    retail_price REAL DEFAULT 0,
    FOREIGN KEY(product_id) REFERENCES products(id)
  )`);

  // Customers Table
  db.run(`CREATE TABLE IF NOT EXISTS customers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT UNIQUE,
    name TEXT NOT NULL,
    area TEXT,
    phone TEXT,
    city TEXT,
    credit_limit REAL DEFAULT 0,
    balance REAL DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);

  // Suppliers Table
  db.run(`CREATE TABLE IF NOT EXISTS suppliers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT UNIQUE,
    name TEXT NOT NULL,
    phone TEXT,
    address TEXT,
    balance REAL DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);

  // Salesmen Table
  db.run(`CREATE TABLE IF NOT EXISTS salesmen (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT UNIQUE,
    name TEXT NOT NULL,
    phone TEXT,
    commission_rate REAL DEFAULT 0
  )`);

  // Sales (Invoices) Table
  db.run(`CREATE TABLE IF NOT EXISTS sales (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    invoice_no TEXT UNIQUE,
    date TEXT NOT NULL,
    time TEXT,
    customer_id INTEGER,
    customer_name TEXT,
    salesman_id INTEGER,
    salesman_name TEXT,
    type TEXT DEFAULT 'Counter',
    gross_amount REAL DEFAULT 0,
    discount_amount REAL DEFAULT 0,
    tax_amount REAL DEFAULT 0,
    net_amount REAL DEFAULT 0,
    paid_amount REAL DEFAULT 0,
    due_amount REAL DEFAULT 0,
    payment_mode TEXT DEFAULT 'Cash',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);

  // Sale Details Table
  db.run(`CREATE TABLE IF NOT EXISTS sale_details (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sale_id INTEGER,
    product_id INTEGER,
    product_name TEXT,
    batch_no TEXT,
    qty INTEGER DEFAULT 1,
    bonus INTEGER DEFAULT 0,
    rate REAL DEFAULT 0,
    discount_per REAL DEFAULT 0,
    tax_per REAL DEFAULT 0,
    net_total REAL DEFAULT 0,
    FOREIGN KEY(sale_id) REFERENCES sales(id)
  )`);

  // Purchases Table
  db.run(`CREATE TABLE IF NOT EXISTS purchases (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    purchase_no TEXT UNIQUE,
    date TEXT NOT NULL,
    supplier_id INTEGER,
    supplier_name TEXT,
    invoice_no TEXT,
    gross_amount REAL DEFAULT 0,
    discount_amount REAL DEFAULT 0,
    tax_amount REAL DEFAULT 0,
    net_amount REAL DEFAULT 0,
    paid_amount REAL DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);

  // Purchase Details Table
  db.run(`CREATE TABLE IF NOT EXISTS purchase_details (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    purchase_id INTEGER,
    product_id INTEGER,
    product_name TEXT,
    batch_no TEXT,
    expiry_date TEXT,
    qty INTEGER DEFAULT 0,
    bonus INTEGER DEFAULT 0,
    rate REAL DEFAULT 0,
    net_total REAL DEFAULT 0,
    FOREIGN KEY(purchase_id) REFERENCES purchases(id)
  )`);

  // Vouchers Table (cash receipts / payments)
  db.run(`CREATE TABLE IF NOT EXISTS vouchers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    voucher_no TEXT UNIQUE,
    date TEXT NOT NULL,
    type TEXT NOT NULL,
    party_type TEXT,
    party_id INTEGER,
    party_name TEXT,
    amount REAL DEFAULT 0,
    narration TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);

  // Sale Returns Table (customer wapsi)
  db.run(`CREATE TABLE IF NOT EXISTS sale_returns (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    return_no TEXT UNIQUE,
    date TEXT NOT NULL,
    time TEXT,
    customer_id INTEGER,
    customer_name TEXT,
    invoice_ref TEXT,
    gross_amount REAL DEFAULT 0,
    discount_amount REAL DEFAULT 0,
    net_amount REAL DEFAULT 0,
    refund_mode TEXT DEFAULT 'Account',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);

  // Sale Return Details Table
  db.run(`CREATE TABLE IF NOT EXISTS sale_return_details (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    return_id INTEGER,
    product_id INTEGER,
    product_name TEXT,
    batch_no TEXT,
    qty INTEGER DEFAULT 1,
    rate REAL DEFAULT 0,
    discount_per REAL DEFAULT 0,
    net_total REAL DEFAULT 0,
    FOREIGN KEY(return_id) REFERENCES sale_returns(id)
  )`);

  // Purchase Returns Table (maal supplier ko wapas)
  db.run(`CREATE TABLE IF NOT EXISTS purchase_returns (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    return_no TEXT UNIQUE,
    date TEXT NOT NULL,
    time TEXT,
    supplier_id INTEGER,
    supplier_name TEXT,
    invoice_ref TEXT,
    gross_amount REAL DEFAULT 0,
    discount_amount REAL DEFAULT 0,
    net_amount REAL DEFAULT 0,
    refund_mode TEXT DEFAULT 'Account',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);

  // Purchase Return Details Table
  db.run(`CREATE TABLE IF NOT EXISTS purchase_return_details (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    return_id INTEGER,
    product_id INTEGER,
    product_name TEXT,
    batch_no TEXT,
    qty INTEGER DEFAULT 1,
    rate REAL DEFAULT 0,
    discount_per REAL DEFAULT 0,
    net_total REAL DEFAULT 0,
    FOREIGN KEY(return_id) REFERENCES purchase_returns(id)
  )`);

  // Migrations for existing databases (errors mean the column already exists)
  db.run('ALTER TABLE customers ADD COLUMN opening_balance REAL DEFAULT 0', () => {});
  db.run('ALTER TABLE suppliers ADD COLUMN opening_balance REAL DEFAULT 0', () => {});

  // Users & Passwords Table
  db.run(`CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    password TEXT NOT NULL,
    role TEXT NOT NULL
  )`, () => {
    // Seed default ADMIN and OPERATOR users if table is newly created.
    // Default password 123 is converted to a secure hash on first login.
    db.get('SELECT COUNT(*) as count FROM users', [], (err, row) => {
      if (!err && row && row.count === 0) {
        db.run('INSERT INTO users (username, password, role) VALUES (?, ?, ?)', ['ADMIN', '123', 'Administrator']);
        db.run('INSERT INTO users (username, password, role) VALUES (?, ?, ?)', ['OPERATOR', '123', 'Operator']);
      }
    });
  });
});

module.exports = db;
