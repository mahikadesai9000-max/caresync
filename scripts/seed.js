/**
 * CareSync Demo Database Seeder Script
 * Run with: npm run seed
 * Requires VITE_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY or VITE_SUPABASE_ANON_KEY in .env
 */

import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';
dotenv.config();

const supabaseUrl = process.env.VITE_SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseKey) {
  console.error('❌ Please ensure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are set in your .env file.');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseKey);

async function seed() {
  console.log('🌱 Starting CareSync Demo Database Seed...');

  // 1. Create Demo Caregiver
  const caregiverEmail = 'caregiver@caresync.org';
  const caregiverPass = 'caregiver123';
  console.log(`👤 Registering/Authenticating Caregiver: ${caregiverEmail}`);
  
  const { data: cgAuth, error: cgErr } = await supabase.auth.signUp({
    email: caregiverEmail,
    password: caregiverPass,
    options: {
      data: { role: 'admin', full_name: 'Mahika Sharma (Primary Caregiver)' }
    }
  });

  const caregiverId = cgAuth?.user?.id;
  if (cgErr && !caregiverId) {
    console.log('ℹ️ Caregiver might already exist:', cgErr.message);
  }

  // 2. Create Demo Patient
  const patientEmail = 'patient@caresync.org';
  const patientPass = 'patient123';
  console.log(`👤 Registering/Authenticating Patient: ${patientEmail}`);

  const { data: ptAuth, error: ptErr } = await supabase.auth.signUp({
    email: patientEmail,
    password: patientPass,
    options: {
      data: { role: 'patient', full_name: 'Rajesh Desai' }
    }
  });

  const patientUserId = ptAuth?.user?.id;
  if (ptErr && !patientUserId) {
    console.log('ℹ️ Patient might already exist:', ptErr.message);
  }

  // If service role or direct table access:
  try {
    // 3. Upsert Patient Record
    console.log('🏥 Setting up Patient Clinical Record...');
    let { data: patientRow } = await supabase
      .from('patients')
      .select('id')
      .eq('name', 'Rajesh Desai')
      .maybeSingle();

    if (!patientRow) {
      const { data: createdPatient, error: pErr } = await supabase
        .from('patients')
        .insert([{
          name: 'Rajesh Desai',
          age: 72,
          condition_stage: 'Moderate Memory Care',
          emergency_contact: '+91 98765 43210',
          user_id: patientUserId || undefined
        }])
        .select()
        .single();

      if (pErr) console.warn('Note creating patient:', pErr.message);
      patientRow = createdPatient;
    }

    const patientId = patientRow?.id;

    if (patientId) {
      // 4. Link Caregiver and Patient
      if (caregiverId) {
        console.log('🔗 Linking Caregiver to Patient...');
        await supabase.from('caregiver_patient_links').upsert({
          caregiver_id: caregiverId,
          patient_id: patientId
        }, { onConflict: 'caregiver_id, patient_id' });
      }

      // 5. Seed Geofence
      console.log('📍 Initializing Home Geofence (Pune center)...');
      await supabase.from('geofences').upsert({
        patient_id: patientId,
        name: 'Home Safe Area',
        center_lat: 18.5204,
        center_lng: 73.8567,
        radius_meters: 100,
        is_active: true
      }, { onConflict: 'patient_id' });

      // 6. Seed Daily Medicines
      console.log('💊 Adding daily medication prescriptions...');
      await supabase.from('medicines').insert([
        {
          patient_id: patientId,
          name: 'Donepezil',
          dosage: '5mg - 1 Tablet',
          scheduled_time: '08:00:00',
          slot: 'Morning',
          instructions: 'Take with morning breakfast and water'
        },
        {
          patient_id: patientId,
          name: 'Memantine',
          dosage: '10mg - 1 Tablet',
          scheduled_time: '14:00:00',
          slot: 'Afternoon',
          instructions: 'Take after lunch'
        },
        {
          patient_id: patientId,
          name: 'Vitamin D3 & B12',
          dosage: '1 Capsule',
          scheduled_time: '20:00:00',
          slot: 'Evening',
          instructions: 'After dinner'
        }
      ]);

      // 7. Seed Doctor Appointment
      console.log('📅 Scheduling upcoming neurologist appointment...');
      await supabase.from('appointments').insert([{
        patient_id: patientId,
        doctor_name: 'Dr. Anita Sharma',
        specialty: 'Senior Neurologist & Memory Specialist',
        scheduled_date: new Date(Date.now() + 86400000).toISOString().split('T')[0],
        scheduled_time: '10:30:00',
        clinic_location: 'Apollo Memory Clinic, Suite 402',
        status: 'scheduled'
      }]);

      // 8. Seed Cognitive Test Baseline
      console.log('🧠 Recording baseline cognitive assessment...');
      await supabase.from('cognitive_scores').insert([
        { patient_id: patientId, score: 75, max_score: 100, responses_json: { test: 'MMSE Orientation', status: 'baseline' } },
        { patient_id: patientId, score: 80, max_score: 100, responses_json: { test: 'MMSE Recall', status: 'stable' } },
        { patient_id: patientId, score: 85, max_score: 100, responses_json: { test: 'Daily Voice Check', status: 'optimal' } }
      ]);
    }

    console.log('✅ Demo Seed Completed Successfully!');
    console.log('----------------------------------------------------');
    console.log('Demo Credentials:');
    console.log('Caregiver (Admin): caregiver@caresync.org / caregiver123');
    console.log('Patient (User):    patient@caresync.org   / patient123');
    console.log('----------------------------------------------------');
  } catch (err) {
    console.error('Seed exception:', err);
  }
}

seed();
