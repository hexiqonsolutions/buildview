import type { Metadata } from "next";
import { TourShareUnavailable, TourShareViewer } from "@/components/share/tour-share-viewer";
import { getTourSharePublicMeta } from "@/lib/actions/tour-shares";
import { siteConfig } from "@/lib/site-config";
import { headers } from "next/headers";
import { botSource } from "@/lib/analytics/classify";
import { recordSharePreview } from "@/lib/analytics/record";
import { getPartnerAd } from "@/lib/sponsors/server";
import { PartnerSpot } from "@/components/sponsors/partner-spot";

type PageProps = {
  params: Promise<{ token: string }>;
};

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { token } = await params;
  const result = await getTourSharePublicMeta(token);
  if (!result.ok) {
    return {
      title: `Link unavailable | ${siteConfig.name}`,
      robots: { index: false, follow: false },
    };
  }
  return {
    title: `${result.meta.tourName} · ${result.meta.projectName} | ${siteConfig.name}`,
    description: `Shared 360° site tour for ${result.meta.projectName}.`,
    robots: { index: false, follow: false },
  };
}

export default async function PublicTourSharePage({ params }: PageProps) {
  const { token } = await params;
  const result = await getTourSharePublicMeta(token);

  if (!result.ok) {
    return <TourShareUnavailable />;
  }

  // WhatsApp / Facebook / Slack link previews: counted separately, never as opens.
  const hdrs = await headers();
  const isBot = Boolean(botSource(hdrs.get("user-agent")));
  if (isBot) await recordSharePreview(token, hdrs);

  // Tier 3: one partner line below the walkthrough, unless the client turned ads off.
  const partner = await getPartnerAd("shared_tour", { shareToken: token }, !isBot);
  if (!partner) return <TourShareViewer meta={result.meta} />;
  return (
    <>
      <TourShareViewer meta={result.meta} />
      <div className="mx-auto w-full max-w-5xl px-4 py-6">
        <PartnerSpot ad={partner} variant="line" />
      </div>
    </>
  );
}
