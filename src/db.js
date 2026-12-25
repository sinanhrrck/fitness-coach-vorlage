// Datenbank (Cloudflare D1). Die Tabellen legt der Bot beim ersten Start selbst an.

import { SEED_PROFILE, SEED_NOTES } from "./seed.js";

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS kv (
     key TEXT PRIMARY KEY,
     value TEXT NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS messages (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     ts TEXT NOT NULL,
     role TEXT NOT NULL,
     kind TEXT NOT NULL DEFAULT 'chat',
     content TEXT NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS meals (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     ts TEXT NOT NULL,
     day TEXT NOT NULL,
     time TEXT NOT NULL,
     description TEXT NOT NULL,
     kcal REAL NOT NULL,
     protein_g REAL NOT NULL DEFAULT 0,
     carbs_g REAL,
     fat_g REAL
   )`,
  `CREATE INDEX IF NOT EXISTS meals_day ON meals(day)`,
  `CREATE TABLE IF NOT EXISTS weights (
     day TEXT PRIMARY KEY,
     kg REAL NOT NULL,
     ts TEXT NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS workouts (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     ts TEXT NOT NULL,
     day TEXT NOT NULL,
     title TEXT NOT NULL,
     exercises TEXT NOT NULL,
     notes TEXT
   )`,
  `CREATE TABLE IF NOT EXISTS recipes (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     ts TEXT NOT NULL,
     title TEXT NOT NULL,
     kcal REAL,
     protein_g REAL,
     ingredients TEXT NOT NULL,
     steps TEXT NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS sleep (
     day TEXT PRIMARY KEY,
     hours REAL NOT NULL,
     quality INTEGER,
     note TEXT,
     ts TEXT NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS body_checks (
     day TEXT PRIMARY KEY,
     measurements TEXT NOT NULL DEFAULT '{}',
     photo_file_id TEXT,
     photo_note TEXT,
     ts TEXT NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS wellbeing (
     week TEXT PRIMARY KEY,
     energy INTEGER,
     hunger INTEGER,
     digestion INTEGER,
     stress INTEGER,
     motivation INTEGER,
     note TEXT,
     ts TEXT NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS habits (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     name TEXT NOT NULL,
     area TEXT NOT NULL DEFAULT 'eigenes',
     per_week INTEGER NOT NULL DEFAULT 7,
     auto TEXT,
     auto_target REAL,
     created TEXT NOT NULL,
     archived INTEGER NOT NULL DEFAULT 0
   )`,
  `CREATE TABLE IF NOT EXISTS habit_logs (
     habit_id INTEGER NOT NULL,
     day TEXT NOT NULL,
     done INTEGER NOT NULL DEFAULT 1,
     source TEXT,
     ts TEXT NOT NULL,
     PRIMARY KEY (habit_id, day)
   )`,
  `CREATE TABLE IF NOT EXISTS reminders (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     day TEXT NOT NULL,
     text TEXT NOT NULL,
     done INTEGER NOT NULL DEFAULT 0,
     ts TEXT NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS wearable_days (
     day TEXT NOT NULL,
     source TEXT NOT NULL,
     sleep_hours REAL,
     sleep_score INTEGER,
     readiness INTEGER,
     hrv REAL,
     resting_hr REAL,
     steps INTEGER,
     active_kcal REAL,
     stress TEXT,
     ts TEXT NOT NULL,
     PRIMARY KEY (day, source)
   )`,
  `CREATE TABLE IF NOT EXISTS sent (
     key TEXT PRIMARY KEY,
     ts TEXT NOT NULL
   )`,
];

let schemaReady = false;

export async function ensureSchema(db) {
  if (schemaReady) return;
  await db.batch(SCHEMA.map((sql) => db.prepare(sql)));
  schemaReady = true;
}

// Nur für Tests: erzwingt, dass das Schema neu angelegt wird.
export function resetSchemaFlag() {
  schemaReady = false;
}

// ---------------------------------------------------------------
// Lesezugriffe bündeln
// Cloudflare erlaubt im Gratis-Plan nur 50 Aufrufe nach außen pro Durchlauf
// (Datenbank, Telegram und Claude zusammen). Deshalb werden viele Abfragen
// zu einem einzigen Datenbank-Aufruf zusammengefasst:
//   1. Probelauf: Die Funktion läuft einmal ohne Datenbank, dabei wird nur
//      notiert, welche Abfragen sie stellt.
//   2. Alle notierten Abfragen gehen in einem Rutsch an die Datenbank.
//   3. Die Funktion läuft noch einmal und bekommt die Antworten aus dem Vorrat.
// Abfragen, die im Probelauf nicht vorkamen, gehen ganz normal einzeln raus.
// Schreibt die Funktion etwas, wird der Vorrat verworfen (er wäre sonst veraltet).
// ---------------------------------------------------------------
function batchingDb(db, mode, store) {
  const keyOf = (sql, args) => `${sql}\u0000${JSON.stringify(args)}`;
  const statement = (sql, args) => ({
    bind: (...next) => statement(sql, next),
    real: () => (args.length ? db.prepare(sql).bind(...args) : db.prepare(sql)),
    async all() {
      const key = keyOf(sql, args);
      if (mode === "record") {
        store.set(key, { sql, args });
        return { results: [] };
      }
      if (store.has(key)) return { results: store.get(key) };
      return this.real().all();
    },
    async first() {
      const key = keyOf(sql, args);
      if (mode === "record") {
        store.set(key, { sql, args });
        return null;
      }
      if (store.has(key)) return store.get(key)[0] ?? null;
      return this.real().first();
    },
    async run() {
      if (mode === "record") return { meta: { changes: 0, last_row_id: null } };
      store.clear();
      return this.real().run();
    },
  });
  return {
    prepare: (sql) => statement(sql, []),
    async batch(statements) {
      if (mode === "record") return [];
      store.clear();
      return db.batch(statements.map((s) => (typeof s.real === "function" ? s.real() : s)));
    },
  };
}

export async function withReadBatch(db, fn) {
  const wanted = new Map();
  try {
    await fn(batchingDb(db, "record", wanted));
  } catch {
    // Der Probelauf arbeitet mit leeren Antworten und darf scheitern.
  }
  const list = [...wanted.entries()];
  const cache = new Map();
  if (list.length) {
    const results = await db.batch(list.map(([, q]) => (q.args.length ? db.prepare(q.sql).bind(...q.args) : db.prepare(q.sql))));
    list.forEach(([key], i) => cache.set(key, results[i]?.results ?? []));
  }
  return fn(batchingDb(db, "replay", cache));
}

export async function getJSON(db, key, fallback = null) {
  const row = await db.prepare("SELECT value FROM kv WHERE key = ?").bind(key).first();
  if (!row) return fallback;
  try {
    return JSON.parse(row.value);
  } catch {
    return fallback;
  }
}

export async function setJSON(db, key, value) {
  await db
    .prepare("INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .bind(key, JSON.stringify(value))
    .run();
}

// Gibt true zurück, wenn der Schlüssel neu ist. Verhindert doppelte
// Nachrichten (z. B. derselbe Check-in zweimal am selben Tag).
export async function claimOnce(db, key) {
  const res = await db
    .prepare("INSERT OR IGNORE INTO sent (key, ts) VALUES (?, ?)")
    .bind(key, new Date().toISOString())
    .run();
  return (res?.meta?.changes ?? 0) > 0;
}

export async function saveMessage(db, role, kind, content) {
  await db
    .prepare("INSERT INTO messages (ts, role, kind, content) VALUES (?, ?, ?, ?)")
    .bind(new Date().toISOString(), role, kind, String(content).slice(0, 6000))
    .run();
}

export async function loadHistory(db, limit = 16) {
  const { results } = await db
    .prepare("SELECT role, content FROM messages ORDER BY id DESC LIMIT ?")
    .bind(limit)
    .all();
  return results.reverse();
}

export async function cleanup(db) {
  const cutoff = new Date(Date.now() - 14 * 24 * 3600 * 1000).toISOString();
  await db.prepare("DELETE FROM sent WHERE ts < ?").bind(cutoff).run();
  // Der Chatverlauf dient nur als Kurzzeitgedächtnis. Alles Wichtige
  // (Essen, Gewicht, Training, Pläne, Notizen) liegt in eigenen Tabellen.
  const msgCutoff = new Date(Date.now() - 60 * 24 * 3600 * 1000).toISOString();
  await db.prepare("DELETE FROM messages WHERE ts < ?").bind(msgCutoff).run();
  // Erledigte Erinnerungen, die älter als ein halbes Jahr sind
  await db.prepare("DELETE FROM reminders WHERE done = 1 AND day < ?").bind(new Date(Date.now() - 180 * 24 * 3600 * 1000).toISOString().slice(0, 10)).run();
}

export const DEFAULT_PROFILE = {
  name: null,
  sex: null, // "m" oder "w" (für die Kalorienformel)
  height_cm: null,
  age: null,
  activity_level: null, // sitzend, leicht_aktiv, aktiv, sehr_aktiv
  experience: null,
  health_checked: false,
  start_weight_kg: null,
  goal_type: null, // zunehmen, abnehmen, halten
  goal_kg: null, // wie viele Kilo zu- oder abnehmen (bei halten 0)
  goal_deadline: null, // JJJJ-MM-TT
  strictness: "normal", // sanft, normal, hart
  gym: null,
  training_days: [], // 1 = Montag ... 7 = Sonntag
  gym_time: "18:00",
  bedtime: null, // "HH:MM"
  wake_time: null, // "HH:MM"
  kcal_target: null,
  protein_target_g: null,
  fat_target_g: null,
  carbs_target_g: null,
  onboarding_done: false,
};

export const DEFAULT_NOTES = [];

// Zielveränderung in kg mit Vorzeichen: plus beim Zunehmen, minus beim Abnehmen, 0 beim Halten.
// null, solange noch kein Ziel festgelegt ist.
export function goalChange(profile) {
  if (!profile.goal_type) return null;
  if (profile.goal_type === "halten") return 0;
  const kg = Number(profile.goal_kg);
  if (!Number.isFinite(kg) || kg <= 0) return null;
  return profile.goal_type === "abnehmen" ? -kg : kg;
}

export async function getProfile(db) {
  const stored = await getJSON(db, "profile", {});
  const profile = { ...DEFAULT_PROFILE, ...SEED_PROFILE, ...stored };
  // Ältere Versionen kannten nur "goal_gain_kg" (Zunahme in kg). Das wird hier übersetzt.
  if (!profile.goal_type && Number.isFinite(Number(stored.goal_gain_kg)) && Number(stored.goal_gain_kg) !== 0) {
    profile.goal_type = Number(stored.goal_gain_kg) > 0 ? "zunehmen" : "abnehmen";
    profile.goal_kg = Math.abs(Number(stored.goal_gain_kg));
  }
  delete profile.goal_gain_kg;
  return profile;
}

export async function getNotes(db) {
  return getJSON(db, "notes", [...SEED_NOTES]);
}
