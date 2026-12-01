
/*
 * PlatePal Project 2
 * AN-01: Backend GA4 Analytics Tests
 */

const { test, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");

const { trackBackendEvent } = require("../services/ga4Analytics");

const originalFetch = global.fetch;
const originalMeasurementId = process.env.GA4_MEASUREMENT_ID;
const originalApiSecret = process.env.GA4_API_SECRET;

function mockRequest(clientId = "1234567890.9876543210") {
    return {
        get(name) {
            const headers = {
                "x-ga-client-id": clientId,
                "x-ga-session-id": "1790000000"
            };
            return headers[name.toLowerCase()];
        }
    };
}

beforeEach(() => {
    process.env.GA4_MEASUREMENT_ID = "G-TEST123456";
    process.env.GA4_API_SECRET = "test-secret-only";
});

afterEach(() => {
    global.fetch = originalFetch;

    if (originalMeasurementId === undefined) {
        delete process.env.GA4_MEASUREMENT_ID;
    } else {
        process.env.GA4_MEASUREMENT_ID = originalMeasurementId;
    }

    if (originalApiSecret === undefined) {
        delete process.env.GA4_API_SECRET;
    } else {
        process.env.GA4_API_SECRET = originalApiSecret;
    }
});

test("sends a valid GA4 event", async () => {
    let captured;

    global.fetch = async (url, options) => {
        captured = { url, options };
        return { ok: true, status: 204 };
    };

    const result = await trackBackendEvent(
        mockRequest(),
        "server_meal_saved"
    );

    assert.equal(result, true);

    const url = new URL(captured.url);
    assert.equal(url.pathname, "/mp/collect");
    assert.equal(
        url.searchParams.get("measurement_id"),
        "G-TEST123456"
    );

    const body = JSON.parse(captured.options.body);

    assert.equal(
        body.client_id,
        "1234567890.9876543210"
    );
    assert.equal(
        body.events[0].name,
        "server_meal_saved"
    );
    assert.equal(
        body.events[0].params.session_id,
        1790000000
    );
});

test("rejects a missing GA4 client ID", async () => {
    let called = false;

    global.fetch = async () => {
        called = true;
        return { ok: true };
    };

    const result = await trackBackendEvent(
        mockRequest(undefined),
        "server_meal_saved"
    );

    // Explicitly provide a request without the header.
    const missing = await trackBackendEvent(
        { get: () => undefined },
        "server_meal_saved"
    );

    assert.equal(result, true);
    assert.equal(missing, false);
    assert.equal(called, true);
});

test("rejects an invalid GA4 client ID", async () => {
    let called = false;

    global.fetch = async () => {
        called = true;
        return { ok: true };
    };

    const result = await trackBackendEvent(
        mockRequest("not-a-ga4-client-id"),
        "server_meal_saved"
    );

    assert.equal(result, false);
    assert.equal(called, false);
});

test("rejects unknown event names", async () => {
    let called = false;

    global.fetch = async () => {
        called = true;
        return { ok: true };
    };

    const result = await trackBackendEvent(
        mockRequest(),
        "unknown_event"
    );

    assert.equal(result, false);
    assert.equal(called, false);
});

test("skips tracking when API secret is missing", async () => {
    delete process.env.GA4_API_SECRET;

    const result = await trackBackendEvent(
        mockRequest(),
        "server_meal_saved"
    );

    assert.equal(result, false);
});

test("handles GA4 network failures safely", async () => {
    global.fetch = async () => {
        throw new Error("Network unavailable");
    };

    const result = await trackBackendEvent(
        mockRequest(),
        "server_meal_saved"
    );

    assert.equal(result, false);
});
