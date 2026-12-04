import { Link } from "@tanstack/react-router";
import { cn } from "@/lib/utils";

interface Props {
  activeView: "home" | "map" | "planner";
}

export function TopNavbar({ activeView }: Props) {
  return (
    <header className="relative z-30 flex h-14 shrink-0 items-center justify-between border-b border-border bg-card px-3 sm:h-16 sm:px-6">
      <Link to="/" className="flex min-w-0 items-center gap-2 sm:gap-3">
        <img
          src="/icons/icon-192.png"
          alt="EV Informatics logo"
          className="h-8 w-8 shrink-0 rounded-xl shadow-md shadow-primary/20 sm:h-9 sm:w-9"
        />
        <span className="text-gradient hidden truncate font-display text-lg font-bold tracking-tight sm:inline">
          EV Informatics
        </span>
      </Link>
      <nav className="flex shrink-0 items-center gap-1 sm:gap-2">
        <ViewTab to="/map" active={activeView === "map"}>
          Live Map
        </ViewTab>
        <ViewTab to="/planner" active={activeView === "planner"}>
          Trip Planner
        </ViewTab>
      </nav>
    </header>
  );
}

function ViewTab({
  to,
  active,
  children,
}: {
  to: string;
  active: boolean;
  children: React.ReactNode;
}) {
  return (
    <Link
      to={to}
      className={cn(
        "whitespace-nowrap rounded-full px-3 py-1.5 font-sans text-[13px] font-semibold transition-colors sm:px-4 sm:py-2 sm:text-sm",
        active
          ? "bg-primary/15 text-primary"
          : "text-muted-foreground hover:bg-secondary hover:text-foreground",
      )}
    >
      {children}
    </Link>
  );
}
