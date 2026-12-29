fn main() {
    tauri_build::build();
    if std::env::var("TARGET").is_ok_and(|target| target.ends_with("windows-msvc")) {
        // Tauri's resource compiler emits resource.lib in OUT_DIR. Its link
        // directive covers binaries only, so expose it to the lib test target.
        println!(
            "cargo:rustc-link-search=native={}",
            std::env::var("OUT_DIR").unwrap()
        );
    }
}
