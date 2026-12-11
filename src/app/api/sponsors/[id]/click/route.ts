import { NextResponse, type NextRequest } from "next/server";
import { countSponsor, sponsorDb } from "@/lib/sponsors/server";
import { siteConfig } from "@/lib/site-config";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** First-party click count for a partner spot, then on to the sponsor's link. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const home = NextResponse.redirect(siteConfig.url, 302);
  if (!UUID.test(id)) return home;

  const { data } = await sponsorDb().from("sponsors").select("link_url").eq("id", id).maybeSingle();
  const link = (data as { link_url?: string | null } | null)?.link_url;
  if (!link || !/^https?:\/\//i.test(link)) return home;

  await countSponsor(id, "click");
  const res = NextResponse.redirect(link, 302);
  res.headers.set("Referrer-Policy", "no-referrer");
  return res;
}
