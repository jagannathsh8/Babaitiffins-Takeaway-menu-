package com.babai.ridertv;

import android.app.Activity;
import android.content.ComponentName;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Babai Rider TV: the rider pickup screen on its own, straight from Petpooja (no Console needed).
 * It finds the Petpooja billing PC on the shop Wi-Fi, reads the kitchen list every 2 seconds (read
 * only, as the Petpooja KDS app does) and shows the online orders: PREPARING, then READY (the card
 * turns green, with a voice call); an order leaves the screen when it is picked up (Petpooja marks it
 * dispatched) or cancelled.
 *
 * The screen is the Babai Console's own rider page (assets/screens, copied at build), served inside
 * the app: http://rider.tv.babai/screens/rider. Its data (/screens/api/rider) comes from Reader.
 * Settings: MENU on the remote, Back 5 times, or tap the top-left corner 5 times.
 */
public class RiderActivity extends Activity {
    static final String PREFS = "babai_rider_tv";
    private static final String ORIGIN = "http://rider.tv.babai";
    private static final int YELLOW = 0xFFF9BC21, BLACK = 0xFF171717, CREAM = 0xFFFFF6DF, GREEN = 0xFF0A8F4A, RED = 0xFFB91C1C;

    private SharedPreferences P;
    private final Handler h = new Handler(Looper.getMainLooper());
    private FrameLayout root;
    private WebView web;
    private Voice voice;
    private Reader reader;
    private Thread readerThread;
    private boolean inSetup;
    private long[] backs = new long[5], taps = new long[5];
    private int backI, tapI;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        P = getSharedPreferences(PREFS, 0);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON | WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON | WindowManager.LayoutParams.FLAG_DISMISS_KEYGUARD);
        voice = new Voice(this);
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        setContentView(root);
        reader = new Reader(new Reader.Store() {
            @Override public String host() { return P.getString("pp", ""); }
            @Override public void setHost(String host) { P.edit().putString("pp", host).apply(); }
            @Override public void saveReady(String json) { P.edit().putString("readyAt", json).apply(); }
        });
        reader.feed.load(P.getString("readyAt", "{}"), System.currentTimeMillis());
        readerThread = new Thread(reader, "petpooja");
        readerThread.start();
        showScreen();
    }

    @Override
    protected void onResume() {
        super.onResume();
        immersive();
        if (web != null) web.onResume();
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (web != null) web.onPause();
    }

    @Override
    protected void onDestroy() {
        h.removeCallbacksAndMessages(null);
        reader.stop();
        voice.shutdown();
        if (web != null) web.destroy();
        super.onDestroy();
    }

    @Override
    public void onWindowFocusChanged(boolean f) {
        super.onWindowFocusChanged(f);
        if (f) immersive();
    }

    private void immersive() {
        if (inSetup) return;
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN
                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
    }

    // ---- the screen ------------------------------------------------------------------------------

    private String screenUrl() {
        return ORIGIN + "/screens/rider?look=one&bin=" + (P.getBoolean("bin", false) ? "1" : "0") + "&app=" + Version.NAME;
    }

    @SuppressWarnings("SetJavaScriptEnabled")
    private void showScreen() {
        inSetup = false;
        root.removeAllViews();
        getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_HIDDEN);
        if (web != null) web.destroy();
        web = new WebView(this);
        web.setBackgroundColor(Color.BLACK);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setCacheMode(WebSettings.LOAD_NO_CACHE);
        s.setLoadWithOverviewMode(false);
        s.setUseWideViewPort(true);
        s.setTextZoom(100); // the TV's system font size must not zoom the screen past its edges
        s.setMinimumFontSize(1);
        s.setMinimumLogicalFontSize(1);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        web.addJavascriptInterface(new Bridge(), "BabaiApp");
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, String url) { return serve(url); }

            @Override public boolean shouldOverrideUrlLoading(WebView v, String url) { return !url.startsWith(ORIGIN); }

            @Override public boolean onRenderProcessGone(WebView v, android.webkit.RenderProcessGoneDetail d) {
                h.post(new Runnable() { @Override public void run() { showScreen(); } }); // the page crashed: start it again
                return true;
            }
        });
        web.setOnTouchListener(new View.OnTouchListener() {
            @Override public boolean onTouch(View v, MotionEvent e) {
                if (e.getAction() == MotionEvent.ACTION_DOWN && e.getX() < dp(70) && e.getY() < dp(70)) {
                    taps[tapI++ % 5] = System.currentTimeMillis();
                    if (fiveWithin(taps, 3000)) { taps = new long[5]; showSetup(); return true; }
                }
                return false;
            }
        });
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        immersive();
        web.loadUrl(screenUrl());
    }

    /** The page, its files and its data, from inside the app (nothing from the internet). */
    private WebResourceResponse serve(String url) {
        if (url == null || !url.startsWith(ORIGIN + "/")) return null;
        String path = Uri.parse(url).getPath();
        if (path == null) path = "/";
        Map<String, String> hd = new HashMap<String, String>();
        hd.put("Cache-Control", "no-store");
        try {
            if (path.equals("/screens/api/rider")) {
                long now = System.currentTimeMillis();
                byte[] b = reader.state.json(now, reader.feed.skew()).getBytes("UTF-8");
                return new WebResourceResponse("application/json", "UTF-8", 200, "OK", hd, new ByteArrayInputStream(b));
            }
            if (path.startsWith("/screens/")) {
                String f = path.substring("/screens/".length());
                if (f.equals("rider")) f = "rider.html";
                if (!f.contains("..") && f.matches("[A-Za-z0-9._-]+")) {
                    InputStream in = getAssets().open("screens/" + f);
                    return new WebResourceResponse(mime(f), mime(f).startsWith("text") || f.endsWith(".js") ? "UTF-8" : null, 200, "OK", hd, in);
                }
            }
        } catch (Throwable ignored) {
        }
        byte[] nf = "{\"ok\":false,\"msg\":\"Not on Babai Rider TV\"}".getBytes();
        return new WebResourceResponse("application/json", "UTF-8", 404, "Not Found", hd, new ByteArrayInputStream(nf));
    }

    private static String mime(String f) {
        if (f.endsWith(".html")) return "text/html";
        if (f.endsWith(".js")) return "application/javascript";
        if (f.endsWith(".css")) return "text/css";
        if (f.endsWith(".ttf")) return "font/ttf";
        if (f.endsWith(".webp")) return "image/webp";
        if (f.endsWith(".jpg")) return "image/jpeg";
        return "application/octet-stream";
    }

    // ---- keys: the remote's Back goes to the page (closes its search); 5 × Back or MENU opens the
    // settings.
    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        int k = e.getKeyCode();
        if (inSetup) {
            if (k == KeyEvent.KEYCODE_BACK && e.getAction() == KeyEvent.ACTION_UP) { showScreen(); return true; }
            return super.dispatchKeyEvent(e);
        }
        if (k == KeyEvent.KEYCODE_MENU || k == KeyEvent.KEYCODE_SETTINGS) {
            if (e.getAction() == KeyEvent.ACTION_UP) showSetup();
            return true;
        }
        if (k == KeyEvent.KEYCODE_BACK || k == KeyEvent.KEYCODE_ESCAPE) {
            if (e.getAction() != KeyEvent.ACTION_UP) return true;
            backs[backI++ % 5] = System.currentTimeMillis();
            if (fiveWithin(backs, 4000)) { backs = new long[5]; showSetup(); return true; }
            if (web != null) web.evaluateJavascript("window.babaiBack&&window.babaiBack()", null);
            return true; // never leaves the screen by accident
        }
        return super.dispatchKeyEvent(e);
    }

    private static boolean fiveWithin(long[] t, long ms) {
        long min = Long.MAX_VALUE, max = 0;
        for (long x : t) { if (x == 0) return false; min = Math.min(min, x); max = Math.max(max, x); }
        return max - min <= ms;
    }

    /** What the page can call: window.BabaiApp (the TV's voice). */
    final class Bridge {
        @JavascriptInterface public void speak(String text, String wav, boolean chime) { voice.say(text, null, chime); } // no Console voice: the TV's, else a chime
        @JavascriptInterface public boolean speaking() { return voice.speaking(); }
        @JavascriptInterface public String key() { return ""; }
        @JavascriptInterface public void setKey(String k) { }
        @JavascriptInterface public String version() { return Version.NAME; }
    }

    // ---- settings -------------------------------------------------------------------------------

    private TextView status;
    private LinearLayout foundRow;
    private EditText hostIn;

    private final Runnable paintStatus = new Runnable() {
        @Override public void run() {
            if (!inSetup || status == null) return;
            long now = System.currentTimeMillis();
            FeedState st = reader.state;
            String host = st.host().isEmpty() ? P.getString("pp", "") : st.host();
            String s;
            if (st.fresh(now)) {
                s = "✓ Reading Petpooja at " + host + " · " + st.count() + " online order" + (st.count() == 1 ? "" : "s") + " on the screen";
                status.setTextColor(GREEN);
            } else if (host.isEmpty()) {
                s = "Looking for the Petpooja billing PC on this Wi-Fi… (up to a minute)";
                status.setTextColor(BLACK);
            } else {
                s = "✗ Petpooja at " + host + " is not answering" + (st.error().isEmpty() ? "" : ": " + st.error())
                        + (st.okAt() > 0 ? "\nLast read " + (now - st.okAt()) / 1000 + " s ago." : "") + "\nThe TV looks for it again by itself after a minute.";
                status.setTextColor(RED);
            }
            status.setText(s);
            List<String> f = reader.found();
            if (foundRow.getChildCount() != f.size()) {
                foundRow.removeAllViews();
                for (final String ip : f) {
                    Button b = button((ip.equals(host) ? "✓ " : "") + "Billing PC " + ip, ip.equals(host));
                    b.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) { useHost(ip); } });
                    LinearLayout.LayoutParams l = new LinearLayout.LayoutParams(-2, -2);
                    l.setMargins(0, 0, dp(8), 0);
                    foundRow.addView(b, l);
                }
            }
            h.postDelayed(this, 1000);
        }
    };

    private void useHost(String ip) {
        P.edit().putString("pp", ip.trim()).apply();
        reader.state.fail(ip.trim(), "");
        showSetup();
    }

    private void showSetup() {
        inSetup = true;
        if (web != null) { web.destroy(); web = null; }
        getWindow().getDecorView().setSystemUiVisibility(0);
        getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        root.removeAllViews();
        ScrollView sv = new ScrollView(this);
        sv.setBackgroundColor(CREAM);
        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setPadding(dp(24), dp(16), dp(24), dp(40));
        sv.addView(col);
        root.addView(sv, new FrameLayout.LayoutParams(-1, -1));

        TextView top = text("Babai Rider TV", 28, BLACK, true);
        top.setBackgroundColor(YELLOW);
        top.setPadding(dp(16), dp(14), dp(16), dp(14));
        col.addView(top, lp(-1, -2, 0));
        col.addView(text("The rider pickup screen, read straight from Petpooja on this Wi-Fi (no Console needed). Orders show "
                + "PREPARING, turn green when READY, and leave the screen when they are picked up. Version " + Version.NAME, 15, 0xFF444444, false), lp(-1, -2, 10));

        Button back = button("Back to the screen", true);
        back.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) { showScreen(); } });
        col.addView(back, lp(-1, -2, 14));

        // 1. Petpooja
        col.addView(head("1. Petpooja billing PC"), lp(-1, -2, 20));
        status = text("", 17, BLACK, true);
        col.addView(status, lp(-1, -2, 6));
        foundRow = new LinearLayout(this);
        foundRow.setOrientation(LinearLayout.HORIZONTAL);
        col.addView(foundRow, lp(-1, -2, 6));
        Button find = button("Find the billing PC again", false);
        find.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) { reader.findAgain(); foundRow.removeAllViews(); } });
        col.addView(find, lp(-1, -2, 6));
        col.addView(text("Only if it isn't found: the billing PC's address (Petpooja open on it, same Wi-Fi).", 15, 0xFF444444, false), lp(-1, -2, 10));
        LinearLayout hostRow = new LinearLayout(this);
        hostIn = edit("e.g. 192.168.1.5", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        hostIn.setText(P.getString("pp", ""));
        hostRow.addView(hostIn, new LinearLayout.LayoutParams(0, -2, 1));
        Button use = button("Use this address", false);
        use.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) { if (hostIn.getText().toString().trim().length() > 0) useHost(hostIn.getText().toString()); } });
        hostRow.addView(use, new LinearLayout.LayoutParams(-2, -2));
        col.addView(hostRow, lp(-1, -2, 6));

        // 2. the screen
        col.addView(head("2. On the screen"), lp(-1, -2, 20));
        final boolean bin = P.getBoolean("bin", false);
        Button bb = button(bin ? "✓ BIN on each card (the order's last digit): ON · press to turn off" : "BIN on each card (the order's last digit): OFF · press to turn on", bin);
        bb.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) { P.edit().putBoolean("bin", !bin).apply(); showSetup(); } });
        col.addView(bb, lp(-1, -2, 6));
        col.addView(text("Turn BIN on only when the outlet has bins 0-9 for the bags. Voice calls: the 🔊 button on the screen.", 15, 0xFF444444, false), lp(-1, -2, 4));

        // 3. power-on
        col.addView(head("3. On power-on"), lp(-1, -2, 20));
        col.addView(text("The screen opens by itself when the TV starts. Some TVs need one of these:", 15, 0xFF444444, false), lp(-1, -2, 4));
        if (Build.VERSION.SDK_INT >= 23) {
            Button ov = button(Settings.canDrawOverlays(this) ? "✓ Allowed to open on power-on" : "Allow opening on power-on", false);
            ov.setOnClickListener(new View.OnClickListener() {
                @Override public void onClick(View v) {
                    try { startActivity(new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:" + getPackageName()))); } catch (Throwable t) { status.setText("This TV has no such setting; use kiosk mode below."); }
                }
            });
            col.addView(ov, lp(-1, -2, 6));
        }
        final ComponentName home = new ComponentName(this, getPackageName() + ".Home");
        final boolean isHome = getPackageManager().getComponentEnabledSetting(home) == PackageManager.COMPONENT_ENABLED_STATE_ENABLED;
        Button hb = button(isHome ? "✓ Kiosk mode on: Babai Rider TV is the home app (press to turn off)" : "Kiosk mode: make Babai Rider TV the TV's home app", false);
        hb.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) {
                getPackageManager().setComponentEnabledSetting(home, isHome ? PackageManager.COMPONENT_ENABLED_STATE_DISABLED : PackageManager.COMPONENT_ENABLED_STATE_ENABLED, PackageManager.DONT_KILL_APP);
                if (!isHome) { try { startActivity(new Intent(Settings.ACTION_HOME_SETTINGS)); } catch (Throwable t) { status.setText("Press the remote's Home key and choose Babai Rider TV, Always."); } }
                showSetup();
            }
        });
        col.addView(hb, lp(-1, -2, 6));
        back.requestFocus();
        h.removeCallbacks(paintStatus);
        h.post(paintStatus);
    }

    // ---- small view helpers (as Babai Screens) ---------------------------------------------------

    private int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }

    private LinearLayout.LayoutParams lp(int w, int h2, int top) {
        LinearLayout.LayoutParams l = new LinearLayout.LayoutParams(w, h2);
        l.setMargins(0, dp(top), 0, 0);
        return l;
    }

    private TextView text(String s, int sp, int color, boolean bold) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        t.setTextColor(color);
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
        return t;
    }

    private TextView head(String s) { return text(s, 20, BLACK, true); }

    private EditText edit(String hint, int type) {
        EditText e = new EditText(this);
        e.setHint(hint);
        e.setInputType(type);
        e.setSingleLine(true);
        e.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
        e.setTextColor(BLACK);
        e.setHintTextColor(0xFF888888);
        e.setBackgroundColor(Color.WHITE);
        e.setPadding(dp(12), dp(10), dp(12), dp(10));
        return e;
    }

    private Button button(String s, boolean primary) {
        final Button b = new Button(this);
        b.setText(s);
        b.setAllCaps(false);
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17);
        b.setPadding(dp(14), dp(10), dp(14), dp(10));
        b.setFocusable(true);
        b.setGravity(Gravity.START | Gravity.CENTER_VERTICAL);
        final boolean on = primary;
        style(b, on);
        b.setOnFocusChangeListener(new View.OnFocusChangeListener() { @Override public void onFocusChange(View v, boolean f) { style(b, on); } });
        return b;
    }

    private void style(Button b, boolean on) {
        GradientDrawable g = new GradientDrawable();
        g.setCornerRadius(dp(10));
        g.setColor(on ? BLACK : Color.WHITE);
        g.setStroke(dp(b.isFocused() ? 4 : 2), b.isFocused() ? GREEN : BLACK);
        b.setBackground(g);
        b.setTextColor(on ? YELLOW : BLACK);
    }
}
