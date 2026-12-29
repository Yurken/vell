//! Read-only operations relative to the verified directory handle. Never join
//! model-provided paths to the absolute path or pass them to platform APIs.
use crate::{
    experiment::policy::{permitted_name, safe_content},
    local_directory::{Directory, Kind},
};
use regex::{Regex, RegexBuilder};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{io::Read, sync::Arc};

const INVALID: &str = "请使用项目文件夹内的相对路径，以 / 分隔，根目录为 .。";
const UNAVAILABLE: &str = "文件不可读。仅能读取不含敏感信息且不超过 8 MiB 的 UTF-8 文本。";
const FILE_LIMIT: u64 = 8 * 1024 * 1024;
const PDF_LIMIT: u64 = 64 * 1024 * 1024;
const SCAN_LIMIT: u64 = 32 * 1024 * 1024;
const VISIT_LIMIT: usize = 8192;
const DEPTH: usize = 24;
const PATH_LIMIT: usize = 960;
const HIT_LIMIT: usize = 16;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Args {
    #[serde(default)]
    path: String,
    #[serde(default)]
    offset: usize,
    query: Option<String>,
}

fn component(name: &str) -> bool {
    // Includes Windows device names, alternate streams and short-name aliases.
    name.len() <= 255
        && !name.contains(['/', '\\', ':', '*', '?', '"', '<', '>', '|', '~'])
        && !name.chars().any(|c| {
            c.is_control() || matches!(c, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
        })
        && permitted_name(name)
        && safe_content(name)
}

fn path_parts(path: &str) -> Result<Vec<&str>, String> {
    if path.len() > PATH_LIMIT {
        return Err(INVALID.into());
    }
    if path.is_empty() {
        return Ok(Vec::new());
    }
    let parts: Vec<_> = path.split('/').collect();
    if parts.len() > DEPTH || !parts.iter().all(|s| component(s)) {
        return Err(INVALID.into());
    }
    Ok(parts)
}

fn descend(mut dir: Arc<Directory>, parts: &[&str]) -> Result<Arc<Directory>, String> {
    for part in parts {
        dir = Arc::new(dir.child(part, false).map_err(|_| INVALID)?);
    }
    Ok(dir)
}

fn is_pdf(name: &str) -> bool {
    name.rsplit_once('.')
        .is_some_and(|(_, ext)| ext.eq_ignore_ascii_case("pdf"))
}

pub(super) fn pdf(dir: Arc<Directory>, path: &str) -> Result<Vec<u8>, String> {
    const BAD_PDF: &str = "无法读取项目文件夹中的 PDF。";
    let mut parts = path_parts(path.strip_prefix("./").unwrap_or(path))?;
    let name = parts.pop().filter(|name| is_pdf(name)).ok_or(BAD_PDF)?;
    let dir = descend(dir, &parts)?;
    let Ok(Kind::File(size)) = dir.kind(name) else {
        return Err(BAD_PDF.into());
    };
    if size > PDF_LIMIT {
        return Err("项目文件夹中的单份 PDF 不能超过 64 MiB。".into());
    }
    let file = dir.read(name).map_err(|_| BAD_PDF)?;
    let mut bytes = Vec::with_capacity(size as usize + 1);
    file.take(size + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| BAD_PDF)?;
    if bytes.len() as u64 != size {
        return Err(BAD_PDF.into());
    }
    crate::pdf::checked_digest(&bytes)?;
    Ok(bytes)
}

fn text_file(name: &str) -> bool {
    // Keep source, manuscripts and text datasets, including extensionless files.
    // Content and credentials are checked independently before returning text.
    let lower = name.to_ascii_lowercase();
    if matches!(
        lower.as_str(),
        "id_dsa" | "id_ecdsa" | "id_ed448" | "id_xmss"
    ) {
        return false;
    }
    #[rustfmt::skip]
    const EXCLUDED: &[&str] = &[
        "key", "pfx", "pem", "p12", "der", "cer", "crt", "jks", "gpg", "kdbx",
        "png", "jpg", "jpeg", "tif", "tiff", "gif", "webp", "mp4", "mov", "wav", "mp3",
        "exe", "dll", "so", "dylib", "bin", "pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx",
        "zip", "gz", "xz", "tar", "7z", "sqlite", "sqlite3", "db", "pkl", "npy", "npz", "parquet",
        "pt", "pth", "safetensors",
    ];
    let extension = lower.rsplit_once('.').map(|(_, extension)| extension);
    !extension.is_some_and(|ext| EXCLUDED.contains(&ext))
}

fn read(dir: &Directory, name: &str, size: u64) -> Option<String> {
    if size > FILE_LIMIT || !text_file(name) {
        return None;
    }
    let file = dir.read(name).ok()?;
    let mut text = String::new();
    file.take(size + 1).read_to_string(&mut text).ok()?;
    (text.len() as u64 == size && !text.starts_with("%PDF-") && safe_content(&text)).then_some(text)
}

fn read_file(dir: &Directory, name: &str, path: &str, offset: usize) -> Result<Value, String> {
    let Ok(Kind::File(size)) = dir.kind(name) else {
        return Err(UNAVAILABLE.into());
    };
    let text = read(dir, name, size).ok_or(UNAVAILABLE)?;
    if offset > text.len() {
        return Err("offset 超过文件字节数。".into());
    }
    let start = text.floor_char_boundary(offset);
    let end = text.floor_char_boundary(start + 16 * 1024);
    let line = 1 + text[..start].bytes().filter(|b| *b == b'\n').count();
    Ok(json!({
        "path": path, "bytes": size, "offset": start, "line": line,
        "text": &text[start..end], "nextOffset": (end < text.len()).then_some(end)
    }))
}

fn list(dir: &Directory, prefix: &str, offset: usize) -> Result<Value, String> {
    let mut names = dir.names(VISIT_LIMIT + 1).map_err(|_| INVALID)?;
    let truncated = names.len() > VISIT_LIMIT;
    names.truncate(VISIT_LIMIT);
    names.sort_unstable();
    let mut entries = names
        .iter()
        .filter_map(|name| {
            if !component(name) || prefix.len() + name.len() > PATH_LIMIT {
                return None;
            }
            let path = format!("{prefix}{name}");
            match dir.kind(name).ok()? {
                Kind::Folder => Some(json!({"path":path,"type":"directory"})),
                Kind::File(size) if is_pdf(name) => {
                    Some(json!({"path":path,"type":"pdf","bytes":size}))
                }
                Kind::File(size) if text_file(name) => {
                    Some(json!({"path":path,"type":"file","bytes":size}))
                }
                _ => None,
            }
        })
        .skip(offset);
    let page: Vec<_> = entries.by_ref().take(32).collect();
    let next = entries.next().map(|_| offset + page.len());
    Ok(json!({"entries":page,"nextOffset":next,"truncated":truncated}))
}

#[derive(Default)]
struct Search {
    visited: usize,
    bytes: u64,
    skipped: usize,
    truncated: bool,
    seen: usize,
    hits: Vec<Value>,
}

impl Search {
    fn scan(
        &mut self,
        dir: &Arc<Directory>,
        prefix: &str,
        depth: usize,
        query: &Regex,
        offset: usize,
    ) -> Result<(), String> {
        let mut names = dir
            .names(VISIT_LIMIT - self.visited + 1)
            .map_err(|_| INVALID)?;
        names.sort_unstable();
        for name in names {
            if self.truncated || self.hits.len() > HIT_LIMIT {
                break;
            }
            if self.visited == VISIT_LIMIT {
                self.truncated = true;
                break;
            }
            self.visited += 1;
            if !component(&name) || prefix.len() + name.len() > PATH_LIMIT {
                self.skipped += 1;
                continue;
            }
            let path = format!("{prefix}{name}");
            match dir.kind(&name) {
                Ok(Kind::Folder) if depth < DEPTH => {
                    if let Ok(child) = dir.child(&name, false) {
                        if self
                            .scan(
                                &Arc::new(child),
                                &format!("{path}/"),
                                depth + 1,
                                query,
                                offset,
                            )
                            .is_ok()
                        {
                            continue;
                        }
                    }
                }
                Ok(Kind::File(size)) if is_pdf(&name) => {
                    // A PDF name is discoverable without opening the document.
                    if query.is_match(&name) {
                        self.seen += 1;
                        if self.seen > offset {
                            self.hits
                                .push(json!({"path":path,"type":"pdf","bytes":size}));
                        }
                    }
                    continue;
                }
                Ok(Kind::File(size)) if size <= FILE_LIMIT && text_file(&name) => {
                    if self.bytes + size > SCAN_LIMIT {
                        self.truncated = true;
                        break;
                    }
                    self.bytes += size;
                    if let Some(text) = read(dir, &name, size) {
                        self.matches(&path, &name, &text, query, offset);
                        continue;
                    }
                }
                _ => {}
            }
            self.skipped += 1;
        }
        Ok(())
    }

    fn matches(&mut self, path: &str, name: &str, text: &str, query: &Regex, offset: usize) {
        let before = self.seen;
        let mut cursor = 0;
        let mut line = 1;
        for hit in query.find_iter(text) {
            if self.seen >= VISIT_LIMIT {
                self.truncated = true;
                return;
            }
            self.seen += 1;
            line += text[cursor..hit.start()]
                .bytes()
                .filter(|b| *b == b'\n')
                .count();
            cursor = hit.start();
            if self.seen <= offset {
                continue;
            }
            let start = text.floor_char_boundary(hit.start().saturating_sub(100));
            let end = text.floor_char_boundary(hit.end() + 150);
            self.hits
                .push(json!({"path":path,"line":line,"offset":start,"snippet":&text[start..end]}));
            if self.hits.len() > HIT_LIMIT {
                return;
            }
        }
        if self.seen == before && query.is_match(name) {
            self.seen += 1;
            if self.seen > offset {
                self.hits.push(json!({"path":path,"offset":0}));
            }
        }
    }
}

pub(super) fn run(dir: Arc<Directory>, tool: &str, args: Value) -> Result<Value, String> {
    if !matches!(tool, "list_files" | "read_file" | "search_files")
        || !args.is_object()
        || (tool == "search_files") != args.get("query").is_some()
    {
        return Err("文件工具参数无效。".into());
    }
    let Args {
        path,
        offset,
        query,
    } = serde_json::from_value(args).map_err(|_| "文件工具参数无效。")?;
    let path = path.strip_prefix("./").unwrap_or(&path);
    let path = if path == "." { "" } else { path };
    let mut parts = path_parts(path)?;
    let file = if tool == "read_file" {
        Some(parts.pop().ok_or(INVALID)?)
    } else {
        None
    };
    let dir = descend(dir, &parts)?;
    if let Some(file) = file {
        return read_file(&dir, file, path, offset);
    }
    let prefix = if path.is_empty() {
        String::new()
    } else {
        format!("{path}/")
    };
    match tool {
        "list_files" => list(&dir, &prefix, offset),
        "search_files" => {
            let query = query
                .filter(|q| !q.trim().is_empty() && q.len() <= 256)
                .ok_or("请提供不超过 256 字节的检索词。")?;
            let query = RegexBuilder::new(&regex::escape(&query))
                .case_insensitive(true)
                .build()
                .map_err(|_| "检索词无效。")?;
            let mut search = Search::default();
            search.scan(&dir, &prefix, parts.len() + 1, &query, offset)?;
            let next = (search.hits.len() > HIT_LIMIT).then(|| offset + HIT_LIMIT);
            search.hits.truncate(HIT_LIMIT);
            Ok(
                json!({"matches":search.hits,"nextOffset":next,"truncated":search.truncated,"skipped":search.skipped}),
            )
        }
        _ => Err(INVALID.into()),
    }
}
