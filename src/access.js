// Zugangsschlüssel für App und Verbindungs-Links.
// Der Schlüssel wird aus dem SETUP_CODE abgeleitet. Wer den Link nicht kennt, sieht nichts.
// Der SETUP_CODE selbst steht nie in einem Link.

export async function dashboardKey(env) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(String(env.SETUP_CODE || "").trim()), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode("fitness-coach-dashboard-v1"));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 40);
}

export async function dashboardUrl(env, origin) {
  return `${origin}/app?k=${await dashboardKey(env)}`;
}

// Prüft den Schlüssel aus einer Adresse.
export async function keyMatches(env, given) {
  if (!env.SETUP_CODE) return false;
  const expected = await dashboardKey(env);
  return typeof given === "string" && given.length === expected.length && given === expected;
}
