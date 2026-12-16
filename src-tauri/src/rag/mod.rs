use ignore::WalkBuilder;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tauri::ipc::Channel;
use tokio::sync::RwLock;

const CODE_EXTENSIONS: &[&str] = &[
    "ts", "tsx", "js", "jsx", "mjs", "cjs", "rs", "py", "go", "java", "kt", "c", "h", "cpp",
    "hpp", "cs", "rb", "php", "swift", "sql", "md", "toml", "yaml", "yml", "json", "css", "scss",
    "html", "sh", "ps1",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CodeChunk {
    pub file_path: String,
    pub start_line: usize,
    pub end_line: usize,
    pub content: String,
    pub embedding: Vec<f32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RagIndexData {
    pub workspace_root: String,
    pub embedding_model: String,
    pub mode: String, // "vector" | "lexical_fallback"
    pub chunks: Vec<CodeChunk>,
    pub file_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RagStatusSummary {
    pub indexed: bool,
    pub workspace_root: Option<String>,
    pub embedding_model: Option<String>,
    pub mode: String,
    pub file_count: usize,
    pub chunk_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RagSearchHit {
    pub file_path: String,
    pub start_line: usize,
    pub end_line: usize,
    pub score: f32,
    pub snippet: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum RagIndexProgressEvent {
    Progress {
        processed_files: usize,
        total_files: usize,
        chunks_indexed: usize,
        current_file: String,
    },
    Completed {
        summary: RagStatusSummary,
    },
    Error {
        message: String,
    },
}

#[derive(Default)]
pub struct RagState {
    pub index: Arc<RwLock<Option<RagIndexData>>>,
}

impl RagState {
    pub async fn status(&self) -> RagStatusSummary {
        let guard = self.index.read().await;
        match guard.as_ref() {
            Some(idx) => RagStatusSummary {
                indexed: true,
                workspace_root: Some(idx.workspace_root.clone()),
                embedding_model: Some(idx.embedding_model.clone()),
                mode: idx.mode.clone(),
                file_count: idx.file_count,
                chunk_count: idx.chunks.len(),
            },
            None => RagStatusSummary {
                indexed: false,
                workspace_root: None,
                embedding_model: None,
                mode: "none".to_string(),
                file_count: 0,
                chunk_count: 0,
            },
        }
    }
}

#[derive(Debug, Deserialize)]
struct OpenAiEmbedResponse {
    data: Vec<OpenAiEmbedItem>,
}

#[derive(Debug, Deserialize)]
struct OpenAiEmbedItem {
    embedding: Vec<f32>,
}

#[derive(Debug, Deserialize)]
struct OllamaEmbedResponse {
    embedding: Vec<f32>,
}

fn normalize_base(raw: &str) -> String {
    raw.trim().trim_end_matches('/').to_string()
}

pub async fn fetch_local_embedding(
    client: &reqwest::Client,
    base_url: &str,
    api_key: Option<&str>,
    model: &str,
    input: &str,
) -> Result<Vec<f32>, String> {
    let base = normalize_base(base_url);
    let oai_url = if base.ends_with("/v1") {
        format!("{}/embeddings", base)
    } else {
        format!("{}/v1/embeddings", base)
    };

    let mut req = client.post(&oai_url).json(&serde_json::json!({
        "model": model,
        "input": input
    }));
    if let Some(key) = api_key.filter(|k| !k.trim().is_empty()) {
        req = req.bearer_auth(key.trim());
    }

    if let Ok(resp) = req.send().await {
        if resp.status().is_success() {
            if let Ok(parsed) = resp.json::<OpenAiEmbedResponse>().await {
                if let Some(first) = parsed.data.into_iter().next() {
                    if !first.embedding.is_empty() {
                        return Ok(first.embedding);
                    }
                }
            }
        }
    }

    // Fallback to Ollama native `/api/embeddings`
    let ollama_root = base.trim_end_matches("/v1");
    let ollama_url = format!("{}/api/embeddings", ollama_root);
    let resp = client
        .post(&ollama_url)
        .json(&serde_json::json!({
            "model": model,
            "prompt": input
        }))
        .send()
        .await
        .map_err(|e| format!("Embedding request failed: {}", e))?;

    if !resp.status().is_success() {
        return Err(format!("Embedding endpoint returned HTTP {}", resp.status()));
    }

    let parsed: OllamaEmbedResponse = resp
        .json()
        .await
        .map_err(|e| format!("Invalid embedding response JSON: {}", e))?;
    if parsed.embedding.is_empty() {
        return Err("Empty embedding vector returned".to_string());
    }
    Ok(parsed.embedding)
}

fn is_indexable_file(path: &Path) -> bool {
    let Some(ext) = path.extension().and_then(|e| e.to_str()) else {
        return false;
    };
    CODE_EXTENSIONS.contains(&ext.to_lowercase().as_str())
}

fn chunk_source_text(rel_path: &str, text: &str) -> Vec<(usize, usize, String)> {
    let lines: Vec<&str> = text.lines().collect();
    if lines.is_empty() {
        return Vec::new();
    }

    const CHUNK_LINES: usize = 55;
    const STEP_LINES: usize = 42;
    let mut chunks = Vec::new();
    let mut start = 0usize;

    while start < lines.len() {
        let end = (start + CHUNK_LINES).min(lines.len());
        let body = lines[start..end].join("\n");
        if !body.trim().is_empty() {
            let formatted = format!("// File: {} (lines {}-{})\n{}", rel_path, start + 1, end, body);
            chunks.push((start + 1, end, formatted));
        }
        if end >= lines.len() {
            break;
        }
        start += STEP_LINES;
    }

    chunks
}

fn cosine_similarity(a: &[f32], b: &[f32]) -> f32 {
    if a.len() != b.len() || a.is_empty() {
        return 0.0;
    }
    let mut dot = 0.0f32;
    let mut norm_a = 0.0f32;
    let mut norm_b = 0.0f32;
    for (x, y) in a.iter().zip(b.iter()) {
        dot += x * y;
        norm_a += x * x;
        norm_b += y * y;
    }
    let denom = norm_a.sqrt() * norm_b.sqrt();
    if denom <= 1e-8 {
        0.0
    } else {
        dot / denom
    }
}

fn tokenize_lexical(text: &str) -> Vec<String> {
    text.split(|c: char| !c.is_alphanumeric() && c != '_')
        .map(|s| s.to_lowercase())
        .filter(|s| s.len() >= 2)
        .collect()
}

fn lexical_score(query_tokens: &HashSet<String>, content: &str) -> f32 {
    if query_tokens.is_empty() {
        return 0.0;
    }
    let mut freq: HashMap<String, usize> = HashMap::new();
    for tok in tokenize_lexical(content) {
        *freq.entry(tok).or_insert(0) += 1;
    }
    let mut score = 0.0f32;
    for q in query_tokens {
        if let Some(&count) = freq.get(q) {
            score += 1.0 + (count as f32).ln_1p();
        }
    }
    score / (query_tokens.len() as f32)
}

pub async fn index_workspace(
    client: &reqwest::Client,
    rag_state: &RagState,
    workspace_root: String,
    base_url: String,
    api_key: Option<String>,
    embedding_model: String,
    on_progress: Channel<RagIndexProgressEvent>,
) -> Result<RagStatusSummary, String> {
    let root_path = PathBuf::from(&workspace_root);
    if !root_path.exists() || !root_path.is_dir() {
        let msg = format!("Workspace directory not found: '{}'", workspace_root);
        let _ = on_progress.send(RagIndexProgressEvent::Error {
            message: msg.clone(),
        });
        return Err(msg);
    }

    let root_canon = fs::canonicalize(&root_path).unwrap_or_else(|_| root_path.clone());
    let mut files = Vec::new();
    for entry in WalkBuilder::new(&root_path)
        .git_ignore(true)
        .max_filesize(Some(256 * 1024))
        .build()
        .flatten()
    {
        if entry.file_type().map(|t| t.is_file()).unwrap_or(false) && is_indexable_file(entry.path())
        {
            files.push(entry.path().to_path_buf());
            if files.len() >= 400 {
                break;
            }
        }
    }

    let total_files = files.len();
    let mut chunks = Vec::new();
    let mut embeddings_available = !embedding_model.trim().is_empty();

    // Probe embedding endpoint once before looping so fallback is instantaneous if offline
    if embeddings_available {
        if fetch_local_embedding(
            client,
            &base_url,
            api_key.as_deref(),
            &embedding_model,
            "workspace probe",
        )
        .await
        .is_err()
        {
            embeddings_available = false;
        }
    }

    for (idx, file_path) in files.iter().enumerate() {
        let rel = file_path
            .strip_prefix(&root_canon)
            .or_else(|_| file_path.strip_prefix(&root_path))
            .unwrap_or(file_path)
            .to_string_lossy()
            .replace('\\', "/");

        if let Ok(text) = fs::read_to_string(file_path) {
            for (start_line, end_line, content) in chunk_source_text(&rel, &text) {
                let embedding = if embeddings_available {
                    fetch_local_embedding(
                        client,
                        &base_url,
                        api_key.as_deref(),
                        &embedding_model,
                        &content,
                    )
                    .await
                    .unwrap_or_default()
                } else {
                    Vec::new()
                };

                chunks.push(CodeChunk {
                    file_path: rel.clone(),
                    start_line,
                    end_line,
                    content,
                    embedding,
                });
            }
        }

        let _ = on_progress.send(RagIndexProgressEvent::Progress {
            processed_files: idx + 1,
            total_files,
            chunks_indexed: chunks.len(),
            current_file: rel,
        });
    }

    let mode = if embeddings_available {
        "vector".to_string()
    } else {
        "lexical_fallback".to_string()
    };

    let data = RagIndexData {
        workspace_root: workspace_root.clone(),
        embedding_model: embedding_model.clone(),
        mode: mode.clone(),
        file_count: total_files,
        chunks,
    };

    // Persist index cache inside `<workspace>/.localgravity/rag_index.json`
    let cache_dir = root_path.join(".localgravity");
    if fs::create_dir_all(&cache_dir).is_ok() {
        if let Ok(serialized) = serde_json::to_string(&data) {
            let _ = fs::write(cache_dir.join("rag_index.json"), serialized);
        }
    }

    let summary = RagStatusSummary {
        indexed: true,
        workspace_root: Some(data.workspace_root.clone()),
        embedding_model: Some(data.embedding_model.clone()),
        mode: data.mode.clone(),
        file_count: data.file_count,
        chunk_count: data.chunks.len(),
    };

    {
        let mut guard = rag_state.index.write().await;
        *guard = Some(data);
    }

    let _ = on_progress.send(RagIndexProgressEvent::Completed {
        summary: summary.clone(),
    });

    Ok(summary)
}

pub async fn semantic_search(
    client: &reqwest::Client,
    rag_state: &RagState,
    base_url: &str,
    api_key: Option<&str>,
    query: &str,
    top_k: usize,
) -> Result<Vec<RagSearchHit>, String> {
    let guard = rag_state.index.read().await;
    let Some(idx) = guard.as_ref() else {
        return Err("Workspace is not indexed yet. Click 'Index Workspace' in Roles & RAG.".to_string());
    };

    let k = top_k.clamp(1, 15);
    let query_tokens: HashSet<String> = tokenize_lexical(query).into_iter().collect();

    let query_vec = if idx.mode == "vector" && !idx.embedding_model.trim().is_empty() {
        fetch_local_embedding(client, base_url, api_key, &idx.embedding_model, query)
            .await
            .ok()
    } else {
        None
    };

    let mut scored: Vec<(f32, &CodeChunk)> = idx
        .chunks
        .iter()
        .map(|chunk| {
            let lex = lexical_score(&query_tokens, &chunk.content);
            let score = match query_vec.as_deref() {
                Some(qv) if !chunk.embedding.is_empty() => {
                    // Hybrid score: 80% dense cosine similarity + 20% lexical boost
                    0.80 * cosine_similarity(qv, &chunk.embedding) + 0.20 * lex.min(1.0)
                }
                _ => lex,
            };
            (score, chunk)
        })
        .filter(|(score, _)| *score > 0.01)
        .collect();

    scored.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap_or(std::cmp::Ordering::Equal));

    Ok(scored
        .into_iter()
        .take(k)
        .map(|(score, ch)| RagSearchHit {
            file_path: ch.file_path.clone(),
            start_line: ch.start_line,
            end_line: ch.end_line,
            score,
            snippet: ch.content.clone(),
        })
        .collect())
}
