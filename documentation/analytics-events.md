AN-01 — PlatePal GA4 Event Definitions and Verification
Issue: AN-01 #5
Implementation: Frontend PR #65, Backend PR #66
Measurement ID: G-S0Q2KRZX8T
Cloud Run region: us-west1
Verified: November 30, 2026 Pacific / December 1, 2026 UTC
Overview
PlatePal records frontend interactions through Firebase Analytics and backend outcomes through the Google Analytics 4 (GA4) Measurement Protocol. The two sources use distinct event names so one completed operation is not mistakenly counted as two saves or two analyses.

Frontend implementation: frontend/react/lib/firebase.js, frontend/react/SignIn.jsx, and frontend/react/App.jsx. The authenticated request wrapper in frontend/react/lib/auth.js attaches available GA4 browser identifiers to POST /api/analyze and POST /api/meals.

Backend implementation: server/services/ga4Analytics.js, server/routes/analyze.js, and server/routes/meals.js. The Express backend sends allowlisted events to the GA4 Measurement Protocol endpoint. It requires a valid X-GA-Client-ID and optionally accepts X-GA-Session-ID from the browser. The Measurement Protocol API secret is stored in Google Secret Manager as platepal-ga4-api-secret and exposed only to the backend via GA4_API_SECRET; GA4_MEASUREMENT_ID identifies the web stream.
Frontend event definitions
Event name	Trigger	Parameters
login	Successful email/password Firebase sign-in	method=password
sign_up	Successful Firebase account registration	method=password
companion_changed	Companion preference successfully saved and applied	companion_style
meal_analysis_started	User starts an AI meal analysis	photo_source, has_audio, companion_style
meal_analysis_completed	Frontend receives and accepts analysis results	photo_source, has_audio, companion_style
meal_analysis_failed	Current analysis request fails, excluding cancellation	photo_source, has_audio, companion_style
meal_saved	Meal-save API operation succeeds	photo_source, has_audio, companion_style


Standard automatic GA4 web events, such as page_view and session_start, are separate from custom PlatePal events.
Backend event definitions
Event name	Trigger	Parameters
server_meal_analysis_completed	Express analysis endpoint receives a successful ADK analysis result	photo_source, has_audio, companion_style, engagement_time_msec; optionally session_id
server_meal_analysis_failed	An exception occurs during analysis endpoint processing	engagement_time_msec; optionally session_id
server_meal_saved	Firestore meal-save operation completes successfully	engagement_time_msec; optionally session_id
server_meal_save_failed	An exception occurs while saving a meal	engagement_time_msec; optionally session_id


photo_source is local or google_photos; companion_style is casual, strict, or athlete. Frontend has_audio is boolean, while the successful backend analysis event uses 1 or 0. The backend sets engagement_time_msec=100. client_id is the GA4 browser identifier in the Measurement Protocol payload, not a custom event parameter. session_id is sent only when available.

Interpretation: Frontend events measure user actions and completed UI workflows. Backend events confirm server-side outcomes. Do not sum frontend and backend success events as separate user operations. Early validation failures that return before the route's exception handler are not included in server_meal_analysis_failed. A valid browser GA4 client ID and backend GA4 configuration are required for server transmission. GA4 transmission errors are non-fatal and have a 1.5-second timeout.
Testing and deployment evidence
- Frontend tests and Vite production build passed.
- Backend automated tests: 108 passed, 0 failed.
- Test backend revision health check returned HTTP 200; preview CORS preflight returned HTTP 204, allowing the GA4 headers.
- Preview end-to-end meal analysis and saving passed, and server_meal_analysis_completed and server_meal_saved appeared in GA4 Realtime.
- Production frontend revision platepal-frontend-00016-joc received 100% traffic.
- Production backend revision platepal-backend-00009-wuk received 100% traffic.
- Production meal analysis and saving succeeded; frontend and backend completion/save events were reported visible in GA4 Realtime.
Production frontend: https://platepal-frontend-cgbwb6jlea-uw.a.run.app/app.html
Production backend: https://platepal-backend-1093919822699.us-west1.run.app
Privacy and operational safeguards
Do not send Firebase UIDs, email addresses, passwords, authorization headers, OAuth tokens, photo/audio contents, meal descriptions, or other user-provided sensitive data to GA4. Keep the Measurement Protocol API secret in Secret Manager; do not commit it to Git, expose it in Vite variables, or show it in screenshots. The backend analytics function skips unconfigured or invalid events and does not interrupt the main API when Google Analytics is unavailable.

Verification limitation: A successful Measurement Protocol HTTP response by itself does not guarantee event processing. GA4 Realtime was used to confirm the tested success events; failure events were covered by implementation and unit testing rather than intentionally generated as production failures.