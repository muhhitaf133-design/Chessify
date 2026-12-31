'use strict';
/* Bidak rancangan sendiri (SVG), papan interaktif, dan suara sintetis. */
const SHAPES = {
  p: '<circle cx="50" cy="31" r="13"/><path d="M38 45h24l-3 6c2 13 8 17 11 25H30c3-8 9-12 11-25z"/>',
  r: '<path d="M27 18h11v8h7v-8h10v8h7v-8h11v20l-9 6 3 32H33l3-32-9-6z"/><path class="ln" d="M36 44h28"/>',
  n: '<path d="M31 77c0-13 17-17 17-29l-12 4-9 9-9-9c2-11 10-24 19-30l2-12 9 9c17 0 29 13 29 31 0 13-5 17-4 27z"/><circle class="eye" cx="40" cy="33" r="3.5"/><path class="ln" d="M57 26c9 6 13 17 8 32"/>',
  b: '<circle cx="50" cy="13" r="6"/><path d="M50 19c13 9 20 19 20 30 0 9-6 14-10 17l4 11H36l4-11c-4-3-10-8-10-17 0-11 7-21 20-30z"/><path class="ln" d="M57 31 45 47M39 66h22"/>',
  q: '<path d="M19 30l15 18 3-27 13 26 13-26 3 27 15-18-11 47H30z"/><circle cx="19" cy="27" r="6"/><circle cx="37" cy="18" r="6"/><circle cx="63" cy="18" r="6"/><circle cx="81" cy="27" r="6"/><circle cx="50" cy="15" r="6"/><path class="ln" d="M31 66h38"/>',
  k: '<path d="M45 6h10v8h8v9h-8v10H45V23h-8v-9h8z"/><path d="M50 33c7-10 30-8 30 10 0 12-11 17-12 34H32C31 60 20 55 20 43c0-18 23-20 30-10z"/><path class="ln" d="M50 36v27M32 66h36"/>'
};
function pieceSVG(ch) {
  const white = ch === ch.toUpperCase();
  const fill = white ? '#f7efe2' : '#1b1533', edge = white ? '#4a2f20' : '#b9a4ff', det = white ? '#8a5a3b' : '#9b7bff';
  const body = SHAPES[ch.toLowerCase()]
    .replace(/class="ln"/g, `fill="none" stroke="${det}" stroke-width="4" stroke-linecap="round"`)
    .replace(/class="eye"/g, `fill="${det}" stroke="none"`);
  return `<svg viewBox="0 0 100 100"><g fill="${fill}" stroke="${edge}" stroke-width="3" stroke-linejoin="round">${body}<path d="M27 77h46l4 6v9H23v-9z"/></g></svg>`;
}

const Sound = (() => {
  let ctx, on = true;
  try { on = localStorage.getItem('cf_sound') !== '0'; } catch {}
  const ac = () => { ctx ||= new (window.AudioContext || window.webkitAudioContext)(); if (ctx.state === 'suspended') ctx.resume(); return ctx; };
  addEventListener('pointerdown', () => { try { ac(); } catch {} }, { once: true });
  function tone(f, t, dur, vol, type = 'sine', to) {
    const c = ac(), o = c.createOscillator(), g = c.createGain(), s = c.currentTime + t;
    o.type = type; o.frequency.setValueAtTime(f, s);
    if (to) o.frequency.exponentialRampToValueAtTime(to, s + dur);
    g.gain.setValueAtTime(vol, s); g.gain.exponentialRampToValueAtTime(.001, s + dur);
    o.connect(g).connect(c.destination); o.start(s); o.stop(s + dur);
  }
  function knock(t, freq, vol, dur) {
    const c = ac(), len = Math.floor(c.sampleRate * dur), buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 4);
    const src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    src.buffer = buf; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 1.2; g.gain.value = vol;
    src.connect(f).connect(g).connect(c.destination); src.start(c.currentTime + t);
  }
  const fx = {
    move() { knock(0, 900, 1.6, .08); tone(180, 0, .09, .25, 'sine', 90); },
    capture() { knock(0, 2400, 1.8, .09); knock(.045, 700, 2.4, .14); tone(140, .04, .18, .4, 'triangle', 50); },
    castle() { fx.move(); knock(.13, 900, 1.6, .08); },
    check() { fx.move(); tone(660, .08, .14, .18, 'square'); tone(880, .2, .2, .15, 'square'); },
    end() { [392, 494, 587, 784].forEach((f, i) => tone(f, i * .11, .5, .14, 'triangle')); },
    good() { tone(660, 0, .12, .18); tone(990, .1, .25, .18); },
    bad() { tone(200, 0, .25, .2, 'sawtooth', 110); }
  };
  const count = fen => fen.split(' ')[0].replace(/[^a-z]/gi, '').length;
  return {
    play(n) { if (on) try { fx[n](); } catch {} },
    /** Pilih suara dari perubahan posisi. */
    forMove(before, after, check, san) {
      this.play(check ? 'check' : before && count(after) < count(before) ? 'capture' : san && san.startsWith('O-O') ? 'castle' : 'move');
    },
    get on() { return on; },
    toggle() { on = !on; try { localStorage.setItem('cf_sound', on ? '1' : '0'); } catch {} return on; }
  };
})();

class Board {
  constructor(el, onMove) {
    this.onMove = onMove;
    this.state = { fen: '8/8/8/8/8/8/8/8 w - - 0 1', legal: [] };
    this.flip = false; this.sel = null; this.pieces = new Map();
    this.el = el; el.className = 'board'; el.innerHTML = '';
    this.sqs = document.createElement('div'); this.sqs.className = 'sqs';
    this.svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.svg.setAttribute('class', 'arrows'); this.svg.setAttribute('viewBox', '0 0 8 8');
    el.append(this.sqs, this.svg);
    el.addEventListener('pointerdown', e => this.down(e));
    el.addEventListener('pointermove', e => this.drag(e));
    el.addEventListener('pointerup', e => this.up(e));
    el.addEventListener('pointercancel', () => this.cancel());
    this.draw();
  }
  xy(sq) { const f = sq.charCodeAt(0) - 97, r = +sq[1] - 1; return this.flip ? [7 - f, r] : [f, 7 - r]; }
  sqAt(e) {
    const b = this.el.getBoundingClientRect();
    const x = Math.floor((e.clientX - b.left) / b.width * 8), y = Math.floor((e.clientY - b.top) / b.height * 8);
    if (x < 0 || y < 0 || x > 7 || y > 7) return null;
    return 'abcdefgh'[this.flip ? 7 - x : x] + (this.flip ? y + 1 : 8 - y);
  }
  static parse(fen) {
    const map = new Map();
    fen.split(' ')[0].split('/').forEach((row, i) => {
      let f = 0;
      for (const c of row) { if (/\d/.test(c)) f += +c; else map.set('abcdefgh'[f++] + (8 - i), c); }
    });
    return map;
  }
  set(state) {
    this.state = { legal: [], ...state };
    this.sel = null;
    this.el.querySelector('.promo')?.remove();
    this.draw();
  }
  setFlip(f) { if (this.flip !== f) { this.flip = f; this.draw(); } }
  place(node, sq) { const [x, y] = this.xy(sq); node.style.transform = `translate(${x * 100}%,${y * 100}%)`; }
  draw() {
    const want = Board.parse(this.state.fen), last = this.state.last;
    // Geser elemen bidak yang berpindah agar beranimasi.
    if (last) {
      const a = last.slice(0, 2), b = last.slice(2, 4), n = this.pieces.get(a);
      if (n && !want.has(a) && want.has(b)) { this.pieces.get(b)?.remove(); this.pieces.delete(a); this.pieces.set(b, n); }
    }
    for (const [sq, n] of this.pieces) if (!want.has(sq)) { n.remove(); this.pieces.delete(sq); }
    for (const [sq, ch] of want) {
      let n = this.pieces.get(sq);
      if (!n) { n = document.createElement('div'); n.className = 'piece'; this.pieces.set(sq, n); this.el.append(n); }
      if (n.dataset.p !== ch) { n.dataset.p = ch; n.innerHTML = pieceSVG(ch); }
      n.classList.remove('drag'); this.place(n, sq);
    }
    this.paint(); this.arrows();
  }
  paint() {
    const { legal, last, check, hint } = this.state;
    const tg = new Set(this.sel ? legal.filter(m => m.startsWith(this.sel)).map(m => m.slice(2, 4)) : []);
    const frag = document.createDocumentFragment();
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      const f = this.flip ? 7 - x : x, r = this.flip ? y + 1 : 8 - y, sq = 'abcdefgh'[f] + r;
      const d = document.createElement('div');
      d.className = 'sq' + ((f + r) % 2 ? ' d' : '') + (last && (last.slice(0, 2) === sq || last.slice(2, 4) === sq) ? ' last' : '') +
        (this.sel === sq ? ' sel' : '') + (check === sq ? ' check' : '') + (hint === sq ? ' hint' : '') +
        (tg.has(sq) ? ' tgt' : '') + (this.pieces.has(sq) ? ' occ' : '');
      if (x === 0) d.insertAdjacentHTML('beforeend', `<span class="coord r">${r}</span>`);
      if (y === 7) d.insertAdjacentHTML('beforeend', `<span class="coord f">${'abcdefgh'[f]}</span>`);
      frag.append(d);
    }
    this.sqs.replaceChildren(frag);
  }
  arrows() {
    const a = this.state.arrow;
    if (!a) { this.svg.innerHTML = ''; return; }
    const [x1, y1] = this.xy(a.slice(0, 2)).map(v => v + .5), [x2, y2] = this.xy(a.slice(2, 4)).map(v => v + .5);
    const ang = Math.atan2(y2 - y1, x2 - x1), c = Math.cos(ang), s = Math.sin(ang), bx = x2 - c * .42, by = y2 - s * .42;
    this.svg.innerHTML = `<g fill="#59d98e" stroke="#59d98e" opacity=".8"><line x1="${x1}" y1="${y1}" x2="${bx}" y2="${by}" stroke-width=".16"/><path stroke="none" d="M${x2} ${y2}L${bx - s * .25} ${by + c * .25}L${bx + s * .25} ${by - c * .25}z"/></g>`;
  }
  down(e) {
    if (this.el.querySelector('.promo')) return;
    const sq = this.sqAt(e); if (!sq) return;
    if (this.sel && this.sel !== sq && this.tryMove(this.sel, sq)) return;
    if (this.state.legal.some(m => m.startsWith(sq))) {
      this.sel = sq; this.dragging = this.pieces.get(sq);
      this.dragging?.classList.add('drag');
      try { this.el.setPointerCapture(e.pointerId); } catch {}
      this.drag(e);
    } else this.sel = null;
    this.paint();
  }
  drag(e) {
    if (!this.dragging) return;
    const b = this.el.getBoundingClientRect(), s = b.width / 8;
    this.dragging.style.transform = `translate(${e.clientX - b.left - s / 2}px,${e.clientY - b.top - s / 2}px)`;
  }
  up(e) {
    if (!this.dragging) return;
    const from = this.sel, to = this.sqAt(e);
    this.dragging.classList.remove('drag'); this.place(this.dragging, from); this.dragging = null;
    if (to && to !== from) this.tryMove(from, to);
  }
  cancel() { if (this.dragging) { this.dragging.classList.remove('drag'); this.place(this.dragging, this.sel); this.dragging = null; } }
  tryMove(from, to) {
    const opts = this.state.legal.filter(m => m.startsWith(from + to));
    // Rokade: izinkan juga menjatuhkan raja di atas bentengnya.
    if (!opts.length) {
      const alt = { e1h1: 'e1g1', e1a1: 'e1c1', e8h8: 'e8g8', e8a8: 'e8c8' }[from + to];
      if (alt && this.state.legal.includes(alt) && /k/i.test(this.pieces.get(from)?.dataset.p)) { this.commit(alt); return true; }
      return false;
    }
    if (opts.length === 1) { this.commit(opts[0]); return true; }
    const white = /[A-Z]/.test(this.pieces.get(from).dataset.p);
    const box = document.createElement('div'); box.className = 'promo';
    box.onpointerdown = e => { e.stopPropagation(); if (e.target === box) { box.remove(); this.sel = null; this.paint(); } };
    for (const p of 'qrbn') {
      const b = document.createElement('button'); b.innerHTML = pieceSVG(white ? p.toUpperCase() : p);
      b.onclick = () => { box.remove(); this.commit(from + to + p); };
      box.append(b);
    }
    this.el.append(box);
    return true;
  }
  commit(uci) {
    this.sel = null; this.state.legal = []; this.state.hint = null; this.paint();
    this.onMove(uci);
  }
}
