# Sprocket to Gates of Hell Converter

Projet de conversion d'un blueprint de véhicule **Sprocket** en mod jouable pour
**Call to Arms: Gates of Hell - Ostfront**.

État actuel : **jalons 0 à 4 implémentés et jalon 5 en cours**. Le projet lit les blueprints
Sprocket 2.x, construit un `Vehicle IR`, indexe les armes GoH installées, choisit
une référence compatible et génère un mod proxy validé dans un dossier de
staging. Il exporte aussi les structures blindées et les pivots en glTF 2.0.
L'installation dans GoH reste une commande explicite.

## Environnement analysé

| Élément | Chemin |
|---|---|
| Sprocket | `E:\SteamLibrary\steamapps\common\Sprocket` |
| Blueprints | `E:\Documents\My Games\Sprocket\Factions` |
| Gates of Hell | `E:\SteamLibrary\steamapps\common\Call to Arms - Gates of Hell` |

L'installation contient des blueprints Sprocket JSON 2.0 récents, le GEM
Editor de GoH, un mod exemple complet, les archives de données GoH et les
plug-ins d'export officiels 3ds Max. Blender, 3ds Max et Python n'ont pas été
détectés sur la machine. Le cœur actuel utilise donc Node.js 16 sans dépendance ;
l'adaptateur Blender restera un composant Python séparé.

## Utilisation

Prérequis : Node.js 16 ou supérieur.

```powershell
npm test

node src/s2g/cli.js validate-source `
  "E:\Documents\My Games\Sprocket\Factions\Avilone\Blueprints\Vehicles\Autosave.blueprint"

node src/s2g/cli.js inspect `
  "E:\Documents\My Games\Sprocket\Factions\Avilone\Blueprints\Vehicles\Autosave.blueprint" `
  --output "out\av_3_f_1939"

node src/s2g/cli.js index-goh `
  "E:\SteamLibrary\steamapps\common\Call to Arms - Gates of Hell"

node src/s2g/cli.js match-gun `
  "E:\Documents\My Games\Sprocket\Factions\Avilone\Blueprints\Vehicles\Autosave.blueprint" `
  --goh "E:\SteamLibrary\steamapps\common\Call to Arms - Gates of Hell" `
  --output "out\av_3_f_1939"

node src/s2g/cli.js export-gltf `
  "E:\Documents\My Games\Sprocket\Factions\Avilone\Blueprints\Vehicles\Autosave.blueprint" `
  --output "out\av_3_f_1939\geometry"

node src/s2g/cli.js calibrate-scale `
  "E:\SteamLibrary\steamapps\common\Sprocket" `
  --goh "E:\SteamLibrary\steamapps\common\Call to Arms - Gates of Hell"

node src/s2g/cli.js generate-mesh-spike "out\mods\sprocket_to_goh"
node src/s2g/cli.js validate-mesh-spike "out\mods\sprocket_to_goh"

node src/s2g/cli.js generate-vehicle-visual `
  "E:\Documents\My Games\Sprocket\Factions\Avilone\Blueprints\Vehicles\Autosave.blueprint" `
  --output "out\mods\sprocket_to_goh" `
  --hull-height 2

node src/s2g/cli.js validate-vehicle-visual "out\mods\sprocket_to_goh"

node src/s2g/cli.js generate-proxy `
  "E:\Documents\My Games\Sprocket\Factions\Avilone\Blueprints\Vehicles\Autosave.blueprint" `
  --goh "E:\SteamLibrary\steamapps\common\Call to Arms - Gates of Hell" `
  --output "out\mods\sprocket_to_goh"

node src/s2g/cli.js validate-proxy `
  "out\mods\sprocket_to_goh" `
  --goh "E:\SteamLibrary\steamapps\common\Call to Arms - Gates of Hell"

node src/s2g/cli.js install-proxy `
  "out\mods\sprocket_to_goh" `
  --goh "E:\SteamLibrary\steamapps\common\Call to Arms - Gates of Hell" `
  --dry-run
```

La commande `inspect` produit :

- `vehicle.json` : représentation intermédiaire normalisée ;
- `analysis.md` : synthèse, armes, équipage, mobilité, blindage et diagnostics.

La commande `index-goh` construit un cache local depuis `gamelogic.pak`.
`match-gun` produit `gun-matches.json` et `gun-matches.md` avec les références
GoH les plus proches et les munitions recommandées.

`generate-proxy` crée un mod isolé dans `out/`. `validate-proxy` vérifie sa
structure, ses définitions SDL et ses références vanilla. `install-proxy`
refuse un dossier non géré par le convertisseur ; l'option `--dry-run` contrôle
la destination sans écrire dans le jeu.

`export-gltf` produit un fichier glTF autonome et `geometry-report.json`. Les
meshes blindés, les transformations et les pivots utiles sont conservés ; le
blindage par face reste disponible dans les métadonnées du mesh.

`generate-mesh-spike` ajoute au mod géré un cube de contrôle encodé directement
au format binaire GEM `EPLY`. Il sert à valider l'encodeur natif avant la
conversion du mesh complet du véhicule.

`generate-vehicle-visual` transforme les structures Sprocket en un mesh `EPLY`
GEM statique. Cette entité de contrôle valide la silhouette et l'échelle avant
l'intégration du rig, des armes et de l'équipage. `calibrate-scale` mesure le
rapport entre `USCrewman_LOD0` de Sprocket et un soldat assemblé depuis les
meshes GoH ; la mesure locale donne `19,983820`, arrondie à `20` unités GEM par
mètre. L'option `--hull-height` applique ensuite une hauteur de caisse demandée
à un véhicule précis ; l'AV-3 utilise `2 m`, soit un facteur effectif
`33,139051`.

Le prototype de tube et train de roulement procéduraux a été rejeté après test
dans GEM Editor : il altérait trop la silhouette Sprocket. Il reste uniquement
accessible avec `--experimental-procedural-parts`.

Le profil `--vanilla-running-gear t35 --goh <installation>` crée maintenant une
entité de comparaison séparée utilisant les deux chenilles, 34 roues et deux
suspensions du T-35. Les 38 meshes sont référencés directement dans le VFS GoH,
sans être copiés dans le mod.

Le profil `t35wide8` déporte séparément le train gauche et droit de `8` unités
GEM (`40 cm`) vers l'extérieur pour mieux reproduire la position des chenilles
visible dans Sprocket.

Les profils T-35 sont désormais des comparaisons historiques : déformer une
chenille complète ne peut pas reproduire fidèlement un véhicule Sprocket.
L'option recommandée `--sprocket-running-gear --sprocket <installation>` résout
les GUID du blueprint dans le catalogue Addressables, extrait les vrais meshes
LOD0 de Sprocket et reconstruit la chenille avec le vrai maillon sélectionné.
Pour l'AV-3, le résultat utilise 20 roues (les rouleaux sont désactivés) et 77
maillons B1 par côté, tous positionnés automatiquement.

Le format pris en charge est actuellement le blueprint racine Sprocket `2.x`.
Les fichiers source et les dossiers des jeux restent en lecture seule.

La faisabilité détaillée, l'architecture proposée, les risques et les jalons
sont décrits dans [docs/feasibility-and-roadmap.md](docs/feasibility-and-roadmap.md).
Le mapping du format effectivement observé est documenté dans
[docs/sprocket-v2-schema-mapping.md](docs/sprocket-v2-schema-mapping.md).
L'index GoH et le calcul de matching sont décrits dans
[docs/goh-reference-index-and-matching.md](docs/goh-reference-index-and-matching.md).
La génération, l'installation et le test du mod proxy sont décrits dans
[docs/proxy-mod.md](docs/proxy-mod.md).
Le format géométrique intermédiaire et ses limites sont décrits dans
[docs/geometry-gltf.md](docs/geometry-gltf.md).
Le spike GEM natif est documenté dans
[docs/eply-mesh-spike.md](docs/eply-mesh-spike.md).
Le premier mesh Sprocket natif est décrit dans
[docs/vehicle-visual.md](docs/vehicle-visual.md).
