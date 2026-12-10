// node cx-sheet/test/import_test.js : the ratings importer's matching, without Google.
const fs = require('fs'), vm = require('vm'), path = require('path');
const ctx = {}; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'merge.gs'), 'utf8'), ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'import.gs'), 'utf8'), ctx);
let fails = 0; const ok = (c, w) => { if (!c) { fails++; console.log('FAIL: ' + w); } };

// a Petpooja-style feedback report: title rows, then the header; names / phones must not be copied
let t = [['Feedback Report'], ['Outlet: VTR'], [],
  ['Sr No', 'Order No', 'Order Date', 'Restaurant Name', 'Order Source', 'Customer Name', 'Phone', 'Rating', 'Comment'],
  ['1', '253419872416212', '08-12-2026 13:05', 'VTR - Babai Tiffins', 'Swiggy', 'A Customer', '9xxxxxxxxx', '4', 'Good dosa'],
  ['2', '7381920045677', '08-12-2026 14:10', 'VTR - Babai Tiffins', 'Zomato', 'B', '9xxxxxxxxx', '2 ★', 'Cold'],
  ['3', '', '08-12-2026', 'VTR', 'Swiggy', '', '', '5', 'no id'],
  ['4', '111', '08-12-2026', 'VTR', 'Swiggy', '', '', '', 'no rating']];
let r = ctx.mapRatings_(t, 'feedback.xlsx');
ok(r.length === 2, 'two rated orders: ' + JSON.stringify(r));
ok(r[0][3] === '253419872416212' && r[0][4] === 4 && r[0][2] === 'Swiggy' && r[0][5] === 'Good dosa' && r[0][1].startsWith('VTR'), 'row 1: ' + JSON.stringify(r[0]));
ok(r[1][4] === 2, '"2 ★" read as 2');
ok(!JSON.stringify(r).includes('9xxxxxxxxx') && !JSON.stringify(r).includes('A Customer'), 'no names or phones');

// a Swiggy export with no channel column: the file name says Swiggy
r = ctx.mapRatings_([['Swiggy Order ID', 'Food Rating (out of 5)', 'Review Date', 'Review Text'], ['253419872413358', 3, '2026-12-08', 'ok']], 'swiggy_ratings_dec.csv');
ok(r.length === 1 && r[0][2] === 'Swiggy' && r[0][4] === 3, 'Swiggy file without a channel column: ' + JSON.stringify(r));
ok(ctx.mapRatings_([['a', 'b'], [1, 2]], 'x.csv').length === 0, 'not a ratings file: nothing');

// merging into the tab: the old feed's rows stay, the same order is updated not repeated
const cur = [['Date', 'Outlet', 'Channel', 'Order_ID', 'Rating', 'Feedback', 'Extra'],
  ['2026-12-01', 'SJP', 'Swiggy', '253419872416212', 3, 'meh', 'x'],
  ['2026-12-01', 'SJP', 'Zomato', '999', 5, 'great', 'y']];
const m = ctx.mergeRatings_(cur, [['2026-12-08', 'VTR', 'Swiggy', '253419872416212', 4, 'Good dosa'], ['2026-12-08', 'VTR', 'Zomato', '7381920045677', 2, 'Cold']]);
ok(m.length === 4, '3 orders + header: ' + m.length);
ok(m[1][4] === 4 && m[1][5] === 'Good dosa' && m[1][6] === 'x', 'updated in place, extra column kept');
ok(m[2][3] === '999' && m[3][3] === '7381920045677', 'old kept, new added');
ok(ctx.mergeRatings_([], [['d', 'o', 'Swiggy', '1', 5, '']])[0].join() === 'Date,Outlet,Channel,Order_ID,Rating,Feedback', 'empty tab gets the header');

// the Merged tab reads the imported row like the old feed's (same column names)
const h = ctx.head_(m); ok(h.Order_ID === 3 && h.Rating === 4 && h.Channel === 2, 'columns as orders_ reads them');
if (fails) { console.log(fails + ' FAILED'); process.exit(1); } console.log('ratings import tests: ok');
