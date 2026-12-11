import { NextResponse, type NextRequest } from "next/server";
import { getPartnerAd } from "@/lib/sponsors/server";

export const dynamic = "force-dynamic";

/** Public pages are static, so they ask for their partner on load (one view per load). */
const PUBLIC_SLOTS = new Set(["public_home"]);

export async function GET(_req: NextRequest, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  if (!PUBLIC_SLOTS.has(key)) return NextResponse.json({ ad: null }, { status: 404 });
  const ad = await getPartnerAd("public_home");
  return NextResponse.json({ ad }, { headers: { "Cache-Control": "no-store" } });
}
