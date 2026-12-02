#[cfg(target_os = "macos")]
fn main() {
    mdquiet::desktop::run();
}
#[cfg(not(target_os = "macos"))]
fn main() {
    eprintln!("mdquiet desktop targets macOS. Run cargo test for the portable file core.");
}
