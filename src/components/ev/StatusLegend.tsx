const ITEMS = [
  { label: "Available", color: "var(--status-available)" },
  { label: "Charging", color: "var(--status-charging)" },
  { label: "Fault / Offline", color: "var(--status-fault)" },
];

export function StatusLegend() {
  return (
    <ul className="flex flex-wrap items-center gap-4">
      {ITEMS.map((item) => (
        <li
          key={item.label}
          className="flex items-center gap-1.5 font-sans text-xs text-muted-foreground"
        >
          <span
            className="inline-block h-2.5 w-2.5 rounded-full"
            style={{ backgroundColor: item.color, boxShadow: `0 0 8px 1px ${item.color}` }}
            aria-hidden
          />
          {item.label}
        </li>
      ))}
    </ul>
  );
}
