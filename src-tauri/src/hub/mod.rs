use futures_util::StreamExt;
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Instant;
use tauri::ipc::Channel;
use tokio::sync::{watch, Mutex};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HfRepoSummary {
    pub id: String,
    pub downloads: u64,
    pub likes: u64,
    pub tags: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HfGgufFile {
    pub path: String,
    pub filename: String,
    pub size_bytes: u64,
    pub quant: String,
    pub est_vram_gb: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocalGgufEntry {
    pub filename: String,
    pub path: String,
    pub size_bytes: u64,
    pub is_partial: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum DownloadProgressEvent {
    Progress {
        download_id: String,
        filename: String,
        downloaded_bytes: u64,
        total_bytes: u64,
        percent: f64,
        speed_mbps: f64,
    },
    Paused {
        download_id: String,
        downloaded_bytes: u64,
    },
    Completed {
        download_id: String,
        file_path: String,
        total_bytes: u64,
    },
    Error {
        download_id: String,
        message: String,
    },
}

#[derive(Default)]
pub struct HubState {
    active_cancels: Arc<Mutex<HashMap<String, watch::Sender<bool>>>>,
}

impl HubState {
    pub async fn pause_download(&self, download_id: &str) -> Result<(), String> {
        let guard = self.active_cancels.lock().await;
        if let Some(tx) = guard.get(download_id) {
            let _ = tx.send(true);
            return Ok(());
        }
        Err(format!("No active download found for '{}'", download_id))
    }
}

#[derive(Debug, Deserialize)]
struct HfApiModelItem {
    id: String,
    downloads: Option<u64>,
    likes: Option<u64>,
    tags: Option<Vec<String>>,
}

#[derive(Debug, Deserialize)]
struct HfTreeItem {
    #[serde(rename = "type")]
    item_type: String,
    path: String,
    size: Option<u64>,
    lfs: Option<HfLfsMeta>,
}

#[derive(Debug, Deserialize)]
struct HfLfsMeta {
    size: Option<u64>,
}

pub fn default_models_dir() -> PathBuf {
    #[cfg(target_os = "windows")]
    let base = std::env::var("USERPROFILE").unwrap_or_else(|_| ".".to_string());
    #[cfg(not(target_os = "windows"))]
    let base = std::env::var("HOME").unwrap_or_else(|_| ".".to_string());

    PathBuf::from(base).join(".localgravity").join("models")
}

fn detect_quant_tag(filename: &str) -> String {
    let re = Regex::new(r"(?i)(IQ[1-4]_[A-Z0-9]+|Q[2-8]_[0-9A-Z_]+|F16|BF16|FP16)").ok();
    if let Some(regex) = re {
        if let Some(m) = regex.find(filename) {
            return m.as_str().to_uppercase();
        }
    }
    "GGUF".to_string()
}

pub async fn search_gguf_repos(
    client: &reqwest::Client,
    query: &str,
) -> Result<Vec<HfRepoSummary>, String> {
    let q = query.trim();
    let search_term = if q.is_empty() { "Qwen GGUF" } else { q };

    let resp = client
        .get("https://huggingface.co/api/models")
        .query(&[
            ("search", search_term),
            ("filter", "gguf"),
            ("sort", "downloads"),
            ("direction", "-1"),
            ("limit", "14"),
        ])
        .send()
        .await
        .map_err(|e| format!("Hugging Face search failed: {}", e))?;

    if !resp.status().is_success() {
        return Err(format!(
            "Hugging Face API returned HTTP {}",
            resp.status()
        ));
    }

    let items: Vec<HfApiModelItem> = resp
        .json()
        .await
        .map_err(|e| format!("Failed to parse Hugging Face response: {}", e))?;

    Ok(items
        .into_iter()
        .map(|item| HfRepoSummary {
            id: item.id,
            downloads: item.downloads.unwrap_or(0),
            likes: item.likes.unwrap_or(0),
            tags: item.tags.unwrap_or_default().into_iter().take(6).collect(),
        })
        .collect())
}

pub async fn list_repo_gguf_files(
    client: &reqwest::Client,
    repo_id: &str,
) -> Result<Vec<HfGgufFile>, String> {
    let url = format!(
        "https://huggingface.co/api/models/{}/tree/main?recursive=true",
        repo_id.trim()
    );

    let resp = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("Failed to fetch files for '{}': {}", repo_id, e))?;

    if !resp.status().is_success() {
        return Err(format!(
            "Hugging Face tree API returned HTTP {} for '{}'",
            resp.status(),
            repo_id
        ));
    }

    let items: Vec<HfTreeItem> = resp
        .json()
        .await
        .map_err(|e| format!("Invalid HF tree JSON: {}", e))?;

    let mut files: Vec<HfGgufFile> = items
        .into_iter()
        .filter(|it| it.item_type == "file" && it.path.to_lowercase().ends_with(".gguf"))
        .map(|it| {
            let size_bytes = it
                .lfs
                .and_then(|l| l.size)
                .or(it.size)
                .unwrap_or(0);
            let filename = Path::new(&it.path)
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or_else(|| it.path.clone());
            let quant = detect_quant_tag(&filename);
            // Rough VRAM estimate: weights * 1.18 overhead for KV cache + compute buffers
            let est_vram_gb = (size_bytes as f64 / (1024.0 * 1024.0 * 1024.0)) * 1.18;

            HfGgufFile {
                path: it.path,
                filename,
                size_bytes,
                quant,
                est_vram_gb,
            }
        })
        .collect();

    files.sort_by_key(|f| f.size_bytes);
    Ok(files)
}

pub fn list_local_gguf_files(models_dir: Option<&str>) -> Result<Vec<LocalGgufEntry>, String> {
    let dir = models_dir
        .filter(|d| !d.trim().is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(default_models_dir);

    if !dir.exists() {
        return Ok(Vec::new());
    }

    let mut entries = Vec::new();
    let rd = fs::read_dir(&dir)
        .map_err(|e| format!("Failed to scan models dir '{}': {}", dir.display(), e))?;

    for item in rd.flatten() {
        let path = item.path();
        if !path.is_file() {
            continue;
        }
        let name = item.file_name().to_string_lossy().to_string();
        let lower = name.to_lowercase();
        let is_gguf = lower.ends_with(".gguf");
        let is_partial = lower.ends_with(".gguf.part");
        if !is_gguf && !is_partial {
            continue;
        }
        let size_bytes = item.metadata().map(|m| m.len()).unwrap_or(0);
        entries.push(LocalGgufEntry {
            filename: name,
            path: path.to_string_lossy().to_string(),
            size_bytes,
            is_partial,
        });
    }

    entries.sort_by(|a, b| a.filename.cmp(&b.filename));
    Ok(entries)
}

/// Downloads a GGUF file from Hugging Face with automatic HTTP Range resume support.
pub async fn download_gguf_resumable(
    client: &reqwest::Client,
    hub_state: &HubState,
    download_id: String,
    repo_id: String,
    file_path_in_repo: String,
    dest_dir: Option<String>,
    on_progress: Channel<DownloadProgressEvent>,
) -> Result<String, String> {
    let target_dir = dest_dir
        .filter(|d| !d.trim().is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(default_models_dir);

    fs::create_dir_all(&target_dir)
        .map_err(|e| format!("Failed to create models dir '{}': {}", target_dir.display(), e))?;

    let filename = Path::new(&file_path_in_repo)
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .ok_or_else(|| "Invalid GGUF filename".to_string())?;

    let final_path = target_dir.join(&filename);
    let part_path = target_dir.join(format!("{}.part", filename));

    if final_path.exists() {
        let total = fs::metadata(&final_path).map(|m| m.len()).unwrap_or(0);
        let final_str = final_path.to_string_lossy().to_string();
        let _ = on_progress.send(DownloadProgressEvent::Completed {
            download_id,
            file_path: final_str.clone(),
            total_bytes: total,
        });
        return Ok(final_str);
    }

    let existing_bytes = fs::metadata(&part_path).map(|m| m.len()).unwrap_or(0);
    let url = format!(
        "https://huggingface.co/{}/resolve/main/{}?download=true",
        repo_id.trim(),
        file_path_in_repo.trim_start_matches('/')
    );

    let (cancel_tx, mut cancel_rx) = watch::channel(false);
    {
        let mut map = hub_state.active_cancels.lock().await;
        map.insert(download_id.clone(), cancel_tx);
    }

    let mut req = client.get(&url);
    if existing_bytes > 0 {
        req = req.header(reqwest::header::RANGE, format!("bytes={}-", existing_bytes));
    }

    let response = match req.send().await {
        Ok(r) => r,
        Err(e) => {
            hub_state.active_cancels.lock().await.remove(&download_id);
            let msg = format!("Download request failed: {}", e);
            let _ = on_progress.send(DownloadProgressEvent::Error {
                download_id,
                message: msg.clone(),
            });
            return Err(msg);
        }
    };

    let status = response.status();
    if !status.is_success() && status != reqwest::StatusCode::PARTIAL_CONTENT {
        hub_state.active_cancels.lock().await.remove(&download_id);
        let msg = format!("Hugging Face download returned HTTP {}", status);
        let _ = on_progress.send(DownloadProgressEvent::Error {
            download_id,
            message: msg.clone(),
        });
        return Err(msg);
    }

    let is_resumed = status == reqwest::StatusCode::PARTIAL_CONTENT && existing_bytes > 0;
    let remaining_len = response.content_length().unwrap_or(0);
    let total_bytes = if is_resumed {
        existing_bytes + remaining_len
    } else {
        remaining_len
    };

    let mut file = if is_resumed {
        OpenOptions::new()
            .create(true)
            .append(true)
            .open(&part_path)
    } else {
        OpenOptions::new()
            .create(true)
            .write(true)
            .truncate(true)
            .open(&part_path)
    }
    .map_err(|e| format!("Failed to open '{}': {}", part_path.display(), e))?;

    let mut downloaded: u64 = if is_resumed { existing_bytes } else { 0 };
    let session_start_bytes = downloaded;
    let started_at = Instant::now();
    let mut last_emit = Instant::now();
    let mut stream = response.bytes_stream();

    loop {
        tokio::select! {
            _ = cancel_rx.changed() => {
                if *cancel_rx.borrow() {
                    let _ = file.flush();
                    hub_state.active_cancels.lock().await.remove(&download_id);
                    let _ = on_progress.send(DownloadProgressEvent::Paused {
                        download_id,
                        downloaded_bytes: downloaded,
                    });
                    return Ok(part_path.to_string_lossy().to_string());
                }
            }
            next_chunk = stream.next() => {
                let Some(chunk_res) = next_chunk else {
                    break;
                };
                let bytes = match chunk_res {
                    Ok(b) => b,
                    Err(e) => {
                        let _ = file.flush();
                        hub_state.active_cancels.lock().await.remove(&download_id);
                        let msg = format!("Network interrupted (resumable from {} bytes): {}", downloaded, e);
                        let _ = on_progress.send(DownloadProgressEvent::Error {
                            download_id,
                            message: msg.clone(),
                        });
                        return Err(msg);
                    }
                };

                file.write_all(&bytes)
                    .map_err(|e| format!("Disk write error: {}", e))?;
                downloaded += bytes.len() as u64;

                if last_emit.elapsed().as_millis() >= 180 {
                    last_emit = Instant::now();
                    let elapsed_secs = started_at.elapsed().as_secs_f64().max(0.05);
                    let speed_mbps = ((downloaded - session_start_bytes) as f64 / (1024.0 * 1024.0)) / elapsed_secs;
                    let percent = if total_bytes > 0 {
                        (downloaded as f64 / total_bytes as f64) * 100.0
                    } else {
                        0.0
                    };
                    let _ = on_progress.send(DownloadProgressEvent::Progress {
                        download_id: download_id.clone(),
                        filename: filename.clone(),
                        downloaded_bytes: downloaded,
                        total_bytes,
                        percent,
                        speed_mbps,
                    });
                }
            }
        }
    }

    file.flush()
        .map_err(|e| format!("Failed to flush downloaded file: {}", e))?;
    drop(file);

    fs::rename(&part_path, &final_path)
        .map_err(|e| format!("Failed to finalize GGUF file: {}", e))?;

    hub_state.active_cancels.lock().await.remove(&download_id);
    let final_str = final_path.to_string_lossy().to_string();
    let _ = on_progress.send(DownloadProgressEvent::Completed {
        download_id,
        file_path: final_str.clone(),
        total_bytes: downloaded,
    });

    Ok(final_str)
}
