//! Teka-teki: kumpulan bawaan + tambahan dari data/puzzles.json.
use crate::{chess, App};
use axum::{extract::{Path, State}, http::StatusCode, Json};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use shakmaty::Position;
use std::{collections::HashSet, sync::Arc};

#[derive(Serialize, Deserialize, Clone)]
pub struct Puzzle {
    pub id: String,
    pub fen: String,
    /// Giliran pemecah di indeks genap, balasan lawan di indeks ganjil.
    pub moves: Vec<String>,
    pub theme: String,
    pub rating: u32,
}

fn valid(p: &Puzzle) -> bool {
    let Some(mut pos) = chess::from_fen(&p.fen) else { return false };
    if p.moves.len() % 2 == 0 { return false; }
    p.moves.iter().all(|u| chess::parse_uci(&pos, u).map(|m| pos.play_unchecked(m)).is_some())
}

pub fn load(extra: &std::path::Path) -> Vec<Puzzle> {
    let mut all: Vec<Puzzle> = serde_json::from_str(include_str!("../web/puzzles.json")).expect("puzzles.json bawaan");
    match std::fs::read_to_string(extra).map(|s| serde_json::from_str::<Vec<Puzzle>>(&s)) {
        Ok(Ok(more)) => all.extend(more),
        Ok(Err(e)) => eprintln!("[teka-teki] {} tidak bisa dibaca: {e}", extra.display()),
        Err(_) => {}
    }
    let mut seen = HashSet::new();
    all.retain(|p| valid(p) && seen.insert(p.id.clone()));
    all.sort_by_key(|p| p.rating);
    all
}

pub async fn list(State(app): State<Arc<App>>) -> Json<Value> {
    Json(json!(app.puzzles.iter()
        .map(|p| json!({"id": p.id, "theme": p.theme, "rating": p.rating})).collect::<Vec<_>>()))
}

/// Posisi setelah `ply` langkah solusi dimainkan.
fn view(p: &Puzzle, ply: usize) -> Option<Value> {
    let mut pos = chess::from_fen(&p.fen)?;
    let solver = chess::side(pos.turn());
    let mut last = None;
    let mut sans = Vec::new();
    for u in p.moves.iter().take(ply) {
        let m = chess::parse_uci(&pos, u)?;
        sans.push(chess::play(&mut pos, m));
        last = Some(u.clone());
    }
    Some(json!({
        "id": p.id, "theme": p.theme, "rating": p.rating, "side": solver,
        "ply": ply, "totalMoves": p.moves.len(), "startFen": p.fen,
        "fen": chess::fen(&pos), "legal": chess::legal(&pos),
        "check": chess::check_square(&pos), "last": last, "sans": sans
    }))
}

fn find<'a>(app: &'a App, id: &str) -> Result<&'a Puzzle, StatusCode> {
    app.puzzles.iter().find(|p| p.id == id).ok_or(StatusCode::NOT_FOUND)
}

pub async fn get(State(app): State<Arc<App>>, Path(id): Path<String>) -> Result<Json<Value>, StatusCode> {
    view(find(&app, &id)?, 0).map(Json).ok_or(StatusCode::INTERNAL_SERVER_ERROR)
}

#[derive(Deserialize)]
pub struct Attempt {
    ply: usize,
    #[serde(default)] uci: String,
    #[serde(default)] hint: bool,
}

pub async fn attempt(
    State(app): State<Arc<App>>, Path(id): Path<String>, Json(a): Json<Attempt>,
) -> Result<Json<Value>, StatusCode> {
    let p = find(&app, &id)?;
    if a.ply >= p.moves.len() || a.ply % 2 != 0 { return Err(StatusCode::BAD_REQUEST); }
    let expected = &p.moves[a.ply];
    if a.hint { return Ok(Json(json!({"hint": &expected[..2], "move": expected}))); }
    let mut pos = chess::from_fen(&p.fen).ok_or(StatusCode::INTERNAL_SERVER_ERROR)?;
    for u in &p.moves[..a.ply] {
        pos.play_unchecked(chess::parse_uci(&pos, u).ok_or(StatusCode::INTERNAL_SERVER_ERROR)?);
    }
    let m = chess::parse_uci(&pos, &a.uci).ok_or(StatusCode::BAD_REQUEST)?;
    let san = chess::play(&mut pos, m);
    // Skakmat apa pun dianggap benar, walau berbeda dari solusi.
    let mated = pos.is_checkmate();
    if !mated && &a.uci != expected { return Ok(Json(json!({"correct": false}))); }
    let done = mated || a.ply + 1 >= p.moves.len();
    let next = if done {
        json!({"fen": chess::fen(&pos), "check": chess::check_square(&pos), "last": a.uci, "legal": [], "san": san})
    } else {
        view(p, a.ply + 2).ok_or(StatusCode::INTERNAL_SERVER_ERROR)?
    };
    // Posisi antara (setelah langkah pemain, sebelum balasan) untuk animasi.
    Ok(Json(json!({"correct": true, "done": done, "san": san, "mid": {"fen": chess::fen(&pos), "check": chess::check_square(&pos), "last": a.uci}, "next": next})))
}
