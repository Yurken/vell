//! Vision.framework, with no command-line helper or on-disk intermediate.
use super::{Language, Pixels, Transcript, FAILED};
use objc2::{
    msg_send,
    rc::{autoreleasepool, Allocated, Retained},
    runtime::{AnyClass, AnyObject},
    sel,
};
use objc2_foundation::{NSArray, NSData, NSDictionary, NSError, NSString};

const UNSUPPORTED: &str = "本机不支持 Vision 文字识别，请使用 macOS 10.15 或更高版本。";
const LANGUAGE: &str = "本机 Vision 不支持所选语言，请更换识别语言或升级 macOS。";

// Referencing this 10.13 class also retains the Vision framework in a stripped
// release binary. The 10.15 text recognition class is discovered at runtime.
#[link(name = "Vision", kind = "framework")]
extern "C" {
    #[link_name = "OBJC_CLASS_$_VNImageRequestHandler"]
    static HANDLER: AnyClass;
}

fn clean_png(image: &Pixels) -> Result<Vec<u8>, &'static str> {
    let mut bytes = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut bytes, image.width, image.height);
        encoder.set_color(png::ColorType::Grayscale);
        encoder.set_depth(png::BitDepth::Eight);
        encoder.set_compression(png::Compression::Fast);
        encoder.set_filter(png::FilterType::NoFilter);
        let mut writer = encoder.write_header().map_err(|_| FAILED)?;
        writer.write_image_data(&image.gray).map_err(|_| FAILED)?;
        writer.finish().map_err(|_| FAILED)?;
    }
    Ok(bytes)
}

fn configure(
    request: &AnyObject,
    class: &AnyClass,
    language: Language,
) -> Result<(), &'static str> {
    // SAFETY: request is the VNRecognizeTextRequest allocated in recognize.
    // Selector availability differs between macOS 10.15, 12 and 13.
    unsafe {
        let _: () = msg_send![request, setRecognitionLevel: 0_isize]; // Accurate
        let _: () = msg_send![request, setPreferBackgroundProcessing: true];
        let available: Result<Retained<NSArray<NSString>>, Retained<NSError>> = if class
            .responds_to(sel!(supportedRecognitionLanguagesAndReturnError:))
        {
            msg_send![request,supportedRecognitionLanguagesAndReturnError:_]
        } else {
            let revision: usize = msg_send![request, revision];
            msg_send![class,supportedRecognitionLanguagesForTextRecognitionLevel:0_isize,revision:revision,error:_]
        };
        let available = available.map_err(|_| LANGUAGE)?;
        if available.count() == 0 {
            return Err(LANGUAGE);
        }
        let mut selected = Vec::new();
        let choices: &[Language] = if language == Language::Auto {
            &[Language::Simplified, Language::English]
        } else {
            std::slice::from_ref(&language)
        };
        for choice in choices {
            for i in 0..available.count() {
                let tag = available.objectAtIndex(i);
                if choice.supports(&tag.to_string()) {
                    selected.push(tag);
                    break;
                }
            }
        }
        if selected.is_empty() && language != Language::Auto {
            return Err(LANGUAGE);
        }
        if !selected.is_empty() {
            let languages = NSArray::<NSString>::from_retained_slice(&selected);
            let _: () = msg_send![request,setRecognitionLanguages:&*languages];
        }
        if language == Language::Auto && class.responds_to(sel!(setAutomaticallyDetectsLanguage:)) {
            let _: () = msg_send![request,setAutomaticallyDetectsLanguage:true];
        }
    }
    Ok(())
}

pub(super) fn recognize(image: Pixels, language: Language) -> Result<String, &'static str> {
    let bytes = clean_png(&image)?;
    drop(image);
    autoreleasepool(|_| {
        let class = AnyClass::get(c"VNRecognizeTextRequest").ok_or(UNSUPPORTED)?;
        let data = NSData::with_bytes(&bytes);
        drop(bytes);
        let options = NSDictionary::<NSString, AnyObject>::new();
        // SAFETY: selectors use the SDK's VNRequestHandler/VNObservation
        // signatures. All objects stay on this worker in its autorelease pool.
        // Only retained references are used, and NSError details never cross IPC.
        unsafe {
            let request: Retained<AnyObject> = msg_send![class, new];
            configure(&request, class, language)?;
            let allocated: Allocated<AnyObject> = msg_send![&HANDLER, alloc];
            let handler: Retained<AnyObject> =
                msg_send![allocated,initWithData:&*data,options:&*options];
            let requests = NSArray::from_slice(&[&*request]);
            let result: Result<(), Retained<NSError>> =
                msg_send![&handler,performRequests:&*requests,error:_];
            result.map_err(|_| FAILED)?;
            let lines: Option<Retained<NSArray<AnyObject>>> = msg_send![&request, results];
            let mut output = Transcript::default();
            if let Some(lines) = lines {
                for i in 0..lines.count() {
                    let line = lines.objectAtIndex(i);
                    let candidates: Retained<NSArray<AnyObject>> =
                        msg_send![&line,topCandidates:1_usize];
                    if let Some(best) = candidates.firstObject() {
                        let text: Retained<NSString> = msg_send![&best, string];
                        output.append(&text.to_string())?;
                    }
                }
            }
            output.finish()
        }
    })
}
