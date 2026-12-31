#!/bin/bash
# Build Chessify dari sumber. Butuh Rust (https://rustup.rs).
cd "$(dirname "$0")" || exit 1
command -v cargo >/dev/null || { echo "Rust belum terpasang: https://rustup.rs"; exit 1; }
cargo build --release || exit 1
echo "Selesai: target/release/chessify"
echo "Jalankan dari folder ini: bash start.sh"
