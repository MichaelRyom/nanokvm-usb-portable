use axum::{
    body::Body,
    http::{header, Request, Response, StatusCode},
    routing::get,
    Router,
};
use rust_embed::Embed;
use std::io::IsTerminal;
use std::net::SocketAddr;
use std::process::{Child, Command};


#[derive(Embed)]
#[folder = "../browser/dist/"]
struct Assets;

async fn serve_asset(req: Request<Body>) -> Response<Body> {
    let path = req.uri().path().trim_start_matches('/');

    // Default to index.html for root or empty path
    let path = if path.is_empty() { "index.html" } else { path };

    match Assets::get(path) {
        Some(content) => {
            let mime = mime_guess::from_path(path).first_or_octet_stream();
            Response::builder()
                .status(StatusCode::OK)
                .header(header::CONTENT_TYPE, mime.as_ref())
                .body(Body::from(content.data.into_owned()))
                .unwrap()
        }
        None => {
            // SPA fallback: serve index.html for unknown routes
            match Assets::get("index.html") {
                Some(content) => Response::builder()
                    .status(StatusCode::OK)
                    .header(header::CONTENT_TYPE, "text/html")
                    .body(Body::from(content.data.into_owned()))
                    .unwrap(),
                None => Response::builder()
                    .status(StatusCode::NOT_FOUND)
                    .body(Body::from("Not Found"))
                    .unwrap(),
            }
        }
    }
}

/// Is whatever holds `addr` another instance of us? Probes /api/health, which
/// only this binary serves, so an unrelated dev server squatting on 8080 is not
/// mistaken for a second instance — and we never point a browser at it.
async fn health_check(addr: SocketAddr) -> bool {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    let probe = async {
        let mut stream = tokio::net::TcpStream::connect(addr).await.ok()?;
        let request = format!(
            "GET /api/health HTTP/1.0\r\nHost: {}\r\nConnection: close\r\n\r\n",
            addr
        );
        stream.write_all(request.as_bytes()).await.ok()?;
        let mut response = String::new();
        stream.read_to_string(&mut response).await.ok()?;
        let (head, body) = response.split_once("\r\n\r\n")?;
        Some(head.split_whitespace().nth(1) == Some("200") && body.trim() == "ok")
    };

    // A socket that accepts but never answers must not hang the launch.
    matches!(
        tokio::time::timeout(std::time::Duration::from_secs(2), probe).await,
        Ok(Some(true))
    )
}

/// Try to launch a Chromium-based browser for WebSerial support.
/// Returns the child process handle so it can be killed on shutdown.
fn open_chromium(url: &str, app_mode: bool) -> Option<Child> {
    let browsers = find_chromium_browsers();

    for browser in &browsers {
        let mut cmd = Command::new(browser);
        if app_mode {
            cmd.arg(format!("--app={}", url));
        } else {
            cmd.arg(url);
        }
        cmd.arg("--new-window");

        if let Ok(child) = cmd.spawn() {
            return Some(child);
        }
    }

    None
}

/// Find Chromium-based browsers on the current platform.
/// On Windows, resolves full paths via environment variables since browsers
/// are not typically in PATH.
#[cfg(target_os = "windows")]
fn find_chromium_browsers() -> Vec<String> {
    use std::path::PathBuf;

    let mut candidates = Vec::new();

    // (env_var, relative_path) pairs for common browser install locations.
    // Ordered by preference: Chrome first, Chromium next, Edge last — Edge's
    // WebSerial/video performance lags Chrome's on Windows.
    let search_paths: &[(&str, &str)] = &[
        // Chrome (per-system installs)
        ("PROGRAMFILES", r"Google\Chrome\Application\chrome.exe"),
        ("PROGRAMFILES(X86)", r"Google\Chrome\Application\chrome.exe"),
        // Chrome (per-user install)
        ("LOCALAPPDATA", r"Google\Chrome\Application\chrome.exe"),
        // Chromium (per-user install)
        ("LOCALAPPDATA", r"Chromium\Application\chrome.exe"),
        // Edge (per-system installs)
        ("PROGRAMFILES(X86)", r"Microsoft\Edge\Application\msedge.exe"),
        ("PROGRAMFILES", r"Microsoft\Edge\Application\msedge.exe"),
        // Edge (per-user install)
        ("LOCALAPPDATA", r"Microsoft\Edge\Application\msedge.exe"),
    ];

    for (env_var, rel_path) in search_paths {
        if let Ok(base) = std::env::var(env_var) {
            let full_path = PathBuf::from(&base).join(rel_path);
            if full_path.exists() {
                candidates.push(full_path.to_string_lossy().into_owned());
            }
        }
    }

    // Also try bare names in case the user has added them to PATH (same
    // preference order: Chrome, Chromium, then Edge).
    for name in &["chrome", "chromium", "msedge"] {
        candidates.push(name.to_string());
    }

    candidates
}

#[cfg(target_os = "linux")]
fn find_chromium_browsers() -> Vec<String> {
    [
        "google-chrome",
        "google-chrome-stable",
        "chromium",
        "chromium-browser",
        "microsoft-edge",
    ]
    .iter()
    .map(|s| s.to_string())
    .collect()
}

#[cfg(target_os = "macos")]
fn find_chromium_browsers() -> Vec<String> {
    [
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Chromium.app/Contents/MacOS/Chromium",
        "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    ]
    .iter()
    .map(|s| s.to_string())
    .collect()
}

/// Linux-only: check for common serial port issues and exit with guidance if found.
#[cfg(target_os = "linux")]
fn check_linux_serial_setup() {
    let mut issues: Vec<(String, String)> = Vec::new();

    // Which group owns serial devices differs per distro: Debian/Ubuntu use
    // 'dialout', Arch/Fedora/openSUSE use 'uucp'. Accept whichever the system
    // actually defines, and only complain if the user is in none of them.
    let etc_group = std::fs::read_to_string("/etc/group").unwrap_or_default();
    let serial_groups: Vec<&str> = ["dialout", "uucp"]
        .iter()
        .copied()
        .filter(|g| {
            etc_group
                .lines()
                .any(|line| line.starts_with(&format!("{}:", g)))
        })
        .collect();

    // Runtime groups first, then /etc/group fallback in case the session
    // predates a usermod.
    let runtime_groups = Command::new("id")
        .arg("-nG")
        .output()
        .map(|o| String::from_utf8_lossy(&o.stdout).into_owned())
        .unwrap_or_default();
    let in_serial_runtime = serial_groups
        .iter()
        .any(|g| runtime_groups.split_whitespace().any(|r| r == *g));

    let username = std::env::var("USER").unwrap_or_default();
    let in_serial_configured = !in_serial_runtime
        && serial_groups.iter().any(|g| {
            etc_group.lines().any(|line| {
                line.starts_with(&format!("{}:", g))
                    && line.split(':').nth(3).map_or(false, |members| {
                        members.split(',').any(|m| m == username)
                    })
            })
        });

    if !in_serial_runtime && !in_serial_configured {
        // Prefer 'uucp' when that is the only group this system defines.
        let group = serial_groups.first().copied().unwrap_or("dialout");
        let group = if serial_groups.len() == 1 { serial_groups[0] } else { group };
        issues.push((
            format!(
                "Your user is not in the '{}' group (required for serial port access).",
                group
            ),
            format!(
                "  Fix: sudo usermod -a -G {} $USER\n  Then log out and back in.",
                group
            ),
        ));
    } else if !in_serial_runtime && in_serial_configured {
        eprintln!("Note: You are in the serial group but your session may not reflect it yet.");
        eprintln!("      If serial port access fails, try logging out and back in.\n");
    }

    // Check if brltty is active and will grab the CH340 serial chip
    let brltty_active = Command::new("systemctl")
        .args(["is-active", "--quiet", "brltty-udev.service"])
        .status()
        .map(|s| s.success())
        .unwrap_or(false);

    if brltty_active {
        issues.push((
            "brltty is running and will grab the NanoKVM's CH340 serial chip.".to_string(),
            r#"  Fix (option A - disable brltty, recommended):
    sudo systemctl stop brltty-udev.service
    sudo systemctl mask brltty-udev.service
    sudo systemctl mask brltty.path

  Fix (option B - remove brltty entirely):
    Remove the brltty package with your distro's package manager.

  Then unplug and replug the NanoKVM."#
                .to_string(),
        ));
    }

    if !issues.is_empty() {
        eprintln!("\n========================================");
        eprintln!("  NanoKVM-USB: Linux setup issues found");
        eprintln!("========================================\n");
        for (problem, fix) in &issues {
            eprintln!("Problem: {}", problem);
            eprintln!("{}", fix);
            eprintln!();
        }
        eprintln!("Fix the above and re-run. Exiting.");

        // Launched from a desktop menu there is no terminal to read stderr
        // from, so the app would just appear to never start. Mirror the first
        // issue into a desktop notification.
        if !std::io::stderr().is_terminal() {
            let (problem, fix) = &issues[0];
            let _ = Command::new("notify-send")
                .args([
                    "--urgency=critical",
                    "--app-name=NanoKVM-USB",
                    "NanoKVM-USB cannot start",
                    &format!("{}\n{}", problem, fix.trim_start()),
                ])
                .status();
        }

        std::process::exit(1);
    }
}

/// Version string, baked in at compile time from Cargo.toml.
const VERSION: &str = env!("CARGO_PKG_VERSION");

fn print_help() {
    println!("NanoKVM-USB-Portable v{}", VERSION);
    println!();
    println!("Usage: nanokvm-usb-portable [OPTIONS]");
    println!();
    println!("Options:");
    println!("  --no-browser   Start server only, don't launch a browser");
    println!("  --browser      Open as a normal browser tab (enables extensions)");
    println!("                 Default is app mode (clean window, no extensions)");
    println!("  --debug        Enable verbose debug logging in the browser console");
    println!("  --version      Print the version and exit");
    println!("  --help         Show this help message");
}

#[tokio::main]
async fn main() {
    let args: Vec<String> = std::env::args().collect();

    if args.iter().any(|a| a == "--help" || a == "-h") {
        print_help();
        return;
    }

    if args.iter().any(|a| a == "--version" || a == "-V") {
        println!("nanokvm-usb-portable v{}", VERSION);
        return;
    }

    let no_browser = args.iter().any(|a| a == "--no-browser");
    let tab_mode = args.iter().any(|a| a == "--browser");
    let debug_mode = args.iter().any(|a| a == "--debug");

    #[cfg(target_os = "linux")]
    check_linux_serial_setup();

    let app = Router::new()
        .route("/api/health", get(|| async { "ok" }))
        .fallback(get(serve_asset));

    let addr = SocketAddr::from(([127, 0, 0, 1], 8080));
    let url = if debug_mode {
        "http://localhost:8080?debug=true"
    } else {
        "http://localhost:8080"
    };

    // Bind before announcing anything or launching a browser. A second launch
    // (clicking the desktop icon while an instance is already up) used to print
    // a bogus "running at" line, open a browser window against the *other*
    // instance, and only then panic on the bind — which aborted the process and
    // left a core dump plus an orphaned browser behind.
    let listener = match tokio::net::TcpListener::bind(addr).await {
        Ok(listener) => listener,
        Err(e) if e.kind() == std::io::ErrorKind::AddrInUse => {
            if !health_check(addr).await {
                eprintln!("Error: {} is in use by another program.", addr);
                eprintln!("       Stop it and try again.");
                std::process::exit(1);
            }
            // Already running. Clicking the icon again means "show me the UI",
            // not "start a second server": open a window against the live
            // instance and leave that instance running.
            println!(
                "NanoKVM-USB-Portable v{} is already running at {}",
                VERSION, url
            );
            if !no_browser && open_chromium(url, !tab_mode).is_none() {
                eprintln!("Warning: Could not find Chrome/Edge/Chromium.");
                eprintln!("Please open {} in Chrome or Edge manually.", url);
            }
            return;
        }
        Err(e) => {
            eprintln!("Error: could not listen on {}: {}", addr, e);
            std::process::exit(1);
        }
    };

    println!("NanoKVM-USB-Portable v{} running at {}", VERSION, url);
    println!("Press Ctrl+C to stop");

    let mut browser_child: Option<Child> = None;

    if no_browser {
        println!("Browser launch skipped (--no-browser)");
    } else {
        let app_mode = !tab_mode;
        match open_chromium(url, app_mode) {
            Some(child) => {
                browser_child = Some(child);
            }
            None => {
                eprintln!("Warning: Could not find Chrome/Edge/Chromium.");
                eprintln!("WebSerial requires a Chromium-based browser.");
                eprintln!("Please open {} in Chrome or Edge manually.", url);
            }
        }
    }

    // Run server until Ctrl+C, then kill the browser process to release
    // the V4L2 device cleanly for the next run.
    let server = axum::serve(listener, app);
    let shutdown = tokio::signal::ctrl_c();

    tokio::select! {
        result = server => {
            if let Err(e) = result {
                eprintln!("Server error: {}", e);
            }
        }
        _ = shutdown => {
            eprintln!("\nShutting down...");
        }
    }

    // Shut the browser down so it releases V4L2/USB and serial.
    // Prefer SIGTERM with a short timeout so Chromium can close its X11
    // and GPU connections cleanly — SIGKILL leaks both, eventually
    // exhausting the X server's per-session client limit.
    if let Some(mut child) = browser_child {
        graceful_shutdown(&mut child);
    }
}

/// Ask `child` to exit gracefully (SIGTERM on Unix, kill on Windows since
/// Windows has no equivalent), wait up to ~3 seconds, then force-kill if
/// it is still alive.
fn graceful_shutdown(child: &mut Child) {
    #[cfg(unix)]
    unsafe {
        // SIGTERM = 15 — Chromium installs a handler and shuts down its
        // renderer/GPU/X11 subsystems properly.
        libc::kill(child.id() as i32, libc::SIGTERM);
    }
    #[cfg(not(unix))]
    {
        let _ = child.kill();
    }

    // Poll for graceful exit up to 3 s.
    for _ in 0..30 {
        match child.try_wait() {
            Ok(Some(_)) => return,
            Ok(None) => std::thread::sleep(std::time::Duration::from_millis(100)),
            Err(_) => return,
        }
    }

    // Still alive — fall back to a hard kill.
    let _ = child.kill();
    let _ = child.wait();
}
