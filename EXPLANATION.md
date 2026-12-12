# Liaquat Traders — Pharma Software: Mukammal Guide

Ye software **Liaquat Traders (Distributor and Wholesale Dealer)** ke liye hai.
Is me dawaion ki khareed (purchase), farokht (sale bill), wapsi (returns),
stock, customer/supplier/salesman ke khaate (ledger), cash wasooli/adaigi,
credit/debit notes aur reports — sab kuch ek hi jagah hai.
Data isi computer par save hota hai (`DATA/pharma.db` file me), internet par
kuch nahi jata. Barcode sticker bhi baghair internet ke bante hain.

**Phone numbers:** 061-4570399, 0313-7345007, 0300-6303794
(ye number print hone wale bill ke header par ate hain)

---

## Software chalana kaise hai

1. `pharma-app` folder me jao.
2. Pehli dafa sirf: `npm install` chalao (internet chahiye sirf is step ke liye).
3. Phir: `npm start`
4. Browser me kholo: **http://localhost:3000**
5. Login screen ayegi. Do user hain:
   - **ADMIN** (Administrator) — sab kuch khula hai.
   - **OPERATOR** (Counter User) — sirf counter ka kaam: sale bill, sale
     return, products, customers, stock, daily sales, customer ledger,
     barcode. Purchase, supplier, cash payment, credit/debit note, cash
     book, profit/loss waghera OPERATOR ke liye band hain.
6. Dono ka default password **123** hai. **Pehle din hi password change kar
   lo** (upar "Change Password" button hai), warna koi bhi login kar sakta
   hai.

Upar menu bar hai: **Master Entries, Transactions, Reports, Utilities &
System**. Neeche shortcut buttons bhi hain — keyboard se **F2** Sale,
**F3** Purchase, **F4** Products, **F5** Customer, **F6** Stock,
**F7** Daily Sales, **F8** Customer Ledger, **F9** Refresh, **F10** Barcode,
**Alt+L** Logout.

---

## Roz ka kaam (daily workflow) — short me

1. **Subah:** ADMIN se login karo. Expiry Alert Report dekh lo (koi batch
   expire to nahi ho raha), Stock Position me "Low Stock" wali dawaian note
   kar lo.
2. **Maal aye to:** pehle agar dawaai nayi hai to Products me add karo, phir
   Purchase Bill me supplier se maal receive karo — stock khud barh jayega.
3. **Customer aye to:** Sale Invoice (F2) me bill banao, print kar do.
   Udhaar hai to customer select karke Payment Mode "Credit Account" rakho —
   baqaya rakam customer ke khaate me chali jayegi.
4. **Wapsi aye to:** Sale Return (customer ki wapsi) ya Purchase Return
   (supplier ko wapsi) se entry karo — stock aur balance khud adjust ho
   jayenge.
5. **Customer paisay de to:** Cash Receipt Voucher se wasooli darj karo.
   **Supplier ko paisay do to:** Cash Payment Voucher (sirf ADMIN).
6. **Raat ko:** Daily Sales Summary aur Cash Book se din ka hisaab dekho,
   phir Utilities se **Backup Database** zaroor banao. Backup
   `DATA/backups` folder me date ke naam se save hota hai.

---

## Bill aur voucher number (serial)

Har bill/voucher ka number khud serial me banta hai:

| Cheez | Number ki misaal |
|---|---|
| Sale Invoice | INV-0001, INV-0002 ... |
| Purchase Bill | PUR-0001 ... |
| Sale Return | SR-0001 ... |
| Purchase Return | PR-0001 ... |
| Cash Receipt (wasooli) | CRV-0001 ... |
| Cash Payment (adaigi) | CPV-0001 ... |
| Credit Note | CN-0001 ... |
| Debit Note | DN-0001 ... |
| Commission Payment | SCP-0001 ... |

Purane (timestamp wale) number agar database me pehle se hain to wo waisay
hi rahenge, naye bill serial me bante jayenge.

---

## Har page ki tafseel

### 1. Sale Invoice Entry (F2) — cash aur credit bill
Ye sab se zyada istemal hone wala page hai.

- **Customer / Party Name:** Registered customer select karo to invoice
  type "Sale Invoice" ho jati hai aur **View Ledger** button aa jata hai.
  Kuch select na karo to "Cash Customer (Counter Sale)" rehta hai.
- **Salesman:** Salesman ke through sale hai to select karo, warna "House
  Account". Salesman pehle Master Entries → Salesman Master Entry se add
  karna parta hai.
- **Payment Mode:** **Cash** = poori rakam abhi mili. **Credit Account** =
  udhaar; is ke liye customer select karna lazmi hai. Agar naye udhaar se
  customer ki **credit limit** cross ho rahi ho to software warning dega —
  ADMIN chahe to phir bhi bill bana sakta hai (hard rok nahi hai).
- **BARCODE SCANNER box (peela box):** Scanner se barcode scan karo, dawaai
  khud bill me add ho jayegi. Dobara scan karne se qty barhti jayegi.
  Scanner product ke **code** se pehchanta hai — agar Add Product me
  manufacturer ka barcode code likha hai to dabbe wala barcode scan karne
  se bhi dawaai mil jayegi.
- **Search Medicine:** Naam ke pehle harf likho (masalan "Pan"), list khul
  jayegi — **pehli** dawaai highlight hoti hai, Enter dabane se wahi select
  hogi. Select karne par Available Stock aur Party Prev Price (is customer
  ko pichli dafa kis rate par di thi) nazar aa jata hai.
- **Rate / Batch # / Qty / Disc % / Bonus:** Batch khaali chhoro to sab se
  pehle expire hone wala batch khud kat-ta hai (FIFO) aur **asal kata hua
  batch number bill me save hota hai**. Apna batch likho to pehle wahi
  kat-ta hai. **Bonus** qty ka paisa nahi lagta lekin stock se kat jati hai.
  Stock se zyada qty doge to software rok dega.
- **Items table:** Har line seedha table me bhi edit ho sakti hai (rate,
  qty, bonus, discount). Qty stock se zyada karo to wahi ruk jayegi aur
  warning ayegi. Ek hi dawaai dobara add karo to line merge ho jayegi aur
  **nayi discount** lag jayegi. Ghalat line **X** se delete kar do.
- **Totals:** Gross, Discount, Net khud calculate hote hain. **Cash
  Received** likho, **Balance Change** khud aa jayega.
- **Save & Print Invoice (A4)** ya **Save & Print Receipt (80mm)**.
  Print par company naam, tagline, **phone numbers**, har item ka batch,
  expiry, qty, bonus, rate, discount aur neeche **Gross / Discount / Net /
  Paid / Balance Due** sab ata hai.
- Cash mode me Cash Received bill se kam ho to bill save nahi hoga — udhaar
  ke liye Payment Mode "Credit Account" karo. Credit me jitni rakam Cash
  Received me likhi utni paid, baqi customer ke balance me add.

**Step by step — bill banana:**
1. F2 dabao. 2. Customer select karo (ya Cash Customer rehne do).
3. Dawaai search/scan karke Add Item karte jao. 4. Totals check karo.
5. Cash Received likho. 6. Save & Print dabao. Bas — stock khud kam,
   udhaar hai to balance khud add.

### 2. Sale Return Invoice Entry — customer ki wapsi
Customer maal wapas kare to yahan entry karo.

- **Customer** select karo, **Original Invoice Ref** me purane bill ka
  number likh sakte ho (record ke liye, lazmi nahi).
- **Refund Mode:**
  - **Adjust in Customer Account** — wapsi ki rakam customer ke udhaar se
    kam ho jayegi, ledger me "Sale Return" credit entry ayegi. Is ke liye
    customer select karna lazmi hai.
  - **Cash Refund** — customer ko cash wapas; balance change nahi hoga,
    Cash Book me cash-out entry ayegi.
- Product select karo (rate khud retail rate aa jayega, badal sakte ho),
  batch, qty, discount likh kar **Add Item**, phir **Save Sale Return**.
- Save karte hi **stock usi batch me wapas add** ho jata hai (batch pehle
  khatam ho chuka ho to dobara ban jata hai, expiry bhi purani wali
  rehti hai).

### 3. Purchase Bill Receiving Entry (F3) — maal receive karna (sirf ADMIN)
- **Select Supplier** aur un ke bill ka number (Supplier Bill / Invoice No).
- **Receiving Line Item:** Product select karo (purana TP khud aa jayega),
  **Batch #** aur **Expiry Date** lazmi sahi likho — expiry report aur
  FIFO isi par chalta hai. **Trade Price (TP)**, **Qty**, **Bonus** (muft
  qty — paisa nahi lagta, stock me add hota hai). Har dawaai ke liye
  **Add Item** dohrao.
- **Gross Total**, phir **Bill Discount (Rs)** — supplier ne pure bill par
  jo discount di ho wo yahan likho. **Net Payable** = Gross − Discount.
- **Amount Paid Now:** Poori payment kar di hai to khaali chhor do. Kuch
  baqi hai to jitni di utni likho — baqi supplier ke payable me chali
  jayegi.
- **Save Purchase & Update Stock:** Stock barh jayega, naya batch banega,
  product ka TP naye rate se update ho jayega.

### 4. Purchase Return Entry — supplier ko maal wapas (sirf ADMIN)
Expire/damage/extra maal supplier ko wapas bhejo to yahan entry karo.
Tareeqa Sale Return jaisa hi hai:

- **Supplier** select karo, original purchase bill ka ref likh sakte ho.
- **Refund Mode:** **Adjust in Supplier Account** — payable kam ho jayega,
  supplier ledger me "Purchase Return" debit entry ayegi. **Cash Refund** —
  supplier se cash wapas, payable change nahi, Cash Book me cash-in ayega.
- Product, batch, rate (TP khud aa jayega), qty, discount → **Add Item** →
  **Save Purchase Return**. Stock kam ho jayega. Stock se zyada wapsi
  software nahi karne dega.

### 5. Cash Receipt Voucher — customer se wasooli
Customer select karo, amount, narration (masalan "INV-0002 ke against"),
**Post Cash Receipt Voucher**. Balance kam, ledger me entry, Cash Book me
cash-in.

### 6. Cash Payment Voucher — supplier ko adaigi (sirf ADMIN)
Supplier select karo, amount, narration, **Post**. Payable kam, ledger me
entry, Cash Book me cash-out.

### 7. Credit Note / Debit Note — party balance adjustment (sirf ADMIN)
Rate difference, allowance, damage claim jaisi adjustments ke liye, baghair
cash ke:

- **Credit Note:** Customer ko do to us ka udhaar **kam** hoga. Supplier ke
  liye post karo to payable **barhega**.
- **Debit Note:** Customer ko do to udhaar **barhega**. Supplier ke liye
  post karo to payable **kam** hoga.
- Party Type (Customer/Supplier) select karo, party, amount aur wajah
  (narration) likh kar **Post** dabao. Entry party ke ledger me saaf
  "Credit Note / Debit Note" naam se nazar ayegi. Cash par koi asar nahi.

### 8. Voucher History (sirf ADMIN)
Saare vouchers ek jagah: receipt, payment, credit note, debit note,
commission payment. Upar filter se type chun sakte ho, neeche total bhi
ata hai. Print bhi ho sakta hai.

### 9. Master Entries — Add / Edit / Delete
Har master (Product, Company, Customer, Supplier, Salesman) me ab
**Add, Edit aur Delete** teeno hain. Table ki har row ke aakhir me Edit /
Delete button hain.

- **Delete ki hifazat:** Jis product/customer/supplier/salesman/company ka
  purana record (bill, voucher, return) mojood hai, wo **delete nahi hoga**
  — software wajah bata kar rok dega, taake ledger aur history kharab na
  ho. Balance baqi ho tab bhi customer/supplier delete nahi hoga. Sirf
  ghalti se bana hua khaali record delete hota hai.
- **Product:** Add karte waqt **Code / Barcode** haath se likh sakte ho
  (manufacturer barcode) — khaali chhoro to code khud ban jayega. **Rack
  No** bhi hai. **Company** likhte waqt companies ki list se suggestion
  ati hai, naya naam bhi likh sakte ho. Initial Stock "OPENING" batch ban
  jata hai. Edit me rate/naam/code/rack sab badal sakte ho — stock edit se
  nahi badalta, stock hamesha purchase/sale/return se badalta hai.
- **Customer:** **Opening Balance** (purana udhaar) add karte waqt likh
  sakte ho. Baad me opening balance theek karo to current balance bhi utna
  hi adjust ho jata hai. City aur credit limit pehle se bhare nahi ate —
  apne hisaab se likho.
- **Supplier:** Opening Balance (purana payable) isi tarah.
- **Salesman:** Naam, phone, commission % — add/edit/delete sab hai. Add
  karte hi POS dropdown aur reports me aa jayega.
- **Company:** Naam, address, phone. Jis company ki dawaian mojood hain wo
  delete nahi hogi.

### 10. Barcode Sticker Generator (F10)
Product select karo, quantity aur size select karo, preview dekho,
**Generate & Print Stickers**. Sticker par "LIAQUAT TRADERS", dawaai ka
naam, barcode (product code) aur MRP print hota hai. Library software ke
andar hai — **internet ki zaroorat nahi**.

### 11. Reports (Reports menu)
Zyada tar reports me **date range (From / To)** aur **Print** hai.

- **Stock Position (F6):** Har dawaai ka stock, min level, TP/RP, stock ki
  kul qeemat aur Low Stock alert.
- **Stock Register:** Stock ki har harkat — purchase (In), sale (Out, bonus
  samet), sale return (In), purchase return (Out), bill number ke sath.
  Aakhri 2000 entries.
- **Stock Ledger (Per Product):** Ek dawaai select karo — us ki saari
  movement tareekh ke hisaab se, har step par **running balance**, opening
  aur closing stock. Date range bhi lag sakta hai.
- **Daily Sales Summary (F7):** Date chun kar us din ki sale: bill count,
  gross, discount, net, **cash received** aur **credit due** alag alag.
- **Cash Book / Day Book:** Har cash entry ek jagah — sale ki cash, wasooli,
  purchase ki adaigi, supplier payment, cash refunds, commission payment —
  **Cash In / Cash Out / running Balance** ke sath, date range aur print.
  Note: Opening balance pichli tamam cash entries se calculate hota hai
  (alag opening-cash entry system me nahi hai), is liye pehle din se sahi
  hisaab rakhna zaroori hai.
- **Salesman Performance:** Har salesman ke bill, kul sale aur commission.
- **Salesman Statement & Commission:** Ek salesman select karo — us ke
  saare bill, kul sale, commission earned, commission paid aur **balance
  payable**. Neeche se **Pay Commission** bhi yahi se hota hai (voucher
  ban jata hai, Cash Book me cash-out ata hai).
- **Customer Ledger (F8):** Opening balance, har bill (Debit), wasooli,
  sale return, credit/debit note (Credit/Debit) aur running balance.
  Date range lagao to opening balance us date se pehle ki entries samet
  calculate hota hai. Print bhi hai.
- **Supplier Payable Ledger:** Purchase bills (Credit), adaigiyan, purchase
  returns, credit/debit notes (Debit/Credit) aur baqi payable. Date range
  + print.
- **Party Balance Summary:** Ek nazar me — kin customers se kitna **lena**
  hai (total receivable) aur kin suppliers ko kitna **dena** hai (total
  payable), baray balance pehle. Print bhi hai.
- **Trading & Profit / Loss:** Gross sale, discount, net sale, **sale
  returns** minus karke net sales, bechi hui dawaion ki cost (TP par,
  bonus samet; returned maal ki cost wapas minus) aur **Gross Profit**.
  Date range lag sakta hai. Note: kharchay (rent, salary waghera) is me
  shamil nahi — ye gross profit hai, net profit nahi.
- **Top 10 Products & Customers:** Sab se zyada bikne wali dawaian aur sab
  se baray customers.
- **Batch Expiry Alert:** Har batch ki expiry — **EXPIRED** (laal), 90 din
  ke andar expire hone wala (warning), ya Valid.
- **Sales History & Invoice Log:** Bills ki list date range ke sath, Paid
  aur Due column samet; kisi bhi bill ko **Print Invoice** se dobara print
  kar sakte ho (batch/expiry/bonus samet). Upar count bhi nazar ata hai ke
  kitne bill show ho rahe hain (zyada se zyada 1000).

### 12. Utilities & System menu
- **Change User Password:** ADMIN/OPERATOR ka password badlo (purana
  password lazmi hai). Default 123 foran badlo.
- **Configuration & Network Settings:** Server address aur database file ki
  maloomat (sirf dekhne ke liye).
- **Account Balance Updation:** Agar kabhi balances ajeeb lagain to ye
  routine saare customer/supplier balances transactions (bill, voucher,
  returns, notes) se dobara calculate kar deta hai. Roz chalane ki
  zaroorat nahi.
- **Backup Database:** `DATA/backups` folder me date-time ke naam se copy
  ban jati hai. **Roz raat ko zaroor chalao**, aur kabhi kabhi backup file
  USB/drive par bhi copy kar lo.
- **Privacy Policy / Terms:** Maloomati pages.
- **Switch User / Logout (Alt+L).**

### 13. Jo abhi nahi bana (saaf bataya gaya hai)
- **Chart of Accounts, Journal Voucher, Trial Balance** — ye teeno menu me
  hain lekin in par saaf likha ata hai ke module abhi nahi bana. Wajah: in
  ke liye pura double-entry accounting system (cash, bank, capital,
  expenses ke alag khaate) chahiye, jo is software ke maujooda data model
  se alag bara kaam hai. Aadha-adhura bana kar ghalat figures dene se
  behtar hai ke na banaya jaye. Party adjustments ke liye Credit/Debit
  Note mojood hain, aur asal figures Customer/Supplier Ledger, Cash Book
  aur Profit/Loss se milte hain.
- **Expenses (kharchay)** ka module nahi hai, is liye Profit/Loss sirf
  gross profit dikhata hai.

---

## Ahem hifazati note (login)

Login abhi **sirf screen par** hai, server par nahi — matlab jo bhi is
computer tak pohanch jaye (ya software network par khula ho), wo baghair
password ke data parh/likh sakta hai, aur OPERATOR ki pabandiyan bhi sirf
screen par hain. Default me server sirf isi computer (127.0.0.1) par chalta
hai, is liye aam halat me khatra kam hai. **Doosre PC se chalana ho ya
network par kholna ho to pehle server-side login lagana lazmi hai** — ye
alag kaam hai, is update me jaan boojh kar nahi chhera gaya taake maujooda
tareeqa na toote. Default password **123** pehle din badal lo.

---

## Is update me kya kya theek / add hua (Dec 2026)

- Naam har jagah **Mushtaq Medicine Company → Liaquat Traders**, tagline
  **"Distributor and Wholesale Dealer"**, naya logo, bill header par phone
  numbers (061-4570399, 0313-7345007, 0300-6303794).
- Salesman add/edit/delete (pehle add hi nahi ho sakta tha).
- Bill me asal batch number save hota hai ("FIFO Auto" wala bug theek).
- Medicine search me Enter par pehli dawaai select hoti hai.
- Har master me Edit + Delete (history wale record delete nahi hote).
- Customer/supplier opening balance, credit-limit warning, manual
  barcode code, rack number, company suggestion.
- Sale me bonus qty, purchase me bill discount.
- Serial bill/voucher numbers (INV-0001, PUR-0001, CRV-0001 ...).
- **Sale Return** aur **Purchase Return** — stock + balance + ledger +
  cash book sab adjust.
- **Credit Note / Debit Note** party adjustments, ledger me entry ke sath.
- **Voucher History** page (filter + total + print).
- Naye ledgers/reports: **Stock Ledger (per product), Cash Book / Day
  Book, Salesman Statement + Commission Payment, Party Balance Summary**.
- Customer/Supplier ledger, Daily Sales, Profit/Loss, Sales History — sab
  me date range; Daily Sales me cash/credit alag; Profit/Loss me sale
  returns aur un ki cost ka hisaab.
- Print bill par batch, expiry, bonus, Paid aur Balance Due.
- Barcode stickers offline (library software ke andar).
- Lists ki had barha di (sales/purchase/voucher 1000, stock register
  2000) aur count nazar ata hai.
- Password screen se "Default: 123" ka hint hata diya; backup ka jawab ab
  server ka pura rasta nahi bhejta; customer form ke purane preset
  (Lahore / 50,000) hata diye.
- Database me sirf naye table add hue hain (sale returns, purchase
  returns) — purana data bilkul mehfooz hai, kuch delete ya change nahi
  hua.

**Jo pehle se theek tha, waisa hi rakha:** totals server par dobara
calculate hote hain, stock check bill save se pehle, batch FIFO, customer
ka purana rate khud ana, balance recalculate routine, chalte software me
backup, password hash, `.gitignore` me database/node_modules ignore.
