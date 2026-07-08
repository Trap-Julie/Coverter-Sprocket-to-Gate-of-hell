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
- UV Sprocket conservés pour la texture runtime ;
- matériau local éditable, sans texture de carrosserie vanilla.

## Peintures et emblèmes éditables

Le premier `paintJob` du blueprint fournit la texture principale. Le générateur
écrit une texture runtime complète (`textures/runtime/s2g_vehicle_diffuse.tga`)
qui garde les UV Sprocket d'origine afin de conserver la densité du camouflage.
Il écrit aussi `textures/editable/s2g_vehicle_atlas.png` et son plan
`s2g_vehicle_atlas.json` pour les décals, emblèmes et le futur éditeur par zones.
Le runtime utilise un diffuse unique, une carte specular dérivée de l'ARM et une
normal map BC3 avec mipmaps.

Chaque objet `decal`/`decalTransform` résolu produit un petit mesh projeté,
attaché à `body`, `turret` ou `gun` selon sa hiérarchie. Les images d'emblème
sont dédupliquées, copiées en PNG éditable et converties en TGA avec alpha. Le
M6A1 de contrôle exporte 25 instances pour 6 emblèmes uniques ; l'AV-3 actuel
n'a aucun décal placé et exporte seulement son camouflage.

Les accessoires et plaques Sprocket placés sont exportés en double-face. Les
pièces très fines restent donc visibles dans GoH même lorsque leur normale
source pointe du mauvais côté pour le backface culling GEM.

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

Le profil de production actuel est `sprocketnative4` :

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
- utilise `track.separation / 2` comme bord intérieur de bande, puis ajoute la
  demi-largeur réelle de la chenille ;
- redimensionne chaque mesh avec les dimensions de la pièce et du blueprint ;
- calcule l'enveloppe tendue autour des roues actives ;
- répète le vrai maillon Sprocket selon le pitch du blueprint ;
- recentre la mesh de maillon sur sa largeur pour que le bone `trackl`/`trackr`
  soit vraiment le centre de bande ;
- garde les supports et bras de suspension à l'endroit lors des inversions
  avant/arrière ;
- recale le train sur le sol, puis relève seulement la caisse selon
  `groundClearance`.

Pour l'AV-3, cela produit 20 roues, car `rollersEnabled` vaut `false`, 77
maillons B1 par côté, un bord intérieur de bande à `±0,731 m` et une largeur de
chenille de `0,376 m`. Le visuel place donc les centres de bandes à `±0,919 m`,
avec une garde au sol de caisse de `0,211 m`. La largeur du châssis sert
uniquement au diagnostic et ne déplace plus les roues.
L'entité anti-cache est
`s2g_av_3_f_1939_visual_scale25_sprocketnative24rg`.

Le canon de 75 mm est maintenant un EPLY distinct construit depuis les quatre
segments et leurs épaisseurs Sprocket. Il est référencé par le bone revolute
`gun_rot`. Les dimensions du tube ne sont plus réduites par le scale `0,5` du
mantlet parent.
La structure blindée `gun_mount` applique la même normalisation aux axes tout en
conservant sa position et sa rotation. Sur l'AV-3, son enveloppe source passe de
`0,205 × 0,174 × 0,512 m` à ses dimensions réelles
`0,410 × 0,349 × 1,023 m`, ce qui ferme le vide de la face de tourelle.

## Rig primaire automatique

Le profil `sprocketnative24` sépare les plaques sans modifier leur topologie :

- `body.ply` : 450 sommets, 216 triangles ;
- `turret.ply` : 542 sommets, 234 triangles ;
- `gun_mount.ply` : 320 sommets, 160 triangles.

Le bone revolute `turret` utilise l'origine du `turretRing` Sprocket. Le bone
revolute `gun_rot` est son enfant, utilise l'origine des `trunnions`, et reçoit
les limites d'élévation `-13° / +21,3°`. `gun_rot` est le composant destructible
`mantlet`; le canon reste son enfant identifié séparément comme `gun`. Les deux
sont convertis dans le même repère local. La reconstruction de la pose statique diffère du
mesh combiné de moins de `0,000004` unité GEM, uniquement à cause du stockage
float32 des EPLY.

Chaque face Sprocket est extrudée vers l'intérieur selon son épaisseur physique
pour calculer les limites locales de son composant. Le runtime charge ensuite au
plus trois boîtes convexes natives, `body_s2g`, `turret_s2g` et `mantlet_s2g`.
Le validateur contrôle aussi l'unicité des noms d'os. Chaque volume est attaché à l'os
destructible homonyme afin d'activer le
routage des dégâts natif de GoH. Le `.ext` conserve les statistiques
directionnelles Sprocket avant, arrière, flanc, toit et plancher.
Le squelette possède aussi la racine native `basis` et les ancrages de feu,
fumée, échappement et traces dérivés des limites du véhicule et de la position
du moteur Sprocket.

## Limites

Le train automatique possède les drivers de mobilité, la rotation des roues,
une suspension verticale et une section binaire `SKIN` compatible GoH. Les
fichiers gauche/droit sont distincts afin de référencer respectivement
`suspension_l1…l4` et `suspension_r1…r4`.

Les 20 roues sont converties dans un repère local qui mappe l'axe Z du bone
`revolute` vers l'axe transversal Y du véhicule. Leur rayon vient directement
du diamètre Sprocket. La reconstruction de la pose précédente donne une erreur
nulle. Les meshes de chenille utilisent les noms `trackl`/`trackr`, les IDs
`trackleft`/`trackright` et un matériau GoH dédié. Leur layout skinné reprend le
format vanilla : stride de 56 octets, palette 1-based, un poids explicite pour
le premier os et un poids implicite `1 - poids` pour le second. Le brin supérieur
et les arcs barbotin/tendeur restent sur `body`; les zones basses suivent le
bogie le plus proche avec une transition pondérée vers la caisse.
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

## Accessoires placés

Le convertisseur résout aussi les GUID des objets externes, leurs composants
`meshGuid`, leurs hiérarchies internes et leurs transforms dans la scène. L'AV-3
produit 88 instances et 94 sous-meshes issus de 35 types de pièces : trappes,
optiques, échappements, outils, caisses, sacs, câbles, garde-boue, panneaux et
équipements de tourelle. Trois EPLY sont générés pour que les accessoires suivent
respectivement la caisse, la tourelle ou l'élévation du canon. Huit modèles
internes exportables sont placés dans trois EPLY supplémentaires attachés aux
mêmes bones : direction et trois réservoirs sur `body`, anneau sur `turret`,
mécanisme de pointage, tourillons et culasse sur `gun_rot`. Les quatre supports
de roues restants sont délégués au pipeline du train de roulement. La couverture
est donc de 96 nœuds directement exportés et 4 délégués, sans échec de mesh.
Toutes les pièces placées utilisent l'ordre Euler Unity `Z→X→Y`, y compris sur
les surfaces inclinées ou arrondies. Leur position, leur normale de surface et
leur parent Sprocket sont conservés dans le manifeste puis validés après export.
Les modèles placés utilisent leurs axes OBJ directs, sans la permutation réservée
aux roues. Quand une pièce autorise `flipping`, le bit miroir Sprocket réfléchit
son axe X local. Les garde-boue centraux sont donc orientés dans la longueur et
occupent les intervalles latéraux `[-1,342 ; -0,830] m` et
`[+0,830 ; +1,342] m`.
