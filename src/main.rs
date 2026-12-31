mod bots;
mod chess;
mod coach;
mod engine;
mod music;
mod puzzles;
mod rooms;
mod ytmusic;

use axum::{
    extract::{DefaultBodyLimit, State},
    http::{header, StatusCode},
    response::IntoResponse,
    routing::{get, post},
    Json, Router,
};
use engine::{Engine, Opts};
use serde::Deserialize;
use serde_json::{json, Value};
use shakmaty::{Color, Position};
use std::{env, path::PathBuf, sync::Arc};
use tower_http::services::ServeDir;

pub struct App {
    pub engine: Engine,
    pub rooms: rooms::Rooms,
    pub queue: rooms::MatchQueue,
    pub puzzles: Vec<puzzles::Puzzle>,
    pub music_dir: PathBuf,
    pub upload_password: String,
    pub ytm_api: String,
    pub music_cache: ytmusic::Cache,
    pub max_rooms: usize,
    pub public_url: String,
}

fn var(k: &str, d: &str) -> String {
    env::var(k).ok().filter(|v| !v.is_empty()).unwrap_or_else(|| d.to_string())
}

macro_rules! asset {
    ($file:literal, $mime:literal) => {
        get(|| async { ([(header::CONTENT_TYPE, $mime), (header::CACHE_CONTROL, "no-cache")], include_str!(concat!("../web/", $file))) })
    };
}

#[tokio::main]
async fn main() {
    let port = var("SERVER_PORT", &var("PORT", "2088"));
    let music_dir = PathBuf::from(var("MUSIC_DIR", "music"));
    std::fs::create_dir_all(&music_dir).ok();
    let mut candidates = vec![];
    if let Ok(p) = env::var("STOCKFISH_PATH") { if !p.is_empty() { candidates.push(p); } }
    candidates.extend(["./bin/stockfish", "stockfish", "/usr/games/stockfish"].map(String::from));
    let workers = var("ENGINE_WORKERS", "2").parse().unwrap_or(2);
    let hash = var("ENGINE_HASH", "32").parse().unwrap_or(32);
    let app = Arc::new(App {
        engine: Engine::new(candidates, workers, hash).await,
        rooms: Default::default(),
        queue: Default::default(),
        puzzles: puzzles::load(&PathBuf::from("data/puzzles.json")),
        music_dir: music_dir.clone(),
        upload_password: var("UPLOAD_PASSWORD", ""),
        ytm_api: var("YTM_API_URL", "https://music.youtube.com/youtubei/v1"),
        music_cache: Default::default(),
        public_url: var("PUBLIC_URL", "http://cloud.fkri-cloud.my.id:2088").trim_end_matches('/').to_string(),
        max_rooms: var("MAX_ROOMS", "500").parse().unwrap_or(500),
    });
    if !app.engine.has_stockfish() {
        eprintln!("[peringatan] Stockfish tidak ditemukan, memakai mesin bawaan yang lemah.");
    }
    tokio::spawn(rooms::janitor(app.clone()));

    let router = Router::new()
        .route("/", asset!("index.html", "text/html; charset=utf-8"))
        .route("/app.js", asset!("app.js", "text/javascript; charset=utf-8"))
        .route("/icons.js", asset!("icons.js", "text/javascript; charset=utf-8"))
        .route("/board.js", asset!("board.js", "text/javascript; charset=utf-8"))
        .route("/player.js", asset!("player.js", "text/javascript; charset=utf-8"))
        .route("/style.css", asset!("style.css", "text/css; charset=utf-8"))
        .route("/icon.svg", asset!("icon.svg", "image/svg+xml"))
        .route("/manifest.json", asset!("manifest.json", "application/manifest+json"))
        .route("/api/info", get(info))
        .route("/api/rooms", post(rooms::create))
        .route("/ws/matchmaking", get(rooms::matchmaking_ws))
        .route("/ws/{id}", get(rooms::ws))
        .route("/api/puzzles", get(puzzles::list))
        .route("/api/puzzles/{id}", get(puzzles::get).post(puzzles::attempt))
        .route("/api/position", post(position))
        .route("/api/pgn", post(pgn))
        .route("/api/eval", post(evaluate))
        .route("/api/coach", post(coach::coach_api))
        .route("/api/coach/drills", get(coach::drills))
        .route("/api/music/library", get(music::library))
        .merge(ytmusic::routes())
        .route("/api/music/upload", post(music::upload).layer(DefaultBodyLimit::max(music::MAX_UPLOAD + 4096)))
        .nest_service("/music", ServeDir::new(&music_dir))
        .with_state(app.clone());

    let addr = format!("0.0.0.0:{port}");
    let listener = match tokio::net::TcpListener::bind(&addr).await {
        Ok(l) => l,
        Err(e) => { eprintln!("Gagal membuka port {port}: {e}"); std::process::exit(1); }
    };
    println!("Engine  : {}", app.engine.name());
    println!("Teka-teki: {}", app.puzzles.len());
    println!("Chessify siap di port {port}");
    println!("Alamat  : {}", app.public_url);
    let stop = async {
        #[cfg(unix)]
        {
            use tokio::signal::unix::{signal, SignalKind};
            let mut term = signal(SignalKind::terminate()).expect("sinyal");
            tokio::select! { _ = tokio::signal::ctrl_c() => {}, _ = term.recv() => {} }
        }
        println!("Chessify berhenti.");
        std::process::exit(0); // koneksi WebSocket tidak perlu ditunggu
    };
    axum::serve(listener, router).with_graceful_shutdown(stop).await.expect("server");
}

async fn info(State(app): State<Arc<App>>) -> Json<Value> {
    let active_rooms = app.rooms.lock().await.len();
    let queued = app.queue.lock().await.len();
    Json(json!({
        "bots": bots::BOTS,
        "stockfish": app.engine.has_stockfish(),
        "publicUrl": app.public_url,
        "activeRooms": active_rooms,
        "queuedPlayers": queued,
        "puzzleCount": app.puzzles.len(),
    }))
}

#[derive(Deserialize)]
struct PosReq {
    #[serde(default)] fen: String,
    #[serde(default)] uci: String,
    #[serde(default)] ucis: Vec<String>,
    #[serde(default)] movetime: u64,
    #[serde(default)] lines: u32,
}

fn parse_fen(f: &str) -> Result<shakmaty::Chess, (StatusCode, String)> {
    if f.is_empty() { return Ok(Default::default()); }
    if f.len() > 100 { return Err((StatusCode::BAD_REQUEST, "FEN tidak valid".into())); }
    chess::from_fen(f).ok_or((StatusCode::BAD_REQUEST, "FEN tidak valid".into()))
}

fn describe(p: &shakmaty::Chess) -> Value {
    json!({"fen": chess::fen(p), "turn": chess::side(p.turn()), "legal": chess::legal(p),
        "check": chess::check_square(p), "mate": p.is_checkmate(), "over": p.is_game_over()})
}

/// Info posisi; bila `uci` diisi, mainkan langkahnya.
async fn position(Json(r): Json<PosReq>) -> Result<impl IntoResponse, (StatusCode, String)> {
    let mut p = parse_fen(&r.fen)?;
    let mut san = None;
    if !r.uci.is_empty() {
        let m = chess::parse_uci(&p, &r.uci).ok_or((StatusCode::BAD_REQUEST, "Langkah ilegal".into()))?;
        san = Some(chess::play(&mut p, m));
    }
    let mut v = describe(&p);
    v["san"] = json!(san);
    Ok(Json(v))
}

#[derive(Deserialize)]
struct PgnReq {
    pgn: String,
}

async fn pgn(Json(r): Json<PgnReq>) -> Result<Json<Value>, (StatusCode, String)> {
    let (mut p, moves) = chess::pgn_moves(&r.pgn).map_err(|e| (StatusCode::BAD_REQUEST, e))?;
    let start = chess::fen(&p);
    let list: Vec<Value> = moves.into_iter().map(|m| {
        let uci = chess::uci(m);
        let san = chess::play(&mut p, m);
        json!({"uci": uci, "san": san, "fen": chess::fen(&p)})
    }).collect();
    Ok(Json(json!({"start": start, "moves": list})))
}

/// Evaluasi satu posisi. Skor selalu dari sudut pandang Putih.
async fn evaluate(State(app): State<Arc<App>>, Json(r): Json<PosReq>) -> Result<Json<Value>, (StatusCode, String)> {
    let p = parse_fen(&r.fen)?;
    let opening = coach::detect_opening(&r.ucis);
    let in_book = coach::is_book_prefix(&r.ucis);
    if p.is_game_over() {
        let cp = if p.is_checkmate() { if p.turn() == Color::White { -10000 } else { 10000 } } else { 0 };
        return Ok(Json(json!({"cp": cp, "mate": null, "best": null, "bestSan": null, "lines": [], "over": true, "opening": opening, "inBook": in_book})));
    }
    let opts = Opts { movetime: r.movetime.clamp(50, 3000), multipv: r.lines.clamp(1, 3), ..Default::default() };
    let lines = app.engine.search(&p, opts).await.ok_or((StatusCode::SERVICE_UNAVAILABLE, "Engine sibuk".to_string()))?;
    let sign = if p.turn() == Color::White { 1 } else { -1 };
    let out: Vec<Value> = lines.iter().map(|l| {
        let mut q = p.clone();
        let san: Vec<String> = l.pv.iter().map_while(|u| chess::parse_uci(&q, u).map(|m| chess::play(&mut q, m))).collect();
        json!({"cp": l.cp.map(|c| c * sign), "mate": l.mate.map(|m| m * sign), "depth": l.depth, "uci": l.pv.first(), "san": san})
    }).collect();
    let first = out.first().cloned().unwrap_or_default();
    let best_san = first["san"].as_array().and_then(|a| a.first()).and_then(|v| v.as_str());
    Ok(Json(json!({
        "cp": first["cp"],
        "mate": first["mate"],
        "best": first["uci"],
        "bestSan": best_san,
        "lines": out,
        "over": false,
        "opening": opening,
        "inBook": in_book,
    })))
}
