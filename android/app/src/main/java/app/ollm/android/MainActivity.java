package app.ollm.android;

import android.app.Activity;
import android.app.ActivityManager;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.util.Log;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.io.FilterInputStream;
import java.io.IOException;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * OLLM for Android: a WebView that runs the OLLM interface and the llama.cpp engine (wllama, WebAssembly)
 * from the app's own files. The page is served from a private https origin with cross-origin isolation,
 * so the engine can use every processor core. Nothing is loaded from the internet except model downloads.
 */
public class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String TAG = "OLLM";
    private WebView web;
    private FrameLayout root;
    private TextToSpeech tts;
    private boolean ttsReady = false;
    private String lastUtterance = null;
    private String pendingShare = null;
    private boolean pageReady = false;
    private boolean testing = false;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        root = new FrameLayout(this);
        web = new WebView(this);
        root.addView(web, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        setContentView(root);
        fitSystemBars();

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setSupportZoom(false);
        s.setMediaPlaybackRequiresUserGesture(true);
        s.setTextZoom(Math.round(getResources().getConfiguration().fontScale * 100)); // follow the phone's text size
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) WebView.setWebContentsDebuggingEnabled(true);

        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (HOST.equals(u.getHost()) && "https".equals(u.getScheme())) {
                    if (u.getPath() != null && u.getPath().startsWith("/models/")) return model(req);
                    return serve(u.getPath());
                }
                return rejected(403);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (HOST.equals(u.getHost())) return false;
                openExternal(u.toString()); // links open in the phone's browser, never inside the app
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                pageReady = true;
                deliverShare();
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage m) {
                if (testing) Log.i(TAG, m.message());
                return true;
            }
        });
        web.addJavascriptInterface(new Bridge(), "OLLMNative");

        tts = new TextToSpeech(this, status -> ttsReady = status == TextToSpeech.SUCCESS);
        tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
            @Override public void onStart(String id) { }
            @Override public void onDone(String id) { if (id.equals(lastUtterance)) js("dispatchEvent(new Event('ollm-tts-done'))"); }
            @Override public void onError(String id) { js("dispatchEvent(new Event('ollm-tts-done'))"); }
            @Override public void onStop(String id, boolean interrupted) { if (id.equals(lastUtterance)) js("dispatchEvent(new Event('ollm-tts-done'))"); }
        });

        readShare(getIntent());
        // Normal launches and shares cannot request the CI model download.
        testing = getIntent() != null && getIntent().getComponent() != null &&
                (getPackageName() + ".EmulatorCheck").equals(getIntent().getComponent().getClassName());
        web.loadUrl("https://" + HOST + "/index.html" + (testing ? "#selftest" : ""));
    }

    private static WebResourceResponse rejected(int code) {
        return new WebResourceResponse("text/plain", "utf-8", code, "Unavailable",
                new HashMap<>(), new ByteArrayInputStream(new byte[0]));
    }

    // Only the catalog generated from models.js can request a download. WebView sees a
    // stable, same-origin URL while Hugging Face may redirect to a signed CDN link.
    private WebResourceResponse model(WebResourceRequest req) {
        String path = req.getUrl().getPath();
        HttpURLConnection conn = null;
        try (InputStream input = getAssets().open("www/catalog.json")) {
            byte[] data = new byte[16384];
            int len = 0, count;
            while (len < data.length && (count = input.read(data, len, data.length - len)) > 0) len += count;
            JSONObject entry = new JSONObject(new String(data, 0, len, StandardCharsets.UTF_8)).getJSONObject(path);
            Map<String, String> headers = new HashMap<>();
            headers.put("Cache-Control", "no-store");
            headers.put("Content-Length", Long.toString(entry.getLong("size")));
            if ("HEAD".equals(req.getMethod())) return new WebResourceResponse("application/octet-stream", null,
                    200, "OK", headers, new ByteArrayInputStream(new byte[0]));
            if (!"GET".equals(req.getMethod())) return rejected(405);
            String range = null;
            for (Map.Entry<String, String> h : req.getRequestHeaders().entrySet()) {
                if (h.getKey().equalsIgnoreCase("range") && h.getValue().matches("bytes=[0-9]+-[0-9]*")) range = h.getValue();
            }
            URL url = new URL(entry.getString("url"));
            int retries = 0;
            for (int i = 0; i < 6; i++) {
                String host = url.getHost();
                if (!url.getProtocol().equals("https") || !(host.equals("huggingface.co") ||
                        host.endsWith(".huggingface.co") || host.endsWith(".hf.co"))) return rejected(403);
                conn = (HttpURLConnection) url.openConnection();
                conn.setInstanceFollowRedirects(false);
                conn.setConnectTimeout(20000);
                conn.setReadTimeout(60000);
                conn.setRequestProperty("Accept-Encoding", "identity");
                if (range != null) conn.setRequestProperty("Range", range);
                int status;
                try {
                    status = conn.getResponseCode();
                } catch (java.net.UnknownHostException | java.net.ConnectException ex) {
                    // Wi-Fi may still be coming up on first launch. Retry before reading any bytes.
                    conn.disconnect();
                    if (retries == 2) throw ex;
                    Thread.sleep(++retries * 2000L);
                    --i;
                    continue;
                }
                if (testing) Log.i(TAG, "Model " + host + " HTTP " + status);
                if (status >= 300 && status < 400) {
                    url = new URL(url, conn.getHeaderField("Location"));
                    conn.disconnect();
                    continue;
                }
                if (status != 200 && status != 206) {
                    conn.disconnect();
                    return rejected(status >= 400 && status <= 599 ? status : 502);
                }
                for (String key : new String[]{"Content-Length", "Content-Range", "ETag"}) {
                    String value = conn.getHeaderField(key);
                    if (value != null) headers.put(key, value);
                }
                final HttpURLConnection active = conn;
                InputStream stream = new FilterInputStream(active.getInputStream()) {
                    @Override public void close() throws IOException {
                        try { super.close(); } finally { active.disconnect(); }
                    }
                };
                return new WebResourceResponse("application/octet-stream", null, status,
                        status == 206 ? "Partial Content" : "OK", headers, stream);
            }
        } catch (Exception ex) {
            if (conn != null) conn.disconnect();
            if (testing) Log.w(TAG, "Model transport: " + ex.getClass().getSimpleName());
        }
        return rejected(502);
    }

    // Serves the interface from assets/www with the headers that turn on cross-origin isolation.
    private WebResourceResponse serve(String path) {
        if (path == null || path.equals("/") || path.isEmpty()) path = "/index.html";
        Map<String, String> h = new HashMap<>();
        h.put("Cross-Origin-Opener-Policy", "same-origin");
        h.put("Cross-Origin-Embedder-Policy", "require-corp");
        h.put("Cross-Origin-Resource-Policy", "same-origin");
        h.put("Cache-Control", "no-cache");
        h.put("X-Content-Type-Options", "nosniff");
        if (path.contains("..")) return new WebResourceResponse("text/plain", "utf-8", 404, "Not found", h, new ByteArrayInputStream(new byte[0]));
        try {
            InputStream in = getAssets().open("www" + path);
            return new WebResourceResponse(mime(path), path.endsWith(".wasm") ? null : "utf-8", 200, "OK", h, in);
        } catch (Exception e) {
            return new WebResourceResponse("text/plain", "utf-8", 404, "Not found", h, new ByteArrayInputStream(new byte[0]));
        }
    }

    private static String mime(String p) {
        if (p.endsWith(".html")) return "text/html";
        if (p.endsWith(".js") || p.endsWith(".mjs")) return "text/javascript";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".wasm")) return "application/wasm";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".json")) return "application/json";
        return "application/octet-stream";
    }

    // Draws edge to edge and keeps the interface clear of the status bar, navigation bar and keyboard.
    private void fitSystemBars() {
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((v, insets) -> {
                Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                Insets ime = insets.getInsets(WindowInsets.Type.ime());
                v.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, ime.bottom));
                return WindowInsets.CONSUMED;
            });
        } else {
            root.setFitsSystemWindows(true);
        }
    }

    private void js(String code) { runOnUiThread(() -> { if (web != null) web.evaluateJavascript(code, null); }); }

    private void openExternal(String url) {
        try {
            Uri u = Uri.parse(url);
            if (!"https".equals(u.getScheme())) return;
            startActivity(new Intent(Intent.ACTION_VIEW, u));
        } catch (Exception e) { Log.w(TAG, "No app can open " + url); }
    }

    // Text shared from another app ("Share > OLLM") becomes the start of a new message.
    private void readShare(Intent i) {
        if (i != null && Intent.ACTION_SEND.equals(i.getAction()) && "text/plain".equals(i.getType())) {
            String t = i.getStringExtra(Intent.EXTRA_TEXT);
            if (t != null && !t.isEmpty()) pendingShare = t.length() > 20000 ? t.substring(0, 20000) : t;
        }
    }

    private void deliverShare() {
        if (pendingShare == null || !pageReady) return;
        String t = JSONObject.quote(pendingShare);
        pendingShare = null;
        js("window.ollmShared ? window.ollmShared(" + t + ") : setTimeout(() => window.ollmShared && window.ollmShared(" + t + "), 800)");
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        readShare(intent);
        deliverShare();
    }

    @Override
    public void onConfigurationChanged(Configuration c) {
        super.onConfigurationChanged(c);
        boolean night = (c.uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        web.getSettings().setTextZoom(Math.round(c.fontScale * 100));
        js("window.ollmSystemDark && window.ollmSystemDark(" + night + ")");
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        // The interface closes sheets, the drawer or a sub-page first; only then the app goes back.
        web.evaluateJavascript("window.ollmBack ? window.ollmBack() : false", v -> { if (!"true".equals(v)) moveTaskToBack(true); });
    }

    @Override
    protected void onDestroy() {
        if (tts != null) tts.shutdown();
        if (web != null) { web.destroy(); web = null; }
        super.onDestroy();
    }

    /** Functions the interface can call (window.OLLMNative). Only simple values cross the bridge. */
    private class Bridge {
        @JavascriptInterface
        public String version() {
            try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (Exception e) { return "?"; }
        }

        @JavascriptInterface
        public String memory() {
            ActivityManager am = (ActivityManager) getSystemService(Context.ACTIVITY_SERVICE);
            ActivityManager.MemoryInfo mi = new ActivityManager.MemoryInfo();
            am.getMemoryInfo(mi);
            return "{\"total\":" + mi.totalMem + ",\"avail\":" + mi.availMem + ",\"low\":" + mi.lowMemory + "}";
        }

        @JavascriptInterface
        public boolean isNight() {
            return (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        }

        // Read aloud with the phone's own text-to-speech; long texts are split into pieces it accepts.
        @JavascriptInterface
        public void speak(String text, String lang) {
            if (!ttsReady || text == null) { js("dispatchEvent(new Event('ollm-tts-done'))"); return; }
            if (lang != null && !lang.isEmpty()) tts.setLanguage(Locale.forLanguageTag(lang));
            android.speech.tts.Voice voice = tts.getVoice();
            if (voice == null || voice.isNetworkConnectionRequired()) {
                js("dispatchEvent(new Event('ollm-no-voice'))");
                return;
            }
            int max = Math.max(200, TextToSpeech.getMaxSpeechInputLength() - 100);
            tts.stop();
            int n = 0;
            String rest = text;
            while (!rest.isEmpty()) {
                int cut = Math.min(rest.length(), max);
                if (cut < rest.length()) { int dot = rest.lastIndexOf(". ", cut); if (dot > max / 2) cut = dot + 1; }
                String id = "ollm-" + (n++);
                lastUtterance = id;
                tts.speak(rest.substring(0, cut), TextToSpeech.QUEUE_ADD, null, id);
                rest = rest.substring(cut).trim();
            }
        }

        @JavascriptInterface
        public void stopSpeaking() { if (tts != null) tts.stop(); }

        @JavascriptInterface
        public void share(String text) {
            Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text);
            runOnUiThread(() -> startActivity(Intent.createChooser(send, null)));
        }

        @JavascriptInterface
        public void copy(String text) {
            ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
            runOnUiThread(() -> cm.setPrimaryClip(ClipData.newPlainText("OLLM", text)));
        }

        @JavascriptInterface
        public void keepAwake(boolean on) {
            runOnUiThread(() -> { if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); });
        }

        // Status and navigation bars follow the app's light or dark look.
        @JavascriptInterface
        public void setTheme(boolean dark, String color) {
            runOnUiThread(() -> {
                int c;
                try { c = Color.parseColor(color); } catch (Exception e) { c = dark ? 0xFF111214 : 0xFFFFFFFF; }
                getWindow().getDecorView().setBackgroundColor(c);
                root.setBackgroundColor(c);
                web.setBackgroundColor(c);
                if (Build.VERSION.SDK_INT >= 30) {
                    WindowInsetsController ic = getWindow().getInsetsController();
                    if (ic != null) {
                        int mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                        ic.setSystemBarsAppearance(dark ? 0 : mask, mask);
                    }
                } else {
                    getWindow().setStatusBarColor(c);
                    getWindow().setNavigationBarColor(c);
                    int f = getWindow().getDecorView().getSystemUiVisibility();
                    int light = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                    getWindow().getDecorView().setSystemUiVisibility(dark ? f & ~light : f | light);
                }
            });
        }

        @JavascriptInterface
        public void openUrl(String url) { runOnUiThread(() -> openExternal(url)); }

        @JavascriptInterface
        public void vibrate(int ms) {
            Vibrator v = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
            if (v != null && v.hasVibrator()) v.vibrate(VibrationEffect.createOneShot(Math.max(1, Math.min(ms, 200)), VibrationEffect.DEFAULT_AMPLITUDE));
        }
    }
}
