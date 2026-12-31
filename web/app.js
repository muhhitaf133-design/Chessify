'use strict';
/* Chessify Web App — UI bergaya Chess.com, tanpa emoji, dengan model SVG buatan sendiri. */
const view = document.getElementById('view');
let INFO = { bots: [], stockfish: true, activeRooms: 0, queuedPlayers: 0, puzzleCount: 80 };
let cleanup = () => {};

function h(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) n[k] = v;
    else if (k === 'class') n.className = v;
    else if (v !== false && v != null) n.setAttribute(k, v === true ? '' : v);
  }
  n.append(...kids.flat().filter(x => x != null && x !== false));
  return n;
}

function toast(msg) {
  const d = h('div', {}, msg);
  document.getElementById('toast').append(d);
  setTimeout(() => d.remove(), 3200);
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

const select = (opts, val) => h('select', {}, opts.map(([v, n]) => h('option', { value: v, selected: String(v) === String(val) }, n)));

function capturedEl(pieces, adv) {
  const row = h('span', { class: 'cap-row' });
  pieces.forEach(p => {
    const s = h('span', { class: 'cap-mini' });
    s.innerHTML = pieceSVG(p);
    row.append(s);
  });
  if (adv > 0) row.append(h('span', { class: 'muted', style: 'margin-left:4px;font-weight:700' }, '+' + adv));
  return row;
}

/* ───── Beranda / Play Hub ───── */
function home() {
  let mode = store.get('cf_mode', 'quick'); // quick | friend | bot
  let tc = store.get('cf_tc', '10+0');
  let bot = store.get('cf_bot', 'kuda');
  let searching = false, mmWs = null;

  const name = h('input', { maxlength: 20, placeholder: 'Nama pemain', value: store.get('cf_name', '') });
  const color = select([['r', 'Acak (Putih / Hitam)'], ['w', 'Putih'], ['b', 'Hitam']], 'r');
  const elo = h('input', { type: 'range', min: 1320, max: 3190, step: 10, value: 1700, oninput: () => eloTxt.textContent = elo.value });
  const eloTxt = h('b', {}, '1700');
  const eloRow = h('label', {}, 'Kekuatan Stockfish (Elo): ', eloTxt, elo);

  const previewEl = h('div');
  const previewBoard = new Board(previewEl, () => {});
  previewBoard.set({ fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1', last: 'e2e4', legal: [] });

  const tabsEl = h('div', { class: 'mode-tabs' });
  const panelBody = h('div', { class: 'card' });
  const botList = h('div', { class: 'bots' });
  const codeInp = h('input', { class: 'grow', placeholder: 'Masukkan kode ruang (6 karakter)', maxlength: 6, style: 'text-transform:uppercase' });

  const PRESETS = [
    ['1+0', '1 mnt', 'Bullet'],
    ['3+2', '3 | 2', 'Blitz'],
    ['5+0', '5 mnt', 'Blitz'],
    ['10+0', '10 mnt', 'Rapid'],
    ['15+10', '15 | 10', 'Rapid'],
    ['999+0', 'Cepat', 'Cocokkan semua'],
  ];
  const FRIEND_TC = [
    ['0+0', 'Tanpa jam'],
    ['3+2', '3 menit + 2 dtk'],
    ['5+0', '5 menit'],
    ['10+0', '10 menit'],
    ['15+10', '15 menit + 10 dtk'],
    ['30+0', '30 menit'],
  ];

  function stopSearch() {
    searching = false;
    if (mmWs) { try { mmWs.send(JSON.stringify({ type: 'cancel' })); mmWs.close(); } catch {} mmWs = null; }
  }

  function startMatchmaking() {
    stopSearch();
    store.set('cf_name', name.value);
    const [minutes, increment] = tc.split('+').map(Number);
    searching = true;
    let queueText = 'Menghubungkan ke antrean online...';
    const statusP = h('p', { class: 'muted', style: 'margin:8px 0 14px' }, queueText);
    panelBody.replaceChildren(
      h('div', { class: 'search-box' },
        h('h2', {}, h('span', { class: 'pulse' }), 'Mencari Lawan Online'),
        statusP,
        h('div', { class: 'pill', style: 'margin-bottom:14px' }, Icons.el('clock', 14), tc === '999+0' ? 'Semua kontrol waktu' : `Kontrol waktu ${tc.replace('+', ' | ')}`),
        h('div', {}, h('button', { class: 'danger', onclick: () => { stopSearch(); drawPanel(); } }, Icons.el('close', 15), 'Batalkan Pencarian'))
      )
    );
    const q = new URLSearchParams({
      name: name.value.trim(),
      minutes: String(isNaN(minutes) ? 10 : minutes),
      increment: String(isNaN(increment) ? 0 : increment),
      color: color.value,
    });
    mmWs = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/matchmaking?${q}`);
    mmWs.onmessage = e => {
      const d = JSON.parse(e.data);
      if (d.type === 'waiting') {
        statusP.textContent = `Menunggu lawan online yang cocok... (${d.queued} pemain dalam antrean)`;
      } else if (d.type === 'matched') {
        searching = false;
        tokens.set(d.roomId, d.token);
        toast(`Lawan ditemukan: ${d.opponent}`);
        mmWs.close(); mmWs = null;
        location.hash = '#/room/' + d.roomId;
      } else if (d.type === 'error') {
        toast(d.text);
        stopSearch();
        drawPanel();
      }
    };
    mmWs.onclose = () => {
      if (searching) {
        searching = false;
        toast('Koneksi antrean terputus');
        drawPanel();
      }
    };
  }

  async function createRoom(roomMode) {
    store.set('cf_name', name.value);
    const tcVal = roomMode === 'friend' ? friendTcSel.value : tc === '999+0' ? '10+0' : tc;
    const [minutes, increment] = tcVal.split('+').map(Number);
    try {
      const r = await api('/api/rooms', { mode: roomMode, name: name.value, color: color.value, minutes, increment, bot, elo: +elo.value });
      tokens.set(r.id, r.token);
      location.hash = '#/room/' + r.id;
    } catch (e) { toast(e.message); }
  }
  const friendTcSel = select(FRIEND_TC, '10+0');

  function drawBots() {
    botList.replaceChildren(...[...INFO.bots, { id: 'custom', name: 'Stockfish Kustom', elo: 'atur', desc: 'Atur rating Elo secara manual.' }].map(b =>
      h('button', { class: 'bot-card' + (b.id === bot ? ' on' : ''), onclick: () => { bot = b.id; store.set('cf_bot', bot); drawBots(); } },
        Icons.avatarEl(b.id, 38),
        h('div', { class: 'bot-meta' }, h('strong', {}, b.name), h('small', {}, `Elo ${b.elo} · ${b.desc}`)))));
    eloRow.style.display = bot === 'custom' ? '' : 'none';
  }

  function drawTabs() {
    const defs = [
      ['quick', 'globe', 'Main Online'],
      ['friend', 'users', 'Lawan Teman'],
      ['bot', 'bot', 'Lawan Bot'],
    ];
    tabsEl.replaceChildren(...defs.map(([id, ico, label]) =>
      h('button', { class: mode === id ? 'on' : '', onclick: () => { stopSearch(); mode = id; store.set('cf_mode', mode); drawTabs(); drawPanel(); } },
        Icons.el(ico, 16), label)));
  }

  function drawPanel() {
    if (searching) return;
    if (mode === 'quick') {
      const tcGrid = h('div', { class: 'tc-grid' }, ...PRESETS.map(([val, title, sub]) =>
        h('button', { class: 'tc-btn' + (tc === val ? ' on' : ''), onclick: () => { tc = val; store.set('cf_tc', tc); drawPanel(); } },
          h('strong', {}, title), h('small', {}, sub))));
      panelBody.replaceChildren(
        h('h2', {}, 'Main Online Langsung'),
        h('p', { class: 'muted', style: 'margin:0 0 12px' }, 'Cocokkan lawan secara otomatis tanpa perlu memasukkan kode ruang.'),
        h('label', {}, 'Nama Pemain', name),
        h('label', {}, 'Pilih Kontrol Waktu'),
        tcGrid,
        h('label', {}, 'Preferensi Sisi', color),
        h('button', { class: 'primary', style: 'width:100%;padding:12px', onclick: startMatchmaking }, Icons.el('globe', 18), 'Cari Lawan Online')
      );
    } else if (mode === 'friend') {
      panelBody.replaceChildren(
        h('h2', {}, 'Bermain Bersama Teman'),
        h('p', { class: 'muted', style: 'margin:0 0 12px' }, 'Buat ruang privat dengan kode 6 karakter atau gabung menggunakan kode teman.'),
        h('label', {}, 'Nama Pemain', name),
        h('label', {}, 'Kontrol Waktu', friendTcSel),
        h('label', {}, 'Sisi', color),
        h('button', { class: 'primary', style: 'width:100%;padding:11px', onclick: () => createRoom('friend') }, Icons.el('users', 17), 'Buat Ruang & Kode Undangan'),
        h('div', { style: 'border-top:1px solid var(--border);margin:14px 0;padding-top:14px' },
          h('label', {}, 'Gabung Ruang Teman'),
          h('form', { class: 'row', onsubmit: e => { e.preventDefault(); const c = codeInp.value.trim().toUpperCase(); if (c) location.hash = '#/room/' + c; } },
            codeInp, h('button', { type: 'submit' }, 'Gabung')))
      );
    } else {
      drawBots();
      panelBody.replaceChildren(
        h('h2', {}, 'Tantang Bot & Stockfish'),
        h('p', { class: 'muted', style: 'margin:0 0 12px' }, 'Pilih lawan komputer dari tingkat pemula hingga kekuatan penuh Stockfish.'),
        h('label', {}, 'Nama Pemain', name),
        botList,
        eloRow,
        h('label', {}, 'Sisi', color),
        h('button', { class: 'primary', style: 'width:100%;padding:12px', onclick: () => createRoom('bot') }, Icons.el('bot', 17), 'Mulai Melawan Bot')
      );
    }
  }

  drawTabs();
  drawPanel();

  view.replaceChildren(
    h('div', { class: 'play-hub' },
      h('div', { class: 'play-main' },
        h('div', { class: 'card' },
          h('div', { class: 'row', style: 'justify-content:space-between;margin-bottom:10px' },
            h('div', {}, h('h1', { style: 'margin:0' }, 'Chessify'), h('p', { class: 'muted', style: 'margin:2px 0 0' }, 'Bermain online, analisis Stockfish, teka-teki taktis, dan pelatih pribadi.')),
            h('div', { class: 'stat-strip' },
              h('span', { class: INFO.stockfish ? 'pill green' : 'pill amber' }, Icons.el(INFO.stockfish ? 'bolt' : 'alert', 13), INFO.stockfish ? 'Stockfish 19 Aktif' : 'Mode Cadangan'),
              h('span', { class: 'pill' }, Icons.el('users', 13), `${INFO.activeRooms || 0} ruang aktif`),
              INFO.queuedPlayers ? h('span', { class: 'pill green' }, `${INFO.queuedPlayers} antre online`) : ''
            )
          ),
          h('div', { class: 'boardcol', style: 'max-width:460px;margin:6px auto 0' },
            h('div', { class: 'pbar' }, Icons.avatarEl('opponent', 32), h('div', { class: 'pbar-meta' }, h('div', { class: 'pbar-name' }, 'Lawan Online / Bot'), h('div', { class: 'pbar-sub' }, 'Siap bertanding'))),
            h('div', { class: 'frame' }, previewEl),
            h('div', { class: 'pbar' }, Icons.avatarEl('player', 32), h('div', { class: 'pbar-meta' }, h('div', { class: 'pbar-name' }, store.get('cf_name', '') || 'Kamu'), h('div', { class: 'pbar-sub' }, 'Pembukaan e4')))
          )
        )
      ),
      h('div', { class: 'side' }, tabsEl, panelBody)
    )
  );
  return () => stopSearch();
}

/* ───── Ruang Permainan ───── */
function room(id) {
  id = id.toUpperCase();
  let ws, st = null, flipped = null, closed = false, recv = 0, retry = 0, endedShown = false, confirmResign = false;
  const boardEl = h('div'), board = new Board(boardEl, u => send({ type: 'move', uci: u }));
  const bars = [h('div', { class: 'pbar' }), h('div', { class: 'pbar' })];
  const statusBanner = h('div', { class: 'banner turn' }, 'Menghubungkan ke server...');
  const openingPill = h('div', { class: 'muted', style: 'font-size:12px;margin-top:6px' });
  const moves = h('div', { class: 'moves' }), actions = h('div', { class: 'row', style: 'margin-top:10px' });
  const invite = h('div', { class: 'card', style: 'display:none' });
  const chat = h('div', { class: 'chat' }), msg = h('input', { class: 'grow', maxlength: 200, placeholder: 'Tulis pesan ke lawan...' });
  const chatCard = h('div', { class: 'card' }, h('h3', {}, 'Obrolan Partai'), chat, h('form', { class: 'row', onsubmit: e => { e.preventDefault(); if (msg.value.trim()) send({ type: 'chat', text: msg.value }); msg.value = ''; } }, msg, h('button', {}, 'Kirim')));
  const send = o => ws?.readyState === 1 ? ws.send(JSON.stringify(o)) : toast('Belum tersambung');

  view.replaceChildren(h('div', { class: 'game' },
    h('div', { class: 'boardcol' }, bars[0], h('div', { class: 'frame' }, boardEl), bars[1]),
    h('div', { class: 'side' },
      h('div', { class: 'card' }, statusBanner, openingPill, actions),
      invite,
      h('div', { class: 'card' }, h('h3', {}, 'Notasi Langkah'), moves),
      chatCard)));

  const mmss = ms => ms < 20000 ? (ms / 1000).toFixed(1) : `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
  function clocks() {
    if (!st) return;
    const bottom = board.flip ? 1 : 0;
    [1 - bottom, bottom].forEach((i, k) => {
      const c = bars[k].querySelector('.clock'); if (!c || !st.clock) return;
      const active = st.running && st.turn === 'wb'[i];
      const left = Math.max(0, st.clock[i] - (active ? performance.now() - recv : 0));
      c.classList.toggle('active', active);
      c.classList.toggle('low', active && left < 20000);
      c.textContent = mmss(left);
    });
  }
  const timer = setInterval(clocks, 100);

  function render() {
    const you = st.you, bottom = board.flip ? 1 : 0;
    const mat = Board.material(st.fen);
    [1 - bottom, bottom].forEach((i, k) => {
      const p = st.players[i];
      const avId = p.bot ? (st.bot || 'custom') : (you === 'wb'[i] ? 'player' : 'opponent');
      const cap = i === 0 ? mat.capW : mat.capB;
      const adv = i === 0 ? Math.max(0, mat.diffW) : Math.max(0, -mat.diffW);
      bars[k].replaceChildren(
        Icons.avatarEl(avId, 36),
        h('div', { class: 'pbar-meta' },
          h('div', { class: 'pbar-name' }, h('span', { class: 'dot' + (p.online ? ' live' : '') }), p.taken ? p.name : 'Menunggu lawan...',
            you === 'wb'[i] ? h('span', { class: 'pill green' }, 'Kamu') : ''),
          h('div', { class: 'pbar-sub' }, i ? 'Hitam' : 'Putih', capturedEl(cap, adv))),
        st.clock ? h('span', { class: 'clock' }) : ''
      );
    });

    const waiting = !st.bot && st.players.some(p => !p.taken);
    if (st.result) {
      statusBanner.className = 'banner ok';
      statusBanner.replaceChildren(Icons.el('trophy', 16), `${st.result.score} — ${st.result.reason}`);
    } else if (waiting) {
      statusBanner.className = 'banner turn';
      statusBanner.replaceChildren(Icons.el('users', 16), 'Menunggu teman bergabung...');
    } else if (!you) {
      statusBanner.className = 'banner turn';
      statusBanner.textContent = 'Mode Penonton';
    } else if (st.turn === you) {
      statusBanner.className = 'banner ok';
      statusBanner.textContent = 'Giliran kamu melangkah';
    } else {
      statusBanner.className = 'banner turn';
      statusBanner.textContent = st.bot ? 'Lawan komputer sedang berpikir...' : 'Menunggu langkah lawan...';
    }

    openingPill.textContent = st.opening ? `${st.opening.eco} · ${st.opening.name}` : '';

    invite.style.display = waiting && you && !st.quick ? '' : 'none';
    const link = (INFO.publicUrl || location.origin) + '/#/room/' + id;
    invite.replaceChildren(
      h('h3', {}, 'Undang Teman'),
      h('div', { class: 'row', style: 'margin-bottom:8px' }, h('span', { class: 'pill green', style: 'font-size:15px;letter-spacing:1.5px' }, id), h('span', { class: 'muted' }, 'Kode ruang')),
      h('div', { class: 'row' },
        h('input', { class: 'grow', readonly: true, value: link, onclick: e => e.target.select() }),
        h('button', { class: 'primary', onclick: e => {
          const inp = e.currentTarget.previousSibling; inp.select();
          navigator.clipboard ? navigator.clipboard.writeText(link).then(() => toast('Tautan disalin')) : (document.execCommand('copy'), toast('Tautan disalin'));
        } }, Icons.el('copy', 15), 'Salin'))
    );

    const a = [h('button', { onclick: () => { flipped = !board.flip; board.setFlip(flipped); render(); } }, Icons.el('flip', 15), 'Balik')];
    if (you && !st.result && !waiting) {
      a.push(h('button', { class: confirmResign ? 'danger' : '', onclick: () => {
        if (!confirmResign) { confirmResign = true; render(); setTimeout(() => { confirmResign = false; if (st) render(); }, 3000); }
        else { confirmResign = false; send({ type: 'resign' }); }
      } }, Icons.el('resign', 15), confirmResign ? 'Konfirmasi Menyerah' : 'Menyerah'));
      if (st.bot) a.push(h('button', { onclick: () => send({ type: 'takeback' }) }, Icons.el('takeback', 15), 'Mundur'));
      else a.push(h('button', { class: st.drawOffer && st.drawOffer !== you ? 'primary' : '', onclick: () => send({ type: 'draw' }) },
        Icons.el('draw', 15), st.drawOffer && st.drawOffer !== you ? 'Terima Seri' : st.drawOffer ? 'Menunggu Seri...' : 'Tawarkan Seri'));
    }
    if (st.result) {
      if (you) a.push(h('button', { class: 'primary', onclick: () => send({ type: 'rematch' }) },
        Icons.el('rematch', 15), st.rematch && st.rematch !== you ? 'Terima Tanding Ulang' : st.rematch ? 'Menunggu Lawan...' : 'Tanding Ulang'));
      a.push(h('button', { onclick: () => { store.set('cf_analyze', { startFen: st.startFen || '', ucis: st.ucis }); location.hash = '#/analysis'; } }, Icons.el('analysis', 15), 'Analisis Partai'));
    }
    actions.replaceChildren(...a);

    const cells = [];
    st.moves.forEach((m, i) => {
      if (i % 2 === 0) cells.push(h('span', { class: 'muted' }, i / 2 + 1 + '.'));
      cells.push(h('span', { class: i === st.moves.length - 1 ? 'cur' : '' }, m));
    });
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
      if (!opened && ++retry > 3) { statusBanner.className = 'banner bad'; statusBanner.textContent = 'Ruang tidak ditemukan atau server terputus'; return; }
      statusBanner.className = 'banner turn'; statusBanner.textContent = 'Koneksi terputus, menyambung ulang...';
      setTimeout(() => !closed && connect(), 1500);
    };
  }
  connect();
  return () => { closed = true; clearInterval(timer); ws.close(); Player.setShare(null); };
}

/* ───── Teka-teki (Chess.com Puzzles style) ───── */
function puzzle(wanted) {
  let all = [], cur = null, ply = 0, data = null, alive = true, failedThis = false;
  const solved = new Set(store.get('cf_solved', []));
  let pRating = store.get('cf_puzzle_rating', 800);
  let streak = store.get('cf_puzzle_streak', 0);

  const boardEl = h('div'), board = new Board(boardEl, attempt);
  const turnBanner = h('div', { class: 'banner turn' }, 'Memuat teka-teki...');
  const coachNote = h('div', { class: 'coach-card', style: 'margin-top:10px;display:none' });
  const ratingVal = h('div', { class: 'acc-val', style: 'color:var(--green)' }, String(pRating));
  const streakVal = h('div', { class: 'acc-val' }, String(streak));
  const list = h('div', { class: 'plist' });
  const filter = select([['', 'Semua Tema'], ['Mat dalam 1', 'Mat dalam 1'], ['Mat dalam 2', 'Mat dalam 2'], ['Mat dalam 3', 'Mat dalam 3'], ['Menang materi', 'Menang materi']], '');
  filter.onchange = drawList;
  const prog = h('div', { class: 'muted', style: 'margin:8px 0' });
  const analyzeBtn = h('button', { style: 'display:none', onclick: () => {
    if (!data) return;
    store.set('cf_analyze', { startFen: data.startFen, ucis: [] });
    location.hash = '#/analysis';
  } }, Icons.el('analysis', 15), 'Buka di Analisis');

  view.replaceChildren(
    h('div', { class: 'game' },
      h('div', { class: 'boardcol' },
        turnBanner,
        h('div', { class: 'frame', style: 'margin-top:8px' }, boardEl),
        coachNote),
      h('div', { class: 'side' },
        h('div', { class: 'card' },
          h('div', { class: 'acc-grid', style: 'margin-top:0' },
            h('div', { class: 'acc-box' }, h('small', { class: 'muted' }, 'Rating Teka-teki'), ratingVal),
            h('div', { class: 'acc-box' }, h('small', { class: 'muted' }, 'Beruntun'), streakVal)),
          h('div', { class: 'row' },
            h('button', { onclick: hint }, Icons.el('hint', 15), 'Petunjuk'),
            h('button', { onclick: () => open(cur) }, Icons.el('retry', 15), 'Ulangi'),
            h('button', { class: 'primary', onclick: next }, Icons.el('next', 15), 'Berikutnya'),
            analyzeBtn)),
        h('div', { class: 'card' }, h('h3', {}, 'Daftar Teka-teki'), filter, prog, list))));

  function drawList() {
    const items = all.filter(p => !filter.value || p.theme === filter.value);
    prog.textContent = `Terpecahkan ${all.filter(p => solved.has(p.id)).length} dari ${all.length} teka-teki`;
    list.replaceChildren(...items.map(p => h('button', { class: p.id === cur ? 'on' : '', onclick: () => open(p.id) },
      h('span', { class: 'row', style: 'gap:6px' }, solved.has(p.id) ? Icons.el('check', 14) : Icons.el('target', 14), `${p.theme} #${p.id.split('-').pop()}`),
      h('span', { class: 'muted' }, p.rating))));
  }

  function apply(v, extra = {}) { board.set({ fen: v.fen, legal: v.legal, last: v.last, check: v.check, ...extra }); }

  async function open(id) {
    if (!id) return;
    try {
      const v = await api('/api/puzzles/' + encodeURIComponent(id)); if (!alive) return;
      cur = id; ply = 0; data = v; failedThis = false;
      analyzeBtn.style.display = 'none'; coachNote.style.display = 'none';
      board.setFlip(v.side === 'b'); apply(v);
      turnBanner.className = 'banner turn';
      turnBanner.replaceChildren(Icons.el('target', 16), `${v.theme} · ${v.side === 'w' ? 'Putih' : 'Hitam'} Melangkah (Tingkat ${v.rating})`);
      drawList();
    } catch (e) { toast(e.message); }
  }

  async function attempt(uci) {
    const id = cur;
    try {
      const r = await api('/api/puzzles/' + encodeURIComponent(id), { ply, uci }); if (!alive || id !== cur) return;
      if (!r.correct) {
        Sound.play('bad');
        if (!failedThis) {
          failedThis = true; streak = 0; pRating = Math.max(400, pRating - 10);
          store.set('cf_puzzle_streak', streak); store.set('cf_puzzle_rating', pRating);
          ratingVal.textContent = String(pRating); streakVal.textContent = '0';
        }
        turnBanner.className = 'banner bad';
        turnBanner.replaceChildren(Icons.el('close', 16), 'Langkah belum tepat. Periksa ancaman atau coba lagi.');
        return apply(data);
      }
      Sound.forMove(data.fen, r.mid.fen, r.mid.check, r.san);
      board.set({ fen: r.mid.fen, last: r.mid.last, check: r.mid.check, legal: [], badge: { sq: uci.slice(2, 4), kind: 'best' } });
      if (r.done) {
        if (!solved.has(id) && !failedThis) {
          pRating += 14; streak += 1;
        } else if (!failedThis) {
          streak += 1;
        }
        solved.add(id);
        store.set('cf_solved', [...solved]);
        store.set('cf_puzzle_rating', pRating);
        store.set('cf_puzzle_streak', streak);
        ratingVal.textContent = String(pRating); streakVal.textContent = String(streak);
        turnBanner.className = 'banner ok';
        turnBanner.replaceChildren(Icons.el('check', 16), `Teka-teki selesai! (${r.san || uci})`);
        analyzeBtn.style.display = '';
        setTimeout(() => Sound.play('good'), 240);
        drawList();
        return;
      }
      turnBanner.className = 'banner ok';
      turnBanner.replaceChildren(Icons.el('check', 16), `${r.san} tepat, lanjutkan kombinasi...`);
      setTimeout(() => {
        if (!alive || id !== cur) return;
        Sound.forMove(r.mid.fen, r.next.fen, r.next.check);
        data = r.next; ply = r.next.ply; apply(data);
      }, 520);
    } catch (e) { toast(e.message); apply(data); }
  }

  async function hint() {
    if (!data || data.ply !== ply) return;
    try {
      const r = await api('/api/puzzles/' + encodeURIComponent(cur), { ply, hint: true });
      apply(data, { hint: r.hint });
      const c = await api('/api/coach', { fen: data.fen, movetime: 300 });
      if (!alive) return;
      coachNote.style.display = '';
      coachNote.replaceChildren(Icons.avatarEl('coach', 36),
        h('div', { class: 'coach-body' },
          h('div', { class: 'coach-head' }, 'Saran Pelatih'),
          h('div', { class: 'coach-text' }, c.coaching?.hints?.[0] || `Perhatikan perwira di petak ${r.hint}.`)));
    } catch (e) { toast(e.message); }
  }

  function next() {
    const items = all.filter(p => !filter.value || p.theme === filter.value);
    const i = items.findIndex(p => p.id === cur);
    const n = [...items.slice(i + 1), ...items.slice(0, i + 1)].find(p => !solved.has(p.id)) || items[(i + 1) % items.length];
    if (n) open(n.id);
  }

  api('/api/puzzles').then(l => {
    all = l; if (!alive) return;
    if (!all.length) { turnBanner.textContent = 'Belum ada teka-teki'; return; }
    const day = Math.floor(Date.now() / 864e5);
    open(all.some(p => p.id === wanted) ? wanted : (all.find(p => !solved.has(p.id)) || all[day % all.length]).id);
  }).catch(e => toast(e.message));
  return () => { alive = false; };
}

/* ───── Analisis Partai (Chess.com Game Review) ───── */
function analysis() {
  const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  let start = START, line = [], at = 0, alive = true, seq = 0, reviewing = false, gen = 0, retryMode = false;

  const boardEl = h('div'), board = new Board(boardEl, play);
  const barFill = h('i'), evalTop = h('span', { class: 'eval-num' }, ''), evalBot = h('span', { class: 'eval-num w-side' }, '0.0');
  const evalBar = h('div', { class: 'eval' }, evalTop, evalBot, barFill);
  const score = h('h2', { style: 'margin:0' }, '0.00'), openingEl = h('span', { class: 'pill' }, 'Posisi Awal');
  const linesEl = h('div', { style: 'margin-top:8px' }), moves = h('div', { class: 'moves' }), summary = h('div');
  const graphSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  graphSvg.setAttribute('class', 'eval-graph'); graphSvg.setAttribute('viewBox', '0 0 320 76');
  graphSvg.style.display = 'none';

  const coachCard = h('div', { class: 'coach-card' });
  const progress = h('div', { class: 'bar', style: 'display:none' }, h('i'));
  const pgn = h('textarea', { rows: 3, placeholder: 'Tempel PGN atau FEN di sini...' });
  const reviewBtn = h('button', { class: 'primary', style: 'width:100%', onclick: review }, Icons.el('analysis', 16), 'Analisis Partai Lengkap (Chess.com)');
  const nav = (ico, fn, label) => h('button', { class: 'icon', onclick: fn, 'aria-label': label, title: label }, Icons.el(ico, 16));

  view.replaceChildren(
    h('div', { class: 'game' },
      h('div', { class: 'boardcol' },
        h('div', { class: 'evalwrap' }, evalBar, h('div', { class: 'frame' }, boardEl)),
        h('div', { class: 'row', style: 'justify-content:center;margin-top:10px' },
          nav('first', () => go(0), 'Awal'),
          nav('prev', () => go(at - 1), 'Mundur'),
          nav('next', () => go(at + 1), 'Maju'),
          nav('last', () => go(line.length), 'Akhir'),
          nav('flip', () => { board.setFlip(!board.flip); evalBar.classList.toggle('flip', board.flip); }, 'Balik papan'))),
      h('div', { class: 'side' },
        h('div', { class: 'card' },
          h('div', { class: 'row', style: 'justify-content:space-between' }, score, openingEl),
          linesEl),
        coachCard,
        h('div', { class: 'card' }, reviewBtn, progress, graphSvg, summary, h('h3', { style: 'margin-top:10px' }, 'Daftar Langkah'), moves),
        h('div', { class: 'card' },
          h('h3', {}, 'Muat Partai (PGN / FEN)'),
          pgn,
          h('div', { class: 'row', style: 'margin-top:8px' },
            h('button', { class: 'primary', onclick: importText }, 'Muat'),
            h('button', { onclick: () => reset(START, []) }, 'Papan Baru'))))));

  const fenAt = i => i ? line[i - 1].fen : start;
  const ucisTo = i => line.slice(0, i).map(m => m.uci);
  const fmt = (cp, mate) => mate != null ? `M${Math.abs(mate)}` : (cp > 0 ? '+' : '') + ((cp || 0) / 100).toFixed(2);
  const fmtShort = (cp, mate) => mate != null ? `M${Math.abs(mate)}` : ((Math.abs(cp || 0) / 100).toFixed(1));
  const winP = v => v.mate != null ? (v.mate > 0 ? 100 : 0) : 100 / (1 + Math.exp(-0.00368208 * (v.cp || 0)));

  function updateEvalBar(cp, mate, over, turn) {
    let wp = over ? (cp > 0 ? 100 : cp < 0 ? 0 : 50) : winP({ cp, mate });
    barFill.style.height = wp + '%';
    const whiteAdv = mate != null ? mate > 0 : (cp || 0) >= 0;
    const label = over ? (cp === 0 ? '1/2' : (cp > 0 ? '1-0' : '0-1')) : fmtShort(cp, mate);
    evalTop.textContent = !whiteAdv ? label : '';
    evalBot.textContent = whiteAdv ? label : '';
  }

  function renderCoachForMove(idx, evalData) {
    const curMove = idx > 0 ? line[idx - 1] : null;
    if (retryMode && curMove && idx > 0) {
      coachCard.className = 'coach-card tone-warn';
      coachCard.replaceChildren(Icons.avatarEl('coach', 38),
        h('div', { class: 'coach-body' },
          h('div', { class: 'coach-head' }, 'Mode Coba Ulang'),
          h('div', { class: 'coach-text' }, `Cari langkah yang lebih baik menggantikan ${curMove.san}. Mainkan langsung di papan.`),
          h('div', { class: 'row', style: 'margin-top:8px' },
            h('button', { onclick: () => { retryMode = false; go(idx); } }, 'Batal'))));
      return;
    }
    if (curMove?.review) {
      const rv = curMove.review;
      const tone = rv.kind === 'brilliant' ? 'tone-brilliant' : (rv.kind === 'blunder' || rv.kind === 'mistake' || rv.kind === 'miss') ? 'tone-bad' : (rv.kind === 'inaccuracy') ? 'tone-warn' : '';
      const badKind = ['inaccuracy', 'mistake', 'miss', 'blunder'].includes(rv.kind);
      coachCard.className = 'coach-card ' + tone;
      coachCard.replaceChildren(
        Icons.avatarEl('coach', 38),
        h('div', { class: 'coach-body' },
          h('div', { class: 'coach-head' }, Icons.badgeEl(rv.kind, 20), `${curMove.san} — ${rv.label}`),
          h('div', { class: 'coach-text' }, rv.explanation),
          badKind && rv.bestUci ? h('div', { class: 'row', style: 'margin-top:8px' },
            h('button', { class: 'primary', onclick: () => { retryMode = true; go(idx - 1); } }, Icons.el('retry', 14), 'Coba Langkah Lebih Baik')) : '')
      );
      return;
    }
    coachCard.className = 'coach-card';
    const bestSan = evalData?.lines?.[0]?.san?.[0];
    coachCard.replaceChildren(
      Icons.avatarEl('coach', 38),
      h('div', { class: 'coach-body' },
        h('div', { class: 'coach-head' }, 'Pelatih Analisis'),
        h('div', { class: 'coach-text' }, evalData?.over ? 'Partai telah berakhir pada posisi ini.'
          : bestSan ? `Langkah terbaik menurut Stockfish adalah ${bestSan}. Klik "Analisis Partai Lengkap" untuk penilaian seluruh langkah.`
          : 'Mengevaluasi posisi bersama Stockfish...')));
  }

  function reset(fen, l) {
    gen++; start = fen; line = l; at = l.length; retryMode = false;
    summary.replaceChildren(); graphSvg.style.display = 'none'; progress.style.display = 'none'; progress.firstChild.style.width = '0%';
    go(at);
  }

  async function go(i) {
    const prevAt = at; at = Math.max(0, Math.min(line.length, i));
    const mine = ++seq, fen = fenAt(at), last = at ? line[at - 1].uci : null;
    const curBadge = at && line[at - 1].review ? { sq: line[at - 1].uci.slice(2, 4), kind: line[at - 1].review.kind } : null;
    drawMoves();
    drawGraph();
    try {
      const p = await api('/api/position', { fen }); if (!alive || mine !== seq) return;
      board.set({ fen, legal: p.legal, last, check: p.check, badge: curBadge });
      if (at === prevAt + 1) Sound.forMove(fenAt(prevAt), fen, p.check, line[at - 1].san);
      score.textContent = 'Menganalisis...'; linesEl.replaceChildren();
      renderCoachForMove(at, null);
      const e = await api('/api/eval', { fen, ucis: ucisTo(at), movetime: 650, lines: 3 }); if (!alive || mine !== seq) return;
      if (e.opening) openingEl.textContent = `${e.opening.eco} · ${e.opening.name}`;
      else if (at === 0) openingEl.textContent = 'Posisi Awal';
      updateEvalBar(e.cp, e.mate, e.over, p.turn);
      if (e.over) {
        score.textContent = p.mate ? 'Skakmat' : 'Seri';
        renderCoachForMove(at, e);
        return;
      }
      score.textContent = `${fmt(e.cp, e.mate)}  ·  Terbaik: ${e.bestSan ?? '-'}`;
      linesEl.replaceChildren(
        ...e.lines.map(l => h('div', { class: 'pv-line' },
          h('span', { class: 'pv-score ' + ((l.mate ? l.mate > 0 : (l.cp || 0) >= 0) ? 'pos' : 'neg') }, fmt(l.cp, l.mate)),
          h('span', { style: 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, l.san.join(' ')))),
        h('div', { class: 'muted', style: 'font-size:12px;margin-top:4px' }, `Kedalaman Stockfish: ${e.lines[0]?.depth ?? 0}`)
      );
      board.state.arrow = retryMode ? null : e.best; board.arrows();
      renderCoachForMove(at, e);
    } catch (er) { if (alive && mine === seq) score.textContent = er.message; }
  }

  async function play(uci) {
    const g = gen, from = at;
    try {
      const p = await api('/api/position', { fen: fenAt(from), uci }); if (!alive || g !== gen || from !== at) return;
      if (retryMode) {
        retryMode = false;
        const c = await api('/api/coach', { fen: p.fen, before_fen: fenAt(from), played_uci: uci, ucis: ucisTo(from) });
        if (!alive) return;
        const rv = c.moveReview;
        toast(rv ? `${rv.label}: ${rv.explanation}` : `Dimainkan: ${p.san}`);
      }
      if (line[from]?.uci !== uci) {
        line = [...line.slice(0, from), { uci, san: p.san, fen: p.fen }];
        gen++; summary.replaceChildren(); graphSvg.style.display = 'none';
      }
      go(from + 1);
    } catch (e) { toast(e.message); }
  }

  function drawMoves() {
    const cells = [], blackFirst = start.split(' ')[1] === 'b', num = +start.split(' ')[5] || 1;
    line.forEach((m, i) => {
      const n = i + (blackFirst ? 1 : 0);
      if (n % 2 === 0) cells.push(h('span', { class: 'muted' }, num + n / 2 + '.'));
      else if (i === 0) cells.push(h('span', { class: 'muted' }, num + '.'), h('span', {}, '...'));
      const cls = (i + 1 === at ? 'cur ' : '') + (m.review ? 'k-' + m.review.kind : '');
      cells.push(h('span', { 'data-i': i + 1, class: cls, onclick: () => { retryMode = false; go(i + 1); }, title: m.review?.label || '' },
        m.review ? Icons.badgeEl(m.review.kind, 15) : '', m.san));
    });
    moves.replaceChildren(...cells);
    moves.querySelector('.cur')?.scrollIntoView({ block: 'nearest' });
  }

  function drawGraph() {
    if (!line.length || !line.some(m => m.wp != null)) { graphSvg.style.display = 'none'; return; }
    graphSvg.style.display = 'block';
    const W = 320, H = 76, pts = [50, ...line.map(m => m.wp ?? 50)];
    const step = W / Math.max(1, pts.length - 1);
    const coords = pts.map((wp, i) => [i * step, H - (wp / 100) * H]);
    const poly = `0,${H} ` + coords.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ') + ` ${W},${H}`;
    const cx = (at * step).toFixed(1);
    const dots = line.map((m, i) => {
      const k = m.review?.kind;
      if (!['brilliant', 'great', 'mistake', 'miss', 'blunder'].includes(k)) return '';
      const col = Icons.BADGE_META[k].color;
      const [x, y] = coords[i + 1];
      return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.2" fill="${col}" stroke="#1e1c19" stroke-width="1"/>`;
    }).join('');
    graphSvg.innerHTML = `<rect width="${W}" height="${H}" fill="#1f1d1a"/><polygon points="${poly}" fill="#e8e5de" opacity="0.88"/><line x1="0" y1="${H / 2}" x2="${W}" y2="${H / 2}" stroke="#666" stroke-dasharray="3 3" stroke-width="0.8"/><line x1="${cx}" y1="0" x2="${cx}" y2="${H}" stroke="#81b64c" stroke-width="1.8"/>${dots}`;
    graphSvg.onclick = ev => {
      const r = graphSvg.getBoundingClientRect();
      const idx = Math.round(((ev.clientX - r.left) / r.width) * (pts.length - 1));
      go(idx);
    };
  }

  function classifyMove(m, i, a, z, side) {
    const val = e => e.over ? (e.cp > 0 ? 100 : e.cp < 0 ? 0 : 50) : winP(e);
    const wa = val(a), wz = val(z);
    const loss = Math.max(0, (wa - wz) * (side === 'w' ? 1 : -1));
    const oppHadMate = a.mate != null && ((side === 'w' && a.mate > 0) || (side === 'b' && a.mate < 0));
    const second = a.lines?.[1];
    const gap = second ? Math.abs(wa - winP(second)) : 0;

    let kind = 'good', label = 'Bagus', explanation = `${m.san} menjaga posisi tetap stabil.`;
    if (z.inBook || (i < 10 && a.inBook && loss <= 3.5)) {
      kind = 'book'; label = 'Langkah Teori';
      explanation = z.opening ? `Masuk jalur ${z.opening.name}.` : `${m.san} merupakan langkah pembukaan standar.`;
    } else if (a.best === m.uci) {
      if (gap >= 11 && !oppHadMate) {
        kind = 'great'; label = 'Langkah Hebat';
        explanation = `${m.san} adalah satu-satunya langkah terkuat; pilihan lain jauh lebih lemah.`;
      } else {
        kind = 'best'; label = 'Terbaik';
        explanation = `${m.san} merupakan langkah terbaik pilihan Stockfish.`;
      }
    } else if (loss <= 2.0) {
      kind = 'excellent'; label = 'Sangat Bagus';
      explanation = `${m.san} hampir sekuat langkah terbaik ${a.bestSan || ''}.`;
    } else if (loss <= 5.0) {
      kind = 'good'; label = 'Bagus';
      explanation = `${m.san} pilihan yang baik, meski ${a.bestSan || 'langkah mesin'} sedikit lebih akurat.`;
    } else if (loss <= 10.0) {
      kind = 'inaccuracy'; label = 'Kurang Akurat';
      explanation = `${m.san} sedikit melepaskan kontrol. Pertimbangkan ${a.bestSan || '-'}.`;
    } else if (loss <= 20.0) {
      if (oppHadMate || (side === 'w' ? wa >= 70 && wz >= 48 : wa <= 30 && wz <= 52)) {
        kind = 'miss'; label = 'Terlewat';
        explanation = `${m.san} melewatkan peluang besar. Seharusnya ${a.bestSan || '-'}.`;
      } else {
        kind = 'mistake'; label = 'Kesalahan';
        explanation = `${m.san} memberi keuntungan nyata bagi lawan. Langkah terbaik adalah ${a.bestSan || '-'}.`;
      }
    } else {
      kind = 'blunder'; label = 'Blunder';
      explanation = `${m.san} kesalahan fatal yang mengubah evaluasi secara drastis. Seharusnya ${a.bestSan || '-'}.`;
    }

    // Deteksi pengorbanan brilian sederhana dari materi papan.
    const matA = Board.material(fenAt(i)), matZ = Board.material(fenAt(i + 1));
    const matLoss = side === 'w' ? (matA.diffW - matZ.diffW) : (matZ.diffW - matA.diffW);
    if (matLoss >= 2 && loss <= 2.5 && kind !== 'book' && (side === 'w' ? wz >= 46 : wz <= 54)) {
      kind = 'brilliant'; label = 'Brilian';
      explanation = `${m.san} adalah pengorbanan taktis luar biasa yang mempertahankan keunggulan.`;
    }

    return { kind, label, explanation, loss, bestUci: a.best, bestSan: a.bestSan, wp: wz };
  }

  async function review() {
    if (reviewing || !line.length) return line.length || toast('Belum ada langkah untuk dianalisis');
    reviewing = true; reviewBtn.disabled = true; progress.style.display = 'block';
    const g = gen, evals = [];
    try {
      for (let i = 0; i <= line.length; i++) {
        evals.push(await api('/api/eval', { fen: fenAt(i), ucis: ucisTo(i), movetime: 200, lines: 2 }));
        if (!alive || g !== gen) return;
        progress.firstChild.style.width = ((i + 1) / (line.length + 1) * 100) + '%';
      }
      const acc = { w: [], b: [] };
      const count = { w: {}, b: {} };
      line.forEach((m, i) => {
        const side = fenAt(i).split(' ')[1];
        const rv = classifyMove(m, i, evals[i], evals[i + 1], side);
        m.review = rv;
        m.wp = rv.wp;
        acc[side].push(Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * rv.loss) - 3.1669)));
        count[side][rv.kind] = (count[side][rv.kind] || 0) + 1;
      });
      const avg = arr => arr.length ? arr.reduce((x, y) => x + y, 0) / arr.length : 0;
      const accW = avg(acc.w), accB = avg(acc.b);
      const estElo = a => Math.round(400 + (a / 100) * 2100);
      const ORDER = [
        ['brilliant', 'Brilian'], ['great', 'Hebat'], ['best', 'Terbaik'], ['excellent', 'Sangat Bagus'],
        ['good', 'Bagus'], ['book', 'Teori'], ['inaccuracy', 'Kurang Akurat'], ['mistake', 'Kesalahan'],
        ['miss', 'Terlewat'], ['blunder', 'Blunder']
      ];
      summary.replaceChildren(
        h('div', { class: 'acc-grid' },
          h('div', { class: 'acc-box w' }, h('small', { class: 'muted' }, 'Akurasi Putih'), h('div', { class: 'acc-val' }, acc.w.length ? accW.toFixed(1) + '%' : '-'), h('small', { class: 'muted' }, acc.w.length ? `Perkiraan Elo ${estElo(accW)}` : '')),
          h('div', { class: 'acc-box b' }, h('small', { class: 'muted' }, 'Akurasi Hitam'), h('div', { class: 'acc-val' }, acc.b.length ? accB.toFixed(1) + '%' : '-'), h('small', { class: 'muted' }, acc.b.length ? `Perkiraan Elo ${estElo(accB)}` : ''))),
        h('div', { class: 'class-table' },
          ...ORDER.map(([k, lbl]) => h('div', { class: 'class-row' },
            h('span', { class: 'cnt' }, String(count.w[k] || 0)),
            h('span', { class: 'lbl' }, lbl),
            h('span', { class: 'cnt' }, String(count.b[k] || 0)),
            Icons.badgeEl(k, 18))))
      );
      drawMoves();
      drawGraph();
      go(at);
    } catch (e) { toast(e.message); }
    finally { reviewing = false; reviewBtn.disabled = false; progress.style.display = 'none'; }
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
    if (e.key === 'ArrowLeft') go(at - 1);
    else if (e.key === 'ArrowRight') go(at + 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(line.length);
  };
  addEventListener('keydown', key);

  const passed = store.get('cf_analyze', null); store.set('cf_analyze', null);
  if (passed) {
    if (Array.isArray(passed) && passed.length) {
      api('/api/pgn', { pgn: passed.join(' ') }).then(r => alive && reset(r.start, r.moves)).catch(e => toast(e.message));
    } else if (passed.ucis?.length) {
      const hdr = passed.startFen ? `[FEN "${passed.startFen}"]\n` : '';
      api('/api/pgn', { pgn: hdr + passed.ucis.join(' ') }).then(r => alive && reset(r.start, r.moves)).catch(e => toast(e.message));
    } else if (passed.startFen) {
      reset(passed.startFen, []);
    } else go(0);
  } else go(0);

  return () => { alive = false; removeEventListener('keydown', key); };
}

/* ───── Pelatih Interaktif (Chessify Coach) ───── */
function coachPage() {
  const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  let fen = START, startFen = START, history = [], ucis = [], alive = true, busy = false, hintLevel = 0, lastCoach = null;
  let mySide = 'w', botElo = 1350, drills = [], curDrill = null;

  const boardEl = h('div'), board = new Board(boardEl, onPlayerMove);
  const topBar = h('div', { class: 'pbar' }), botBar = h('div', { class: 'pbar' });
  const coachBox = h('div', { class: 'coach-card' });
  const drillList = h('div', { class: 'plist' });
  const sideSel = select([['w', 'Main sebagai Putih'], ['b', 'Main sebagai Hitam']], 'w');
  const eloSel = select([['1000', 'Pemula (1000)'], ['1350', 'Menengah (1350)'], ['1700', 'Lanjutan (1700)'], ['2100', 'Master (2100)']], '1350');
  const retryBtn = h('button', { class: 'primary', style: 'display:none', onclick: undoLast }, Icons.el('retry', 15), 'Ulangi Langkah');
  const hintBtn = h('button', { onclick: askHint }, Icons.el('hint', 15), 'Tanya Pelatih');
  const movesEl = h('div', { class: 'moves' });

  view.replaceChildren(
    h('div', { class: 'game' },
      h('div', { class: 'boardcol' },
        topBar,
        h('div', { class: 'frame' }, boardEl),
        botBar),
      h('div', { class: 'side' },
        coachBox,
        h('div', { class: 'card' },
          h('h3', {}, 'Kontrol Sesi Pelatih'),
          h('div', { class: 'row' }, h('div', { class: 'grow' }, sideSel), h('div', { class: 'grow' }, eloSel)),
          h('div', { class: 'row', style: 'margin-top:8px' },
            hintBtn,
            retryBtn,
            h('button', { onclick: () => startPosition(START, mySide, null) }, Icons.el('rematch', 15), 'Ulang Baru'),
            h('button', { onclick: () => { store.set('cf_analyze', { startFen, ucis }); location.hash = '#/analysis'; } }, Icons.el('analysis', 15), 'Analisis'))),
        h('div', { class: 'card' }, h('h3', {}, 'Notasi Sesi'), movesEl),
        h('div', { class: 'card' }, h('h3', {}, 'Program Latihan Terpandu'), drillList))));

  function renderBars() {
    const mat = Board.material(fen);
    const oppSide = mySide === 'w' ? 'b' : 'w';
    const topIs = board.flip ? mySide : oppSide;
    const botIs = board.flip ? oppSide : mySide;
    const drawB = (el, side) => {
      const isMe = side === mySide;
      const cap = side === 'w' ? mat.capW : mat.capB;
      const adv = side === 'w' ? Math.max(0, mat.diffW) : Math.max(0, -mat.diffW);
      el.replaceChildren(
        Icons.avatarEl(isMe ? 'player' : 'coach', 36),
        h('div', { class: 'pbar-meta' },
          h('div', { class: 'pbar-name' }, isMe ? (store.get('cf_name', '') || 'Kamu') : `Pelatih (Elo ${botElo})`),
          h('div', { class: 'pbar-sub' }, side === 'w' ? 'Putih' : 'Hitam', capturedEl(cap, adv))));
    };
    drawB(topBar, topIs);
    drawB(botBar, botIs);
  }

  function renderCoach(headline, text, tone = '', badgeKind = null, extra = null) {
    coachBox.className = 'coach-card ' + tone;
    coachBox.replaceChildren(
      Icons.avatarEl('coach', 42),
      h('div', { class: 'coach-body' },
        h('div', { class: 'coach-head' }, badgeKind ? Icons.badgeEl(badgeKind, 18) : '', headline),
        h('div', { class: 'coach-text' }, text),
        extra ? h('div', { class: 'muted', style: 'margin-top:6px;font-size:12px' }, extra) : ''));
  }

  function drawMoves() {
    const cells = [];
    history.forEach((m, i) => {
      if (i % 2 === 0) cells.push(h('span', { class: 'muted' }, i / 2 + 1 + '.'));
      cells.push(h('span', { class: i === history.length - 1 ? 'cur' : '' }, m.san));
    });
    movesEl.replaceChildren(...cells);
    movesEl.scrollTop = 1e6;
  }

  async function syncBoard(allowMove = true) {
    const p = await api('/api/position', { fen });
    if (!alive) return p;
    const turn = fen.split(' ')[1];
    board.set({ fen, legal: allowMove && !p.over && turn === mySide ? p.legal : [], last: ucis.at(-1), check: p.check });
    renderBars();
    drawMoves();
    return p;
  }

  async function botReply() {
    const p = await api('/api/position', { fen });
    if (!alive || p.over) {
      if (p.over) renderCoach('Sesi Selesai', p.mate ? 'Permainan berakhir dengan skakmat.' : 'Permainan berakhir seri.', 'tone-brilliant');
      return;
    }
    busy = true;
    const c = await api('/api/coach', { fen, ucis, movetime: 400 });
    if (!alive) return;
    // Gunakan langkah terbaik/variatif sesuai level pelatihan.
    const lines = c.eval?.lines || [];
    const pick = botElo < 1200 && lines.length > 1 ? lines[Math.floor(Math.random() * Math.min(2, lines.length))] : lines[0];
    const replyUci = pick?.uci || c.eval?.bestUci;
    if (replyUci) {
      const prevFen = fen;
      const np = await api('/api/position', { fen, uci: replyUci });
      if (!alive) return;
      history.push({ fen: prevFen, uci: replyUci, san: np.san });
      ucis.push(replyUci);
      fen = np.fen;
      Sound.forMove(prevFen, fen, np.check, np.san);
      const afterC = await api('/api/coach', { fen, ucis, movetime: 300 });
      if (!alive) return;
      lastCoach = afterC;
      const tip = afterC.coaching?.hanging?.length ? `Waspada: ${afterC.coaching.hanging.join(', ')}.` : (afterC.coaching?.explanation || 'Giliran kamu.');
      renderCoach(`Pelatih melangkah ${np.san}`, tip);
    }
    busy = false;
    hintLevel = 0;
    await syncBoard(true);
  }

  async function onPlayerMove(uci) {
    if (busy) return;
    busy = true; retryBtn.style.display = 'none'; hintLevel = 0;
    const beforeFen = fen;
    try {
      const p = await api('/api/position', { fen, uci });
      if (!alive) return;
      Sound.forMove(beforeFen, p.fen, p.check, p.san);
      history.push({ fen: beforeFen, uci, san: p.san });
      ucis.push(uci);
      fen = p.fen;
      await syncBoard(false);

      const c = await api('/api/coach', { fen, before_fen: beforeFen, played_uci: uci, ucis, movetime: 350 });
      if (!alive) return;
      const rv = c.moveReview;
      if (rv) {
        const bad = ['mistake', 'blunder', 'inaccuracy'].includes(rv.code);
        const tone = rv.code === 'brilliant' ? 'tone-brilliant' : rv.code === 'blunder' || rv.code === 'mistake' ? 'tone-bad' : rv.code === 'inaccuracy' ? 'tone-warn' : '';
        renderCoach(`${rv.san} — ${rv.label}`, rv.explanation, tone, rv.code, c.opening ? `${c.opening.eco} · ${c.opening.name}` : null);
        if (bad) retryBtn.style.display = '';
      }
      if (p.over) { busy = false; return; }
      setTimeout(() => { if (alive) botReply().catch(e => { busy = false; toast(e.message); }); }, 420);
    } catch (e) { busy = false; toast(e.message); }
  }

  async function undoLast() {
    if (busy || history.length < 1) return;
    const drop = fen.split(' ')[1] === mySide && history.length >= 2 ? 2 : 1;
    for (let i = 0; i < drop; i++) {
      const prev = history.pop();
      ucis.pop();
      if (prev) fen = prev.fen;
    }
    retryBtn.style.display = 'none'; hintLevel = 0;
    renderCoach('Coba Langkah Baru', 'Posisi dikembalikan. Cari langkah yang lebih solid sekarang.');
    await syncBoard(true);
  }

  async function askHint() {
    if (busy) return;
    if (!lastCoach || lastCoach._fen !== fen) {
      renderCoach('Pelatih Berpikir', 'Menganalisis posisi terbaik...');
      const c = await api('/api/coach', { fen, ucis, movetime: 450 });
      if (!alive) return;
      c._fen = fen; lastCoach = c;
    }
    hintLevel = Math.min(3, hintLevel + 1);
    const hints = lastCoach.coaching?.hints || [];
    const text = hints[hintLevel - 1] || lastCoach.coaching?.explanation || 'Kembangkan perwira ke pusat.';
    const extra = hintLevel < 3 ? `Petunjuk ${hintLevel}/3 · Tekan "Tanya Pelatih" lagi untuk petunjuk lanjutan.` : 'Petunjuk lengkap 3/3.';
    renderCoach(`Petunjuk Pelatih (${hintLevel}/3)`, text, 'tone-warn', null, extra);
    if (hintLevel >= 2 && lastCoach.coaching?.bestFrom) {
      board.state.hint = lastCoach.coaching.bestFrom;
      board.paint();
    }
    if (hintLevel >= 3 && lastCoach.eval?.bestUci) {
      board.state.arrow = lastCoach.eval.bestUci;
      board.arrows();
    }
  }

  async function startPosition(newFen, side, drill) {
    startFen = newFen; fen = newFen; history = []; ucis = []; hintLevel = 0; lastCoach = null;
    curDrill = drill;
    mySide = side;
    botElo = +eloSel.value;
    retryBtn.style.display = 'none';
    board.setFlip(mySide === 'b');
    drawDrills();
    renderCoach(drill ? drill.title : 'Sesi Pelatih Dimulai', drill ? `${drill.goal} ${drill.tip}` : 'Mainkan langkahmu. Pelatih akan memberi penilaian dan saran setiap giliran.');
    const turn = fen.split(' ')[1];
    await syncBoard(turn === mySide);
    if (turn !== mySide) botReply().catch(e => toast(e.message));
  }

  function drawDrills() {
    drillList.replaceChildren(...drills.map(d =>
      h('button', { class: curDrill?.id === d.id ? 'on' : '', onclick: () => { sideSel.value = d.side; eloSel.value = String(d.elo); startPosition(d.fen, d.side, d); } },
        h('div', {}, h('strong', { style: 'display:block;font-size:13px' }, d.title), h('small', { class: 'muted' }, d.goal)),
        h('span', { class: 'pill' }, d.level))));
  }

  sideSel.onchange = () => startPosition(curDrill?.fen || START, sideSel.value, curDrill);
  eloSel.onchange = () => { botElo = +eloSel.value; renderBars(); };

  api('/api/coach/drills').then(list => {
    drills = list; if (!alive) return;
    drawDrills();
    startPosition(START, 'w', null);
  }).catch(() => startPosition(START, 'w', null));

  return () => { alive = false; };
}

/* ───── Router & Shell Controls ───── */
function initShellIcons() {
  document.querySelectorAll('[data-ico]').forEach(el => {
    el.replaceChildren(Icons.el(el.dataset.ico, 18));
  });
}

const THEMES = [['', 'Hijau Turnamen'], ['walnut', 'Kayu Kenari'], ['slate', 'Biru Batu']];
let themeIdx = Math.max(0, THEMES.findIndex(([k]) => k === store.get('cf_board_theme', '')));
function applyTheme() {
  const [k, label] = THEMES[themeIdx];
  if (k) document.body.dataset.board = k; else delete document.body.dataset.board;
  store.set('cf_board_theme', k);
  const btn = document.getElementById('themeBtn');
  if (btn) btn.title = 'Tema papan: ' + label;
}
applyTheme();
document.getElementById('themeBtn').onclick = () => {
  themeIdx = (themeIdx + 1) % THEMES.length;
  applyTheme();
  toast('Tema papan: ' + THEMES[themeIdx][1]);
};

const muteBtn = document.getElementById('mute');
function syncMuteIcon() {
  const ico = muteBtn.querySelector('[data-ico]');
  if (ico) ico.replaceChildren(Icons.el(Sound.on ? 'soundOn' : 'soundOff', 18));
}
muteBtn.onclick = () => { Sound.toggle(); syncMuteIcon(); };
document.getElementById('musicBtn').onclick = () => Player.toggleDock();

function route() {
  cleanup(); cleanup = () => {};
  const [, page = '', arg = ''] = location.hash.split('/');
  document.querySelectorAll('[data-nav]').forEach(a => a.classList.toggle('on', a.dataset.nav === (page || 'home') || (page === 'room' && a.dataset.nav === 'home')));
  cleanup = (page === 'room' && arg ? room(arg)
    : page === 'puzzle' ? puzzle(arg)
    : page === 'analysis' ? analysis()
    : page === 'coach' ? coachPage()
    : home()) || (() => {});
  scrollTo(0, 0);
}

initShellIcons();
syncMuteIcon();
api('/api/info').then(i => INFO = i).catch(() => toast('Server tidak bisa dihubungi')).finally(() => {
  Player.init();
  addEventListener('hashchange', route);
  route();
});
