package com.babai.ridertv;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * Reads Petpooja every 2 seconds on its own thread. Finds the billing PC on the Wi-Fi by itself the
 * first time, and again when it stops answering for about a minute (a new address after a restart of
 * the router). Read only: nothing is changed in Petpooja. Plain Java (unit-tested on a PC).
 */
final class Reader implements Runnable {
    interface Store {
        String host();
        void setHost(String host);
        void saveReady(String json);
    }

    static final Set<String> KINDS = new HashSet<String>(Arrays.asList("D", "P")); // order types 1,2: delivery and online pick-up
    final RiderFeed feed = new RiderFeed();
    final FeedState state = new FeedState();
    private final Store store;
    private volatile boolean stop, findNow;
    private volatile List<String> found = new ArrayList<String>();
    private long lastFind;
    private int fails;

    Reader(Store store) { this.store = store; }

    void stop() { stop = true; }

    /** Look for the billing PC again now (settings: Find). */
    void findAgain() { findNow = true; }

    /** The billing PCs the last search found. */
    List<String> found() { return found; }

    @Override
    public void run() {
        long lastSave = 0;
        while (!stop) {
            long t0 = System.currentTimeMillis();
            String host = store.host();
            if (findNow || host.isEmpty() || fails >= 15 && t0 - lastFind > 60_000) {
                findNow = false;
                lastFind = t0;
                state.searching(true);
                List<String> f = Petpooja.find();
                found = f;
                if (!f.isEmpty()) {
                    if (!f.contains(host)) { host = f.get(0); store.setHost(host); }
                    fails = 0;
                }
                state.searching(false);
                if (host.isEmpty()) { pause(15_000); continue; }
            }
            if (readOnce(host)) fails = 0; else fails++;
            long now = System.currentTimeMillis();
            if (now - lastSave > 30_000) { store.saveReady(feed.save()); lastSave = now; }
            pause(Math.max(500, 2000 - (now - t0)));
        }
        store.saveReady(feed.save());
    }

    /** One read of Petpooja's kitchen list. */
    boolean readOnce(String host) {
        try {
            JSONObject k = Petpooja.kitchen(host, KINDS, 10_000);
            long now = System.currentTimeMillis();
            state.ok(host, feed.orders(k.getJSONArray("cards"), now), now);
            return true;
        } catch (Throwable e) {
            state.fail(host, why(e));
            return false;
        }
    }

    static String why(Throwable e) {
        if (e instanceof java.net.SocketTimeoutException) return "no answer within 10 s (is Petpooja open there?)";
        if (e instanceof java.net.ConnectException) return "nothing on port " + Petpooja.PORT + " (is Petpooja open there? is it the billing PC?)";
        if (e instanceof java.net.NoRouteToHostException || e instanceof java.net.UnknownHostException) return "not reachable (is this TV on the shop Wi-Fi?)";
        String m = e.getMessage();
        return m == null || m.isEmpty() ? e.getClass().getSimpleName() : m;
    }

    private void pause(long ms) {
        long end = System.currentTimeMillis() + ms;
        while (!stop && !findNow && System.currentTimeMillis() < end) {
            try { Thread.sleep(200); } catch (InterruptedException e) { return; }
        }
    }
}
