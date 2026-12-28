import { timingSafeEqual } from "node:crypto";
import { CSRF_HEADER, ROLE_PERMISSIONS, SESSION_COOKIE, UNAUTHENTICATED, type Permission } from "@fleet/shared";
import type { RequestHandler, Response } from "express";
import type { Session } from "../data/session-repository.ts";
import type { SecurityLog } from "../security-log.ts";
import type { AuthService } from "../services/auth-service.ts";

export function readSessionToken(cookieHeader: string | undefined): string | undefined {
  for (const part of cookieHeader?.split(";") ?? []) {
    const [name, value] = part.trim().split("=");
    if (name === SESSION_COOKIE) return value;
  }
  return undefined;
}

export const sessionOf = (res: Response) => res.locals.session as Session;

/** First CSRF layer, and the only one at sign-in, where no session token exists yet. */
export const requireOrigin = (webOrigin: string, log: SecurityLog): RequestHandler => (req, res, next) => {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method) || req.headers.origin === webOrigin) return next();
  log("origin_rejected", { origin: req.headers.origin, path: req.path, ip: req.ip });
  res.status(403).json({ error: "bad_origin" });
};

export const requireSession = (auth: AuthService): RequestHandler => (req, res, next) => {
  const session = auth.findSession(readSessionToken(req.headers.cookie));
  if (!session) return void res.status(401).json({ error: UNAUTHENTICATED });
  res.locals.session = session;
  next();
};

export const requireCsrf = (log: SecurityLog): RequestHandler => (req, res, next) => {
  const { csrfToken, user } = sessionOf(res);
  const expected = Buffer.from(csrfToken);
  const actual = Buffer.from(req.get(CSRF_HEADER) ?? "");
  if (expected.length === actual.length && timingSafeEqual(expected, actual)) return next();
  log("csrf_rejected", { email: user.email, path: req.originalUrl, ip: req.ip });
  res.status(403).json({ error: "bad_csrf_token" });
};

export const requirePermission = (permission: Permission, log: SecurityLog): RequestHandler => (req, res, next) => {
  const { user } = sessionOf(res);
  if (ROLE_PERMISSIONS[user.role].includes(permission)) return next();
  log("permission_denied", { email: user.email, permission, path: req.originalUrl });
  res.status(403).json({ error: "forbidden" });
};
