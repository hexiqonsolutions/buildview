/**
 * Faces of a building for per-floor outside work (migration 065):
 * each per-floor outside step is ticked Front / Rear / Left / Right.
 * A face is done, not on this floor (N/A), or not yet done (no row).
 */

export const FACES = ["front", "rear", "left", "right"] as const;
export type Face = (typeof FACES)[number];
export type FaceState = "done" | "na";

export const FACE_LABELS: Record<Face, string> = { front: "Front", rear: "Rear", left: "Left", right: "Right" };

export const isFace = (v: unknown): v is Face => typeof v === "string" && (FACES as readonly string[]).includes(v);

export type FaceRow = { step_id: string; face: string; state: string; done_date: string | null };

/** Faces of one step: done (with day), N/A, or open. A done step counts every applicable face as done. */
export function stepFaces(rows: FaceRow[], stepCompleted: boolean): Record<Face, FaceState | null> {
  const out = { front: null, rear: null, left: null, right: null } as Record<Face, FaceState | null>;
  for (const r of rows) if (isFace(r.face) && (r.state === "done" || r.state === "na")) out[r.face] = r.state;
  if (stepCompleted) for (const f of FACES) if (out[f] !== "na") out[f] = "done";
  return out;
}

/** Credit input for the % maths: faces that apply and the days faces were done. */
export function faceCredit(rows: FaceRow[]): { applicable: number; doneDates: (string | null)[] } {
  const na = rows.filter((r) => r.state === "na").length;
  return { applicable: Math.max(0, FACES.length - na), doneDates: rows.filter((r) => r.state === "done").map((r) => r.done_date) };
}
