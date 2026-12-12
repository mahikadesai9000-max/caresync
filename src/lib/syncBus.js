/**
 * CareSync Universal Realtime Bus (Multi-Tenant / Patient-Scoped)
 * Connects ALL browser windows and Android/iOS APK instances via:
 * 1. SSE Server Stream (/api/events/stream?patientId=...)
 * 2. BroadcastChannel (same-origin tabs)
 * 3. LocalStorage events
 *
 * Every event is strictly scoped by `patientId` so Patient 1's family never sees
 * Patient 2's medicines, appointments, voice memos, or alerts.
 */

const channel = typeof window !== 'undefined' && 'BroadcastChannel' in window
  ? new BroadcastChannel('caresync_bus')
  : null;

/**
 * API base URL.
 * - Production / APK: ALWAYS the hosted HTTPS backend from VITE_API_BASE_URL (set at build time).
 *   There is no user-editable server URL and no fallback to localhost / a laptop IP.
 * - Development (`npm run dev`): empty string -> same origin, Vite proxies /api to the local server.
 */
const API_ENV = (import.meta.env?.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
const IS_PROD = Boolean(import.meta.env?.PROD);

function isPrivateOrLocal(url) {
  return /^(https?:\/\/)?(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|0\.0\.0\.0)/i.test(url);
}

export function getApiBaseUrl() {
  if (!IS_PROD) return API_ENV;
  if (!API_ENV || !/^https:\/\//i.test(API_ENV) || isPrivateOrLocal(API_ENV)) {
    throw new Error('CareSync server is not configured. (VITE_API_BASE_URL must be a public https URL.)');
  }
  return API_ENV;
}

export function isRunningInsideNativeApp() {
  if (typeof window === 'undefined') return false;
  return Boolean(window.Capacitor?.isNativePlatform?.());
}

// ---- auth token (issued by the backend on login; sent with every request) ----
const TOKEN_KEY = 'caresync_token';
export function setAuthToken(token) {
  try { if (token) localStorage.setItem(TOKEN_KEY, token); } catch (e) {}
}
export function clearAuthToken() {
  try { localStorage.removeItem(TOKEN_KEY); } catch (e) {}
}
export function getAuthToken() {
  try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; }
}

export async function apiFetch(path, options = {}) {
  const baseUrl = getApiBaseUrl(); // throws a clear error if production backend URL is missing
  const token = getAuthToken();
  const headers = { ...(options.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, { ...options, headers });
  // Session expired / token invalid -> go back to login (only when we actually had a session)
  if (res.status === 401 && token && !path.startsWith('/api/auth/')) {
    clearAuthToken();
    localStorage.removeItem('caresync_session');
    localStorage.removeItem('caresync_active_patient_id');
    if (!window.location.pathname.startsWith('/login')) window.location.href = '/login';
  }
  return res;
}

export const bus = {
  emit(type, payload, patientId) {
    const resolvedPatientId = patientId || payload?.patient_id;
    const message = {
      type,
      patientId: resolvedPatientId,
      payload,
      timestamp: Date.now()
    };

    if (channel) {
      try {
        channel.postMessage(message);
      } catch (e) {}
    }

    try {
      localStorage.setItem('caresync_last_event', JSON.stringify(message));
    } catch (e) {}

    try {
      apiFetch('/api/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(message)
      }).catch((e) => console.warn('[CareSync] event not delivered:', e.message));
    } catch (e) {}
  },

  subscribe(patientId, callback) {
    if (!patientId) return () => {};

    const dispatchIfMatching = (data) => {
      if (!data) return;
      // Only deliver events belonging to this specific patientId
      if (data.patientId && data.patientId !== patientId) return;
      callback(data);
    };

    const handleBroadcast = (event) => dispatchIfMatching(event.data);
    if (channel) {
      channel.addEventListener('message', handleBroadcast);
    }

    const handleStorage = (e) => {
      if (e.key === 'caresync_last_event' && e.newValue) {
        try {
          dispatchIfMatching(JSON.parse(e.newValue));
        } catch (err) {}
      }
    };
    window.addEventListener('storage', handleStorage);

    let sse = null;
    let closed = false;
    let retryTimer = null;
    let retryDelay = 1000;
    const connect = () => {
      if (closed) return;
      try {
        const baseUrl = getApiBaseUrl();
        const token = encodeURIComponent(getAuthToken());
        sse = new EventSource(`${baseUrl}/api/events/stream?patientId=${encodeURIComponent(patientId)}&token=${token}`);
        sse.onopen = () => { retryDelay = 1000; };
        sse.onmessage = (event) => {
          try { dispatchIfMatching(JSON.parse(event.data)); } catch (err) {}
        };
        sse.onerror = () => {
          // Browser auto-retries while CONNECTING; if it gave up (CLOSED) we reconnect ourselves.
          // On every (re)connect the server sends a fresh INIT snapshot = latest authorized state.
          if (sse && sse.readyState === 2 && !closed) {
            sse.close();
            clearTimeout(retryTimer);
            retryTimer = setTimeout(connect, retryDelay);
            retryDelay = Math.min(retryDelay * 2, 15000);
          }
        };
      } catch (e) {}
    };
    connect();
    // Phone woke up / network came back -> reconnect right away
    const reconnectNow = () => {
      if (closed) return;
      if (sse) sse.close();
      clearTimeout(retryTimer);
      retryDelay = 1000;
      connect();
    };
    const onVisible = () => { if (document.visibilityState === 'visible') reconnectNow(); };
    window.addEventListener('online', reconnectNow);
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      if (channel) channel.removeEventListener('message', handleBroadcast);
      window.removeEventListener('storage', handleStorage);
      closed = true;
      clearTimeout(retryTimer);
      window.removeEventListener('online', reconnectNow);
      document.removeEventListener('visibilitychange', onVisible);
      if (sse) sse.close();
    };
  },

  async fetchServerState(patientId) {
    if (!patientId) return null;
    try {
      const res = await apiFetch(`/api/state?patientId=${encodeURIComponent(patientId)}`);
      if (res.ok) {
        return await res.json();
      }
    } catch (e) {}
    return null;
  }
};

/**
 * Converts a Blob to a Base64 Data URL so it can be played across tabs and stored persistently
 */
export function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}
