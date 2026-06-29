# Sprocket to Gates of Hell Converter

Projet de conversion d'un blueprint de véhicule **Sprocket** en mod jouable pour
**Call to Arms: Gates of Hell - Ostfront**.

État actuel : **jalons 0 à 5 implémentés et jalon 6 en cours**. Le projet lit les blueprints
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
  --scale 25 `
  --sprocket-running-gear `
  --sprocket "E:\SteamLibrary\steamapps\common\Sprocket"

node src/s2g/cli.js validate-vehicle-visual "out\mods\sprocket_to_goh"

node src/s2g/cli.js generate-playable `
  "E:\Documents\My Games\Sprocket\Factions\Avilone\Blueprints\Vehicles\Autosave.blueprint" `
  --output "out\mods\sprocket_to_goh" `
  --goh "E:\SteamLibrary\steamapps\common\Call to Arms - Gates of Hell"

node src/s2g/cli.js validate-playable "out\mods\sprocket_to_goh"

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

`generate-vehicle-visual` transforme les structures Sprocket en meshes `EPLY`
GEM. Pour une arme `TURRET_MAIN`, la caisse, la tourelle et le mantelet sont
séparés automatiquement puis attachés aux bones revolute `turret` et `gun_rot`
depuis les pivots du blueprint. Cette entité valide le rig géométrique avant
l'intégration gameplay de l'arme et de l'équipage. `calibrate-scale` mesure le
rapport entre `USCrewman_LOD0` de Sprocket et un soldat assemblé depuis les
meshes GoH ; la mesure locale donne `19,983820`, arrondie à `20` unités GEM par
mètre. `--hull-height` reste disponible, mais le retour comparatif dans GEM
Editor fixe maintenant l'AV-3 à une échelle explicite `25`, plus proche du
Sherman et du soldat de référence.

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
maillons B1 par côté, tous positionnés automatiquement. Une contrainte de
collision place maintenant le bord intérieur des chenilles `2 cm` au-delà du
flanc de caisse. Le canon de 75 mm est généré séparément depuis ses quatre
segments Sprocket sous le bone `gun_rot`. Sa longueur et son diamètre ignorent
le scale visuel `0,5` du mantlet parent afin de conserver les dimensions du
blueprint. La structure blindée du mantelet suit maintenant la même règle : sa
position et sa rotation restent hiérarchiques, mais ses dimensions Sprocket ne
sont plus divisées par deux. Elle recouvre donc correctement l'ouverture autour
du tube.

Le profil `sprocketnative23` conserve exactement la pose validée tout en séparant
les 1 312 sommets de plaques entre `body.ply`, `turret.ply` et
`gun_mount.ply`. Le pivot de tourelle vient du `turretRing`; le pivot
d'élévation vient des `trunnions`, avec les limites Sprocket `-13° / +21,3°`.
Le mantelet et son pivot `gun_rot` forment le composant destructible `mantlet`,
tandis que le tube reste le composant `gun`. Les volumes de blindage utilisent les préfixes natifs `body`, `turret`
et `mantlet`, ce qui permet de neutraliser la tourelle sans assimiler ses dégâts
à ceux du châssis.

`generate-playable` produit une entité séparée
`s2g_av_3_f_1939_native_playable`. Elle raccorde le rig natif au `75mm_m3`
sélectionné par le matching, crée cinq places d'équipage, applique la masse et
la puissance du proxy équilibré, et génère des volumes de caisse, tourelle,
mantelet, chenilles, tube et culasse. Les 351 faces blindées deviennent 351
polyèdres EVLM fermés, convexes et indépendants (`5` à `80 mm`). Des volumes
internes couvrent aussi le moteur, la transmission, les munitions et les
réservoirs. Le proxy Sherman et le visuel de
contrôle restent disponibles comme solutions de repli.

Les 20 roues utilisent maintenant des bones GoH `revolute`, l'axe transversal
standard et leur rayon Sprocket. Les chenilles sont exposées sous `trackl` et
`trackr` avec les drivers `trackleft`/`trackright` et un matériau de chenille
GoH. Les fichiers gauche et droit possèdent maintenant une section binaire
`SKIN` vanilla : `body` et quatre bones de suspension par côté. Les maillons du
brin supérieur restent liés à la caisse ; les maillons bas proches des bogies
suivent leur suspension avec une transition pondérée vers `body`.
Les roues suivent aussi la convention de nommage obligatoire observée dans les
modèles vanilla : `wheell1…wheell10` et `wheelr1…wheelr10`.
Les huit roues porteuses de chaque côté sont réparties automatiquement en quatre
bones `prizmatic` `suspension_l1…l4` / `suspension_r1…r4`, deux roues par bogie.
La course vient du bras et de l'angle de suspension Sprocket ; l'amortisseur
pilote la vitesse de réponse GoH. Pour l'AV-3 : bras `50 mm`, angle `-5°`, course
`±49,81 mm`, amortisseur `10000`, réponse `0,15`. L'imbrication conserve la pose
globale validée avec une erreur mesurée nulle.
Il extrait aussi les modèles référencés par les `trackWheelMount`. Pour l'AV-3,
la suspension `leafSpringSuspension` apporte neuf sous-meshes : support, deux
bras, deux bogies et quatre axes. Les supports du barbotin et du tendeur sont
également exportés depuis leurs GUID Sprocket.
Les meshes génériques d'axe (`modelLength=1000`, `modelRadius=100`) sont
redimensionnés selon la largeur et le diamètre réels des roues, au lieu d'être
exportés à leur taille de gabarit.
Après redimensionnement, chaque axe est recalé par ses bounds : son extrémité
extérieure s'arrête au centre de la roue et toute sa longueur pointe vers le
châssis, sans tige dépassant à l'extérieur de la chenille.

Le même pipeline exporte maintenant les pièces externes placées dans le
blueprint. Pour l'AV-3 : 88 instances, 94 sous-meshes et 35 types de pièces,
répartis entre `body`, `turret` et `gun` afin de suivre le rig. Huit sous-meshes
internes supplémentaires sont également exportés et attachés au bone correct :
direction, trois réservoirs, anneau de tourelle, mécanisme de pointage, tourillons
et culasse. Ils restent naturellement masqués par le blindage fermé mais sont
visibles dans les ouvertures et pourront piloter les futurs modules de dégâts.
Les réservoirs cylindriques posés sur une face utilisent l'ordre Euler Unity
`Z→X→Y` : le baril extérieur de l'AV-3 est horizontal et son point bas reste sur
la surface de placement, au lieu de traverser le pont à la verticale.
Les OBJ d'accessoires conservent leurs axes Unity/Sprocket directs ; les flags de
miroir du blueprint pilotent la réflexion locale. Les garde-boue AV-3 mesurent
ainsi `1,00 × 0,511 m` et s'étendent symétriquement de chaque côté du châssis.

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
La première entité native jouable et sa procédure de test sont décrites dans
[docs/playable-vehicle.md](docs/playable-vehicle.md).
