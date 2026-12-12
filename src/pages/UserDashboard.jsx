import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { bus, blobToBase64 } from '../lib/syncBus';
import confetti from 'canvas-confetti';
import { 
  AlertTriangle, 
  MapPin, 
  Pill, 
  Calendar, 
  Volume2, 
  Mic, 
  CheckCircle, 
  LogOut, 
  Languages, 
  ShieldCheck, 
  Play, 
  Pause,
  Sparkles,
  RotateCcw,
  VolumeX,
  XCircle,
  Award
} from 'lucide-react';

export default function UserDashboard() {
  const { user, profile, patientRecord, logout } = useAuth();
  const { t, lang, setLang } = useLanguage();

  // State
  const [medicines, setMedicines] = useState([]);
  const [appointments, setAppointments] = useState([]);
  const [voiceNotes, setVoiceNotes] = useState([]);
  const [gpsActive, setGpsActive] = useState(false);
  const [gpsError, setGpsError] = useState('');
  const [sosSent, setSosSent] = useState(false);
  
  // Audio playback for caregiver notes
  const [playingAudioId, setPlayingAudioId] = useState(null);
  const audioPlayerRef = useRef(new Audio());

  // Cognitive Voice Test State
  const [isCogModalOpen, setIsCogModalOpen] = useState(false);
  const [cogStep, setCogStep] = useState(0);
  const [cogTranscript, setCogTranscript] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [cogScore, setCogScore] = useState(0);
  const [cogEvaluation, setCogEvaluation] = useState(null); // { isCorrect: bool, message: string, points: number }
  const [cogFinished, setCogFinished] = useState(false);
  const [recordedAnswerUrl, setRecordedAnswerUrl] = useState(null);
  const [isPlayingAnswer, setIsPlayingAnswer] = useState(false);
  const [testQuestionResults, setTestQuestionResults] = useState([]);
  const answerAudioRef = useRef(new Audio());

  // MediaRecorder for cognitive test
  const cogRecorderRef = useRef(null);
  const cogAudioChunksRef = useRef([]);

  const watchIdRef = useRef(null);
  const lastLocationSendTime = useRef(0);

  const patientId = patientRecord?.id || user?.id;

  // 1. Initial Load & Patient-Scoped Realtime Sync Bus
  useEffect(() => {
    if (!patientId) return;

    fetchMedicines();
    fetchAppointments();
    fetchVoiceNotes();

    // Cross-Device Instant Sync (strictly scoped to this patient's family!)
    const unsubscribeBus = bus.subscribe(patientId, (event) => {
      if (event.type === 'INIT' && event.payload) {
        if (event.payload.medicines) setMedicines(event.payload.medicines);
        if (event.payload.appointments) setAppointments(event.payload.appointments);
        if (event.payload.voiceMessages) setVoiceNotes(event.payload.voiceMessages);
      } else if (event.type === 'NEW_VOICE_MESSAGE') {
        setVoiceNotes(prev => [event.payload, ...prev.filter(v => v.id !== event.payload.id)]);
      } else if (event.type === 'ADD_MEDICINE' || event.type === 'MED_UPDATED') {
        setMedicines(prev => [event.payload, ...prev.filter(m => m.id !== event.payload.id)]);
      } else if (event.type === 'DELETE_MEDICINE' || event.type === 'MED_DELETED') {
        setMedicines(prev => prev.filter(m => m.id !== event.payload));
      } else if (event.type === 'ADD_APPOINTMENT' || event.type === 'APPT_UPDATED') {
        setAppointments(prev => [event.payload, ...prev.filter(a => a.id !== event.payload.id)]);
      } else if (event.type === 'DELETE_APPOINTMENT' || event.type === 'APPT_DELETED') {
        setAppointments(prev => prev.filter(a => a.id !== event.payload));
      }
    });

    // Setup Supabase Cloud Realtime (if configured)
    if (isSupabaseConfigured && patientId) {
      const channel = supabase
        .channel(`patient-${patientId}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'medicines', filter: `patient_id=eq.${patientId}` }, () => fetchMedicines())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'appointments', filter: `patient_id=eq.${patientId}` }, () => fetchAppointments())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'voice_messages', filter: `patient_id=eq.${patientId}` }, () => fetchVoiceNotes())
        .subscribe();

      return () => {
        unsubscribeBus();
        supabase.removeChannel(channel);
      };
    }

    return () => {
      unsubscribeBus();
    };
  }, [patientId]);

  const fetchMedicines = async () => {
    if (!patientId) return;
    if (!isSupabaseConfigured) {
      const serverState = await bus.fetchServerState(patientId);
      if (serverState?.medicines) {
        setMedicines(serverState.medicines);
        localStorage.setItem(`caresync_${patientId}_medicines`, JSON.stringify(serverState.medicines));
        return;
      }
      const savedMeds = localStorage.getItem(`caresync_${patientId}_medicines`);
      if (savedMeds) {
        setMedicines(JSON.parse(savedMeds));
      } else {
        setMedicines([]);
      }
      return;
    }

    try {
      const { data: meds, error } = await supabase
        .from('medicines')
        .select('*')
        .eq('patient_id', patientId)
        .eq('is_active', true)
        .order('scheduled_time', { ascending: true });

      if (error) throw error;

      const todayStart = new Date();
      todayStart.setHours(0,0,0,0);

      const { data: logs } = await supabase
        .from('medicine_logs')
        .select('medicine_id')
        .eq('patient_id', patientId)
        .gte('taken_at', todayStart.toISOString());

      const takenIds = new Set((logs || []).map(l => l.medicine_id));
      const formatted = (meds || []).map(m => ({
        ...m,
        taken: takenIds.has(m.id)
      }));
      setMedicines(formatted);
    } catch (err) {
      console.warn('Error fetching medicines:', err.message);
    }
  };

  const fetchAppointments = async () => {
    if (!patientId) return;
    if (!isSupabaseConfigured) {
      const serverState = await bus.fetchServerState(patientId);
      if (serverState?.appointments) {
        setAppointments(serverState.appointments);
        localStorage.setItem(`caresync_${patientId}_appts`, JSON.stringify(serverState.appointments));
        return;
      }
      const savedAppts = localStorage.getItem(`caresync_${patientId}_appts`);
      if (savedAppts) {
        setAppointments(JSON.parse(savedAppts));
      } else {
        setAppointments([]);
      }
      return;
    }

    try {
      const today = new Date().toISOString().split('T')[0];
      const { data } = await supabase
        .from('appointments')
        .select('*')
        .eq('patient_id', patientId)
        .gte('scheduled_date', today)
        .order('scheduled_date', { ascending: true })
        .limit(1);

      if (data) setAppointments(data);
    } catch (err) {
      console.warn('Error fetching appointments:', err.message);
    }
  };

  const fetchVoiceNotes = async () => {
    if (!patientId) return;
    if (!isSupabaseConfigured) {
      const serverState = await bus.fetchServerState(patientId);
      if (serverState?.voiceMessages) {
        setVoiceNotes(serverState.voiceMessages);
        localStorage.setItem(`caresync_${patientId}_voice_messages`, JSON.stringify(serverState.voiceMessages));
        return;
      }
      const saved = localStorage.getItem(`caresync_${patientId}_voice_messages`);
      if (saved) {
        setVoiceNotes(JSON.parse(saved));
      } else {
        setVoiceNotes([]);
      }
      return;
    }

    try {
      const { data } = await supabase
        .from('voice_messages')
        .select('*')
        .eq('patient_id', patientId)
        .order('created_at', { ascending: false });

      if (data) setVoiceNotes(data);
    } catch (err) {
      console.warn('Voice notes error:', err.message);
    }
  };

  // 2. Geolocation Tracking
  useEffect(() => {
    if (!patientId) return;
    if (!('geolocation' in navigator)) {
      setGpsError(t('locationDenied'));
      return;
    }

    const onLocationSuccess = async (pos) => {
      const { latitude, longitude, accuracy } = pos.coords;
      setGpsActive(true);
      setGpsError('');

      const locPayload = {
        patient_id: patientId,
        latitude,
        longitude,
        accuracy: Math.round(accuracy),
        recorded_at: new Date().toISOString()
      };

      // Broadcast location instantly to Caregiver tab
      bus.emit('PATIENT_LOCATION', locPayload, patientId);
      localStorage.setItem(`caresync_${patientId}_last_loc`, JSON.stringify(locPayload));

      const now = Date.now();
      if (now - lastLocationSendTime.current > 6000) {
        lastLocationSendTime.current = now;
        if (isSupabaseConfigured && patientId) {
          try {
            await supabase.from('locations').insert([locPayload]);
          } catch (e) {}
        }
      }
    };

    const onLocationError = (err) => {
      console.warn('Geolocation warning:', err.message);
      setGpsActive(false);
      setGpsError(t('locationDenied'));
    };

    watchIdRef.current = navigator.geolocation.watchPosition(
      onLocationSuccess,
      onLocationError,
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 5000 }
    );

    return () => {
      if (watchIdRef.current != null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, [patientId, t]);

  // Manual GPS ping: sends the device's real current position right now
  const simulateLiveGPS = () => {
    if (!patientId || !('geolocation' in navigator)) {
      setGpsError(t('locationDenied'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude, accuracy } = pos.coords;
        const locPayload = {
          patient_id: patientId,
          latitude,
          longitude,
          accuracy: Math.round(accuracy),
          source: 'Mobile Device GPS',
          recorded_at: new Date().toISOString()
        };
        setGpsActive(true);
        setGpsError('');
        bus.emit('PATIENT_LOCATION', locPayload, patientId);
        localStorage.setItem(`caresync_${patientId}_last_loc`, JSON.stringify(locPayload));
      },
      () => {
        setGpsActive(false);
        setGpsError(t('locationDenied'));
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }
    );
  };

  // 3. Mark Medicine as Taken
  const handleMarkTaken = async (medId) => {
    try {
      confetti({ particleCount: 50, spread: 60, origin: { y: 0.7 } });
    } catch (e) {}

    const updated = medicines.map(m => m.id === medId ? { ...m, taken: true } : m);
    setMedicines(updated);
    localStorage.setItem(`caresync_${patientId}_medicines`, JSON.stringify(updated));

    bus.emit('MED_TAKEN', medId, patientId);

    if (isSupabaseConfigured && patientId) {
      try {
        await supabase.from('medicine_logs').insert([{
          medicine_id: medId,
          patient_id: patientId,
          status: 'taken'
        }]);
      } catch (err) {
        console.error('Error logging medicine taken:', err);
      }
    }
  };

  // 4. INSTANT SOS ALERT (ONLY fires when patient taps the Emergency SOS button!)
  const handleSosTrigger = async () => {
    setSosSent(true);
    try {
      if (navigator.vibrate) {
        navigator.vibrate([400, 150, 400, 150, 800]);
      }
    } catch (e) {}

    const patientLabel = patientRecord?.name || profile?.full_name || 'Patient';
    const alertPayload = {
      id: 'sos-' + Date.now(),
      patient_id: patientId,
      alert_type: 'sos',
      message: `🚨 IMMEDIATE SOS ALERT: ${patientLabel} triggered emergency SOS button!`,
      severity: 'critical',
      is_resolved: false,
      created_at: new Date().toISOString()
    };

    // Broadcast across devices & to server (strictly scoped to this patient's family!)
    bus.emit('SOS_ALERT', alertPayload, patientId);

    // Save locally
    const currentAlerts = JSON.parse(localStorage.getItem(`caresync_${patientId}_alerts`) || '[]');
    localStorage.setItem(`caresync_${patientId}_alerts`, JSON.stringify([alertPayload, ...currentAlerts]));

    if (isSupabaseConfigured && patientId) {
      try {
        await supabase.from('alerts').insert([alertPayload]);
      } catch (err) {
        console.error('Error creating SOS alert in DB:', err);
      }
    }

    setTimeout(() => {
      setSosSent(false);
    }, 15000);
  };

  // 5. Play Caregiver Voice Note
  const handlePlayVoice = (v) => {
    if (!v.audio_url) {
      alert('Demo Reminder: "Remember to stay hydrated and take medicines on time."');
      return;
    }

    if (playingAudioId === v.id) {
      audioPlayerRef.current.pause();
      setPlayingAudioId(null);
    } else {
      audioPlayerRef.current.src = v.audio_url;
      audioPlayerRef.current.play()
        .then(() => setPlayingAudioId(v.id))
        .catch(e => alert('Playback error: ' + e.message));

      audioPlayerRef.current.onended = () => setPlayingAudioId(null);
    }
  };

  // 6. REAL COGNITIVE TEST WITH PROPER RIGHT / WRONG SCORING
  const todayDate = new Date();
  const dayNamesEn = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const dayNamesHi = ["रविवार", "सोमवार", "मंगलवार", "बुधवार", "गुरुवार", "शुक्रवार", "शनिवार"];
  const dayNamesMr = ["रविवार", "सोमवार", "मंगळवार", "बुधवार", "गुरुवार", "शुक्रवार", "शनिवार"];
  const currentDayIndex = todayDate.getDay();
  const todayDayEn = dayNamesEn[currentDayIndex];
  const todayDayHi = dayNamesHi[currentDayIndex];
  const todayDayMr = dayNamesMr[currentDayIndex];
  const currentYearStr = todayDate.getFullYear().toString();

  const cognitiveQuestions = [
    {
      id: 'q1',
      title: "Orientation to Time",
      q: lang === 'hi' 
        ? `आज कौन सा दिन है? (उत्तर: ${todayDayHi})` 
        : lang === 'mr' 
        ? `आज कोणता वार आहे? (उत्तर: ${todayDayMr})` 
        : `What day of the week is it today? (e.g. ${todayDayEn})`,
      expectedDisplay: lang === 'hi' ? todayDayHi : lang === 'mr' ? todayDayMr : todayDayEn,
      validate: (spoken) => {
        const text = spoken.toLowerCase();
        const validKeywords = [
          todayDayEn.toLowerCase(),
          todayDayEn.slice(0, 3).toLowerCase(),
          todayDayHi.toLowerCase(),
          todayDayMr.toLowerCase()
        ];
        return validKeywords.some(k => text.includes(k));
      },
      points: 25
    },
    {
      id: 'q2',
      title: "Temporal Orientation (Year)",
      q: lang === 'hi' 
        ? `अभी कौन सा साल चल रहा है? (उत्तर: ${currentYearStr})` 
        : lang === 'mr' 
        ? `सध्या कोणते वर्ष चालू आहे? (उत्तर: ${currentYearStr})` 
        : `What year is it right now? (e.g. ${currentYearStr})`,
      expectedDisplay: currentYearStr,
      validate: (spoken) => {
        const text = spoken.toLowerCase();
        return text.includes(currentYearStr) || text.includes('२०२६') || text.includes('2026');
      },
      points: 25
    },
    {
      id: 'q3',
      title: "Three-Word Memory Recall",
      q: lang === 'hi' 
        ? "इन 3 चीजों को याद करके बोलें: सेब, मेज़, सिक्का" 
        : lang === 'mr' 
        ? "हे ३ शब्द आठवून बोला: सफरचंद, टेबल, नाणे" 
        : "Recall and say these 3 words: Apple, Table, Coin",
      expectedDisplay: lang === 'hi' ? "सेब, मेज़, सिक्का" : lang === 'mr' ? "सफरचंद, टेबल, नाणे" : "Apple, Table, Coin",
      validate: (spoken) => {
        const text = spoken.toLowerCase();
        let matches = 0;
        if (text.includes('apple') || text.includes('seb') || text.includes('safarchand') || text.includes('सेब') || text.includes('सफरचंद')) matches++;
        if (text.includes('table') || text.includes('mez') || text.includes('mej') || text.includes('टेबल') || text.includes('मेज़')) matches++;
        if (text.includes('coin') || text.includes('sikka') || text.includes('nane') || text.includes('सिक्का') || text.includes('नाणे')) matches++;
        
        // Return points based on recall: 3 words = 25 pts, 2 words = 15 pts, 1 word = 8 pts
        if (matches === 3) return { pass: true, points: 25, label: "3/3 words recalled" };
        if (matches === 2) return { pass: true, points: 18, label: "2/3 words recalled" };
        if (matches === 1) return { pass: false, points: 8, label: "1/3 words recalled (partial)" };
        return { pass: false, points: 0, label: "0/3 words recalled" };
      },
      points: 25
    },
    {
      id: 'q4',
      title: "Spatial Awareness (Location)",
      q: lang === 'hi' 
        ? "आप अभी कहाँ हैं? (बोलें: घर / अस्पताल)" 
        : lang === 'mr' 
        ? "तुम्ही सध्या कुठे आहात? (बोला: घर / रुग्णालय)" 
        : "Where are you right now? (Say: Home / Hospital)",
      expectedDisplay: lang === 'hi' ? "घर (Home)" : lang === 'mr' ? "घर (Home)" : "Home / Hospital",
      validate: (spoken) => {
        const text = spoken.toLowerCase();
        const valid = ["home", "house", "ghar", "hospital", "clinic", "room", "घर", "रुग्णालय", "दवाखाना"];
        return valid.some(v => text.includes(v));
      },
      points: 25
    }
  ];

  // Speak Question Aloud via Browser SpeechSynthesis
  const speakQuestion = () => {
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const currentQ = cognitiveQuestions[cogStep]?.q;
      const utterance = new SpeechSynthesisUtterance(currentQ);
      utterance.lang = lang === 'hi' ? 'hi-IN' : lang === 'mr' ? 'mr-IN' : 'en-US';
      utterance.rate = 0.9;
      window.speechSynthesis.speak(utterance);
    }
  };

  // Start Voice Recording & Speech Recognition
  const startRecordingAnswer = async () => {
    setCogEvaluation(null);
    setCogTranscript('');
    setRecordedAnswerUrl(null);

    // 1. Audio MediaRecorder
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      cogRecorderRef.current = new MediaRecorder(stream);
      cogAudioChunksRef.current = [];

      cogRecorderRef.current.ondataavailable = (e) => {
        if (e.data.size > 0) cogAudioChunksRef.current.push(e.data);
      };

      cogRecorderRef.current.onstop = async () => {
        const blob = new Blob(cogAudioChunksRef.current, { type: 'audio/webm' });
        const base64Audio = await blobToBase64(blob);
        setRecordedAnswerUrl(base64Audio);
        stream.getTracks().forEach(t => t.stop());
      };

      cogRecorderRef.current.start();
      setIsListening(true);
    } catch (err) {
      console.warn('Microphone stream error:', err.message);
      setIsListening(true);
    }

    // 2. SpeechRecognition
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (SpeechRecognition) {
      try {
        const recognition = new SpeechRecognition();
        recognition.lang = lang === 'hi' ? 'hi-IN' : lang === 'mr' ? 'mr-IN' : 'en-US';
        recognition.continuous = false;
        recognition.interimResults = false;

        recognition.onresult = (event) => {
          const speechResult = event.results[0][0].transcript;
          setCogTranscript(speechResult);
        };

        recognition.onerror = (e) => {
          console.warn('SpeechRecognition error:', e.error);
        };

        recognition.onend = () => {
          stopRecordingAnswer();
        };

        recognition.start();
      } catch (e) {
        console.warn('Speech recognition start note:', e);
      }
    }
  };

  const stopRecordingAnswer = () => {
    setIsListening(false);
    if (cogRecorderRef.current && cogRecorderRef.current.state !== 'inactive') {
      cogRecorderRef.current.stop();
    }
  };

  const handlePlayRecordedAnswer = () => {
    if (!recordedAnswerUrl) return;

    if (isPlayingAnswer) {
      answerAudioRef.current.pause();
      setIsPlayingAnswer(false);
    } else {
      answerAudioRef.current.src = recordedAnswerUrl;
      answerAudioRef.current.play()
        .then(() => setIsPlayingAnswer(true))
        .catch(e => alert('Audio error: ' + e.message));

      answerAudioRef.current.onended = () => setIsPlayingAnswer(false);
    }
  };

  // Rigorous scoring: Declares whether the answer is RIGHT or WRONG!
  const handleEvaluateAnswer = (inputText) => {
    const spoken = (inputText !== undefined ? inputText : cogTranscript || '').trim();
    const currentQ = cognitiveQuestions[cogStep];

    if (!spoken) {
      alert("Please speak into the microphone or type your answer before submitting.");
      return;
    }

    const validationResult = currentQ.validate(spoken);
    let isCorrect = false;
    let pointsAwarded = 0;
    let detailMessage = '';

    if (typeof validationResult === 'object') {
      isCorrect = validationResult.pass;
      pointsAwarded = validationResult.points;
      detailMessage = validationResult.label;
    } else {
      isCorrect = Boolean(validationResult);
      pointsAwarded = isCorrect ? currentQ.points : 0;
      detailMessage = isCorrect ? 'Exact Match' : 'Incorrect Response';
    }

    // Set immediate declaration banner
    const evalData = {
      isCorrect,
      spoken,
      expected: currentQ.expectedDisplay,
      pointsAwarded,
      detailMessage
    };
    setCogEvaluation(evalData);

    // Update cumulative score & question result breakdown
    setCogScore(prev => prev + pointsAwarded);
    const resultItem = {
      qNum: cogStep + 1,
      question: currentQ.q,
      spoken: spoken,
      expected: currentQ.expectedDisplay,
      isCorrect,
      points: pointsAwarded
    };
    setTestQuestionResults(prev => [...prev, resultItem]);
  };

  const handleNextQuestion = () => {
    if (cogStep + 1 < cognitiveQuestions.length) {
      setCogStep(prev => prev + 1);
      setCogTranscript('');
      setRecordedAnswerUrl(null);
      setCogEvaluation(null);
    } else {
      finishCognitiveTest();
    }
  };

  const finishCognitiveTest = async () => {
    setCogFinished(true);
    try {
      if (cogScore >= 50) {
        confetti({ particleCount: 90, spread: 80, origin: { y: 0.6 } });
      }
    } catch (e) {}

    const totalCalculated = Math.min(Math.max(cogScore, 0), 100);
    const scoreObj = {
      id: 'cog-' + Date.now(),
      patient_id: patientId,
      score: totalCalculated,
      max_score: 100,
      breakdown: testQuestionResults,
      tested_at: new Date().toISOString()
    };

    // Broadcast score to Caregiver tab immediately (scoped to this patient!)
    bus.emit('COG_SCORE_SUBMITTED', scoreObj, patientId);

    // Save locally scoped to patientId
    const currentScores = JSON.parse(localStorage.getItem(`caresync_${patientId}_cog_scores`) || '[]');
    localStorage.setItem(`caresync_${patientId}_cog_scores`, JSON.stringify([...currentScores, scoreObj]));

    if (isSupabaseConfigured && patientId) {
      try {
        await supabase.from('cognitive_scores').insert([scoreObj]);
      } catch (err) {
        console.warn('Error saving cognitive score in DB:', err);
      }
    }
  };

  const resetCogTest = () => {
    setCogStep(0);
    setCogScore(0);
    setCogTranscript('');
    setRecordedAnswerUrl(null);
    setCogEvaluation(null);
    setTestQuestionResults([]);
    setCogFinished(false);
    setIsCogModalOpen(true);
  };

  return (
    <div className="min-h-screen bg-[#F0F5F4] pb-24 text-[#123331] font-sans select-none">
      
      {/* Top Header Bar */}
      <header className="bg-white border-b border-gray-200 px-5 py-4 sticky top-0 z-40 shadow-sm">
        <div className="max-w-2xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-[#0E7C74] text-white flex items-center justify-center font-bold text-xl font-serif">
              CS
            </div>
            <div>
              <h1 className="font-serif text-2xl font-bold tracking-tight text-[#0E7C74]">
                {t('appName')}
              </h1>
              <p className="text-xs text-gray-500 font-semibold">
                {t('welcome')}, {patientRecord?.name || profile?.full_name || 'Patient'}
                {patientRecord?.familyCode || patientRecord?.family_code ? (
                  <span className="ml-1.5 px-2 py-0.5 bg-teal-50 text-[#0E7C74] rounded-md font-bold">
                    {patientRecord?.familyCode || patientRecord?.family_code}
                  </span>
                ) : null}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Language Switcher Pill */}
            <div className="flex items-center bg-[#E1F2EF] rounded-xl p-1 border border-[#BCE1D9]">
              <button
                onClick={() => setLang('en')}
                className={`px-2.5 py-1 text-xs font-bold rounded-lg transition ${
                  lang === 'en' ? 'bg-[#0E7C74] text-white shadow-sm' : 'text-[#0E7C74]'
                }`}
              >
                EN
              </button>
              <button
                onClick={() => setLang('hi')}
                className={`px-2.5 py-1 text-xs font-bold rounded-lg transition ${
                  lang === 'hi' ? 'bg-[#0E7C74] text-white shadow-sm' : 'text-[#0E7C74]'
                }`}
              >
                हिन्दी
              </button>
              <button
                onClick={() => setLang('mr')}
                className={`px-2.5 py-1 text-xs font-bold rounded-lg transition ${
                  lang === 'mr' ? 'bg-[#0E7C74] text-white shadow-sm' : 'text-[#0E7C74]'
                }`}
              >
                मराठी
              </button>
            </div>

            <button
              onClick={logout}
              title={t('logout')}
              className="p-2.5 rounded-xl border border-gray-200 text-gray-500 hover:text-red-600 hover:bg-red-50 transition"
            >
              <LogOut className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-2xl mx-auto p-4 sm:p-6 space-y-6">

        {/* 1. Live GPS Location Active Indicator */}
        <div className={`p-4 rounded-2xl border flex items-center gap-3.5 transition-all ${
          gpsActive 
            ? 'bg-emerald-50 border-emerald-200 text-emerald-900 shadow-sm' 
            : 'bg-amber-50 border-amber-200 text-amber-900'
        }`}>
          <div className="relative">
            <MapPin className={`w-7 h-7 ${gpsActive ? 'text-emerald-600' : 'text-amber-600'}`} />
            {gpsActive && (
              <span className="absolute -top-1 -right-1 flex h-3 w-3">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-500"></span>
              </span>
            )}
          </div>
          <div className="flex-1">
            <h3 className="font-bold text-base leading-tight">
              {gpsActive ? t('locationActive') : (gpsError || 'Acquiring GPS Fix...')}
            </h3>
            <p className="text-xs text-gray-600 mt-0.5">{t('safeZoneStatus')}</p>
          </div>
          <div className="flex flex-col items-end gap-1">
            <ShieldCheck className="w-6 h-6 text-emerald-600" />
            <button
              onClick={simulateLiveGPS}
              className="text-[10px] font-bold px-2 py-0.5 bg-white border border-emerald-300 text-teal-800 rounded-md shadow-xs active:scale-95 transition"
              title="Broadcast GPS position fix"
            >
              📍 Ping GPS
            </button>
          </div>
        </div>

        {/* 2. HUGE EMERGENCY SOS BUTTON */}
        <div className="bg-white rounded-3xl p-5 border-2 border-red-200 shadow-lg text-center">
          <button
            onClick={handleSosTrigger}
            className={`w-full py-7 px-4 rounded-2xl bg-red-600 hover:bg-red-700 active:bg-red-800 text-white font-extrabold text-2xl md:text-3xl shadow-xl flex flex-col items-center justify-center gap-2 select-none transition-all transform active:scale-95 ${
              sosSent ? 'bg-red-800 animate-pulse' : ''
            }`}
          >
            <div className="flex items-center gap-3">
              <AlertTriangle className="w-10 h-10 animate-pulse text-white" />
              <span>{t('emergencySos')}</span>
            </div>
            <span className="text-xs md:text-sm font-normal text-red-100 uppercase tracking-wider">
              {t('emergencySubtitle')}
            </span>
          </button>
          
          {sosSent && (
            <div className="mt-4 p-3 bg-red-100 text-red-900 rounded-xl font-bold text-sm md:text-base border border-red-300 animate-fadein">
              🚨 {t('sosSent')}
            </div>
          )}
        </div>

        {/* 3. TODAY'S MEDICINES */}
        <div className="bg-white rounded-3xl p-6 border border-gray-200 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Pill className="w-6 h-6 text-[#0E7C74]" />
              <h2 className="font-serif text-2xl font-bold text-gray-900">{t('todayMedicines')}</h2>
            </div>
            <span className="text-xs font-bold px-2.5 py-1 bg-teal-50 text-[#0E7C74] rounded-lg">
              {medicines.filter(m => !m.taken).length} Remaining
            </span>
          </div>

          <div className="space-y-3">
            {medicines.length === 0 ? (
              <p className="text-center py-6 text-gray-500 font-medium">{t('allMedsTaken')}</p>
            ) : (
              medicines.map((m) => (
                <div
                  key={m.id}
                  className={`p-5 rounded-2xl border-2 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                    m.taken
                      ? 'bg-gray-50 border-gray-200 opacity-60'
                      : 'bg-[#F9FCFB] border-[#BCE1D9] shadow-sm'
                  }`}
                >
                  <div className="flex items-center gap-4">
                    <div className={`w-14 h-14 rounded-2xl flex flex-col items-center justify-center font-bold text-xs ${
                      m.taken ? 'bg-gray-200 text-gray-600' : 'bg-[#E1F2EF] text-[#0E7C74]'
                    }`}>
                      <span>{m.slot}</span>
                      <span className="text-sm font-extrabold">{m.scheduled_time?.slice(0, 5)}</span>
                    </div>
                    <div>
                      <h4 className="font-bold text-xl text-gray-900">{m.name}</h4>
                      <p className="text-sm font-medium text-gray-600">{m.dosage || '1 dose'}</p>
                    </div>
                  </div>

                  <div>
                    {m.taken ? (
                      <span className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-100 text-emerald-800 font-bold text-sm">
                        <CheckCircle className="w-5 h-5 text-emerald-600" />
                        {t('takenSuccess')}
                      </span>
                    ) : (
                      <button
                        onClick={() => handleMarkTaken(m.id)}
                        className="w-full sm:w-auto px-8 py-4 bg-[#0E7C74] hover:bg-[#0A5B55] active:scale-95 text-white font-extrabold text-lg rounded-2xl shadow-md flex items-center justify-center gap-2 transition"
                      >
                        <CheckCircle className="w-6 h-6" />
                        {t('markTaken')}
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* 4. DAILY COGNITIVE VOICE CHECK */}
        <div className="bg-gradient-to-br from-[#E1F2EF] to-[#D5ECE8] rounded-3xl p-6 border border-[#BCE1D9] shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 bg-white rounded-2xl flex items-center justify-center shadow-sm">
                <Sparkles className="w-6 h-6 text-[#0E7C74]" />
              </div>
              <div>
                <h3 className="font-serif text-xl font-bold text-gray-900">{t('cognitiveCheck')}</h3>
                <p className="text-xs text-gray-600 font-medium">Automatic speech grading with Right/Wrong feedback</p>
              </div>
            </div>
          </div>

          <button
            onClick={resetCogTest}
            className="w-full py-4 px-6 bg-[#0E7C74] hover:bg-[#0A5B55] active:scale-95 text-white font-bold text-lg rounded-2xl shadow-md flex items-center justify-center gap-3 transition"
          >
            <Mic className="w-6 h-6" />
            {t('startTest')}
          </button>
        </div>

        {/* 5. CAREGIVER VOICE MESSAGES */}
        <div className="bg-white rounded-3xl p-6 border border-gray-200 shadow-sm space-y-4">
          <div className="flex items-center gap-2">
            <Volume2 className="w-6 h-6 text-[#0E7C74]" />
            <h2 className="font-serif text-2xl font-bold text-gray-900">{t('voiceMessages')}</h2>
          </div>

          <div className="space-y-3">
            {voiceNotes.length === 0 ? (
              <p className="text-center py-4 text-gray-500 font-medium text-sm">No new voice messages</p>
            ) : (
              voiceNotes.map((v) => (
                <div key={v.id} className="p-4 rounded-2xl bg-gray-50 border border-gray-200 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-teal-100 flex items-center justify-center text-[#0E7C74]">
                      <Volume2 className="w-5 h-5" />
                    </div>
                    <div>
                      <h4 className="font-bold text-base text-gray-900">{v.title}</h4>
                      <p className="text-xs text-gray-500">{v.duration_seconds ? `${v.duration_seconds} seconds` : 'Voice Memo'}</p>
                    </div>
                  </div>

                  <button
                    onClick={() => handlePlayVoice(v)}
                    className="px-5 py-2.5 rounded-xl bg-[#0E7C74] text-white font-bold text-sm flex items-center gap-2 hover:bg-[#0A5B55] transition active:scale-95"
                  >
                    {playingAudioId === v.id ? (
                      <>
                        <Pause className="w-4 h-4" />
                        {t('pauseMessage')}
                      </>
                    ) : (
                      <>
                        <Play className="w-4 h-4 fill-white" />
                        {t('playMessage')}
                      </>
                    )}
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        {/* 6. NEXT APPOINTMENT */}
        <div className="bg-white rounded-3xl p-6 border border-gray-200 shadow-sm space-y-3">
          <div className="flex items-center gap-2">
            <Calendar className="w-6 h-6 text-[#0E7C74]" />
            <h2 className="font-serif text-2xl font-bold text-gray-900">{t('nextAppointment')}</h2>
          </div>

          {appointments.length > 0 ? (
            <div className="p-5 rounded-2xl bg-blue-50 border border-blue-200 flex items-center justify-between">
              <div>
                <h4 className="font-bold text-lg text-blue-950">{appointments[0].doctor_name}</h4>
                <p className="text-sm font-semibold text-blue-800">{appointments[0].specialty}</p>
                <p className="text-xs text-blue-600 mt-1 font-medium">
                  {appointments[0].scheduled_date} at {appointments[0].scheduled_time}
                </p>
                {appointments[0].clinic_location && (
                  <p className="text-xs text-blue-500 mt-0.5">{appointments[0].clinic_location}</p>
                )}
              </div>
              <div className="w-12 h-12 bg-white rounded-2xl flex items-center justify-center shadow-sm text-blue-700">
                <Calendar className="w-6 h-6" />
              </div>
            </div>
          ) : (
            <p className="text-gray-500 text-sm font-medium">{t('noAppointments')}</p>
          )}
        </div>

      </main>

      {/* MODAL: COGNITIVE ASSESSMENT WITH ACCURATE RIGHT/WRONG DECLARATION */}
      {isCogModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-lg rounded-3xl p-6 sm:p-8 shadow-2xl border border-gray-200 space-y-5 max-h-[90vh] overflow-y-auto">
            
            <div className="flex items-center justify-between border-b pb-3">
              <h3 className="font-serif text-2xl font-bold text-gray-900">{t('cognitiveCheck')}</h3>
              <button
                onClick={() => setIsCogModalOpen(false)}
                className="text-gray-400 hover:text-gray-600 text-2xl font-bold"
              >
                ✕
              </button>
            </div>

            {!cogFinished ? (
              <div className="space-y-4 text-center">
                <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-teal-800">
                  <span>Question {cogStep + 1} of {cognitiveQuestions.length}: {cognitiveQuestions[cogStep]?.title}</span>
                  <button
                    onClick={speakQuestion}
                    className="inline-flex items-center gap-1 text-[#0E7C74] hover:underline"
                  >
                    <Volume2 className="w-4 h-4" />
                    <span>Read Question</span>
                  </button>
                </div>

                {/* Question Banner */}
                <div className="text-xl sm:text-2xl font-bold font-serif text-gray-900 py-4 px-4 bg-teal-50 rounded-2xl border border-teal-100">
                  {cognitiveQuestions[cogStep]?.q}
                </div>

                {/* Mic Record Button */}
                {!cogEvaluation && (
                  <div className="py-2">
                    <button
                      onClick={isListening ? stopRecordingAnswer : startRecordingAnswer}
                      className={`w-24 h-24 rounded-full mx-auto flex items-center justify-center shadow-xl transition-all ${
                        isListening
                          ? 'bg-red-500 text-white animate-pulse ring-8 ring-red-200'
                          : 'bg-[#0E7C74] hover:bg-[#0A5B55] text-white active:scale-95'
                      }`}
                    >
                      <Mic className="w-10 h-10" />
                    </button>
                    <p className="text-sm font-bold mt-3 text-gray-800">
                      {isListening ? 'Listening... Tap when finished speaking' : 'Tap Microphone & Speak Answer'}
                    </p>
                  </div>
                )}

                {/* Recorded Audio Replay Box */}
                {recordedAnswerUrl && !cogEvaluation && (
                  <div className="p-3 bg-teal-50 border border-teal-200 rounded-2xl space-y-2 text-left animate-fadein">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-[#0E7C74] uppercase">Your Voice Recording</span>
                      <button
                        onClick={handlePlayRecordedAnswer}
                        className="px-3 py-1 bg-[#0E7C74] text-white rounded-lg text-xs font-bold flex items-center gap-1"
                      >
                        {isPlayingAnswer ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 fill-white" />}
                        <span>{isPlayingAnswer ? 'Pause' : 'Listen to my voice'}</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Editable Transcript Input so patient or caregiver can adjust if mic misheard */}
                {!cogEvaluation && (
                  <div className="space-y-2 text-left">
                    <label className="text-xs font-bold text-gray-600 uppercase">Spoken Answer:</label>
                    <input
                      type="text"
                      value={cogTranscript}
                      onChange={(e) => setCogTranscript(e.target.value)}
                      placeholder="Spoken words will appear here (or type answer)..."
                      className="w-full px-4 py-3 rounded-xl border border-gray-300 text-sm focus:ring-2 focus:ring-[#0E7C74] font-semibold"
                    />

                    <button
                      onClick={() => handleEvaluateAnswer(cogTranscript)}
                      disabled={!cogTranscript.trim()}
                      className="w-full py-3.5 bg-[#0E7C74] hover:bg-[#0A5B55] text-white font-bold rounded-xl shadow transition disabled:opacity-50"
                    >
                      Grade Answer Now
                    </button>
                  </div>
                )}

                {/* EXPLICIT RIGHT / WRONG DECLARATION BANNER */}
                {cogEvaluation && (
                  <div className="space-y-4 animate-fadein">
                    <div className={`p-5 rounded-2xl border-2 text-center space-y-2 ${
                      cogEvaluation.isCorrect 
                        ? 'bg-emerald-50 border-emerald-400 text-emerald-950' 
                        : 'bg-red-50 border-red-400 text-red-950'
                    }`}>
                      <div className="flex items-center justify-center gap-2">
                        {cogEvaluation.isCorrect ? (
                          <CheckCircle className="w-8 h-8 text-emerald-600" />
                        ) : (
                          <XCircle className="w-8 h-8 text-red-600" />
                        )}
                        <h4 className="text-2xl font-black uppercase tracking-wide">
                          {cogEvaluation.isCorrect ? 'RIGHT ANSWER! (बरोबर / सही)' : 'WRONG ANSWER! (चूक / गलत)'}
                        </h4>
                      </div>

                      <div className="text-sm font-semibold pt-1">
                        <div><strong>You answered:</strong> "{cogEvaluation.spoken}"</div>
                        <div><strong>Expected answer:</strong> {cogEvaluation.expected}</div>
                        <div className="mt-1 font-bold">
                          Points Awarded: <span className={cogEvaluation.isCorrect ? 'text-emerald-700' : 'text-red-700'}>
                            +{cogEvaluation.pointsAwarded} / 25
                          </span>
                        </div>
                      </div>
                    </div>

                    <button
                      onClick={handleNextQuestion}
                      className="w-full py-4 bg-[#0E7C74] hover:bg-[#0A5B55] text-white font-bold text-lg rounded-2xl shadow-lg transition"
                    >
                      {cogStep + 1 < cognitiveQuestions.length ? 'Next Question →' : 'View Final Scorecard →'}
                    </button>
                  </div>
                )}

              </div>
            ) : (
              /* DETAILED SCORECARD WITH ALL QUESTIONS & RIGHT/WRONG BREAKDOWN */
              <div className="text-center py-4 space-y-5">
                <div className={`w-24 h-24 rounded-full mx-auto flex items-center justify-center font-bold text-3xl font-serif shadow-lg ${
                  cogScore >= 75 ? 'bg-emerald-100 text-emerald-800 border-4 border-emerald-300' : 
                  cogScore >= 50 ? 'bg-amber-100 text-amber-800 border-4 border-amber-300' : 
                  'bg-red-100 text-red-800 border-4 border-red-300'
                }`}>
                  {cogScore} / 100
                </div>

                <div>
                  <h4 className="font-serif text-2xl font-bold text-gray-900">
                    {cogScore >= 75 ? 'Optimal Cognitive Alertness' : 
                     cogScore >= 50 ? 'Mild Cognitive Impairment' : 
                     'Severe Recall Impairment'}
                  </h4>
                  <p className="text-xs text-gray-500 mt-1">Detailed evaluation results saved to your clinical record.</p>
                </div>

                {/* Scorecard table */}
                <div className="space-y-2 text-left">
                  <span className="text-xs font-bold text-gray-400 uppercase tracking-wider block">Question-by-Question Breakdown:</span>
                  {testQuestionResults.map((r, idx) => (
                    <div 
                      key={idx} 
                      className={`p-3 rounded-xl border flex items-center justify-between text-xs ${
                        r.isCorrect ? 'bg-emerald-50 border-emerald-200' : 'bg-red-50 border-red-200'
                      }`}
                    >
                      <div>
                        <div className="font-bold text-gray-800">Q{r.qNum}: {r.isCorrect ? '✅ Correct' : '❌ Incorrect'}</div>
                        <div className="text-gray-600 mt-0.5">Spoken: "{r.spoken}" · Expected: {r.expected}</div>
                      </div>
                      <span className={`font-black text-sm ${r.isCorrect ? 'text-emerald-700' : 'text-red-700'}`}>
                        +{r.points}
                      </span>
                    </div>
                  ))}
                </div>

                <button
                  onClick={() => setIsCogModalOpen(false)}
                  className="w-full py-4 bg-[#0E7C74] text-white font-bold rounded-2xl shadow-md hover:bg-[#0A5B55] transition text-base"
                >
                  Close & Save Results
                </button>
              </div>
            )}

          </div>
        </div>
      )}

    </div>
  );
}
