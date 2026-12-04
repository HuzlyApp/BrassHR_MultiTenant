export function ApplicationMatchStatusBadge({ band, deep }: { band: "strong" | "review" | "low" | null; deep: boolean }) {
  if (!band) return <span className="text-xs text-[#64748B]">Not assessed</span>;
  const color = band === "strong" ? "text-[#16A34A]" : band === "review" ? "text-[#2563EB]" : "text-[#EA580C]";
  return <div className="inline-flex flex-col items-center text-center" title={deep ? "Deep Match result" : "Preliminary Quick Match result. Deep Match has not been run."}>
    <span className={`text-xs font-bold tracking-wider ${color}`}>{band === "strong" ? "STRONG" : band === "low" ? "LOW MATCH" : "REVIEW"}</span>
    <span className="text-[10px] text-[#64748B]">{deep ? "Deep Match" : "Preliminary"}</span>
  </div>;
}
