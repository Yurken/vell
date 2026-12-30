use super::*;
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};

fn sample_png(width: u32) -> String {
    let mut png = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut png, width, 8);
        encoder.set_color(png::ColorType::Rgba);
        encoder
            .add_text_chunk("Comment".into(), "private-marker".into())
            .unwrap();
        let mut writer = encoder.write_header().unwrap();
        let mut pixels = vec![0; 8 * width as usize * 4];
        pixels[..8].copy_from_slice(&[1, 2, 3, 255, 4, 5, 6, 0]);
        writer.write_image_data(&pixels).unwrap();
    }
    png.extend_from_slice(b"trailing-marker");
    STANDARD.encode(png)
}

#[test]
fn only_reencoded_visible_pixels_reach_the_template() {
    let mut draft = example();
    draft["blocks"][1]["figure"] = json!(sample_png(20));
    let source = render(draft).unwrap();
    assert!(source.text.find("figure-1.png").unwrap() < source.text.find("研究结果").unwrap());
    assert_eq!(source.figures.len(), 1);
    let png = &source.figures[0];
    assert!(!String::from_utf8_lossy(png).contains("marker"));
    let mut reader = png::Decoder::new(png.as_slice()).read_info().unwrap();
    let mut pixels = vec![0; reader.output_buffer_size()];
    let info = reader.next_frame(&mut pixels).unwrap();
    assert_eq!(info.color_type, png::ColorType::Rgb);
    assert_eq!(&pixels[..6], &[1, 2, 3, 255, 255, 255]);
}

#[test]
fn rejects_bad_png_dimensions_payloads_and_extra_images() {
    let mut draft = example();
    for image in [
        "file.pdf".to_owned(),
        STANDARD.encode("not a PNG"),
        sample_png(8193),
    ] {
        draft["blocks"][1]["figure"] = json!(image);
        assert!(render(draft.clone()).is_err());
    }
    let image = sample_png(2);
    draft["blocks"] = json!(vec![json!({"text":"图","figure":image}); 65]);
    assert!(render(draft).is_err());
}
fn example() -> Value {
    json!({"title":"中文测试 #1","blocks":[{"section":true,"text":"方法"},
        {"text":"研究结果 x_1 提高 5% & 3%。","cite":{"number":1,"page":7}}],
        "references":["Smith J. 2026. 测试文献. DOI: 10.1/abc_xyz"]})
}
fn render(input: Value) -> Result<tex::Source, String> {
    tex::render(&serde_json::from_value(input).map_err(|_| "schema")?)
}

#[test]
fn only_explicit_unpaged_or_web_references_can_omit_a_page_number() {
    let mut data = example();
    data["blocks"][1]["cite"]["page"] = json!(0);
    assert!(render(data.clone()).is_err());
    data["blocks"][1]["cite"]["web"] = json!(true);
    assert!(render(data.clone()).unwrap().text.contains(r"\cite{v1}"));
    data["blocks"][1]["cite"]["page"] = json!(12);
    assert!(render(data).is_err());
    let mut data = example();
    data["blocks"][1]["extraCites"] = json!([{"number":1,"page":0,"unpaged":true}]);
    assert!(render(data.clone())
        .unwrap()
        .text
        .contains(r"\cite[p.~7]{v1} \cite{v1}"));
    data["blocks"][1]["extraCites"][0]["page"] = json!(4);
    assert!(render(data).is_err());
}

fn mathematical_draft() -> Value {
    json!({"title":"排版测试","blocks":[
        {"text":r"损失函数 $L_2$ 见式 \eqref{eq:loss}。"},
        {"text": r"$$\frac{1}{n}\sum_{i=1}^n(x_i-y_i)^2$$ {#eq:loss}"},
        {"text": r"$$\sqrt{x}+\alpha$$"},
        {"text":"| 模型 | $L_2$ |\n| --- | ---: |\n| A & B | 20% |"}
    ], "references":[]})
}

#[test]
fn grammar_is_local_and_equations_alone_trigger_a_second_pass() {
    let rendered = render(mathematical_draft()).unwrap();
    assert!(rendered.references);
    assert!(rendered.notices.is_empty());
    for expected in [
        r"$L_2$",
        r"\eqref{eq:loss}",
        r"\begin{equation}\label{eq:loss}",
        r"\frac{1}{n}\sum_{i=1}^n(x_i-y_i)^2",
        r"\[\sqrt{x}+\alpha\]",
        r"\begin{tabular}{lr}",
        r"\toprule",
        r"\midrule",
        r"\bottomrule",
        r"A \& B & 20\% \\",
    ] {
        assert!(rendered.text.contains(expected), "{expected}");
    }
    let row = rendered
        .text
        .lines()
        .position(|line| line.contains("midrule"))
        .unwrap()
        + 1;
    assert!(tex::diagnose(&format!("l.{row}"), &rendered).contains("第 4 段"));
}

#[test]
fn invalid_math_and_bad_labels_cannot_break_out_of_a_paragraph_or_table() {
    for value in [
        r"\input{file}",
        r"\frac{1}{\input{x}}",
        r"\catcode",
        r"^^5cinput",
        r"\csname",
        r"\frac{1}",
        r"x^",
        r"{x",
        r"x_a_b",
        r"\alphaevil",
        r"\sqrt{}",
        r"{{{{{{{{{x}}}}}}}}}",
        r"\write18",
        r"a&b",
        r"x%y",
    ] {
        assert!(!math::safe(value), "{value}");
    }
    assert!(!math::safe(&"x".repeat(1025)));
    let mut data = mathematical_draft();
    data["blocks"][2]["text"] = json!(r"$$z$$ {#eq:loss}");
    data["blocks"][3]["text"] =
        json!("| \\\\ | $\\input{bad}$ |\n| --- | ---: |\n| \\end{tabular} | $^^5c$ |");
    let rendered = render(data).unwrap();
    assert!(!rendered.references);
    assert!(!rendered.notices.is_empty());
    for control in [r"\input", r"\label", r"\eqref", "^^"] {
        assert!(!rendered.text.contains(control));
    }
    assert_eq!(rendered.text.matches(r"\end{tabular}").count(), 1);
}

#[tokio::test]
#[ignore = "requires a system installation of TeX Live"]
async fn installed_xelatex_resolves_numbered_equations_and_tables() {
    let (proof, pdf) = build(
        render(mathematical_draft()).unwrap(),
        installation().unwrap(),
    )
    .await
    .unwrap();
    assert!(proof.warnings.is_empty(), "{:?}", proof.warnings);
    assert!(pdf.starts_with(b"%PDF-"));
}

fn multi_source_example() -> Value {
    json!({"title":"交叉验证","blocks":[
        {"text":"网页与论文","cite":{"number":1,"page":0,"web":true},
         "extraCites":[{"number":2,"page":7},{"number":2,"page":7},{"number":3,"page":7}]},
        {"text":"图示","cite":{"number":2,"page":7},
         "extraCites":[{"number":2,"page":7},{"number":2,"page":10}]},
        {"text":"补充","extraCites":[{"number":3,"page":2}]}
    ],"references":["网页","论文甲","论文乙"]})
}

#[test]
fn references_stay_in_source_order_and_deduplicate_each_page_per_paragraph() {
    let source = render(multi_source_example()).unwrap().text;
    assert!(source.contains(r"网页与论文\cite{v1} \cite[p.~7]{v2} \cite[p.~7]{v3}"));
    assert!(source.contains(r"图示\cite[p.~7]{v2} \cite[p.~10]{v2}"));
    assert!(source.contains(r"补充\cite[p.~2]{v3}"));
    assert_eq!(source.matches(r"\cite").count(), 6);
    assert_eq!(source.matches(r"\bibitem").count(), 3);
}

#[test]
fn validates_every_extra_page_and_counts_generated_marks_toward_the_limit() {
    for invalid in [
        json!({"number":0,"page":3}),
        json!({"number":4,"page":3}),
        json!({"number":2,"page":0}),
        json!({"number":1,"page":0,"web":true}),
        json!({"number":2,"page":7,"quote":"private"}),
    ] {
        let mut data = multi_source_example();
        data["blocks"][0]["extraCites"][1] = invalid;
        assert!(render(data).is_err());
    }
    let mut data = multi_source_example();
    data["title"] = json!("a".repeat(1024 * 1024 - 100));
    assert!(render(data).err().unwrap().contains("1 MiB"));
}

#[test]
fn renderer_cannot_provide_commands_paths_or_template_syntax() {
    let mut data = example();
    data["title"] = json!(r"\input{x}^^5c ^^7b");
    data["blocks"][1]["text"] = json!(r"\end{document}\special{abc}%#$_&~");
    data["references"][0] = json!(r"\write18{abc}");
    let source = render(data.clone()).unwrap().text;
    for literal in [r"\input", r"\special", r"\write18", "^^"] {
        assert!(!source.contains(literal))
    }
    assert_eq!(source.matches(r"\end{document}").count(), 1);
    assert!(source.contains(r"\cite[p.~7]{v1}"));
    data["file"] = json!("test.tex");
    assert!(render(data).is_err());
}

const EDITED: &str = r"\documentclass[UTF8,12pt,fontset=fandol]{ctexart}
\usepackage[margin=2.2cm]{geometry}
\usepackage{xcolor,amsmath,graphicx}
\title{\bfseries 自由排版}
\author{Vell}\date{}
\setlength{\parindent}{2em}
\begin{document}
\maketitle
\section*{实验}
\textcolor{blue}{\Large 标题} \textbf{测量} \(x^2\) 和 25\%。
\begin{enumerate}\item \emph{斜体} \item \underline{下划线}\end{enumerate}
\end{document}";

fn authored(raw: &str) -> Value {
    json!({"latex":raw,"title":"自由排版","blocks":[{"text":"正文"}],"references":[]})
}

#[test]
fn source_keeps_formatting_and_only_resolves_in_memory_figures() {
    let source = render(authored(EDITED)).unwrap();
    assert_eq!(source.text, EDITED);
    assert!(tex::diagnose("l.9 secret", &source).contains("第 9 行"));
    let figure = EDITED.replace("正文", "图片").replace(
        "测量",
        r"\includegraphics[width=0.5\linewidth]{figures/1-1.png}",
    );
    assert!(render(authored(&figure)).is_err());
    let mut input = authored(&figure);
    input["blocks"][0]["figure"] = json!(sample_png(32));
    let converted = render(input).unwrap();
    assert_eq!(
        converted.text,
        figure.replace("figures/1-1.png", "figure-1.png")
    );
    assert_eq!(converted.figures.len(), 1);
}

#[test]
fn source_preview_rejects_external_commands_environments_and_paths() {
    for item in [
        r"\input{file}",
        r"\write18{test}",
        r"\%\openin",
        r"\includegraphics{../file.png}",
        r"\usepackage{../local}",
        r"\begin{filecontents}",
        r"\special{test}",
        r"\csname test\endcsname",
        r"\catcode",
        r"\directlua{}",
        r"^^5c",
        r"\usepackage[\input{x}]{geometry}",
    ] {
        assert!(
            render(authored(&EDITED.replace("测量", item))).is_err(),
            "{item}"
        );
    }
    assert!(render(authored(
        &EDITED.replace("测量", "% 注释中保留 \\input{file}\n测量")
    ))
    .is_ok());
    assert!(render(authored(r"\documentclass{article}")).is_err());
}

#[tokio::test]
#[ignore = "requires a system installation of TeX Live"]
async fn installed_xelatex_compiles_author_formatting() {
    let (proof, pdf) = build(render(authored(EDITED)).unwrap(), installation().unwrap())
        .await
        .unwrap();
    assert!(pdf.starts_with(b"%PDF-"));
    assert_eq!(checked_digest(&pdf).unwrap(), proof.token);
}
#[test]
fn rejects_bad_references_and_bounded_size_and_reports_safe_diagnostics() {
    let mut data = example();
    data["blocks"][1]["cite"]["number"] = json!(2);
    assert!(render(data).is_err());
    let mut large = example();
    large["title"] = json!("a".repeat(1024 * 1024));
    assert!(render(large).is_err());
    let source = render(example()).unwrap();
    let issue = tex::diagnose("l.8 private-fragment", &source);
    assert!(issue.contains("第 2 段") && !issue.contains("private"));
    assert_eq!(
        tex::warnings("Missing character: X\nOverfull \\hbox").len(),
        2
    )
}

#[tokio::test]
async fn rejects_unknown_tokens_and_never_overwrites_files() {
    let state = CompileState::default();
    let bytes = Arc::new(b"synthetic".to_vec());
    *state.0.lock().await = Some(Compiled {
        token: "proof".into(),
        pdf: Arc::clone(&bytes),
    });
    assert!(current(&state, "stale").is_err());
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("合成稿.pdf");
    save(&path, &current(&state, "proof").unwrap())
        .await
        .unwrap();
    assert!(save(&path, b"replacement").await.is_err());
    assert!(save(&dir.path().join("test.tex"), b"test").await.is_err());
    assert_eq!(fs::read(&path).await.unwrap(), bytes.as_slice());
}

#[tokio::test]
#[ignore = "requires a system installation of TeX Live"]
async fn installed_xelatex_produces_a_chinese_pdf_with_citations() {
    let mut draft = multi_source_example();
    draft["blocks"][1]["figure"] = json!(sample_png(32));
    let (proof, pdf) = build(render(draft).unwrap(), installation().unwrap())
        .await
        .unwrap();
    assert!(pdf.windows(6).any(|s| s == b"/Image"));
    assert!(!String::from_utf8_lossy(&pdf).contains("private-marker"));
    assert!(pdf.len() > 1000);
    assert_eq!(checked_digest(&pdf).unwrap(), proof.token);
    assert!(proof.warnings.is_empty(), "{:?}", proof.warnings);
}
