/// Raw FFI bindings to libch932x — Linux only.
///
/// The library communicates with the CH9329 HID chip via /dev/hidraw* using
/// ioctls under the hood, so no /dev/ttyUSB* or WebSerial is needed on Linux.
#[cfg(target_os = "linux")]
pub mod ffi {
    use std::os::raw::{c_char, c_int};

    extern "C" {
        /// Open a hidraw device by path. Returns a file descriptor on success, or
        /// a negative value on failure.
        pub fn libch932x_open(pathname: *const c_char) -> c_int;

        /// Close a previously opened file descriptor. Returns 0 on success.
        pub fn libch932x_close(fd: c_int) -> c_int;

        /// Configure serial parameters for the CH9329 tunnel. Returns 0 on success.
        /// - baud: baud rate (e.g. 57600)
        /// - databits: typically 8
        /// - stopbits: typically 1
        /// - paritybit: 'N' for none
        pub fn libch932x_set(
            fd: c_int,
            baud: c_int,
            databits: c_int,
            stopbits: c_int,
            paritybit: c_char,
        ) -> c_int;

        /// Write `count` bytes from `buf` to the device. Returns bytes written or
        /// a negative value on error.
        pub fn libch932x_uart_write(fd: c_int, buf: *const u8, count: usize) -> c_int;

        /// Non-blocking read: returns bytes available (may be 0) or -1 on error.
        pub fn libch932x_uart_read(fd: c_int, buf: *mut u8, count: usize) -> c_int;
    }
}
