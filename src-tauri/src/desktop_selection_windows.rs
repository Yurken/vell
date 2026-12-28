//! Read-only UIA client on a fresh MTA worker. Require explicit provider
//! properties: UIA defaults, mixed attributes and unsupported values all fail closed.
use super::{Front, LIMIT};
use windows::Win32::{
    System::{
        Com::{
            CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_INPROC_SERVER,
            COINIT_MULTITHREADED,
        },
        Variant::{VARIANT, VT_BOOL},
    },
    UI::{
        Accessibility::*,
        WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId},
    },
};

pub(super) fn foreground() -> Option<Front> {
    // SAFETY: no ownership of the foreground HWND. Only its identifier and
    // process id are compared, never sent to another process.
    unsafe {
        let hwnd = GetForegroundWindow();
        let mut pid = 0;
        if hwnd.0.is_null() || GetWindowThreadProcessId(hwnd, Some(&mut pid)) == 0 || pid == 0 {
            return None;
        }
        Some(Front {
            pid,
            window: hwnd.0 as usize,
        })
    }
}

fn boolean(value: VARIANT) -> Option<bool> {
    if value.vt() != VT_BOOL {
        return None;
    }
    // SAFETY: the tag is exactly VT_BOOL. Reject coercions, sentinel
    // interfaces and non-canonical VARIANT_BOOL values.
    match unsafe { value.Anonymous.Anonymous.Anonymous.boolVal.0 } {
        -1 => Some(true),
        0 => Some(false),
        _ => None,
    }
}

struct Apartment;
impl Drop for Apartment {
    fn drop(&mut self) {
        // SAFETY: created only after successful initialization on this thread.
        unsafe { CoUninitialize() }
    }
}

fn selection(
    client: &IUIAutomation2,
    target: Front,
    element: &IUIAutomationElement,
    active: &impl Fn() -> bool,
) -> Option<IUIAutomationTextRange> {
    if !active() {
        return None;
    }
    // SAFETY: every COM reference is owned in this worker's apartment. Only
    // metadata is queried until a unique visible read-only range is proven.
    unsafe {
        if element.CurrentProcessId().ok()? != target.pid as i32
            || ![UIA_TextControlTypeId, UIA_DocumentControlTypeId]
                .contains(&element.CurrentControlType().ok()?)
            || !element.CurrentHasKeyboardFocus().ok()?.as_bool()
            || !element.CurrentIsEnabled().ok()?.as_bool()
            || boolean(
                element
                    .GetCurrentPropertyValueEx(UIA_IsOffscreenPropertyId, true)
                    .ok()?,
            )?
            || boolean(
                element
                    .GetCurrentPropertyValueEx(UIA_IsPasswordPropertyId, true)
                    .ok()?,
            )?
            || !active()
        {
            return None;
        }
        let pattern: IUIAutomationTextPattern =
            element.GetCurrentPatternAs(UIA_TextPatternId).ok()?;
        let ranges = pattern.GetSelection().ok()?;
        let visible = pattern.GetVisibleRanges().ok()?;
        if ranges.Length().ok()? != 1 || visible.Length().ok()? != 1 {
            return None;
        }
        let range = ranges.GetElement(0).ok()?;
        let viewport = visible.GetElement(0).ok()?;
        let start = TextPatternRangeEndpoint_Start;
        let end = TextPatternRangeEndpoint_End;
        if range.CompareEndpoints(start, &range, end).ok()? >= 0
            || range.CompareEndpoints(start, &viewport, start).ok()? < 0
            || range.CompareEndpoints(end, &viewport, end).ok()? > 0
            || range.GetChildren().ok()?.Length().ok()? != 0
            || !client
                .CompareElements(element, &range.GetEnclosingElement().ok()?)
                .ok()?
                .as_bool()
            || !boolean(range.GetAttributeValue(UIA_IsReadOnlyAttributeId).ok()?)?
            || boolean(range.GetAttributeValue(UIA_IsHiddenAttributeId).ok()?)?
            || !client
                .CompareElements(element, &client.GetFocusedElement().ok()?)
                .ok()?
                .as_bool()
            || !active()
        {
            return None;
        }
        Some(range)
    }
}

pub(super) fn read(target: Front, active: impl Fn() -> bool) -> Option<String> {
    if !active() {
        return None;
    }
    // SAFETY: this thread is dedicated to the current shortcut only. UIA
    // objects are released before the apartment guard. No focus-setting API.
    unsafe {
        CoInitializeEx(None, COINIT_MULTITHREADED).ok().ok()?;
        let _apartment = Apartment;
        let client: IUIAutomation2 =
            CoCreateInstance(&CUIAutomation8, None, CLSCTX_INPROC_SERVER).ok()?;
        client.SetConnectionTimeout(100).ok()?;
        client.SetTransactionTimeout(80).ok()?;
        if !active() {
            return None;
        }
        let element = client.GetFocusedElement().ok()?;
        let range = selection(&client, target, &element, &active)?;
        let text = range.GetText((LIMIT + 1) as i32).ok()?;
        if text.is_empty() || text.len() > LIMIT || !active() {
            return None;
        }
        let after = selection(&client, target, &element, &active)?;
        if !range.Compare(&after).ok()?.as_bool() || !active() {
            return None;
        }
        String::from_utf16(&text).ok()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn requires_explicit_booleans_without_system_calls() {
        assert_eq!(boolean(VARIANT::default()), None);
        assert_eq!(boolean(VARIANT::from(0i32)), None);
        assert_eq!(boolean(VARIANT::from(true)), Some(true));
        assert_eq!(boolean(VARIANT::from(false)), Some(false));
    }
}
