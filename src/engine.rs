//! Kolam proses Stockfish (protokol UCI) + mesin cadangan bawaan.
use crate::chess;
use serde::Serialize;
use shakmaty::{Chess, Position, Role};
use std::{process::Stdio, time::Duration};
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader, Lines},
    process::{Child, ChildStdin, ChildStdout, Command},
    sync::{Mutex, Semaphore},
};

#[derive(Clone, Default)]
pub struct Opts {
    pub movetime: u64,
    pub depth: Option<u32>,
    pub elo: Option<u32>,
    pub multipv: u32,
}

#[derive(Clone, Serialize)]
pub struct Line {
    pub cp: Option<i32>,
    pub mate: Option<i32>,
    pub depth: u32,
    pub pv: Vec<String>,
}

struct Proc {
    _child: Child,
    stdin: ChildStdin,
    out: Lines<BufReader<ChildStdout>>,
}

impl Proc {
    async fn send(&mut self, s: &str) -> std::io::Result<()> {
        self.stdin.write_all(format!("{s}\n").as_bytes()).await
    }
    async fn wait_for(&mut self, prefix: &str) -> std::io::Result<String> {
        while let Some(l) = self.out.next_line().await? {
            if l.starts_with(prefix) { return Ok(l); }
        }
        Err(std::io::ErrorKind::UnexpectedEof.into())
    }
    async fn start(path: &str, hash: u32) -> std::io::Result<Proc> {
        let mut child = Command::new(path)
            .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null())
            .kill_on_drop(true).spawn()?;
        let stdin = child.stdin.take().expect("stdin");
        let out = BufReader::new(child.stdout.take().expect("stdout")).lines();
        let mut p = Proc { _child: child, stdin, out };
        p.send("uci").await?;
        p.wait_for("uciok").await?;
        p.send(&format!("setoption name Hash value {hash}")).await?;
        p.send("setoption name Threads value 1").await?;
        p.send("isready").await?;
        p.wait_for("readyok").await?;
        Ok(p)
    }
    async fn search(&mut self, fen: &str, o: &Opts) -> std::io::Result<Vec<Line>> {
        let multipv = o.multipv.max(1);
        self.send(&format!("setoption name MultiPV value {multipv}")).await?;
        self.send(&format!("setoption name UCI_LimitStrength value {}", o.elo.is_some())).await?;
        if let Some(e) = o.elo {
            self.send(&format!("setoption name UCI_Elo value {}", e.clamp(1320, 3190))).await?;
        }
        self.send(&format!("position fen {fen}")).await?;
        let mut go = format!("go movetime {}", o.movetime);
        if let Some(d) = o.depth { go = format!("go depth {d}"); }
        self.send(&go).await?;
        let mut lines: Vec<Option<Line>> = vec![None; multipv as usize];
        while let Some(l) = self.out.next_line().await? {
            if let Some(rest) = l.strip_prefix("bestmove ") {
                let best = rest.split_whitespace().next().unwrap_or("").to_string();
                let mut res: Vec<Line> = lines.into_iter().flatten().collect();
                // Saat kekuatan dibatasi, bestmove bisa berbeda dari baris PV pertama.
                if o.elo.is_some() && res.first().and_then(|x| x.pv.first()) != Some(&best) && best != "(none)" {
                    res.insert(0, Line { cp: Some(0), mate: None, depth: 0, pv: vec![best] });
                }
                return Ok(res);
            }
            if !l.starts_with("info ") || !l.contains(" pv ") || l.contains("bound") { continue; }
            let w: Vec<&str> = l.split_whitespace().collect();
            let after = |k: &str| w.iter().position(|x| *x == k).and_then(|i| w.get(i + 1));
            let idx: usize = after("multipv").and_then(|v| v.parse().ok()).unwrap_or(1);
            let pv = w.iter().skip_while(|x| **x != "pv").skip(1).take(10).map(|s| s.to_string()).collect();
            if idx >= 1 && idx <= lines.len() {
                lines[idx - 1] = Some(Line {
                    cp: after("cp").and_then(|v| v.parse().ok()),
                    mate: after("mate").and_then(|v| v.parse().ok()),
                    depth: after("depth").and_then(|v| v.parse().ok()).unwrap_or(0),
                    pv,
                });
            }
        }
        Err(std::io::ErrorKind::UnexpectedEof.into())
    }
}

pub struct Engine {
    path: Option<String>,
    hash: u32,
    slots: Semaphore,
    idle: Mutex<Vec<Proc>>,
}

impl Engine {
    pub async fn new(candidates: Vec<String>, workers: usize, hash: u32) -> Engine {
        let mut found = None;
        let mut idle = Vec::new();
        for c in candidates {
            match tokio::time::timeout(Duration::from_secs(20), Proc::start(&c, hash)).await {
                Ok(Ok(p)) => { idle.push(p); found = Some(c); break; }
                _ => continue,
            }
        }
        Engine { path: found, hash, slots: Semaphore::new(workers.max(1)), idle: Mutex::new(idle) }
    }
    pub fn name(&self) -> &str {
        self.path.as_deref().unwrap_or("bawaan")
    }
    pub fn has_stockfish(&self) -> bool {
        self.path.is_some()
    }
    /// Cari langkah. `None` bila server sibuk atau posisi sudah selesai.
    pub async fn search(&self, pos: &Chess, o: Opts) -> Option<Vec<Line>> {
        if pos.is_game_over() { return None; }
        let _slot = tokio::time::timeout(Duration::from_secs(20), self.slots.acquire()).await.ok()?.ok()?;
        let Some(path) = &self.path else {
            let p = pos.clone();
            return tokio::task::spawn_blocking(move || vec![builtin(&p, 3, 0)]).await.ok();
        };
        let mut proc = match self.idle.lock().await.pop() {
            Some(p) => p,
            None => Proc::start(path, self.hash).await.ok()?,
        };
        let limit = Duration::from_millis(o.movetime + 10_000);
        match tokio::time::timeout(limit, proc.search(&chess::fen(pos), &o)).await {
            Ok(Ok(r)) if !r.is_empty() => { self.idle.lock().await.push(proc); Some(r) }
            _ => None, // proses macet dibuang (kill_on_drop)
        }
    }
}

fn value(r: Role) -> i32 {
    match r { Role::Pawn => 100, Role::Knight => 320, Role::Bishop => 330, Role::Rook => 500, Role::Queen => 900, Role::King => 0 }
}

fn eval(p: &Chess) -> i32 {
    let mut s = 0;
    for (sq, pc) in p.board().clone() {
        let (f, r) = (u32::from(sq.file()) as i32, u32::from(sq.rank()) as i32);
        let center = 6 - ((2 * f - 7).abs() + (2 * r - 7).abs()) / 2;
        let pos = if pc.role == Role::King { 0 } else { center * 4 };
        let v = value(pc.role) + pos;
        s += if pc.color == p.turn() { v } else { -v };
    }
    s
}

fn negamax(p: &Chess, depth: u32, mut a: i32, b: i32) -> i32 {
    let moves = p.legal_moves();
    if moves.is_empty() {
        return if p.is_check() { -100_000 - depth as i32 } else { 0 };
    }
    if depth == 0 { return eval(p); }
    let mut ms: Vec<_> = moves.into_iter().collect();
    ms.sort_by_key(|m| -m.capture().map_or(0, value));
    for m in ms {
        let mut n = p.clone();
        n.play_unchecked(m);
        a = a.max(-negamax(&n, depth - 1, -b, -a));
        if a >= b { break; }
    }
    a
}

/// Mesin sederhana untuk bot pemula dan cadangan bila Stockfish tidak ada.
pub fn builtin(p: &Chess, depth: u32, noise: i32) -> Line {
    use rand::Rng;
    let mut rng = rand::rng();
    let (mut best, mut score, mut raw) = (None, i32::MIN, 0);
    for m in p.legal_moves() {
        let mut n = p.clone();
        n.play_unchecked(m);
        let v = -negamax(&n, depth.saturating_sub(1), -200_000, 200_000);
        let s = v + rng.random_range(0..=noise.max(1));
        if s > score { score = s; raw = v; best = Some(m); }
    }
    Line { cp: Some(raw.clamp(-10_000, 10_000)), mate: None, depth, pv: best.map(chess::uci).into_iter().collect() }
}
