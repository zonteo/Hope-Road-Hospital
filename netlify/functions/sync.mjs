// Fonction de synchronisation Hope Road Hospital (Netlify Blobs).
// Routes : GET  /api/sync/latest  -> { record: { data, updatedAt } } ou { record: null }
//          PUT  /api/sync/latest  -> body { data }  (enregistre le contenu du site)
import { getStore } from "@netlify/blobs";

const STORE_NAME = "hope-road-hospital";
const KEY = "site-data";
const MAX_BYTES = 4 * 1024 * 1024; // 4 Mo (photos comprises)

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });

export default async (req) => {
  // consistency "strong" : un autre appareil voit la dernière version immédiatement.
  const store = getStore({ name: STORE_NAME, consistency: "strong" });
  try {
    if (req.method === "GET") {
      // Une erreur de lecture renvoie 500 (et non « vide ») : le client ne réécrit jamais le cloud par-dessus.
      const saved = await store.get(KEY, { type: "json" });
      return json({ record: saved ? { data: saved.data, updatedAt: saved.updatedAt } : null });
    }

    if (req.method === "PUT" || req.method === "POST") {
      const text = await req.text();
      if (text.length > MAX_BYTES) return json({ error: "payload_too_large" }, 413);

      let body;
      try { body = JSON.parse(text); } catch { return json({ error: "invalid_json" }, 400); }

      const data = body && body.data;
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
