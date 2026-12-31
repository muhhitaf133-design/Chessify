'use strict';
/* Pemutar musik bergaya Spotify: YouTube Music, pustaka server, tautan, dan antrean. Tanpa emoji. */
const Player = (() => {
  const dock = document.getElementById('dock');
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
  let queue = load('cf_queue', []), pos = -1, tab = 'ytm', shuffle = false, repeat = false, vol = load('cf_vol', 70);
  let prevVol = vol || 70, cat = 0, errors = 0, yt = null, ytReady = null, together = true, share = null, playing = false;
  const audio = new Audio(); audio.volume = vol / 100;

  const el = (t, a = {}, ...c) => {
    const n = document.createElement(t);
    for (const [k, v] of Object.entries(a)) k.startsWith('on') ? n[k] = v : k === 'class' ? n.className = v : n.setAttribute(k, v);
    n.append(...c.filter(x => x != null && x !== false));
    return n;
  };
  const current = () => queue[pos];
  const valid = t => t && typeof t.id === 'string' && t.id && (
    t.source === 'youtube' ? /^[\w-]{11}$/.test(t.id) :
    t.source === 'library' ? !t.id.split('/').includes('..') : t.source === 'ytlist' && /^[\w-]{10,64}$/.test(t.id));

  const fmtTime = sec => {
    if (!isFinite(sec) || sec < 0) return '0:00';
    const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  /* Cover art SVG buatan sendiri dengan palet unik tiap judul lagu */
  const COVER_PALETTES = [
    ['#1db954', '#124e2b'], ['#5c8bb0', '#1d3145'], ['#8a5a3b', '#3a2214'],
    ['#739552', '#263818'], ['#a88865', '#423220'], ['#b85c4f', '#421a14']
  ];
  function coverSVG(seed) {
    let h = 0;
    for (let i = 0; i < (seed || '').length; i++) h = ((h << 5) - h + seed.charCodeAt(i)) | 0;
    const [c1, c2] = COVER_PALETTES[Math.abs(h) % COVER_PALETTES.length];
    return `data:image/svg+xml;utf8,${encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs><rect width="64" height="64" rx="6" fill="url(#g)"/><circle cx="32" cy="32" r="16" fill="none" stroke="rgba(255,255,255,0.28)" stroke-width="2"/><circle cx="32" cy="32" r="5" fill="rgba(255,255,255,0.75)"/><path d="M36 18v15a4 4 0 1 1-2-3.5V21l9-2v3l-7 1.6z" fill="#fff" opacity="0.9"/></svg>`
    )}`;
  }
  function setArt(imgEl, t) {
    const fallback = coverSVG(t?.title || 'Chessify');
    if (t?.source === 'youtube' && t.id) {
      imgEl.onerror = () => { imgEl.onerror = null; imgEl.src = fallback; };
      imgEl.src = `https://i.ytimg.com/vi/${t.id}/mqdefault.jpg`;
    } else {
      imgEl.onerror = null;
      imgEl.src = fallback;
    }
  }

  /* ── Spotify Bottom Bar (#sp-bar) ── */
  const barArt = el('img', { class: 'sp-art', alt: 'Sampul lagu', src: coverSVG('Chessify') });
  const barTitle = el('b', {}, 'Belum ada lagu');
  const barArtist = el('small', {}, 'Pilih lagu untuk diputar');
  const barPlay = el('button', { class: 'sp-play', onclick: () => toggle(), 'aria-label': 'Putar atau jeda' }, Icons.el('play', 16));
  const barShuf = el('button', { class: 'sp-ico', title: 'Acak', onclick: () => toggleShuffle() }, Icons.el('shuffle', 16));
  const barRep = el('button', { class: 'sp-ico', title: 'Ulangi', onclick: () => toggleRepeat() }, Icons.el('repeat', 16));
  const barTimeCur = el('span', { class: 'sp-time' }, '0:00');
  const barTimeTot = el('span', { class: 'sp-time' }, '0:00');
  const barSeek = el('input', { type: 'range', min: 0, max: 1000, value: 0, class: 'sp-range', 'aria-label': 'Posisi lagu' });
  const volBtn = el('button', { class: 'sp-ico', title: 'Bisukan', onclick: () => toggleMuteVol() }, Icons.el('volumeMid', 17));
  const barVol = el('input', { type: 'range', min: 0, max: 100, value: vol, class: 'sp-range sp-vol', 'aria-label': 'Volume' });
  const drawerBtn = el('button', { class: 'sp-ico sp-drawer-btn', title: 'Buka pustaka & antrean', onclick: () => toggleDock() }, Icons.el('queue', 18));
  const mobToggle = el('button', { class: 'sp-ico sp-mob-exp', title: 'Perluas pemutar', onclick: () => setOpen(true) }, Icons.el('chevronUp', 18));
  const mobProg = el('i');

  const spBar = el('footer', { id: 'sp-bar' },
    el('div', { class: 'sp-mob-prog' }, mobProg),
    el('div', { class: 'sp-left', onclick: () => setOpen(dock.classList.contains('closed')) },
      barArt,
      el('div', { class: 'sp-meta' }, barTitle, barArtist)),
    el('div', { class: 'sp-center' },
      el('div', { class: 'sp-btns' },
        barShuf,
        el('button', { class: 'sp-ico', onclick: () => step(-1), 'aria-label': 'Sebelumnya' }, Icons.el('prevTrack', 16)),
        barPlay,
        el('button', { class: 'sp-ico', onclick: () => step(1), 'aria-label': 'Berikutnya' }, Icons.el('nextTrack', 16)),
        barRep),
      el('div', { class: 'sp-prog-row' }, barTimeCur, barSeek, barTimeTot)),
    el('div', { class: 'sp-right' },
      volBtn, barVol, drawerBtn, mobToggle)
  );
  document.body.append(spBar);

  /* ── Spotify Slide-Over Drawer (#dock) ── */
  const heroArt = el('img', { class: 'sp-hero-art', alt: 'Sampul lagu', src: coverSVG('Chessify') });
  const title = el('b', {}, 'Belum ada lagu');
  const artist = el('small', { class: 'muted' }, 'Pilih lagu dari YouTube Music atau pustaka');
  const seek = el('input', { type: 'range', min: 0, max: 1000, value: 0, class: 'sp-range', 'aria-label': 'Posisi lagu' });
  const timeCur = el('span', { class: 'sp-time' }, '0:00');
  const timeTot = el('span', { class: 'sp-time' }, '0:00');
  const playBtn = el('button', { class: 'sp-play sp-play-lg', onclick: () => toggle(), 'aria-label': 'Putar atau jeda' }, Icons.el('play', 18));
  const shufBtn = el('button', { class: 'sp-ico', title: 'Acak', onclick: () => toggleShuffle() }, Icons.el('shuffle', 17));
  const repBtn = el('button', { class: 'sp-ico', title: 'Ulangi lagu', onclick: () => toggleRepeat() }, Icons.el('repeat', 17));
  const volume = el('input', { type: 'range', min: 0, max: 100, value: vol, class: 'sp-range', 'aria-label': 'Volume' });
  const ytBox = el('div', { class: 'yt' }, el('div', { id: 'ytFrame' }));
  const togetherBox = el('input', { type: 'checkbox', style: 'width:auto', onchange: e => together = e.target.checked });
  togetherBox.checked = true;
  const togetherRow = el('label', { class: 'sp-together', style: 'display:none' }, togetherBox, ' Dengar bareng lawan di ruang ini');
  const tabs = el('div', { class: 'sp-tabs' });
  const body = el('div', { class: 'sp-body' });

  const headerBar = el('div', { class: 'sp-dock-head' },
    el('div', { class: 'row', style: 'gap:8px' }, Icons.el('music', 17), el('strong', {}, 'Pemutar Musik')),
    el('button', { class: 'sp-ico', title: 'Tutup pemutar', onclick: () => setOpen(false) }, Icons.el('chevronDown', 18)));

  const heroCard = el('div', { class: 'sp-hero' },
    el('div', { class: 'sp-hero-top' },
      heroArt,
      el('div', { class: 'sp-hero-info' }, title, artist)),
    el('div', { class: 'sp-prog-row' }, timeCur, seek, timeTot),
    el('div', { class: 'sp-btns' },
      shufBtn,
      el('button', { class: 'sp-ico', onclick: () => step(-1), 'aria-label': 'Sebelumnya' }, Icons.el('prevTrack', 18)),
      playBtn,
      el('button', { class: 'sp-ico', onclick: () => step(1), 'aria-label': 'Berikutnya' }, Icons.el('nextTrack', 18)),
      repBtn),
    el('div', { class: 'sp-vol-row' }, Icons.el('volumeMid', 15), volume),
    togetherRow
  );

  dock.append(ytBox, headerBar, heroCard, tabs, body);

  function setRangeFill(inp) {
    const min = +inp.min || 0, max = +inp.max || 100;
    const pct = Math.max(0, Math.min(100, ((+inp.value - min) / (max - min)) * 100));
    inp.style.setProperty('--pct', pct + '%');
  }
  function setVol(v) {
    vol = Math.max(0, Math.min(100, v));
    audio.volume = vol / 100;
    yt?.setVolume?.(vol);
    volume.value = vol; barVol.value = vol;
    setRangeFill(volume); setRangeFill(barVol);
    volBtn.replaceChildren(Icons.el(vol === 0 ? 'soundOff' : 'volumeMid', 17));
    save('cf_vol', vol);
  }
  function toggleMuteVol() {
    if (vol > 0) { prevVol = vol; setVol(0); }
    else setVol(prevVol || 70);
  }
  volume.oninput = e => setVol(+e.target.value);
  barVol.oninput = e => setVol(+e.target.value);
  setVol(vol);

  function toggleShuffle() {
    shuffle = !shuffle;
    shufBtn.classList.toggle('on', shuffle);
    barShuf.classList.toggle('on', shuffle);
  }
  function toggleRepeat() {
    repeat = !repeat;
    repBtn.classList.toggle('on', repeat);
    barRep.classList.toggle('on', repeat);
  }

  function syncState(isPlay) {
    playing = isPlay;
    playBtn.replaceChildren(Icons.el(isPlay ? 'pause' : 'play', 18));
    barPlay.replaceChildren(Icons.el(isPlay ? 'pause' : 'play', 16));
    document.body.classList.toggle('music-playing', isPlay);
  }

  function setOpen(open) {
    dock.classList.toggle('closed', !open);
    document.body.classList.toggle('dockopen', open);
    document.getElementById('musicBtn')?.classList.toggle('on', open);
    drawerBtn.classList.toggle('on', open);
  }
  function toggleDock() { setOpen(dock.classList.contains('closed')); }

  function updateTrackUI(t) {
    const nm = t?.title || 'Belum ada lagu';
    const ar = t?.artist || 'Pilih lagu untuk diputar';
    title.textContent = nm; artist.textContent = ar;
    barTitle.textContent = nm; barArtist.textContent = ar;
    setArt(heroArt, t); setArt(barArt, t);
  }

  function syncActiveRows() {
    const cur = current();
    body.querySelectorAll('.track').forEach(node => {
      const match = cur && node.dataset.src === cur.source && node.dataset.id === cur.id;
      node.classList.toggle('cur', !!match);
    });
  }

  function ensureYT() {
    ytReady ||= new Promise((ok, fail) => {
      window.onYouTubeIframeAPIReady = () => {
        yt = new YT.Player('ytFrame', {
          height: '200', width: '200', playerVars: { playsinline: 1, origin: location.origin },
          events: {
            onReady: () => { yt.setVolume(vol); ok(); },
            onStateChange: e => {
              if (e.data === 1) { syncState(true); errors = 0; }
              if (e.data === 2) syncState(false);
              if (e.data === 0 && current()?.source !== 'ytlist') ended();
              const d = current()?.source === 'ytlist' && yt.getVideoData?.();
              if (d?.title) {
                title.textContent = d.title; artist.textContent = d.author;
                barTitle.textContent = d.title; barArtist.textContent = d.author;
              }
            },
            onError: () => {
              if (++errors <= 5 && queue.length > 1) { toast('Lagu ini dibatasi YouTube, lanjut ke berikutnya...'); step(1); }
              else toast('YouTube menolak memutar lagu ini');
            }
          }
        });
      };
      const s = el('script', { src: 'https://www.youtube.com/iframe_api' });
      s.onerror = () => { ytReady = null; fail(); };
      document.head.append(s);
    });
    return ytReady;
  }

  async function playAt(i, remote) {
    const t = queue[i]; if (!valid(t)) return;
    pos = i;
    updateTrackUI(t);
    const isYT = t.source === 'youtube' || t.source === 'ytlist';
    seek.disabled = isYT; barSeek.disabled = isYT;
    seek.value = 0; barSeek.value = 0; setRangeFill(seek); setRangeFill(barSeek);
    mobProg.style.width = '0%';
    timeCur.textContent = '0:00'; timeTot.textContent = t.duration || '0:00';
    barTimeCur.textContent = '0:00'; barTimeTot.textContent = t.duration || '0:00';
    if (tab === 'queue') show('queue');
    else syncActiveRows();
    if (!remote && together && share) share(t);
    if (isYT) {
      audio.pause();
      try { await ensureYT(); } catch { return toast('YouTube tidak bisa dimuat'); }
      if (current() !== t) return;
      t.source === 'ytlist' ? yt.loadPlaylist({ list: t.id, listType: 'playlist' }) : yt.loadVideoById(t.id);
    } else {
      yt?.stopVideo?.();
      audio.src = '/music/' + t.id.split('/').map(encodeURIComponent).join('/');
      audio.play().then(() => {}).catch(() => toast('Tekan Putar untuk memulai audio'));
    }
  }
  function add(t, now, remote) {
    if (!valid(t)) return;
    let i = queue.findIndex(q => q.source === t.source && q.id === t.id);
    if (i < 0) { i = queue.push(t) - 1; if (queue.length > 200) { queue.shift(); i--; if (pos >= 0) pos--; } }
    save('cf_queue', queue);
    if (tab === 'queue') show('queue');
    if (now) playAt(i, remote);
  }
  function step(d) {
    const t = current();
    if (t?.source === 'ytlist' && yt) return d > 0 ? yt.nextVideo() : yt.previousVideo();
    if (!queue.length) return;
    let i = shuffle && queue.length > 1 ? (pos + 1 + Math.floor(Math.random() * (queue.length - 1))) % queue.length : (pos + d + queue.length) % queue.length;
    playAt(i);
  }
  function ended() { repeat ? playAt(pos, true) : step(1); }
  function toggle() {
    const t = current();
    if (!t) return queue.length ? playAt(0) : toast('Antrean masih kosong');
    if (t.source.startsWith('yt') || t.source === 'youtube') return yt?.getPlayerState?.() === 1 ? yt.pauseVideo() : yt?.playVideo?.();
    audio.paused ? audio.play().catch(() => {}) : audio.pause();
  }

  audio.onplay = () => syncState(true);
  audio.onpause = () => syncState(false);
  audio.onended = ended;
  audio.onerror = () => { if (audio.src) toast('Lagu gagal dimuat'); };
  audio.ontimeupdate = () => {
    if (!audio.duration) return;
    const val = Math.round(audio.currentTime / audio.duration * 1000);
    seek.value = val; barSeek.value = val;
    setRangeFill(seek); setRangeFill(barSeek);
    mobProg.style.width = (val / 10) + '%';
    const cur = fmtTime(audio.currentTime), tot = fmtTime(audio.duration);
    timeCur.textContent = cur; timeTot.textContent = tot;
    barTimeCur.textContent = cur; barTimeTot.textContent = tot;
  };
  const scrub = inp => { if (audio.duration) audio.currentTime = (+inp.value / 1000) * audio.duration; };
  seek.oninput = () => scrub(seek);
  barSeek.oninput = () => scrub(barSeek);

  function playList(list, i) {
    queue = list.slice(0, 200); save('cf_queue', queue); errors = 0; playAt(i);
  }
  function row(t, i, inQueue, list) {
    const thumb = el('img', { class: 'sp-row-art', alt: '' });
    setArt(thumb, t);
    const cur = current();
    const active = inQueue ? i === pos : (cur && cur.source === t.source && cur.id === t.id);
    return el('div', { class: 'track' + (active ? ' cur' : ''), 'data-src': t.source, 'data-id': t.id },
      thumb,
      el('div', { class: 'track-meta', onclick: () => inQueue ? playAt(i) : list ? playList(list, i) : add(t, true) },
        el('b', {}, t.title),
        el('small', {}, [t.artist, t.duration].filter(Boolean).join(' · ') || 'Pustaka Server')),
      el('button', { class: 'sp-ico', title: inQueue ? 'Hapus' : 'Tambah ke antrean', onclick: () => {
        if (!inQueue) { add(t, false); return toast('Ditambahkan ke antrean'); }
        queue.splice(i, 1); if (i < pos) pos--; else if (i === pos) pos = -1;
        save('cf_queue', queue); show('queue');
      } }, Icons.el(inQueue ? 'close' : 'plus', 15)));
  }

  async function api(url, opt) {
    const r = await fetch(url, opt);
    if (!r.ok) throw new Error((await r.text()) || 'Gagal');
    return r.json();
  }
  function parseYT(text) {
    try {
      const u = new URL(text.trim()), host = u.hostname.replace(/^(www|m|music)\./, '');
      if (host === 'youtu.be') return { source: 'youtube', id: u.pathname.slice(1, 12) };
      if (host !== 'youtube.com') return null;
      const v = u.searchParams.get('v') || (u.pathname.match(/^\/(shorts|embed|live)\/([\w-]{11})/) || [])[2];
      if (v) return { source: 'youtube', id: v };
      const l = u.searchParams.get('list');
      return l ? { source: 'ytlist', id: l } : null;
    } catch { return null; }
  }
  const note = t => el('small', { class: 'muted', style: 'display:block;padding:8px 2px' }, t);
  let CATS = [];
  async function ytMusic() {
    if (!CATS.length) {
      try { CATS = (await api('/api/music/categories')).categories; } catch { return body.replaceChildren(note('Server tidak bisa dihubungi')); }
      if (tab !== 'ytm') return;
    }
    const out = el('div', { class: 'tracks' });
    const q = el('input', { class: 'grow', placeholder: 'Cari lagu atau artis...' });
    let ask = 0;
    const run = async (path) => {
      const mine = ++ask;
      out.replaceChildren(note('Memuat daftar lagu...'));
      try {
        const { tracks } = await api(path);
        if (mine !== ask) return;
        if (!tracks.length) return out.replaceChildren(note('Tidak ada hasil'));
        out.replaceChildren(
          el('button', { class: 'primary', style: 'width:100%;margin-bottom:6px', onclick: () => playList(tracks, 0) }, Icons.el('play', 14), `Putar semua (${tracks.length} lagu)`),
          ...tracks.map((t, i) => row(t, i, false, tracks)));
      } catch (er) {
        if (mine === ask) out.replaceChildren(note(er.message + '. '), el('div', { class: 'row' },
          el('button', { onclick: () => run(path) }, 'Coba lagi'),
          el('button', { onclick: () => show('library') }, 'Pustaka Bawaan')));
      }
    };
    const chips = el('div', { class: 'row chips', style: 'margin:8px 0' });
    const drawChips = () => chips.replaceChildren(...CATS.map((c, i) =>
      el('button', { class: i === cat ? 'on' : '', onclick: () => { cat = i; q.value = ''; drawChips(); run(c.path); } }, c.name)));
    drawChips();
    body.replaceChildren(el('form', { class: 'row', onsubmit: e => { e.preventDefault(); if (!q.value.trim()) return; cat = -1; drawChips(); run('/api/music/search?q=' + encodeURIComponent(q.value.trim())); } }, q, el('button', { 'aria-label': 'Cari' }, Icons.el('search', 15))), chips, out);
    run(CATS[Math.max(cat, 0)].path);
  }
  function linkForm() {
    const q = el('input', { class: 'grow', placeholder: 'Tempel tautan YouTube atau playlist' });
    body.replaceChildren(el('form', { class: 'row', onsubmit: e => {
      e.preventDefault();
      const link = parseYT(q.value);
      if (!link) return toast('Tautan YouTube tidak dikenali');
      q.value = '';
      add({ ...link, title: link.source === 'ytlist' ? 'Playlist YouTube' : 'Video YouTube ' + link.id, artist: 'YouTube' }, true);
    } }, q, el('button', { class: 'primary' }, Icons.el('play', 14), 'Putar')));
  }
  function renderQueueTab() {
    const qEl = el('div', { class: 'tracks' });
    qEl.replaceChildren(...(queue.length ? queue.map((t, i) => row(t, i, true)) : [note('Antrean masih kosong')]));
    body.replaceChildren(qEl);
  }
  function show(name) {
    tab = name;
    tabs.replaceChildren(...[['ytm', 'YouTube'], ['library', 'Pustaka'], ['queue', `Antrean (${queue.length})`], ['link', 'Tautan']].map(([k, n]) =>
      el('button', { class: k === tab ? 'on' : '', onclick: () => show(k) }, n)));
    if (name === 'ytm') ytMusic();
    else if (name === 'link') linkForm();
    else if (name === 'queue') renderQueueTab();
    else loadLibrary(el('div', { class: 'tracks' }));
  }
  async function loadLibrary(list) {
    body.replaceChildren(list);
    try {
      const d = await api('/api/music/library');
      list.replaceChildren(...(d.tracks.length ? d.tracks.map((t, i) => row(t, i, false, d.tracks)) : [note('Folder music/ masih kosong.')]));
      if (d.tracks.length) body.prepend(el('button', { class: 'primary', style: 'width:100%;margin-bottom:6px', onclick: () => playList(d.tracks, 0) }, Icons.el('play', 14), 'Putar semua (' + d.tracks.length + ')'));
      if (d.upload) {
        const file = el('input', { type: 'file', accept: 'audio/*', multiple: '' });
        const pw = el('input', { type: 'password', placeholder: 'Kata sandi unggah' });
        body.append(el('h3', { style: 'margin-top:12px' }, 'Unggah Lagu'), file, pw, el('button', { class: 'primary', style: 'margin-top:6px;width:100%', onclick: async () => {
          if (!file.files.length) return toast('Pilih berkas dulu');
          let n = 0;
          try {
            for (const f of file.files) {
              const fd = new FormData(); fd.append('file', f);
              n += (await api('/api/music/upload', { method: 'POST', headers: { 'x-upload-password': pw.value }, body: fd })).saved;
            }
            toast(n + ' lagu tersimpan'); show('library');
          } catch (er) { toast(er.message); }
        } }, Icons.el('upload', 15), 'Unggah'));
      }
    } catch (er) { list.textContent = er.message; }
  }
  queue = queue.filter(valid);
  api('/api/music/library').then(d => {
    if (!queue.length && d.tracks.length) {
      d.tracks.forEach(t => add(t));
      pos = 0;
      updateTrackUI(queue[0]);
    } else if (queue.length) {
      pos = 0;
      updateTrackUI(queue[0]);
    }
  }).catch(() => {});

  return {
    init() { ensureYT().catch(() => {}); show(tab); setOpen(false); },
    toggleDock,
    setShare(fn) { share = fn; togetherRow.style.display = fn ? '' : 'none'; },
    remote(from, t) {
      if (!together || !valid(t)) return;
      toast(`${from} memutar: ${t.title}`);
      add(t, true, true);
    }
  };
})();
