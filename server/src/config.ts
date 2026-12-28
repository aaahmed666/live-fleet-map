import { z } from "zod";

const flag = z.enum(["true", "false"]).default("false").transform((v) => v === "true");

const schema = z
  .object({
    NODE_ENV: z.string().default("development"),
    PORT: z.coerce.number().int().min(1).max(65535).default(4210),
    WEB_ORIGIN: z.url().default("http://localhost:3210").transform((v) => new URL(v).origin),
    COOKIE_SECURE: flag,
    DATABASE_PATH: z.string().min(1).default("fleet.db"),
    DRIVER_COUNT: z.coerce.number().int().min(1).max(5000).default(300),
    /** Random ride progress and signal loss. Browser tests turn it off to stay predictable. */
    RANDOM_EVENTS: z.enum(["true", "false"]).default("true").transform((v) => v === "true"),
    ALLOW_DEMO_USERS: flag,
    /** Number of reverse proxies in front of the API. Wrong values let clients fake their IP. */
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV !== "production") return;
    const reject = (message: string) => ctx.addIssue({ code: "custom", message });
    if (!env.WEB_ORIGIN.startsWith("https://")) reject("WEB_ORIGIN must use https in production");
    if (!env.COOKIE_SECURE) reject("COOKIE_SECURE must be true in production");
  });

/** Stops the process on an unsafe or invalid setting instead of starting with a weaker one. */
export function loadConfig(env: Record<string, string | undefined>) {
  const result = schema.safeParse(env);
  if (!result.success) throw new Error(`Invalid configuration: ${result.error.issues.map((i) => i.message).join("; ")}`);
  const { NODE_ENV, ...config } = result.data;
  return {
    port: config.PORT,
    webOrigin: config.WEB_ORIGIN,
    secureCookie: config.COOKIE_SECURE,
    databasePath: config.DATABASE_PATH,
    driverCount: config.DRIVER_COUNT,
    randomEvents: config.RANDOM_EVENTS,
    trustProxyHops: config.TRUST_PROXY_HOPS,
    // The demo passwords are public, so production needs a deliberate opt-in.
    seedDemoUsers: NODE_ENV !== "production" || config.ALLOW_DEMO_USERS,
  };
}
