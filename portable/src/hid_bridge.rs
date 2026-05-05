/// hidraw-based WebSocket bridge for the CH9329 HID chip — Linux only.
///
/// Scan /sys/class/hidraw/ to locate the CH9329 device (identified by its
/// HID report descriptor size of 37 bytes), open it via libch932x, then
/// proxy bytes between a WebSocket client and the chip.
#[cfg(target_os = "linux")]
pub mod linux {
    use std::ffi::CString;
    use std::os::raw::c_int;
    use std::sync::Arc;

    use axum::extract::ws::{Message, WebSocket};
    use tokio::sync::Mutex;
    use tokio::time::{sleep, Duration};

    use crate::hid_ffi::ffi;

    // ioctl constants for HIDIOCGRDESCSIZE (get HID report descriptor size).
    // Value: _IOR('H', 0x01, int) = 0x80044801
    const HIDIOCGRDESCSIZE: libc::c_ulong = 0x80044801;

    /// WCH vendor ID — shared by CH9329 across all configurations.
    const WCH_VID: u32 = 0x1A86;

    /// Read the HID report descriptor size for a given hidraw device name.
    /// Returns None if the device cannot be opened or the ioctl fails.
    fn hidraw_desc_size(name: &str) -> Option<c_int> {
        let dev_path = format!("/dev/{}", name);
        let path_c = CString::new(dev_path.as_bytes()).ok()?;
        // SAFETY: standard POSIX open; result is checked immediately.
        let raw_fd = unsafe { libc::open(path_c.as_ptr(), libc::O_RDONLY | libc::O_NONBLOCK) };
        if raw_fd < 0 {
            return None;
        }
        let mut desc_size: c_int = 0;
        // SAFETY: HIDIOCGRDESCSIZE writes exactly one `int` into desc_size.
        let ret = unsafe { libc::ioctl(raw_fd, HIDIOCGRDESCSIZE, &mut desc_size) };
        // SAFETY: closing a valid fd.
        unsafe { libc::close(raw_fd) };
        if ret == 0 { Some(desc_size) } else { None }
    }

    /// Read the USB VID and PID for a hidraw device from its sysfs uevent file.
    ///
    /// The uevent line looks like:  HID_ID=0003:00001A86:0000FE00
    ///   field[0] = bus type (0003 = USB)
    ///   field[1] = VID as 8-digit hex
    ///   field[2] = PID as 8-digit hex
    fn hidraw_usb_ids(name: &str) -> Option<(u32, u32)> {
        let path = format!("/sys/class/hidraw/{}/device/uevent", name);
        let content = std::fs::read_to_string(&path).ok()?;
        for line in content.lines() {
            if let Some(rest) = line.strip_prefix("HID_ID=") {
                let parts: Vec<&str> = rest.splitn(3, ':').collect();
                if parts.len() == 3 {
                    let vid = u32::from_str_radix(parts[1], 16).ok()?;
                    let pid = u32::from_str_radix(parts[2], 16).ok()?;
                    return Some((vid, pid));
                }
            }
        }
        None
    }

    /// Probe every /dev/hidrawN to find the CH9329 HID chip.
    ///
    /// Detection strategy (in priority order):
    ///   1. HID report descriptor size == 37  — the NanoKVM-configured CH9329 signature.
    ///   2. USB VID == 0x1A86 (WCH) with any descriptor size  — catches factory-reset
    ///      CH9329 devices whose descriptor size was changed by SET_DEFAULT_CFG (0x0C).
    pub fn find_ch9329_device() -> Option<String> {
        let sys_dir = std::path::Path::new("/sys/class/hidraw");
        let entries = match std::fs::read_dir(sys_dir) {
            Ok(e) => e,
            Err(_) => return None,
        };

        let mut names: Vec<String> = entries
            .filter_map(|e| e.ok())
            .filter_map(|e| e.file_name().into_string().ok())
            .filter(|n| n.starts_with("hidraw"))
            .collect();

        // Sort numerically (hidraw0, hidraw1, …) for deterministic selection.
        names.sort_by(|a, b| {
            let na: u32 = a.trim_start_matches("hidraw").parse().unwrap_or(u32::MAX);
            let nb: u32 = b.trim_start_matches("hidraw").parse().unwrap_or(u32::MAX);
            na.cmp(&nb)
        });

        // Pass 1: exact descriptor-size match (NanoKVM default configuration).
        for name in &names {
            if hidraw_desc_size(name) == Some(37) {
                return Some(format!("/dev/{}", name));
            }
        }

        // Pass 2: WCH VID match (factory-reset or non-standard CH9329 configuration).
        // SET_DEFAULT_CFG (0x0C) resets the chip's VID/PID and descriptor to factory
        // defaults, which changes the descriptor size away from 37.
        for name in &names {
            if let Some((vid, _pid)) = hidraw_usb_ids(name) {
                if vid == WCH_VID {
                    let dev_path = format!("/dev/{}", name);
                    eprintln!("[hid-bridge] Found WCH device (factory-reset CH9329?) at {}", dev_path);
                    return Some(dev_path);
                }
            }
        }

        None
    }

    /// Thin RAII wrapper around a libch932x file descriptor.
    pub struct HidBridge {
        fd: c_int,
    }

    impl HidBridge {
        /// Open the device at `path` and configure it for CH9329 communication
        /// (57600 baud, 8N1).
        pub fn open(path: &str) -> Result<Self, String> {
            let path_c = CString::new(path)
                .map_err(|e| format!("invalid path: {}", e))?;

            // SAFETY: libch932x_open is a C library call; we check the return value.
            let fd = unsafe { ffi::libch932x_open(path_c.as_ptr()) };
            if fd < 0 {
                return Err(format!("libch932x_open({}) failed: {}", path, fd));
            }

            // Configure 57600 8N1.
            // SAFETY: fd is valid; arguments are well-formed integer/char values.
            let ret = unsafe {
                ffi::libch932x_set(fd, 57600, 8, 1, b'N' as i8)
            };
            if ret != 0 {
                unsafe { ffi::libch932x_close(fd) };
                return Err(format!("libch932x_set failed: {}", ret));
            }

            Ok(HidBridge { fd })
        }

        /// Write bytes to the CH9329 via the HID tunnel.
        pub fn write(&self, data: &[u8]) -> Result<(), String> {
            if data.is_empty() {
                return Ok(());
            }
            // SAFETY: `data` is a valid slice; libch932x_uart_write reads `count` bytes.
            let ret = unsafe {
                ffi::libch932x_uart_write(self.fd, data.as_ptr(), data.len())
            };
            if ret < 0 {
                return Err(format!("libch932x_uart_write failed: {}", ret));
            }
            Ok(())
        }

        /// Non-blocking drain: read all currently available bytes from the chip.
        /// Returns an empty Vec if nothing is ready.
        pub fn read_available(&self) -> Vec<u8> {
            let mut result = Vec::new();
            let mut buf = [0u8; 256];
            loop {
                // SAFETY: buf is valid; libch932x_uart_read writes at most 256 bytes.
                let n = unsafe {
                    ffi::libch932x_uart_read(self.fd, buf.as_mut_ptr(), buf.len())
                };
                if n <= 0 {
                    break;
                }
                result.extend_from_slice(&buf[..n as usize]);
            }
            result
        }
    }

    impl Drop for HidBridge {
        fn drop(&mut self) {
            // SAFETY: fd was opened by libch932x_open and is still valid here.
            unsafe { ffi::libch932x_close(self.fd) };
        }
    }

    // SAFETY: libch932x uses a simple fd-based API that is safe to call from
    // any thread as long as callers hold the Mutex<HidBridge> lock.
    unsafe impl Send for HidBridge {}
    unsafe impl Sync for HidBridge {}

    /// axum WebSocket handler: find the CH9329, open it, and proxy bytes in
    /// both directions until the client disconnects.
    pub async fn ws_hid_handler(ws: axum::extract::ws::WebSocketUpgrade) -> axum::response::Response {
        ws.on_upgrade(handle_socket)
    }

    async fn handle_socket(mut socket: WebSocket) {
        // Locate and open the CH9329 device.
        let dev_path = match find_ch9329_device() {
            Some(p) => p,
            None => {
                eprintln!("[hid-bridge] CH9329 device not found");
                let _ = socket
                    .send(Message::Text(
                        "ERROR: CH9329 hidraw device not found".to_string().into(),
                    ))
                    .await;
                return;
            }
        };

        let bridge = match HidBridge::open(&dev_path) {
            Ok(b) => b,
            Err(e) => {
                eprintln!("[hid-bridge] Failed to open {}: {}", dev_path, e);
                let _ = socket
                    .send(Message::Text(format!("ERROR: {}", e).into()))
                    .await;
                return;
            }
        };

        eprintln!("[hid-bridge] Connected to {}", dev_path);

        // Send a handshake so the browser knows the device is ready before
        // it starts sending commands.  The client waits for this message.
        let ready_msg = format!("{{\"status\":\"ready\",\"device\":\"{}\"}}", dev_path);
        if socket.send(Message::Text(ready_msg.into())).await.is_err() {
            return;
        }

        let bridge = Arc::new(Mutex::new(bridge));

        // Spawn a background task that polls libch932x_uart_read every 5 ms and
        // forwards any received bytes to the WebSocket as a Binary message.
        //
        // We use a channel to push received chunks to the main task rather than
        // trying to share the `socket` sender across tasks (axum's WebSocket is
        // not Clone).
        let (tx, mut rx) = tokio::sync::mpsc::channel::<Vec<u8>>(64);
        let bridge_rx = Arc::clone(&bridge);

        let read_task = tokio::spawn(async move {
            loop {
                let bytes = {
                    let guard = bridge_rx.lock().await;
                    guard.read_available()
                };
                if !bytes.is_empty() {
                    if tx.send(bytes).await.is_err() {
                        break; // receiver dropped — socket closed
                    }
                }
                sleep(Duration::from_millis(5)).await;
            }
        });

        // Main loop: forward WebSocket → chip and chip → WebSocket.
        loop {
            tokio::select! {
                // Bytes received from the chip — forward to WebSocket.
                maybe_bytes = rx.recv() => {
                    match maybe_bytes {
                        Some(bytes) => {
                            if socket.send(Message::Binary(bytes.into())).await.is_err() {
                                break;
                            }
                        }
                        None => break, // read_task exited
                    }
                }

                // Message from the browser — forward to the chip.
                maybe_msg = socket.recv() => {
                    match maybe_msg {
                        Some(Ok(Message::Binary(data))) => {
                            let guard = bridge.lock().await;
                            if let Err(e) = guard.write(&data) {
                                eprintln!("[hid-bridge] write error: {}", e);
                            }
                        }
                        Some(Ok(Message::Close(_))) | None => break,
                        Some(Ok(_)) => {} // ignore text / ping / pong frames
                        Some(Err(e)) => {
                            eprintln!("[hid-bridge] socket recv error: {}", e);
                            break;
                        }
                    }
                }
            }
        }

        read_task.abort();
        eprintln!("[hid-bridge] Disconnected from {}", dev_path);
        // HidBridge is dropped here, calling libch932x_close.
    }
}
