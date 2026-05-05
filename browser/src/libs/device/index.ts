import { CmdEvent, CmdPacket, InfoPacket } from './proto.ts';
import { SerialPort } from './serial-port.ts';
import { isDebug } from '@/libs/debug.ts';

export class Device {
  addr: number;
  serialPort: SerialPort;
  private debug: boolean;

  constructor() {
    this.addr = 0x00;
    this.serialPort = new SerialPort();
    this.debug = isDebug();
  }

  async getInfo() {
    const data = new CmdPacket(this.addr, CmdEvent.GET_INFO).encode();
    await this.serialPort.write(data);

    const rsp = await this.serialPort.read(14);
    const rspPacket = new CmdPacket(-1, -1, rsp);
    return new InfoPacket(rspPacket.DATA);
  }

  async sendKeyboardData(report: number[]): Promise<void> {
    const cmdData = new CmdPacket(this.addr, CmdEvent.SEND_KB_GENERAL_DATA, report).encode();
    if (this.debug) {
      console.debug('[hid] keyboard:', report.map((b) => b.toString(16).padStart(2, '0')).join(' '));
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

  /** Send a command and read up to maxBytes of response. Returns raw bytes. */
  async sendAndRead(cmd: number, data: number[] = [], maxBytes: number = 64): Promise<number[]> {
    const cmdData = new CmdPacket(this.addr, cmd, data).encode();
    await this.serialPort.write(cmdData);
    return await this.serialPort.read(maxBytes);
  }

  /** GET_PARA_CFG (0x08): returns 50-byte parameter config. */
  async getParaCfg(): Promise<number[]> {
    return await this.sendAndRead(CmdEvent.GET_PARA_CFG, [], 56);
  }

  /** GET_USB_STRING (0x0A): type 0=manufacturer, 1=product, 2=serial. */
  async getUsbString(type: number): Promise<number[]> {
    return await this.sendAndRead(CmdEvent.GET_USB_STRING, [type], 80);
  }
}

export const device = new Device();
