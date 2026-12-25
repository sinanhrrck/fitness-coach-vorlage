// Alles, was mit Telegram spricht.

const API = "https://api.telegram.org";

export async function tg(env, method, body) {
  const res = await fetch(`${API}/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new Error(`Telegram ${method} fehlgeschlagen: ${data.description || res.status}`);
  }
  return data.result;
}

// Telegram erlaubt höchstens 4096 Zeichen pro Nachricht.
export function splitMessage(text, max = 4000) {
  const parts = [];
  let rest = String(text).trim();
  while (rest.length > max) {
    let cut = rest.lastIndexOf("\n", max);
    if (cut < max * 0.5) cut = rest.lastIndexOf(" ", max);
    if (cut < max * 0.5) cut = max;
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) parts.push(rest);
  return parts;
}

// Feste Menü-Buttons unter dem Eingabefeld.
export const MENU = {
  status: "📊 Status",
  plan: "📋 Plan",
  food: "🍽 Was soll ich essen?",
  training: "🏋️ Training heute",
  dashboard: "📱 App",
};

// Adresse des Dashboards. Ist sie bekannt, bekommt das Menü einen Button,
// der das Dashboard direkt in Telegram öffnet.
let dashboardLink = null;
export function setDashboardLink(url) {
  dashboardLink = url || null;
}

// buttons: Liste von Antworten zum Antippen -> eigene Tastatur für diese Frage
//          null  -> das feste Menü
//          false -> gar keine Tastatur mitschicken
export function buildKeyboard(buttons) {
  if (buttons === false) return undefined;
  if (Array.isArray(buttons) && buttons.length >= 2) {
    const rows = [];
    for (let i = 0; i < buttons.length; i += 2) rows.push(buttons.slice(i, i + 2).map((text) => ({ text })));
    return { keyboard: rows, resize_keyboard: true, one_time_keyboard: true };
  }
  const rows = [
    [{ text: MENU.status }, { text: MENU.plan }],
    [{ text: MENU.food }, { text: MENU.training }],
  ];
  if (dashboardLink) rows.push([{ text: MENU.dashboard, web_app: { url: dashboardLink } }]);
  return { keyboard: rows, resize_keyboard: true };
}

export async function sendText(env, chatId, text, buttons = null) {
  const parts = splitMessage(text);
  for (let i = 0; i < parts.length; i++) {
    const body = { chat_id: chatId, text: parts[i] };
    // Die Tastatur hängt nur an der letzten Nachricht.
    const markup = i === parts.length - 1 ? buildKeyboard(buttons) : undefined;
    if (!markup) {
      await tg(env, "sendMessage", body);
      continue;
    }
    try {
      await tg(env, "sendMessage", { ...body, reply_markup: markup });
    } catch (err) {
      // Lehnt Telegram die Tastatur ab, kommt die Nachricht trotzdem an.
      console.error("Tastatur abgelehnt, sende ohne:", err);
      await tg(env, "sendMessage", body);
    }
  }
}

// Schickt eine Antwort des Coachs: erst der Text, dann eventuelle Anhänge
// (z. B. ein frisch gespeicherter Plan). Die Buttons hängen an der letzten Nachricht.
export async function sendCoachReply(env, chatId, { reply, buttons = null, attachments = [], link = null }) {
  const messages = [reply, ...attachments];
  for (let i = 0; i < messages.length; i++) {
    const last = i === messages.length - 1 && !link;
    await sendText(env, chatId, messages[i], last ? buttons : false);
  }
  // Ein Link-Button (z. B. "Oura verbinden") kommt als eigene Nachricht mit einem Button direkt darunter.
  if (link) await sendLinkButton(env, chatId, link);
}

export async function sendLinkButton(env, chatId, { text, label, url }) {
  await tg(env, "sendMessage", { chat_id: chatId, text, reply_markup: { inline_keyboard: [[{ text: label, url }]] } });
}

export async function sendTyping(env, chatId) {
  try {
    await tg(env, "sendChatAction", { chat_id: chatId, action: "typing" });
  } catch {
    // nicht wichtig
  }
}

// Wählt aus den Größen, die Telegram für ein Foto liefert, eine mittlere:
// groß genug zum Erkennen, klein genug für Tempo und Kosten.
export function pickPhoto(sizes) {
  if (!Array.isArray(sizes) || sizes.length === 0) return null;
  const sorted = [...sizes].sort((a, b) => a.width * a.height - b.width * b.height);
  const fitting = sorted.filter((s) => Math.max(s.width, s.height) <= 1280);
  return fitting.length ? fitting[fitting.length - 1] : sorted[0];
}

function toBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export async function downloadPhotoBase64(env, fileId) {
  const file = await tg(env, "getFile", { file_id: fileId });
  const res = await fetch(`${API}/file/bot${env.TELEGRAM_BOT_TOKEN}/${file.file_path}`);
  if (!res.ok) throw new Error(`Foto konnte nicht geladen werden (${res.status})`);
  return toBase64(await res.arrayBuffer());
}
