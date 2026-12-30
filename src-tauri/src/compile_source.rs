//! Local preview of edited source. Keep command, class, package, environment and
//! resource selection on the native side, even for assistant and MCP requests.
use super::{images::Images, math::MACROS, tex::Source};
use std::{
    collections::{HashMap, HashSet},
    sync::LazyLock,
};

static COMMANDS: LazyLock<HashSet<&str>> = LazyLock::new(|| {
    "title author date today thanks maketitle and part chapter section subsection subsubsection
    paragraph subparagraph appendix tableofcontents listoftables listoffigures
    text textnormal textbf textit textrm textsf texttt textsc textsl textup emph underline
    rmfamily sffamily ttfamily normalfont bfseries mdseries itshape upshape slshape scshape
    tiny scriptsize footnotesize small normalsize large Large LARGE huge Huge fontsize selectfont
    zihao songti heiti kaiti fangsong youyuan lishu
    titleformat titlespacing thesection thesubsection thesubsubsection thechapter
    fancyhead fancyfoot fancyhf lhead chead rhead lfoot cfoot rfoot
    color textcolor colorbox fcolorbox pagecolor definecolor normalcolor
    centering raggedleft raggedright par noindent indent parskip parindent linespread
    setstretch doublespacing singlespacing onehalfspacing baselineskip baselinestretch
    hspace vspace hfill vfill smallskip medskip bigskip newpage clearpage cleardoublepage
    pagebreak nopagebreak linebreak nolinebreak newline rule hrulefill dotfill
    setlength addtolength geometry newgeometry restoregeometry pagestyle thispagestyle
    pagenumbering thepage twocolumn onecolumn textwidth textheight linewidth columnwidth
    oddsidemargin evensidemargin topmargin columnsep itemsep labelsep parsep leftmargin
    item footnote footnotemark footnotetext marginpar caption label ref pageref eqref cite bibitem
    topsep tabcolsep arrayrulewidth multicolumn multirow hline cline toprule midrule bottomrule
    cmidrule addlinespace mbox fbox framebox makebox parbox raisebox resizebox scalebox rotatebox
    textbackslash textasciicircum textasciitilde textbar ldots LaTeX TeX XeLaTeX copyright
    left right middle big Big bigg Bigg bigl bigr Bigl Bigr biggl biggr Biggl Biggr
    displaystyle textstyle scriptstyle scriptscriptstyle overbrace underbrace overset underset
    boldsymbol mathsf mathnormal mathtt mathfrak mathop mathbin mathrel mathrm ensuremath
    limits nolimits tag notag nonumber intertext substack boxed phantom hphantom vphantom
    iff implies gets pmatrix partial nabla ell hbar imath jmath wp aleph longrightarrow
    longleftarrow leftrightarrow perp parallel mid uparrow downarrow cdotp colon
    therefore because sim simeq cong asymp prec succ subsetneq supsetneq
    bigcup bigcap bigoplus bigotimes bigvee bigwedge wedge vee oplus otimes
    min max Pr limsup liminf deg dim diag log ln csc cot sec pmod bmod
    widehat widetilde overrightarrow ddots dotsc dotso dbinom tbinom
    enspace thinspace negthinspace"
        .split_ascii_whitespace()
        .collect()
});

const ENVS: &str = "document titlepage abstract center flushleft flushright quote quotation verse
    itemize description enumerate minipage spacing singlespace doublespace onehalfspace
    math displaymath equation equation* align align* aligned alignedat alignat alignat* array
    gather gather* gathered multline multline* split cases matrix pmatrix bmatrix Bmatrix
    vmatrix Vmatrix smallmatrix subequations eqnarray eqnarray* theorem proof
    tabular tabular* tabularx longtable table table* figure figure* thebibliography";
const CLASSES: &str = "article report book letter ctexart ctexrep ctexbook";
const PACKAGES: &str = "amsmath amssymb amsfonts amsthm mathtools bm ctex geometry booktabs
    graphicx color xcolor setspace indentfirst array multirow tabularx longtable float
    caption subcaption enumitem fancyhdr titlesec fontenc inputenc lmodern";

fn literal<'a>(rest: &mut &'a str, left: char, right: char) -> Option<&'a str> {
    let s = rest
        .trim_start_matches([' ', '\t', '\n'])
        .strip_prefix(left)?;
    let (value, after) = s.split_once(right)?;
    *rest = after;
    Some(value)
}

fn listed(list: &str, name: &str) -> bool {
    list.split_ascii_whitespace().any(|item| item == name)
}

fn options(rest: &mut &str, graphic: bool) -> bool {
    if !rest.trim_start().starts_with('[') {
        return true;
    }
    let Some(value) = literal(rest, '[', ']') else {
        return false;
    };
    let stripped = if graphic {
        if !value.split(',').all(|item| {
            matches!(
                item.trim().split('=').next(),
                Some("width" | "height" | "scale" | "keepaspectratio" | "angle")
            )
        }) {
            return false;
        }
        value
            .replace(r"\linewidth", "")
            .replace(r"\textheight", "")
            .replace(r"\textwidth", "")
            .replace(r"\columnwidth", "")
    } else {
        value.to_owned()
    };
    stripped
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || b" ,=.-\n\t".contains(&b))
        && !stripped.contains("..")
}

pub(super) fn render<'a>(
    raw: &str,
    figures: impl Iterator<Item = (usize, &'a str)>,
) -> Result<Source, String> {
    if raw.contains("^^")
        || raw
            .chars()
            .any(|c| c.is_control() && !matches!(c, '\n' | '\t'))
    {
        return Err("源码含有不支持的控制字符或转义序列。".into());
    }
    let mut images = Images::default();
    let mut files = HashMap::new();
    for (n, data) in figures {
        let index = images.push(data)?;
        files.insert(format!("figures/1-{n}.png"), format!("figure-{index}.png"));
    }
    let mut rest = raw;
    let mut start = 0;
    let mut text = String::with_capacity(raw.len());
    let mut class = false;
    let mut document = false;
    let mut finished = false;
    let mut references = false;
    while let Some(i) = rest.find(['\\', '%']) {
        rest = &rest[i..];
        if rest.starts_with('%') {
            rest = rest.split_once('\n').map_or("", |(_, next)| next);
            continue;
        }
        let pos = raw.len() - rest.len();
        rest = &rest[1..];
        let len = rest.bytes().take_while(u8::is_ascii_alphabetic).count();
        let (name, after) = rest.split_at(len);
        rest = after;
        let allowed = match name {
            "" => {
                if let Some(c) = rest
                    .chars()
                    .next()
                    .filter(|&c| r"\%$&#_{}[](),;:! |/-~^'".contains(c))
                {
                    rest = &rest[c.len_utf8()..];
                    true
                } else {
                    false
                }
            }
            "documentclass" => {
                if class {
                    false
                } else {
                    class = options(&mut rest, false)
                        && literal(&mut rest, '{', '}').is_some_and(|s| listed(CLASSES, s));
                    class
                }
            }
            "usepackage" => {
                options(&mut rest, false)
                    && literal(&mut rest, '{', '}')
                        .is_some_and(|s| s.split(',').all(|p| listed(PACKAGES, p.trim())))
            }
            "begin" | "end" => literal(&mut rest, '{', '}').is_some_and(|env| {
                if env == "document" {
                    if name == "begin" {
                        document = true
                    } else {
                        finished = true
                    }
                }
                listed(ENVS, env)
            }),
            "includegraphics" => {
                if options(&mut rest, true) {
                    if let Some((path, replacement)) = literal(&mut rest, '{', '}')
                        .and_then(|s| files.get(s).map(|file| (s, file)))
                    {
                        let end = raw.len() - rest.len() - 1;
                        text.push_str(&raw[start..end - path.len()]);
                        text.push_str(replacement);
                        start = end;
                        true
                    } else {
                        false
                    }
                } else {
                    false
                }
            }
            "cite" | "ref" | "pageref" | "eqref" | "tableofcontents" | "listoftables"
            | "listoffigures" => {
                references = true;
                true
            }
            _ => COMMANDS.contains(name) || MACROS.contains_key(name),
        };
        if !allowed {
            let line = raw[..pos].matches('\n').count() + 1;
            let command: String = name.chars().take(48).collect();
            return Err(format!("源码第 {line} 行的 \\{command} 或其参数不支持本机预览。可继续编辑或导出 .tex 文件。"));
        }
    }
    if !(class && document && finished) {
        return Err(
            "请补全 \\documentclass、\\begin{document} 和 \\end{document} 后再编译。".into(),
        );
    }
    text.push_str(&raw[start..]);
    Ok(Source {
        text,
        figures: images.files,
        paragraphs: Vec::new(),
        references,
        notices: Vec::new(),
    })
}
