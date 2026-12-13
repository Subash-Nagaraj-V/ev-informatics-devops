import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, Car, FileDown, MapPin, MessageSquareText, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TopNavbar } from "@/components/ev/TopNavbar";

export const Route = createFileRoute("/")({
  component: LandingPage,
});

const FEATURES = [
  {
    icon: MapPin,
    title: "Real stations",
    description: "From Open Charge Map",
  },
  {
    icon: Zap,
    title: "Simulated live status",
    description: "Clearly labeled estimates",
  },
  {
    icon: MessageSquareText,
    title: "Crowdsourced reports",
    description: "Community updates",
  },
  {
    icon: Car,
    title: "Range-aware planner",
    description: "Safety-audited legs",
  },
  {
    icon: FileDown,
    title: "Offline journey PDF",
    description: "Save your trip plan",
  },
];

function LandingPage() {
  return (
    <div className="min-h-screen text-foreground">
      <TopNavbar activeView="home" />

      <main>
        <section className="relative overflow-hidden px-4 pb-6 pt-7 sm:py-24">
          <div
            className="pointer-events-none absolute inset-0 -z-10"
            aria-hidden
            style={{
              backgroundImage:
                "radial-gradient(circle at 20% 15%, oklch(0.72 0.19 290 / 18%), transparent 45%), radial-gradient(circle at 80% 10%, oklch(0.78 0.18 155 / 14%), transparent 40%)",
            }}
          />

          <div className="mx-auto max-w-4xl text-center">
            <p className="mb-3 inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3 py-1.5 font-sans text-[11px] font-semibold uppercase tracking-wide text-primary sm:mb-5 sm:px-4 sm:text-xs">
              <Zap className="h-3.5 w-3.5" />
              EV Informatics · India charging guide
            </p>

            <h1 className="font-display text-3xl font-bold leading-tight tracking-tight sm:text-5xl md:text-6xl">
              Find EV chargers
              <span className="text-gradient block">across India and plan the trip</span>
            </h1>

            <p className="mx-auto mt-3 max-w-2xl font-sans text-sm text-muted-foreground sm:mt-5 sm:text-lg">
              Explore real charging stations, compare simulated live status, and find a route that
              fits your range.
            </p>

            <div className="mx-auto mt-5 flex w-full max-w-lg flex-col gap-3 sm:mt-8 sm:flex-row">
              <Button asChild size="lg" className="h-12 w-full rounded-xl sm:flex-1">
                <Link to="/map">
                  <MapPin className="h-4 w-4" />
                  Open live map
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
              <Button
                asChild
                size="lg"
                variant="outline"
                className="h-12 w-full rounded-xl border-primary/40 bg-card/60 sm:flex-1"
              >
                <Link to="/planner">
                  <Car className="h-4 w-4" />
                  Plan a trip
                </Link>
              </Button>
            </div>
          </div>
        </section>

        <section className="px-4 pb-8 pt-2 sm:pb-16 sm:pt-4">
          <div className="mx-auto max-w-6xl">
            <h2 className="sr-only">What you can do with EV Informatics</h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-5">
              {FEATURES.map(({ icon: Icon, title, description }) => (
                <div
                  key={title}
                  className="rounded-xl border border-border bg-card/80 p-3 shadow-lg shadow-black/10 sm:rounded-2xl sm:p-4"
                >
                  <div className="mb-2 flex h-8 w-8 items-center justify-center rounded-lg bg-primary/15 text-primary">
                    <Icon className="h-4 w-4" />
                  </div>
                  <h3 className="font-display text-xs font-bold sm:text-sm">{title}</h3>
                  <p className="mt-1 truncate font-sans text-[11px] text-muted-foreground sm:text-xs">
                    {description}
                  </p>
                </div>
              ))}
            </div>
            <p className="mt-4 text-center font-sans text-[11px] text-muted-foreground sm:mt-6 sm:text-xs">
              Station data from Open Charge Map · Status is simulated, with crowdsourced reports.
            </p>
          </div>
        </section>
      </main>
    </div>
  );
}
