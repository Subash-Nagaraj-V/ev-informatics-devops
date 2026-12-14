import type { ReportedStatus } from "./types";

interface Props {
  onReport: (status: ReportedStatus) => void;
  disabled?: boolean;
}

const OPTIONS: { value: ReportedStatus; label: string; bg: string }[] = [
  {
    value: "free",
    label: "Free",
    bg: "bg-status-available/10 hover:bg-status-available/20",
  },
  {
    value: "occupied",
    label: "Occupied",
    bg: "bg-status-charging/10 hover:bg-status-charging/20",
  },
  {
    value: "out_of_order",
    label: "Out of Order",
    bg: "bg-status-fault/10 hover:bg-status-fault/20",
  },
  { value: "offline", label: "Offline", bg: "bg-sky-100 hover:bg-sky-200" },
];

export function ReportStatusButtons({ onReport, disabled }: Props) {
  return (
    <div className="flex flex-wrap gap-2">
      {OPTIONS.map((o) => (
        <button
          key={o.value}
          onClick={() => onReport(o.value)}
          disabled={disabled}
          className={`rounded-lg ${o.bg} px-3 py-2 font-sans text-sm font-semibold text-foreground transition-colors disabled:pointer-events-none disabled:opacity-50`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
