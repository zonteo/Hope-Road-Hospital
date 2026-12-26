// Fonction Hope Road Hospital (Netlify Blobs) : contenu du site, mot de passe administrateur et espace personnel.
// Routes (toutes sous /api/sync) :
//   GET  /latest        -> contenu du site (public)                      { record: { data, updatedAt } } ou { record: null }
//   PUT  /latest        -> enregistrer le contenu (Authorization: Bearer <mot de passe administrateur>)
//   POST /login         -> body { password } : vérifie le mot de passe administrateur
//   POST /password      -> body { current, next } : change le mot de passe administrateur (12 caractères minimum)
//   POST /staff-code    -> (administrateur) body { matricule, code } : définit le code d'accès personnel d'un membre
//   POST /staff-login   -> body { matricule, code } : connexion personnelle, renvoie la fiche du membre
//   POST /staff-update  -> body { matricule, code, changes } : le membre actualise ses propres informations
import { getStore } from "@netlify/blobs";
import { scryptSync, randomBytes, timingSafeEqual } from "node:crypto";

const STORE_NAME = "hope-road-hospital";
const KEY = "site-data";
const AUTH_KEY = "admin-auth";
const STAFF_KEY = "staff-auth";
const MAX_BYTES = 4 * 1024 * 1024;   // 4 Mo (photos comprises)
const MIN_PASSWORD_LENGTH = 12;
const MAX_ATTEMPTS = 5;
const LOCK_MS = 15 * 60 * 1000;
// Champs que le membre peut modifier lui-même (le reste est réservé à l'administration)
const STAFF_EDITABLE = ["tel", "email", "diplome", "ordre", "naissance", "lieu", "desc", "photo"];
// Champs renvoyés à l'interface du membre
const STAFF_VISIBLE = ["name", "role", "matricule", "sexe", "statut", "embauche", ...STAFF_EDITABLE];

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}
function hashSecret(secret, salt) {
  return scryptSync(String(secret), salt, 64).toString("hex");
}
function makeHash(secret) {
  const salt = randomBytes(16).toString("hex");
  return { salt, hash: hashSecret(secret, salt) };
}
function checkHash(secret, record) {
  return !!(record && record.salt && record.hash && safeEqual(hashSecret(secret, record.salt), record.hash));
}

async function isValidPassword(store, password) {
  if (!password || typeof password !== "string") return false;
  const saved = await store.get(AUTH_KEY, { type: "json" });
  if (saved && checkHash(password, saved)) return true;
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
const normMat = (m) => String(m || "").trim().toUpperCase();
const validCode = (c) => typeof c === "string" && /^\d{6}$/.test(c);

function findMember(data, matricule) {
  const m = normMat(matricule);
  if (!m) return null;
  for (const svc of (data.personnel && data.personnel.services) || []) {
    for (const p of svc.staff || []) {
      if (normMat(p.matricule) === m) return p;
    }
  }
  return null;
}
function visibleFields(p) {
  const out = {};
  STAFF_VISIBLE.forEach((k) => { out[k] = p[k] ?? ""; });
  return out;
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
      return (await isValidPassword(store, r.body.password)) ? json({ ok: true }) : json({ error: "unauthorized" }, 401);
    }

    // ── Changement du mot de passe administrateur ──
    if (path.endsWith("/password")) {
      if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
      if (!(await isConfigured(store))) return json({ error: "sync_not_configured" }, 503);
      const r = await readBody(req);
      if (r.tooBig) return json({ error: "payload_too_large" }, 413);
      if (r.invalid) return json({ error: "invalid_json" }, 400);
      const { current, next } = r.body;
      if (typeof next !== "string" || next.length < MIN_PASSWORD_LENGTH) return json({ error: "weak_password" }, 400);
      if (!(await isValidPassword(store, current))) return json({ error: "unauthorized" }, 401);
      await store.setJSON(AUTH_KEY, { ...makeHash(next), updatedAt: new Date().toISOString() });
      return json({ ok: true });
    }

    // ── Définir le code d'accès personnel (administrateur) ──
    if (path.endsWith("/staff-code")) {
      if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
      if (!(await isValidPassword(store, bearer(req)))) return json({ error: "unauthorized" }, 401);
      const r = await readBody(req);
      if (r.tooBig) return json({ error: "payload_too_large" }, 413);
      if (r.invalid) return json({ error: "invalid_json" }, 400);
      const mat = normMat(r.body.matricule), code = String(r.body.code || "");
      if (!mat) return json({ error: "invalid_matricule" }, 400);
      if (!validCode(code)) return json({ error: "invalid_code" }, 400);
      const site = await store.get(KEY, { type: "json" });
      if (!site || !findMember(site.data, mat)) return json({ error: "unknown_member" }, 404);
      const all = (await store.get(STAFF_KEY, { type: "json" })) || {};
      all[mat] = { ...makeHash(code), attempts: 0, lockUntil: 0, updatedAt: new Date().toISOString() };
      await store.setJSON(STAFF_KEY, all);
      return json({ ok: true });
    }

    // ── Connexion personnelle et actualisation de sa propre fiche ──
    if (path.endsWith("/staff-login") || path.endsWith("/staff-update")) {
      if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
      const r = await readBody(req);
      if (r.tooBig) return json({ error: "payload_too_large" }, 413);
      if (r.invalid) return json({ error: "invalid_json" }, 400);
      const mat = normMat(r.body.matricule), code = String(r.body.code || "");
      const all = (await store.get(STAFF_KEY, { type: "json" })) || {};
      const rec = all[mat];
      const now = Date.now();
      if (!rec || (rec.lockUntil && rec.lockUntil > now)) return json({ error: "unauthorized" }, 401);
      if (!validCode(code) || !checkHash(code, rec)) {
        rec.attempts = (rec.attempts || 0) + 1;
        if (rec.attempts >= MAX_ATTEMPTS) { rec.attempts = 0; rec.lockUntil = now + LOCK_MS; }
        all[mat] = rec;
        await store.setJSON(STAFF_KEY, all);
        return json({ error: "unauthorized" }, 401);
      }
      rec.attempts = 0; rec.lockUntil = 0; all[mat] = rec;
      await store.setJSON(STAFF_KEY, all);

      const site = await store.get(KEY, { type: "json" });
      const member = site && findMember(site.data, mat);
      if (!member) return json({ error: "unknown_member" }, 404);

      if (path.endsWith("/staff-login")) return json({ ok: true, member: visibleFields(member) });

      // staff-update : seuls les champs autorisés sont modifiés, sur cette seule fiche
      const changes = r.body.changes || {};
      for (const k of Object.keys(changes)) {
        if (!STAFF_EDITABLE.includes(k)) return json({ error: "forbidden_field", field: k }, 400);
        if (typeof changes[k] !== "string") return json({ error: "invalid_data", field: k }, 400);
        if (k === "photo" && changes[k].length > 400000) return json({ error: "photo_too_large" }, 413);
        if (k !== "photo" && changes[k].length > 2000) return json({ error: "invalid_data", field: k }, 400);
      }
      Object.assign(member, changes);
      const record = { data: site.data, updatedAt: new Date().toISOString() };
      await store.setJSON(KEY, record);
      return json({ ok: true, member: visibleFields(member), updatedAt: record.updatedAt });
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
