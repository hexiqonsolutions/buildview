-- =============================================================================
-- 066 — Mivan outside per floor: RCC surface finish → GP2 → Painting → Façade
--
-- * Mivan walls come off the formwork smooth, so the per-floor outside list
--   drops waterproofing and putty / primer and gains GP2.
--   Weights: RCC 15 + GP2 15 + Painting 20 + Façade 15 = 65 (as before).
-- * Waterproofing and putty are hidden, not deleted: any work already
--   recorded on them stays in the history.
-- * reconcile_progression_v2: when a floor moves to an edited list
--   (Edit steps), the sides ticked (Front / Rear / Left / Right) move too.
-- * Hybrid and conventional lists are unchanged.
--
-- Apply in Supabase → SQL Editor. Safe to re-run.
-- =============================================================================

DO $$
DECLARE v_t UUID;
BEGIN
  SELECT id INTO v_t FROM public.progression_templates WHERE key = 'external_floor_mivan_v2' AND project_id IS NULL;
  IF v_t IS NULL THEN RETURN; END IF;
  IF EXISTS (SELECT 1 FROM public.progression_template_steps WHERE template_id = v_t AND step_key = 'gp2_coat') THEN RETURN; END IF;

  -- Out of the way first (step numbers are unique per list).
  UPDATE public.progression_template_steps SET step_number = step_number + 100 WHERE template_id = v_t;

  UPDATE public.progression_template_steps SET step_number = 1, phase_number = 1, phase_weight = 15
   WHERE template_id = v_t AND step_key = 'rcc_surface_fin_removal_tie_holes_and_texture_base';
  INSERT INTO public.progression_template_steps
    (template_id, step_number, phase_number, phase_name, phase_stage, title, step_key, phase_weight, alias_keys, photo_expected)
  VALUES (v_t, 2, 2, 'GP2', 'External base', 'GP2 coat', 'gp2_coat', 15, ARRAY[]::text[], FALSE);
  UPDATE public.progression_template_steps SET step_number = 3, phase_number = 3, phase_weight = 20
   WHERE template_id = v_t AND step_key = 'external_paint_coats';
  UPDATE public.progression_template_steps SET step_number = 4, phase_number = 4, phase_weight = 15
   WHERE template_id = v_t AND step_key = 'fac_ade_grills_glazing_and_cladding';
  UPDATE public.progression_template_steps SET step_number = 5, hidden_at = COALESCE(hidden_at, NOW())
   WHERE template_id = v_t AND step_key = 'external_waterproof_coating_and_window_sealing';
  UPDATE public.progression_template_steps SET step_number = 6, hidden_at = COALESCE(hidden_at, NOW())
   WHERE template_id = v_t AND step_key = 'putty_texture_and_primer';
END $$;

-- ---------------------------------------------------------------------------
-- reconcile_progression_v2: carry the sides ticked when a floor changes list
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

    -- Outside per floor: the sides ticked move with their step (066).
    IF v_has_active AND r.track = 'external_floor' THEN
      INSERT INTO public.progression_step_faces (step_id, project_id, face, state, done_date, updated_by, updated_at)
      SELECT DISTINCT ON (ns.id, f.face) ns.id, p_project, f.face, f.state, f.done_date, f.updated_by, f.updated_at
        FROM public.project_progression_steps ns
        JOIN public.progression_template_steps nts ON nts.id = ns.template_step_id
        JOIN public.project_progression_steps os ON os.progression_id = v_active.id
        JOIN public.progression_template_steps ots ON ots.id = os.template_step_id
         AND (ots.step_key = nts.step_key OR ots.step_key = ANY (nts.alias_keys))
        JOIN public.progression_step_faces f ON f.step_id = os.id
       WHERE ns.progression_id = v_new
       ORDER BY ns.id, f.face, f.updated_at DESC
      ON CONFLICT (step_id, face) DO NOTHING;
    END IF;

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

-- Mivan floors gain the GP2 step now.
SELECT p.id, x.*
  FROM public.projects p CROSS JOIN LATERAL public.reconcile_progression_v2(p.id, NULL) x
 WHERE p.progression_version = 2;

NOTIFY pgrst, 'reload schema';

-- Check: the Mivan per-floor list (expect 4 visible: RCC, GP2, Painting, Façade)
-- and how many Mivan floors have the GP2 step.
SELECT ts.step_number, ts.phase_name, ts.phase_weight, ts.hidden_at IS NOT NULL AS hidden,
       (SELECT COUNT(*) FROM public.project_progression_steps s WHERE s.template_step_id = ts.id) AS floors
  FROM public.progression_template_steps ts
  JOIN public.progression_templates t ON t.id = ts.template_id
 WHERE t.key = 'external_floor_mivan_v2' AND t.project_id IS NULL
 ORDER BY ts.step_number;
