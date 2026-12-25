import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { matchesPlaceQuery } from "@/lib/placeSearch";
import type { Station, StationStatus } from "./types";

interface Props {
  stations: Station[];
  onSelect: (station: Station) => void;
}

const STATUS_DOT: Record<StationStatus, string> = {
  Available: "var(--status-available)",
  Charging: "var(--status-charging)",
  Fault: "var(--status-fault)",
  Offline: "var(--status-fault)",
};

const MAX_RESULTS = 50;

export function StationSearchCombobox({ stations, onSelect }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  const allMatches = useMemo(() => {
    const q = query.trim();
    if (!q) return [];
    // Match on name, operator, AND address (city/district/state) — a search
    // like "tiruchirapalli" or "tamil nadu" should surface every station in
    // that area, not just ones whose own name happens to mention it.
    return stations.filter((s) =>
      matchesPlaceQuery(`${s.name} ${s.operator} ${s.address ?? ""}`, q),
    );
  }, [stations, query]);

  const results = allMatches.slice(0, MAX_RESULTS);

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery("");
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          className="glass-sm flex w-full items-center gap-2 rounded-xl px-4 py-2.5 text-left font-sans text-sm text-muted-foreground transition-colors hover:bg-secondary sm:w-96"
        >
          <Search className="h-4 w-4 shrink-0" />
          Search {stations.length.toLocaleString()} stations by name, operator, or place…
        </button>
      </PopoverTrigger>
      <PopoverContent
        className="w-[var(--radix-popover-trigger-width)] rounded-xl p-0"
        align="start"
      >
        <Command shouldFilter={false}>
          <CommandInput
            placeholder="Station name, operator, city, district, or state…"
            value={query}
            onValueChange={setQuery}
            className="font-sans"
          />
          <CommandList>
            {query.trim() === "" && (
              <div className="px-3 py-6 text-center font-sans text-xs text-muted-foreground">
                Start typing to search {stations.length.toLocaleString()} stations…
              </div>
            )}
            {query.trim() !== "" && results.length === 0 && (
              <CommandEmpty>No matching stations.</CommandEmpty>
            )}
            {results.length > 0 && (
              <CommandGroup
                heading={
                  allMatches.length > results.length
                    ? `Stations (showing ${results.length} of ${allMatches.length})`
                    : `Stations (${allMatches.length})`
                }
              >
                {results.map((s) => (
                  <CommandItem
                    key={s.id}
                    value={s.id}
                    onSelect={() => {
                      onSelect(s);
                      setOpen(false);
                      setQuery("");
                    }}
                    className="flex items-center gap-2"
                  >
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: STATUS_DOT[s.currentStatus] }}
                      aria-hidden
                    />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate font-sans text-sm font-medium">{s.name}</span>
                      <span className="truncate font-sans text-xs text-muted-foreground">
                        {s.operator} ·{" "}
                        {s.connectors && s.connectors.length > 0
                          ? s.connectors.map((c) => c.connectorType).join(", ")
                          : s.connectorType || "Unknown"}
                        {s.address ? ` · ${s.address}` : ""}
                      </span>
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
