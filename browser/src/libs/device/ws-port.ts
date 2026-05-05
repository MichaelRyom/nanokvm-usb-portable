/**
 * WsPort — drop-in replacement for SerialPort that communicates with the
 * CH9329 chip via the Rust backend's /ws/hid WebSocket bridge instead of
 * WebSerial.  Presents the same public API that Device (device/index.ts) uses:
 *   init(), write(), read(), readFrame(), drain(), close()
 *
 * Linux-only in practice (the /ws/hid route only exists on Linux), but the
 * class itself is platform-neutral — it will simply fail to connect when the
 * server does not expose the endpoint.
 */

import { raceWithTimeout } from './utils';

const WS_URL = 'ws://localhost:8080/ws/hid';

export class WsPort {
  readonly READ_TIMEOUT = 500;
  readonly CLEANUP_TIMEOUT = 1000;

  private ws: WebSocket | null = null;
  private rxBuffer: number[] = [];
  private onDisconnect?: () => void;

  // -------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------

  /**
   * Connect to the hidraw bridge.  Resolves when the WebSocket is open,
   * or rejects if the connection cannot be established within CLEANUP_TIMEOUT.
   */
  async init(options: { onDisconnect?: () => void } = {}): Promise<void> {
    if (this.ws) {
      await this.close();
    }

    this.onDisconnect = options.onDisconnect;
    this.rxBuffer = [];

    // Wait for the server's handshake message before declaring success.
    // The server sends {"status":"ready","device":"..."} when the CH9329 is
    // found and open, or {"status":"error","message":"..."} / closes
    // immediately when it is not.  We must not resolve until we see "ready".
    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(WS_URL);
      ws.binaryType = 'arraybuffer';

      // Give the server 3 s to find the device and send the handshake.
      const timeout = setTimeout(() => {
        ws.close();
        reject(new Error('WsPort: handshake timed out'));
      }, 3000);

      let handshakeDone = false;

      ws.onmessage = (ev: MessageEvent) => {
        if (handshakeDone) {
          // Normal data after handshake — push binary frames into the buffer.
          if (ev.data instanceof ArrayBuffer) {
            const bytes = new Uint8Array(ev.data);
            for (const b of bytes) this.rxBuffer.push(b);
          }
          return;
        }

        // Expect the handshake text frame.
        if (typeof ev.data === 'string') {
          try {
            const msg = JSON.parse(ev.data) as { status: string; message?: string };
            if (msg.status === 'ready') {
              handshakeDone = true;
              clearTimeout(timeout);
              this.ws = ws;
              resolve();
            } else {
              clearTimeout(timeout);
              ws.close();
              reject(new Error('WsPort: ' + (msg.message ?? 'device not found')));
            }
          } catch {
            clearTimeout(timeout);
            ws.close();
            reject(new Error('WsPort: unexpected handshake: ' + ev.data));
          }
        }
      };

      ws.onerror = () => {
        clearTimeout(timeout);
        reject(new Error('WsPort: WebSocket error'));
      };

      ws.onclose = () => {
        if (!handshakeDone) {
          clearTimeout(timeout);
          reject(new Error('WsPort: connection closed before handshake'));
        }
        this.ws = null;
        if (this.onDisconnect) {
          this.onDisconnect();
          this.onDisconnect = undefined;
        }
      };
    });
  }

  /** Discard any buffered bytes.  Returns the number discarded. */
  drain(): number {
    const n = this.rxBuffer.length;
    this.rxBuffer.length = 0;
    return n;
  }

  /** Send bytes to the CH9329 via the WebSocket bridge. */
  async write(data: number[]): Promise<void> {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      throw new Error('WsPort: not connected');
    }
    this.ws.send(new Uint8Array(data).buffer);
  }

  /**
   * Wait up to READ_TIMEOUT ms for at least `minSize` bytes, then return all
   * buffered bytes.
   */
  async read(minSize: number, delayAfterRead = 0): Promise<number[]> {
    if (!this.ws) throw new Error('WsPort: not connected');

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
   * Wait until a complete CH9329 frame (0x57 0xAB header + length-prefixed
   * body) is present in the rx buffer, then return all buffered bytes.
   * Falls back to returning everything after READ_TIMEOUT.
   */
  async readFrame(): Promise<number[]> {
    if (!this.ws) throw new Error('WsPort: not connected');

    const startTime = Date.now();
    while (Date.now() - startTime < this.READ_TIMEOUT) {
      const buf = this.rxBuffer;
      for (let i = 0; i + 5 < buf.length; i++) {
        if (buf[i] === 0x57 && buf[i + 1] === 0xab) {
          const frameLen = buf[i + 4];
          if (buf.length >= i + 6 + frameLen) {
            return this.rxBuffer.splice(0, this.rxBuffer.length);
          }
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 5));
    }

    return this.rxBuffer.splice(0, this.rxBuffer.length);
  }

  /** Close the WebSocket connection. */
  async close(): Promise<void> {
    const ws = this.ws;
    this.ws = null;
    if (!ws) return;

    await raceWithTimeout(
      new Promise<void>((resolve) => {
        ws.onclose = () => resolve();
        ws.close();
      }),
      this.CLEANUP_TIMEOUT
    );
  }
}

