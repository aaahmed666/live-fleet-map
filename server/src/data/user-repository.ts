import type { Role } from "@fleet/shared";
import type { Database } from "./database.ts";

export interface UserRecord {
  id: number;
  email: string;
  name: string;
  role: Role;
  salt: Uint8Array;
  passwordHash: Uint8Array;
}

export class UserRepository {
  private readonly db: Database;
  constructor(db: Database) {
    this.db = db;
  }

  findByEmail(email: string): UserRecord | undefined {
    return this.db
      .prepare("SELECT id, email, name, role, salt, password_hash AS passwordHash FROM users WHERE email = ?")
      .get(email) as UserRecord | undefined;
  }

  insert(user: Omit<UserRecord, "id">): void {
    this.db
      .prepare("INSERT INTO users (email, name, role, salt, password_hash) VALUES (?, ?, ?, ?, ?)")
      .run(user.email, user.name, user.role, user.salt, user.passwordHash);
  }
}
