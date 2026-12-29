//! Generic passwords in the user's local keychain. All keychain queries are
//! scoped to Vell's service and a single hashed model configuration.
use super::{SystemVault, Vault, FAILED, MAX_BYTES, MISSING};
use objc2::rc::Retained;
use objc2_foundation::{NSData, NSString};
use std::{
    ffi::c_void,
    ptr::{addr_of, null, null_mut},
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
    static kSecValueData: Ref;
    static kSecReturnData: Ref;
    fn SecItemAdd(attributes: Ref, result: *mut Ref) -> i32;
    fn SecItemUpdate(query: Ref, attributes: Ref) -> i32;
    fn SecItemDelete(query: Ref) -> i32;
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

unsafe fn query(account: &str, extra: Option<(Ref, Ref)>) -> Result<Owned, String> {
    let service = NSString::from_str("Vell · 模型密钥");
    let account = NSString::from_str(account);
    // NSString and NSData are toll-free bridged. The dictionary retains them.
    let mut entries = vec![
        (kSecClass, kSecClassGenericPassword),
        (kSecAttrService, Retained::as_ptr(&service).cast()),
        (kSecAttrAccount, Retained::as_ptr(&account).cast()),
        (kSecAttrSynchronizable, kCFBooleanFalse),
    ];
    entries.extend(extra);
    dictionary(&entries)
}

fn checked(status: i32) -> Result<(), String> {
    match status {
        0 => Ok(()),
        NOT_FOUND => Err(MISSING.into()),
        _ => Err(FAILED.into()),
    }
}

impl Vault for SystemVault {
    fn read(&self, account: &str) -> Result<String, String> {
        unsafe {
            let find = query(account, Some((kSecReturnData, kCFBooleanTrue)))?;
            let mut raw = null();
            checked(SecItemCopyMatching(find.0, &mut raw))?;
            if raw.is_null() {
                return Err(FAILED.into());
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
                .map(str::to_owned)
                .map_err(|_| FAILED.into())
        }
    }

    fn store(&self, account: &str, secret: &str) -> Result<(), String> {
        let value = NSData::with_bytes(secret.as_bytes());
        unsafe {
            let field = (kSecValueData, Retained::as_ptr(&value).cast());
            let find = query(account, None)?;
            let update = dictionary(&[field])?;
            let result = SecItemUpdate(find.0, update.0);
            if result != NOT_FOUND {
                return checked(result);
            }
            let add = query(account, Some(field))?;
            checked(SecItemAdd(add.0, null_mut()))
        }
    }

    fn delete(&self, account: &str) -> Result<(), String> {
        unsafe {
            let find = query(account, None)?;
            checked(SecItemDelete(find.0))
        }
    }
}
