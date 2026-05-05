import { isDebug } from '@/libs/debug.ts';

import { CmdEvent, CmdPacket, findResponseFrame, InfoPacket } from './proto.ts';
import { SerialPort } from './serial-port.ts';

// Diagnostic reads ask for far more bytes than any single response, so the
// SerialPort.read() call always waits the full timeout and returns everything
// the rx pump accumulated. findResponseFrame() then picks out the real
// response from any preceding stale HID ack frames.
const DIAG_READ_SIZE = 4096;

export class Device {
  addr: number;
  serialPort: SerialPort;
  private debug: boolean;

  constructor() {
    this.addr = 0x00;
    this.serialPort = new SerialPort();
    this.debug = isDebug();
  }

  async getInfo(): Promise<InfoPacket> {
    this.serialPort.drain();
    const data = new CmdPacket(this.addr, CmdEvent.GET_INFO).encode();
    await this.serialPort.write(data);
    const rsp = await this.serialPort.read(DIAG_READ_SIZE);
    const frame = findResponseFrame(rsp, CmdEvent.GET_INFO | 0x80);
    if (!frame) {
      throw new Error('no GET_INFO response');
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
    await this.serialPort.write(cmdData);
  }

  async sendMouseData(report: number[]): Promise<void> {
    if (report.length === 0) return;

    const cmdEvent = report[0] === 0x01 ? CmdEvent.SEND_MS_REL_DATA : CmdEvent.SEND_MS_ABS_DATA;
    const cmdData = new CmdPacket(this.addr, cmdEvent, report).encode();
    if (this.debug) {
      console.debug('[hid] mouse:', report.map((b) => b.toString(16).padStart(2, '0')).join(' '));
    }
    await this.serialPort.write(cmdData);
  }

  async reset(): Promise<void> {
    const cmdData = new CmdPacket(this.addr, CmdEvent.RESET).encode();
    if (this.debug) {
      console.debug('[device] reset');
    }
    await this.serialPort.write(cmdData);
  }

  /** Send a raw CH9329 command byte with optional data payload, fire-and-forget. */
  async sendCommand(cmd: number, data: number[] = []): Promise<void> {
    const cmdData = new CmdPacket(this.addr, cmd, data).encode();
    await this.serialPort.write(cmdData);
  }

  /** Send a command and read raw bytes (no frame filtering — for ad-hoc experiments). */
  async sendAndRead(cmd: number, data: number[] = [], maxBytes: number = 64): Promise<number[]> {
    this.serialPort.drain();
    const cmdData = new CmdPacket(this.addr, cmd, data).encode();
    await this.serialPort.write(cmdData);
    return await this.serialPort.read(maxBytes);
  }

  /** GET_PARA_CFG (0x08): the parsed parameter-config frame, or null if no valid response. */
  async getParaCfg(): Promise<CmdPacket | null> {
    this.serialPort.drain();
    const data = new CmdPacket(this.addr, CmdEvent.GET_PARA_CFG).encode();
    await this.serialPort.write(data);
    const rsp = await this.serialPort.read(DIAG_READ_SIZE);
    return findResponseFrame(rsp, CmdEvent.GET_PARA_CFG | 0x80);
  }

  /** GET_USB_STRING (0x0A): type 0=manufacturer, 1=product, 2=serial. */
  async getUsbString(type: number): Promise<CmdPacket | null> {
    this.serialPort.drain();
    const data = new CmdPacket(this.addr, CmdEvent.GET_USB_STRING, [type]).encode();
    await this.serialPort.write(data);
    const rsp = await this.serialPort.read(DIAG_READ_SIZE);
    return findResponseFrame(rsp, CmdEvent.GET_USB_STRING | 0x80);
  }
}

export const device = new Device();
