-- ============================================================================
-- CareSync: IoT-based Smart Cognitive Monitoring System for Alzheimer's Care
-- Supabase PostgreSQL Schema & Row Level Security (RLS) Migrations
-- ============================================================================

-- Enable required extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 1. PROFILES TABLE (Stores role: admin/caregiver vs patient)
CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(ON DELETE CASCADE),
    role TEXT NOT NULL CHECK (role IN ('admin', 'patient')),
    full_name TEXT NOT NULL DEFAULT '',
    phone TEXT DEFAULT '',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 2. PATIENTS TABLE (Details of Alzheimer's care recipients)
CREATE TABLE IF NOT EXISTS public.patients (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID UNIQUE REFERENCES auth.users(ON DELETE CASCADE),
    name TEXT NOT NULL,
    age INT NOT NULL DEFAULT 70,
    condition_stage TEXT DEFAULT 'Moderate Memory Care',
    emergency_contact TEXT DEFAULT '',
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 3. CAREGIVER_PATIENT_LINKS (Associates caregivers with patients)
CREATE TABLE IF NOT EXISTS public.caregiver_patient_links (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    caregiver_id UUID NOT NULL REFERENCES auth.users(ON DELETE CASCADE),
    patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(caregiver_id, patient_id)
);

-- 4. LOCATIONS TABLE (High-frequency GPS tracking points)
CREATE TABLE IF NOT EXISTS public.locations (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
    latitude DOUBLE PRECISION NOT NULL,
    longitude DOUBLE PRECISION NOT NULL,
    accuracy DOUBLE PRECISION DEFAULT 10.0,
    recorded_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_locations_patient_recorded ON public.locations(patient_id, recorded_at DESC);

-- 5. GEOFENCES TABLE (Configured safe perimeter center & radius)
CREATE TABLE IF NOT EXISTS public.geofences (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    patient_id UUID UNIQUE NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
    name TEXT NOT NULL DEFAULT 'Home Safe Zone',
    center_lat DOUBLE PRECISION NOT NULL,
    center_lng DOUBLE PRECISION NOT NULL,
    radius_meters DOUBLE PRECISION NOT NULL DEFAULT 100.0,
    is_active BOOLEAN NOT NULL DEFAULT true,
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 6. MEDICINES TABLE (Daily medication schedules)
CREATE TABLE IF NOT EXISTS public.medicines (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    dosage TEXT NOT NULL DEFAULT '1 tablet',
    scheduled_time TIME NOT NULL,
    slot TEXT NOT NULL DEFAULT 'Morning', -- Morning, Afternoon, Evening, Night
    instructions TEXT DEFAULT '',
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 7. MEDICINE_LOGS TABLE (Real-time adherence verification)
CREATE TABLE IF NOT EXISTS public.medicine_logs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    medicine_id UUID NOT NULL REFERENCES public.medicines(id) ON DELETE CASCADE,
    patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
    taken_at TIMESTAMPTZ DEFAULT NOW(),
    status TEXT NOT NULL DEFAULT 'taken' CHECK (status IN ('taken', 'missed', 'skipped')),
    notes TEXT DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_med_logs_patient_date ON public.medicine_logs(patient_id, taken_at DESC);

-- 8. APPOINTMENTS TABLE (Doctor visits & clinical check-ups)
CREATE TABLE IF NOT EXISTS public.appointments (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
    doctor_name TEXT NOT NULL,
    specialty TEXT DEFAULT 'Neurologist',
    scheduled_date DATE NOT NULL,
    scheduled_time TIME NOT NULL,
    clinic_location TEXT DEFAULT '',
    status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'completed', 'cancelled')),
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 9. VOICE_MESSAGES TABLE (Caregiver recorded calming audio memos)
CREATE TABLE IF NOT EXISTS public.voice_messages (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
    caregiver_id UUID NOT NULL REFERENCES auth.users(ON DELETE CASCADE),
    audio_url TEXT NOT NULL,
    title TEXT NOT NULL DEFAULT 'Caregiver Voice Reminder',
    duration_seconds INT DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 10. COGNITIVE_SCORES TABLE (Daily Voice Cognitive Evaluation Logs)
CREATE TABLE IF NOT EXISTS public.cognitive_scores (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
    score INT NOT NULL,
    max_score INT NOT NULL DEFAULT 100,
    responses_json JSONB DEFAULT '{}'::jsonb,
    tested_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_cog_scores_patient ON public.cognitive_scores(patient_id, tested_at DESC);

-- 11. ALERTS TABLE (Real-time SOS, Geofence breach, and missed meds)
CREATE TABLE IF NOT EXISTS public.alerts (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
    alert_type TEXT NOT NULL CHECK (alert_type IN ('sos', 'geofence_breach', 'missed_medicine', 'inactivity')),
    message TEXT NOT NULL,
    severity TEXT NOT NULL DEFAULT 'critical' CHECK (severity IN ('critical', 'warning', 'info')),
    is_resolved BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_alerts_patient ON public.alerts(patient_id, is_resolved, created_at DESC);

-- ============================================================================
-- HELPER FUNCTIONS FOR ROW LEVEL SECURITY (RLS)
-- ============================================================================

-- Function to check if auth.uid() is the patient associated with the patient_id
CREATE OR REPLACE FUNCTION public.is_current_patient(target_patient_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.patients
    WHERE id = target_patient_id AND user_id = auth.uid()
  );
$$;

-- Function to check if auth.uid() is an authorized caregiver of patient_id
CREATE OR REPLACE FUNCTION public.is_caregiver_of(target_patient_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.caregiver_patient_links
    WHERE caregiver_id = auth.uid() AND patient_id = target_patient_id
  );
$$;

-- Function to check if auth.uid() is a caregiver/admin
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role = 'admin'
  );
$$;

-- ============================================================================
-- ENABLE ROW LEVEL SECURITY
-- ============================================================================
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.caregiver_patient_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.geofences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.medicines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.medicine_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.voice_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cognitive_scores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.alerts ENABLE ROW LEVEL SECURITY;

-- 1. PROFILES POLICIES
CREATE POLICY "Users can view their own profile" ON public.profiles
    FOR SELECT USING (auth.uid() = id);
CREATE POLICY "Users can update their own profile" ON public.profiles
    FOR UPDATE USING (auth.uid() = id);

-- 2. PATIENTS POLICIES
CREATE POLICY "Patients can view own patient record" ON public.patients
    FOR SELECT USING (user_id = auth.uid());
CREATE POLICY "Caregivers can view linked patients" ON public.patients
    FOR SELECT USING (public.is_caregiver_of(id) OR public.is_admin());
CREATE POLICY "Caregivers can create or update patients" ON public.patients
    FOR ALL USING (public.is_admin());

-- 3. CAREGIVER_PATIENT_LINKS POLICIES
CREATE POLICY "Caregivers can see their links" ON public.caregiver_patient_links
    FOR SELECT USING (caregiver_id = auth.uid());
CREATE POLICY "Caregivers can insert links" ON public.caregiver_patient_links
    FOR INSERT WITH CHECK (caregiver_id = auth.uid());

-- 4. LOCATIONS POLICIES
CREATE POLICY "Patients can insert their live location" ON public.locations
    FOR INSERT WITH CHECK (public.is_current_patient(patient_id));
CREATE POLICY "Patients can view their own locations" ON public.locations
    FOR SELECT USING (public.is_current_patient(patient_id));
CREATE POLICY "Caregivers can view linked patient locations" ON public.locations
    FOR SELECT USING (public.is_caregiver_of(patient_id));

-- 5. GEOFENCES POLICIES
CREATE POLICY "Patients and caregivers can view geofences" ON public.geofences
    FOR SELECT USING (public.is_current_patient(patient_id) OR public.is_caregiver_of(patient_id));
CREATE POLICY "Caregivers can manage geofences" ON public.geofences
    FOR ALL USING (public.is_caregiver_of(patient_id) OR public.is_admin());

-- 6. MEDICINES POLICIES
CREATE POLICY "Patients and caregivers can read medicines" ON public.medicines
    FOR SELECT USING (public.is_current_patient(patient_id) OR public.is_caregiver_of(patient_id));
CREATE POLICY "Caregivers can manage medicines" ON public.medicines
    FOR ALL USING (public.is_caregiver_of(patient_id) OR public.is_admin());

-- 7. MEDICINE_LOGS POLICIES
CREATE POLICY "Patients can log their medicines" ON public.medicine_logs
    FOR INSERT WITH CHECK (public.is_current_patient(patient_id));
CREATE POLICY "Patients and caregivers can view logs" ON public.medicine_logs
    FOR SELECT USING (public.is_current_patient(patient_id) OR public.is_caregiver_of(patient_id));

-- 8. APPOINTMENTS POLICIES
CREATE POLICY "Patients and caregivers can view appointments" ON public.appointments
    FOR SELECT USING (public.is_current_patient(patient_id) OR public.is_caregiver_of(patient_id));
CREATE POLICY "Caregivers can manage appointments" ON public.appointments
    FOR ALL USING (public.is_caregiver_of(patient_id) OR public.is_admin());

-- 9. VOICE_MESSAGES POLICIES
CREATE POLICY "Patients and caregivers can listen to voice messages" ON public.voice_messages
    FOR SELECT USING (public.is_current_patient(patient_id) OR public.is_caregiver_of(patient_id));
CREATE POLICY "Caregivers can upload voice messages" ON public.voice_messages
    FOR INSERT WITH CHECK (caregiver_id = auth.uid());

-- 10. COGNITIVE_SCORES POLICIES
CREATE POLICY "Patients can save cognitive test scores" ON public.cognitive_scores
    FOR INSERT WITH CHECK (public.is_current_patient(patient_id));
CREATE POLICY "Patients and caregivers can view cognitive scores" ON public.cognitive_scores
    FOR SELECT USING (public.is_current_patient(patient_id) OR public.is_caregiver_of(patient_id));

-- 11. ALERTS POLICIES
CREATE POLICY "Patients can create emergency SOS alerts" ON public.alerts
    FOR INSERT WITH CHECK (public.is_current_patient(patient_id) OR public.is_caregiver_of(patient_id));
CREATE POLICY "Patients and caregivers can view alerts" ON public.alerts
    FOR SELECT USING (public.is_current_patient(patient_id) OR public.is_caregiver_of(patient_id));
CREATE POLICY "Caregivers can resolve alerts" ON public.alerts
    FOR UPDATE USING (public.is_caregiver_of(patient_id) OR public.is_admin());

-- ============================================================================
-- REALTIME PUBLICATION ENABLEMENT
-- ============================================================================
DO $$
BEGIN
  -- Add tables to realtime publication if not already added
  ALTER PUBLICATION supabase_realtime ADD TABLE public.locations;
  ALTER PUBLICATION supabase_realtime ADD TABLE public.alerts;
  ALTER PUBLICATION supabase_realtime ADD TABLE public.geofences;
  ALTER PUBLICATION supabase_realtime ADD TABLE public.medicines;
  ALTER PUBLICATION supabase_realtime ADD TABLE public.medicine_logs;
  ALTER PUBLICATION supabase_realtime ADD TABLE public.voice_messages;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- ============================================================================
-- AUTOMATIC PROFILE TRIGGER ON SIGNUP
-- ============================================================================
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.profiles (id, role, full_name, phone)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'role', 'patient'),
    COALESCE(NEW.raw_user_meta_data->>'full_name', split_part(NEW.email, '@', 1)),
    COALESCE(NEW.raw_user_meta_data->>'phone', '')
  )
  ON CONFLICT (id) DO UPDATE
  SET role = EXCLUDED.role, full_name = EXCLUDED.full_name;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE PROCEDURE public.handle_new_user();
