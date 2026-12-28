//! Windows.Media.Ocr with installed local language packs only.
use super::{Language, Pixels, Transcript, FAILED};
use windows::{
    Graphics::Imaging::{BitmapAlphaMode, BitmapPixelFormat, SoftwareBitmap},
    Media::Ocr::OcrEngine,
    Storage::Streams::DataWriter,
    Win32::System::WinRT::{RoInitialize, RoUninitialize, RO_INIT_MULTITHREADED},
};

const UNSUPPORTED: &str = "本机无法使用 Windows 文字识别服务，请检查系统版本及可选功能。";
const LANGUAGE: &str =
    "本机缺少所选语言的 OCR 组件。请在 Windows 语言设置中安装对应的文字识别功能，或选择其他语言。";

struct Apartment;
impl Drop for Apartment {
    fn drop(&mut self) {
        // SAFETY: this guard is created only after successful RoInitialize.
        // All WinRT objects have been dropped on the same dedicated thread.
        unsafe {
            RoUninitialize();
        }
    }
}

fn select(language: Language) -> Result<OcrEngine, &'static str> {
    let installed = OcrEngine::AvailableRecognizerLanguages().map_err(|_| UNSUPPORTED)?;
    let count = installed.Size().map_err(|_| UNSUPPORTED)?;
    if count == 0 {
        return Err(LANGUAGE);
    }
    if language == Language::Auto {
        if let Ok(engine) = OcrEngine::TryCreateFromUserProfileLanguages() {
            return Ok(engine);
        }
    }
    for i in 0..count {
        let item = installed.GetAt(i).map_err(|_| UNSUPPORTED)?;
        let tag = item
            .LanguageTag()
            .map_err(|_| UNSUPPORTED)?
            .to_string_lossy();
        if language == Language::Auto || language.supports(&tag) {
            if let Ok(engine) = OcrEngine::TryCreateFromLanguage(&item) {
                return Ok(engine);
            }
        }
    }
    Err(LANGUAGE)
}

pub(super) fn recognize(image: Pixels, language: Language) -> Result<String, &'static str> {
    // SAFETY: called on a fresh worker, never a GUI apartment or Tokio thread.
    unsafe { RoInitialize(RO_INIT_MULTITHREADED) }.map_err(|_| UNSUPPORTED)?;
    let _apartment = Apartment;
    let engine = select(language)?;
    let max = OcrEngine::MaxImageDimension().map_err(|_| UNSUPPORTED)?;
    if image.width > max || image.height > max {
        return Err("选区超出 Windows 本机识别尺寸，请缩小后重试。");
    }
    let bytes = DataWriter::new().map_err(|_| FAILED)?;
    // BGRA8 keeps row strides aligned for arbitrary screenshot widths.
    for chunk in image.gray.chunks(64 * 1024) {
        let mut bgra = Vec::with_capacity(chunk.len() * 4);
        for &v in chunk {
            bgra.extend_from_slice(&[v, v, v, 255]);
        }
        bytes.WriteBytes(&bgra).map_err(|_| FAILED)?;
    }
    let buffer = bytes.DetachBuffer().map_err(|_| FAILED)?;
    let bitmap = SoftwareBitmap::CreateCopyWithAlphaFromBuffer(
        &buffer,
        BitmapPixelFormat::Bgra8,
        image.width as i32,
        image.height as i32,
        BitmapAlphaMode::Ignore,
    )
    .map_err(|_| FAILED)?;
    drop(buffer);
    drop(bytes);
    drop(image);
    let result = engine
        .RecognizeAsync(&bitmap)
        .and_then(|op| op.get())
        .map_err(|_| FAILED)?;
    let lines = result.Lines().map_err(|_| FAILED)?;
    let mut output = Transcript::default();
    for i in 0..lines.Size().map_err(|_| FAILED)? {
        let line = lines
            .GetAt(i)
            .and_then(|item| item.Text())
            .map_err(|_| FAILED)?;
        output.append(&line.to_string_lossy())?;
    }
    output.finish()
}
