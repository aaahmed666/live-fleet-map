import type { Server as HttpServer } from "node:http";
import { UNAUTHENTICATED, type ClientToServerEvents, type ServerToClientEvents } from "@fleet/shared";
import { Server } from "socket.io";
import { readSessionToken } from "../api/security.ts";
import type { AuthService } from "../services/auth-service.ts";
import type { FleetService } from "../services/fleet-service.ts";

const sessionRoom = (key: string) => `session:${key}`;

/** Sends fleet events to signed-in browsers. It accepts no commands; those go through the API. */
export function createGateway(http: HttpServer, webOrigin: string, auth: AuthService, fleet: FleetService) {
  const io = new Server<ClientToServerEvents, ServerToClientEvents>(http, {
    cors: { origin: webOrigin, credentials: true },
    maxHttpBufferSize: 10_000,
    // Notice a silently dead connection within about 20 seconds; the default takes 45.
    pingInterval: 10_000,
    pingTimeout: 10_000,
    // CORS does not apply to WebSocket upgrades, so the origin is checked here as well.
    allowRequest: (req, callback) => callback(null, req.headers.origin === webOrigin),
  });

  // The browser sends the HttpOnly cookie with the handshake, so page code never handles a token.
  io.use((socket, next) => {
    const session = auth.findSession(readSessionToken(socket.request.headers.cookie));
    if (!session) return next(new Error(UNAUTHENTICATED));
    socket.join(sessionRoom(session.key));
    next();
  });

  // A socket outlives the request that opened it, so ending a session has to close it.
  auth.onSessionEnded = (key) => io.in(sessionRoom(key)).disconnectSockets(true);
  fleet.onPosition = (event) => void io.emit("driver:position", event);
  fleet.onStatus = (event) => void io.emit("driver:status", event);
  return io;
}
