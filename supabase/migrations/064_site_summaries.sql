-- =============================================================================
-- 064 — AI "This week on site" summaries (one per project and audience)
--
-- The app writes a short summary with Claude from the project's site facts
-- and keeps it here, so it is written at most once a day per project (or on
-- Refresh). audience: 'full' = viewers who see Progression, 'basic' = others.
-- Read and written only by the server (service role), after its own checks.
--
-- Apply in Supabase → SQL Editor. Safe to re-run.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.project_site_summaries (
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  audience TEXT NOT NULL CHECK (audience IN ('full', 'basic')),
  facts_hash TEXT NOT NULL,
  summary JSONB NOT NULL,
  model TEXT NOT NULL,
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, audience)
);

ALTER TABLE public.project_site_summaries ENABLE ROW LEVEL SECURITY;
-- No policies: only the service role reads and writes.

NOTIFY pgrst, 'reload schema';

-- Check (1 row): the table exists with RLS on.
SELECT relname AS table_name, relrowsecurity AS rls_on
  FROM pg_class WHERE relname = 'project_site_summaries';
