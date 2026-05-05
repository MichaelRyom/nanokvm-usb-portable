import { isDebug } from '@/libs/debug.ts';

import { CmdEvent, CmdPacket, findResponseFrame, InfoPacket } from './proto.ts';
import { SerialPort } from './serial-port.ts';
import type { WebSerialPort } from './serial-port.ts';
import { WsPort } from './ws-port.ts';

// Diagnostic reads use readFrame() which exits as soon as a complete CH9329
// frame is detected in the buffer, rather than waiting the full timeout.
// findResponseFrame() then picks out the matching response from any preceding
// stale HID ack frames.

/**
 * Minimal interface shared by SerialPort (WebSerial) and WsPort (hidraw bridge).
 * Device only uses these four methods.
 */
export type IPort = {
  drain(): number;
  write(data: number[]): Promise<void>;
  read(minSize: number, delayAfterRead?: number): Promise<number[]>;
  readFrame(): Promise<number[]>;
};

/** Baud rates to probe during auto-detect, in priority order. */
export const BAUD_RATES = [9600, 57600, 19200, 38400, 115200] as const;

export class Device {
  addr: number;
  /** The active port — either a WebSerial-backed SerialPort or a WsPort. */
  serialPort: SerialPort;
  /** Internal slot that may hold a WsPort when the hidraw bridge is active. */
  private _port: IPort;
  private debug: boolean;

  constructor() {
    this.addr = 0x00;
    this.serialPort = new SerialPort();
    this._port = this.serialPort;
    this.debug = isDebug();
  }

  /**
   * Replace the active port with `port`.  Called by the component layer when
   * the hidraw WS bridge is successfully connected.
   */
  setPort(port: IPort): void {
    this._port = port;
  }

  /**
   * The currently active port (either the WebSerial SerialPort or a WsPort).
   * Internal device methods use this instead of `serialPort` directly.
   */
  private get port(): IPort {
    return this._port;
  }

  /**
   * Try each baud rate in BAUD_RATES order until GET_INFO receives a valid
   * response.  Leaves the serialPort open at the working rate and returns it.
   * Throws if no baud rate produces a response.
   */
  async autoDetectBaudRate(options: {
    port: WebSerialPort;
    onDisconnect?: () => void;
  }): Promise<number> {
    const infoCmd = new CmdPacket(this.addr, CmdEvent.GET_INFO).encode();
    for (const baudRate of BAUD_RATES) {
      await this.serialPort.init({ port: options.port, baudRate, onDisconnect: options.onDisconnect });
      this.serialPort.drain();
      await this.serialPort.write(infoCmd);
      const rsp = await this.serialPort.readFrame();
      const frame = findResponseFrame(rsp, CmdEvent.GET_INFO | 0x80);
      if (frame) {
        // Port stays open — caller can proceed normally.
        return baudRate;
      }
      await this.serialPort.close();
    }
    throw new Error('No response at any baud rate. Check device connection.');
  }

  /**
   * Try to connect using the hidraw WebSocket bridge first (Linux portable
   * mode).  If unavailable or on a platform without the bridge, falls back to
   * returning null so the caller can present the normal WebSerial UI.
   *
   * Returns a connected WsPort on success, null otherwise.
   */
  static async tryConnectWsBridge(onDisconnect?: () => void): Promise<WsPort | null> {
    try {
      const port = new WsPort();
      await port.init({ onDisconnect });
      return port;
    } catch {
      return null;
    }
  }

  /**
   * Send RESET (0x0F) and wait for the chip to reinitialise.
   * Used as a recovery step when the chip gives no/invalid response,
   * e.g. after a USB replug. Mirrors the One-KVM fix:
   * https://github.com/mofeng-git/One-KVM/commit/e87942a5a9893918d0ce7ea015dd712ddb4b1793
   */
  private async tryAutoRecover(): Promise<void> {
    try {
      const resetCmd = new CmdPacket(this.addr, CmdEvent.RESET).encode();
      await this.port.write(resetCmd);
    } catch {
      // best-effort – ignore write errors during recovery
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }

  async getInfo(): Promise<InfoPacket> {
    this.port.drain();
    const data = new CmdPacket(this.addr, CmdEvent.GET_INFO).encode();
    await this.port.write(data);
    const rsp = await this.port.readFrame();
    const frame = findResponseFrame(rsp, CmdEvent.GET_INFO | 0x80);
    if (!frame) {
      // Chip may be in a bad state after replug – send reset and retry once
      await this.tryAutoRecover();
      this.port.drain();
      await this.port.write(data);
      const rsp2 = await this.port.readFrame();
      const frame2 = findResponseFrame(rsp2, CmdEvent.GET_INFO | 0x80);
      if (!frame2) throw new Error('no GET_INFO response');
      return new InfoPacket(frame2.DATA);
    }
    return new InfoPacket(frame.DATA);
  }

  async sendKeyboardData(report: number[]): Promise<void> {
    const cmdData = new CmdPacket(this.addr, CmdEvent.SEND_KB_GENERAL_DATA, report).encode();
    if (this.debug) {
      console.debug(
        '[hid] keyboard:',
        report.map((b) => b.toString(16).padStart(2, '0')).join(' ')
      );
    }
    await this.port.write(cmdData);
  }

  async sendMouseData(report: number[]): Promise<void> {
    if (report.length === 0) return;

    const cmdEvent = report[0] === 0x01 ? CmdEvent.SEND_MS_REL_DATA : CmdEvent.SEND_MS_ABS_DATA;
    const cmdData = new CmdPacket(this.addr, cmdEvent, report).encode();
    if (this.debug) {
      console.debug('[hid] mouse:', report.map((b) => b.toString(16).padStart(2, '0')).join(' '));
    }
    await this.port.write(cmdData);
  }

  async reset(): Promise<void> {
    const cmdData = new CmdPacket(this.addr, CmdEvent.RESET).encode();
    if (this.debug) {
      console.debug('[device] reset');
    }
    await this.port.write(cmdData);
  }

  /** Send a raw CH9329 command byte with optional data payload, fire-and-forget. */
  async sendCommand(cmd: number, data: number[] = []): Promise<void> {
    const cmdData = new CmdPacket(this.addr, cmd, data).encode();
    await this.port.write(cmdData);
  }

  /** Send a command and read raw bytes (no frame filtering — for ad-hoc experiments). */
  async sendAndRead(cmd: number, data: number[] = [], maxBytes: number = 64): Promise<number[]> {
    this.port.drain();
    const cmdData = new CmdPacket(this.addr, cmd, data).encode();
    await this.port.write(cmdData);
    return await this.port.read(maxBytes);
  }

  /** GET_PARA_CFG (0x08): the parsed parameter-config frame, or null if no valid response. */
  async getParaCfg(): Promise<CmdPacket | null> {
    this.port.drain();
    const data = new CmdPacket(this.addr, CmdEvent.GET_PARA_CFG).encode();
    await this.port.write(data);
    const rsp = await this.port.readFrame();
    const frame = findResponseFrame(rsp, CmdEvent.GET_PARA_CFG | 0x80);
    if (!frame) {
      await this.tryAutoRecover();
      this.port.drain();
      await this.port.write(data);
      const rsp2 = await this.port.readFrame();
      return findResponseFrame(rsp2, CmdEvent.GET_PARA_CFG | 0x80);
    }
    return frame;
  }

  /** GET_USB_STRING (0x0A): type 0=manufacturer, 1=product, 2=serial. */
  async getUsbString(type: number): Promise<CmdPacket | null> {
    this.port.drain();
    const data = new CmdPacket(this.addr, CmdEvent.GET_USB_STRING, [type]).encode();
    await this.port.write(data);
    const rsp = await this.port.readFrame();
    const frame = findResponseFrame(rsp, CmdEvent.GET_USB_STRING | 0x80);
    if (!frame) {
      await this.tryAutoRecover();
      this.port.drain();
      await this.port.write(data);
      const rsp2 = await this.port.readFrame();
      return findResponseFrame(rsp2, CmdEvent.GET_USB_STRING | 0x80);
    }
    return frame;
  }
}

export const device = new Device();
