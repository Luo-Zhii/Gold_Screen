// Thẻ chọn dùng chung: Tông, Làm đẹp, Phông nền, Dáng mẫu.
import { el, ctx2d } from '../util.js';
import { t, tr } from '../i18n.js';
import { POSES, ASPECTS, posesFor } from '../data/poses.js';
import { templatePerson, drawSilhouette, personSex } from '../pose/match.js';
import { BACKDROPS, drawBackdrop } from '../deco/backgrounds.js';
import { openSheet, closeSheet, tileGrid, section, chipRow } from './shell.js';
import { settings } from '../store.js';
import { PORTRAIT_PRESETS, portraitPresetSwatch } from '../edit/index.js';

export const TONE_IDS = ['natural', 'clear', 'warm', 'film', 'bw'];
export const BEAUTY_IDS = ['off', 'natural', 'medium', 'strong'];
export const BG_IDS = ['none', 'bokeh', 'strong', 'bw', 'solid', 'studio', 'replace', 'transparent'];

// ---------- cảnh mẫu nhỏ để minh hoạ ----------
function sampleScene(g, W, H, person = true) {
  const sky = g.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#6fa8dc'); sky.addColorStop(0.55, '#f3d9b1'); sky.addColorStop(0.56, '#6b8f4e'); sky.addColorStop(1, '#3f5f2e');
  g.fillStyle = sky; g.fillRect(0, 0, W, H);
  g.fillStyle = '#ffe9a8'; g.beginPath(); g.arc(W * 0.75, H * 0.28, W * 0.09, 0, 7); g.fill();
  if (person) {
    g.fillStyle = '#e6b89c'; g.beginPath(); g.arc(W * 0.38, H * 0.42, W * 0.1, 0, 7); g.fill();
    g.fillStyle = '#c0392b'; g.beginPath(); g.ellipse(W * 0.38, H * 0.82, W * 0.17, H * 0.27, 0, 0, 7); g.fill();
  }
}

/** Chuyển tông đơn giản cho hình minh hoạ (không phụ thuộc ctx.filter — Safari cũ không có). */
export function toneSwatchPixels(g, W, H, tone) {
  if (tone === 'natural') return;
  const id = g.getImageData(0, 0, W, H), d = id.data;
  for (let i = 0; i < d.length; i += 4) {
    let r = d[i], gg = d[i + 1], b = d[i + 2];
    const l = 0.299 * r + 0.587 * gg + 0.114 * b;
    if (tone === 'clear') { r = r * 1.04 + 10; gg = gg * 1.05 + 12; b = b * 1.1 + 16; }
    else if (tone === 'warm') { r = r * 1.08 + 10; gg = gg * 1.02 + 4; b = b * 0.88; }
    else if (tone === 'film') { r = 30 + r * 0.82 + (l - 128) * 0.05; gg = 26 + gg * 0.8; b = 34 + b * 0.74 + (128 - l) * 0.08; }
    else if (tone === 'bw') { const v = Math.min(255, Math.max(0, (l - 128) * 1.15 + 128)); r = gg = b = v; }
    d[i] = r; d[i + 1] = gg; d[i + 2] = b;
  }
  g.putImageData(id, 0, 0);
}

/** items cho Tông. preview(tone, canvas) tuỳ chọn (ảnh thật); không có thì vẽ minh hoạ. */
export function toneItems(preview) {
  return TONE_IDS.map((id) => ({
    id, label: t('tone.' + id),
    draw: (cv) => {
      if (preview) { preview(id, cv); return; }
      const g = ctx2d(cv, true); sampleScene(g, cv.width, cv.height); toneSwatchPixels(g, cv.width, cv.height, id);
    },
  }));
}

/** Thẻ preset chân dung; preview(id, canvas) tuỳ chọn để vẽ bằng ảnh thật. */
export function portraitPresetItems() {
  return PORTRAIT_PRESETS.map((id) => ({ id, label: t('pp.' + id), draw: (cv) => portraitPresetSwatch(ctx2d(cv), cv.width, cv.height, id) }));
}

export function beautyItems() {
  return BEAUTY_IDS.map((id, k) => ({
    id, label: t('beauty.' + id),
    draw: (cv) => {
      const g = ctx2d(cv), W = cv.width, H = cv.height;
      g.fillStyle = '#2a2a35'; g.fillRect(0, 0, W, H);
      const skin = ['#d9a487', '#e6b59a', '#efc4ab', '#f5d2bd'][k];
      g.fillStyle = skin; g.beginPath(); g.ellipse(W / 2, H * 0.55, W * 0.26, H * 0.32, 0, 0, 7); g.fill();
      g.fillStyle = '#3a2a22'; g.beginPath(); g.ellipse(W / 2, H * 0.32, W * 0.3, H * 0.16, 0, Math.PI, 0); g.fill();
      if (k === 0) { g.fillStyle = 'rgba(120,60,40,0.55)'; for (const [x, y] of [[0.4, 0.62], [0.6, 0.66], [0.55, 0.5]]) { g.beginPath(); g.arc(W * x, H * y, W * 0.02, 0, 7); g.fill(); } }
      g.fillStyle = '#222'; g.beginPath(); g.arc(W * 0.42, H * 0.52, W * 0.025, 0, 7); g.arc(W * 0.58, H * 0.52, W * 0.025, 0, 7); g.fill();
      g.fillStyle = '#ffd666';
      for (let i = 0; i < k; i++) { const x = W * (0.75 + (i % 2) * 0.1), y = H * (0.2 + i * 0.16), r = W * 0.05; g.beginPath(); g.moveTo(x, y - r); g.lineTo(x + r * 0.3, y - r * 0.3); g.lineTo(x + r, y); g.lineTo(x + r * 0.3, y + r * 0.3); g.lineTo(x, y + r); g.lineTo(x - r * 0.3, y + r * 0.3); g.lineTo(x - r, y); g.lineTo(x - r * 0.3, y - r * 0.3); g.fill(); }
    },
  }));
}

function personShape(g, W, H, fill) {
  g.fillStyle = fill;
  g.beginPath(); g.arc(W / 2, H * 0.38, W * 0.13, 0, 7); g.fill();
  g.beginPath(); g.ellipse(W / 2, H * 0.92, W * 0.26, H * 0.32, 0, Math.PI, 0); g.fill();
}

export function bgItems() {
  return BG_IDS.map((id) => ({
    id, label: t('bg.' + id),
    draw: (cv) => {
      const g = ctx2d(cv, true), W = cv.width, H = cv.height;
      if (id === 'transparent') {
        for (let y = 0; y < H; y += 12) for (let x = 0; x < W; x += 12) { g.fillStyle = ((x + y) / 12) % 2 ? '#3a3a44' : '#55555f'; g.fillRect(x, y, 12, 12); }
      } else if (id === 'solid') { g.fillStyle = '#e9dcc9'; g.fillRect(0, 0, W, H); }
      else if (id === 'studio') { const r = g.createRadialGradient(W / 2, H * 0.4, 4, W / 2, H / 2, W * 0.75); r.addColorStop(0, '#9aa3b5'); r.addColorStop(1, '#3a3f4c'); g.fillStyle = r; g.fillRect(0, 0, W, H); }
      else if (id === 'replace') { try { drawBackdrop(g, 'beach', W, H); } catch (_) { sampleScene(g, W, H, false); } }
      else {
        sampleScene(g, W, H, false);
        if (id === 'bw') toneSwatchPixels(g, W, H, 'bw');
        if (id === 'bokeh' || id === 'strong') {
          g.fillStyle = 'rgba(255,255,255,0.25)';
          for (let i = 0; i < (id === 'strong' ? 9 : 5); i++) { g.beginPath(); g.arc(W * ((i * 37) % 100) / 100, H * ((i * 53) % 60) / 100 + 6, W * (id === 'strong' ? 0.1 : 0.06), 0, 7); g.fill(); }
          g.fillStyle = id === 'strong' ? 'rgba(80,90,110,0.35)' : 'rgba(80,90,110,0.18)'; g.fillRect(0, 0, W, H);
        }
      }
      personShape(g, W, H, '#c0392b');
      g.fillStyle = '#e6b89c'; g.beginPath(); g.arc(W / 2, H * 0.38, W * 0.12, 0, 7); g.fill();
    },
  }));
}

export function backdropItems() {
  return BACKDROPS.map((b) => ({ id: b.id, label: tr(b.name), draw: (cv) => drawBackdrop(ctx2d(cv), b.id, cv.width, cv.height) }));
}

// ---------- dáng mẫu ----------
/** Tư thế để lọc: sit | walk | close | stand (theo tag/khung, không có thì đo đùi gần nằm ngang ⇒ ngồi). */
export function posePosture(pose) {
  const tags = pose.tags || [];
  if (tags.includes('sitting')) return 'sit';
  if (tags.includes('walking')) return 'walk';
  if (pose.shot === 'closeup' || pose.shot === 'half' || pose.shot === 'medium' || tags.includes('closeup') || tags.includes('halfbody')) return 'close';
  const m = pose.people[0] && templatePerson(pose.people[0]);
  if (m && m[23] && m[25] && m[24] && m[26]) {
    const th = (h, k) => Math.abs(k.y - h.y) / (Math.hypot(k.x - h.x, k.y - h.y) || 1);
    if ((th(m[23], m[25]) + th(m[24], m[26])) / 2 < 0.55) return 'sit';
  }
  return 'stand';
}
const POSTURES = ['all', 'stand', 'sit', 'walk', 'close'];

export function drawPoseThumb(cv, pose, color = 'rgba(255,214,102,0.95)') {
  const g = ctx2d(cv), W = cv.width, H = cv.height;
  g.fillStyle = '#23232d'; g.fillRect(0, 0, W, H);
  const a = ASPECTS[pose.aspect] || 0.8;
  const fw = a < 1 ? H * a : W, fh = a < 1 ? H : W / a;
  const ox = (W - fw) / 2, oy = (H - fh) / 2;
  g.fillStyle = '#2f2f3b'; g.fillRect(ox, oy, fw, fh);
  const SEXC = { f: 'rgb(255,158,196)', m: 'rgb(120,190,255)', n: color };
  pose.people.forEach((p, i) => drawSilhouette(g, templatePerson(p), (x, y) => [ox + x * fw, oy + y * fh], { color: SEXC[personSex(pose, i)], sex: personSex(pose, i) }));
}

/**
 * Sheet chọn dáng. ctx {scene, people, current} → onPick(pose|null)
 */
export function openPoseSheet(ctx, onPick) {
  const sug = posesFor({ scene: ctx.place || undefined, people: ctx.people || 1 });
  // mở thẳng nhóm Nữ / Nam (nhớ lần chọn trước) — dáng nam và nữ khác hẳn nhau
  let filter = ctx.people >= 3 ? 'group' : ctx.people === 2 ? 'couple' : ctx.scene === 'selfie' ? 'selfie' : (settings.poseSex || 'female');
  let posture = 'all';
  const build = (body) => {
    body.innerHTML = '';
    const groups = [...['female', 'male', 'couple', 'group', 'selfie'].map((g) => ({ id: g, label: t('pg.' + g) })), { id: 'suggest', label: t('pg.suggest') }];
    body.append(chipRow(groups, filter, (id) => { filter = id; if (id === 'female' || id === 'male') settings.poseSex = id; build(body); }));
    body.append(chipRow(POSTURES.map((x) => ({ id: x, label: t('pp.' + x) })), posture, (id) => { posture = id; build(body); }));
    let list;
    if (filter === 'suggest') {
      const want = ctx.scene === 'selfie' ? 'selfie' : ctx.people >= 3 ? 'group' : ctx.people === 2 ? 'couple' : null;
      list = want ? POSES.filter((p) => p.group === want) : sug.length ? sug : POSES;
      list = list.slice(0, 24);
    } else list = POSES.filter((p) => p.group === filter);
    if (posture !== 'all') list = list.filter((p) => posePosture(p) === posture);
    const items = [{ id: '__none', label: t('ui.pose_off'), draw: (cv) => { const g = ctx2d(cv); g.fillStyle = '#23232d'; g.fillRect(0, 0, cv.width, cv.height); g.strokeStyle = '#777'; g.lineWidth = 6; g.beginPath(); g.arc(cv.width / 2, cv.height / 2, cv.width * 0.24, 0, 7); g.moveTo(cv.width * 0.33, cv.height * 0.67); g.lineTo(cv.width * 0.67, cv.height * 0.33); g.stroke(); } },
      ...list.map((p) => ({ id: p.id, label: tr(p.name), draw: (cv) => drawPoseThumb(cv, p) }))];
    body.append(section(null, tileGrid(items, ctx.current || '__none', (id) => {
      onPick(id === '__none' ? null : POSES.find((p) => p.id === id));
      closeSheet();
    })));
  };
  openSheet(t('ui.pose'), build);
}

export function poseById(id) { return POSES.find((p) => p.id === id) || null; }
