use super::{decide, Outcome, Purpose, Status, PREFLIGHT};
use std::{sync::mpsc, time::Instant};
use windows::{
    core::{RuntimeName, RuntimeType, HSTRING},
    Security::Credentials::UI::{
        UserConsentVerificationResult as Verification, UserConsentVerifier,
        UserConsentVerifierAvailability as Availability,
    },
    Win32::System::WinRT::{
        IUserConsentVerifierInterop, RoGetActivationFactory, RoInitialize, RoUninitialize,
        RO_INIT_MULTITHREADED,
    },
};
use windows_future::{AsyncOperationCompletedHandler, AsyncStatus, IAsyncOperation};

struct Apartment;
impl Drop for Apartment {
    fn drop(&mut self) {
        // SAFETY: created only on successful initialization, after all
        // operation handles are released, on the same worker thread.
        unsafe {
            RoUninitialize();
        }
    }
}
fn wait<T: RuntimeType + 'static>(
    operation: IAsyncOperation<T>,
    deadline: Instant,
) -> Result<T, Outcome> {
    let (tx, rx) = mpsc::channel();
    let completed = AsyncOperationCompletedHandler::new(move |_, status| {
        let _ = tx.send(status);
        Ok(())
    });
    if operation.SetCompleted(&completed).is_err() {
        let _ = operation.Cancel();
        return Err(Outcome::Rejected);
    }
    match rx.recv_timeout(deadline.saturating_duration_since(Instant::now())) {
        Ok(AsyncStatus::Completed) => operation.GetResults().map_err(|_| Outcome::Rejected),
        Ok(AsyncStatus::Canceled) => Err(Outcome::Cancelled),
        Err(mpsc::RecvTimeoutError::Timeout) => {
            let _ = operation.Cancel();
            Err(Outcome::Timeout)
        }
        _ => Err(Outcome::Rejected),
    }
}

fn availability(status: Availability) -> Status {
    match status {
        Availability::Available => Status::Available,
        Availability::NotConfiguredForUser => Status::NotConfigured,
        Availability::DisabledByPolicy => Status::Disabled,
        Availability::DeviceBusy => Status::Busy,
        _ => Status::Unavailable,
    }
}
fn verification(result: Verification) -> Outcome {
    match result {
        Verification::Verified => Outcome::Verified,
        Verification::Canceled => Outcome::Cancelled,
        Verification::NotConfiguredForUser => Outcome::Status(Status::NotConfigured),
        Verification::DisabledByPolicy => Outcome::Status(Status::Disabled),
        Verification::DeviceBusy => Outcome::Status(Status::Busy),
        Verification::DeviceNotPresent => Outcome::Status(Status::Unavailable),
        _ => Outcome::Rejected,
    }
}

pub(super) fn request<R: tauri::Runtime>(
    window: &tauri::Window<R>,
    purpose: Option<Purpose>,
    deadline: Instant,
    foreground: impl FnOnce() -> bool,
) -> Outcome {
    // SAFETY: the caller supplies a dedicated, fresh OS thread per interaction.
    if unsafe { RoInitialize(RO_INIT_MULTITHREADED) }.is_err() {
        return Outcome::Status(Status::Unavailable);
    }
    let _apartment = Apartment;
    // The unparented UWP method is deliberately not a fallback on older Windows.
    let class = HSTRING::from(UserConsentVerifier::NAME);
    // SAFETY: WinRT is initialized on this thread. Use only the OS-registered
    // factory for this exact class. Do not search for a local DLL on failure.
    let Ok(interop) = (unsafe { RoGetActivationFactory::<IUserConsentVerifierInterop>(&class) })
    else {
        return Outcome::Status(Status::Unsupported);
    };
    let Ok(check) = UserConsentVerifier::CheckAvailabilityAsync() else {
        return Outcome::Status(Status::Unavailable);
    };
    let status = match wait(check, deadline.min(Instant::now() + PREFLIGHT)) {
        Ok(status) => availability(status),
        Err(_) => Status::Unavailable,
    };
    decide(status, purpose, deadline, foreground, |purpose, end| {
        let Ok(owner) = window.hwnd() else {
            return Outcome::Inactive;
        };
        if owner.is_invalid() || Instant::now() >= end {
            return Outcome::Inactive;
        }
        let reason = HSTRING::from(purpose.reason());
        // SAFETY: HWND comes from the currently focused Tauri main window,
        // never from renderer arguments. IID and output use the OS result type.
        let operation: windows::core::Result<IAsyncOperation<Verification>> =
            unsafe { interop.RequestVerificationForWindowAsync(owner, &reason) };
        match operation {
            Ok(op) => wait(op, end)
                .map(verification)
                .unwrap_or_else(|failure| failure),
            Err(_) => Outcome::Status(Status::Unavailable),
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_verified_counts_as_user_presence() {
        assert_eq!(availability(Availability::Available), Status::Available);
        assert_eq!(
            availability(Availability::DisabledByPolicy),
            Status::Disabled
        );
        assert_eq!(availability(Availability(99)), Status::Unavailable);
        assert_eq!(verification(Verification::Verified), Outcome::Verified);
        assert_eq!(verification(Verification::Canceled), Outcome::Cancelled);
        assert_eq!(
            verification(Verification::RetriesExhausted),
            Outcome::Rejected
        );
        assert_eq!(verification(Verification(99)), Outcome::Rejected);
    }
}
