import Image from "next/image";

export function AppLogo({ compact = false, inverse = false }: { compact?: boolean; inverse?: boolean }) {
  const size = compact ? 34 : 40;

  return (
    <div className="flex items-center gap-3">
      <Image src="/logo-v2.svg" alt={compact ? "Unicall Blue" : ""} width={size} height={size} className="shrink-0" />
      {!compact && (
        <span className={`text-xl font-bold leading-none tracking-tight ${inverse ? "text-white" : "text-ink"}`}>
          Unicall <span className={inverse ? "text-sky-200" : "text-brand-600"}>Blue</span>
        </span>
      )}
    </div>
  );
}
