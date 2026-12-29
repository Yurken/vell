//! Generic credentials scoped to the current Windows user on this machine.
use super::{SystemVault, Vault, FAILED, MAX_BYTES, MISSING};
use windows_sys::Win32::{
    Foundation::{GetLastError, ERROR_NOT_FOUND},
    Security::Credentials::{
        CredDeleteW, CredFree, CredReadW, CredWriteW, CREDENTIALW, CRED_PERSIST_LOCAL_MACHINE,
        CRED_TYPE_GENERIC,
    },
};

fn wide(value: &str) -> Vec<u16> {
    value.encode_utf16().chain(Some(0)).collect()
}
fn failure() -> String {
    if unsafe { GetLastError() } == ERROR_NOT_FOUND {
        MISSING.into()
    } else {
        FAILED.into()
    }
}

struct Entry(*mut CREDENTIALW);
impl Drop for Entry {
    fn drop(&mut self) {
        unsafe {
            CredFree(self.0.cast());
        }
    }
}

impl Vault for SystemVault {
    fn read(&self, account: &str) -> Result<String, String> {
        let target = wide(account);
        let mut raw = std::ptr::null_mut();
        unsafe {
            if CredReadW(target.as_ptr(), CRED_TYPE_GENERIC, 0, &mut raw) == 0 {
                return Err(failure());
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
                .map(str::to_owned)
                .map_err(|_| FAILED.into())
        }
    }
    fn store(&self, account: &str, secret: &str) -> Result<(), String> {
        let mut target = wide(account);
        let mut user = wide("Vell");
        let entry = CREDENTIALW {
            Type: CRED_TYPE_GENERIC,
            TargetName: target.as_mut_ptr(),
            UserName: user.as_mut_ptr(),
            CredentialBlobSize: secret.len() as u32,
            CredentialBlob: secret.as_ptr().cast_mut(),
            Persist: CRED_PERSIST_LOCAL_MACHINE,
            ..Default::default()
        };
        if unsafe { CredWriteW(&entry, 0) } == 0 {
            Err(failure())
        } else {
            Ok(())
        }
    }
    fn delete(&self, account: &str) -> Result<(), String> {
        let target = wide(account);
        if unsafe { CredDeleteW(target.as_ptr(), CRED_TYPE_GENERIC, 0) } == 0 {
            Err(failure())
        } else {
            Ok(())
        }
    }
}
