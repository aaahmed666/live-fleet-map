import type { DriverStatus } from "@fleet/shared";
import { transaction, type Database } from "./database.ts";

export interface DriverRecord {
  id: string;
  name: string;
  plate: string;
  status: DriverStatus;
  version: number;
  lat: number;
  lng: number;
}

export interface StatusChange {
  id: string;
  from: DriverStatus;
  to: DriverStatus;
  /** When set, the change applies only to this exact version. */
  expectedVersion?: number;
  actor: string;
}

export class DriverRepository {
  private readonly db: Database;
  constructor(db: Database) {
    this.db = db;
  }

  all(): DriverRecord[] {
    return this.db
      .prepare("SELECT id, name, plate, status, version, lat, lng FROM drivers ORDER BY rowid")
      .all() as unknown as DriverRecord[];
  }

  insertMany(drivers: DriverRecord[]): void {
    const insert = this.db.prepare(
      "INSERT INTO drivers (id, name, plate, status, version, lat, lng) VALUES (?, ?, ?, ?, ?, ?, ?)",
    );
    transaction(this.db, () => {
      for (const d of drivers) insert.run(d.id, d.name, d.plate, d.status, d.version, d.lat, d.lng);
    });
  }

  /**
   * Checks and changes the status in one statement, so two dispatchers cannot both win, and writes
   * the audit row in the same transaction. Returns the new version, or null if nothing matched.
   */
  changeStatus({ id, from, to, expectedVersion, actor }: StatusChange): number | null {
    return transaction(this.db, () => {
      const row = this.db
        .prepare(
          `UPDATE drivers SET status = ?, version = version + 1
           WHERE id = ? AND status = ? AND version = COALESCE(?, version) RETURNING version`,
        )
        .get(to, id, from, expectedVersion ?? null) as { version: number } | undefined;
      if (!row) return null;
      this.db
        .prepare("INSERT INTO ride_audit (at, actor, driver_id, from_status, to_status, version) VALUES (?, ?, ?, ?, ?, ?)")
        .run(Date.now(), actor, id, from, to, row.version);
      return row.version;
    });
  }
}
