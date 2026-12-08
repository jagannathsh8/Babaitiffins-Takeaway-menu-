package com.babai.ridertv;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;

/**
 * The rider TV's orders, from Petpooja's kitchen list (Petpooja.kitchen cards), with the same rules
 * as the Babai Console's rider feed (babai-hub/rider.go):
 *   - online and delivery orders only (card ch "D");
 *   - READY when the KOT is marked Food ready (9) or every dish is ready, else PREPARING;
 *   - gone when Petpooja marks it picked up / dispatched (10) or cancelled (0), or it leaves the list
 *     (Petpooja.kitchen already drops those);
 *   - when it turned ready (this TV's clock), for the "since ready" timer and the voice calls.
 * Plain Java + org.json: unit-tested on a PC (test/RiderFeedTest.java).
 */
final class RiderFeed {
    private final Map<Long, Long> readyAt = new HashMap<Long, Long>(); // KOT -> first seen ready (ms)
    private final Map<Long, Long> seenAt = new HashMap<Long, Long>();  // KOT -> last time on the list (ms)
    private final List<Long> skews = new ArrayList<Long>();
    private long skew;
    private boolean primed; // the first read: its KOTs may be old, so they don't tell the clock difference

    /** The feed's order list: [{id, p, o, r, c, ra, i}] (the Console's riderOrder). */
    synchronized JSONArray orders(JSONArray cards, long now) throws Exception {
        JSONArray out = new JSONArray();
        for (int n = 0; n < cards.length(); n++) {
            JSONObject c = cards.optJSONObject(n);
            if (c == null || !"D".equals(c.optString("ch"))) continue;
            long id = c.optLong("k");
            if (id == 0) continue;
            long created = c.optLong("c");
            if (!seenAt.containsKey(id) && primed && created > 0) sample(now - created);
            seenAt.put(id, now);
            String st = c.optString("st", "");
            JSONArray its = c.optJSONArray("i");
            boolean ready = "9".equals(st) || "10".equals(st);
            if (!ready) {
                ready = true;
                for (int i = 0; its != null && i < its.length(); i++) if (!its.getJSONObject(i).optBoolean("r")) ready = false;
            }
            if (ready) {
                if (!readyAt.containsKey(id)) readyAt.put(id, now);
            } else {
                readyAt.remove(id); // back to preparing (un-marked in Petpooja)
            }
            String po = c.optString("po", "").trim();
            String plat = c.optString("app", "").trim();
            JSONObject o = new JSONObject();
            o.put("id", id);
            o.put("p", plat.isEmpty() ? "Online" : plat);
            o.put("o", po.isEmpty() ? String.valueOf(id) : po);
            o.put("r", ready ? 1 : 0);
            if (created > 0) o.put("c", created);
            if (ready) o.put("ra", readyAt.get(id));
            JSONArray lines = new JSONArray();
            for (int i = 0; its != null && i < its.length(); i++) {
                JSONObject it = its.getJSONObject(i);
                double q = it.optDouble("q", 1);
                if (!(q > 0)) q = 1;
                lines.put(qty(q) + " × " + it.optString("n"));
            }
            if (lines.length() > 0) o.put("i", lines);
            out.put(o);
        }
        primed = true;
        // forget KOTs not seen for 6 hours
        for (Iterator<Map.Entry<Long, Long>> e = seenAt.entrySet().iterator(); e.hasNext(); ) {
            Map.Entry<Long, Long> x = e.next();
            if (now - x.getValue() > 6 * 3600_000L) { readyAt.remove(x.getKey()); e.remove(); }
        }
        return out;
    }

    static String qty(double q) {
        return q == Math.rint(q) ? String.valueOf((long) q) : String.valueOf(q);
    }

    /** ms to add to Petpooja's KOT times to get this TV's time (only beyond 2 minutes, as the Console). */
    synchronized long skew() { return skew; }

    private void sample(long d) {
        if (d <= -10 * 60_000L || d >= 10 * 60_000L) return; // not just punched
        skews.add(d);
        if (skews.size() > 25) skews.remove(0);
        if (skews.size() < 3) { skew = 0; return; }
        List<Long> s = new ArrayList<Long>(skews);
        Collections.sort(s);
        long m = s.get(s.size() / 2);
        skew = m > -120_000 && m < 120_000 ? 0 : m;
    }

    /** When the orders turned ready, kept across a restart of the app. */
    synchronized String save() {
        JSONObject o = new JSONObject();
        try { for (Map.Entry<Long, Long> e : readyAt.entrySet()) o.put(String.valueOf(e.getKey()), e.getValue()); } catch (Exception ignored) { }
        return o.toString();
    }

    synchronized void load(String json, long now) {
        try {
            JSONObject o = new JSONObject(json);
            for (Iterator<String> k = o.keys(); k.hasNext(); ) {
                String id = k.next();
                long at = o.optLong(id);
                if (at > 0 && now - at < 6 * 3600_000L) { readyAt.put(Long.parseLong(id), at); seenAt.put(Long.parseLong(id), now); }
            }
        } catch (Exception ignored) { }
    }
}
