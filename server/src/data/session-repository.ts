import type { Role } from "@fleet/shared";
import type { Database } from "./database.ts";

export interface Session {
  /** SHA-256 of the cookie value, so a leaked database does not contain usable cookies. */
  key: string;
  csrfToken: string;
  user: { email: string; name: string; role: Role };
}

export class SessionRepository {
  private readonly db: Database;
  constructor(db: Database) {
    this.db = db;
  }

  insert(session: { key: string; userId: number; csrfToken: string; expiresAt: number }): void {
    this.db
      .prepare("INSERT INTO sessions (key, user_id, csrf_token, expires_at) VALUES (?, ?, ?, ?)")
      .run(session.key, session.userId, session.csrfToken, session.expiresAt);
  }

  /** The role is read with the session, so a role change applies from the next request. */
  findActive(key: string, now: number): Session | null {
    const row = this.db
      .prepare(
        `SELECT s.key, s.csrf_token AS csrfToken, u.email, u.name, u.role
         FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.key = ? AND s.expires_at > ?`,
      )
      .get(key, now) as { key: string; csrfToken: string; email: string; name: string; role: Role } | undefined;
    if (!row) return null;
    const { email, name, role } = row;
    return { key: row.key, csrfToken: row.csrfToken, user: { email, name, role } };
  }

  delete(key: string): void {
    this.db.prepare("DELETE FROM sessions WHERE key = ?").run(key);
  }

  deleteExpired(now: number): string[] {
    const rows = this.db.prepare("DELETE FROM sessions WHERE expires_at <= ? RETURNING key").all(now);
    return rows.map((row) => String(row.key));
  }
}
