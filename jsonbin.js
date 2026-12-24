// Fonction Netlify : relais sécurisé vers JSONBin.io.
// La clé JSONBin reste sur Netlify (variables d'environnement) et n'apparaît jamais dans la page.
//   GET  /.netlify/functions/jsonbin/latest  -> lit la dernière version des données
//   PUT  /.netlify/functions/jsonbin         -> enregistre les données (corps JSON)

const MAX_BYTES = 5 * 1024 * 1024; // limite de sécurité : 5 Mo

exports.handler = async (event) => {
  const BIN_ID = process.env.JSONBIN_BIN_ID;
  const KEY = process.env.JSONBIN_MASTER_KEY;
  if (!BIN_ID || !KEY) {
    return { statusCode: 500, body: JSON.stringify({ error: 'Configuration Netlify manquante' }) };
  }

  const isLatest = /\/latest\/?$/.test(event.path || '');
  const method = event.httpMethod;

  let url, init;
  if (method === 'GET' && isLatest) {
    url = `https://api.jsonbin.io/v3/b/${BIN_ID}/latest`;
    init = { method: 'GET', headers: { 'X-Master-Key': KEY } };
  } else if (method === 'PUT' && !isLatest) {
    const body = event.body || '';
    if (body.length > MAX_BYTES) {
      return { statusCode: 413, body: JSON.stringify({ error: 'Données trop volumineuses' }) };
    }
    url = `https://api.jsonbin.io/v3/b/${BIN_ID}`;
    init = { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Master-Key': KEY }, body };
  } else {
    return { statusCode: 405, body: JSON.stringify({ error: 'Méthode non autorisée' }) };
  }

  try {
    const res = await fetch(url, init);
    const text = await res.text();
    return { statusCode: res.status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }, body: text };
  } catch (e) {
    return { statusCode: 502, body: JSON.stringify({ error: 'JSONBin injoignable' }) };
  }
};
