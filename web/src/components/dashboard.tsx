"use client";

import { useMutation } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import { useState } from "react";
import { api } from "@/lib/api";
import type { ConnectionStatus } from "@/lib/fleet-connection";
import { useLeave, useSession } from "@/lib/session";
import { useFleet } from "@/lib/use-fleet";
import { DriverList } from "./driver-list";
import { DriverPanel } from "./driver-panel";

const FleetMap = dynamic(() => import("./fleet-map").then((m) => m.FleetMap), { ssr: false });

const CONNECTION: Record<ConnectionStatus, { label: string; dot: string }> = {
  connecting: { label: "Connecting…", dot: "bg-stale" },
  live: { label: "Live", dot: "bg-available" },
  reconnecting: { label: "Reconnecting. Positions may be a few seconds old.", dot: "bg-pickup" },
};

export function Dashboard() {
  const leave = useLeave();
  const session = useSession();
  const { store, status, drivers } = useFleet(leave);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const logout = useMutation({ mutationFn: api.logout, onSuccess: leave });

  const selected = drivers.find((d) => d.id === selectedId);
  const connection = CONNECTION[status];

  return (
    <div className="grid h-dvh grid-rows-[auto_45dvh_1fr] md:grid-cols-[22rem_1fr] md:grid-rows-[auto_1fr]">
      <header className="col-span-full flex flex-wrap items-center gap-x-6 gap-y-1 border-b border-line bg-white px-4 py-3">
        <h1 className="text-lg font-semibold">Live fleet map</h1>
        <p role="status" className="flex items-center gap-2 text-sm">
          <span className={`size-2.5 rounded-full ${connection.dot}`} />
          {connection.label}
        </p>
        {session.data && (
          <div className="ml-auto flex items-center gap-4 text-sm">
            <span className="text-muted">{session.data.user.name}</span>
            <button
              className="font-medium underline underline-offset-4"
              disabled={logout.isPending}
              onClick={() => logout.mutate(session.data.csrfToken)}
            >
              Sign out
            </button>
          </div>
        )}
      </header>

      <main className="relative md:order-last">
        <FleetMap store={store} selectedId={selectedId} onSelect={setSelectedId} />
        {selected && session.data && (
          <DriverPanel
            key={selected.id}
            driver={selected}
            session={session.data}
            onCommandDone={(event) => store.applyStatus(event)}
            onClose={() => setSelectedId(null)}
          />
        )}
      </main>
      <DriverList drivers={drivers} selectedId={selectedId} onSelect={setSelectedId} />
    </div>
  );
}
