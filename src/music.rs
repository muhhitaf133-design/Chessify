//! Lagu: pustaka di folder server, unggahan, dan pencarian lewat API Audius / YouTube.
use crate::App;
use axum::{extract::{Multipart, State}, http::{HeaderMap, StatusCode}, Json};
use serde_json::{json, Value};
use std::{sync::Arc, time::Duration};

pub const EXT: &[&str] = &["mp3", "ogg", "wav", "m4a", "flac", "opus", "aac"];
pub const MAX_UPLOAD: usize = 25 * 1024 * 1024;

type Err_ = (StatusCode, String);
fn err(c: StatusCode, m: &str) -> Err_ {
    (c, m.to_string())
}

fn is_audio(name: &str) -> bool {
    name.rsplit_once('.').is_some_and(|(_, e)| EXT.contains(&e.to_ascii_lowercase().as_str()))
}

pub async fn library(State(app): State<Arc<App>>) -> Json<Value> {
    let mut out = vec![];
    let mut stack = vec![(app.music_dir.clone(), String::new(), 0)];
    while let Some((dir, prefix, depth)) = stack.pop() {
        let Ok(mut rd) = tokio::fs::read_dir(&dir).await else { continue };
        while let Ok(Some(e)) = rd.next_entry().await {
            let name = e.file_name().to_string_lossy().into_owned();
            let Ok(t) = e.file_type().await else { continue };
            if t.is_dir() && depth < 3 {
                stack.push((e.path(), format!("{prefix}{name}/"), depth + 1));
            } else if t.is_file() && is_audio(&name) && out.len() < 5000 {
                let stem = name.rsplit_once('.').map_or(name.as_str(), |x| x.0);
                let (artist, title) = stem.split_once(" - ").unwrap_or((prefix.trim_end_matches('/'), stem));
                out.push(json!({"source": "library", "id": format!("{prefix}{name}"), "title": title, "artist": artist}));
            }
        }
    }
    out.sort_by_key(|v| v["id"].as_str().unwrap_or("").to_lowercase());
    Json(json!({"tracks": out, "upload": !app.upload_password.is_empty()}))
}

pub async fn upload(State(app): State<Arc<App>>, headers: HeaderMap, mut form: Multipart) -> Result<Json<Value>, Err_> {
    if app.upload_password.is_empty() {
        return Err(err(StatusCode::FORBIDDEN, "Unggah dimatikan. Isi UPLOAD_PASSWORD di server."));
    }
    let given = headers.get("x-upload-password").and_then(|v| v.to_str().ok()).unwrap_or("");
    if given != app.upload_password {
        tokio::time::sleep(Duration::from_secs(2)).await;
        return Err(err(StatusCode::UNAUTHORIZED, "Kata sandi unggah salah"));
    }
    let mut saved = 0;
    while let Some(f) = form.next_field().await.map_err(|_| err(StatusCode::BAD_REQUEST, "Unggahan rusak"))? {
        let Some(raw) = f.file_name().map(str::to_string) else { continue };
        let name: String = raw.rsplit(['/', '\\']).next().unwrap_or("")
            .chars().filter(|c| c.is_alphanumeric() || " -_.()".contains(*c)).take(120).collect();
        if name.starts_with('.') || !is_audio(&name) {
            return Err(err(StatusCode::BAD_REQUEST, "Hanya berkas audio (mp3, ogg, wav, m4a, flac, opus, aac)"));
        }
        let data = f.bytes().await.map_err(|_| err(StatusCode::PAYLOAD_TOO_LARGE, "Berkas terlalu besar (maks 25 MB)"))?;
        // create_new: tidak menimpa lagu yang sudah ada.
        let mut file = tokio::fs::OpenOptions::new().write(true).create_new(true)
            .open(app.music_dir.join(&name)).await
            .map_err(|_| err(StatusCode::CONFLICT, "Berkas dengan nama itu sudah ada"))?;
        tokio::io::AsyncWriteExt::write_all(&mut file, &data).await
            .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "Gagal menyimpan"))?;
        tokio::io::AsyncWriteExt::flush(&mut file).await.ok();
        saved += 1;
    }
    Ok(Json(json!({"saved": saved})))
}
