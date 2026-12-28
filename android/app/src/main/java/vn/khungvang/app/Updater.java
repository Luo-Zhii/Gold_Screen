package vn.khungvang.app;

import android.app.AlertDialog;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.util.Base64;
import android.util.Log;

import androidx.core.content.FileProvider;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.MessageDigest;
import java.security.Signature;
import java.security.spec.X509EncodedKeySpec;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * Tự cập nhật từ GitHub Releases (latest.json):
 *  - Giao diện (JS/CSS): tải gói zip đã ký, kiểm chữ ký, dùng từ lần mở app sau — không cần cài lại.
 *  - App (APK): hỏi "Cập nhật", tải về, kiểm SHA-256, mở trình cài của Android (Android bắt người dùng bấm Cài).
 * latest.json: { versionCode, versionName, notes, apk:{url,sha256}, web:{version,url,sig,minNative} }
 */
public class Updater {
    /** Tăng khi đổi cầu nối KVNative/NativeCam theo kiểu JS mới cần bản Android mới. */
    static final int NATIVE_API = 3;
    private static final String TAG = "KVUpdate";
    // khoá công khai ký gói giao diện (khoá bí mật: android/keystore/web-sign.pem, chỉ ở máy build)
    private static final String WEB_PUB = "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEmnH4Vaza4SCbp0R0n1AlRgE/xgdpdsyJppsaZfIPGNB8p+nQsKc0XrgSIThrw8KYc2WfFJ5bX9aR9/CDO4yw8A==";
    private static final long CHECK_EVERY = 3 * 3600_000L, ASK_AGAIN = 24 * 3600_000L;

    private final MainActivity act;
    private final SharedPreferences sp;
    private JSONObject pendingApk;   // chờ người dùng bật "Cài ứng dụng không rõ nguồn gốc"
    private boolean busy = false;

    Updater(MainActivity act) {
        this.act = act;
        this.sp = act.getSharedPreferences("kv_update", 0);
    }

    static boolean enabled() { return !BuildConfig.UPDATE_URL.isEmpty(); }

    /** Thư mục giao diện đã cập nhật cho phiên này (null = dùng bản trong APK). */
    File webRoot() {
        int v = sp.getInt("webVer", 0);
        if (v <= BuildConfig.VERSION_CODE) return null; // APK đã mới hơn gói giao diện
        File d = new File(act.getFilesDir(), "www-" + v);
        return new File(d, "index.html").exists() ? d : null;
    }

    int webVersion() { File r = webRoot(); return r == null ? BuildConfig.VERSION_CODE : sp.getInt("webVer", 0); }

    /** Xoá các gói giao diện cũ / tải dở, trừ bản đang dùng. */
    void cleanup(File keep) {
        File[] fs = act.getFilesDir().listFiles();
        if (fs == null) return;
        for (File f : fs) {
            if (f.getName().startsWith("www-") && (keep == null || !f.equals(keep))) deleteRec(f);
        }
        deleteRec(new File(act.getCacheDir(), "update"));
    }

    void checkSoon(boolean force) {
        if (!enabled() || busy) return;
        if (!force && System.currentTimeMillis() - sp.getLong("lastCheck", 0) < CHECK_EVERY) return;
        busy = true;
        new Thread(() -> {
            try { check(force); } catch (Exception e) { Log.w(TAG, "check: " + e); } finally { busy = false; }
        }, "kv-update").start();
    }

    private void check(boolean force) throws Exception {
        JSONObject m = new JSONObject(new String(fetch(BuildConfig.UPDATE_URL, 256 * 1024), StandardCharsets.UTF_8));
        sp.edit().putLong("lastCheck", System.currentTimeMillis()).apply();
        int code = m.optInt("versionCode", 0);
        JSONObject apk = m.optJSONObject("apk");
        if (code > BuildConfig.VERSION_CODE && apk != null) {
            boolean skipped = sp.getInt("skipVer", 0) == code && System.currentTimeMillis() - sp.getLong("skipAt", 0) < ASK_AGAIN;
            if (!skipped || force) act.runOnUiThread(() -> askApk(m));
            return; // bản APK mới đã gồm giao diện mới
        }
        JSONObject w = m.optJSONObject("web");
        if (w != null) applyWeb(w);
    }

    // ---------------- gói giao diện ----------------
    private void applyWeb(JSONObject w) throws Exception {
        int ver = w.getInt("version");
        if (ver <= BuildConfig.VERSION_CODE || ver <= sp.getInt("webVer", 0)) return;
        if (w.optInt("minNative", 0) > NATIVE_API) return; // cần bản app mới hơn
        byte[] zip = fetch(w.getString("url"), 64 * 1024 * 1024);
        Signature sig = Signature.getInstance("SHA256withECDSA");
        sig.initVerify(KeyFactory.getInstance("EC").generatePublic(new X509EncodedKeySpec(Base64.decode(WEB_PUB, Base64.DEFAULT))));
        sig.update(zip);
        if (!sig.verify(Base64.decode(w.getString("sig"), Base64.DEFAULT))) throw new SecurityException("chữ ký gói giao diện sai");
        File tmp = new File(act.getFilesDir(), "www-tmp");
        deleteRec(tmp);
        unzip(zip, tmp);
        if (!new File(tmp, "index.html").exists()) { deleteRec(tmp); throw new IOException("gói thiếu index.html"); }
        File dst = new File(act.getFilesDir(), "www-" + ver);
        deleteRec(dst);
        if (!tmp.renameTo(dst)) throw new IOException("không đổi tên được");
        sp.edit().putInt("webVer", ver).commit(); // dùng từ lần mở app sau (phiên này giữ nguyên bản đang chạy)
        Log.i(TAG, "giao diện mới " + ver + " sẵn sàng");
    }

    private static void unzip(byte[] zip, File dir) throws IOException {
        String root = dir.getCanonicalPath() + File.separator;
        try (ZipInputStream z = new ZipInputStream(new ByteArrayInputStream(zip))) {
            ZipEntry e;
            byte[] buf = new byte[64 * 1024];
            while ((e = z.getNextEntry()) != null) {
                File f = new File(dir, e.getName());
                if (!f.getCanonicalPath().startsWith(root)) throw new IOException("đường dẫn lạ trong gói: " + e.getName());
                if (e.isDirectory()) { f.mkdirs(); continue; }
                f.getParentFile().mkdirs();
                try (OutputStream o = new FileOutputStream(f)) {
                    int n;
                    while ((n = z.read(buf)) > 0) o.write(buf, 0, n);
                }
            }
        }
    }

    // ---------------- APK ----------------
    private void askApk(JSONObject m) {
        if (act.isFinishing()) return;
        String name = m.optString("versionName", String.valueOf(m.optInt("versionCode")));
        String notes = m.optString("notes", "");
        new AlertDialog.Builder(act)
                .setTitle("Có bản mới " + name)
                .setMessage(notes.isEmpty() ? null : notes)
                .setPositiveButton("Cập nhật", (d, w) -> installApk(m))
                .setNegativeButton("Để sau", (d, w) -> sp.edit().putInt("skipVer", m.optInt("versionCode")).putLong("skipAt", System.currentTimeMillis()).apply())
                .show();
    }

    private void installApk(JSONObject m) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !act.getPackageManager().canRequestPackageInstalls()) {
            pendingApk = m; // bật quyền xong quay lại app thì tải tiếp (onResume)
            act.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + act.getPackageName())));
            return;
        }
        final AlertDialog prog = new AlertDialog.Builder(act).setTitle("Đang tải bản mới").setMessage("0%").setCancelable(false).show();
        new Thread(() -> {
            try {
                JSONObject apk = m.getJSONObject("apk");
                File dir = new File(act.getCacheDir(), "update");
                dir.mkdirs();
                File f = new File(dir, "khung-vang.apk");
                String sha = download(apk.getString("url"), f, (p) -> act.runOnUiThread(() -> prog.setMessage(p + "%")));
                if (!sha.equalsIgnoreCase(apk.optString("sha256", sha))) throw new SecurityException("tệp tải về bị hỏng");
                act.runOnUiThread(() -> {
                    prog.dismiss();
                    Uri u = FileProvider.getUriForFile(act, act.getPackageName() + ".files", f);
                    Intent i = new Intent(Intent.ACTION_VIEW).setDataAndType(u, "application/vnd.android.package-archive")
                            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                    act.startActivity(i);
                });
            } catch (Exception e) {
                Log.w(TAG, "apk: " + e);
                act.runOnUiThread(() -> { prog.dismiss(); new AlertDialog.Builder(act).setMessage("Không tải được bản mới, thử lại sau.").setPositiveButton("OK", null).show(); });
            }
        }, "kv-apk").start();
    }

    void onResume() {
        if (pendingApk == null) return;
        JSONObject m = pendingApk;
        pendingApk = null;
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || act.getPackageManager().canRequestPackageInstalls()) installApk(m);
    }

    // ---------------- mạng ----------------
    private static HttpURLConnection open(String url) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(30000);
        c.setInstanceFollowRedirects(true); // github.com → objects.githubusercontent.com (đều https)
        c.setRequestProperty("User-Agent", "KhungVang-Android");
        c.setRequestProperty("Cache-Control", "no-cache");
        if (c.getResponseCode() / 100 != 2) throw new IOException("HTTP " + c.getResponseCode() + " " + url);
        return c;
    }

    private static byte[] fetch(String url, int max) throws IOException {
        HttpURLConnection c = open(url);
        try (InputStream in = c.getInputStream()) {
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) {
                bos.write(buf, 0, n);
                if (bos.size() > max) throw new IOException("tệp quá lớn");
            }
            return bos.toByteArray();
        } finally { c.disconnect(); }
    }

    interface Progress { void on(int pct); }

    /** Tải về tệp, trả SHA-256 (hex). */
    private static String download(String url, File f, Progress p) throws Exception {
        HttpURLConnection c = open(url);
        long total = c.getContentLengthLong(), got = 0;
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        int last = -1;
        try (InputStream in = c.getInputStream(); OutputStream o = new FileOutputStream(f)) {
            byte[] buf = new byte[128 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) {
                o.write(buf, 0, n);
                md.update(buf, 0, n);
                got += n;
                int pct = total > 0 ? (int) (got * 100 / total) : 0;
                if (pct != last) { last = pct; p.on(pct); }
            }
        } finally { c.disconnect(); }
        StringBuilder sb = new StringBuilder();
        for (byte b : md.digest()) sb.append(String.format("%02x", b));
        return sb.toString();
    }

    static void deleteRec(File f) {
        if (f == null || !f.exists()) return;
        File[] k = f.listFiles();
        if (k != null) for (File c : k) deleteRec(c);
        //noinspection ResultOfMethodCallIgnored
        f.delete();
    }

    @SuppressWarnings("unused")
    static InputStream openFile(File f) throws IOException { return new FileInputStream(f); }
}
