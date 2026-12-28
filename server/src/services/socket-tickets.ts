import { createHash, randomBytes } from "node:crypto";

const TICKET_TTL_MS = 30_000;
const hash = (value: string) => createHash("sha256").update(value).digest("hex");

/**
 * Short-lived passes for opening a socket.
 *
 * The web app and API can be on different sites, where the browser does not send the session cookie
 * with the socket. So the page asks for a ticket through its own site, where the cookie works, and
 * shows it once. A leaked ticket is useless after its first use or 30 seconds.
 */
export class SocketTickets {
  private readonly tickets = new Map<string, { sessionKey: string; expiresAt: number }>();

  issue(sessionKey: string): string {
    const ticket = randomBytes(32).toString("base64url");
    this.tickets.set(hash(ticket), { sessionKey, expiresAt: Date.now() + TICKET_TTL_MS });
    return ticket;
  }

  /** Returns the session the ticket was issued for, and makes the ticket unusable. */
  redeem(ticket: unknown): string | null {
    if (typeof ticket !== "string") return null;
    const key = hash(ticket);
    const entry = this.tickets.get(key);
    this.tickets.delete(key);
    return entry && entry.expiresAt > Date.now() ? entry.sessionKey : null;
  }

  sweep(): void {
    const now = Date.now();
    for (const [key, entry] of this.tickets) if (entry.expiresAt <= now) this.tickets.delete(key);
  }
}
