// Gewohnheiten (Habit-Tracker) und Erinnerungen.
// Gewohnheiten können von Hand abgehakt werden oder sich automatisch
// aus den vorhandenen Daten ergeben (Schlaf, Schritte, Protein, Kalorien, Training).

import { addDays } from "./time.js";

export const AREAS = {
  ernaehrung: "Ernährung",
  training: "Training",
  schlaf: "Schlaf",
  bewegung: "Alltagsbewegung",
  kopf: "Stress und Kopf",
  routine: "Routinen",
  vorsorge: "Vorsorge",
  eigenes: "Eigenes",
};

// Automatische Gewohnheiten: Woraus sie sich ergeben.
export const AUTO = {
  schlaf: "Schlafdauer erreicht (Standard 7 Stunden)",
  schritte: "Schrittzahl erreicht (Standard 8000, braucht ein verbundenes Wearable)",
  protein: "Proteinziel des Tages erreicht",
  kalorien: "Kalorienziel des Tages eingehalten",
  training: "Training eingetragen",
};

const MAX_ACTIVE = 12;

export async function listHabits(db) {
  const { results } = await db.prepare("SELECT id, name, area, per_week, auto, auto_target, created FROM habits WHERE archived = 0 ORDER BY id").all();
  return results;
}

export async function addHabit(db, { name, area, per_week, auto, auto_target }, day) {
  if (!name || !String(name).trim()) return { ok: false, error: "name nötig." };
  if ((await listHabits(db)).length >= MAX_ACTIVE) return { ok: false, error: `Es gibt schon ${MAX_ACTIVE} aktive Gewohnheiten. Erst eine archivieren. Weniger ist hier mehr.` };
  const cleanArea = AREAS[area] ? area : "eigenes";
  const cleanAuto = AUTO[auto] ? auto : null;
  const perWeek = Math.min(7, Math.max(1, Math.round(Number(per_week) || 7)));
  const target = cleanAuto && Number.isFinite(Number(auto_target)) && Number(auto_target) > 0 ? Number(auto_target) : null;
  const res = await db
    .prepare("INSERT INTO habits (name, area, per_week, auto, auto_target, created, archived) VALUES (?, ?, ?, ?, ?, ?, 0)")
    .bind(String(name).trim().slice(0, 80), cleanArea, perWeek, cleanAuto, target, day)
    .run();
  return { ok: true, id: res?.meta?.last_row_id ?? null };
}

export async function archiveHabit(db, id) {
  const res = await db.prepare("UPDATE habits SET archived = 1 WHERE id = ? AND archived = 0").bind(Number(id)).run();
  return { ok: (res?.meta?.changes ?? 0) > 0 };
}

// Setzt oder löscht den Haken einer Gewohnheit für einen Tag.
export async function setHabitLog(db, id, day, done, source = "manuell") {
  const habit = await db.prepare("SELECT id, auto FROM habits WHERE id = ? AND archived = 0").bind(Number(id)).first();
  if (!habit) return { ok: false, error: "Diese Gewohnheit gibt es nicht." };
  if (habit.auto && source !== "auto") return { ok: false, error: "Diese Gewohnheit wird automatisch aus deinen Daten abgehakt." };
  if (done) {
    await db
      .prepare("INSERT INTO habit_logs (habit_id, day, done, source, ts) VALUES (?, ?, 1, ?, ?) ON CONFLICT(habit_id, day) DO UPDATE SET done = 1, source = excluded.source, ts = excluded.ts")
      .bind(habit.id, day, source, new Date().toISOString())
      .run();
  } else {
    await db.prepare("DELETE FROM habit_logs WHERE habit_id = ? AND day = ?").bind(habit.id, day).run();
  }
  return { ok: true, done: Boolean(done) };
}

// Prüft für einen Tag, ob eine automatische Gewohnheit erfüllt ist.
// "data" enthält die Zahlen der letzten Tage, nach Tag sortiert.
function autoDone(habit, day, profile, data) {
  switch (habit.auto) {
    case "schlaf":
      return day in data.sleep && data.sleep[day] >= (habit.auto_target ?? 7);
    case "schritte":
      return (data.steps[day] ?? 0) >= (habit.auto_target ?? 8000);
    case "protein": {
      const target = habit.auto_target ?? profile.protein_target_g;
      return Boolean(target) && (data.meals[day]?.protein ?? 0) >= target;
    }
    case "kalorien": {
      const target = profile.kcal_target;
      const kcal = data.meals[day]?.kcal ?? 0;
      if (!target || kcal <= 0) return false;
      if (profile.goal_type === "zunehmen") return kcal >= target * 0.9;
      if (profile.goal_type === "abnehmen") return kcal <= target * 1.05;
      return kcal >= target * 0.9 && kcal <= target * 1.1;
    }
    case "training":
      return data.workouts.has(day);
    default:
      return false;
  }
}

// Bringt die automatischen Haken der letzten Tage auf den Stand der Daten.
// Braucht höchstens drei Datenbank-Aufrufe: Gewohnheiten lesen, Zahlen lesen, Änderungen schreiben.
export async function refreshAutoHabits(db, today, profile, daysBack = 2) {
  const habits = (await listHabits(db)).filter((h) => h.auto);
  if (habits.length === 0) return 0;
  const from = addDays(today, -daysBack);
  const [sleep, wear, meals, workouts, logs] = await db.batch([
    db.prepare("SELECT day, hours FROM sleep WHERE day >= ? AND day <= ?").bind(from, today),
    db.prepare("SELECT day, MAX(steps) AS steps FROM wearable_days WHERE day >= ? AND day <= ? GROUP BY day").bind(from, today),
    db.prepare("SELECT day, SUM(kcal) AS kcal, SUM(protein_g) AS protein FROM meals WHERE day >= ? AND day <= ? GROUP BY day").bind(from, today),
    db.prepare("SELECT DISTINCT day FROM workouts WHERE day >= ? AND day <= ?").bind(from, today),
    db.prepare("SELECT habit_id, day FROM habit_logs WHERE done = 1 AND day >= ? AND day <= ?").bind(from, today),
  ]);
  const rows = (r) => r?.results ?? [];
  const data = {
    sleep: Object.fromEntries(rows(sleep).map((r) => [r.day, r.hours])),
    steps: Object.fromEntries(rows(wear).map((r) => [r.day, r.steps])),
    meals: Object.fromEntries(rows(meals).map((r) => [r.day, r])),
    workouts: new Set(rows(workouts).map((r) => r.day)),
  };
  const logged = new Set(rows(logs).map((r) => `${r.habit_id}:${r.day}`));
  const changes = [];
  const ts = new Date().toISOString();
  for (const habit of habits) {
    for (let i = 0; i <= daysBack; i++) {
      const day = addDays(today, -i);
      if (day < habit.created) continue;
      const should = autoDone(habit, day, profile, data);
      const is = logged.has(`${habit.id}:${day}`);
      if (should && !is) changes.push(db.prepare("INSERT INTO habit_logs (habit_id, day, done, source, ts) VALUES (?, ?, 1, 'auto', ?) ON CONFLICT(habit_id, day) DO UPDATE SET done = 1, source = 'auto', ts = excluded.ts").bind(habit.id, day, ts));
      if (!should && is) changes.push(db.prepare("DELETE FROM habit_logs WHERE habit_id = ? AND day = ?").bind(habit.id, day));
    }
  }
  if (changes.length) await db.batch(changes);
  return changes.length;
}

// Stand aller Gewohnheiten: heute, die letzten 7 Tage, laufende Woche und Serie.
export async function habitStatus(db, today, monday) {
  const habits = await listHabits(db);
  if (habits.length === 0) return [];
  const from = addDays(today, -60);
  const { results: logs } = await db.prepare("SELECT habit_id, day FROM habit_logs WHERE done = 1 AND day >= ? AND day <= ?").bind(from, today).all();
  const byHabit = new Map();
  for (const log of logs) {
    if (!byHabit.has(log.habit_id)) byHabit.set(log.habit_id, new Set());
    byHabit.get(log.habit_id).add(log.day);
  }
  return habits.map((h) => {
    const days = byHabit.get(h.id) ?? new Set();
    const last7 = [];
    for (let i = 6; i >= 0; i--) {
      const day = addDays(today, -i);
      last7.push({ day, done: days.has(day) });
    }
    let week = 0;
    for (let day = monday; day <= today; day = addDays(day, 1)) if (days.has(day)) week++;
    // Serie: aufeinanderfolgende Tage. Ist heute noch offen, zählt die Serie bis gestern.
    let streak = 0;
    let cursor = days.has(today) ? today : addDays(today, -1);
    while (days.has(cursor)) {
      streak++;
      cursor = addDays(cursor, -1);
    }
    return { ...h, areaLabel: AREAS[h.area] ?? AREAS.eigenes, doneToday: days.has(today), last7, done7: last7.filter((d) => d.done).length, week, streak };
  });
}

// ---------- Erinnerungen ----------
export async function addReminder(db, day, text) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(day)) || !text) return { ok: false, error: "day (JJJJ-MM-TT) und text nötig." };
  const res = await db.prepare("INSERT INTO reminders (day, text, done, ts) VALUES (?, ?, 0, ?)").bind(day, String(text).slice(0, 200), new Date().toISOString()).run();
  return { ok: true, id: res?.meta?.last_row_id ?? null };
}

export async function completeReminder(db, id) {
  const res = await db.prepare("UPDATE reminders SET done = 1 WHERE id = ? AND done = 0").bind(Number(id)).run();
  return { ok: (res?.meta?.changes ?? 0) > 0 };
}

// Offene Erinnerungen: überfällige, heutige und die der nächsten Tage.
export async function openReminders(db, today, daysAhead = 60) {
  const { results } = await db
    .prepare("SELECT id, day, text FROM reminders WHERE done = 0 AND day <= ? ORDER BY day, id LIMIT 30")
    .bind(addDays(today, daysAhead))
    .all();
  return results.map((r) => ({ ...r, due: r.day <= today }));
}
