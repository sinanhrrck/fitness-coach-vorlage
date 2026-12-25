// Lokaler Probelauf ohne Internet: Telegram und Claude werden nachgestellt,
// die Datenbank läuft im Arbeitsspeicher. Start: npm test

import { DatabaseSync } from "node:sqlite";
import assert from "node:assert/strict";
import worker from "../src/index.js";
import { runCheckins } from "../src/checkins.js";
import { resetSchemaFlag, ensureSchema, DEFAULT_PROFILE, goalChange } from "../src/db.js";
import { normalizeMessages, calculateTargets, computeStats, blockInfo } from "../src/coach.js";
import { splitMessage, pickPhoto, buildKeyboard, MENU } from "../src/telegram.js";
import { berlinNow, addDays, mondayOf } from "../src/time.js";
import { dashboardKey, weightChart, kcalChart, arcGauge, sleepChart, strengthRows, renderDashboard, loadDashboardData } from "../src/dashboard.js";

// ---- Nachgebaute D1-Datenbank ----
class Stmt {
  constructor(db, sql, args = []) {
    this.db = db;
    this.sql = sql;
    this.args = args;
  }
  bind(...args) {
    return new Stmt(this.db, this.sql, args.map((a) => (a === undefined ? null : typeof a === "boolean" ? Number(a) : a)));
  }
  async first() {
    return this.db.prepare(this.sql).get(...this.args) ?? null;
  }
  async all() {
    return { results: this.db.prepare(this.sql).all(...this.args) };
  }
  async run() {
    const r = this.db.prepare(this.sql).run(...this.args);
    return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
  }
}
class FakeD1 {
  constructor() {
    this.db = new DatabaseSync(":memory:");
  }
  prepare(sql) {
    return new Stmt(this.db, sql);
  }
  async batch(stmts) {
    const out = [];
    for (const s of stmts) out.push(await s.run());
    return out;
  }
}

// ---- Nachgestelltes Internet ----
const sent = []; // Nachrichten, die der Bot an Telegram schickt
const claudeRequests = []; // was an Claude geht
let claudeQueue = []; // Antworten, die "Claude" der Reihe nach gibt

const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json" } });

globalThis.fetch = async (url, init = {}) => {
  url = String(url);
  if (url.startsWith("https://api.telegram.org/file/")) {
    return new Response(new Uint8Array(70000).fill(7));
  }
  if (url.startsWith("https://api.telegram.org/")) {
    const method = url.split("/").pop();
    const body = JSON.parse(init.body || "{}");
    if (method === "sendMessage") {
      assert.ok(body.text.length <= 4096, "Nachricht zu lang für Telegram");
      sent.push(body);
    }
    if (method === "getFile") return json({ ok: true, result: { file_path: "photos/x.jpg" } });
    return json({ ok: true, result: true });
  }
  if (url === "https://api.anthropic.com/v1/messages") {
    const body = JSON.parse(init.body);
    assert.equal(init.headers["anthropic-version"], "2023-06-01");
    assert.equal(init.headers["x-api-key"], "test-key");
    // Die API verlangt: beginnt mit user, Rollen wechseln sich ab.
    assert.equal(body.messages[0].role, "user", "erste Nachricht muss von user sein");
    for (let i = 1; i < body.messages.length; i++) {
      assert.notEqual(body.messages[i].role, body.messages[i - 1].role, "Rollen müssen sich abwechseln");
    }
    assert.equal(body.messages.at(-1).role, "user", "letzte Nachricht muss von user sein");
    claudeRequests.push(body);
    const next = claudeQueue.shift();
    assert.ok(next, "Unerwarteter Claude-Aufruf");
    return json({ content: next, stop_reason: next.some((b) => b.type === "tool_use") ? "tool_use" : "end_turn" });
  }
  throw new Error(`Unerwarteter Aufruf: ${url}`);
};

const text = (t) => ({ type: "text", text: t });
let toolCounter = 0;
const tool = (name, input) => ({ type: "tool_use", id: `toolu_${++toolCounter}`, name, input });

// ---- Hilfen ----
resetSchemaFlag();
const env = { DB: new FakeD1(), TELEGRAM_BOT_TOKEN: "123:abc", ANTHROPIC_API_KEY: "test-key", SETUP_CODE: "geheim123", MODEL: "claude-sonnet-5-6" };
const ctx = { waitUntil() {} };
let updateId = 1000;

async function telegram(message, { chat = 42, secret = "geheim123", id = ++updateId } = {}) {
  const req = new Request("https://coach.example.workers.dev/telegram", {
    method: "POST",
    headers: { "content-type": "application/json", "X-Telegram-Bot-Api-Secret-Token": secret },
    body: JSON.stringify({ update_id: id, message: { message_id: id, chat: { id: chat }, ...message } }),
  });
  return worker.fetch(req, env, ctx);
}
const row = (sql, ...args) => env.DB.db.prepare(sql).get(...args);
const rows = (sql, ...args) => env.DB.db.prepare(sql).all(...args);
const profile = () => JSON.parse(row("SELECT value FROM kv WHERE key='profile'").value);

let passed = 0;
async function test(name, fn) {
  sent.length = 0;
  claudeRequests.length = 0;
  claudeQueue = [];
  await fn();
  assert.equal(claudeQueue.length, 0, `${name}: nicht alle erwarteten Claude-Aufrufe sind passiert`);
  passed++;
  console.log(`  ok  ${name}`);
}

// ---- Tests ----
console.log("Reine Funktionen");

await test("Zeitrechnung in deutscher Zeit (Winter und Sommer)", async () => {
  const winter = berlinNow(new Date("2026-12-24T14:03:00Z"));
  assert.deepEqual([winter.day, winter.time, winter.weekday, winter.weekdayName], ["2026-12-24", "15:03", 4, "Donnerstag"]);
  const summer = berlinNow(new Date("2027-07-04T22:30:00Z"));
  assert.deepEqual([summer.day, summer.time, summer.weekday], ["2027-07-05", "00:30", 1]);
  assert.equal(berlinNow(new Date("2027-01-03T10:00:00Z")).weekday, 7);
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(mondayOf("2027-01-03", 7), "2026-12-28");
});

await test("Lange Nachrichten werden geteilt, Fotogröße wird sinnvoll gewählt", async () => {
  const parts = splitMessage("Wort ".repeat(2000));
  assert.ok(parts.length > 1 && parts.every((p) => p.length <= 4000));
  const pick = pickPhoto([{ file_id: "s", width: 90, height: 67 }, { file_id: "m", width: 800, height: 600 }, { file_id: "l", width: 1280, height: 960 }, { file_id: "xl", width: 2560, height: 1920 }]);
  assert.equal(pick.file_id, "l");
});

await test("Verlauf wird API-tauglich zusammengelegt", async () => {
  const out = normalizeMessages([
    { role: "assistant", content: "verwaist" },
    { role: "user", content: "a" },
    { role: "user", content: [{ type: "text", text: "b" }] },
    { role: "assistant", content: "c" },
  ]);
  assert.deepEqual(out.map((m) => [m.role, m.content.length]), [["user", 2], ["assistant", 1]]);
});

await test("Zielwerte: Formel liefert nachvollziehbare Zahlen für Zunehmen, Abnehmen und Halten", async () => {
  // Zunehmen: 62 kg, 180 cm, 23 Jahre, Bürojob, 3 Trainings: Grundumsatz 1635, Erhaltung rund 2250
  const gain = calculateTargets({ weight_kg: 62, height_cm: 180, age: 23, sex: "m", activity_level: "sitzend", training_days_per_week: 3, goal_type: "zunehmen" });
  assert.deepEqual(gain, { grundumsatz_kcal: 1635, erhaltung_kcal: 2250, anpassung_kcal: 400, untergrenze_kcal: 1650, kcal_target: 2650, protein_target_g: 110, fat_target_g: 60, carbs_target_g: 420 });
  assert.ok(Math.abs(gain.protein_target_g * 4 + gain.fat_target_g * 9 + gain.carbs_target_g * 4 - gain.kcal_target) <= 20, "Makros ergeben zusammen das Kalorienziel");
  assert.equal(calculateTargets({ weight_kg: 62, height_cm: 180, age: 23, goal_type: "zunehmen", adjust_kcal: 5000 }).anpassung_kcal, 600, "Überschuss ist gedeckelt");

  // Abnehmen: 90 kg, 180 cm, 30 Jahre: Grundumsatz 1880, Erhaltung rund 2570, Defizit 450
  const lose = calculateTargets({ weight_kg: 90, height_cm: 180, age: 30, sex: "m", activity_level: "sitzend", training_days_per_week: 3, goal_type: "abnehmen" });
  assert.deepEqual(lose, { grundumsatz_kcal: 1880, erhaltung_kcal: 2570, anpassung_kcal: -450, untergrenze_kcal: 1900, kcal_target: 2100, protein_target_g: 180, fat_target_g: 70, carbs_target_g: 190 });
  assert.equal(calculateTargets({ weight_kg: 90, height_cm: 180, age: 30, goal_type: "abnehmen", adjust_kcal: 2000 }).anpassung_kcal, -600, "Defizit ist gedeckelt");
  // Untergrenze greift: kleine, ältere Frau ohne Training käme rechnerisch auf rund 1100 kcal
  const floor = calculateTargets({ weight_kg: 55, height_cm: 160, age: 40, sex: "w", activity_level: "sitzend", training_days_per_week: 0, goal_type: "abnehmen" });
  assert.equal(floor.untergrenze_kcal, 1300);
  assert.equal(floor.kcal_target, 1300, "das Kalorienziel fällt nie unter die Untergrenze");
  assert.ok(floor.carbs_target_g >= 0);

  // Halten: genau Erhaltung
  const keep = calculateTargets({ weight_kg: 75, height_cm: 178, age: 35, sex: "m", activity_level: "leicht_aktiv", goal_type: "halten", adjust_kcal: 500 });
  assert.equal(keep.anpassung_kcal, 0);
  assert.ok(Math.abs(keep.kcal_target - keep.erhaltung_kcal) <= 25);

  // Vorzeichen der Zielveränderung
  assert.equal(goalChange({ goal_type: "zunehmen", goal_kg: 10 }), 10);
  assert.equal(goalChange({ goal_type: "abnehmen", goal_kg: 8 }), -8);
  assert.equal(goalChange({ goal_type: "halten", goal_kg: null }), 0);
  assert.equal(goalChange({ goal_type: null, goal_kg: 5 }), null);
  assert.equal(goalChange({ goal_type: "abnehmen", goal_kg: null }), null);
});

await test("Tastatur: Menü als Standard, eigene Buttons bei Fragen, keine bei false", async () => {
  const menu = buildKeyboard(null);
  assert.deepEqual(menu.keyboard.flat().map((b) => b.text), [MENU.status, MENU.plan, MENU.food, MENU.training]);
  const custom = buildKeyboard(["Ja, war im Gym", "Nein, ausgefallen", "Hole ich morgen nach"]);
  assert.deepEqual(custom.keyboard.map((r) => r.length), [2, 1]);
  assert.equal(custom.one_time_keyboard, true);
  assert.equal(buildKeyboard(false), undefined);
  assert.equal(buildKeyboard(["nur einer"]).keyboard.length, 2, "ein einzelner Button ergibt das Menü");
});

await test("Kennzahlen: Durchschnitt, Gewichtstrend und Trainings werden vom Code berechnet", async () => {
  const db = new FakeD1();
  resetSchemaFlag();
  await ensureSchema(db);
  const ins = (sql, ...a) => db.db.prepare(sql).run(...a);
  // Heute ist der 15.01.2027. Drei Tage mit Einträgen in den letzten 7 Tagen.
  ins("INSERT INTO meals (ts, day, time, description, kcal, protein_g) VALUES ('a','2027-01-10','12:00','x',2700,120)");
  ins("INSERT INTO meals (ts, day, time, description, kcal, protein_g) VALUES ('b','2027-01-12','12:00','x',2000,80)");
  ins("INSERT INTO meals (ts, day, time, description, kcal, protein_g) VALUES ('c','2027-01-14','12:00','x',1300,40)");
  ins("INSERT INTO meals (ts, day, time, description, kcal, protein_g) VALUES ('d','2027-01-05','12:00','zu alt',9999,999)");
  ins("INSERT INTO weights (day, kg, ts) VALUES ('2027-01-01', 62.0, 'x')");
  ins("INSERT INTO weights (day, kg, ts) VALUES ('2027-01-08', 62.3, 'x')");
  ins("INSERT INTO weights (day, kg, ts) VALUES ('2027-01-15', 62.5, 'x')");
  ins("INSERT INTO workouts (ts, day, title, exercises) VALUES ('x','2027-01-11','A','[]')");
  ins("INSERT INTO workouts (ts, day, title, exercises) VALUES ('y','2027-01-13','B','[]')");
  ins("INSERT INTO workouts (ts, day, title, exercises) VALUES ('z','2027-01-08','zu alt','[]')");
  const profile = { ...DEFAULT_PROFILE, start_weight_kg: 62, kcal_target: 2650, training_days: [1, 3, 5], goal_type: "zunehmen", goal_kg: 10, goal_deadline: "2027-12-31" };
  const lines = await computeStats(db, berlinNow(new Date("2027-01-15T11:00:00Z")), profile);
  const all = lines.join("\n");
  assert.match(all, /2000 kcal und 80 g Protein pro Tag \(an 3 von 7 Tagen/);
  assert.match(all, /mindestens 90 Prozent erreicht an 1 von 7 Tagen/);
  assert.match(all, /Gewicht aktuell: 62,5 kg \(2027-01-15\)/);
  assert.match(all, /einer Woche zuvor: \+0,2 kg/);
  assert.match(all, /zwei Wochen zuvor: \+0,5 kg/);
  assert.match(all, /Seit Start: \+0,5 kg, Ziel \+10 kg\. Es fehlen 9,5 kg in 50 Wochen, das sind rund 0,2 kg pro Woche/);
  // Dieselben Daten mit anderen Zielen
  const statsFor = async (patch) => (await computeStats(db, berlinNow(new Date("2027-01-15T11:00:00Z")), { ...profile, ...patch })).join("\n");
  assert.match(await statsFor({ goal_type: "abnehmen", goal_kg: 8 }), /Seit Start: \+0,5 kg, Ziel -8 kg\. Es fehlen 8,5 kg in 50 Wochen/);
  assert.match(await statsFor({ goal_type: "abnehmen", goal_kg: 8, goal_deadline: null }), /Ziel -8 kg\. Es fehlen 8,5 kg\./);
  assert.match(await statsFor({ goal_type: "halten", goal_kg: 0 }), /Ziel ist, das Gewicht zu halten/);
  assert.match(await statsFor({ goal_type: null }), /noch kein Ziel festgelegt/);
  assert.match(await statsFor({ goal_type: "zunehmen", goal_kg: 0.5 }), /Das Ziel ist erreicht/);
  assert.match(all, /Trainings in den letzten 7 Tagen: 2 von 3 geplanten/);

  // Leere Datenbank: klare Aussagen statt Fehler
  const empty = new FakeD1();
  resetSchemaFlag();
  await ensureSchema(empty);
  const none = (await computeStats(empty, berlinNow(new Date("2027-01-15T11:00:00Z")), DEFAULT_PROFILE)).join("\n");
  assert.match(none, /keine Einträge/);
  assert.match(none, /noch kein Wert eingetragen/);
  resetSchemaFlag();
});

console.log("Schutzregeln");

// Kleine Hilfe: ein Gespräch gegen eine frische Datenbank führen.
async function withFreshCoach(fn) {
  const saved = env.DB;
  env.DB = new FakeD1();
  resetSchemaFlag();
  await ensureSchema(env.DB);
  env.DB.db.prepare("INSERT INTO kv (key, value) VALUES ('owner_chat_id', '42')").run();
  try {
    await fn((patch) => env.DB.db.prepare("INSERT INTO kv (key, value) VALUES ('profile', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify({ ...DEFAULT_PROFILE, ...patch })));
  } finally {
    env.DB = saved;
    resetSchemaFlag();
  }
}
const lastToolResult = () => claudeRequests.at(-1).messages.at(-1).content[0].content;
const storedProfile = () => JSON.parse(env.DB.db.prepare("SELECT value FROM kv WHERE key='profile'").get()?.value ?? "{}");

await test("Abnehm-Ziel wird abgelehnt bei niedrigem BMI, Ziel im Untergewicht und unter 18", async () => {
  await withFreshCoach(async (setProfile) => {
    // BMI 19,1 (55 kg bei 170 cm): kein Abnehm-Ziel
    setProfile({ height_cm: 170, start_weight_kg: 55, age: 25, sex: "w" });
    claudeQueue = [[text("Ich trage dein Ziel ein."), tool("update_profile", { goal_type: "abnehmen", goal_kg: 5 })], [text("Abnehmen ist bei deinem Gewicht keine gute Idee. Wollen wir stattdessen Kraft aufbauen?")]];
    await telegram({ text: "Ich will 5 kg abnehmen" });
    assert.match(lastToolResult(), /Abnehm-Ziel abgelehnt: Der BMI liegt bei 19/);
    assert.equal(storedProfile().goal_type, null, "nichts wurde gespeichert");

    // BMI 22,5 jetzt, aber Zielgewicht läge bei BMI 17,3
    setProfile({ height_cm: 170, start_weight_kg: 65, age: 25, sex: "w" });
    claudeQueue = [[text("Ich trage ein."), tool("update_profile", { goal_type: "abnehmen", goal_kg: 15 })], [text("15 kg wären zu viel. Bis 11 kg ist vertretbar.")]];
    await telegram({ text: "15 kg runter" });
    assert.match(lastToolResult(), /Zielgewicht läge bei einem BMI von 17,3/);
    // Ein vertretbares Ziel geht durch
    claudeQueue = [[text("5 kg sind realistisch."), tool("update_profile", { goal_type: "abnehmen", goal_kg: 5, goal_deadline: "2027-06-30" })]];
    await telegram({ text: "Dann 5 kg" });
    assert.deepEqual([storedProfile().goal_type, storedProfile().goal_kg], ["abnehmen", 5]);

    // Unter 18: weder Abnehm-Ziel noch Kalorienziele
    setProfile({ height_cm: 170, start_weight_kg: 80, age: 16, sex: "m" });
    claudeQueue = [[text("Ich trage ein."), tool("update_profile", { goal_type: "abnehmen", goal_kg: 5 })], [text("Dieses Coaching ist für Erwachsene.")]];
    await telegram({ text: "Ich will abnehmen" });
    assert.match(lastToolResult(), /Kein Abnehm-Ziel für unter 18-Jährige/);
    setProfile({ height_cm: 170, start_weight_kg: 60, age: 16, sex: "m", goal_type: "zunehmen", goal_kg: 5 });
    claudeQueue = [[tool("calculate_targets", { weight_kg: 60, age: 16, activity_level: "aktiv" })], [text("Kalorienziele berechne ich für unter 18-Jährige nicht.")]];
    await telegram({ text: "Rechne meine Kalorien" });
    assert.match(lastToolResult(), /unter 18-Jährige berechnet dieses Coaching keine Kalorienziele/);
    assert.equal(storedProfile().kcal_target, null);
  });
});

await test("Zielwerte: ohne Geschlecht, Größe und Ziel wird nicht gerechnet, mit niedrigem BMI kein Defizit", async () => {
  await withFreshCoach(async (setProfile) => {
    claudeQueue = [[tool("calculate_targets", { weight_kg: 80, age: 30, activity_level: "sitzend" })], [text("Mir fehlen noch Angaben.")]];
    await telegram({ text: "Rechne" });
    assert.match(lastToolResult(), /Im Profil fehlt noch: sex, height_cm, goal_type/);

    // Abnehm-Ziel steht schon im Profil, das Gewicht ist inzwischen niedrig: kein Defizit mehr
    setProfile({ height_cm: 180, sex: "m", goal_type: "abnehmen", goal_kg: 3 });
    claudeQueue = [[tool("calculate_targets", { weight_kg: 62, age: 30, activity_level: "sitzend" })], [text("Bei deinem Gewicht rechne ich kein Defizit.")]];
    await telegram({ text: "Neu rechnen" });
    assert.match(lastToolResult(), /Abnehmen ist bei einem BMI von 19,1 gesundheitlich nicht vertretbar/);

    // Normales Abnehmen: Defizit, hohes Protein, Untergrenze wird mitgeliefert
    setProfile({ height_cm: 180, sex: "m", goal_type: "abnehmen", goal_kg: 8 });
    claudeQueue = [[tool("calculate_targets", { weight_kg: 90, age: 30, activity_level: "sitzend", training_days_per_week: 3 })], [text("Dein Ziel: 2100 kcal.")]];
    await telegram({ text: "Rechne" });
    const r = JSON.parse(lastToolResult());
    assert.deepEqual([r.ziel, r.kcal_target, r.protein_target_g, r.untergrenze_kcal, r.bmi], ["abnehmen", 2100, 180, 1900, 27.8]);
    assert.match(claudeRequests.at(-1).system, /beim Abnehmen ist das Kalorienziel eine Obergrenze/);
  });
});

await test("Abnehmen: kein spätes Drängen zum Essen, sachlicher Abend-Check, passende Dashboard-Texte", async () => {
  await withFreshCoach(async (setProfile) => {
    setProfile({ name: "Kim", height_cm: 180, sex: "m", age: 30, goal_type: "abnehmen", goal_kg: 8, goal_deadline: "2027-08-31", start_weight_kg: 90, kcal_target: 2100, protein_target_g: 180, training_days: [1, 3, 5], onboarding_done: true });
    env.DB.db.prepare("INSERT INTO weights (day, kg, ts) VALUES ('2027-03-01', 90, 'x'), ('2027-03-15', 88.5, 'x')").run();
    env.DB.db.prepare("INSERT INTO meals (ts, day, time, description, kcal, protein_g) VALUES ('a', '2027-03-16', '12:00', 'Pizza', 2400, 90)").run();
    const evening = new Date("2027-03-16T19:00:00Z"); // Di 20:00
    claudeQueue = [[text("Stand: 2400 von 2100. Morgen geht es normal weiter.")]];
    assert.equal(await runCheckins(env, evening), "evening");
    assert.match(claudeRequests.at(-1).messages.at(-1).content.at(-1).text, /wie viel für heute noch übrig ist.*kein Ausgleichen/s);
    env.DB.db.prepare("DELETE FROM meals").run();
    assert.equal(await runCheckins(env, new Date("2027-03-16T21:00:00Z")), null, "22:00: wer abnimmt, wird nicht zum Essen gedrängt");

    // Dashboard
    env.DB.db.prepare("INSERT INTO meals (ts, day, time, description, kcal, protein_g) VALUES ('a', '2027-03-16', '12:00', 'Pizza', 2400, 90)").run();
    let html = renderDashboard(await loadDashboardData(env.DB, evening));
    assert.match(html, /Abnahme seit Start/);
    assert.match(html, /−1,5 kg/);
    assert.match(html, /Ziel 82,0 kg/);
    assert.match(html, /300 kcal über dem Tagesziel\. Morgen geht es normal weiter\./);
    assert.match(html, /Zielkurs/);
    assert.doesNotMatch(html, /NaN|Infinity|undefined/);
    env.DB.db.prepare("UPDATE meals SET kcal = 1500").run();
    html = renderDashboard(await loadDashboardData(env.DB, evening));
    assert.match(html, /Noch 600 kcal für heute übrig\./);

    // Halten und ohne Ziel: keine Kurslinie zum Zieldatum nötig, keine Fehler
    setProfile({ height_cm: 180, sex: "m", goal_type: "halten", goal_kg: 0, start_weight_kg: 90 });
    html = renderDashboard(await loadDashboardData(env.DB, evening));
    assert.match(html, /Gewicht seit Start/);
    assert.match(html, /Ziel: halten/);
    setProfile({ start_weight_kg: 90 });
    html = renderDashboard(await loadDashboardData(env.DB, evening));
    assert.match(html, /Veränderung seit Start/);
    assert.doesNotMatch(html, /Zielkurs/);
    assert.doesNotMatch(html, /NaN|Infinity|undefined/);
  });
});

console.log("Zugang");

await test("Falsches Webhook-Geheimnis wird abgewiesen", async () => {
  const res = await telegram({ text: "hi" }, { secret: "falsch" });
  assert.equal(res.status, 403);
});

await test("Setup-Seite: falscher Code 403, richtiger Code verbindet", async () => {
  const bad = await worker.fetch(new Request("https://coach.example.workers.dev/setup?code=nope"), env, ctx);
  assert.equal(bad.status, 403);
  const good = await worker.fetch(new Request("https://coach.example.workers.dev/setup?code=geheim123"), env, ctx);
  assert.equal(good.status, 200);
  assert.match(await good.text(), /Fertig/);
});

await test("Setup-Adresse verzeiht Tippfehler (//setup, /Setup, /setup/, Leerzeichen am Code)", async () => {
  for (const variant of ["//setup?code=geheim123", "/Setup?code=geheim123", "/setup/?code=geheim123", "/setup?code=geheim123%20"]) {
    const res = await worker.fetch(new Request(`https://coach.example.workers.dev${variant}`), env, ctx);
    assert.equal(res.status, 200, variant);
    assert.match(await res.text(), /Fertig/, variant);
  }
});

await test("/start mit falschem Code verbindet nicht", async () => {
  await telegram({ text: "/start falsch" });
  assert.match(sent[0].text, /privat/);
  assert.equal(row("SELECT value FROM kv WHERE key='owner_chat_id'"), undefined);
});

await test("Vor dem Verbinden werden normale Nachrichten ignoriert", async () => {
  await telegram({ text: "Hallo?" });
  assert.equal(sent.length, 0);
});

await test("/start mit richtigem Code verbindet und startet das Onboarding", async () => {
  claudeQueue = [[text("Hi, ich bin dein Coach. Was wiegst du aktuell?")]];
  await telegram({ text: "/start geheim123" });
  assert.equal(JSON.parse(row("SELECT value FROM kv WHERE key='owner_chat_id'").value), 42);
  assert.match(sent[0].text, /Was wiegst du/);
  assert.match(claudeRequests[0].system, /onboarding_done":false/);
  assert.match(claudeRequests[0].system, /NOTIZEN ÜBER DEN NUTZER:\n- noch keine/);
  assert.match(claudeRequests[0].system, /"goal_type":null/);
  assert.equal(claudeRequests[0].model, "claude-sonnet-5-6");
});

await test("Fremde Chats werden ignoriert", async () => {
  await telegram({ text: "Hallo" }, { chat: 999 });
  await telegram({ text: "/start geheim123" }, { chat: 999 });
  assert.equal(sent.length, 0);
  assert.equal(JSON.parse(row("SELECT value FROM kv WHERE key='owner_chat_id'").value), 42);
});

console.log("Gespräch");

await test("Onboarding-Antwort: Profil, Gewicht, Pläne und Notiz werden gespeichert", async () => {
  claudeQueue = [
    [
      text("Alles klar, 62 kg. Dein Ziel: 3000 kcal und 125 g Protein am Tag. Training Mo, Mi, Fr um 18 Uhr."),
      tool("update_profile", { name: "Alex", sex: "m", height_cm: 180, goal_type: "zunehmen", goal_kg: 10, goal_deadline: "2027-12-31", strictness: "hart", start_weight_kg: 62, gym: "FitX", training_days: [5, 1, 3, 3], gym_time: "18:00", kcal_target: 3000, protein_target_g: 125, onboarding_done: true }),
      tool("log_weight", { kg: 62 }),
      tool("set_plan", { kind: "training", text: "A: Kniebeuge, Bankdrücken, Rudern\nB: Kreuzheben, Schulterdrücken, Latzug" }),
      tool("set_plan", { kind: "nutrition", text: "3 Mahlzeiten + 2 Shakes, 3000 kcal" }),
      tool("add_note", { text: "Arbeitet meist von 9 bis 18 Uhr." }),
    ],
  ];
  await telegram({ text: "62 kg, FitX, Mo Mi Fr 18 Uhr" });
  const p = profile();
  assert.deepEqual(p.training_days, [1, 3, 5]);
  assert.equal(p.kcal_target, 3000);
  assert.equal(p.onboarding_done, true);
  assert.deepEqual([p.name, p.sex, p.height_cm, p.goal_type, p.goal_kg, p.goal_deadline, p.strictness], ["Alex", "m", 180, "zunehmen", 10, "2027-12-31", "hart"]);
  assert.equal(p.gym_time, "18:00");
  assert.equal(p.bedtime, null, "nicht genannte Felder behalten ihren Standardwert");
  assert.equal(row("SELECT kg FROM weights").kg, 62);
  assert.match(JSON.parse(row("SELECT value FROM kv WHERE key='plan_training'").value), /Kniebeuge/);
  assert.deepEqual(JSON.parse(row("SELECT value FROM kv WHERE key='notes'").value), ["Arbeitet meist von 9 bis 18 Uhr."]);
  assert.equal(claudeRequests.length, 1, "Text plus Schreib-Werkzeuge brauchen keinen zweiten Aufruf");
  // Antwort plus zwei Pläne als eigene Nachrichten, Tastatur nur an der letzten
  assert.equal(sent.length, 3);
  assert.match(sent[1].text, /^DEIN TRAININGSPLAN\n\nA: Kniebeuge/);
  assert.match(sent[2].text, /^DEIN ERNÄHRUNGSPLAN/);
  assert.deepEqual(sent.map((m) => Boolean(m.reply_markup)), [false, false, true]);
});

await test("Zielwerte berechnen: Ergebnis geht an Claude zurück und wird gespeichert", async () => {
  claudeQueue = [
    [tool("calculate_targets", { weight_kg: 62, age: 23, activity_level: "sitzend", training_days_per_week: 3 })],
    [text("Dein Ziel: 2650 kcal, 110 g Protein, 60 g Fett, 420 g Kohlenhydrate. Weiter mit dem Trainingsplan?"), tool("suggest_buttons", { labels: ["Weiter", "Erst eine Frage"] })],
  ];
  await telegram({ text: "23 Jahre, Bürojob" });
  assert.equal(claudeRequests.length, 2);
  const result = JSON.parse(claudeRequests[1].messages.at(-1).content[0].content);
  assert.equal(result.kcal_target, 2650);
  assert.equal(result.erhaltung_kcal, 2250);
  const p = profile();
  assert.deepEqual([p.kcal_target, p.protein_target_g, p.fat_target_g, p.carbs_target_g, p.age, p.activity_level], [2650, 110, 60, 420, 23, "sitzend"]);
  // Der neue Stand steht in der zweiten Runde schon im Kontext
  assert.match(claudeRequests[1].system, /TAGESZIEL: 2650 kcal, 110 g Protein/);
  // Antwort-Buttons hängen an der Nachricht
  assert.deepEqual(sent[0].reply_markup.keyboard, [[{ text: "Weiter" }, { text: "Erst eine Frage" }]]);
  // Für die folgenden Tests wieder das Ziel aus dem Onboarding setzen
  env.DB.db.prepare("UPDATE kv SET value = ? WHERE key='profile'").run(JSON.stringify({ ...p, kcal_target: 3000, protein_target_g: 125 }));
});

await test("Ungültige Angaben bei den Zielwerten werden abgelehnt", async () => {
  claudeQueue = [[tool("calculate_targets", { weight_kg: 62, age: 230, activity_level: "sitzend" })], [text("Wie alt bist du genau?")]];
  await telegram({ text: "rechne nochmal" });
  assert.match(claudeRequests[1].messages.at(-1).content[0].content, /Ungültiges Alter/);
  assert.equal(profile().kcal_target, 3000);
});

await test("Essensfoto: Bild geht an Claude, Mahlzeit wird eingetragen", async () => {
  claudeQueue = [[text("Hähnchen mit Reis, grob 750 kcal und 50 g Protein. Stand: 750 von 3000."), tool("log_meal", { description: "Hähnchen mit Reis", kcal: 750, protein_g: 50, carbs_g: 80, fat_g: 20 })]];
  await telegram({ photo: [{ file_id: "s", width: 90, height: 67 }, { file_id: "m", width: 800, height: 600 }] });
  const last = claudeRequests[0].messages.at(-1);
  const image = last.content.find((b) => b.type === "image");
  assert.equal(image.source.media_type, "image/jpeg");
  assert.equal(Buffer.from(image.source.data, "base64").length, 70000, "Foto kommt vollständig an");
  assert.equal(last.content.at(-1).text, "(Foto ohne Text)");
  const meal = row("SELECT * FROM meals");
  assert.equal(meal.kcal, 750);
  assert.equal(meal.day, berlinNow().day);
  // Der Verlauf enthält kein Bild, nur einen Vermerk.
  assert.match(row("SELECT content FROM messages WHERE role='user' ORDER BY id DESC LIMIT 1").content, /Foto geschickt/);
});

await test("Der Tagesstand steht beim nächsten Mal im Kontext", async () => {
  claudeQueue = [[text("Noch 2250 kcal offen.")]];
  await telegram({ text: "Wie viel fehlt mir noch?" });
  const sys = claudeRequests[0].system;
  assert.match(sys, /SUMME HEUTE: 750 kcal, 50 g Protein/);
  assert.match(sys, /OFFEN: 2250 kcal, 75 g Protein/);
  assert.match(sys, /Hähnchen mit Reis \| 750 \| 50/);
  assert.match(sys, /Kniebeuge/);
});

await test("Korrektur: alter Eintrag wird gelöscht, neuer eingetragen", async () => {
  const id = row("SELECT id FROM meals").id;
  claudeQueue = [[text("Korrigiert auf 900 kcal."), tool("delete_meal", { id }), tool("log_meal", { description: "Hähnchen mit Reis, große Portion", kcal: 900, protein_g: 60 })]];
  await telegram({ text: "Das war eine doppelte Portion" });
  const meals = rows("SELECT kcal FROM meals");
  assert.deepEqual(meals.map((m) => m.kcal), [900]);
});

await test("Training wird eingetragen", async () => {
  claudeQueue = [[text("Stark. Nächstes Mal 42,5 kg bei der Kniebeuge."), tool("log_workout", { title: "Ganzkörper A", exercises: [{ name: "Kniebeuge", detail: "3x8 mit 40 kg" }] })]];
  await telegram({ text: "Training fertig: Kniebeuge 3x8 40kg" });
  assert.equal(row("SELECT title FROM workouts").title, "Ganzkörper A");
});

await test("Rezept speichern und später wieder laden (zwei Runden)", async () => {
  claudeQueue = [[text("Gespeichert: Erdnuss-Hähnchen-Bowl."), tool("save_recipe", { title: "Erdnuss-Hähnchen-Bowl", kcal: 950, protein_g: 55, ingredients: "Reis, Hähnchen, Erdnussmus", steps: "Reis kochen. Hähnchen braten. Soße rühren." })]];
  await telegram({ text: "Speicher das Rezept" });
  const id = row("SELECT id FROM recipes").id;

  claudeQueue = [[tool("get_recipe", { id })], [text("Hier ist es: Reis kochen, Hähnchen braten, Soße rühren.")]];
  sent.length = 0;
  claudeRequests.length = 0;
  await telegram({ text: "Wie ging die Bowl nochmal?" });
  assert.equal(claudeRequests.length, 2);
  const toolResult = claudeRequests[1].messages.at(-1).content[0];
  assert.equal(toolResult.type, "tool_result");
  assert.match(toolResult.content, /Erdnussmus/);
  assert.match(sent[0].text, /Hier ist es/);
});

await test("Ungültige Werte werden abgelehnt und Claude bekommt den Fehler zurück", async () => {
  claudeQueue = [[text("Trage ein."), tool("log_weight", { kg: 620 })], [text("Das kann nicht stimmen, meinst du 62,0 kg?")]];
  await telegram({ text: "620" });
  assert.equal(rows("SELECT * FROM weights").length, 1);
  assert.match(claudeRequests[1].messages.at(-1).content[0].content, /Ungültiges Gewicht/);
  assert.match(sent[0].text, /62,0 kg\?/);
});

await test("Doppelt zugestellte Nachricht wird nur einmal verarbeitet", async () => {
  claudeQueue = [[text("Einmal reicht.")]];
  await telegram({ text: "Test" }, { id: 5555 });
  await telegram({ text: "Test" }, { id: 5555 });
  assert.equal(sent.length, 1);
});

await test("Menü-Buttons Status und Plan antworten ohne KI-Aufruf, die anderen gehen an den Coach", async () => {
  await telegram({ text: MENU.status });
  await telegram({ text: MENU.plan });
  assert.match(sent[0].text, /Kalorien: 900 von 3000/);
  assert.match(sent[1].text, /TRAININGSPLAN/);
  assert.equal(claudeRequests.length, 0);
  assert.deepEqual(sent[0].reply_markup.keyboard[0].map((b) => b.text), [MENU.status, MENU.plan], "Menü bleibt sichtbar");
  claudeQueue = [[text("Noch 2100 kcal offen: Mach dir die Erdnuss-Bowl.")]];
  await telegram({ text: MENU.food });
  assert.equal(claudeRequests.length, 1);
  assert.equal(claudeRequests[0].messages.at(-1).content.at(-1).text, MENU.food);
});

await test("Überarbeiteter Plan kommt als eigene Nachricht, die Antwort bleibt kurz", async () => {
  claudeQueue = [[text("Ich habe Kreuzheben durch Hip Thrust ersetzt, das schont deinen Rücken."), tool("set_plan", { kind: "training", text: "A: Kniebeuge, Bankdrücken, Rudern\nB: Hip Thrust, Schulterdrücken, Latzug" }), tool("suggest_buttons", { labels: ["Passt so", "Noch was ändern"] })]];
  await telegram({ text: "Kreuzheben tut im Rücken weh" });
  assert.equal(sent.length, 2);
  assert.equal(sent[0].reply_markup, undefined);
  assert.match(sent[1].text, /Hip Thrust/);
  assert.deepEqual(sent[1].reply_markup.keyboard, [[{ text: "Passt so" }, { text: "Noch was ändern" }]]);
});

await test("/status, /plan und /hilfe antworten ohne KI-Aufruf", async () => {
  await telegram({ text: "/status" });
  await telegram({ text: "/plan" });
  await telegram({ text: "/hilfe" });
  assert.match(sent[0].text, /Kalorien: 900 von 3000 \(30 %\)/);
  assert.match(sent[0].text, /Start 62 kg, Ziel 72 kg/);
  assert.match(sent[0].text, /Training diese Woche: 1 von 3/);
  assert.match(sent[1].text, /Kniebeuge/);
  assert.match(sent[2].text, /Foto vom Essen/);
  assert.equal(claudeRequests.length, 0);
});

await test("Sprachnachricht: klare Ansage statt Stille", async () => {
  await telegram({ voice: { file_id: "v" } });
  assert.match(sent[0].text, /Sprachnachrichten/);
});

await test("Fehler der Claude-API landet als verständliche Nachricht im Chat", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => (String(url).includes("anthropic") ? new Response("overloaded", { status: 529 }) : realFetch(url, init));
  const res = await telegram({ text: "Bist du da?" });
  globalThis.fetch = realFetch;
  assert.equal(res.status, 200, "Telegram bekommt trotzdem ok");
  assert.match(sent[0].text, /Technisches Problem/);
});

console.log("Premium-Bausteine");

const today = berlinNow().day;

await test("Schlaf: wird eingetragen, steht danach in Kennzahlen und Kontext", async () => {
  claudeQueue = [[text("6,5 Stunden, geht so. Heute Training mit etwas Luft nach oben."), tool("log_sleep", { hours: 6.5, quality: 3 })]];
  await telegram({ text: "Geht so" });
  assert.deepEqual({ ...row("SELECT day, hours, quality FROM sleep") }, { day: today, hours: 6.5, quality: 3 });
  claudeQueue = [[text("Dein Schnitt liegt bei 6,5 Stunden.")]];
  await telegram({ text: "Wie ist mein Schlaf?" });
  const sys = claudeRequests.at(-1).system;
  assert.match(sys, /Schlaf: Durchschnitt 6,5 Stunden über 1 eingetragene Nächte der letzten 7 Tage, davon 1 unter 7 Stunden\. Letzte Nacht: 6,5 Stunden/);
  assert.ok(sys.includes(`- ${today} | 6,5 | 3`));
  // Ein neuer Wert für dieselbe Nacht ersetzt den alten, Unsinn wird abgelehnt
  claudeQueue = [[text("Korrigiert."), tool("log_sleep", { hours: 7.5, quality: 4 })]];
  await telegram({ text: "Waren doch 7,5" });
  assert.equal(rows("SELECT * FROM sleep").length, 1);
  assert.equal(row("SELECT hours FROM sleep").hours, 7.5);
  claudeQueue = [[text("Trage ein."), tool("log_sleep", { hours: 30 })], [text("30 Stunden kann nicht sein.")]];
  await telegram({ text: "30" });
  assert.match(claudeRequests.at(-1).messages.at(-1).content[0].content, /Ungültige Schlafdauer/);
});

await test("Körper-Check: Maße und Foto werden gespeichert, das frühere Foto geht als Bild an Claude", async () => {
  env.DB.db.prepare("INSERT INTO body_checks (day, measurements, photo_file_id, photo_note, ts) VALUES ('2026-12-01', '{\"chest_cm\":91,\"arm_cm\":29.5}', 'altes-foto', 'Ausgangsfoto', 'x')").run();
  const mealsBefore = rows("SELECT id FROM meals").length;
  claudeQueue = [
    [tool("get_last_progress_photo", {})],
    [
      text("Brust +1 cm, Oberarm +0,5 cm bei gleicher Taille: Das ist Aufbau an der richtigen Stelle."),
      tool("save_body_check", { chest_cm: 92, arm_cm: 30, waist_cm: 76, thigh_cm: 52, save_photo: true, photo_note: "Frontal, entspannt. Schultern wirken etwas breiter." }),
    ],
  ];
  await telegram({ photo: [{ file_id: "s", width: 90, height: 67 }, { file_id: "neues-foto", width: 800, height: 600 }], caption: "Körper-Check: Brust 92, Oberarm 30, Taille 76, Oberschenkel 52" });
  const result = claudeRequests[1].messages.at(-1).content[0];
  assert.equal(result.type, "tool_result");
  assert.ok(Array.isArray(result.content), "Ergebnis mit Bild");
  assert.equal(result.content[1].type, "image");
  assert.equal(Buffer.from(result.content[1].source.data, "base64").length, 70000);
  const info = JSON.parse(result.content[0].text);
  assert.deepEqual([info.vorhanden, info.datum, info.notiz_damals], [true, "2026-12-01", "Ausgangsfoto"]);
  assert.ok(!("__image" in info), "die Bilddaten stehen nicht doppelt im Text");
  const saved = row("SELECT * FROM body_checks WHERE day = ?", today);
  assert.deepEqual(JSON.parse(saved.measurements), { chest_cm: 92, arm_cm: 30, waist_cm: 76, thigh_cm: 52 });
  assert.equal(saved.photo_file_id, "neues-foto");
  assert.equal(rows("SELECT id FROM meals").length, mealsBefore, "ein Fortschrittsfoto wird nicht als Mahlzeit eingetragen");
  // Nachtragen ergänzt, statt zu überschreiben. Unplausible Werte werden abgelehnt.
  claudeQueue = [[text("Oberschenkel korrigiert."), tool("save_body_check", { thigh_cm: 53 })]];
  await telegram({ text: "Oberschenkel waren 53" });
  const again = row("SELECT * FROM body_checks WHERE day = ?", today);
  assert.deepEqual(JSON.parse(again.measurements), { chest_cm: 92, arm_cm: 30, waist_cm: 76, thigh_cm: 53 });
  assert.equal(again.photo_file_id, "neues-foto");
  claudeQueue = [[text("Trage ein."), tool("save_body_check", { waist_cm: 760 })], [text("760 cm stimmt nicht, meinst du 76?")]];
  await telegram({ text: "Taille 760" });
  assert.match(claudeRequests.at(-1).messages.at(-1).content[0].content, /Unplausibler Wert für Taille/);
});

await test("Körper-Check ohne früheres Foto: klare Auskunft statt Fehler", async () => {
  env.DB.db.prepare("UPDATE body_checks SET photo_file_id = NULL WHERE day = '2026-12-01'").run();
  claudeQueue = [[tool("get_last_progress_photo", {})], [text("Das ist dein Ausgangsfoto.")]];
  await telegram({ text: "Vergleich bitte" });
  const info = JSON.parse(claudeRequests[1].messages.at(-1).content[0].content);
  assert.equal(info.vorhanden, false);
  env.DB.db.prepare("UPDATE body_checks SET photo_file_id = 'altes-foto' WHERE day = '2026-12-01'").run();
});

await test("Befinden: fünf Werte pro Woche, ungültige werden abgelehnt", async () => {
  claudeQueue = [[text("Energie gut, Hunger niedrig: Wir machen das Frühstück flüssig."), tool("log_wellbeing", { energy: 4, hunger: 2, digestion: 4, stress: 3, motivation: 5, note: "wenig Appetit morgens" })]];
  await telegram({ text: "4 2 4 3 5" });
  const w = row("SELECT * FROM wellbeing");
  assert.equal(w.week, mondayOf(today, berlinNow().weekday));
  assert.deepEqual([w.energy, w.hunger, w.digestion, w.stress, w.motivation], [4, 2, 4, 3, 5]);
  claudeQueue = [[text("Trage ein."), tool("log_wellbeing", { energy: 9, hunger: 2, digestion: 4, stress: 3, motivation: 5 })], [text("Bitte 1 bis 5.")]];
  await telegram({ text: "9 2 4 3 5" });
  assert.match(claudeRequests.at(-1).messages.at(-1).content[0].content, /energy muss zwischen 1 und 5/);
  assert.match(claudeRequests.at(-1).system, /Befinden diese Woche: eingetragen/);
});

await test("Wenn-dann-Pläne: anlegen, im Kontext sehen, löschen", async () => {
  claudeQueue = [[text("Zwei Pläne stehen."), tool("save_if_then_plan", { situation: "ich um 13 Uhr noch nichts gegessen habe", plan: "trinke ich sofort den Standard-Shake" }), tool("save_if_then_plan", { situation: "ich nach der Arbeit keine Lust aufs Gym habe", plan: "mache ich die 20-Minuten-Version" })]];
  await telegram({ text: "Lass uns Wenn-dann-Pläne machen" });
  claudeQueue = [[text("Gelöscht."), tool("delete_if_then_plan", { number: 1 })]];
  await telegram({ text: "Den ersten brauche ich nicht" });
  assert.match(claudeRequests.at(-1).system, /- 1 \| Wenn ich um 13 Uhr noch nichts gegessen habe, dann trinke ich sofort den Standard-Shake/);
  const plans = JSON.parse(row("SELECT value FROM kv WHERE key='if_then'").value);
  assert.deepEqual(plans.map((p) => p.plan), ["mache ich die 20-Minuten-Version"]);
});

await test("Plan-Zyklen: Blockzähler, Blockwoche und Kraftwerte", async () => {
  const meta1 = JSON.parse(row("SELECT value FROM kv WHERE key='plan_training_meta'").value);
  assert.deepEqual(meta1, { block: 1, started: today, weeks: 6 }, "der erste gespeicherte Plan startet Block 1, Korrekturen zählen nicht hoch");
  // Wochenrechnung
  const at = (d) => berlinNow(new Date(`${d}T11:00:00Z`));
  assert.equal((await blockInfo(env.DB, at(addDays(today, 6)))).week, 1);
  assert.equal((await blockInfo(env.DB, at(addDays(today, 7)))).week, 2);
  const w6 = await blockInfo(env.DB, at(addDays(today, 35)));
  assert.deepEqual([w6.week, w6.lastWeek, w6.over], [6, true, false]);
  assert.equal((await blockInfo(env.DB, at(addDays(today, 42)))).over, true);
  // Neuer Block
  claudeQueue = [[text("Block 2 steht: 5 Wochen, Kniebeuge jetzt 6 bis 8 Wiederholungen."), tool("set_plan", { kind: "training", text: "Block 2\nA: Kniebeuge 3x6-8, Bankdrücken, Rudern\nB: Hip Thrust, Schulterdrücken, Latzug", new_block: true, block_weeks: 5 })]];
  await telegram({ text: "Neuer Block bitte" });
  assert.deepEqual(JSON.parse(row("SELECT value FROM kv WHERE key='plan_training_meta'").value), { block: 2, started: today, weeks: 5 });
  // Kraftwerte: bester Satz als Zahl, unbekannte Felder fallen weg
  claudeQueue = [[text("Eingetragen."), tool("log_workout", { title: "Ganzkörper A", exercises: [{ name: "Kniebeuge", detail: "3x8 mit 45 kg", top_kg: 45, top_reps: 8, hack: "x" }, { name: "Plank", detail: "3x40 s" }] })]];
  await telegram({ text: "Kniebeuge 3x8 45, Plank 3x40s" });
  const ex = JSON.parse(row("SELECT exercises FROM workouts ORDER BY id DESC LIMIT 1").exercises);
  assert.deepEqual(ex, [{ name: "Kniebeuge", detail: "3x8 mit 45 kg", top_kg: 45, top_reps: 8 }, { name: "Plank", detail: "3x40 s" }]);
  claudeQueue = [[text("Block 2, Woche 1.")]];
  await telegram({ text: "Wo stehe ich?" });
  assert.match(claudeRequests.at(-1).system, /Trainingsblock 2: Woche 1 von 5/);
  assert.match(claudeRequests.at(-1).system, /Kniebeuge: 3x8 mit 45 kg \[bester Satz 45 kg x 8\]/);
});

console.log("Dashboard");

await test("Dashboard: ohne oder mit falschem Schlüssel kein Zugriff", async () => {
  for (const q of ["", "?k=falsch", "?k=geheim123", `?k=${"0".repeat(40)}`]) {
    const res = await worker.fetch(new Request(`https://coach.example.workers.dev/dashboard${q}`), env, ctx);
    assert.equal(res.status, 403, q);
    assert.doesNotMatch(await res.text(), /Hähnchen|kcal/);
  }
});

await test("Dashboard: mit richtigem Schlüssel kommt die Seite mit den echten Daten", async () => {
  const key = await dashboardKey(env);
  assert.match(key, /^[0-9a-f]{40}$/);
  assert.ok(!key.includes("geheim123"), "der Setup-Code steht nicht im Link");
  assert.equal(key, await dashboardKey({ SETUP_CODE: " geheim123 " }), "gleicher Code ergibt gleichen Schlüssel");
  assert.notEqual(key, await dashboardKey({ SETUP_CODE: "anders" }));

  const res = await worker.fetch(new Request(`https://coach.example.workers.dev/dashboard?k=${key}`), env, ctx);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "no-store");
  const html = await res.text();
  assert.match(html, /Hähnchen mit Reis, große Portion/);
  assert.match(html, /Kalorien heute/);
  assert.match(html, /Erdnuss-Hähnchen-Bowl/);
  assert.match(html, /Hip Thrust/, "aktueller Trainingsplan");
  assert.match(html, /Ganzkörper A/);
  // Premium-Bausteine
  assert.match(html, /7,5 h, erholt/, "Schlaf der letzten Nacht");
  assert.match(html, /Schlaf in Stunden, letzte 14 Nächte/);
  assert.match(html, /<strong>92 cm<\/strong><br>\+1 cm seit 01\.12\./, "Brust: neuester Wert und Veränderung");
  assert.match(html, /<strong>53 cm<\/strong><br>erster Wert/, "Oberschenkel hat erst einen Wert");
  assert.match(html, /Energie<\/span>.*4 von 5/s);
  assert.match(html, /Wenn ich nach der Arbeit keine Lust aufs Gym habe, dann mache ich die 20-Minuten-Version\./);
  assert.match(html, /Trainingsblock 2, Woche 1 von 5/);
  assert.doesNotMatch(html, /NaN|Infinity|undefined/);
});

await test("Dashboard: Schlafdiagramm und Kraftverlauf", async () => {
  const nights = Array.from({ length: 14 }, (_, i) => ({ day: addDays("2027-01-02", i), hours: i % 6 === 0 ? 0 : 6 + (i % 4) * 0.5, quality: i % 6 === 0 ? null : 3 }));
  const chart = sleepChart(nights);
  assert.doesNotMatch(chart, /NaN|Infinity|undefined/);
  assert.match(chart, /Minimum<tspan[^>]*>7 h/);
  assert.match(sleepChart(nights.map((n) => ({ ...n, hours: 0 }))), /Noch kein Schlaf eingetragen/);
  assert.match(strengthRows([]), /zweimal mit Gewicht eingetragen/);
  const rowsHtml = strengthRows([
    { name: "Kniebeuge", points: [{ day: "2027-01-04", kg: 40, reps: 10 }, { day: "2027-01-11", kg: 45, reps: 8 }, { day: "2027-01-18", kg: 47.5, reps: 8 }] },
    { name: "Plank <i>", points: [{ day: "2027-01-04", kg: 0, reps: null }, { day: "2027-01-11", kg: 0, reps: null }] },
  ]);
  assert.match(rowsHtml, /<strong>47,5 kg<\/strong> × 8<br>\+7,5 kg seit 04\.01\./);
  assert.match(rowsHtml, /unverändert/);
  assert.ok(rowsHtml.includes("Plank &lt;i&gt;"));
  assert.doesNotMatch(rowsHtml, /NaN|Infinity|undefined/);
});

await test("Dashboard: Texte aus der Datenbank werden entschärft (kein eingeschleustes HTML)", async () => {
  env.DB.db.prepare("INSERT INTO meals (ts, day, time, description, kcal, protein_g) VALUES ('z', ?, '23:59', '<script>alert(1)</script>', 1, 0)").run(berlinNow().day);
  const res = await worker.fetch(new Request(`https://coach.example.workers.dev/dashboard?k=${await dashboardKey(env)}`), env, ctx);
  const html = await res.text();
  assert.ok(!html.includes("<script>alert(1)</script>"));
  assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
  env.DB.db.prepare("DELETE FROM meals WHERE ts = 'z'").run();
});

await test("Dashboard: Diagramme kommen mit wenig und mit vielen Daten zurecht", async () => {
  const p = { ...DEFAULT_PROFILE, start_weight_kg: 62 };
  assert.match(weightChart([], p, "2027-01-15"), /Noch kein Gewicht/);
  const one = weightChart([{ day: "2027-01-15", kg: 62 }], p, "2027-01-15");
  assert.match(one, /<svg/);
  assert.doesNotMatch(one, /NaN|Infinity|undefined/);
  const many = weightChart(Array.from({ length: 60 }, (_, i) => ({ day: addDays("2027-01-01", i * 3), kg: 62 + i * 0.12 })), p, "2027-06-30");
  assert.doesNotMatch(many, /NaN|Infinity|undefined/);
  const days = Array.from({ length: 14 }, (_, i) => ({ day: addDays("2027-01-02", i), kcal: i % 5 === 0 ? 0 : 2000 + i * 60, protein: 100 }));
  const bars = kcalChart(days, 2650, "2027-01-15");
  assert.doesNotMatch(bars, /NaN|Infinity|undefined/);
  assert.match(bars, /Ziel<tspan[^>]*>2\.650/);
  assert.match(kcalChart(days.map((d) => ({ ...d, kcal: 0 })), 2650, "2027-01-15"), /noch nichts eingetragen/);
  assert.doesNotMatch(kcalChart(days, null, "2027-01-15"), /NaN|Infinity|undefined|class="ref"/);
});

await test("Dashboard: der Tagesbogen stimmt bei 0, halb, über Ziel und ohne Ziel", async () => {
  const none = arcGauge(0, 2650);
  assert.doesNotMatch(none, /g-value/, "bei 0 kcal wird kein Bogen gefüllt");
  const half = arcGauge(1325, 2650);
  assert.match(half, /g-value/);
  assert.match(half, /50 Prozent/);
  // Halb gefüllt endet der Bogen genau oben in der Mitte (x = 150)
  assert.match(half, /class="g-value" d="M[\d.]+,[\d.]+ A118,118 0 0 1 150,28"/);
  const over = arcGauge(4000, 2650);
  assert.match(over, /100 Prozent/, "über dem Ziel bleibt der Bogen bei voll");
  const noTarget = arcGauge(900, null);
  assert.match(noTarget, /noch kein Tagesziel/);
  for (const g of [none, half, over, noTarget]) assert.doesNotMatch(g, /NaN|Infinity|undefined/);
});

await test("Dashboard-Button: steht im Menü und öffnet den geschützten Link", async () => {
  await telegram({ text: "/status" });
  const rows = sent[0].reply_markup.keyboard;
  const button = rows.at(-1)[0];
  assert.equal(button.text, MENU.dashboard);
  assert.equal(button.web_app.url, `https://coach.example.workers.dev/dashboard?k=${await dashboardKey(env)}`);
  assert.equal(JSON.parse(row("SELECT value FROM kv WHERE key='dashboard_url'").value), button.web_app.url);
  await telegram({ text: "/dashboard" });
  assert.ok(sent[1].text.includes(button.web_app.url));
});

await test("Lehnt Telegram die Tastatur ab, kommt die Nachricht trotzdem an", async () => {
  const realFetch = globalThis.fetch;
  let rejected = 0;
  globalThis.fetch = async (url, init) => {
    if (String(url).endsWith("/sendMessage") && JSON.parse(init.body).reply_markup) {
      rejected++;
      return new Response(JSON.stringify({ ok: false, description: "Bad Request: BUTTON_TYPE_INVALID" }), { status: 400 });
    }
    return realFetch(url, init);
  };
  await telegram({ text: "/hilfe" });
  globalThis.fetch = realFetch;
  assert.equal(rejected, 1);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].reply_markup, undefined);
});

console.log("Check-ins");

// Frische Datenbank-Zeit: Wir simulieren feste Zeitpunkte.
const at = (isoUtc) => new Date(isoUtc);
const clearMealsAndWorkouts = () => {
  env.DB.db.exec("DELETE FROM meals; DELETE FROM workouts;");
};

await test("Vor 8 Uhr kommt nichts", async () => {
  assert.equal(await runCheckins(env, at("2027-01-04T06:30:00Z")), null); // Mo 07:30
  assert.equal(sent.length, 0);
});

await test("Montag 08:00: Morgen-Check-in, aber nur einmal", async () => {
  claudeQueue = [[text("Guten Morgen. Heute 3000 kcal und Training um 18 Uhr.")]];
  assert.equal(await runCheckins(env, at("2027-01-04T07:00:00Z")), "morning");
  assert.equal(await runCheckins(env, at("2027-01-04T07:15:00Z")), null);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].chat_id, 42);
  assert.match(claudeRequests[0].messages.at(-1).content.at(-1).text, /AUTOMATISCHER CHECK-IN: morning/);
  assert.match(claudeRequests[0].system, /HEUTE TRAININGSTAG: ja/);
  assert.equal(sent[0].reply_markup.keyboard.at(-1)[0].text, MENU.dashboard, "auch Check-ins zeigen den Dashboard-Button");
});

await test("Mittags ohne Eintrag: Nachhaken. Mit Eintrag: Ruhe", async () => {
  clearMealsAndWorkouts();
  claudeQueue = [[text("Es ist 13:30 und ich sehe noch nichts. Was hast du gegessen?")]];
  assert.equal(await runCheckins(env, at("2027-01-04T12:30:00Z")), "lunch_nudge");

  env.DB.db.prepare("INSERT INTO meals (ts, day, time, description, kcal, protein_g) VALUES ('x','2027-01-05','12:00','Nudeln',800,30)").run();
  assert.equal(await runCheckins(env, at("2027-01-05T12:30:00Z")), null); // Di 13:30, schon gegessen
});

await test("Trainingstag: Erinnerung 60 Minuten vorher, abends Kontrolle, später Kalorien-Anstoß", async () => {
  claudeQueue = [[text("In einer Stunde Training: Ganzkörper A.")]];
  assert.equal(await runCheckins(env, at("2027-01-04T16:00:00Z")), "gym_reminder"); // 17:00
  claudeQueue = [[text("Stand: 0 von 3000 kcal.")]];
  assert.equal(await runCheckins(env, at("2027-01-04T19:00:00Z")), "evening"); // 20:00
  claudeQueue = [[text("Warst du im Gym?")]];
  assert.equal(await runCheckins(env, at("2027-01-04T20:30:00Z")), "gym_check"); // 21:30
  claudeQueue = [[text("Letzter Anstoß: Shake.")]];
  assert.equal(await runCheckins(env, at("2027-01-04T21:00:00Z")), "late_push"); // 22:00
  assert.equal(await runCheckins(env, at("2027-01-04T21:15:00Z")), null);
});

await test("Kein Trainingstag (Dienstag): keine Gym-Nachrichten", async () => {
  assert.equal(await runCheckins(env, at("2027-01-05T16:00:00Z")), null); // Di 17:00
  assert.equal(await runCheckins(env, at("2027-01-05T20:30:00Z")), null); // Di 21:30
});

await test("Sonntag: wiegen, nachhaken, Wochenauswertung", async () => {
  claudeQueue = [[text("Guten Morgen.")]];
  assert.equal(await runCheckins(env, at("2027-01-10T07:00:00Z")), "morning"); // So 08:00
  claudeQueue = [[text("Ab auf die Waage.")]];
  assert.equal(await runCheckins(env, at("2027-01-10T07:30:00Z")), "weigh_in"); // 08:30
  claudeQueue = [[text("Dein Gewicht fehlt noch.")]];
  assert.equal(await runCheckins(env, at("2027-01-10T16:00:00Z")), "weigh_nudge"); // 17:00
  claudeQueue = [[text("Wochenauswertung: Ziel angepasst auf 3200."), tool("update_profile", { kcal_target: 3200 })]];
  assert.equal(await runCheckins(env, at("2027-01-10T18:00:00Z")), "weekly_review"); // 19:00
  assert.equal(profile().kcal_target, 3200);
});

await test("Funkstille über 36 Stunden: hartes Nachhaken um 12 Uhr", async () => {
  env.DB.db.prepare("UPDATE messages SET ts = '2027-01-10T08:00:00.000Z' WHERE role='user' AND kind='chat'").run();
  claudeQueue = [[text("Zwei Tage Funkstille. Genau so ist es die letzten Male gescheitert.")]];
  assert.equal(await runCheckins(env, at("2027-01-12T11:00:00Z")), "silence"); // Di 12:00
  assert.match(claudeRequests[0].messages.at(-1).content.at(-1).text, /seit rund 51 Stunden/);
});

const lastPrompt = () => claudeRequests.at(-1).messages.at(-1).content.at(-1).text;

await test("Körper-Check: sonntags um 09:15, aber nur wenn er fällig ist", async () => {
  claudeQueue = [[text("Ab auf die Waage.")]];
  assert.equal(await runCheckins(env, at("2027-01-24T07:30:00Z")), "weigh_in"); // So 08:30
  claudeQueue = [[text("Heute ist Körper-Check: vier Maße und ein Foto bitte.")]];
  assert.equal(await runCheckins(env, at("2027-01-24T08:15:00Z")), "body_check"); // So 09:15, letzter Check vor über 14 Tagen
  assert.match(lastPrompt(), /Körper-Check ist fällig/);
  env.DB.db.prepare("INSERT INTO body_checks (day, measurements, ts) VALUES ('2027-01-24', '{\"chest_cm\":93}', 'x')").run();
  claudeQueue = [[text("Ab auf die Waage.")]];
  assert.equal(await runCheckins(env, at("2027-01-31T07:30:00Z")), "weigh_in");
  assert.equal(await runCheckins(env, at("2027-01-31T08:15:00Z")), null, "7 Tage nach dem letzten Check ist keiner fällig");
});

await test("Wochen-Check: fragt erst das Befinden ab, mit Befinden kommt die Auswertung samt Block-Hinweis", async () => {
  claudeQueue = [[text("Bevor ich auswerte: Wie war deine Woche von 1 bis 5?")]];
  assert.equal(await runCheckins(env, at("2027-01-24T18:00:00Z")), "weekly_review"); // So 19:00
  assert.match(lastPrompt(), /Das Befinden dieser Woche fehlt noch/);
  env.DB.db.prepare("INSERT INTO wellbeing (week, energy, hunger, digestion, stress, motivation, ts) VALUES ('2027-01-25', 4, 3, 4, 3, 4, 'x')").run();
  // Block 2 mit 5 Wochen wurde im Test oben "heute" gestartet. Am 31.01. ist er je nach Startdatum in der letzten Woche oder abgelaufen.
  const block = await blockInfo(env.DB, berlinNow(at("2027-01-31T18:00:00Z")));
  claudeQueue = [[text("Deine Woche: +0,3 kg, Schlaf 7,2 Stunden, 3 von 3 Trainings.")]];
  assert.equal(await runCheckins(env, at("2027-01-31T18:00:00Z")), "weekly_review");
  assert.match(lastPrompt(), /^\[AUTOMATISCHER CHECK-IN: weekly_review\] Wochenauswertung: /);
  assert.match(lastPrompt(), /Schlaf, Befinden/);
  if (block.over) assert.match(lastPrompt(), /ist abgelaufen/);
  else if (block.lastWeek) assert.match(lastPrompt(), /letzte Woche von Trainingsblock 2/);
  assert.match(claudeRequests.at(-1).system, /2027-01-25 \| 4 \| 3 \| 4 \| 3 \| 4/);
});

await test("Morgens wird nach dem Schlaf gefragt, solange er für heute fehlt", async () => {
  claudeQueue = [[text("Guten Morgen. Wie lange hast du geschlafen?"), tool("suggest_buttons", { labels: ["Unter 6 h", "6 bis 7 h", "7 bis 8 h", "Über 8 h"] })]];
  assert.equal(await runCheckins(env, at("2027-02-03T07:00:00Z")), "morning"); // Mi 08:00
  assert.match(lastPrompt(), /Frag am Ende nach dem Schlaf der letzten Nacht/);
  assert.deepEqual(sent[0].reply_markup.keyboard.flat().map((b) => b.text), ["Unter 6 h", "6 bis 7 h", "7 bis 8 h", "Über 8 h"]);
  env.DB.db.prepare("INSERT INTO sleep (day, hours, quality, ts) VALUES ('2027-02-04', 7.5, 4, 'x')").run();
  claudeQueue = [[text("Guten Morgen.")]];
  assert.equal(await runCheckins(env, at("2027-02-04T07:00:00Z")), "morning");
  assert.doesNotMatch(lastPrompt(), /Schlaf der letzten Nacht/);
});

await test("Abend-Erinnerung nur bei zu wenig Schlaf und bekannter Schlafenszeit", async () => {
  // Di 09.02., kein Trainingstag. Schlafenszeit 23:00, also Erinnerung ab 22:15.
  const setProfile = (patch) => env.DB.db.prepare("UPDATE kv SET value = ? WHERE key='profile'").run(JSON.stringify({ ...profile(), ...patch }));
  setProfile({ bedtime: "23:00" });
  for (const d of ["2027-02-07", "2027-02-08", "2027-02-09"]) env.DB.db.prepare("INSERT INTO sleep (day, hours, quality, ts) VALUES (?, 6, 2, 'x')").run(d);
  claudeQueue = [[text("Letzter Anstoß: Shake.")]];
  assert.equal(await runCheckins(env, at("2027-02-09T21:15:00Z")), "late_push"); // 22:15, erst der Kalorien-Anstoß
  claudeQueue = [[text("In 45 Minuten ist Bettzeit: Handy jetzt weglegen.")]];
  assert.equal(await runCheckins(env, at("2027-02-09T21:30:00Z")), "wind_down");
  assert.match(lastPrompt(), /Schlaf-Schnitt liegt bei 6,4 Stunden/); // drei Nächte mit 6 h plus die 7,5 h vom 04.02.
  assert.match(lastPrompt(), /23:00 Uhr/);
  // Genug Schlaf: keine Erinnerung
  for (const d of ["2027-02-14", "2027-02-15", "2027-02-16"]) env.DB.db.prepare("INSERT INTO sleep (day, hours, quality, ts) VALUES (?, 8, 4, 'x')").run(d);
  claudeQueue = [[text("Letzter Anstoß: Shake.")]];
  assert.equal(await runCheckins(env, at("2027-02-16T21:15:00Z")), "late_push");
  assert.equal(await runCheckins(env, at("2027-02-16T21:30:00Z")), null);
  // Ohne Schlafenszeit im Profil: keine Erinnerung, auch bei wenig Schlaf
  setProfile({ bedtime: null });
  for (const d of ["2027-02-21", "2027-02-22", "2027-02-23"]) env.DB.db.prepare("INSERT INTO sleep (day, hours, quality, ts) VALUES (?, 5, 2, 'x')").run(d);
  claudeQueue = [[text("Letzter Anstoß: Shake.")]];
  assert.equal(await runCheckins(env, at("2027-02-23T21:15:00Z")), "late_push");
  assert.equal(await runCheckins(env, at("2027-02-23T21:30:00Z")), null);
});

await test("Ohne abgeschlossenes Onboarding kommt nur die Erinnerung daran", async () => {
  const p = profile();
  env.DB.db.prepare("UPDATE kv SET value = ? WHERE key='profile'").run(JSON.stringify({ ...p, onboarding_done: false }));
  assert.equal(await runCheckins(env, at("2027-01-13T07:00:00Z")), null); // Mi 08:00
  claudeQueue = [[text("Mir fehlen noch deine Trainingstage.")]];
  assert.equal(await runCheckins(env, at("2027-01-13T11:00:00Z")), "onboarding"); // Mi 12:00
});

console.log(`\n${passed} Tests bestanden.`);
