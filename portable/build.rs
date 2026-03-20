fn main() {
    // Always recompile — the embedded frontend assets may have changed.
    // rust-embed's proc macro reads files at compile time, so we must
    // ensure Cargo reruns the build whenever dist/ contents change.
    println!("cargo:rerun-if-changed=../browser/dist/");

    // Also force rebuild by writing a timestamp that changes every build
    let out_dir = std::env::var("OUT_DIR").unwrap();
    let path = std::path::Path::new(&out_dir).join("build_timestamp.txt");
    std::fs::write(path, format!("{}", std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_secs()))
        .unwrap();
}
