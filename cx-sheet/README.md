# Ratings & complaints dashboard (CX METRICS sheet)

Everything runs inside the CX METRICS Google Sheet, so it is always live.

1. In the sheet: **Extensions › Apps Script**. Replace everything in `Code.gs` with `merge.gs`. Its
   `doPost` keeps doing what the old Code.gs did (each tab name → rows that replace the tab, see
   `sheetsPost_`), so whatever feeds the sheet keeps working. Add an HTML file named `Dashboard` and
   paste `Dashboard.html`. Save.
2. Run `setup` once and allow access. It builds the **Merged** tab now and every 15 minutes and makes
   the Console key.
3. **Deploy › New deployment › Web app**: execute as *me*, access *anyone*. Later changes: **Deploy ›
   Manage deployments › ✏️ › New version**, so the link stays the same.
   The dashboard is on the website at **babaidosa.netlify.app/cx/**. The link is built in when the site
   is made: put it in `cx-sheet/web-app-url.txt` (not committed) or `CX_URL`, then run
   `make-netlify-site.sh`. The page opens at once from the copy saved on the phone and refreshes every
   5 minutes; the sheet keeps the data ready in its cache, rebuilt with the Merged tab every 15 minutes.
4. In each outlet's Babai Console (3.1 or newer): **Data › Ratings sheet**. Paste the web app link and
   the key (sheet menu **Babai › Show Console key**). From then on the Console sends its order times
   (punched, food ready = KPT, picked up = rider wait, delivered, slot) every 15 minutes into the
   **Console times** tab, joined to ratings and complaints on the order ID.

The **Merged** tab has one row per order: rating, complaint, customer history (new / repeat / regular,
90-day orders and issues, genuine or flagged), a one-line summary, the likely cause and the kitchen times.
Customer names, phones and addresses are never read or shown.

Swiggy complaints: order_id followed by complaint_id (4 digits) is the real order ID, the one on
the Petpooja bill.

Outlet names: Whitefield = VTR, Sarjapur / Sarjapur Road = SJP, Arekere (Swiggy) and JP Nagar = JPN.
Meal times: breakfast 7–12, lunch 12–4 pm, snacks 4–7 pm, dinner 7 pm onwards. Low rating = 1–3★.

## Ratings without a browser (import.gs)

Petpooja now refuses automated browsers ("Automated browser requests are not allowed."), so ratings come
to the sheet as a report file instead and are loaded every hour by itself, into their own tab
**Ratings imported**. The Merged tab and dashboard read it next to **Rating raw data collae**. That tab is a
formula stacking the outlet tabs (HSR, SJP, VTR, JPN), so it is never written to:

1. In the sheet's Apps Script, add a script file named `import` and paste `import.gs`. Under
   **Services › +**, turn on **Drive API** (needed to read .xlsx). Run `ratingsSetup` once and allow access.
   It creates the Drive folder **Babai ratings inbox** and the Gmail label **babai-ratings**, and loads every
   hour.
2. Choose one way in:
   * **E-mail (automatic):** set Petpooja (or Swiggy / Zomato) to e-mail the ratings or feedback report
     daily. In Gmail, make a filter for those mails that applies the label `babai-ratings`.
   * **Drive (one download a day):** drop the downloaded report (.csv, .xlsx or a Google Sheet) into
     **Babai ratings inbox**. Loaded files move to its `loaded` folder.
3. Check it with **Babai › Ratings: last load**, or load at once with **Babai › Load ratings files now**.

Any layout works if it has an order ID column and a rating column. The column names are matched loosely
(Order No / Order ID, Rating / Stars, Comment / Feedback, Outlet / Restaurant, Platform / Source). If there
is no platform column, the file name or mail subject (Swiggy / Zomato) gives it. Only date, outlet,
channel, order ID, rating and feedback are copied, never customer names or phones. The same order is
updated, not repeated. Test: `node cx-sheet/test/import_test.js`.
