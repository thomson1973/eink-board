import { EventEmitter } from 'node:events';
import type { ConnectedKoboDevice } from '../../shared/types.js';
import type { DeploymentsRepo } from '../db/deployments.repo.js';
import type { KoboSyncService } from './kobo-sync.js';

export class DeviceWatcher extends EventEmitter {
  private timer: NodeJS.Timeout | null = null;
  private lastFingerprint = '';
  private currentDevices: ConnectedKoboDevice[] = [];
  private suspended = false;

  constructor(
    private readonly syncService: KoboSyncService,
    private readonly deploymentsRepo: DeploymentsRepo,
    private readonly intervalMs = 1500,
  ) {
    super();
  }

  start(): void {
    if (this.timer) return;
    this.pollNow();
    this.timer = setInterval(() => {
      if (!this.suspended) this.pollNow();
    }, this.intervalMs);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  setSuspended(value: boolean): void {
    this.suspended = value;
  }

  getDevices(): ConnectedKoboDevice[] {
    return this.currentDevices;
  }

  pollNow(forceEmit = false): ConnectedKoboDevice[] {
    const rawDevices = this.syncService.detectDevices();
    const enriched = rawDevices.map((d) => ({
      ...d,
      lastDeploy: this.deploymentsRepo.getLatestForDevice(d.deviceKey),
    }));

    const fingerprint = JSON.stringify(
      enriched.map((d) => ({
        k: d.deviceKey,
        m: d.mountPoint,
        img: d.screensaver.images.map((i) => `${i.name}:${i.size}`),
        junk: d.screensaver.junkCount,
        bak: d.hasOriginalBackup,
        warn: d.powerOptions.warnings,
        read: d.readingStatus.activeBookCount,
        dep: d.lastDeploy?.id ?? null,
      })),
    );

    this.currentDevices = enriched;
    if (forceEmit || fingerprint !== this.lastFingerprint) {
      this.lastFingerprint = fingerprint;
      this.emit('change', enriched);
    }
    return enriched;
  }
}
