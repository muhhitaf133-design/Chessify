'use strict';
/* Sistem model ikon vektor, badge klasifikasi Chess.com, dan avatar bot/pelatih buatan sendiri (tanpa emoji). */
const Icons = (() => {
  const PATHS = {
    play: '<polygon points="6 4 20 12 6 20 6 4" fill="currentColor" stroke="none"/>',
    pause: '<rect x="6" y="4" width="4" height="16" rx="1" fill="currentColor" stroke="none"/><rect x="14" y="4" width="4" height="16" rx="1" fill="currentColor" stroke="none"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 19c0-3 3-5 6.5-5s6.5 2 6.5 5"/><circle cx="16.5" cy="9" r="2.5"/><path d="M16.5 14c2.8 0 5 1.5 5 4.2"/>',
    bot: '<rect x="4" y="7" width="16" height="12" rx="3"/><path d="M12 3v4M9 12h.01M15 12h.01M9 16h6"/>',
    puzzle: '<path d="M9 4h6v3a2 2 0 1 0 0 4v3H9v-3a2 2 0 1 1 0-4V4z"/><path d="M4 9h3a2 2 0 1 1 4 0h3v6h-3a2 2 0 1 0-4 0H4V9z"/>',
    analysis: '<path d="M4 19V5M4 19h16"/><polyline points="7 15 11 10 15 13 20 7"/>',
    coach: '<path d="M12 3L3 8l9 5 9-5-9-5z"/><path d="M6 10.5V16c0 1.8 2.7 3.5 6 3.5s6-1.7 6-3.5v-5.5"/><path d="M20 9v6"/>',
    music: '<path d="M9 18V6l11-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
    soundOn: '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12"/>',
    soundOff: '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="22" y1="9" x2="16" y2="15"/><line x1="16" y1="9" x2="22" y2="15"/>',
    flip: '<path d="M7 4v14m0 0l-3-3m3 3l3-3M17 20V6m0 0l-3 3m3-3l3 3"/>',
    resign: '<path d="M5 21V4m0 0h11l-2 4 2 4H5"/>',
    draw: '<path d="M7 11l3-3a2 2 0 0 1 2.8 0l4.2 4.2a2 2 0 0 1 0 2.8l-3 3a2 2 0 0 1-2.8 0L7 13.8a2 2 0 0 1 0-2.8z"/><path d="M4 13l3-3m10 4l3-3"/>',
    takeback: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
    rematch: '<path d="M3 12a9 9 0 0 1 15.5-6.3L21 8"/><polyline points="21 3 21 8 16 8"/><path d="M21 12a9 9 0 0 1-15.5 6.3L3 16"/><polyline points="3 21 3 16 8 16"/>',
    hint: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.7.5 1 1.3 1 2.1h5c0-.8.3-1.6 1-2.1A6 6 0 0 0 12 3z"/>',
    retry: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><polyline points="3 3 3 8 8 8"/>',
    next: '<polyline points="9 6 15 12 9 18"/>',
    prev: '<polyline points="15 6 9 12 15 18"/>',
    first: '<line x1="6" y1="6" x2="6" y2="18"/><polyline points="17 6 11 12 17 18"/>',
    last: '<line x1="18" y1="6" x2="18" y2="18"/><polyline points="7 6 13 12 7 18"/>',
    prevTrack: '<line x1="6" y1="5" x2="6" y2="19"/><polygon points="18 5 8 12 18 19 18 5" fill="currentColor" stroke="none"/>',
    nextTrack: '<line x1="18" y1="5" x2="18" y2="19"/><polygon points="6 5 16 12 6 19 6 5" fill="currentColor" stroke="none"/>',
    shuffle: '<polyline points="16 3 21 3 21 8"/><line x1="4" y1="20" x2="21" y2="3"/><polyline points="21 16 21 21 16 21"/><line x1="15" y1="15" x2="21" y2="21"/><line x1="4" y1="4" x2="9" y2="9"/>',
    repeat: '<polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/>',
    close: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
    plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
    copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    check: '<polyline points="20 6 9 17 4 12"/>',
    search: '<circle cx="11" cy="11" r="7"/><line x1="20" y1="20" x2="16" y2="16"/>',
    palette: '<rect x="3" y="3" width="8" height="8" rx="1"/><rect x="13" y="3" width="8" height="8" rx="1" fill="currentColor" opacity=".35"/><rect x="3" y="13" width="8" height="8" rx="1" fill="currentColor" opacity=".35"/><rect x="13" y="13" width="8" height="8" rx="1"/>',
    clock: '<circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/>',
    trophy: '<path d="M6 4h12v5a6 6 0 0 1-12 0V4z"/><path d="M6 6H3v2a3 3 0 0 0 3 3M18 6h3v2a3 3 0 0 1-3 3M12 15v4M8 20h8"/>',
    alert: '<circle cx="12" cy="12" r="9"/><line x1="12" y1="8" x2="12" y2="12"/><circle cx="12" cy="16" r="1" fill="currentColor" stroke="none"/>',
    book: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H12v16H6.5A2.5 2.5 0 0 0 4 21V5.5z"/><path d="M20 5.5A2.5 2.5 0 0 0 17.5 3H12v16h5.5A2.5 2.5 0 0 1 20 21V5.5z"/>',
    target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/>',
    bolt: '<polygon points="13 2 4 14 11 14 10 22 20 10 13 10 13 2" fill="currentColor" stroke="none"/>',
    upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
    queue: '<line x1="4" y1="6" x2="16" y2="6"/><line x1="4" y1="12" x2="16" y2="12"/><line x1="4" y1="18" x2="11" y2="18"/><polygon points="15 15 21 18 15 21 15 15" fill="currentColor" stroke="none"/>',
    chevronUp: '<polyline points="18 15 12 9 6 15"/>',
    chevronDown: '<polyline points="6 9 12 15 18 9"/>',
    volumeMid: '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/>',
  };

  function html(name, size = 18, cls = '') {
    const p = PATHS[name] || '';
    return `<svg class="ico ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  }

  function el(name, size = 18, cls = '') {
    const s = document.createElement('span');
    s.className = 'ico-wrap';
    s.innerHTML = html(name, size, cls);
    return s.firstElementChild;
  }

  const BADGE_META = {
    brilliant: { color: '#1baca6', label: 'Brilian', text: '!!' },
    great:     { color: '#5c8bb0', label: 'Langkah Hebat', text: '!' },
    best:      { color: '#81b64c', label: 'Terbaik', svg: '<polygon points="12 4 14.4 9 19.8 9.8 15.9 13.6 16.8 19 12 16.4 7.2 19 8.1 13.6 4.2 9.8 9.6 9" fill="#fff"/>' },
    excellent: { color: '#81b64c', label: 'Sangat Bagus', svg: '<polyline points="7 12.5 10.5 16 17.5 8.5" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>' },
    good:      { color: '#96bc4b', label: 'Bagus', svg: '<circle cx="12" cy="12" r="4" fill="#fff"/>' },
    book:      { color: '#a88865', label: 'Teori', svg: '<path d="M6 7.5A1.5 1.5 0 0 1 7.5 6H12v11H7.5A1.5 1.5 0 0 0 6 18.5V7.5zM18 7.5A1.5 1.5 0 0 0 16.5 6H12v11h4.5a1.5 1.5 0 0 1 1.5 1.5V7.5z" fill="none" stroke="#fff" stroke-width="1.8" stroke-linejoin="round"/>' },
    inaccuracy:{ color: '#f7c631', label: 'Kurang Akurat', text: '?!', dark: true },
    mistake:   { color: '#e6912c', label: 'Kesalahan', text: '?' },
    miss:      { color: '#ff7769', label: 'Terlewat', svg: '<line x1="8" y1="8" x2="16" y2="16" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/><line x1="16" y1="8" x2="8" y2="16" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/>' },
    blunder:   { color: '#fa412d', label: 'Blunder', text: '??' },
  };

  function badgeHTML(kind, size = 20) {
    const m = BADGE_META[kind];
    if (!m) return '';
    const inner = m.svg || `<text x="12" y="16" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="800" font-size="11.5" fill="${m.dark ? '#1e1c19' : '#ffffff'}">${m.text}</text>`;
    return `<svg class="mv-badge" width="${size}" height="${size}" viewBox="0 0 24 24" aria-label="${m.label}"><circle cx="12" cy="12" r="11" fill="${m.color}" stroke="#1e1c19" stroke-width="1.5"/>${inner}</svg>`;
  }

  function badgeEl(kind, size = 20) {
    const s = document.createElement('span');
    s.className = 'badge-wrap';
    s.innerHTML = badgeHTML(kind, size);
    return s.firstElementChild;
  }

  /* Avatar vektor buatan sendiri untuk setiap bot, pelatih, dan pemain */
  function avatarHTML(id, size = 38) {
    const styles = {
      pion:      { bg: '#4f6d42', fg: '#ebecd0', sym: '<circle cx="24" cy="17" r="6"/><path d="M18 24h12l-2 4c1 5 4 7 5 10H15c1-3 4-5 5-10z"/><rect x="13" y="38" width="22" height="3.5" rx="1.5"/>' },
      benteng:   { bg: '#5d5347', fg: '#f0d9b5', sym: '<path d="M14 13h4v3h4v-3h4v3h4v-3h4v8l-3 3 1 13H16l1-13-3-3z"/><rect x="13" y="38" width="22" height="3.5" rx="1.5"/>' },
      kuda:      { bg: '#3d5a73', fg: '#e3ecf2', sym: '<path d="M16 37c0-6 7-8 7-13l-5 2-4 4-4-4c1-5 5-10 9-13l1-5 4 4c8 0 13 6 13 14 0 5-2 8-2 11z"/><rect x="13" y="38" width="22" height="3.5" rx="1.5"/>' },
      gajah:     { bg: '#5a4e6e', fg: '#ede8f5', sym: '<circle cx="24" cy="10" r="3"/><path d="M24 13c6 4 9 9 9 14 0 4-3 6-5 8l2 4H18l2-4c-2-2-5-4-5-8 0-5 3-10 9-14z"/><rect x="13" y="38" width="22" height="3.5" rx="1.5"/>' },
      menteri:   { bg: '#6e3b4e', fg: '#f7e4ea', sym: '<path d="M11 18l6 7 2-11 5 10 5-10 2 11 6-7-4 19H15z"/><circle cx="24" cy="11" r="2.5"/><rect x="13" y="38" width="22" height="3.5" rx="1.5"/>' },
      raja:      { bg: '#262421', fg: '#e5a93c', sym: '<path d="M22 7h4v3h3v3h-3v4h-4v-4h-3v-3h3z"/><path d="M24 18c4-4 13-3 13 5 0 5-4 8-5 14H16c-1-6-5-9-5-14 0-8 9-9 13-5z"/><rect x="13" y="38" width="22" height="3.5" rx="1.5"/>' },
      stockfish: { bg: '#1e3529', fg: '#81b64c', sym: '<circle cx="24" cy="24" r="12" fill="none" stroke="currentColor" stroke-width="2.6"/><path d="M24 8v6M24 34v6M8 24h6M34 24h6M13 13l4 4M31 31l4 4M35 13l-4 4M17 31l-4 4" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/><circle cx="24" cy="24" r="4"/>' },
      custom:    { bg: '#3f4756', fg: '#d4dce8', sym: '<rect x="13" y="13" width="22" height="22" rx="5" fill="none" stroke="currentColor" stroke-width="2.6"/><circle cx="20" cy="22" r="2"/><circle cx="28" cy="22" r="2"/><path d="M19 29h10" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>' },
      coach:     { bg: '#4e7828', fg: '#ffffff', sym: '<path d="M24 10L10 17l14 7 14-7-14-7z"/><path d="M15 21v8c0 3 4 5.5 9 5.5s9-2.5 9-5.5v-8" fill="none" stroke="currentColor" stroke-width="2.4"/><line x1="36" y1="18" x2="36" y2="28" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>' },
      player:    { bg: '#46433e', fg: '#e5e2dc', sym: '<circle cx="24" cy="18" r="6"/><path d="M13 37c0-5.5 5-9 11-9s11 3.5 11 9z"/>' },
      opponent:  { bg: '#383531', fg: '#b8b3aa', sym: '<circle cx="24" cy="18" r="6"/><path d="M13 37c0-5.5 5-9 11-9s11 3.5 11 9z"/>' },
    };
    const st = styles[id] || styles.player;
    return `<svg class="avatar" width="${size}" height="${size}" viewBox="0 0 48 48" style="color:${st.fg}" aria-hidden="true"><rect width="48" height="48" rx="8" fill="${st.bg}"/><g fill="currentColor">${st.sym}</g></svg>`;
  }

  function avatarEl(id, size = 38) {
    const s = document.createElement('span');
    s.className = 'av-wrap';
    s.innerHTML = avatarHTML(id, size);
    return s.firstElementChild;
  }

  return { html, el, badgeHTML, badgeEl, avatarHTML, avatarEl, BADGE_META };
})();
