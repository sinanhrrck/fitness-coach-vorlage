// Einstiegspunkt des Bots auf Cloudflare.
//   POST /telegram  -> Telegram liefert hier jede neue Nachricht ab
//   GET  /setup     -> verbindet den Bot einmalig mit Telegram
//   Zeitauslöser    -> automatische Check-ins (siehe checkins.js)

import { ensureSchema, getJSON, setJSON, claimOnce } from "./db.js";
import { tg, sendText, sendCoachReply, sendTyping, pickPhoto, downloadPhotoBase64, MENU, setDashboardLink } from "./telegram.js";
import { runCoach, statusText, planText } from "./coach.js";
import { runCheckins } from "./checkins.js";
import { dashboardResponse, dashboardUrl } from "./dashboard.js";

const HELP = [
  "So nutzt du mich:",
  "- Foto vom Essen schicken: ich schätze Kalorien und Protein und trage es ein",
  "- Essen kurz beschreiben geht genauso",
  "- Gewicht schicken, z. B. 62,4",
  "- Nach dem Training Übungen, Sätze und Gewichte schicken",
  "- Fragen stellen, Rezepte wünschen, Probleme schildern",
  "",
  "Unter dem Eingabefeld findest du Buttons für Status, Plan, Essensvorschlag und das heutige Training.",
  "",
  "Befehle:",
  "/status - Tagesstand, Gewicht, Trainings der Woche",
  "/plan - Trainings- und Ernährungsplan",
  "/dashboard - Link zu deinem Dashboard",
  "/hilfe - diese Übersicht",
].join("\n");

const setupCode = (env) => String(env.SETUP_CODE || "").trim();

async function handleUpdate(env, update) {
  const db = env.DB;
  await ensureSchema(db);

  const msg = update?.message;
  if (!msg || !msg.chat) return;

  // Telegram schickt eine Nachricht erneut, wenn die Antwort zu lange dauert.
  if (!(await claimOnce(db, `update:${update.update_id}`))) return;

  const chatId = msg.chat.id;
  const text = (msg.text || msg.caption || "").trim();
  const owner = await getJSON(db, "owner_chat_id", null);

  // --- Erstverbindung: /start CODE ---
  if (text.startsWith("/start")) {
    if (owner === null) {
      const code = text.split(/\s+/)[1] || "";
      if (!setupCode(env) || code !== setupCode(env)) {
        await sendText(env, chatId, "Dieser Bot ist privat. Zum Verbinden: /start und dahinter deinen Code.", false);
        return;
      }
      await setJSON(db, "owner_chat_id", chatId);
    } else if (owner !== chatId) {
      return;
    }
    await sendTyping(env, chatId);
    const marker =
      "[AUTOMATISCHER CHECK-IN: start] Dein Nutzer hat den Coach gerade gestartet. Begrüße ihn kurz, sag in zwei Sätzen, wie ihr zusammenarbeitet (Fotos vom Essen, Check-ins, Wiegen am Sonntag), und beginne das Onboarding mit den ersten Fragen. Falls das Onboarding schon abgeschlossen ist, nenne stattdessen den aktuellen Stand.";
    await sendCoachReply(env, chatId, await runCoach(env, { content: marker, logText: marker, kind: "event" }));
    return;
  }

  // Nachrichten von Fremden werden ignoriert.
  if (owner === null || owner !== chatId) return;

  try {
    if (text === "/status" || text === MENU.status) {
      await sendText(env, chatId, await statusText(db));
      return;
    }
    if (text === "/plan" || text === MENU.plan) {
      await sendText(env, chatId, await planText(db));
      return;
    }
    if (text === "/dashboard" || text === MENU.dashboard) {
      const link = await getJSON(db, "dashboard_url", null);
      await sendText(
        env,
        chatId,
        link
          ? `Dein Dashboard:\n${link}\n\nDer Link ist nur für dich. Wer ihn kennt, sieht deine Daten, also nicht weitergeben. Im Browser kannst du ihn zum Home-Bildschirm hinzufügen.`
          : "Das Dashboard ist gleich bereit. Schreib mir kurz irgendetwas und versuch es dann nochmal."
      );
      return;
    }
    if (text === "/hilfe" || text === "/help") {
      await sendText(env, chatId, HELP);
      return;
    }

    if (msg.voice || msg.audio || msg.video_note) {
      await sendText(env, chatId, "Sprachnachrichten kann ich noch nicht verstehen. Schreib es mir kurz oder schick ein Foto.");
      return;
    }

    await sendTyping(env, chatId);

    if (msg.photo) {
      const photo = pickPhoto(msg.photo);
      const data = await downloadPhotoBase64(env, photo.file_id);
      const caption = text || "(Foto ohne Text)";
      const result = await runCoach(env, {
        content: [
          { type: "image", source: { type: "base64", media_type: "image/jpeg", data } },
          { type: "text", text: caption },
        ],
        logText: `[Foto geschickt] ${text}`.trim(),
        photoFileId: photo.file_id,
      });
      await sendCoachReply(env, chatId, result);
      return;
    }

    if (msg.document) {
      await sendText(env, chatId, "Schick Bilder bitte als Foto und nicht als Datei, dann kann ich sie auswerten.");
      return;
    }

    if (!text) return;

    await sendCoachReply(env, chatId, await runCoach(env, { content: text, logText: text }));
  } catch (err) {
    console.error("Fehler bei der Verarbeitung:", err);
    await sendText(env, chatId, `Technisches Problem auf meiner Seite, bitte gleich nochmal schicken.\n(${String(err?.message || err).slice(0, 200)})`).catch(() => {});
  }
}

// Merkt sich die Adresse des Dashboards, damit auch die automatischen
// Check-ins (die keine Adresse kennen) den Button mitschicken können.
async function rememberDashboardLink(env, origin) {
  await ensureSchema(env.DB);
  const link = await dashboardUrl(env, origin);
  setDashboardLink(link);
  if ((await getJSON(env.DB, "dashboard_url", null)) !== link) await setJSON(env.DB, "dashboard_url", link);
}

async function setup(env, url) {
  if (!setupCode(env) || (url.searchParams.get("code") || "").trim() !== setupCode(env)) {
    return new Response("Falscher oder fehlender Code.", { status: 403 });
  }
  if (!env.TELEGRAM_BOT_TOKEN || !env.ANTHROPIC_API_KEY) {
    return new Response("Es fehlt noch ein Zugangsschlüssel (TELEGRAM_BOT_TOKEN oder ANTHROPIC_API_KEY).", { status: 500 });
  }
  await ensureSchema(env.DB);
  await tg(env, "setWebhook", {
    url: `${url.origin}/telegram`,
    secret_token: setupCode(env),
    allowed_updates: ["message"],
  });
  await tg(env, "setMyCommands", {
    commands: [
      { command: "status", description: "Tagesstand, Gewicht, Trainings" },
      { command: "plan", description: "Trainings- und Ernährungsplan" },
      { command: "hilfe", description: "So nutzt du den Coach" },
    ],
  });
  return new Response("Fertig. Der Bot ist mit Telegram verbunden.\nÖffne jetzt Telegram und schreibe deinem Bot: /start DEINCODE", {
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    // Tolerant gegen Tippfehler am Handy: doppelte Schrägstriche,
    // Schrägstrich am Ende, Großbuchstaben.
    const path = url.pathname.replace(/\/+/g, "/").replace(/\/$/, "").toLowerCase() || "/";

    if (request.method === "POST" && path === "/telegram") {
      if (!setupCode(env) || request.headers.get("X-Telegram-Bot-Api-Secret-Token") !== setupCode(env)) {
        return new Response("forbidden", { status: 403 });
      }
      const update = await request.json().catch(() => null);
      await rememberDashboardLink(env, url.origin).catch((err) => console.error("Dashboard-Link:", err));
      // Telegram bekommt immer "ok", sonst schickt es dieselbe Nachricht in Schleife.
      const work = handleUpdate(env, update).catch((err) => console.error("Unbehandelter Fehler:", err));
      ctx.waitUntil(work);
      await work;
      return new Response("ok");
    }

    if (request.method === "GET" && path === "/dashboard") {
      try {
        await ensureSchema(env.DB);
        return await dashboardResponse(env, url);
      } catch (err) {
        console.error("Dashboard Fehler:", err);
        return new Response(`Fehler im Dashboard: ${String(err?.message || err)}`, { status: 500 });
      }
    }

    if (request.method === "GET" && path === "/setup") {
      try {
        return await setup(env, url);
      } catch (err) {
        return new Response(`Fehler: ${String(err?.message || err)}`, { status: 500 });
      }
    }

    return new Response("Fitness-Coach läuft.", { headers: { "content-type": "text/plain; charset=utf-8" } });
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(runCheckins(env).catch((err) => console.error("Check-in Fehler:", err)));
  },
};

export { handleUpdate };
