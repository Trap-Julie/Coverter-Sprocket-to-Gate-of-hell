# Premier visuel Sprocket natif dans GEM

## Génération

```powershell
node src/s2g/cli.js generate-vehicle-visual `
  "E:\Documents\My Games\Sprocket\Factions\Avilone\Blueprints\Vehicles\Autosave.blueprint" `
  --output "out\mods\sprocket_to_goh" `
  --hull-height 2
```

L'entité générée pour cette calibration est
`s2g_av_3_f_1939_visual_hull200cm_clean`, sous
`-vehicle/s2g/development`. Elle est volontairement statique et séparée du
Sherman proxy jouable. Le suffixe `hull200cm` force aussi GEM Editor à charger
le nouveau mesh au lieu de conserver une ancienne échelle en cache.

La calibration peut être reproduite directement depuis les installations :

```powershell
node src/s2g/cli.js calibrate-scale `
  "E:\SteamLibrary\steamapps\common\Sprocket" `
  --goh "E:\SteamLibrary\steamapps\common\Call to Arms - Gates of Hell"
```

## Conversion géométrique

- application de toute la hiérarchie de transformations Sprocket ;
- mapping GEM `(x, y, z) = (longueur, largeur, hauteur)` ;
- facteur humain de base 20, remplacé pour ce véhicule par une hauteur de
  caisse demandée de 2 m ;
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
- facteur effectif : `33,139051` ;
- caisse principale : exactement `2,000 m` ;
- bounds GEM : `199,96 × 56,26 × 82,40`, soit
  `9,998 × 2,813 × 4,120 m` ;
- point bas à `z = 0`.

## Calibration humaine

La mesure lit les assets installés, sans valeur arbitraire :

- `USCrewman_LOD0` de Sprocket : `1,758056` unité de haut ;
- soldat GoH assemblé (bottes/pantalon, chemise et tête) : `35,132673` unités ;
- rapport brut : `19,983820` ;
- facteur GEM appliqué après arrondi : `20` (écart `0,081 %`).

Pour l'AV-3, l'utilisateur demande une caisse principale de `2,00 m` au lieu
des `1,207 m` issus de l'échelle métrique. Le convertisseur applique donc
`20 × 2 / 1,20703518 = 33,139051` uniquement à ce visuel. L'option
`--hull-height` rend ce réglage explicite et évite de fausser les autres chars.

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

Le profil de production actuel est `sprocketnative` :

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
chenille de `0,376 m` et une garde au sol de caisse de `0,211 m`.
L'entité anti-cache est
`s2g_av_3_f_1939_visual_hull200cm_sprocketnativerg`.

## Limites

Le mesh de plaques reste combiné sous un seul bone visuel. Le train automatique
est statique : il ne possède pas encore de mobilité, animation de chenille,
tourelle rotative, élévation, volumes de blindage ou équipage. Le prochain jalon
séparera au minimum `body`, `turret` et `gun_rot`.
