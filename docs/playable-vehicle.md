# Première entité native jouable

## Génération

Le visuel riggé doit déjà exister dans le même mod. Avec `--goh`, le canon est
maintenant choisi directement dans l'index du jeu ; un ancien manifeste proxy
peut rester présent mais n'est plus obligatoire :

```powershell
node src/s2g/cli.js generate-playable `
  "E:\Documents\My Games\Sprocket\Factions\Avilone\Blueprints\Vehicles\Autosave.blueprint" `
  --output "out\mods\sprocket_to_goh" `
  --goh "E:\SteamLibrary\steamapps\common\Call to Arms - Gates of Hell"

node src/s2g/cli.js validate-playable "out\mods\sprocket_to_goh"
```

L'entité générée est `s2g_av_3_f_1939_native_playable`. Le modèle
`s2g_av_3_f_1939_visual_scale25_sprocketnative24rg.mdl` et toutes ses
dépendances sont copiés dans le même dossier que son `.def`. L'extension utilise
donc un nom local, comme les véhicules natifs GoH, sans dépendre de la résolution
d'un chemin VFS absolu.

## Éléments raccordés

- `body`, `turret`, `mantlet`, `gun_rot` et `gun` identifiés pour GoH ;
- canon de référence `75mm_m3`, rempli automatiquement avec la munition
  correspondant aux fonctions du projectile Sprocket ;
- deux racks calculés à 84 et 24 coups, soit 108 obus
  `ammo bulletusa_75x350 ap` pour l'AV-3 ;
- équipage de cinq hommes selon les cinq sièges occupés du blueprint ;
- rôles déduits des contrôles : conducteur, tireur, chargeur, commandant et
  radio-mitrailleur de caisse, mappés sur les places GoH natives ;
- trois ports Browning .30 détectés comme armes secondaires fonctionnelles :
  caisse → radio-mitrailleur, tourelle droite → chargeur, tourelle gauche →
  commandant ; aucun n'est attribué au conducteur ;
- une bande initiale de 250 coups par Browning et 4 500 cartouches de réserve
  regroupées dans l'inventaire du char ;
- modèle 3D, viseur et point de tir de chaque Browning montés sur deux os
  animés : direction `-10° / +10°`, hauteur `-8° / +12°` pour les ports ;
- masse `20,462 t`, puissance moteur calculée `295,9 ch` et rapport
  `14,46 ch/t` ;
- vitesse calculée depuis les rapports et le barbotin : `31,450 km/h` avant,
  `7,863 km/h` arrière et rotation `29,059°/s` ;
- pression au sol estimée `5,03 t/m²` et coefficient terrain GoH `5,738` ;
- trois réservoirs Sprocket totalisant `168,828 L` ;
- consommation automatique `1,476 L/km` selon la masse et autonomie
  `114,411 km` transmise à `mobility_tank` ;
- limites de tourelle `-180° / +180°` ;
- limites d'élévation `-13° / +21,3°` ;
- points d'entrée `emit0` à `emit3` ;
- point de visée `foresight1` à l'extrémité exacte du canon ;
- volumes `ram`, `body_s2g`, `turret_s2g`, `mantlet_s2g`, `trackleft`,
  `trackright`, `barrel1` et `breech`.
- quatre bogies de suspension par côté selon `perGroup=2`, course verticale
  `±49,81 mm` calculée depuis le bras `50 mm` et l'angle cible `-5°` Sprocket ;
- géométrie Sprocket des supports, bras, bogies et axes de suspension ;
- 88 accessoires externes Sprocket répartis sur la caisse, la tourelle et le
  canon selon leur hiérarchie source ;
- huit sous-meshes internes Sprocket : direction, trois réservoirs, anneau de
  tourelle, mécanisme de pointage, tourillons et culasse ;

Le blindage conserve un prisme fermé par face Sprocket, mais les prismes sont
stockés ensemble par composant natif. Le runtime charge donc au maximum trois
EVLM de blindage au lieu de centaines de petits fichiers. Le fichier `.ext`
applique les statistiques directionnelles calculées depuis les plaques source.

Les préfixes `body`, `turret` et `mantlet` ne sont pas décoratifs : le système
`basic_armor` de GoH les utilise pour router chaque impact vers le composant de
durabilité correspondant. Une pénétration peut ainsi neutraliser la tourelle ou
le mantelet indépendamment de la caisse et atteindre l'équipage.
Le `.ext` affecte explicitement chaque volume fusionné à ce composant.
Le moteur, la transmission, deux casiers à munitions et trois réservoirs sont
également des composants physiques. Le panneau de dégâts réutilise les 17
éléments d'interface du Sherman M4A2 75 early sous les cinq identifiants
possibles : entité jouable, modèle visuel, proxy court, variante `_x` et
carcasse `_xx`. Le générateur conserve les fichiers libres et crée aussi
`resource/interface/s2g_vehicle_view.pak`, chargé selon le même mécanisme que
le `scene.pak` natif.
Les définitions `_x`/`_xx`, l'os `basis` et les ancrages `FXfire1`, `FXfire3`,
`FXfire3_2`, `FXfire4`, `FXfire5` et `FXsmoke1…4` permettent au script natif de
passer au squelette détruit et de jouer les incendies de caisse et de tourelle.

## Porte de validation dans GEM Editor

1. spawner `s2g_av_3_f_1939_native_playable` ;
2. vérifier l'absence de freeze ou d'erreur ;
3. embarquer cinq soldats ;
4. avancer, reculer et tourner ;
5. faire tourner la tourelle sur 360° ;
6. tester les limites d'élévation ;
7. tirer et vérifier l'origine du projectile/effet de bouche ;
8. lire `game.log` après le test.
9. rouler lentement sur un terrain irrégulier et vérifier le déplacement vertical
   des quatre bogies de chaque côté sans perte de rotation des roues.
10. pénétrer caisse et tourelle pour vérifier les pertes d'équipage et le panneau
    de dégâts, puis détruire le véhicule pour vérifier feu, fumée et absence
    d'erreur `SetSkeleton()`.
11. rouler suffisamment longtemps et vérifier que la jauge de carburant diminue.

Les roues utilisent les drivers rotatifs GoH et les roues porteuses sont enfants
de suspensions prismatiques générées. Les maillons utilisent maintenant le
layout `SKIN` vanilla : les portions basses suivent les quatre bogies de leur
côté et les autres portions restent liées à `body`. La déformation doit encore
être observée en mouvement dans GEM Editor.
