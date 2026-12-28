import type { DriverStatus } from "@fleet/shared";
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import type { SecurityLog } from "../security-log.ts";
import type { AuthService } from "../services/auth-service.ts";
import type { FleetService } from "../services/fleet-service.ts";
import { requireCsrf, requirePermission, requireSession, sessionOf } from "./security.ts";

const commandBody = z.object({ expectedVersion: z.number().int().positive() });

export function driversController(fleet: FleetService, auth: AuthService, log: SecurityLog): Router {
  const router = Router();
  router.use(requireSession(auth));

  router.get("/", (_req, res) => void res.json(fleet.snapshot()));

  const changeStatus = (from: DriverStatus, to: DriverStatus) => (req: Request<{ id: string }>, res: Response) => {
    const { expectedVersion } = commandBody.parse(req.body);
    const actor = sessionOf(res).user.email;
    const result = fleet.changeStatus({ id: req.params.id, from, to, expectedVersion, actor });
    if (!result.ok) return void res.status(result.reason === "conflict" ? 409 : 404).json({ error: result.reason });
    res.json(result.event);
  };
  router.post("/:id/assign", requireCsrf(log), requirePermission("ride:assign", log), changeStatus("available", "to_pickup"));
  router.post("/:id/cancel", requireCsrf(log), requirePermission("ride:cancel", log), changeStatus("to_pickup", "available"));

  return router;
}
