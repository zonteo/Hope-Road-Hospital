mkdir -p netlify/functions
cp chemin/vers/hope-road-hospital/netlify/functions/sync.mjs netlify/functions/
git add netlify/functions/sync.mjs
git commit -m "Ajout de la fonction de synchronisation"
git push
