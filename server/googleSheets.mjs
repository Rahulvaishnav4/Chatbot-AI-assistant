// Google Sheets sync for patient registrations — reusable backend adapter.
// Two modes, selected by environment (read live on every call so Vercel env
// changes / tests apply without restart):
//   A) Apps Script web app  — GOOGLE_APPS_SCRIPT_URL (recommended, easiest)
//   B) Sheets API + service account — GOOGLE_SERVICE_ACCOUNT_EMAIL +
//      GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY (+ GOOGLE_SHEET_ID override)
// Appends are IDEMPOTENT by Registration ID: retries never create duplicate
// rows. This module never throws — callers decide Pending/Failed from `ok`.
import { createSign } from 'node:crypto';

export const DEFAULT_SHEET_ID = '1vtGgz3Bz7kuTg1hF_Df2LqzeE3gaAprm4M9wJMiVwyA';

export const SHEET_HEADERS = [
  'Registration ID', 'Patient Name', 'Age', 'Gender', 'Email Address', 'Mobile Number',
  'Blood Group', 'Disease / Health Concern', 'Address', 'Additional Message',
  'Registration Date', 'Registration Time', 'Google Sheets Sync Status',
];

export function sheetsConfig() {
  const spreadsheetId = process.env.GOOGLE_SHEET_ID || DEFAULT_SHEET_ID;
  const scriptUrl = process.env.GOOGLE_APPS_SCRIPT_URL || '';
  const saEmail = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || '';
  const saKeyRaw = process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY || '';
  if (scriptUrl) return { configured: true, mode: 'apps-script', spreadsheetId, scriptUrl };
  if (saEmail && saKeyRaw) {
    return { configured: true, mode: 'sheets-api', spreadsheetId, saEmail, saKey: saKeyRaw.replace(/\\n/g, '\n') };
  }
  return { configured: false, mode: null, spreadsheetId };
}

/** Registration date/time in Asia/Kolkata: YYYY-MM-DD + HH:mm:ss */
export function formatIST(ts) {
  const d = new Date(ts);
  const date = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(d);
  const time = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).format(d);
  return { date, time };
}

export function patientSheetRow(p) {
  const { date, time } = formatIST(p.createdAt);
  return [
    p.id, p.name || '', p.age ?? '', p.gender || '', p.email || '', p.phone || '',
    p.bloodGroup || '', p.disease || '', p.address || '', p.message || '', date, time, 'Synced',
  ];
}

export function patientSheetPayload(p) {
  const { date, time } = formatIST(p.createdAt);
  return {
    registrationId: p.id, patientName: p.name || '', age: p.age ?? '', gender: p.gender || '',
    email: p.email || '', phone: p.phone || '', bloodGroup: p.bloodGroup || '',
    disease: p.disease || '', address: p.address || '', message: p.message || '',
    registrationDate: date, registrationTime: time, syncStatus: 'Synced',
  };
}

async function fetchTimeout(url, opts, timeoutMs = 15000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...opts, signal: ctrl.signal, redirect: 'follow' });
  } finally {
    clearTimeout(timer);
  }
}

let tokenCache = { token: null, exp: 0 };

async function serviceAccountToken(cfg) {
  if (tokenCache.token && tokenCache.exp > Date.now() + 60000) return tokenCache.token;
  const now = Math.floor(Date.now() / 1000);
  const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const unsigned = `${enc({ alg: 'RS256', typ: 'JWT' })}.${enc({
    iss: cfg.saEmail, sub: cfg.saEmail,
    aud: 'https://oauth2.googleapis.com/token',
    scope: 'https://www.googleapis.com/auth/spreadsheets',
    iat: now, exp: now + 3600,
  })}`;
  const signer = createSign('RSA-SHA256');
  signer.update(unsigned);
  const assertion = `${unsigned}.${signer.sign(cfg.saKey).toString('base64url')}`;
  const res = await fetchTimeout('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }).toString(),
  });
  const j = await res.json().catch(() => null);
  if (!res.ok || !j?.access_token) throw new Error(`Google token exchange failed (HTTP ${res.status})`);
  tokenCache = { token: j.access_token, exp: Date.now() + (Number(j.expires_in) || 3600) * 1000 };
  return tokenCache.token;
}

/**
 * Append one patient row to Google Sheets (idempotent by Registration ID).
 * Returns { ok, duplicate?, row?, notConfigured?, error? } — never throws.
 */
export async function appendPatientToSheet(patient) {
  const cfg = sheetsConfig();
  if (!cfg.configured) {
    return { ok: false, notConfigured: true, error: 'Google Sheets is not configured — set GOOGLE_APPS_SCRIPT_URL (or the service-account env vars) in Vercel env and redeploy.' };
  }
  try {
    if (cfg.mode === 'apps-script') {
      const res = await fetchTimeout(cfg.scriptUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patientSheetPayload(patient)),
      });
      const text = await res.text().catch(() => '');
      let json = null;
      try { json = JSON.parse(text); } catch { /* non-JSON (deploy landing page) */ }
      if (res.status >= 400) return { ok: false, error: `Apps Script HTTP ${res.status}` };
      if (json?.ok) return { ok: true, duplicate: !!json.duplicate, row: typeof json.row === 'number' ? json.row : null };
      return { ok: false, error: json?.error || text.slice(0, 180) || 'Apps Script rejected the row' };
    }

    // Sheets API mode: check column A first so retries never duplicate.
    const token = await serviceAccountToken(cfg);
    const range = process.env.GOOGLE_SHEET_RANGE || 'Sheet1!A:M';
    const sheetName = range.split('!')[0] || 'Sheet1';
    const readUrl = `https://sheets.googleapis.com/v4/spreadsheets/${cfg.spreadsheetId}/values/${encodeURIComponent(`${sheetName}!A:A`)}`;
    const readRes = await fetchTimeout(readUrl, { headers: { Authorization: `Bearer ${token}` } });
    if (!readRes.ok) throw new Error(`Sheets read failed (HTTP ${readRes.status})`);
    const readJson = await readRes.json().catch(() => ({ values: [] }));
    const ids = (readJson.values || []).map((r) => String(r?.[0] || '').trim());
    const existingIdx = ids.indexOf(String(patient.id));
    if (existingIdx >= 0) return { ok: true, duplicate: true, row: existingIdx + 1 };

    const appendUrl = `https://sheets.googleapis.com/v4/spreadsheets/${cfg.spreadsheetId}/values/${encodeURIComponent(range)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`;
    const appRes = await fetchTimeout(appendUrl, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ values: [patientSheetRow(patient)] }),
    });
    if (!appRes.ok) {
      const t = await appRes.text().catch(() => '');
      throw new Error(`Sheets append failed (HTTP ${appRes.status}) ${t.slice(0, 160)}`);
    }
    const aj = await appRes.json().catch(() => null);
    const m = /(\d+)\s*$/.exec(String(aj?.updates?.updatedRange || ''));
    return { ok: true, duplicate: false, row: m ? Number(m[1]) : null };
  } catch (e) {
    return { ok: false, error: e?.name === 'AbortError' ? 'Google Sheets request timed out' : (e?.message || String(e)) };
  }
}
