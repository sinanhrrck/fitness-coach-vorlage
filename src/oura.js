// Anbindung an den Oura Ring.
// Ablauf: Der Nutzer tippt in Telegram auf "Oura verbinden", meldet sich bei Oura an
// und erlaubt den Zugriff. Danach holt der Bot Schlaf, Erholung, Schritte und Stress.
//
// Einmalig nötig (vom Besitzer dieses Bots):
//   1. Auf https://cloud.ouraring.com/oauth/applications eine Anwendung anlegen
//   2. Als Redirect-URI eintragen:  https://DEINE-ADRESSE.workers.dev/connect/oura/callback
//   3. Client-ID und Client-Secret bei Cloudflare als Secrets eintragen:
//      OURA_CLIENT_ID und OURA_CLIENT_SECRET

import { getJSON, setJSON, claimOnce } from "./db.js";
import { addDays, berlinNow } from "./time.js";

const AUTHORIZE_URL = "https://cloud.ouraring.com/oauth/authorize";
const TOKEN_URL = "https://api.ouraring.com/oauth/token";
const API = "https://api.ouraring.com/v2/usercollection";
const SCOPES = "daily personal";
const SYNC_EVERY_MINUTES = 30;

export const ouraConfigured = (env) => Boolean(env.OURA_CLIENT_ID && env.OURA_CLIENT_SECRET);
export const ouraRedirectUri = (origin) => `${origin}/connect/oura/callback`;

export async function ouraConnected(db) {
  return Boolean((await getJSON(db, "oura_tokens", null))?.refresh_token);
}

function randomState() {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Schritt 1: Weiterleitung zu Oura. Der Zufallswert "state" schützt davor,
// dass jemand Fremdes die Rückleitung auslöst.
export async function ouraStart(env, origin) {
  const state = randomState();
  await setJSON(env.DB, "oura_state", { state, created: Date.now() });
  const params = new URLSearchParams({
    response_type: "code",
    client_id: env.OURA_CLIENT_ID,
    redirect_uri: ouraRedirectUri(origin),
    scope: SCOPES,
    state,
  });
  return `${AUTHORIZE_URL}?${params.toString()}`;
}

async function tokenRequest(env, fields) {
  const body = new URLSearchParams({ ...fields, client_id: env.OURA_CLIENT_ID, client_secret: env.OURA_CLIENT_SECRET });
  const res = await fetch(TOKEN_URL, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: body.toString() });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) throw new Error(`Oura-Anmeldung fehlgeschlagen (${res.status}): ${String(data.error_description || data.error || "").slice(0, 120)}`);
  return {
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expires_at: Date.now() + (Number(data.expires_in) || 3600) * 1000,
  };
}

// Schritt 2: Oura leitet zurück. Der Code wird gegen die Zugangsschlüssel getauscht.
export async function ouraFinish(env, origin, url) {
  if (url.searchParams.get("error")) return { ok: false, reason: "Du hast den Zugriff bei Oura nicht erlaubt." };
  const saved = await getJSON(env.DB, "oura_state", null);
  const state = url.searchParams.get("state") || "";
  if (!saved || saved.state !== state || Date.now() - saved.created > 15 * 60 * 1000) {
    return { ok: false, reason: "Der Verbindungsversuch ist abgelaufen. Tippe in Telegram noch einmal auf Verbinden." };
  }
  await setJSON(env.DB, "oura_state", null);
  const code = url.searchParams.get("code");
  if (!code) return { ok: false, reason: "Oura hat keinen Code mitgeschickt." };
  const tokens = await tokenRequest(env, { grant_type: "authorization_code", code, redirect_uri: ouraRedirectUri(origin) });
  await setJSON(env.DB, "oura_tokens", tokens);
  return { ok: true };
}

export async function ouraDisconnect(db) {
  await setJSON(db, "oura_tokens", null);
}

// Liefert einen gültigen Zugangsschlüssel und erneuert ihn rechtzeitig.
// Wichtig: Der Erneuerungsschlüssel von Oura gilt nur einmal, der neue wird sofort gespeichert.
async function accessToken(env) {
  const tokens = await getJSON(env.DB, "oura_tokens", null);
  if (!tokens?.refresh_token) return null;
  if (tokens.access_token && tokens.expires_at - Date.now() > 24 * 3600 * 1000) return tokens.access_token;
  // Nur ein Durchlauf darf erneuern, sonst macht ein zweiter den ersten ungültig.
  if (!(await claimOnce(env.DB, `oura_refresh:${Math.floor(Date.now() / 120000)}`))) return tokens.expires_at > Date.now() ? tokens.access_token : null;
  const fresh = await tokenRequest(env, { grant_type: "refresh_token", refresh_token: tokens.refresh_token });
  if (!fresh.refresh_token) fresh.refresh_token = tokens.refresh_token;
  await setJSON(env.DB, "oura_tokens", fresh);
  return fresh.access_token;
}

async function fetchCollection(token, name, start, end) {
  const res = await fetch(`${API}/${name}?start_date=${start}&end_date=${end}`, { headers: { authorization: `Bearer ${token}` } });
  if (res.status === 401) throw new Error("Oura hat den Zugriff abgelehnt (401). Bitte neu verbinden.");
  if (!res.ok) return []; // einzelne Datenart nicht verfügbar (z. B. keine Freigabe): die anderen trotzdem nutzen
  const data = await res.json().catch(() => ({}));
  return Array.isArray(data.data) ? data.data : [];
}

const num = (v) => (Number.isFinite(Number(v)) && v !== null ? Number(v) : null);

// Schlaf-Score (0 bis 100) auf die Erholungsstufen 1 bis 5 des Coachs
export function scoreToQuality(score) {
  if (score === null || score === undefined) return null;
  if (score >= 85) return 5;
  if (score >= 75) return 4;
  if (score >= 65) return 3;
  if (score >= 55) return 2;
  return 1;
}

// Baut aus den vier Oura-Antworten einen Datensatz pro Tag.
export function mergeOuraDays({ sleeps = [], dailySleep = [], readiness = [], activity = [], stress = [] }) {
  const days = new Map();
  const at = (day) => {
    if (!days.has(day)) days.set(day, { day, sleep_hours: null, sleep_score: null, readiness: null, hrv: null, resting_hr: null, steps: null, active_kcal: null, stress: null });
    return days.get(day);
  };
  // Pro Tag zählt der längste Hauptschlaf (keine Nickerchen).
  for (const s of sleeps) {
    if (!s?.day || s.type !== "long_sleep") continue;
    const hours = num(s.total_sleep_duration) === null ? null : s.total_sleep_duration / 3600;
    const d = at(s.day);
    if (hours !== null && (d.sleep_hours === null || hours > d.sleep_hours)) {
      d.sleep_hours = Math.round(hours * 10) / 10;
      d.hrv = num(s.average_hrv);
      d.resting_hr = num(s.lowest_heart_rate);
    }
  }
  for (const s of dailySleep) if (s?.day) at(s.day).sleep_score = num(s.score);
  for (const r of readiness) if (r?.day) at(r.day).readiness = num(r.score);
  for (const a of activity) {
    if (!a?.day) continue;
    at(a.day).steps = num(a.steps);
    at(a.day).active_kcal = num(a.active_calories);
  }
  for (const s of stress) if (s?.day) at(s.day).stress = s.day_summary ? String(s.day_summary) : null;
  return [...days.values()].sort((a, b) => a.day.localeCompare(b.day));
}

// Holt die letzten Tage von Oura und speichert sie. Gibt die Zahl der Tage zurück.
export async function syncOura(env, date = new Date(), { force = false } = {}) {
  const db = env.DB;
  if (!ouraConfigured(env) || !(await ouraConnected(db))) return { ok: false, reason: "nicht verbunden" };
  if (!force && !(await claimOnce(db, `oura_sync:${Math.floor(date.getTime() / (SYNC_EVERY_MINUTES * 60000))}`))) return { ok: true, skipped: true };

  const token = await accessToken(env);
  if (!token) return { ok: false, reason: "kein gültiger Zugang" };
  const now = berlinNow(date);
  const start = addDays(now.day, -3);
  const end = addDays(now.day, 1); // Oura ordnet die letzte Nacht dem heutigen Tag zu
  const [sleeps, dailySleep, readiness, activity, stress] = await Promise.all([
    fetchCollection(token, "sleep", start, end),
    fetchCollection(token, "daily_sleep", start, end),
    fetchCollection(token, "daily_readiness", start, end),
    fetchCollection(token, "daily_activity", start, end),
    fetchCollection(token, "daily_stress", start, end),
  ]);
  const days = mergeOuraDays({ sleeps, dailySleep, readiness, activity, stress });
  const ts = new Date().toISOString();
  const writes = [];
  for (const d of days) {
    writes.push(
      db
        .prepare(
          "INSERT INTO wearable_days (day, source, sleep_hours, sleep_score, readiness, hrv, resting_hr, steps, active_kcal, stress, ts) VALUES (?, 'oura', ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(day, source) DO UPDATE SET sleep_hours = excluded.sleep_hours, sleep_score = excluded.sleep_score, readiness = excluded.readiness, hrv = excluded.hrv, resting_hr = excluded.resting_hr, steps = excluded.steps, active_kcal = excluded.active_kcal, stress = excluded.stress, ts = excluded.ts"
        )
        .bind(d.day, d.sleep_hours, d.sleep_score, d.readiness, d.hrv, d.resting_hr, d.steps, d.active_kcal, d.stress, ts)
    );
    // Der Schlaf landet auch in der normalen Schlaf-Tabelle, damit alles andere damit weiterarbeitet.
    if (d.sleep_hours !== null) {
      writes.push(
        db
          .prepare("INSERT INTO sleep (day, hours, quality, note, ts) VALUES (?, ?, ?, 'Oura', ?) ON CONFLICT(day) DO UPDATE SET hours = excluded.hours, quality = excluded.quality, note = excluded.note, ts = excluded.ts")
          .bind(d.day, d.sleep_hours, scoreToQuality(d.sleep_score), ts)
      );
    }
  }
  if (writes.length) await db.batch(writes);
  await setJSON(db, "oura_last_sync", ts);
  return { ok: true, days: days.length };
}

// Die letzten Tage aus dem Wearable, neueste zuerst.
export async function wearableDays(db, today, count = 7) {
  const { results } = await db
    .prepare("SELECT day, source, sleep_hours, sleep_score, readiness, hrv, resting_hr, steps, active_kcal, stress FROM wearable_days WHERE day > ? AND day <= ? ORDER BY day DESC")
    .bind(addDays(today, -count), today)
    .all();
  return results;
}

export const STRESS_DE = { restored: "erholt", normal: "normal", stressful: "angespannt" };
