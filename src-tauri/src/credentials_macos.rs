//! One-time, read-only import of a Vell generic password from an older install.
use super::{FAILED, MAX_BYTES};
use objc2::rc::Retained;
use objc2_foundation::NSString;
use std::{
    ffi::c_void,
    ptr::{addr_of, null},
};

type Ref = *const c_void;
const NOT_FOUND: i32 = -25300;

#[link(name = "Security", kind = "framework")]
extern "C" {
    static kSecClass: Ref;
    static kSecClassGenericPassword: Ref;
    static kSecAttrAccount: Ref;
    static kSecAttrService: Ref;
    static kSecAttrSynchronizable: Ref;
    static kSecReturnData: Ref;
    fn SecItemCopyMatching(query: Ref, result: *mut Ref) -> i32;
}

#[link(name = "CoreFoundation", kind = "framework")]
extern "C" {
    static kCFBooleanTrue: Ref;
    static kCFBooleanFalse: Ref;
    // Opaque callback structures. Only their addresses are passed to CF.
    static kCFTypeDictionaryKeyCallBacks: u8;
    static kCFTypeDictionaryValueCallBacks: u8;
    fn CFDictionaryCreate(
        allocator: Ref,
        keys: *const Ref,
        values: *const Ref,
        count: isize,
        key_callbacks: Ref,
        value_callbacks: Ref,
    ) -> Ref;
    fn CFGetTypeID(value: Ref) -> usize;
    fn CFDataGetTypeID() -> usize;
    fn CFDataGetLength(data: Ref) -> isize;
    fn CFDataGetBytePtr(data: Ref) -> *const u8;
    fn CFRelease(value: Ref);
}

// Only created for non-null results of CF Create/Copy operations.
struct Owned(Ref);
impl Drop for Owned {
    fn drop(&mut self) {
        unsafe { CFRelease(self.0) }
    }
}

unsafe fn dictionary(entries: &[(Ref, Ref)]) -> Result<Owned, String> {
    let (keys, values): (Vec<_>, Vec<_>) = entries.iter().copied().unzip();
    let value = CFDictionaryCreate(
        null(),
        keys.as_ptr(),
        values.as_ptr(),
        entries.len() as isize,
        addr_of!(kCFTypeDictionaryKeyCallBacks).cast(),
        addr_of!(kCFTypeDictionaryValueCallBacks).cast(),
    );
    if value.is_null() {
        return Err(FAILED.into());
    }
    Ok(Owned(value))
}

pub(super) fn read(account: &str) -> Result<Option<String>, String> {
    let service = NSString::from_str("Vell · 模型密钥");
    let account = NSString::from_str(account);
    unsafe {
        let find = dictionary(&[
            (kSecClass, kSecClassGenericPassword),
            (kSecAttrService, Retained::as_ptr(&service).cast()),
            (kSecAttrAccount, Retained::as_ptr(&account).cast()),
            (kSecAttrSynchronizable, kCFBooleanFalse),
            (kSecReturnData, kCFBooleanTrue),
        ])?;
        let mut raw = null();
        match SecItemCopyMatching(find.0, &mut raw) {
            NOT_FOUND => return Ok(None),
            0 if !raw.is_null() => (),
            _ => return Err(FAILED.into()),
        }
        let data = Owned(raw);
        if CFGetTypeID(data.0) != CFDataGetTypeID() {
            return Err(FAILED.into());
        }
        let len = CFDataGetLength(data.0);
        let ptr = CFDataGetBytePtr(data.0);
        if !(1..=MAX_BYTES as isize).contains(&len) || ptr.is_null() {
            return Err(FAILED.into());
        }
        let bytes = std::slice::from_raw_parts(ptr, len as usize);
        std::str::from_utf8(bytes)
            .map(|s| Some(s.to_owned()))
            .map_err(|_| FAILED.into())
    }
}
