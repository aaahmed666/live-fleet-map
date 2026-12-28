import { createServer } from "node:http";
import cors from "cors";
import express, { type ErrorRequestHandler } from "express";
import { ZodError } from "zod";
import { authController } from "./api/auth-controller.ts";
import { driversController } from "./api/drivers-controller.ts";
import { requireOrigin } from "./api/security.ts";
import { openDatabase } from "./data/database.ts";
import { DriverRepository } from "./data/driver-repository.ts";
import { SessionRepository } from "./data/session-repository.ts";
import { UserRepository } from "./data/user-repository.ts";
import { createGateway } from "./realtime/gateway.ts";
import { consoleSecurityLog, type SecurityLog } from "./security-log.ts";
import { DEMO_USERS } from "./seed.ts";
import { AuthService, DEFAULT_SCRYPT_N } from "./services/auth-service.ts";
import { FleetService } from "./services/fleet-service.ts";

export interface AppOptions {
  databasePath: string;
  webOrigin: string;
  secureCookie: boolean;
  seedDemoUsers: boolean;
  trustProxyHops?: number;
  sessionTtlMs?: number;
  /** Only tests lower this. */
  scryptN?: number;
  log?: SecurityLog;
}

/** The API answers with a short code only. Details of unexpected errors stay in the server log. */
const handleError: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) return next(error);
  if (error instanceof ZodError || (error.status >= 400 && error.status < 500)) {
    return void res.status(400).json({ error: "invalid_request" });
  }
  console.error(error);
  res.status(500).json({ error: "internal_error" });
};

/** Builds the layers from the bottom up: database, repositories, services, controllers. */
export async function createApp(options: AppOptions) {
  const { webOrigin, secureCookie, sessionTtlMs = 8 * 60 * 60_000, log = consoleSecurityLog } = options;
  const db = openDatabase(options.databasePath);
  const auth = new AuthService(new UserRepository(db), new SessionRepository(db), log, sessionTtlMs, options.scryptN ?? DEFAULT_SCRYPT_N);
  const fleet = new FleetService(new DriverRepository(db));
  if (options.seedDemoUsers) await auth.addMissingUsers(DEMO_USERS);

  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", options.trustProxyHops ?? 0);
  app.use((_req, res, next) => {
    res.set({
      "Cache-Control": "no-store",
      "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
      "X-Content-Type-Options": "nosniff",
      ...(secureCookie && { "Strict-Transport-Security": "max-age=31536000" }),
    });
    next();
  });
  app.use(cors({ origin: webOrigin, credentials: true }));
  app.use(requireOrigin(webOrigin, log));
  app.use(express.json({ limit: "10kb" }));
  app.get("/health", (_req, res) => void res.json({ ok: true }));
  app.use("/auth", authController(auth, log, secureCookie));
  app.use("/drivers", driversController(fleet, auth, log));
  app.use((_req, res) => void res.status(404).json({ error: "not_found" }));
  app.use(handleError);

  const http = createServer(app);
  const io = createGateway(http, webOrigin, auth, fleet);
  const sweeper = setInterval(() => auth.sweep(), Math.min(30_000, sessionTtlMs));
  sweeper.unref();

  return {
    http, io, fleet, db,
    close: async () => {
      clearInterval(sweeper);
      await io.close();
      db.close();
    },
  };
}
