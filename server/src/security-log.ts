export type SecurityEvent =
  | "login_succeeded" | "login_failed" | "login_blocked" | "logout"
  | "origin_rejected" | "csrf_rejected" | "permission_denied";

export type SecurityLog = (event: SecurityEvent, details: Record<string, unknown>) => void;

const ALERTS: ReadonlySet<SecurityEvent> = new Set(["login_blocked", "origin_rejected", "csrf_rejected"]);

/**
 * One JSON object per line. Events a normal user should never cause are marked `alert`, so a log
 * platform can page someone on that field. Never pass passwords, cookies or tokens in `details`.
 */
export const consoleSecurityLog: SecurityLog = (event, details) => {
  const level = ALERTS.has(event) ? "alert" : "info";
  console.log(JSON.stringify({ time: new Date().toISOString(), type: "security", level, event, ...details }));
};
