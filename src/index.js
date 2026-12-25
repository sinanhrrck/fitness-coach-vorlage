// Einstiegspunkt des Bots auf Cloudflare.
//   POST /telegram  -> Telegram liefert hier jede neue Nachricht ab
//   GET  /setup     -> verbindet den Bot einmalig mit Telegram
//   Zeitauslöser    -> automatische Check-ins (siehe checkins.js)

import { ensureSchema, getJSON, setJSON, claimOnce } from "./db.js";
import { tg, sendText, sendCoachReply, sendLinkButton, sendTyping, pickPhoto, downloadPhotoBase64, MENU, setDashboardLink } from "./telegram.js";
import { runCoach, statusText, planText } from "./coach.js";
import { runCheckins } from "./checkins.js";
import { dashboardResponse, manifestResponse, habitApi } from "./dashboard.js";
import { dashboardUrl, dashboardKey, keyMatches } from "./access.js";
import { ouraConfigured, ouraConnected, ouraStart, ouraFinish, ouraDisconnect, ouraRedirectUri, syncOura } from "./oura.js";
import { ICON_180, ICON_192, ICON_512, iconResponse } from "./icons.js";

const HELP = [
  "So nutzt du mich:",
  "- Foto vom Essen schicken: ich schätze Kalorien und Protein und trage es ein",
  "- Essen kurz beschreiben geht genauso",
  "- Gewicht schicken, z. B. 62,4",
  "- Nach dem Training Übungen, Sätze und Gewichte schicken",
  "- Fragen stellen, Rezepte wünschen, Probleme schildern",
  "- Gewohnheiten: sag mir, was du dir angewöhnen willst. Abhaken kannst du in der App oder hier im Chat",
  "- Erinnerungen: sag mir, woran ich dich erinnern soll (z. B. Zahnarzt-Termin)",
  "- Oura Ring: mit /verbinden kommen Schlaf, Erholung und Schritte von selbst",
  "",
  "Unter dem Eingabefeld findest du Buttons für Status, Plan, Essensvorschlag, das heutige Training und deine App.",
  "",
  "Befehle:",
  "/status - Tagesstand, Gewicht, Trainings der Woche",
  "/plan - Trainings- und Ernährungsplan",
  "/app - Link zu deiner App (für den Home-Bildschirm)",
  "/verbinden - Oura Ring verbinden",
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
    if (text === "/app" || text === "/dashboard" || text === MENU.dashboard) {
      const link = await getJSON(db, "dashboard_url", null);
      await sendText(
        env,
        chatId,
        link
          ? `Deine App:\n${link}\n\nSo kommt sie auf den Home-Bildschirm: Link im Browser öffnen (iPhone: Safari), auf Teilen tippen und "Zum Home-Bildschirm" wählen.\n\nDer Link ist nur für dich. Wer ihn kennt, sieht deine Daten, also nicht weitergeben.`
          : "Die App ist gleich bereit. Schreib mir kurz irgendetwas und versuch es dann nochmal."
      );
      return;
    }
    if (text === "/verbinden") {
      const base = await getJSON(db, "base_url", null);
      if (!ouraConfigured(env) || !base) {
        await sendText(
          env,
          chatId,
          `Oura ist auf diesem Bot noch nicht freigeschaltet. Einmalig nötig:\n\n1. Auf cloud.ouraring.com/oauth/applications anmelden und eine neue Anwendung anlegen.\n2. Als Redirect-URI eintragen:\n${base ? ouraRedirectUri(base) : "(Adresse deines Bots)/connect/oura/callback"}\n3. Client-ID und Client-Secret bei Cloudflare im Worker unter Settings, Variables and Secrets als Secrets eintragen: OURA_CLIENT_ID und OURA_CLIENT_SECRET.\n4. Danach noch einmal /verbinden schreiben.`
        );
        return;
      }
      if (await ouraConnected(db)) {
        await sendText(env, chatId, "Dein Oura Ring ist schon verbunden. Mit /trennen löst du die Verbindung.");
        return;
      }
      await sendLinkButton(env, chatId, { text: "Tippe auf den Button und melde dich bei Oura an. Danach kommen Schlaf, Erholung und Schritte von selbst.", label: "Oura verbinden", url: `${base}/connect/oura?k=${await dashboardKey(env)}` });
      return;
    }
    if (text === "/trennen") {
      await ouraDisconnect(db);
      await sendText(env, chatId, "Die Verbindung zu Oura ist getrennt. Bereits übertragene Werte bleiben erhalten.");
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
  if ((await getJSON(env.DB, "base_url", null)) !== origin) await setJSON(env.DB, "base_url", origin);
}

const page = (title, text, status = 200) =>
  new Response(
    `<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><body style="margin:0;background:#000;color:#f2f2f2;font:17px/1.5 system-ui,sans-serif;display:grid;place-items:center;min-height:100vh"><main style="max-width:26em;padding:32px"><h1 style="font-size:24px;margin:0 0 12px">${title}</h1><p style="color:#9c9c9c;margin:0">${text}</p></main></body></html>`,
    { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } }
  );

// Verbinden mit Oura: Start (Weiterleitung zu Oura) und Rückkehr.
async function ouraRoutes(env, url, path) {
  await ensureSchema(env.DB);
  if (!ouraConfigured(env)) return page("Oura ist noch nicht freigeschaltet", "Auf diesem Bot fehlen noch OURA_CLIENT_ID und OURA_CLIENT_SECRET. Schreib im Chat /verbinden, dort stehen die Schritte.", 400);
  if (path === "/connect/oura") {
    if (!(await keyMatches(env, url.searchParams.get("k") || ""))) return page("Kein Zugriff", "Öffne das Verbinden über den Button im Telegram-Chat.", 403);
    return Response.redirect(await ouraStart(env, url.origin), 302);
  }
  const result = await ouraFinish(env, url.origin, url);
  if (!result.ok) return page("Verbinden hat nicht geklappt", result.reason, 400);
  const sync = await syncOura(env, new Date(), { force: true }).catch((err) => ({ ok: false, reason: String(err?.message || err) }));
  const chatId = await getJSON(env.DB, "owner_chat_id", null);
  if (chatId) {
    await sendText(
      env,
      chatId,
      sync.ok
        ? "Dein Oura Ring ist verbunden. Schlaf, Erholung, Schritte und Stress kommen ab jetzt von selbst, nach dem Schlaf frage ich morgens nicht mehr. Die Werte erscheinen, sobald dein Ring mit der Oura-App synchronisiert hat."
        : `Dein Oura Ring ist verbunden, der erste Abgleich hat aber nicht geklappt (${sync.reason}). Ich versuche es in einer halben Stunde wieder.`
    ).catch(() => {});
  }
  return page("Oura ist verbunden", "Du kannst diese Seite schließen und zurück zu Telegram gehen.");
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
      { command: "app", description: "Link zu deiner App" },
      { command: "verbinden", description: "Oura Ring verbinden" },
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

    if (request.method === "GET" && (path === "/connect/oura" || path === "/connect/oura/callback")) {
      try {
        return await ouraRoutes(env, url, path);
      } catch (err) {
        console.error("Oura Fehler:", err);
        return page("Verbinden hat nicht geklappt", String(err?.message || err).slice(0, 200), 500);
      }
    }
    if (request.method === "GET" && path === "/apple-touch-icon.png") return iconResponse(ICON_180);
    if (request.method === "GET" && path === "/icon-192.png") return iconResponse(ICON_192);
    if (request.method === "GET" && path === "/icon-512.png") return iconResponse(ICON_512);
    if (request.method === "GET" && path === "/app.webmanifest") {
      if (!(await keyMatches(env, url.searchParams.get("k") || ""))) return new Response("Kein Zugriff.", { status: 403 });
      return manifestResponse(url.searchParams.get("k"));
    }
    if (request.method === "POST" && path === "/api/habit") {
      try {
        await ensureSchema(env.DB);
        return await habitApi(env, request, url);
      } catch (err) {
        console.error("Habit-API Fehler:", err);
        return new Response(JSON.stringify({ ok: false, error: "Fehler beim Speichern." }), { status: 500, headers: { "content-type": "application/json" } });
      }
    }

    if (request.method === "GET" && (path === "/dashboard" || path === "/app")) {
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
