// Penghubung untuk egg Node.js: menjalankan Chessify lewat start.sh.
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const script = path.join(__dirname, 'start.sh');
if (!fs.existsSync(script)) {
  console.error('start.sh tidak ditemukan. Unggah chessify-pterodactyl.zip lalu Unarchive di folder utama (/home/container).');
  process.exit(1);
}
const child = spawn('bash', [script], { stdio: 'inherit', cwd: __dirname });
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig));
child.on('error', (e) => { console.error('Gagal menjalankan bash:', e.message); process.exit(1); });
child.on('exit', (code) => process.exit(code ?? 0));
