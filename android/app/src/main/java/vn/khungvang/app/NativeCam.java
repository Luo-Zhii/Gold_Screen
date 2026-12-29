package vn.khungvang.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.ExifInterface;
import android.graphics.Matrix;
import android.hardware.camera2.CaptureRequest;
import android.util.Range;
import android.util.Size;
import android.view.Surface;
import android.view.View;
import android.webkit.WebView;
import android.widget.FrameLayout;

import androidx.annotation.NonNull;
import androidx.camera.camera2.interop.Camera2Interop;
import androidx.camera.camera2.interop.ExperimentalCamera2Interop;
import androidx.camera.core.Camera;
import androidx.camera.core.CameraSelector;
import androidx.camera.core.FocusMeteringAction;
import androidx.camera.core.ImageAnalysis;
import androidx.camera.core.ImageCapture;
import androidx.camera.core.ImageCaptureException;
import androidx.camera.core.ImageProxy;
import androidx.camera.core.MeteringPoint;
import androidx.camera.core.Preview;
import androidx.camera.core.UseCaseGroup;
import androidx.camera.core.ZoomState;
import androidx.camera.core.resolutionselector.AspectRatioStrategy;
import androidx.camera.core.resolutionselector.ResolutionSelector;
import androidx.camera.core.resolutionselector.ResolutionStrategy;
import androidx.camera.lifecycle.ProcessCameraProvider;
import androidx.camera.video.FallbackStrategy;
import androidx.camera.video.FileOutputOptions;
import androidx.camera.video.Quality;
import androidx.camera.video.QualitySelector;
import androidx.camera.video.Recorder;
import androidx.camera.video.Recording;
import androidx.camera.video.VideoCapture;
import androidx.camera.video.VideoRecordEvent;
import androidx.camera.view.PreviewView;
import androidx.core.content.ContextCompat;

import com.google.common.util.concurrent.ListenableFuture;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicReference;

/**
 * Camera gốc của máy (CameraX) cho app Khung Vàng.
 * Khung ngắm: PreviewView nằm DƯỚI WebView trong suốt ⇒ mượt, nét, không trễ như camera thường.
 * JS nhận: khung phân tích nhỏ (JPEG ≤ 480 px, ~10 fps) qua https://appassets.androidplatform.net/__kv/frame,
 * ảnh chụp/video đủ độ phân giải qua /__kv/file/<id>. Sự kiện gửi về JS qua window.__kvCam({...}).
 */
@SuppressLint("UnsafeOptInUsageError")
public class NativeCam {
    private final MainActivity act;
    private final WebView web;
    final PreviewView preview;
    private ProcessCameraProvider provider;
    private Camera camera;
    private ImageCapture imageCapture;
    private VideoCapture<Recorder> videoCapture;
    private Recording recording;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final AtomicReference<byte[]> lastFrame = new AtomicReference<>();
    private volatile long frameSeq = 0, lastEncode = 0;
    private volatile int frameW = 0, frameH = 0;
    private boolean front = false;
    private int startTok = 0;
    private boolean micAsked = false;

    NativeCam(MainActivity act, WebView web, PreviewView preview) {
        this.act = act;
        this.web = web;
        this.preview = preview;
        preview.setImplementationMode(PreviewView.ImplementationMode.PERFORMANCE); // SurfaceView: ít trễ nhất
        preview.setScaleType(PreviewView.ScaleType.FILL_CENTER);
    }

    byte[] frame() { return lastFrame.get(); }
    long frameSeq() { return frameSeq; }
    File dir() { File d = new File(act.getCacheDir(), "kvcam"); d.mkdirs(); return d; }

    private void emit(JSONObject o) {
        final String js = "window.__kvCam&&window.__kvCam(" + o.toString() + ")";
        act.runOnUiThread(() -> web.evaluateJavascript(js, null));
    }
    private JSONObject ev(String type) { JSONObject o = new JSONObject(); try { o.put("type", type); } catch (Exception ignored) { } return o; }

    private int displayRotation() {
        try { return act.getDisplay() != null ? act.getDisplay().getRotation() : Surface.ROTATION_0; }
        catch (Exception e) { return Surface.ROTATION_0; }
    }

    /** facing: "user" | "environment"; purpose: "photo" | "video". */
    void start(String facing, String purpose) {
        final int tok = ++startTok;
        act.runOnUiThread(() -> {
            boolean noCam = act.checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED;
            boolean noMic = "video".equals(purpose) && !micAsked && act.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED;
            if (noCam || noMic) {
                micAsked = micAsked || noMic;
                act.requestCameraThen(() -> start(facing, purpose), () -> { JSONObject o = ev("error"); put(o, "error", "denied"); emit(o); });
                return;
            }
            ListenableFuture<ProcessCameraProvider> f = ProcessCameraProvider.getInstance(act);
            f.addListener(() -> {
                if (tok != startTok) return;
                try {
                    provider = f.get();
                    bind("user".equals(facing), "video".equals(purpose));
                } catch (Exception e) {
                    JSONObject o = ev("error"); put(o, "error", String.valueOf(e.getMessage())); emit(o);
                }
            }, ContextCompat.getMainExecutor(act));
        });
    }

    @ExperimentalCamera2Interop
    private void bind(boolean wantFront, boolean video) {
        provider.unbindAll();
        recording = null;
        front = wantFront;
        lastFrame.set(null);
        frameW = frameH = 0;
        int ratio = video ? androidx.camera.core.AspectRatio.RATIO_16_9 : androidx.camera.core.AspectRatio.RATIO_4_3;
        AspectRatioStrategy ars = new AspectRatioStrategy(ratio, AspectRatioStrategy.FALLBACK_RULE_AUTO);
        int rot = displayRotation();

        // Khung ngắm: giữ ≥ 24 fps cả khi thiếu sáng (camera tự động hay hạ xuống 10 fps ⇒ giật + nhoè)
        Preview.Builder pb = new Preview.Builder()
                .setResolutionSelector(new ResolutionSelector.Builder().setAspectRatioStrategy(ars).build())
                .setTargetRotation(rot);
        new Camera2Interop.Extender<>(pb).setCaptureRequestOption(CaptureRequest.CONTROL_AE_TARGET_FPS_RANGE, new Range<>(24, 30));
        Preview prev = pb.build();
        prev.setSurfaceProvider(preview.getSurfaceProvider());

        ImageAnalysis ana = new ImageAnalysis.Builder()
                .setResolutionSelector(new ResolutionSelector.Builder()
                        .setAspectRatioStrategy(ars)
                        .setResolutionStrategy(new ResolutionStrategy(new Size(640, 480), ResolutionStrategy.FALLBACK_RULE_CLOSEST_LOWER_THEN_HIGHER))
                        .build())
                .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                .setOutputImageFormat(ImageAnalysis.OUTPUT_IMAGE_FORMAT_RGBA_8888)
                .setTargetRotation(rot)
                .build();
        ana.setAnalyzer(worker, this::analyze);

        UseCaseGroup.Builder g = new UseCaseGroup.Builder().addUseCase(prev).addUseCase(ana);
        imageCapture = null; videoCapture = null;
        if (video) {
            Recorder rec = new Recorder.Builder()
                    .setQualitySelector(QualitySelector.from(Quality.FHD, FallbackStrategy.lowerQualityOrHigherThan(Quality.HD)))
                    .build();
            videoCapture = new VideoCapture.Builder<>(rec).setTargetRotation(rot).build();
            g.addUseCase(videoCapture);
        } else {
            ImageCapture.Builder ib = new ImageCapture.Builder()
                    .setCaptureMode(ImageCapture.CAPTURE_MODE_MINIMIZE_LATENCY) // bấm là chụp như camera thường (chất lượng cao nhất mất ~3 s)
                    .setResolutionSelector(new ResolutionSelector.Builder()
                            .setAspectRatioStrategy(ars)
                            // ~12-13 MP như camera Samsung mặc định (A14: sau 4080×3060, trước 4128×3096); 50 MP chậm gấp 4
                            .setResolutionStrategy(new ResolutionStrategy(new Size(4160, 3120), ResolutionStrategy.FALLBACK_RULE_CLOSEST_LOWER_THEN_HIGHER))
                            .build())
                    .setTargetRotation(rot);
            // ảnh chụp: khử nhiễu + làm nét bản chất lượng cao (cam trước A14 hạt nhiều hơn camera Samsung)
            new Camera2Interop.Extender<>(ib)
                    .setCaptureRequestOption(CaptureRequest.NOISE_REDUCTION_MODE, CaptureRequest.NOISE_REDUCTION_MODE_HIGH_QUALITY)
                    .setCaptureRequestOption(CaptureRequest.EDGE_MODE, CaptureRequest.EDGE_MODE_HIGH_QUALITY);
            imageCapture = ib.build();
            g.addUseCase(imageCapture);
        }
        // không đặt ViewPort: ảnh/video giữ đủ khung cảm biến, trang tự cắt theo tỉ lệ đã chọn (như bản web)
        CameraSelector sel = wantFront ? CameraSelector.DEFAULT_FRONT_CAMERA : CameraSelector.DEFAULT_BACK_CAMERA;
        try {
            camera = provider.bindToLifecycle(act, sel, g.build());
        } catch (Exception e) {
            // máy không cho đủ 3 luồng: bỏ ViewPort/khung phân tích để vẫn có khung ngắm + chụp
            provider.unbindAll();
            UseCaseGroup.Builder g2 = new UseCaseGroup.Builder().addUseCase(prev).addUseCase(ana);
            if (imageCapture != null) g2.addUseCase(imageCapture);
            if (videoCapture != null) g2.addUseCase(videoCapture);
            camera = provider.bindToLifecycle(act, sel, g2.build());
        }
        preview.setVisibility(View.VISIBLE);
        JSONObject o = ev("bound");
        put(o, "torch", camera.getCameraInfo().hasFlashUnit());
        ZoomState z = camera.getCameraInfo().getZoomState().getValue();
        if (z != null) { put(o, "zoomMin", z.getMinZoomRatio()); put(o, "zoomMax", z.getMaxZoomRatio()); put(o, "zoom", z.getZoomRatio()); }
        androidx.camera.core.ExposureState es = camera.getCameraInfo().getExposureState();
        if (es.isExposureCompensationSupported()) {
            put(o, "evMin", es.getExposureCompensationRange().getLower());
            put(o, "evMax", es.getExposureCompensationRange().getUpper());
            put(o, "evStep", es.getExposureCompensationStep().floatValue());
        }
        emit(o);
    }

    /** RGBA → xoay đứng → thu nhỏ ≤ 480 px → JPEG, tối đa ~12 lần/giây. */
    private void analyze(@NonNull ImageProxy img) {
        try {
            long now = System.currentTimeMillis();
            if (now - lastEncode < 80) return;
            lastEncode = now;
            int w = img.getWidth(), h = img.getHeight();
            ImageProxy.PlaneProxy p = img.getPlanes()[0];
            int rowStride = p.getRowStride(), pixStride = p.getPixelStride();
            Bitmap bmp = Bitmap.createBitmap(rowStride / pixStride, h, Bitmap.Config.ARGB_8888);
            p.getBuffer().rewind();
            bmp.copyPixelsFromBuffer(p.getBuffer());
            int deg = img.getImageInfo().getRotationDegrees();
            float s = 480f / Math.max(w, h);
            Matrix m = new Matrix();
            m.postScale(s, s);
            m.postRotate(deg);
            Bitmap out = Bitmap.createBitmap(bmp, 0, 0, w, h, m, true);
            bmp.recycle();
            ByteArrayOutputStream bos = new ByteArrayOutputStream(48 * 1024);
            out.compress(Bitmap.CompressFormat.JPEG, 75, bos);
            boolean first = frameW == 0;
            frameW = out.getWidth(); frameH = out.getHeight();
            out.recycle();
            lastFrame.set(bos.toByteArray());
            frameSeq++;
            if (first) {
                JSONObject o = ev("ready");
                put(o, "w", frameW); put(o, "h", frameH); put(o, "front", front);
                emit(o);
            }
        } catch (Exception ignored) {
        } finally {
            img.close();
        }
    }

    void stop() {
        startTok++;
        act.runOnUiThread(() -> {
            if (recording != null) { recording.stop(); recording = null; }
            if (provider != null) provider.unbindAll();
            camera = null; imageCapture = null; videoCapture = null;
            lastFrame.set(null);
            frameW = frameH = 0;
            preview.setVisibility(View.GONE);
        });
    }

    /** Đặt khung ngắm đúng ô stage của trang (toạ độ CSS px × dpr). */
    void layout(float x, float y, float w, float h, float dpr) {
        act.runOnUiThread(() -> {
            FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(Math.max(1, Math.round(w * dpr)), Math.max(1, Math.round(h * dpr)));
            lp.leftMargin = Math.round(x * dpr);
            lp.topMargin = Math.round(y * dpr);
            preview.setLayoutParams(lp);
        });
    }

    void capture(String id) { capture(id, null); }

    /** gallery ≠ null: chép ngay tệp JPEG vào Thư viện (Pictures/Khung Vang) ở luồng camera, khỏi vòng Java → JS → Java. */
    void capture(String id, String gallery) {
        act.runOnUiThread(() -> {
            if (imageCapture == null) { JSONObject o = ev("photo"); put(o, "id", id); put(o, "ok", false); emit(o); return; }
            imageCapture.setTargetRotation(displayRotation());
            File f = new File(dir(), id + ".jpg");
            ImageCapture.Metadata md = new ImageCapture.Metadata();
            md.setReversedHorizontal(front); // ảnh selfie giống khung ngắm (như camera thường)
            ImageCapture.OutputFileOptions opt = new ImageCapture.OutputFileOptions.Builder(f).setMetadata(md).build();
            final long t0 = android.os.SystemClock.uptimeMillis();
            imageCapture.takePicture(opt, worker, new ImageCapture.OnImageSavedCallback() {
                @Override public void onImageSaved(@NonNull ImageCapture.OutputFileResults r) {
                    long t1 = android.os.SystemClock.uptimeMillis();
                    JSONObject o = ev("photo"); put(o, "id", id); put(o, "ok", true);
                    if (gallery != null && !gallery.isEmpty()) {
                        // ảnh nhỏ cho ô ảnh góc dưới + kho trong app (giải mã thu nhỏ 1/8, trang khỏi giải mã 12 MP)
                        // chạy song song với chép vào Thư viện
                        final int[][] wh = new int[1][];
                        Thread th = new Thread(() -> { try { wh[0] = thumb(f, new File(dir(), id + "_t.jpg")); } catch (Exception ignored) { } }, "kv-thumb");
                        th.start();
                        boolean saved = false;
                        try { saved = act.saveToGallery(f, gallery, "image/jpeg") != null; } catch (Exception ignored) { }
                        put(o, "gallery", saved);
                        try { th.join(3000); } catch (InterruptedException ignored) { }
                        if (wh[0] != null) { put(o, "w", wh[0][0]); put(o, "h", wh[0][1]); put(o, "thumb", true); }
                    }
                    android.util.Log.i("KVcap", "jpeg " + (t1 - t0) + " ms, gallery+thumb " + (android.os.SystemClock.uptimeMillis() - t1) + " ms");
                    emit(o);
                }
                @Override public void onError(@NonNull ImageCaptureException e) {
                    JSONObject o = ev("photo"); put(o, "id", id); put(o, "ok", false); put(o, "error", String.valueOf(e.getMessage())); emit(o);
                }
            });
        });
    }

    /** Ghi ảnh nhỏ (cạnh dài ≤ 360, đã xoay theo EXIF) ra out; trả kích thước ảnh gốc sau khi xoay. */
    private static int[] thumb(File src, File out) throws Exception {
        BitmapFactory.Options b = new BitmapFactory.Options();
        b.inJustDecodeBounds = true;
        BitmapFactory.decodeFile(src.getPath(), b);
        int w = b.outWidth, h = b.outHeight;
        if (w <= 0 || h <= 0) throw new Exception("bad jpeg");
        int ss = 1;
        while (Math.max(w, h) / (ss * 2) >= 360) ss *= 2;
        BitmapFactory.Options o = new BitmapFactory.Options();
        o.inSampleSize = ss;
        Bitmap bm = BitmapFactory.decodeFile(src.getPath(), o);
        if (bm == null) throw new Exception("decode");
        int ori = new ExifInterface(src.getPath()).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL);
        float k = 360f / Math.max(bm.getWidth(), bm.getHeight());
        Matrix m = new Matrix();
        m.postScale(k, k);
        switch (ori) {
            case ExifInterface.ORIENTATION_FLIP_HORIZONTAL: m.postScale(-1, 1); break;
            case ExifInterface.ORIENTATION_ROTATE_180: m.postRotate(180); break;
            case ExifInterface.ORIENTATION_FLIP_VERTICAL: m.postScale(1, -1); break;
            case ExifInterface.ORIENTATION_TRANSPOSE: m.postRotate(90); m.postScale(-1, 1); break;
            case ExifInterface.ORIENTATION_ROTATE_90: m.postRotate(90); break;
            case ExifInterface.ORIENTATION_TRANSVERSE: m.postRotate(270); m.postScale(-1, 1); break;
            case ExifInterface.ORIENTATION_ROTATE_270: m.postRotate(270); break;
            default: break;
        }
        Bitmap t = Bitmap.createBitmap(bm, 0, 0, bm.getWidth(), bm.getHeight(), m, true);
        if (t != bm) bm.recycle();
        try (java.io.FileOutputStream os = new java.io.FileOutputStream(out)) { t.compress(Bitmap.CompressFormat.JPEG, 80, os); }
        t.recycle();
        boolean swap = ori >= ExifInterface.ORIENTATION_TRANSPOSE; // 5..8: xoay 90°/270°
        return swap ? new int[] { h, w } : new int[] { w, h };
    }

    @SuppressLint("MissingPermission")
    void recordStart(String id, boolean audio) {
        act.runOnUiThread(() -> {
            if (videoCapture == null) { JSONObject o = ev("video"); put(o, "id", id); put(o, "ok", false); emit(o); return; }
            File f = new File(dir(), id + ".mp4");
            androidx.camera.video.PendingRecording pr = videoCapture.getOutput().prepareRecording(act, new FileOutputOptions.Builder(f).build());
            if (audio && act.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) pr = pr.withAudioEnabled();
            recording = pr.start(ContextCompat.getMainExecutor(act), e -> {
                if (e instanceof VideoRecordEvent.Start) { emit(ev("recstart")); }
                else if (e instanceof VideoRecordEvent.Finalize) {
                    VideoRecordEvent.Finalize fin = (VideoRecordEvent.Finalize) e;
                    JSONObject o = ev("video"); put(o, "id", id);
                    put(o, "ok", !fin.hasError() || fin.getError() == VideoRecordEvent.Finalize.ERROR_SOURCE_INACTIVE);
                    if (fin.hasError()) put(o, "error", fin.getError());
                    emit(o);
                }
            });
        });
    }

    void recordStop() { act.runOnUiThread(() -> { if (recording != null) { recording.stop(); recording = null; } }); }

    /** x, y chuẩn hoá trong ô khung ngắm đang hiện (đã tính gương). */
    void focus(float x, float y) {
        act.runOnUiThread(() -> {
            if (camera == null || preview.getWidth() == 0) return;
            MeteringPoint pt = preview.getMeteringPointFactory().createPoint(x * preview.getWidth(), y * preview.getHeight());
            FocusMeteringAction a = new FocusMeteringAction.Builder(pt, FocusMeteringAction.FLAG_AF | FocusMeteringAction.FLAG_AE)
                    .setAutoCancelDuration(4, TimeUnit.SECONDS).build();
            camera.getCameraControl().startFocusAndMetering(a);
        });
    }

    void torch(boolean on) { act.runOnUiThread(() -> { if (camera != null) camera.getCameraControl().enableTorch(on); }); }
    void zoom(float r) { act.runOnUiThread(() -> { if (camera != null) camera.getCameraControl().setZoomRatio(r); }); }
    void exposure(int idx) { act.runOnUiThread(() -> { if (camera != null) camera.getCameraControl().setExposureCompensationIndex(idx); }); }

    void shutdown() { worker.shutdown(); }

    private static void put(JSONObject o, String k, Object v) { try { o.put(k, v); } catch (Exception ignored) { } }
}
