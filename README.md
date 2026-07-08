# Sprocket to Gates of Hell Converter

Projet de conversion d'un blueprint de véhicule **Sprocket** en mod jouable pour
**Call to Arms: Gates of Hell - Ostfront**.

État actuel : **jalons 0 à 6 implémentés et jalon 7 en cours**. Le projet lit les blueprints
Sprocket 2.x, construit un `Vehicle IR`, indexe les armes GoH installées, choisit
une référence compatible et génère un mod proxy validé dans un dossier de
staging. Il exporte aussi les structures blindées et les pivots en glTF 2.0.
L'installation dans GoH reste une commande explicite.

Le pipeline jouable natif ne dépend plus d'un profil de véhicule proxy par
calibre. Il sélectionne directement le meilleur canon dans l'index GoH et
conserve le proxy uniquement comme ancien outil de contrôle. La commande
`audit-library` analyse tous les dossiers `Blueprints/Vehicles` avant
conversion. Sur la bibliothèque locale actuelle : 564 véhicules analysés,
236 prêts, 3 partiels et 325 bloqués avec une raison exploitable.

Les canons partageant le même anneau et le même bone de pointage sont désormais
convertis ensemble. Chaque tube reçoit un poste GoH, un viseur et un stock
distincts. Le contrôle M6A1 génère un `76mm_m1a1` avec 96 obus et un
`37mm_kwk38t` avec 300 obus. Les montages indépendants, comme le 75 mm de caisse
et le 37 mm de tourelle du M3 Lee, restent explicitement bloqués jusqu'au rig
multi-tourelles.

Les peintures Sprocket ne sont plus remplacées par la texture du M24. Le PNG
source est copié dans `textures/editable`, puis converti en TGA 32 bits dans
`textures/runtime` pour GoH. Les décals et emblèmes sont exportés comme meshes
projetés attachés au bon bone ; chaque image conserve également son PNG
éditable. L'AV-3 exporte son camouflage `Bundfarbenanstrich_2.png`. Le contrôle
M6A1 exporte 25 décals utilisant 6 images uniques, sans ressource non résolue.

La texture runtime n'est plus une simple copie du PNG. Le convertisseur bake
la teinte RGB, la saturation, l'état, la saleté, la rugosité et le metallic du
paint job Sprocket, tout en conservant le PNG source, un aperçu PNG du résultat
et les paramètres JSON modifiables. Les roues, barbotins, tendeurs et maillons
utilisent maintenant les vraies textures `BaseColour`, `Normal`, `ARM` et
`DPMask` extraites des matériaux Addressables des pièces choisies dans Sprocket.
Le paint job `Powertrain` est appliqué par-dessus le masque de peinture ; les
anciens matériaux visuels M24 et Sherman ne sont plus utilisés.

La carrosserie conserve maintenant les UV Sprocket d'origine pour la texture
runtime, afin d'éviter l'étirement des camouflages et de garder la même densité
de motif qu'en jeu. Un atlas éditable reste généré en parallèle
(`textures/editable/s2g_vehicle_atlas.json`) pour les décals, emblèmes et le futur
éditeur de zones, mais il n'écrase plus les UV caisse/tourelle/canon/accessoires.

Les normal maps runtime sont maintenant encodées en DDS BC3/DXT5 avec mipmaps.
Les meshes bump utilisent le layout EPLY vanilla de 48 octets avec tangentes,
ce qui corrige les messages `Uncompressed normal map` et `Using bump material
on non-bump geometry` observés dans `game.log`.

Le profil casemate est généré avec `B4 Bratten` : canon fixe 30 mm, débattement
de repli `-3°/+3°`, élévation `-5°/+15°`, quatre équipiers et 144 obus. Pour
`Nova-2A`, `plan-rigs` identifie deux anneaux et trois canons puis écrit leur
hiérarchie indépendante dans `rig-plan.json`; la génération jouable
multi-tourelle reste bloquée tant que ces bones ne sont pas produits.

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

# Première interface Windows locale (http://127.0.0.1:4317)
npm run gui

node src/s2g/cli.js detect-paths --output "out\detected-paths.json"

node src/s2g/cli.js clear-cache --dry-run

node src/s2g/cli.js plan-rigs `
  "E:\Documents\My Games\Sprocket\Factions\Nova\Blueprints\Vehicles\Nova-2A.blueprint" `
  --output "out\nova_2a"

# Conversion native complete en une commande (staging uniquement)
node src/s2g/cli.js convert `
  "E:\Documents\My Games\Sprocket\Factions\Avilone\Blueprints\Vehicles\Autosave.blueprint" `
  --sprocket "E:\SteamLibrary\steamapps\common\Sprocket" `
  --goh "E:\SteamLibrary\steamapps\common\Call to Arms - Gates of Hell" `
  --output "out\mods\sprocket_to_goh" `
  --scale 25 `
  --log "out\logs\conversion.jsonl" `
  --progress-json

node src/s2g/cli.js validate-conversion "out\mods\sprocket_to_goh"

# Rafraîchit uniquement les visuels des mods déjà exportés.
node src/s2g/cli.js refresh-installed-visuals `
  --sprocket "E:\SteamLibrary\steamapps\common\Sprocket" `
  --goh "E:\SteamLibrary\steamapps\common\Call to Arms - Gates of Hell" `
  --output "out\installed_visual_refresh" `
  --dry-run

# L'installation reste une action explicite
node src/s2g/cli.js install-mod `
  "out\mods\sprocket_to_goh" `
  --goh "E:\SteamLibrary\steamapps\common\Call to Arms - Gates of Hell" `
  --dry-run

node src/s2g/cli.js uninstall-mod "sprocket_to_goh" `
  --goh "E:\SteamLibrary\steamapps\common\Call to Arms - Gates of Hell"

node src/s2g/cli.js restore-mod "sprocket_to_goh" `
  --goh "E:\SteamLibrary\steamapps\common\Call to Arms - Gates of Hell"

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

`convert` est le point d'entrée destiné à la future interface graphique. Il
enchaîne l'audit, l'index GoH, la génération du visuel natif, les textures et
emblèmes éditables, le véhicule jouable et les validateurs. Il écrit
`s2g-conversion-manifest.json` et `conversion-report.md` sans toucher au dossier
du jeu. `install-mod` refuse toute conversion invalide et tout mod installé qui
n'est pas géré par le convertisseur. L'installation est transactionnelle : la
nouvelle version est d'abord copiée dans un dossier temporaire, l'ancienne est
sauvegardée dans `s2g_backups`, puis le remplacement est effectué sans conserver
de fichiers obsolètes. Une erreur restaure automatiquement l'ancienne version.
`uninstall-mod` déplace également le mod vers les sauvegardes au lieu de le
supprimer ; `restore-mod` réinstalle la sauvegarde gérée la plus récente.
`convert --progress-json` émet des événements de progression stables de 0 à
100 % pour l'interface. `--log` conserve les mêmes événements en JSONL et
`--cancel-file <fichier>` annule proprement au prochain point de contrôle ; un
staging annulé reste non installable.
`clear-cache` supprime uniquement l'index GoH et les extractions Addressables
gérés dans `out/cache`; les autres fichiers du dossier sont conservés.

L'interface analyse le véhicule avant conversion et affiche l'audit, les canons,
les capacités réelles des racks et toutes les positions MG 3D reconnues. Les
types et quantités d'obus peuvent être répartis sans dépasser la capacité
Sprocket. Les canons partageant les mêmes racks utilisent un seul inventaire.
Chaque position MG peut recevoir une Browning .30, MG34, Browning M2 .50, DShK
12,7 mm ou Besa, avec une réserve configurable ; la position, l'orientation et
le mouvement restent ceux de la pièce 3D placée dans Sprocket. La configuration
exacte est conservée en JSON dans `out/jobs` et dans le manifeste de conversion.

Un obus proposé peut également être personnalisé par canon : vitesse initiale,
masse, charge explosive et cinq valeurs de pénétration décroissantes. Le
convertisseur copie localement la définition du canon et les modèles d'obus
nécessaires depuis l'installation GoH possédée par l'utilisateur, leur attribue
des identifiants propres au mod, puis valide leur SDL. Les canons partageant le
même pool Sprocket reçoivent automatiquement la même définition personnalisée.
Les valeurs sont bornées et l'inventaire ne peut toujours pas dépasser les
racks du blueprint.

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
maillons B1 par côté, tous positionnés automatiquement. Le placement latéral
utilise `track.separation / 2` comme bord intérieur de chenille, puis ajoute la
demi-largeur réelle du maillon Sprocket. Les supports de suspension sont
retournés avant/arrière en conservant l'axe vertical, et la mesh de maillon est
recentrée sur sa largeur pour éviter que la bande rentre visuellement dans la
caisse. Le canon de 75 mm est généré
séparément depuis ses quatre segments Sprocket sous le bone `gun_rot`. Sa
longueur et son diamètre ignorent
le scale visuel `0,5` du mantlet parent afin de conserver les dimensions du
blueprint. La structure blindée du mantelet suit maintenant la même règle : sa
position et sa rotation restent hiérarchiques, mais ses dimensions Sprocket ne
sont plus divisées par deux. Elle recouvre donc correctement l'ouverture autour
du tube.

Le profil `sprocketnative24` conserve exactement la pose validée tout en séparant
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
la puissance dérivée du moteur Sprocket, et génère des volumes de caisse, tourelle,
mantelet, chenilles, tube et culasse. Les plaques servent à calculer au plus trois
volumes convexes natifs : `body_s2g`, `turret_s2g` et, lorsqu'il existe,
`mantlet_s2g`. Le nombre de volumes au spawn ne dépend plus du nombre de plaques.
Des volumes
internes couvrent aussi le moteur, la transmission, les munitions et les
réservoirs. Le proxy Sherman et le visuel de
contrôle restent disponibles comme solutions de repli.

Le carburant est calculé depuis le blueprint : chaque réservoir reprend la
forme et les dimensions de sa pièce Sprocket ainsi que l'échelle de son
instance. La consommation utilise la constante interne Sprocket
`FuelPerKilogramPerMetre` et la masse du véhicule ; la capacité et l'autonomie
sont ensuite écrites dans `mobility_tank`. Pour l'AV-3 actuel : `168,828 L`,
`1,476 L/km` et `114,411 km`.

La mobilité n'hérite plus des valeurs du Sherman. Les rapports avant/arrière,
le rapport final, le régime maximal et le diamètre du barbotin donnent
`31,450 km/h` en marche avant et `7,863 km/h` en marche arrière. Le couple,
le coefficient de couple et le régime donnent `295,9 ch` (`14,46 ch/t`). La
surface de contact des chenilles donne `5,03 t/m²`, un coefficient terrain
GoH de `5,738` et une rotation estimée à `29,059°/s`.

Les rôles d'équipage viennent des `operatedBehaviours` des sièges Sprocket. Sur
l'AV-3, le convertisseur identifie automatiquement conducteur, tireur, chargeur,
commandant et radio-mitrailleur de caisse, puis les associe respectivement aux
places GoH `driver`, `gunner`, `charger`, `commander` et `gunner3`. Les véhicules
de un à sept membres choisissent automatiquement le profil d'équipage natif le
plus proche.

Les dimensions de chaque casier, le calibre et la longueur de l'obus servent à
calculer automatiquement sa capacité selon la meilleure des trois orientations
orthogonales. Les fonctions du projectile Sprocket (`AP`, `HE`, `HEAT`) sont
ensuite associées aux munitions disponibles du canon GoH choisi. Sur l'AV-3,
les deux casiers donnent `84 + 24 = 108` obus AP de 75 mm ; le canon démarre
avec `ammo bulletusa_75x350 ap` chargé et les 108 coups dans l'inventaire.

Les pièces de mitrailleuse Sprocket sont reconnues par GUID : Browning .30 et
MG34 pour les ports caisse/tourelle, Browning M2 .50 et DShK 12,7 mm pour le
toit. Chaque arme reçoit un point de tir orienté selon la transformation exacte
de la pièce et le membre d'équipage non-conducteur le plus proche. L'AV-3 actuel
génère trois `browning_m19a4_tank` : le radio-mitrailleur utilise celle de
caisse, le chargeur et le commandant utilisent les deux ports latéraux de
tourelle.
Chaque Browning reçoit une bande initiale de 250 coups et 1 500 cartouches de
réserve ; les réserves identiques sont regroupées dans l'inventaire du véhicule.
Le modèle 3D de chaque mitrailleuse est maintenant isolé sur deux os animés.
Les ports de caisse et de tourelle disposent d'un mouvement léger de `-10° / +10°`
en direction et de `-8° / +12°` en hauteur ; les armes de toit conservent un
débattement plus large. Le viseur et le point de tir suivent ces deux axes.

Chaque plaque générée déclare explicitement son composant GoH (`body`, `turret`
ou `mantlet`) : les pénétrations déclenchent donc les dégâts et probabilités de
perte d'équipage natives. Les variantes de destruction `_x` et `_xx`, l'os
racine `basis` et les points `FXfire*`/`FXsmoke*` sont générés automatiquement.
Le panneau de dégâts Sherman est installé sous les identifiants jouable, visuel,
proxy et détruits afin de rester disponible après les changements de squelette.
Les 85 ressources sont livrées à la fois comme fichiers libres et dans
`resource/interface/s2g_vehicle_view.pak`, comme les scènes d'interface natives.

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
L'anneau est redimensionné depuis `ringDiameter` et `ringHeight`; la culasse
utilise `breechLength` et les proportions du composant `cannonBreech`. Ces deux
pièces ne dépendent plus de l'échelle visuelle du mantelet parent.
Les réservoirs cylindriques posés sur une face utilisent l'ordre Euler Unity
`Z→X→Y` : le baril extérieur de l'AV-3 est horizontal et son point bas reste sur
la surface de placement, au lieu de traverser le pont à la verticale.
Les OBJ d'accessoires conservent leurs axes Unity/Sprocket directs ; les flags de
miroir du blueprint pilotent la réflexion locale. Les garde-boue AV-3 mesurent
ainsi `1,00 × 0,511 m` et s'étendent symétriquement de chaque côté du châssis.

Le format pris en charge est actuellement le blueprint racine Sprocket `2.x`.
Les fichiers source et les dossiers des jeux restent en lecture seule.

Une distribution Windows portable versionnée est générée avec
`tools/build-portable.ps1`. Son lanceur `SprocketToGoH.exe` embarque Node.js,
.NET et AssetStudio, ouvre uniquement une interface locale et arrête proprement
les conversions actives. L'utilisation, la vérification SHA-256 et la procédure
de mise à jour sont décrites dans
[docs/windows-portable.md](docs/windows-portable.md).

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
