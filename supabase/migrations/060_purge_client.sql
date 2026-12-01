-- =============================================================================
-- 060 — Permanently delete a client and all their data
--
-- purge_client(client, actor): in one transaction removes the client's
-- invoices, the activity log of their projects, every project (everything
-- under a project cascades: buildings, floors, checklists, steps, photos,
-- tours, share links and viewers, documents, reports, issues, timeline,
-- comments, zones, plans, snapshots, analytics…) and finally the client.
-- The app deletes storage files and the client users' logins first.
--
-- data_purges keeps only that a purge happened: when, by whom, and counts.
-- No client name or personal details.
--
-- Service role only. Apply in Supabase → SQL Editor. Safe to re-run.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.data_purges (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kind        TEXT NOT NULL CHECK (kind IN ('client')),
  purged_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  purged_by   UUID REFERENCES public.users(id) ON DELETE SET NULL,
  counts      JSONB NOT NULL DEFAULT '{}'::jsonb
);
ALTER TABLE public.data_purges ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "data_purges_staff_read" ON public.data_purges;
CREATE POLICY "data_purges_staff_read" ON public.data_purges
  FOR SELECT TO authenticated USING (public.is_buildview_staff());

CREATE OR REPLACE FUNCTION public.purge_client(p_client UUID, p_actor UUID DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_projects UUID[];
  v_counts   JSONB;
  v_n        INT;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.clients WHERE id = p_client) THEN
    RAISE EXCEPTION 'Client not found';
  END IF;

  SELECT COALESCE(ARRAY_AGG(id), ARRAY[]::uuid[]) INTO v_projects FROM public.projects WHERE client_id = p_client;
  v_counts := jsonb_build_object('projects', COALESCE(array_length(v_projects, 1), 0));

  DELETE FROM public.activity_logs WHERE project_id = ANY (v_projects);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('activity_logs', v_n);

  DELETE FROM public.invoices WHERE client_id = p_client OR project_id = ANY (v_projects);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('invoices', v_n);

  -- Everything under a project cascades from here.
  DELETE FROM public.projects WHERE id = ANY (v_projects);

  -- Any profile still linked to the client (logins are removed by the app).
  DELETE FROM public.users WHERE client_id = p_client;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('profiles_left', v_n);

  DELETE FROM public.clients WHERE id = p_client;

  INSERT INTO public.data_purges (kind, purged_by, counts) VALUES ('client', p_actor, v_counts);
  RETURN v_counts;
END;
$$;

REVOKE ALL ON FUNCTION public.purge_client(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_client(UUID, UUID) TO service_role;

NOTIFY pgrst, 'reload schema';

-- Check: the function and table exist (2 rows).
SELECT 'function' AS kind, proname AS name FROM pg_proc WHERE proname = 'purge_client'
UNION ALL
SELECT 'table', table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'data_purges';
