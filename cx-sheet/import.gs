/**
 * Ratings without a browser: the ratings report comes to the sheet as a file and is loaded into its
 * own tab, 'Ratings imported' (RATINGS_IN), every 15 minutes, by itself. The Merged tab reads it next to
 * 'Rating raw data collae', which is a formula over the outlet tabs and is never written here. Petpooja now refuses automated
 * browsers ("Automated browser requests are not allowed."), so nothing here logs into any website.
 *
 * Two ways in, use either or both:
 *   1. E-mail: Petpooja (or Swiggy / Zomato) e-mails the ratings or feedback report every day. A Gmail
 *      filter puts those mails under the label  babai-ratings . Attachments (.csv, .xlsx, .xls) are
 *      loaded, then the mail gets the label  babai-ratings-loaded .
 *   2. Drive folder "Babai ratings inbox": drop the downloaded report there (.csv, .xlsx, or a Google
 *      Sheet). Loaded files move to its "loaded" folder.
 *
 * Any report layout works when it has an order ID column and a rating column (the names are matched
 * loosely: "Order ID", "Order No", "Rating", "Stars", "Feedback", "Comment", "Outlet", "Platform", ...).
 * A rating already in the tab is updated, not repeated. Customer names, phones and addresses are never
 * copied: only date, outlet, channel, order ID, rating and feedback.
 *
 * Setup (once): add this file to the sheet's Apps Script next to merge.gs, turn on the Drive service
 * (Services › + › Drive API) for .xlsx files, run  ratingsSetup  and allow access.
 */

var RATINGS_LABEL = 'babai-ratings', RATINGS_DONE = 'babai-ratings-loaded', INBOX = 'Babai ratings inbox';
var RATING_COLS = ['Date', 'Outlet', 'Channel', 'Order_ID', 'Rating', 'Feedback']; // as mapRatings_ gives them; the tab is matched by name

// Report column names (lower case, letters and digits only) for each ratings column.
var RATING_ALIASES = {
  Order_ID: ['orderid', 'orderno', 'ordernumber', 'onlineorderid', 'aggregatororderid', 'platformorderid'],
  Rating: ['rating', 'ratings', 'stars', 'star', 'orderrating', 'foodrating', 'customerrating', 'overallrating', 'deliveryrating'],
  Date: ['date', 'orderdate', 'ratingdate', 'rateddate', 'feedbackdate', 'reviewdate', 'createdon', 'created', 'createdat', 'datetime', 'time'],
  Outlet: ['outlet', 'outletname', 'restaurant', 'restaurantname', 'resname', 'store', 'storename', 'branch', 'location'],
  Channel: ['channel', 'platform', 'source', 'ordersource', 'aggregator', 'orderfrom', 'ordertype'],
  Feedback: ['feedback', 'comment', 'comments', 'review', 'reviewtext', 'remarks', 'customerfeedback', 'customercomment']
};

function ratingsSetup() {
  var p = PropertiesService.getScriptProperties();
  var folder = inbox_();
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'importRatings') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('importRatings').timeBased().everyMinutes(15).create();
  GmailApp.getUserLabelByName(RATINGS_LABEL) || GmailApp.createLabel(RATINGS_LABEL);
  GmailApp.getUserLabelByName(RATINGS_DONE) || GmailApp.createLabel(RATINGS_DONE);
  p.setProperty('ratingsSetup', new Date().toISOString());
  Logger.log('Ratings inbox folder: ' + folder.getUrl() + '\nGmail label for the report mails: ' + RATINGS_LABEL);
  importRatings();
}

/** Loads every new ratings file (mail and Drive), then rebuilds the Merged tab. */
function importRatings() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return;
  try {
    var rows = [], note = [];
    // 1. mails
    var lab = GmailApp.getUserLabelByName(RATINGS_LABEL), done = GmailApp.getUserLabelByName(RATINGS_DONE) || GmailApp.createLabel(RATINGS_DONE);
    if (lab) {
      GmailApp.search('label:' + RATINGS_LABEL + ' -label:' + RATINGS_DONE + ' newer_than:30d', 0, 50).forEach(function (th) {
        th.getMessages().forEach(function (m) {
          m.getAttachments().forEach(function (a) {
            var t = table_(a.copyBlob(), a.getName());
            if (t) { var got = mapRatings_(t, a.getName() + ' ' + m.getSubject()); rows = rows.concat(got); note.push(a.getName() + ': ' + got.length); }
          });
        });
        th.addLabel(done);
      });
    }
    // 2. Drive folder
    var folder = inbox_(), loaded = sub_(folder, 'loaded'), it = folder.getFiles();
    while (it.hasNext()) {
      var f = it.next(), t;
      if (f.getMimeType() === MimeType.GOOGLE_SHEETS) t = SpreadsheetApp.openById(f.getId()).getSheets()[0].getDataRange().getValues();
      else t = table_(f.getBlob(), f.getName());
      if (!t) continue;
      var got = mapRatings_(t, f.getName());
      rows = rows.concat(got);
      note.push(f.getName() + ': ' + got.length);
      f.moveTo(loaded);
    }
    if (rows.length) {
      var sh = SpreadsheetApp.getActive().getSheetByName(RATINGS_IN) || SpreadsheetApp.getActive().insertSheet(RATINGS_IN);
      var cur = sh.getLastRow() ? sh.getDataRange().getValues() : [];
      var out = mergeRatings_(cur, rows);
      sh.clearContents();
      sh.getRange(1, 1, out.length, out[0].length).setValues(out);
      buildMerged();
    }
    PropertiesService.getScriptProperties().setProperty('ratingsLast', new Date().toISOString() + ' · ' + (note.join(', ') || 'no new files'));
  } finally {
    lock.releaseLock();
  }
}

/** What the last load found (menu Babai › Ratings: last load). */
function showRatingsLast() {
  SpreadsheetApp.getUi().alert('Ratings: last load', PropertiesService.getScriptProperties().getProperty('ratingsLast') || 'Not run yet. Run ratingsSetup once.', SpreadsheetApp.getUi().ButtonSet.OK);
}

function inbox_() {
  var p = PropertiesService.getScriptProperties(), id = p.getProperty('ratingsInbox');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { } }
  var f = DriveApp.createFolder(INBOX);
  p.setProperty('ratingsInbox', f.getId());
  return f;
}

function sub_(folder, name) {
  var it = folder.getFoldersByName(name);
  return it.hasNext() ? it.next() : folder.createFolder(name);
}

/** A file as rows: .csv directly; .xlsx / .xls through a temporary Google Sheet (Drive service). */
function table_(blob, name) {
  var n = String(name || '').toLowerCase();
  if (/\.csv$/.test(n) || blob.getContentType() === 'text/csv') return Utilities.parseCsv(blob.getDataAsString());
  if (!/\.xlsx?$/.test(n)) return null;
  var tmp;
  try {
    tmp = Drive.Files.create({name: 'tmp ratings ' + name, mimeType: MimeType.GOOGLE_SHEETS}, blob); // Drive API v3
  } catch (e) {
    try { tmp = Drive.Files.insert({title: 'tmp ratings ' + name, mimeType: MimeType.GOOGLE_SHEETS}, blob, {convert: true}); } // v2
    catch (e2) { throw new Error('To read ' + name + ' turn on the Drive service: Apps Script › Services › + › Drive API'); }
  }
  try {
    return SpreadsheetApp.openById(tmp.id).getSheets()[0].getDataRange().getValues();
  } finally {
    DriveApp.getFileById(tmp.id).setTrashed(true);
  }
}

// ---- pure (unit-tested with node: cx-sheet/test/import_test.js) ----------------------------------

function key_n_(s) { return String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]/g, ''); }

/** The header row (one of the first 15) and where each ratings column is in it. */
function ratingHead_(table) {
  for (var r = 0; r < Math.min(15, table.length); r++) {
    var cols = {}, row = table[r];
    for (var c in RATING_ALIASES) {
      var names = RATING_ALIASES[c];
      for (var i = 0; i < row.length && cols[c] == null; i++) {
        var k = key_n_(row[i]);
        if (names.indexOf(k) >= 0) cols[c] = i;
      }
      // loose: "Swiggy Order ID", "Food Rating (out of 5)"
      for (var j = 0; j < row.length && cols[c] == null; j++) {
        var k2 = key_n_(row[j]);
        if (k2 && names.some(function (a) { return a.length >= 5 && k2.indexOf(a) >= 0; })) cols[c] = j;
      }
    }
    if (cols.Order_ID != null && cols.Rating != null) { cols.row = r; return cols; }
  }
  return null;
}

/** Report rows → [Date, Outlet, Channel, Order_ID, Rating, Feedback]; hint (file name, mail subject) gives the channel when the report has none. */
function mapRatings_(table, hint) {
  var h = ratingHead_(table || []);
  if (!h) return [];
  var chHint = /swiggy/i.test(hint || '') ? 'Swiggy' : /zomato/i.test(hint || '') ? 'Zomato' : '';
  var out = [];
  for (var r = h.row + 1; r < table.length; r++) {
    var x = table[r], get = function (c) { return h[c] == null ? '' : x[h[c]]; };
    var id = String(get('Order_ID') == null ? '' : get('Order_ID')).replace(/\.0$/, '').trim();
    var rt = parseFloat(String(get('Rating')).replace(',', '.').replace(/[^\d.]/g, ''));
    if (!id || !(rt >= 1 && rt <= 5)) continue;
    var ch = String(get('Channel') || '').trim();
    if (!/swiggy|zomato|ownly|magicpin|toing/i.test(ch)) ch = chHint || ch;
    out.push([get('Date'), String(get('Outlet') || '').trim(), ch, id, rt, String(get('Feedback') || '').trim()]);
  }
  return out;
}

/**
 * The imported ratings tab with new rows: a rating for the same channel + order ID replaces the old
 * one, the rest are added. The tab's own columns are kept.
 */
function mergeRatings_(cur, rows) {
  var head = cur.length ? cur[0].map(function (v) { return String(v).trim(); }) : RATING_COLS.slice();
  RATING_COLS.forEach(function (c) { if (head.indexOf(c) < 0) head.push(c); });
  var at = {}; head.forEach(function (c, i) { if (at[c] == null) at[c] = i; });
  var out = [head], byKey = {};
  cur.slice(1).forEach(function (r) {
    var row = head.map(function (c, i) { return i < r.length ? r[i] : ''; });
    out.push(row);
    var k = String(row[at.Channel]).toLowerCase() + '|' + String(row[at.Order_ID]).replace(/\.0$/, '').trim();
    byKey[k] = row;
  });
  rows.forEach(function (n) {
    var k = String(n[2]).toLowerCase() + '|' + n[3], row = byKey[k];
    if (!row) { row = head.map(function () { return ''; }); out.push(row); byKey[k] = row; }
    RATING_COLS.forEach(function (c, i) { if (n[i] !== '' && n[i] != null) row[at[c]] = n[i]; });
  });
  return out;
}
