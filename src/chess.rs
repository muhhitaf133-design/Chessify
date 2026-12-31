//! Pembantu aturan catur di atas shakmaty.
use shakmaty::{
    fen::Fen, san::{San, SanPlus}, uci::UciMove, zobrist::Zobrist64,
    CastlingMode, Chess, Color, EnPassantMode, Move, Position,
};

pub fn from_fen(fen: &str) -> Option<Chess> {
    fen.parse::<Fen>().ok()?.into_position(CastlingMode::Standard).ok()
}
pub fn fen(p: &Chess) -> String {
    Fen::from_position(p, EnPassantMode::Legal).to_string()
}
pub fn uci(m: Move) -> String {
    m.to_uci(CastlingMode::Standard).to_string()
}
pub fn parse_uci(p: &Chess, s: &str) -> Option<Move> {
    s.parse::<UciMove>().ok()?.to_move(p).ok()
}
pub fn legal(p: &Chess) -> Vec<String> {
    p.legal_moves().iter().map(|m| uci(*m)).collect()
}
/// Jalankan langkah legal, kembalikan notasi SAN.
pub fn play(p: &mut Chess, m: Move) -> String {
    SanPlus::from_move_and_play_unchecked(p, m).to_string()
}
pub fn hash(p: &Chess) -> u64 {
    p.zobrist_hash::<Zobrist64>(EnPassantMode::Legal).0
}
pub fn side(c: Color) -> &'static str {
    if c == Color::White { "w" } else { "b" }
}
pub fn check_square(p: &Chess) -> Option<String> {
    if p.is_check() { p.board().king_of(p.turn()).map(|s| s.to_string()) } else { None }
}
/// Ambil daftar langkah dari teks PGN (komentar, variasi, dan header dibuang).
pub fn pgn_moves(pgn: &str) -> Result<(Chess, Vec<Move>), String> {
    let mut start = Chess::default();
    let mut body = String::new();
    for line in pgn.lines() {
        let t = line.trim();
        if t.starts_with('[') {
            if let Some(f) = t.strip_prefix("[FEN \"").and_then(|r| r.strip_suffix("\"]")) {
                start = from_fen(f).ok_or("FEN di header PGN tidak valid")?;
            }
            continue;
        }
        body.push_str(t.split(';').next().unwrap_or(""));
        body.push(' ');
    }
    let (mut clean, mut brace, mut paren) = (String::new(), false, 0u32);
    for c in body.chars() {
        match c {
            '{' => brace = true,
            '}' => { brace = false; clean.push(' '); }
            '(' if !brace => paren += 1,
            ')' if !brace => { paren = paren.saturating_sub(1); clean.push(' '); }
            _ if !brace && paren == 0 => clean.push(c),
            _ => {}
        }
    }
    let mut pos = start.clone();
    let mut out = Vec::new();
    for tok in clean.split_whitespace() {
        if tok.starts_with('$') || matches!(tok, "1-0" | "0-1" | "1/2-1/2" | "*") { continue; }
        let t = tok.trim_start_matches(|c: char| c.is_ascii_digit()).trim_start_matches('.');
        // "0-0" (rokade dengan angka nol)
        let t = if tok.starts_with("0-0") { tok.replace('0', "O") } else { t.to_string() };
        let t = t.trim_end_matches(['!', '?', '+', '#']);
        if t.is_empty() { continue; }
        let m = t.parse::<San>().ok().and_then(|s| s.to_move(&pos).ok())
            .or_else(|| parse_uci(&pos, t))
            .ok_or_else(|| format!("Langkah tidak dikenali: {tok}"))?;
        pos.play_unchecked(m);
        out.push(m);
        if out.len() > 600 { return Err("Partai terlalu panjang".into()); }
    }
    Ok((start, out))
}
