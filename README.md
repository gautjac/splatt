# Splatt

**Décris un lieu. Tiens-toi dedans. Regarde autour.**

Splatt est un observatoire d'environnements : tu écris quelques mots — « une forêt
boréale sous les aurores », « un souk marocain à midi » — et quelques secondes plus
tard tu te tiens au centre d'un panorama 360°, libre de regarder tout autour de toi.

Local-first : chaque monde généré est sauvegardé sur ton appareil (IndexedDB) et
peut être rouvert à tout moment.

## Comment ça marche

1. **Expansion du prompt** — Claude (`claude-haiku-4-5`) transforme ta courte
   description en une consigne d'image équirectangulaire 360°×180° détaillée (en
   anglais), et rédige un titre + une narration évocatrice en français.
2. **Génération du panorama** — l'image est produite par le modèle **FLUX.dev**
   (via FAL) en 1024×512 (ratio 2:1, format équirectangulaire).
3. **Immersion** — l'image est projetée à l'intérieur d'une sphère avec **three.js**
   (`THREE.SphereGeometry`, `side: THREE.BackSide`), caméra au centre. Glisse pour
   regarder, molette pour zoomer, dérive automatique lente au repos. Sur mobile, le
   **gyroscope** (`deviceorientation`, avec la demande de permission iOS sur un tap)
   te fait tourner la tête dans la scène.

## Stack

- Vite + React 19 + TypeScript + Tailwind CSS v3
- Dexie (IndexedDB) — stockage local-first, aucune base externe
- three.js — visualiseur sphérique 360°
- Netlify Functions → API Claude (expansion + narration) et API FAL (image)

L'appel lent (Claude + génération d'image, ~10–40 s) est enveloppé dans un flux
NDJSON (`ndjsonStream`) avec battements de cœur pour ne pas dépasser le délai
d'inactivité de Netlify ; le client lit le flux et parse la dernière ligne JSON.

## Développement

```bash
npm install
npm run dev      # front seul (les fonctions nécessitent `netlify dev`)
npm run build    # tsc -b && vite build
```

Variables d'environnement (côté serveur Netlify) :

- `CLAUDE_API_KEY` — clé API Anthropic
- `FAL_API_KEY` — clé API FAL

## Notes honnêtes

- **Ce n'est pas de la géométrie « Gaussian splat »** malgré le nom : c'est un
  panorama génératif projeté sur une sphère — une approximation belle et honnête de
  l'idée d'« environnement 360° immersif ».
- **Les coutures gauche/droite** d'un panorama équirectangulaire généré peuvent être
  imparfaites selon le modèle ; on force le prompt vers un rebouclage sans couture et
  un horizon continu, mais le résultat reste génératif.
- Les URLs d'images FAL peuvent expirer ; Splatt tente de mettre l'image en cache en
  `Blob` local (best-effort, selon CORS) pour la durabilité des mondes sauvegardés.

---

Fait pour Jac. Panorama génératif · local-first.
