//! Model keys are encrypted before they reach SQLite, including its WAL.
//! The per-installation key stays in a separate file in Vell's local data directory.
use ring::{
    aead::{Aad, LessSafeKey, Nonce, UnboundKey, AES_256_GCM, NONCE_LEN},
    rand::{SecureRandom, SystemRandom},
};
use std::{
    fs::{self, File},
    io::{ErrorKind, Read, Write},
    path::{Path, PathBuf},
};
use zeroize::Zeroizing;

const SAVE: &str = "本机密钥加密失败，请检查数据目录的写入权限。";
const LOAD: &str = "本机密钥无法解密，请在模型设置中重新填写。";
const VERSION: u8 = 1;

pub(crate) struct KeyCipher(PathBuf);

impl KeyCipher {
    pub fn new(db: &Path) -> Self {
        Self(db.with_extension("model-key"))
    }

    fn key(&self, create: bool) -> Result<LessSafeKey, String> {
        let mut bytes = Zeroizing::new([0; 32]);
        match fs::symlink_metadata(&self.0) {
            Err(error) if create && error.kind() == ErrorKind::NotFound => {
                // Publish only a complete file. Concurrent windows must use the same key.
                SystemRandom::new().fill(&mut *bytes).map_err(|_| SAVE)?;
                let mut file = tempfile::NamedTempFile::new_in(self.0.parent().ok_or(SAVE)?)
                    .map_err(|_| SAVE)?;
                file.write_all(&*bytes).map_err(|_| SAVE)?;
                file.as_file().sync_all().map_err(|_| SAVE)?;
                match file.persist_noclobber(&self.0) {
                    Ok(_) => (),
                    Err(e) if e.error.kind() == ErrorKind::AlreadyExists => return self.key(false),
                    Err(_) => return Err(SAVE.into()),
                }
            }
            Ok(meta) if meta.is_file() && meta.len() == bytes.len() as u64 => {
                #[cfg(unix)]
                {
                    use std::os::unix::fs::PermissionsExt;
                    if meta.permissions().mode() & 0o077 != 0 {
                        return Err("本机密钥文件仅允许当前用户访问，请检查文件权限。".into());
                    }
                }
                File::open(&self.0)
                    .and_then(|mut file| file.read_exact(&mut *bytes))
                    .map_err(|_| LOAD)?;
            }
            _ => return Err(LOAD.into()),
        }
        Ok(LessSafeKey::new(
            UnboundKey::new(&AES_256_GCM, &*bytes).map_err(|_| LOAD)?,
        ))
    }

    pub fn seal(&self, account: &str, secret: &str) -> Result<Vec<u8>, String> {
        let mut nonce = [0; NONCE_LEN];
        SystemRandom::new().fill(&mut nonce).map_err(|_| SAVE)?;
        let mut body = secret.as_bytes().to_vec();
        self.key(true)?
            .seal_in_place_append_tag(
                Nonce::assume_unique_for_key(nonce),
                Aad::from(account.as_bytes()),
                &mut body,
            )
            .map_err(|_| SAVE)?;
        Ok([&[VERSION], nonce.as_slice(), &body].concat())
    }

    pub fn open(&self, account: &str, record: &[u8]) -> Result<String, String> {
        let data = record.strip_prefix(&[VERSION]).ok_or(LOAD)?;
        let (nonce, body) = data.split_at_checked(NONCE_LEN).ok_or(LOAD)?;
        let mut buffer = Zeroizing::new(body.to_vec());
        let value = self
            .key(false)?
            .open_in_place(
                Nonce::try_assume_unique_for_key(nonce).map_err(|_| LOAD)?,
                Aad::from(account.as_bytes()),
                &mut buffer,
            )
            .map_err(|_| LOAD)?;
        String::from_utf8(value.to_vec()).map_err(|_| LOAD.into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn records_survive_restart_and_are_bound_to_the_profile_and_installation() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("vell.sqlite3");
        let cipher = KeyCipher::new(&path);
        let secret = "synthetic-key";
        let record = cipher.seal("account", secret).unwrap();
        assert_ne!(record, cipher.seal("account", secret).unwrap());
        assert!(!record.windows(secret.len()).any(|w| w == secret.as_bytes()));
        let reopened = KeyCipher::new(&path);
        assert_eq!(reopened.open("account", &record).unwrap(), secret);
        assert!(reopened.open("another", &record).is_err());
        let mut altered = record.clone();
        *altered.last_mut().unwrap() ^= 1;
        assert!(reopened.open("account", &altered).is_err());
        assert!(reopened.open("account", &record[..5]).is_err());
        let other = KeyCipher::new(&dir.path().join("copy.sqlite3"));
        assert!(other.open("account", &record).is_err());
        assert!(!other.0.exists());
        other.seal("account", secret).unwrap();
        assert!(other.open("account", &record).is_err());
    }
}
