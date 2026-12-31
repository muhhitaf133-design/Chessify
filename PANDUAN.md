# Chessify — panduan Pterodactyl

## Cara A: kamu admin panel
1. Admin → Nests → Import Egg → pilih `pterodactyl/egg-chessify.json`.
2. Buat server: egg **Chessify**, image **Debian**, RAM disarankan 1 GB, disk 1 GB atau lebih, 1 port.
3. File Manager → unggah `chessify.zip` → Unarchive. `start.sh` harus ada di folder utama.
4. Tekan **Start**. Start pertama mengunduh Stockfish 19 (~80 MB).
5. Buka `http://IP-SERVER:PORT`.

## Cara B: kamu hanya punya server dari penyedia
Pakai server dengan egg "generic"/Debian/Rust, unggah dan unarchive zip, lalu set Startup Command ke `bash start.sh`.
Bila Startup Command terkunci, minta penyedia mengimpor egg di atas.
Pengaturan bisa diisi di `config.env`.

## Server dengan egg Node.js
Tidak perlu mengubah startup: `index.js` otomatis menjalankan `start.sh`. Biarkan variabel `JS_FILE` berisi `index.js`.

## Lagu (tanpa pengaturan dan tanpa API key)
- **YouTube Music**: kategori lagu dan pencarian. Server memakai endpoint internal (tidak resmi) untuk mencari,
  lalu lagu diputar lewat pemutar resmi YouTube. Karena tidak resmi, Google bisa mengubah atau memblokirnya sewaktu-waktu,
  dan pemakaian otomatis seperti ini tidak sesuai ketentuan layanan YouTube. Video wajib tetap terlihat, dan iklan bisa muncul.
- **Bawaan**: 8 instrumental di folder `music/` plus lagumu sendiri. Unggah dari web aktif bila `UPLOAD_PASSWORD` diisi.
- **Tautan**: tempel tautan video/playlist YouTube.

## Endpoint musik
Buka `/api/music` untuk daftar lengkap. Contoh: `/api/music/search?q=noah`, `/api/music/category/galau`,
`/api/music/radio/{videoId}`, `/api/music/play?q=judul lagu`.
Jawabannya data lagu (JSON); audionya diputar lewat pemutar resmi YouTube, server tidak mengunduh atau menyimpan lagu.

## Memperbarui
Stop server, unggah zip baru, Unarchive (timpa), lalu Start.

## HTTPS (disarankan bila dibuka publik)
Arahkan domain lewat reverse proxy (Nginx/Caddy/Cloudflare Tunnel) ke port server. WebSocket harus diteruskan.

## Teka-teki tambahan
Taruh di `data/puzzles.json`, format sama dengan `web/puzzles.json`, atau buat dengan `tools/gen_puzzles.py`.

## Build ulang setelah mengubah kode
Halaman web tertanam di dalam binary. Setelah mengubah `src/` atau `web/`:
hapus `chessify-linux-x86_64`, pilih image **Rust**, lalu Start (otomatis `cargo build --release`).

## Masalah umum
- *Stockfish GAGAL*: unduh manual dari stockfishchess.org, ekstrak, simpan sebagai `bin/stockfish`.
- Server mati mendadak (RAM penuh): set `ENGINE_WORKERS=1` atau tambah RAM.
- Ruang permainan disimpan di memori; restart server menghapus partai yang berjalan.
