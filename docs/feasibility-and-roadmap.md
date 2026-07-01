# Faisabilité et feuille de route

> État au 28 juin 2026 : les jalons 0 à 4 sont implémentés et le jalon 5 est en
> cours. Le mod proxy a été validé dans GEM Editor : spawn, équipage et absence
> de crash confirmés. L'export glTF est fonctionnel. Un encodeur binaire `EPLY`
> direct, une entité cube de contrôle et un visuel AV-3 propre sont validés. Le
> premier train de roulement procédural a été rejeté après inspection éditeur.

## 1. Verdict

Le projet est faisable, mais pas comme une conversion monolithique garantie
sans retouche pour tous les véhicules.

Le bon objectif est un pipeline progressif qui produit :

1. une analyse fiable du blueprint ;
2. un véhicule proxy réellement spawnable dans GoH ;
3. le modèle Sprocket converti avec tourelle et canon fonctionnels ;
4. des volumes, statistiques et munitions affinés ;
5. un rapport de confiance et des points de correction manuelle.

Le parseur, les statistiques, la classification, le mod proxy et l'index des
armes GoH présentent un risque faible. Le principal risque technique est la
sortie 3D native GEM : GoH utilise des meshes binaires `EPLY`, des squelettes
texte `.mdl`, des volumes `.vol` et des animations binaires `.anm`. Les outils
installés fournissent `GemExport` pour 3ds Max, mais aucun exporteur Blender
officiel n'a été détecté.

Une automatisation élevée est réaliste pour les chars conventionnels. Un taux
de 100 % sans correction manuelle n'est pas réaliste pour les véhicules
exotiques, multi-tourelles, les décorations propriétaires Sprocket et la
destruction avancée.

## 2. Constats vérifiés sur cette installation

### Sprocket

Le blueprint récent analysé est :

`E:\Documents\My Games\Sprocket\Factions\Avilone\Blueprints\Vehicles\Autosave.blueprint`

Il utilise le format JSON racine `2.0` et annonce Sprocket `0.2.51.36`. Il
contient :

- un en-tête avec nom, masse, date et coût ;
- 49 blueprints de composants ;
- 127 objets avec relations parent/enfant et transformations ;
- 6 meshes de structures blindées ;
- des sommets, arêtes et faces avec épaisseurs par sommet ;
- moteur, transmission, chenilles, suspension, tourelle et panier ;
- canon, segments de tube, débattements, obus et racks ;
- sièges et postures d'équipage.

Le véhicule exemple expose notamment :

- nom : `AV-3 F 1939` ;
- masse : `20 462 kg` ;
- châssis : `6 000 x 1 662 mm` ;
- canon : `75 mm` ;
- élévation : `-13° / +21,3°` ;
- cinq sièges occupés ;
- blindage directement porté par les faces du mesh.

Conclusion : la géométrie principale, les pivots, la masse, l'armement, les
munitions et l'équipage peuvent être reconstruits depuis le blueprint actuel.
Les accessoires référencés uniquement par GUID ou modèle interne devront être
mappés vers des équivalents, simplifiés ou signalés comme non convertis.

### Gates of Hell

L'installation fournit :

- `binaries\x64\call_to_arms_ed.exe` : GEM Editor ;
- `mods\template` : structure officielle minimale d'un mod local ;
- `mods\Denmark` : mod complet avec véhicules suivis ;
- `mods\tools\plug-ins` : exporteurs `GemExport` 3ds Max jusqu'aux dossiers
  2024 et 2025 ;
- des archives `.pak` lisibles comme ZIP ;
- des définitions de véhicule `.def`, blindage `.ext`, squelette `.mdl`,
  meshes `.ply`/`EPLY`, volumes `.vol` et animations `.anm` ;
- les tables d'armes et d'obus dans `resource\gamelogic.pak` ;
- les entités de munitions dans `resource\entity\inventory.pak`.

Les données vanilla contiennent déjà les paramètres nécessaires au matching :
calibre, vitesse par type d'obus, temps de rechargement, précision, courbes de
pénétration et dégâts. Par exemple, le `75mm_kwk40` installé définit ses
vitesses AP/APCR/HE/HEAT et ses pénétrations par distance.

Conclusion : la base de référence doit être construite automatiquement depuis
l'installation locale, puis mise en cache avec la version ou le hash des
archives. Il ne faut pas embarquer une copie figée des données GoH.

## 3. Niveau de faisabilité

| Fonction | Faisabilité | Risque principal |
|---|---:|---|
| Lecture blueprint Sprocket 0.2 | Élevée | Schéma non documenté et évolutif |
| Fiche JSON normalisée | Élevée | Valeurs absentes selon le véhicule |
| Mesh caisse/tourelle | Élevée | Transformations et faces invalides |
| Décorations Sprocket | Moyenne | GUID sans géométrie dans le blueprint |
| Détection tourelle/casemate | Élevée | Montages atypiques |
| Blindage par plaques | Élevée | Regroupement des faces en volumes GoH |
| Mobilité et classification | Élevée | Conversion non équivalente 1:1 |
| Matching armes GoH | Élevée | Résolution des macros/includes SDL |
| Mod proxy spawnable | Élevée | Validation obligatoire dans l'éditeur |
| Export mesh natif GoH | Moyenne | Format binaire `EPLY` |
| Tourelle et élévation | Moyenne à élevée | Axes et pivots GEM |
| Roues et chenilles avancées | Moyenne | Rig et conventions de nommage |
| Destruction complète | Faible à moyenne | Variantes, volumes et animations dédiées |
| Textures automatiques fidèles | Moyenne | UV, assets internes et licences |

## 4. Périmètre du premier MVP

Le premier MVP ne cherche pas encore la fidélité visuelle complète. Il doit :

- accepter un blueprint Sprocket JSON 2.0 ;
- produire `vehicle.json` et un rapport lisible ;
- indexer les armes et obus de l'installation GoH ;
- classifier le véhicule et choisir une arme GoH de référence ;
- générer un mod local dans un dossier de staging ;
- utiliser temporairement un modèle proxy GoH référencé, sans copier les
  assets vanilla ;
- être spawnable dans GEM Editor avec équipage, canon, munitions, blindage
  simplifié et mobilité cohérente ;
- ne jamais écrire dans le dossier du jeu sans commande d'installation
  explicite ;
- signaler toute donnée estimée avec un score de confiance.

Le premier type supporté sera un char conventionnel à une tourelle et un canon.
Le second profil sera une casemate. Les multi-tourelles ne doivent être ajoutées
qu'après validation de ces deux profils.

## 5. Architecture proposée

```mermaid
flowchart LR
    BP["Blueprint Sprocket"] --> SI["Importeur versionné"]
    SI --> IR["Vehicle IR normalisé"]
    IR --> VA["Validation et confiance"]
    IR --> GE["Pipeline géométrique"]
    PAK["Archives GoH installées"] --> RI["Index local de références"]
    RI --> BA["Matching et équilibrage"]
    IR --> BA
    VA --> MW["Générateur de mod"]
    GE --> MW
    BA --> MW
    MW --> ST["Dossier de staging"]
    ST --> ED["Validation GEM Editor"]
```

Arborescence cible :

```text
src/s2g/
  cli.js
  domain/
    vehicle-ir.js
    diagnostics.js
  sprocket/
    loader.js
    relationships.js
    geometry.js
    adapters/
      v2.js
  goh/
    pak-reader.js
    sdl-parser.js
    reference-index.js
    mod-writer.js
    templates/
  geometry/
    coordinate-system.js
    scene-builder.js
    part-classifier.js
    goh_mesh/
  balance/
    classifier.js
    gun-matcher.js
    mobility.js
    armor.js
    cost.js
  validation/
    source.js
    geometry.js
    gameplay.js
    export.js
  reports/
    json-report.js
    markdown-report.js
  blender_addon/          # Python, ajouté avec le jalon 4
  ui/                     # ajouté après stabilisation du CLI
tests/
  fixtures/               # fixtures synthétiques ou autorisées
  unit/
  integration/
schemas/
  vehicle-ir.schema.json
```

### Modèle intermédiaire `Vehicle IR`

Le cœur ne doit dépendre ni de Blender ni de GoH. Le modèle intermédiaire doit
contenir :

- identité et version source ;
- unités normalisées SI ;
- caisse, tourelles et structures avec hiérarchie ;
- vertices, faces, normales et épaisseurs ;
- transformations et pivots ;
- armes, montages et profils `TURRET_MAIN`, `CASEMATE_MAIN`,
  `FIXED_HULL_GUN`, `SECONDARY_TURRET`, `COAXIAL_MG`, `HULL_MG` ;
- moteur, transmission, chenilles et mobilité calculée ;
- équipage, rôles, positions et zones interdites ;
- munitions, racks et quantités ;
- classification, coût et rareté ;
- provenance de chaque valeur : `source`, `derived`, `matched`, `fallback` ;
- diagnostics avec sévérité et score de confiance.

Cette séparation permet de tester toute la conversion métier sans lancer
Blender ou le jeu.

## 6. Décisions techniques

### Cœur et interface

- Le cœur du jalon 1 utilise Node.js 16 sans dépendance, seul runtime détecté
  sur la machine. Le `Vehicle IR` JSON maintient l'indépendance du langage.
- Python restera réservé au futur add-on Blender lorsqu'un runtime Blender sera
  disponible.
- CLI obligatoire avant l'interface graphique.
- Technologie d'interface choisie seulement après stabilisation des commandes
  `inspect`, `index-goh`, `convert` et `validate`.
- Configuration JSON avec les trois chemins fournis et un dossier de staging
  dans le workspace.

### Lecture GoH

- Lire les `.pak` directement avec `zipfile`, sans extraction globale.
- Construire un parseur SDL à accolades conservant commentaires, macros,
  `include` et `from` ; éviter une collection de regex fragiles.
- Générer un index local dérivé des fichiers installés.
- Référencer les armes et assets vanilla par leur identifiant VFS ; ne pas les
  recopier dans le mod généré.

### Coordonnées et échelle

Les meshes Sprocket observés sont en mètres. La première hypothèse de 10 unités
GEM par mètre a produit un véhicule deux fois trop petit dans l'éditeur. La
calibration lit désormais directement `USCrewman_LOD0` dans le bundle Unity
Sprocket (`1,758056`) et un soldat assemblé dans `humanskin.pak` (`35,132673`).
Le rapport brut est `19,983820`, arrondi à un facteur moteur de `20`, soit
environ 5 cm par unité GEM. Le remappage d'axes est
Sprocket `(largeur, hauteur, longueur)` vers GEM
`(longueur, largeur, hauteur)`.

Une surcharge explicite `--hull-height` ou `--scale` permet un réglage propre à
un blueprint. Le premier essai AV-3 à `33,139051` était trop grand face au
Sherman et au soldat ; le profil courant utilise donc `--scale 25`.

### Pipeline 3D

Le pipeline doit avoir deux sorties :

1. une scène intermédiaire glTF pour inspection dans Blender ;
2. une sortie GEM native après validation du format.

Avant de développer le rig complet, un spike doit prouver qu'un cube généré par
le projet est accepté par GEM Editor. Deux voies sont possibles :

- encodeur direct `EPLY` et générateur `.mdl` ;
- pont 3ds Max utilisant `GemExport` officiel.

La première voie évite une dépendance propriétaire mais exige une validation
rigoureuse du binaire. La seconde est plus sûre vis-à-vis de GEM mais nécessite
3ds Max. La décision sera prise uniquement après le spike cube.

Blender n'est actuellement pas détecté sur la machine ; cela ne bloque pas les
jalons d'analyse, de matching et de mod proxy.

## 7. Feuille de route avec portes de validation

### Jalon 0 — Fixtures et preuve des formats

- figer un blueprint 0.2 représentatif comme fixture autorisée ;
- documenter les relations `vuid`, `pvuid` et références de blueprints ;
- vérifier trois véhicules : tourelle, casemate et montage atypique ;
- lire les entrées nécessaires des PAK sans extraction complète ;
- établir la transformation d'axes et l'échelle sur des dimensions connues.

**Sortie exigée :** document de mapping de schéma et tests de lecture stables.

### Jalon 1 — Analyseur Sprocket

- commandes `inspect` et `validate-source` ;
- extraction de la géométrie, du blindage, de l'armement, de la mobilité et de
  l'équipage ;
- sortie JSON conforme à `vehicle-ir.schema.json` ;
- rapport Markdown avec warnings et confiance.

**Critère sur l'exemple actuel :** retrouver `AV-3 F 1939`, `20,462 t`, le
châssis `6 x 1,662 m`, le canon de `75 mm`, ses débattements et cinq sièges.

### Jalon 2 — Index et matching GoH

- parser armes, obus et véhicules de référence installés ;
- résoudre héritages, macros et includes ;
- matcher par calibre, longueur relative, rôle, vitesse et époque ;
- présenter les trois références les plus proches et expliquer le choix ;
- préférer au début une arme/munition vanilla existante.

**Sortie exigée :** rapport reproductible, cache invalidé quand les PAK changent.

### Jalon 3 — Mod proxy spawnable

- générer `mod.info`, `.def`, `.ext`, squelette/référence proxy, localisation et
  entrée de spawn éditeur ;
- générer mobilité, inventaire, équipage et blindage simplifié ;
- créer le mod dans `out/<slug>` ;
- fournir une commande d'installation séparée et réversible.

**Porte de validation :** activation du mod, spawn dans GEM Editor, déplacement,
rotation, tir, rechargement et sortie/reprise de l'équipage sans crash.

**État :** porte validée le 28 juin 2026 avec `s2g_av_3_f_1939`. Le chemin VFS
du modèle a été corrigé vers `/entity/-vehicle/...`; le véhicule spawn sans
crash et accepte son équipage.

### Jalon 4 — Géométrie intermédiaire

- reconstruire les plate structures ;
- appliquer la hiérarchie et les transforms ;
- séparer caisse, tourelle, canon, roues et chenilles ;
- exporter glTF avec pivots et noms normalisés ;
- remplacer les accessoires non convertibles par des placeholders signalés.

**Porte de validation :** silhouette, dimensions et pivots corrects dans une
visionneuse glTF, puis dans Blender quand disponible.

**État :** `Vehicle IR` 0.2.0 conserve les meshes et la hiérarchie complète.
La commande `export-gltf` génère un glTF 2.0 autonome avec les structures
triangulées, les pivots utiles et le blindage par face en métadonnées. L'AV-3
produit 6 meshes, 345 sommets, 610 triangles et 11 nœuds sans erreur statique.
Le visuel natif AV-3 propre conserve 1 312 sommets et 610 triangles. Un premier
prototype ajoutant un canon, 28 roues et deux chenilles simplifiées a été testé
puis rejeté : ses primitives altéraient trop la silhouette observée dans
Sprocket. Il reste disponible uniquement en option expérimentale. La prochaine
voie est la réutilisation de composants vanilla GoH adaptés.

Une comparaison séparée `..._t35rg` référence désormais le train complet du
T-35 vanilla : deux chenilles, 34 roues et deux suspensions, soit 38 meshes VFS
sans copie d'assets. Ses chenilles de `190,15 × 9,79 × 34,54` unités sont le
candidat local le plus proche du gabarit AV-3 agrandi.
Le retour éditeur a demandé un placement plus extérieur ; le profil
`t35wide8` déporte donc chaque côté de `8` unités GEM (`40 cm`).
Ces profils T-35 ont été abandonnés pour le visuel de production : une chenille
complète déformée ne peut pas respecter le tracé source. `sprocketnative` résout
désormais les GUID des pièces dans les Parts et le catalogue Addressables,
extrait les meshes LOD0 réellement choisis dans Sprocket, puis reconstruit la
chenille maillon par maillon. L'AV-3 produit 20 roues et 77 maillons B1 par côté ;
les rouleaux absents ne sont plus ajoutés. Le profil `sprocketnative3` ajoute une
contrainte latérale calculée depuis le demi-châssis et la demi-largeur de chenille,
avec `2 cm` de jeu. Le canon de 75 mm est également généré dans un EPLY distinct
depuis ses quatre segments sous un bone `gun_rot` statique. Ses dimensions
ignorent le scale de hiérarchie du mantlet, qui réduisait le tube de moitié.
Le profil visuel `sprocketnative4` normalise également les axes de la structure
blindée `gun_mount` : son origine et sa rotation restent identiques, mais le
scale parent `0,5` ne réduit plus ses dimensions et ne laisse plus d'ouverture
autour du canon.
Le profil `sprocketnative8` poursuit le jalon de rig : les structures sont
séparées en `body.ply`, `turret.ply` et `gun_mount.ply` sans perte de topologie.
Les bones revolute `turret` et `gun_rot` utilisent respectivement les origines
du `turretRing` et des `trunnions`; le canon et le mantelet partagent le pivot
d'élévation et les limites `-13° / +21,3°` du blueprint.

### Jalon 5 — Spike mesh GEM

- générer un cube, puis une caisse simple ;
- tester la voie `EPLY` directe ;
- comparer avec un export `GemExport` si 3ds Max devient disponible ;
- choisir et documenter une seule voie de production.

**Porte de validation :** mesh visible, orienté, texturé et sans crash dans GEM
Editor. Aucun développement de rig complet avant cette réussite.

**État :** terminé. L'encodeur reproduit la structure `EPLY` observée sur le cube test
vanilla : `BNDS`, `MESH`, sommets de stride 32 et indices 16 bits. L'entité
`s2g_mesh_spike` contient un cube de 1 m, 24 sommets et 12 triangles avec un
matériau vanilla. Le spawn éditeur est validé, y compris le winding horaire des
faces. Le visuel AV-3 natif est généré : 6 structures, canon en quatre tronçons,
20 roues et 77 vrais maillons B1 par côté. Le profil courant applique l'échelle
`25` et recale le point bas à `z = 0`.

### Jalon 6 — Rig et volumes

- squelette caisse/tourelle/canon ;
- rotation et élévation ;
- muzzle flash, viseur et recul simple ;
- roues, chenilles et suspension minimale ;
- volumes de caisse, tourelle, mantlet, moteur, carburant, munitions et tracks ;
- profils tourelle puis casemate.

**Porte de validation :** visée sur 360° ou arc limité conforme, collisions et
dommages localisés cohérents.

**État :** en cours. La séparation caisse/tourelle/mantelet, les deux bones
revolute et les limites d'élévation Sprocket sont générés. Une première entité
`s2g_av_3_f_1939_native_playable` raccorde le `75mm_m3`, cinq équipiers, la
mobilité équilibrée et des volumes physiques automatiques. Les 351 faces
blindées produisent maintenant 351 polyèdres EVLM fermés, convexes et
indépendants ; aucune face n'est ignorée. L'animation des chenilles utilise maintenant un EPLY `SKIN` au layout
vanilla, avec `body` et quatre suspensions par côté ; sa validation visuelle en
mouvement reste à effectuer. Les 20 roues sont déjà des
bones `revolute` avec axes et rayons Sprocket, et les chenilles utilisent les
drivers `trackleft`/`trackright`. Les 16 roues porteuses sont maintenant placées
par paires sous huit bones `prizmatic` générés depuis les groupes Sprocket, avec
une course issue du bras et de l'angle Sprocket (`±49,81 mm` sur l'AV-3), une
réponse issue de l'amortisseur et une pose statique strictement inchangée.
Les neuf sous-meshes exportables de `leafSpringSuspension` ainsi que les supports
de barbotin/tendeur sont désormais résolus automatiquement depuis leurs
`meshGuid`. L'extension du même pipeline à toutes les pièces décoratives placées
sur le véhicule est active : 88 instances, 94 sous-meshes et 35 types de pièces
externes sont répartis automatiquement entre caisse, tourelle et canon. Les
composants internes possédant un mesh sont maintenant couverts eux aussi : huit
sous-meshes (direction, réservoirs, anneau, pointage, tourillons et culasse)
suivent leur bone. Les éléments sans mesh direct restent disponibles dans l'IR
pour la génération des futurs modules de dégâts.

La capacité et la consommation utilisent maintenant les trois réservoirs, la
masse et la constante interne Sprocket. La mobilité GoH utilise aussi les
rapports avant/arrière, le rapport final, le diamètre du barbotin, le couple et
la surface de contact des chenilles, sans conserver les valeurs du Sherman.
Les sièges occupés sont reliés à leurs composants pilotés pour inférer
conducteur, tireur, chargeur, commandant et équipiers auxiliaires, puis choisir
automatiquement le profil d'équipage GoH de un à sept membres.
Les ports Browning .30/MG34 et les armes de toit Browning M2/DShK sont détectés
par leur pièce Sprocket, orientés dans le squelette et attribués au membre
non-conducteur le plus proche. L'AV-3 produit trois Browning .30 indépendantes.
Chaque arme secondaire exporte désormais son propre mesh et deux axes animés ;
les petits ports utilisent `±10°` en direction et `-8°/+12°` en hauteur.
Les casiers de munitions produisent maintenant une capacité automatique par
rangement orthogonal. L'AV-3 reçoit 108 obus AP GoH issus de ses deux racks
Sprocket (84 et 24 coups), sans stock hérité du Sherman.
Le générateur jouable résout maintenant directement le canon dans l'index GoH ;
les profils de proxy vanilla ne limitent plus les calibres acceptés. Un audit
de 564 blueprints de véhicule en classe 236 comme prêts, 3 comme partiels et
325 comme bloqués. Les bloqueurs dominants sont l'absence d'équipage (233), les
configurations multi-canons indépendantes (49), l'absence de rack calculable (61) et les
anciens formats Sprocket non pris en charge (37).

Le premier profil multi-canon partagé est validé statiquement avec le M6A1 :
les 76 et 37 mm partagent l'anneau et le bone d'élévation, mais possèdent des
postes `gun`/`gun2`, des viseurs et des inventaires séparés. Les architectures
à plusieurs anneaux restent réservées au futur rig multi-tourelles.

La peinture principale est maintenant livrée comme PNG éditable et TGA runtime.
Les objets `decal` sont convertis en plans texturés hiérarchiques avec alpha ;
les fichiers d'emblème restent séparés pour modification. Le M6A1 résout 25
instances et 6 images uniques, tandis que l'AV-3 ne contient aucun décal placé.

La commande unifiée `convert` exécute maintenant l'audit, le matching, le visuel
natif, l'apparence, la définition jouable et toutes les validations dans un seul
dossier de staging. Elle ne dépend plus de la création préalable d'un proxy
vanilla. `validate-conversion` et `install-mod` constituent l'API stable que
l'interface graphique appellera.

Le bake d'apparence applique désormais teinte, saturation, condition, grime,
roughness et metallic. Le train de roulement résout aussi le `materialGuid` de
chaque pièce Sprocket et exporte ses BaseColour, Normal, ARM et DPMask, puis le
paint job Powertrain. Les textures sources, aperçus bakés et paramètres JSON
restent séparés afin de permettre une modification ultérieure.

Les normal maps générées utilisent désormais DDS BC3/DXT5 avec mipmaps. Les
meshes statiques bump emploient le stride EPLY vanilla de 48 octets et des
tangentes ; les tracks skinnées conservent leur stride de 56 octets.

Le casemate `B4 Bratten` passe la conversion statique complète avec un rig de
canon fixe, quatre équipiers, trois MG34 et 144 obus de 30 mm. `Nova-2A` sert de
fixture multi-tourelle : le plan détecte deux anneaux, trois canons, deux
tourillons indépendants sur la première tourelle et un sur la seconde.

### Jalon 7 — Conversion gameplay complète

- blindage par zones à partir des faces et normales ;
- mobilité selon masse, puissance/tonne et largeur de chenilles ;
- équipage et rôles ;
- coût, complexité, rareté et classe ;
- obus personnalisés seulement quand aucune référence vanilla n'est acceptable ;
- validation d'équilibrage et comparaisons explicables.

**Porte de validation :** scénario de tests déterministe contre cibles légères,
moyennes et lourdes.

### Jalon 8 — Interface et mission de test

- interface PySide6 en quatre écrans ;
- gestion des profils réaliste/arcade et WW2 stricte ;
- mission de test générée ;
- installation/désinstallation contrôlée ;
- export du rapport complet.

## 8. Règles de sûreté et maintenance

- Travailler dans un staging, jamais directement dans `resource` ou les PAK.
- Ne modifier ni le blueprint source ni les fichiers vanilla.
- Sauvegarder tout mod existant avant remplacement d'un dossier homonyme.
- Refuser les noms de mod hors convention GoH et neutraliser les chemins.
- Conserver les hashes des sources, la version du blueprint et la version des
  références utilisées dans chaque rapport.
- Tester les templates et le parseur SDL avec des fixtures synthétiques ; ne pas
  publier d'assets ou de bases vanilla copiés.
- Prévoir des adaptateurs de schéma Sprocket par version plutôt qu'un parseur
  permissif unique.

## 9. Prochaine action recommandée

Redémarrer GEM Editor et spawner
`s2g_av_3_f_1939_native_playable`. Vérifier dans cet ordre : spawn sans erreur,
embarquement des cinq équipiers, conduite, rotation de tourelle, élévation et
tir. Consulter immédiatement `game.log` si l'un de ces contrôles échoue.
