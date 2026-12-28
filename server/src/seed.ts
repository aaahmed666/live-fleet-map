import type { Role } from "@fleet/shared";

/** Demo accounts for local use. They protect nothing: all fleet data here is simulated. */
export const DEMO_USERS: { email: string; name: string; role: Role; password: string }[] = [
  { email: "dispatcher@demo.test", name: "Demo Dispatcher", role: "dispatcher", password: "dispatch-demo-1" },
  { email: "viewer@demo.test", name: "Demo Viewer", role: "viewer", password: "viewer-demo-1" },
];
