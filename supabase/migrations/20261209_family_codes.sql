-- ============================================================================
-- CareSync Family Care Codes & Multi-Caregiver / Multi-Patient Support
-- Allows multiple caregivers in one family to link to the same patient via
-- a shareable family_code, while strictly isolating different patients.
-- ============================================================================

ALTER TABLE public.patients
ADD COLUMN IF NOT EXISTS family_code TEXT UNIQUE;

-- Backfill existing patients without a family_code
UPDATE public.patients
SET family_code = 'FAM-' || UPPER(SUBSTRING(id::text, 1, 4))
WHERE family_code IS NULL;

-- Helper RPC: Link a caregiver to a patient using family_code (bypasses blind select)
CREATE OR REPLACE FUNCTION public.link_caregiver_by_family_code(target_code TEXT)
RETURNS SETOF public.patients
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  matched_patient public.patients%ROWTYPE;
BEGIN
  SELECT * INTO matched_patient
  FROM public.patients
  WHERE UPPER(family_code) = UPPER(TRIM(target_code))
  LIMIT 1;

  IF matched_patient.id IS NULL THEN
    RAISE EXCEPTION 'No patient found with Family Care Code %', target_code;
  END IF;

  INSERT INTO public.caregiver_patient_links (caregiver_id, patient_id)
  VALUES (auth.uid(), matched_patient.id)
  ON CONFLICT (caregiver_id, patient_id) DO NOTHING;

  RETURN NEXT matched_patient;
END;
$$;

-- Helper RPC: Lookup a patient by family_code for simple patient login
CREATE OR REPLACE FUNCTION public.get_patient_by_family_code(target_code TEXT)
RETURNS SETOF public.patients
LANGUAGE sql
SECURITY DEFINER
STABLE
AS $$
  SELECT * FROM public.patients
  WHERE UPPER(family_code) = UPPER(TRIM(target_code))
  LIMIT 1;
$$;
