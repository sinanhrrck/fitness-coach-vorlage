// Datenbank (Cloudflare D1). Die Tabellen legt der Bot beim ersten Start selbst an.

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
  return { ...DEFAULT_PROFILE, ...stored };
}

export async function getNotes(db) {
  return getJSON(db, "notes", DEFAULT_NOTES);
}
