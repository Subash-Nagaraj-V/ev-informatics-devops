import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, ChevronsUpDown, Loader2, MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { geocodePlace, type GeocodeResult } from "@/lib/api";

const MIN_QUERY_LENGTH = 2;
const DEBOUNCE_MS = 300;

interface Props {
  value: GeocodeResult | null;
  onChange: (place: GeocodeResult) => void;
  placeholder?: string;
  id?: string;
}

// Typing searches local city suggestions through the backend; explicit full
// searches use its Nominatim proxy. Selection is required: `value` only ever
// holds a place the user picked from the dropdown, never raw typed text.
export function PlaceCombobox({ value, onChange, placeholder = "Search a place…", id }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [searchMode, setSearchMode] = useState<"suggest" | "full">("suggest");

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query]);

  const trimmed = debouncedQuery.trim();
  const {
    data: results = [],
    isFetching,
    isError,
  } = useQuery({
    queryKey: ["geocode", trimmed, searchMode],
    queryFn: () =>
      searchMode === "suggest" ? geocodePlace(trimmed, "suggest") : geocodePlace(trimmed),
    enabled: open && trimmed.length >= MIN_QUERY_LENGTH,
    staleTime: 5 * 60 * 1000,
  });

  function searchAllPlaces() {
    setSearchMode("full");
    setDebouncedQuery(query);
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          // Always start from a blank search rather than the previously
          // selected label — searching the full disambiguated label (which
          // already includes district/state) tends to match worse than a
          // fresh short query.
          setQuery("");
          setDebouncedQuery("");
          setSearchMode("suggest");
        }
      }}
    >
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className="w-full justify-between rounded-xl border-border bg-background font-sans transition-colors hover:bg-secondary"
        >
          <span className="flex items-center gap-2 truncate">
            <MapPin className="h-4 w-4 shrink-0" />
            {value ? value.label : <span className="text-muted-foreground">{placeholder}</span>}
          </span>
          <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[var(--radix-popover-trigger-width)] rounded-xl p-0">
        <Command shouldFilter={false}>
          <CommandInput
            placeholder="Type at least 2 characters… (e.g. Trichy, Madurai)"
            value={query}
            onValueChange={(nextQuery) => {
              setQuery(nextQuery);
              setSearchMode("suggest");
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && query.trim().length >= MIN_QUERY_LENGTH) {
                event.preventDefault();
                event.stopPropagation();
                searchAllPlaces();
              }
            }}
            className="font-sans"
          />
          <CommandList>
            {trimmed.length < MIN_QUERY_LENGTH && (
              <div className="px-3 py-6 text-center font-sans text-xs text-muted-foreground">
                Keep typing to search places (min {MIN_QUERY_LENGTH} characters)…
              </div>
            )}
            {trimmed.length >= MIN_QUERY_LENGTH && isFetching && (
              <div className="flex items-center justify-center gap-2 px-3 py-6 font-sans text-xs text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Searching…
              </div>
            )}
            {trimmed.length >= MIN_QUERY_LENGTH && !isFetching && isError && (
              <div className="px-3 py-6 text-center font-sans text-xs text-destructive">
                Couldn&apos;t reach the place search. Please try again.
              </div>
            )}
            {trimmed.length >= MIN_QUERY_LENGTH &&
              !isFetching &&
              !isError &&
              results.length === 0 && <CommandEmpty>No places found.</CommandEmpty>}
            {results.length > 0 && (
              <CommandGroup heading="Places">
                {results.map((place, i) => {
                  const [primary, ...rest] = place.label.split(",");
                  const secondary = rest.join(",").trim();
                  const isSelected = value?.lat === place.lat && value?.lng === place.lng;
                  return (
                    <CommandItem
                      key={`${place.lat}-${place.lng}-${i}`}
                      value={`${place.label}-${i}`}
                      onSelect={() => {
                        onChange(place);
                        setOpen(false);
                      }}
                    >
                      <Check
                        className={cn(
                          "mr-2 h-4 w-4 shrink-0",
                          isSelected ? "opacity-100" : "opacity-0",
                        )}
                      />
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate font-sans text-sm font-medium">
                          {primary.trim()}
                        </span>
                        {secondary && (
                          <span className="truncate font-sans text-xs text-muted-foreground">
                            {secondary}
                          </span>
                        )}
                      </span>
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            )}
            {query.trim().length >= MIN_QUERY_LENGTH && (
              <div className="flex items-center justify-between gap-2 border-t border-border p-2">
                <span className="font-sans text-xs text-muted-foreground">
                  Press Enter to search all places
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={searchAllPlaces}
                  className="shrink-0 font-sans text-xs"
                >
                  Search places
                </Button>
              </div>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
