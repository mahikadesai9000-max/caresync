// CareSync standalone API server (replaces the dev-only plugin that lived in vite.config.js).
// Same endpoints/event names as before, plus: signed auth tokens, per-family authorization on
// every request and on the realtime (SSE) stream, persistent storage.
import express from 'express';
import cors from 'cors';
import { loadState, saveState, usingSupabase } from './store.js';
import { hashPassword, verifyPassword, signToken, verifyToken, rateLimit } from './security.js';

const PORT = process.env.PORT || 8787;
const store = await loadState();
const app = express();
app.set('trust proxy', 1);
app.use(cors({ origin: true, methods: ['GET', 'POST', 'OPTIONS'], allowedHeaders: ['Content-Type', 'Authorization'] }));
app.use(express.json({ limit: '10mb' }));

const ipOf = (req) => req.ip || req.socket.remoteAddress || 'unknown';
const genCode = () => `FAM-${Math.floor(1000 + Math.random() * 9000)}`;
const normCode = (c) => String(c || '').trim().toUpperCase();
const findByCode = (code) => store.patients.find((p) => p.familyCode.toUpperCase() === normCode(code));
const publicUser = (u) => ({ id: u.id, email: u.email, role: u.role, fullName: u.fullName, linkedPatientIds: u.linkedPatientIds });
const patientsOf = (u) => store.patients.filter((p) => u.linkedPatientIds.includes(p.id));

// ---------- auth middleware ----------
function auth(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : req.query.token; // EventSource cannot set headers
  const claims = verifyToken(token);
  if (!claims) return res.status(401).json({ error: 'Not signed in or session expired. Please log in again.' });
  req.claims = claims;
  next();
}

// Can this authenticated principal touch this patient? Checked against the live store every time.
function canAccess(claims, patientId) {
  if (!patientId) return false;
  if (claims.role === 'patient') return claims.pid === patientId;
  const u = store.users.find((x) => x.id === claims.sub);
  return Boolean(u && u.linkedPatientIds.includes(patientId));
}

function scopedState(patientId) {
  return {
    patient: store.patients.find((p) => p.id === patientId) || null,
    medicines: store.medicines.filter((m) => m.patient_id === patientId),
    appointments: store.appointments.filter((a) => a.patient_id === patientId),
    voiceMessages: store.voiceMessages.filter((v) => v.patient_id === patientId),
    cognitiveScores: store.cognitiveScores.filter((c) => c.patient_id === patientId),
    alerts: store.alerts.filter((a) => a.patient_id === patientId),
    locations: store.locations.filter((l) => l.patient_id === patientId),
    geofence: store.geofences[patientId] || { center_lat: null, center_lng: null, radius_meters: 150, name: 'Home Safe Area' }
  };
}

// ---------- realtime rooms: one room per patient/family ----------
const rooms = new Map(); // patientId -> Set<res>
function broadcast(patientId, event) {
  const set = rooms.get(patientId);
  if (!set) return;
  const line = `data: ${JSON.stringify({ ...event, patientId })}\n\n`;
  for (const res of set) { try { res.write(line); } catch {} }
}

app.get('/health', (_req, res) => res.json({ ok: true, persistent: usingSupabase, time: new Date().toISOString() }));

app.get('/api/events/stream', auth, (req, res) => {
  const patientId = req.query.patientId;
  if (!canAccess(req.claims, patientId)) return res.status(403).json({ error: 'Not authorized for this patient.' });
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no'
  });
  res.write('retry: 3000\n');
  res.write(`data: ${JSON.stringify({ type: 'INIT', patientId, payload: scopedState(patientId) })}\n\n`);
  if (!rooms.has(patientId)) rooms.set(patientId, new Set());
  rooms.get(patientId).add(res);
  const ping = setInterval(() => { try { res.write(': ping\n\n'); } catch {} }, 20000);
  req.on('close', () => {
    clearInterval(ping);
    rooms.get(patientId)?.delete(res);
  });
});

// ---------- auth routes ----------
app.post('/api/auth/login', (req, res) => {
  if (!rateLimit(`login:${ipOf(req)}`, 20, 60_000)) return res.status(429).json({ error: 'Too many attempts. Wait a minute.' });
  const { email, password } = req.body || {};
  const e = String(email || '').trim().toLowerCase();
  const user = store.users.find((u) => u.email.toLowerCase() === e);
  if (!user || !verifyPassword(password, user.passwordHash)) return res.status(401).json({ error: 'Invalid email or password.' });
  res.json({ user: publicUser(user), linkedPatients: patientsOf(user), token: signToken({ sub: user.id, role: 'admin' }) });
});

app.post('/api/auth/signup', (req, res) => {
  if (!rateLimit(`signup:${ipOf(req)}`, 10, 60_000)) return res.status(429).json({ error: 'Too many attempts. Wait a minute.' });
  const { email, password, fullName, mode, patientName, patientAge, familyCode } = req.body || {};
  const e = String(email || '').trim().toLowerCase();
  if (!e || !password) return res.status(400).json({ error: 'Email and password are required.' });
  if (String(password).length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  if (store.users.some((u) => u.email.toLowerCase() === e)) return res.status(400).json({ error: 'An account with this email already exists. Please sign in.' });

  let patient;
  if (mode === 'join') {
    patient = findByCode(familyCode);
    if (!patient) return res.status(404).json({ error: `No patient found with Family Care Code "${normCode(familyCode)}".` });
  } else {
    const code = normCode(familyCode) || genCode();
    if (findByCode(code)) return res.status(409).json({ error: `Family Care Code "${code}" is already taken. Choose another.` });
    patient = { id: 'pat-' + Date.now(), name: String(patientName || '').trim() || 'New Patient', age: parseInt(patientAge, 10) || 70, familyCode: code, condition_stage: 'Memory Care', created_at: new Date().toISOString() };
    store.patients.push(patient);
  }
  const user = { id: 'cg-' + Date.now(), email: e, passwordHash: hashPassword(password), role: 'admin', fullName: String(fullName || '').trim() || e.split('@')[0], linkedPatientIds: [patient.id] };
  store.users.push(user);
  saveState(store);
  res.json({ user: publicUser(user), linkedPatients: [patient], token: signToken({ sub: user.id, role: 'admin' }) });
});

// Patient signs in with the Family Care Code (existing elder-friendly mechanism)
app.post('/api/auth/patient-login', (req, res) => {
  if (!rateLimit(`plogin:${ipOf(req)}`, 10, 60_000)) return res.status(429).json({ error: 'Too many attempts. Wait a minute.' });
  const code = normCode(req.body?.familyCode);
  const patient = findByCode(code);
  if (!patient) return res.status(404).json({ error: `Family Care Code "${code}" not found. Ask your caregiver for the code.` });
  const user = { id: 'user-' + patient.id, email: `${code.toLowerCase()}@patient.caresync`, role: 'patient', fullName: patient.name, patientId: patient.id };
  res.json({ user, patient, token: signToken({ sub: user.id, role: 'patient', pid: patient.id }) });
});

app.post('/api/patients/manage', auth, (req, res) => {
  if (req.claims.role !== 'admin') return res.status(403).json({ error: 'Caregivers only.' });
  if (!rateLimit(`manage:${req.claims.sub}`, 20, 60_000)) return res.status(429).json({ error: 'Too many attempts. Wait a minute.' });
  const cg = store.users.find((u) => u.id === req.claims.sub);
  if (!cg) return res.status(404).json({ error: 'Caregiver not found.' });
  const { action, patientName, patientAge, familyCode } = req.body || {};
  let patient;
  if (action === 'join') {
    patient = findByCode(familyCode);
    if (!patient) return res.status(404).json({ error: `Family Care Code "${normCode(familyCode)}" not found.` });
  } else {
    const code = normCode(familyCode) || genCode();
    if (findByCode(code)) return res.status(409).json({ error: `Family Care Code "${code}" is already taken.` });
    patient = { id: 'pat-' + Date.now(), name: String(patientName || '').trim() || 'New Patient', age: parseInt(patientAge, 10) || 70, familyCode: code, condition_stage: 'Memory Care', created_at: new Date().toISOString() };
    store.patients.push(patient);
  }
  if (!cg.linkedPatientIds.includes(patient.id)) cg.linkedPatientIds.push(patient.id);
  saveState(store);
  res.json({ patient, linkedPatients: patientsOf(cg) });
});

app.get('/api/patients/linked', auth, (req, res) => {
  const cg = store.users.find((u) => u.id === req.claims.sub);
  res.json({ linkedPatients: cg ? patientsOf(cg) : [] });
});

app.get('/api/state', auth, (req, res) => {
  const patientId = req.query.patientId;
  if (!canAccess(req.claims, patientId)) return res.status(403).json({ error: 'Not authorized for this patient.' });
  res.json(scopedState(patientId));
});

// ---------- events (writes) ----------
const PATIENT_EVENTS = new Set(['PATIENT_LOCATION', 'SOS_ALERT', 'MED_TAKEN', 'COG_SCORE_SUBMITTED']);
const CAREGIVER_EVENTS = new Set(['ADD_MEDICINE', 'MED_UPDATED', 'DELETE_MEDICINE', 'MED_DELETED', 'ADD_APPOINTMENT', 'APPT_UPDATED', 'DELETE_APPOINTMENT', 'APPT_DELETED', 'NEW_VOICE_MESSAGE', 'UPDATE_GEOFENCE', 'RESOLVE_ALERT']);

app.post('/api/events', auth, (req, res) => {
  const event = req.body || {};
  const patientId = event.patientId || event.payload?.patient_id;
  if (!patientId) return res.status(400).json({ error: 'patientId is required.' });
  if (!canAccess(req.claims, patientId)) return res.status(403).json({ error: 'Not authorized for this patient.' });
  const allowed = req.claims.role === 'patient' ? PATIENT_EVENTS : CAREGIVER_EVENTS;
  if (!allowed.has(event.type)) return res.status(403).json({ error: `Event ${event.type} not allowed for this role.` });

  const p = event.payload;
  switch (event.type) {
    case 'ADD_MEDICINE': case 'MED_UPDATED': {
      const med = { ...p, patient_id: patientId };
      store.medicines = [med, ...store.medicines.filter((m) => !(m.id === med.id && m.patient_id === patientId))]; break;
    }
    case 'DELETE_MEDICINE': case 'MED_DELETED':
      store.medicines = store.medicines.filter((m) => !(m.id === p && m.patient_id === patientId)); break;
    case 'MED_TAKEN':
      store.medicines = store.medicines.map((m) => (m.id === p && m.patient_id === patientId ? { ...m, taken: true } : m)); break;
    case 'ADD_APPOINTMENT': case 'APPT_UPDATED': {
      const a = { ...p, patient_id: patientId };
      store.appointments = [a, ...store.appointments.filter((x) => !(x.id === a.id && x.patient_id === patientId))]; break;
    }
    case 'DELETE_APPOINTMENT': case 'APPT_DELETED':
      store.appointments = store.appointments.filter((a) => !(a.id === p && a.patient_id === patientId)); break;
    case 'NEW_VOICE_MESSAGE': {
      const v = { ...p, patient_id: patientId };
      const others = store.voiceMessages.filter((x) => x.patient_id !== patientId);
      const mine = [v, ...store.voiceMessages.filter((x) => x.patient_id === patientId && x.id !== v.id)].slice(0, 20);
      store.voiceMessages = [...mine, ...others]; break;
    }
    case 'UPDATE_GEOFENCE':
      store.geofences[patientId] = { ...(store.geofences[patientId] || { radius_meters: 150, name: 'Home Safe Area' }), ...p }; break;
    case 'SOS_ALERT': {
      const al = { ...p, patient_id: patientId };
      store.alerts = [al, ...store.alerts.filter((x) => x.id !== al.id)]; break;
    }
    case 'RESOLVE_ALERT':
      store.alerts = store.alerts.map((a) => (a.id === p && a.patient_id === patientId ? { ...a, is_resolved: true } : a)); break;
    case 'PATIENT_LOCATION': {
      const lat = Number(p?.latitude), lng = Number(p?.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return res.status(400).json({ error: 'Invalid coordinates.' });
      const loc = { ...p, patient_id: patientId, latitude: lat, longitude: lng, recorded_at: p.recorded_at || new Date().toISOString() };
      const mine = [loc, ...store.locations.filter((l) => l.patient_id === patientId)].slice(0, 30);
      store.locations = [...mine, ...store.locations.filter((l) => l.patient_id !== patientId)];
      if (!store.geofences[patientId]?.center_lat) {
        store.geofences[patientId] = { radius_meters: 150, name: 'Home Safe Area', ...(store.geofences[patientId] || {}), center_lat: lat, center_lng: lng };
        broadcast(patientId, { type: 'UPDATE_GEOFENCE', payload: store.geofences[patientId] }); // safe zone centres on first real fix
      }
      break;
    }
    case 'COG_SCORE_SUBMITTED':
      store.cognitiveScores = [...store.cognitiveScores, { ...p, patient_id: patientId }]; break;
  }
  saveState(store);
  broadcast(patientId, { type: event.type, payload: event.type === 'PATIENT_LOCATION' ? store.locations.find((l) => l.patient_id === patientId) : (event.type === 'MED_TAKEN' || event.type.includes('DELETE') || event.type.endsWith('_DELETED') || event.type === 'RESOLVE_ALERT' ? p : { ...p, patient_id: patientId }), timestamp: event.timestamp });
  res.json({ success: true });
});

app.listen(PORT, '0.0.0.0', () => console.log(`CareSync API on :${PORT} (persistent DB: ${usingSupabase})`));
