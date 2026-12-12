// Persistent store for CareSync.
// - If SUPABASE_URL + SUPABASE_SERVICE_KEY are set: the whole state is kept in one JSONB row
//   (table public.app_state) so it survives Render restarts/redeploys.
// - Otherwise (local dev only): falls back to a local JSON file.
import fs from 'fs';
import path from 'path';
import { hashPassword } from './security.js';

const DATA_FILE = path.resolve(process.cwd(), '.caresync_data.json');
const SB_URL = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const SB_KEY = process.env.SUPABASE_SERVICE_KEY || '';
export const usingSupabase = Boolean(SB_URL && SB_KEY);

function seed() {
  const now = new Date().toISOString();
  return {
    users: [
      { id: 'cg-rajesh-1', email: 'caregiver@caresync.org', passwordHash: hashPassword('caregiver123'), role: 'admin', fullName: 'Mahika Desai (Daughter)', linkedPatientIds: ['pat-101'] },
      { id: 'cg-rajesh-2', email: 'son@caresync.org', passwordHash: hashPassword('caregiver123'), role: 'admin', fullName: 'Aarav Desai (Son)', linkedPatientIds: ['pat-101'] },
      { id: 'cg-sunita-1', email: 'caregiver2@caresync.org', passwordHash: hashPassword('caregiver123'), role: 'admin', fullName: 'Priya Kulkarni (Caregiver 2)', linkedPatientIds: ['pat-202'] }
    ],
    patients: [
      { id: 'pat-101', name: 'Rajesh Desai', age: 72, familyCode: 'FAM-101', condition_stage: 'Moderate Memory Care', created_at: now },
      { id: 'pat-202', name: 'Sunita Kulkarni', age: 68, familyCode: 'FAM-202', condition_stage: 'Early Stage Memory Care', created_at: now }
    ],
    medicines: [
      { id: 'm-101-1', patient_id: 'pat-101', name: 'Donepezil', dosage: '5mg - 1 Tablet', scheduled_time: '08:00:00', slot: 'Morning', instructions: 'Take after breakfast', taken: false },
      { id: 'm-101-2', patient_id: 'pat-101', name: 'Memantine', dosage: '10mg - 1 Tablet', scheduled_time: '14:00:00', slot: 'Afternoon', instructions: 'Take with warm water', taken: false },
      { id: 'm-202-1', patient_id: 'pat-202', name: 'Rivastigmine', dosage: '1.5mg - 1 Capsule', scheduled_time: '09:00:00', slot: 'Morning', instructions: 'Take with milk', taken: false }
    ],
    appointments: [
      { id: 'a-101-1', patient_id: 'pat-101', doctor_name: 'Dr. Anita Sharma', specialty: 'Senior Neurologist', scheduled_date: 'Tomorrow', scheduled_time: '10:30', clinic_location: 'Apollo Memory Clinic, Suite 402' },
      { id: 'a-202-1', patient_id: 'pat-202', doctor_name: 'Dr. Vikram Joshi', specialty: 'Geriatric Specialist', scheduled_date: 'Friday', scheduled_time: '16:00', clinic_location: 'Sahyadri Care Center' }
    ],
    voiceMessages: [
      { id: 'v-101-1', patient_id: 'pat-101', title: 'Good morning Baba, remember to drink water', duration_seconds: 6, audio_url: '', created_at: now }
    ],
    cognitiveScores: [
      { id: 'c-101-1', patient_id: 'pat-101', score: 75, max_score: 100, tested_at: '2026-12-07T10:00:00Z' },
      { id: 'c-101-2', patient_id: 'pat-101', score: 80, max_score: 100, tested_at: '2026-12-08T10:00:00Z' }
    ],
    alerts: [],
    locations: [],
    geofences: {}
  };
}

// Migrate a store created by the old vite.config.js (plaintext passwords) to hashed passwords.
function migrate(state) {
  for (const u of state.users || []) {
    if (u.password && !u.passwordHash) {
      u.passwordHash = hashPassword(u.password);
    }
    delete u.password;
  }
  return state;
}

async function sbRequest(method, pathAndQuery, body) {
  const res = await fetch(`${SB_URL}/rest/v1/${pathAndQuery}`, {
    method,
    headers: {
      apikey: SB_KEY,
      Authorization: `Bearer ${SB_KEY}`,
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=representation'
    },
    body: body ? JSON.stringify(body) : undefined
  });
  if (!res.ok) throw new Error(`Supabase ${method} failed: ${res.status} ${await res.text()}`);
  return res.json();
}

export async function loadState() {
  const defaults = seed();
  try {
    if (usingSupabase) {
      const rows = await sbRequest('GET', 'app_state?id=eq.main&select=data');
      if (rows?.[0]?.data?.users) return migrate({ ...defaults, ...rows[0].data });
      await sbRequest('POST', 'app_state', [{ id: 'main', data: defaults }]);
      return defaults;
    }
    if (fs.existsSync(DATA_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(DATA_FILE, 'utf-8'));
      if (parsed.users && parsed.patients) return migrate({ ...defaults, ...parsed });
    }
  } catch (e) {
    console.error('[store] load failed:', e.message);
    if (usingSupabase) throw e; // never silently start with empty data when cloud DB is configured
  }
  return defaults;
}

let saveTimer = null;
let pending = null;
export function saveState(state) {
  pending = state;
  if (saveTimer) return;
  saveTimer = setTimeout(async () => {
    saveTimer = null;
    const snapshot = pending;
    try {
      if (usingSupabase) {
        await sbRequest('POST', 'app_state', [{ id: 'main', data: snapshot, updated_at: new Date().toISOString() }]);
      } else {
        fs.writeFileSync(DATA_FILE, JSON.stringify(snapshot, null, 2), 'utf-8');
      }
    } catch (e) {
      console.error('[store] save failed:', e.message);
    }
  }, 400);
}
