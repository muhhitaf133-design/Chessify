'use strict';
const view = document.getElementById('view');
let INFO = { bots: [], stockfish: true }, cleanup = () => {};

function h(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) n[k] = v; else if (k === 'class') n.className = v; else if (v !== false) n.setAttribute(k, v === true ? '' : v);
  }
  n.append(...kids.flat().filter(x => x != null && x !== false));
  return n;
}
function toast(msg) {
  const d = h('div', {}, msg); document.getElementById('toast').append(d); setTimeout(() => d.remove(), 3200);
}
async function api(url, body) {
  const r = await fetch(url, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : undefined);
  if (!r.ok) throw new Error((await r.text()) || `Gagal (${r.status})`);
  return r.json();
}
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
};
const tokens = {
  get(id) { try { return sessionStorage.getItem('cf_t_' + id) || ''; } catch { return this[id] || ''; } },
  set(id, t) { this[id] = t; try { sessionStorage.setItem('cf_t_' + id, t); } catch {} }
};
const select = (opts, val) => h('select', {}, opts.map(([v, n]) => h('option', { value: v, selected: v === val }, n)));

/* ───── Beranda ───── */
function home() {
  const name = h('input', { maxlength: 20, placeholder: 'Nama kamu', value: store.get('cf_name', '') });
  const time = select([['0+0', 'Tanpa waktu'], ['1+0', '1 menit'], ['3+2', '3 menit +2'], ['5+0', '5 menit'], ['10+0', '10 menit'], ['15+10', '15 menit +10']], '10+0');
  const color = select([['r', 'Acak'], ['w', 'Putih'], ['b', 'Hitam']], 'r');
  let bot = store.get('cf_bot', 'kuda');
  const elo = h('input', { type: 'range', min: 1320, max: 3190, step: 10, value: 1700, oninput: () => eloTxt.textContent = elo.value });
  const eloTxt = h('b', {}, '1700'), eloRow = h('label', {}, 'Kekuatan engine (Elo): ', eloTxt, elo);
  const list = h('div', { class: 'bots' });
  const draw = () => {
    list.replaceChildren(...[...INFO.bots, { id: 'custom', name: 'Engine Kustom', elo: 'atur', desc: 'Stockfish dengan Elo pilihanmu.' }].map(b =>
      h('button', { class: b.id === bot ? 'on' : '', onclick: () => { bot = b.id; store.set('cf_bot', bot); draw(); } },
        h('strong', {}, b.name), h('small', {}, `±${b.elo} · ${b.desc}`))));
    eloRow.style.display = bot === 'custom' ? '' : 'none';
  };
  draw();
  async function start(mode) {
    store.set('cf_name', name.value);
    const [minutes, increment] = time.value.split('+').map(Number);
    try {
      const r = await api('/api/rooms', { mode, name: name.value, color: color.value, minutes, increment, bot, elo: +elo.value });
      tokens.set(r.id, r.token); location.hash = '#/room/' + r.id;
    } catch (e) { toast(e.message); }
  }
  const code = h('input', { class: 'grow', placeholder: 'Kode ruang', maxlength: 6, style: 'text-transform:uppercase' });
  view.replaceChildren(
    h('div', { class: 'hero' }, h('h1', {}, 'Main catur, ', h('em', {}, 'sambil dengar lagu.')),
      h('p', { class: 'muted' }, 'Tantang teman, lawan bot, pecahkan teka-teki, dan bedah partaimu dengan Stockfish.')),
    INFO.stockfish ? '' : h('p', { class: 'card' }, '⚠️ Stockfish belum terpasang di server. Bot dan analisis memakai mesin cadangan yang lemah.'),
    h('div', { class: 'grid' },
      h('section', { class: 'card' }, h('h2', {}, '♟ Pengaturan & teman'),
        h('label', {}, 'Nama', name), h('label', {}, 'Waktu', time), h('label', {}, 'Warna', color),
        h('button', { class: 'primary', style: 'width:100%', onclick: () => start('friend') }, 'Buat ruang & undang teman'),
        h('form', { class: 'row', style: 'margin-top:12px', onsubmit: e => { e.preventDefault(); const c = code.value.trim().toUpperCase(); if (c) location.hash = '#/room/' + c; } }, code, h('button', {}, 'Gabung'))),
      h('section', { class: 'card' }, h('h2', {}, '🤖 Lawan bot & engine'), list, eloRow,
        h('button', { class: 'wood', style: 'width:100%', onclick: () => start('bot') }, 'Mulai melawan bot'))));
}

/* ───── Ruang permainan ───── */
function room(id) {
  id = id.toUpperCase();
  let ws, st = null, flipped = null, closed = false, recv = 0, retry = 0, endedShown = false;
  const boardEl = h('div'), board = new Board(boardEl, u => send({ type: 'move', uci: u }));
  const bars = [h('div', { class: 'pbar' }), h('div', { class: 'pbar' })];
  const status = h('h3', {}, 'Menghubungkan…'), moves = h('div', { class: 'moves' }), actions = h('div', { class: 'row' });
  const invite = h('div', { class: 'card', style: 'display:none' });
  const chat = h('div', { class: 'chat' }), msg = h('input', { class: 'grow', maxlength: 200, placeholder: 'Tulis pesan…' });
  const chatCard = h('div', { class: 'card' }, chat, h('form', { class: 'row', onsubmit: e => { e.preventDefault(); if (msg.value.trim()) send({ type: 'chat', text: msg.value }); msg.value = ''; } }, msg, h('button', {}, 'Kirim')));
  const send = o => ws?.readyState === 1 ? ws.send(JSON.stringify(o)) : toast('Belum tersambung');
  view.replaceChildren(h('div', { class: 'game' },
    h('div', { class: 'boardcol' }, bars[0], h('div', { class: 'frame' }, boardEl), bars[1]),
    h('div', { class: 'side' }, h('div', { class: 'card' }, status, actions), invite, h('div', { class: 'card' }, moves), chatCard)));

  const mmss = ms => ms < 20000 ? (ms / 1000).toFixed(1) : `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
  function clocks() {
    if (!st) return;
    const bottom = board.flip ? 1 : 0;
    [1 - bottom, bottom].forEach((i, k) => {
      const c = bars[k].querySelector('.clock'); if (!c || !st.clock) return;
      const active = st.running && st.turn === 'wb'[i];
      c.classList.toggle('active', active);
      c.textContent = mmss(Math.max(0, st.clock[i] - (active ? performance.now() - recv : 0)));
    });
  }
  const timer = setInterval(clocks, 100);
  function render() {
    const you = st.you, bottom = board.flip ? 1 : 0;
    [1 - bottom, bottom].forEach((i, k) => {
      const p = st.players[i];
      bars[k].replaceChildren(h('span', { class: 'dot' + (p.online ? ' live' : '') }), h('strong', {}, p.taken ? p.name : 'Menunggu lawan…'),
        h('span', { class: 'muted' }, (i ? 'Hitam' : 'Putih') + (you === 'wb'[i] ? ' · kamu' : '')), st.clock ? h('span', { class: 'clock' }) : '');
    });
    const waiting = !st.bot && st.players.some(p => !p.taken);
    status.textContent = st.result ? `${st.result.score} — ${st.result.reason}` : waiting ? 'Menunggu teman bergabung'
      : !you ? 'Kamu menonton' : st.turn === you ? 'Giliranmu' : st.bot ? 'Bot sedang berpikir…' : 'Giliran lawan';
    invite.style.display = waiting && you ? '' : 'none';
    const link = (INFO.publicUrl || location.origin) + '/#/room/' + id;
    invite.replaceChildren(h('b', {}, 'Kirim tautan ini ke temanmu'), h('div', { class: 'row' }, h('input', { class: 'grow', readonly: true, value: link, onclick: e => e.target.select() }),
      h('button', { class: 'primary', onclick: e => { const inp = e.target.previousSibling; inp.select(); navigator.clipboard ? navigator.clipboard.writeText(link).then(() => toast('Tautan disalin')) : (document.execCommand('copy'), toast('Tautan disalin')); } }, 'Salin')), h('div', { class: 'muted' }, 'Kode ruang: ' + id),
      INFO.publicUrl && INFO.publicUrl !== location.origin ? h('div', { class: 'muted' }, 'Bila tautan itu tidak terbuka, pakai: ' + location.origin + '/#/room/' + id) : '');
    const btn = (t, fn, cls) => h('button', { onclick: fn, class: cls || '' }, t);
    const a = [btn('⇅ Balik', () => { flipped = !board.flip; board.setFlip(flipped); render(); })];
    if (you && !st.result && !waiting) {
      a.push(btn('🏳 Menyerah', () => confirm('Yakin menyerah?') && send({ type: 'resign' })));
      if (st.bot) a.push(btn('↩ Batalkan langkah', () => send({ type: 'takeback' })));
      else a.push(btn(st.drawOffer && st.drawOffer !== you ? '🤝 Terima seri' : st.drawOffer ? 'Menunggu jawaban…' : '🤝 Tawarkan seri', () => send({ type: 'draw' }), st.drawOffer && st.drawOffer !== you ? 'primary' : ''));
    }
    if (st.result) {
      if (you) a.push(btn(st.rematch && st.rematch !== you ? '🔁 Terima tanding ulang' : st.rematch ? 'Menunggu lawan…' : '🔁 Tanding ulang', () => send({ type: 'rematch' }), 'primary'));
      a.push(btn('🔍 Analisis', () => { store.set('cf_analyze', st.ucis); location.hash = '#/analysis'; }, 'wood'));
    }
    actions.replaceChildren(...a);
    const cells = [];
    st.moves.forEach((m, i) => { if (i % 2 === 0) cells.push(h('span', { class: 'muted' }, i / 2 + 1 + '.')); cells.push(h('span', { class: i === st.moves.length - 1 ? 'cur' : '' }, m)); });
    moves.replaceChildren(...cells); moves.scrollTop = 1e6;
    chatCard.style.display = !st.bot && you ? '' : 'none';
    Player.setShare(!st.bot && you ? t => ws.readyState === 1 && ws.send(JSON.stringify({ type: 'music', track: t })) : null);
    clocks();
  }
  function onState(s) {
    const prev = st; st = s; recv = performance.now();
    if (flipped === null || prev?.you !== s.you) { flipped = null; board.setFlip(s.you === 'b'); }
    board.set({ fen: s.fen, legal: s.legal, last: s.ucis.at(-1), check: s.check });
    if (prev && s.moves.length > prev.moves.length) Sound.forMove(prev.fen, s.fen, s.check, s.moves.at(-1));
    if (s.result && !endedShown) { endedShown = true; if (prev) { setTimeout(() => Sound.play('end'), 300); toast(s.result.reason); } }
    if (!s.result) endedShown = false;
    render();
  }
  function connect() {
    const q = new URLSearchParams({ token: tokens.get(id), name: store.get('cf_name', '') });
    ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/${id}?${q}`);
    let opened = false;
    ws.onopen = () => { opened = true; retry = 0; };
    ws.onmessage = e => {
      const d = JSON.parse(e.data);
      if (d.type === 'joined') tokens.set(id, d.token);
      else if (d.type === 'state') onState(d);
      else if (d.type === 'chat') { chat.append(h('div', {}, h('b', {}, d.from + ': '), d.text)); chat.scrollTop = 1e6; }
      else if (d.type === 'music') Player.remote(d.from, d.track);
      else if (d.type === 'error') toast(d.text);
    };
    ws.onclose = () => {
      if (closed) return;
      if (!opened && ++retry > 3) { status.textContent = 'Ruang tidak ditemukan atau server mati'; return; }
      status.textContent = 'Terputus, menyambung lagi…'; setTimeout(() => !closed && connect(), 1500);
    };
  }
  connect();
  return () => { closed = true; clearInterval(timer); ws.close(); Player.setShare(null); };
}

/* ───── Teka-teki ───── */
function puzzle(wanted) {
  let all = [], cur = null, ply = 0, data = null, alive = true;
  const solved = new Set(store.get('cf_solved', []));
  const boardEl = h('div'), board = new Board(boardEl, attempt);
  const title = h('h3', {}, 'Memuat…'), sub = h('p', { class: 'muted' }), list = h('div', { class: 'plist' });
  const filter = select([['', 'Semua tema'], ['Mat dalam 1', 'Mat dalam 1'], ['Mat dalam 2', 'Mat dalam 2'], ['Mat dalam 3', 'Mat dalam 3'], ['Menang materi', 'Menang materi']], '');
  filter.onchange = drawList;
  const prog = h('div', { class: 'muted' });
  view.replaceChildren(h('div', { class: 'game' }, h('div', { class: 'boardcol' }, h('div', { class: 'frame' }, boardEl)),
    h('div', { class: 'side' }, h('div', { class: 'card' }, title, sub, h('div', { class: 'row' },
      h('button', { onclick: hint }, '💡 Petunjuk'), h('button', { onclick: () => open(cur) }, '↺ Ulangi'), h('button', { class: 'primary', onclick: next }, 'Berikutnya →'))),
      h('div', { class: 'card' }, filter, prog, list))));
  function drawList() {
    const items = all.filter(p => !filter.value || p.theme === filter.value);
    prog.textContent = `Terpecahkan ${all.filter(p => solved.has(p.id)).length} / ${all.length}`;
    list.replaceChildren(...items.map(p => h('button', { class: p.id === cur ? 'on' : '', onclick: () => open(p.id) },
      h('span', {}, (solved.has(p.id) ? '✅ ' : '') + p.theme + ' #' + p.id.split('-').pop()), h('span', { class: 'muted' }, p.rating))));
  }
  function apply(v, extra = {}) { board.set({ fen: v.fen, legal: v.legal, last: v.last, check: v.check, ...extra }); }
  async function open(id) {
    if (!id) return;
    try {
      const v = await api('/api/puzzles/' + encodeURIComponent(id)); if (!alive) return;
      cur = id; ply = 0; data = v; board.setFlip(v.side === 'b'); apply(v);
      title.textContent = v.theme; sub.textContent = `${v.side === 'w' ? 'Putih' : 'Hitam'} melangkah · tingkat ${v.rating}`;
      drawList();
    } catch (e) { toast(e.message); }
  }
  async function attempt(uci) {
    const id = cur;
    try {
      const r = await api('/api/puzzles/' + encodeURIComponent(id), { ply, uci }); if (!alive || id !== cur) return;
      if (!r.correct) { Sound.play('bad'); sub.textContent = 'Belum tepat, coba lagi.'; return apply(data); }
      Sound.forMove(data.fen, r.mid.fen, r.mid.check);
      board.set({ fen: r.mid.fen, last: r.mid.last, check: r.mid.check, legal: [] });
      if (r.done) {
        solved.add(id); store.set('cf_solved', [...solved]); sub.textContent = '🎉 Benar! Teka-teki selesai.';
        setTimeout(() => Sound.play('good'), 250); drawList(); return;
      }
      sub.textContent = 'Benar, lanjutkan…';
      setTimeout(() => {
        if (!alive || id !== cur) return;
        Sound.forMove(r.mid.fen, r.next.fen, r.next.check);
        data = r.next; ply = r.next.ply; apply(data);
      }, 550);
    } catch (e) { toast(e.message); apply(data); }
  }
  async function hint() {
    if (!data || data.ply !== ply) return;
    try { const r = await api('/api/puzzles/' + encodeURIComponent(cur), { ply, hint: true }); apply(data, { hint: r.hint }); } catch (e) { toast(e.message); }
  }
  function next() {
    const items = all.filter(p => !filter.value || p.theme === filter.value);
    const i = items.findIndex(p => p.id === cur);
    const n = [...items.slice(i + 1), ...items.slice(0, i + 1)].find(p => !solved.has(p.id)) || items[(i + 1) % items.length];
    if (n) open(n.id);
  }
  api('/api/puzzles').then(l => {
    all = l; if (!alive) return;
    if (!all.length) { title.textContent = 'Belum ada teka-teki'; return; }
    const day = Math.floor(Date.now() / 864e5);
    open(all.some(p => p.id === wanted) ? wanted : (all.find(p => !solved.has(p.id)) || all[day % all.length]).id);
  }).catch(e => toast(e.message));
  return () => { alive = false; };
}

/* ───── Analisis ───── */
function analysis() {
  const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  let start = START, line = [], at = 0, alive = true, seq = 0, reviewing = false, gen = 0;
  const boardEl = h('div'), board = new Board(boardEl, play);
  const bar = h('i'), evalBar = h('div', { class: 'eval' }, bar);
  const score = h('h3', {}, '0.00'), lines = h('div', { class: 'muted' }), moves = h('div', { class: 'moves' }), summary = h('div');
  const progress = h('div', { class: 'bar' }, h('i'));
  const pgn = h('textarea', { rows: 4, placeholder: 'Tempel PGN atau FEN di sini' });
  const reviewBtn = h('button', { class: 'primary', onclick: review }, '🔍 Analisis seluruh partai');
  const nav = (t, fn, label) => h('button', { onclick: fn, 'aria-label': label }, t);
  view.replaceChildren(h('div', { class: 'game' },
    h('div', { class: 'boardcol' }, h('div', { class: 'evalwrap' }, evalBar, h('div', { class: 'frame' }, boardEl)),
      h('div', { class: 'row', style: 'justify-content:center;margin-top:10px' }, nav('⏮', () => go(0), 'Awal'), nav('◀', () => go(at - 1), 'Mundur'), nav('▶', () => go(at + 1), 'Maju'), nav('⏭', () => go(line.length), 'Akhir'),
        nav('⇅', () => { board.setFlip(!board.flip); evalBar.classList.toggle('flip', board.flip); }, 'Balik papan'))),
    h('div', { class: 'side' },
      h('div', { class: 'card' }, score, lines),
      h('div', { class: 'card' }, reviewBtn, progress, summary, moves),
      h('div', { class: 'card' }, pgn, h('div', { class: 'row' }, h('button', { onclick: importText }, 'Muat'),
        h('button', { onclick: () => { reset(START, []); } }, 'Papan baru'))))));

  const fenAt = i => i ? line[i - 1].fen : start;
  const fmt = (cp, mate) => mate != null ? `#${mate}` : (cp > 0 ? '+' : '') + (cp / 100).toFixed(2);
  const winP = v => v.mate != null ? (v.mate > 0 ? 100 : 0) : 100 / (1 + Math.exp(-0.00368208 * v.cp));
  function reset(fen, l) { gen++; start = fen; line = l; at = l.length; summary.replaceChildren(); progress.firstChild.style.width = 0; go(at); }
  async function go(i) {
    const prevAt = at; at = Math.max(0, Math.min(line.length, i));
    const mine = ++seq, fen = fenAt(at), last = at ? line[at - 1].uci : null;
    drawMoves();
    try {
      const p = await api('/api/position', { fen }); if (!alive || mine !== seq) return;
      board.set({ fen, legal: p.legal, last, check: p.check });
      if (at === prevAt + 1) Sound.forMove(fenAt(prevAt), fen, p.check, line[at - 1].san);
      score.textContent = 'Menganalisis…'; lines.replaceChildren();
      const e = await api('/api/eval', { fen, movetime: 700, lines: 3 }); if (!alive || mine !== seq) return;
      if (e.over) { score.textContent = p.mate ? 'Skakmat' : 'Seri'; bar.style.height = (p.mate ? (p.turn === 'w' ? 0 : 100) : 50) + '%'; return; }
      score.textContent = `${fmt(e.cp, e.mate)}  ·  terbaik: ${e.lines[0]?.san[0] ?? '-'}`;
      bar.style.height = winP(e) + '%';
      lines.replaceChildren(...e.lines.map(l => h('div', {}, h('b', {}, fmt(l.cp, l.mate) + ' '), l.san.join(' '))), h('div', {}, `Kedalaman ${e.lines[0]?.depth ?? 0}`));
      board.state.arrow = e.best; board.arrows();
    } catch (er) { if (alive && mine === seq) score.textContent = er.message; }
  }
  async function play(uci) {
    const g = gen, from = at;
    try {
      const p = await api('/api/position', { fen: fenAt(from), uci }); if (!alive || g !== gen || from !== at) return;
      if (line[from]?.uci !== uci) { line = [...line.slice(0, from), { uci, san: p.san, fen: p.fen }]; gen++; summary.replaceChildren(); }
      go(from + 1);
    } catch (e) { toast(e.message); }
  }
  function drawMoves() {
    const cells = [], blackFirst = start.split(' ')[1] === 'b', num = +start.split(' ')[5] || 1;
    line.forEach((m, i) => {
      const n = i + (blackFirst ? 1 : 0);
      if (n % 2 === 0) cells.push(h('span', { class: 'muted' }, num + n / 2 + '.'));
      else if (i === 0) cells.push(h('span', { class: 'muted' }, num + '.'), h('span', {}, '…'));
      cells.push(h('span', { 'data-i': i + 1, class: (i + 1 === at ? 'cur ' : '') + (m.kind ? 'k-' + m.kind[0] : ''), onclick: () => go(i + 1), title: m.kind?.[1] || '' }, m.san + (m.kind?.[2] || '')));
    });
    moves.replaceChildren(...cells);
    moves.querySelector('.cur')?.scrollIntoView({ block: 'nearest' });
  }
  async function review() {
    if (reviewing || !line.length) return line.length || toast('Belum ada langkah');
    reviewing = true; reviewBtn.disabled = true; const g = gen, evals = [];
    try {
      for (let i = 0; i <= line.length; i++) {
        evals.push(await api('/api/eval', { fen: fenAt(i), movetime: 200, lines: 1 }));
        if (!alive || g !== gen) return;
        progress.firstChild.style.width = (i + 1) / (line.length + 1) * 100 + '%';
      }
      const acc = { w: [], b: [] }, count = { w: {}, b: {} };
      line.forEach((m, i) => {
        const side = fenAt(i).split(' ')[1], a = evals[i], z = evals[i + 1];
        const value = e => e.over ? (e.cp > 0 ? 100 : e.cp < 0 ? 0 : 50) : winP(e);
        const loss = Math.max(0, (value(a) - value(z)) * (side === 'w' ? 1 : -1));
        m.kind = a.best === m.uci ? ['best', 'Terbaik', ' ★'] : loss >= 20 ? ['blun', 'Blunder', '??'] : loss >= 10 ? ['mist', 'Kesalahan', '?'] : loss >= 5 ? ['inac', 'Inakurasi', '?!'] : ['good', 'Bagus', ''];
        acc[side].push(Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * loss) - 3.1669)));
        count[side][m.kind[1]] = (count[side][m.kind[1]] || 0) + 1;
      });
      summary.replaceChildren(...['w', 'b'].map(s => h('p', {}, h('b', {}, `${s === 'w' ? 'Putih' : 'Hitam'}: akurasi ${acc[s].length ? (acc[s].reduce((x, y) => x + y) / acc[s].length).toFixed(1) : '-'}%`),
        h('br'), h('span', { class: 'muted' }, Object.entries(count[s]).map(([k, v]) => `${k} ${v}`).join(' · ')))));
      drawMoves();
    } catch (e) { toast(e.message); }
    finally { reviewing = false; reviewBtn.disabled = false; }
  }
  async function importText() {
    const t = pgn.value.trim(); if (!t) return;
    try {
      if (/^([pnbrqk1-8]+\/){7}[pnbrqk1-8]+ [wb] /i.test(t)) { await api('/api/position', { fen: t }); return reset(t, []); }
      const r = await api('/api/pgn', { pgn: t }); reset(r.start, r.moves); go(0);
    } catch (e) { toast(e.message); }
  }
  const key = e => {
    if (/TEXTAREA|INPUT|SELECT/.test(document.activeElement.tagName)) return;
    if (e.key === 'ArrowLeft') go(at - 1); if (e.key === 'ArrowRight') go(at + 1);
  };
  addEventListener('keydown', key);
  const passed = store.get('cf_analyze', null); store.set('cf_analyze', null);
  if (passed?.length) api('/api/pgn', { pgn: passed.join(' ') }).then(r => alive && reset(r.start, r.moves)).catch(e => toast(e.message));
  else go(0);
  return () => { alive = false; removeEventListener('keydown', key); };
}

/* ───── Router ───── */
function route() {
  cleanup(); cleanup = () => {};
  const [, page = '', arg = ''] = location.hash.split('/');
  document.querySelectorAll('[data-nav]').forEach(a => a.classList.toggle('on', a.dataset.nav === (page || 'home') || (page === 'room' && a.dataset.nav === 'home')));
  cleanup = (page === 'room' && arg ? room(arg) : page === 'puzzle' ? puzzle(arg) : page === 'analysis' ? analysis() : home()) || (() => {});
  scrollTo(0, 0);
}
document.getElementById('musicBtn').onclick = () => Player.toggleDock();
const muteBtn = document.getElementById('mute');
muteBtn.textContent = Sound.on ? '🔊' : '🔇';
muteBtn.onclick = () => muteBtn.textContent = Sound.toggle() ? '🔊' : '🔇';
api('/api/info').then(i => INFO = i).catch(() => toast('Server tidak bisa dihubungi')).finally(() => {
  Player.init(); addEventListener('hashchange', route); route();
});
