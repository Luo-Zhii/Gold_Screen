// Khung ứng dụng: chuyển màn, bottom sheet, toast, thẻ chọn dùng chung.
import { $, el } from '../util.js';
import { t, applyI18n } from '../i18n.js';

const listeners = {};
let current = 'camera';
const history = [];

export function onScreen(name, fn) { (listeners[name] = listeners[name] || []).push(fn); }

export function go(name, data, { replace = false } = {}) {
  const prev = current;
  if (prev === name && !data) return;
  document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('is-active', s.id === 'scr-' + name));
  if (!replace && prev !== name) history.push(prev);
  current = name;
  (listeners['leave:' + prev] || []).forEach((f) => f(name));
  (listeners[name] || []).forEach((f) => f(data, prev));
  closeSheet();
}
export function back() { go(history.pop() || 'camera', null, { replace: true }); }
export function screen() { return current; }

// ---------- bottom sheet ----------
let onClose = null;
export function openSheet(title, build, { onClosed } = {}) {
  const sheet = $('#sheet'), body = $('#sheet-body');
  $('#sheet-title').textContent = title;
  body.innerHTML = '';
  build(body);
  applyI18n(body);
  sheet.hidden = false;
  $('#sheet-backdrop').hidden = false;
  onClose = onClosed || null;
  body.scrollTop = 0;
}
export function closeSheet() {
  const sheet = $('#sheet');
  if (!sheet || sheet.hidden) return;
  sheet.hidden = true;
  $('#sheet-backdrop').hidden = true;
  const f = onClose; onClose = null;
  f && f();
}
export function sheetOpen() { return !$('#sheet').hidden; }

// ---------- toast ----------
let toastTimer = 0;
export function toast(msg, ms = 2400) {
  const e = $('#toast');
  e.textContent = msg;
  e.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { e.hidden = true; }, ms);
}

// ---------- thẻ chọn ----------
/** Hàng thẻ cuộn ngang: items [{id, label, draw(canvas)}]. */
export function cardRow(items, currentId, onPick, { size = 144 } = {}) {
  const row = el('div', { class: 'cards', role: 'listbox' });
  for (const it of items) {
    const cv = el('canvas', { width: size, height: size });
    const b = el('button', { class: 'card' + (it.id === currentId ? ' is-on' : ''), role: 'option', 'aria-selected': it.id === currentId ? 'true' : 'false', 'data-id': it.id }, cv, el('span', { text: it.label }));
    try { it.draw && it.draw(cv); } catch (_) { /* */ }
    b.addEventListener('click', () => {
      row.querySelectorAll('.card').forEach((c) => { c.classList.toggle('is-on', c === b); c.setAttribute('aria-selected', c === b ? 'true' : 'false'); });
      onPick(it.id);
    });
    row.append(b);
  }
  return row;
}

/** Lưới ô trong sheet. */
export function tileGrid(items, currentId, onPick, { size = 144 } = {}) {
  const grid = el('div', { class: 'tile-grid' });
  for (const it of items) {
    const cv = el('canvas', { width: size, height: size });
    const b = el('button', { class: 'tile' + (it.id === currentId ? ' is-on' : ''), 'data-id': it.id }, cv, el('span', { text: it.label }));
    try { it.draw && it.draw(cv); } catch (_) { /* */ }
    b.addEventListener('click', () => {
      if (it.toggle !== false) grid.querySelectorAll('.tile').forEach((c) => c.classList.toggle('is-on', c === b));
      onPick(it.id, b);
    });
    grid.append(b);
  }
  return grid;
}

/** Hàng chip chọn một. */
export function chipRow(items, currentId, onPick) {
  const row = el('div', { class: 'chips-row', role: 'radiogroup' });
  for (const it of items) {
    const b = el('button', { class: 'chip' + (it.id === currentId ? ' is-on' : ''), role: 'radio', 'aria-checked': it.id === currentId ? 'true' : 'false' }, it.label);
    b.addEventListener('click', () => {
      row.querySelectorAll('.chip').forEach((c) => { c.classList.toggle('is-on', c === b); c.setAttribute('aria-checked', c === b ? 'true' : 'false'); });
      onPick(it.id);
    });
    row.append(b);
  }
  return row;
}

export function section(title, ...kids) {
  return el('div', { class: 'sheet-sec' }, title ? el('h3', { text: title }) : null, ...kids);
}

export function switchRow(label, on, onChange) {
  const sw = el('span', { class: 'switch', role: 'switch', 'aria-checked': on ? 'true' : 'false' });
  const b = el('button', { class: 'setting' }, el('span', { text: label }), sw);
  b.addEventListener('click', () => {
    const v = sw.getAttribute('aria-checked') !== 'true';
    sw.setAttribute('aria-checked', v ? 'true' : 'false');
    onChange(v);
  });
  return b;
}

export function slider(label, value, onInput, { min = 0, max = 1, step = 0.01 } = {}) {
  const id = 'r' + Math.random().toString(36).slice(2, 7);
  const input = el('input', { type: 'range', min, max, step, value, id });
  input.addEventListener('input', () => onInput(parseFloat(input.value), false));
  input.addEventListener('change', () => onInput(parseFloat(input.value), true));
  return el('div', { class: 'slider-row' }, el('label', { for: id, text: label }), input);
}

export function busy(boxSel, on, text = t('ui.processing')) {
  const b = $(boxSel);
  if (!b) return;
  b.hidden = !on;
  const s = b.querySelector('span:last-child');
  if (s && on) s.textContent = text;
}

/** Chặn kéo-để-tải-lại và nút back Android: đóng sheet trước. */
window.addEventListener('popstate', () => {
  if (sheetOpen()) { closeSheet(); window.history.pushState({}, ''); return; }
  if (current !== 'camera') { back(); window.history.pushState({}, ''); }
});
window.history.pushState({}, '');

document.addEventListener('DOMContentLoaded', () => {
  $('#sheet-close').addEventListener('click', closeSheet);
  $('#sheet-backdrop').addEventListener('click', closeSheet);
});
