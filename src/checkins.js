// Automatische Check-ins: Der Coach meldet sich von selbst.
// Cloudflare ruft diese Datei alle 15 Minuten auf. Hier wird entschieden,
// ob gerade eine Nachricht fällig ist.

import { ensureSchema, getJSON, getProfile, claimOnce, cleanup, withReadBatch } from "./db.js";
import { runCoach, todayTotals, sleepSummary, blockInfo, bodyCheckStatus, wellbeingThisWeek } from "./coach.js";
import { sendCoachReply, setDashboardLink } from "./telegram.js";
import { habitStatus, refreshAutoHabits, openReminders } from "./habits.js";
import { syncOura, ouraConnected } from "./oura.js";
import { mondayOf } from "./time.js";
import { berlinNow, parseTimeToMinutes } from "./time.js";

// ---------------------------------------------------------------
// UHRZEITEN (deutsche Zeit). Hier kannst du sie ändern.
// ---------------------------------------------------------------
const TIMES = {
  morning: "08:00", // Tagesziel und Plan für heute
  lunchNudge: "13:30", // nur wenn bis dahin nichts eingetragen ist
  evening: "20:00", // Zwischenstand: was fehlt heute noch
  gymCheck: "21:30", // nur an Trainingstagen ohne eingetragenes Training
  latePush: "22:00", // nur beim Ziel Zunehmen und unter 85 % vom Kalorienziel
  weighIn: "08:30", // sonntags: wiegen
  bodyCheck: "09:15", // sonntags, alle zwei Wochen: Maße und Foto
  weighNudge: "17:00", // sonntags: nur wenn noch kein Gewicht da ist
  weeklyReview: "19:00", // sonntags: Wochenauswertung
  silence: "12:00", // wenn er sich lange nicht gemeldet hat
  onboarding: "12:00", // solange die Einrichtung nicht fertig ist
};
const GYM_REMINDER_MINUTES_BEFORE = 60; // Erinnerung vor der Trainingszeit
const WIND_DOWN_MINUTES_BEFORE = 45; // Abend-Erinnerung vor der Schlafenszeit (nur bei zu wenig Schlaf)
const SLEEP_MINIMUM_HOURS = 7;
const WINDOW_MINUTES = 60; // so lange nach der Uhrzeit darf ein Check-in noch raus
const SILENCE_HOURS = 36;
// ---------------------------------------------------------------

const t = (key) => parseTimeToMinutes(TIMES[key], 0);

function buildCheckins(c) {
  if (!c.profile.onboarding_done) {
    return [
      {
        type: "onboarding",
        at: t("onboarding"),
        due: true,
        prompt:
          "Die Einrichtung ist noch nicht abgeschlossen. Hake nach und stelle die nächste offene Onboarding-Frage. Mach klar, dass ohne diese Angaben kein Plan steht.",
      },
    ];
  }

  const gymAt = parseTimeToMinutes(c.profile.gym_time, 18 * 60) - GYM_REMINDER_MINUTES_BEFORE;
  const target = c.profile.kcal_target || 0;
  const losing = c.profile.goal_type === "abnehmen";
  const openHabits = c.habits.filter((h) => !h.doneToday && !h.auto);
  const habitHint = c.habits.length
    ? openHabits.length
      ? ` Von seinen Gewohnheiten sind heute noch offen: ${openHabits.map((h) => h.name).join("; ")}. Erinnere kurz daran, er kann sie in der App abhaken.`
      : " Alle Gewohnheiten für heute sind erledigt: Sag ihm das in einem Satz."
    : "";
  const bedtime = parseTimeToMinutes(c.profile.bedtime, null);
  const windDownAt = bedtime === null ? 0 : (bedtime - WIND_DOWN_MINUTES_BEFORE + 1440) % 1440;
  const sleepsTooLittle = c.sleep.nights.length >= 3 && c.sleep.avg < SLEEP_MINIMUM_HOURS;
  const blockHint = c.block
    ? c.block.over
      ? ` Der Trainingsblock ${c.block.block} ist abgelaufen: Plane mit ihm die Entlastungswoche und den neuen Block.`
      : c.block.lastWeek
        ? ` Das war die letzte Woche von Trainingsblock ${c.block.block}: Kündige Entlastungswoche und neuen Block an.`
        : ""
    : "";

  return [
    {
      type: "silence",
      at: t("silence"),
      due: c.hoursSinceUser !== null && c.hoursSinceUser >= SILENCE_HOURS,
      prompt: `Dein Nutzer hat sich seit rund ${Math.round(c.hoursSinceUser ?? 0)} Stunden nicht gemeldet und nichts eingetragen. Hake nach, so deutlich wie es zu strictness im Profil passt: Benenne, dass Dranbleiben das Entscheidende ist, und frag konkret (was hat er heute gegessen, wann ist das nächste Training). Nimm Bezug auf seine notierten Stolperstellen, wenn es passt.`,
    },
    {
      type: "weigh_in",
      at: t("weighIn"),
      due: c.now.weekday === 7 && !c.weightToday,
      prompt: "Es ist Sonntag: Fordere ihn auf, sich jetzt zu wiegen (morgens, nüchtern, nach der Toilette) und dir die Zahl zu schicken.",
    },
    {
      type: "morning",
      at: t("morning"),
      due: true,
      prompt: `Morgen-Check-in: Nenne das Tagesziel (Kalorien und Protein), sag ob heute Training ansteht und um wie viel Uhr, und gib einen konkreten ersten Schritt. Höchstens 5 Sätze.${
        c.wearable
          ? c.sleep.today
            ? " Die Werte der Nacht vom Wearable liegen vor (Block WEARABLE): Ordne Schlaf und Erholung in einem Satz ein und passe den Tag daran an."
            : " Die Werte der Nacht vom Wearable fehlen noch: Bitte ihn, kurz die Oura-App zu öffnen, damit der Ring synchronisiert. Frag nicht von Hand nach dem Schlaf."
          : c.sleep.today
            ? ""
            : " Frag am Ende nach dem Schlaf der letzten Nacht: erster Schritt ist die Dauer mit den Buttons."
      }${c.dueReminders.length ? ` Heute fällige Erinnerungen, sprich sie an: ${c.dueReminders.map((r) => r.text).join("; ")}.` : ""}`,
    },
    {
      type: "body_check",
      at: t("bodyCheck"),
      due: c.now.weekday === 7 && c.bodyCheck.due,
      prompt:
        "Der Körper-Check ist fällig (alle zwei Wochen). Bitte ihn um die vier Maße in cm (Brust, Oberarm angespannt, Taille auf Nabelhöhe, Oberschenkel) und ein Foto von vorn, immer unter gleichen Bedingungen. Erkläre in einem Satz, wozu das dient: Die Waage zeigt nicht, ob es Muskel ist.",
    },
    {
      type: "lunch_nudge",
      at: t("lunchNudge"),
      due: c.totals.n === 0,
      prompt: "Es ist Mittag und heute ist noch nichts eingetragen. Hake nach: Was hat er bisher gegessen? Er soll es jetzt schicken oder sofort etwas essen.",
    },
    {
      type: "gym_reminder",
      at: gymAt,
      due: c.isTrainingDay && !c.workoutToday,
      prompt: `Heute ist Trainingstag, Trainingszeit ist ${c.profile.gym_time} Uhr. Erinnere ihn, nenne kurz die heutige Einheit aus dem Trainingsplan und erinnere an eine Mahlzeit oder einen Snack davor.`,
    },
    {
      type: "weigh_nudge",
      at: t("weighNudge"),
      due: c.now.weekday === 7 && !c.weightToday,
      prompt: "Es ist Sonntagnachmittag und das Gewicht fehlt noch. Hake nach, ohne Gewicht gibt es keine Wochenauswertung.",
    },
    {
      type: "weekly_review",
      at: t("weeklyReview"),
      due: c.now.weekday === 7,
      prompt: c.wellbeingLogged
        ? `Wochenauswertung: Fasse die Woche zusammen (Gewichtstrend, Kalorien-Schnitt gegen das Ziel, Trainings von geplanten, Schlaf, Befinden). Sag ehrlich, was gut lief und was nicht. Passe das Kalorienziel an, wenn die Regeln es verlangen. Nenne den einen wichtigsten Fokus für die nächste Woche.${blockHint}`
        : `Wochen-Check: Das Befinden dieser Woche fehlt noch. Frag jetzt danach (Energie, Hunger, Verdauung, Stress, Motivation, jeweils 1 bis 5, er kann fünf Zahlen schicken). Die Wochenauswertung lieferst du direkt nach seiner Antwort.${blockHint}`,
    },
    {
      type: "evening",
      at: t("evening"),
      due: true,
      prompt: losing
        ? `Abend-Check-in: Nenne den Tagesstand (Kalorien und Protein gegen das Ziel) und wie viel für heute noch übrig ist. Fehlt noch Protein, mach einen konkreten Vorschlag. Liegt er über dem Kalorienziel, bleib sachlich: kein Ausgleichen, morgen geht es normal weiter.${habitHint}`
        : `Abend-Check-in: Nenne den Tagesstand (Kalorien und Protein gegen das Ziel) und was noch fehlt. Mach einen konkreten Vorschlag, wie er die Lücke heute noch schließt. Wenn er das Ziel schon erreicht hat, sag es ihm klar.${habitHint}`,
    },
    {
      type: "gym_check",
      at: t("gymCheck"),
      due: c.isTrainingDay && !c.workoutToday,
      prompt: "Heute war Trainingstag, aber es ist kein Training eingetragen. Frag direkt: War er im Gym? Wenn ja, soll er die Übungen schicken. Wenn nein: Warum nicht, und an welchem Tag wird die Einheit nachgeholt?",
    },
    {
      type: "late_push",
      at: t("latePush"),
      // Nur beim Zunehmen: Wer abnimmt oder hält, wird spätabends nicht zum Essen gedrängt.
      due: c.profile.goal_type === "zunehmen" && target > 0 && c.totals.kcal < target * 0.85,
      prompt: "Es ist spät und er liegt deutlich unter dem Kalorienziel. Letzter Anstoß für heute: ein schneller, kalorienreicher Vorschlag (z. B. Shake), den er in 5 Minuten schafft.",
    },
    {
      type: "wind_down",
      at: windDownAt,
      due: bedtime !== null && sleepsTooLittle,
      prompt: `Sein Schlaf-Schnitt liegt bei ${(Math.round((c.sleep.avg ?? 0) * 10) / 10).toString().replace(".", ",")} Stunden und damit unter 7. In ${WIND_DOWN_MINUTES_BEFORE} Minuten ist seine Schlafenszeit (${c.profile.bedtime} Uhr). Erinnere ihn daran und nenne den einen Schritt für heute Abend. Höchstens 2 Sätze.`,
    },
  ];
}

export async function runCheckins(env, date = new Date()) {
  const db = env.DB;
  await ensureSchema(db);

  const chatId = await getJSON(db, "owner_chat_id", null);
  if (!chatId) return null; // Bot ist noch nicht mit /start verbunden
  setDashboardLink(await getJSON(db, "dashboard_url", null));

  const now = berlinNow(date);
  const profile = await getProfile(db);
  // Wearable abgleichen (intern auf alle 30 Minuten begrenzt). Ein Fehler hier hält die Check-ins nicht auf.
  await syncOura(env, date).catch((err) => console.error("Oura-Abgleich:", err));
  await refreshAutoHabits(db, now.day, profile);
  // Alles, was die Check-ins wissen müssen, in einem einzigen Datenbank-Aufruf.
  const context = await withReadBatch(db, async (d) => {
    const workoutToday = await d.prepare("SELECT 1 AS x FROM workouts WHERE day = ? LIMIT 1").bind(now.day).first();
    const weightToday = await d.prepare("SELECT 1 AS x FROM weights WHERE day = ? LIMIT 1").bind(now.day).first();
    const lastUser = await d.prepare("SELECT ts FROM messages WHERE role = 'user' AND kind = 'chat' ORDER BY id DESC LIMIT 1").first();
    return {
      now,
      profile,
      totals: await todayTotals(d, now.day),
      workoutToday: Boolean(workoutToday),
      weightToday: Boolean(weightToday),
      isTrainingDay: profile.training_days.includes(now.weekday),
      hoursSinceUser: lastUser ? (date.getTime() - new Date(lastUser.ts).getTime()) / 3600000 : null,
      sleep: await sleepSummary(d, now),
      block: await blockInfo(d, now),
      bodyCheck: await bodyCheckStatus(d, now),
      wellbeingLogged: Boolean(await wellbeingThisWeek(d, now)),
      wearable: await ouraConnected(d),
      habits: await habitStatus(d, now.day, mondayOf(now.day, now.weekday)),
      dueReminders: (await openReminders(d, now.day, 0)).filter((r) => r.due),
    };
  });

  // Pro Durchlauf höchstens eine Nachricht, damit nichts im Paket kommt.
  for (const checkin of buildCheckins(context)) {
    const inWindow = now.minutes >= checkin.at && now.minutes < checkin.at + WINDOW_MINUTES;
    if (!inWindow || !checkin.due) continue;
    if (!(await claimOnce(db, `checkin:${now.day}:${checkin.type}`))) continue;

    const marker = `[AUTOMATISCHER CHECK-IN: ${checkin.type}] ${checkin.prompt}`;
    await sendCoachReply(env, chatId, await runCoach(env, { content: marker, logText: marker, kind: "event", date }));
    return checkin.type;
  }

  // Einmal am Tag alte Einträge aufräumen.
  if (await claimOnce(db, `cleanup:${now.day}`)) await cleanup(db);
  return null;
}
