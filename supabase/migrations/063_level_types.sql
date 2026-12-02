-- =============================================================================
-- 063 — Level types: basement, stilt, ground, podium, typical, refuge, terrace
--
-- * floors.level_type (default 'typical'). Existing floors are typed from
--   their names (B1 / Basement, Stilt, Ground, P1 / Podium, Refuge, Terrace)
--   and each building's floors are re-ordered bottom to top.
-- * New v2 lists: basement structure + finishing, stilt / parking, podium,
--   refuge floor, terrace structure + finishing. Ground and typical floors
--   keep today's lists. Generated from src/lib/progression/library-v2.ts.
-- * reconcile_progression_v2 picks a floor's lists by its level type. It is
--   run here for every v2 project with a non-typical floor; work carries
--   over by step key (shared steps), old checklists are archived, not deleted.
--
-- Apply in Supabase → SQL Editor. Safe to re-run.
-- =============================================================================

ALTER TABLE public.floors ADD COLUMN IF NOT EXISTS level_type TEXT NOT NULL DEFAULT 'typical';
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'floors_level_type_check') THEN
    ALTER TABLE public.floors ADD CONSTRAINT floors_level_type_check
      CHECK (level_type IN ('basement', 'stilt', 'ground', 'podium', 'typical', 'refuge', 'terrace'));
  END IF;
END $$;

-- Type existing floors from their names (only those still 'typical').
UPDATE public.floors f SET level_type = CASE
    WHEN lower(f.name) ~ '^(b\s*[0-9]+|lb|ub)$' OR lower(f.name) LIKE '%basement%' THEN 'basement'
    WHEN lower(f.name) ~ '^p\s*[0-9]+$' OR lower(f.name) LIKE '%podium%' THEN 'podium'
    WHEN lower(f.name) LIKE '%stilt%' OR lower(f.name) LIKE '%parking%' THEN 'stilt'
    WHEN lower(f.name) ~ '^(g|gf|ground|ground floor|upper ground|ug|lower ground|lg)$' OR lower(f.name) LIKE 'ground%' THEN 'ground'
    WHEN lower(f.name) LIKE '%refuge%' THEN 'refuge'
    WHEN lower(f.name) LIKE '%terrace%' OR lower(f.name) LIKE '%roof%' THEN 'terrace'
    ELSE 'typical' END
 WHERE f.level_type = 'typical';

-- Re-order each building bottom to top: by type, then the order already set
-- (deeper basements first when named B1, B2…).
WITH ranked AS (
  SELECT f.id,
         ROW_NUMBER() OVER (
           PARTITION BY f.building_id
           ORDER BY CASE f.level_type
                      WHEN 'basement' THEN 0 WHEN 'stilt' THEN 1 WHEN 'ground' THEN 1
                      WHEN 'podium' THEN 2 WHEN 'terrace' THEN 4 ELSE 3 END,
                    CASE WHEN f.level_type = 'basement'
                         THEN -COALESCE(NULLIF(regexp_replace(f.name, '[^0-9]', '', 'g'), '')::int, 0) END,
                    f.sort_order, f.name
         ) AS rn
    FROM public.floors f
   WHERE f.deleted_at IS NULL
)
UPDATE public.floors f SET sort_order = ranked.rn FROM ranked WHERE ranked.id = f.id;

-- ---------------------------------------------------------------------------
-- Generated level-type lists
-- ---------------------------------------------------------------------------
-- Structure (basement) (15 steps)
INSERT INTO public.progression_templates (key, name, version, is_active, method, track, base_key)
VALUES ('pre_slab_basement_v2', 'Structure (basement)', 2, TRUE, 'conventional', 'pre_slab', 'pre_slab_basement_v2')
ON CONFLICT (key) DO UPDATE SET name = EXCLUDED.name, version = 2, method = EXCLUDED.method, track = EXCLUDED.track, base_key = EXCLUDED.base_key;
INSERT INTO public.progression_template_steps
  (template_id, step_number, phase_number, phase_name, phase_stage, title, step_key, phase_weight, alias_keys, photo_expected)
SELECT t.id, v.step_number, v.phase_number, v.phase_name, v.phase_stage, v.title, v.step_key, v.phase_weight, v.alias_keys, v.photo_expected
FROM public.progression_templates t,
(VALUES
  (1, 1, 'Excavation and shoring', 'Excavation', 'Excavation to formation level', 'excavation_to_formation_level', 8, ARRAY[]::text[], false),
  (2, 1, 'Excavation and shoring', 'Excavation', 'Shoring / soil nailing / sheet piling', 'shoring_soil_nailing_sheet_piling', 8, ARRAY[]::text[], false),
  (3, 1, 'Excavation and shoring', 'Excavation', 'Dewatering system running', 'dewatering_system_running', 8, ARRAY[]::text[], false),
  (4, 1, 'Excavation and shoring', 'Excavation', 'PCC below raft', 'pcc_below_raft', 8, ARRAY[]::text[], false),
  (5, 2, 'Raft and below-raft waterproofing', 'Raft', 'Below-raft waterproofing membrane and protection screed', 'below_raft_waterproofing_membrane_and_protection_screed', 14, ARRAY[]::text[], true),
  (6, 2, 'Raft and below-raft waterproofing', 'Raft', 'Raft reinforcement and waterstops at construction joints', 'raft_reinforcement_and_waterstops_at_construction_joints', 14, ARRAY[]::text[], true),
  (7, 2, 'Raft and below-raft waterproofing', 'Raft', 'Raft concreting and curing', 'raft_concreting_and_curing', 14, ARRAY[]::text[], false),
  (8, 3, 'Retaining walls', 'Retaining walls', 'Retaining wall reinforcement and formwork', 'retaining_wall_reinforcement_and_formwork', 10, ARRAY[]::text[], false),
  (9, 3, 'Retaining walls', 'Retaining walls', 'Retaining wall concreting and curing', 'retaining_wall_concreting_and_curing', 10, ARRAY[]::text[], false),
  (10, 3, 'Retaining walls', 'Retaining walls', 'External waterproofing of retaining walls', 'external_waterproofing_of_retaining_walls', 10, ARRAY[]::text[], true),
  (11, 3, 'Retaining walls', 'Retaining walls', 'Backfilling and compaction', 'backfilling_and_compaction', 10, ARRAY[]::text[], false),
  (12, 4, 'Basement slab', 'Structure', 'Column reinforcement, formwork and concreting', 'column_reinforcement_formwork_and_concreting', 8, ARRAY[]::text[], false),
  (13, 4, 'Basement slab', 'Structure', 'Slab staging, shuttering and reinforcement', 'slab_staging_shuttering_and_reinforcement', 8, ARRAY[]::text[], false),
  (14, 4, 'Basement slab', 'Structure', 'Pre-pour inspection (structural, MEP, safety)', 'pre_pour_inspection_structural_mep_safety', 8, ARRAY[]::text[], true),
  (15, 4, 'Basement slab', 'Structure', 'Slab concreting and curing', 'slab_concreting_and_curing', 8, ARRAY[]::text[], false)
) AS v(step_number, phase_number, phase_name, phase_stage, title, step_key, phase_weight, alias_keys, photo_expected)
WHERE t.key = 'pre_slab_basement_v2'
ON CONFLICT (template_id, step_number) DO UPDATE SET
  phase_number = EXCLUDED.phase_number, phase_name = EXCLUDED.phase_name, phase_stage = EXCLUDED.phase_stage,
  title = EXCLUDED.title, step_key = EXCLUDED.step_key, phase_weight = EXCLUDED.phase_weight,
  alias_keys = EXCLUDED.alias_keys, photo_expected = EXCLUDED.photo_expected;

-- Finishing (basement) (14 steps)
INSERT INTO public.progression_templates (key, name, version, is_active, method, track, base_key)
VALUES ('post_slab_basement_v2', 'Finishing (basement)', 2, TRUE, 'conventional', 'post_slab', 'post_slab_basement_v2')
ON CONFLICT (key) DO UPDATE SET name = EXCLUDED.name, version = 2, method = EXCLUDED.method, track = EXCLUDED.track, base_key = EXCLUDED.base_key;
INSERT INTO public.progression_template_steps
  (template_id, step_number, phase_number, phase_name, phase_stage, title, step_key, phase_weight, alias_keys, photo_expected)
SELECT t.id, v.step_number, v.phase_number, v.phase_name, v.phase_stage, v.title, v.step_key, v.phase_weight, v.alias_keys, v.photo_expected
FROM public.progression_templates t,
(VALUES
  (1, 1, 'Basement services', 'Services', 'Electrical: cable trays, lighting and DBs', 'electrical_cable_trays_lighting_and_dbs', 20, ARRAY[]::text[], false),
  (2, 1, 'Basement services', 'Services', 'Fire sprinklers and hydrant lines', 'fire_sprinklers_and_hydrant_lines', 20, ARRAY[]::text[], true),
  (3, 1, 'Basement services', 'Services', 'Drainage and plumbing lines (soffit-hung)', 'drainage_and_plumbing_lines_soffit_hung', 20, ARRAY[]::text[], false),
  (4, 1, 'Basement services', 'Services', 'Ventilation: jet fans and CO sensors', 'ventilation_jet_fans_and_co_sensors', 20, ARRAY[]::text[], false),
  (5, 1, 'Basement services', 'Services', 'Sump pits and dewatering pumps tested', 'sump_pits_and_dewatering_pumps_tested', 20, ARRAY[]::text[], true),
  (6, 2, 'Leak check and repairs', 'Leak check', 'Leak inspection and water test of walls and slab', 'leak_inspection_and_water_test_of_walls_and_slab', 10, ARRAY[]::text[], true),
  (7, 2, 'Leak check and repairs', 'Leak check', 'Crack and tie-hole grouting', 'crack_and_tie_hole_grouting', 10, ARRAY[]::text[], false),
  (8, 3, 'Parking flooring', 'Flooring', 'Floor hardener / trimix / VDF flooring', 'floor_hardener_trimix_vdf_flooring', 15, ARRAY[]::text[], false),
  (9, 3, 'Parking flooring', 'Flooring', 'Epoxy or PU coating (if specified)', 'epoxy_or_pu_coating_if_specified', 15, ARRAY[]::text[], false),
  (10, 3, 'Parking flooring', 'Flooring', 'Ramps: grooved finish and drainage channels', 'ramps_grooved_finish_and_drainage_channels', 15, ARRAY[]::text[], false),
  (11, 4, 'Markings and safety', 'Markings', 'Parking bay marking and numbering', 'parking_bay_marking_and_numbering', 15, ARRAY[]::text[], false),
  (12, 4, 'Markings and safety', 'Markings', 'Signage, convex mirrors and wheel stoppers', 'signage_convex_mirrors_and_wheel_stoppers', 15, ARRAY[]::text[], false),
  (13, 4, 'Markings and safety', 'Markings', 'Column guards and column painting', 'column_guards_and_column_painting', 15, ARRAY[]::text[], false),
  (14, 4, 'Markings and safety', 'Markings', 'Fire exits, emergency lighting and signage', 'fire_exits_emergency_lighting_and_signage', 15, ARRAY[]::text[], false)
) AS v(step_number, phase_number, phase_name, phase_stage, title, step_key, phase_weight, alias_keys, photo_expected)
WHERE t.key = 'post_slab_basement_v2'
ON CONFLICT (template_id, step_number) DO UPDATE SET
  phase_number = EXCLUDED.phase_number, phase_name = EXCLUDED.phase_name, phase_stage = EXCLUDED.phase_stage,
  title = EXCLUDED.title, step_key = EXCLUDED.step_key, phase_weight = EXCLUDED.phase_weight,
  alias_keys = EXCLUDED.alias_keys, photo_expected = EXCLUDED.photo_expected;

-- Finishing (stilt / parking) (14 steps)
INSERT INTO public.progression_templates (key, name, version, is_active, method, track, base_key)
VALUES ('post_slab_stilt_v2', 'Finishing (stilt / parking)', 2, TRUE, 'conventional', 'post_slab', 'post_slab_stilt_v2')
ON CONFLICT (key) DO UPDATE SET name = EXCLUDED.name, version = 2, method = EXCLUDED.method, track = EXCLUDED.track, base_key = EXCLUDED.base_key;
INSERT INTO public.progression_template_steps
  (template_id, step_number, phase_number, phase_name, phase_stage, title, step_key, phase_weight, alias_keys, photo_expected)
SELECT t.id, v.step_number, v.phase_number, v.phase_name, v.phase_stage, v.title, v.step_key, v.phase_weight, v.alias_keys, v.photo_expected
FROM public.progression_templates t,
(VALUES
  (1, 1, 'Parking services', 'Services', 'Electrical: cable trays, lighting and DBs', 'electrical_cable_trays_lighting_and_dbs', 20, ARRAY[]::text[], false),
  (2, 1, 'Parking services', 'Services', 'Fire sprinklers and hydrant lines', 'fire_sprinklers_and_hydrant_lines', 20, ARRAY[]::text[], true),
  (3, 1, 'Parking services', 'Services', 'Drainage and plumbing lines (soffit-hung)', 'drainage_and_plumbing_lines_soffit_hung', 20, ARRAY[]::text[], false),
  (4, 2, 'Ceiling and wall finish', 'Plaster', 'Soffit plaster / putty', 'soffit_plaster_putty', 15, ARRAY[]::text[], false),
  (5, 2, 'Ceiling and wall finish', 'Plaster', 'Column and wall plaster', 'column_and_wall_plaster', 15, ARRAY[]::text[], false),
  (6, 3, 'Parking flooring', 'Flooring', 'Floor hardener / trimix / VDF flooring', 'floor_hardener_trimix_vdf_flooring', 15, ARRAY[]::text[], false),
  (7, 3, 'Parking flooring', 'Flooring', 'Epoxy or PU coating (if specified)', 'epoxy_or_pu_coating_if_specified', 15, ARRAY[]::text[], false),
  (8, 3, 'Parking flooring', 'Flooring', 'Ramps: grooved finish and drainage channels', 'ramps_grooved_finish_and_drainage_channels', 15, ARRAY[]::text[], false),
  (9, 4, 'Entrance lobby', 'Lobby', 'Lobby flooring and wall cladding', 'lobby_flooring_and_wall_cladding', 10, ARRAY[]::text[], false),
  (10, 4, 'Entrance lobby', 'Lobby', 'Lobby false ceiling and lighting', 'lobby_false_ceiling_and_lighting', 10, ARRAY[]::text[], false),
  (11, 4, 'Entrance lobby', 'Lobby', 'Lift lobby, letterboxes and signage', 'lift_lobby_letterboxes_and_signage', 10, ARRAY[]::text[], false),
  (12, 5, 'Markings and safety', 'Markings', 'Parking bay marking and numbering', 'parking_bay_marking_and_numbering', 10, ARRAY[]::text[], false),
  (13, 5, 'Markings and safety', 'Markings', 'Signage, convex mirrors and wheel stoppers', 'signage_convex_mirrors_and_wheel_stoppers', 10, ARRAY[]::text[], false),
  (14, 5, 'Markings and safety', 'Markings', 'Column guards and column painting', 'column_guards_and_column_painting', 10, ARRAY[]::text[], false)
) AS v(step_number, phase_number, phase_name, phase_stage, title, step_key, phase_weight, alias_keys, photo_expected)
WHERE t.key = 'post_slab_stilt_v2'
ON CONFLICT (template_id, step_number) DO UPDATE SET
  phase_number = EXCLUDED.phase_number, phase_name = EXCLUDED.phase_name, phase_stage = EXCLUDED.phase_stage,
  title = EXCLUDED.title, step_key = EXCLUDED.step_key, phase_weight = EXCLUDED.phase_weight,
  alias_keys = EXCLUDED.alias_keys, photo_expected = EXCLUDED.photo_expected;

-- Finishing (podium) (15 steps)
INSERT INTO public.progression_templates (key, name, version, is_active, method, track, base_key)
VALUES ('post_slab_podium_v2', 'Finishing (podium)', 2, TRUE, 'conventional', 'post_slab', 'post_slab_podium_v2')
ON CONFLICT (key) DO UPDATE SET name = EXCLUDED.name, version = 2, method = EXCLUDED.method, track = EXCLUDED.track, base_key = EXCLUDED.base_key;
INSERT INTO public.progression_template_steps
  (template_id, step_number, phase_number, phase_name, phase_stage, title, step_key, phase_weight, alias_keys, photo_expected)
SELECT t.id, v.step_number, v.phase_number, v.phase_name, v.phase_stage, v.title, v.step_key, v.phase_weight, v.alias_keys, v.photo_expected
FROM public.progression_templates t,
(VALUES
  (1, 1, 'Podium waterproofing', 'Waterproofing', 'Podium top waterproofing membrane', 'podium_top_waterproofing_membrane', 20, ARRAY[]::text[], true),
  (2, 1, 'Podium waterproofing', 'Waterproofing', 'Podium ponding test (72 hours)', 'podium_ponding_test_72_hours', 20, ARRAY[]::text[], true),
  (3, 1, 'Podium waterproofing', 'Waterproofing', 'Protection screed and slope to drains', 'protection_screed_and_slope_to_drains', 20, ARRAY[]::text[], false),
  (4, 2, 'Parking services', 'Services', 'Electrical: cable trays, lighting and DBs', 'electrical_cable_trays_lighting_and_dbs', 15, ARRAY[]::text[], false),
  (5, 2, 'Parking services', 'Services', 'Fire sprinklers and hydrant lines', 'fire_sprinklers_and_hydrant_lines', 15, ARRAY[]::text[], true),
  (6, 2, 'Parking services', 'Services', 'Drainage and plumbing lines (soffit-hung)', 'drainage_and_plumbing_lines_soffit_hung', 15, ARRAY[]::text[], false),
  (7, 3, 'Parking flooring', 'Flooring', 'Floor hardener / trimix / VDF flooring', 'floor_hardener_trimix_vdf_flooring', 15, ARRAY[]::text[], false),
  (8, 3, 'Parking flooring', 'Flooring', 'Epoxy or PU coating (if specified)', 'epoxy_or_pu_coating_if_specified', 15, ARRAY[]::text[], false),
  (9, 3, 'Parking flooring', 'Flooring', 'Ramps: grooved finish and drainage channels', 'ramps_grooved_finish_and_drainage_channels', 15, ARRAY[]::text[], false),
  (10, 4, 'Podium top: landscape and amenities', 'Amenities', 'Soil filling, drainage cell and planters', 'soil_filling_drainage_cell_and_planters', 10, ARRAY[]::text[], false),
  (11, 4, 'Podium top: landscape and amenities', 'Amenities', 'Hardscape, paving and railings', 'hardscape_paving_and_railings', 10, ARRAY[]::text[], false),
  (12, 4, 'Podium top: landscape and amenities', 'Amenities', 'Amenity area finishes', 'amenity_area_finishes', 10, ARRAY[]::text[], false),
  (13, 5, 'Markings and safety', 'Markings', 'Parking bay marking and numbering', 'parking_bay_marking_and_numbering', 10, ARRAY[]::text[], false),
  (14, 5, 'Markings and safety', 'Markings', 'Signage, convex mirrors and wheel stoppers', 'signage_convex_mirrors_and_wheel_stoppers', 10, ARRAY[]::text[], false),
  (15, 5, 'Markings and safety', 'Markings', 'Column guards and column painting', 'column_guards_and_column_painting', 10, ARRAY[]::text[], false)
) AS v(step_number, phase_number, phase_name, phase_stage, title, step_key, phase_weight, alias_keys, photo_expected)
WHERE t.key = 'post_slab_podium_v2'
ON CONFLICT (template_id, step_number) DO UPDATE SET
  phase_number = EXCLUDED.phase_number, phase_name = EXCLUDED.phase_name, phase_stage = EXCLUDED.phase_stage,
  title = EXCLUDED.title, step_key = EXCLUDED.step_key, phase_weight = EXCLUDED.phase_weight,
  alias_keys = EXCLUDED.alias_keys, photo_expected = EXCLUDED.photo_expected;

-- Finishing (refuge floor) (10 steps)
INSERT INTO public.progression_templates (key, name, version, is_active, method, track, base_key)
VALUES ('post_slab_refuge_v2', 'Finishing (refuge floor)', 2, TRUE, 'conventional', 'post_slab', 'post_slab_refuge_v2')
ON CONFLICT (key) DO UPDATE SET name = EXCLUDED.name, version = 2, method = EXCLUDED.method, track = EXCLUDED.track, base_key = EXCLUDED.base_key;
INSERT INTO public.progression_template_steps
  (template_id, step_number, phase_number, phase_name, phase_stage, title, step_key, phase_weight, alias_keys, photo_expected)
SELECT t.id, v.step_number, v.phase_number, v.phase_name, v.phase_stage, v.title, v.step_key, v.phase_weight, v.alias_keys, v.photo_expected
FROM public.progression_templates t,
(VALUES
  (1, 1, 'Walls and plaster', 'Plaster', 'Blockwork as per fire plan', 'blockwork_as_per_fire_plan', 20, ARRAY[]::text[], false),
  (2, 1, 'Walls and plaster', 'Plaster', 'Internal wall plaster', 'internal_wall_plaster', 20, ARRAY[]::text[], false),
  (3, 2, 'Fire services', 'Fire', 'Fire-rated doors to staircase', 'fire_rated_doors_to_staircase', 25, ARRAY[]::text[], false),
  (4, 2, 'Fire services', 'Fire', 'Sprinklers, hydrant and hose reel', 'sprinklers_hydrant_and_hose_reel', 25, ARRAY[]::text[], true),
  (5, 2, 'Fire services', 'Fire', 'Emergency lighting and signage', 'emergency_lighting_and_signage', 25, ARRAY[]::text[], false),
  (6, 2, 'Fire services', 'Fire', 'Refuge area marking', 'refuge_area_marking', 25, ARRAY[]::text[], false),
  (7, 3, 'Flooring and paint', 'Finishes', 'Flooring (IPS / tiles)', 'flooring_ips_tiles', 15, ARRAY[]::text[], false),
  (8, 3, 'Flooring and paint', 'Finishes', 'Paint', 'paint', 15, ARRAY[]::text[], false),
  (9, 4, 'Railings and inspection', 'Inspection', 'Railings / grills at openings', 'railings_grills_at_openings', 10, ARRAY[]::text[], false),
  (10, 4, 'Railings and inspection', 'Inspection', 'Fire officer inspection', 'fire_officer_inspection', 10, ARRAY[]::text[], true)
) AS v(step_number, phase_number, phase_name, phase_stage, title, step_key, phase_weight, alias_keys, photo_expected)
WHERE t.key = 'post_slab_refuge_v2'
ON CONFLICT (template_id, step_number) DO UPDATE SET
  phase_number = EXCLUDED.phase_number, phase_name = EXCLUDED.phase_name, phase_stage = EXCLUDED.phase_stage,
  title = EXCLUDED.title, step_key = EXCLUDED.step_key, phase_weight = EXCLUDED.phase_weight,
  alias_keys = EXCLUDED.alias_keys, photo_expected = EXCLUDED.photo_expected;

-- Structure (terrace) (4 steps)
INSERT INTO public.progression_templates (key, name, version, is_active, method, track, base_key)
VALUES ('pre_slab_terrace_v2', 'Structure (terrace)', 2, TRUE, 'conventional', 'pre_slab', 'pre_slab_terrace_v2')
ON CONFLICT (key) DO UPDATE SET name = EXCLUDED.name, version = 2, method = EXCLUDED.method, track = EXCLUDED.track, base_key = EXCLUDED.base_key;
INSERT INTO public.progression_template_steps
  (template_id, step_number, phase_number, phase_name, phase_stage, title, step_key, phase_weight, alias_keys, photo_expected)
SELECT t.id, v.step_number, v.phase_number, v.phase_name, v.phase_stage, v.title, v.step_key, v.phase_weight, v.alias_keys, v.photo_expected
FROM public.progression_templates t,
(VALUES
  (1, 1, 'Parapet and headroom', 'Structure', 'Parapet walls and coping', 'parapet_walls_and_coping', 15, ARRAY[]::text[], false),
  (2, 1, 'Parapet and headroom', 'Structure', 'Staircase headroom slab', 'staircase_headroom_slab', 15, ARRAY[]::text[], false),
  (3, 2, 'Lift machine room and tank structure', 'Structure', 'Lift machine room / headroom structure', 'lift_machine_room_headroom_structure', 15, ARRAY[]::text[], false),
  (4, 2, 'Lift machine room and tank structure', 'Structure', 'Overhead water tank structure', 'overhead_water_tank_structure', 15, ARRAY[]::text[], false)
) AS v(step_number, phase_number, phase_name, phase_stage, title, step_key, phase_weight, alias_keys, photo_expected)
WHERE t.key = 'pre_slab_terrace_v2'
ON CONFLICT (template_id, step_number) DO UPDATE SET
  phase_number = EXCLUDED.phase_number, phase_name = EXCLUDED.phase_name, phase_stage = EXCLUDED.phase_stage,
  title = EXCLUDED.title, step_key = EXCLUDED.step_key, phase_weight = EXCLUDED.phase_weight,
  alias_keys = EXCLUDED.alias_keys, photo_expected = EXCLUDED.photo_expected;

-- Finishing (terrace) (9 steps)
INSERT INTO public.progression_templates (key, name, version, is_active, method, track, base_key)
VALUES ('post_slab_terrace_v2', 'Finishing (terrace)', 2, TRUE, 'conventional', 'post_slab', 'post_slab_terrace_v2')
ON CONFLICT (key) DO UPDATE SET name = EXCLUDED.name, version = 2, method = EXCLUDED.method, track = EXCLUDED.track, base_key = EXCLUDED.base_key;
INSERT INTO public.progression_template_steps
  (template_id, step_number, phase_number, phase_name, phase_stage, title, step_key, phase_weight, alias_keys, photo_expected)
SELECT t.id, v.step_number, v.phase_number, v.phase_name, v.phase_stage, v.title, v.step_key, v.phase_weight, v.alias_keys, v.photo_expected
FROM public.progression_templates t,
(VALUES
  (1, 1, 'Terrace finishes', 'Finishes', 'Terrace flooring / tiles at usable areas', 'terrace_flooring_tiles_at_usable_areas', 25, ARRAY[]::text[], false),
  (2, 1, 'Terrace finishes', 'Finishes', 'Railings and safety grills', 'railings_and_safety_grills', 25, ARRAY[]::text[], false),
  (3, 1, 'Terrace finishes', 'Finishes', 'Terrace lighting and lightning arrestor connection', 'terrace_lighting_and_lightning_arrestor_connection', 25, ARRAY[]::text[], false),
  (4, 2, 'Lift machine room and tanks', 'LMR & tanks', 'LMR plaster, door and ventilation', 'lmr_plaster_door_and_ventilation', 25, ARRAY[]::text[], false),
  (5, 2, 'Lift machine room and tanks', 'LMR & tanks', 'Lift machine installed', 'lift_machine_installed', 25, ARRAY[]::text[], false),
  (6, 2, 'Lift machine room and tanks', 'LMR & tanks', 'Overhead tank access ladder and cover', 'overhead_tank_access_ladder_and_cover', 25, ARRAY[]::text[], false),
  (7, 3, 'Solar and utilities', 'Utilities', 'Solar panels / water heaters (if specified)', 'solar_panels_water_heaters_if_specified', 20, ARRAY[]::text[], false),
  (8, 3, 'Solar and utilities', 'Utilities', 'Antenna, DTH and telecom', 'antenna_dth_and_telecom', 20, ARRAY[]::text[], false),
  (9, 3, 'Solar and utilities', 'Utilities', 'Exhaust and vent pipe terminations', 'exhaust_and_vent_pipe_terminations', 20, ARRAY[]::text[], false)
) AS v(step_number, phase_number, phase_name, phase_stage, title, step_key, phase_weight, alias_keys, photo_expected)
WHERE t.key = 'post_slab_terrace_v2'
ON CONFLICT (template_id, step_number) DO UPDATE SET
  phase_number = EXCLUDED.phase_number, phase_name = EXCLUDED.phase_name, phase_stage = EXCLUDED.phase_stage,
  title = EXCLUDED.title, step_key = EXCLUDED.step_key, phase_weight = EXCLUDED.phase_weight,
  alias_keys = EXCLUDED.alias_keys, photo_expected = EXCLUDED.photo_expected;


-- ---------------------------------------------------------------------------
-- reconcile_progression_v2: lists by level type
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
    -- Outside: every building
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
       AND ((r.track IN ('pre_slab', 'post_slab') AND pp.floor_id = r.floor_id)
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

-- Give floors that are not typical their lists now.
SELECT p.id, x.*
  FROM public.projects p CROSS JOIN LATERAL public.reconcile_progression_v2(p.id, NULL) x
 WHERE p.progression_version = 2
   AND EXISTS (
     SELECT 1 FROM public.floors f JOIN public.buildings b ON b.id = f.building_id
      WHERE b.project_id = p.id AND f.deleted_at IS NULL AND b.deleted_at IS NULL AND f.level_type <> 'typical'
   );

NOTIFY pgrst, 'reload schema';

-- Check: floors per level type, and the 7 new lists with their step counts.
SELECT 'floors: ' || level_type AS what, COUNT(*) AS n FROM public.floors WHERE deleted_at IS NULL GROUP BY level_type
UNION ALL
SELECT 'list: ' || t.key, COUNT(s.id)
  FROM public.progression_templates t JOIN public.progression_template_steps s ON s.template_id = t.id
 WHERE t.key IN ('pre_slab_basement_v2', 'post_slab_basement_v2', 'post_slab_stilt_v2', 'post_slab_podium_v2',
                 'post_slab_refuge_v2', 'pre_slab_terrace_v2', 'post_slab_terrace_v2')
 GROUP BY t.key
ORDER BY 1;
