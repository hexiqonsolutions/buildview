import { PublicError } from "@/lib/errors/public";
/**
 * 360° tour URL parsing and embed utilities.
 * Supports common Matterport share URL formats and BuildView Engine walkthroughs.
 */

const MATTERPORT_SHOW_HOST = "my.matterport.com";
const ENGINE_HOST = "buildview-engine.vercel.app";

/** What an embedded tour may use. Shared by every tour iframe. */
export const TOUR_IFRAME_ALLOW =
  "fullscreen; clipboard-write; gyroscope; accelerometer; xr-spatial-tracking";

/** Pull the URL out of pasted iframe embed code and add a missing scheme. */
function unwrapMatterportInput(input: string): string {
  let value = input.trim();

  const srcMatch = value.match(/src\s*=\s*["']([^"']+)["']/i);
  if (srcMatch?.[1]) {
    value = srcMatch[1].trim();
  }

  value = value.replace(/&amp;/g, "&");

  if (/^((www\.|my\.|discover\.)?matterport\.com|buildview-engine\.vercel\.app)\//i.test(value)) {
    value = `https://${value}`;
  }

  return value;
}

/** Extract the Matterport model ID from a share URL, embed URL, or iframe embed code. */
export function extractMatterportModelId(url: string): string | null {
  const trimmed = unwrapMatterportInput(url);
  if (!trimmed) return null;

  // Bare model ID (alphanumeric, typical length 10–15)
  if (/^[a-zA-Z0-9]{8,20}$/.test(trimmed)) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);

    if (
      !parsed.hostname.endsWith("matterport.com") &&
      parsed.hostname !== MATTERPORT_SHOW_HOST
    ) {
      return null;
    }

    const queryId = parsed.searchParams.get("m");
    if (queryId) return queryId;

    const modelsMatch = parsed.pathname.match(/\/models\/([a-zA-Z0-9]+)/);
    if (modelsMatch?.[1]) return modelsMatch[1];

    const discoverMatch = parsed.pathname.match(/\/(?:discover\/)?space\/([a-zA-Z0-9]+)/);
    if (discoverMatch?.[1]) return discoverMatch[1];
  } catch {
    return null;
  }

  return null;
}

/** Clean BuildView Engine link from a share link or iframe embed code, or null if it is not one. */
function getEngineTourUrl(url: string): string | null {
  try {
    const parsed = new URL(unwrapMatterportInput(url));
    if (parsed.protocol !== "https:" || parsed.host !== ENGINE_HOST) return null;
    const id = parsed.pathname.match(/^\/view\/([a-zA-Z0-9]{16,32})\/?$/)?.[1];
    return id ? `https://${ENGINE_HOST}/view/${id}` : null;
  } catch {
    return null;
  }
}

/** Returns true for a Matterport URL or model ID, or a BuildView Engine walkthrough link. */
export function isValidMatterportUrl(url: string): boolean {
  return getEngineTourUrl(url) !== null || extractMatterportModelId(url) !== null;
}

/** Canonical share URL stored in the database. */
export function normalizeMatterportUrl(url: string): string {
  const engineUrl = getEngineTourUrl(url);
  if (engineUrl) return engineUrl;
  const modelId = extractMatterportModelId(url);
  if (!modelId) {
    throw new PublicError("Enter a valid 360° tour share URL.");
  }
  return `https://${MATTERPORT_SHOW_HOST}/show/?m=${modelId}`;
}

/** Embed URL for iframe display with autoplay and quickstart. */
export function getMatterportEmbedUrl(url: string): string {
  const engineUrl = getEngineTourUrl(url);
  if (engineUrl) return engineUrl;
  const modelId = extractMatterportModelId(url);
  if (!modelId) {
    return url;
  }
  return `https://${MATTERPORT_SHOW_HOST}/show/?m=${modelId}&play=1&qs=1&title=0&help=0`;
}

/** Snapshot image of the tour (Matterport: works for public/unlisted spaces). */
export function getMatterportThumbnailUrl(url: string): string | null {
  const engineUrl = getEngineTourUrl(url);
  if (engineUrl) return `${engineUrl}/thumb`;
  const modelId = extractMatterportModelId(url);
  if (!modelId) return null;
  return `https://${MATTERPORT_SHOW_HOST}/api/v1/player/models/${modelId}/thumb`;
}

/** Snapshot URL only if Matterport actually serves it; private or archived spaces return 404. */
export async function resolveMatterportThumbnailUrl(url: string): Promise<string | null> {
  const thumbUrl = getMatterportThumbnailUrl(url);
  if (!thumbUrl) return null;
  // The Engine always answers with a picture, and gives the real one only to browsers on the portal.
  if (getEngineTourUrl(url)) return thumbUrl;
  try {
    const res = await fetch(thumbUrl, { method: "HEAD", signal: AbortSignal.timeout(4000) });
    const type = res.headers.get("content-type") ?? "";
    return res.ok && type.startsWith("image/") ? thumbUrl : null;
  } catch {
    return null;
  }
}
