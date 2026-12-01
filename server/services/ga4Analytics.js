
/*
 * PlatePal Project 2
 * AN-01: Backend Google Analytics 4 tracking
 * Google Analytics Measurement Protocol
 */

const ALLOWED_EVENTS = new Set([
  "server_meal_analysis_completed",
  "server_meal_analysis_failed",
  "server_meal_saved",
  "server_meal_save_failed"
]);

async function trackBackendEvent(req, eventName, params = {}) {
  const measurementId = process.env.GA4_MEASUREMENT_ID;
  const apiSecret = process.env.GA4_API_SECRET;
  const clientId = req.get("X-GA-Client-ID");

  // Analytics is optional and must never break the API.
  if (!measurementId || !apiSecret || !clientId) return false;
  if (!ALLOWED_EVENTS.has(eventName)) return false;

  // Expect a GA4 browser client ID, not an email or Firebase UID.
  if (!/^\d{1,20}\.\d{1,20}$/.test(clientId)) return false;

  const eventParams = {
    engagement_time_msec: 100,
    ...params
  };

  const sessionId = req.get("X-GA-Session-ID");

  if (sessionId && /^\d{8,13}$/.test(sessionId)) {
    eventParams.session_id = Number(sessionId);
  }

  const url = new URL("https://www.google-analytics.com/mp/collect");
  url.searchParams.set("measurement_id", measurementId);
  url.searchParams.set("api_secret", apiSecret);

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        client_id: clientId,
        events: [{
          name: eventName,
          params: eventParams
        }]
      }),
      signal: AbortSignal.timeout(1500)
    });

    return response.ok;
  } catch {
    // Never log secrets, credentials, or user data.
    console.warn("GA4 event delivery failed");
    return false;
  }
}

module.exports = { trackBackendEvent };
