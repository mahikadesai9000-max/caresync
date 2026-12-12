import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import { supabase, isSupabaseConfigured, calculateHaversineDistance } from '../lib/supabase';
import { bus, blobToBase64, apiFetch } from '../lib/syncBus';
import { playAlertChime, startAlarm, stopAlarm, toggleAlarm, subscribeToAlarm } from '../lib/audioAlert';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { 
  ShieldAlert, 
  MapPin, 
  Pill, 
  Calendar, 
  Mic, 
  Activity, 
  Bell, 
  CheckCircle, 
  Plus, 
  Trash2, 
  LogOut, 
  AlertCircle,
  Radio,
  Flame,
  Volume2,
  VolumeX,
  Square,
  Clock,
  Heart,
  Play,
  Pause,
  Code,
  Copy,
  Check,
  Users,
  UserPlus
} from 'lucide-react';

/**
 * Caregiver Burnout Risk Algorithm (Rule-based heuristic with ML drop-in signature)
 */
export function computeCaregiverBurnoutScore({ activeAlertsCount, sosCount, missedMedsCount, lateNightEventsCount }) {
  let score = 15;
  score += Math.min(activeAlertsCount * 12, 35);
  score += Math.min(sosCount * 15, 30);
  score += Math.min(missedMedsCount * 8, 20);
  score += Math.min(lateNightEventsCount * 10, 15);

  const normalized = Math.min(Math.max(score, 5), 100);

  let level = 'Low';
  let badgeColor = 'bg-emerald-100 text-emerald-800 border-emerald-300';
  let suggestion = 'Workload is stable. Take routine breaks and maintain regular sleep.';

  if (normalized >= 70) {
    level = 'High (Risk of Fatigue)';
    badgeColor = 'bg-red-100 text-red-800 border-red-300';
    suggestion = 'Critical caregiver load detected! Request family backup or respite care.';
  } else if (normalized >= 40) {
    level = 'Moderate';
    badgeColor = 'bg-amber-100 text-amber-800 border-amber-300';
    suggestion = 'Elevated alert volume today. Delegate medication confirmation or check-in.';
  }

  return { score: normalized, level, badgeColor, suggestion };
}

export default function AdminDashboard() {
  const { user, profile, patientRecord, linkedPatients, selectPatient, managePatientLink, logout } = useAuth();

  const activePatientId = patientRecord?.id || null;

  // Live Location State
  const [locations, setLocations] = useState([]);
  const [currentLocation, setCurrentLocation] = useState(null);
  const [lastSeenTime, setLastSeenTime] = useState(null);
  const [isOffline, setIsOffline] = useState(false);

  // Geofence & SOS State
  const [geofence, setGeofence] = useState({
    center_lat: 18.5204,
    center_lng: 73.8567,
    radius_meters: 100,
    name: 'Home Safe Area'
  });
  const geofenceRef = useRef(null);
  const [breachAlertActive, setBreachAlertActive] = useState(false);
  const [breachDistance, setBreachDistance] = useState(0);
  const [activeSosBanner, setActiveSosBanner] = useState(null);

  geofenceRef.current = geofence;

  // CRUD Data
  const [medicines, setMedicines] = useState([]);
  const [appointments, setAppointments] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [cognitiveScores, setCognitiveScores] = useState([]);
  const [voiceMessages, setVoiceMessages] = useState([]);

  // Audio Playback State for Admin
  const [playingMemoId, setPlayingMemoId] = useState(null);
  const adminAudioPlayerRef = useRef(new Audio());
  const [latestRecordedUrl, setLatestRecordedUrl] = useState(null);

  // Modals & Forms
  const [isMedModalOpen, setIsMedModalOpen] = useState(false);
  const [newMed, setNewMed] = useState({ name: '', dosage: '1 tablet', scheduled_time: '08:00', slot: 'Morning', instructions: '' });

  const [isApptModalOpen, setIsApptModalOpen] = useState(false);
  const [newAppt, setNewAppt] = useState({ doctor_name: '', specialty: 'Neurologist', scheduled_date: '', scheduled_time: '10:00', clinic_location: '' });

  const [isGeofenceModalOpen, setIsGeofenceModalOpen] = useState(false);
  const [geofenceInput, setGeofenceInput] = useState({ radius_meters: 100, center_lat: 18.5204, center_lng: 73.8567 });

  // Emergency Siren Engine State
  const [isAlarmPlaying, setIsAlarmPlaying] = useState(false);

  const [copiedFamCode, setCopiedFamCode] = useState(false);

  // Add / Join Patient Family Modal State
  const [isPatientModalOpen, setIsPatientModalOpen] = useState(false);
  const [patientModalMode, setPatientModalMode] = useState('create'); // 'create' | 'join'
  const [newPatientForm, setNewPatientForm] = useState({ name: '', age: '70', familyCode: '' });
  const [patientModalError, setPatientModalError] = useState('');

  // Voice Note Recording
  const [isRecording, setIsRecording] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const mediaRecorderRef = useRef(null);
  const audioChunksRef = useRef([]);
  const recTimerRef = useRef(null);

  // Leaflet Map Refs
  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const patientMarkerRef = useRef(null);
  const geofenceCircleRef = useRef(null);

  // 1. Initial Load & Patient-Scoped Instant Sync Bus
  useEffect(() => {
    // Reset current view when switching patients so data never bleeds across accounts
    setMedicines([]);
    setAppointments([]);
    setAlerts([]);
    setVoiceMessages([]);
    setCognitiveScores([]);
    setCurrentLocation(null);
    setBreachAlertActive(false);
    setActiveSosBanner(null);
    stopAlarm();

    if (!activePatientId) return;

    fetchInitialData();
    initNotificationPermission();

    // Subscribe to audible siren state
    const unsubscribeAlarm = subscribeToAlarm(setIsAlarmPlaying);

    // Setup Patient-Scoped Cross-Device & Server Realtime Sync Bus
    const unsubscribeBus = bus.subscribe(activePatientId, (event) => {
      if (event.type === 'INIT' && event.payload) {
        if (event.payload.alerts) setAlerts(event.payload.alerts);
        if (event.payload.medicines) setMedicines(event.payload.medicines);
        if (event.payload.appointments) setAppointments(event.payload.appointments);
        if (event.payload.voiceMessages) setVoiceMessages(event.payload.voiceMessages);
        if (event.payload.cognitiveScores) setCognitiveScores(event.payload.cognitiveScores);
        if (event.payload.geofence && event.payload.geofence.center_lat) {
          geofenceRef.current = event.payload.geofence;
          setGeofence(event.payload.geofence);
          setGeofenceInput(event.payload.geofence);
        }
        if (event.payload.locations && event.payload.locations.length > 0) {
          handleNewLocation(event.payload.locations[0]);
        }
      } else if (event.type === 'SOS_ALERT') {
        const incomingAlert = event.payload;
        setAlerts(prev => [incomingAlert, ...prev.filter(a => a.id !== incomingAlert.id)]);
        setActiveSosBanner(incomingAlert.message);
        startAlarm(); // ONLY start siren when SOS button is tapped!

        if ('Notification' in window && Notification.permission === 'granted') {
          new Notification('🚨 IMMEDIATE SOS RECEIVED', {
            body: incomingAlert.message,
            icon: 'https://cdn-icons-png.flaticon.com/512/564/564619.png'
          });
        }
      } else if (event.type === 'RESOLVE_ALERT') {
        setAlerts(prev => prev.map(a => a.id === event.payload ? { ...a, is_resolved: true } : a));
        stopAlarm();
      } else if (event.type === 'PATIENT_LOCATION') {
        handleNewLocation(event.payload);
      } else if (event.type === 'ADD_MEDICINE' || event.type === 'MED_UPDATED') {
        setMedicines(prev => [event.payload, ...prev.filter(m => m.id !== event.payload.id)]);
      } else if (event.type === 'DELETE_MEDICINE' || event.type === 'MED_DELETED') {
        setMedicines(prev => prev.filter(m => m.id !== event.payload));
      } else if (event.type === 'MED_TAKEN') {
        setMedicines(prev => prev.map(m => m.id === event.payload ? { ...m, taken: true } : m));
      } else if (event.type === 'ADD_APPOINTMENT' || event.type === 'APPT_UPDATED') {
        setAppointments(prev => [event.payload, ...prev.filter(a => a.id !== event.payload.id)]);
      } else if (event.type === 'DELETE_APPOINTMENT' || event.type === 'APPT_DELETED') {
        setAppointments(prev => prev.filter(a => a.id !== event.payload));
      } else if (event.type === 'NEW_VOICE_MESSAGE') {
        setVoiceMessages(prev => [event.payload, ...prev.filter(v => v.id !== event.payload.id)]);
      } else if (event.type === 'UPDATE_GEOFENCE') {
        geofenceRef.current = { ...geofenceRef.current, ...event.payload };
        setGeofence(prev => ({ ...prev, ...event.payload }));
      } else if (event.type === 'COG_SCORE_SUBMITTED') {
        setCognitiveScores(prev => [...prev, event.payload]);
      }
    });

    // Setup Supabase Cloud Realtime (if configured)
    if (isSupabaseConfigured && activePatientId) {
      const channel = supabase
        .channel(`admin-feed-${activePatientId}`)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'locations', filter: `patient_id=eq.${activePatientId}` }, (payload) => {
          handleNewLocation(payload.new);
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'alerts', filter: `patient_id=eq.${activePatientId}` }, () => {
          fetchAlerts();
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'medicines', filter: `patient_id=eq.${activePatientId}` }, () => {
          fetchMedicines();
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'appointments', filter: `patient_id=eq.${activePatientId}` }, () => {
          fetchAppointments();
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'cognitive_scores', filter: `patient_id=eq.${activePatientId}` }, () => {
          fetchCognitiveScores();
        })
        .subscribe();

      return () => {
        unsubscribeBus();
        unsubscribeAlarm();
        supabase.removeChannel(channel);
      };
    }

    return () => {
      unsubscribeBus();
      unsubscribeAlarm();
    };
  }, [activePatientId]);

  const initNotificationPermission = () => {
    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission();
    }
  };

  const fetchInitialData = async () => {
    await Promise.all([
      fetchLocations(),
      fetchGeofence(),
      fetchMedicines(),
      fetchAppointments(),
      fetchAlerts(),
      fetchCognitiveScores(),
      fetchVoiceMessages()
    ]);
  };

  // 2. Patient-Scoped Data Fetchers
  const fetchLocations = async () => {
    if (!activePatientId) return;
    if (!isSupabaseConfigured) {
      const serverState = await bus.fetchServerState(activePatientId);
      if (serverState?.locations && serverState.locations.length > 0) {
        handleNewLocation(serverState.locations[0]);
        return;
      }
      return;
    }
    const { data } = await supabase
      .from('locations')
      .select('*')
      .eq('patient_id', activePatientId)
      .order('recorded_at', { ascending: false })
      .limit(1);

    if (data && data.length > 0) {
      handleNewLocation(data[0]);
    }
  };

  const fetchGeofence = async () => {
    if (!activePatientId) return;
    if (!isSupabaseConfigured) {
      const serverState = await bus.fetchServerState(activePatientId);
      if (serverState?.geofence && serverState.geofence.center_lat) {
        setGeofence(serverState.geofence);
        setGeofenceInput(serverState.geofence);
        return;
      }
      const savedGeo = localStorage.getItem(`caresync_${activePatientId}_geofence`);
      if (savedGeo) {
        const parsed = JSON.parse(savedGeo);
        setGeofence(parsed);
        setGeofenceInput(parsed);
      }
      return;
    }
    const { data } = await supabase
      .from('geofences')
      .select('*')
      .eq('patient_id', activePatientId)
      .maybeSingle();

    if (data) {
      setGeofence(data);
      setGeofenceInput({
        radius_meters: data.radius_meters,
        center_lat: data.center_lat,
        center_lng: data.center_lng
      });
    }
  };

  const fetchMedicines = async () => {
    if (!activePatientId) return;
    if (!isSupabaseConfigured) {
      const serverState = await bus.fetchServerState(activePatientId);
      if (serverState?.medicines) {
        setMedicines(serverState.medicines);
        localStorage.setItem(`caresync_${activePatientId}_medicines`, JSON.stringify(serverState.medicines));
        return;
      }
      const savedMeds = localStorage.getItem(`caresync_${activePatientId}_medicines`);
      if (savedMeds) {
        setMedicines(JSON.parse(savedMeds));
      } else {
        setMedicines([]);
      }
      return;
    }
    const { data } = await supabase
      .from('medicines')
      .select('*')
      .eq('patient_id', activePatientId)
      .order('scheduled_time', { ascending: true });
    if (data) setMedicines(data);
  };

  const fetchAppointments = async () => {
    if (!activePatientId) return;
    if (!isSupabaseConfigured) {
      const serverState = await bus.fetchServerState(activePatientId);
      if (serverState?.appointments) {
        setAppointments(serverState.appointments);
        localStorage.setItem(`caresync_${activePatientId}_appts`, JSON.stringify(serverState.appointments));
        return;
      }
      const savedAppts = localStorage.getItem(`caresync_${activePatientId}_appts`);
      if (savedAppts) {
        setAppointments(JSON.parse(savedAppts));
      } else {
        setAppointments([]);
      }
      return;
    }
    const { data } = await supabase
      .from('appointments')
      .select('*')
      .eq('patient_id', activePatientId)
      .order('scheduled_date', { ascending: true });
    if (data) setAppointments(data);
  };

  const fetchAlerts = async () => {
    if (!activePatientId) return;
    if (!isSupabaseConfigured) {
      const serverState = await bus.fetchServerState(activePatientId);
      if (serverState?.alerts) {
        setAlerts(serverState.alerts);
        return;
      }
      const savedAlerts = localStorage.getItem(`caresync_${activePatientId}_alerts`);
      if (savedAlerts) {
        try {
          setAlerts(JSON.parse(savedAlerts));
          return;
        } catch (e) {}
      }
      setAlerts([]);
      return;
    }
    const { data } = await supabase
      .from('alerts')
      .select('*')
      .eq('patient_id', activePatientId)
      .order('created_at', { ascending: false })
      .limit(20);
    if (data) setAlerts(data);
  };

  const fetchCognitiveScores = async () => {
    if (!activePatientId) return;
    if (!isSupabaseConfigured) {
      const serverState = await bus.fetchServerState(activePatientId);
      if (serverState?.cognitiveScores) {
        setCognitiveScores(serverState.cognitiveScores);
        return;
      }
      const saved = localStorage.getItem(`caresync_${activePatientId}_cog_scores`);
      if (saved) {
        setCognitiveScores(JSON.parse(saved));
      } else {
        setCognitiveScores([]);
      }
      return;
    }
    const { data } = await supabase
      .from('cognitive_scores')
      .select('*')
      .eq('patient_id', activePatientId)
      .order('tested_at', { ascending: true })
      .limit(10);
    if (data) setCognitiveScores(data);
  };

  const fetchVoiceMessages = async () => {
    if (!activePatientId) return;
    if (!isSupabaseConfigured) {
      const serverState = await bus.fetchServerState(activePatientId);
      if (serverState?.voiceMessages) {
        setVoiceMessages(serverState.voiceMessages);
        return;
      }
      const saved = localStorage.getItem(`caresync_${activePatientId}_voice_messages`);
      if (saved) {
        setVoiceMessages(JSON.parse(saved));
      } else {
        setVoiceMessages([]);
      }
      return;
    }
    const { data } = await supabase
      .from('voice_messages')
      .select('*')
      .eq('patient_id', activePatientId)
      .order('created_at', { ascending: false });
    if (data) setVoiceMessages(data);
  };

  // 3. Location & Geofence Visual Indicator
  // Note: Audible emergency alarm ONLY triggers when the SOS button is tapped (prevents false alarms from GPS drift)
  const handleNewLocation = (loc) => {
    if (!loc || !loc.latitude || !loc.longitude) return;
    setCurrentLocation(loc);
    const recordedAt = new Date(loc.recorded_at || Date.now());
    setLastSeenTime(recordedAt);

    let activeCenterLat = geofenceRef.current?.center_lat;
    let activeCenterLng = geofenceRef.current?.center_lng;

    if (!activeCenterLat || !activeCenterLng) {
      activeCenterLat = loc.latitude;
      activeCenterLng = loc.longitude;
      setGeofence(prev => ({ ...prev, center_lat: loc.latitude, center_lng: loc.longitude }));
      setGeofenceInput(prev => ({ ...prev, center_lat: loc.latitude, center_lng: loc.longitude }));
      if (activePatientId) {
        bus.emit('UPDATE_GEOFENCE', { center_lat: loc.latitude, center_lng: loc.longitude }, activePatientId);
      }
    }

    const dist = calculateHaversineDistance(
      activeCenterLat,
      activeCenterLng,
      loc.latitude,
      loc.longitude
    );
    setBreachDistance(dist);

    const isBreached = dist > (geofenceRef.current?.radius_meters ?? 100);
    setBreachAlertActive(isBreached);
  };

  // 4. Offline Fallback Check
  useEffect(() => {
    const interval = setInterval(() => {
      if (lastSeenTime) {
        const diffMinutes = (Date.now() - new Date(lastSeenTime).getTime()) / 60000;
        setIsOffline(diffMinutes > 5);
      }
    }, 15000);
    return () => clearInterval(interval);
  }, [lastSeenTime]);

  // 5. Leaflet Map Lifecycle (init once, then update from live state)
  useEffect(() => {
    if (!mapContainerRef.current || mapInstanceRef.current) return;
    const g = geofenceRef.current;
    const map = L.map(mapContainerRef.current).setView([g.center_lat, g.center_lng], 16);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors'
    }).addTo(map);
    geofenceCircleRef.current = L.circle([g.center_lat, g.center_lng], {
      color: '#0E7C74',
      fillColor: '#0E7C74',
      fillOpacity: 0.15,
      radius: g.radius_meters
    }).addTo(map);
    mapInstanceRef.current = map;

    // Leaflet needs a correct container size (dashboard layout settles after first paint / on rotate)
    const fixSize = () => map.invalidateSize();
    const t1 = setTimeout(fixSize, 150);
    const t2 = setTimeout(fixSize, 800);
    window.addEventListener('resize', fixSize);
    let ro = null;
    if ('ResizeObserver' in window) {
      ro = new ResizeObserver(fixSize);
      ro.observe(mapContainerRef.current);
    }

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      window.removeEventListener('resize', fixSize);
      if (ro) ro.disconnect();
      map.remove();
      mapInstanceRef.current = null;
      patientMarkerRef.current = null;
      geofenceCircleRef.current = null;
    };
  }, []);

  // Safe zone circle follows the geofence
  useEffect(() => {
    if (!mapInstanceRef.current || !geofenceCircleRef.current) return;
    geofenceCircleRef.current.setLatLng([geofence.center_lat, geofence.center_lng]);
    geofenceCircleRef.current.setRadius(geofence.radius_meters);
    if (!currentLocation) {
      mapInstanceRef.current.setView([geofence.center_lat, geofence.center_lng], 16);
    }
  }, [geofence]);

  // Patient marker follows every live location update (real data only - no placeholder marker)
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    if (!currentLocation) {
      if (patientMarkerRef.current) {
        patientMarkerRef.current.remove();
        patientMarkerRef.current = null;
      }
      return;
    }
    const latlng = [currentLocation.latitude, currentLocation.longitude];
    const color = breachAlertActive ? '#DC2626' : '#0E7C74';
    if (!patientMarkerRef.current) {
      patientMarkerRef.current = L.circleMarker(latlng, {
        radius: 9,
        fillColor: color,
        color: '#FFFFFF',
        weight: 3,
        opacity: 1,
        fillOpacity: 0.95
      }).addTo(map);
      patientMarkerRef.current.bindPopup(`<b>${patientRecord?.name || 'Patient'}</b><br/>Live Location`);
      map.setView(latlng, 16);
    } else {
      patientMarkerRef.current.setLatLng(latlng);
      patientMarkerRef.current.setStyle({ fillColor: color });
      map.panTo(latlng);
    }
  }, [currentLocation, breachAlertActive]);

  // 6. Geofence Center Update
  const handleSaveGeofence = async () => {
    if (!activePatientId) return;
    const updated = {
      ...geofence,
      center_lat: parseFloat(geofenceInput.center_lat),
      center_lng: parseFloat(geofenceInput.center_lng),
      radius_meters: parseFloat(geofenceInput.radius_meters)
    };
    setGeofence(updated);
    setIsGeofenceModalOpen(false);
    localStorage.setItem(`caresync_${activePatientId}_geofence`, JSON.stringify(updated));
    bus.emit('UPDATE_GEOFENCE', updated, activePatientId);

    if (isSupabaseConfigured && activePatientId) {
      await supabase.from('geofences').upsert({
        patient_id: activePatientId,
        center_lat: updated.center_lat,
        center_lng: updated.center_lng,
        radius_meters: updated.radius_meters,
        name: updated.name
      });
    }
  };

  const setGeofenceToCurrentPatientGPS = () => {
    if (currentLocation) {
      setGeofenceInput({
        ...geofenceInput,
        center_lat: currentLocation.latitude,
        center_lng: currentLocation.longitude
      });
    }
  };

  // 7. Medicine CRUD
  const handleAddMedicine = async (e) => {
    e.preventDefault();
    if (!newMed.name || !activePatientId) return;

    const medObj = {
      ...newMed,
      id: 'med-' + Date.now(),
      patient_id: activePatientId,
      scheduled_time: newMed.scheduled_time + ':00',
      taken: false
    };

    const updatedMeds = [...medicines, medObj];
    setMedicines(updatedMeds);
    localStorage.setItem(`caresync_${activePatientId}_medicines`, JSON.stringify(updatedMeds));
    bus.emit('MED_UPDATED', medObj, activePatientId);
    setIsMedModalOpen(false);
    setNewMed({ name: '', dosage: '1 tablet', scheduled_time: '08:00', slot: 'Morning', instructions: '' });

    if (isSupabaseConfigured) {
      await supabase.from('medicines').insert([medObj]);
    }
  };

  const handleDeleteMedicine = async (id) => {
    const updated = medicines.filter(m => m.id !== id);
    setMedicines(updated);
    localStorage.setItem(`caresync_${activePatientId}_medicines`, JSON.stringify(updated));
    bus.emit('MED_DELETED', id, activePatientId);
    if (isSupabaseConfigured) {
      await supabase.from('medicines').delete().eq('id', id);
    }
  };

  // 8. Appointment CRUD
  const handleAddAppointment = async (e) => {
    e.preventDefault();
    if (!newAppt.doctor_name || !newAppt.scheduled_date || !activePatientId) return;

    const apptObj = {
      ...newAppt,
      id: 'appt-' + Date.now(),
      patient_id: activePatientId,
      scheduled_time: newAppt.scheduled_time + ':00'
    };

    const updatedAppts = [...appointments, apptObj];
    setAppointments(updatedAppts);
    localStorage.setItem(`caresync_${activePatientId}_appts`, JSON.stringify(updatedAppts));
    bus.emit('APPT_UPDATED', apptObj, activePatientId);
    setIsApptModalOpen(false);
    setNewAppt({ doctor_name: '', specialty: 'Neurologist', scheduled_date: '', scheduled_time: '10:00', clinic_location: '' });

    if (isSupabaseConfigured) {
      await supabase.from('appointments').insert([apptObj]);
    }
  };

  const handleDeleteAppointment = async (id) => {
    const updated = appointments.filter(a => a.id !== id);
    setAppointments(updated);
    localStorage.setItem(`caresync_${activePatientId}_appts`, JSON.stringify(updated));
    bus.emit('APPT_DELETED', id, activePatientId);
    if (isSupabaseConfigured) {
      await supabase.from('appointments').delete().eq('id', id);
    }
  };

  // 9. Alert Resolution
  const handleResolveAlert = async (id) => {
    const updated = alerts.map(a => a.id === id ? { ...a, is_resolved: true } : a);
    setAlerts(updated);
    localStorage.setItem(`caresync_${activePatientId}_alerts`, JSON.stringify(updated));
    bus.emit('RESOLVE_ALERT', id, activePatientId);
    if (activeSosBanner) setActiveSosBanner(null);

    const remainingUnresolved = updated.filter(a => !a.is_resolved);
    if (remainingUnresolved.length === 0) {
      stopAlarm();
    }

    if (isSupabaseConfigured) {
      await supabase.from('alerts').update({ is_resolved: true }).eq('id', id);
    }
  };

  // 10. Voice Recorder with Real Playback & Patient-Scoped Broadcast
  const toggleRecording = async () => {
    if (!isRecording) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaRecorderRef.current = new MediaRecorder(stream);
        audioChunksRef.current = [];

        mediaRecorderRef.current.ondataavailable = (e) => {
          if (e.data.size > 0) audioChunksRef.current.push(e.data);
        };

        mediaRecorderRef.current.onstop = async () => {
          const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
          const base64Audio = await blobToBase64(audioBlob);
          setLatestRecordedUrl(base64Audio);

          const newVoiceMemo = {
            id: 'v-' + Date.now(),
            patient_id: activePatientId,
            caregiver_id: user?.id || 'caregiver',
            title: `Voice Reminder (${recSeconds}s)`,
            duration_seconds: recSeconds,
            audio_url: base64Audio,
            created_at: new Date().toISOString()
          };

          setVoiceMessages(prev => {
            const next = [newVoiceMemo, ...prev];
            localStorage.setItem(`caresync_${activePatientId}_voice_messages`, JSON.stringify(next));
            return next;
          });

          bus.emit('NEW_VOICE_MESSAGE', newVoiceMemo, activePatientId);

          if (isSupabaseConfigured && activePatientId) {
            try {
              const filename = `voice-${Date.now()}.webm`;
              await supabase.storage
                .from('voice-messages')
                .upload(`${activePatientId}/${filename}`, audioBlob, { contentType: 'audio/webm' });
              
              await supabase.from('voice_messages').insert([newVoiceMemo]);
            } catch (err) {
              console.warn('Storage sync note:', err.message);
            }
          }

          stream.getTracks().forEach(t => t.stop());
        };

        mediaRecorderRef.current.start();
        setIsRecording(true);
        setRecSeconds(0);
        recTimerRef.current = setInterval(() => {
          setRecSeconds(s => s + 1);
        }, 1000);
      } catch (err) {
        alert('Microphone access denied: ' + err.message);
      }
    } else {
      setIsRecording(false);
      clearInterval(recTimerRef.current);
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    }
  };

  // Play voice memo in caregiver window
  const handlePlayMemo = (memo) => {
    if (!memo.audio_url) {
      alert('No audio content recorded for this memo.');
      return;
    }

    if (playingMemoId === memo.id) {
      adminAudioPlayerRef.current.pause();
      setPlayingMemoId(null);
    } else {
      adminAudioPlayerRef.current.src = memo.audio_url;
      adminAudioPlayerRef.current.play()
        .then(() => setPlayingMemoId(memo.id))
        .catch(err => alert('Audio playback error: ' + err.message));

      adminAudioPlayerRef.current.onended = () => setPlayingMemoId(null);
    }
  };

  // 12. Family / Multi-Patient Modal Handler
  const handlePatientLinkSubmit = async (e) => {
    e.preventDefault();
    setPatientModalError('');
    const { error } = await managePatientLink({
      action: patientModalMode,
      patientName: newPatientForm.name,
      patientAge: newPatientForm.age,
      familyCode: newPatientForm.familyCode
    });
    if (error) {
      setPatientModalError(error.message || 'Could not link patient.');
      return;
    }
    setIsPatientModalOpen(false);
    setNewPatientForm({ name: '', age: '70', familyCode: '' });
  };

  // 12. Calculate Caregiver Burnout Risk Score
  const activeAlerts = alerts.filter(a => !a.is_resolved);
  const sosAlerts = alerts.filter(a => a.alert_type === 'sos');
  const burnoutData = computeCaregiverBurnoutScore({
    activeAlertsCount: activeAlerts.length,
    sosCount: sosAlerts.length,
    missedMedsCount: 1,
    lateNightEventsCount: 0
  });

  return (
    <div className="min-h-screen bg-[#F3F8F7] text-[#123331] font-sans pb-16">
      
      {/* 1. LOUD AUDIBLE EMERGENCY SIREN BANNER (With Instant Silence/Dismiss Control) */}
      {isAlarmPlaying && (
        <div className="bg-red-700 text-white px-6 py-4 font-bold text-base md:text-lg flex flex-wrap items-center justify-between sticky top-0 z-50 shadow-2xl animate-pulse border-b-4 border-yellow-400 gap-3">
          <div className="flex items-center gap-3">
            <Volume2 className="w-8 h-8 text-yellow-300 animate-bounce flex-shrink-0" />
            <div>
              <span className="block font-black text-xl tracking-wide">🚨 EMERGENCY SIREN ALARM ACTIVE!</span>
              <span className="text-xs text-red-100 font-semibold">Audible siren sounding. Press button to silence alarm.</span>
            </div>
          </div>
          <button
            onClick={() => { stopAlarm(); setActiveSosBanner(null); }}
            className="px-6 py-2.5 bg-white text-red-700 hover:bg-yellow-100 rounded-xl text-sm font-black uppercase shadow-lg flex items-center gap-2 transition"
          >
            <VolumeX className="w-5 h-5" />
            SILENCE / TURN OFF ALARM
          </button>
        </div>
      )}

      {/* Real-Time SOS Text Banner */}
      {activeSosBanner && !isAlarmPlaying && (
        <div className="bg-red-600 text-white px-6 py-4 font-bold text-base md:text-lg flex items-center justify-between sticky top-0 z-50 shadow-2xl animate-pulse">
          <div className="flex items-center gap-3">
            <AlertCircle className="w-7 h-7 flex-shrink-0 animate-bounce" />
            <div>
              <span className="block">{activeSosBanner}</span>
              <span className="text-xs text-red-100 font-normal">Immediate assistance required at patient's location!</span>
            </div>
          </div>
          <button
            onClick={() => setActiveSosBanner(null)}
            className="px-4 py-1.5 bg-white text-red-600 rounded-xl text-xs font-extrabold uppercase shadow-sm hover:bg-red-50"
          >
            Acknowledge
          </button>
        </div>
      )}

      {/* Geofence Breach Banner */}
      {breachAlertActive && !activeSosBanner && !isAlarmPlaying && (
        <div className="bg-red-600 text-white px-6 py-3 font-bold text-sm md:text-base flex items-center justify-between sticky top-0 z-50 shadow-lg animate-pulse">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-5 h-5 flex-shrink-0" />
            <span>🚨 EMERGENCY: Patient has breached safe perimeter! Current distance: {breachDistance}m (Allowed: {geofence.radius_meters}m)</span>
          </div>
          <span className="bg-white/20 text-white text-xs px-2.5 py-1 rounded-full uppercase">Live Breach</span>
        </div>
      )}

      {/* Top Navbar */}
      <header className="bg-white border-b border-gray-200 px-6 py-4 sticky top-0 z-40">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#0E7C74] text-white flex items-center justify-center font-serif font-bold text-lg">
              CS
            </div>
            <div>
              <h1 className="font-serif text-xl font-bold text-gray-900">CareSync Caregiver Portal</h1>
              <p className="text-xs text-gray-500">
                Signed in as <strong className="text-gray-800">{profile?.full_name || user?.email}</strong>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Siren Alarm ON/OFF Toggle Button for Viva Demo */}
            <button
              onClick={() => toggleAlarm()}
              className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-black transition ${
                isAlarmPlaying 
                  ? 'bg-red-600 text-white animate-pulse shadow-md ring-2 ring-red-300' 
                  : 'bg-gray-100 hover:bg-gray-200 text-gray-700 border border-gray-200'
              }`}
              title="Test Emergency Siren Alarm"
            >
              {isAlarmPlaying ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4 text-red-600" />}
              <span>{isAlarmPlaying ? 'Stop Siren' : 'Test Siren'}</span>
            </button>

            <button
              onClick={logout}
              className="flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold text-gray-600 hover:text-red-600 hover:bg-red-50 border border-gray-200 transition"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto p-4 sm:p-6 space-y-6">

        {/* FAMILY & MULTI-PATIENT ISOLATION BAR */}
        <div className="bg-white rounded-2xl p-4 border border-gray-200 shadow-sm flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-gray-500">
              <Users className="w-4 h-4 text-[#0E7C74]" />
              <span>Active Patient:</span>
            </div>

            {linkedPatients.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2">
                {linkedPatients.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => selectPatient(p)}
                    className={`px-3.5 py-1.5 rounded-xl text-xs font-bold border transition ${
                      p.id === activePatientId
                        ? 'bg-[#0E7C74] text-white border-[#0E7C74] shadow-sm'
                        : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
                    }`}
                  >
                    {p.name} (Age {p.age})
                  </button>
                ))}
              </div>
            ) : (
              <span className="text-xs text-amber-700 font-semibold">No patient linked yet</span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {(patientRecord?.familyCode || patientRecord?.family_code) && (
              <button
                type="button"
                onClick={() => {
                  const code = patientRecord.familyCode || patientRecord.family_code;
                  navigator.clipboard?.writeText(code);
                  setCopiedFamCode(true);
                  setTimeout(() => setCopiedFamCode(false), 2000);
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-teal-50 border border-teal-200 text-xs font-bold text-[#0E7C74] hover:bg-teal-100 transition"
                title="Share this code with family caregivers or enter it on the Patient's phone"
              >
                <span>Family Code:</span>
                <code className="font-mono font-black tracking-wider">
                  {patientRecord.familyCode || patientRecord.family_code}
                </code>
                {copiedFamCode ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            )}

            <button
              type="button"
              onClick={() => { setPatientModalError(''); setIsPatientModalOpen(true); }}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-gray-900 text-white text-xs font-bold hover:bg-gray-800 transition"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Add / Join Patient</span>
            </button>
          </div>
        </div>

        {/* TOP ROW: Live Map & Burnout Card */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          
          {/* MAP CONTAINER (2 Columns) */}
          <div className="lg:col-span-2 bg-white rounded-3xl p-5 border border-gray-200 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-serif text-xl font-bold text-gray-900 flex items-center gap-2">
                  <MapPin className="w-5 h-5 text-[#0E7C74]" />
                  Live GPS & Geofence Perimeter
                </h3>
                <p className="text-xs text-gray-500">
                  {isOffline 
                    ? `⚠️ Offline — Last seen ${lastSeenTime ? new Date(lastSeenTime).toLocaleTimeString() : 'recently'}`
                    : `Active tracking · ${breachDistance}m from safe center`}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => setIsGeofenceModalOpen(true)}
                  className="px-3.5 py-2 text-xs font-bold bg-[#E1F2EF] text-[#0E7C74] hover:bg-[#cbeae4] rounded-xl transition"
                >
                  Configure Safe Perimeter
                </button>
              </div>
            </div>

            {/* Leaflet Map Target */}
            <div className="relative">
              <div 
                ref={mapContainerRef} 
                className="w-full h-80 rounded-2xl overflow-hidden border border-gray-200 z-10"
              />
              {!currentLocation && (
                <div className="absolute top-3 left-1/2 -translate-x-1/2 z-[500] px-3 py-1.5 bg-white/95 border border-gray-200 rounded-full text-xs font-semibold text-gray-600 shadow">
                  Waiting for the patient's live location…
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between text-xs text-gray-600 pt-1">
              <div>
                <strong>Safe Zone Radius:</strong> {geofence.radius_meters} meters
              </div>
              <div>
                <strong>Current Status:</strong>{' '}
                <span className={`font-bold ${breachAlertActive ? 'text-red-600' : 'text-emerald-600'}`}>
                  {breachAlertActive ? 'Outside Safe Perimeter' : 'Safe Inside Safe Zone'}
                </span>
              </div>
            </div>
          </div>

          {/* CAREGIVER BURNOUT CARD (1 Column) */}
          <div className="bg-white rounded-3xl p-6 border border-gray-200 shadow-sm flex flex-col justify-between space-y-4">
            <div>
              <div className="flex items-center justify-between mb-2">
                <h3 className="font-serif text-lg font-bold text-gray-900 flex items-center gap-2">
                  <Flame className="w-5 h-5 text-amber-500" />
                  Caregiver Burnout Monitor
                </h3>
                <span className={`px-2.5 py-1 text-xs font-bold rounded-lg border ${burnoutData.badgeColor}`}>
                  {burnoutData.level}
                </span>
              </div>
              <p className="text-xs text-gray-500">
                Rule-based health score analyzing real incident frequency, active alerts, and sleep-hour check-ins.
              </p>
            </div>

            {/* Score Visual Gauge */}
            <div className="p-4 bg-gray-50 rounded-2xl border border-gray-200 text-center">
              <div className="text-4xl font-extrabold font-serif text-[#0E7C74]">
                {burnoutData.score}
                <span className="text-lg text-gray-400 font-normal"> / 100</span>
              </div>
              <p className="text-xs font-semibold text-gray-600 mt-1">Fatigue & Workload Index</p>
              <div className="w-full bg-gray-200 rounded-full h-2.5 mt-3 overflow-hidden">
                <div 
                  className={`h-2.5 rounded-full transition-all duration-500 ${
                    burnoutData.score >= 70 ? 'bg-red-500' : burnoutData.score >= 40 ? 'bg-amber-500' : 'bg-emerald-500'
                  }`} 
                  style={{ width: `${burnoutData.score}%` }}
                ></div>
              </div>
            </div>

            {/* Recommendation Box */}
            <div className="p-3.5 bg-amber-50/70 border border-amber-200 rounded-2xl text-xs text-amber-900 space-y-1">
              <strong className="block font-bold">Recommended Action:</strong>
              <p>{burnoutData.suggestion}</p>
            </div>

            {/* Live Metrics Breakdown */}
            <div className="grid grid-cols-2 gap-2 text-center text-xs">
              <div className="p-2 bg-gray-50 rounded-xl border">
                <span className="block font-bold text-gray-800">{activeAlerts.length}</span>
                <span className="text-gray-500">Active Alerts</span>
              </div>
              <div className="p-2 bg-gray-50 rounded-xl border">
                <span className="block font-bold text-gray-800">{sosAlerts.length}</span>
                <span className="text-gray-500">SOS Calls</span>
              </div>
            </div>
          </div>

        </div>

        {/* MIDDLE ROW: Active Alerts Feed & Voice Recorder */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

          {/* ALERTS FEED (2 Columns) */}
          <div className="lg:col-span-2 bg-white rounded-3xl p-6 border border-gray-200 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Bell className="w-5 h-5 text-red-600" />
                <h3 className="font-serif text-xl font-bold text-gray-900">Emergency & Incident Alerts</h3>
              </div>
              <span className="text-xs font-bold px-2.5 py-1 bg-red-100 text-red-800 rounded-lg">
                {activeAlerts.length} Unresolved
              </span>
            </div>

            <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
              {alerts.length === 0 ? (
                <p className="text-sm text-gray-500 text-center py-8">No emergency alerts recorded. All systems normal.</p>
              ) : (
                alerts.map((a) => (
                  <div
                    key={a.id}
                    className={`p-4 rounded-2xl border flex items-center justify-between gap-4 transition ${
                      a.is_resolved 
                        ? 'bg-gray-50 border-gray-200 opacity-60' 
                        : 'bg-red-50/80 border-red-300 shadow-sm'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <div className={`p-2 rounded-xl mt-0.5 ${a.is_resolved ? 'bg-gray-200 text-gray-600' : 'bg-red-200 text-red-700 animate-pulse'}`}>
                        <ShieldAlert className="w-5 h-5" />
                      </div>
                      <div>
                        <h4 className="font-bold text-sm text-gray-900">{a.message}</h4>
                        <p className="text-xs text-gray-500 mt-0.5">
                          Type: <span className="uppercase font-semibold">{a.alert_type}</span> · {new Date(a.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </p>
                      </div>
                    </div>

                    {!a.is_resolved && (
                      <button
                        onClick={() => handleResolveAlert(a.id)}
                        className="px-3.5 py-1.5 text-xs font-bold bg-white hover:bg-emerald-50 text-emerald-700 border border-emerald-300 rounded-xl transition flex items-center gap-1.5 flex-shrink-0"
                      >
                        <CheckCircle className="w-4 h-4" />
                        Resolve
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          {/* VOICE REMINDER RECORDER (1 Column) */}
          <div className="bg-white rounded-3xl p-6 border border-gray-200 shadow-sm space-y-4 flex flex-col justify-between">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <Mic className="w-5 h-5 text-[#0E7C74]" />
                <h3 className="font-serif text-lg font-bold text-gray-900">Record Voice Reminder</h3>
              </div>
              <p className="text-xs text-gray-500">
                Record and broadcast audio reminders live to the patient's device.
              </p>
            </div>

            {/* Mic Record Button */}
            <div className="text-center py-4 bg-gray-50 rounded-2xl border border-gray-200 space-y-2">
              <button
                onClick={toggleRecording}
                className={`w-18 h-18 rounded-full mx-auto p-4 flex items-center justify-center shadow-lg transition-transform active:scale-95 ${
                  isRecording 
                    ? 'bg-red-600 text-white animate-pulse' 
                    : 'bg-[#0E7C74] hover:bg-[#0A5B55] text-white'
                }`}
              >
                {isRecording ? <Square className="w-7 h-7" /> : <Mic className="w-7 h-7" />}
              </button>
              <p className="text-sm font-bold text-gray-800">
                {isRecording ? `Recording Audio: 00:0${recSeconds}` : 'Tap to Record Voice Note'}
              </p>
              <span className="text-xs text-gray-400 block">Tap again to finish & send</span>
            </div>

            {/* Immediate Playback Preview of Last Recording */}
            {latestRecordedUrl && (
              <div className="p-3 bg-teal-50 border border-teal-200 rounded-2xl">
                <span className="text-xs font-bold text-[#0E7C74] block mb-1">Last Recording Preview:</span>
                <audio controls src={latestRecordedUrl} className="w-full h-8" />
              </div>
            )}

            {/* Interactive Recent Voice Messages with Working Play/Pause */}
            <div className="space-y-2 max-h-40 overflow-y-auto pr-1">
              <span className="text-xs font-bold text-gray-400 uppercase tracking-wider block">
                Tap to Play Audio Memos ({voiceMessages.length})
              </span>
              {voiceMessages.length === 0 ? (
                <p className="text-xs text-gray-400 text-center py-2">No voice memos recorded yet</p>
              ) : (
                voiceMessages.map(v => (
                  <div
                    key={v.id}
                    onClick={() => handlePlayMemo(v)}
                    className={`p-2.5 rounded-xl border text-xs flex items-center justify-between cursor-pointer transition ${
                      playingMemoId === v.id 
                        ? 'bg-teal-100 border-[#0E7C74] text-[#0E7C74] font-bold shadow-sm' 
                        : 'bg-gray-50 hover:bg-gray-100 border-gray-200 text-gray-800'
                    }`}
                  >
                    <div className="flex items-center gap-2 truncate">
                      {playingMemoId === v.id ? (
                        <Pause className="w-4 h-4 text-[#0E7C74] flex-shrink-0 animate-pulse" />
                      ) : (
                        <Play className="w-4 h-4 text-[#0E7C74] flex-shrink-0 fill-[#0E7C74]" />
                      )}
                      <span className="truncate">{v.title}</span>
                    </div>
                    <span className="text-[11px] text-gray-400 flex-shrink-0">
                      {playingMemoId === v.id ? 'Playing...' : `${v.duration_seconds || 5}s`}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>

        </div>

        {/* BOTTOM ROW: Medicines CRUD, Appointments CRUD & Cognitive Trend */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">

          {/* 1. MEDICINES CRUD */}
          <div className="bg-white rounded-3xl p-6 border border-gray-200 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Pill className="w-5 h-5 text-[#0E7C74]" />
                <h3 className="font-serif text-lg font-bold text-gray-900">Medication Schedule</h3>
              </div>
              <button
                onClick={() => setIsMedModalOpen(true)}
                className="p-2 rounded-xl bg-[#E1F2EF] text-[#0E7C74] hover:bg-[#caebe4] transition"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
              {medicines.map((m) => (
                <div key={m.id} className="p-3 rounded-xl border border-gray-200 bg-gray-50/60 flex items-center justify-between">
                  <div>
                    <h5 className="font-bold text-sm text-gray-900">{m.name}</h5>
                    <p className="text-xs text-gray-500">{m.dosage} · {m.slot} ({m.scheduled_time?.slice(0, 5)})</p>
                  </div>
                  <button
                    onClick={() => handleDeleteMedicine(m.id)}
                    className="p-1.5 text-gray-400 hover:text-red-600 rounded-lg transition"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* 2. APPOINTMENTS CRUD */}
          <div className="bg-white rounded-3xl p-6 border border-gray-200 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Calendar className="w-5 h-5 text-[#0E7C74]" />
                <h3 className="font-serif text-lg font-bold text-gray-900">Doctor Appointments</h3>
              </div>
              <button
                onClick={() => setIsApptModalOpen(true)}
                className="p-2 rounded-xl bg-[#E1F2EF] text-[#0E7C74] hover:bg-[#caebe4] transition"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
              {appointments.map((a) => (
                <div key={a.id} className="p-3 rounded-xl border border-gray-200 bg-gray-50/60 flex items-center justify-between">
                  <div>
                    <h5 className="font-bold text-sm text-gray-900">{a.doctor_name}</h5>
                    <p className="text-xs text-gray-500">{a.specialty} · {a.scheduled_date} ({a.scheduled_time?.slice(0, 5)})</p>
                  </div>
                  <button
                    onClick={() => handleDeleteAppointment(a.id)}
                    className="p-1.5 text-gray-400 hover:text-red-600 rounded-lg transition"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* 3. COGNITIVE SCORE TREND */}
          <div className="bg-white rounded-3xl p-6 border border-gray-200 shadow-sm space-y-4">
            <div className="flex items-center gap-2">
              <Activity className="w-5 h-5 text-[#0E7C74]" />
              <h3 className="font-serif text-lg font-bold text-gray-900">Cognitive Score Trend</h3>
            </div>

            <p className="text-xs text-gray-500">
              Evaluations completed via elder voice recognition check-in.
            </p>

            <div className="space-y-3 pt-2">
              {cognitiveScores.map((c, idx) => (
                <div key={c.id || idx} className="space-y-1">
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span className="text-gray-600">{new Date(c.tested_at).toLocaleDateString()}</span>
                    <span className="text-gray-900 font-bold">{c.score} / {c.max_score}</span>
                  </div>
                  <div className="w-full bg-gray-100 rounded-full h-2">
                    <div 
                      className={`h-2 rounded-full ${
                        c.score >= 80 ? 'bg-emerald-500' : c.score >= 60 ? 'bg-amber-500' : 'bg-red-500'
                      }`}
                      style={{ width: `${(c.score / c.max_score) * 100}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

        </div>

      </main>

      {/* MODAL: ADD MEDICINE */}
      {isMedModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-md rounded-3xl p-6 shadow-2xl border border-gray-200">
            <h3 className="font-serif text-xl font-bold mb-4">Add Daily Medication</h3>
            <form onSubmit={handleAddMedicine} className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-gray-600 uppercase mb-1">Medicine Name</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Donepezil"
                  value={newMed.name}
                  onChange={e => setNewMed({ ...newMed, name: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 text-sm focus:ring-2 focus:ring-[#0E7C74]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-gray-600 uppercase mb-1">Dosage</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. 5mg - 1 Tablet"
                    value={newMed.dosage}
                    onChange={e => setNewMed({ ...newMed, dosage: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-600 uppercase mb-1">Time</label>
                  <input
                    type="time"
                    required
                    value={newMed.scheduled_time}
                    onChange={e => setNewMed({ ...newMed, scheduled_time: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-600 uppercase mb-1">Slot</label>
                <select
                  value={newMed.slot}
                  onChange={e => setNewMed({ ...newMed, slot: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 text-sm"
                >
                  <option value="Morning">Morning</option>
                  <option value="Afternoon">Afternoon</option>
                  <option value="Evening">Evening</option>
                  <option value="Night">Night</option>
                </select>
              </div>
              <div className="flex gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setIsMedModalOpen(false)}
                  className="flex-1 py-2.5 rounded-xl border border-gray-300 font-bold text-sm text-gray-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 rounded-xl bg-[#0E7C74] text-white font-bold text-sm"
                >
                  Save Medicine
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: SCHEDULE APPOINTMENT */}
      {isApptModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-md rounded-3xl p-6 shadow-2xl border border-gray-200">
            <h3 className="font-serif text-xl font-bold mb-4">Schedule Doctor Appointment</h3>
            <form onSubmit={handleAddAppointment} className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-gray-600 uppercase mb-1">Doctor Name</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Dr. Anita Sharma"
                  value={newAppt.doctor_name}
                  onChange={e => setNewAppt({ ...newAppt, doctor_name: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-600 uppercase mb-1">Specialty</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Neurologist"
                  value={newAppt.specialty}
                  onChange={e => setNewAppt({ ...newAppt, specialty: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-gray-600 uppercase mb-1">Date</label>
                  <input
                    type="date"
                    required
                    value={newAppt.scheduled_date}
                    onChange={e => setNewAppt({ ...newAppt, scheduled_date: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-600 uppercase mb-1">Time</label>
                  <input
                    type="time"
                    required
                    value={newAppt.scheduled_time}
                    onChange={e => setNewAppt({ ...newAppt, scheduled_time: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 text-sm"
                  />
                </div>
              </div>
              <div className="flex gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setIsApptModalOpen(false)}
                  className="flex-1 py-2.5 rounded-xl border border-gray-300 font-bold text-sm text-gray-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 rounded-xl bg-[#0E7C74] text-white font-bold text-sm"
                >
                  Save Visit
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: CONFIGURE GEOFENCE */}
      {isGeofenceModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-md rounded-3xl p-6 shadow-2xl border border-gray-200 space-y-4">
            <h3 className="font-serif text-xl font-bold">Configure Geofence Perimeter</h3>
            <div>
              <label className="block text-xs font-bold text-gray-600 uppercase mb-1">Safe Radius (Meters)</label>
              <input
                type="number"
                min="20"
                max="5000"
                value={geofenceInput.radius_meters}
                onChange={e => setGeofenceInput({ ...geofenceInput, radius_meters: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 text-sm font-bold"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-gray-600 uppercase mb-1">Center Lat</label>
                <input
                  type="number"
                  step="any"
                  value={geofenceInput.center_lat}
                  onChange={e => setGeofenceInput({ ...geofenceInput, center_lat: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-600 uppercase mb-1">Center Lng</label>
                <input
                  type="number"
                  step="any"
                  value={geofenceInput.center_lng}
                  onChange={e => setGeofenceInput({ ...geofenceInput, center_lng: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 text-sm"
                />
              </div>
            </div>

            <button
              type="button"
              onClick={setGeofenceToCurrentPatientGPS}
              className="w-full py-2.5 px-3 rounded-xl bg-teal-50 text-[#0E7C74] hover:bg-teal-100 font-bold text-xs transition"
            >
              📍 Set Safe Center to Patient's Last Known GPS
            </button>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsGeofenceModalOpen(false)}
                className="flex-1 py-2.5 rounded-xl border border-gray-300 font-bold text-sm text-gray-600"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveGeofence}
                className="flex-1 py-2.5 rounded-xl bg-[#0E7C74] text-white font-bold text-sm"
              >
                Apply Perimeter
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: ADD NEW PATIENT OR JOIN EXISTING FAMILY BY CARE CODE */}
      {isPatientModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-md rounded-3xl p-6 shadow-2xl border border-gray-200 space-y-4">
            <h3 className="font-serif text-xl font-bold">Manage Family & Patients</h3>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => { setPatientModalMode('create'); setPatientModalError(''); }}
                className={`py-2 px-3 rounded-xl text-xs font-bold border transition ${
                  patientModalMode === 'create'
                    ? 'bg-[#0E7C74] text-white border-[#0E7C74]'
                    : 'bg-gray-50 text-gray-700 border-gray-200'
                }`}
              >
                + New Patient
              </button>
              <button
                type="button"
                onClick={() => { setPatientModalMode('join'); setPatientModalError(''); }}
                className={`py-2 px-3 rounded-xl text-xs font-bold border transition ${
                  patientModalMode === 'join'
                    ? 'bg-[#0E7C74] text-white border-[#0E7C74]'
                    : 'bg-gray-50 text-gray-700 border-gray-200'
                }`}
              >
                Join Family Code
              </button>
            </div>

            {patientModalError && (
              <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold">
                {patientModalError}
              </div>
            )}

            <form onSubmit={handlePatientLinkSubmit} className="space-y-3">
              {patientModalMode === 'create' ? (
                <>
                  <div>
                    <label className="block text-xs font-bold text-gray-600 uppercase mb-1">Patient Full Name</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Sunita Kulkarni"
                      value={newPatientForm.name}
                      onChange={e => setNewPatientForm({ ...newPatientForm, name: e.target.value })}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 text-sm"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-gray-600 uppercase mb-1">Age</label>
                      <input
                        type="number"
                        required
                        min="1"
                        max="120"
                        value={newPatientForm.age}
                        onChange={e => setNewPatientForm({ ...newPatientForm, age: e.target.value })}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-gray-600 uppercase mb-1">Custom Code (Optional)</label>
                      <input
                        type="text"
                        placeholder="Auto e.g. FAM-4821"
                        value={newPatientForm.familyCode}
                        onChange={e => setNewPatientForm({ ...newPatientForm, familyCode: e.target.value.toUpperCase() })}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 text-sm uppercase"
                      />
                    </div>
                  </div>
                </>
              ) : (
                <div>
                  <label className="block text-xs font-bold text-gray-600 uppercase mb-1">
                    Enter Existing Family Care Code
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. FAM-101"
                    value={newPatientForm.familyCode}
                    onChange={e => setNewPatientForm({ ...newPatientForm, familyCode: e.target.value.toUpperCase() })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 text-sm uppercase font-bold tracking-wider"
                  />
                  <p className="text-[11px] text-gray-500 mt-1">
                    Multiple family caregivers can enter the same code to share monitoring for one patient.
                  </p>
                </div>
              )}

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsPatientModalOpen(false)}
                  className="flex-1 py-2.5 rounded-xl border border-gray-300 font-bold text-sm text-gray-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 rounded-xl bg-[#0E7C74] text-white font-bold text-sm"
                >
                  {patientModalMode === 'create' ? 'Create Patient' : 'Link Patient'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}
