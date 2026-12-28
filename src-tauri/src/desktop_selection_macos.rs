//! Application-scoped AX only. No system-wide timeout changes or permission prompts.
use super::{Front, LIMIT};
use objc2::{
    msg_send,
    rc::{autoreleasepool, Retained},
    runtime::{AnyClass, AnyObject},
};
use objc2_foundation::NSString;
use std::{ffi::c_void, ptr};

type Raw = *const c_void;
#[repr(C)]
#[derive(Default, Clone, Copy, Debug, PartialEq, Eq)]
struct Range {
    location: isize,
    length: isize,
}
const RANGE: u32 = 4; // kAXValueTypeCFRange

#[link(name = "AppKit", kind = "framework")]
extern "C" {
    #[link_name = "OBJC_CLASS_$_NSWorkspace"]
    static WORKSPACE: AnyClass;
}
#[link(name = "Carbon", kind = "framework")]
extern "C" {
    fn IsSecureEventInputEnabled() -> u8;
}
#[link(name = "ApplicationServices", kind = "framework")]
extern "C" {
    fn AXIsProcessTrusted() -> u8;
    fn AXUIElementCreateApplication(pid: i32) -> Raw;
    fn AXUIElementSetMessagingTimeout(element: Raw, seconds: f32) -> i32;
    fn AXUIElementCopyAttributeValue(element: Raw, key: Raw, value: *mut Raw) -> i32;
    fn AXUIElementIsAttributeSettable(element: Raw, key: Raw, writable: *mut u8) -> i32;
    fn AXUIElementGetPid(element: Raw, pid: *mut i32) -> i32;
    fn AXUIElementGetTypeID() -> usize;
    fn AXValueGetTypeID() -> usize;
    fn AXValueGetType(value: Raw) -> u32;
    fn AXValueGetValue(value: Raw, kind: u32, range: *mut Range) -> u8;
}
#[link(name = "CoreFoundation", kind = "framework")]
extern "C" {
    fn CFGetTypeID(value: Raw) -> usize;
    fn CFRelease(value: Raw);
    fn CFEqual(left: Raw, right: Raw) -> u8;
    fn CFArrayGetTypeID() -> usize;
    fn CFArrayGetCount(value: Raw) -> isize;
    fn CFStringGetTypeID() -> usize;
    fn CFStringGetLength(value: Raw) -> isize;
    fn CFStringGetCharacters(value: Raw, range: Range, buffer: *mut u16);
    fn CFBooleanGetTypeID() -> usize;
    fn CFBooleanGetValue(value: Raw) -> u8;
}

pub(super) fn foreground() -> Option<Front> {
    // SAFETY: the read-only AppKit selectors follow NSWorkspace.h and
    // NSRunningApplication.h. Only the process identifier leaves this pool.
    autoreleasepool(|_| unsafe {
        let workspace: Retained<AnyObject> = msg_send![&WORKSPACE, sharedWorkspace];
        let front: Option<Retained<AnyObject>> = msg_send![&workspace, frontmostApplication];
        let pid: i32 = msg_send![&*front?, processIdentifier];
        (pid > 0).then_some(Front {
            pid: pid as u32,
            window: 0,
        })
    })
}

struct Owned(Raw);
impl Drop for Owned {
    fn drop(&mut self) {
        // SAFETY: only non-null Create/Copy results become Owned.
        unsafe { CFRelease(self.0) }
    }
}

impl Owned {
    fn equals(&self, other: &Self) -> bool {
        // SAFETY: both retained CF objects remain alive for the comparison.
        unsafe { CFEqual(self.0, other.0) != 0 }
    }

    fn element(&self, target: Front) -> Option<()> {
        let mut pid = 0;
        // SAFETY: test the actual CF type before any element-specific calls.
        unsafe {
            (CFGetTypeID(self.0) == AXUIElementGetTypeID()
                && AXUIElementSetMessagingTimeout(self.0, 0.06) == 0
                && AXUIElementGetPid(self.0, &mut pid) == 0
                && pid > 0
                && pid as u32 == target.pid)
                .then_some(())
        }
    }

    fn get(&self, key: &str) -> Result<Owned, i32> {
        let name = NSString::from_str(key);
        let mut value = ptr::null();
        // SAFETY: all attribute requests are on checked AX elements. NSString
        // is toll-free bridged to CFString and lives through the entire call.
        let result = unsafe {
            AXUIElementCopyAttributeValue(self.0, (&*name as *const NSString).cast(), &mut value)
        };
        if result != 0 || value.is_null() {
            Err(result)
        } else {
            Ok(Owned(value))
        }
    }

    fn flag(&self, key: &str) -> Option<bool> {
        let flag = self.get(key).ok()?;
        // SAFETY: access the flag only after checking its CF type.
        unsafe {
            (CFGetTypeID(flag.0) == CFBooleanGetTypeID()).then(|| CFBooleanGetValue(flag.0) != 0)
        }
    }

    fn string(&self, max: usize) -> Option<String> {
        // SAFETY: check CF type and length before allocating the exact UTF-16 buffer.
        unsafe {
            if CFGetTypeID(self.0) != CFStringGetTypeID() {
                return None;
            }
            let len = CFStringGetLength(self.0);
            if len <= 0 || len as usize > max {
                return None;
            }
            let mut text = vec![0; len as usize];
            CFStringGetCharacters(
                self.0,
                Range {
                    location: 0,
                    length: len,
                },
                text.as_mut_ptr(),
            );
            String::from_utf16(&text).ok()
        }
    }

    fn range(&self, key: &str) -> Option<Range> {
        let value = self.get(key).ok()?;
        let mut range = Range::default();
        // SAFETY: CFRange uses two CFIndex fields. Verify both wrapper and payload type.
        unsafe {
            (CFGetTypeID(value.0) == AXValueGetTypeID()
                && AXValueGetType(value.0) == RANGE
                && AXValueGetValue(value.0, RANGE, &mut range) != 0)
                .then_some(range)
        }
    }

    fn document(&self) -> Option<Range> {
        let role = self.get("AXRole").ok()?.string(32)?;
        if !text_role(&role)
            || self.flag("AXFocused") != Some(true)
            || self.flag("AXEnabled") != Some(true)
        {
            return None;
        }
        // Only a plain text role, without a specialized (e.g. secure) subrole.
        match self.get("AXSubrole") {
            Err(-25205 | -25212) => (), // optional attribute unsupported or absent
            _ => return None,
        }
        let key = NSString::from_str("AXValue");
        let mut writable = 1;
        // SAFETY: ask only whether editing is allowed. Never fetch the value.
        let status = unsafe {
            AXUIElementIsAttributeSettable(self.0, (&*key as *const NSString).cast(), &mut writable)
        };
        if status != 0 || writable != 0 {
            return None;
        }
        match self.get("AXSelectedTextRanges") {
            // A single-select provider may expose just AXSelectedTextRange.
            Err(-25205) => (),
            // SAFETY: verify the array type before counting selections.
            Ok(list)
                if unsafe {
                    CFGetTypeID(list.0) == CFArrayGetTypeID() && CFArrayGetCount(list.0) == 1
                } =>
            {
                ()
            }
            _ => return None,
        }
        let range = self.range("AXSelectedTextRange")?;
        visible(range, self.range("AXVisibleCharacterRange")?).then_some(range)
    }
}

fn text_role(role: &str) -> bool {
    matches!(role, "AXTextArea" | "AXStaticText")
}

fn visible(range: Range, viewport: Range) -> bool {
    let (Some(bottom), Some(end)) = (
        viewport.location.checked_add(viewport.length),
        range.location.checked_add(range.length),
    ) else {
        return false;
    };
    viewport.location >= 0
        && range.location >= viewport.location
        && (1..=LIMIT as isize).contains(&range.length)
        && end <= bottom
}

pub(super) fn read(target: Front, active: impl Fn() -> bool) -> Option<String> {
    // SAFETY: neither system query can request consent. Target PID was captured
    // before the main window was raised. Drop on any loss of trust or focus.
    let safe =
        || active() && unsafe { AXIsProcessTrusted() != 0 && IsSecureEventInputEnabled() == 0 };
    autoreleasepool(|_| {
        if !safe() {
            return None;
        }
        let raw = unsafe { AXUIElementCreateApplication(target.pid as i32) };
        if raw.is_null() {
            return None;
        }
        let app = Owned(raw);
        app.element(target)?;
        let window = app.get("AXFocusedWindow").ok()?;
        window.element(target)?;
        if window.flag("AXMinimized") != Some(false) {
            return None;
        }
        let focused = app.get("AXFocusedUIElement").ok()?;
        focused.element(target)?;
        if !window.equals(&focused.get("AXWindow").ok()?) {
            return None;
        }
        let range = focused.document()?;
        let same = || -> Option<()> {
            if !safe() {
                return None;
            }
            let current = app.get("AXFocusedUIElement").ok()?;
            (current.equals(&focused) && window.equals(&app.get("AXFocusedWindow").ok()?) && safe())
                .then_some(())
        };
        same()?;
        let value = focused.get("AXSelectedText").ok()?;
        same()?;
        if focused.document()? != range || !safe() {
            return None;
        }
        let text = value.string(range.length as usize)?;
        (text.encode_utf16().count() == range.length as usize).then_some(text)
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn excludes_inputs_and_ambiguous_web_content() {
        for role in [
            "AXTextField",
            "AXSecureTextField",
            "AXWebArea",
            "AXComboBox",
            "AXUnknown",
            "",
        ] {
            assert!(!text_role(role));
        }
        assert!(text_role("AXTextArea") && text_role("AXStaticText"));
    }

    #[test]
    fn requires_one_nonempty_bounded_visible_range() {
        let range = |location, length| Range { location, length };
        let viewport = range(100, 10000);
        assert!(visible(range(100, 8192), viewport));
        for selected in [
            range(0, 2),
            range(120, 0),
            range(120, 8193),
            range(10100, 1),
            range(isize::MAX, 1),
        ] {
            assert!(!visible(selected, viewport));
        }
        assert!(!visible(range(0, 2), range(-1, 3)));
    }
}
