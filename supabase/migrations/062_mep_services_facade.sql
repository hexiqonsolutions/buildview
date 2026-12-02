-- =============================================================================
-- 062 — MEP split into services, internal plaster, façade grid
--
-- 1. Trades can belong to a group (completion_activities.group_name). The
--    zone table shows a group as one column that expands.
-- 2. Stages can belong to one trade (completion_stages.activity_key). Such a
--    trade uses the shared first stage (Not started) + its own stages.
-- 3. "Services (MEP)" becomes six services in group "MEP", sharing the old
--    weight: Electrical 1/3, Plumbing 4/15, Drainage 2/15, HVAC 2/15,
--    Low voltage 1/15, Fire fighting 1/15 (15% → 5, 4, 2, 2, 1, 1).
--    Done for BuildView defaults and every project override.
-- 4. Existing MEP updates are copied to every service (history included),
--    mapped to the service stage with the nearest credit at or below; Done
--    stays Done. MEP N/A marks, N/A rules and trade plans are copied too.
--    Fire fighting is N/A by default in flats, units and rooms.
-- 5. "Plaster" in the zone table is renamed "Internal plaster".
-- 6. facade_cells: external plaster per building, elevation × floor.
--
-- Apply in Supabase → SQL Editor. Safe to re-run.
-- =============================================================================

ALTER TABLE public.completion_activities ADD COLUMN IF NOT EXISTS group_name TEXT;
ALTER TABLE public.completion_stages ADD COLUMN IF NOT EXISTS activity_key TEXT;

-- Service stages (BuildView defaults).
INSERT INTO public.completion_stages (project_id, activity_key, key, name, credit, sort_order)
SELECT NULL, v.activity_key, v.key, v.name, v.credit, v.sort_order
FROM (VALUES
  ('electrical',    'el_conduits', 'Conduits & boxes',       35, 1),
  ('electrical',    'el_wiring',   'Wiring pulled',          70, 2),
  ('electrical',    'el_fixtures', 'Switches & fixtures',   100, 3),
  ('plumbing',      'pl_pipes',    'Concealed pipes',        40, 1),
  ('plumbing',      'pl_tested',   'Pressure tested',        60, 2),
  ('plumbing',      'pl_fittings', 'Fittings fixed',        100, 3),
  ('drainage',      'dr_pipes',    'Pipes & traps',          40, 1),
  ('drainage',      'dr_tested',   'Leak tested',            60, 2),
  ('drainage',      'dr_sanitary', 'Sanitary fixed',        100, 3),
  ('hvac',          'hv_piping',   'Copper piping & drain',  50, 1),
  ('hvac',          'hv_units',    'Indoor units fixed',    100, 2),
  ('low_voltage',   'lv_conduits', 'Conduits',               35, 1),
  ('low_voltage',   'lv_cabling',  'Cabling',                70, 2),
  ('low_voltage',   'lv_points',   'Points fixed',          100, 3),
  ('fire_fighting', 'ff_piping',   'Sprinkler piping',       60, 1),
  ('fire_fighting', 'ff_heads',    'Heads fixed & tested',  100, 2)
) AS v(activity_key, key, name, credit, sort_order)
WHERE NOT EXISTS (
  SELECT 1 FROM public.completion_stages s WHERE s.project_id IS NULL AND s.key = v.key
);

-- Split every "services" trade (defaults per method, and project overrides).
DO $$
DECLARE
  r RECORD;
  w NUMERIC;
BEGIN
  FOR r IN SELECT * FROM public.completion_activities WHERE key = 'services' LOOP
    w := r.weight;
    UPDATE public.completion_activities a
       SET sort_order = a.sort_order + 5
     WHERE a.project_id IS NOT DISTINCT FROM r.project_id
       AND a.method IS NOT DISTINCT FROM r.method
       AND a.sort_order > r.sort_order;
    INSERT INTO public.completion_activities (project_id, method, key, name, weight, sort_order, group_name)
    SELECT r.project_id, r.method, s.key, s.name,
           CASE WHEN s.key = 'electrical'
                THEN w - (ROUND(w * 4 / 15, 2) + 2 * ROUND(w * 2 / 15, 2) + 2 * ROUND(w / 15, 2))
                ELSE ROUND(w * s.frac, 2) END,
           r.sort_order + s.ord - 1,
           'MEP'
      FROM (VALUES
        ('electrical',    'Electrical',          5::numeric / 15, 1),
        ('plumbing',      'Plumbing',            4::numeric / 15, 2),
        ('drainage',      'Drainage & sanitary', 2::numeric / 15, 3),
        ('hvac',          'HVAC / AC',           2::numeric / 15, 4),
        ('low_voltage',   'Low voltage',         1::numeric / 15, 5),
        ('fire_fighting', 'Fire fighting',       1::numeric / 15, 6)
      ) AS s(key, name, frac, ord)
     WHERE NOT EXISTS (
       SELECT 1 FROM public.completion_activities x
        WHERE x.project_id IS NOT DISTINCT FROM r.project_id
          AND x.method IS NOT DISTINCT FROM r.method
          AND x.key = s.key
     );
    DELETE FROM public.completion_activities WHERE id = r.id;
  END LOOP;
END $$;

-- Copy MEP updates to each service (whole history), once.
INSERT INTO public.progress_observations
  (project_id, zone_id, activity_key, stage_key, observed_on, evidence_tour_id, note, source,
   entered_by, verification_status, verified_by, verified_at, created_at)
SELECT o.project_id, o.zone_id, sv.key,
       CASE WHEN c.credit <= 0 THEN o.stage_key
            ELSE COALESCE(
              (SELECT t.key FROM public.completion_stages t
                WHERE t.project_id IS NULL AND t.activity_key = sv.key AND t.credit <= c.credit
                ORDER BY t.credit DESC LIMIT 1),
              (SELECT t.key FROM public.completion_stages t
                WHERE t.project_id IS NULL AND t.activity_key = sv.key
                ORDER BY t.credit ASC LIMIT 1))
       END,
       o.observed_on, o.evidence_tour_id, o.note, o.source,
       o.entered_by, o.verification_status, o.verified_by, o.verified_at, o.created_at
  FROM public.progress_observations o
  CROSS JOIN (VALUES ('electrical'), ('plumbing'), ('drainage'), ('hvac'), ('low_voltage'), ('fire_fighting')) AS sv(key)
  CROSS JOIN LATERAL (
    SELECT COALESCE(
      (SELECT cs.credit FROM public.completion_stages cs
        WHERE cs.project_id = o.project_id AND cs.key = o.stage_key AND cs.activity_key IS NULL LIMIT 1),
      (SELECT cs.credit FROM public.completion_stages cs
        WHERE cs.project_id IS NULL AND cs.key = o.stage_key AND cs.activity_key IS NULL LIMIT 1),
      0) AS credit
  ) c
 WHERE o.activity_key = 'services'
   AND NOT EXISTS (
     SELECT 1 FROM public.progress_observations x WHERE x.zone_id = o.zone_id AND x.activity_key = sv.key
   );

-- N/A marks per zone.
INSERT INTO public.progress_zone_na (zone_id, activity_key)
SELECT n.zone_id, sv.key
  FROM public.progress_zone_na n
  CROSS JOIN (VALUES ('electrical'), ('plumbing'), ('drainage'), ('hvac'), ('low_voltage'), ('fire_fighting')) AS sv(key)
 WHERE n.activity_key = 'services'
ON CONFLICT DO NOTHING;
DELETE FROM public.progress_zone_na WHERE activity_key = 'services';

-- N/A rules per zone type.
INSERT INTO public.completion_na_rules (project_id, zone_type, activity_key)
SELECT r.project_id, r.zone_type, sv.key
  FROM public.completion_na_rules r
  CROSS JOIN (VALUES ('electrical'), ('plumbing'), ('drainage'), ('hvac'), ('low_voltage'), ('fire_fighting')) AS sv(key)
 WHERE r.activity_key = 'services'
   AND NOT EXISTS (
     SELECT 1 FROM public.completion_na_rules x
      WHERE x.project_id IS NOT DISTINCT FROM r.project_id AND x.zone_type = r.zone_type AND x.activity_key = sv.key
   );
DELETE FROM public.completion_na_rules WHERE activity_key = 'services';

-- Fire fighting: N/A by default in flats, units and rooms (common areas keep it).
INSERT INTO public.completion_na_rules (project_id, zone_type, activity_key)
SELECT NULL, z.zone_type, 'fire_fighting'
  FROM (VALUES ('flat'), ('unit'), ('room')) AS z(zone_type)
 WHERE NOT EXISTS (
   SELECT 1 FROM public.completion_na_rules x
    WHERE x.project_id IS NULL AND x.zone_type = z.zone_type AND x.activity_key = 'fire_fighting'
 );
INSERT INTO public.progress_zone_na (zone_id, activity_key)
SELECT z.id, 'fire_fighting'
  FROM public.progress_zones z
 WHERE z.zone_type IN ('flat', 'unit', 'room') AND z.deleted_at IS NULL
ON CONFLICT DO NOTHING;

-- Trade plans.
INSERT INTO public.completion_activity_plans (project_id, floor_id, activity_key, planned_start, planned_end, updated_by)
SELECT p.project_id, p.floor_id, sv.key, p.planned_start, p.planned_end, p.updated_by
  FROM public.completion_activity_plans p
  CROSS JOIN (VALUES ('electrical'), ('plumbing'), ('drainage'), ('hvac'), ('low_voltage'), ('fire_fighting')) AS sv(key)
 WHERE p.activity_key = 'services'
ON CONFLICT DO NOTHING;
DELETE FROM public.completion_activity_plans WHERE activity_key = 'services';

-- Internal plaster (external plaster is tracked on the façade).
UPDATE public.completion_activities
   SET name = 'Internal plaster'
 WHERE key = 'plaster' AND name IN ('Plaster', 'Plaster (internal)');

-- Façade grid: external plaster per building, elevation × floor.
CREATE TABLE IF NOT EXISTS public.facade_cells (
  project_id   UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  building_id  UUID NOT NULL REFERENCES public.buildings(id) ON DELETE CASCADE,
  floor_id     UUID NOT NULL REFERENCES public.floors(id) ON DELETE CASCADE,
  elevation    TEXT NOT NULL CHECK (elevation IN ('north', 'east', 'south', 'west')),
  stage        TEXT NOT NULL CHECK (stage IN ('base_coat', 'final_coat', 'cured', 'na')),
  updated_by   UUID REFERENCES public.users(id) ON DELETE SET NULL,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (floor_id, elevation)
);
CREATE INDEX IF NOT EXISTS facade_cells_building_idx ON public.facade_cells (building_id);
CREATE INDEX IF NOT EXISTS facade_cells_project_idx ON public.facade_cells (project_id);
ALTER TABLE public.facade_cells ENABLE ROW LEVEL SECURITY;
-- The app reads and writes through the service role after its own checks.

NOTIFY pgrst, 'reload schema';

-- Check (3 rows): services left = 0, MEP trades > 0, façade table = 1.
SELECT 'services trades left' AS what, COUNT(*) AS n FROM public.completion_activities WHERE key = 'services'
UNION ALL
SELECT 'MEP service trades', COUNT(*) FROM public.completion_activities WHERE group_name = 'MEP'
UNION ALL
SELECT 'facade_cells table', COUNT(*) FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'facade_cells';
