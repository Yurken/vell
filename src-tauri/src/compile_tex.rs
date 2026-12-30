//! Render structured paragraphs or validate an explicitly edited TeX document.
use serde::Deserialize;
use std::{collections::HashSet, fmt::Write};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Manuscript {
    title: String,
    latex: Option<String>,
    blocks: Vec<Block>,
    references: Vec<String>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Block {
    text: String,
    #[serde(default)]
    section: bool,
    cite: Option<Citation>,
    #[serde(default, rename = "extraCites")]
    extra_cites: Vec<Citation>,
    figure: Option<String>,
}
#[derive(Clone, Copy, Deserialize)]
#[serde(deny_unknown_fields)]
struct Citation {
    number: usize,
    page: u32,
    #[serde(default)]
    web: bool,
    #[serde(default)]
    unpaged: bool,
}

pub(super) fn escaped(raw: &str) -> String {
    let mut text = String::with_capacity(raw.len());
    for c in raw.chars() {
        match c {
            '\\' => text.push_str(r"\textbackslash{}"),
            '^' => text.push_str(r"\textasciicircum{}"),
            '~' => text.push_str(r"\textasciitilde{}"),
            '{' | '}' | '$' | '#' | '%' | '&' | '_' => {
                text.push('\\');
                text.push(c)
            }
            c if c.is_control() => text.push(' '),
            c => text.push(c),
        }
    }
    text
}

pub struct Source {
    pub text: String,
    pub figures: Vec<Vec<u8>>,
    pub paragraphs: Vec<(usize, usize)>,
    pub references: bool,
    pub notices: Vec<String>,
}

pub fn render(draft: &Manuscript) -> Result<Source, String> {
    let mut size = draft.title.len()
        + draft.blocks.iter().map(|b| b.text.len()).sum::<usize>()
        + draft.references.iter().map(String::len).sum::<usize>();
    if size > 1024 * 1024
        || draft.latex.as_ref().is_some_and(|s| s.len() > 1024 * 1024)
        || draft.blocks.len() > 3000
        || draft.references.len() > 1000
    {
        return Err("单次排版上限为 1 MiB 正文、3,000 段和 1,000 条参考文献。".into());
    }
    if let Some(text) = &draft.latex {
        let figures = draft
            .blocks
            .iter()
            .enumerate()
            .filter_map(|(i, b)| b.figure.as_deref().map(|raw| (i + 1, raw)));
        return super::source::render(text, figures);
    }
    if draft
        .blocks
        .iter()
        .all(|b| b.text.trim().is_empty() && b.figure.is_none())
    {
        return Err("请先填写正文。".into());
    }
    let mut text = String::from("\\documentclass[UTF8,fontset=fandol]{ctexart}\n\\date{}\n");
    let mut images = super::images::Images::default();
    let mut line = 6;
    let mut layout = super::syntax::Layout::new(
        draft
            .blocks
            .iter()
            .filter(|b| !b.section)
            .map(|b| b.text.as_str()),
    );
    if draft.blocks.iter().any(|b| b.text.contains(['$', '|'])) {
        text.push_str("\\usepackage{amsmath,amssymb,booktabs}\n");
        line += 1;
    }
    if draft.blocks.iter().any(|b| b.figure.is_some()) {
        text.push_str("\\usepackage{graphicx}\n");
        line += 1;
    }
    writeln!(text, "\\title{{{}}}", escaped(&draft.title)).unwrap();
    text.push_str("\\begin{document}\n\\maketitle\n");
    let mut paragraphs = Vec::new();
    for (i, b) in draft.blocks.iter().enumerate() {
        paragraphs.push((line, i + 1));
        if let Some(raw) = &b.figure {
            let index = images
                .push(raw)
                .map_err(|err| format!("第 {} 段：{err}", i + 1))?;
            writeln!(text,r"\begin{{center}}\includegraphics[width=0.95\linewidth,height=0.60\textheight,keepaspectratio]{{figure-{index}.png}}\end{{center}}").unwrap();
            line += 1;
        }
        if b.section {
            write!(text, "\\section{{{}}}", escaped(&b.text)).unwrap();
        } else {
            let body = layout.paragraph(&b.text, i + 1);
            line += body.matches('\n').count();
            text.push_str(&body);
        }
        if b.extra_cites.iter().any(|c| c.web) {
            return Err(format!("第 {} 段的附加引用需要 PDF 页码。", i + 1));
        }
        let mut seen = HashSet::new();
        for &Citation {
            number,
            page,
            web,
            unpaged,
        } in b.cite.iter().chain(&b.extra_cites)
        {
            if number == 0
                || number > draft.references.len()
                || (page == 0) != (web || unpaged)
                || (web && unpaged)
            {
                return Err(format!("第 {} 段的引用缺少来源或页码。", i + 1));
            }
            if !seen.insert((number, page)) {
                continue;
            }
            let start = text.len();
            if seen.len() > 1 {
                text.push(' ');
            }
            if web || unpaged {
                write!(text, "\\cite{{v{number}}}").unwrap();
            } else {
                write!(text, "\\cite[p.~{page}]{{v{number}}}").unwrap();
            }
            size += text.len() - start;
            if size > 1024 * 1024 {
                return Err("正文与引用超过 1 MiB，请按章节排版。".into());
            }
        }
        text.push_str("\n\n");
        line += 2;
    }
    if !draft.references.is_empty() {
        writeln!(
            text,
            "\\begin{{thebibliography}}{{{}}}",
            draft.references.len()
        )
        .unwrap();
        for (i, entry) in draft.references.iter().enumerate() {
            writeln!(text, "\\bibitem{{v{}}} {}", i + 1, escaped(entry)).unwrap();
        }
        text.push_str("\\end{thebibliography}\n");
    }
    text.push_str("\\end{document}\n");
    Ok(Source {
        text,
        figures: images.files,
        paragraphs,
        references: !draft.references.is_empty() || layout.numbered(),
        notices: layout.warnings,
    })
}

// Preserve a useful location without sending raw logs, paths or manuscript excerpts to the UI.
pub fn diagnose(log: &str, source: &Source) -> String {
    if log.contains("ctexart.cls") && log.contains("not found") || log.contains("fontspec Error") {
        return "请检查 TeX Live 是否已安装 ctex、Fandol 中文字体和 fontspec。".into();
    }
    let line = log.lines().find_map(|s| {
        s.strip_prefix("l.")?
            .split_whitespace()
            .next()?
            .parse::<usize>()
            .ok()
    });
    if let Some(line) = line {
        if source.paragraphs.is_empty() {
            return format!("排版在源码第 {line} 行附近中断，请检查命令、括号和环境。");
        }
        if let Some((_, n)) = source.paragraphs.iter().rev().find(|(at, _)| *at <= line) {
            return format!("排版在第 {n} 段附近中断，请检查该段内容与引用。");
        }
    }
    "XeLaTeX 未能完成排版。请检查 TeX Live 组件和可用磁盘空间。".into()
}

pub fn warnings(log: &str) -> Vec<String> {
    let mut items = Vec::new();
    let missing = log.matches("Missing character:").count();
    let wide = log.matches("Overfull \\hbox").count();
    if missing > 0 {
        items.push(format!("有 {missing} 处字符缺少字形，请核对 PDF。"))
    }
    if wide > 0 {
        items.push(format!("有 {wide} 行超出版心，请检查长单词和链接。"))
    }
    if log.contains("undefined references") {
        items.push("存在未解析的引用，请核对文献。".into())
    }
    items
}
