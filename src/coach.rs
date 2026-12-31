//! Pelatih catur: deteksi pembukaan, analisis taktis posisi, dan penjelasan langkah seperti Chess.com.
use crate::{chess, engine::Opts, App};
use axum::{extract::State, http::StatusCode, Json};
use serde::Deserialize;
use serde_json::{json, Value};
use shakmaty::{Chess, Color, Position, Role, Square};
use std::sync::Arc;

struct Opening {
    eco: &'static str,
    name: &'static str,
    ucis: &'static [&'static str],
    plan: &'static str,
}

const OPENINGS: &[Opening] = &[
    Opening { eco: "C50", name: "Pembukaan Italia", ucis: &["e2e4","e7e5","g1f3","b8c6","f1c4"], plan: "Kendalikan pusat dan arahkan tekanan ke petak lemah f7." },
    Opening { eco: "C53", name: "Pembukaan Italia: Giuoco Piano", ucis: &["e2e4","e7e5","g1f3","b8c6","f1c4","f8c5"], plan: "Kembangkan perwira secara seimbang, siapkan rokade pendek dan dorongan c3-d4." },
    Opening { eco: "C51", name: "Gambit Evans", ucis: &["e2e4","e7e5","g1f3","b8c6","f1c4","f8c5","b2b4"], plan: "Korbankan pion sayap menteri untuk mempercepat penguasaan pusat dan serangan cepat." },
    Opening { eco: "C55", name: "Pertahanan Dua Kuda", ucis: &["e2e4","e7e5","g1f3","b8c6","f1c4","g8f6"], plan: "Hitam menyerang pion e4 sambil mempercepat pengembangan." },
    Opening { eco: "C60", name: "Pembukaan Spanyol (Ruy Lopez)", ucis: &["e2e4","e7e5","g1f3","b8c6","f1b5"], plan: "Tekan kuda c6 yang menjaga pion pusat e5 dan bangun keunggulan ruang." },
    Opening { eco: "C70", name: "Ruy Lopez: Pertahanan Morphy", ucis: &["e2e4","e7e5","g1f3","b8c6","f1b5","a7a6"], plan: "Usir gajah Putih dari b5 lalu siapkan pengembangan solid dengan Nf6 dan Be7/Bc5." },
    Opening { eco: "C78", name: "Ruy Lopez: Variasi Utama", ucis: &["e2e4","e7e5","g1f3","b8c6","f1b5","a7a6","f1a4","g8f6"], plan: "Putih menyiapkan rokade dan c3-d4; Hitam menekan pusat e4." },
    Opening { eco: "C65", name: "Ruy Lopez: Pertahanan Berlin", ucis: &["e2e4","e7e5","g1f3","b8c6","f1b5","g8f6"], plan: "Struktur kokoh dengan pertukaran cepat menuju permainan tengah yang solid." },
    Opening { eco: "C46", name: "Pembukaan Tiga Kuda / Empat Kuda", ucis: &["e2e4","e7e5","g1f3","b8c6","b1c3","g8f6"], plan: "Pengembangan simetris yang tenang; perebutkan kendali petak d4 dan d5." },
    Opening { eco: "C44", name: "Pembukaan Skotlandia", ucis: &["e2e4","e7e5","g1f3","b8c6","d2d4"], plan: "Buka pusat lebih awal untuk memberi ruang bebas bagi gajah dan menteri." },
    Opening { eco: "C42", name: "Pertahanan Petrov (Rusia)", ucis: &["e2e4","e7e5","g1f3","g8f6"], plan: "Balas langsung tekanan di e4 untuk mencapai kesetaraan yang solid." },
    Opening { eco: "C41", name: "Pertahanan Philidor", ucis: &["e2e4","e7e5","g1f3","d7d6"], plan: "Pertahankan pusat e5 dengan kokoh sebelum mengaktifkan gajah." },
    Opening { eco: "C25", name: "Pembukaan Wina", ucis: &["e2e4","e7e5","b1c3"], plan: "Kendalikan petak d5 sambil menyiapkan dorongan agresif f4." },
    Opening { eco: "C30", name: "Gambit Raja", ucis: &["e2e4","e7e5","f2f4"], plan: "Buka lajur f secara agresif demi serangan cepat ke raja lawan." },
    Opening { eco: "B20", name: "Pertahanan Sisilia", ucis: &["e2e4","c7c5"], plan: "Ciptakan ketidakseimbangan asimetris dan serangan balik di lajur c." },
    Opening { eco: "B23", name: "Sisilia Tertutup", ucis: &["e2e4","c7c5","b1c3"], plan: "Bangun serangan di sayap raja secara bertahap tanpa membuka pusat terlalu cepat." },
    Opening { eco: "B22", name: "Sisilia Alapin", ucis: &["e2e4","c7c5","c2c3"], plan: "Siapkan dorongan pion d4 untuk membentuk pusat pion yang kuat." },
    Opening { eco: "B50", name: "Sisilia Terbuka", ucis: &["e2e4","c7c5","g1f3","d7d6","d2d4","c5d4","f3d4"], plan: "Putih unggul ruang dan pengembangan; Hitam mencari permainan aktif di sayap menteri." },
    Opening { eco: "B70", name: "Sisilia Naga (Dragon)", ucis: &["e2e4","c7c5","g1f3","d7d6","d2d4","c5d4","f3d4","g8f6","b1c3","g7g6"], plan: "Fianchetto gajah di g7 mengincar diagonal panjang h8-a1." },
    Opening { eco: "B90", name: "Sisilia Najdorf", ucis: &["e2e4","c7c5","g1f3","d7d6","d2d4","c5d4","f3d4","g8f6","b1c3","a7a6"], plan: "Kontrol petak b5 dan siapkan ekspansi b5 serta tekanan lajur c." },
    Opening { eco: "B10", name: "Pertahanan Caro-Kann", ucis: &["e2e4","c7c6"], plan: "Siapkan d5 dengan dukungan pion c6 agar struktur tetap sangat kokoh." },
    Opening { eco: "B12", name: "Caro-Kann: Variasi Maju", ucis: &["e2e4","c7c6","d2d4","d7d5","e4e5"], plan: "Putih merebut ruang; Hitam mengembangkan gajah c8 ke f5 lalu menyerang rantai pion." },
    Opening { eco: "C00", name: "Pertahanan Prancis", ucis: &["e2e4","e7e6"], plan: "Siapkan d5 sambil menjaga struktur pusat yang ulet dan serangan balik ke d4." },
    Opening { eco: "C02", name: "Prancis: Variasi Maju", ucis: &["e2e4","e7e6","d2d4","d7d5","e4e5"], plan: "Hitam menargetkan pangkal rantai pion di d4 dengan c5 dan Qb6." },
    Opening { eco: "B01", name: "Pertahanan Skandinavia", ucis: &["e2e4","d7d5"], plan: "Tantang pusat e4 sejak langkah pertama untuk membuka garis perwira." },
    Opening { eco: "B06", name: "Pertahanan Modern / Pirc", ucis: &["e2e4","g7g6"], plan: "Fianchetto gajah raja untuk menekan pusat dari jarak jauh." },
    Opening { eco: "B02", name: "Pertahanan Alekhine", ucis: &["e2e4","g8f6"], plan: "Pancing pion Putih maju terlalu jauh agar mudah diserang balik." },
    Opening { eco: "D06", name: "Gambit Menteri", ucis: &["d2d4","d7d5","c2c4"], plan: "Tantang pion pusat d5 dengan c4 untuk menguasai pusat dan lajur c." },
    Opening { eco: "D30", name: "Gambit Menteri Ditolak", ucis: &["d2d4","d7d5","c2c4","e7e6"], plan: "Hitam menjaga benteng d5 dengan kokoh dan menyelesaikan perkembangan sayap raja." },
    Opening { eco: "D10", name: "Pertahanan Slavia", ucis: &["d2d4","d7d5","c2c4","c7c6"], plan: "Pertahankan d5 tanpa menutup diagonal gajah c8." },
    Opening { eco: "D20", name: "Gambit Menteri Diterima", ucis: &["d2d4","d7d5","c2c4","d5c4"], plan: "Lepaskan ketegangan pusat sejenak demi perkembangan perwira yang cepat." },
    Opening { eco: "D02", name: "Sistem London", ucis: &["d2d4","d7d5","g1f3","g8f6","c1f4"], plan: "Susunan segitiga pion c3-d4-e3 yang aman dan mudah dimainkan." },
    Opening { eco: "D00", name: "Sistem London (Langsung)", ucis: &["d2d4","d7d5","c1f4"], plan: "Kembangkan gajah ke f4 sebelum menutup diagonal dengan e3." },
    Opening { eco: "E60", name: "Pertahanan Hindia Raja", ucis: &["d2d4","g8f6","c2c4","g7g6"], plan: "Biarkan Putih membangun pusat lalu pukul balik dengan e5 atau c5." },
    Opening { eco: "E20", name: "Pertahanan Nimzo-Hindia", ucis: &["d2d4","g8f6","c2c4","e7e6","b1c3","f8b4"], plan: "Paku kuda c3 dan kendalikan petak e4 secara strategis." },
    Opening { eco: "A57", name: "Gambit Benko / Benoni", ucis: &["d2d4","g8f6","c2c4","c7c5"], plan: "Buka lajur sayap menteri dan diagonal panjang untuk tekanan jangka panjang." },
    Opening { eco: "A45", name: "Serangan Trompowsky", ucis: &["d2d4","g8f6","c1g5"], plan: "Tekan kuda f6 sejak awal untuk merusak struktur pion Hitam." },
    Opening { eco: "A10", name: "Pembukaan Inggris", ucis: &["c2c4"], plan: "Kendalikan petak d5 dari sisi sayap dan siapkan posisi fleksibel." },
    Opening { eco: "A04", name: "Pembukaan Reti", ucis: &["g1f3","d7d5","c2c4"], plan: "Serang pusat secara hipermodern menggunakan perwira dan dorongan c4." },
    Opening { eco: "A06", name: "Pembukaan Reti / Zukertort", ucis: &["g1f3"], plan: "Kembangkan kuda ke petak terbaik dulu sebelum menentukan struktur pion." },
    Opening { eco: "C20", name: "Pembukaan Pion Raja", ucis: &["e2e4","e7e5"], plan: "Perebutan langsung petak pusat e4/e5 dan jalur cepat untuk gajah serta menteri." },
    Opening { eco: "C40", name: "Pembukaan Kuda Raja", ucis: &["e2e4","e7e5","g1f3"], plan: "Serang pion e5 sekaligus menyiapkan rokade pendek." },
    Opening { eco: "A40", name: "Pembukaan Pion Menteri", ucis: &["d2d4"], plan: "Kuasai pusat secara kokoh dan bangun permainan strategis." },
];

pub fn detect_opening(ucis: &[String]) -> Option<Value> {
    let mut best: Option<&Opening> = None;
    for op in OPENINGS {
        if ucis.len() >= op.ucis.len() && op.ucis.iter().zip(ucis.iter()).all(|(a, b)| a == b) {
            if best.is_none_or(|b| op.ucis.len() > b.ucis.len()) {
                best = Some(op);
            }
        }
    }
    best.map(|op| json!({
        "eco": op.eco,
        "name": op.name,
        "plan": op.plan,
        "plies": op.ucis.len()
    }))
}

pub fn is_book_prefix(ucis: &[String]) -> bool {
    if ucis.is_empty() || ucis.len() > 14 { return false; }
    OPENINGS.iter().any(|op| op.ucis.len() >= ucis.len() && ucis.iter().zip(op.ucis.iter()).all(|(a, b)| a == b))
}

fn role_val(r: Role) -> i32 {
    match r {
        Role::Pawn => 1,
        Role::Knight | Role::Bishop => 3,
        Role::Rook => 5,
        Role::Queen => 9,
        Role::King => 0,
    }
}

fn role_name(r: Role) -> &'static str {
    match r {
        Role::Pawn => "pion",
        Role::Knight => "kuda",
        Role::Bishop => "gajah",
        Role::Rook => "benteng",
        Role::Queen => "menteri",
        Role::King => "raja",
    }
}

fn material_score(pos: &Chess, color: Color) -> i32 {
    pos.board().iter().map(|(_, p)| {
        let v = role_val(p.role);
        if p.color == color { v } else { -v }
    }).sum()
}

fn is_hanging(pos: &Chess, sq: Square, color: Color) -> bool {
    let board = pos.board();
    let Some(piece) = board.piece_at(sq) else { return false };
    if piece.role == Role::King || piece.color != color { return false; }
    let opp = color.other();
    let attackers = board.attacks_to(sq, opp, board.occupied());
    if attackers.is_empty() { return false; }
    let defenders = board.attacks_to(sq, color, board.occupied());
    if defenders.is_empty() { return true; }
    // Diserang oleh perwira bernilai lebih rendah juga berbahaya.
    let min_att = attackers.into_iter()
        .filter_map(|a| board.piece_at(a).map(|p| role_val(p.role)))
        .min().unwrap_or(99);
    min_att < role_val(piece.role)
}

fn hanging_list(pos: &Chess, color: Color) -> Vec<String> {
    let mut out = Vec::new();
    for (sq, pc) in pos.board().iter() {
        if pc.color == color && is_hanging(pos, sq, color) {
            out.push(format!("{} di {}", role_name(pc.role), sq));
        }
    }
    out
}

fn has_castled_or_safe(pos: &Chess, color: Color) -> bool {
    let Some(ksq) = pos.board().king_of(color) else { return false };
    let rank = u32::from(ksq.rank());
    let file = u32::from(ksq.file());
    let home_rank = if color == Color::White { 0 } else { 7 };
    rank == home_rank && (file <= 2 || file >= 6)
}

fn win_pct(cp: Option<i32>, mate: Option<i32>, turn_white: bool) -> f64 {
    if let Some(m) = mate {
        let w = if m > 0 { turn_white } else { !turn_white };
        return if w { 100.0 } else { 0.0 };
    }
    let c = cp.unwrap_or(0) as f64 * if turn_white { 1.0 } else { -1.0 };
    100.0 / (1.0 + (-0.00368208 * c).exp())
}

#[derive(Deserialize)]
pub struct CoachReq {
    #[serde(default)] pub fen: String,
    #[serde(default)] pub ucis: Vec<String>,
    #[serde(default)] pub played_uci: String,
    #[serde(default)] pub before_fen: String,
    #[serde(default)] pub movetime: u64,
}

pub async fn coach_api(State(app): State<Arc<App>>, Json(r): Json<CoachReq>) -> Result<Json<Value>, (StatusCode, String)> {
    let pos = if r.fen.is_empty() {
        Chess::default()
    } else {
        chess::from_fen(&r.fen).ok_or((StatusCode::BAD_REQUEST, "FEN tidak valid".into()))?
    };
    let opening = detect_opening(&r.ucis);
    let in_book = is_book_prefix(&r.ucis);
    let turn = pos.turn();
    let balance = material_score(&pos, Color::White);
    let hanging_me = hanging_list(&pos, turn);
    let hanging_opp = hanging_list(&pos, turn.other());

    // Cek apabila ada langkah yang baru saja dimainkan dan ingin dinilai oleh pelatih.
    let mut move_review = Value::Null;
    if !r.before_fen.is_empty() && !r.played_uci.is_empty() {
        if let Some(before) = chess::from_fen(&r.before_fen) {
            if let Some(mv) = chess::parse_uci(&before, &r.played_uci) {
                let mut after = before.clone();
                let san = chess::play(&mut after, mv);
                let mover = before.turn();
                let before_lines = app.engine.search(&before, Opts { movetime: 250, multipv: 2, ..Default::default() }).await.unwrap_or_default();
                let after_lines = if after.is_game_over() { vec![] } else {
                    app.engine.search(&after, Opts { movetime: 250, multipv: 1, ..Default::default() }).await.unwrap_or_default()
                };
                let w_before = before_lines.first().map(|l| win_pct(l.cp, l.mate, mover == Color::White)).unwrap_or(50.0);
                let w_second = before_lines.get(1).map(|l| win_pct(l.cp, l.mate, mover == Color::White)).unwrap_or(w_before);
                let w_after = if after.is_checkmate() {
                    if mover == Color::White { 100.0 } else { 0.0 }
                } else if after.is_game_over() {
                    50.0
                } else {
                    after_lines.first().map(|l| win_pct(l.cp, l.mate, after.turn() == Color::White)).unwrap_or(50.0)
                };
                let loss = if mover == Color::White { (w_before - w_after).max(0.0) } else { (w_after - w_before).max(0.0) };
                let best_uci = before_lines.first().and_then(|l| l.pv.first()).cloned().unwrap_or_default();
                let best_san = chess::parse_uci(&before, &best_uci).map(|m| {
                    let mut tmp = before.clone();
                    chess::play(&mut tmp, m)
                }).unwrap_or_else(|| best_uci.clone());
                let gap = (w_before - w_second).abs();
                let mat_before = material_score(&before, mover);
                let mat_after = material_score(&after, mover);
                let sacrificed = mat_before - mat_after >= 2;
                let left_hanging = hanging_list(&after, mover);

                let (code, label, desc) = if in_book {
                    ("book", "Langkah Teori", format!("{san} termasuk jalur pembukaan standar yang baik."))
                } else if sacrificed && loss <= 2.5 && (if mover == Color::White { w_after >= 45.0 } else { w_after <= 55.0 }) {
                    ("brilliant", "Brilian", format!("{san} adalah pengorbanan taktis yang sangat tajam dan mempertahankan keunggulan."))
                } else if best_uci == r.played_uci && gap >= 10.0 {
                    ("great", "Langkah Hebat", format!("{san} adalah satu-satunya langkah terbaik untuk menjaga posisi tetap solid."))
                } else if best_uci == r.played_uci {
                    ("best", "Langkah Terbaik", format!("{san} merupakan pilihan terkuat menurut evaluasi Stockfish."))
                } else if loss <= 2.0 {
                    ("excellent", "Sangat Bagus", format!("{san} hampir setara dengan langkah terbaik {best_san}."))
                } else if loss <= 5.0 {
                    ("good", "Bagus", format!("{san} langkah yang layak, meski {best_san} sedikit lebih akurat."))
                } else if loss <= 10.0 {
                    ("inaccuracy", "Kurang Akurat", format!("{san} sedikit menurunkan kendali posisi. Lebih baik memainkan {best_san}."))
                } else if loss <= 20.0 {
                    ("mistake", "Kesalahan", format!("{san} memberi peluang lawan. Langkah yang disarankan adalah {best_san}."))
                } else {
                    let extra = if !left_hanging.is_empty() {
                        format!(" Perhatikan {} yang tidak terjaga.", left_hanging[0])
                    } else {
                        String::new()
                    };
                    ("blunder", "Blunder", format!("{san} kehilangan keunggulan signifikan. Seharusnya {best_san}.{extra}"))
                };
                move_review = json!({
                    "code": code, "label": label, "san": san, "uci": r.played_uci,
                    "bestUci": best_uci, "bestSan": best_san, "loss": (loss * 10.0).round() / 10.0,
                    "explanation": desc
                });
            }
        }
    }

    if pos.is_game_over() {
        let msg = if pos.is_checkmate() { "Permainan selesai dengan skakmat." } else { "Permainan berakhir seri." };
        return Ok(Json(json!({
            "over": true,
            "opening": opening,
            "balance": balance,
            "moveReview": move_review,
            "coaching": {
                "headline": msg,
                "explanation": msg,
                "hints": [],
                "hanging": hanging_me,
                "hangingOpponent": hanging_opp
            }
        })));
    }

    let movetime = r.movetime.clamp(150, 1500).max(350);
    let lines = app.engine.search(&pos, Opts { movetime, multipv: 3, ..Default::default() }).await.unwrap_or_default();
    let sign = if turn == Color::White { 1 } else { -1 };
    let out_lines: Vec<Value> = lines.iter().map(|l| {
        let mut q = pos.clone();
        let san: Vec<String> = l.pv.iter().map_while(|u| chess::parse_uci(&q, u).map(|m| chess::play(&mut q, m))).collect();
        json!({"cp": l.cp.map(|c| c * sign), "mate": l.mate.map(|m| m * sign), "depth": l.depth, "uci": l.pv.first(), "san": san})
    }).collect();

    let best_uci = lines.first().and_then(|l| l.pv.first()).cloned().unwrap_or_default();
    let best_mv = chess::parse_uci(&pos, &best_uci);
    let best_san = best_mv.map(|m| { let mut q = pos.clone(); chess::play(&mut q, m) }).unwrap_or_else(|| best_uci.clone());
    let cp_white = lines.first().and_then(|l| l.cp).map(|c| c * sign);
    let mate_white = lines.first().and_then(|l| l.mate).map(|m| m * sign);

    let (hint1, hint2, hint3) = if let Some(m) = best_mv {
        let from = m.from().map(|s| s.to_string()).unwrap_or_default();
        let role = pos.board().piece_at(m.from().unwrap_or(Square::A1)).map(|p| role_name(p.role)).unwrap_or("perwira");
        let mut after = pos.clone();
        let _ = chess::play(&mut after, m);
        let tactical = if after.is_checkmate() {
            "Ada pola skakmat langsung di posisi ini. Periksa langkah paksa ke raja lawan."
        } else if after.is_check() {
            "Cari langkah skak untuk memaksa raja lawan bereaksi dan membuka taktik."
        } else if m.is_capture() {
            "Perhatikan bidak lawan yang kurang terjaga dan bisa langsung dimakan atau ditukar menguntungkan."
        } else if m.is_castle() {
            "Amankan raja terlebih dahulu sekaligus mengaktifkan benteng."
        } else if !hanging_me.is_empty() {
            "Ada perwira sendiri yang terancam. Selamatkan atau cari serangan balasan yang lebih kuat."
        } else if !has_castled_or_safe(&pos, turn) && pos.fullmoves().get() <= 12 {
            "Selesaikan perkembangan perwira dan bersiaplah mengamankan raja."
        } else {
            "Tingkatkan posisi perwira yang paling pasif dan perebutkan kendali pusat."
        };
        (
            tactical.to_string(),
            format!("Fokus pada {} di petak {}.", role, from),
            format!("Langkah terbaik: {} ({}).", best_san, best_uci),
        )
    } else {
        ("Pertahankan koordinasi perwira.".into(), "".into(), "".into())
    };

    let headline = if let Some(m) = mate_white {
        if m > 0 { format!("Putih unggul skakmat dalam {} langkah", m) } else { format!("Hitam unggul skakmat dalam {} langkah", m.abs()) }
    } else if let Some(c) = cp_white {
        if c >= 250 { "Putih unggul jauh".into() }
        else if c >= 80 { "Putih sedikit lebih baik".into() }
        else if c <= -250 { "Hitam unggul jauh".into() }
        else if c <= -80 { "Hitam sedikit lebih baik".into() }
        else { "Posisi seimbang".into() }
    } else {
        "Evaluasi posisi".into()
    };

    let mut notes = Vec::new();
    if let Some(op) = &opening {
        if let Some(plan) = op["plan"].as_str() { notes.push(plan.to_string()); }
    }
    if !hanging_me.is_empty() {
        notes.push(format!("Waspada, {} dalam posisi terancam.", hanging_me.join(", ")));
    }
    if !hanging_opp.is_empty() {
        notes.push(format!("Peluang taktis: {} milik lawan kurang terjaga.", hanging_opp.join(", ")));
    }
    if notes.is_empty() {
        notes.push(hint1.clone());
    }

    Ok(Json(json!({
        "over": false,
        "opening": opening,
        "balance": balance,
        "eval": {
            "cp": cp_white,
            "mate": mate_white,
            "winPct": win_pct(lines.first().and_then(|l| l.cp), lines.first().and_then(|l| l.mate), turn == Color::White),
            "bestUci": best_uci,
            "bestSan": best_san,
            "lines": out_lines
        },
        "moveReview": move_review,
        "coaching": {
            "headline": headline,
            "explanation": notes.join(" "),
            "hints": [hint1, hint2, hint3],
            "hanging": hanging_me,
            "hangingOpponent": hanging_opp,
            "bestFrom": best_mv.and_then(|m| m.from()).map(|s| s.to_string()),
            "bestTo": best_mv.map(|m| m.to().to_string()),
        }
    })))
}

pub async fn drills() -> Json<Value> {
    Json(json!([
        {
            "id": "drill-italia",
            "title": "Pembukaan Italia: Kontrol Pusat & f7",
            "level": "Pemula",
            "side": "w",
            "elo": 1100,
            "fen": "r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3",
            "goal": "Mainkan Pembukaan Italia dengan aman, kembangkan perwira sayap raja, lalu rokade.",
            "tip": "Fokus arahkan tekanan ke petak f7 dan kendalikan pusat dengan c3 serta d4."
        },
        {
            "id": "drill-sisilia",
            "title": "Melawan Pertahanan Sisilia",
            "level": "Menengah",
            "side": "w",
            "elo": 1400,
            "fen": "rnbqkbnr/pp1ppppp/8/2p5/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2",
            "goal": "Buka pusat dengan d4 pada waktu tepat dan jaga keunggulan ruang.",
            "tip": "Setelah cxd4 Nxd4, tempatkan kuda di c3 dan gajah di e3 atau c4."
        },
        {
            "id": "drill-gambit-menteri",
            "title": "Gambit Menteri: Tekanan Lajur c",
            "level": "Menengah",
            "side": "w",
            "elo": 1450,
            "fen": "rnbqkbnr/ppp2ppp/4p3/3p4/2PP4/8/PP2PPPP/RNBQKBNR w KQkq - 0 3",
            "goal": "Pertahankan tekanan di d5 dan kembangkan kuda c3 serta gajah g5.",
            "tip": "Jangan terburu-buru memakan pion d5 sebelum perkembangan sayap raja siap."
        },
        {
            "id": "drill-skakmat-tangga",
            "title": "Akhir Permainan: Skakmat Dua Benteng",
            "level": "Dasar",
            "side": "w",
            "elo": 1000,
            "fen": "8/8/8/4k3/8/8/R7/1R4K1 w - - 0 1",
            "goal": "Dorong raja lawan ke tepi papan secara bergantian dengan teknik tangga.",
            "tip": "Potong baris per baris menggunakan satu benteng sambil menjaga benteng lainnya."
        },
        {
            "id": "drill-raja-pion",
            "title": "Akhir Permainan: Oposisi Raja & Pion",
            "level": "Lanjutan",
            "side": "w",
            "elo": 1600,
            "fen": "8/8/4k3/8/4P3/4K3/8/8 w - - 0 1",
            "goal": "Rebut oposisi di depan pion untuk mempromosikan pion menjadi menteri.",
            "tip": "Majukan raja di depan pion (petak d5 atau f5) sebelum mendorong pion e4."
        },
        {
            "id": "drill-posisi-bebas",
            "title": "Latihan Bebas Bersama Pelatih",
            "level": "Semua Tingkat",
            "side": "w",
            "elo": 1350,
            "fen": "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
            "goal": "Mainkan partai penuh dengan evaluasi langsung dan koreksi kesalahan dari pelatih.",
            "tip": "Bila langkahmu kurang akurat, kamu bisa langsung mencoba ulang dari posisi sebelumnya."
        }
    ]))
}
