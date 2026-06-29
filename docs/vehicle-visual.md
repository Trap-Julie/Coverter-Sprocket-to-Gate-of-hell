# Premier visuel Sprocket natif dans GEM

## Génération

```powershell
node src/s2g/cli.js generate-vehicle-visual `
  "E:\Documents\My Games\Sprocket\Factions\Avilone\Blueprints\Vehicles\Autosave.blueprint" `
  --output "out\mods\sprocket_to_goh" `
  --scale 25 `
  --sprocket-running-gear `
  --sprocket "E:\SteamLibrary\steamapps\common\Sprocket"
```

L'entité générée pour la calibration actuelle est
`s2g_av_3_f_1939_visual_scale25_sprocketnative8rg`, sous
`-vehicle/s2g/development`. Elle est volontairement statique et séparée du
Sherman proxy jouable. Le suffixe `scale25` force aussi GEM Editor à charger le
nouveau mesh au lieu de conserver une ancienne échelle en cache.

La calibration peut être reproduite directement depuis les installations :

```powershell
node src/s2g/cli.js calibrate-scale `
  "E:\SteamLibrary\steamapps\common\Sprocket" `
  --goh "E:\SteamLibrary\steamapps\common\Call to Arms - Gates of Hell"
```

## Conversion géométrique

- application de toute la hiérarchie de transformations Sprocket ;
- mapping GEM `(x, y, z) = (longueur, largeur, hauteur)` ;
- facteur humain de base 20, remplacé pour ce véhicule par le facteur explicite
  25 après comparaison dans GEM Editor ;
- triangulation des faces ;
- duplication par face pour conserver des normales franches ;
- correction des normales orientées vers le centre de chaque structure ;
- winding horaire GEM ;
- UV planaires temporaires ;
- matériau vanilla du M24 utilisé comme placeholder.

Résultat AV-3 :

- 6 structures sur 6 ;
- 1 312 sommets ;
- 610 triangles ;
- 0 face ignorée ;
- 9 faces source réorientées ;
- facteur effectif : `25` ;
- caisse principale : `30,176` unités GEM, soit environ `1,509 m` à l'échelle
  humaine GoH ;
- bounds GEM : `150,85 × 42,44 × 62,16` ;
- point bas à `z = 0`.

## Calibration humaine

La mesure lit les assets installés, sans valeur arbitraire :

- `USCrewman_LOD0` de Sprocket : `1,758056` unité de haut ;
- soldat GoH assemblé (bottes/pantalon, chemise et tête) : `35,132673` unités ;
- rapport brut : `19,983820` ;
- facteur GEM appliqué après arrondi : `20` (écart `0,081 %`).

Le premier essai imposait une caisse de `2,00 m`, soit un facteur `33,139051`.
La comparaison avec le Sherman et le soldat montre que ce facteur est trop
grand. L'AV-3 utilise désormais `--scale 25`; les autres véhicules conservent
leur calibration propre.

Le manifeste `s2g-vehicle-visual.json` conserve ces valeurs et les chemins des
trois meshes GoH utilisés.

## Prototype procédural rejeté

Le prototype `..._p1` ajoutait des cylindres et quatre blocs de chenille par
côté. Le test éditeur a montré que cette approximation déformait trop la
silhouette Sprocket. Elle n'est plus activée par défaut et reste uniquement
accessible avec `--experimental-procedural-parts` pour les tests techniques.
La prochaine tentative devra réutiliser des pièces vanilla GoH adaptées.

## Comparaison avec le train vanilla T-35

Une entité séparée est générée sans modifier la version propre :

```powershell
node src/s2g/cli.js generate-vehicle-visual `
  "E:\Documents\My Games\Sprocket\Factions\Avilone\Blueprints\Vehicles\Autosave.blueprint" `
  --output "out\mods\sprocket_to_goh" `
  --hull-height 2 `
  --vanilla-running-gear t35 `
  --goh "E:\SteamLibrary\steamapps\common\Call to Arms - Gates of Hell"
```

L'entité `s2g_av_3_f_1939_visual_hull200cm_t35rg` référence par VFS les deux
chenilles, 34 roues et deux suspensions du T-35 GoH. Les 38 assets restent dans
les archives vanilla et ne sont pas copiés dans le mod. Les chenilles T-35
mesurent `190,15 × 9,79 × 34,54` unités, un gabarit proche de l'AV-3 agrandi.
Cette entité est uniquement destinée à une comparaison visuelle ; la version
`..._clean` reste disponible en parallèle.

Après le premier test, le profil `t35wide8` sépare les sous-ensembles gauche et
droit puis ajoute un déport extérieur de `8` unités GEM (`0,40 m`) par côté :

```powershell
--vanilla-running-gear t35wide8
```

L'entité correspondante est
`s2g_av_3_f_1939_visual_hull200cm_t35wide8rg`. Elle conserve exactement les
mêmes 38 références vanilla, mais place les chenilles nettement à l'extérieur
du châssis.

## Train natif extrait de Sprocket

Le profil de production actuel est `sprocketnative3` :

```powershell
--sprocket-running-gear `
--sprocket "E:\SteamLibrary\steamapps\common\Sprocket"
```

Il n'utilise aucun mesh T-35. Pour chaque blueprint, le convertisseur :

- lit les `wheelID` et `segmentID` des pièces sélectionnées ;
- résout leurs `meshGuid` dans le catalogue Addressables de Sprocket ;
- extrait automatiquement les vrais meshes LOD0 avec AssetStudio CLI ;
- développe les groupes de roues et leur espacement longitudinal ;
- place les roues gauche et droite selon la séparation et les déports Sprocket ;
- redimensionne chaque mesh avec les dimensions de la pièce et du blueprint ;
- calcule l'enveloppe tendue autour des roues actives ;
- répète le vrai maillon Sprocket selon le pitch du blueprint ;
- recale le train sur le sol, puis relève seulement la caisse selon
  `groundClearance`.

Pour l'AV-3, cela produit 20 roues, car `rollersEnabled` vaut `false`, 77
maillons B1 par côté, des centres de chenilles à `±0,731 m`, une largeur de
chenille de `0,376 m` et une garde au sol de caisse de `0,211 m`. Le placement
anti-collision mesure le demi-châssis (`0,831 m`) et déplace automatiquement les
centres à `±1,039 m`, avec `2 cm` entre le flanc et le bord intérieur.
L'entité anti-cache est
`s2g_av_3_f_1939_visual_scale25_sprocketnative14rg`.

Le canon de 75 mm est maintenant un EPLY distinct construit depuis les quatre
segments et leurs épaisseurs Sprocket. Il est référencé par le bone revolute
`gun_rot`. Les dimensions du tube ne sont plus réduites par le scale `0,5` du
mantlet parent.
La structure blindée `gun_mount` applique la même normalisation aux axes tout en
conservant sa position et sa rotation. Sur l'AV-3, son enveloppe source passe de
`0,205 × 0,174 × 0,512 m` à ses dimensions réelles
`0,410 × 0,349 × 1,023 m`, ce qui ferme le vide de la face de tourelle.

## Rig primaire automatique

Le profil `sprocketnative14` sépare les plaques sans modifier leur topologie :

- `body.ply` : 450 sommets, 216 triangles ;
- `turret.ply` : 542 sommets, 234 triangles ;
- `gun_mount.ply` : 320 sommets, 160 triangles.

Le bone revolute `turret` utilise l'origine du `turretRing` Sprocket. Le bone
revolute `gun_rot` est son enfant, utilise l'origine des `trunnions`, et reçoit
les limites d'élévation `-13° / +21,3°`. Le mantelet et le canon sont convertis
dans le même repère local. La reconstruction de la pose statique diffère du
mesh combiné de moins de `0,000004` unité GEM, uniquement à cause du stockage
float32 des EPLY.

## Limites

Le train automatique possède les drivers de mobilité, la rotation des roues et
une suspension verticale minimale. Les maillons ne se déforment toutefois pas
encore autour des roues : leur mesh reste rigide tant que la section binaire
`SKIN` compatible GoH n'est pas générée.

Les 20 roues sont converties dans un repère local qui mappe l'axe Z du bone
`revolute` vers l'axe transversal Y du véhicule. Leur rayon vient directement
du diamètre Sprocket. La reconstruction de la pose précédente donne une erreur
nulle. Les meshes de chenille utilisent les noms `trackl`/`trackr`, les IDs
`trackleft`/`trackright` et un matériau GoH dédié. Ils ne possèdent pas encore
la section binaire `SKIN` utilisée par les chenilles vanilla pour la déformation.
Les roues sont nommées `wheell1…wheell10` et `wheelr1…wheelr10`, car le test
runtime a montré que les IDs seuls faisaient défiler la texture de chenille mais
ne pilotaient pas les bones sous des noms personnalisés.
Les huit roues porteuses de chaque côté sont regroupées selon le `perGroup` de
l'array Sprocket, ici par paires sous quatre bones `prizmatic`. La course est
projetée depuis `armLength=50 mm` et `targetAngle=-5°`, soit `±49,81 mm` ; la
vitesse `0,15` vient de `damper=10000`. La valeur brute `upTravelLimit=1000` est
conservée mais non appliquée car son unité change selon la version du blueprint.
La somme des transforms parent/enfant reproduit les 20 positions globales de la
version validée avec une erreur maximale de `0` unité GEM.

La pièce de montage `leafSpringSuspension` est résolue par son `mountID`, puis
ses neuf composants possédant un `meshGuid` sont extraits : support principal,
deux bras, deux bogies et quatre axes. Leur hiérarchie interne, l'échelle `0,6`
et le miroir droite/gauche sont conservés. Les supports de barbotin et de
tendeur utilisent le même pipeline générique.
Les quatre axes procéduraux ne conservent pas le gabarit source de 1 mètre :
leur longueur devient la largeur de roue (`0,20 m`) et leur diamètre est borné
par le diamètre/largeur de la roue (`34,56 mm` sur l'AV-3).
Leur placement latéral est ensuite calculé sur les bounds transformés : intervalle
local gauche `[0 ; +0,20 m]`, intervalle droit `[-0,20 m ; 0]`. Les axes sont
donc entièrement orientés vers le châssis.
