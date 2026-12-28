// Chữ ký/watermark nhỏ (đặt một lần trong Cài đặt, mặc định tắt). Vẽ ở góc dưới phải, chữ trắng mờ có bóng.
import { settings } from '../store.js';

export function watermarkOn() { return !!(settings.watermark && String(settings.watermarkText || '').trim()); }

export function drawWatermark(g, W, H) {
  if (!watermarkOn()) return;
  const text = String(settings.watermarkText).trim().slice(0, 40);
  const size = Math.max(12, Math.round(Math.min(W, H) * 0.028));
  g.save();
  g.font = `600 ${size}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
  g.textAlign = 'right'; g.textBaseline = 'alphabetic';
  g.shadowColor = 'rgba(0,0,0,0.45)'; g.shadowBlur = size * 0.35; g.shadowOffsetY = size * 0.06;
  g.fillStyle = 'rgba(255,255,255,0.78)';
  g.fillText(text, W - size * 0.9, H - size * 0.9);
  g.restore();
}
