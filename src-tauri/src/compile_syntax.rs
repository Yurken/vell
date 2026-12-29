use super::{math::safe, tex::escaped};
use regex::Regex;
use std::{collections::HashMap, sync::LazyLock};

static DISPLAY: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"^\$\$([^$]+)\$\$(?:\s*\{#(eq:[a-zA-Z][a-zA-Z0-9_-]{0,39})\})?$").unwrap()
});
static INLINE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"\${2,}|\$([^$\r\n]+)\$|\\eqref\{(eq:[a-zA-Z][a-zA-Z0-9_-]{0,39})\}").unwrap()
});
static RULE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^:?-{3,}:?$").unwrap());

fn display(text: &str) -> Option<(String, Option<&str>)> {
    let fields = DISPLAY.captures(text)?;
    let math = fields[1].trim().replace("\r\n", "\n").replace('\n', " ");
    safe(&math).then(|| (math, fields.get(2).map(|s| s.as_str())))
}

#[derive(Default)]
pub struct Layout<'a> {
    labels: HashMap<&'a str, usize>,
    pub warnings: Vec<String>,
    issue: Option<&'static str>,
}

impl<'a> Layout<'a> {
    pub fn new(blocks: impl Iterator<Item = &'a str>) -> Self {
        let mut layout = Self::default();
        for text in blocks {
            if let Some((_, Some(key))) = display(text.trim()) {
                *layout.labels.entry(key).or_default() += 1;
            }
        }
        layout
    }
    pub fn numbered(&self) -> bool {
        self.labels.values().any(|n| *n == 1)
    }
    fn inline(&mut self, text: &str) -> String {
        let mut result = String::new();
        let mut start = 0;
        for m in INLINE.captures_iter(text) {
            let token = m.get(0).unwrap();
            if text[..token.start()].ends_with('\\') {
                continue;
            }
            if let Some(math) = m.get(1) {
                let value = math.as_str();
                if !safe(value) || value.trim() != value {
                    self.issue = Some("公式按原文保留");
                    continue;
                }
            } else if let Some(key) = m.get(2) {
                if self.labels.get(key.as_str()) != Some(&1) {
                    self.issue = Some("公式编号未找到或重复");
                    continue;
                }
            } else {
                self.issue = Some("公式按原文保留");
                continue;
            }
            result.push_str(&escaped(&text[start..token.start()]));
            result.push_str(token.as_str());
            start = token.end();
        }
        result.push_str(&escaped(&text[start..]));
        result
    }

    fn table(&mut self, text: &str) -> Option<String> {
        let mut rows = vec![];
        let mut width = 0;
        for row in text.lines() {
            if rows.len() >= 102 {
                return None;
            }
            let row = row.trim().strip_prefix('|')?.strip_suffix('|')?;
            let fields: Vec<_> = row.split('|').take(13).map(str::trim).collect();
            if !(2..=12).contains(&fields.len()) || (width > 0 && width != fields.len()) {
                return None;
            }
            width = fields.len();
            rows.push(fields);
        }
        if rows.len() < 3 || !rows[1].iter().all(|s| RULE.is_match(s)) {
            return None;
        }
        let layout: String = rows[1]
            .iter()
            .map(|s| {
                if !s.ends_with(':') {
                    'l'
                } else if s.starts_with(':') {
                    'c'
                } else {
                    'r'
                }
            })
            .collect();
        let mut output = format!("\\begin{{center}}\n\\begin{{tabular}}{{{layout}}}\n\\toprule\n");
        for (i, row) in rows.into_iter().enumerate() {
            if i == 1 {
                output.push_str("\\midrule\n");
            } else {
                output.push_str(
                    &row.into_iter()
                        .map(|s| self.inline(s))
                        .collect::<Vec<_>>()
                        .join(" & "),
                );
                output.push_str(" \\\\\n");
            }
        }
        output.push_str("\\bottomrule\n\\end{tabular}\n\\end{center}");
        Some(output)
    }

    fn content(&mut self, raw: &str) -> String {
        let trimmed = raw.trim();
        if trimmed.starts_with("$$") {
            if let Some((math, label)) = display(trimmed) {
                if let Some(key) = label {
                    if self.labels.get(key) == Some(&1) {
                        return format!(
                            "\\begin{{equation}}\\label{{{key}}}\n{math}\n\\end{{equation}}"
                        );
                    }
                    self.issue = Some("公式编号重复");
                }
                return format!("\\[{math}\\]");
            }
            self.issue = Some("公式按原文保留");
            return escaped(raw);
        }
        if trimmed.starts_with('|') {
            if let Some(grid) = self.table(trimmed) {
                return grid;
            }
            if trimmed.contains('\n') && trimmed.contains("---") {
                self.issue = Some("表格按原文保留");
            }
        }
        raw.split('\n')
            .map(|line| self.inline(line))
            .collect::<Vec<_>>()
            .join("\n\n")
    }
    pub fn paragraph(&mut self, raw: &str, number: usize) -> String {
        let rendered = self.content(raw);
        if let Some(issue) = self.issue.take() {
            if self.warnings.len() < 10 {
                self.warnings.push(format!("第 {number} 段：{issue}。"));
            }
        }
        rendered
    }
}
