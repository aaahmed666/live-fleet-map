import {
  UNAUTHENTICATED,
  type ClientToServerEvents, type DriverSnapshot, type ServerToClientEvents,
} from "@fleet/shared";
import { io, type ManagerOptions, type Socket, type SocketOptions } from "socket.io-client";
import type { FleetStore } from "./fleet-store.ts";

/** `live` means the socket is open and a snapshot taken after it opened has been applied. */
export type ConnectionStatus = "connecting" | "live" | "reconnecting";

interface Options {
  url: string;
  store: FleetStore;
  fetchSnapshot: () => Promise<DriverSnapshot[]>;
  /** Gets a single-use pass. Called for every connection attempt, including reconnects. */
  fetchTicket: () => Promise<string>;
  onStatus: (status: ConnectionStatus) => void;
  /** The server no longer accepts this session. */
  onSignedOut: () => void;
  flushMs?: number;
  retryMs?: number;
  socketOptions?: Partial<ManagerOptions & SocketOptions>;
}

/**
 * Owns the socket and keeps the store correct across drops.
 *
 * Socket.IO reconnects by itself, but events sent while the client was away are lost. So every
 * connect is followed by a full snapshot. Until one succeeds, the snapshot is retried on a timer,
 * which also keeps the screen moving by polling while the socket is down.
 */
export class FleetConnection {
  private readonly options: Options;
  private readonly socket: Socket<ServerToClientEvents, ClientToServerEvents>;
  private readonly timers: ReturnType<typeof setInterval>[];
  private retry?: ReturnType<typeof setTimeout>;
  private live = false;
  private closed = false;
  private syncId = 0;

  constructor(options: Options) {
    this.options = options;
    const { url, store, flushMs = 1000, retryMs = 5000 } = options;
    options.onStatus("connecting");

    this.socket = io(url, { 
      // Without a ticket the server refuses the handshake, which is handled in `connect_error`.
      auth: (send) => void options.fetchTicket().then((ticket) => send({ ticket }), () => send({})),
      reconnectionDelayMax: 10_000,
      forceNew: true,
      ...options.socketOptions,
    });
    this.socket.on("connect", () => void this.sync());
    this.socket.on("driver:position", (event) => store.queuePosition(event));
    this.socket.on("driver:status", (event) => store.applyStatus(event));
    this.socket.on("disconnect", (reason) => {
      if (this.closed) return;
      this.live = false;
      options.onStatus("reconnecting");
      // Socket.IO does not reconnect after the server closes a socket on purpose. Try once more:
      // the handshake then tells us whether the session really ended.
      if (reason === "io server disconnect") this.socket.connect();
    });
    this.socket.on("connect_error", (error) => {
      if (error.message !== UNAUTHENTICATED) return;
      // Either the session ended or the ticket request failed. The snapshot tells which: a 401
      // signs out, and anything else is retried. Socket.IO does not retry a refused handshake.
      void this.sync();
      this.retry = setTimeout(() => { if (!this.closed) this.socket.connect(); }, options.retryMs ?? 5000);
    });

    this.timers = [
      setInterval(() => store.flush(), flushMs),
      setInterval(() => { if (!this.live) void this.sync(); }, retryMs),
    ];
    void this.sync();
  }

  close(): void {
    this.closed = true;
    this.timers.forEach(clearInterval);
    clearTimeout(this.retry);
    this.socket.disconnect();
  }

  private async sync(): Promise<void> {
    const id = ++this.syncId;
    const connectionId = this.socket.id;
    try {
      const snapshot = await this.options.fetchSnapshot();
      if (this.closed) return;
      this.options.store.applySnapshot(snapshot);
      // Only the newest sync counts, and only if it started on the connection that is open now.
      if (id === this.syncId && connectionId && connectionId === this.socket.id) {
        this.live = true;
        this.options.onStatus("live");
      }
    } catch (error) {
      if ((error as { status?: number }).status === 401) this.signedOut();
      // Anything else is retried by the timer.
    }
  }

  private signedOut(): void {
    if (this.closed) return;
    this.close();
    this.options.onSignedOut();
  }
}
