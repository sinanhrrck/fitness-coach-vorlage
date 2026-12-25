// Das Dashboard: eine einzelne Seite, die alles aus der Datenbank zusammenführt.
// Sie wird auf dem Server fertig gebaut (inklusive der Diagramme als SVG).

import { getJSON, getProfile, goalChange } from "./db.js";
import { todayTotals, blockInfo, MEASURES } from "./coach.js";
import { berlinNow, addDays, mondayOf } from "./time.js";

// ---------- Zugang ----------
// Der Link enthält einen Schlüssel, der aus dem SETUP_CODE abgeleitet wird.
// Wer den Link nicht kennt, sieht nichts. Der SETUP_CODE selbst steht nie im Link.
export async function dashboardKey(env) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(String(env.SETUP_CODE || "").trim()), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode("fitness-coach-dashboard-v1"));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 40);
}

export async function dashboardUrl(env, origin) {
  return `${origin}/dashboard?k=${await dashboardKey(env)}`;
}

// ---------- Helfer ----------
const esc = (v) =>
  String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
const int = (v) => Math.round(Number(v) || 0).toLocaleString("de-DE");
const kg = (v) => (Math.round((Number(v) || 0) * 10) / 10).toLocaleString("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const signedKg = (v) => `${v >= 0 ? "+" : "−"}${kg(Math.abs(v))}`;
const shortDay = (day) => `${day.slice(8, 10)}.${day.slice(5, 7)}.`;
const dayDiff = (a, b) => Math.round((new Date(`${a}T12:00:00Z`) - new Date(`${b}T12:00:00Z`)) / 86400000);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const n1 = (v) => Math.round(v * 10) / 10;
const kgPlain = (v) => (Math.round((Number(v) || 0) * 10) / 10).toLocaleString("de-DE");
const cm = (v) => `${(Math.round((Number(v) || 0) * 10) / 10).toLocaleString("de-DE")} cm`;

// Saubere Achsenschritte (1, 2, 5 mal Zehnerpotenz)
function niceStep(range, targetTicks) {
  const raw = range / Math.max(1, targetTicks);
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const f = raw / pow;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * pow;
}

// ---------- Diagramm: Gewichtsverlauf ----------
export function weightChart(weights, profile, today) {
  if (weights.length === 0) return `<p class="empty">Noch kein Gewicht eingetragen. Schick dem Coach dein Gewicht, dann beginnt hier die Kurve.</p>`;

  const W = 340, H = 200, L = 38, R = 64, T = 16, B = 26;
  const first = weights[0];
  const last = weights[weights.length - 1];
  const x0day = first.day;
  const spanDays = Math.max(14, dayDiff(today, x0day));
  const x = (day) => L + (dayDiff(day, x0day) / spanDays) * (W - L - R);

  // Zielkurs: gerade Linie vom Startgewicht zum Zielgewicht am Zieltag.
  // Ohne Ziel oder Zieldatum gibt es keine Kurslinie.
  const start = profile.start_weight_kg ?? first.kg;
  const change = goalChange(profile);
  const hasCourse = change !== null && (change === 0 || /^\d{4}-\d{2}-\d{2}$/.test(profile.goal_deadline || ""));
  const totalDays = hasCourse && change !== 0 ? Math.max(1, dayDiff(profile.goal_deadline, x0day)) : 1;
  const courseAt = (dayOffset) => start + (change || 0) * Math.min(1, dayOffset / totalDays);
  const courseEnd = hasCourse ? courseAt(spanDays) : last.kg;

  const values = [...weights.map((w) => w.kg), start, courseEnd];
  let lo = Math.min(...values), hi = Math.max(...values);
  const step = niceStep(Math.max(1, hi - lo), 4);
  lo = Math.floor((lo - step * 0.25) / step) * step;
  hi = Math.ceil((hi + step * 0.25) / step) * step;
  const y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);

  let grid = "";
  for (let v = lo; v <= hi + 1e-9; v += step) {
    grid += `<line class="grid" x1="${L}" x2="${W - R}" y1="${n1(y(v))}" y2="${n1(y(v))}"/><text class="tick" x="${L - 6}" y="${n1(y(v) + 3.5)}" text-anchor="end">${esc(step < 1 ? kg(v) : int(v))}</text>`;
  }

  // X-Achse: Anfang, Mitte, heute
  const xTicks = [x0day, addDays(x0day, Math.round(spanDays / 2)), addDays(x0day, spanDays)];
  const xLabels = xTicks
    .map((d, i) => `<text class="tick" x="${n1(x(d))}" y="${H - 8}" text-anchor="${i === 0 ? "start" : i === 2 ? "end" : "middle"}">${shortDay(d)}</text>`)
    .join("");

  const pts = weights.map((w) => `${n1(x(w.day))},${n1(y(w.kg))}`);
  const line = weights.length > 1 ? `<polyline class="line" points="${pts.join(" ")}"/>` : "";
  const lx = x(last.day), ly = y(last.kg);

  // Beschriftungen stehen im rechten Rand neben ihren Linienenden.
  // Liegen beide Enden dicht beieinander, weicht die Gewichtszahl aus.
  const cy = y(courseEnd);
  const nearEdge = lx > W - R - 30;
  let lastLabelY = ly + 4;
  if (nearEdge && hasCourse) lastLabelY = ly <= cy ? Math.min(ly + 4, cy - 12) : Math.max(ly + 4, cy + 32);

  const hits = weights
    .map((w) => `<circle class="hit" cx="${n1(x(w.day))}" cy="${n1(y(w.kg))}" r="14" tabindex="0" data-tip="${esc(`${shortDay(w.day)} · ${kg(w.kg)} kg`)}"/>`)
    .join("");

  return `
<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Gewichtsverlauf: aktuell ${esc(kg(last.kg))} kg${hasCourse ? `, Zielkurs heute ${esc(kg(courseEnd))} kg` : ""}">
  ${grid}
  <line class="axis" x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}"/>
  ${xLabels}
  ${hasCourse ? `<line class="ref" x1="${n1(x(x0day))}" y1="${n1(y(courseAt(0)))}" x2="${n1(x(addDays(x0day, spanDays)))}" y2="${n1(cy)}"/>
  <text class="reflabel" x="${W - R + 8}" y="${n1(cy + 4)}">Zielkurs<tspan x="${W - R + 8}" dy="13">${esc(kg(courseEnd))} kg</tspan></text>` : ""}
  ${line}
  <circle class="dot" cx="${n1(lx)}" cy="${n1(ly)}" r="5"/>
  <text class="endlabel" x="${n1(lx + 9)}" y="${n1(lastLabelY)}">${esc(kg(last.kg))} kg</text>
  ${hits}
</svg>
<details class="table"><summary>Als Tabelle</summary>
  <table><thead><tr><th>Datum</th><th>Gewicht</th></tr></thead><tbody>
  ${[...weights].reverse().map((w) => `<tr><td>${shortDay(w.day)}${w.day.slice(0, 4)}</td><td>${esc(kg(w.kg))} kg</td></tr>`).join("")}
  </tbody></table>
</details>`;
}

// ---------- Balkendiagramm (Grundform für Kalorien und Schlaf) ----------
//   items: [{ day, value, tip, soft }]   soft = abgesetzter Balken (z. B. heute)
//   ref:   { value, lines: ["Ziel", "2.650"] } oder null
function barChart({ items, ref, minTop, tickLabel, aria }) {
  const W = 340, H = 190, L = 38, R = 46, T = 14, B = 26;
  const max = Math.max(ref?.value || 0, ...items.map((d) => d.value), minTop);
  const step = niceStep(max, 4);
  const hi = Math.ceil((max * 1.08) / step) * step;
  const y = (v) => T + (1 - v / hi) * (H - T - B);
  const band = (W - L - R) / items.length;
  const bw = Math.min(24, band - 4);

  let grid = "";
  for (let v = 0; v <= hi + 1e-9; v += step) {
    grid += `${v > 0 ? `<line class="grid" x1="${L}" x2="${W - R}" y1="${n1(y(v))}" y2="${n1(y(v))}"/>` : ""}<text class="tick" x="${L - 6}" y="${n1(y(v) + 3.5)}" text-anchor="end">${esc(tickLabel(v))}</text>`;
  }

  let bars = "", labels = "", hits = "";
  items.forEach((d, i) => {
    const cx = L + band * i + band / 2;
    const top = y(d.value), base = y(0);
    const h = base - top;
    if (d.value > 0) {
      const r = Math.min(4, h, bw / 2);
      // oben abgerundet, an der Grundlinie eckig
      bars += `<path class="${d.soft ? "bar today" : "bar"}" d="M${n1(cx - bw / 2)},${n1(base)} V${n1(top + r)} Q${n1(cx - bw / 2)},${n1(top)} ${n1(cx - bw / 2 + r)},${n1(top)} H${n1(cx + bw / 2 - r)} Q${n1(cx + bw / 2)},${n1(top)} ${n1(cx + bw / 2)},${n1(top + r)} V${n1(base)} Z"/>`;
    }
    if (i % 2 === (items.length - 1) % 2) labels += `<text class="tick" x="${n1(cx)}" y="${H - 8}" text-anchor="middle">${d.day.slice(8, 10)}.</text>`;
    hits += `<rect class="hit" x="${n1(L + band * i)}" y="${T}" width="${n1(band)}" height="${H - T - B}" tabindex="0" data-tip="${esc(d.tip)}"/>`;
  });

  const refMarks = ref
    ? `<line class="ref" x1="${L}" x2="${W - R}" y1="${n1(y(ref.value))}" y2="${n1(y(ref.value))}"/><text class="reflabel" x="${W - R + 7}" y="${n1(y(ref.value) - 2)}">${esc(ref.lines[0])}<tspan x="${W - R + 7}" dy="13">${esc(ref.lines[1])}</tspan></text>`
    : "";

  return `
<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(aria)}">
  ${grid}
  ${bars}
  <line class="axis" x1="${L}" x2="${W - R}" y1="${n1(y(0))}" y2="${n1(y(0))}"/>
  ${refMarks}
  ${labels}
  ${hits}
</svg>`;
}

// ---------- Diagramm: Kalorien der letzten 14 Tage ----------
export function kcalChart(days, target, today) {
  if (days.every((d) => d.kcal === 0)) return `<p class="empty">In den letzten 14 Tagen ist noch nichts eingetragen. Mit dem ersten Essensfoto beginnt hier die Übersicht.</p>`;
  const chart = barChart({
    items: days.map((d) => ({
      day: d.day,
      value: d.kcal,
      soft: d.day === today,
      tip: `${shortDay(d.day)} · ${d.kcal > 0 ? `${int(d.kcal)} kcal, ${int(d.protein)} g Protein` : "nichts eingetragen"}${d.day === today ? " (heute)" : ""}`,
    })),
    ref: target ? { value: target, lines: ["Ziel", int(target)] } : null,
    minTop: 1000,
    tickLabel: (v) => int(v),
    aria: `Kalorien pro Tag in den letzten 14 Tagen${target ? `, Ziel ${int(target)} kcal` : ""}`,
  });
  return `${chart}
<p class="note">Der letzte Balken ist heute, der Tag läuft noch.</p>
<details class="table"><summary>Als Tabelle</summary>
  <table><thead><tr><th>Tag</th><th>Kalorien</th><th>Protein</th></tr></thead><tbody>
  ${[...days].reverse().map((d) => `<tr><td>${shortDay(d.day)}</td><td>${d.kcal > 0 ? `${int(d.kcal)} kcal` : "–"}</td><td>${d.kcal > 0 ? `${int(d.protein)} g` : "–"}</td></tr>`).join("")}
  </tbody></table>
</details>`;
}

// ---------- Diagramm: Schlaf der letzten 14 Nächte ----------
const QUALITY = { 1: "gerädert", 2: "gerädert", 3: "geht so", 4: "erholt", 5: "topfit" };
const hoursText = (h) => `${(Math.round(h * 10) / 10).toLocaleString("de-DE")} h`;

export function sleepChart(nights) {
  if (nights.every((n) => n.hours === 0)) return `<p class="empty">Noch kein Schlaf eingetragen. Der Coach fragt dich morgens danach.</p>`;
  const chart = barChart({
    items: nights.map((n) => ({
      day: n.day,
      value: n.hours,
      tip: `Nacht auf den ${shortDay(n.day)} · ${n.hours > 0 ? `${hoursText(n.hours)}${n.quality ? `, ${QUALITY[n.quality]}` : ""}` : "nichts eingetragen"}`,
    })),
    ref: { value: 7, lines: ["Minimum", "7 h"] },
    minTop: 9,
    tickLabel: (v) => String(v),
    aria: "Schlafdauer in Stunden in den letzten 14 Nächten, Minimum 7 Stunden",
  });
  return `${chart}
<details class="table"><summary>Als Tabelle</summary>
  <table><thead><tr><th>Nacht auf den</th><th>Dauer</th><th>Erholung</th></tr></thead><tbody>
  ${[...nights].reverse().map((n) => `<tr><td>${shortDay(n.day)}</td><td>${n.hours > 0 ? hoursText(n.hours) : "–"}</td><td>${n.quality ? QUALITY[n.quality] : "–"}</td></tr>`).join("")}
  </tbody></table>
</details>`;
}

// ---------- Kraftverlauf: kleine Linie pro Übung ----------
export function strengthRows(series) {
  if (series.length === 0) return `<p class="empty">Sobald eine Übung zweimal mit Gewicht eingetragen ist, siehst du hier, wie deine Kraft steigt.</p>`;
  const W = 96, H = 28, P = 5;
  const rows = series.map((ex) => {
    const vals = ex.points.map((p) => p.kg);
    const lo = Math.min(...vals), hi = Math.max(...vals);
    const x = (i) => P + (i / (ex.points.length - 1)) * (W - 2 * P);
    const y = (v) => (hi === lo ? H / 2 : P + (1 - (v - lo) / (hi - lo)) * (H - 2 * P));
    const pts = ex.points.map((p, i) => `${n1(x(i))},${n1(y(p.kg))}`).join(" ");
    const first = ex.points[0], last = ex.points[ex.points.length - 1];
    const diff = last.kg - first.kg;
    return `<li><span class="what">${esc(ex.name)}</span>
      <svg class="spark" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(`${ex.name}: von ${kgPlain(first.kg)} auf ${kgPlain(last.kg)} kg`)}"><polyline points="${pts}"/><circle cx="${n1(x(ex.points.length - 1))}" cy="${n1(y(last.kg))}" r="3.5"/></svg>
      <span class="num"><strong>${esc(kgPlain(last.kg))} kg</strong>${last.reps ? ` × ${last.reps}` : ""}<br>${diff === 0 ? "unverändert" : `${diff > 0 ? "+" : "−"}${esc(kgPlain(Math.abs(diff)))} kg seit ${shortDay(first.day)}`}</span></li>`;
  });
  return `<ul class="rows strength">${rows.join("")}</ul>`;
}

// Offener Bogen für die wichtigste Zahl des Tages: Kalorien gegen das Tagesziel.
export function arcGauge(value, target) {
  const cx = 150, cy = 146, r = 118, a0 = 160, sweep = 220;
  const pt = (deg) => {
    const t = (deg * Math.PI) / 180;
    return `${n1(cx + r * Math.cos(t))},${n1(cy + r * Math.sin(t))}`;
  };
  const arc = (from, to) => `M${pt(from)} A${r},${r} 0 ${to - from > 180 ? 1 : 0} 1 ${pt(to)}`;
  const pct = target ? clamp(value / target, 0, 1) : 0;
  const label = target ? `Kalorien heute: ${int(value)} von ${int(target)} kcal, ${Math.round(pct * 100)} Prozent` : `Kalorien heute: ${int(value)} kcal, noch kein Tagesziel`;
  return `
<svg class="gauge" viewBox="0 0 300 200" role="img" aria-label="${esc(label)}">
  <path class="g-track" d="${arc(a0, a0 + sweep)}"/>
  ${pct > 0.004 ? `<path class="g-value" d="${arc(a0, a0 + sweep * pct)}"/>` : ""}
  <text class="g-label" x="150" y="86" text-anchor="middle">Kalorien heute</text>
  <text class="g-num" x="150" y="142" text-anchor="middle">${int(value)}</text>
  <text class="g-of" x="150" y="168" text-anchor="middle">${target ? `von ${int(target)} kcal` : "kcal"}</text>
</svg>`;
}

function bar(pct, label) {
  return `<div class="meter" role="img" aria-label="${esc(label)}"><span style="width:${n1(clamp(pct, 0, 100))}%"></span></div>`;
}

function exercisesText(json) {
  try {
    return JSON.parse(json).map((e) => `${e.name}: ${e.detail}`);
  } catch {
    return [];
  }
}

// ---------- Daten sammeln ----------
export async function loadDashboardData(db, date = new Date()) {
  const now = berlinNow(date);
  const profile = await getProfile(db);
  const totals = await todayTotals(db, now.day);

  const { results: mealsToday } = await db.prepare("SELECT time, description, kcal, protein_g FROM meals WHERE day = ? ORDER BY ts").bind(now.day).all();
  const { results: weights } = await db.prepare("SELECT day, kg FROM weights WHERE day >= ? ORDER BY day").bind(addDays(now.day, -180)).all();

  const from = addDays(now.day, -13);
  const { results: perDay } = await db
    .prepare("SELECT day, SUM(kcal) AS kcal, SUM(protein_g) AS protein FROM meals WHERE day >= ? AND day <= ? GROUP BY day")
    .bind(from, now.day)
    .all();
  const byDay = Object.fromEntries(perDay.map((d) => [d.day, d]));
  const days = [];
  for (let i = 0; i < 14; i++) {
    const day = addDays(from, i);
    days.push({ day, kcal: byDay[day]?.kcal ?? 0, protein: byDay[day]?.protein ?? 0 });
  }

  const monday = mondayOf(now.day, now.weekday);
  const { results: workouts } = await db
    .prepare("SELECT day, title, exercises, notes FROM workouts WHERE day >= ? ORDER BY ts DESC")
    .bind(addDays(monday, -21))
    .all();
  const weeks = [];
  for (let i = 3; i >= 0; i--) {
    const start = addDays(monday, -7 * i);
    const end = addDays(start, 6);
    const done = new Set(workouts.filter((w) => w.day >= start && w.day <= end).map((w) => w.day)).size;
    weeks.push({ start, end, done, current: i === 0 });
  }

  // Schlaf der letzten 14 Nächte (Tag = Datum des Aufwachens)
  const { results: sleepRows } = await db.prepare("SELECT day, hours, quality FROM sleep WHERE day >= ? AND day <= ?").bind(from, now.day).all();
  const sleepByDay = Object.fromEntries(sleepRows.map((n) => [n.day, n]));
  const nights = [];
  for (let i = 0; i < 14; i++) {
    const day = addDays(from, i);
    nights.push({ day, hours: sleepByDay[day]?.hours ?? 0, quality: sleepByDay[day]?.quality ?? null });
  }
  const lastNight = sleepByDay[now.day] ?? null;

  // Kraftverlauf: bester Satz pro Übung aus den Trainings der letzten 120 Tage
  const { results: allWorkouts } = await db.prepare("SELECT day, exercises FROM workouts WHERE day >= ? ORDER BY day, ts").bind(addDays(now.day, -120)).all();
  const byExercise = new Map();
  for (const w of allWorkouts) {
    let list = [];
    try {
      list = JSON.parse(w.exercises);
    } catch {}
    for (const e of list) {
      if (typeof e?.top_kg !== "number") continue;
      if (!byExercise.has(e.name)) byExercise.set(e.name, []);
      byExercise.get(e.name).push({ day: w.day, kg: e.top_kg, reps: e.top_reps ?? null });
    }
  }
  const strength = [...byExercise.entries()]
    .filter(([, points]) => points.length >= 2)
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, 6)
    .map(([name, points]) => ({ name, points }));

  const { results: checkRows } = await db.prepare("SELECT day, measurements, photo_note FROM body_checks ORDER BY day").all();
  const bodyChecks = checkRows.map((c) => {
    let m = {};
    try {
      m = JSON.parse(c.measurements);
    } catch {}
    return { day: c.day, m, note: c.photo_note };
  });
  const mood = await db.prepare("SELECT * FROM wellbeing ORDER BY week DESC LIMIT 1").first();
  const ifThen = await getJSON(db, "if_then", []);
  const block = await blockInfo(db, now);

  const { results: recipes } = await db.prepare("SELECT title, kcal, protein_g, ingredients, steps FROM recipes ORDER BY id DESC LIMIT 30").all();
  const planTraining = await getJSON(db, "plan_training", null);
  const planNutrition = await getJSON(db, "plan_nutrition", null);

  return { now, profile, totals, mealsToday, weights, days, workouts, weeks, recipes, planTraining, planNutrition, nights, lastNight, strength, bodyChecks, mood, ifThen, block };
}

// ---------- Seite bauen ----------
export function renderDashboard(d) {
  const { now, profile, totals, mealsToday, weights, days, workouts, weeks, recipes, planTraining, planNutrition, nights, lastNight, strength, bodyChecks, mood, ifThen, block } = d;
  const planned = profile.training_days.length || 3;
  const latest = weights[weights.length - 1];
  const start = profile.start_weight_kg ?? weights[0]?.kg ?? null;
  const gained = latest && start !== null ? latest.kg - start : null;
  const change = goalChange(profile);
  const losing = profile.goal_type === "abnehmen";
  const goalPct = gained !== null && change ? (gained / change) * 100 : 0;
  const goalTitle = change === null ? "Veränderung seit Start" : change > 0 ? "Zunahme seit Start" : change < 0 ? "Abnahme seit Start" : "Gewicht seit Start";
  const thisWeek = weeks[weeks.length - 1];
  const pips = (done) => `<span class="pips" aria-hidden="true">${Array.from({ length: planned }, (_, i) => `<i class="${i < done ? "on" : ""}"></i>`).join("")}</span>`;

  const kcalOpen = profile.kcal_target ? profile.kcal_target - totals.kcal : null;
  const dayLine =
    kcalOpen === null
      ? "Noch kein Tagesziel. Schreib dem Coach, dann legt ihr es fest."
      : losing
        ? kcalOpen >= 0
          ? `Noch ${int(kcalOpen)} kcal für heute übrig.`
          : `${int(-kcalOpen)} kcal über dem Tagesziel. Morgen geht es normal weiter.`
        : kcalOpen > 0
          ? `Noch ${int(kcalOpen)} kcal bis zum Tagesziel.`
          : "Tagesziel erreicht.";

  const proteinRow = profile.protein_target_g
    ? `<div class="row"><span class="what">Protein</span>${bar((totals.protein / profile.protein_target_g) * 100, `Protein: ${int(totals.protein)} von ${int(profile.protein_target_g)} Gramm`)}<span class="num">${int(totals.protein)} von ${int(profile.protein_target_g)} g</span></div>`
    : `<div class="row"><span class="what">Protein</span><span class="num">${int(totals.protein)} g</span></div>`;

  const goal =
    gained !== null
      ? `<div class="goal-top"><h2>${goalTitle}</h2><span class="goal-num">${esc(signedKg(gained))} kg</span></div>
         ${change ? bar(goalPct, `${Math.round(clamp(goalPct, 0, 100))} Prozent vom Ziel erreicht`) : ""}
         <p class="sub">Aktuell ${esc(kg(latest.kg))} kg. Start ${esc(kg(start))} kg${change ? `, Ziel ${esc(kg(start + change))} kg` : change === 0 ? ", Ziel: halten" : ""}.</p>`
      : `<h2>${goalTitle}</h2><p class="empty">Sobald dein erstes Gewicht eingetragen ist, steht hier dein Fortschritt.</p>`;

  const sleepRow = `<div class="row text"><span class="what">Schlaf</span><span class="num">${
    lastNight ? `${esc(hoursText(lastNight.hours))}${lastNight.quality ? `, ${QUALITY[lastNight.quality]}` : ""}` : "letzte Nacht noch nicht eingetragen"
  }</span></div>`;

  // Körper-Check: neuester Wert je Maß und Veränderung seit dem ersten Check
  const withMeasures = bodyChecks.filter((c) => Object.keys(c.m).length > 0);
  const bodyList = withMeasures.length
    ? `<ul class="rows">${Object.keys(MEASURES)
        .map((key) => {
          const having = withMeasures.filter((c) => typeof c.m[key] === "number");
          if (having.length === 0) return "";
          const first = having[0], last = having[having.length - 1];
          const diff = last.m[key] - first.m[key];
          const change = having.length < 2 ? `erster Wert vom ${shortDay(last.day)}` : diff === 0 ? `unverändert seit ${shortDay(first.day)}` : `${diff > 0 ? "+" : "−"}${cm(Math.abs(diff))} seit ${shortDay(first.day)}`;
          return `<li><span class="what">${MEASURES[key]}</span><span class="num"><strong>${esc(cm(last.m[key]))}</strong><br>${esc(change)}</span></li>`;
        })
        .join("")}</ul>
       <details class="table"><summary>Alle Checks als Tabelle</summary>
         <table><thead><tr><th>Datum</th>${Object.values(MEASURES).map((l) => `<th>${l}</th>`).join("")}</tr></thead><tbody>
         ${[...withMeasures].reverse().map((c) => `<tr><td>${shortDay(c.day)}</td>${Object.keys(MEASURES).map((k) => `<td>${typeof c.m[k] === "number" ? esc(cm(c.m[k])) : "–"}</td>`).join("")}</tr>`).join("")}
         </tbody></table>
       </details>`
    : `<p class="empty">Noch kein Körper-Check. Alle zwei Wochen fragt der Coach nach vier Maßen und einem Foto.</p>`;

  const moodLabels = { energy: "Energie", hunger: "Hunger", digestion: "Verdauung", stress: "Stress (5 = entspannt)", motivation: "Motivation" };
  const scale = (v) => `<span class="pips five" aria-hidden="true">${Array.from({ length: 5 }, (_, i) => `<i class="${i < v ? "on" : ""}"></i>`).join("")}</span>`;
  const moodList = mood
    ? `<ul class="rows weeks">${Object.keys(moodLabels).map((k) => `<li><span class="what">${moodLabels[k]}</span>${scale(mood[k])}<span class="num">${mood[k]} von 5</span></li>`).join("")}</ul>${mood.note ? `<p class="sub">${esc(mood.note)}</p>` : ""}`
    : `<p class="empty">Noch nicht eingetragen. Im Wochen-Check am Sonntag fragt der Coach danach.</p>`;

  const ifThenList = ifThen.length
    ? `<ul class="rows">${ifThen.map((p) => `<li><span class="what">Wenn ${esc(p.situation)}, dann ${esc(p.plan)}.</span></li>`).join("")}</ul>`
    : `<p class="empty">Noch keine. Der Coach legt sie mit dir für deine typischen Stolperstellen an.</p>`;

  const blockLine = block ? `<p class="sub blockline">Trainingsblock ${block.block}, Woche ${Math.min(block.week, block.weeks)} von ${block.weeks}${block.over ? ". Der Block ist abgelaufen, ein neuer steht an." : ""}</p>` : "";

  const mealsList = mealsToday.length
    ? `<ul class="rows">${mealsToday.map((m) => `<li><span class="when">${esc(m.time)}</span><span class="what">${esc(m.description)}</span><span class="num">${int(m.kcal)} kcal, ${int(m.protein_g)} g</span></li>`).join("")}</ul>`
    : `<p class="empty">Heute ist noch nichts eingetragen. Schick dem Coach ein Foto von deinem Essen.</p>`;

  const weeksList = `<ul class="rows weeks">${weeks
    .map((w) => `<li><span class="what">${w.current ? "Diese Woche" : `${shortDay(w.start)} bis ${shortDay(w.end)}`}</span>${pips(w.done)}<span class="num">${w.done} von ${planned}</span></li>`)
    .join("")}</ul>`;

  const workoutList = workouts.length
    ? workouts
        .slice(0, 6)
        .map(
          (w) =>
            `<details><summary><span class="what">${esc(w.title)}</span><span class="num">${shortDay(w.day)}</span></summary><ul class="plain">${exercisesText(w.exercises).map((e) => `<li>${esc(e)}</li>`).join("")}${w.notes ? `<li class="muted">${esc(w.notes)}</li>` : ""}</ul></details>`
        )
        .join("")
    : `<p class="empty">Noch kein Training eingetragen. Schick dem Coach nach dem Gym deine Übungen.</p>`;

  const recipeList = recipes.length
    ? recipes
        .map(
          (r) =>
            `<details><summary><span class="what">${esc(r.title)}</span><span class="num">${r.kcal ? `${int(r.kcal)} kcal` : ""}${r.kcal && r.protein_g ? ", " : ""}${r.protein_g ? `${int(r.protein_g)} g` : ""}</span></summary><div class="pre"><strong>Zutaten</strong>\n${esc(r.ingredients)}\n\n<strong>Zubereitung</strong>\n${esc(r.steps)}</div></details>`
        )
        .join("")
    : `<p class="empty">Noch keine Rezepte gespeichert. Frag den Coach nach einem Rezept und sag „speichern“.</p>`;

  const plan = (title, text) =>
    `<details><summary><span class="what">${title}</span></summary>${text ? `<div class="pre">${esc(text)}</div>` : `<p class="empty">Noch nicht erstellt. Schreib dem Coach, dann arbeitet ihr ihn aus.</p>`}</details>`;

  return `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
<meta name="theme-color" content="#000000">
<title>Fitness-Coach Dashboard</title>
<script src="https://telegram.org/js/telegram-web-app.js" async></script>
<style>
:root {
  color-scheme: dark;
  --plane: #000000; --surface: #151515; --ink: #f2f2f2; --ink2: #9c9c9c;
  --grid: #2a2a2a; --axis: #474747;
  --series: #e76624;
  --series-soft: color-mix(in srgb, var(--series) 48%, var(--surface));
  --track: color-mix(in srgb, var(--series) 22%, var(--surface));
  --num: ui-rounded, "SF Pro Rounded", system-ui, -apple-system, "Segoe UI", sans-serif;
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--plane); color: var(--ink); font: 15px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; -webkit-text-size-adjust: 100%; }
main { max-width: 560px; margin: 0 auto; padding: 14px 16px calc(32px + env(safe-area-inset-bottom)); }
header { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; }
header h1 { font: 700 22px/1.2 var(--num); margin: 0; }
header span { color: var(--ink2); font-size: 13px; white-space: nowrap; }
h2 { font: 600 15px/1.3 var(--num); color: var(--ink); margin: 0 0 12px; }

/* Der Tag: die eine große Zahl, darunter zwei ruhige Zeilen */
.today { padding: 10px 0 4px; }
.gauge { display: block; width: 100%; max-width: 380px; margin: 0 auto; height: auto; }
.gauge path { fill: none; stroke-width: 16; stroke-linecap: round; }
.g-track { stroke: var(--track); }
.g-value { stroke: var(--series); }
.g-label { fill: var(--ink2); font: 500 13px system-ui, -apple-system, "Segoe UI", sans-serif; }
.g-num { fill: var(--ink); font: 700 58px var(--num); letter-spacing: -1px; }
.g-of { fill: var(--ink2); font: 500 14px system-ui, -apple-system, "Segoe UI", sans-serif; }
.dayline { text-align: center; margin: -6px 0 18px; font-size: 15px; }
.row { display: grid; grid-template-columns: 7.2em 1fr auto; align-items: center; gap: 12px; padding: 11px 0; border-top: 1px solid var(--grid); font-size: 14px; }
.row .meter { margin: 0; }
.row.text { grid-template-columns: 7.2em 1fr; }
.row.text .num { text-align: right; white-space: normal; }
.pips.five i { width: 14px; }
.spark { width: 96px; height: 28px; flex: none; }
.spark polyline { fill: none; stroke: var(--series); stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
.spark circle { fill: var(--series); stroke: var(--plane); stroke-width: 2; }
.strength li { align-items: center; }
.rows .num { text-align: right; line-height: 1.35; }
.rows .num strong { color: var(--ink); font: 700 15px var(--num); }
.blockline { margin: 0 0 6px; }

.meter { height: 8px; border-radius: 99px; background: var(--track); overflow: hidden; }
.meter span { display: block; height: 100%; background: var(--series); border-radius: 99px; }
.pips { display: flex; gap: 5px; }
.pips i { width: 22px; height: 8px; border-radius: 99px; background: var(--track); }
.pips i.on { background: var(--series); }

.panel { background: var(--surface); border-radius: 20px; padding: 18px 16px 16px; margin-top: 14px; }
.goal-top { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; margin-bottom: 12px; }
.goal-top h2 { margin: 0; }
.goal-num { font: 700 28px/1 var(--num); }
.sub { color: var(--ink2); font-size: 13px; margin: 10px 0 0; }

.list { margin-top: 30px; }
.list h2 { font-size: 17px; font-weight: 700; margin-bottom: 6px; }

.chartwrap { position: relative; }
.chart { display: block; width: 100%; height: auto; overflow: visible; }
.chart .grid { stroke: var(--grid); stroke-width: 1; }
.chart .axis { stroke: var(--axis); stroke-width: 1; }
.chart .tick { fill: var(--ink2); font-size: 10.5px; font-variant-numeric: tabular-nums; }
.chart .line { fill: none; stroke: var(--series); stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
.chart .dot { fill: var(--series); stroke: var(--surface); stroke-width: 2; }
.chart .bar { fill: var(--series); }
.chart .bar.today { fill: var(--series-soft); }
.chart .ref { stroke: var(--ink2); stroke-width: 1.5; stroke-dasharray: 6 4; }
.chart .reflabel { fill: var(--ink2); font-size: 11px; }
.chart .endlabel { fill: var(--ink); font: 700 12px var(--num); }
.chart .hit { fill: transparent; cursor: pointer; outline: none; }
.chart .hit:hover, .chart .hit:focus-visible { fill: color-mix(in srgb, var(--ink) 8%, transparent); }
#tip { position: absolute; pointer-events: none; background: var(--ink); color: #000; font-size: 12px; font-weight: 600; padding: 5px 9px; border-radius: 8px; white-space: nowrap; transform: translate(-50%, -100%); opacity: 0; transition: opacity .12s; z-index: 5; }
.note { color: var(--ink2); font-size: 12px; margin: 8px 0 0; }
.empty { color: var(--ink2); font-size: 14px; margin: 2px 0; }

details { border-top: 1px solid var(--grid); }
details.table { border-top: 0; margin-top: 8px; }
summary { display: flex; justify-content: space-between; gap: 12px; padding: 13px 0; cursor: pointer; list-style: none; font-size: 15px; }
summary::-webkit-details-marker { display: none; }
summary::after { content: "+"; color: var(--ink2); margin-left: 4px; }
details[open] > summary::after { content: "−"; }
summary:focus-visible { outline: 2px solid var(--series); outline-offset: 2px; border-radius: 6px; }
details.table summary { color: var(--ink2); font-size: 12px; padding: 4px 0; justify-content: flex-start; }
.what { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.num { color: var(--ink2); font-size: 13px; white-space: nowrap; font-variant-numeric: tabular-nums; }
.rows { list-style: none; margin: 0; padding: 0; }
.rows li { display: flex; gap: 12px; align-items: baseline; padding: 12px 0; border-top: 1px solid var(--grid); font-size: 15px; }
.when { color: var(--ink2); font-size: 13px; font-variant-numeric: tabular-nums; }
.weeks li { align-items: center; }
.plain { margin: 0 0 14px; padding-left: 18px; font-size: 14px; color: var(--ink2); }
.plain li { margin: 3px 0; }
.pre { white-space: pre-wrap; overflow-wrap: anywhere; font-size: 14px; padding: 0 0 16px; color: var(--ink2); }
.pre strong { color: var(--ink); }
table { width: 100%; border-collapse: collapse; font-size: 13px; font-variant-numeric: tabular-nums; }
th, td { text-align: left; padding: 6px 0; border-top: 1px solid var(--grid); }
th { color: var(--ink2); font-weight: 600; border-top: 0; }
footer { color: var(--ink2); font-size: 12px; margin-top: 30px; }
@media (prefers-reduced-motion: reduce) { #tip { transition: none; } }
</style>
</head>
<body>
<main>
  <header><h1>Heute</h1><span>${esc(now.weekdayName)}, ${shortDay(now.day)}, ${esc(now.time)} Uhr</span></header>

  <section class="today" aria-label="Der heutige Tag">
    ${arcGauge(totals.kcal, profile.kcal_target)}
    <p class="dayline">${esc(dayLine)}</p>
    ${proteinRow}
    <div class="row"><span class="what">Training</span>${pips(thisWeek.done)}<span class="num">${thisWeek.done} von ${planned} diese Woche</span></div>
    ${sleepRow}
  </section>

  <section class="panel">
    ${goal}
  </section>

  <section class="panel">
    <h2>Gewichtsverlauf</h2>
    <div class="chartwrap">${weightChart(weights, profile, now.day)}</div>
  </section>

  <section class="panel">
    <h2>Kalorien pro Tag, letzte 14 Tage</h2>
    <div class="chartwrap">${kcalChart(days, profile.kcal_target, now.day)}</div>
  </section>

  <section class="panel">
    <h2>Schlaf in Stunden, letzte 14 Nächte</h2>
    <div class="chartwrap">${sleepChart(nights)}</div>
  </section>

  <section class="list">
    <h2>Heute gegessen</h2>
    ${mealsList}
  </section>

  <section class="list">
    <h2>Trainingswochen</h2>
    ${weeksList}
  </section>

  <section class="list">
    <h2>Kraftwerte</h2>
    ${strengthRows(strength)}
  </section>

  <section class="list">
    <h2>Letzte Einheiten</h2>
    ${workoutList}
  </section>

  <section class="list">
    <h2>Körper-Check</h2>
    ${bodyList}
  </section>

  <section class="list">
    <h2>Befinden${mood ? `, Woche ab ${shortDay(mood.week)}` : ""}</h2>
    ${moodList}
  </section>

  <section class="list">
    <h2>Deine Wenn-dann-Pläne</h2>
    ${ifThenList}
  </section>

  <section class="list">
    <h2>Rezepte</h2>
    ${recipeList}
  </section>

  <section class="list">
    <h2>Deine Pläne</h2>
    ${blockLine}
    ${plan("Trainingsplan", planTraining)}
    ${plan("Ernährungsplan", planNutrition)}
  </section>

  <footer>Stand ${shortDay(now.day)} ${esc(now.time)} Uhr. Zum Aktualisieren neu laden.</footer>
</main>
<div id="tip" role="status"></div>
<script>
(function () {
  try {
    if (window.Telegram && Telegram.WebApp) {
      Telegram.WebApp.ready();
      Telegram.WebApp.expand();
      if (Telegram.WebApp.setHeaderColor) Telegram.WebApp.setHeaderColor("#000000");
      if (Telegram.WebApp.setBackgroundColor) Telegram.WebApp.setBackgroundColor("#000000");
    }
  } catch (e) {}
  var tip = document.getElementById("tip");
  function show(el) {
    var r = el.getBoundingClientRect();
    tip.textContent = el.getAttribute("data-tip");
    var x = r.left + r.width / 2 + window.scrollX;
    var half = tip.offsetWidth / 2 + 8;
    x = Math.max(half, Math.min(document.documentElement.clientWidth - half, x));
    tip.style.left = x + "px";
    tip.style.top = (r.top + window.scrollY - 6) + "px";
    tip.style.opacity = 1;
  }
  function hide() { tip.style.opacity = 0; }
  document.querySelectorAll("[data-tip]").forEach(function (el) {
    el.addEventListener("pointerenter", function () { show(el); });
    el.addEventListener("focus", function () { show(el); });
    el.addEventListener("click", function (e) { e.stopPropagation(); show(el); });
    el.addEventListener("pointerleave", hide);
    el.addEventListener("blur", hide);
  });
  document.addEventListener("click", hide);
})();
</script>
</body>
</html>`;
}

export async function dashboardResponse(env, url) {
  const given = url.searchParams.get("k") || "";
  const expected = await dashboardKey(env);
  if (!env.SETUP_CODE || given.length !== expected.length || given !== expected) {
    return new Response("Kein Zugriff. Öffne das Dashboard über den Button im Telegram-Chat.", {
      status: 403,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  }
  const data = await loadDashboardData(env.DB);
  return new Response(renderDashboard(data), {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "referrer-policy": "no-referrer",
      "x-robots-tag": "noindex, nofollow",
    },
  });
}
