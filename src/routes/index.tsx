import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Bike, Car, MapPin, Sparkles, Zap } from "lucide-react";
import { TopNavbar } from "@/components/ev/TopNavbar";
import { fetchStations } from "@/lib/api";

export const Route = createFileRoute("/")({
  component: LandingPage,
});

const STATUS_BADGES = [
  { label: "Available", color: "var(--status-available)" },
  { label: "Charging", color: "var(--status-charging)" },
  { label: "Fault / Offline", color: "var(--status-fault)" },
];

function LandingPage() {
  const { data: stations = [] } = useQuery({
    queryKey: ["stations"],
    queryFn: fetchStations,
    staleTime: 60_000,
  });
  const stationCount = stations.length;

  return (
    <div className="min-h-screen text-foreground">
      <TopNavbar activeView="home" />

      {/* Hero */}
      <section className="relative overflow-hidden px-4 py-16 sm:py-24">
        <div
          className="pointer-events-none absolute inset-0 -z-10"
          aria-hidden
          style={{
            backgroundImage:
              "radial-gradient(circle at 20% 15%, oklch(0.72 0.19 290 / 18%), transparent 45%), radial-gradient(circle at 80% 10%, oklch(0.78 0.18 155 / 14%), transparent 40%)",
          }}
        />

        <div className="mx-auto max-w-3xl text-center">
          <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-4 py-1.5 font-sans text-xs font-semibold uppercase tracking-wide text-primary">
            <Sparkles className="h-3.5 w-3.5" />
            Live network · Real station data
          </div>

          <h1 className="font-display text-4xl font-bold tracking-tight sm:text-5xl md:text-6xl">
            Find Charging
            <span className="text-gradient block py-1">Anywhere in India</span>
          </h1>

          <p className="mx-auto mt-5 max-w-xl font-sans text-base text-muted-foreground sm:text-lg">
            Live map and range-aware trip planning across{" "}
            {stationCount > 0 ? stationCount.toLocaleString() : "1,846"} real EV charging stations —
            sourced from Open Charge Map, with live status and crowdsourced reports.
          </p>

          <ul className="mt-8 flex flex-wrap items-center justify-center gap-3">
            {STATUS_BADGES.map((s) => (
              <li
                key={s.label}
                className="flex items-center gap-2 rounded-full border border-border bg-card px-4 py-2 font-sans text-xs font-medium text-foreground"
              >
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: s.color, boxShadow: `0 0 8px 1px ${s.color}` }}
                  aria-hidden
                />
                {s.label}
              </li>
            ))}
          </ul>

          <div className="mx-auto mt-10 grid max-w-lg grid-cols-2 gap-4">
            <div className="card-hover rounded-2xl border border-border bg-card p-5 text-left shadow-lg shadow-black/20">
              <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-lg bg-primary/15 text-primary">
                <MapPin className="h-5 w-5" />
              </div>
              <p className="font-display text-xl font-bold">
                {stationCount > 0 ? stationCount.toLocaleString() : "1,846"}
              </p>
              <p className="font-sans text-xs text-muted-foreground">Real stations across India</p>
            </div>
            <div className="card-hover rounded-2xl border border-border bg-card p-5 text-left shadow-lg shadow-black/20">
              <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-lg bg-[oklch(0.78_0.18_155/15%)] text-[oklch(0.78_0.18_155)]">
                <Zap className="h-5 w-5" />
              </div>
              <p className="font-display text-xl font-bold">Live</p>
              <p className="font-sans text-xs text-muted-foreground">
                Status updates &amp; reports
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Action cards */}
      <section className="px-4 pb-20">
        <div className="mx-auto max-w-4xl">
          <div className="mb-10 text-center">
            <h2 className="font-display text-2xl font-bold sm:text-3xl">
              Where do you want to start?
            </h2>
            <p className="mt-2 font-sans text-sm text-muted-foreground">
              Choose one of the options below to get going
            </p>
          </div>

          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            <ActionCard
              to="/map"
              icon={<MapPin className="h-6 w-6" />}
              iconColorVar="var(--primary)"
              title="Live Map"
              description="Browse every real charging station across India with live status, search, and filters."
            />
            <ActionCard
              to="/planner"
              search={{ vehicle: "car" }}
              icon={<Car className="h-6 w-6" />}
              iconColorVar="var(--status-available)"
              title="EV Car Trip Planner"
              description="Plan a car road trip with range-aware charging stops, and download an offline PDF."
            />
            <ActionCard
              to="/planner"
              search={{ vehicle: "bike" }}
              icon={<Bike className="h-6 w-6" />}
              iconColorVar="oklch(0.78 0.16 60)"
              title="EV Bike Trip Planner"
              description="Plan a two-wheeler trip with range and speed assumptions suited to EV bikes & scooters."
            />
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-border px-4 py-12">
        <div className="mx-auto grid max-w-4xl grid-cols-1 gap-8 sm:grid-cols-3">
          <div>
            <p className="text-gradient font-display text-lg font-bold">EV Informatics</p>
            <p className="mt-2 font-sans text-xs text-muted-foreground">
              Live charging map &amp; trip planner for India's EV network.
            </p>
          </div>
          <div>
            <h4 className="font-sans text-xs font-bold uppercase tracking-wide text-muted-foreground">
              Coverage
            </h4>
            <ul className="mt-3 space-y-1.5 font-sans text-sm text-foreground">
              <li>India-wide · every state &amp; UT</li>
              <li>{stationCount > 0 ? stationCount.toLocaleString() : "1,900+"} real stations</li>
              <li>Sourced from Open Charge Map</li>
            </ul>
          </div>
          <div>
            <h4 className="font-sans text-xs font-bold uppercase tracking-wide text-muted-foreground">
              Key benefits
            </h4>
            <ul className="mt-3 space-y-1.5 font-sans text-sm text-foreground">
              <li>Live status &amp; crowdsourced reports</li>
              <li>Real driving directions (OSRM)</li>
              <li>Offline journey PDF export</li>
            </ul>
          </div>
        </div>
        <p className="mx-auto mt-10 max-w-4xl text-center font-display text-sm italic text-muted-foreground">
          "Every charge point mapped is one less worry on the road."
        </p>
      </footer>
    </div>
  );
}

function ActionCard({
  to,
  search,
  icon,
  iconColorVar,
  title,
  description,
}: {
  to: string;
  search?: Record<string, string>;
  icon: React.ReactNode;
  iconColorVar: string;
  title: string;
  description: string;
}) {
  return (
    <Link
      to={to}
      search={search}
      className="card-hover group flex flex-col rounded-2xl border border-border bg-card p-6 shadow-lg shadow-black/20 transition-colors hover:border-[var(--icon-color)]"
      style={{ "--icon-color": iconColorVar } as React.CSSProperties}
    >
      <div className="mb-4 flex items-center justify-between">
        <div
          className="flex h-11 w-11 items-center justify-center rounded-xl"
          style={{
            backgroundColor: `color-mix(in oklch, ${iconColorVar} 18%, transparent)`,
            color: iconColorVar,
          }}
        >
          {icon}
        </div>
        <ArrowRight className="h-5 w-5 text-muted-foreground transition-transform group-hover:translate-x-1 group-hover:text-foreground" />
      </div>
      <h3 className="font-display text-lg font-bold">{title}</h3>
      <p className="mt-1.5 font-sans text-sm text-muted-foreground">{description}</p>
    </Link>
  );
}
