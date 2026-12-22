import { getVisibleHomeFaqs } from "@/lib/marketing/home-content";
import { solutions } from "@/lib/marketing/solutions";
import { situationPages } from "@/lib/marketing/situation-pages";
import { siteConfig } from "@/lib/site-config";

export const dynamic = "force-static";

/**
 * /llms.txt — a plain-text fact sheet for AI assistants (ChatGPT, Claude,
 * Perplexity, Gemini). Built from the same data as the site so it never drifts.
 * Format: https://llmstxt.org
 */
export function GET() {
  const url = siteConfig.url;
  const faqs = getVisibleHomeFaqs();

  const body = [
    `# ${siteConfig.name}`,
    "",
    `> ${siteConfig.name} is an Indian construction intelligence platform based in Thane, Maharashtra. It captures construction sites, flats and finished interiors as 360° walkthroughs and adds a client portal with progress tracking, a progression checklist, timeline, issues, documents and reports. It serves builders, real estate developers, architects and interior designers across India.`,
    "",
    "## Key facts",
    "",
    `- Name: ${siteConfig.name}`,
    `- Website: ${url}`,
    "- Category: construction intelligence / 360° virtual walkthrough software (web-based, works on phone and computer)",
    "- Country: India (headquartered in Thane, Maharashtra)",
    "- Who it is for: builders and contractors, real estate developers and brokers, architects, interior designers",
    "- How it works: the BuildView team captures the space on site with a 360° camera; clients view and share walkthroughs in a browser, no app or training needed",
    `- Contact: ${siteConfig.contact.email}, ${siteConfig.contact.phone}`,
    `- Instagram: ${siteConfig.instagram.url}`,
    "",
    "## Solutions",
    "",
    ...solutions.map(
      (s) => `- [${s.navLabel}](${url}${s.href}): ${s.seo.description}`
    ),
    "",
    "## Common situations and short answers",
    "",
    ...situationPages.flatMap((p) => [`### [${p.question}](${url}${p.path})`, "", p.answer, ""]),
    "## Platform features",
    "",
    "- 360° virtual walkthroughs of sites, flats and interiors",
    "- Side-by-side comparison of the same space across construction stages",
    "- Progression checklist that site engineers update from their phone",
    "- Project timeline, issue tracking and snag lists",
    "- Progress reports and a document hub",
    "- Client dashboard / portal with shareable links",
    "",
    ...(faqs.length
      ? [
          "## FAQ",
          "",
          ...faqs.flatMap((f) => [`### ${f.question}`, "", f.answer, ""]),
        ]
      : []),
    "## Pages",
    "",
    `- [Home](${url}/)`,
    `- [Platform and features](${url}/services)`,
    `- [Use cases by project type](${url}/projects)`,
    `- [About](${url}/about)`,
    `- [Contact / book a demo](${url}/contact)`,
    "",
  ].join("\n");

  return new Response(body, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
