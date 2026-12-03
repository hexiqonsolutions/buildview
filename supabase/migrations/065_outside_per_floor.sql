-- =============================================================================
-- 065 — Outside per floor, ticked face by face
--
-- * Outside is split in two lists per building:
--     whole building (scaffolding, terrace waterproofing, services, lift) 35%
--     per floor      (plaster, waterproofing, putty / primer, painting,
--                     façade) 65%, one checklist on every floor but basements
-- * Each per-floor step is ticked by face: Front / Rear / Left / Right
--   (progression_step_faces). Step % = faces done ÷ faces that apply.
-- * The façade grid (062) is carried over into the plaster step's faces
--   (north → front, south → rear, west → left, east → right).
-- * No Outside steps had been recorded yet, so the whole-building lists are
--   rewritten in place; steps they no longer have are hidden.
--
-- Apply in Supabase → SQL Editor. Safe to re-run.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- New track: external_floor (a floor's outside)
-- ---------------------------------------------------------------------------
ALTER TABLE public.project_progressions DROP CONSTRAINT IF EXISTS project_progressions_track_check;
ALTER TABLE public.project_progressions
  ADD CONSTRAINT project_progressions_track_check CHECK (track IN ('pre_slab', 'post_slab', 'external', 'external_floor', 'site'));
ALTER TABLE public.project_progressions DROP CONSTRAINT IF EXISTS project_progressions_scope_check;
ALTER TABLE public.project_progressions
  ADD CONSTRAINT project_progressions_scope_check CHECK (
    (track IN ('pre_slab', 'post_slab') AND floor_id IS NOT NULL)
    OR (track = 'external_floor' AND floor_id IS NOT NULL AND building_id IS NOT NULL)
    OR (track = 'external' AND floor_id IS NULL AND building_id IS NOT NULL)
    OR (track = 'site' AND floor_id IS NULL)
  );
CREATE UNIQUE INDEX IF NOT EXISTS project_progressions_external_floor_unique
  ON public.project_progressions (floor_id) WHERE track = 'external_floor' AND deleted_at IS NULL;

-- ---------------------------------------------------------------------------
-- Faces of a per-floor outside step
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.progression_step_faces (
  step_id    UUID NOT NULL REFERENCES public.project_progression_steps(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  face       TEXT NOT NULL CHECK (face IN ('front', 'rear', 'left', 'right')),
  state      TEXT NOT NULL CHECK (state IN ('done', 'na')),
  done_date  DATE,
  updated_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (step_id, face)
);
CREATE INDEX IF NOT EXISTS progression_step_faces_project_idx ON public.progression_step_faces (project_id);
ALTER TABLE public.progression_step_faces ENABLE ROW LEVEL SECURITY;
-- No policies: the app reads and writes through the service role after its own checks.

-- ---------------------------------------------------------------------------
-- Lists (generated from src/lib/progression/library-v2.ts)
-- ---------------------------------------------------------------------------
-- Outside · whole building (conventional) (20 steps)
INSERT INTO public.progression_templates (key, name, version, is_active, method, track, base_key)
VALUES ('external_v2', 'Outside · whole building (conventional)', 2, TRUE, 'conventional', 'external', 'external_v2')
ON CONFLICT (key) DO UPDATE SET name = EXCLUDED.name, version = 2, method = EXCLUDED.method, track = EXCLUDED.track, base_key = EXCLUDED.base_key;
INSERT INTO public.progression_template_steps
  (template_id, step_number, phase_number, phase_name, phase_stage, title, step_key, phase_weight, alias_keys, photo_expected)
SELECT t.id, v.step_number, v.phase_number, v.phase_name, v.phase_stage, v.title, v.step_key, v.phase_weight, v.alias_keys, v.photo_expected
FROM public.progression_templates t,
(VALUES
  (1, 1, 'Scaffolding', 'Preparation', 'External scaffolding / gondola erected and certified', 'external_scaffolding_gondola_erected_and_certified', 5, ARRAY[]::text[], true),
  (2, 1, 'Scaffolding', 'Preparation', 'Façade survey: plumb, level and line marking', 'fac_ade_survey_plumb_level_and_line_marking', 5, ARRAY[]::text[], false),
  (3, 1, 'Scaffolding', 'Preparation', 'Scaffolding removal and touch-ups', 'scaffolding_removal_and_touch_ups', 5, ARRAY[]::text[], false),
  (4, 2, 'Terrace and roof waterproofing', 'Waterproofing', 'Terrace slope screed / brick bat coba and waterproofing membrane', 'terrace_slope_screed_brick_bat_coba_and_waterproofing_membrane', 10, ARRAY[]::text[], true),
  (5, 2, 'Terrace and roof waterproofing', 'Waterproofing', 'Terrace ponding test (72 hours)', 'terrace_ponding_test_72_hours', 10, ARRAY[]::text[], true),
  (6, 2, 'Terrace and roof waterproofing', 'Waterproofing', 'Terrace protection screed / china mosaic / tiles', 'terrace_protection_screed_china_mosaic_tiles', 10, ARRAY[]::text[], true),
  (7, 2, 'Terrace and roof waterproofing', 'Waterproofing', 'Parapet coping and drip moulds', 'parapet_coping_and_drip_moulds', 10, ARRAY[]::text[], false),
  (8, 2, 'Terrace and roof waterproofing', 'Waterproofing', 'Overhead water tank waterproofing and leak test', 'overhead_water_tank_waterproofing_and_leak_test', 10, ARRAY[]::text[], true),
  (9, 2, 'Terrace and roof waterproofing', 'Waterproofing', 'Lift pit and basement waterproofing (if applicable)', 'lift_pit_and_basement_waterproofing_if_applicable', 10, ARRAY[]::text[], true),
  (10, 3, 'External services', 'Services', 'Rainwater down-takes and soil / waste stacks', 'rainwater_down_takes_and_soil_waste_stacks', 10, ARRAY[]::text[], false),
  (11, 3, 'External services', 'Services', 'Plumbing shafts closed and access doors fitted', 'plumbing_shafts_closed_and_access_doors_fitted', 10, ARRAY[]::text[], false),
  (12, 3, 'External services', 'Services', 'Overhead tank piping and pumps', 'overhead_tank_piping_and_pumps', 10, ARRAY[]::text[], false),
  (13, 3, 'External services', 'Services', 'Lightning arrestor and earthing grid', 'lightning_arrestor_and_earthing_grid', 10, ARRAY[]::text[], true),
  (14, 3, 'External services', 'Services', 'External lighting and façade lighting', 'external_lighting_and_fac_ade_lighting', 10, ARRAY[]::text[], false),
  (15, 3, 'External services', 'Services', 'Fire riser / wet riser and hydrant valves (if applicable)', 'fire_riser_wet_riser_and_hydrant_valves_if_applicable', 10, ARRAY[]::text[], false),
  (16, 4, 'Lift and common areas', 'Lift & common', 'Lift machine room / headroom ready', 'lift_machine_room_headroom_ready', 10, ARRAY[]::text[], false),
  (17, 4, 'Lift and common areas', 'Lift & common', 'Lift installation', 'lift_installation', 10, ARRAY[]::text[], false),
  (18, 4, 'Lift and common areas', 'Lift & common', 'Lift load test and licence', 'lift_load_test_and_licence', 10, ARRAY[]::text[], true),
  (19, 4, 'Lift and common areas', 'Lift & common', 'Staircase railings and lobby finishes', 'staircase_railings_and_lobby_finishes', 10, ARRAY[]::text[], false),
  (20, 4, 'Lift and common areas', 'Lift & common', 'Terrace access door, signage and safety railing', 'terrace_access_door_signage_and_safety_railing', 10, ARRAY[]::text[], false)
) AS v(step_number, phase_number, phase_name, phase_stage, title, step_key, phase_weight, alias_keys, photo_expected)
WHERE t.key = 'external_v2'
ON CONFLICT (template_id, step_number) DO UPDATE SET
  phase_number = EXCLUDED.phase_number, phase_name = EXCLUDED.phase_name, phase_stage = EXCLUDED.phase_stage,
  title = EXCLUDED.title, step_key = EXCLUDED.step_key, phase_weight = EXCLUDED.phase_weight,
  alias_keys = EXCLUDED.alias_keys, photo_expected = EXCLUDED.photo_expected;

-- Outside · whole building (Mivan) (20 steps)
INSERT INTO public.progression_templates (key, name, version, is_active, method, track, base_key)
VALUES ('external_mivan_v2', 'Outside · whole building (Mivan)', 2, TRUE, 'mivan', 'external', 'external_mivan_v2')
ON CONFLICT (key) DO UPDATE SET name = EXCLUDED.name, version = 2, method = EXCLUDED.method, track = EXCLUDED.track, base_key = EXCLUDED.base_key;
INSERT INTO public.progression_template_steps
  (template_id, step_number, phase_number, phase_name, phase_stage, title, step_key, phase_weight, alias_keys, photo_expected)
SELECT t.id, v.step_number, v.phase_number, v.phase_name, v.phase_stage, v.title, v.step_key, v.phase_weight, v.alias_keys, v.photo_expected
FROM public.progression_templates t,
(VALUES
  (1, 1, 'Scaffolding', 'Preparation', 'External scaffolding / gondola erected and certified', 'external_scaffolding_gondola_erected_and_certified', 5, ARRAY[]::text[], true),
  (2, 1, 'Scaffolding', 'Preparation', 'Façade survey: plumb, level and line marking', 'fac_ade_survey_plumb_level_and_line_marking', 5, ARRAY[]::text[], false),
  (3, 1, 'Scaffolding', 'Preparation', 'Scaffolding removal and touch-ups', 'scaffolding_removal_and_touch_ups', 5, ARRAY[]::text[], false),
  (4, 2, 'Terrace and roof waterproofing', 'Waterproofing', 'Terrace slope screed / brick bat coba and waterproofing membrane', 'terrace_slope_screed_brick_bat_coba_and_waterproofing_membrane', 10, ARRAY[]::text[], true),
  (5, 2, 'Terrace and roof waterproofing', 'Waterproofing', 'Terrace ponding test (72 hours)', 'terrace_ponding_test_72_hours', 10, ARRAY[]::text[], true),
  (6, 2, 'Terrace and roof waterproofing', 'Waterproofing', 'Terrace protection screed / china mosaic / tiles', 'terrace_protection_screed_china_mosaic_tiles', 10, ARRAY[]::text[], true),
  (7, 2, 'Terrace and roof waterproofing', 'Waterproofing', 'Parapet coping and drip moulds', 'parapet_coping_and_drip_moulds', 10, ARRAY[]::text[], false),
  (8, 2, 'Terrace and roof waterproofing', 'Waterproofing', 'Overhead water tank waterproofing and leak test', 'overhead_water_tank_waterproofing_and_leak_test', 10, ARRAY[]::text[], true),
  (9, 2, 'Terrace and roof waterproofing', 'Waterproofing', 'Lift pit and basement waterproofing (if applicable)', 'lift_pit_and_basement_waterproofing_if_applicable', 10, ARRAY[]::text[], true),
  (10, 3, 'External services', 'Services', 'Rainwater down-takes and soil / waste stacks', 'rainwater_down_takes_and_soil_waste_stacks', 10, ARRAY[]::text[], false),
  (11, 3, 'External services', 'Services', 'Plumbing shafts closed and access doors fitted', 'plumbing_shafts_closed_and_access_doors_fitted', 10, ARRAY[]::text[], false),
  (12, 3, 'External services', 'Services', 'Overhead tank piping and pumps', 'overhead_tank_piping_and_pumps', 10, ARRAY[]::text[], false),
  (13, 3, 'External services', 'Services', 'Lightning arrestor and earthing grid', 'lightning_arrestor_and_earthing_grid', 10, ARRAY[]::text[], true),
  (14, 3, 'External services', 'Services', 'External lighting and façade lighting', 'external_lighting_and_fac_ade_lighting', 10, ARRAY[]::text[], false),
  (15, 3, 'External services', 'Services', 'Fire riser / wet riser and hydrant valves (if applicable)', 'fire_riser_wet_riser_and_hydrant_valves_if_applicable', 10, ARRAY[]::text[], false),
  (16, 4, 'Lift and common areas', 'Lift & common', 'Lift machine room / headroom ready', 'lift_machine_room_headroom_ready', 10, ARRAY[]::text[], false),
  (17, 4, 'Lift and common areas', 'Lift & common', 'Lift installation', 'lift_installation', 10, ARRAY[]::text[], false),
  (18, 4, 'Lift and common areas', 'Lift & common', 'Lift load test and licence', 'lift_load_test_and_licence', 10, ARRAY[]::text[], true),
  (19, 4, 'Lift and common areas', 'Lift & common', 'Staircase railings and lobby finishes', 'staircase_railings_and_lobby_finishes', 10, ARRAY[]::text[], false),
  (20, 4, 'Lift and common areas', 'Lift & common', 'Terrace access door, signage and safety railing', 'terrace_access_door_signage_and_safety_railing', 10, ARRAY[]::text[], false)
) AS v(step_number, phase_number, phase_name, phase_stage, title, step_key, phase_weight, alias_keys, photo_expected)
WHERE t.key = 'external_mivan_v2'
ON CONFLICT (template_id, step_number) DO UPDATE SET
  phase_number = EXCLUDED.phase_number, phase_name = EXCLUDED.phase_name, phase_stage = EXCLUDED.phase_stage,
  title = EXCLUDED.title, step_key = EXCLUDED.step_key, phase_weight = EXCLUDED.phase_weight,
  alias_keys = EXCLUDED.alias_keys, photo_expected = EXCLUDED.photo_expected;

-- Outside · whole building (Hybrid) (20 steps)
INSERT INTO public.progression_templates (key, name, version, is_active, method, track, base_key)
VALUES ('external_hybrid_v2', 'Outside · whole building (Hybrid)', 2, TRUE, 'hybrid', 'external', 'external_hybrid_v2')
ON CONFLICT (key) DO UPDATE SET name = EXCLUDED.name, version = 2, method = EXCLUDED.method, track = EXCLUDED.track, base_key = EXCLUDED.base_key;
INSERT INTO public.progression_template_steps
  (template_id, step_number, phase_number, phase_name, phase_stage, title, step_key, phase_weight, alias_keys, photo_expected)
SELECT t.id, v.step_number, v.phase_number, v.phase_name, v.phase_stage, v.title, v.step_key, v.phase_weight, v.alias_keys, v.photo_expected
FROM public.progression_templates t,
(VALUES
  (1, 1, 'Scaffolding', 'Preparation', 'External scaffolding / gondola erected and certified', 'external_scaffolding_gondola_erected_and_certified', 5, ARRAY[]::text[], true),
  (2, 1, 'Scaffolding', 'Preparation', 'Façade survey: plumb, level and line marking', 'fac_ade_survey_plumb_level_and_line_marking', 5, ARRAY[]::text[], false),
  (3, 1, 'Scaffolding', 'Preparation', 'Scaffolding removal and touch-ups', 'scaffolding_removal_and_touch_ups', 5, ARRAY[]::text[], false),
  (4, 2, 'Terrace and roof waterproofing', 'Waterproofing', 'Terrace slope screed / brick bat coba and waterproofing membrane', 'terrace_slope_screed_brick_bat_coba_and_waterproofing_membrane', 10, ARRAY[]::text[], true),
  (5, 2, 'Terrace and roof waterproofing', 'Waterproofing', 'Terrace ponding test (72 hours)', 'terrace_ponding_test_72_hours', 10, ARRAY[]::text[], true),
  (6, 2, 'Terrace and roof waterproofing', 'Waterproofing', 'Terrace protection screed / china mosaic / tiles', 'terrace_protection_screed_china_mosaic_tiles', 10, ARRAY[]::text[], true),
  (7, 2, 'Terrace and roof waterproofing', 'Waterproofing', 'Parapet coping and drip moulds', 'parapet_coping_and_drip_moulds', 10, ARRAY[]::text[], false),
  (8, 2, 'Terrace and roof waterproofing', 'Waterproofing', 'Overhead water tank waterproofing and leak test', 'overhead_water_tank_waterproofing_and_leak_test', 10, ARRAY[]::text[], true),
  (9, 2, 'Terrace and roof waterproofing', 'Waterproofing', 'Lift pit and basement waterproofing (if applicable)', 'lift_pit_and_basement_waterproofing_if_applicable', 10, ARRAY[]::text[], true),
  (10, 3, 'External services', 'Services', 'Rainwater down-takes and soil / waste stacks', 'rainwater_down_takes_and_soil_waste_stacks', 10, ARRAY[]::text[], false),
  (11, 3, 'External services', 'Services', 'Plumbing shafts closed and access doors fitted', 'plumbing_shafts_closed_and_access_doors_fitted', 10, ARRAY[]::text[], false),
  (12, 3, 'External services', 'Services', 'Overhead tank piping and pumps', 'overhead_tank_piping_and_pumps', 10, ARRAY[]::text[], false),
  (13, 3, 'External services', 'Services', 'Lightning arrestor and earthing grid', 'lightning_arrestor_and_earthing_grid', 10, ARRAY[]::text[], true),
  (14, 3, 'External services', 'Services', 'External lighting and façade lighting', 'external_lighting_and_fac_ade_lighting', 10, ARRAY[]::text[], false),
  (15, 3, 'External services', 'Services', 'Fire riser / wet riser and hydrant valves (if applicable)', 'fire_riser_wet_riser_and_hydrant_valves_if_applicable', 10, ARRAY[]::text[], false),
  (16, 4, 'Lift and common areas', 'Lift & common', 'Lift machine room / headroom ready', 'lift_machine_room_headroom_ready', 10, ARRAY[]::text[], false),
  (17, 4, 'Lift and common areas', 'Lift & common', 'Lift installation', 'lift_installation', 10, ARRAY[]::text[], false),
  (18, 4, 'Lift and common areas', 'Lift & common', 'Lift load test and licence', 'lift_load_test_and_licence', 10, ARRAY[]::text[], true),
  (19, 4, 'Lift and common areas', 'Lift & common', 'Staircase railings and lobby finishes', 'staircase_railings_and_lobby_finishes', 10, ARRAY[]::text[], false),
  (20, 4, 'Lift and common areas', 'Lift & common', 'Terrace access door, signage and safety railing', 'terrace_access_door_signage_and_safety_railing', 10, ARRAY[]::text[], false)
) AS v(step_number, phase_number, phase_name, phase_stage, title, step_key, phase_weight, alias_keys, photo_expected)
WHERE t.key = 'external_hybrid_v2'
ON CONFLICT (template_id, step_number) DO UPDATE SET
  phase_number = EXCLUDED.phase_number, phase_name = EXCLUDED.phase_name, phase_stage = EXCLUDED.phase_stage,
  title = EXCLUDED.title, step_key = EXCLUDED.step_key, phase_weight = EXCLUDED.phase_weight,
  alias_keys = EXCLUDED.alias_keys, photo_expected = EXCLUDED.photo_expected;

-- Outside · per floor (conventional) (5 steps)
INSERT INTO public.progression_templates (key, name, version, is_active, method, track, base_key)
VALUES ('external_floor_v2', 'Outside · per floor (conventional)', 2, TRUE, 'conventional', 'external_floor', 'external_floor_v2')
ON CONFLICT (key) DO UPDATE SET name = EXCLUDED.name, version = 2, method = EXCLUDED.method, track = EXCLUDED.track, base_key = EXCLUDED.base_key;
INSERT INTO public.progression_template_steps
  (template_id, step_number, phase_number, phase_name, phase_stage, title, step_key, phase_weight, alias_keys, photo_expected)
SELECT t.id, v.step_number, v.phase_number, v.phase_name, v.phase_stage, v.title, v.step_key, v.phase_weight, v.alias_keys, v.photo_expected
FROM public.progression_templates t,
(VALUES
  (1, 1, 'External plaster', 'External plaster', 'External plaster: bonding coat, mesh, two coats and curing', 'external_plaster_bonding_coat_mesh_two_coats_and_curing', 15, ARRAY[]::text[], false),
  (2, 2, 'Waterproofing', 'Waterproofing', 'External waterproof coating and window sealing', 'external_waterproof_coating_and_window_sealing', 10, ARRAY[]::text[], true),
  (3, 3, 'Putty / primer', 'External paint', 'Putty / texture and primer', 'putty_texture_and_primer', 10, ARRAY[]::text[], false),
  (4, 4, 'Painting', 'External paint', 'External paint coats', 'external_paint_coats', 15, ARRAY[]::text[], false),
  (5, 5, 'Façade', 'Façade', 'Façade: grills, glazing and cladding', 'fac_ade_grills_glazing_and_cladding', 15, ARRAY[]::text[], false)
) AS v(step_number, phase_number, phase_name, phase_stage, title, step_key, phase_weight, alias_keys, photo_expected)
WHERE t.key = 'external_floor_v2'
ON CONFLICT (template_id, step_number) DO UPDATE SET
  phase_number = EXCLUDED.phase_number, phase_name = EXCLUDED.phase_name, phase_stage = EXCLUDED.phase_stage,
  title = EXCLUDED.title, step_key = EXCLUDED.step_key, phase_weight = EXCLUDED.phase_weight,
  alias_keys = EXCLUDED.alias_keys, photo_expected = EXCLUDED.photo_expected;

-- Outside · per floor (Mivan) (5 steps)
INSERT INTO public.progression_templates (key, name, version, is_active, method, track, base_key)
VALUES ('external_floor_mivan_v2', 'Outside · per floor (Mivan)', 2, TRUE, 'mivan', 'external_floor', 'external_floor_mivan_v2')
ON CONFLICT (key) DO UPDATE SET name = EXCLUDED.name, version = 2, method = EXCLUDED.method, track = EXCLUDED.track, base_key = EXCLUDED.base_key;
INSERT INTO public.progression_template_steps
  (template_id, step_number, phase_number, phase_name, phase_stage, title, step_key, phase_weight, alias_keys, photo_expected)
SELECT t.id, v.step_number, v.phase_number, v.phase_name, v.phase_stage, v.title, v.step_key, v.phase_weight, v.alias_keys, v.photo_expected
FROM public.progression_templates t,
(VALUES
  (1, 1, 'RCC surface finish', 'External base', 'RCC surface: fin removal, tie-holes and texture base', 'rcc_surface_fin_removal_tie_holes_and_texture_base', 15, ARRAY[]::text[], false),
  (2, 2, 'Waterproofing', 'Waterproofing', 'External waterproof coating and window sealing', 'external_waterproof_coating_and_window_sealing', 10, ARRAY[]::text[], true),
  (3, 3, 'Putty / primer', 'External paint', 'Putty / texture and primer', 'putty_texture_and_primer', 10, ARRAY[]::text[], false),
  (4, 4, 'Painting', 'External paint', 'External paint coats', 'external_paint_coats', 15, ARRAY[]::text[], false),
  (5, 5, 'Façade', 'Façade', 'Façade: grills, glazing and cladding', 'fac_ade_grills_glazing_and_cladding', 15, ARRAY[]::text[], false)
) AS v(step_number, phase_number, phase_name, phase_stage, title, step_key, phase_weight, alias_keys, photo_expected)
WHERE t.key = 'external_floor_mivan_v2'
ON CONFLICT (template_id, step_number) DO UPDATE SET
  phase_number = EXCLUDED.phase_number, phase_name = EXCLUDED.phase_name, phase_stage = EXCLUDED.phase_stage,
  title = EXCLUDED.title, step_key = EXCLUDED.step_key, phase_weight = EXCLUDED.phase_weight,
  alias_keys = EXCLUDED.alias_keys, photo_expected = EXCLUDED.photo_expected;

-- Outside · per floor (Hybrid) (5 steps)
INSERT INTO public.progression_templates (key, name, version, is_active, method, track, base_key)
VALUES ('external_floor_hybrid_v2', 'Outside · per floor (Hybrid)', 2, TRUE, 'hybrid', 'external_floor', 'external_floor_hybrid_v2')
ON CONFLICT (key) DO UPDATE SET name = EXCLUDED.name, version = 2, method = EXCLUDED.method, track = EXCLUDED.track, base_key = EXCLUDED.base_key;
INSERT INTO public.progression_template_steps
  (template_id, step_number, phase_number, phase_name, phase_stage, title, step_key, phase_weight, alias_keys, photo_expected)
SELECT t.id, v.step_number, v.phase_number, v.phase_name, v.phase_stage, v.title, v.step_key, v.phase_weight, v.alias_keys, v.photo_expected
FROM public.progression_templates t,
(VALUES
  (1, 1, 'RCC surface finish', 'External base', 'RCC surface: fin removal, tie-holes and texture base', 'rcc_surface_fin_removal_tie_holes_and_texture_base', 15, ARRAY[]::text[], false),
  (2, 2, 'Waterproofing', 'Waterproofing', 'External waterproof coating and window sealing', 'external_waterproof_coating_and_window_sealing', 10, ARRAY[]::text[], true),
  (3, 3, 'Putty / primer', 'External paint', 'Putty / texture and primer', 'putty_texture_and_primer', 10, ARRAY[]::text[], false),
  (4, 4, 'Painting', 'External paint', 'External paint coats', 'external_paint_coats', 15, ARRAY[]::text[], false),
  (5, 5, 'Façade', 'Façade', 'Façade: grills, glazing and cladding', 'fac_ade_grills_glazing_and_cladding', 15, ARRAY[]::text[], false)
) AS v(step_number, phase_number, phase_name, phase_stage, title, step_key, phase_weight, alias_keys, photo_expected)
WHERE t.key = 'external_floor_hybrid_v2'
ON CONFLICT (template_id, step_number) DO UPDATE SET
  phase_number = EXCLUDED.phase_number, phase_name = EXCLUDED.phase_name, phase_stage = EXCLUDED.phase_stage,
  title = EXCLUDED.title, step_key = EXCLUDED.step_key, phase_weight = EXCLUDED.phase_weight,
  alias_keys = EXCLUDED.alias_keys, photo_expected = EXCLUDED.photo_expected;

-- Whole-building lists are shorter now: hide the steps past the new end
-- (and show again any that are back in range on a re-run).
UPDATE public.progression_template_steps ts
   SET hidden_at = CASE WHEN ts.step_number > n.cnt THEN COALESCE(ts.hidden_at, NOW()) ELSE NULL END
  FROM public.progression_templates t,
       (VALUES ('external_v2', 20), ('external_mivan_v2', 20), ('external_hybrid_v2', 20)) AS n(key, cnt)
 WHERE t.key = n.key AND t.project_id IS NULL AND ts.template_id = t.id;

-- ---------------------------------------------------------------------------
-- reconcile_progression_v2: also an outside list on every floor
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reconcile_progression_v2(p_project UUID, p_actor UUID DEFAULT NULL)
RETURNS TABLE (created INT, switched INT, carried INT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_project_method TEXT;
  r            RECORD;
  v_key        TEXT;
  v_template   UUID;
  v_active     RECORD;
  v_has_active BOOLEAN;
  v_new        UUID;
  v_created    INT := 0;
  v_switched   INT := 0;
  v_carried    INT := 0;
  v_n          INT;
BEGIN
  SELECT COALESCE(construction_method, 'conventional') INTO v_project_method FROM public.projects WHERE id = p_project;
  IF NOT FOUND THEN RETURN; END IF;
  UPDATE public.projects SET progression_version = 2 WHERE id = p_project;

  FOR r IN
    -- Inside: every floor x structure / finishing
    SELECT f.id AS floor_id, b.id AS building_id, t.track,
           COALESCE(f.construction_method, b.construction_method, v_project_method) AS method,
           COALESCE(f.level_type, 'typical') AS level_type
      FROM public.floors f JOIN public.buildings b ON b.id = f.building_id
     CROSS JOIN (VALUES ('pre_slab'), ('post_slab')) AS t(track)
     WHERE b.project_id = p_project AND b.deleted_at IS NULL AND f.deleted_at IS NULL
    UNION ALL
    -- Outside per floor (065): every floor except basements
    SELECT f.id, b.id, 'external_floor', COALESCE(b.construction_method, v_project_method), COALESCE(f.level_type, 'typical')
      FROM public.floors f JOIN public.buildings b ON b.id = f.building_id
     WHERE b.project_id = p_project AND b.deleted_at IS NULL AND f.deleted_at IS NULL
       AND COALESCE(f.level_type, 'typical') <> 'basement'
    UNION ALL
    -- Outside: every building (whole-building work)
    SELECT NULL::uuid, b.id, 'external', COALESCE(b.construction_method, v_project_method), NULL::text
      FROM public.buildings b WHERE b.project_id = p_project AND b.deleted_at IS NULL
    UNION ALL
    -- Site works: the project
    SELECT NULL::uuid, NULL::uuid, 'site', v_project_method, NULL::text
  LOOP
    v_key := CASE
      WHEN r.track = 'site' THEN 'site_v2'
      -- Level types (063): basements and terraces have their own structure;
      -- basements, stilts, podiums, refuge floors and terraces their own finishing.
      WHEN r.track = 'pre_slab' AND r.level_type IN ('basement', 'terrace') THEN 'pre_slab_' || r.level_type || '_v2'
      WHEN r.track = 'post_slab' AND r.level_type IN ('basement', 'stilt', 'podium', 'refuge', 'terrace') THEN 'post_slab_' || r.level_type || '_v2'
      WHEN r.method = 'conventional' THEN r.track || '_v2'
      ELSE r.track || '_' || r.method || '_v2' END;
    v_template := NULL;
    -- A project's own (edited) copy wins over the BuildView list.
    SELECT id INTO v_template FROM public.progression_templates
     WHERE base_key = v_key AND project_id = p_project AND is_active LIMIT 1;
    IF v_template IS NULL THEN
      SELECT id INTO v_template FROM public.progression_templates
       WHERE key = v_key AND project_id IS NULL AND is_active LIMIT 1;
    END IF;
    IF v_template IS NULL THEN CONTINUE; END IF;

    SELECT * INTO v_active FROM public.project_progressions pp
     WHERE pp.project_id = p_project AND pp.track = r.track AND pp.deleted_at IS NULL
       AND ((r.track IN ('pre_slab', 'post_slab', 'external_floor') AND pp.floor_id = r.floor_id)
         OR (r.track = 'external' AND pp.building_id = r.building_id)
         OR r.track = 'site')
     LIMIT 1;
    v_has_active := FOUND;

    IF v_has_active THEN
      IF v_active.template_id = v_template THEN
        -- Same list: add any steps the (edited) list gained since.
        INSERT INTO public.project_progression_steps (progression_id, template_step_id, step_number, status, source)
        SELECT v_active.id, ts.id, ts.step_number, 'pending', 'manual'
          FROM public.progression_template_steps ts
         WHERE ts.template_id = v_template AND ts.hidden_at IS NULL
           AND NOT EXISTS (SELECT 1 FROM public.project_progression_steps x
                            WHERE x.progression_id = v_active.id AND x.template_step_id = ts.id);
        CONTINUE;
      END IF;
      UPDATE public.project_progressions SET deleted_at = NOW(), deleted_by = p_actor WHERE id = v_active.id;
    END IF;

    INSERT INTO public.project_progressions
      (project_id, floor_id, building_id, template_id, track, planned_start_date, planned_end_date, created_by, updated_by)
    VALUES (p_project, r.floor_id, r.building_id, v_template, r.track,
            CASE WHEN v_has_active THEN v_active.planned_start_date END,
            CASE WHEN v_has_active THEN v_active.planned_end_date END, p_actor, p_actor)
    RETURNING id INTO v_new;

    -- Carry over: a step is done when every old step it replaces was done
    -- (matched by step key or alias); in progress when any was started.
    INSERT INTO public.project_progression_steps
      (progression_id, template_step_id, step_number, status,
       started_at, started_by, ended_at, ended_by, completed_at, completed_by,
       work_date, note, evidence_tour_id, evidence_note,
       verification_status, verified_by, verified_at, verification_note, source)
    SELECT v_new, ts.id, ts.step_number,
           CASE WHEN o.n = 0 THEN 'pending'
                WHEN o.n_done = o.n THEN 'completed'
                WHEN o.n_active > 0 THEN 'in_progress'
                ELSE 'pending' END,
           CASE WHEN o.n_active > 0 THEN o.started_at END,
           CASE WHEN o.n_active > 0 THEN o.started_by END,
           CASE WHEN o.n > 0 AND o.n_done = o.n THEN o.ended_at END,
           CASE WHEN o.n > 0 AND o.n_done = o.n THEN o.ended_by END,
           CASE WHEN o.n > 0 AND o.n_done = o.n THEN o.ended_at END,
           CASE WHEN o.n > 0 AND o.n_done = o.n THEN o.ended_by END,
           CASE WHEN o.n > 0 AND o.n_done = o.n THEN o.work_date END,
           o.note, o.evidence_tour_id, NULL,
           CASE WHEN o.n > 0 AND o.n_done = o.n AND o.n_verified = o.n THEN 'verified' END,
           CASE WHEN o.n > 0 AND o.n_done = o.n AND o.n_verified = o.n THEN o.verified_by END,
           CASE WHEN o.n > 0 AND o.n_done = o.n AND o.n_verified = o.n THEN o.verified_at END,
           NULL, 'manual'
      FROM public.progression_template_steps ts
      LEFT JOIN LATERAL (
        SELECT COUNT(*) AS n,
               COUNT(*) FILTER (WHERE s.status = 'completed') AS n_done,
               COUNT(*) FILTER (WHERE s.status <> 'pending') AS n_active,
               COUNT(*) FILTER (WHERE s.verification_status = 'verified') AS n_verified,
               MIN(s.started_at) AS started_at,
               (ARRAY_AGG(s.started_by ORDER BY s.started_at) FILTER (WHERE s.started_by IS NOT NULL))[1] AS started_by,
               MAX(COALESCE(s.ended_at, s.completed_at)) AS ended_at,
               (ARRAY_AGG(COALESCE(s.ended_by, s.completed_by) ORDER BY COALESCE(s.ended_at, s.completed_at) DESC NULLS LAST))[1] AS ended_by,
               MAX(s.work_date) AS work_date,
               (ARRAY_AGG(s.note) FILTER (WHERE s.note IS NOT NULL))[1] AS note,
               (ARRAY_AGG(s.evidence_tour_id) FILTER (WHERE s.evidence_tour_id IS NOT NULL))[1] AS evidence_tour_id,
               (ARRAY_AGG(s.verified_by) FILTER (WHERE s.verified_by IS NOT NULL))[1] AS verified_by,
               MAX(s.verified_at) AS verified_at
          FROM public.project_progression_steps s
          JOIN public.progression_template_steps ots ON ots.id = s.template_step_id
         WHERE v_has_active AND s.progression_id = v_active.id
           AND (ots.step_key = ts.step_key OR ots.step_key = ANY (ts.alias_keys))
      ) o ON TRUE
     WHERE ts.template_id = v_template AND ts.hidden_at IS NULL;

    IF v_has_active THEN
      v_switched := v_switched + 1;
      SELECT COUNT(*) INTO v_n FROM public.project_progression_steps WHERE progression_id = v_new AND status <> 'pending';
      v_carried := v_carried + v_n;
    ELSE
      v_created := v_created + 1;
    END IF;
  END LOOP;

  RETURN QUERY SELECT v_created, v_switched, v_carried;
END;
$$;

REVOKE ALL ON FUNCTION public.reconcile_progression_v2(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reconcile_progression_v2(UUID, UUID) TO service_role;

-- Give every v2 project its per-floor outside lists now.
SELECT p.id, x.*
  FROM public.projects p CROSS JOIN LATERAL public.reconcile_progression_v2(p.id, NULL) x
 WHERE p.progression_version = 2;

-- ---------------------------------------------------------------------------
-- Carry the façade grid (062) into the plaster step's faces
-- ---------------------------------------------------------------------------
INSERT INTO public.progression_step_faces (step_id, project_id, face, state, done_date, updated_by, updated_at)
SELECT s.id, fc.project_id,
       CASE fc.elevation WHEN 'north' THEN 'front' WHEN 'south' THEN 'rear' WHEN 'west' THEN 'left' ELSE 'right' END,
       CASE fc.stage WHEN 'na' THEN 'na' ELSE 'done' END,
       CASE WHEN fc.stage = 'cured' THEN (fc.updated_at AT TIME ZONE 'Asia/Kolkata')::date END,
       fc.updated_by, fc.updated_at
  FROM public.facade_cells fc
  JOIN public.project_progressions pp ON pp.floor_id = fc.floor_id AND pp.track = 'external_floor' AND pp.deleted_at IS NULL
  JOIN public.project_progression_steps s ON s.progression_id = pp.id
  JOIN public.progression_template_steps ts ON ts.id = s.template_step_id AND ts.phase_number = 1
 WHERE fc.stage IN ('cured', 'na')
ON CONFLICT (step_id, face) DO NOTHING;

-- Base coat / final coat / cured: the plaster step is under way.
UPDATE public.project_progression_steps s
   SET status = 'in_progress',
       started_at = COALESCE(s.started_at, fc.updated_at),
       started_by = COALESCE(s.started_by, fc.updated_by)
  FROM public.facade_cells fc,
       public.project_progressions pp,
       public.progression_template_steps ts
 WHERE pp.floor_id = fc.floor_id AND pp.track = 'external_floor' AND pp.deleted_at IS NULL
   AND s.progression_id = pp.id AND ts.id = s.template_step_id AND ts.phase_number = 1
   AND s.status = 'pending'
   AND fc.stage IN ('base_coat', 'final_coat', 'cured');

NOTIFY pgrst, 'reload schema';

-- Check: per-floor outside lists, faces carried over, and each Outside list's steps.
SELECT 'per-floor outside lists' AS what, COUNT(*) AS n
  FROM public.project_progressions WHERE track = 'external_floor' AND deleted_at IS NULL
UNION ALL
SELECT 'faces recorded', COUNT(*) FROM public.progression_step_faces
UNION ALL
SELECT 'list: ' || t.key, COUNT(s.id) FILTER (WHERE s.hidden_at IS NULL)
  FROM public.progression_templates t JOIN public.progression_template_steps s ON s.template_id = t.id
 WHERE t.project_id IS NULL AND t.key LIKE 'external%'
 GROUP BY t.key;
