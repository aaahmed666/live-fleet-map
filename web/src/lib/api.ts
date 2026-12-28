import { CSRF_HEADER, type DriverSnapshot, type SessionInfo, type StatusEvent } from "@fleet/shared";

/** Sockets connect to the API directly. All other requests go through `/api` on this site. */
export const SOCKET_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4210";

export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
  }
}

async function request<T>(path: string, init: { body?: unknown; csrfToken?: string } = {}): Promise<T> {
  const { body, csrfToken } = init;
  const res = await fetch(`/api${path}`, {
    method: body === undefined ? "GET" : "POST",
    signal: AbortSignal.timeout(10_000),
    headers: {
      ...(body !== undefined && { "Content-Type": "application/json" }),
      ...(csrfToken && { [CSRF_HEADER]: csrfToken }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    const code = await res.json().then((b) => String(b.error), () => "unknown");
    throw new ApiError(res.status, code);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

export const api = {
  me: () => request<SessionInfo>("/auth/me"),
  login: (email: string, password: string) => request<SessionInfo>("/auth/login", { body: { email, password } }),
  logout: (csrfToken: string) => request<void>("/auth/logout", { body: {}, csrfToken }),
  socketTicket: (csrfToken: string) =>
    request<{ ticket: string }>("/auth/socket-ticket", { body: {}, csrfToken }).then((r) => r.ticket),
  drivers: () => request<DriverSnapshot[]>("/drivers"),
  command: (action: "assign" | "cancel", id: string, expectedVersion: number, csrfToken: string) =>
    request<StatusEvent>(`/drivers/${encodeURIComponent(id)}/${action}`, { body: { expectedVersion }, csrfToken }),
};
