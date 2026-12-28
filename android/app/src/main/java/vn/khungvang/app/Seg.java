package vn.khungvang.app;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.util.Base64;

import com.google.android.gms.tasks.Tasks;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.segmentation.Segmentation;
import com.google.mlkit.vision.segmentation.SegmentationMask;
import com.google.mlkit.vision.segmentation.Segmenter;
import com.google.mlkit.vision.segmentation.selfie.SelfieSegmenterOptions;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.concurrent.TimeUnit;

/**
 * Tách người khỏi nền bằng ML Kit (chạy gốc, model trong APK) — thay cho MediaPipe trong WebView
 * ở máy mà GPU không có texture float (wasm sập ở bước hậu xử lý tách nền).
 */
final class Seg {
    private static Segmenter seg;

    private static synchronized Segmenter get() {
        if (seg == null) {
            seg = Segmentation.getClient(new SelfieSegmenterOptions.Builder()
                    .setDetectorMode(SelfieSegmenterOptions.SINGLE_IMAGE_MODE)
                    .build());
        }
        return seg;
    }

    /** JPEG base64 → "w,h,<base64 mỗi điểm 1 byte: 0 nền, 5 người>" ; "" nếu lỗi. Gọi từ luồng cầu nối JS (không phải luồng UI). */
    static String segment(String jpegB64) {
        try {
            byte[] jpg = Base64.decode(jpegB64, Base64.DEFAULT);
            Bitmap bmp = BitmapFactory.decodeByteArray(jpg, 0, jpg.length);
            if (bmp == null) return "";
            SegmentationMask m = Tasks.await(get().process(InputImage.fromBitmap(bmp, 0)), 8, TimeUnit.SECONDS);
            int w = m.getWidth(), h = m.getHeight();
            ByteBuffer buf = m.getBuffer();
            buf.rewind();
            buf.order(ByteOrder.nativeOrder());
            byte[] out = new byte[w * h];
            for (int i = 0; i < out.length; i++) out[i] = (byte) (buf.getFloat() > 0.5f ? 5 : 0);
            bmp.recycle();
            return w + "," + h + "," + Base64.encodeToString(out, Base64.NO_WRAP);
        } catch (Exception e) {
            return "";
        }
    }
}
