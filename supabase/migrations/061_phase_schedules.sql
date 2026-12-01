-- =============================================================================
-- 061 — Planned start / finish per phase (Progression v2)
--
-- Each phase of a checklist (e.g. "Structure — aluminium formwork cycle" on
-- Floor 3) can have its own planned dates. Keyed by the checklist and the
-- phase number; removed with the checklist.
--
-- Apply in Supabase → SQL Editor. Safe to re-run.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.progression_phase_schedules (
  progression_id UUID NOT NULL REFERENCES public.project_progressions(id) ON DELETE CASCADE,
  phase_number   INT  NOT NULL,
  planned_start  DATE,
  planned_end    DATE,
  updated_by     UUID REFERENCES public.users(id) ON DELETE SET NULL,
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (progression_id, phase_number),
  CONSTRAINT progression_phase_schedules_dates CHECK (planned_end IS NULL OR planned_start IS NULL OR planned_end >= planned_start)
);

ALTER TABLE public.progression_phase_schedules ENABLE ROW LEVEL SECURITY;
-- The app reads and writes through the service role after its own checks.

NOTIFY pgrst, 'reload schema';

-- Check: the table exists (1 row).
SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'progression_phase_schedules';
