//! Ruang permainan & pencarian lawan otomatis (matchmaking), lewat WebSocket.
use crate::{bots, chess, coach, App};
use axum::{
    extract::{ws::{Message, WebSocket, WebSocketUpgrade}, Path, Query, State},
    http::StatusCode, response::Response, Json,
};
use futures_util::{SinkExt, StreamExt};
use rand::Rng;
use serde::Deserialize;
use serde_json::{json, Value};
use shakmaty::{Chess, Color, Position};
use std::{collections::HashMap, sync::Arc, time::Instant};
use tokio::sync::{mpsc, Mutex};

type Tx = mpsc::Sender<String>;

#[derive(Default)]
struct Seat {
    token: Option<String>,
    name: String,
}

pub struct WaitingPlayer {
    pub id: u64,
    pub name: String,
    pub minutes: u64,
    pub increment: u64,
    pub color: String,
    pub tx: Tx,
}

pub type MatchQueue = Mutex<Vec<WaitingPlayer>>;

pub struct Room {
    start_fen: Option<String>,
    pos: Chess,
    ucis: Vec<String>,
    sans: Vec<String>,
    hashes: Vec<u64>,
    seats: [Seat; 2], // 0 = putih, 1 = hitam
    bot: Option<(String, u32)>,
    quick_match: bool,
    base_ms: u64,
    inc_ms: u64,
    clock: [u64; 2],
    turn_since: Option<Instant>,
    result: Option<(String, String)>, // (skor, alasan)
    draw_offer: Option<usize>,
    rematch: Option<usize>,
    conns: HashMap<u64, (Option<usize>, Tx)>,
    next_conn: u64,
    version: u64,
    thinking: bool,
    pub touched: Instant,
}

pub type Rooms = Mutex<HashMap<String, Arc<Mutex<Room>>>>;

fn idx(c: Color) -> usize {
    if c == Color::White { 0 } else { 1 }
}

fn token(n: usize) -> String {
    const A: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let mut r = rand::rng();
    (0..n).map(|_| A[r.random_range(0..A.len())] as char).collect()
}

fn clean(s: &str, max: usize) -> String {
    s.chars().filter(|c| !c.is_control()).take(max).collect::<String>().trim().to_string()
}

impl Room {
    fn reset(&mut self) {
        self.pos = self.start_fen.as_deref().and_then(chess::from_fen).unwrap_or_default();
        self.ucis.clear();
        self.sans.clear();
        self.hashes = vec![chess::hash(&self.pos)];
        self.clock = [self.base_ms; 2];
        self.turn_since = None;
        self.result = None;
        self.draw_offer = None;
        self.rematch = None;
        self.version += 1;
    }
    fn remaining(&self) -> [u64; 2] {
        let mut c = self.clock;
        if let (Some(t), None) = (self.turn_since, &self.result) {
            let i = idx(self.pos.turn());
            c[i] = c[i].saturating_sub(t.elapsed().as_millis() as u64);
        }
        c
    }
    fn flag_check(&mut self) -> bool {
        if self.base_ms == 0 || self.result.is_some() || self.turn_since.is_none() { return false; }
        let i = idx(self.pos.turn());
        if self.remaining()[i] > 0 { return false; }
        self.clock[i] = 0;
        let winner = self.pos.turn().other();
        self.result = Some(if self.pos.has_insufficient_material(winner) {
            ("1/2-1/2".into(), "Waktu habis, bidak lawan tidak cukup".into())
        } else {
            (if winner == Color::White { "1-0" } else { "0-1" }.into(), "Waktu habis".into())
        });
        self.version += 1;
        true
    }
    fn apply(&mut self, uci: &str) -> bool {
        if self.result.is_some() || self.flag_check() { return false; }
        let Some(m) = chess::parse_uci(&self.pos, uci) else { return false };
        let mover = idx(self.pos.turn());
        if self.base_ms > 0 {
            if let Some(t) = self.turn_since {
                self.clock[mover] = self.clock[mover].saturating_sub(t.elapsed().as_millis() as u64) + self.inc_ms;
            }
        }
        self.ucis.push(chess::uci(m));
        self.sans.push(chess::play(&mut self.pos, m));
        self.hashes.push(chess::hash(&self.pos));
        self.turn_since = Some(Instant::now());
        self.draw_offer = None;
        self.version += 1;
        let h = *self.hashes.last().expect("ada");
        let draw = |r: &str| Some(("1/2-1/2".to_string(), r.to_string()));
        self.result = if self.pos.is_checkmate() {
            Some((if mover == 0 { "1-0" } else { "0-1" }.into(), "Skakmat".into()))
        } else if self.pos.is_stalemate() {
            draw("Pat (stalemate)")
        } else if self.pos.is_insufficient_material() {
            draw("Bidak tidak cukup")
        } else if self.pos.halfmoves() >= 100 {
            draw("Aturan 50 langkah")
        } else if self.hashes.iter().filter(|x| **x == h).count() >= 3 {
            draw("Pengulangan tiga kali")
        } else {
            None
        };
        true
    }
    fn undo_to(&mut self, len: usize) {
        let keep: Vec<String> = self.ucis[..len].to_vec();
        let clock = self.clock;
        self.reset();
        for u in keep { self.apply(&u); }
        self.clock = clock;
    }
    fn state(&self, you: Option<usize>) -> Value {
        let online = |i: usize| self.conns.values().any(|c| c.0 == Some(i));
        let player = |i: usize| {
            let is_bot = self.bot.is_some() && self.seats[i].token.is_none();
            json!({"name": self.seats[i].name, "bot": is_bot, "online": is_bot || online(i),
                   "taken": is_bot || self.seats[i].token.is_some()})
        };
        let can_move = you.is_some_and(|i| i == idx(self.pos.turn())) && self.result.is_none()
            && self.seats.iter().enumerate().all(|(i, s)| s.token.is_some() || (self.bot.is_some() && Some(i) != you));
        json!({
            "type": "state",
            "startFen": self.start_fen,
            "fen": chess::fen(&self.pos),
            "turn": chess::side(self.pos.turn()),
            "moves": self.sans, "ucis": self.ucis,
            "opening": if self.start_fen.is_none() { coach::detect_opening(&self.ucis) } else { None },
            "legal": if can_move { chess::legal(&self.pos) } else { vec![] },
            "check": chess::check_square(&self.pos),
            "result": self.result.as_ref().map(|r| json!({"score": r.0, "reason": r.1})),
            "clock": if self.base_ms > 0 { Some(self.remaining()) } else { None },
            "baseMs": self.base_ms,
            "incMs": self.inc_ms,
            "running": self.turn_since.is_some() && self.result.is_none(),
            "players": [player(0), player(1)],
            "you": you.map(|i| if i == 0 { "w" } else { "b" }),
            "bot": self.bot.as_ref().map(|b| &b.0),
            "quick": self.quick_match,
            "drawOffer": self.draw_offer.map(|i| if i == 0 { "w" } else { "b" }),
            "rematch": self.rematch.map(|i| if i == 0 { "w" } else { "b" }),
        })
    }
    fn send_all(&mut self) {
        self.touched = Instant::now();
        let msgs: Vec<_> = self.conns.values().map(|(s, tx)| (tx.clone(), self.state(*s).to_string())).collect();
        for (tx, m) in msgs { let _ = tx.try_send(m); }
    }
    fn relay(&self, from: u64, v: Value, include_self: bool) {
        let s = v.to_string();
        for (id, (_, tx)) in &self.conns {
            if include_self || *id != from { let _ = tx.try_send(s.clone()); }
        }
    }
}

#[derive(Deserialize)]
pub struct Create {
    mode: String,
    #[serde(default)] name: String,
    #[serde(default)] color: String,
    #[serde(default)] minutes: u64,
    #[serde(default)] increment: u64,
    #[serde(default)] bot: String,
    #[serde(default)] elo: u32,
    #[serde(default)] fen: String,
}

pub async fn create(State(app): State<Arc<App>>, Json(c): Json<Create>) -> Result<Json<Value>, (StatusCode, String)> {
    let mut rooms = app.rooms.lock().await;
    if rooms.len() >= app.max_rooms {
        return Err((StatusCode::SERVICE_UNAVAILABLE, "Server penuh, coba lagi nanti".into()));
    }
    let start_fen = if c.fen.trim().is_empty() {
        None
    } else {
        chess::from_fen(c.fen.trim()).ok_or((StatusCode::BAD_REQUEST, "FEN tidak valid".into()))?;
        Some(c.fen.trim().to_string())
    };
    let me = match c.color.as_str() {
        "w" => 0,
        "b" => 1,
        _ => rand::rng().random_range(0..2),
    };
    let bot = if c.mode == "bot" {
        let id = if c.bot == "custom" { "custom" } else { bots::find(&c.bot).ok_or((StatusCode::BAD_REQUEST, "Bot tidak dikenal".into()))?.id };
        Some((id.to_string(), c.elo.clamp(1320, 3190)))
    } else {
        None
    };
    let base_ms = c.minutes.min(180) * 60_000;
    let mut room = Room {
        start_fen, pos: Chess::default(), ucis: vec![], sans: vec![], hashes: vec![],
        seats: Default::default(), bot: bot.clone(), quick_match: false, base_ms, inc_ms: c.increment.min(60) * 1000,
        clock: [base_ms; 2], turn_since: None, result: None, draw_offer: None, rematch: None,
        conns: HashMap::new(), next_conn: 0, version: 0, thinking: false, touched: Instant::now(),
    };
    room.reset();
    let tk = token(24);
    let name = clean(&c.name, 20);
    room.seats[me] = Seat { token: Some(tk.clone()), name: if name.is_empty() { "Pemain".into() } else { name } };
    if let Some((id, elo)) = &bot {
        room.seats[1 - me].name = bots::find(id).map(|b| b.name.to_string()).unwrap_or_else(|| format!("Stockfish {elo}"));
    }
    let id = loop {
        let id = token(6);
        if !rooms.contains_key(&id) { break id; }
    };
    rooms.insert(id.clone(), Arc::new(Mutex::new(room)));
    Ok(Json(json!({"id": id, "token": tk})))
}

#[derive(Deserialize)]
pub struct Join {
    #[serde(default)] token: String,
    #[serde(default)] name: String,
}

pub async fn ws(
    State(app): State<Arc<App>>, Path(id): Path<String>, Query(q): Query<Join>, up: WebSocketUpgrade,
) -> Result<Response, StatusCode> {
    let room = app.rooms.lock().await.get(&id.to_uppercase()).cloned().ok_or(StatusCode::NOT_FOUND)?;
    Ok(up.max_message_size(4096).on_upgrade(move |s| session(app, room, s, q)))
}

async fn session(app: Arc<App>, room: Arc<Mutex<Room>>, socket: WebSocket, q: Join) {
    let (mut sink, mut stream) = socket.split();
    let (tx, mut rx) = mpsc::channel::<String>(64);
    let writer = tokio::spawn(async move {
        while let Some(m) = rx.recv().await {
            if sink.send(Message::Text(m.into())).await.is_err() { break; }
        }
    });
    let conn = {
        let mut r = room.lock().await;
        if r.conns.len() >= 50 { return; }
        let mut seat = (0..2).find(|i| !q.token.is_empty() && r.seats[*i].token.as_deref() == Some(q.token.as_str()));
        if seat.is_none() && r.bot.is_none() {
            if let Some(i) = (0..2).find(|i| r.seats[*i].token.is_none()) {
                let tk = token(24);
                let name = clean(&q.name, 20);
                r.seats[i] = Seat { token: Some(tk.clone()), name: if name.is_empty() { "Teman".into() } else { name } };
                let _ = tx.try_send(json!({"type": "joined", "token": tk}).to_string());
                seat = Some(i);
            }
        }
        r.next_conn += 1;
        let conn = r.next_conn;
        r.conns.insert(conn, (seat, tx.clone()));
        r.send_all();
        conn
    };
    maybe_bot(app.clone(), room.clone());
    while let Some(Ok(msg)) = stream.next().await {
        let Message::Text(t) = msg else { continue };
        let Ok(v) = serde_json::from_str::<Value>(&t) else { continue };
        handle(&room, conn, &v).await;
        maybe_bot(app.clone(), room.clone());
    }
    let mut r = room.lock().await;
    r.conns.remove(&conn);
    r.send_all();
    drop(r);
    writer.abort();
}

async fn handle(room: &Arc<Mutex<Room>>, conn: u64, v: &Value) {
    let mut r = room.lock().await;
    let seat = r.conns.get(&conn).and_then(|c| c.0); // bisa berubah setelah tanding ulang
    let text = |k: &str, n: usize| clean(v[k].as_str().unwrap_or(""), n);
    let Some(me) = seat else { return }; // penonton hanya menyimak
    let side = if me == 0 { "w" } else { "b" };
    match v["type"].as_str().unwrap_or("") {
        "move" => {
            let ready = r.bot.is_some() || r.seats.iter().all(|s| s.token.is_some());
            if ready && idx(r.pos.turn()) == me { r.apply(&text("uci", 5)); }
        }
        "resign" if r.result.is_none() => {
            r.result = Some((if me == 0 { "0-1" } else { "1-0" }.into(), "Menyerah".into()));
            r.version += 1;
        }
        "draw" if r.result.is_none() && r.bot.is_none() => {
            if r.draw_offer == Some(1 - me) {
                r.result = Some(("1/2-1/2".into(), "Disepakati seri".into()));
                r.version += 1;
            } else {
                r.draw_offer = Some(me);
            }
        }
        "takeback" if r.bot.is_some() && r.result.is_none() => {
            let n = r.ucis.len();
            let mine_to_move = idx(r.pos.turn()) == me;
            let back = if mine_to_move { 2 } else { 1 };
            if n >= back { r.undo_to(n - back); }
        }
        "rematch" if r.result.is_some() => {
            if r.bot.is_some() || r.rematch == Some(1 - me) {
                r.seats.swap(0, 1);
                for c in r.conns.values_mut() { c.0 = c.0.map(|i| 1 - i); }
                r.reset();
            } else {
                r.rematch = Some(me);
            }
        }
        "chat" => {
            let msg = text("text", 200);
            if !msg.is_empty() {
                let name = r.seats[me].name.clone();
                r.relay(conn, json!({"type": "chat", "from": name, "side": side, "text": msg}), true);
            }
            return;
        }
        "music" => {
            let t = &v["track"];
            let f = |k: &str| clean(t[k].as_str().unwrap_or(""), 200);
            let name = r.seats[me].name.clone();
            r.relay(conn, json!({"type": "music", "from": name,
                "track": {"source": f("source"), "id": f("id"), "title": f("title"), "artist": f("artist")}}), false);
            return;
        }
        _ => return,
    }
    r.send_all();
}

fn maybe_bot(app: Arc<App>, room: Arc<Mutex<Room>>) {
    tokio::spawn(async move {
        loop {
            let (pos, id, elo, version) = {
                let mut r = room.lock().await;
                let Some((id, elo)) = r.bot.clone() else { return };
                if r.thinking || r.result.is_some() || r.seats[idx(r.pos.turn())].token.is_some() { return; }
                r.thinking = true;
                (r.pos.clone(), id, elo, r.version)
            };
            tokio::time::sleep(std::time::Duration::from_millis(450)).await;
            let mv = bots::choose(&app.engine, &pos, &id, elo).await;
            let mut r = room.lock().await;
            r.thinking = false;
            if r.version != version { continue; } // posisi berubah, hitung ulang
            match mv {
                Some(m) => { r.apply(&m); r.send_all(); }
                None => r.relay(0, json!({"type": "error", "text": "Engine sibuk, muat ulang halaman"}), true),
            }
            return;
        }
    });
}

/// Periksa jam habis dan bersihkan ruang lama.
pub async fn janitor(app: Arc<App>) {
    let mut tick = tokio::time::interval(std::time::Duration::from_millis(500));
    loop {
        tick.tick().await;
        let all: Vec<_> = app.rooms.lock().await.iter().map(|(k, v)| (k.clone(), v.clone())).collect();
        let mut dead = vec![];
        for (id, room) in all {
            let mut r = room.lock().await;
            if r.flag_check() { r.send_all(); }
            let idle = r.touched.elapsed().as_secs();
            if r.conns.is_empty() && idle > 2 * 3600 { dead.push(id); }
        }
        if !dead.is_empty() {
            let mut rooms = app.rooms.lock().await;
            for d in dead { rooms.remove(&d); }
        }
    }
}

#[derive(Deserialize)]
pub struct MatchQuery {
    #[serde(default)] name: String,
    #[serde(default = "default_min")] minutes: u64,
    #[serde(default)] increment: u64,
    #[serde(default)] color: String,
}

fn default_min() -> u64 { 10 }

pub async fn matchmaking_ws(
    State(app): State<Arc<App>>, Query(q): Query<MatchQuery>, up: WebSocketUpgrade,
) -> Response {
    up.max_message_size(2048).on_upgrade(move |s| matchmaking_session(app, s, q))
}

fn compatible_color(a: &str, b: &str) -> bool {
    !((a == "w" && b == "w") || (a == "b" && b == "b"))
}

fn compatible_time(a: (u64, u64), b: (u64, u64)) -> bool {
    a.0 == 999 || b.0 == 999 || a == b
}

async fn matchmaking_session(app: Arc<App>, socket: WebSocket, q: MatchQuery) {
    let (mut sink, mut stream) = socket.split();
    let (tx, mut rx) = mpsc::channel::<String>(16);
    let writer = tokio::spawn(async move {
        while let Some(m) = rx.recv().await {
            if sink.send(Message::Text(m.into())).await.is_err() { break; }
        }
    });

    let my_name = {
        let n = clean(&q.name, 20);
        if n.is_empty() { "Pemain".into() } else { n }
    };
    let my_color = match q.color.as_str() { "w" | "b" => q.color.clone(), _ => "r".into() };
    let my_id: u64 = rand::rng().random();
    let mut matched_now = false;

    {
        let mut queue = app.queue.lock().await;
        queue.retain(|w| !w.tx.is_closed());
        let pos_idx = queue.iter().position(|w| {
            compatible_time((w.minutes, w.increment), (q.minutes, q.increment))
                && compatible_color(&w.color, &my_color)
        });
        if let Some(i) = pos_idx {
            let opp = queue.remove(i);
            let mut rooms = app.rooms.lock().await;
            if rooms.len() < app.max_rooms {
                let (mins, inc) = if q.minutes != 999 { (q.minutes, q.increment) }
                    else if opp.minutes != 999 { (opp.minutes, opp.increment) }
                    else { (10, 0) };
                let base_ms = mins.min(180) * 60_000;
                let inc_ms = inc.min(60) * 1000;
                let opp_white = match (opp.color.as_str(), my_color.as_str()) {
                    ("w", _) | (_, "b") => true,
                    ("b", _) | (_, "w") => false,
                    _ => rand::rng().random_bool(0.5),
                };
                let tk_opp = token(24);
                let tk_me = token(24);
                let mut room = Room {
                    start_fen: None, pos: Chess::default(), ucis: vec![], sans: vec![], hashes: vec![],
                    seats: Default::default(), bot: None, quick_match: true, base_ms, inc_ms,
                    clock: [base_ms; 2], turn_since: None, result: None, draw_offer: None, rematch: None,
                    conns: HashMap::new(), next_conn: 0, version: 0, thinking: false, touched: Instant::now(),
                };
                room.reset();
                if opp_white {
                    room.seats[0] = Seat { token: Some(tk_opp.clone()), name: opp.name.clone() };
                    room.seats[1] = Seat { token: Some(tk_me.clone()), name: my_name.clone() };
                } else {
                    room.seats[0] = Seat { token: Some(tk_me.clone()), name: my_name.clone() };
                    room.seats[1] = Seat { token: Some(tk_opp.clone()), name: opp.name.clone() };
                }
                let id = loop {
                    let id = token(6);
                    if !rooms.contains_key(&id) { break id; }
                };
                rooms.insert(id.clone(), Arc::new(Mutex::new(room)));
                let _ = opp.tx.try_send(json!({
                    "type": "matched", "roomId": id, "token": tk_opp,
                    "side": if opp_white { "w" } else { "b" }, "opponent": my_name
                }).to_string());
                let _ = tx.try_send(json!({
                    "type": "matched", "roomId": id, "token": tk_me,
                    "side": if opp_white { "b" } else { "w" }, "opponent": opp.name
                }).to_string());
                matched_now = true;
            } else {
                queue.insert(i, opp);
                let _ = tx.try_send(json!({"type": "error", "text": "Server penuh, coba lagi nanti"}).to_string());
            }
        }
        if !matched_now {
            queue.push(WaitingPlayer {
                id: my_id, name: my_name, minutes: q.minutes, increment: q.increment,
                color: my_color, tx: tx.clone(),
            });
            let _ = tx.try_send(json!({"type": "waiting", "queued": queue.len()}).to_string());
        }
    }

    if !matched_now {
        while let Some(Ok(msg)) = stream.next().await {
            if let Message::Text(t) = msg {
                if t.contains("cancel") { break; }
            }
        }
        let mut queue = app.queue.lock().await;
        queue.retain(|w| w.id != my_id);
    } else {
        tokio::time::sleep(std::time::Duration::from_millis(500)).await;
    }
    writer.abort();
}

