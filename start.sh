#!/bin/bash
# Chessify - script start untuk panel Pterodactyl (juga bisa di VPS biasa).
cd "$(dirname "$0")" || exit 1

# Pengaturan opsional dari berkas config.env (variabel panel tetap diutamakan).
if [ -f config.env ]; then
  while IFS='=' read -r k v; do
    v="${v%$'\r'}"
    [[ "$k" =~ ^[A-Z_]+$ ]] && [ -z "${!k}" ] && export "$k=$v"
  done < config.env
fi
mkdir -p bin music data

install_stockfish() {
  case "$(uname -m)" in
    x86_64)  asset=x86-64; sum=9defc0d4e55d49c65a6d042f3e571a39fcea499ade6dbe741b53b8c65e03611f ;;
    aarch64) asset=arm64;  sum= ;;
    *) echo "[stockfish] arsitektur $(uname -m) tidak didukung"; return 1 ;;
  esac
  url="https://github.com/official-stockfish/Stockfish/releases/download/sf_19/stockfish-linux-${asset}-universal.tar.gz"
  tmp="bin/.unduh"; rm -rf "$tmp"; mkdir -p "$tmp"
  echo "[stockfish] mengunduh Stockfish 19 (~80 MB)..."
  if command -v curl >/dev/null; then curl -fL --retry 3 -o "$tmp/sf.tar.gz" "$url"; else wget -O "$tmp/sf.tar.gz" "$url"; fi || return 1
  if [ -n "$sum" ]; then echo "$sum  $tmp/sf.tar.gz" | sha256sum -c - || return 1; fi
  tar -xzf "$tmp/sf.tar.gz" -C "$tmp" || return 1
  found=$(find "$tmp" -type f -name "stockfish-linux-*" | head -n1)
  [ -n "$found" ] && mv "$found" bin/stockfish && chmod +x bin/stockfish
  rm -rf "$tmp"
  [ -x bin/stockfish ]
}

engine_ok() { [ -n "$1" ] && printf 'uci\nquit\n' | timeout 20 "$1" 2>/dev/null | grep -q uciok; }

if ! engine_ok "$STOCKFISH_PATH" && ! engine_ok ./bin/stockfish && ! engine_ok "$(command -v stockfish)"; then
  install_stockfish && engine_ok ./bin/stockfish || echo "[stockfish] GAGAL - server tetap jalan dengan mesin cadangan. Lihat PANDUAN.md."
fi

BIN=""
if [ "$(uname -m)" = x86_64 ] && [ -f chessify-linux-x86_64 ] && { [ ! -x target/release/chessify ] || [ chessify-linux-x86_64 -nt target/release/chessify ]; }; then
  chmod +x chessify-linux-x86_64
  BIN=./chessify-linux-x86_64
elif [ -x target/release/chessify ]; then
  BIN=target/release/chessify
elif command -v cargo >/dev/null; then
  echo "[build] mengompilasi dari sumber (beberapa menit, butuh RAM >= 1.5 GB)..."
  cargo build --release || exit 1
  BIN=target/release/chessify
else
  echo "Tidak ada binary yang cocok dan cargo tidak tersedia. Pakai image Rust."; exit 1
fi
exec "$BIN"
