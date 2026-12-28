// MediaRecorder wrapper: MP4/H.264 when available (Safari iOS, new Chrome), else WebM.

const CANDIDATES = [
  ['video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'mp4'],
  ['video/mp4;codecs=avc1,mp4a.40.2', 'mp4'],
  ['video/mp4;codecs=avc1', 'mp4'],
  ['video/mp4', 'mp4'],
  ['video/webm;codecs=vp9,opus', 'webm'],
  ['video/webm;codecs=vp8,opus', 'webm'],
  ['video/webm', 'webm'],
];

export function pickMime() {
  if (typeof MediaRecorder === 'undefined') return null;
  const ok = (t) => { try { return MediaRecorder.isTypeSupported(t); } catch (_) { return false; } };
  for (const [mimeType, ext] of CANDIDATES) if (ok(mimeType)) return { mimeType, ext };
  return { mimeType: '', ext: 'webm' }; // let the browser choose
}

export function canvasStreamWithAudio(canvas, audioTrack = null, fps = 30) {
  const s = canvas.captureStream(fps);
  if (audioTrack) s.addTrack(audioTrack);
  return s;
}

export class Recorder {
  constructor(stream, { mimeType = '', videoBitsPerSecond = 5e6 } = {}) {
    this.stream = stream;
    this.chunks = [];
    this.onerror = null;
    const o = { videoBitsPerSecond, audioBitsPerSecond: 128000 };
    if (mimeType) o.mimeType = mimeType;
    try { this.mr = new MediaRecorder(stream, o); } catch (_) {
      try { this.mr = new MediaRecorder(stream, mimeType ? { mimeType } : undefined); } catch (__) { this.mr = new MediaRecorder(stream); }
    }
    this.type = (this.mr.mimeType || mimeType || 'video/webm').split(';')[0];
    this.mr.ondataavailable = (e) => { if (e.data && e.data.size) this.chunks.push(e.data); };
    this.mr.onerror = (e) => { if (this.onerror) this.onerror(e.error || e); };
    this._acc = 0; this._t0 = 0;
  }

  start() {
    // timeslice keeps memory steady; some Safari builds throw with it
    try { this.mr.start(1000); } catch (_) { this.mr.start(); }
    this._acc = 0; this._t0 = performance.now();
  }

  pause() {
    if (this.mr.state !== 'recording') return;
    try { this.mr.pause(); } catch (_) { return; }
    this._acc += performance.now() - this._t0; this._t0 = 0;
  }

  resume() {
    if (this.mr.state !== 'paused') return;
    try { this.mr.resume(); } catch (_) { return; }
    this._t0 = performance.now();
  }

  /** Seconds recorded, excluding pauses. */
  get elapsed() {
    return (this._acc + (this._t0 ? performance.now() - this._t0 : 0)) / 1000;
  }

  get state() { return this.mr.state; }

  stop() {
    return new Promise((resolve) => {
      const done = () => resolve(new Blob(this.chunks, { type: (this.mr.mimeType || (this.chunks[0] && this.chunks[0].type) || this.type).split(';')[0] }));
      if (this.mr.state === 'inactive') { done(); return; }
      this.mr.addEventListener('stop', done, { once: true });
      if (this._t0) { this._acc += performance.now() - this._t0; this._t0 = 0; }
      try { this.mr.requestData(); } catch (_) { /* ignore */ }
      try { this.mr.stop(); } catch (_) { done(); }
    });
  }
}
