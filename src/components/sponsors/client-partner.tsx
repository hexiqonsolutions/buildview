"use client";

import { useEffect, useState } from "react";
import { getChecklistPartner } from "@/lib/actions/partner-ads";
import { PartnerSpot } from "@/components/sponsors/partner-spot";
import type { PartnerAd } from "@/lib/sponsors/types";

const HIDE_MS = 30 * 24 * 60 * 60 * 1000;

function hiddenUntil(id: string): boolean {
  try {
    const v = Number(localStorage.getItem(`bv-partner-hide:${id}`) ?? 0);
    return v > Date.now();
  } catch {
    return false;
  }
}

/** Tier 2: one line under the checklist for the open stage. Can be hidden for 30 days. */
export function ChecklistPartner({ projectId, stageText }: { projectId: string; stageText: string }) {
  const [ad, setAd] = useState<PartnerAd | null>(null);

  useEffect(() => {
    let live = true;
    if (!stageText.trim()) {
      setAd(null);
      return;
    }
    getChecklistPartner(projectId, stageText)
      .then((a) => {
        if (live) setAd(a && !hiddenUntil(a.id) ? a : null);
      })
      .catch(() => {
        if (live) setAd(null);
      });
    return () => {
      live = false;
    };
  }, [projectId, stageText]);

  if (!ad) return null;
  return (
    <PartnerSpot
      ad={ad}
      variant="line"
      onClose={() => {
        try {
          localStorage.setItem(`bv-partner-hide:${ad.id}`, String(Date.now() + HIDE_MS));
        } catch {
          // ignore
        }
        setAd(null);
      }}
    />
  );
}

/** Website home: asks for its partner on load, since the page itself is static. */
export function PublicPartnerLine({ className }: { className?: string }) {
  const [ad, setAd] = useState<PartnerAd | null>(null);
  useEffect(() => {
    let live = true;
    fetch("/api/sponsors/slot/public_home", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { ad: null }))
      .then((j: { ad: PartnerAd | null }) => {
        if (live) setAd(j.ad);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  if (!ad) return null;
  return <PartnerSpot ad={ad} variant="line" className={className} />;
}
