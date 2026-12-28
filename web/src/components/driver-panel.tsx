"use client";

import type { SessionInfo, StatusEvent } from "@fleet/shared";
import { useMutation } from "@tanstack/react-query";
import { api, ApiError } from "@/lib/api";
import type { Driver } from "@/lib/fleet-store";
import { STATUS } from "@/lib/status";

interface Props {
  driver: Driver;
  session: SessionInfo;
  onCommandDone: (event: StatusEvent) => void;
  onClose: () => void;
}

const COMMANDS = {
  available: { action: "assign", permission: "ride:assign", label: "Assign ride", pending: "Assigning…" },
  to_pickup: { action: "cancel", permission: "ride:cancel", label: "Cancel ride", pending: "Cancelling…" },
  on_trip: null,
} as const;

function messageFor(error: Error): string {
  const status = error instanceof ApiError ? error.status : 0;
  if (status === 409) return "This driver's status just changed. Check it, then try again.";
  if (status === 403) return "Your account cannot do this.";
  return "That did not go through. Try again.";
}

export function DriverPanel({ driver, session, onCommandDone, onClose }: Props) {
  const run = useMutation({
    mutationFn: (action: "assign" | "cancel") => api.command(action, driver.id, driver.version, session.csrfToken),
    onSuccess: onCommandDone,
  });
  const command = COMMANDS[driver.status];
  const allowed = command && session.permissions.includes(command.permission);

  return (
    <section aria-label="Selected driver" className="fixed inset-x-3 bottom-3 z-10 rounded-lg bg-white p-4 shadow-lg md:absolute md:inset-auto md:top-3 md:left-3 md:w-72">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">{driver.name}</h2>
          <p className="text-sm text-muted">{driver.plate}</p>
        </div>
        <button onClick={onClose} className="text-sm underline underline-offset-4">Close</button>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-y-1 text-sm">
        <dt className="text-muted">Status</dt>
        <dd data-testid="driver-status">{STATUS[driver.status].label}</dd>
        <dt className="text-muted">Speed</dt>
        <dd className="tabular-nums">{driver.stale ? "No signal" : `${Math.round(driver.speedKmh)} km/h`}</dd>
      </dl>
      {allowed && (
        <button
          disabled={run.isPending}
          onClick={() => run.mutate(command.action)}
          className="mt-4 w-full rounded-md bg-ink py-2 font-medium text-white disabled:opacity-60"
        >
          {run.isPending ? command.pending : command.label}
        </button>
      )}
      {run.error && <p role="alert" className="mt-2 text-sm text-red-700">{messageFor(run.error)}</p>}
    </section>
  );
}
