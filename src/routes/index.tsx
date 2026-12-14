import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, Car, MapPin } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { fetchMeta } from "@/lib/api";

export const Route = createFileRoute("/")({
  component: LandingPage,
});

function LandingNavbar() {
  return (
    <header className="relative z-30 flex h-14 shrink-0 items-center justify-between border-b border-border bg-card px-3 sm:h-16 sm:px-6">
      <Link to="/" className="flex min-w-0 items-center gap-2 sm:gap-3">
        <img
          src="/icons/icon-192.png"
          width={32}
          height={32}
          alt="EV Informatics logo"
          className="h-8 w-8 shrink-0 rounded-xl shadow-md shadow-primary/20 sm:h-9 sm:w-9"
        />
        <span className="hidden truncate font-display text-lg font-bold tracking-tight text-primary sm:inline">
          EV Informatics
        </span>
      </Link>
      <nav className="flex shrink-0 items-center gap-1 sm:gap-2">
        <Link
          to="/map"
          className="whitespace-nowrap rounded-full px-3 py-1.5 font-sans text-[13px] font-semibold text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground sm:px-4 sm:py-2 sm:text-sm"
        >
          Live Map
        </Link>
        <Link
          to="/planner"
          className="whitespace-nowrap rounded-full px-3 py-1.5 font-sans text-[13px] font-semibold text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground sm:px-4 sm:py-2 sm:text-sm"
        >
          Trip Planner
        </Link>
      </nav>
    </header>
  );
}

const PRODUCT_VIEWS = [
  {
    title: "Every station on one map",
    description:
      "Browse charging stations across India on a single map. Each listing includes its operator and connector details.",
    image: "/screens/map-desktop.jpg",
    width: 1200,
    height: 760,
    alt: "Live EV charging station map centered on India with real station markers.",
  },
  {
    title: "A plan that respects your range",
    description:
      "Set your vehicle range and see the route split into charging legs. The planner uses an 85% safety margin when it chooses stops.",
    image: "/screens/planner-mobile.jpg",
    width: 390,
    height: 844,
    alt: "Mobile EV trip planner showing the Vellore to Tiruchirappalli route, charging stops, and trip legs.",
  },
  {
    title: "Honest about gaps",
    description:
      "When no charger is in reach, the planner flags the leg instead of hiding it. You can see which stretches exceed your vehicle's range.",
    image: "/screens/planner-gap-desktop.jpg",
    width: 1200,
    height: 760,
    alt: "EV route planner showing a High Risk warning and legs that exceed the vehicle range.",
  },
];

function LandingPage() {
  const { data: meta, isLoading } = useQuery({
    queryKey: ["meta"],
    queryFn: fetchMeta,
    staleTime: 60_000,
    retry: false,
  });

  return (
    <div className="min-h-screen text-foreground [&_a:focus-visible]:outline [&_a:focus-visible]:outline-2 [&_a:focus-visible]:outline-offset-2 [&_a:focus-visible]:outline-ring [&_button:focus-visible]:outline [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-offset-2 [&_button:focus-visible]:outline-ring">
      <LandingNavbar />

      <main>
        <section className="px-4 pb-10 pt-6 sm:pb-16 sm:pt-12">
          <div className="mx-auto grid max-w-6xl items-center gap-8 md:grid-cols-2 md:gap-10">
            <div className="min-w-0">
              <h1 className="font-display text-[2rem] font-bold leading-[1.12] tracking-tight sm:text-5xl">
                <span className="block">Find EV chargers</span>
                <span className="block text-primary">across India and plan the trip</span>
              </h1>
              <p className="mt-4 max-w-xl font-sans text-sm leading-6 text-muted-foreground sm:mt-5 sm:text-base">
                Find real charging stations, check simulated live status, and plan a route around
                your vehicle&apos;s range.
              </p>
              <div className="mt-5 flex w-full max-w-lg gap-3 sm:mt-7">
                <Button asChild size="lg" className="h-12 min-w-0 flex-1 rounded-xl px-2 sm:px-4">
                  <Link to="/map">
                    <MapPin className="h-4 w-4 shrink-0" />
                    <span className="whitespace-nowrap">Open live map</span>
                    <ArrowRight className="h-4 w-4 shrink-0" />
                  </Link>
                </Button>
                <Button
                  asChild
                  size="lg"
                  variant="outline"
                  className="h-12 min-w-0 flex-1 rounded-xl border-primary/40 bg-card px-2 sm:px-4"
                >
                  <Link to="/planner">
                    <Car className="h-4 w-4 shrink-0" />
                    <span className="whitespace-nowrap">Plan a trip</span>
                  </Link>
                </Button>
              </div>
            </div>

            <img
              src="/screens/hero.jpg"
              width={1800}
              height={800}
              alt="Trip results for Vellore to Tiruchirappalli with range-aware route legs beside part of the live map."
              className="h-auto w-full max-w-full min-w-0 rounded-xl border border-border bg-card shadow-lg shadow-foreground/10 md:w-[30rem] md:justify-self-end"
            />
          </div>
        </section>

        {(isLoading || meta) && (
          <section
            aria-labelledby="numbers-title"
            className="border-y border-border bg-card px-4 py-6 sm:py-8"
          >
            <div className="mx-auto max-w-6xl">
              <h2 id="numbers-title" className="font-display text-lg font-bold sm:text-xl">
                By the numbers
              </h2>
              {isLoading ? (
                <div
                  aria-label="Loading station data"
                  className="mt-4 grid grid-cols-3 gap-3 sm:gap-6"
                >
                  {["stations", "operators", "connectors"].map((item) => (
                    <div key={item} className="space-y-2">
                      <div className="h-8 w-20 animate-pulse rounded bg-secondary motion-reduce:animate-none sm:w-28" />
                      <div className="h-3 w-16 animate-pulse rounded bg-secondary motion-reduce:animate-none" />
                    </div>
                  ))}
                </div>
              ) : meta ? (
                <dl className="mt-4 grid grid-cols-3 gap-3 sm:gap-6">
                  <div>
                    <dd
                      data-testid="station-count"
                      className="font-mono text-2xl font-semibold sm:text-3xl"
                    >
                      {meta.totalStations?.toLocaleString() ?? "—"}
                    </dd>
                    <dt className="mt-1 font-sans text-xs text-muted-foreground sm:text-sm">
                      Stations
                    </dt>
                  </div>
                  <div>
                    <dd className="font-mono text-2xl font-semibold sm:text-3xl">
                      {meta.operators.length.toLocaleString()}
                    </dd>
                    <dt className="mt-1 font-sans text-xs text-muted-foreground sm:text-sm">
                      Operators
                    </dt>
                  </div>
                  <div>
                    <dd className="font-mono text-2xl font-semibold sm:text-3xl">
                      {meta.connectors.length.toLocaleString()}
                    </dd>
                    <dt className="mt-1 font-sans text-xs text-muted-foreground sm:text-sm">
                      Connector types
                    </dt>
                  </div>
                </dl>
              ) : null}
            </div>
          </section>
        )}

        <section aria-labelledby="what-title" className="px-4 py-12 sm:py-16">
          <div className="mx-auto max-w-6xl">
            <h2
              id="what-title"
              className="mb-8 font-display text-2xl font-bold sm:mb-10 sm:text-3xl"
            >
              What it does
            </h2>
            <div className="space-y-12 sm:space-y-16">
              {PRODUCT_VIEWS.map((view, index) => (
                <article
                  key={view.title}
                  className="grid min-w-0 items-center gap-5 md:grid-cols-2 md:gap-10"
                >
                  <div className={`min-w-0 ${index === 1 ? "md:order-2" : ""}`}>
                    <h3 className="font-display text-xl font-bold sm:text-2xl">{view.title}</h3>
                    <p className="mt-3 max-w-lg font-sans text-sm leading-6 text-muted-foreground sm:text-base">
                      {view.description}
                    </p>
                  </div>
                  <img
                    src={view.image}
                    width={view.width}
                    height={view.height}
                    alt={view.alt}
                    loading="lazy"
                    className={
                      index === 1
                        ? "mx-auto h-auto w-full max-w-[16.25rem] min-w-0 rounded-xl border border-border bg-card md:order-1 md:justify-self-center"
                        : "h-auto w-full max-w-full min-w-0 rounded-xl border border-border bg-card shadow-lg shadow-foreground/10"
                    }
                  />
                </article>
              ))}
            </div>
          </div>
        </section>

        <section
          aria-labelledby="how-title"
          className="border-y border-border bg-card px-4 py-10 sm:py-12"
        >
          <div className="mx-auto max-w-6xl">
            <h2 id="how-title" className="font-display text-2xl font-bold sm:text-3xl">
              How it works
            </h2>
            <ol className="mt-6 grid gap-5 sm:grid-cols-3 sm:gap-8">
              <li className="flex gap-4">
                <span className="font-mono text-xl font-semibold text-primary">01</span>
                <p className="font-sans text-sm leading-6 text-muted-foreground">
                  Search the map and check stations along your route.
                </p>
              </li>
              <li className="flex gap-4">
                <span className="font-mono text-xl font-semibold text-primary">02</span>
                <p className="font-sans text-sm leading-6 text-muted-foreground">
                  Enter your start, destination, and vehicle range.
                </p>
              </li>
              <li className="flex gap-4">
                <span className="font-mono text-xl font-semibold text-primary">03</span>
                <p className="font-sans text-sm leading-6 text-muted-foreground">
                  Review each leg, suggested stops, and any range gaps.
                </p>
              </li>
            </ol>
          </div>
        </section>

        <section aria-labelledby="data-title" className="px-4 py-10 sm:py-12">
          <div className="mx-auto max-w-6xl">
            <h2 id="data-title" className="font-display text-xl font-bold sm:text-2xl">
              About the data
            </h2>
            <p className="mt-3 max-w-3xl font-sans text-sm leading-6 text-muted-foreground sm:text-base">
              Station data comes from Open Charge Map (CC BY 4.0). Status is simulated unless a
              driver reports it. This dataset is a subset of India&apos;s charging stations.{" "}
              <Link to="/map" className="font-semibold text-primary underline underline-offset-4">
                Explore the map
              </Link>
              .
            </p>
          </div>
        </section>
      </main>

      <footer className="border-t border-border bg-card px-4 py-5">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 font-sans text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <p>Station data © Open Charge Map (CC BY 4.0). Map data © OpenStreetMap contributors.</p>
          <p>Final-year project</p>
        </div>
      </footer>
    </div>
  );
}
