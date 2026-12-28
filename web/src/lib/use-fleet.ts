"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { api, SOCKET_URL } from "./api";
import { FleetConnection, type ConnectionStatus } from "./fleet-connection";
import { FleetStore, type Driver } from "./fleet-store";

const EMPTY: readonly Driver[] = [];

export function useFleet(onSignedOut: () => void) {
  const [store] = useState(() => new FleetStore());
  const [status, setStatus] = useState<ConnectionStatus>("connecting");

  useEffect(() => {
    const connection = new FleetConnection({
      url: SOCKET_URL, store, fetchSnapshot: api.drivers,
      // The session is read fresh, so a reconnect never uses an outdated CSRF token.
      fetchTicket: async () => api.socketTicket((await api.me()).csrfToken), onStatus: setStatus, onSignedOut,
    });
    return () => connection.close();
  }, [store, onSignedOut]);

  const drivers = useSyncExternalStore(store.subscribe, store.getView, () => EMPTY);
  return { store, status, drivers };
}
