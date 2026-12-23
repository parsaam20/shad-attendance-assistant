package ir.classplan.shadassistant;

import android.app.Activity;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Base64;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONObject;
import org.json.JSONTokener;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;

public final class MainActivity extends Activity {
    private static final String UI_HOST = "classes.assistant.invalid";
    private static final String UI_PAGE = "https://" + UI_HOST + "/index.html";
    private static final String SHAD_HOST = "web.shad.ir";
    private static final String SHAD_PAGE = "https://" + SHAD_HOST + "/";
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService jobs = Executors.newFixedThreadPool(4);
    private final AtomicLong requestId = new AtomicLong();
    private WebView ui;
    private WebView shad;
    private TextView status;
    private AiClient ai;
    private String scripts;
    private boolean showingShad;
    private volatile boolean closed;

    private final Runnable heartbeat = new Runnable() {
        @Override public void run() {
            if (closed || ui == null) return;
            ui.evaluateJavascript("window.App && window.App.tick()", null);
            main.postDelayed(this, 12000);
        }
    };

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        getWindow().setStatusBarColor(Color.rgb(21, 59, 51));
        getWindow().setNavigationBarColor(Color.rgb(21, 59, 51));
        ai = new AiClient(this);
        try {
            scripts = assetText("core.js") + "\n" + assetText("shad.js");
        } catch (IOException brokenPackage) {
            TextView failure = new TextView(this);
            failure.setText("فایل‌های برنامه به‌درستی نصب نشده‌اند.");
            setContentView(failure);
            return;
        }

        LinearLayout frame = new LinearLayout(this);
        frame.setOrientation(LinearLayout.VERTICAL);
        LinearLayout header = new LinearLayout(this);
        header.setOrientation(LinearLayout.HORIZONTAL);
        header.setLayoutDirection(View.LAYOUT_DIRECTION_RTL);
        header.setBackgroundColor(Color.rgb(216, 233, 226));
        addButton(header, "برنامه", () -> showShad(false));
        addButton(header, "شاد", () -> showShad(true));
        addButton(header, "ثبت گفتگو", () -> { showShad(true); callUi("captureChat()"); });
        addButton(header, "ثبت دبیر", () -> { showShad(true); callUi("captureTeacher()"); });

        FrameLayout content = new FrameLayout(this);
        shad = new WebView(this);
        ui = new WebView(this);
        setupShad();
        setupLocal();
        content.addView(shad, new FrameLayout.LayoutParams(-1, -1));
        content.addView(ui, new FrameLayout.LayoutParams(-1, -1));
        status = new TextView(this);
        status.setTextSize(13);
        status.setGravity(Gravity.END);
        status.setPadding(dp(12), dp(6), dp(12), dp(6));
        status.setBackgroundColor(Color.rgb(229, 243, 237));
        status.setTextColor(Color.rgb(27, 48, 48));
        status.setVisibility(View.GONE);
        frame.addView(header, new LinearLayout.LayoutParams(-1, dp(50)));
        frame.addView(content, new LinearLayout.LayoutParams(-1, 0, 1));
        frame.addView(status, new LinearLayout.LayoutParams(-1, -2));
        setContentView(frame);
        shad.loadUrl(SHAD_PAGE);
        ui.loadUrl(UI_PAGE);
        showShad(false);
        main.postDelayed(heartbeat, 12000);
    }

    private int dp(int value) { return Math.round(value * getResources().getDisplayMetrics().density); }

    private void addButton(LinearLayout bar, String text, Runnable click) {
        Button button = new Button(this, null, android.R.attr.borderlessButtonStyle);
        button.setText(text);
        button.setTextColor(Color.rgb(18, 83, 66));
        button.setTextSize(13);
        button.setAllCaps(false);
        button.setPadding(dp(2), 0, dp(2), 0);
        button.setOnClickListener(v -> click.run());
        bar.addView(button, new LinearLayout.LayoutParams(0, -1, 1));
    }

    private static boolean secureHost(Uri uri, String name) {
        return uri != null && "https".equals(uri.getScheme()) && name.equals(uri.getHost()) &&
            uri.getUserInfo() == null && (uri.getPort() == -1 || uri.getPort() == 443);
    }

    private static void configure(WebView view) {
        WebSettings settings = view.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        view.setWebChromeClient(new WebChromeClient());
    }

    private void setupShad() {
        configure(shad);
        shad.getSettings().setMediaPlaybackRequiresUserGesture(false);
        CookieManager.getInstance().setAcceptThirdPartyCookies(shad, false);
        // A desktop layout keeps the chat list and ordinary Shad controls available on a phone.
        shad.getSettings().setUseWideViewPort(true);
        shad.getSettings().setLoadWithOverviewMode(false);
        shad.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return request.isForMainFrame() && !secureHost(request.getUrl(), SHAD_HOST);
            }
        });
    }

    private void setupLocal() {
        configure(ui);
        ui.addJavascriptInterface(new LocalBridge(), "ShadHost");
        ui.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !UI_PAGE.equals(request.getUrl().toString());
            }

            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                if (!secureHost(u, UI_HOST)) return deny();
                String path = u.getPath();
                String mime;
                if ("/index.html".equals(path)) mime = "text/html";
                else if ("/style.css".equals(path)) mime = "text/css";
                else if ("/app.js".equals(path) || "/core.js".equals(path)) mime = "application/javascript";
                else return deny();
                try { return new WebResourceResponse(mime, "UTF-8", getAssets().open(path.substring(1))); }
                catch (IOException error) { return deny(); }
            }
        });
    }

    private static WebResourceResponse deny() {
        return new WebResourceResponse("text/plain", "UTF-8", 403, "Forbidden", null,
            new ByteArrayInputStream(new byte[0]));
    }

    private String assetText(String name) throws IOException {
        try (InputStream input = getAssets().open(name);
             ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192];
            int size;
            while ((size = input.read(buffer)) >= 0) output.write(buffer, 0, size);
            return new String(output.toByteArray(), StandardCharsets.UTF_8);
        }
    }

    private void showShad(boolean visible) {
        if (ui == null || shad == null) return;
        showingShad = visible;
        if (visible) shad.bringToFront();
        else { ui.bringToFront(); hint(""); }
    }

    private void hint(String text) {
        if (status == null) return;
        status.setText(text);
        status.setVisibility(text.isEmpty() ? View.GONE : View.VISIBLE);
    }

    private void callUi(String trustedCall) {
        if (!closed && ui != null && UI_PAGE.equals(ui.getUrl())) {
            ui.evaluateJavascript("window.App && window.App." + trustedCall, null);
        }
    }

    private final class LocalBridge {
        @JavascriptInterface public void request(String json) {
            if (closed || json == null || json.length() > 160000) return;
            main.post(() -> {
                if (!closed && UI_PAGE.equals(ui.getUrl())) jobs.execute(() -> dispatch(json));
            });
        }
    }

    private void dispatch(String json) {
        JSONObject response = new JSONObject();
        try {
            JSONObject request = new JSONObject(json);
            response.put("id", request.getInt("id"));
            Object value = handle(request.getString("op"), request.getJSONObject("args"));
            response.put("ok", true);
            response.put("value", value == null ? JSONObject.NULL : value);
        } catch (Exception error) {
            try {
                response.put("ok", false);
                response.put("error", AiClient.userError(error));
            } catch (Exception ignored) { return; }
        }
        main.post(() -> callUi("receive(" + response + ")"));
    }

    private Object handle(String op, JSONObject args) throws Exception {
        switch (op) {
            case "view": main.post(() -> showShad(args.optBoolean("visible"))); return true;
            case "hint": main.post(() -> hint(args.optString("text"))); return true;
            case "keepAwake":
                main.post(() -> {
                    int bit = WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON;
                    if (args.optBoolean("active")) getWindow().addFlags(bit);
                    else getWindow().clearFlags(bit);
                }); return true;
            case "saveKey": ai.save(args.getString("base"), args.getString("key")); return true;
            case "hasKey": return ai.has(args.getString("base"));
            case "forgetKey": ai.forget(); return true;
            case "saveReport": {
                java.io.File dir = getExternalFilesDir(null);
                if (dir == null) dir = getFilesDir();
                java.io.File f = new java.io.File(dir, "shad-dom-report.txt");
                try (java.io.FileWriter w = new java.io.FileWriter(f)) { w.write(args.optString("text")); }
                return f.getAbsolutePath();
            }
            case "nativeEnter": {
                main.post(() -> {
                    shad.requestFocus();
                    // Focus the composer inside the web page before dispatching Enter
                    shad.evaluateJavascript(
                        "var c=document.querySelector('.composer_rich_textarea,[contenteditable=true]');if(c)c.focus();",
                        null);
                    // Small delay to ensure focus settles, then native trusted Enter
                    main.postDelayed(() -> {
                        long now = SystemClock.uptimeMillis();
                        shad.dispatchKeyEvent(new KeyEvent(now, now, KeyEvent.ACTION_DOWN,
                            KeyEvent.KEYCODE_ENTER, 0));
                        shad.dispatchKeyEvent(new KeyEvent(now + 10, now + 60, KeyEvent.ACTION_UP,
                            KeyEvent.KEYCODE_ENTER, 0));
                    }, 150);
                });
                return true;
            }
            case "nativeType": {
                // Reliable Android path: put text on the clipboard, focus+clear the composer,
                // then dispatch a TRUSTED Ctrl+V (paste) followed by Enter. Telegram Web K syncs
                // its model on paste, so the send button activates and Enter submits.
                String text = args.optString("text", "");
                main.post(() -> {
                    android.content.ClipboardManager cm =
                        (android.content.ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
                    if (cm != null) cm.setPrimaryClip(android.content.ClipData.newPlainText("shad", text));
                    shad.requestFocus();
                    shad.evaluateJavascript(
                        "var c=document.querySelector('.composer_rich_textarea,[contenteditable=true]');if(c){c.focus();c.textContent='';}",
                        null);
                    main.postDelayed(() -> {
                        long now = SystemClock.uptimeMillis();
                        shad.dispatchKeyEvent(new KeyEvent(now, now, KeyEvent.ACTION_DOWN,
                            KeyEvent.KEYCODE_V, 0, KeyEvent.META_CTRL_ON));
                        shad.dispatchKeyEvent(new KeyEvent(now, now + 10, KeyEvent.ACTION_UP,
                            KeyEvent.KEYCODE_V, 0, KeyEvent.META_CTRL_ON));
                        main.postDelayed(() -> {
                            long t2 = SystemClock.uptimeMillis();
                            shad.dispatchKeyEvent(new KeyEvent(t2, t2, KeyEvent.ACTION_DOWN,
                                KeyEvent.KEYCODE_ENTER, 0));
                            shad.dispatchKeyEvent(new KeyEvent(t2, t2 + 10, KeyEvent.ACTION_UP,
                                KeyEvent.KEYCODE_ENTER, 0));
                        }, 500);
                    }, 300);
                });
                return true;
            }
            case "nativeTap": {
                int x = args.getInt("x");
                int y = args.getInt("y");
                main.post(() -> {
                    shad.requestFocus();
                    long now = SystemClock.uptimeMillis();
                    MotionEvent down = MotionEvent.obtain(now, now, MotionEvent.ACTION_DOWN, x, y, 1);
                    MotionEvent up = MotionEvent.obtain(now, now + 80, MotionEvent.ACTION_UP, x, y, 1);
                    shad.dispatchTouchEvent(down);
                    shad.dispatchTouchEvent(up);
                    down.recycle();
                    up.recycle();
                });
                return true;
            }
            case "answer": return ai.answer(args);
            case "voiceQuestion":
                if (!ai.has(args.getString("base"))) throw new AiClient.Display("کلید API این سرویس را وارد کنید.");
                Object voice = readShad("audio", new JSONObject().put("group", args.getJSONObject("group"))
                    .put("id", args.getString("id")), true);
                return voice == null ? null : ai.transcribe(args, (AiClient.Voice) voice);
            case "shad":
                String command = args.getString("command");
                if ("audio".equals(command)) throw new AiClient.Display("مسیر دریافت صدا معتبر نیست.");
                return readShad(command, args.getJSONObject("args"), false);
            default: throw new AiClient.Display("درخواست برنامه شناخته نشد.");
        }
    }

    private Object evaluateShad(String script) throws Exception {
        CompletableFuture<Object> future = new CompletableFuture<>();
        main.post(() -> {
            String address = shad == null ? null : shad.getUrl();
            if (closed || address == null || !secureHost(Uri.parse(address), SHAD_HOST)) {
                future.completeExceptionally(new AiClient.Display("نمای شاد هنوز بارگذاری نشده است."));
                return;
            }
            shad.evaluateJavascript(script, json -> {
                try {
                    Object parsed = new JSONTokener(json == null ? "null" : json).nextValue();
                    future.complete(JSONObject.NULL.equals(parsed) ? null : parsed);
                } catch (Exception error) { future.completeExceptionally(error); }
            });
        });
        return future.get(8, TimeUnit.SECONDS);
    }

    private Object readShad(String command, JSONObject args, boolean audio) throws Exception {
        String token = JSONObject.quote(Long.toString(requestId.incrementAndGet()));
        String invoke = "window.__shadAssist.start(" + token + "," + JSONObject.quote(command) + "," + args + ")";
        String init = "(typeof window.__shadAssist === 'object') ? " + invoke +
            " : (() => {" + scripts + "\nreturn " + invoke + ";})()";
        if (!Boolean.TRUE.equals(evaluateShad(init))) throw new AiClient.Display("فرمان شاد آماده نیست.");
        try {
            long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos("captureTeacher".equals(command) ? 37 : audio ? 24 : 12);
            while (System.nanoTime() < deadline) {
                Object response = evaluateShad("window.__shadAssist?.take(" + token + ")");
                if (!(response instanceof JSONObject)) { Thread.sleep(140); continue; }
                JSONObject outcome = (JSONObject) response;
                if (!outcome.optBoolean("ok")) throw new AiClient.Display(outcome.optString("error"));
                Object data = outcome.opt("value");
                if (data == null || data == JSONObject.NULL) return null;
                if (!audio) return data;
                JSONObject meta = (JSONObject) data;
                int length = meta.getInt("length");
                if (length <= 0 || length > 7 * 1024 * 1024) return null;
                ByteArrayOutputStream out = new ByteArrayOutputStream(length);
                for (int position = 0; position < length; position += 24000) {
                    String piece = (String) evaluateShad("window.__shadAssist?.chunk(" + token + "," + position + ")");
                    if (piece == null) return null;
                    byte[] bytes = Base64.decode(piece, Base64.DEFAULT);
                    if (bytes.length != Math.min(24000, length - position)) return null;
                    out.write(bytes);
                }
                return new AiClient.Voice(out.toByteArray(), meta.getString("ext"));
            }
            throw new AiClient.Display("نمای شاد پاسخ نداد. اتصال و ورود به شاد را بررسی کنید.");
        } finally {
            try { evaluateShad("window.__shadAssist?.release(" + token + ")"); }
            catch (Exception ignored) { }
        }
    }

    @Override public void onBackPressed() {
        if (showingShad) {
            if (shad.canGoBack()) shad.goBack();
            else showShad(false);
        } else super.onBackPressed();
    }

    @Override protected void onDestroy() {
        closed = true;
        main.removeCallbacksAndMessages(null);
        jobs.shutdownNow();
        if (ui != null) ui.destroy();
        if (shad != null) shad.destroy();
        super.onDestroy();
    }
}
