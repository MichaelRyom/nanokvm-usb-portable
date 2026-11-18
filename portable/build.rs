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

    embed_windows_icon(&out_dir);
}

/// Embed assets/icon.ico into Windows builds by compiling a tiny resource
/// script with windres and linking the resulting object. Invoking windres
/// directly avoids pulling in a build-dependency crate; the mingw cross
/// toolchain used by build.sh ships it as x86_64-w64-mingw32-windres.
fn embed_windows_icon(out_dir: &str) {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("windows") {
        return;
    }

    let manifest_dir = std::env::var("CARGO_MANIFEST_DIR").unwrap();
    let icon = std::path::Path::new(&manifest_dir)
        .join("assets")
        .join("icon.ico");
    println!("cargo:rerun-if-changed={}", icon.display());

    // Resource id 1 = lowest id = the icon Explorer shows for the exe.
    let rc_path = std::path::Path::new(out_dir).join("app.rc");
    let obj_path = std::path::Path::new(out_dir).join("app_icon.o");
    let rc = format!(
        "1 ICON \"{}\"\n",
        icon.display().to_string().replace('\\', "/")
    );
    std::fs::write(&rc_path, rc).unwrap();

    // Cross-compiling from a non-Windows host needs the target-prefixed
    // windres; building natively on Windows the plain name is on PATH.
    let windres = std::env::var("WINDRES").unwrap_or_else(|_| {
        let host_is_windows = std::env::var("HOST")
            .map(|h| h.contains("windows"))
            .unwrap_or(false);
        if host_is_windows {
            "windres".to_string()
        } else {
            "x86_64-w64-mingw32-windres".to_string()
        }
    });

    let status = std::process::Command::new(&windres)
        .arg(&rc_path)
        .arg("-O")
        .arg("coff")
        .arg("-o")
        .arg(&obj_path)
        .status();

    match status {
        Ok(s) if s.success() => {
            println!("cargo:rustc-link-arg-bins={}", obj_path.display());
        }
        _ => {
            // The icon is cosmetic — do not fail the release build over it.
            println!(
                "cargo:warning={} failed or was not found; building without an embedded icon",
                windres
            );
        }
    }
}
