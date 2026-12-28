use super::{decide, Outcome, Purpose, Status};
use block2::RcBlock;
use objc2::{
    msg_send,
    rc::{autoreleasepool, Retained},
    runtime::{AnyClass, AnyObject, Bool},
};
use objc2_foundation::{NSError, NSString};
use std::{sync::mpsc, time::Instant};

#[link(name = "LocalAuthentication", kind = "framework")]
extern "C" {
    #[link_name = "OBJC_CLASS_$_LAContext"]
    static CONTEXT: AnyClass;
}

const POLICY: isize = 2; // LAPolicyDeviceOwnerAuthentication (system password or biometry)
fn failure(code: isize) -> Outcome {
    match code {
        -2 | -3 | -4 | -9 => Outcome::Cancelled,
        -5 | -7 => Outcome::Status(Status::NotConfigured),
        -6 | -8 | -1004 => Outcome::Status(Status::Unavailable),
        _ => Outcome::Rejected,
    }
}
fn result(success: bool, error: Option<isize>) -> Outcome {
    match (success, error) {
        (true, None) => Outcome::Verified,
        (false, Some(code)) => failure(code),
        _ => Outcome::Rejected,
    }
}

pub(super) fn request<R: tauri::Runtime>(
    _: &tauri::Window<R>,
    purpose: Option<Purpose>,
    deadline: Instant,
    foreground: impl FnOnce() -> bool,
) -> Outcome {
    // SAFETY: LocalAuthentication selectors match LAContext.h. The worker
    // retains one fresh context through its reply, invalidating on all exits.
    // The framework may call the block on any queue, so it captures only
    // a thread-safe channel, never a window, password or Objective-C object.
    autoreleasepool(|_| unsafe {
        let context: Retained<AnyObject> = msg_send![&CONTEXT, new];
        let check: Result<(), Retained<NSError>> =
            msg_send![&context,canEvaluatePolicy:POLICY,error:_];
        let status = match check {
            Ok(()) => Status::Available,
            Err(error) => failure(error.code()).status(),
        };
        let outcome = decide(status, purpose, deadline, foreground, |purpose, end| {
            let reason = NSString::from_str(purpose.reason());
            let (tx, rx) = mpsc::channel();
            let reply = RcBlock::new(move |success: Bool, error: *mut NSError| {
                // Borrowed error is valid only for this callback.
                let code = error.as_ref().map(|e| e.code());
                let _ = tx.send(result(success.as_bool(), code));
            });
            let _: () = msg_send![&context,setTouchIDAuthenticationAllowableReuseDuration:0_f64];
            let _: () =
                msg_send![&context,evaluatePolicy:POLICY,localizedReason:&*reason,reply:&*reply];
            match rx.recv_timeout(end.saturating_duration_since(Instant::now())) {
                Ok(result) => result,
                Err(mpsc::RecvTimeoutError::Timeout) => Outcome::Timeout,
                Err(_) => Outcome::Rejected,
            }
        });
        let _: () = msg_send![&context, invalidate];
        outcome
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_an_explicit_success_with_no_error_verifies() {
        assert_eq!(result(true, None), Outcome::Verified);
        assert_eq!(result(false, None), Outcome::Rejected);
        assert_eq!(result(true, Some(-2)), Outcome::Rejected);
        assert_eq!(result(false, Some(-2)), Outcome::Cancelled);
        assert_eq!(
            result(false, Some(-5)),
            Outcome::Status(Status::NotConfigured)
        );
        assert_eq!(result(false, Some(-1)), Outcome::Rejected);
        assert_eq!(result(false, Some(999)), Outcome::Rejected);
    }
}
