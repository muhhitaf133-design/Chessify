use crate::{chess, engine::{builtin, Engine, Opts}};
use rand::Rng;
use serde::Serialize;
use shakmaty::Chess;

#[derive(Serialize, Clone)]
pub struct Bot {
    pub id: &'static str,
    pub name: &'static str,
    pub elo: u32,
    pub desc: &'static str,
}

pub const BOTS: &[Bot] = &[
    Bot { id: "pion", name: "Pion Pemula", elo: 250, desc: "Baru belajar. Sering melangkah asal." },
    Bot { id: "benteng", name: "Benteng Santai", elo: 700, desc: "Suka makan bidak, kadang lengah." },
    Bot { id: "kuda", name: "Kuda Lincah", elo: 1100, desc: "Lincah, tapi tidak selalu akurat." },
    Bot { id: "gajah", name: "Gajah Strategis", elo: 1500, desc: "Bermain rapi dan sabar." },
    Bot { id: "menteri", name: "Menteri Ungu", elo: 2000, desc: "Taktis dan tajam." },
    Bot { id: "raja", name: "Raja Hitam", elo: 2500, desc: "Setingkat master." },
    Bot { id: "stockfish", name: "Stockfish Penuh", elo: 3190, desc: "Engine tanpa batasan." },
];

pub fn find(id: &str) -> Option<&'static Bot> {
    BOTS.iter().find(|b| b.id == id)
}

pub async fn choose(engine: &Engine, pos: &Chess, id: &str, elo: u32) -> Option<String> {
    let legal = chess::legal(pos);
    if legal.is_empty() { return None; }
    let random = || legal[rand::rng().random_range(0..legal.len())].clone();
    let simple = |depth, noise| {
        let p = pos.clone();
        async move { tokio::task::spawn_blocking(move || builtin(&p, depth, noise)).await.ok()?.pv.first().cloned() }
    };
    let mv = match id {
        "pion" => {
            if rand::rng().random_bool(0.6) { Some(random()) } else { simple(1, 150).await }
        }
        "benteng" => {
            if rand::rng().random_bool(0.15) { Some(random()) } else { simple(2, 120).await }
        }
        _ if !engine.has_stockfish() => simple(3, if id == "kuda" { 80 } else { 1 }).await,
        "kuda" => {
            let lines = engine.search(pos, Opts { depth: Some(5), multipv: 4, ..Default::default() }).await?;
            let r: f64 = rand::rng().random();
            let i = if r < 0.5 { 0 } else if r < 0.75 { 1 } else if r < 0.9 { 2 } else { 3 };
            lines.get(i).or(lines.first()).and_then(|l| l.pv.first().cloned())
        }
        _ => {
            let (movetime, limit) = match id {
                "gajah" => (250, Some(1500)),
                "menteri" => (400, Some(2000)),
                "raja" => (600, Some(2500)),
                "stockfish" => (1000, None),
                _ => (500, Some(elo)), // "custom"
            };
            let lines = engine.search(pos, Opts { movetime, elo: limit, ..Default::default() }).await?;
            lines.first().and_then(|l| l.pv.first().cloned())
        }
    };
    mv.or_else(|| Some(random()))
}
