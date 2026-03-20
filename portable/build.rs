use std::fs;
use std::path::Path;

fn main() {
    // Tell Cargo to recompile whenever any file in the embedded frontend dist changes.
    // Walking individual files is required because directory-level checks only look at
    // the directory mtime, not its contents.
    let dist = Path::new("../browser/dist");
    if dist.exists() {
        visit_dir(dist);
    }
}

fn visit_dir(dir: &Path) {
    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                visit_dir(&path);
            } else {
                println!("cargo:rerun-if-changed={}", path.display());
            }
        }
    }
}
