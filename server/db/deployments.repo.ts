import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { DeploymentRecord, DeployMode } from '../../shared/types.js';

interface DeploymentRow {
  id: string;
  device_key: string;
  device_name: string;
  mode: DeployMode;
  card_ids_json: string;
  files_json: string;
  deployed_at: string;
}

function rowToDeployment(row: DeploymentRow): DeploymentRecord {
  return {
    id: row.id,
    deviceKey: row.device_key,
    deviceName: row.device_name,
    mode: row.mode,
    cardIds: JSON.parse(row.card_ids_json || '[]') as string[],
    files: JSON.parse(row.files_json || '[]') as DeploymentRecord['files'],
    deployedAt: row.deployed_at,
  };
}

export class DeploymentsRepo {
  constructor(private readonly db: DatabaseSync) {}

  record(input: {
    deviceKey: string;
    deviceName: string;
    mode: DeployMode;
    cardIds: string[];
    files: Array<{ name: string; size: number; sha256: string }>;
  }): DeploymentRecord {
    const id = randomUUID().slice(0, 12);
    const deployedAt = new Date().toISOString();

    this.db
      .prepare(
        `INSERT INTO deployments
          (id, device_key, device_name, mode, card_ids_json, files_json, deployed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.deviceKey,
        input.deviceName,
        input.mode,
        JSON.stringify(input.cardIds),
        JSON.stringify(input.files),
        deployedAt,
      );

    return {
      id,
      ...input,
      deployedAt,
    };
  }

  getLatestForDevice(deviceKey: string): DeploymentRecord | null {
    const row = this.db
      .prepare('SELECT * FROM deployments WHERE device_key = ? ORDER BY deployed_at DESC LIMIT 1')
      .get(deviceKey) as unknown as DeploymentRow | undefined;
    return row ? rowToDeployment(row) : null;
  }

  listRecent(limit = 20): DeploymentRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM deployments ORDER BY deployed_at DESC LIMIT ?')
      .all(limit) as unknown as DeploymentRow[];
    return rows.map(rowToDeployment);
  }
}
