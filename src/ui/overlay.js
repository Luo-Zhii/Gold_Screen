// Lớp vẽ hướng dẫn trên preview: đúng MỘT lưới phù hợp, điểm đích, mũi tên, thước thăng bằng, bóng dáng mẫu.
import { drawSilhouette } from '../pose/match.js';

const PHI_B = Math.log((1 + Math.sqrt(5)) / 2) / (Math.PI / 2);

export class Overlay {
  constructor(canvas) {
    this.c = canvas;
    this.g = canvas.getContext('2d');
    this.dpr = 1;
    this.W = 0; this.H = 0;
    this.focus = null;
  }

  /** Khung góc quanh chủ thể: trắng = đã nhận, vàng + vạch đầy dần = đang đứng yên, xanh = đủ để tự chụp. */
  _subject(sub, X, Y, lw) {
    const g = this.g, b = sub.box;
    const pad = 0.15;
    const x0 = Math.min(X(b.x - b.w * pad), X(b.x + b.w * (1 + pad))), x1 = Math.max(X(b.x - b.w * pad), X(b.x + b.w * (1 + pad)));
    const y0 = Y(b.y - b.h * pad), y1 = Y(b.y + b.h * (1 + pad));
    const w = x1 - x0, h = y1 - y0;
    if (w < 8 || h < 8) return;
    const k = Math.min(w, h) * 0.22;
    const col = sub.ok ? '#78ffaa' : sub.still > 0.05 ? '#ffd666' : 'rgba(255,255,255,0.9)';
    g.save();
    g.strokeStyle = col; g.lineWidth = lw * (sub.manual ? 3 : 2.2); g.lineCap = 'round';
    g.shadowColor = 'rgba(0,0,0,0.5)'; g.shadowBlur = 4;
    g.beginPath();
    g.moveTo(x0, y0 + k); g.lineTo(x0, y0); g.lineTo(x0 + k, y0);
    g.moveTo(x1 - k, y0); g.lineTo(x1, y0); g.lineTo(x1, y0 + k);
    g.moveTo(x1, y1 - k); g.lineTo(x1, y1); g.lineTo(x1 - k, y1);
    g.moveTo(x0 + k, y1); g.lineTo(x0, y1); g.lineTo(x0, y1 - k);
    g.stroke();
    if (!sub.ok && sub.still > 0.05) { // vạch đứng yên đầy dần dưới khung
      g.lineWidth = lw * 3;
      g.beginPath(); g.moveTo(x0 + k, y1); g.lineTo(x0 + k + (w - 2 * k) * sub.still, y1); g.stroke();
    }
    g.restore();
  }

  resize() {
    const r = this.c.getBoundingClientRect();
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.W = r.width; this.H = r.height;
    this.c.width = Math.round(r.width * this.dpr);
    this.c.height = Math.round(r.height * this.dpr);
  }

  /** state: {mirror, guide, tip, ready, roll, levelOn, ghost:{people:[map], ok}, night:{p}, subject, showGuide, recording, motion} */
  draw(s) {
    const g = this.g, W = this.W, H = this.H;
    if (!W) return;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const X = (x) => (s.mirror ? 1 - x : x) * W, Y = (y) => y * H;
    const lw = Math.max(1, Math.min(W, H) / 380);
    const ready = !!s.ready;
    const lineCol = ready ? 'rgba(120,255,170,0.85)' : 'rgba(255,255,255,0.55)';

    if (s.ghost && s.ghost.people) {
      // hình người mẫu mờ đè lên khung ngắm (đứng khớp vào là đúng dáng); khớp ⇒ chuyển xanh
      const col = s.ghost.ok ? 'rgb(110,255,170)' : 'rgb(255,255,255)';
      s.ghost.people.forEach((m, i) => drawSilhouette(g, m, (x, y) => [X(x), Y(y)], { color: col, alpha: s.ghost.ok ? 0.45 : 0.32, sex: (s.ghost.sex && s.ghost.sex[i]) || 'n', outline: 'rgba(0,0,0,0.5)' }));
    }

    if (s.subject && s.subject.box) this._subject(s.subject, X, Y, lw);

    if (s.showGuide && s.guide) {
      g.save();
      g.strokeStyle = lineCol; g.lineWidth = lw;
      g.shadowColor = 'rgba(0,0,0,0.45)'; g.shadowBlur = 3;
      const gd = s.guide;
      const vline = (x) => { g.beginPath(); g.moveTo(X(x), 0); g.lineTo(X(x), H); g.stroke(); };
      const hline = (y, w2 = lw) => { g.lineWidth = w2; g.beginPath(); g.moveTo(0, Y(y)); g.lineTo(W, Y(y)); g.stroke(); g.lineWidth = lw; };
      if (gd.type === 'thirds' || gd.type === 'horizon') { vline(1 / 3); vline(2 / 3); hline(1 / 3); hline(2 / 3); }
      else if (gd.type === 'phi') { vline(0.382); vline(0.618); hline(0.382); hline(0.618); }
      else if (gd.type === 'center') {
        g.setLineDash([lw * 6, lw * 6]); vline(0.5); hline(0.5); g.setLineDash([]);
      } else if (gd.type === 'spiral') this._spiral(gd.target || { x: 0.724, y: 0.276 }, X, Y, lw);
      else if (gd.type === 'triangle') this._triangle(gd.target, X, Y);
      if (gd.type === 'horizon' && gd.horizonY != null) {
        g.strokeStyle = ready ? 'rgba(120,255,170,0.95)' : 'rgba(255,214,102,0.95)';
        hline(gd.horizonY, lw * 2.2);
      }
      g.restore();
      // điểm đích
      if (gd.target) {
        const tx = X(gd.target.x), ty = Y(gd.target.y);
        const r = Math.max(10, Math.min(W, H) * 0.028);
        g.save();
        g.beginPath(); g.arc(tx, ty, r * 1.9, 0, Math.PI * 2);
        g.fillStyle = ready ? 'rgba(120,255,170,0.20)' : 'rgba(255,214,102,0.20)'; g.fill();
        g.beginPath(); g.arc(tx, ty, r * 0.55, 0, Math.PI * 2);
        g.fillStyle = ready ? '#78ffaa' : '#ffd666'; g.shadowColor = g.fillStyle; g.shadowBlur = 14; g.fill();
        g.restore();
      }
    }

    // mũi tên từ chủ thể đến điểm đích (một gợi ý)
    const tip = s.tip;
    if (tip && tip.from && tip.to && !ready) {
      this._arrow(X(tip.from.x), Y(tip.from.y), X(tip.to.x), Y(tip.to.y), Math.max(4, W / 90));
    } else if (tip && tip.dir && !ready) {
      this._dirCue(tip.dir, s.mirror);
    }

    // thước thăng bằng
    if (s.levelOn && s.roll != null && Math.abs(s.roll) < 30) {
      const cx = W / 2, cy = H / 2, len = Math.min(W, H) * 0.22;
      const ok = Math.abs(s.roll) < 0.8;
      g.save();
      g.translate(cx, cy);
      g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = lw * 1.5;
      g.beginPath(); g.moveTo(-len * 1.25, 0); g.lineTo(-len * 1.05, 0); g.moveTo(len * 1.05, 0); g.lineTo(len * 1.25, 0); g.stroke();
      g.rotate((-s.roll * Math.PI) / 180);
      g.strokeStyle = ok ? '#78ffaa' : '#ffd666'; g.lineWidth = lw * 2.5;
      g.shadowColor = 'rgba(0,0,0,0.5)'; g.shadowBlur = 4;
      g.beginPath(); g.moveTo(-len, 0); g.lineTo(-len * 0.15, 0); g.moveTo(len * 0.15, 0); g.lineTo(len, 0); g.stroke();
      g.restore();
    }

    // tiến độ chụp đêm / đếm ngược
    if (s.progress != null) {
      const r = Math.min(W, H) * 0.12;
      g.save();
      g.lineWidth = r * 0.12; g.lineCap = 'round';
      g.strokeStyle = 'rgba(255,255,255,0.25)';
      g.beginPath(); g.arc(W / 2, H / 2, r, 0, Math.PI * 2); g.stroke();
      g.strokeStyle = '#ffd666';
      g.beginPath(); g.arc(W / 2, H / 2, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * s.progress); g.stroke();
      if (s.progressText) {
        g.fillStyle = '#fff'; g.font = `600 ${Math.round(r * 0.6)}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(s.progressText, W / 2, H / 2);
      }
      g.restore();
    }

    // ô lấy nét
    if (this.focus && performance.now() - this.focus.t < 1200) {
      const { x, y } = this.focus;
      const a = 1 - (performance.now() - this.focus.t) / 1200;
      const r = Math.min(W, H) * 0.08;
      g.save(); g.globalAlpha = a; g.strokeStyle = '#ffd666'; g.lineWidth = 2;
      g.strokeRect(x - r, y - r, r * 2, r * 2); g.restore();
    }
  }

  _arrow(x1, y1, x2, y2, w) {
    const g = this.g;
    const d = Math.hypot(x2 - x1, y2 - y1);
    if (d < 18) return;
    const ux = (x2 - x1) / d, uy = (y2 - y1) / d;
    const ex = x2 - ux * w * 3.2, ey = y2 - uy * w * 3.2;
    g.save();
    g.strokeStyle = 'rgba(255,214,102,0.95)'; g.fillStyle = 'rgba(255,214,102,0.95)';
    g.lineWidth = w; g.lineCap = 'round';
    g.shadowColor = 'rgba(0,0,0,0.5)'; g.shadowBlur = 6;
    g.setLineDash([w * 0.1, w * 2.2]);
    g.beginPath(); g.moveTo(x1, y1); g.lineTo(ex - ux * w * 2, ey - uy * w * 2); g.stroke();
    g.setLineDash([]);
    g.beginPath();
    g.moveTo(ex + ux * w * 2.6, ey + uy * w * 2.6);
    g.lineTo(ex - uy * w * 2.2 - ux * w, ey + ux * w * 2.2 - uy * w);
    g.lineTo(ex + uy * w * 2.2 - ux * w, ey - ux * w * 2.2 - uy * w);
    g.closePath(); g.fill();
    // vòng chủ thể
    g.beginPath(); g.lineWidth = w * 0.6; g.arc(x1, y1, w * 3, 0, Math.PI * 2); g.stroke();
    g.restore();
  }

  _dirCue(dir, mirror) {
    const g = this.g, W = this.W, H = this.H;
    const cx = W / 2, cy = H / 2, s = Math.min(W, H) * 0.07;
    const t = (performance.now() % 1200) / 1200;
    g.save();
    g.translate(cx, cy);
    g.strokeStyle = 'rgba(255,214,102,0.95)'; g.lineWidth = s * 0.22; g.lineCap = 'round'; g.lineJoin = 'round';
    g.shadowColor = 'rgba(0,0,0,0.5)'; g.shadowBlur = 6;
    const chev = (rot, off) => {
      g.save(); g.rotate(rot); g.translate(off, 0);
      g.beginPath(); g.moveTo(-s * 0.4, -s * 0.7); g.lineTo(s * 0.35, 0); g.lineTo(-s * 0.4, s * 0.7); g.stroke();
      g.restore();
    };
    const off = s * (1.2 + t * 0.8);
    // dir tính trong ảnh CHƯA lật; camera trước hiển thị lật gương ⇒ trái/phải trên màn hình đảo lại.
    // Xoay (rotL/rotR, ccw/cw) là chiều xoay máy thật — không phụ thuộc lật gương.
    if (dir === 'ccw') dir = 'rotL'; else if (dir === 'cw') dir = 'rotR';
    if (mirror && (dir === 'left' || dir === 'right')) dir = dir === 'left' ? 'right' : 'left';
    if (dir === 'left') chev(Math.PI, off);
    else if (dir === 'right') chev(0, off);
    else if (dir === 'up') chev(-Math.PI / 2, off);
    else if (dir === 'down') chev(Math.PI / 2, off);
    else if (dir === 'in') { for (const r of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) chev(r + Math.PI, s * (3 - t)); }
    else if (dir === 'out') { for (const r of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) chev(r, s * (1.5 + t)); }
    else if (dir === 'rotL' || dir === 'rotR') {
      const ccw = dir === 'rotL';
      const R = s * 2;
      g.beginPath(); g.arc(0, 0, R, ccw ? -0.3 : Math.PI + 0.3, ccw ? -1.6 : Math.PI + 1.6, ccw); g.stroke();
      const a = ccw ? -1.6 : Math.PI + 1.6;
      const px = Math.cos(a) * R, py = Math.sin(a) * R;
      g.beginPath(); g.moveTo(px - s * 0.5, py - (ccw ? -s * 0.2 : s * 0.2)); g.lineTo(px, py); g.lineTo(px + (ccw ? s * 0.2 : -s * 0.2), py + s * 0.55); g.stroke();
    }
    g.restore();
  }

  _spiral(pole, X, Y, lw) {
    const g = this.g;
    // xoắn ốc logarit trong không gian chuẩn hoá, kéo giãn theo khung
    const corners = [[0, 0], [1, 0], [0, 1], [1, 1]];
    let far = corners[0], fd = 0;
    for (const c of corners) { const d = Math.hypot(c[0] - pole.x, c[1] - pole.y); if (d > fd) { fd = d; far = c; } }
    const th0 = Math.atan2(far[1] - pole.y, far[0] - pole.x);
    // chiều quay: đi vào theo phía có nhiều không gian
    const sign = (pole.x > 0.5) === (pole.y < 0.5) ? 1 : -1;
    g.beginPath();
    for (let i = 0; i <= 260; i++) {
      const th = (i / 260) * Math.PI * 4.5;
      const r = fd * Math.exp(-PHI_B * th);
      const a = th0 + sign * th;
      const x = pole.x + Math.cos(a) * r, y = pole.y + Math.sin(a) * r;
      if (i === 0) g.moveTo(X(x), Y(y)); else g.lineTo(X(x), Y(y));
    }
    g.lineWidth = lw * 1.4;
    g.stroke();
  }

  _triangle(target, X, Y) {
    const g = this.g;
    // đường chéo + hai đường vuông góc từ hai góc còn lại (tam giác vàng)
    const W = this.W, H = this.H;
    const flip = target && ((target.x < 0.5) !== (target.y < 0.5));
    const A = flip ? [1, 0] : [0, 0], B = flip ? [0, 1] : [1, 1];
    g.beginPath(); g.moveTo(X(A[0]), Y(A[1])); g.lineTo(X(B[0]), Y(B[1])); g.stroke();
    const foot = (P) => {
      const ax = A[0] * W, ay = A[1] * H, bx = B[0] * W, by = B[1] * H, px = P[0] * W, py = P[1] * H;
      const dx = bx - ax, dy = by - ay, t = ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy);
      return [ax + dx * t, ay + dy * t];
    };
    for (const P of flip ? [[0, 0], [1, 1]] : [[1, 0], [0, 1]]) {
      const f = foot(P);
      // X() đã xử lý gương, nên dùng toạ độ trực tiếp sau khi quy đổi
      const px = X(P[0]), py = Y(P[1]);
      const fx = X(f[0] / W), fy = f[1];
      g.beginPath(); g.moveTo(px, py); g.lineTo(fx, fy); g.stroke();
    }
  }

  tapFocus(x, y) { this.focus = { x, y, t: performance.now() }; }
}
