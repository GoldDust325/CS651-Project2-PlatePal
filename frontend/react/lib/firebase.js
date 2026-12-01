import { initializeApp } from 'firebase/app';
import { getAuth, connectAuthEmulator } from 'firebase/auth';
import {
  getAnalytics,
  isSupported,
  logEvent,
  getGoogleAnalyticsClientId
} from 'firebase/analytics';


// Public Firebase web configuration; this is not an Admin/service-account key.
// Other projects can supply VITE_FIREBASE_CONFIG as a complete JSON object.
const teamConfig = {
  apiKey: 'AIzaSyA44auTNufQv7qcOQMdSp0E3XHX0z-RyTE',
  authDomain: 'cs651-platepal-project2.firebaseapp.com',
  projectId: 'cs651-platepal-project2',
  appId: '1:1093919822699:web:627e6cf9301791d079722e',
  measurementId: 'G-S0Q2KRZX8T',

};

const config = import.meta.env.VITE_FIREBASE_CONFIG?.trim();
const firebaseApp = initializeApp(
  config ? JSON.parse(config) : teamConfig
);

export const auth = getAuth(firebaseApp);

// Initialize Google Analytics when supported by the browser.
const analyticsReady = typeof window !== 'undefined'
  ? isSupported()
      .then(supported => supported ? getAnalytics(firebaseApp) : null)
      .catch(() => null)
  : Promise.resolve(null);

// Reusable function for tracking PlatePal events.
export async function trackAnalyticsEvent(eventName, params = {}) {
  const analytics = await analyticsReady;

  if (analytics) {
    logEvent(analytics, eventName, params);
  }
}


export async function getGA4RequestHeaders() {
  const analytics = await analyticsReady;
  if (!analytics) return {};

  try {
    const clientId = await Promise.race([
      getGoogleAnalyticsClientId(analytics),
      new Promise(resolve => setTimeout(() => resolve(null), 1000))
    ]);

    if (!/^\d{1,20}\.\d{1,20}$/.test(clientId || '')) {
      return {};
    }

    const headers = {
      'X-GA-Client-ID': clientId
    };

    if (typeof window.gtag === 'function') {
      const sessionId = await Promise.race([
        new Promise(resolve => {
          window.gtag(
            'get',
            analytics.app.options.measurementId,
            'session_id',
            resolve
          );
        }),
        new Promise(resolve => setTimeout(() => resolve(null), 500))
      ]);

      if (/^\d{8,13}$/.test(String(sessionId ?? ''))) {
        headers['X-GA-Session-ID'] = String(sessionId);
      }
    }

    return headers;
  } catch {
    return {};
  }
}



// Emulator use is restricted to local development, never a production build.
if (import.meta.env.DEV && import.meta.env.VITE_FIREBASE_AUTH_EMULATOR_URL) {
  connectAuthEmulator(auth, import.meta.env.VITE_FIREBASE_AUTH_EMULATOR_URL);
}
