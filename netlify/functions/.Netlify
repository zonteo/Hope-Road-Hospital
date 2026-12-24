// Fonction Netlify : lecture et écriture des données du site dans Netlify Blobs.
// Aucun compte externe ni clé à configurer : le stockage est inclus dans le site Netlify.
//   GET  /.netlify/functions/sync  -> renvoie { record: { data: ... } }
//   PUT  /.netlify/functions/sync  -> enregistre le corps { data: ... }

import { getStore } from "@netlify/blobs";

const MAX_BYTES = 5 * 1024 * 1024; // limite de sécurité : 5 Mo
const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

export default async (req) => {
  const store = getStore("hope-road-hospital");

  if (req.method === "GET") {
    const data = await store.get("state", { type: "json" });
    return json({ record: { data: data || {} } });
  }

  if (req.method === "PUT") {
    const text = await req.text();
    if (text.length > MAX_BYTES) return json({ error: "Données trop volumineuses" }, 413);
    let body;
    try {
      body = JSON.parse(text);
    } catch (e) {
      return json({ error: "JSON invalide" }, 400);
    }
    if (!body || typeof body.data !== "object" || body.data === null) {
      return json({ error: "Format invalide" }, 400);
    }
    await store.setJSON("state", body.data);
    return json({ ok: true });
  }

  return json({ error: "Méthode non autorisée" }, 405);
};
