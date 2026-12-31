-- =============================================================================
-- 068 — Materials register (inward, outward, stock, required quantities)
--
-- project_materials : the materials a project uses, each with one fixed unit.
-- material_entries  : the register. Entries are never edited or deleted; a wrong
--                     entry is cancelled with a reason and stays in the history.
-- material_plans    : required quantity per material, stage and floor
--                     (no floor = whole project).
--
-- Stock = inward + returned − issued − damaged ± stock counts. The functions
-- lock the material first, so two people saving together can't make it negative.
--
-- Read and written only by the server (service role), after its own checks.
-- Apply in Supabase → SQL Editor. Safe to re-run.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.project_materials (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id   UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  /** Key in the app's material list; NULL for a material the client added. */
  catalog_key  TEXT,
  name         TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  category     TEXT NOT NULL,
  unit         TEXT NOT NULL,
  /** Comes back after use (shuttering, props, scaffolding). */
  returnable   BOOLEAN NOT NULL DEFAULT FALSE,
  /** Warn at or below this stock; NULL = no warning. */
  low_stock    NUMERIC(14, 3) CHECK (low_stock IS NULL OR low_stock >= 0),
  created_by   UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS project_materials_name_idx
  ON public.project_materials (project_id, lower(name));

CREATE TABLE IF NOT EXISTS public.material_entries (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id     UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  material_id    UUID NOT NULL REFERENCES public.project_materials(id) ON DELETE CASCADE,
  kind           TEXT NOT NULL CHECK (kind IN ('inward', 'outward', 'return', 'damage', 'count')),
  /** Always positive, except 'count' = the difference found (+ or −). */
  quantity       NUMERIC(14, 3) NOT NULL CHECK (quantity <> 0 AND (kind = 'count' OR quantity > 0)),
  entry_date     DATE NOT NULL,
  floor_id       UUID REFERENCES public.floors(id) ON DELETE SET NULL,
  stage          TEXT,
  supplier       TEXT,
  vehicle_no     TEXT,
  challan_no     TEXT,
  person         TEXT,
  note           TEXT,
  photo_path     TEXT,
  /** One per form submit, so a double tap or retry saves once. */
  client_key     UUID NOT NULL UNIQUE,
  created_by     UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  cancelled_at   TIMESTAMPTZ,
  cancelled_by   UUID REFERENCES public.users(id) ON DELETE SET NULL,
  cancel_reason  TEXT
);
CREATE INDEX IF NOT EXISTS material_entries_project_idx
  ON public.material_entries (project_id, entry_date DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS material_entries_material_idx
  ON public.material_entries (material_id) WHERE cancelled_at IS NULL;

CREATE TABLE IF NOT EXISTS public.material_plans (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id   UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  material_id  UUID NOT NULL REFERENCES public.project_materials(id) ON DELETE CASCADE,
  floor_id     UUID REFERENCES public.floors(id) ON DELETE CASCADE,
  stage        TEXT NOT NULL,
  quantity     NUMERIC(14, 3) NOT NULL CHECK (quantity > 0),
  updated_by   UUID REFERENCES public.users(id) ON DELETE SET NULL,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS material_plans_place_idx
  ON public.material_plans (material_id, stage, (COALESCE(floor_id, '00000000-0000-0000-0000-000000000000'::uuid)));
CREATE INDEX IF NOT EXISTS material_plans_project_idx ON public.material_plans (project_id);

ALTER TABLE public.project_materials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.material_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.material_plans ENABLE ROW LEVEL SECURITY;
-- No policies: only the service role reads and writes.

-- Totals per material, ignoring cancelled entries.
CREATE OR REPLACE FUNCTION public.material_totals(p_project UUID)
RETURNS TABLE (material_id UUID, inward NUMERIC, outward NUMERIC, returned NUMERIC, damaged NUMERIC, counted NUMERIC, last_entry DATE)
LANGUAGE sql STABLE
SET search_path = public
AS $$
  SELECT e.material_id,
         COALESCE(SUM(e.quantity) FILTER (WHERE e.kind = 'inward'), 0),
         COALESCE(SUM(e.quantity) FILTER (WHERE e.kind = 'outward'), 0),
         COALESCE(SUM(e.quantity) FILTER (WHERE e.kind = 'return'), 0),
         COALESCE(SUM(e.quantity) FILTER (WHERE e.kind = 'damage'), 0),
         COALESCE(SUM(e.quantity) FILTER (WHERE e.kind = 'count'), 0),
         MAX(e.entry_date)
    FROM public.material_entries e
   WHERE e.project_id = p_project AND e.cancelled_at IS NULL
   GROUP BY e.material_id;
$$;

-- Used per material, stage and floor (issued − returned), for "required vs used".
CREATE OR REPLACE FUNCTION public.material_usage(p_project UUID)
RETURNS TABLE (material_id UUID, stage TEXT, floor_id UUID, used NUMERIC)
LANGUAGE sql STABLE
SET search_path = public
AS $$
  SELECT e.material_id, e.stage, e.floor_id,
         SUM(CASE WHEN e.kind = 'outward' THEN e.quantity ELSE -e.quantity END)
    FROM public.material_entries e
   WHERE e.project_id = p_project AND e.cancelled_at IS NULL AND e.kind IN ('outward', 'return')
   GROUP BY e.material_id, e.stage, e.floor_id;
$$;

-- Save one entry. For 'count', quantity is the quantity counted on site and the
-- difference from the register is stored. Errors start with BV_ for the app.
CREATE OR REPLACE FUNCTION public.record_material_entry(p JSONB)
RETURNS UUID
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_project  UUID := (p->>'project_id')::uuid;
  v_material UUID := (p->>'material_id')::uuid;
  v_kind     TEXT := p->>'kind';
  v_qty      NUMERIC := round((p->>'quantity')::numeric, 3);
  v_key      UUID := (p->>'client_key')::uuid;
  v_stock    NUMERIC;
  v_out      NUMERIC;
  v_id       UUID;
BEGIN
  PERFORM 1 FROM public.project_materials WHERE id = v_material AND project_id = v_project FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BV_NOT_FOUND'; END IF;

  SELECT id INTO v_id FROM public.material_entries WHERE client_key = v_key AND project_id = v_project;
  IF FOUND THEN RETURN v_id; END IF;

  SELECT COALESCE(SUM(CASE WHEN kind IN ('outward', 'damage') THEN -quantity ELSE quantity END), 0),
         COALESCE(SUM(CASE kind WHEN 'outward' THEN quantity WHEN 'return' THEN -quantity ELSE 0 END), 0)
    INTO v_stock, v_out
    FROM public.material_entries WHERE material_id = v_material AND cancelled_at IS NULL;

  IF v_kind IN ('outward', 'damage') AND v_qty > v_stock THEN RAISE EXCEPTION 'BV_STOCK:%', v_stock; END IF;
  IF v_kind = 'return' AND v_qty > v_out THEN RAISE EXCEPTION 'BV_RETURN:%', v_out; END IF;
  IF v_kind = 'count' THEN
    IF v_qty < 0 THEN RAISE EXCEPTION 'BV_NEGATIVE'; END IF;
    v_qty := v_qty - v_stock;
    IF v_qty = 0 THEN RAISE EXCEPTION 'BV_SAME'; END IF;
  END IF;

  INSERT INTO public.material_entries (
    project_id, material_id, kind, quantity, entry_date, floor_id, stage, supplier,
    vehicle_no, challan_no, person, note, photo_path, client_key, created_by
  ) VALUES (
    v_project, v_material, v_kind, v_qty, (p->>'entry_date')::date, (p->>'floor_id')::uuid, p->>'stage', p->>'supplier',
    p->>'vehicle_no', p->>'challan_no', p->>'person', p->>'note', p->>'photo_path', v_key, (p->>'created_by')::uuid
  ) RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

-- Cancel an entry (kept in the history). Refused if stock would go below zero.
CREATE OR REPLACE FUNCTION public.cancel_material_entry(p_project UUID, p_entry UUID, p_actor UUID, p_reason TEXT)
RETURNS VOID
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_material UUID;
  v_stock    NUMERIC;
  v_out      NUMERIC;
BEGIN
  SELECT material_id INTO v_material FROM public.material_entries WHERE id = p_entry AND project_id = p_project;
  IF NOT FOUND THEN RAISE EXCEPTION 'BV_NOT_FOUND'; END IF;
  PERFORM 1 FROM public.project_materials WHERE id = v_material FOR UPDATE;

  UPDATE public.material_entries
     SET cancelled_at = NOW(), cancelled_by = p_actor, cancel_reason = p_reason
   WHERE id = p_entry AND cancelled_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'BV_CANCELLED'; END IF;

  SELECT COALESCE(SUM(CASE WHEN kind IN ('outward', 'damage') THEN -quantity ELSE quantity END), 0),
         COALESCE(SUM(CASE kind WHEN 'outward' THEN quantity WHEN 'return' THEN -quantity ELSE 0 END), 0)
    INTO v_stock, v_out
    FROM public.material_entries WHERE material_id = v_material AND cancelled_at IS NULL;
  IF v_stock < 0 OR v_out < 0 THEN RAISE EXCEPTION 'BV_IN_USE'; END IF;
END;
$$;

-- Save required quantities: all rows or none. Quantity 0 removes the row.
CREATE OR REPLACE FUNCTION public.save_material_plans(p_project UUID, p_actor UUID, p_rows JSONB)
RETURNS INTEGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  r   RECORD;
  v_n INTEGER := 0;
BEGIN
  FOR r IN
    SELECT * FROM jsonb_to_recordset(p_rows) AS x(material_id UUID, floor_id UUID, stage TEXT, quantity NUMERIC)
  LOOP
    PERFORM 1 FROM public.project_materials WHERE id = r.material_id AND project_id = p_project;
    IF NOT FOUND THEN RAISE EXCEPTION 'BV_NOT_FOUND'; END IF;
    IF r.quantity = 0 THEN
      DELETE FROM public.material_plans
       WHERE material_id = r.material_id AND stage = r.stage AND floor_id IS NOT DISTINCT FROM r.floor_id;
    ELSE
      INSERT INTO public.material_plans (project_id, material_id, floor_id, stage, quantity, updated_by)
      VALUES (p_project, r.material_id, r.floor_id, r.stage, r.quantity, p_actor)
      ON CONFLICT (material_id, stage, (COALESCE(floor_id, '00000000-0000-0000-0000-000000000000'::uuid)))
      DO UPDATE SET quantity = EXCLUDED.quantity, updated_by = EXCLUDED.updated_by, updated_at = NOW();
    END IF;
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END;
$$;

REVOKE ALL ON FUNCTION public.material_totals(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.material_usage(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.record_material_entry(JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cancel_material_entry(UUID, UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.save_material_plans(UUID, UUID, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.material_totals(UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.material_usage(UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_material_entry(JSONB) TO service_role;
GRANT EXECUTE ON FUNCTION public.cancel_material_entry(UUID, UUID, UUID, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.save_material_plans(UUID, UUID, JSONB) TO service_role;

NOTIFY pgrst, 'reload schema';

-- Check (expect: 3 tables, 3 with RLS on, 5 functions).
SELECT
  (SELECT count(*) FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname IN ('project_materials', 'material_entries', 'material_plans')) AS tables,
  (SELECT count(*) FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname IN ('project_materials', 'material_entries', 'material_plans') AND relrowsecurity) AS rls_on,
  (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('material_totals', 'material_usage', 'record_material_entry', 'cancel_material_entry', 'save_material_plans')) AS functions;
