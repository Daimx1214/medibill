# MediBill — Pharma Distribution & Accounting System

![Node.js](https://img.shields.io/badge/Node.js-339933?style=flat-square&logo=nodedotjs&logoColor=white)
![Express](https://img.shields.io/badge/Express-000000?style=flat-square&logo=express&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-003B57?style=flat-square&logo=sqlite&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-F7DF1E?style=flat-square&logo=javascript&logoColor=black)

A complete, offline-first billing and accounting application built for a pharmaceutical distributor and wholesale dealer. Purchases, sale invoices, returns, stock, customer/supplier ledgers, cash receipts and payments, credit/debit notes, barcode stickers and reports — all in one place, with data stored locally on the same computer.

## Features

- **Sale & purchase billing** with automatic serial numbers (invoices, purchase bills, returns, vouchers)
- **Stock management** with batch/expiry tracking, expiry alerts and low-stock reporting
- **Ledgers** for customers, suppliers and salesmen, plus cash book and daily sales summary
- **Credit/debit notes**, cash receipt and payment vouchers
- **Barcode sticker printing** that works fully offline
- **Role-based access** — Administrator (full access) and Operator (counter work only)
- **Local data & backup** — SQLite database on the local machine, with dated backups; no data leaves the computer
- **Keyboard shortcuts** for fast counter work (F2 Sale, F3 Purchase, F4 Products, F5 Customer, F6 Stock, and more)

## Tech Stack

| Layer | Technology |
|---|---|
| Backend | Node.js, Express |
| Database | SQLite |
| Frontend | HTML, CSS, JavaScript |

## How to Run

```bash
cd pharma-app
npm install   # first time only
npm start
```

Then open **http://localhost:3000** in your browser and sign in.

> A detailed user guide (in Roman Urdu) is available in [EXPLANATION.md](EXPLANATION.md).

## Project Structure

```
medibill/
├── EXPLANATION.md        # Full user guide
└── pharma-app/
    ├── server.js         # Express server
    ├── database.js       # SQLite database layer
    └── public/           # Frontend (HTML/CSS/JS)
```

## Author

**Daim Ali** — Full Stack Developer
[LinkedIn](https://www.linkedin.com/in/daimx1214) · [Portfolio](https://daim-portfolio-wine.vercel.app)
