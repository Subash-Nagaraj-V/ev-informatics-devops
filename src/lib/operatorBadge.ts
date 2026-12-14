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
  "Tata Power": { initials: "TP", color: "#DBEAFE" },
  "Jio-bp": { initials: "JB", color: "#CCFBF1" },
  "JIO BP Pulse": { initials: "JB", color: "#CCFBF1" },
  Zeon: { initials: "Z", color: "#EDE9FE" },
  "Zeon Charging": { initials: "Z", color: "#EDE9FE" },
  "Ather Grid": { initials: "AG", color: "#CFFAFE" },
  "Ather Grid Point": { initials: "AG", color: "#CFFAFE" },
  Statiq: { initials: "ST", color: "#FFEDD5" },
  Chargezone: { initials: "CZ", color: "#ECFCCB" },
  ChargeMod: { initials: "CM", color: "#FCE7F3" },
  "Shell Recharge": { initials: "SR", color: "#FEF3C7" },
  "Charge_iN by Mahindra": { initials: "CM", color: "#FEE2E2" },
  "Bolt.Earth": { initials: "BE", color: "#E0E7FF" },
  Independent: { initials: "IN", color: "#E5E7EB" },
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
    color: `hsl(${hashHue(operator)}, 45%, 88%)`,
  };
}
