import { checkPermission } from '@/libs/media/permission.ts';
import * as storage from '@/libs/storage';

class Camera {
  id: string = '';
  width: number = 1920;
  height: number = 1080;
  audioId: string = '';
  stream: MediaStream | null = null;
  // Device label of the last opened stream. Device *ids* can change when USB
  // re-enumerates (e.g. after host suspend/resume); the label is what lets
  // reacquire() find the same capture device again.
  label: string = '';

  public async open(id: string, width: number, height: number, audioId?: string) {
    if (!id && !this.id) {
      return;
    }

    this.close();

    const video = {
      deviceId: { exact: id },
      width: { ideal: width },
      height: { ideal: height },
      frameRate: { ideal: 60 },
      latency: { ideal: 0 },
      resizeMode: 'none'
    };

    const isMicGranted = await checkPermission('microphone');
    const audio =
      isMicGranted && audioId
        ? {
            deviceId: { exact: audioId },
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
            sampleRate: 48000,
            latency: 0
          }
        : false;

    this.id = id;
    this.width = width;
    this.height = height;
    if (audioId) this.audioId = audioId;

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ video, audio });
    } catch {
      this.stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
    }

    const track = this.stream?.getVideoTracks()[0];
    if (track?.label) {
      this.label = track.label;
    }
  }

  /**
   * Re-open the capture stream after it died (e.g. host suspend/resume).
   * Tries the known device id first; when that fails because USB
   * re-enumeration handed out new ids, re-enumerates and matches the device
   * by label (or takes the only camera present). Returns whether a stream
   * is live again.
   */
  public async reacquire(): Promise<boolean> {
    try {
      await this.open(this.id, this.width, this.height, this.audioId || undefined);
      if (this.stream) return true;
    } catch {
      /* stale id — fall through to re-enumeration */
    }

    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const cams = devices.filter((d) => d.kind === 'videoinput' && d.deviceId);
      const match =
        (this.label ? cams.find((d) => d.label === this.label) : undefined) ??
        (cams.length === 1 ? cams[0] : undefined);
      if (!match) return false;

      await this.open(match.deviceId, this.width, this.height, this.audioId || undefined);
      if (this.stream) {
        // Remember the new id so the next app start opens the right device
        storage.setVideoDevice(match.deviceId);
        return true;
      }
    } catch {
      /* still gone — the watchdog will retry */
    }
    return false;
  }

  public async updateResolution(width: number, height: number) {
    return this.open(this.id, width, height, this.audioId);
  }

  public close(): void {
    if (this.stream) {
      this.stream.getTracks().forEach((track) => track.stop());
      this.stream = null;
    }
  }

  public getStream(): MediaStream | null {
    return this.stream;
  }

  public isOpen(): boolean {
    return this.stream !== null;
  }

  private _paused = false;

  public async pause(): Promise<void> {
    if (!this.stream) return;
    this._paused = true;
    this.stream.getTracks().forEach((track) => track.stop());
    this.stream = null;
  }

  public async resume(): Promise<void> {
    if (!this._paused || !this.id) return;
    this._paused = false;
    await this.open(this.id, this.width, this.height, this.audioId || undefined);
  }

  public isPaused(): boolean {
    return this._paused;
  }
}

export const camera = new Camera();
