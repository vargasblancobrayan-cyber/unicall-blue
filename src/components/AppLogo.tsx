import Image from "next/image";

export function AppLogo({ compact = false, inverse = false }: { compact?: boolean; inverse?: boolean }) {
  const size = compact ? 34 : 40;

  return (
    <div className="flex items-center gap-2.5">
      <Image src="/unicall-mark.svg" alt={compact ? "Unicall Blue" : ""} width={size} height={size} className="shrink-0" />
      {!compact && (
        <span className={`text-[1.2rem] font-bold leading-none tracking-[-0.055em] ${inverse ? "text-white" : "text-ink"}`}>
          Unicall <span className={inverse ? "text-[#a8d7e1]" : "text-[#315d78]"}>Blue</span>
        </span>
      )}
    </div>
  );
}
