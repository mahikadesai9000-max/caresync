/**
 * CareSync Universal Alarm & Audio Alert Engine
 * Features:
 * 1. iOS Safari & Android mobile audio context unlocking
 * 2. Continuous emergency siren (Looping ON / OFF control)
 * 3. Notification chime
 */

let audioCtx = null;
let sirenOsc = null;
let sirenGain = null;
let sirenInterval = null;
let isAlarmRunning = false;
const listeners = new Set();

function getAudioContext() {
  if (!audioCtx && typeof window !== 'undefined') {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (AudioContextClass) {
      audioCtx = new AudioContextClass();
    }
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

// Global unlock on first user gesture (Crucial for iOS Safari & Android Chrome)
if (typeof window !== 'undefined') {
  const unlock = () => {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
  };
  window.addEventListener('click', unlock, { passive: true });
  window.addEventListener('touchstart', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });
}

function notifyListeners() {
  listeners.forEach(cb => {
    try { cb(isAlarmRunning); } catch (e) {}
  });
}

/**
 * Start Continuous Emergency Siren Alarm
 */
export function startAlarm() {
  if (isAlarmRunning) return;

  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    if (ctx.state === 'suspended') {
      ctx.resume();
    }

    sirenOsc = ctx.createOscillator();
    sirenGain = ctx.createGain();

    sirenOsc.type = 'sawtooth';
    sirenGain.gain.setValueAtTime(0.35, ctx.currentTime);

    // Initial frequency
    let high = true;
    sirenOsc.frequency.setValueAtTime(880, ctx.currentTime);

    sirenOsc.connect(sirenGain);
    sirenGain.connect(ctx.destination);
    sirenOsc.start();

    // Alternate between 880Hz and 587Hz every 350ms
    sirenInterval = setInterval(() => {
      if (!audioCtx || !sirenOsc) return;
      high = !high;
      const targetFreq = high ? 880 : 587;
      sirenOsc.frequency.setTargetAtTime(targetFreq, audioCtx.currentTime, 0.05);
    }, 350);

    isAlarmRunning = true;
    notifyListeners();
  } catch (err) {
    console.warn('[CareSync Audio] Siren error:', err);
  }
}

/**
 * Stop Emergency Siren Alarm Immediately
 */
export function stopAlarm() {
  if (!isAlarmRunning && !sirenInterval && !sirenOsc) return;

  try {
    if (sirenInterval) {
      clearInterval(sirenInterval);
      sirenInterval = null;
    }
    if (sirenOsc) {
      try { sirenOsc.stop(); } catch (e) {}
      try { sirenOsc.disconnect(); } catch (e) {}
      sirenOsc = null;
    }
    if (sirenGain) {
      try { sirenGain.disconnect(); } catch (e) {}
      sirenGain = null;
    }
  } catch (err) {
    console.warn('[CareSync Audio] Stop alarm error:', err);
  }

  isAlarmRunning = false;
  notifyListeners();
}

/**
 * Toggle Alarm ON / OFF
 */
export function toggleAlarm() {
  if (isAlarmRunning) {
    stopAlarm();
  } else {
    startAlarm();
  }
  return isAlarmRunning;
}

/**
 * Check if Alarm is Active
 */
export function isAlarmActive() {
  return isAlarmRunning;
}

/**
 * Subscribe to Alarm State Changes
 */
export function subscribeToAlarm(callback) {
  listeners.add(callback);
  callback(isAlarmRunning);
  return () => listeners.delete(callback);
}

/**
 * Single-shot Notification Chime
 */
export function playAlertChime(type = 'chime') {
  if (type === 'sos') {
    startAlarm();
    return;
  }

  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';

    const now = ctx.currentTime;
    osc.frequency.setValueAtTime(523.25, now);
    osc.frequency.setValueAtTime(659.25, now + 0.12);
    osc.frequency.setValueAtTime(783.99, now + 0.24);

    gain.gain.setValueAtTime(0.2, now);
    gain.gain.exponentialRampToValueAtTime(0.01, now + 0.6);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.6);
  } catch (e) {
    console.warn('[CareSync Audio] Chime error:', e);
  }
}
