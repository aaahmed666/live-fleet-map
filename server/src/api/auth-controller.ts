import { ROLE_PERMISSIONS, SESSION_COOKIE, type SessionInfo } from "@fleet/shared";
import { Router } from "express";
import { z } from "zod";
import type { Session } from "../data/session-repository.ts";
import type { SecurityLog } from "../security-log.ts";
import type { AuthService } from "../services/auth-service.ts";
import { readSessionToken, requireCsrf, requireSession, sessionOf } from "./security.ts";

const loginBody = z.object({ email: z.string().min(1).max(200), password: z.string().min(1).max(200) });

const toSessionInfo = ({ user, csrfToken }: Session): SessionInfo => ({
  user, csrfToken, permissions: ROLE_PERMISSIONS[user.role],
});

export function authController(auth: AuthService, log: SecurityLog, secureCookie: boolean): Router {
  const cookie = { httpOnly: true, secure: secureCookie, sameSite: "lax", path: "/" } as const;
  const router = Router();

  router.post("/login", async (req, res) => {
    const result = await auth.login({
      ...loginBody.parse(req.body),
      ip: req.ip ?? "unknown",
      previousToken: readSessionToken(req.headers.cookie),
    });
    if (!result.ok) {
      return void res.status(result.reason === "too_many_attempts" ? 429 : 401).json({ error: result.reason });
    }
    res.cookie(SESSION_COOKIE, result.token, { ...cookie, maxAge: auth.sessionTtlMs });
    res.json(toSessionInfo(result.session));
  });

  router.get("/me", requireSession(auth), (_req, res) => void res.json(toSessionInfo(sessionOf(res))));

  router.post("/socket-ticket", requireSession(auth), requireCsrf(log), (_req, res) => {
    res.json({ ticket: auth.issueSocketTicket(sessionOf(res)) });
  });

  router.post("/logout", requireSession(auth), requireCsrf(log), (_req, res) => {
    auth.logout(sessionOf(res));
    res.clearCookie(SESSION_COOKIE, cookie);
    res.status(204).end();
  });

  return router;
}
