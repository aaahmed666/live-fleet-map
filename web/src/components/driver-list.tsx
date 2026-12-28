"use client";

import { DRIVER_STATUSES, type DriverStatus } from "@fleet/shared";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useMemo, useRef, useState } from "react";
import { filterDrivers, type Driver } from "@/lib/fleet-store";
import { STATUS } from "@/lib/status";

interface Props {
  drivers: readonly Driver[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}

export function DriverList({ drivers, selectedId, onSelect }: Props) {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<DriverStatus | "all">("all");
  const visible = useMemo(() => filterDrivers(drivers, search, status), [drivers, search, status]);
  const scroller = useRef<HTMLDivElement>(null);
  // eslint-disable-next-line react-hooks/incompatible-library -- this component is not memoized by the compiler
  const rows = useVirtualizer({
    count: visible.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => 60,
    getItemKey: (i) => visible[i]!.id,
    overscan: 6,
  });

  return (
    <aside aria-label="Drivers" className="flex min-h-0 flex-col border-line bg-white md:border-r">
      <div className="space-y-3 border-b border-line p-4">
        <input
          type="search"
          aria-label="Search by name or plate"
          placeholder="Search by name or plate"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full rounded-md border border-line px-3 py-2"
        />
        <div role="group" aria-label="Filter by status" className="flex flex-wrap gap-1.5 text-sm">
          {(["all", ...DRIVER_STATUSES] as const).map((s) => (
            <button
              key={s}
              aria-pressed={status === s}
              onClick={() => setStatus(s)}
              className="rounded-md px-2.5 py-1 text-muted hover:bg-surface aria-pressed:bg-ink aria-pressed:text-white"
            >
              {s === "all" ? "All" : STATUS[s].label}
            </button>
          ))}
        </div>
        <p className="text-sm text-muted tabular-nums" data-testid="driver-count">
          {visible.length} of {drivers.length} drivers
        </p>
      </div>

      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto">
        {drivers.length > 0 && visible.length === 0 && (
          <p className="p-4 text-muted">No drivers match. Clear the search or choose another status.</p>
        )}
        <ul className="relative" style={{ height: rows.getTotalSize() }}>
          {rows.getVirtualItems().map((row) => {
            const driver = visible[row.index]!;
            return (
              <li
                key={row.key}
                aria-setsize={visible.length}
                aria-posinset={row.index + 1}
                className="absolute inset-x-0 h-15"
                style={{ transform: `translateY(${row.start}px)` }}
              >
                <button
                  aria-current={driver.id === selectedId}
                  onClick={() => onSelect(driver.id)}
                  className="flex h-full w-full items-center gap-3 border-b border-line px-4 text-left -outline-offset-2 hover:bg-surface aria-[current=true]:bg-surface"
                >
                  <span className={`size-3 shrink-0 rounded-full ${driver.stale ? "bg-stale" : STATUS[driver.status].dot}`} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{driver.name}</span>
                    <span className="block text-sm text-muted">{driver.plate}</span>
                  </span>
                  <span className="text-sm text-muted">{driver.stale ? "No signal" : STATUS[driver.status].label}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </aside>
  );
}
