-- =============================================================================
-- 069 — "Calculate from drawings" (materials)
--
-- One working calculation per project: the uploaded drawings, the sizes read
-- from them or typed in, the rates, and what was last saved to Required.
-- `version` goes up with every save, so two people can't overwrite each other.
--
-- Read and written only by the server (service role), after its own checks.
-- Needs 068. Apply in Supabase → SQL Editor. Safe to re-run.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.material_calculations (
  project_id   UUID PRIMARY KEY REFERENCES public.projects(id) ON DELETE CASCADE,
  data         JSONB NOT NULL DEFAULT '{}'::jsonb,
  version      INTEGER NOT NULL DEFAULT 0,
  /** Set while drawings are being read, so it runs once at a time. */
  reading_at   TIMESTAMPTZ,
  /** Daily limit on drawing reads (each one is billed). */
  read_day     DATE,
  read_count   INTEGER NOT NULL DEFAULT 0,
  updated_by   UUID REFERENCES public.users(id) ON DELETE SET NULL,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.material_calculations ENABLE ROW LEVEL SECURITY;
-- No policies: only the service role reads and writes.

NOTIFY pgrst, 'reload schema';

-- Check (expect: 1 table, 1 with RLS on).
SELECT
  (SELECT count(*) FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname = 'material_calculations') AS tables,
  (SELECT count(*) FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname = 'material_calculations' AND relrowsecurity) AS rls_on;
