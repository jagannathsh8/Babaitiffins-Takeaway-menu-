package com.babai.ridertv;

import com.sun.net.httpserver.HttpServer;
import org.json.JSONArray;
import org.json.JSONObject;

import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * Babai Rider TV against a fake Petpooja billing PC (the same two calls as the real one): what the
 * rider screen shows as orders are punched, turn ready, are picked up or cancelled, and when
 * Petpooja stops answering. Run by build.sh; no Android needed (org.json from android-all).
 */
public class RiderFeedTest {
    static volatile String rows = "[]";
    static int fails;

    public static void main(String[] a) throws Exception {
        HttpServer srv = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        srv.createContext("/petpooja_server/kiosk_get_default_data", x -> answer(x, "{\"sync_code\":\"S1\"}"));
        srv.createContext("/petpooja_server/get_kot_data_for_kitchen_view", x -> answer(x, "{\"data\":" + rows + "}"));
        srv.start();
        String host = "127.0.0.1:" + srv.getAddress().getPort();
        Reader r = new Reader(new Reader.Store() {
            @Override public String host() { return host; }
            @Override public void setHost(String h) { }
            @Override public void saveReady(String json) { }
        });
        long now = System.currentTimeMillis();

        // read 1: a Swiggy order preparing, a Zomato KOT marked Food ready, a Zomato order with every
        // dish ready, a dine-in KOT (not for riders) and a cancelled Swiggy order
        rows = arr(
                row(101, "6736", 1, "1", "253419872416212", now - 5 * 60_000, "Masala Dosa", 2, 1),
                row(101, "6736", 1, "1", "253419872416212", now - 5 * 60_000, "Filter Coffee", 1, 9),
                row(102, "5409", 1, "9", "7381920045677", now - 9 * 60_000, "Ghee Roast", 1, 1),
                row(105, "5409", 1, "", "7381920049034", now - 3 * 60_000, "Idli", 2, 9),
                row(103, "", 3, "1", "", now - 2 * 60_000, "Plain Dosa", 1, 1),
                row(104, "6736", 1, "0", "253419872418093", now - 4 * 60_000, "Vada", 1, 1));
        check(r.readOnce(host), "read 1");
        JSONObject f = new JSONObject(r.state.json(System.currentTimeMillis(), r.feed.skew()));
        check(f.getBoolean("ok"), "fresh");
        JSONArray o = f.getJSONArray("orders");
        check(o.length() == 3, "3 rider orders (no dine-in, no cancelled): " + o);
        JSONObject sw = find(o, 101), zr = find(o, 102), z5 = find(o, 105);
        check(sw.getInt("r") == 0 && "Swiggy".equals(sw.getString("p")) && "253419872416212".equals(sw.getString("o")), "Swiggy 6212 preparing: " + sw);
        check("2 × Masala Dosa".equals(sw.getJSONArray("i").getString(0)), "items: " + sw.getJSONArray("i"));
        check(zr.getInt("r") == 1 && zr.getLong("ra") > 0 && "Zomato".equals(zr.getString("p")), "Zomato 5677 ready (Food ready): " + zr);
        check(z5.getInt("r") == 1, "Zomato 9034 ready (every dish ready): " + z5);
        check(Math.abs(sw.getLong("c") - (now - 5 * 60_000)) < 1500, "punched time");
        check(!f.has("warn"), "no warning");
        long ra102 = zr.getLong("ra");

        // read 2: 6212 turns ready, 5677 is picked up (dispatched, 10), 9034 leaves the list, a new order
        Thread.sleep(20);
        rows = arr(
                row(101, "6736", 1, "9", "253419872416212", now - 5 * 60_000, "Masala Dosa", 2, 9),
                row(101, "6736", 1, "9", "253419872416212", now - 5 * 60_000, "Filter Coffee", 1, 9),
                row(102, "5409", 1, "10", "7381920045677", now - 9 * 60_000, "Ghee Roast", 1, 10),
                row(106, "6736", 1, "1", "253419872413358", now - 60_000, "Onion Uttapam", 1, 1));
        check(r.readOnce(host), "read 2");
        o = new JSONObject(r.state.json(System.currentTimeMillis(), 0)).getJSONArray("orders");
        check(o.length() == 2, "picked-up and gone orders released: " + o);
        check(find(o, 101).getInt("r") == 1 && find(o, 101).getLong("ra") > ra102, "6212 now ready, timer from now");
        check(find(o, 106).getInt("r") == 0, "new order preparing");
        check(find(o, 102) == null && find(o, 105) == null, "5677 and 9034 off the screen");

        // the ready time survives a restart of the app
        RiderFeed again = new RiderFeed();
        again.load(r.feed.save(), System.currentTimeMillis());
        JSONArray o2 = again.orders(new JSONArray().put(new JSONObject().put("k", 101).put("ch", "D").put("st", "9").put("app", "Swiggy").put("po", "253419872416212").put("i", new JSONArray())), System.currentTimeMillis());
        check(o2.getJSONObject(0).getLong("ra") == find(o, 101).getLong("ra"), "ready time kept");

        // Petpooja stops answering: the last orders stay for 2 minutes with a warning, then the screen empties
        srv.stop(0);
        check(!r.readOnce(host), "read fails");
        long t = System.currentTimeMillis() + FeedState.FRESH_MS + 1000;
        f = new JSONObject(r.state.json(t, 0));
        check(!f.getBoolean("ok") && f.getJSONArray("orders").length() == 2 && f.getString("warn").contains("NOT ANSWERING"), "blip: last orders + warning: " + f);
        check(f.getString("warnSub").contains(host), "warning names the billing PC");
        f = new JSONObject(r.state.json(t + FeedState.KEEP_MS, 0));
        check(f.getJSONArray("orders").length() == 0, "after 2 minutes: empty");

        // never found yet
        FeedState fs = new FeedState();
        fs.searching(true);
        check(new JSONObject(fs.json(System.currentTimeMillis(), 0)).getString("warn").contains("LOOKING FOR PETPOOJA"), "searching message");
        check("2".equals(RiderFeed.qty(2.0)) && "1.5".equals(RiderFeed.qty(1.5)), "quantities");

        if (fails > 0) { System.out.println(fails + " FAILED"); System.exit(1); }
        System.out.println("rider feed tests: ok");
    }

    static void answer(com.sun.net.httpserver.HttpExchange x, String body) throws java.io.IOException {
        x.getRequestBody().readAllBytes();
        byte[] b = body.getBytes("UTF-8");
        x.getResponseHeaders().add("Content-Type", "application/json");
        x.sendResponseHeaders(200, b.length);
        try (OutputStream os = x.getResponseBody()) { os.write(b); }
    }

    static String row(long id, String ouid, int type, String kotStatus, String poid, long created, String name, double q, int st) throws Exception {
        String c = new SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US).format(new Date(created));
        return new JSONObject().put("id", id).put("o_u_id", ouid).put("order_type", type).put("kot_status", kotStatus).put("p_o_id", poid)
                .put("created", c).put("name", name).put("quantity", q).put("status", st).put("kot_unique_id", id % 100).toString();
    }

    static String arr(String... r) { return "[" + String.join(",", r) + "]"; }

    static JSONObject find(JSONArray o, long id) throws Exception {
        for (int i = 0; i < o.length(); i++) if (o.getJSONObject(i).getLong("id") == id) return o.getJSONObject(i);
        return null;
    }

    static void check(boolean ok, String what) {
        if (!ok) { fails++; System.out.println("FAIL: " + what); }
    }
}
