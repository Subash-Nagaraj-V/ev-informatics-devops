// Placeholder "logo" badges — a colored initials chip per operator, since we
// don't have real brand marks. A handful of recognizable Indian charging
// networks get curated colors/initials; anything else gets a deterministic
// (hash-based) color and generic initials, so every real operator in the
// dataset still renders something distinct and stable across reloads.

interface OperatorBadge {
  initials: string;
  color: string;
}

const CURATED: Record<string, OperatorBadge> = {
  "Tata Power": { initials: "TP", color: "#1e40af" },
  "Jio-bp": { initials: "JB", color: "#0d9488" },
  "JIO BP Pulse": { initials: "JB", color: "#0d9488" },
  Zeon: { initials: "Z", color: "#7c3aed" },
  "Zeon Charging": { initials: "Z", color: "#7c3aed" },
  "Ather Grid": { initials: "AG", color: "#0891b2" },
  "Ather Grid Point": { initials: "AG", color: "#0891b2" },
  Statiq: { initials: "ST", color: "#ea580c" },
  Chargezone: { initials: "CZ", color: "#65a30d" },
  ChargeMod: { initials: "CM", color: "#be185d" },
  "Shell Recharge": { initials: "SR", color: "#ca8a04" },
  "Charge_iN by Mahindra": { initials: "CM", color: "#dc2626" },
  "Bolt.Earth": { initials: "BE", color: "#4338ca" },
  Independent: { initials: "IN", color: "#52525b" },
};

function hashHue(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) hash = (hash << 5) - hash + str.charCodeAt(i);
  return Math.abs(hash) % 360;
}

function genericInitials(operator: string): string {
  const parts = operator.split(/[\s/_-]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return "EV";
}

export function getOperatorBadge(operator: string): OperatorBadge {
  if (CURATED[operator]) return CURATED[operator];
  return {
    initials: genericInitials(operator),
    color: `hsl(${hashHue(operator)}, 62%, 42%)`,
  };
}
