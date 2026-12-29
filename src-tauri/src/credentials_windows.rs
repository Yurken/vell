//! One-time, read-only import of a Vell credential from an older install.
use super::{FAILED, MAX_BYTES};
use windows_sys::Win32::{
    Foundation::{GetLastError, ERROR_NOT_FOUND},
    Security::Credentials::{CredFree, CredReadW, CREDENTIALW, CRED_TYPE_GENERIC},
};

struct Entry(*mut CREDENTIALW);
impl Drop for Entry {
    fn drop(&mut self) {
        unsafe {
            CredFree(self.0.cast());
        }
    }
}

pub(super) fn read(account: &str) -> Result<Option<String>, String> {
    let target: Vec<u16> = account.encode_utf16().chain(Some(0)).collect();
    let mut raw = std::ptr::null_mut();
    unsafe {
        if CredReadW(target.as_ptr(), CRED_TYPE_GENERIC, 0, &mut raw) == 0 {
            return if GetLastError() == ERROR_NOT_FOUND {
                Ok(None)
            } else {
                Err(FAILED.into())
            };
        }
        if raw.is_null() {
            return Err(FAILED.into());
        }
        let entry = Entry(raw);
        let value = &*entry.0;
        let len = value.CredentialBlobSize as usize;
        if !(1..=MAX_BYTES).contains(&len) || value.CredentialBlob.is_null() {
            return Err(FAILED.into());
        }
        let bytes = std::slice::from_raw_parts(value.CredentialBlob, len);
        std::str::from_utf8(bytes)
            .map(|s| Some(s.to_owned()))
            .map_err(|_| FAILED.into())
    }
}
