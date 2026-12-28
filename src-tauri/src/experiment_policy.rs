use regex::Regex;
use sha2::{Digest, Sha256};
use std::sync::LazyLock;

pub(super) const FILE_LIMIT: usize = 128 * 1024;
pub(super) const SNAPSHOT_LIMIT: usize = 1024 * 1024;
pub(super) const FILE_COUNT: usize = 40;

fn pattern(source: &str) -> Regex {
    Regex::new(source).expect("invalid snapshot policy expression")
}

pub(super) fn component(name: &str) -> bool {
    static NAME: LazyLock<Regex> = LazyLock::new(|| pattern(r"^[\p{L}\p{M}\p{N}_@+(). -]+$"));
    static RESERVED: LazyLock<Regex> =
        LazyLock::new(|| pattern(r"(?i)^(?:aux|nul|prn|con|(?:lpt|com)[0-9¹²³]) *(?:\.|$)"));
    static SENSITIVE: LazyLock<Regex> = LazyLock::new(|| {
        pattern(
            r"(?i)credential|private[_. -]?key|api[_. -]?key|access[_. -]?key|password|passwd|secret|token(?:s)?[_. -]|cookie|id_rsa|id_ed25519|ssh_key|auth[_. -]|keychain|(?:^|[_. -])(?:keys?|env|netrc|kubeconfig|cert|pem)[_. -]|密钥|密码|凭据",
        )
    });
    !name.is_empty()
        && name.len() <= 120
        && name.trim() == name
        && !name.starts_with('.')
        && !name.ends_with('.')
        && NAME.is_match(name)
        && !RESERVED.is_match(name)
        && !SENSITIVE.is_match(name)
        && !matches!(
            name.to_ascii_lowercase().as_str(),
            "node_modules"
                | "target"
                | "vendor"
                | "dist"
                | "build"
                | "out"
                | "coverage"
                | "__pycache__"
                | "venv"
                | "env"
                | "cache"
                | "secrets"
                | "keys"
                | "auth"
                | "tokens"
                | "token"
                | "ssh"
                | "aws"
                | "gcloud"
                | "azure"
                | "credentials"
                | "private"
                | "site-packages"
        )
}

pub(super) fn valid_path(path: &str) -> bool {
    static EXT: LazyLock<Regex> = LazyLock::new(|| {
        pattern(
            r"(?i)\.(py|pyi|r|jl|m|c|cc|cpp|h|hpp|cu|cuh|rs|go|java|kt|scala|cs|swift|js|jsx|ts|tsx|mjs|cjs|sql|lua|rb|sh|bash|zsh|pl|f|f90|toml|ini|cfg|conf|yaml|yml|json|jsonl|xml|csv|tsv|log|txt|md|tex|bib)$",
        )
    });
    path.len() <= 240
        && path.split('/').count() <= 10
        && path.split('/').all(component)
        && EXT.is_match(path)
}

pub(super) fn safe_text(text: &str) -> bool {
    // Conservative content screening for common credential formats. The picker
    // also explicitly asks users to exclude other private or sensitive text.
    static SECRET: LazyLock<Regex> = LazyLock::new(|| {
        pattern(concat!(
            r#"(?i)(?:password|passwd|passphrase|pwd|secret|token|api[_. -]?key|access[_. -]?key(?:_id)?|private[_. -]?key|client-key-data|authorization|cookie|connectionstring|密钥|密码|口令)["']?\s*[:=]"#,
            r#"|\b(?:bearer|basic)\s+[a-z0-9+/_\-]{8,}|-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----"#,
            r#"|[a-z][a-z0-9+.-]*://[^\s/@]+:[^\s/@]+@|(?:AKIA|ASIA)[A-Z0-9]{16}"#,
            r#"|(?:gh[pousr]_|github_pat_|sk-|xox[baprs]-|hf_|AIza)[a-z0-9_\-]{12,}"#,
            r#"|eyJ[a-z0-9_\-]{8,}\.[a-z0-9_\-]{8,}\.[a-z0-9_\-]{8,}"#,
        ))
    });
    text.len() <= FILE_LIMIT
        && !text
            .chars()
            .any(|c| c == '\u{fffd}' || (c.is_control() && !matches!(c, '\n' | '\r' | '\t')))
        && !SECRET.is_match(text)
}

pub(super) fn digest(text: &str) -> String {
    format!("{:x}", Sha256::digest(text.as_bytes()))
}
