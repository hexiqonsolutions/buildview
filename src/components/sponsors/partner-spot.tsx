/* eslint-disable @next/next/no-img-element -- sponsor images come from the public sponsors bucket */
import { ArrowUpRight } from "lucide-react";
import { cn } from "@/lib/utils";
import type { PartnerAd } from "@/lib/sponsors/types";

type Variant = "band" | "line" | "card" | "footer";

/**
 * One partner spot. Always labelled "Partner", never styled as BuildView advice.
 * Links go through BuildView's own click counter.
 */
export function PartnerSpot({
  ad,
  variant,
  className,
  onClose,
}: {
  ad: PartnerAd;
  variant: Variant;
  className?: string;
  onClose?: () => void;
}) {
  if (variant === "footer") {
    return (
      <span className={cn("inline-flex items-center gap-1.5", className)}>
        <span className="uppercase tracking-wider">Partner</span>
        {ad.logoUrl ? <img src={ad.logoUrl} alt={ad.brand} className="h-3.5 w-auto object-contain" /> : null}
        <span className="font-medium">{ad.brand}</span>
      </span>
    );
  }

  const size = variant === "band" ? "lg" : variant === "card" ? "lg" : "md";

  const eyebrow = (
    <div className="flex flex-wrap items-center gap-2">
      <span className="rounded-full bg-slate-900 px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.14em] text-white dark:bg-white dark:text-slate-900">
        Partner
      </span>
      <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
        {variant === "band" ? "Presented by " : ""}
        <span className="text-slate-700 dark:text-slate-200">{ad.brand}</span>
      </span>
    </div>
  );

  const logoTile = (
    <div
      className={cn(
        "grid shrink-0 place-items-center rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-700",
        size === "lg" ? "h-20 w-36 p-3 sm:h-24 sm:w-44" : "h-14 w-28 p-2.5"
      )}
    >
      {ad.logoUrl ? (
        <img src={ad.logoUrl} alt={ad.brand} className="max-h-full max-w-full object-contain" loading="lazy" />
      ) : (
        <span className="text-center text-sm font-bold leading-tight text-slate-800">{ad.brand}</span>
      )}
    </div>
  );

  const cta = ad.href ? (
    <a
      href={ad.href}
      target="_blank"
      rel="noopener noreferrer sponsored"
      className={cn(
        "group inline-flex shrink-0 items-center justify-center gap-2 rounded-full bg-slate-900 font-semibold text-white shadow-sm transition-colors hover:bg-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-500 focus-visible:ring-offset-2 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200",
        size === "lg" ? "h-12 px-6 text-sm" : "h-10 px-5 text-sm"
      )}
    >
      {ad.ctaLabel || "Learn more"}
      <ArrowUpRight
        className="h-4 w-4 transition-transform motion-safe:group-hover:-translate-y-0.5 motion-safe:group-hover:translate-x-0.5"
        aria-hidden
      />
    </a>
  ) : null;

  const glow = (
    <>
      <div aria-hidden className="pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full bg-lime-200/50 blur-3xl dark:bg-lime-500/10" />
      <div aria-hidden className="pointer-events-none absolute -bottom-24 left-1/3 h-48 w-48 rounded-full bg-sky-100/70 blur-3xl dark:bg-sky-500/10" />
    </>
  );

  if (variant === "card") {
    return (
      <aside
        aria-label={`Partner: ${ad.brand}`}
        className={cn(
          "relative overflow-hidden rounded-3xl border border-slate-200 bg-gradient-to-br from-white via-white to-lime-50/60 shadow-sm dark:border-slate-800 dark:from-slate-900 dark:via-slate-900 dark:to-slate-900",
          className
        )}
      >
        {glow}
        <div className="relative flex flex-col sm:flex-row">
          {ad.imageUrl ? (
            <img src={ad.imageUrl} alt="" className="h-48 w-full object-cover sm:h-auto sm:w-72" loading="lazy" />
          ) : null}
          <div className="flex flex-1 flex-col gap-5 p-6 sm:flex-row sm:items-center sm:p-8">
            {logoTile}
            <div className="min-w-0 flex-1 space-y-2">
              {eyebrow}
              <p className="text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl dark:text-white">{ad.headline}</p>
              {ad.body ? <p className="text-sm text-slate-600 sm:text-base dark:text-slate-400">{ad.body}</p> : null}
            </div>
            {cta}
          </div>
        </div>
      </aside>
    );
  }

  // band (Compare, tier 1) and line (checklist, reports, website, shared tour)
  return (
    <aside
      aria-label={`Partner: ${ad.brand}`}
      className={cn(
        "relative overflow-hidden rounded-2xl border border-slate-200 bg-gradient-to-r from-white via-white to-lime-50/70 shadow-sm dark:border-slate-800 dark:from-slate-900 dark:via-slate-900 dark:to-slate-900",
        className
      )}
    >
      {glow}
      <div aria-hidden className="absolute inset-y-0 left-0 w-1 bg-gradient-to-b from-lime-400 to-lime-600" />
      <div
        className={cn(
          "relative flex flex-col gap-4 sm:flex-row sm:items-center",
          variant === "band" ? "p-5 sm:gap-6 sm:p-6 sm:pl-7" : "p-4 sm:gap-5 sm:pl-6"
        )}
      >
        {logoTile}
        <div className="min-w-0 flex-1 space-y-1.5">
          {eyebrow}
          <p
            className={cn(
              "font-semibold tracking-tight text-slate-900 dark:text-white",
              variant === "band" ? "text-lg sm:text-xl" : "text-base sm:text-lg"
            )}
          >
            {ad.headline}
          </p>
          {ad.body ? <p className="text-sm text-slate-600 dark:text-slate-400">{ad.body}</p> : null}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {cta}
          {onClose ? (
            <button
              type="button"
              onClick={onClose}
              className="min-h-10 rounded-full px-3 text-xs font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
            >
              Hide for 30 days
            </button>
          ) : null}
        </div>
      </div>
    </aside>
  );
}
