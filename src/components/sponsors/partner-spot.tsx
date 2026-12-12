/* eslint-disable @next/next/no-img-element -- sponsor images come from the public sponsors bucket */
import { ArrowUpRight } from "lucide-react";
import { cn } from "@/lib/utils";
import type { PartnerAd } from "@/lib/sponsors/types";

type Variant = "band" | "line" | "card" | "footer";

/**
 * One partner spot. Always labelled "Partner", never styled as BuildView advice,
 * no animation. Links go through BuildView's own click counter.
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
  const label = (
    <span className="shrink-0 rounded border border-slate-300 px-1.5 py-px text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-600 dark:text-slate-400">
      Partner
    </span>
  );
  const logo = ad.logoUrl ? (
    <img src={ad.logoUrl} alt={ad.brand} className="h-6 w-auto max-w-[96px] shrink-0 object-contain" loading="lazy" />
  ) : (
    <span className="shrink-0 text-sm font-semibold text-slate-800 dark:text-slate-100">{ad.brand}</span>
  );
  const link = ad.href ? (
    <a
      href={ad.href}
      target="_blank"
      rel="noopener noreferrer sponsored"
      className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-slate-700 underline-offset-4 hover:underline dark:text-slate-200"
    >
      {ad.ctaLabel || "Learn more"}
      <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
    </a>
  ) : null;

  if (variant === "footer") {
    return (
      <span className={cn("inline-flex items-center gap-1.5", className)}>
        <span className="uppercase tracking-wider">Partner</span>
        {ad.logoUrl ? <img src={ad.logoUrl} alt={ad.brand} className="h-3 w-auto object-contain" /> : null}
        <span>{ad.brand}</span>
      </span>
    );
  }

  if (variant === "card") {
    return (
      <aside
        aria-label={`Partner: ${ad.brand}`}
        className={cn(
          "flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900",
          className
        )}
      >
        {ad.imageUrl ? (
          <img src={ad.imageUrl} alt="" className="h-24 w-full rounded-xl object-cover sm:w-40" loading="lazy" />
        ) : null}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            {label}
            {logo}
          </div>
          <p className="mt-2 text-sm font-medium text-slate-900 dark:text-white">{ad.headline}</p>
          {ad.body ? <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{ad.body}</p> : null}
        </div>
        {link}
      </aside>
    );
  }

  // band (Compare) and line (checklist, reports, website, shared tour)
  return (
    <aside
      aria-label={`Partner: ${ad.brand}`}
      className={cn(
        "flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl border border-slate-200 bg-slate-50 px-4 dark:border-slate-800 dark:bg-slate-900/60",
        variant === "band" ? "py-2" : "py-3",
        className
      )}
    >
      {label}
      {variant === "band" ? <span className="text-xs text-slate-500">presented by</span> : null}
      {logo}
      <p className="min-w-[12rem] flex-1 text-sm text-slate-700 dark:text-slate-300">{ad.headline}</p>
      {link}
      {onClose ? (
        <button
          type="button"
          onClick={onClose}
          className="shrink-0 rounded-md px-2 py-1 text-xs text-slate-500 hover:bg-slate-200/60 dark:hover:bg-slate-800"
        >
          Hide for 30 days
        </button>
      ) : null}
    </aside>
  );
}
