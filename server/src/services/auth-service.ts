import { createHash, randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from "node:crypto";
import { promisify } from "node:util";
import type { Session, SessionRepository } from "../data/session-repository.ts";
import type { UserRepository } from "../data/user-repository.ts";
import type { SecurityLog } from "../security-log.ts";
import type { DEMO_USERS } from "../seed.ts";
import { LoginLimiter } from "./login-limiter.ts";
import { SocketTickets } from "./socket-tickets.ts";

const derive = promisify(scrypt) as (
  password: string, salt: Uint8Array, length: number, options: ScryptOptions,
) => Promise<Buffer>;
/** OWASP's recommended scrypt cost: 128 MB of memory for each hash. */
export const DEFAULT_SCRYPT_N = 2 ** 17;

const MAX_PER_ACCOUNT = 10;
const MAX_PER_IP = 50;
const hashToken = (value: string) => createHash("sha256").update(value).digest("hex");
const newToken = () => randomBytes(32).toString("base64url");

export type LoginResult =
  | { ok: true; token: string; session: Session }
  | { ok: false; reason: "invalid_credentials" | "too_many_attempts" };

export class AuthService {
  private readonly users: UserRepository;
  private readonly sessions: SessionRepository;
  private readonly log: SecurityLog;
  readonly sessionTtlMs: number;
  private readonly scryptN: number;
  private readonly limiter = new LoginLimiter();
  private readonly tickets = new SocketTickets();
  private readonly decoy = { salt: randomBytes(16), passwordHash: randomBytes(64) };
  /** Called when a session ends for any reason, so its open sockets can be closed. */
  onSessionEnded: (key: string) => void = () => {};

  constructor(users: UserRepository, sessions: SessionRepository, log: SecurityLog, sessionTtlMs: number, scryptN: number) {
    this.users = users;
    this.sessions = sessions;
    this.log = log;
    this.sessionTtlMs = sessionTtlMs;
    this.scryptN = scryptN;
  }

  async addMissingUsers(users: typeof DEMO_USERS): Promise<void> {
    for (const { password, ...user } of users) {
      if (this.users.findByEmail(user.email)) continue;
      const salt = randomBytes(16);
      this.users.insert({ ...user, salt, passwordHash: await this.hashPassword(password, salt) });
    }
  }

  async login(input: { email: string; password: string; ip: string; previousToken?: string }): Promise<LoginResult> {
    const email = input.email.toLowerCase();
    const accountKey = `${input.ip}|${email}`;
    if (!this.limiter.take(`ip|${input.ip}`, MAX_PER_IP) || !this.limiter.take(accountKey, MAX_PER_ACCOUNT)) {
      this.log("login_blocked", { email, ip: input.ip });
      return { ok: false, reason: "too_many_attempts" };
    }

    const user = this.users.findByEmail(email);
    // Hash even for an unknown email, so response time does not reveal which accounts exist.
    const { salt, passwordHash } = user ?? this.decoy;
    const matches = timingSafeEqual(await this.hashPassword(input.password, salt), passwordHash);
    if (!user || !matches) {
      this.log("login_failed", { email, ip: input.ip });
      return { ok: false, reason: "invalid_credentials" };
    }
    this.limiter.clear(accountKey);

    // Every sign-in gets a new session, and the browser's previous one ends.
    const previous = this.findSession(input.previousToken);
    if (previous) this.end(previous.key);
    const token = newToken();
    const session: Session = {
      key: hashToken(token),
      csrfToken: newToken(),
      user: { email: user.email, name: user.name, role: user.role },
    };
    this.sessions.insert({
      key: session.key, userId: user.id, csrfToken: session.csrfToken, expiresAt: Date.now() + this.sessionTtlMs,
    });
    this.log("login_succeeded", { email, ip: input.ip });
    return { ok: true, token, session };
  }

  findSession(token: string | undefined): Session | null {
    return token ? this.sessions.findActive(hashToken(token), Date.now()) : null;
  }

  issueSocketTicket(session: Session): string {
    return this.tickets.issue(session.key);
  }

  /** The session may have ended since the ticket was issued, so it is looked up again. */
  redeemSocketTicket(ticket: unknown): Session | null {
    const key = this.tickets.redeem(ticket);
    return key ? this.sessions.findActive(key, Date.now()) : null;
  }

  logout(session: Session): void {
    this.end(session.key);
    this.log("logout", { email: session.user.email });
  }

  sweep(): void {
    this.limiter.sweep();
    this.tickets.sweep();
    for (const key of this.sessions.deleteExpired(Date.now())) this.onSessionEnded(key);
  }

  private hashPassword(password: string, salt: Uint8Array): Promise<Buffer> {
    return derive(password, salt, 64, { N: this.scryptN, r: 8, p: 1, maxmem: 256 * 1024 * 1024 });
  }

  private end(key: string): void {
    this.sessions.delete(key);
    this.onSessionEnded(key);
  }
}
