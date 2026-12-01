// CSS-only candle with a flickering flame and rising smoke. Decorative, so it
// is hidden from assistive technology. The cc-flicker and cc-smoke animations
// stop in Calm_Mode and under prefers-reduced-motion (globals.css).

interface CandleProps {
  /** Dim version for loading fallbacks. */
  dim?: boolean;
  className?: string;
}

export default function Candle({ dim = false, className = "" }: CandleProps) {
  return (
    <div
      aria-hidden="true"
      className={`relative mx-auto flex h-40 w-16 flex-col items-center justify-end ${
        dim ? "opacity-60" : ""
      } ${className}`}
    >
      {/* Smoke wisps */}
      <span
        className="cc-smoke absolute left-1/2 top-0 h-6 w-3 -translate-x-1/2 rounded-full bg-white/30 blur-sm"
        style={{ animationDelay: "0s" }}
      />
      <span
        className="cc-smoke absolute left-1/2 top-2 h-5 w-2 -translate-x-1/3 rounded-full bg-white/20 blur-sm"
        style={{ animationDelay: "1.6s" }}
      />
      {/* Flame */}
      <span
        className="cc-flicker mb-1 block h-8 w-4 rounded-[50%_50%_45%_45%/60%_60%_40%_40%]"
        style={{
          background: "radial-gradient(circle at 50% 70%, #fff6d5 0%, #ffd166 35%, #f4b942 60%, #e85d04 100%)",
          boxShadow: dim ? "0 0 12px #f4b94266" : "0 0 24px #f4b942aa",
        }}
      />
      {/* Wick */}
      <span className="block h-2 w-0.5 bg-neutral-800" />
      {/* Wax */}
      <span className="block h-20 w-10 rounded-t-md bg-[#ece6d9] shadow-inner" />
    </div>
  );
}
