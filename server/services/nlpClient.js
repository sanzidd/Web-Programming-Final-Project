/**
 * HTTP client for the Python Feedback Intelligence service (nlp-service/).
 *
 * Environment:
 *   NLP_SERVICE_URL  e.g. https://ruet-feedback-nlp.onrender.com  (unset = feature off)
 *   NLP_API_KEY      shared secret, sent as the X-NLP-Key header
 *
 * Every call has a timeout, and callers treat failures as "analysis pending",
 * so the main website keeps working when the service is asleep or down.
 */

const state = { lastOkAt: null, lastErrorAt: null, lastError: null };

function baseUrl() {
  return (process.env.NLP_SERVICE_URL || '').trim().replace(/\/+$/, '');
}

function isConfigured() {
  return Boolean(baseUrl());
}

async function call(path, body, timeoutMs = 20000) {
  if (!isConfigured()) throw new Error('NLP service is not configured (NLP_SERVICE_URL is empty)');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers = { 'Content-Type': 'application/json' };
    if (process.env.NLP_API_KEY) headers['X-NLP-Key'] = process.env.NLP_API_KEY;
    const res = await fetch(baseUrl() + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`NLP service ${path} answered HTTP ${res.status}`);
    const data = await res.json();
    state.lastOkAt = new Date();
    return data;
  } catch (err) {
    const message = err.name === 'AbortError' ? `NLP service ${path} timed out after ${timeoutMs} ms` : err.message;
    state.lastErrorAt = new Date();
    state.lastError = message;
    throw new Error(message);
  } finally {
    clearTimeout(timer);
  }
}

module.exports = {
  isConfigured,
  status: () => ({ configured: isConfigured(), ...state }),
  health: (timeoutMs = 8000) => call('/health', undefined, timeoutMs),
  // Render's free plan sleeps; the first request after a pause can take ~50 s.
  analyze: (comments, timeoutMs = 75000) => call('/analyze', { comments }, timeoutMs),
  insights: (comments, k = 3, timeoutMs = 25000) => call('/insights', { comments, k }, timeoutMs),
};
