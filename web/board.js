'use strict';
/* Bidak Staunton vektor rancangan sendiri (SVG), papan interaktif, badge klasifikasi Chess.com, dan audio sintetis. */
const SHAPES = {
  p: '<circle cx="50" cy="29" r="11.5"/><path d="M40 41c4-2 16-2 20 0l-3 5c3 11 9 16 12 29H31c3-13 9-18 12-29z"/><path class="hi" d="M43 44h14"/>',
  r: '<path d="M27 17h10v8h7v-8h12v8h7v-8h10v16l-8 6 2 36H33l2-36-8-6z"/><path class="ln" d="M35 39h30M33 70h34"/>',
  n: '<path d="M31 75c1-13 15-18 16-29l-11 4-9 8-8-8c2-11 9-23 18-29l2-10 9 7c17 0 28 13 28 31 0 11-4 17-3 26z"/><circle class="eye" cx="39" cy="31" r="3"/><path class="ln" d="M56 24c8 6 12 16 8 30"/>',
  b: '<circle cx="50" cy="13" r="5.5"/><path d="M50 19c12 8 19 18 19 29 0 8-5 13-9 16l3 11H37l3-11c-4-3-9-8-9-16 0-11 7-21 19-29z"/><path class="ln" d="M56 30L44 46M45 33l10 10M39 65h22"/>',
  q: '<path d="M18 30l14 17 4-25 14 23 14-23 4 25 14-17-10 45H28z"/><circle cx="18" cy="26" r="5"/><circle cx="36" cy="18" r="5"/><circle cx="50" cy="14" r="5.5"/><circle cx="64" cy="18" r="5"/><circle cx="82" cy="26" r="5"/><path class="ln" d="M30 65h40"/>',
  k: '<path d="M46 7h8v7h7v8h-7v9h-8v-9h-7v-8h7z"/><path d="M50 31c8-9 29-7 29 11 0 11-9 17-11 33H32c-2-16-11-22-11-33 0-18 21-20 29-11z"/><path class="ln" d="M50 34v28M33 65h34"/>'
};

function pieceSVG(ch) {
  const white = ch === ch.toUpperCase();
  const gid = white ? 'pwg' : 'pbg';
  const g1 = white ? '#ffffff' : '#524e48';
  const g2 = white ? '#f1ede4' : '#2d2b28';
  const g3 = white ? '#d4ccbc' : '#161513';
  const shade = white ? '#cfc6b5' : '#141311';
  const edge = white ? '#24221f' : '#100f0e';
  const det = white ? '#6a6256' : '#b2aba0';
  const rim = white ? '#ffffff' : 'rgba(255,255,255,0.22)';
  const body = SHAPES[ch.toLowerCase()]
    .replace(/class="ln"/g, `fill="none" stroke="${det}" stroke-width="3.2" stroke-linecap="round"`)
    .replace(/class="hi"/g, `fill="none" stroke="${det}" stroke-width="2.6" stroke-linecap="round"`)
    .replace(/class="eye"/g, `fill="${det}" stroke="none"`);
  return `<svg viewBox="0 0 100 100"><defs><linearGradient id="${gid}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${g1}"/><stop offset=".55" stop-color="${g2}"/><stop offset="1" stop-color="${g3}"/></linearGradient></defs><g stroke="${edge}" stroke-width="3.1" stroke-linejoin="round"><g fill="url(#${gid})">${body}</g><path d="M27 75h46l4 6v9H23v-9z" fill="${shade}"/><path d="M27 75h46" stroke="${det}" stroke-width="2.2" fill="none"/><path d="M26 81h48" stroke="${rim}" stroke-width="1.6" fill="none"/></g></svg>`;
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
    move() { knock(0, 900, 1.5, .08); tone(180, 0, .09, .22, 'sine', 90); },
    capture() { knock(0, 2400, 1.7, .09); knock(.045, 700, 2.2, .14); tone(140, .04, .18, .35, 'triangle', 50); },
    castle() { fx.move(); knock(.13, 900, 1.5, .08); },
    check() { fx.move(); tone(660, .08, .14, .16, 'square'); tone(880, .2, .2, .13, 'square'); },
    end() { [392, 494, 587, 784].forEach((f, i) => tone(f, i * .11, .5, .13, 'triangle')); },
    good() { tone(660, 0, .12, .16); tone(990, .1, .25, .16); },
    bad() { tone(200, 0, .25, .18, 'sawtooth', 110); }
  };
  const count = fen => fen.split(' ')[0].replace(/[^a-z]/gi, '').length;
  return {
    play(n) { if (on) try { fx[n](); } catch {} },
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
    this.badgeLayer = document.createElement('div'); this.badgeLayer.className = 'board-badges';
    el.append(this.sqs, this.svg, this.badgeLayer);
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
  static material(fen) {
    const start = { p: 8, n: 2, b: 2, r: 2, q: 1, P: 8, N: 2, B: 2, R: 2, Q: 1 };
    const val = { p: 1, n: 3, b: 3, r: 5, q: 9 };
    const cur = { p: 0, n: 0, b: 0, r: 0, q: 0, P: 0, N: 0, B: 0, R: 0, Q: 0 };
    for (const c of fen.split(' ')[0]) if (c in cur) cur[c]++;
    const capW = [], capB = [];
    let ptsW = 0, ptsB = 0;
    for (const k of ['q', 'r', 'b', 'n', 'p']) {
      for (let i = 0; i < Math.max(0, start[k] - cur[k]); i++) capW.push(k); // putih memakan hitam
      for (let i = 0; i < Math.max(0, start[k.toUpperCase()] - cur[k.toUpperCase()]); i++) capB.push(k.toUpperCase()); // hitam memakan putih
      ptsW += cur[k.toUpperCase()] * val[k];
      ptsB += cur[k] * val[k];
    }
    return { capW, capB, diffW: ptsW - ptsB };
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
    this.paint(); this.arrows(); this.badges();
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
    const list = [];
    if (this.state.arrow) list.push([this.state.arrow, '#81b64c', 0.85]);
    if (this.state.threatArrow) list.push([this.state.threatArrow, '#e5a93c', 0.82]);
    if (!list.length) { this.svg.innerHTML = ''; return; }
    this.svg.innerHTML = list.map(([a, col, op]) => {
      const [x1, y1] = this.xy(a.slice(0, 2)).map(v => v + .5), [x2, y2] = this.xy(a.slice(2, 4)).map(v => v + .5);
      const ang = Math.atan2(y2 - y1, x2 - x1), c = Math.cos(ang), s = Math.sin(ang), bx = x2 - c * .42, by = y2 - s * .42;
      return `<g fill="${col}" stroke="${col}" opacity="${op}"><line x1="${x1}" y1="${y1}" x2="${bx}" y2="${by}" stroke-width=".17" stroke-linecap="round"/><path stroke="none" d="M${x2} ${y2}L${bx - s * .25} ${by + c * .25}L${bx + s * .25} ${by - c * .25}z"/></g>`;
    }).join('');
  }
  badges() {
    const b = this.state.badge;
    if (!b || !b.sq || !b.kind || typeof Icons === 'undefined') { this.badgeLayer.innerHTML = ''; return; }
    const [x, y] = this.xy(b.sq);
    this.badgeLayer.innerHTML = `<div class="sq-badge" style="left:${(x + 1) * 12.5}%;top:${y * 12.5}%">${Icons.badgeHTML(b.kind, 22)}</div>`;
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
