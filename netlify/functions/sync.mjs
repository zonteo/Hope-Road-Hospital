// Fonction Hope Road Hospital (Netlify Blobs) : synchronisation du contenu et mot de passe administrateur.
// Routes (toutes sous /api/sync) :
//   GET  /latest    -> contenu du site (public)                          { record: { data, updatedAt } } ou { record: null }
//   PUT  /latest    -> enregistrer le contenu, en-tête "Authorization: Bearer <mot de passe>"
//   POST /login     -> body { password } : vérifie le mot de passe administrateur
//   POST /password  -> body { current, next } : change le mot de passe (next : 12 caractères minimum)
// Mot de passe valide : celui défini dans l'administration, OU la variable Netlify SYNC_TOKEN (secours).
import { getStore } from "@netlify/blobs";
import { scryptSync, randomBytes, timingSafeEqual } from "node:crypto";

const STORE_NAME = "hope-road-hospital";
const KEY = "site-data";
const AUTH_KEY = "admin-auth";
const MAX_BYTES = 4 * 1024 * 1024; // 4 Mo (photos comprises)
const MIN_PASSWORD_LENGTH = 12;

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });

// Comparaison à temps constant (évite de deviner un mot de passe caractère par caractère)
function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}

function hashPassword(password, salt) {
  return scryptSync(String(password), salt, 64).toString("hex");
}

async function isValidPassword(store, password) {
  if (!password || typeof password !== "string") return false;
  const saved = await store.get(AUTH_KEY, { type: "json" });
  if (saved && saved.salt && saved.hash && safeEqual(hashPassword(password, saved.salt), saved.hash)) return true;
  const fallback = process.env.SYNC_TOKEN;
  return !!fallback && safeEqual(password, fallback);
}

async function isConfigured(store) {
  if (process.env.SYNC_TOKEN) return true;
  return !!(await store.get(AUTH_KEY, { type: "json" }));
}

function bearer(req) {
  const header = req.headers.get("authorization") || "";
  return header.startsWith("Bearer ") ? header.slice(7).trim() : "";
}

async function readBody(req) {
  const text = await req.text();
  if (text.length > MAX_BYTES) return { tooBig: true };
  try { return { body: JSON.parse(text) || {} }; } catch { return { invalid: true }; }
}

export default async (req) => {
  // consistency "strong" : un autre appareil voit la dernière version immédiatement.
  const store = getStore({ name: STORE_NAME, consistency: "strong" });
  const path = new URL(req.url).pathname.replace(/\/+$/, "");

  try {
    // ── Connexion administrateur ──
    if (path.endsWith("/login")) {
      if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
      if (!(await isConfigured(store))) return json({ error: "sync_not_configured" }, 503);
      const r = await readBody(req);
      if (r.tooBig) return json({ error: "payload_too_large" }, 413);
      if (r.invalid) return json({ error: "invalid_json" }, 400);
      return (await isValidPassword(store, r.body.password))
        ? json({ ok: true })
        : json({ error: "unauthorized" }, 401);
    }

    // ── Changement de mot de passe ──
    if (path.endsWith("/password")) {
      if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
      if (!(await isConfigured(store))) return json({ error: "sync_not_configured" }, 503);
      const r = await readBody(req);
      if (r.tooBig) return json({ error: "payload_too_large" }, 413);
      if (r.invalid) return json({ error: "invalid_json" }, 400);
      const { current, next } = r.body;
      if (typeof next !== "string" || next.length < MIN_PASSWORD_LENGTH) return json({ error: "weak_password" }, 400);
      if (!(await isValidPassword(store, current))) return json({ error: "unauthorized" }, 401);
      const salt = randomBytes(16).toString("hex");
      await store.setJSON(AUTH_KEY, { salt, hash: hashPassword(next, salt), updatedAt: new Date().toISOString() });
      return json({ ok: true });
    }

    // ── Contenu du site ──
    if (req.method === "GET") {
      // Une erreur de lecture renvoie 500 (et non « vide ») : le client ne réécrit jamais le cloud par-dessus.
      const saved = await store.get(KEY, { type: "json" });
      return json({ record: saved ? { data: saved.data, updatedAt: saved.updatedAt } : null });
    }

    if (req.method === "PUT" || req.method === "POST") {
      if (!(await isConfigured(store))) return json({ error: "sync_not_configured" }, 503);
      if (!(await isValidPassword(store, bearer(req)))) return json({ error: "unauthorized" }, 401);
      const r = await readBody(req);
      if (r.tooBig) return json({ error: "payload_too_large" }, 413);
      if (r.invalid) return json({ error: "invalid_json" }, 400);
      const data = r.body.data;
      const valid = data && typeof data === "object" && !Array.isArray(data) && data.topbar && data.hero && data.personnel;
      if (!valid) return json({ error: "invalid_data" }, 400);
      const record = { data, updatedAt: new Date().toISOString() };
      await store.setJSON(KEY, record);
      return json({ ok: true, updatedAt: record.updatedAt });
    }

    return json({ error: "method_not_allowed" }, 405);
  } catch (err) {
    console.error("sync error:", err);
    return json({ error: "storage_error" }, 500);
  }
};

export const config = { path: "/api/sync/*" };
