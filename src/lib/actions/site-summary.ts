"use server";

import { createHash } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod/v4";
import { createServiceRoleClient } from "@/lib/supabase/admin";
import { canViewProject, getActiveActor } from "@/lib/auth/project-access";
import { canViewProgression } from "@/lib/auth/roles";
import { getProjectDetail } from "@/lib/data/projects";
import { getProjectProgression, isConstructionProjectForProgression } from "@/lib/data/progression";
import { getProgressionTimeline } from "@/lib/data/progression-timeline";
import { buildSiteSummary, indiaToday, siteSummaryInputFrom, type SiteSummary } from "@/lib/summary/site-summary";
import { logServerError } from "@/lib/errors/server";
import type { UserRole } from "@/lib/types";

/**
 * "This week on site", written by Claude from the same facts the page shows
 * (plus issue and report notes). Kept per project and audience, written at
 * most once a day, or again on Refresh when the facts changed. Without an
 * API key or the table (migration 064) the page keeps the rule-based text.
 */

const MODEL = "claude-opus-5-5";

export type AiSiteSummary = {
  headline: string;
  thisWeek: SiteSummary["thisWeek"];
  watchOut: SiteSummary["watchOut"];
  nextUp: SiteSummary["nextUp"];
  createdAt: string;
  /** Facts changed since it was written (Refresh would update it). */
  stale: boolean;
};

type Result = { ok: true; data: AiSiteSummary } | { ok: false; reason: "off" | "denied" | "error"; error?: string };

const OutputSchema = z.object({
  headline: z.string(),
  thisWeek: z.array(z.string()),
  watchOut: z.array(z.object({ text: z.string(), level: z.enum(["high", "medium"]) })),
  nextUp: z.array(z.string()),
});

const SYSTEM = `You write the "This week on site" summary for a construction project dashboard used in India by site engineers, project managers and the property owner.

You get FACTS (computed by the app and correct) and NOTES (issue and report text typed by the team, sometimes in Hinglish or Marathi, sometimes informal or a test).

Write:
- headline: 1-2 plain sentences on where the project stands against plan and the single most important thing. Keep the app's numbers exactly.
- thisWeek: up to 4 short bullets on what happened in the last 7 days.
- watchOut: up to 5 short bullets, most serious first. level "high" for critical/high issues or floors 20+ pts behind; otherwise "medium". Merge items about the same problem.
- nextUp: up to 4 short, concrete bullets on what the team should do next.

Rules: use only the facts and notes given; never invent numbers, dates, names or causes. Write each issue in clear English; if the original title is Hinglish or Marathi, translate it and keep the original in quotes once, e.g. No ventilation on 5th floor ("hava nai yet 5th floor la"). Plain words, no jargon, no emojis, no markdown. Each fact appears once across all sections. If a list has nothing real to say, return it empty.`;

async function audienceFor(projectId: string) {
  const actor = await getActiveActor();
  if (!actor) return null;
  if (!(await canViewProject(actor, projectId))) return null;
  if (!(await isConstructionProjectForProgression(projectId))) return null;
  return { actor, full: canViewProgression(actor.role as UserRole) };
}

async function gatherFacts(projectId: string, full: boolean) {
  const admin = createServiceRoleClient();
  const [{ data: project }, detail, progression, progressionTimeline] = await Promise.all([
    admin.from("projects").select("name").eq("id", projectId).maybeSingle(),
    getProjectDetail(projectId),
    full ? getProjectProgression(projectId).catch(() => null) : Promise.resolve(null),
    full ? getProgressionTimeline(projectId) : Promise.resolve([]),
  ]);
  const today = indiaToday();
  const input = siteSummaryInputFrom({
    projectName: (project as { name?: string } | null)?.name ?? "This project",
    today,
    progression,
    progressionTimeline,
    issues: detail.issues,
    tours: detail.tours,
    reports: detail.reports,
  });
  const facts = buildSiteSummary(input);
  const openIssues = detail.issues.filter((i) => i.status === "open" || i.status === "in_progress");
  const notes = {
    openIssues: openIssues.slice(0, 15).map((i) => ({
      title: i.title,
      priority: i.priority,
      where: [i.building, i.floor, i.location].filter(Boolean).join(" · ") || null,
      reported: i.created_at.slice(0, 10),
      note: i.description ? i.description.slice(0, 240) : null,
    })),
    recentReports: detail.reports.slice(0, 5).map((r) => ({ title: r.title, date: r.report_date, note: r.description ? r.description.slice(0, 240) : null })),
  };
  const hash = createHash("sha256").update(JSON.stringify({ facts, notes })).digest("hex");
  return { today, facts, notes, hash };
}

const toAi = (row: { summary: unknown; created_at: string }, stale: boolean): AiSiteSummary => {
  const s = row.summary as Omit<AiSiteSummary, "createdAt" | "stale">;
  return { ...s, createdAt: row.created_at, stale };
};

/** Cached AI summary; writes a new one when there is none for today, or on refresh when facts changed. */
export async function getAiSiteSummary(input: { projectId: string; refresh?: boolean }): Promise<Result> {
  const projectId = String(input?.projectId ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(projectId)) return { ok: false, reason: "denied" };
  if (!process.env.ANTHROPIC_API_KEY) return { ok: false, reason: "off" };
  try {
    const who = await audienceFor(projectId);
    if (!who) return { ok: false, reason: "denied" };
    const audience = who.full ? "full" : "basic";
    const admin = createServiceRoleClient();
    const { data: cachedRow, error: readError } = await admin
      .from("project_site_summaries" as never)
      .select("summary, facts_hash, created_at")
      .eq("project_id", projectId)
      .eq("audience", audience)
      .maybeSingle();
    if (readError) return { ok: false, reason: "off" }; // table missing until migration 064
    const cached = cachedRow as { summary: unknown; facts_hash: string; created_at: string } | null;

    const { today, facts, notes, hash } = await gatherFacts(projectId, who.full);
    if (cached) {
      const sameDay = new Date(cached.created_at).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) === today;
      const fresh = cached.facts_hash === hash;
      // One write a day; Refresh only when the facts changed (and not twice within 5 minutes).
      const tooSoon = Date.now() - Date.parse(cached.created_at) < 5 * 60_000;
      if (fresh || (sameDay && !input.refresh) || tooSoon) return { ok: true, data: toAi(cached, !fresh) };
    }

    const client = new Anthropic();
    const response = await client.beta.messages.parse({
      model: MODEL,
      max_tokens: 4000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low", format: betaZodOutputFormat(OutputSchema) },
      system: SYSTEM,
      messages: [
        {
          role: "user",
          content: `Today is ${today}.\n\nFACTS (from the app):\n${JSON.stringify(facts, null, 1)}\n\nNOTES (typed by the team):\n${JSON.stringify(notes, null, 1)}`,
        },
      ],
    });
    if (response.stop_reason === "refusal" || !response.parsed_output) {
      logServerError("siteSummary:empty", new Error(`stop_reason=${response.stop_reason}`));
      return cached ? { ok: true, data: toAi(cached, true) } : { ok: false, reason: "error" };
    }
    const out = response.parsed_output;
    const summary = {
      headline: out.headline,
      thisWeek: out.thisWeek.slice(0, 4).map((text) => ({ text })),
      watchOut: out.watchOut.slice(0, 5),
      nextUp: out.nextUp.slice(0, 4).map((text) => ({ text })),
    };
    const createdAt = new Date().toISOString();
    const { error: writeError } = await admin.from("project_site_summaries" as never).upsert(
      { project_id: projectId, audience, facts_hash: hash, summary, model: response.model, created_by: who.actor.userId, created_at: createdAt } as never,
      { onConflict: "project_id,audience" }
    );
    if (writeError) logServerError("siteSummary:write", writeError);
    return { ok: true, data: { ...summary, createdAt, stale: false } };
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) {
      logServerError("siteSummary:auth", err);
      return { ok: false, reason: "off" };
    }
    if (err instanceof Anthropic.RateLimitError) return { ok: false, reason: "error", error: "Busy, try again in a minute." };
    logServerError("siteSummary", err);
    return { ok: false, reason: "error", error: "Could not write the summary." };
  }
}
