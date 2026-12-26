"use strict";
// Babai Console window. Bridge Print area is open to everyone; Hub and Data need the PIN.
var $ = function (id) { return document.getElementById(id); };
var LS = {
  get: function (k, d) { try { var v = localStorage.getItem("bc." + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set: function (k, v) { try { localStorage.setItem("bc." + k, JSON.stringify(v)); } catch (e) {} }
};
function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
function post(u, b) {
  return fetch(u, { method: "POST", headers: { "Content-Type": "application/json", "X-Babai-Hub": "1" }, body: JSON.stringify(b || {}) })
    .then(function (r) { if (r.status === 401) { S && (S.unlocked = false); render(); } return r.json().catch(function () { return { ok: false, msg: "HTTP " + r.status }; }); });
}
function getJ(u) {
  return fetch(u, { cache: "no-store" }).then(function (r) {
    if (r.status === 401) { if (S) S.unlocked = false; render(); throw new Error("locked"); }
    return r.json();
  });
}
function hm(ms) { if (!ms) return "–"; var d = new Date(ms); return ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2); }
function hms(ms) { if (!ms) return "–"; var d = new Date(ms); return hm(ms) + ":" + ("0" + d.getSeconds()).slice(-2); }
function mmss(ms) { if (ms < 0) ms = 0; var s = Math.floor(ms / 1000), m = Math.floor(s / 60); return m + ":" + ("0" + (s % 60)).slice(-2); }
function typeName(t) { return { 1: "Delivery", 2: "Pick up", 3: "Dine in" }[t] || "–"; }
function brandColor(name, type) {
  var n = String(name || "").toLowerCase();
  if (n.indexOf("toing") >= 0) return "var(--toing)";
  if (n.indexOf("swiggy") >= 0) return "var(--swiggy)";
  if (n.indexOf("zomato") >= 0) return "var(--zomato)";
  if (n.indexOf("ownly") >= 0) return "var(--ownly)";
  if (type === 3) return "var(--dine)";
  if (type === 2) return "var(--pick)";
  return "var(--other)";
}
function last(s, n) { s = String(s || ""); return s.length > n ? "…" + s.slice(-n) : s; }

var AREAS = { // 4.16: five areas
  today: { label: "Live", items: [["dispatch", "Orders"], ["prints", "Prints"]], open: true },
  printing: { label: "Printing", items: [["kotprint", "Printers"]], open: true },
  screens: { label: "Screens", items: [["screensapps", "Screens & apps"]], open: true },
  metrics: { label: "Metrics", items: [["cx", "CX metrics"], ["ops", "Ops metrics"]], open: true },
  setup: { label: "Setup", items: [["petpooja", "Petpooja"], ["scanners", "Scanners"], ["packrules", "Packing rules"], ["speaker", "Speaker calls"], ["customers", "Customers' page"], ["sources", "Connections"], ["pc", "This PC"], ["metrics", "Day report"]] }
};
var HUBFRAME = { petpooja: "pp,fb,raw", customers: "qr,dishes" };
var S = null, offset = 0, area = LS.get("area", "today"), tab = null, loop = null, counts = {};
if (!AREAS[area]) area = "today";
tab = area === "metrics" ? "cx" : LS.get("tab." + area, AREAS[area].items[0][0]);
(function fromHash() {
  var h = location.hash.replace("#", "");
  for (var a in AREAS) AREAS[a].items.forEach(function (it) { if (it[0] === h) { area = a; tab = h; } });
})();

function now() { return Date.now() + offset; }

// ---- frame: top bar, tabs, rail ---------------------------------------------------------------
function renderRail() {
  var open = LS.get("railOpen", true);
  $("rail").hidden = AREAS[area].items.length < 2; // one page: no sub-tabs (4.16)
  var html = '<button class="arrow" id="railArrow" aria-expanded="' + open + '" title="' + (open ? "Hide sections" : "Show sections") + '" aria-label="Sections">▼</button>';
  AREAS[area].items.forEach(function (it) {
    if (!open && it[0] !== tab) return; // closed: only the open section
    var k = counts[it[0]];
    html += '<button class="tab" role="tab" data-tab="' + it[0] + '" aria-selected="' + (it[0] === tab) + '">' + esc(it[1]) +
      (k ? '<span class="k' + (it[0] === "prints" ? " alert" : "") + '">' + k + "</span>" : "") + "</button>";
  });
  $("rail").innerHTML = html;
  document.querySelectorAll(".mt").forEach(function (b) { b.setAttribute("aria-selected", String(b.dataset.area === area)); });
}
$("rail").addEventListener("click", function (e) {
  if (e.target.closest("#railArrow")) { LS.set("railOpen", !LS.get("railOpen", true)); renderRail(); return; }
  var b = e.target.closest(".tab"); if (!b) return;
  if (!LS.get("railOpen", true) && b.dataset.tab === tab) { LS.set("railOpen", true); renderRail(); return; }
  tab = b.dataset.tab; LS.set("tab." + area, tab); render();
});
document.querySelector(".mtabs").addEventListener("click", function (e) {
  var b = e.target.closest(".mt"); if (!b) return;
  area = b.dataset.area; LS.set("area", area);
  tab = LS.get("tab." + area, AREAS[area].items[0][0]);
  if (area === "metrics") { tab = "cx"; if (window.MetricsReset) MetricsReset(); } // Metrics always opens on CX, Today · All · All day
  if (!AREAS[area].items.some(function (it) { return it[0] === tab; })) tab = AREAS[area].items[0][0];
  render();
});
$("lockBtn").onclick = function () {
  post("/lock").then(function () { if (S) S.unlocked = false; area = "today"; tab = "dispatch"; LS.set("area", area); render(); });
};

function setFrame(src) {
  var f = $("frame");
  $("main").hidden = true; f.hidden = false;
  if (f.getAttribute("src") !== src) f.setAttribute("src", src);
}
function setMain(html) {
  $("frame").hidden = true; $("frame").removeAttribute("src");
  $("main").hidden = false; $("main").innerHTML = html;
}

var VIEWS = {};
function render() {
  if (loop) { clearInterval(loop); loop = null; }
  renderRail();
  $("lockBtn").hidden = !(S && S.unlocked);
  if (!AREAS[area].open && !(S && S.unlocked)) { pinView(); return; }
  if (HUBFRAME[tab]) { setFrame("/hub?show=" + HUBFRAME[tab]); return; }
  var v = VIEWS[tab];
  if (!v) { setMain('<p class="empty">Not found.</p>'); return; }
  setMain(v.html ? v.html() : "");
  if (v.init) v.init();
  if (v.load) { v.load(); if (v.every) loop = setInterval(v.load, v.every); }
}

function pinView() {
  setMain('<div class="panel pin"><h2>' + esc(AREAS[area].label) + ' is locked</h2><p class="help">Enter the PIN to open Setup.</p>' +
    '<form id="pinf"><input id="pin" type="password" inputmode="numeric" maxlength="8" autocomplete="off" aria-label="PIN" placeholder="PIN"><button class="btn p">Open</button></form>' +
    '<p class="msg bad" id="pinmsg" role="status"></p></div>');
  $("pin").focus();
  $("pinf").onsubmit = function (e) {
    e.preventDefault();
    post("/unlock", { Pin: $("pin").value }).then(function (r) {
      if (r.ok) { if (S) S.unlocked = true; else S = { unlocked: true }; render(); }
      else { $("pinmsg").textContent = r.msg || "Wrong PIN."; $("pin").value = ""; $("pin").focus(); }
    });
  };
}

// ---- status pills, banner, alerts sound ----------------------------------------------------------
var lastAlertSeen = LS.get("alertSeen", 0);
function beep() {
  try {
    var c = new (window.AudioContext || window.webkitAudioContext)(), o = c.createOscillator(), g = c.createGain();
    o.frequency.value = 880; o.connect(g); g.connect(c.destination); g.gain.value = 0.15; o.start();
    setTimeout(function () { o.frequency.value = 660; }, 180); setTimeout(function () { o.stop(); c.close(); }, 420);
  } catch (e) {}
}
function pill(cls, text) { return '<span class="pill ' + cls + '">' + esc(text) + "</span>"; }
function loadState() {
  return getJ("/console/api/state").then(function (s) {
    var wasUnlocked = S && S.unlocked;
    S = s; offset = s.now - Date.now();
    $("where").textContent = (s.outlet ? s.outlet + " · " : "") + (s.addrs && s.addrs.length ? "PC " + s.addrs.join(", ") : "") + " · v" + s.version;
    var p = s.print || {}, h = "";
    h += s.service ? pill("", "Service running") : pill("warn", "Not running as a service");
    h += p.receiving ? pill("", "Printing · next token " + p.nextToken) : (p.enabled ? pill("bad", "Not receiving prints") : pill("off", "Printing off"));
    h += !s.ppSet ? pill("off", "Petpooja not set") : s.ppOK ? pill("", "Petpooja ✓") : pill("bad", "Petpooja ✕");
    h += !s.cloudSet ? pill("off", "Firebase off") : s.cloudOK ? pill("", "Firebase ✓") : pill("warn", "Firebase ✕");
    if (p.uncertain > 0) h += pill("bad", p.uncertain + " to check");
    $("pills").innerHTML = h;
    var b = $("banner"), msg = "", ok = false;
    if (p.enabled && !p.receiving && p.rxMsg) msg = p.rxMsg;
    else if (s.lastAlert && s.lastAlert.lvl === "bad" && now() - s.lastAlert.t < 5 * 60000) msg = "⚠ " + s.lastAlert.msg;
    else if (s.rollback) { msg = s.rollback; }
    b.hidden = !msg; b.textContent = msg; b.className = "banner" + (ok ? " ok" : "");
    if (s.lastAlert && s.lastAlert.lvl === "bad" && s.lastAlert.t > lastAlertSeen) {
      lastAlertSeen = s.lastAlert.t; LS.set("alertSeen", lastAlertSeen);
      if (s.sound) beep();
    }
    counts.prints = s.alertsRecent || "";
    if (!!wasUnlocked !== !!s.unlocked) render(); else renderRail();
  }).catch(function () {
    $("pills").innerHTML = pill("bad", "Console not answering");
  });
}
setInterval(function () { $("clock").textContent = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }); }, 1000);
if (/[?&]w=1/.test(location.search)) {
  var ping = function () { post("/window/ping").catch(function () {}); };
  ping(); setInterval(ping, 5000);
}

// ---- Dispatch ----------------------------------------------------------------------------------
var D = { mode: LS.get("d.mode", "open"), types: LS.get("d.types3", [1, 2, 3]), sort: LS.get("d.sort", "old"), q: "", data: null, hidden: {} };
function t0(o) { var sk = (D.data && D.data.skew) || 0; return o.punched ? o.punched + sk : o.seen; }
function tcls(ms) { var m = ms / 60000; return m >= 30 ? "dr" : m >= 15 ? "r" : m >= 10 ? "y" : ""; }
function dmatch(o) {
  var q = D.q.replace(/\D/g, "");
  if (!q) return true;
  var id = String(o.orderId || "").replace(/\D/g, "");
  return (id && id.slice(-q.length) === q) || String(o.kotNo || "") === q || String(otok(o) || "") === q;
}
VIEWS.dispatch = {
  html: function () {
    var tb = '<span class="types" role="group" aria-label="Order type">' + [1, 2, 3].map(function (t) { return '<button class="box sm" data-type="' + t + '" aria-pressed="' + (D.types.indexOf(t) >= 0) + '">' + typeName(t) + ' <b data-tc="' + t + '"></b></button>'; }).join("") + "</span>";
    return '<div class="bar"><div class="seg" role="group" aria-label="Show"><button data-mode="open" aria-pressed="' + (D.mode === "open") + '">Preparing</button><button data-mode="all" aria-pressed="' + (D.mode === "all") + '">All orders</button></div>' +
      tb + '<input type="search" id="dq" class="grow" placeholder="Search: last 4 digits of order ID, or KOT number" value="' + esc(D.q) + '" aria-label="Search">' +
      '<button class="box" id="dsort" aria-pressed="' + (D.sort === "old") + '">Longest waiting first</button><span class="mute" id="dcount"></span>' +
      '<div class="zoom-inline" id="zoombar"><button id="zminus">−</button><input type="range" id="zslider" min="50" max="150" step="5" value="100"><button id="zplus">+</button><span class="zv" id="zval">100%</span></div>' +
      '</div><div id="dlist"></div>';
  },
  init: function () {
    $("main").querySelectorAll("[data-mode]").forEach(function (b) { b.onclick = function () { D.mode = b.dataset.mode; LS.set("d.mode", D.mode); render(); }; });
    $("main").querySelectorAll("[data-type]").forEach(function (b) {
      b.onclick = function () {
        var t = +b.dataset.type, i = D.types.indexOf(t);
        if (i >= 0) D.types.splice(i, 1); else D.types.push(t);
        LS.set("d.types3", D.types); b.setAttribute("aria-pressed", String(i < 0)); drawDispatch();
      };
    });
    $("dsort").onclick = function () { D.sort = D.sort === "old" ? "new" : "old"; LS.set("d.sort", D.sort); this.setAttribute("aria-pressed", String(D.sort === "old")); drawDispatch(); };
    $("dq").oninput = function () { D.q = this.value; findSoon(); drawDispatch(); };
    $("dlist").addEventListener("click", function (e) {
      var b = e.target.closest("[data-ready]"); if (!b) return;
      var key = b.dataset.ready, card = b.closest(".dc");
      b.disabled = true; b.textContent = "Marking…";
      post("/console/api/ready", /^\d+$/.test(key) ? { kot: +key } : { job: key }).then(function (r) {
        if (r.ok) { D.hidden[key] = Date.now(); if (card) { card.classList.add("gone"); setTimeout(drawDispatch, 260); } }
        else { b.disabled = false; b.textContent = "Food ready"; alert(r.msg); }
      });
    });
  },
  load: function () {
    getJ("/console/api/dispatch").then(function (d) { D.data = d; drawDispatch(); }).catch(function () {});
    if (searching()) findNow();
  },
  every: 2000
};
// Search: 3+ digits look through every order of the last 3 days, whatever the filters show.
var findT = null;
function searching() { return D.q.replace(/\D/g, "").length >= 3; }
function findSoon() { clearTimeout(findT); D.found = null; if (searching()) findT = setTimeout(findNow, 250); }
function findNow() {
  var q = D.q.replace(/\D/g, "");
  getJ("/console/api/find?q=" + encodeURIComponent(q)).then(function (r) {
    if (r.q !== D.q.replace(/\D/g, "")) return; // typed on meanwhile
    D.found = r; drawDispatch();
  }).catch(function () {});
}
function detailCard(o, sk) {
  var c = brandColor(o.brand, o.type), items = (o.items || []).filter(function (i) { return i.s !== -9; });
  var st = { preparing: ["warn", "Preparing"], ready: ["ok", "Food ready"], dispatched: ["ok", "Picked up"], cancelled: ["bad", "Cancelled"] }[o.status] || ["", o.status];
  var p = o.punched ? o.punched + sk : o.seen, d0 = new Date(p), today = new Date(now());
  var day = d0.toDateString() === today.toDateString() ? "Today" : d0.toDateString() === new Date(now() - 864e5).toDateString() ? "Yesterday" : d0.toLocaleDateString();
  function step(label, t) { return "<div>" + esc(label) + "<b>" + (t ? hm(t) : "–") + "</b></div>"; }
  function mins(a, b) { return a && b && b > a ? Math.round((b - a) / 60000) + " min" : "–"; }
  return '<article class="det" style="--c:' + c + '"><div class="l"><div class="tk">' + tkHtml(o) + '</div><div class="bd">' + esc(o.brand || typeName(o.type)) + " · " + typeName(o.type) + "</div>" +
    '<div class="ids">' + idHtml(o) + "<span>KOT <b>" + esc(o.kotNo || "–") + "</b></span></div>" +
    "<ul>" + items.map(function (i) {
      return "<li>" + (i.q || 1) + "× " + esc(i.n) + (i.a || []).map(function (a) { return '<i class="ad">+ ' + (a.q || 1) + " × " + esc(a.n) + "</i>"; }).join("") + (i.nt ? '<i class="nt">Note: ' + esc(i.nt) + "</i>" : "") + "</li>";
    }).join("") + "</ul>" + (o.note ? '<div class="onote"><b>Note</b>' + esc(o.note) + "</div>" : "") + "</div>" +
    '<div class="r"><div class="rh"><b>' + esc(day) + '</b><span class="chip ' + st[0] + '">' + esc(st[1]) + "</span></div>" +
    '<div class="tl">' + step("Punched", p) + step("Printed", o.printed) + step("Food ready", o.ready) + step("Picked up", o.dispatched) + step("Delivered", o.delivered) + "</div>" +
    '<div class="kv"><span>Prep time <b>' + mins(p, o.ready) + "</b></span><span>Rider wait <b>" + mins(o.ready, o.dispatched) + "</b></span>" + (o.readyBy ? "<span>Ready by <b>" + esc(o.readyBy) + "</b></span>" : "") + (o.orderId ? "<span>Full ID <b>" + esc(o.orderId) + "</b></span>" : "") + "</div></div></article>";
}
function idHtml(o) {
  var d = String(o.orderId || "").replace(/\D/g, "");
  if (d.length < 4) return "<span>Order <b>" + esc(o.orderId || "–") + "</b></span>";
  return '<span>Order ' + esc(d.slice(0, -4)) + '<b class="l4">' + esc(d.slice(-4)) + "</b></span>";
}
function okey(o) { return o.kot ? String(o.kot) : o.job; }
// 4.22: online orders are known by the order's last 4 digits (as on the slip and the screens), no slot
function l4of(id) { var d = String(id || "").replace(/\D/g, ""); return d.slice(-4); }
function otok(o) { return o.type === 1 && l4of(o.orderId) ? l4of(o.orderId) : o.token || o.slot || ""; }
function oprinted(o) { return !!(o.token || o.slot || o.printed); }
function tkHtml(o) { var np = '<span class="chip warn" title="No Console slip printed for this order yet: ↻ prints it">not printed</span>'; return otok(o) ? esc(otok(o)) + (oprinted(o) ? "" : " " + np) : np; }
function jtok(j) { var m = j.metadata || {}; return (j.orderType === 1 || (j.platform && j.platform !== "Online")) && l4of(m.orderId) ? l4of(m.orderId) : j.token || "–"; }
function dispatchList() {
  var list = (D.data && D.data.orders || []).filter(function (o) {
    if (o.status === "cancelled" && D.mode === "open") return false;
    if (D.types.length && !o.printOnly && D.types.indexOf(o.type) < 0) return false; // a print-only order has no known type: always shown
    if (D.mode === "open" && (o.status !== "preparing" || D.hidden[okey(o)])) return false;
    return dmatch(o);
  });
  list.sort(function (a, b) { return D.sort === "old" ? t0(a) - t0(b) : t0(b) - t0(a); });
  return list;
}
function drawDispatch() {
  var el = $("dlist"); if (!el || !D.data) return;
  if (searching()) {
    var f = D.found, n = f ? f.orders.length : 0;
    $("dcount").textContent = f ? n + " found" : "searching…";
    el.className = "dfound";
    el.innerHTML = '<p class="hit">Searching every order of the last 3 days, whatever filter is selected · clear the box to go back</p>' +
      (!f ? "" : n ? f.orders.map(function (o) { return detailCard(o, f.skew || 0); }).join("") : '<p class="empty">No order of the last 3 days ends with “' + esc(D.q.replace(/\D/g, "")) + "”, and no KOT or slot has that number.</p>");
    return;
  }
  var list = dispatchList();
  counts.dispatch = (D.data.orders || []).filter(function (o) { return o.status === "preparing" && !D.hidden[okey(o)]; }).length || "";
  renderRail();
  $("dcount").textContent = list.length + (D.mode === "open" ? " preparing" : " orders");
  [1, 2, 3].forEach(function (t) { // how many are preparing per order type
    var n = (D.data.orders || []).filter(function (o) { return o.type === t && o.status === "preparing" && !D.hidden[okey(o)]; }).length, e = document.querySelector('[data-tc="' + t + '"]');
    if (e) e.textContent = n || "";
  });
  if (!list.length) { el.innerHTML = '<p class="empty">' + (D.q ? "No order matches “" + esc(D.q) + "”." : D.mode === "open" ? "Nothing waiting. New orders appear here as soon as Petpooja has them." : "No orders yet today.") + "</p>"; return; }
  if (D.mode === "all") { el.innerHTML = allOrdersTable(list); return; }
  el.className = "dgrid";
  el.innerHTML = list.map(function (o) {
    var c = brandColor(o.brand, o.type), start = t0(o), items = (o.items || []).filter(function (i) { return i.s !== -9; });
    return '<article class="dc" style="--c:' + c + '"><div class="t1"><div><div class="tk">' + tkHtml(o) + '</div><div class="bd">' + esc(o.brand || typeName(o.type)) + " · " + (o.printOnly ? '<span class="chip warn" title="Petpooja can\'t be read right now: shown from the print">from print</span>' : typeName(o.type)) +
      '</div></div><span class="tm ' + tcls(now() - start) + '" data-t0="' + start + '">' + mmss(now() - start) + "</span></div>" +
      '<div class="ids">' + idHtml(o) + "<span>KOT <b class=\"kot\">" + esc(o.kotNo || "–") + "</b> · punched <b>" + hm(o.punched || o.seen) + "</b></span></div>" +
      "<ul>" + items.map(function (i) {
        return "<li><span>" + (i.q || 1) + "×</span>" + esc(i.n) +
          (i.a || []).map(function (a) { return '<i class="ad" title="' + esc(a.g || "") + '">+ ' + (a.q || 1) + " × " + esc(a.n) + "</i>"; }).join("") +
          (i.nt ? '<i class="nt">Note: ' + esc(i.nt) + "</i>" : "") + "</li>";
      }).join("") + "</ul>" +
      (o.note ? '<div class="onote"><b>Note</b>' + esc(o.note) + "</div>" : "") +
      '<div class="ft"><button class="btn g" data-ready="' + esc(okey(o)) + '">Food ready</button>' +
      cardReprint(o, "rpb") + "</div></article>";
  }).join("");
  applyZoom();
  var zs = $("zslider");
  if (zs) {
    zs.oninput = function() { LS.set("zoom", this.value); applyZoom(); };
    $("zminus").onclick = function() { var v = Math.max(50, (+LS.get("zoom","100")) - 5); LS.set("zoom", String(v)); applyZoom(); };
    $("zplus").onclick = function() { var v = Math.min(150, (+LS.get("zoom","100")) + 5); LS.set("zoom", String(v)); applyZoom(); };
    $("zreset").onclick = function() { LS.set("zoom", "100"); applyZoom(); };
  }
}
function applyZoom() {
  var z = +(LS.get("zoom", "100")), el = $("dlist");
  if (!el) return;
  el.style.transform = "scale(" + (z / 100) + ")";
  el.style.transformOrigin = "top left";
  el.style.width = (10000 / z) + "%";
  var v = $("zval"); if (v) v.textContent = z + "%";
  var s = $("zslider"); if (s) s.value = z;
}
function cardReprint(o, cls) {
  if (!o.kot && !o.job) return "";
  return '<button class="btn ghost ' + cls + '" title="Print this KOT again (or now, if it never printed)" aria-label="Reprint" ' + (o.kot ? 'data-rpk="' + esc(o.kot) + '"' : 'data-rp="' + esc(o.job) + '"') + ' data-rpt="' + esc(o.type === 1 ? (o.brand || "Order") + " " + otok(o) : "token " + otok(o)) + '">' + (cls === "rpb" ? "↻" : "↻ Reprint") + "</button>";
}
function allOrdersTable(list) {
  $("dlist").className = "";
  var st = { preparing: "warn", ready: "ok", dispatched: "", cancelled: "bad" };
  return '<div class="panel tw"><table><thead><tr><th>Token</th><th>Brand</th><th>Order ID</th><th>KOT</th><th>Type</th><th>Items</th><th>Punched</th><th>Printed</th><th>Food ready</th><th>Dispatched</th><th>Delivered</th><th>Status</th><th></th></tr></thead><tbody>' +
    list.map(function (o) {
      var items = (o.items || []).filter(function (i) { return i.s !== -9; }).map(function (i) {
        return (i.q || 1) + "× " + i.n + (i.a || []).map(function (a) { return " + " + (a.q || 1) + "× " + a.n; }).join("") + (i.nt ? " (" + i.nt + ")" : "");
      }).join(", ") + (o.note ? " · Note: " + o.note : "");
      return "<tr><td>" + '<span class="tok">' + tkHtml(o) + "</span>" + '</td><td><span class="dot" style="--c:' + brandColor(o.brand, o.type) + '"></span> ' + esc(o.brand || "–") +
        '</td><td class="num" title="' + esc(o.orderId) + '">' + esc(last(o.orderId, 10) || "–") + '</td><td class="num">' + esc(o.kotNo || "–") + "</td><td>" + (o.printOnly ? '<span class="chip warn">from print</span>' : typeName(o.type)) +
        '</td><td class="wrap">' + esc(items) + '</td><td class="num">' + hms(o.punched || o.seen) + '</td><td class="num">' + (o.printed ? hms(o.printed) + (o.printMs ? ' <span class="mute">' + o.printMs + " ms</span>" : "") : "–") +
        '</td><td class="num">' + (o.ready ? hms(o.ready) + ' <span class="mute">' + esc(o.readyBy || "") + "</span>" : "–") + '</td><td class="num">' + hms(o.dispatched) + '</td><td class="num">' + hms(o.delivered) +
        '</td><td><span class="chip ' + (st[o.status] || "") + '">' + esc(o.status) + "</span></td><td>" + cardReprint(o, "sm") + "</td></tr>";
    }).join("") + "</tbody></table></div>";
}
setInterval(function () {
  document.querySelectorAll(".tm[data-t0]").forEach(function (e) { var ms = now() - +e.dataset.t0; e.textContent = mmss(ms); e.className = "tm " + tcls(ms); });
}, 1000);

// ---- Printers & rules --------------------------------------------------------------------------
var R = null, M = null, RP = [], RMain = "";
VIEWS.rules = {
  html: function () { return '<p class="help">Rules decide which printer gets which KOT. Each KOT gets one token; every matching rule prints, then the main printer as set below.</p><div id="rp"></div><div id="rl" class="rules"></div><div class="savebar"><button class="btn p" id="rsave">Save</button><button class="btn" id="radd">+ Add rule</button><span class="msg" id="rmsg" role="status"></span></div>'; },
  init: function () {
    Promise.all([getJ("/console/api/rules"), getJ("/console/api/menu")]).then(function (a) {
      R = a[0].options; RP = a[0].printers || []; RMain = a[0].main || ""; M = a[1];
      R.rules = R.rules || []; R.printers = R.printers || {}; R.lan = R.lan || [];
      drawPrinters(); drawRules();
    });
    $("radd").onclick = function () { R.rules.push({ id: "", name: "Rule " + (R.rules.length + 1), on: true, types: [], brands: [], itemMode: "", items: [], cats: [], part: "bill", action: "print", token: true, orderNo: true, copies: 1, printer: "", fallback: "" }); drawRules(); };
    $("rsave").onclick = function () {
      var b = this; b.disabled = true;
      post("/console/api/rules", { rules: R.rules, main: R.main, printers: R.printers, lan: R.lan, identifyWait: R.identifyWait, enabled: R.enabled, mainPrinter: RMain }).then(function (r) {
        b.disabled = false; $("rmsg").textContent = r.msg; $("rmsg").className = "msg " + (r.ok ? "ok" : "bad");
      });
    };
  }
};
function printerOptions(sel, emptyLabel) {
  var o = '<option value="">' + esc(emptyLabel) + "</option>";
  RP.forEach(function (p) { o += '<option value="' + esc(p.Name) + '"' + (p.Name === sel ? " selected" : "") + ">" + esc(p.Name.replace(/^lan:/, "")) + (p.lan ? " (network)" : "") + "</option>"; });
  return o;
}
function drawPrinters() {
  var rows = RP.map(function (p, i) {
    var fb = (R.printers[p.Name] || {}).fallback || "";
    return "<tr><td><b>" + esc(p.Name.replace(/^lan:/, "")) + '</b><div class="mute">' + esc(p.DriverName || "") + " · " + esc(p.PortName || "") + "</div></td><td>" +
      (p.Problem ? '<span class="chip bad">' + esc(p.Problem) + "</span>" : '<span class="chip ok">Ready</span>') + (p.jobs ? ' <span class="mute">' + p.jobs + " in queue</span>" : "") +
      '</td><td><select data-fb="' + i + '">' + printerOptions(fb, "No fallback") + '</select></td><td><button class="btn sm ghost" data-test="' + i + '">Test print</button></td></tr>';
  }).join("");
  $("rp").innerHTML = '<div class="panel"><div class="hd"><h2>Printers</h2><span class="sub">Fallback: used straight away when the printer is offline, out of paper or stuck.</span></div>' +
    '<div class="rrow" style="margin-bottom:10px"><span class="lbl">Main printer</span><select id="rmainp">' + printerOptions(RMain, "Choose the main printer") + '</select>' +
    '<select id="rmain"><option value="always">prints every KOT</option><option value="unmatched">prints only when no rule matched</option><option value="never">doesn\'t print</option></select>' +
    '</div><div class="rrow" style="margin-bottom:10px"><span class="lbl">This PC</span><button class="sw" id="rrx" role="switch" aria-checked="' + (R.enabled !== false) + '"></button><span class="sel">receives Petpooja prints (port 9100)</span>' +
    '<span class="lbl" style="margin-left:12px">Wait</span><select id="rwait">' + [500, 1000, 1500, 2000, 3000].map(function (v) { return '<option value="' + v + '"' + (v === R.identifyWait ? " selected" : "") + ">" + (v / 1000) + " s</option>"; }).join("") + '</select><span class="sel">for order details, then print anyway</span></div>' +
    '<div class="tw printers"><table><thead><tr><th>Printer</th><th>State</th><th>Fallback printer</th><th></th></tr></thead><tbody>' + (rows || '<tr><td colspan="4" class="mute">No printers found on this PC.</td></tr>') + "</tbody></table></div>" +
    '<div class="rrow" style="margin-top:10px"><span class="lbl">Network</span><input type="text" id="lname" placeholder="Name, e.g. Packing" style="width:160px"><input type="text" id="lip" placeholder="IP, e.g. 192.168.0.50" style="width:160px"><input type="number" id="lport" value="9100" style="width:90px" aria-label="Port"><button class="btn sm" id="ladd">Add network printer</button>' +
    R.lan.map(function (l, i) { return '<span class="chip">' + esc(l.name) + " · " + esc(l.ip) + ' <button class="btn sm ghost danger" data-ldel="' + i + '" aria-label="Remove">×</button></span>'; }).join("") + '<span class="msg" id="pmsg"></span></div></div>';
  $("rmain").value = R.main || "always";
  $("rmain").onchange = function () { R.main = this.value; };
  $("rmainp").onchange = function () { RMain = this.value; };
  $("rwait").onchange = function () { R.identifyWait = +this.value; };
  $("rrx").onclick = function () { R.enabled = !(R.enabled !== false); this.setAttribute("aria-checked", String(R.enabled)); };
  $("rp").querySelectorAll("[data-fb]").forEach(function (s) { s.onchange = function () { var p = RP[+s.dataset.fb].Name; R.printers[p] = { fallback: s.value }; }; });
  $("rp").querySelectorAll("[data-test]").forEach(function (b) {
    b.onclick = function () { $("pmsg").textContent = "Printing…"; post("/console/api/testprint", { Printer: RP[+b.dataset.test].Name }).then(function (r) { $("pmsg").textContent = r.msg; $("pmsg").className = "msg " + (r.ok ? "ok" : "bad"); }); };
  });
  $("ladd").onclick = function () {
    var n = $("lname").value.trim(), ip = $("lip").value.trim(), port = +$("lport").value || 9100;
    if (!n || !/^\d+\.\d+\.\d+\.\d+$/.test(ip)) { $("pmsg").textContent = "Give a name and an IP address."; $("pmsg").className = "msg bad"; return; }
    R.lan.push({ name: n, ip: ip, port: port }); RP.push({ Name: "lan:" + n, DriverName: "Network printer", PortName: ip + ":" + port, lan: true });
    drawPrinters(); drawRules();
  };
  $("rp").querySelectorAll("[data-ldel]").forEach(function (b) {
    b.onclick = function () { var l = R.lan.splice(+b.dataset.ldel, 1)[0]; RP = RP.filter(function (p) { return p.Name !== "lan:" + l.name; }); drawPrinters(); drawRules(); };
  });
}
function toggleIn(arr, v) { var i = arr.indexOf(v); if (i >= 0) arr.splice(i, 1); else arr.push(v); return i < 0; }
// "Add your own": a category or dish Petpooja hasn't sent yet (a new item); picks the menu doesn't list show here too.
function ownPicks(r, i) {
  var cats = {}, items = {}, no = r.itemMode === "none" ? " no" : "";
  (M.cats || []).forEach(function (c) { cats[c.name.toLowerCase()] = 1; c.items.forEach(function (it) { items[it.toLowerCase()] = 1; }); });
  var own = r.cats.filter(function (c) { return !cats[c.toLowerCase()]; }).map(function (c) { return '<button class="box' + no + '" data-r="' + i + '" data-c="' + esc(c) + '" aria-pressed="true" title="Category">' + esc(c) + " (category)</button>"; })
    .concat(r.items.filter(function (it) { return !items[it.toLowerCase()]; }).map(function (it) { return '<button class="box' + no + '" data-r="' + i + '" data-i="' + esc(it) + '" aria-pressed="true" title="Item">' + esc(it) + "</button>"; }));
  return '<div class="own">' + (own.length ? '<span class="sel">Your own:</span>' + own.join("") : "") +
    '<input type="text" data-r="' + i + '" data-own placeholder="Add your own: a category or item name, exactly as in Petpooja" aria-label="Add your own category or item">' +
    '<button class="btn sm" data-r="' + i + '" data-addc>Add as category</button><button class="btn sm" data-r="' + i + '" data-addi>Add as item</button></div>';
}
function drawRules() {
  var el = $("rl");
  if (!R.rules.length) { el.innerHTML = '<p class="empty">No rules: every KOT prints on the main printer. Add a rule to send KOTs to other printers.</p>'; return; }
  var brands = (M.brands || []).slice();
  R.rules.forEach(function (r) { (r.brands || []).forEach(function (b) { if (brands.indexOf(b) < 0) brands.push(b); }); });
  el.innerHTML = R.rules.map(function (r, i) {
    r.types = r.types || []; r.brands = r.brands || []; r.items = r.items || []; r.cats = r.cats || [];
    var types = (M.types || []).map(function (t) { return '<button class="box" data-r="' + i + '" data-t="' + t.id + '" aria-pressed="' + (r.types.indexOf(t.id) >= 0) + '">' + esc(t.name) + "</button>"; }).join("");
    var bs = brands.map(function (b) { return '<button class="box" data-r="' + i + '" data-b="' + esc(b) + '" aria-pressed="' + (r.brands.indexOf(b) >= 0) + '">' + esc(b) + "</button>"; }).join("");
    var picker = "";
    if (r.itemMode) {
      picker = '<div class="picker">' + (M.cats || []).map(function (c) {
        var on = r.cats.indexOf(c.name) >= 0, n = c.items.filter(function (it) { return r.items.indexOf(it) >= 0; }).length;
        return '<details class="cat"' + (n ? " open" : "") + '><summary><button class="box' + (r.itemMode === "none" ? " no" : "") + '" data-r="' + i + '" data-c="' + esc(c.name) + '" aria-pressed="' + on + '">' + esc(c.name) + "</button>" +
          '<span class="sel">' + c.items.length + " items" + (n ? " · " + n + " picked" : "") + '</span></summary><div class="items">' +
          c.items.map(function (it) { return '<button class="box' + (r.itemMode === "none" ? " no" : "") + '" data-r="' + i + '" data-i="' + esc(it) + '" aria-pressed="' + (on || r.items.indexOf(it) >= 0) + '"' + (on ? " disabled" : "") + ">" + esc(it) + "</button>"; }).join("") + "</div></details>";
      }).join("") + ((M.cats || []).length ? "" : '<span class="sel">The menu appears here once Petpooja is connected.</span>') + ownPicks(r, i) + "</div>";
    }
    var what = r.action === "skip" ? "skip" : r.part === "items" ? "items" : "bill";
    return '<div class="rule' + (r.on ? "" : " off") + '"><div class="rrow"><button class="sw" role="switch" aria-label="Rule on" data-r="' + i + '" data-on aria-checked="' + !!r.on + '"></button>' +
      '<input type="text" class="rname" data-r="' + i + '" data-name value="' + esc(r.name) + '" aria-label="Rule name"><button class="btn sm ghost" data-r="' + i + '" data-up' + (i ? "" : " disabled") + ">↑</button>" +
      '<button class="btn sm ghost danger" data-r="' + i + '" data-del>Delete</button></div>' +
      '<div class="rrow"><span class="lbl">Order type</span>' + types + '<span class="sel">' + (r.types.length ? "" : "any") + "</span></div>" +
      '<div class="rrow"><span class="lbl">Brand</span>' + bs + '<span class="sel">' + (r.brands.length ? "" : "any") + "</span></div>" +
      '<div class="rrow" style="align-items:flex-start"><span class="lbl" style="padding-top:8px">Items</span><select data-r="' + i + '" data-mode>' +
      [["", "Any items"], ["any", "Has any of"], ["none", "Has none of"], ["only", "Only these"]].map(function (m) { return '<option value="' + m[0] + '"' + (r.itemMode === m[0] ? " selected" : "") + ">" + m[1] + "</option>"; }).join("") + "</select>" + picker + "</div>" +
      '<div class="rrow"><span class="lbl">Print</span><select data-r="' + i + '" data-what><option value="bill"' + (what === "bill" ? " selected" : "") + '>Whole KOT</option><option value="items"' + (what === "items" ? " selected" : "") + '>Only the matching items</option><option value="skip"' + (what === "skip" ? " selected" : "") + ">Don't print (not even on the main printer)</option></select>" +
      (what === "skip" ? "" : '<label class="sel"><input type="checkbox" data-r="' + i + '" data-token' + (r.token ? " checked" : "") + '> Token</label><label class="sel"><input type="checkbox" data-r="' + i + '" data-orderno' + (r.orderNo ? " checked" : "") + '> Order no.</label>' +
        '<label class="sel">Copies <input type="number" min="1" max="5" value="' + (r.copies || 1) + '" data-r="' + i + '" data-copies style="width:58px"></label>' +
        '<select data-r="' + i + '" data-printer>' + printerOptions(r.printer, "Choose printer") + '</select><select data-r="' + i + '" data-fallback>' + printerOptions(r.fallback, "Printer's own fallback") + "</select>") +
      "</div></div>";
  }).join("");
}
document.addEventListener("click", function (e) {
  if (tab !== "rules" || !R) return;
  var b = e.target.closest("[data-r]"); if (!b || b.tagName === "SELECT" || b.tagName === "INPUT") return;
  var r = R.rules[+b.dataset.r]; if (!r) return;
  if ("t" in b.dataset) { toggleIn(r.types, +b.dataset.t); drawRules(); }
  else if ("b" in b.dataset) { toggleIn(r.brands, b.dataset.b); drawRules(); }
  else if ("c" in b.dataset) { e.preventDefault(); toggleIn(r.cats, b.dataset.c); drawRules(); }
  else if ("i" in b.dataset) { toggleIn(r.items, b.dataset.i); drawRules(); }
  else if ("addc" in b.dataset || "addi" in b.dataset) {
    var inp = b.parentNode.querySelector("[data-own]"), v = inp ? inp.value.trim().replace(/\s+/g, " ") : "";
    if (!v) { if (inp) inp.focus(); return; }
    var arr = "addc" in b.dataset ? r.cats : r.items;
    if (!arr.some(function (x) { return x.toLowerCase() === v.toLowerCase(); })) arr.push(v);
    drawRules();
  }
  else if ("on" in b.dataset) { r.on = !r.on; drawRules(); }
  else if ("del" in b.dataset) { if (confirm("Delete the rule “" + r.name + "”?")) { R.rules.splice(+b.dataset.r, 1); drawRules(); } }
  else if ("up" in b.dataset) { var i = +b.dataset.r; if (i > 0) { R.rules.splice(i - 1, 0, R.rules.splice(i, 1)[0]); drawRules(); } }
});
document.addEventListener("change", function (e) {
  if (tab !== "rules" || !R) return;
  var t = e.target, r = R.rules[+t.dataset.r]; if (!r) return;
  if ("mode" in t.dataset) { r.itemMode = t.value; drawRules(); }
  else if ("what" in t.dataset) { r.action = t.value === "skip" ? "skip" : "print"; r.part = t.value === "items" ? "items" : "bill"; drawRules(); }
  else if ("token" in t.dataset) r.token = t.checked;
  else if ("orderno" in t.dataset) r.orderNo = t.checked;
  else if ("copies" in t.dataset) r.copies = Math.max(1, Math.min(5, +t.value || 1));
  else if ("printer" in t.dataset) r.printer = t.value;
  else if ("fallback" in t.dataset) r.fallback = t.value;
});
document.addEventListener("input", function (e) {
  if (tab !== "rules" || !R) return;
  var t = e.target; if ("name" in t.dataset && R.rules[+t.dataset.r]) R.rules[+t.dataset.r].name = t.value;
});

// ---- Print timing ------------------------------------------------------------------------------
VIEWS.timing = {
  html: function () { return '<div class="stats" id="tst"></div><div class="panel"><div class="hd"><h2>Prints</h2><span class="sub">From the KOT reaching this PC to the printer queue · latest 200</span></div><div class="tw" id="ttab"></div></div>'; },
  load: function () {
    getJ("/console/api/jobs").then(function (d) {
      var jobs = d.jobs || [], ms = jobs.filter(function (j) { return j.printMs > 0; }).map(function (j) { return j.printMs; });
      var fast = ms.slice(0, 50).filter(function (v) { return v <= 300; }).length, by = {};
      jobs.forEach(function (j) { by[j.identBy || "–"] = (by[j.identBy || "–"] || 0) + 1; });
      var sorted = ms.slice().sort(function (a, b) { return a - b; }), med = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
      $("tst").innerHTML = '<div class="stat good"><div class="l">KOT → printer</div><div class="v">' + (med ? med + " ms" : "–") + '</div><div class="s">median</div></div>' +
        '<div class="stat"><div class="l">Under 0.3 s</div><div class="v">' + (ms.length ? Math.round(fast * 100 / Math.min(50, ms.length)) + "%" : "–") + '</div><div class="s">last 50 prints</div></div>' +
        '<div class="stat"><div class="l">Order found by</div><div class="v" style="font-size:16px">' + Object.keys(by).map(function (k) { return esc(k) + " " + by[k]; }).join(" · ") + '</div><div class="s">Petpooja list / OCR / slip text</div></div>' +
        '<div class="stat"><div class="l">Next token</div><div class="v">' + esc(d.print.nextToken) + '</div><div class="s">cycle 1–' + esc(d.print.tokenLimit) + "</div></div>";
      $("ttab").innerHTML = jobs.length ? "<table><thead><tr><th>Received</th><th>Token</th><th>Brand</th><th>Order ID</th><th>KOT</th><th>Found by</th><th>Order found</th><th>Printed</th><th>Slips</th><th>State</th></tr></thead><tbody>" +
        jobs.map(function (j) {
          var m = j.metadata || {}, outs = (j.outs || []).map(function (o) {
            return '<span class="chip ' + (o.ok ? (o.fallback ? "warn" : "ok") : "bad") + '" title="' + esc(o.error || "") + '">' + esc(o.rule) + " → " + esc(String(o.printer).replace(/^lan:@?/, "")) + (o.copies > 1 ? " ×" + o.copies : "") + (o.fallback ? " (fallback)" : "") + "</span>";
          }).join(" ");
          return '<tr><td class="num">' + hms(j.recv || Date.parse(j.createdAt)) + '</td><td><span class="tok">' + esc(jtok(j)) + "</span></td><td>" + esc(m.brand || "–") + '</td><td class="num" title="' + esc(m.orderId) + '">' + esc(last(m.orderId, 10) || "–") +
            '</td><td class="num">' + esc(j.kotNo || "–") + "</td><td>" + esc(j.identBy || "–") + '</td><td class="num">' + (j.identMs ? j.identMs + " ms" : "–") + '</td><td class="num">' + (j.printMs ? "<b>" + j.printMs + " ms</b>" : "–") +
            '</td><td class="wrap">' + (outs || '<span class="mute">' + esc(j.destination || "") + "</span>") + '</td><td><span class="chip ' + ({ sent: "ok", uncertain: "bad", queued: "warn", reading: "warn", sending: "warn" }[j.status] || "") + '" title="' + esc(j.error || "") + '">' + esc(j.status) + "</span></td></tr>";
        }).join("") + "</tbody></table>" : '<p class="empty">No prints yet. They appear here as Petpooja sends KOTs to this PC.</p>';
    }).catch(function () {});
  },
  every: 3000
};

// ---- Alerts ------------------------------------------------------------------------------------
VIEWS.alerts = {
  html: function () { return '<div class="panel"><div class="hd"><h2>Alerts</h2><span class="sub">Printer problems, fallback prints and prints that need checking</span></div><div id="al"></div></div>'; },
  load: function () {
    getJ("/console/api/alerts").then(function (d) {
      var a = d.alerts || [];
      $("al").innerHTML = a.length ? '<div class="tw"><table><thead><tr><th>Time</th><th>Printer</th><th>What happened</th></tr></thead><tbody>' + a.map(function (x) {
        return '<tr><td class="num">' + hms(x.t) + "</td><td>" + esc(String(x.printer || "–").replace(/^lan:@?/, "")) + '</td><td class="wrap"><span class="chip ' + (x.lvl === "bad" ? "bad" : x.lvl) + '">' + (x.lvl === "bad" ? "!" : "i") + "</span> " + esc(x.msg) + "</td></tr>";
      }).join("") + "</tbody></table></div>" : '<p class="empty">No alerts. Printer problems show here, with a sound and a red line at the top.</p>';
    }).catch(function () {});
  },
  every: 3000
};

// ---- Apps --------------------------------------------------------------------------------------
VIEWS.apps = {
  html: function () { return '<div class="apps" id="apl"></div>'; },
  load: function () {
    getJ("/console/api/apps").then(function (d) {
      var link = (d.links || [])[0] || "";
      $("apl").innerHTML = '<div class="panel"><h2>Install the apps</h2><p class="help">Scan with the TV or phone:</p><p><b>' + esc(link || "No network address") + '</b></p><div class="qr" id="qrall"></div></div>' +
        (d.apps || []).map(function (a) {
          return '<div class="panel"><h2>' + esc(a.Name) + '</h2><p class="help">' + esc(a.What) + "</p>" + (a.Ready ? '<p><span class="chip ok">Build ' + a.Build + " · " + esc(a.Size) + "</span></p>" : '<p><span class="chip warn">' + esc(a.State) + "</span></p>") + "</div>";
        }).join("");
      if (link && window.QRCode) new QRCode($("qrall"), { text: link, width: 160, height: 160, correctLevel: QRCode.CorrectLevel.M });
    }).catch(function () {});
  }
};

// ---- Bridge: KOT printing by the Console (direct.go) -------------------------------------------------
var KP = null, KPmsg = null, KPhelp = false, KPdirty = false, KPline = -1, KPcat = {}, KPother = false;
var KPsec = (function () { var v = LS.get("kp.sec", null); return v && typeof v === "object" ? v : { s1: true, s2: false, s3: false }; })();
VIEWS.kotprint = {
  html: function () { return '<div id="kp"><p class="help">Loading…</p></div>'; },
  load: function () {
    getJ("/console/api/direct").then(function (d) {
      KP = d; KPdirty = false; var c = KP.cfg;
      c.lines = c.lines || []; c.subs = c.subs || []; c.types = c.types || []; c.mains = c.mains || [];
      c.mains.forEach(function (x) { x.backups = x.backups || []; x.skip = x.skip || []; x.chans = x.chans || []; });
      c.subs.forEach(function (x) { x.cats = x.cats || []; x.items = x.items || []; x.backups = x.backups || []; x.skip = x.skip || []; x.chans = x.chans || []; });
      c.lines.forEach(function (x) { x.cats = x.cats || []; x.items = x.items || []; x.backups = x.backups || []; x.skip = x.skip || []; x.chans = x.chans || []; });
      c.extraChans = c.extraChans || []; KP.chans = KP.chans || []; KP.menu = KP.menu || []; if (KPline >= c.lines.length) KPline = -1; KP.lan = d.lan || [];
      kpDraw();
    }).catch(function () {});
  }
};
var KP_OT = [["D", "Delivery"], ["P", "Pick up"], ["I", "Dine in"], ["S", "Self service"]];
var KP_HELP = [
  ["1 · How printing works", ["The Console prints every KOT from Petpooja's KOT list: <b>one slip per order</b>. Online orders are known by the <b>order's last 4 digits and the channel</b> (6212 · Swiggy): on the slip, the TVs, the scanners and every screen.", "Petpooja's own slips (KOT, bill) still reach this PC: they are only read (OTP / passcode, Bolt) and never printed."]],
  ["2 · Add printers", ["<b>Main printers → + Add printer → Main</b>: prints the whole bill: online orders start with the order's last 4 digits and the channel (Swiggy, Zomato), others with the token; then the OTP and barcode. It goes with the order. Add more mains for more copies (e.g. packing).", "<b>Sub main</b>: bills that contain the chosen categories or items print whole on it instead of the main.", "<b>KOT printers</b> (counters): + Add KOT printer, choose the printer, then tick whole categories or open a category and tick single items. It prints a plain KOT slip (date, KOT number, order type, its dishes). A dish ticked for two KOT printers prints on both."]],
  ["3 · For", ["Tap <b>Pick up</b>, <b>Dine in</b>, <b>Self service</b> to switch them on or off for that printer.", "<b>Online</b> opens its channels: <b>All</b> (new channels too), pick channels, or <b>Off</b>. A new channel from Petpooja shows with its first order; + Add channel adds one before.", "An order no printer is set for is <b>not printed</b>."]],
  ["4 · Safety net (automatic)", ["A printer fails: its <b>backup</b> prints.", "No printer answers: the slip <b>waits</b> (Live › Prints) and prints by itself, oldest first, as soon as a printer answers. You can clear waiting slips, or print them all on another printer. A slip waiting 60 min is cleared, so yesterday's orders never print in the morning.", "A KOT with no slip (punched in the last 10 min) prints at once, with an alert. ↻ on an order prints it, also one that never printed.", "Petpooja can't be read: new KOTs print as soon as it can be read again. Turn on the emergency switch to print Petpooja's own slips meanwhile."]],
  ["5 · Emergency switch", ["On: Petpooja's slips print (with slots) instead of the Console's, on the main printers here. Off again: the Console prints."]]
];
function kpSel(val, cls, attr) {
  var o = '<option value="">Choose a printer</option>' + (KP.printers || []).map(function (p) { return '<option value="' + esc(p.name) + '"' + (p.name === val ? " selected" : "") + ">" + esc(p.label) + "</option>"; }).join("");
  if (val && !(KP.printers || []).some(function (p) { return p.name === val; })) o += '<option value="' + esc(val) + '" selected>' + esc(val) + " (not found)</option>";
  return '<select class="kp-sel ' + (cls || "") + '" ' + (attr || "") + ">" + o + "</select>";
}
function kpState(name) {
  var p = (KP.printers || []).filter(function (x) { return x.name === name; })[0];
  if (!name) return "";
  if (!p) return '<span class="kp-st bad">● not found</span>';
  return p.problem ? '<span class="kp-st bad">● ' + esc(p.problem) + "</span>" : '<span class="kp-st ok">● Ready · ' + p.mm + " mm · auto cut</span>";
}
// the printer objects by key: "m" main, "s0" sub main, "l0" line
function kpObj(k) {
  var c = KP.cfg;
  return (k[0] === "m" ? c.mains : k[0] === "s" ? c.subs : c.lines)[+k.slice(1)];
}
function kpDOn(o, on) { var i = o.skip.indexOf("D"); if (on && i >= 0) o.skip.splice(i, 1); if (!on && i < 0) o.skip.push("D"); }
function kpSwitch(k, off) { return '<button class="kp-tg' + (off ? "" : " on") + '" data-tog="' + k + '" aria-pressed="' + !off + '" aria-label="Printer on / off"><i></i></button><span class="kp-tgl' + (off ? " off" : "") + '">' + (off ? "Off" : "On") + "</span>"; }
var KPexp = {}; // printers whose Delivery / Online channels are open
function kpChanLabel(o) {
  if (o.skip.indexOf("D") >= 0) return "off";
  if (!o.chans.length) return "All channels";
  return o.chans.length <= 2 ? o.chans.join(", ") : o.chans.length + " channels";
}
function kpTypes(k, o) {
  var skip = o.skip, open = !!KPexp[k], dOn = skip.indexOf("D") < 0;
  var h = '<div class="kp-ot2">' + KP_OT.map(function (t) {
    var on = skip.indexOf(t[0]) < 0;
    if (t[0] === "D") return '<button class="kp-o kp-dch' + (on ? " on" : "") + (open ? " open" : "") + '" data-dch="' + k + '" aria-expanded="' + open + '">' + (on ? "✓ " : "") + "Online <i>· " + esc(kpChanLabel(o)) + "</i> " + (open ? "▴" : "▾") + "</button>";
    return '<button class="kp-o' + (on ? " on" : "") + '" data-ot="' + k + ":" + t[0] + '" aria-pressed="' + on + '">' + (on ? "✓ " : "") + t[1] + "</button>";
  }).join("") + "</div>";
  if (!open) return h;
  var all = dOn && !o.chans.length, list = KP.chans || [];
  h += '<div class="kp-chans">' +
    '<button class="kp-o all' + (all ? " on" : "") + '" data-chall="' + k + '">' + (all ? "✓ " : "") + "All channels</button>" +
    list.map(function (ch, i) { var on = dOn && (all || o.chans.some(function (x) { return x.toLowerCase() === ch.toLowerCase(); })); return '<button class="kp-o' + (on ? " on" : "") + (all ? " soft" : "") + '" data-ch="' + k + ":" + i + '">' + (on ? "✓ " : "") + esc(ch) + "</button>"; }).join("") +
    '<button class="kp-o offb' + (dOn ? "" : " on") + '" data-choff="' + k + '">' + (dOn ? "" : "✓ ") + "Off</button>" +
    '<span class="kp-chadd"><input id="kpCh_' + k + '" placeholder="+ Add channel" aria-label="Add a channel"><button class="kp-add" data-chadd="' + k + '">Add</button></span>' +
    "</div>";
  return h;
}
function kpBackups(list, k) {
  return '<div class="kp-row"><span class="kp-lbl">Backup</span>' + list.map(function (b, i) { return '<span class="kp-bk">' + (i + 1) + " · " + kpSel(b, "", 'data-bk="' + k + ":" + i + '"') + '<button class="kp-x" data-bkdel="' + k + ":" + i + '" aria-label="Remove backup">×</button></span>'; }).join("") +
    (list.length < 3 ? '<button class="kp-add" data-bkadd="' + k + '">+ Backup</button>' : "") + "</div>";
}
function kpPick(attr, taken, cats, items) {
  var o = '<option value="">+</option>';
  if (cats) o += '<optgroup label="Categories">' + (KP.cats || []).filter(function (x) { return taken.indexOf("c:" + x) < 0; }).map(function (x) { return '<option value="c:' + esc(x) + '">' + esc(x) + "</option>"; }).join("") + "</optgroup>";
  if (items) o += '<optgroup label="Items">' + (KP.items || []).filter(function (x) { return taken.indexOf("i:" + x) < 0; }).map(function (x) { return '<option value="i:' + esc(x) + '">' + esc(x) + "</option>"; }).join("") + "</optgroup>";
  return '<select class="kp-sel kp-addval" ' + attr + ">" + o + "</select>";
}
var KPadd = false, KPnet = false, KPfind = null; // KPfind: null, "busy", or the Find result
function kpFound() {
  if (!KPfind || KPfind === "busy") return "";
  var f = KPfind.found || [];
  if (!f.length) return '<p class="mute kp2-found">No printer found on ' + esc((KPfind.nets || []).join(", ") || "this network") + ". Is the printer on, and on the same network as this PC? You can still type its IP.</p>";
  return '<table class="kp2-found"><thead><tr><th>Found on the shop network</th><th>Address now</th><th>Hardware ID (never changes)</th><th></th><th></th></tr></thead><tbody>' + f.map(function (x, i) {
    return "<tr><td>" + (x.name ? "<b>" + esc(x.name) + '</b> <span class="mute">already added' + (x.moved ? " · moved from " + esc(x.moved) : "") + "</span>" : "New printer") + '</td><td class="num">' + esc(x.ip) + '</td><td class="num">' + esc(x.mac || "not read") + "</td><td>" +
      (x.name ? '<span class="chip ok">in use</span>' : '<span class="chip warn">new</span>') + "</td><td>" + (x.name ? "" : '<input id="kpFn' + i + '" placeholder="Name it, e.g. Chaat counter"> <button class="kp-savebtn dirty" data-fadd="' + i + '">Add</button> ') +
      '<button class="btn ghost sm" data-ftest="' + esc(x.ip) + '">Test print</button></td></tr>';
  }).join("") + '</tbody></table><p class="mute">Test print makes that printer print its own address, so you know which one it is.</p>';
}
function kpBk(list, k) {
  return list.map(function (b, i) { return '<span class="kp-bk2">' + kpSel(b, "sm", 'data-bk="' + k + ":" + i + '"') + '<button class="kp-x" data-bkdel="' + k + ":" + i + '" aria-label="Remove backup">×</button></span>'; }).join("") +
    (list.length < 3 ? '<button class="kp-plus" data-bkadd="' + k + '" aria-label="Add a backup printer">+</button>' : "");
}
function kpDraw() {
  var c = KP.cfg, H = KP.health || {}, em = c.mode !== "console";
  var good = !em && H.pp && !(H.badPrinters || []).length && !H.mismatches;
  var h = '<div class="panel kp2-st"><span class="kp2-big ' + (em ? "warn" : good ? "ok" : "bad") + '">' + (em ? "⚠ Emergency: Petpooja's slips print" : good ? "✓ Printing OK" : "⚠ Check printing") + "</span>" +
    '<span class="kp2-pill ' + (H.pp ? "" : "bad") + '">Petpooja ' + (H.pp ? "✓" : "✕ not reading") + "</span>" +
    '<span class="kp2-pill ' + ((H.badPrinters || []).length ? "bad" : "") + '">' + ((H.badPrinters || []).length ? "✕ " + esc(H.badPrinters.join(", ")) : c.mains.concat(c.subs, c.lines).some(function (x) { return x.printer; }) ? "Printers ✓" : "No printer set yet") + "</span>" +
    '<span class="kp2-pill">Today ' + (H.orders || 0) + " orders · " + (H.slips || 0) + " slips</span>" +
    '<span class="kp2-pill ' + (H.mismatches ? "bad" : "") + '">' + (H.mismatches || 0) + " slot mismatches</span>" +
    (H.backups ? '<span class="kp2-pill warn">' + H.backups + " backup" + (H.backups > 1 ? "s" : "") + " used</span>" : "") +
    '<span class="kp-sp"></span><button class="kp-tg' + (em ? " on warn" : "") + '" id="kpEmerg" aria-pressed="' + em + '" aria-label="Emergency switch"><i></i></button><span class="mute" title="Petpooja&#39;s own slips print (Bridge Print), for when the Console&#39;s printing has a problem">Emergency</span>' +
    '<button class="kp-help' + (KPhelp ? " on" : "") + '" id="kpHelp" aria-expanded="' + KPhelp + '">❓ Help</button><button class="kp-savebtn' + (KPdirty ? " dirty" : "") + '" data-save="1">' + (KPdirty ? "Save changes" : "Saved ✓") + "</button></div>" +
    (KPmsg ? '<p class="msg kp-topmsg ' + (KPmsg.ok ? "ok" : "bad") + '">' + esc(KPmsg.msg) + "</p>" : "");
  if (KPhelp) h += '<div class="panel kp-helpbox"><div class="kp-hd"><h2>❓ How printing works</h2><a href="#" id="kpExpand">Expand all</a></div>' + KP_HELP.map(function (x) { return "<details><summary>" + x[0] + "</summary><ul>" + x[1].map(function (l) { return "<li>" + l + "</li>"; }).join("") + "</ul></details>"; }).join("") + "</div>";
  h += kpStep1() + kpStep2() + kpStep3();
  if (KPdirty) h += '<div class="kp-bar" role="status"><span>● Unsaved changes: printing works as before until you save.</span><button class="kp-savebtn dirty" data-save="1">Save changes</button><button class="kp-discard" id="kpDiscard">Discard</button></div>';
  var open = [].map.call(document.querySelectorAll("#kp details"), function (d) { return d.open; });
  $("kp").innerHTML = h;
  document.querySelectorAll("#kp details").forEach(function (d, i) { if (open[i]) d.open = true; });
}
// ---- KOT printers (4.17): as Petpooja's Assign Printer. Tick categories or single items per printer.
function kpEq(a, b) { return String(a).toLowerCase() === String(b).toLowerCase(); }
function kpIn(list, v) { return (list || []).some(function (x) { return kpEq(x, v); }); }
function kpDrop(list, v) { for (var i = list.length - 1; i >= 0; i--) if (kpEq(list[i], v)) list.splice(i, 1); }
function kpLabel(name) { var p = (KP.printers || []).filter(function (x) { return x.name === name; })[0]; return p ? p.label : (name || "").replace(/^lan:@?/, ""); }
function kpSum(l) {
  if (l.all) return "All categories";
  var a = []; if (l.cats.length) a.push(l.cats.length + (l.cats.length > 1 ? " categories" : " category")); if (l.items.length) a.push(l.items.length + (l.items.length > 1 ? " items" : " item"));
  return a.join(" · ") || "nothing ticked yet";
}
function kpOthers(i, cat, item) { // the other KOT printers that print this category / item
  return KP.cfg.lines.filter(function (l, j) { return j !== i && l.printer && (l.all || kpIn(l.cats, cat) || (item ? kpIn(l.items, item) : false)); }).map(function (l) { return kpLabel(l.printer); });
}
// ---- 4.19: the page in three steps that minimise --------------------------------------------------
function kpPr(name) { return (KP.printers || []).filter(function (x) { return x.name === name; })[0]; }
function kpLanOf(name) { var n = String(name || "").replace(/^lan:/, ""); return (KP.lan || []).filter(function (l) { return kpEq(l.name, n); })[0]; }
function kpUses(name) { // what this printer is used for in the settings
  var c = KP.cfg, u = [];
  if (c.mains.some(function (x) { return x.printer === name; })) u.push("Main");
  if (c.subs.some(function (x) { return x.printer === name; })) u.push("Sub main");
  if (c.lines.some(function (x) { return x.printer === name; })) u.push("KOT");
  if (c.mains.concat(c.subs, c.lines).some(function (x) { return (x.backups || []).indexOf(name) >= 0; })) u.push("backup");
  return u;
}
function kpTestBtn(name) { return name ? '<button class="btn ghost sm" data-tp="' + esc(name) + '">Test print</button>' : ""; }
function kpDotOf(name) { var p = kpPr(name); return '<span class="kk-dot' + (!name || !p || p.problem ? " bad" : "") + '"></span>'; }
function kpSecHd(k, n, title, sum, bad) {
  var open = !!KPsec[k];
  return '<button class="ks-hd" data-ksec="' + k + '" aria-expanded="' + open + '"><span class="ks-n">' + n + "</span><b>" + title + "</b><small" + (bad ? ' class="bad"' : "") + ">" + sum + '</small><span class="ks-ar">' + (open ? "▾" : "▸") + "</span></button>";
}
var KP_VIRTUAL = /pdf|xps|onenote|fax|anydesk|send to|snagit|adobe/i;
function kpStep1() {
  var used = {}, list = (KP.printers || []).filter(function (p) { var u = kpUses(p.name).length; used[p.name] = u; return p.lan || u || !KP_VIRTUAL.test(p.name); });
  var shown = list.filter(function (p) { return p.lan || used[p.name] || KPother; }), hidden = list.length - shown.length;
  var bad = shown.filter(function (p) { return p.problem && (p.lan || used[p.name]); }).length;
  var sum = shown.length ? shown.length + (shown.length === 1 ? " printer" : " printers") + (bad ? " · " + bad + " not answering" : " · all answering") : "no printer yet: Find network printers, or install a USB printer in Windows";
  var h = '<div class="panel ks">' + kpSecHd("s1", 1, "Printers at this outlet", sum, bad);
  if (!KPsec.s1) return h + "</div>";
  h += '<div class="ks-body">' + shown.map(function (p) {
    var l = p.lan ? kpLanOf(p.name) : null, u = kpUses(p.name);
    var where = p.lan ? (l ? esc(l.ip) + (l.mac ? ' · <span title="Hardware ID ' + esc(l.mac) + ': the Console follows it if its address changes">follows ✓</span>' : "") : "") : esc(p.driver || p.port || "");
    return '<div class="ks-row"><span class="kk-dot' + (p.problem ? " bad" : "") + '"></span><b>' + esc(p.label) + '</b><span class="ks-tag' + (p.lan ? "" : " u") + '">' + (p.lan ? "Network" : "USB · Windows") + '</span><span class="ks-where">' + where + (p.problem ? ' · <span class="bad">' + esc(p.problem) + "</span>" : "") + '</span><span class="mute">' + esc(u.join(" · ") || "not used yet") + "</span>" + kpTestBtn(p.name) +
      (p.lan ? '<button class="kp-x" data-netdel="' + esc(p.name.replace(/^lan:/, "")) + '" aria-label="Remove this network printer" title="Remove">×</button>' : "<span></span>") + "</div>";
  }).join("") + (hidden ? '<button class="ks-more" id="kpOther">' + (KPother ? "Hide" : "Show") + " other Windows printers (" + hidden + ")</button>" : (KPother ? '<button class="ks-more" id="kpOther">Hide other Windows printers</button>' : "")) +
    '<div class="kp-row ks-add"><button class="kp-add" id="kpNetFind"' + (KPfind === "busy" ? " disabled" : "") + ">" + (KPfind === "busy" ? "Looking on the network…" : "🔍 Find network printers") + '</button><button class="btn ghost sm" id="kpNetBtn" aria-expanded="' + KPnet + '">+ Add by IP</button><span class="mute">USB printers installed in Windows show here by themselves. Adding a printer here doesn\'t install anything on this PC.</span></div>' +
    (KPnet ? '<div class="kp-row kp2-net"><input id="kpNetName" placeholder="Name, e.g. Packing"><input id="kpNetIP" placeholder="IP, e.g. 192.168.1.50"><input id="kpNetPort" value="9100" style="width:80px" aria-label="Port"><button class="kp-savebtn dirty" id="kpNetAdd">Add</button></div>' : "") + kpFound() + "</div>";
  return h + "</div>";
}
function kpStep2() {
  var c = KP.cfg, names = c.mains.concat(c.subs).filter(function (x) { return x.printer; }).map(function (x) { return kpLabel(x.printer); });
  var bad = c.mains.concat(c.subs).some(function (x) { var p = kpPr(x.printer); return x.printer && (!p || p.problem); });
  var h = '<div class="panel ks">' + kpSecHd("s2", 2, "Main printers", names.length ? esc(names.join(" · ")) + " · the whole bill: last 4 + channel / token, OTP, barcode" : "none yet: + Add printer, then Main", bad);
  if (!KPsec.s2) return h + "</div>";
  var rows = [];
  c.mains.forEach(function (m, i) { rows.push({ k: "m" + i, o: m, kind: "Main", cls: "", what: '<b>Whole bill</b><small>last 4 · OTP</small>', sel: kpSel(m.printer, "kp-main", 'data-mp="' + i + '"'), del: 'data-mxdel="' + i + '"' }); });
  c.subs.forEach(function (sm, i) {
    var taken = sm.cats.map(function (x) { return "c:" + x; }).concat(sm.items.map(function (x) { return "i:" + x; }));
    rows.push({ k: "s" + i, o: sm, kind: "Sub main", cls: "s", what: '<b>Bills with</b> ' + sm.cats.map(function (v, vi) { return '<span class="kp-tag">' + esc(v) + '<button class="kp-x" data-sdel="' + i + ":c:" + vi + '" aria-label="Remove">×</button></span>'; }).join("") +
      sm.items.map(function (v, vi) { return '<span class="kp-tag">' + esc(v) + '<button class="kp-x" data-sdel="' + i + ":i:" + vi + '" aria-label="Remove">×</button></span>'; }).join("") + kpPick('data-sadd="' + i + '"', taken, true, true),
      sel: kpSel(sm.printer, "", 'data-sp="' + i + '"'), del: 'data-sxdel="' + i + '"' });
  });
  h += '<div class="ks-body"><div class="kp2-wrap"><table class="kp2"><thead><tr><th>Type</th><th>Prints</th><th>Printer</th><th>For</th><th>Backup</th><th>On</th><th></th></tr></thead><tbody>' +
    rows.map(function (r) {
      return '<tr class="' + (r.o.off ? "off" : "") + '"><td><span class="kp2-kind ' + r.cls + '">' + r.kind + '</span></td><td class="kp2-what">' + r.what + "</td><td>" + r.sel + kpState2(r.o.printer) + '<div class="ks-tp">' + kpTestBtn(r.o.printer) + "</div></td><td class=\"kp2-for\">" + kpTypes(r.k, r.o) + '</td><td class="kp2-bk">' + kpBk(r.o.backups, r.k) + "</td><td>" + kpSwitch(r.k, r.o.off) + '</td><td><button class="kp-del" ' + r.del + ' aria-label="Delete">🗑</button></td></tr>';
    }).join("") + (rows.length ? "" : '<tr><td colspan="7" class="mute">No main printer yet: + Add printer, then Main.</td></tr>') + "</tbody></table></div>" +
    '<div class="kp-row kp2-foot"><button class="kp-add" id="kpAddBtn" aria-expanded="' + KPadd + '">+ Add printer</button>' +
    (KPadd ? '<button class="kp-o" id="kpAddMain">Main</button><button class="kp-o" id="kpAddSub">Sub main</button>' : "") +
    '<span class="kp-sp"></span><a class="mute" href="/console/api/direct/test" target="_blank" rel="noopener">Sample slip</a></div>' +
    '<label class="kp-sw2"><input type="checkbox" id="kpWhole"' + (c.mainRest ? "" : " checked") + "> Bill slips: the whole order (off: leave out what a KOT printer prints)</label></div>";
  return h + "</div>";
}
function kpTypeSum(o) {
  var on = KP_OT.filter(function (t) { return (o.skip || []).indexOf(t[0]) < 0; });
  if (on.length === KP_OT.length && !(o.chans || []).length) return "all order types";
  return on.map(function (t) { return t[0] === "D" ? (o.chans.length ? o.chans.join(", ") : "Online") : t[1]; }).join(", ") || "no order type";
}
function kpStep3() {
  var c = KP.cfg, L = c.lines;
  var bad = L.some(function (x) { var p = kpPr(x.printer); return !x.off && (!x.printer || !p || p.problem); });
  var h = '<div class="panel ks">' + kpSecHd("s3", 3, "KOT printers", L.length ? esc(L.map(function (x) { return x.printer ? kpLabel(x.printer) : "printer not chosen"; }).join(" · ")) : "none yet: + Add KOT printer for each counter", bad);
  if (!KPsec.s3) return h + "</div>";
  h += '<div class="ks-body"><p class="mute ks-note">A KOT slip with the dishes ticked for that printer. A dish ticked for two printers prints on both. Open a printer to set it.</p>' + L.map(function (l, i) {
    var open = i === KPline;
    var head = '<div class="kk-line"><button class="kk-open" data-ksel="' + i + '" aria-expanded="' + open + '">' + kpDotOf(l.printer) + "<b>" + esc(l.printer ? kpLabel(l.printer) : "Choose a printer") + "</b><small>" + esc(kpSum(l) + " · " + kpTypeSum(l)) + (l.off ? " · off" : "") + "</small></button>" + kpTestBtn(l.printer) + '<button class="kk-ar" data-ksel="' + i + '" aria-label="' + (open ? "Close" : "Open") + '">' + (open ? "▾" : "▸") + "</button></div>";
    return '<div class="kk-box' + (open ? " open" : "") + (l.off ? " off" : "") + '">' + head + (open ? kpEditor(l, i) : "") + "</div>";
  }).join("") +
    '<div class="kp-row"><button class="kp-add" id="kpAddLine">+ Add KOT printer</button></div>' +
    '<label class="kp-sw2"><input type="checkbox" id="kpKotBar"' + (c.kotBarcode ? " checked" : "") + "> Barcode on KOT slips (scan it to mark Food ready, as on the main slip)</label></div>";
  return h + "</div>";
}
function kpEditor(l, i) {
  var k = "l" + i, nc = 0, ni = l.items.length;
  var h = '<div class="kk-as"><div class="kk-top"><span class="mute">Printer</span>' + kpSel(l.printer, "", 'data-lp="' + i + '"') + kpState2(l.printer) +
    '<span class="kp-sp"></span><span class="mute">Backup</span>' + kpBk(l.backups, k) + kpSwitch(k, l.off) + '<button class="kp-del" data-ldel="' + i + '" aria-label="Delete this KOT printer">🗑</button></div>' +
    '<div class="kk-for"><span class="mute">Prints for</span>' + kpTypes(k, l) + "</div>";
  var cols = [[], [], []];
  KP.menu.forEach(function (m, mi) {
    var whole = l.all || kpIn(l.cats, m.name), some = m.items.filter(function (it) { return kpIn(l.items, it); }).length, oth = kpOthers(i, m.name), open = !!KPcat[m.name];
    if (whole) nc++;
    var box = '<div class="kk-cat"><div class="kk-hd"><button class="kk-cb' + (whole ? " on" : some ? " part" : "") + '" data-kcat="' + esc(m.name) + '" aria-pressed="' + whole + '" aria-label="' + esc(m.name) + '"' + (l.all ? " disabled" : "") + ">" + (whole ? "✓" : some ? "–" : "") + '</button><button class="kk-nm" data-kexp="' + esc(m.name) + '" aria-expanded="' + open + '">' + esc(m.name) +
      (some && !whole ? ' <i>' + some + "</i>" : "") + '<span>' + (oth.length ? '<em title="Also printed by ' + esc(oth.join(", ")) + '">🖨</em> ' : "") + (open ? "▴" : "▾") + "</span></button></div>";
    if (open) box += '<div class="kk-items">' + m.items.map(function (it) {
      var on = whole || kpIn(l.items, it), o2 = kpOthers(i, m.name, it);
      return '<div><button class="kk-cb sm' + (on ? " on" : "") + '" data-kitem="' + esc(m.name + "\u0001" + it) + '" aria-pressed="' + on + '" aria-label="' + esc(it) + '"' + (l.all ? " disabled" : "") + ">" + (on ? "✓" : "") + "</button><span>" + esc(it) + "</span>" + (o2.length ? '<em title="Also printed by ' + esc(o2.join(", ")) + '">🖨 ' + esc(o2.join(", ")) + "</em>" : "") + "</div>";
    }).join("") + (m.items.length ? "" : '<div class="mute">No items seen yet.</div>') + "</div>";
    cols[mi % 3].push(box + "</div>");
  });
  h += '<div class="kk-all"><button class="kk-cb' + (l.all ? " on" : nc || ni ? " part" : "") + '" data-kall="1" aria-pressed="' + !!l.all + '" aria-label="All categories">' + (l.all ? "✓" : nc || ni ? "–" : "") + "</button> <b>All categories</b> (" + (l.all ? "every category" : nc + (nc === 1 ? " category" : " categories") + " assigned, " + ni + (ni === 1 ? " item" : " items") + " assigned") + ")<small>All categories also takes categories added later in Petpooja. 🖨 = another KOT printer prints it too.</small></div>" +
    (KP.menu.length ? '<div class="kk-grid">' + cols.map(function (x) { return "<div>" + x.join("") + "</div>"; }).join("") + "</div>" : '<p class="mute">The categories show here once Petpooja has sent its first orders.</p>') + "</div>";
  return h;
}
function kpState2(name) {
  var p = (KP.printers || []).filter(function (x) { return x.name === name; })[0];
  if (!name) return "";
  if (!p) return '<div class="kp-st bad">● not found</div>';
  return p.problem ? '<div class="kp-st bad">● ' + esc(p.problem) + "</div>" : "";
}
document.addEventListener("click", function (e) {
  if (!KP || !$("kp") || !$("kp").contains(e.target)) return;
  var c = KP.cfg;
  if (e.target.id === "kpExpand") { e.preventDefault(); var ds = document.querySelectorAll("#kp details"), all = [].every.call(ds, function (x) { return x.open; }); ds.forEach(function (x) { x.open = !all; }); e.target.textContent = all ? "Expand all" : "Collapse all"; return; }
  var b = e.target.closest("button"); if (!b) return;
  var d = b.dataset;
  if (b.id === "kpDiscard") { KPmsg = null; VIEWS.kotprint.load(); return; }
  if (b.id === "kpAddBtn") { KPadd = !KPadd; kpDraw(); return; }
  if (b.id === "kpNetBtn") { KPnet = !KPnet; kpDraw(); return; }
  if (d.ksec) { KPsec[d.ksec] = !KPsec[d.ksec]; LS.set("kp.sec", KPsec); kpDraw(); return; }
  if (b.id === "kpOther") { KPother = !KPother; kpDraw(); return; }
  if (d.tp) {
    b.disabled = true; b.textContent = "Printing…";
    post("/console/api/testprint", { Printer: d.tp }).then(function (r) { KPmsg = r; kpDraw(); setTimeout(function () { KPmsg = null; if (KP) kpDraw(); }, 6000); });
    return;
  }
  if (b.id === "kpNetFind") {
    KPfind = "busy"; KPsec.s1 = true; kpDraw();
    getJ("/console/api/netfind").then(function (r) { KPfind = r; VIEWS.kotprint.load(); }).catch(function () { KPfind = null; KPmsg = { ok: false, msg: "Couldn't search the network." }; kpDraw(); });
    return;
  }
  if (d.ftest) { post("/console/api/testprint", { Printer: "lan:@" + d.ftest + ":9100" }).then(function (r) { KPmsg = r; kpDraw(); }); return; }
  if (d.fadd !== undefined) {
    var fx = KPfind.found[+d.fadd];
    post("/console/api/netprinter", { name: $("kpFn" + d.fadd).value, ip: fx.ip, port: 9100, mac: fx.mac }).then(function (r) { KPmsg = r; if (r.ok) { fx.name = $("kpFn" + d.fadd).value.trim(); VIEWS.kotprint.load(); } else kpDraw(); });
    return;
  }
  if (b.id === "kpNetAdd" || d.netdel) {
    var body = d.netdel ? { name: d.netdel, del: true } : { name: $("kpNetName").value, ip: $("kpNetIP").value, port: +$("kpNetPort").value || 9100 };
    post("/console/api/netprinter", body).then(function (r) { KPmsg = r; if (r.ok) VIEWS.kotprint.load(); else kpDraw(); });
    return;
  }
  if (b.id === "kpEmerg") {
    var toE = c.mode === "console";
    if (!confirm(toE ? "Emergency: Petpooja's slips print instead of the Console's (Bridge Print). Turn on?" : "Back to normal: the Console prints every KOT. Turn off the emergency?")) return;
    var em = JSON.parse(JSON.stringify(c)); em.mode = toE ? "bridge" : "console";
    em.mains = em.mains.filter(function (x) { return x.printer; });
    post("/console/api/direct", em).then(function (r) { KPmsg = r; VIEWS.kotprint.load(); });
    return;
  }
  if (b.id === "kpHelp") KPhelp = !KPhelp;
  else if (d.mode) c.mode = d.mode;
  else if (d.type) { if (d.type === "all") c.types = c.types.length === 4 ? ["D"] : ["D", "P", "I", "S"]; else { var i = c.types.indexOf(d.type); if (i >= 0) c.types.splice(i, 1); else c.types.push(d.type); } }
  else if (d.tog) { var o = kpObj(d.tog); o.off = !o.off; }
  else if (d.dch) { KPexp[d.dch] = !KPexp[d.dch]; kpDraw(); return; }
  else if (d.chall) { var ao = kpObj(d.chall); ao.chans = []; kpDOn(ao, true); }
  else if (d.choff) { var fo = kpObj(d.choff); fo.chans = []; kpDOn(fo, false); }
  else if (d.ch) {
    var cq = d.ch.split(":"), co = kpObj(cq[0]), name = KP.chans[+cq[1]], lc = name.toLowerCase();
    if (co.skip.indexOf("D") >= 0) { kpDOn(co, true); co.chans = [name]; }
    else if (!co.chans.length) co.chans = KP.chans.filter(function (x) { return x.toLowerCase() !== lc; }); // all: untick this one
    else {
      var ci = -1; co.chans.forEach(function (x, i) { if (x.toLowerCase() === lc) ci = i; });
      if (ci >= 0) co.chans.splice(ci, 1); else co.chans.push(name);
      if (!co.chans.length) kpDOn(co, false); // none ticked: no online orders here
    }
  }
  else if (d.chadd) {
    var inp = $("kpCh_" + d.chadd), nm = (inp && inp.value || "").trim();
    if (!nm) return;
    if (!KP.chans.some(function (x) { return x.toLowerCase() === nm.toLowerCase(); })) { KP.chans.push(nm); c.extraChans.push(nm); }
    var ad = kpObj(d.chadd); if (ad.skip.indexOf("D") < 0 && ad.chans.length && ad.chans.indexOf(nm) < 0) ad.chans.push(nm);
  }
  else if (d.ot) { var q = d.ot.split(":"), sk = kpObj(q[0]).skip, si = sk.indexOf(q[1]); if (si >= 0) sk.splice(si, 1); else sk.push(q[1]); }
  else if (d.bkadd) { var L = kpObj(d.bkadd).backups; if (L.length < 3) L.push(""); }
  else if (d.bkdel) { var p = d.bkdel.split(":"); kpObj(p[0]).backups.splice(+p[1], 1); }
  else if (d.ksel !== undefined) { KPline = KPline === +d.ksel ? -1 : +d.ksel; kpDraw(); return; }
  else if (d.kexp !== undefined) { KPcat[d.kexp] = !KPcat[d.kexp]; kpDraw(); return; }
  else if (d.kall) { var la = c.lines[KPline]; la.all = !la.all; }
  else if (d.kcat !== undefined) { var lc = c.lines[KPline]; if (kpIn(lc.cats, d.kcat)) kpDrop(lc.cats, d.kcat); else { lc.cats.push(d.kcat); ((KP.menu.filter(function (m) { return m.name === d.kcat; })[0] || {}).items || []).forEach(function (it) { kpDrop(lc.items, it); }); } }
  else if (d.kitem !== undefined) {
    var ki = d.kitem.split("\u0001"), li = c.lines[KPline];
    if (kpIn(li.cats, ki[0])) { kpDrop(li.cats, ki[0]); ((KP.menu.filter(function (m) { return m.name === ki[0]; })[0] || {}).items || []).forEach(function (it) { if (!kpEq(it, ki[1]) && !kpIn(li.items, it)) li.items.push(it); }); }
    else if (kpIn(li.items, ki[1])) kpDrop(li.items, ki[1]); else li.items.push(ki[1]);
  }
  else if (d.sdel) { var v = d.sdel.split(":"); c.subs[+v[0]][v[1] === "c" ? "cats" : "items"].splice(+v[2], 1); }
  else if (d.ldel) { c.lines.splice(+d.ldel, 1); KPline = Math.max(0, Math.min(KPline, c.lines.length - 1)); }
  else if (d.sxdel) c.subs.splice(+d.sxdel, 1);
  else if (d.mxdel) c.mains.splice(+d.mxdel, 1);
  else if (b.id === "kpAddMain" && (KPsec.s2 = true)) { c.mains.push({ printer: "", backups: [], skip: [], chans: [] }); KPadd = false; }
  else if (b.id === "kpAddLine") { c.lines.push({ cats: [], items: [], printer: "", backups: [], skip: [], chans: [] }); KPline = c.lines.length - 1; KPsec.s3 = true; }
  else if (b.id === "kpAddSub") { c.subs.push({ cats: [], items: [], printer: "", backups: [], skip: [], chans: [] }); KPadd = false; }
  else if (d.test !== undefined) { var tp = (c.mains[+d.test] || {}).printer; post("/console/api/direct/test", { Printer: tp || "" }).then(function (r) { KPmsg = r; kpDraw(); }); return; }
  else if (d.save) {
    var out = JSON.parse(JSON.stringify(c));
    if (out.mode !== "bridge") out.mode = "console";
    out.mains = out.mains.filter(function (x) { return x.printer; }).map(function (x) { x.backups = x.backups.filter(Boolean); return x; });
    out.subs = out.subs.filter(function (x) { return x.printer || x.cats.length || x.items.length; }).map(function (x) { x.backups = x.backups.filter(Boolean); return x; });
    out.lines = out.lines.filter(function (l) { return l.printer || l.all || l.cats.length || l.items.length; }).map(function (l) { l.backups = l.backups.filter(Boolean); return l; });
    post("/console/api/direct", out).then(function (r) { KPmsg = r; if (r.ok) VIEWS.kotprint.load(); else kpDraw(); setTimeout(function () { KPmsg = null; if (KP) kpDraw(); }, 5000); });
    return;
  } else return;
  if (b.id !== "kpHelp") KPdirty = true;
  kpDraw();
});
document.addEventListener("change", function (e) {
  if (!KP || !$("kp") || !$("kp").contains(e.target)) return;
  var c = KP.cfg, t = e.target, d = t.dataset;
  if (d.mp !== undefined) c.mains[+d.mp].printer = t.value;
  else if (d.bk) { var p = d.bk.split(":"); kpObj(p[0]).backups[+p[1]] = t.value; }
  else if (d.lp !== undefined) c.lines[+d.lp].printer = t.value;
  else if (d.sp !== undefined) c.subs[+d.sp].printer = t.value;
  else if (d.sadd !== undefined) { if (t.value) c.subs[+d.sadd][t.value[0] === "c" ? "cats" : "items"].push(t.value.slice(2)); }
  else if (t.id === "kpWhole") c.mainRest = !t.checked;
  else if (t.id === "kpKotBar") c.kotBarcode = t.checked;
  else return;
  KPdirty = true;
  kpDraw();
});

// ---- Bridge: Babai Screens (TVs and tablets running the Babai Screens app or a screen page) -------
VIEWS.screens = {
  every: 10000,
  html: function () {
    return '<div class="panel"><div class="hd"><h2>Ready tokens leave the screens after</h2></div><div class="seg" id="acl" role="group" aria-label="Auto clear"><button data-v="-1">Off</button><button data-v="30">30 min</button><button data-v="45">45 min</button><button data-v="60">1 hour</button></div> <span class="msg" id="aclm"></span></div>' +
      '<div class="panel"><h2>Screens</h2><div id="scl"></div><div class="tw"><table><thead><tr><th>Screen</th><th>Device</th><th>App</th><th>Address</th><th>Last seen</th></tr></thead><tbody id="sct"></tbody></table></div></div>';
  },
  load: function () {
    getJ("/console/api/screens").then(function (d) {
      var base = (d.links || [])[0] || "";
      $("acl").querySelectorAll("button").forEach(function (b) {
        b.setAttribute("aria-pressed", String(+b.getAttribute("data-v") === d.clear));
        b.onclick = function () {
          post("/console/api/autoclear", { min: +b.getAttribute("data-v") }).then(function (r) {
            $("aclm").textContent = r.msg; $("aclm").className = "msg " + (r.ok ? "ok" : "bad");
            if (r.ok) $("acl").querySelectorAll("button").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); });
          });
        };
      });
      $("scl").innerHTML = base ? '<p>Screens in a browser: <b>' + esc(base) + '/screens/</b> · App update: ' + (d.app && d.app.ready ? "build " + d.app.b + " ready" : "not downloaded yet") + "</p>" : '<p class="help">No network address: is this PC on the shop Wi-Fi?</p>';
      var names = { rider: "Rider TV", dosa: "Dosa order status", pickup: "Pick-up TV", kitchen: "Kitchen", barker: "Dosa barker", hello: "Setting up" };
      $("sct").innerHTML = (d.screens || []).map(function (s) {
        var ago = Math.round((d.now - s.at) / 1000), off = ago > 60;
        return "<tr><td>" + esc(names[s.screen] || s.screen || "—") + (s.paired ? ' <span class="chip ok">paired</span>' : "") + "</td><td>" + esc(s.name || s.dev) + "</td><td>" + esc(s.app || "browser") + "</td><td>" + esc(s.ip) + '</td><td><span class="chip ' + (off ? "bad" : "ok") + '">' + (ago < 60 ? "now" : ago < 3600 ? Math.round(ago / 60) + " min ago" : Math.round(ago / 3600) + " h ago") + "</span></td></tr>";
      }).join("") || '<tr><td colspan="5" class="help">No screens yet.</td></tr>';
    }).catch(function () {});
  }
};

// ---- Bridge: Dosa barker (the dosa master's tawa screen, on any TV / tablet on the shop Wi-Fi) -----
VIEWS.barker = {
  html: function () {
    return '<div class="panel"><h2>Dosa barker on a TV or tablet</h2><p class="help">Open this address in the browser of any TV, tablet or monitor on the shop Wi-Fi. Tawas, channels and rules are set with ⚙ on the screen (the Console PIN is asked there).</p><div id="bkl"></div><div class="qr" id="bkqr"></div>' +
      '<p class="help">One tawa per screen: add <b>?tawa=2</b> to the address. Foot pedal: a USB / Bluetooth foot switch set to type 1 for Tawa 1, 2 for Tawa 2 … (any key on a one-tawa screen).</p></div>' +
      '<iframe class="frame" style="min-height:760px;border:1px solid var(--line);border-radius:12px" src="/barker" title="Dosa barker"></iframe>';
  },
  load: function () {
    getJ("/console/api/apps").then(function (d) {
      var link = ((d.links || [])[0] || "").replace(/\/apps$/, "/barker");
      $("bkl").innerHTML = link ? '<p><b>' + esc(link) + '</b></p><p class="help">Tawa 1 only: ' + esc(link) + '?tawa=1 · Tawa 2 only: ' + esc(link) + '?tawa=2</p>' : '<p class="help">No network address: is this PC on the shop Wi-Fi?</p>';
      if (link && window.QRCode) new QRCode($("bkqr"), { text: link, width: 140, height: 140, correctLevel: QRCode.CorrectLevel.M });
    }).catch(function () {});
  }
};

// ---- Hub: This PC & updates ---------------------------------------------------------------------
VIEWS.pc = {
  html: function () {
    return '<div class="panel"><div class="hd"><h2>Window on this PC</h2></div><div class="rrow"><button class="sw" id="wkeep" role="switch"></button><span>Keep the Console window open (reopens within ~20 s if closed by mistake)</span></div>' +
      '<div class="rrow" style="margin-top:8px"><button class="sw" id="wsound" role="switch"></button><span>Sound on printer alerts</span></div><p class="msg" id="wmsg"></p></div>' +
      '<iframe class="frame" style="min-height:900px;border:1px solid var(--line);border-radius:12px" src="/hub?show=pc" title="This PC"></iframe>';
  },
  init: function () {
    var k = $("wkeep"), s = $("wsound");
    k.setAttribute("aria-checked", String(!S || S.keepWindow)); s.setAttribute("aria-checked", String(!S || S.sound));
    function save(b) {
      post("/console/api/window", b).then(function (r) { $("wmsg").textContent = r.msg; $("wmsg").className = "msg " + (r.ok ? "ok" : "bad"); loadState(); });
    }
    k.onclick = function () { var v = k.getAttribute("aria-checked") !== "true"; k.setAttribute("aria-checked", String(v)); save({ keep: v }); };
    s.onclick = function () { var v = s.getAttribute("aria-checked") !== "true"; s.setAttribute("aria-checked", String(v)); save({ sound: v }); };
  }
};

// ---- Data -----------------------------------------------------------------------------------------
var metricsDay = "";
VIEWS.metrics = {
  html: function () { return '<div class="bar"><h2>Metrics</h2><select id="mday" aria-label="Day"></select><span class="mute">From this PC\'s order records: punched → food ready → dispatched</span></div><div class="stats" id="mst"></div><div class="panel"><div class="hd"><h2>Dosa prep time by hour</h2><span class="sub">median minutes, punched → food ready · amber 8+, red 10+</span></div><div id="mch"></div></div><div class="panel"><div class="hd"><h2>By brand</h2></div><div class="tw" id="mbr"></div></div>'; },
  load: function () {
    getJ("/console/api/metrics" + (metricsDay ? "?day=" + metricsDay : "")).then(function (d) {
      var sel = $("mday"); if (!sel) return;
      var days = d.days && d.days.length ? d.days : [d.day];
      sel.innerHTML = days.map(function (x) { return '<option value="' + x + '"' + (x === d.day ? " selected" : "") + ">" + x + "</option>"; }).join("");
      sel.onchange = function () { metricsDay = this.value; VIEWS.metrics.load(); };
      $("mst").innerHTML = '<div class="stat"><div class="l">Prep time</div><div class="v">' + (d.prepMin ? d.prepMin.toFixed(1) + " min" : "–") + '</div><div class="s">punched → food ready (median)</div></div>' +
        '<div class="stat"><div class="l">Ready → dispatch</div><div class="v">' + (d.waitMin ? d.waitMin.toFixed(1) + " min" : "–") + '</div><div class="s">rider wait (median)</div></div>' +
        '<div class="stat good"><div class="l">KOT → printer</div><div class="v">' + (d.printMs ? Math.round(d.printMs) + " ms" : "–") + '</div><div class="s">median</div></div>' +
        '<div class="stat"><div class="l">Orders</div><div class="v">' + d.orders + '</div><div class="s">' + d.dosaN + " with dosa</div></div>";
      var hs = d.hours || [];
      if (!hs.length) { $("mch").innerHTML = '<p class="empty">No dosa orders with a ready time on this day yet.</p>'; }
      else {
        var W = 760, H = 230, pad = 30, max = Math.max(12, Math.ceil(Math.max.apply(null, hs.map(function (h) { return h.min; })) / 2) * 2), bw = Math.min((W - pad * 2) / hs.length, 70), x0 = pad + ((W - pad * 2) - bw * hs.length) / 2;
        var svg = '<svg class="chart" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Dosa prep time by hour">';
        [0, max / 2, max].forEach(function (v) { var y = H - pad - (v / max) * (H - pad * 2); svg += '<line x1="' + pad + '" x2="' + (W - pad) + '" y1="' + y + '" y2="' + y + '" stroke="#e2e7ed"/><text x="' + (pad - 6) + '" y="' + (y + 4) + '" text-anchor="end">' + v + "</text>"; });
        hs.forEach(function (h, i) {
          var bh = (h.min / max) * (H - pad * 2), x = x0 + i * bw + bw * 0.18, y = H - pad - bh, c = h.min >= 10 ? "#dc2626" : h.min >= 8 ? "#d97706" : "#15803d";
          svg += '<rect x="' + x + '" y="' + y + '" width="' + bw * 0.64 + '" height="' + bh + '" rx="3" fill="' + c + '"><title>' + h.h + ":00 · " + h.min.toFixed(1) + " min · " + h.n + " orders</title></rect>" +
            '<text x="' + (x + bw * 0.32) + '" y="' + (H - pad + 14) + '" text-anchor="middle">' + h.h + "</text>";
        });
        $("mch").innerHTML = svg + "</svg>";
      }
      var rows = d.brands || [];
      $("mbr").innerHTML = rows.length ? "<table><thead><tr><th>Brand</th><th>Orders</th><th>Punched → ready</th><th>Ready → dispatch</th><th>Over 15 min</th><th>KOT → printer</th></tr></thead><tbody>" + rows.map(function (r) {
        return '<tr><td><span class="dot" style="--c:' + brandColor(r.brand) + '"></span> ' + esc(r.brand) + '</td><td class="num">' + r.orders + '</td><td class="num">' + (r.prepMin ? r.prepMin.toFixed(1) + " min" : "–") + '</td><td class="num">' + (r.readyMin ? r.readyMin.toFixed(1) + " min" : "–") + '</td><td class="num">' + r.over15 + '</td><td class="num">' + (r.printMs ? r.printMs + " ms" : "–") + "</td></tr>";
      }).join("") + "</tbody></table>" : '<p class="empty">No orders recorded on this day.</p>';
    }).catch(function () {});
  },
  every: 30000
};
VIEWS.sources0 = {
  html: function () { return '<div class="panel"><div class="hd"><h2>Connections</h2></div><div id="srcl"></div></div>'; },
  load: function () {
    getJ("/console/api/sources").then(function (d) {
      $("srcl").innerHTML = (d.sources || []).map(function (s) {
        return '<div class="src"><i class="' + (s.ok ? "" : "no") + '"></i><b>' + esc(s.name) + '</b><span class="chip ' + (s.ok ? "ok" : "") + '">' + esc(s.state) + '</span><div class="d">' + esc(s.what) + (s.detail ? " · " + esc(s.detail) : "") + "</div></div>";
      }).join("");
    }).catch(function () {});
  },
  every: 5000
};
VIEWS.planner = {
  html: function () { return '<div class="panel"><div class="hd"><h2>Indent planner</h2></div><p class="help">This PC sends each day\'s sales by hour for the planner. Open the planner to plan tomorrow\'s indent.</p><p id="plst" class="msg"></p><p><a class="btn p" href="https://babaidosa.netlify.app/indent/" target="_blank" rel="noopener">Open the indent planner</a></p></div>'; },
  load: function () {
    getJ("/console/api/sources").then(function (d) {
      (d.sources || []).forEach(function (s) { if (s.name === "Indent planner") { $("plst").textContent = "Planner: " + s.state; $("plst").className = "msg " + (s.ok ? "ok" : ""); } });
    }).catch(function () {});
  }
};
VIEWS.cxsheet = {
  html: function () {
    return '<div class="panel"><div class="hd"><h2>Ratings sheet</h2><span class="sub">Order times for the ratings &amp; complaints dashboard</span></div>' +
      '<p class="help">Every 15 minutes this PC sends each online order\'s times to the CX METRICS Google Sheet: punched, printed, food ready (KPT), picked up (rider wait), delivered and the slot. The sheet joins them with ratings and complaints on the order ID. Only times and order IDs are sent, never customer details.</p>' +
      '<label class="help" for="cxu">Web app link (from the sheet: Extensions › Apps Script › Deploy)</label><input id="cxu" type="url" placeholder="https://script.google.com/macros/s/…/exec" style="width:100%;margin:4px 0 10px">' +
      '<label class="help" for="cxk">Key (shown by setup() in the sheet\'s Apps Script)</label><input id="cxk" type="password" autocomplete="off" style="width:100%;margin:4px 0 10px">' +
      '<p><button class="btn p" id="cxs">Save</button> <button class="btn" id="cxn">Send now</button></p><p class="msg" id="cxm"></p><p class="msg" id="cxst"></p></div>';
  },
  init: function () {
    function msg(r) { $("cxm").textContent = r.msg; $("cxm").className = "msg " + (r.ok ? "ok" : "bad"); setTimeout(VIEWS.cxsheet.load, 3000); }
    $("cxs").onclick = function () { post("/console/api/cxsheet", { url: $("cxu").value, key: $("cxk").value }).then(function (r) { $("cxk").value = ""; msg(r); }); };
    $("cxn").onclick = function () { post("/console/api/cxsheet", { op: "send" }).then(msg); };
    getJ("/console/api/cxsheet").then(function (d) { $("cxu").value = d.url || ""; $("cxk").placeholder = d.keySet ? "saved (type to change)" : ""; }).catch(function () {});
  },
  load: function () {
    getJ("/console/api/cxsheet").then(function (d) { var e = $("cxst"); if (!e) return; e.textContent = "Sheet: " + d.state; e.className = "msg " + (d.ok ? "ok" : ""); }).catch(function () {});
  },
  every: 15000
};

// ---- barcode scanner on this PC: any tab marks Food Ready ---------------------------------------
var scanSeq = -1, scanTT = null;
function scanSound(ok) {
  try {
    var c = new (window.AudioContext || window.webkitAudioContext)(), t = c.currentTime;
    (ok ? [1320] : [330, 330]).forEach(function (f, i) {
      var o = c.createOscillator(), g = c.createGain();
      o.type = "square"; o.frequency.value = f; g.gain.value = 0.12;
      o.connect(g); g.connect(c.destination); o.start(t + i * 0.18); o.stop(t + i * 0.18 + 0.13);
    });
    setTimeout(function () { c.close(); }, 800);
  } catch (e) {}
}
function scanToast(r) {
  var good = r.ok && !r.already, el = $("scanToast");
  var who = r.b ? r.b + " …" + r.l + (r.s ? " · Slot " + r.s : "") : "…" + String(r.c || "").slice(-4);
  el.textContent = good ? "✓ FOOD READY · " + who : r.already ? "Already food ready · " + who : "✗ " + (r.m || "Not marked") + (r.b ? " · " + who : "");
  el.className = "scantoast show " + (good ? "ok" : r.already ? "warn" : "bad");
  scanSound(good);
  clearTimeout(scanTT); scanTT = setTimeout(function () { el.className = "scantoast"; }, 4000);
  if (tab === "pcscan" && VIEWS.pcscan.load) VIEWS.pcscan.load();
}
function pcScan(code) {
  post("/console/api/scan", { C: code }).then(scanToast).catch(function () { scanToast({ m: "Console not answering", c: code }); });
}
BabaiWedge(document, pcScan);
document.addEventListener("load", function (e) { // the pages shown inside the Console (same PC)
  if (e.target && e.target.tagName === "IFRAME") try { BabaiWedge(e.target.contentDocument, pcScan); } catch (x) {}
}, true);
window.addEventListener("message", function (e) { // the Bridge Print overview (port 8787)
  if (/^http:\/\/(127\.0\.0\.1|localhost):8787$/.test(e.origin) && e.data && typeof e.data.babaiScan === "string") pcScan(e.data.babaiScan);
});
function pollScanFeed() { // COM-mode scans, read by the Console in the background
  getJ("/console/api/scanfeed?after=" + scanSeq).then(function (r) {
    if (scanSeq >= 0) (r.items || []).forEach(scanToast);
    scanSeq = r.seq;
  }).catch(function () {});
}
pollScanFeed();
setInterval(pollScanFeed, 1000);

VIEWS.pcscan = {
  html: function () {
    return '<div class="panel"><div class="hd"><h2>Barcode scanner on this PC</h2><span class="sub">Scan a KOT or bill: the order is marked Food Ready in Petpooja</span></div>' +
      '<p class="help"><b>Keyboard mode</b> (as most scanners come): works on every tab of this Console while its window is in front. With Petpooja in front, the scan types into Petpooja instead. Nothing to set up.</p>' +
      '<p class="help"><b>COM mode</b>: works in the background whatever window is in front. Switch the scanner to “USB COM / virtual serial” with the setup barcode in its manual, plug it in, choose its port here.</p>' +
      '<div class="row" style="gap:8px;align-items:center;flex-wrap:wrap"><label for="comp" class="help">COM scanner</label><select id="comp"></select><button class="btn p" id="coms">Save</button><button class="btn" id="comr">Refresh ports</button></div>' +
      '<p class="msg" id="comm"></p><p class="msg" id="comst"></p>' +
      '<p class="help">Same rules as the scanner phones: any KOT or bill barcode of an open order; every KOT of the bill; scanning again says “already food ready”; each scan is in the scan log above.</p></div>';
  },
  init: function () {
    $("coms").onclick = function () {
      post("/console/api/comscan", { Port: $("comp").value }).then(function (r) { $("comm").textContent = r.msg; $("comm").className = "msg " + (r.ok ? "ok" : "bad"); setTimeout(VIEWS.pcscan.load, 1500); });
    };
    $("comr").onclick = function () { VIEWS.pcscan.ports = null; VIEWS.pcscan.load(); };
  },
  load: function () {
    getJ("/console/api/comscan").then(function (d) {
      var sel = $("comp"); if (!sel) return;
      var st = d.state || {};
      if (!VIEWS.pcscan.ports || document.activeElement !== sel) {
        var ports = d.ports || [], has = false;
        sel.innerHTML = '<option value="">Off (keyboard mode only)</option>' + ports.map(function (p) {
          if (p.name === st.port) has = true;
          return '<option value="' + esc(p.name) + '">' + esc(p.name) + (/usbser/i.test(p.dev) ? " · USB" : "") + "</option>";
        }).join("") + (st.port && !has ? '<option value="' + esc(st.port) + '">' + esc(st.port) + " (not plugged in)</option>" : "");
        sel.value = st.port || "";
        VIEWS.pcscan.ports = ports;
      }
      var e = $("comst");
      e.textContent = !st.port ? "COM scanner off." : st.open ? "Reading " + st.port + " · ready to scan" + (st.lastAt ? " · last scan " + hms(st.lastAt) + " (…" + String(st.lastCode).slice(-4) + ")" : "") : (st.err || "Opening " + st.port + "…");
      e.className = "msg " + (!st.port ? "" : st.open ? "ok" : "bad");
    }).catch(function () {});
  },
  every: 3000
};

// ---- 4.16: pages made of other pages ------------------------------------------------------------
function hubPart(show, h) {
  return '<iframe class="subframe" style="width:100%;min-height:' + (h || 420) + 'px;border:0" src="/hub?show=' + show + '" title="' + show + '" onload="try{this.style.height=(this.contentWindow.document.body.scrollHeight+20)+\'px\'}catch(e){}"></iframe>';
}
function combo(keys, pre, post) {
  return {
    html: function () { return (pre || "") + keys.map(function (k) { return VIEWS[k].html(); }).join("") + (post || ""); },
    init: function () { keys.forEach(function (k) { if (VIEWS[k].init) VIEWS[k].init(); }); },
    load: function () { keys.forEach(function (k) { if (VIEWS[k].load) VIEWS[k].load(); }); },
    every: Math.min.apply(null, keys.map(function (k) { return VIEWS[k].every || 60000; }))
  };
}
VIEWS.barkerlink = {
  html: function () { return '<div class="panel"><h2>Dosa barker</h2><div id="bkl"></div><div class="qr" id="bkqr"></div><p class="help">Tawas, channels and pedal: ⚙ on the barker screen.</p></div>'; },
  load: VIEWS.barker.load
};
VIEWS.screensapps = combo(["apps", "screens", "barkerlink"]);
VIEWS.keyscan = {
  html: function () {
    return '<div class="panel"><div class="hd"><h2>Global keyboard hook</h2><span class="sub">For HID-only scanners (no COM mode): works even when Console is minimized or another window is in front</span></div>' +
      '<div class="row" style="gap:8px;align-items:center"><label class="help">Enable global hook</label><button class="sw" role="switch" id="keysw" aria-checked="false"></button></div>' +
      '<p class="msg" id="keymsg"></p></div>';
  },
  init: function () {
    $("keysw").onclick = function () {
      var sw = this, on = sw.getAttribute("aria-checked") !== "true";
      post("/console/api/keyscan", { on: on }).then(function (r) {
        $("keymsg").textContent = r.msg; $("keymsg").className = "msg " + (r.ok ? "ok" : "bad");
        if (r.ok) sw.setAttribute("aria-checked", on ? "true" : "false");
      });
    };
  },
  load: function () {
    getJ("/console/api/keyscan").then(function (d) {
      var sw = $("keysw"); if (sw) sw.setAttribute("aria-checked", d.on ? "true" : "false");
    }).catch(function () {});
  },
  every: 5000
};
VIEWS.speaker = {
  html: function () {
    return '<div class="panel"><div class="hd"><h2>Speaker calls</h2><span class="sub">Calls the dosa tokens on the speaker plugged into this PC</span></div>' +
      '<div class="row" style="gap:8px;align-items:center"><label class="help">Call ready tokens on this PC\'s speaker</label><button class="sw" role="switch" id="spksw" aria-checked="false"></button><button class="btn" id="spktest">Test call</button></div>' +
      '<div class="row" style="gap:8px;align-items:center;margin-top:8px"><label class="help">Voice</label><select id="spkvoice"><option value="">Automatic (best young lady Indian-English voice on this PC)</option></select><button class="btn" id="spkvtest">Use &amp; listen</button></div>' +
      '<p class="help">Dine-in dosa tokens only (the same tokens as the Dosa board). Says "Token 2 4 0 1, dosa ready." when a token turns ready, and repeats the same call at 1, 2, 4 and 5 minutes while it is still waiting. Uses a Windows voice (the tray icon must be running). Pick the voice below; if no Indian-English voice is installed, add one in Windows: Settings → Time & Language → Speech → Add voices (English India). Switching on never calls tokens that are already ready.</p>' +
      '<p class="msg" id="spkmsg"></p></div>';
  },
  init: function () {
    $("spksw").onclick = function () {
      var sw = this, on = sw.getAttribute("aria-checked") !== "true";
      post("/console/api/speaker", { on: on }).then(function (r) {
        $("spkmsg").textContent = r.msg; $("spkmsg").className = "msg " + (r.ok ? "ok" : "bad");
        if (r.ok) sw.setAttribute("aria-checked", on ? "true" : "false");
      });
    };
    $("spkvtest").onclick = function () {
      post("/console/api/speaker", { voice: $("spkvoice").value }).then(function (r) { $("spkmsg").textContent = r.msg; $("spkmsg").className = "msg " + (r.ok ? "ok" : "bad"); });
    };
    getJ("/console/api/speaker?voices=1").then(function (d) {
      var sel = $("spkvoice"); if (!sel) return;
      (d.voices || []).forEach(function (v) {
        var p = v.split("|"), o = document.createElement("option");
        o.value = p[0]; o.textContent = p[0] + " — " + p[1] + ", " + p[2].toLowerCase(); sel.appendChild(o);
      });
      sel.value = d.voice || "";
    }).catch(function () {});
    $("spktest").onclick = function () {
      post("/console/api/speaker", { test: true }).then(function (r) { $("spkmsg").textContent = r.msg; $("spkmsg").className = "msg " + (r.ok ? "ok" : "bad"); });
    };
  },
  load: function () {
    getJ("/console/api/speaker").then(function (d) { var sw = $("spksw"); if (sw) sw.setAttribute("aria-checked", d.on ? "true" : "false"); }).catch(function () {});
  },
  every: 5000
};
VIEWS.scanners = combo(["pcscan", "keyscan"], '<div class="panel">' + hubPart("scanners", 520) + "</div>");
VIEWS.packrules = {
  html: function () {
    return '<div class="panel"><div class="hd"><h2>Packing rules</h2><span class="sub">Auto-add accompaniments to KOT slips (e.g. Idli → Sambar)</span></div>' +
      '<div id="prlist"></div>' +
      '<button class="btn p" id="pradd" style="margin-top:8px">+ Add rule</button> ' +
      '<button class="btn g" id="prsave" style="margin-top:8px">Save</button>' +
      '<p class="msg" id="prmsg"></p></div>';
  },
  init: function () {
    $("pradd").onclick = function () {
      var el = $("prlist");
      el.insertAdjacentHTML("beforeend", packRuleCard({ match: "", add: "", qty: "same", on: true }));
    };
    $("prsave").onclick = function () {
      var rules = [], cards = document.querySelectorAll(".packrule");
      cards.forEach(function (c) {
        rules.push({ match: c.querySelector(".pr-match").value, add: c.querySelector(".pr-add").value, qty: c.querySelector(".pr-qty").value || "same", on: c.querySelector(".sw").getAttribute("aria-checked") === "true" });
      });
      post("/console/api/packrules", { rules: rules }).then(function (r) {
        $("prmsg").textContent = r.msg; $("prmsg").className = "msg " + (r.ok ? "ok" : "bad");
      });
    };
    document.addEventListener("click", function (e) {
      var d = e.target.closest && e.target.closest("[data-prdel]");
      if (d) { d.closest(".packrule").remove(); }
      var sw = e.target.closest && e.target.closest(".packrule .sw");
      if (sw) { sw.setAttribute("aria-checked", sw.getAttribute("aria-checked") === "true" ? "false" : "true"); }
    });
  },
  load: function () {
    getJ("/console/api/packrules").then(function (d) {
      var el = $("prlist"); if (!el) return;
      el.innerHTML = (d.rules || []).map(function (r) { return packRuleCard(r); }).join("");
    }).catch(function () {});
  },
  every: 30000
};
function packRuleCard(r) {
  return '<div class="rule packrule" style="margin-bottom:8px"><div class="rrow"><span class="lbl">When item has</span><input class="inp pr-match" placeholder="keyword e.g. Idli" value="' + esc(r.match || "") + '" style="flex:1;min-width:120px"></div>' +
    '<div class="rrow"><span class="lbl">Add item</span><input class="inp pr-add" placeholder="e.g. Sambar 150ml" value="' + esc(r.add || "") + '" style="flex:1;min-width:120px"></div>' +
    '<div class="rrow"><span class="lbl">Quantity</span><select class="inp pr-qty"><option value="same"' + (r.qty === "same" ? " selected" : "") + '>Same as ordered</option><option value="1"' + (r.qty === "1" ? " selected" : "") + '>1</option><option value="2"' + (r.qty === "2" ? " selected" : "") + '>2</option><option value="3"' + (r.qty === "3" ? " selected" : "") + '>3</option></select>' +
    '<button class="sw" role="switch" aria-checked="' + (r.on !== false ? "true" : "false") + '"></button>' +
    '<button class="btn ghost sm" data-prdel="1" title="Remove">✕</button></div></div>';
}
VIEWS.sources = combo(["sources0", "cxsheet", "planner"], "", '<div class="panel">' + hubPart("prep", 260) + "</div>");

// ---- Today › Prints: alerts, the status line, the last orders (4.16) -----------------------------
// Reprint (4.16.1): the order's slip again, same slot, same printers.
function reprintBtn(j) {
  if (j.status === "queued" || j.status === "sending" || j.status === "reading") return '<span class="mute">printing…</span>';
  if (j.status === "waiting") return '<span class="chip warn">Waiting for printer' + (j.waitSince ? " · " + Math.max(0, Math.round((Date.now() - j.waitSince) / 60000)) + " min" : "") + '</span> <button class="btn ghost sm" data-wclr="' + esc(j.id) + '" data-wn="1">Clear</button>';
  if (j.source !== "console" && /^Not printed/.test(j.destination || "")) return "";
  return '<button class="btn ghost sm rp" data-rp="' + esc(j.id) + '" data-rpt="' + esc(j.orderType === 1 ? ((j.metadata || {}).brand || "Order") + " " + jtok(j) : "token " + (j.token || "")) + '">↻ Reprint</button>';
}
document.addEventListener("click", function (e) {
  var b = e.target.closest && e.target.closest("[data-rp],[data-rpk]"); if (!b) return;
  e.preventDefault();
  if (!confirm("Print " + (b.dataset.rpt || "this order") + " again?")) return;
  b.disabled = true; var t = b.textContent; b.textContent = "Reprinting…";
  post("/console/api/reprint", b.dataset.rp ? { job: b.dataset.rp } : { kot: +b.dataset.rpk }).then(function (r) {
    b.textContent = r.ok ? "✓ Sent" : t; if (!r.ok) { b.disabled = false; alert(r.msg); } else setTimeout(function () { b.disabled = false; b.textContent = t; }, 4000);
  }).catch(function () { b.disabled = false; b.textContent = t; alert("Couldn't reach the Console."); });
});

// ---- 4.22: slips waiting for a printer ------------------------------------------------------------
var WPR = [], WSIG = "";
function drawWaiting(list, maxMin) {
  var el = $("prwait"); if (!el) return;
  var sig = list.map(function (x) { return x.ID; }).join(",") + "|" + WPR.join(",");
  if (sig === WSIG) { list.forEach(function (x) { var m = document.querySelector('[data-wmin="' + x.ID + '"]'); if (m) m.textContent = Math.max(0, Math.round((Date.now() - x.Since) / 60000)) + " min"; }); return; }
  WSIG = sig;
  if (!list.length) { el.innerHTML = ""; return; }
  var prs = []; list.forEach(function (x) { if (x.Printer && prs.indexOf(x.Printer) < 0) prs.push(x.Printer); });
  el.innerHTML = '<div class="panel wait"><h2>' + list.length + " slip" + (list.length === 1 ? "" : "s") + " waiting for a printer</h2>" +
    "<p><b>" + esc(prs.join(", ") || "The printer") + "</b> isn't answering. They print by themselves, oldest first, as soon as a printer for them answers again. After " + maxMin + " min a waiting slip is cleared (not printed).</p>" +
    '<div class="wrow">' + list.map(function (x) { return '<span class="chip warn"><b>' + esc(x.Name) + "</b> · " + '<span data-wmin="' + esc(x.ID) + '">' + Math.max(0, Math.round((Date.now() - x.Since) / 60000)) + " min</span></span>"; }).join(" ") + "</div>" +
    '<div class="wrow"><select id="wto"><option value="">Print now on another printer…</option>' + WPR.map(function (p) { return '<option value="' + esc(p) + '">' + esc(String(p).replace(/^lan:@?/, "")) + "</option>"; }).join("") + '</select><button class="btn" id="wgo">Print all there</button>' +
    '<button class="btn wclr" data-wclr="" data-wn="' + list.length + '">Clear all waiting (don\'t print)</button></div></div>';
  $("wgo").onclick = function () {
    var p = $("wto").value; if (!p) { alert("Choose a printer first."); return; }
    this.disabled = true; var b = this;
    post("/console/api/waiting", { action: "printto", printer: p }).then(function (r) { b.disabled = false; WSIG = ""; alert(r.msg); }).catch(function () { b.disabled = false; alert("Couldn't reach the Console."); });
  };
}
document.addEventListener("click", function (e) {
  var b = e.target.closest && e.target.closest("[data-wclr]"); if (!b) return;
  e.preventDefault();
  var n = +b.dataset.wn || 1, all = !b.dataset.wclr;
  if (!confirm(all ? "Clear " + n + " waiting slip" + (n === 1 ? "" : "s") + "? They won't print when the printer comes back. You can still print any order with ↻." : "Clear this waiting slip? It won't print when the printer comes back.")) return;
  b.disabled = true;
  post("/console/api/waiting", { action: "clear", job: b.dataset.wclr }).then(function (r) { WSIG = ""; if (!r.ok) alert(r.msg); }).catch(function () { b.disabled = false; alert("Couldn't reach the Console."); });
});

VIEWS.prints = {
  html: function () { return '<div id="prwait"></div><div id="pral"></div><div class="stats" id="prst"></div><div class="panel"><div class="hd"><h2>Last orders</h2><span class="sub">newest first</span></div><div class="tw" id="prtab"></div></div>'; },
  load: function () {
    getJ("/console/api/alerts").then(function (d) {
      var a = (d.alerts || []).slice(0, 5);
      $("pral").innerHTML = a.map(function (x) { return '<div class="banner-line ' + (x.lvl === "bad" ? "bad" : x.lvl === "ok" ? "good" : "") + '">' + (x.lvl === "ok" ? "✓ " : "⚠ ") + esc(x.msg) + ' <span class="mute">· ' + hm(x.t) + "</span></div>"; }).join("");
    }).catch(function () {});
    getJ("/console/api/waiting").then(function (w) { drawWaiting(w.waiting || [], w.maxMin || 60); }).catch(function () {});
    getJ("/console/api/direct").then(function (d) {
      var H = d.health || {}, cf = d.cfg || {}, ps = [];
      [].concat(cf.mains || [], cf.subs || [], cf.lines || []).forEach(function (x) { [x.printer].concat(x.backups || []).forEach(function (p) { if (p && ps.indexOf(p) < 0) ps.push(p); }); });
      WPR = ps;
      $("prst").innerHTML = '<div class="stat ' + (H.emergency ? "" : "good") + '"><div class="l">Printing</div><div class="v" style="font-size:18px">' + (H.emergency ? "⚠ Emergency" : "✓ Console") + '</div><div class="s">Petpooja ' + (H.pp ? "✓" : "✕") + "</div></div>" +
        '<div class="stat"><div class="l">Today</div><div class="v">' + (H.orders || 0) + '</div><div class="s">orders · ' + (H.slips || 0) + " slips</div></div>" +
        '<div class="stat ' + (H.mismatches ? "bad" : "good") + '"><div class="l">Slot mismatches</div><div class="v">' + (H.mismatches || 0) + "</div></div>" +
        '<div class="stat"><div class="l">Backups used</div><div class="v">' + (H.backups || 0) + "</div></div>";
    }).catch(function () {});
    getJ("/console/api/jobs").then(function (d) {
      var jobs = (d.jobs || []).filter(function (j) { return j.source === "console" || !/^Not printed/.test(j.destination || ""); }).slice(0, 60);
      $("prtab").innerHTML = jobs.length ? "<table><thead><tr><th>No.</th><th>Order</th><th>Printed on</th><th>Time</th><th>OTP / tag</th><th></th></tr></thead><tbody>" + jobs.map(function (j) {
        var m = j.metadata || {}, pp = j.source !== "console";
        var ord = (j.orderType === 1 || m.orderId) ? esc(m.brand || j.platform || "Online") + " …" + esc(last(m.orderId, 4)) : esc({ 2: "Pick up", 3: "Dine in" }[j.orderType] || "Order") + (j.kotNo ? " · KOT " + esc(j.kotNo) : "");
        var outs = (j.outs || []).map(function (o) { return '<span class="chip ' + (o.ok ? (o.fallback ? "warn" : "ok") : "bad") + '" title="' + esc(o.error || "") + '">' + (o.ok ? (o.fallback ? "🛟 " : "✓ ") : "✕ ") + esc(String(o.printer).replace(/^lan:@?/, "")) + (o.fallback ? " (backup)" : "") + "</span>"; }).join(" ");
        if (pp) outs = '<span class="chip warn">🛟 Petpooja\'s slip</span> ' + outs;
        if (j.status === "cleared") outs = '<span class="chip">' + esc(j.destination || "Cleared · not printed") + "</span>";
        return '<tr><td><span class="tok">' + esc(jtok(j)) + "</span></td><td>" + ord + "</td><td>" + (outs || '<span class="mute">' + esc(j.destination || j.status) + "</span>") + '</td><td class="num">' + hm(j.recv || Date.parse(j.createdAt)) + (j.printMs ? " · " + j.printMs + " ms" : "") + '</td><td class="mute">' + esc([j.otp ? (j.otpName || "OTP") + " " + j.otp : "", (j.tags || []).join(" ")].filter(Boolean).join(" · ")) + "</td><td>" + reprintBtn(j) + "</td></tr>";
      }).join("") + "</tbody></table>" : '<p class="empty">No orders printed yet today.</p>';
    }).catch(function () {});
  },
  every: 3000
};

loadState().then(render);
setInterval(loadState, 3000);
window.addEventListener("hashchange", function () {
  var h = location.hash.replace("#", "");
  for (var a in AREAS) AREAS[a].items.forEach(function (it) { if (it[0] === h) { area = a; tab = h; } });
  render();
});
