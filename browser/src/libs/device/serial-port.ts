import { isDisconnectError, raceWithTimeout } from './utils';

export type WebSerialPort = {
  open: (options: { baudRate: number }) => Promise<void>;
  close: () => Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
};

type Options = {
  port: WebSerialPort;
  baudRate?: number;
  onDisconnect?: () => void;
};

export class SerialPort {
  readonly SERIAL_BAUD_RATE = 57600;
  readonly READ_TIMEOUT = 500;
  readonly CLEANUP_TIMEOUT = 1000;

  private instance: WebSerialPort | null = null;
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private writer: WritableStreamDefaultWriter<Uint8Array> | null = null;
  private onDisconnect?: () => void;
  // A continuous background pump owns the only reader.read() call. Bytes land
  // in rxBuffer; read() drains them. This avoids leaving "ghost" pending reads
  // after a timeout (which would silently swallow the next response).
  private rxBuffer: number[] = [];
  private rxLoopAbort = false;

  private disconnectHandler = (event: Event) => {
    if (event.target === this.instance) {
      this.handleDisconnect();
    }
  };

  async init(options: Options): Promise<void> {
    if (this.instance) {
      await this.close();
    }

    try {
      this.instance = options.port;
      const baudRate = options.baudRate || this.SERIAL_BAUD_RATE;
      await this.instance.open({ baudRate });
    } catch (err) {
      this.instance = null;
      console.error('Error opening serial port:', err);
      throw err;
    }

    if (!this.instance.readable || !this.instance.writable) {
      this.instance = null;
      throw new Error('Serial port streams not available');
    }

    this.reader = this.instance.readable.getReader();
    this.writer = this.instance.writable.getWriter();
    this.rxBuffer = [];
    this.rxLoopAbort = false;
    this.startRxLoop();

    if (options.onDisconnect) {
      this.onDisconnect = options.onDisconnect;
    }

    navigator.serial.addEventListener('disconnect', this.disconnectHandler);
  }

  private startRxLoop(): void {
    const reader = this.reader;
    if (!reader) return;
    void (async () => {
      try {
        while (!this.rxLoopAbort) {
          const { value, done } = await reader.read();
          if (done) break;
          if (value) {
            for (const b of value) this.rxBuffer.push(b);
          }
        }
      } catch (err) {
        if (this.rxLoopAbort) return;
        if (isDisconnectError(err)) {
          this.handleDisconnect();
          return;
        }
        console.error('rx loop error:', err);
      }
    })();
  }

  /** Discard any buffered bytes. Returns the number of bytes discarded. */
  drain(): number {
    const n = this.rxBuffer.length;
    this.rxBuffer.length = 0;
    return n;
  }

  private handleDisconnect(): void {
    if (!this.instance) return;

    this.rxLoopAbort = true;
    this.releaseReader();
    this.releaseWriter();

    this.instance = null;

    if (this.onDisconnect) {
      this.onDisconnect();
      this.onDisconnect = undefined;
    }

    navigator.serial.removeEventListener('disconnect', this.disconnectHandler);
  }

  private releaseReader(): void {
    if (!this.reader) return;
    try {
      this.reader.releaseLock();
    } catch {
      // Lock still held by an in-flight read; the rx loop will exit on its own
      // when the stream signals done/error.
    }
    this.reader = null;
  }

  private releaseWriter(): void {
    if (!this.writer) return;
    try {
      this.writer.releaseLock();
    } catch {
      // Lock already released
    }
    this.writer = null;
  }

  async write(data: number[]): Promise<void> {
    if (!this.writer) {
      throw new Error('Serial port not initialized');
    }

    try {
      await this.writer.write(new Uint8Array(data));
    } catch (err) {
      console.error('Serial write error:', err);
      if (isDisconnectError(err)) {
        this.handleDisconnect();
        throw new Error('Device disconnected');
      }
      throw err;
    }
  }

  async read(minSize: number, delayAfterRead: number = 0): Promise<number[]> {
    if (!this.reader) {
      throw new Error('Serial port not initialized');
    }

    const startTime = Date.now();
    while (this.rxBuffer.length < minSize) {
      if (Date.now() - startTime >= this.READ_TIMEOUT) break;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }

    const result = this.rxBuffer.splice(0, this.rxBuffer.length);

    if (delayAfterRead > 0) {
      await new Promise((resolve) => setTimeout(resolve, delayAfterRead));
    }

    return result;
  }

  /**
   * Wait until a complete CH9329 frame (0x57 0xAB header + length-prefixed body)
   * is present in the rx buffer, then return all buffered bytes.
   *
   * Exits early as soon as the frame is complete — same behaviour as the
   * ayufan ch9329-web reference implementation — instead of waiting the full
   * READ_TIMEOUT for an arbitrary byte count.  Falls back to the timeout if no
   * valid frame header is found (e.g. error conditions).
   */
  async readFrame(): Promise<number[]> {
    if (!this.reader) {
      throw new Error('Serial port not initialized');
    }

    const startTime = Date.now();
    while (Date.now() - startTime < this.READ_TIMEOUT) {
      const buf = this.rxBuffer;
      // Scan for CH9329 frame header 0x57 0xAB
      for (let i = 0; i + 5 < buf.length; i++) {
        if (buf[i] === 0x57 && buf[i + 1] === 0xab) {
          const frameLen = buf[i + 4]; // data payload length
          // Full frame = header(2) + addr(1) + cmd(1) + len(1) + data(frameLen) + sum(1)
          if (buf.length >= i + 6 + frameLen) {
            // Complete frame is in the buffer — return everything accumulated so far
            return this.rxBuffer.splice(0, this.rxBuffer.length);
          }
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 5));
    }

    // Timeout — return whatever accumulated (may be empty or partial)
    return this.rxBuffer.splice(0, this.rxBuffer.length);
  }

  async close(): Promise<void> {
    try {
      this.rxLoopAbort = true;
      if (this.reader) {
        await raceWithTimeout(
          this.reader.cancel().catch(() => {}),
          this.CLEANUP_TIMEOUT
        );
        this.releaseReader();
      }

      if (this.writer) {
        await raceWithTimeout(
          this.writer.close().catch(() => {}),
          this.CLEANUP_TIMEOUT
        );
        this.releaseWriter();
      }

      if (this.instance) {
        await this.instance.close().catch(() => {});
        this.instance = null;
      }

      navigator.serial.removeEventListener('disconnect', this.disconnectHandler);
    } catch (err) {
      console.error('Error during close:', err);
    }
  }
}
