import {
  signInWithEmailAndPassword, createUserWithEmailAndPassword, updateProfile, signOut,
  setPersistence, browserLocalPersistence, browserSessionPersistence,
} from 'firebase/auth';
import { auth, getGA4RequestHeaders } from './firebase';
import { createAuthenticatedFetch } from './authenticatedRequest';


const baseAuthenticatedFetch = createAuthenticatedFetch({
  getUser: () => auth.currentUser,
  waitForSession: () => auth.authStateReady(),
  endSession: () => signOut(auth),
});

// AN-01: Attach GA4 identifiers only to the two
// POST endpoints that generate backend Analytics events.
export async function authenticatedFetch(url, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const pathname = new URL(url, window.location.origin).pathname;

  const needsAnalytics =
    method === 'POST' &&
    (pathname === '/api/analyze' || pathname === '/api/meals');

  if (!needsAnalytics) {
    return baseAuthenticatedFetch(url, options);
  }

  const analyticsHeaders = await getGA4RequestHeaders();

  const headers = new Headers(options.headers);

  for (const [name, value] of Object.entries(analyticsHeaders)) {
    headers.set(name, value);
  }

  return baseAuthenticatedFetch(url, {
    ...options,
    headers
  });
}


export async function signInAccount({ email, password, remember }) {
  await setPersistence(auth, remember ? browserLocalPersistence : browserSessionPersistence);
  return signInWithEmailAndPassword(auth, email.trim(), password);
}

export async function registerAccount({ email, password, name }) {
  await setPersistence(auth, browserSessionPersistence);
  const credential = await createUserWithEmailAndPassword(auth, email.trim(), password);
  if (name.trim()) await updateProfile(credential.user, { displayName: name.trim() });
  return credential;
}

export function signOutAccount() {
  return signOut(auth);
}

export async function initializeUserProfile() {
  const origin = import.meta.env.VITE_API_BASE_URL?.trim().replace(/\/$/, '') || '';
  const response = await authenticatedFetch(`${origin}/api/profile`, {
    method: 'POST',
    signal: AbortSignal.timeout(10000),
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ displayName: auth.currentUser?.displayName || '' }),
  });
  if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('Your account is signed in, but your meal profile could not be set up. Please retry.');
  }
  return response.json();
}

// BE-06: Save the authenticated user's companion preference.
export async function updateCompanionPreference(style, options = {}) {
  const origin = import.meta.env.VITE_API_BASE_URL?.trim().replace(/\/$/, '') || '';

  const response = await authenticatedFetch(`${origin}/api/preferences`, {
    method: 'PATCH',
    signal: options.signal || AbortSignal.timeout(10000),
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      companionStyle: style.toLowerCase(),
    }),
  });

  if (!response.ok) {
    throw new Error('Your companion preference could not be saved. Please retry.');
  }

  return response.json();
}