'use strict';
/* Pemutar musik latar: YouTube Music, tautan YouTube, dan pustaka server. Tanpa emoji. */
const Player = (() => {
  const dock = document.getElementById('dock');
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
  let queue = load('cf_queue', []), pos = -1, tab = 'ytm', shuffle = false, repeat = false, vol = load('cf_vol', 70);
  let cat = 0, errors = 0, yt = null, ytReady = null, together = true, share = null, playing = false;
  const audio = new Audio(); audio.volume = vol / 100;

  const el = (t, a = {}, ...c) => {
    const n = document.createElement(t);
    for (const [k, v] of Object.entries(a)) k.startsWith('on') ? n[k] = v : k === 'class' ? n.className = v : n.setAttribute(k, v);
    n.append(...c.filter(x => x != null && x !== false));
    return n;
  };
  const setPlayIcon = (btn, isPlaying) => {
    btn.replaceChildren(Icons.el(isPlaying ? 'pause' : 'play', 16));
  };
  const current = () => queue[pos];
  const valid = t => t && typeof t.id === 'string' && t.id && (
    t.source === 'youtube' ? /^[\w-]{11}$/.test(t.id) :
    t.source === 'library' ? !t.id.split('/').includes('..') : t.source === 'ytlist' && /^[\w-]{10,64}$/.test(t.id));

  const title = el('b', {}, 'Belum ada lagu'), artist = el('small', { class: 'muted' }, 'Pilih lagu di bawah');
  const seek = el('input', { type: 'range', min: 0, max: 1000, value: 0, class: 'full', 'aria-label': 'Posisi lagu' });
  const playBtn = el('button', { class: 'primary', onclick: () => toggle(), 'aria-label': 'Putar atau jeda' }, Icons.el('play', 16));
  const shufBtn = el('button', { class: 'full icon', title: 'Acak', onclick: () => { shuffle = !shuffle; shufBtn.classList.toggle('on', shuffle); } }, Icons.el('shuffle', 16));
  const repBtn = el('button', { class: 'full icon', title: 'Ulangi lagu', onclick: () => { repeat = !repeat; repBtn.classList.toggle('on', repeat); } }, Icons.el('repeat', 16));
  const volume = el('input', { type: 'range', min: 0, max: 100, value: vol, class: 'full', 'aria-label': 'Volume',
    oninput: e => { vol = +e.target.value; audio.volume = vol / 100; yt?.setVolume?.(vol); save('cf_vol', vol); } });
  const ytBox = el('div', { class: 'yt' }, el('div', { id: 'ytFrame' }));
  const togetherBox = el('input', { type: 'checkbox', style: 'width:auto', onchange: e => together = e.target.checked });
  togetherBox.checked = true;
  const togetherRow = el('label', { class: 'full', style: 'display:none' }, togetherBox, ' Dengar bareng lawan di ruang ini');
  const tabs = el('div', { class: 'row full' }), body = el('div', { class: 'full' }), queueBox = el('div', { class: 'tracks full' });

  dock.append(
    ytBox, el('div', { class: 'now' }, title, artist), seek,
    el('div', { class: 'row', style: 'justify-content:center' }, shufBtn,
      el('button', { class: 'icon', onclick: () => step(-1), 'aria-label': 'Sebelumnya' }, Icons.el('prevTrack', 16)),
      playBtn,
      el('button', { class: 'icon', onclick: () => step(1), 'aria-label': 'Berikutnya' }, Icons.el('nextTrack', 16)),
      repBtn),
    volume, togetherRow, tabs, body, el('h3', { class: 'full' }, 'Antrean'), queueBox);

  const miniTitle = el('span', {}, 'Putar musik');
  const miniPlay = el('button', { class: 'primary icon', onclick: () => toggle(), 'aria-label': 'Putar atau jeda' }, Icons.el('play', 15));
  const mini = el('div', { id: 'mini' }, miniPlay,
    el('button', { class: 'icon', onclick: () => step(1), 'aria-label': 'Berikutnya' }, Icons.el('nextTrack', 15)),
    miniTitle,
    el('button', { onclick: () => setOpen(true) }, Icons.el('music', 15), 'Musik'));
  document.body.append(mini);

  function syncState(isPlay) {
    playing = isPlay;
    setPlayIcon(playBtn, isPlay);
    setPlayIcon(miniPlay, isPlay);
  }
  new MutationObserver(() => miniTitle.textContent = title.textContent).observe(title, { childList: true });

  function setOpen(open) {
    dock.classList.toggle('closed', !open);
    document.body.classList.toggle('dockopen', open);
    document.getElementById('musicBtn')?.classList.toggle('on', open);
  }
  const close = el('button', { class: 'full', onclick: () => setOpen(false) }, Icons.el('close', 15), 'Tutup pemutar');
  dock.prepend(close);

  function ensureYT() {
    ytReady ||= new Promise((ok, fail) => {
      window.onYouTubeIframeAPIReady = () => {
        yt = new YT.Player('ytFrame', {
          height: '190', width: '100%', playerVars: { playsinline: 1, origin: location.origin },
          events: {
            onReady: () => { yt.setVolume(vol); ok(); },
            onStateChange: e => {
              if (e.data === 1) { syncState(true); errors = 0; }
              if (e.data === 2) syncState(false);
              if (e.data === 0 && current()?.source !== 'ytlist') ended();
              const d = current()?.source === 'ytlist' && yt.getVideoData?.();
              if (d?.title) { title.textContent = d.title; artist.textContent = d.author; }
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
    pos = i; title.textContent = t.title; artist.textContent = t.artist || '';
    const isYT = t.source === 'youtube' || t.source === 'ytlist';
    dock.classList.toggle('ytlive', isYT);
    seek.disabled = isYT;
    drawQueue();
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
    save('cf_queue', queue); drawQueue();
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
  audio.ontimeupdate = () => { if (audio.duration) seek.value = audio.currentTime / audio.duration * 1000; };
  seek.oninput = () => { if (audio.duration) audio.currentTime = seek.value / 1000 * audio.duration; };

  function playList(list, i) {
    queue = list.slice(0, 200); save('cf_queue', queue); errors = 0; playAt(i);
  }
  function row(t, i, inQueue, list) {
    return el('div', { class: 'track' + (inQueue && i === pos ? ' cur' : '') },
      el('div', { onclick: () => inQueue ? playAt(i) : list ? playList(list, i) : add(t, true) }, el('b', {}, t.title), el('small', {}, [t.artist, t.duration].filter(Boolean).join(' · '))),
      el('button', { class: 'icon', title: inQueue ? 'Hapus' : 'Tambah ke antrean', onclick: () => {
        if (!inQueue) { add(t, false); return toast('Masuk antrean'); }
        queue.splice(i, 1); if (i < pos) pos--; else if (i === pos) pos = -1; save('cf_queue', queue); drawQueue();
      } }, Icons.el(inQueue ? 'close' : 'plus', 14)));
  }
  function drawQueue() { queueBox.replaceChildren(...(queue.length ? queue.map((t, i) => row(t, i, true)) : [el('small', { class: 'muted' }, 'Antrean kosong')])); }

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
  const note = t => el('small', { class: 'muted' }, t);
  let CATS = [];
  async function ytMusic() {
    if (!CATS.length) {
      try { CATS = (await api('/api/music/categories')).categories; } catch { return body.replaceChildren(note('Server tidak bisa dihubungi')); }
      if (tab !== 'ytm') return;
    }
    const out = el('div', { class: 'tracks' });
    const q = el('input', { class: 'grow', placeholder: 'Cari lagu atau penyanyi' });
    let ask = 0;
    const run = async (path) => {
      const mine = ++ask;
      out.replaceChildren(note('Memuat daftar lagu...'));
      try {
        const { tracks } = await api(path);
        if (mine !== ask) return;
        if (!tracks.length) return out.replaceChildren(note('Tidak ada hasil'));
        out.replaceChildren(el('button', { class: 'primary', onclick: () => playList(tracks, 0) }, Icons.el('play', 14), `Putar semua (${tracks.length} lagu)`),
          ...tracks.map((t, i) => row(t, i, false, tracks)));
      } catch (er) {
        if (mine === ask) out.replaceChildren(note(er.message + '. '), el('button', { onclick: () => run(path) }, 'Coba lagi'),
          el('button', { onclick: () => show('library') }, 'Lagu bawaan'));
      }
    };
    const chips = el('div', { class: 'row chips' });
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
  function show(name) {
    tab = name;
    tabs.replaceChildren(...[['ytm', 'YouTube Music'], ['library', 'Bawaan'], ['link', 'Tautan']].map(([k, n]) =>
      el('button', { class: k === tab ? 'on' : '', onclick: () => show(k) }, n)));
    if (name === 'ytm') ytMusic();
    else if (name === 'link') linkForm();
    else loadLibrary(el('div', { class: 'tracks' }));
  }
  async function loadLibrary(list) {
    body.replaceChildren(list);
    try {
      const d = await api('/api/music/library');
      list.replaceChildren(...(d.tracks.length ? d.tracks.map((t, i) => row(t, i, false, d.tracks)) : [note('Folder music/ masih kosong.')]));
      if (d.tracks.length) body.prepend(el('button', { onclick: () => { d.tracks.forEach(t => add(t)); toast('Semua lagu masuk antrean'); } }, Icons.el('plus', 14), 'Antrekan semua (' + d.tracks.length + ')'));
      if (d.upload) {
        const file = el('input', { type: 'file', accept: 'audio/*', multiple: '' });
        const pw = el('input', { type: 'password', placeholder: 'Kata sandi unggah' });
        body.append(el('h3', {}, 'Unggah lagu'), file, pw, el('button', { class: 'primary', onclick: async () => {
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
  queue = queue.filter(valid); drawQueue();
  api('/api/music/library').then(d => { if (!queue.length) d.tracks.forEach(t => add(t)); }).catch(() => {});
  return {
    init() { ensureYT().catch(() => {}); show(tab); setOpen(innerWidth > 1280); },
    toggleDock() { setOpen(dock.classList.contains('closed')); },
    setShare(fn) { share = fn; togetherRow.style.display = fn ? '' : 'none'; },
    remote(from, t) {
      if (!together || !valid(t)) return;
      toast(`${from} memutar: ${t.title}`);
      add(t, true, true);
    }
  };
})();
