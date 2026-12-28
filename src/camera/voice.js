// Lệnh giọng nói rảnh tay: "chụp" / "cheese" / "quay" / "dừng" (Web Speech API — Chrome Android có, Safari iOS
// 14.5+ có webkitSpeechRecognition nhưng hay dừng sau vài giây ⇒ tự khởi động lại). Không hỗ trợ thì ẩn tuỳ chọn.
// Lưu ý quyền riêng tư: Chrome gửi âm thanh lên máy chủ nhận dạng của Google; ghi rõ trong README.
import { getLang } from '../i18n.js';

const SR = typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;
export const voiceSupported = () => !!SR;

const WORDS = [
  [/\b(chụp|chup|cheese|chíz|chiz|shoot|snap|capture)\b/i, 'shoot'],
  [/\b(quay|record|action)\b/i, 'record'],
  [/\b(dừng|dung|stop|cut)\b/i, 'stop'],
];

export class VoiceCommands {
  constructor(onCommand) { this.onCommand = onCommand; this.on = false; this.rec = null; this._last = 0; }

  start() {
    if (!SR || this.on) return;
    this.on = true;
    this._spawn();
  }

  stop() {
    this.on = false;
    if (this.rec) { try { this.rec.onend = null; this.rec.abort(); } catch (_) { /* */ } }
    this.rec = null;
  }

  _spawn() {
    if (!this.on) return;
    const r = new SR();
    r.lang = getLang() === 'en' ? 'en-US' : 'vi-VN';
    r.continuous = true;
    r.interimResults = true;
    r.maxAlternatives = 3;
    r.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        for (let k = 0; k < e.results[i].length; k++) {
          const txt = e.results[i][k].transcript || '';
          for (const [re, cmd] of WORDS) {
            if (re.test(txt) && performance.now() - this._last > 1500) { this._last = performance.now(); this.onCommand(cmd); return; }
          }
        }
      }
    };
    r.onerror = (e) => { if (e.error === 'not-allowed' || e.error === 'service-not-allowed') this.on = false; };
    r.onend = () => { if (this.on) setTimeout(() => this._spawn(), 300); };
    try { r.start(); this.rec = r; } catch (_) { /* đang chạy */ }
  }
}
