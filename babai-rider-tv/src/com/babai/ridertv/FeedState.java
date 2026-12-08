package com.babai.ridertv;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * What the screen page reads every 2 seconds (/screens/api/rider, the same answer as the Console's):
 * the last orders read from Petpooja, whether the read is fresh, and the words for the warning bar.
 * Through a short blip the last orders stay up; after 2 minutes without Petpooja the screen empties,
 * so riders never wait for an order that was picked up meanwhile.
 */
final class FeedState {
    static final long FRESH_MS = 15_000, KEEP_MS = 120_000;
    private String host = "", err = "";
    private boolean searching;
    private long okAt;
    private JSONArray last = new JSONArray();

    synchronized void ok(String host, JSONArray orders, long now) {
        this.host = host;
        last = orders;
        okAt = now;
        err = "";
        searching = false;
    }

    synchronized void fail(String host, String why) { this.host = host; err = why == null ? "" : why; }

    synchronized void searching(boolean on) { searching = on; }

    synchronized boolean fresh(long now) { return okAt > 0 && now - okAt < FRESH_MS; }

    synchronized int count() { return last.length(); }

    synchronized String host() { return host; }

    synchronized String error() { return err; }

    synchronized long okAt() { return okAt; }

    synchronized String json(long now, long skew) throws Exception {
        boolean ok = fresh(now);
        JSONObject j = new JSONObject();
        j.put("v", 1).put("app", "rider-tv").put("src", "petpooja").put("now", now).put("skew", skew).put("ok", ok)
                .put("pp", okAt).put("bridge", true).put("hide", new JSONArray());
        j.put("orders", ok || okAt > 0 && now - okAt < KEEP_MS ? last : new JSONArray());
        if (!ok) {
            if (host.isEmpty() || searching) {
                j.put("warn", "⚠ LOOKING FOR PETPOOJA ON THE WI-FI · orders will show when it is found");
                j.put("warnSub", "Is the billing PC on, with Petpooja open, on the same Wi-Fi as this TV? · MENU on the remote: settings");
            } else {
                j.put("warn", "⚠ PETPOOJA NOT ANSWERING · " + (okAt > 0 && now - okAt < KEEP_MS ? "showing the last orders" : "orders are not updating"));
                j.put("warnSub", "Billing PC " + host + (err.isEmpty() ? "" : " · " + err) + " · MENU on the remote: settings");
            }
        }
        return j.toString();
    }
}
