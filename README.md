# Hope Road Hospital — site web

Site vitrine + téléconsultation + administration, déployé sur **Netlify** depuis **GitHub**.

## Structure
```
index.html                    Le site (page unique)
netlify/functions/sync.mjs    Synchronisation en ligne (Netlify Blobs) — route /api/sync/latest
netlify.toml                  Configuration Netlify (dossier publié = racine)
package.json                  Dépendance @netlify/blobs
.gitignore
```

## Mettre en ligne sur GitHub

```bash
cd hope-road-hospital
git init
git add .
git commit -m "Corrections + synchronisation en ligne"
git branch -M main
git remote add origin https://github.com/VOTRE-COMPTE/hope-road-hospital.git
git push -u origin main
```

Si le dépôt existe déjà, remplacez les fichiers `index.html`, `netlify/functions/sync.mjs`,
`netlify.toml`, `package.json` puis :

```bash
git add . && git commit -m "Corrections + synchronisation en ligne" && git push
```

## Connecter GitHub à Netlify (une seule fois)
1. Netlify → **Add new site** → **Import an existing project** → GitHub → choisir le dépôt.
2. Build command : *(vide)* — Publish directory : `.` (ou laisser celui de `netlify.toml`).
3. Déployer. Netlify installe automatiquement `@netlify/blobs` et déploie la fonction `sync`.

## Vérifier la synchronisation
- Ouvrir `https://VOTRE-SITE.netlify.app/api/sync/latest` : la première fois, la réponse est `{"record":null}`.
- Ouvrir le site, se connecter à l'administration, modifier un texte, cliquer sur
  **Enregistrer & Synchroniser** : le badge passe à « ☁️ Synchronisé ».
- Ouvrir le site sur un autre appareil (ou en navigation privée) : la modification doit apparaître.

## Limites connues
- La route `/api/sync` n'est pas protégée : quiconque connaît l'adresse peut modifier le contenu.
  Pour sécuriser, activer Netlify Identity ou Supabase Auth et vérifier le jeton dans `sync.mjs`.
- Les **rendez-vous** et la **base des patients** restent dans le navigateur de chaque appareil.
  Leur synchronisation entre appareils demande la configuration Supabase (`CLOUD_URL` / `CLOUD_KEY`
  dans `index.html`, et le fichier `supabase-setup.sql` qui n'est pas fourni avec ce dépôt).
