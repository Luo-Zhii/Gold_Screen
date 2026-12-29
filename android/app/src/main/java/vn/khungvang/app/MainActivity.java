package vn.khungvang.app;

import android.Manifest;
import android.app.Activity;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.provider.MediaStore;
import android.speech.tts.TextToSpeech;
import android.util.Base64;
import android.util.Log;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Vỏ Android cho app web Khung Vàng.
 * - Phục vụ app từ assets/www qua https://appassets.androidplatform.net/ (nguồn an toàn ⇒ getUserMedia,
 *   WebGL, WASM, Worker chạy như trên Chrome) — không cần mạng.
 * - Cầu nối JS "KVNative": lưu ảnh/video vào Thư viện (MediaStore), chia sẻ bằng menu Android,
 *   đọc to bằng TextToSpeech, rung.
 * - Nút âm lượng = nút chụp khi đang ở màn camera.
 */
public class MainActivity extends androidx.activity.ComponentActivity implements android.hardware.SensorEventListener {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String START_URL = "https://" + HOST + "/index.html";
    private static final int REQ_MEDIA = 11, REQ_GEO = 12, REQ_FILE = 13, REQ_CAM = 14;
    private NativeCam ncam;
    private Updater upd;
    private File webRootDir; // gói giao diện đã cập nhật (null = bản trong APK), cố định cho cả phiên
    private Runnable camOk, camFail;

    private WebView web;
    private PermissionRequest pendingMedia;
    private GeolocationPermissions.Callback pendingGeoCb;
    private String pendingGeoOrigin;
    private ValueCallback<Uri[]> fileCb;
    private TextToSpeech tts;
    private boolean ttsReady;
    private final Map<String, Pending> files = new HashMap<>();
    private int fileSeq = 0;

    // Cảm biến: Android WebView không phát devicemotion cho trang (đo trên Galaxy A14: 0 sự kiện/2 s)
    // ⇒ đọc gia tốc + con quay ở đây rồi đẩy vào JS ~20 lần/giây (window.__kvMotion).
    private android.hardware.SensorManager sm;
    private final float[] acc = new float[3], gyr = new float[3];
    private boolean hasAcc;
    private final android.os.Handler motionH = new android.os.Handler(android.os.Looper.getMainLooper());
    private final Runnable motionTick = new Runnable() {
        @Override public void run() {
            if (hasAcc && web != null) {
                final double k = 180.0 / Math.PI; // rad/s → độ/s như rotationRate của W3C
                web.evaluateJavascript(String.format(Locale.US, "window.__kvMotion&&window.__kvMotion(%.3f,%.3f,%.3f,%.2f,%.2f,%.2f)",
                        acc[0], acc[1], acc[2], gyr[2] * k, gyr[0] * k, gyr[1] * k), null);
            }
            motionH.postDelayed(this, 50);
        }
    };

    @Override public void onSensorChanged(android.hardware.SensorEvent e) {
        if (e.sensor.getType() == android.hardware.Sensor.TYPE_ACCELEROMETER) { System.arraycopy(e.values, 0, acc, 0, 3); hasAcc = true; }
        else if (e.sensor.getType() == android.hardware.Sensor.TYPE_GYROSCOPE) System.arraycopy(e.values, 0, gyr, 0, 3);
    }
    @Override public void onAccuracyChanged(android.hardware.Sensor s, int a) { }

    private void startSensors() {
        if (sm == null) sm = (android.hardware.SensorManager) getSystemService(SENSOR_SERVICE);
        if (sm == null) return;
        android.hardware.Sensor a = sm.getDefaultSensor(android.hardware.Sensor.TYPE_ACCELEROMETER);
        android.hardware.Sensor g = sm.getDefaultSensor(android.hardware.Sensor.TYPE_GYROSCOPE);
        if (a != null) sm.registerListener(this, a, android.hardware.SensorManager.SENSOR_DELAY_GAME);
        if (g != null) sm.registerListener(this, g, android.hardware.SensorManager.SENSOR_DELAY_GAME);
        motionH.removeCallbacks(motionTick);
        motionH.postDelayed(motionTick, 50);
    }
    private void stopSensors() {
        motionH.removeCallbacks(motionTick);
        if (sm != null) sm.unregisterListener(this);
    }

    private static class Pending {
        File tmp; OutputStream out; String name, mime;
    }

    private static final Map<String, String> MIME = new HashMap<>();
    static {
        MIME.put("html", "text/html"); MIME.put("js", "text/javascript"); MIME.put("mjs", "text/javascript");
        MIME.put("css", "text/css"); MIME.put("json", "application/json"); MIME.put("webmanifest", "application/manifest+json");
        MIME.put("wasm", "application/wasm"); MIME.put("png", "image/png"); MIME.put("jpg", "image/jpeg");
        MIME.put("jpeg", "image/jpeg"); MIME.put("webp", "image/webp"); MIME.put("svg", "image/svg+xml");
        MIME.put("ico", "image/x-icon"); MIME.put("txt", "text/plain"); MIME.put("md", "text/markdown");
        MIME.put("woff2", "font/woff2"); MIME.put("mp3", "audio/mpeg"); MIME.put("wav", "audio/wav");
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        upd = new Updater(this);
        webRootDir = upd.webRoot();
        upd.cleanup(webRootDir);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        // Vẽ tràn viền: app web tự chừa safe-area bằng env(safe-area-inset-*)
        getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        if (Build.VERSION.SDK_INT >= 29) getWindow().setNavigationBarContrastEnforced(false);

        android.widget.FrameLayout root = new android.widget.FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        androidx.camera.view.PreviewView pv = new androidx.camera.view.PreviewView(this);
        pv.setVisibility(View.GONE);
        root.addView(pv, new android.widget.FrameLayout.LayoutParams(1, 1));
        web = new WebView(this);
        web.setBackgroundColor(Color.TRANSPARENT); // khung ngắm gốc nằm dưới, trang vẽ lưới/nút đè lên
        root.addView(web, new android.widget.FrameLayout.LayoutParams(-1, -1));
        setContentView(root);
        ncam = new NativeCam(this, web, pv);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setGeolocationEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        s.setCacheMode(WebSettings.LOAD_NO_CACHE); // tài nguyên đã nằm trong APK
        s.setTextZoom(100);
        WebView.setWebContentsDebuggingEnabled(true); // để soi lỗi qua chrome://inspect khi cắm cáp

        web.addJavascriptInterface(new Bridge(), "KVNative");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (!HOST.equals(u.getHost())) return null;
                return serveAsset(u.getPath());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (HOST.equals(u.getHost())) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) { }
                return true;
            }
        });
        web.setWebChromeClient(new Chrome());

        tts = new TextToSpeech(this, status -> {
            ttsReady = status == TextToSpeech.SUCCESS;
            if (ttsReady) tts.setLanguage(new Locale("vi", "VN"));
        });

        if (savedInstanceState != null) web.restoreState(savedInstanceState);
        else web.loadUrl(START_URL);
        web.postDelayed(() -> upd.checkSoon(false), 5000);
    }

    private WebResourceResponse serveAsset(String path) {
        if (path == null || path.equals("/") || path.isEmpty()) path = "/index.html";
        if (path.startsWith("/__kv/")) return serveCam(path);
        String rel = "www" + path;
        String ext = rel.substring(rel.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
        String mime = MIME.containsKey(ext) ? MIME.get(ext) : "application/octet-stream";
        Map<String, String> headers = new HashMap<>();
        headers.put("Access-Control-Allow-Origin", "*");
        headers.put("Cache-Control", "no-cache");
        try {
            InputStream in = null;
            if (webRootDir != null) { // gói giao diện mới; tệp nào không có (vendor/, icons/) lấy trong APK
                File f = new File(webRootDir, path.substring(1));
                if (f.isFile() && f.getCanonicalPath().startsWith(webRootDir.getCanonicalPath() + File.separator)) in = new java.io.FileInputStream(f);
            }
            if (in == null) in = getAssets().open(rel);
            String enc = mime.startsWith("text/") || mime.endsWith("json") || mime.endsWith("javascript") ? "utf-8" : null;
            return new WebResourceResponse(mime, enc, 200, "OK", headers, in);
        } catch (IOException e) {
            return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", headers, null);
        }
    }

    /** Khung phân tích mới nhất / ảnh, video đã chụp của camera gốc. */
    private WebResourceResponse serveCam(String path) {
        Map<String, String> h = new HashMap<>();
        h.put("Access-Control-Allow-Origin", "*");
        h.put("Cache-Control", "no-store");
        if (path.startsWith("/__kv/frame")) {
            byte[] b = ncam.frame();
            if (b == null) return new WebResourceResponse("text/plain", "utf-8", 204, "No Content", h, new java.io.ByteArrayInputStream(new byte[0]));
            h.put("X-Seq", String.valueOf(ncam.frameSeq()));
            return new WebResourceResponse("image/jpeg", null, 200, "OK", h, new java.io.ByteArrayInputStream(b));
        }
        if (path.startsWith("/__kv/file/")) {
            String name = path.substring("/__kv/file/".length()).replaceAll("[^A-Za-z0-9_.-]", "");
            File f = new File(ncam.dir(), name);
            try {
                String mime = name.endsWith(".mp4") ? "video/mp4" : "image/jpeg";
                return new WebResourceResponse(mime, null, 200, "OK", h, new java.io.FileInputStream(f));
            } catch (IOException e) {
                return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", h, new java.io.ByteArrayInputStream(new byte[0]));
            }
        }
        return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", h, new java.io.ByteArrayInputStream(new byte[0]));
    }

    void requestCameraThen(Runnable ok, Runnable fail) {
        camOk = ok; camFail = fail;
        requestPermissions(new String[]{Manifest.permission.CAMERA, Manifest.permission.RECORD_AUDIO}, REQ_CAM);
    }

    // ---------------- quyền camera/mic/vị trí, chọn tệp ----------------
    private class Chrome extends WebChromeClient {
        // Bỏ ảnh mặc định xám của thẻ <video> trong WebView (hiện thành hình tròn người ở góc)
        @Override
        public android.graphics.Bitmap getDefaultVideoPoster() {
            return android.graphics.Bitmap.createBitmap(1, 1, android.graphics.Bitmap.Config.ARGB_8888);
        }

        @Override
        public void onPermissionRequest(PermissionRequest request) {
            runOnUiThread(() -> {
                List<String> need = new ArrayList<>();
                for (String r : request.getResources()) {
                    if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r) && !has(Manifest.permission.CAMERA)) need.add(Manifest.permission.CAMERA);
                    if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r) && !has(Manifest.permission.RECORD_AUDIO)) need.add(Manifest.permission.RECORD_AUDIO);
                }
                if (need.isEmpty()) { grantMedia(request); return; }
                pendingMedia = request;
                requestPermissions(need.toArray(new String[0]), REQ_MEDIA);
            });
        }

        @Override
        public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
            if (has(Manifest.permission.ACCESS_COARSE_LOCATION)) { callback.invoke(origin, true, false); return; }
            pendingGeoOrigin = origin; pendingGeoCb = callback;
            requestPermissions(new String[]{Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION}, REQ_GEO);
        }

        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> cb, FileChooserParams params) {
            if (fileCb != null) fileCb.onReceiveValue(null);
            fileCb = cb;
            Intent i = new Intent(Intent.ACTION_GET_CONTENT);
            i.addCategory(Intent.CATEGORY_OPENABLE);
            String[] types = params.getAcceptTypes();
            String joined = types == null ? "" : String.join(",", types).trim();
            boolean img = joined.contains("image"), vid = joined.contains("video");
            if (img && !vid) i.setType("image/*");
            else if (vid && !img) i.setType("video/*");
            else { i.setType("*/*"); i.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"image/*", "video/*"}); }
            if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
            try { startActivityForResult(Intent.createChooser(i, null), REQ_FILE); }
            catch (Exception e) { fileCb.onReceiveValue(null); fileCb = null; return false; }
            return true;
        }
    }

    private boolean has(String p) { return checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED; }

    private void grantMedia(PermissionRequest req) {
        List<String> ok = new ArrayList<>();
        for (String r : req.getResources()) {
            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r) && has(Manifest.permission.CAMERA)) ok.add(r);
            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r) && has(Manifest.permission.RECORD_AUDIO)) ok.add(r);
        }
        if (ok.isEmpty()) req.deny(); else req.grant(ok.toArray(new String[0]));
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] res) {
        super.onRequestPermissionsResult(code, perms, res);
        if (code == REQ_CAM) {
            Runnable r = has(Manifest.permission.CAMERA) ? camOk : camFail;
            camOk = camFail = null;
            if (r != null) r.run();
        }
        if (code == REQ_MEDIA && pendingMedia != null) { grantMedia(pendingMedia); pendingMedia = null; }
        if (code == REQ_GEO && pendingGeoCb != null) {
            pendingGeoCb.invoke(pendingGeoOrigin, has(Manifest.permission.ACCESS_COARSE_LOCATION), false);
            pendingGeoCb = null;
        }
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code != REQ_FILE || fileCb == null) return;
        Uri[] out = null;
        if (result == RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                int n = data.getClipData().getItemCount();
                out = new Uri[n];
                for (int k = 0; k < n; k++) out[k] = data.getClipData().getItemAt(k).getUri();
            } else if (data.getData() != null) out = new Uri[]{data.getData()};
        }
        fileCb.onReceiveValue(out);
        fileCb = null;
    }

    // ---------------- nút âm lượng = chụp, nút back ----------------
    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if ((keyCode == KeyEvent.KEYCODE_VOLUME_UP || keyCode == KeyEvent.KEYCODE_VOLUME_DOWN) && event.getRepeatCount() == 0) {
            final int kc = keyCode;
            web.evaluateJavascript(
                    "(function(){var b=document.getElementById('btn-shutter');var c=document.getElementById('scr-camera');" +
                    "var sh=document.getElementById('sheet');" +
                    "if(b&&c&&c.classList.contains('is-active')&&(!sh||sh.hidden)){b.click();return 1}return 0})()",
                    v -> {
                        if (!"1".equals(v)) { // không ở màn camera ⇒ chỉnh âm lượng như thường
                            AudioManager am = (AudioManager) getSystemService(AUDIO_SERVICE);
                            am.adjustStreamVolume(AudioManager.STREAM_MUSIC,
                                    kc == KeyEvent.KEYCODE_VOLUME_UP ? AudioManager.ADJUST_RAISE : AudioManager.ADJUST_LOWER,
                                    AudioManager.FLAG_SHOW_UI);
                        }
                    });
            return true;
        }
        if (keyCode == KeyEvent.KEYCODE_VOLUME_UP || keyCode == KeyEvent.KEYCODE_VOLUME_DOWN) return true;
        return super.onKeyDown(keyCode, event);
    }

    @Override
    public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override protected void onPause() { super.onPause(); stopSensors(); if (web != null) web.onPause(); }
    @Override protected void onResume() { super.onResume(); if (web != null) web.onResume(); startSensors(); if (upd != null) upd.onResume(); }
    @Override protected void onSaveInstanceState(Bundle out) { super.onSaveInstanceState(out); web.saveState(out); }

    @Override
    protected void onDestroy() {
        if (tts != null) tts.shutdown();
        if (ncam != null) { ncam.stop(); ncam.shutdown(); }
        for (Pending p : files.values()) { try { p.out.close(); } catch (IOException ignored) { } p.tmp.delete(); }
        if (web != null) web.destroy();
        super.onDestroy();
    }

    // ---------------- cầu nối JS ----------------
    private class Bridge {
        @JavascriptInterface public String version() { return "2"; }

        // ---- camera gốc (CameraX) ----
        @JavascriptInterface public String appVersion() { return BuildConfig.VERSION_NAME + (webRootDir != null ? " · giao diện " + upd.webVersion() : ""); }
        @JavascriptInterface public boolean canUpdate() { return Updater.enabled(); }
        @JavascriptInterface public void checkUpdate() { runOnUiThread(() -> upd.checkSoon(true)); }
        @JavascriptInterface public String segment(String jpegB64) { return Seg.segment(jpegB64); }
        @JavascriptInterface public boolean camAvailable() { return true; }
        @JavascriptInterface public void camStart(String facing, String purpose) { ncam.start(facing, purpose); }
        @JavascriptInterface public void camStop() { ncam.stop(); }
        @JavascriptInterface public void camLayout(float x, float y, float w, float h, float dpr) { ncam.layout(x, y, w, h, dpr); }
        @JavascriptInterface public void camCapture(String id) { ncam.capture(safeName(id)); }
        @JavascriptInterface public void camCaptureTo(String id, String gallery) { ncam.capture(safeName(id), gallery == null || gallery.isEmpty() ? null : safeName(gallery)); }
        @JavascriptInterface public void camRecStart(String id, boolean audio) { ncam.recordStart(safeName(id), audio); }
        @JavascriptInterface public void camRecStop() { ncam.recordStop(); }
        @JavascriptInterface public void camFocus(float x, float y) { ncam.focus(x, y); }
        @JavascriptInterface public void camTorch(boolean on) { ncam.torch(on); }
        @JavascriptInterface public void camZoom(float r) { ncam.zoom(r); }
        @JavascriptInterface public void camExposure(int idx) { ncam.exposure(idx); }
        @JavascriptInterface public void camRelease(String name) { new File(ncam.dir(), safeName(name)).delete(); }

        @JavascriptInterface
        public boolean speak(String text, String lang) {
            if (!ttsReady || text == null) return false;
            Locale loc = "en".equals(lang) ? Locale.US : new Locale("vi", "VN");
            int r = tts.isLanguageAvailable(loc);
            if (r < TextToSpeech.LANG_AVAILABLE) return false;
            tts.setLanguage(loc);
            tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "kv");
            return true;
        }

        @JavascriptInterface
        public boolean canSpeak(String lang) {
            if (!ttsReady) return false;
            Locale loc = "en".equals(lang) ? Locale.US : new Locale("vi", "VN");
            return tts.isLanguageAvailable(loc) >= TextToSpeech.LANG_AVAILABLE;
        }

        @JavascriptInterface
        public void vibrate(int ms) {
            Vibrator v = (Vibrator) getSystemService(VIBRATOR_SERVICE);
            if (v == null || !v.hasVibrator()) return;
            v.vibrate(VibrationEffect.createOneShot(Math.max(1, Math.min(ms, 1000)), VibrationEffect.DEFAULT_AMPLITUDE));
        }

        /** Mở một tệp tạm để JS ghi dần base64 (ảnh/video lớn không đi qua cầu một lần). */
        @JavascriptInterface
        public String begin(String name, String mime) {
            try {
                Pending p = new Pending();
                p.name = safeName(name); p.mime = mime == null ? "application/octet-stream" : mime;
                p.tmp = File.createTempFile("kvpart", ".part", getCacheDir());
                p.out = new FileOutputStream(p.tmp);
                String id = String.valueOf(++fileSeq);
                files.put(id, p);
                return id;
            } catch (Exception e) { Log.w("KV", "begin", e); return ""; }
        }

        @JavascriptInterface
        public boolean append(String id, String b64) {
            Pending p = files.get(id);
            if (p == null) return false;
            try { p.out.write(Base64.decode(b64, Base64.DEFAULT)); return true; }
            catch (Exception e) { return false; }
        }

        /** action: "save" (lưu vào Thư viện) hoặc "share" (lưu rồi mở menu chia sẻ). Trả "ok"/"error". */
        @JavascriptInterface
        public String finish(String id, String action, String title) {
            Pending p = files.remove(id);
            if (p == null) return "error";
            try {
                p.out.close();
                Uri uri = saveToGallery(p.tmp, p.name, p.mime);
                if (uri == null) return "error";
                if ("share".equals(action)) {
                    Intent send = new Intent(Intent.ACTION_SEND);
                    send.setType(p.mime);
                    send.putExtra(Intent.EXTRA_STREAM, uri);
                    send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    Intent chooser = Intent.createChooser(send, title);
                    chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    runOnUiThread(() -> { try { startActivity(chooser); } catch (Exception ignored) { } });
                }
                return "ok";
            } catch (Exception e) {
                return "error";
            } finally {
                p.tmp.delete();
            }
        }
    }

    private static String safeName(String n) {
        if (n == null || n.isEmpty()) n = "khungvang_" + System.currentTimeMillis();
        return n.replaceAll("[\\\\/:*?\"<>|]", "_");
    }

    Uri saveToGallery(File src, String name, String mime) throws IOException {
        boolean video = mime.startsWith("video/");
        ContentResolver cr = getContentResolver();
        ContentValues v = new ContentValues();
        v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
        v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
        Uri coll;
        if (Build.VERSION.SDK_INT >= 29) {
            v.put(MediaStore.MediaColumns.RELATIVE_PATH, (video ? Environment.DIRECTORY_MOVIES : Environment.DIRECTORY_PICTURES) + "/Khung Vang");
            v.put(MediaStore.MediaColumns.IS_PENDING, 1);
            coll = video ? MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
                         : MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
        } else {
            coll = video ? MediaStore.Video.Media.EXTERNAL_CONTENT_URI : MediaStore.Images.Media.EXTERNAL_CONTENT_URI;
        }
        Uri uri = cr.insert(coll, v);
        if (uri == null) return null;
        try (OutputStream os = cr.openOutputStream(uri); InputStream is = new java.io.FileInputStream(src)) {
            if (os == null) throw new IOException("no stream");
            byte[] buf = new byte[1 << 16];
            int n;
            while ((n = is.read(buf)) > 0) os.write(buf, 0, n);
        } catch (IOException e) {
            cr.delete(uri, null, null);
            throw e;
        }
        if (Build.VERSION.SDK_INT >= 29) {
            ContentValues done = new ContentValues();
            done.put(MediaStore.MediaColumns.IS_PENDING, 0);
            cr.update(uri, done, null, null);
        }
        return uri;
    }
}
