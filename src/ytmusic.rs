//! API musik di /api/music/... bersumber dari endpoint internal YouTube Music (tidak resmi, tanpa API key).
//! Hanya mengirim data lagu; audionya diputar oleh pemutar resmi YouTube.
use crate::App;
use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    response::{Html, Redirect},
    routing::get,
    Json, Router,
};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    collections::{HashMap, HashSet},
    sync::Arc,
    time::{Duration, Instant},
};

pub type Cache = tokio::sync::Mutex<HashMap<String, (Instant, Value)>>;
type Reply = Result<Json<Value>, (StatusCode, String)>;

/// Batasi permintaan keluar yang berjalan bersamaan.
static OUTBOUND: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(4);

const CATEGORIES: &[(&str, &str, &str)] = &[
    ("trending", "Sedang Tren", "lagu trending indonesia"),
    ("indonesia", "Hits Indonesia", "lagu indonesia hits terbaru"),
    ("galau", "Galau", "lagu galau indonesia"),
    ("pop", "Pop Barat", "top pop hits"),
    ("dangdut", "Dangdut", "dangdut koplo terbaru"),
    ("kpop", "K-Pop", "kpop hits"),
    ("jpop", "J-Pop", "jpop hits"),
    ("lofi", "Lo-Fi", "lofi chill beats"),
    ("akustik", "Akustik", "lagu akustik santai"),
    ("rock", "Rock", "rock indonesia terbaik"),
    ("hiphop", "Hip-Hop", "hip hop hits"),
    ("edm", "EDM", "edm hits"),
    ("nostalgia", "Nostalgia", "lagu nostalgia 2000an"),
    ("religi", "Religi", "lagu religi islami"),
    ("anime", "Anime", "anime songs"),
    ("fokus", "Fokus Catur", "instrumental focus music"),
];

const ENDPOINTS: &[(&str, &str)] = &[
    ("/api/music", "Daftar endpoint ini"),
    ("/api/music/search?q=", "Cari lagu"),
    ("/api/music/videos?q=", "Cari video musik"),
    ("/api/music/artists?q=", "Cari penyanyi"),
    ("/api/music/albums?q=", "Cari album"),
    ("/api/music/playlists?q=", "Cari playlist"),
    ("/api/music/suggest?q=", "Saran kata pencarian"),
    ("/api/music/artist/{id}", "Lagu teratas seorang penyanyi"),
    ("/api/music/album/{id}", "Isi album"),
    ("/api/music/playlist/{id}", "Isi playlist"),
    ("/api/music/radio/{videoId}", "Lagu-lagu serupa"),
    ("/api/music/categories", "Daftar kategori"),
    ("/api/music/category/{slug}", "Lagu per kategori"),
    ("/api/music/trending", "Lagu yang sedang tren"),
    ("/api/music/play?q=", "Langsung putar hasil pertama"),
    ("/api/music/play/{videoId}", "Halaman pemutar satu lagu"),
    ("/api/music/library", "Lagu di folder music/ server"),
    ("/music/{berkas}", "Berkas lagu di server"),
];

pub fn routes() -> Router<Arc<App>> {
    Router::new()
        .route("/api/music", get(index))
        .route("/api/music/search", get(|a, q| find(a, q, "EgWKAQIIAWoMEA4QChADEAQQCRAF")))
        .route("/api/music/videos", get(|a, q| find(a, q, "EgWKAQIQAWoMEA4QChADEAQQCRAF")))
        .route("/api/music/albums", get(|a, q| find(a, q, "EgWKAQIYAWoMEA4QChADEAQQCRAF")))
        .route("/api/music/artists", get(|a, q| find(a, q, "EgWKAQIgAWoMEA4QChADEAQQCRAF")))
        .route("/api/music/playlists", get(|a, q| find(a, q, "EgWKAQIoAWoMEA4QChADEAQQCRAF")))
        .route("/api/music/suggest", get(suggest))
        .route("/api/music/artist/{id}", get(|a, p| browse(a, p, "")))
        .route("/api/music/album/{id}", get(|a, p| browse(a, p, "")))
        .route("/api/music/playlist/{id}", get(|a, p| browse(a, p, "VL")))
        .route("/api/music/radio/{id}", get(radio))
        .route("/api/music/categories", get(categories))
        .route("/api/music/category/{slug}", get(category))
        .route("/api/music/trending", get(|a| category(a, Path("trending".into()))))
        .route("/api/music/play", get(play_first))
        .route("/api/music/play/{id}", get(player_page))
}

async fn index() -> Json<Value> {
    Json(json!({"endpoints": ENDPOINTS.iter().map(|(p, d)| json!({"path": p, "info": d})).collect::<Vec<_>>()}))
}

async fn categories() -> Json<Value> {
    Json(json!({"categories": CATEGORIES.iter()
        .map(|(s, n, _)| json!({"slug": s, "name": n, "path": format!("/api/music/category/{s}")})).collect::<Vec<_>>()}))
}

/// Versi klien berbentuk 1.YYYYMMDD.01.00
fn client_version() -> String {
    let days = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs() / 86400) as i64;
    let z = days + 719_468;
    let era = z / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    format!("1.{y:04}{m:02}{d:02}.01.00")
}

fn post(base: &str, path: &str, mut body: Value, token: Option<&str>) -> Result<Value, String> {
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(10))).build().into();
    body["context"] = json!({"client": {"clientName": "WEB_REMIX", "clientVersion": client_version(), "hl": "en", "gl": "ID"}, "user": {}});
    let mut req = agent.post(&format!("{base}/{path}"))
        .query("alt", "json")
        .header("origin", "https://music.youtube.com")
        .header("cookie", "SOCS=CAI")
        .header("user-agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:128.0) Gecko/20100101 Firefox/128.0");
    if let Some(t) = token {
        req = req.query("ctoken", t).query("continuation", t);
    }
    req.send_json(&body).and_then(|mut r| r.body_mut().read_json::<Value>()).map_err(|e| e.to_string())
}

fn text(v: &Value) -> String {
    v["runs"].as_array().into_iter().flatten().filter_map(|r| r["text"].as_str()).collect()
}

fn valid_id(s: &str) -> bool {
    !s.is_empty() && s.len() <= 80 && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

fn song(id: &str, title: String, info: String) -> Value {
    // Keterangan: "Artis • Album • 3:45"
    let parts: Vec<&str> = info.split(" • ").filter(|p| !matches!(*p, "Song" | "Video")).collect();
    let duration = parts.iter().rev().find(|p| p.contains(':')).copied().unwrap_or("");
    let artist = parts.first().copied().filter(|p| !p.contains(':')).unwrap_or("");
    json!({"type": "song", "source": "youtube", "id": id, "title": title, "artist": artist, "duration": duration,
        "play": format!("/api/music/play/{id}"), "radio": format!("/api/music/radio/{id}")})
}

/// Telusuri seluruh JSON: kumpulkan lagu/penyanyi/album/playlist dan token halaman berikutnya.
fn collect(v: &Value, out: &mut Vec<Value>, next: &mut Option<String>) {
    match v {
        Value::Object(o) => {
            if let Some(item) = o.get("musicResponsiveListItemRenderer") {
                let col = |i: usize| text(&item["flexColumns"][i]["musicResponsiveListItemFlexColumnRenderer"]["text"]);
                let title = col(0);
                if title.is_empty() { return; }
                let video = item["playlistItemData"]["videoId"].as_str().or_else(|| {
                    item["overlay"]["musicItemThumbnailOverlayRenderer"]["content"]["musicPlayButtonRenderer"]
                        ["playNavigationEndpoint"]["watchEndpoint"]["videoId"].as_str()
                });
                if let Some(id) = video.filter(|i| i.len() == 11 && valid_id(i)) {
                    out.push(song(id, title, col(1)));
                } else if let Some(id) = item["navigationEndpoint"]["browseEndpoint"]["browseId"].as_str().filter(|i| valid_id(i)) {
                    let (kind, id) = if let Some(p) = id.strip_prefix("VL") { ("playlist", p) }
                        else if id.starts_with("MPRE") { ("album", id) }
                        else { ("artist", id) };
                    out.push(json!({"type": kind, "id": id, "title": title, "info": col(1), "path": format!("/api/music/{kind}/{id}")}));
                }
                return;
            }
            if let Some(item) = o.get("playlistPanelVideoRenderer") {
                let id = item["videoId"].as_str().unwrap_or("");
                if id.len() == 11 && valid_id(id) {
                    let mut info = text(&item["longBylineText"]);
                    let time = text(&item["lengthText"]);
                    if !time.is_empty() { info = format!("{info} • {time}"); }
                    out.push(song(id, text(&item["title"]), info));
                }
                return;
            }
            if let Some(t) = o.get("nextContinuationData").and_then(|c| c["continuation"].as_str()) {
                *next = Some(t.to_string());
            }
            o.values().for_each(|x| collect(x, out, next));
        }
        Value::Array(a) => a.iter().for_each(|x| collect(x, out, next)),
        _ => {}
    }
}

/// Ambil hasil (beberapa halaman bila ada).
fn fetch_items(base: &str, path: &str, body: Value) -> Result<Vec<Value>, String> {
    let mut items = vec![];
    let mut token: Option<String> = None;
    for page in 0..4 {
        let res = match post(base, path, body.clone(), token.as_deref()) {
            Ok(v) => v,
            Err(e) if page == 0 => return Err(e),
            Err(_) => break,
        };
        let before = items.len();
        let mut next = None;
        collect(&res, &mut items, &mut next);
        token = next;
        if token.is_none() || items.len() == before || items.len() >= 80 { break; }
    }
    let mut seen = HashSet::new();
    items.retain(|s| seen.insert(s["id"].as_str().unwrap_or("").to_string()));
    Ok(items)
}

/// Jalankan pekerjaan jaringan dengan cache 30 menit.
async fn cached<F>(app: &App, key: String, work: F) -> Result<Value, (StatusCode, String)>
where
    F: FnOnce(&str) -> Result<Vec<Value>, String> + Send + 'static,
{
    if let Some((at, v)) = app.music_cache.lock().await.get(&key) {
        if at.elapsed() < Duration::from_secs(1800) { return Ok(v.clone()); }
    }
    let busy = || (StatusCode::SERVICE_UNAVAILABLE, "Server musik sibuk, coba lagi".to_string());
    let _slot = tokio::time::timeout(Duration::from_secs(15), OUTBOUND.acquire()).await.map_err(|_| busy())?.map_err(|_| busy())?;
    let base = app.ytm_api.clone();
    let items = tokio::task::spawn_blocking(move || work(&base)).await
        .map_err(|_| busy())?
        .map_err(|e| { eprintln!("[ytmusic] {e}"); (StatusCode::BAD_GATEWAY, "YouTube Music tidak bisa dihubungi".to_string()) })?;
    let value = Value::Array(items);
    if value.as_array().is_some_and(|a| !a.is_empty()) {
        let mut cache = app.music_cache.lock().await;
        if cache.len() >= 300 { cache.clear(); }
        cache.insert(key, (Instant::now(), value.clone()));
    } else {
        eprintln!("[ytmusic] jawaban kosong untuk {key}");
    }
    Ok(value)
}

#[derive(Deserialize)]
struct Q {
    #[serde(default)]
    q: String,
}

fn query(q: &Q) -> Result<String, (StatusCode, String)> {
    let s: String = q.q.trim().chars().take(80).collect();
    if s.is_empty() { Err((StatusCode::BAD_REQUEST, "Isi parameter q".into())) } else { Ok(s) }
}

async fn search_songs(app: &App, q: String, params: &'static str) -> Result<Value, (StatusCode, String)> {
    let key = format!("search:{params}:{}", q.to_lowercase());
    cached(app, key, move |base| fetch_items(base, "search", json!({"query": q, "params": params}))).await
}

async fn find(State(app): State<Arc<App>>, Query(q): Query<Q>, params: &'static str) -> Reply {
    let items = search_songs(&app, query(&q)?, params).await?;
    Ok(Json(json!({"tracks": items})))
}

const SONGS: &str = "EgWKAQIIAWoMEA4QChADEAQQCRAF";

async fn category(State(app): State<Arc<App>>, Path(slug): Path<String>) -> Reply {
    let (_, name, q) = CATEGORIES.iter().find(|c| c.0 == slug).ok_or((StatusCode::NOT_FOUND, "Kategori tidak ada".to_string()))?;
    let items = search_songs(&app, q.to_string(), SONGS).await?;
    Ok(Json(json!({"name": name, "tracks": items})))
}

async fn browse(State(app): State<Arc<App>>, Path(id): Path<String>, prefix: &'static str) -> Reply {
    if !valid_id(&id) { return Err((StatusCode::BAD_REQUEST, "ID tidak valid".into())); }
    let id = if id.starts_with(prefix) { id } else { format!("{prefix}{id}") };
    let items = cached(&app, format!("browse:{id}"), move |base| fetch_items(base, "browse", json!({"browseId": id}))).await?;
    Ok(Json(json!({"tracks": items})))
}

async fn radio(State(app): State<Arc<App>>, Path(id): Path<String>) -> Reply {
    if id.len() != 11 || !valid_id(&id) { return Err((StatusCode::BAD_REQUEST, "videoId tidak valid".into())); }
    let body = json!({"videoId": id, "playlistId": format!("RDAMVM{id}"), "enablePersistentPlaylistPanel": true,
        "isAudioOnly": true, "params": "wAEB"});
    let items = cached(&app, format!("radio:{id}"), move |base| fetch_items(base, "next", body)).await?;
    Ok(Json(json!({"tracks": items})))
}

fn suggestions(v: &Value, out: &mut Vec<Value>) {
    match v {
        Value::Object(o) => match o.get("searchSuggestionRenderer") {
            Some(s) => out.push(json!(text(&s["suggestion"]))),
            None => o.values().for_each(|x| suggestions(x, out)),
        },
        Value::Array(a) => a.iter().for_each(|x| suggestions(x, out)),
        _ => {}
    }
}

async fn suggest(State(app): State<Arc<App>>, Query(q): Query<Q>) -> Reply {
    let q = query(&q)?;
    let items = cached(&app, format!("suggest:{}", q.to_lowercase()), move |base| {
        let res = post(base, "music/get_search_suggestions", json!({"input": q}), None)?;
        let mut out = vec![];
        suggestions(&res, &mut out);
        Ok(out)
    }).await?;
    Ok(Json(json!({"suggestions": items})))
}

async fn play_first(State(app): State<Arc<App>>, Query(q): Query<Q>) -> Result<Redirect, (StatusCode, String)> {
    let items = search_songs(&app, query(&q)?, SONGS).await?;
    let id = items.as_array().and_then(|a| a.iter().find_map(|t| t["id"].as_str()))
        .ok_or((StatusCode::NOT_FOUND, "Lagu tidak ditemukan".to_string()))?;
    Ok(Redirect::temporary(&format!("/api/music/play/{id}")))
}

async fn player_page(Path(id): Path<String>) -> Result<Html<String>, StatusCode> {
    if id.len() != 11 || !valid_id(&id) { return Err(StatusCode::BAD_REQUEST); }
    Ok(Html(format!(
        "<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'>\
<meta name=referrer content=strict-origin-when-cross-origin><title>Chessify Player</title>\
<style>html,body{{margin:0;height:100%;background:#0b0a12}}iframe{{width:100%;height:100%;border:0}}</style>\
<iframe src='https://www.youtube.com/embed/{id}?autoplay=1' allow='autoplay; encrypted-media; fullscreen' allowfullscreen></iframe>"
    )))
}
