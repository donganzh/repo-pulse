const num = new Intl.NumberFormat("en-US");

export function fmtInt(n: number): string {
  return num.format(n);
}

export function fmtHours(h: number | null): string {
  return h === null ? "—" : num.format(h);
}

export function fmtPct(ratio: number): string {
  return `${Math.round(ratio * 100)}%`;
}

export function fmtValue(v: unknown): string {
  if (typeof v === "number") return num.format(v);
  if (typeof v === "string") return v;
  if (typeof v === "boolean") return String(v);
  if (v === null) return "null";
  return "—";
}
