# Première entité native jouable

## Génération

Le visuel riggé et le proxy équilibré doivent déjà exister dans le même mod :

```powershell
node src/s2g/cli.js generate-playable `
  "E:\Documents\My Games\Sprocket\Factions\Avilone\Blueprints\Vehicles\Autosave.blueprint" `
  --output "out\mods\sprocket_to_goh"

node src/s2g/cli.js validate-playable "out\mods\sprocket_to_goh"
```

L'entité générée est `s2g_av_3_f_1939_native_playable`. Elle référence le
modèle `s2g_av_3_f_1939_visual_scale25_sprocketnative21rg` par le VFS du mod.

## Éléments raccordés

- `body`, `turret`, `gun_rot` et `gun` identifiés pour GoH ;
- canon de référence `75mm_m3`, rempli automatiquement ;
- équipage de cinq hommes selon les cinq sièges occupés du blueprint ;
- masse `20,462 t` et puissance équilibrée `263,5 ch` ;
- limites de tourelle `-180° / +180°` ;
- limites d'élévation `-13° / +21,3°` ;
- points d'entrée `emit0` à `emit3` ;
- point de visée `foresight1` à l'extrémité exacte du canon ;
- volumes `ram`, `s2g_hull`, `s2g_turret`, `s2g_mantlet`, `trackleft`,
  `trackright`, `barrel1` et `breech`.
- quatre bogies de suspension par côté selon `perGroup=2`, course verticale
  `±49,81 mm` calculée depuis le bras `50 mm` et l'angle cible `-5°` Sprocket ;
- géométrie Sprocket des supports, bras, bogies et axes de suspension ;
- 88 accessoires externes Sprocket répartis sur la caisse, la tourelle et le
  canon selon leur hiérarchie source ;
- huit sous-meshes internes Sprocket : direction, trois réservoirs, anneau de
  tourelle, mécanisme de pointage, tourillons et culasse ;

Le blindage utilise 30 polyèdres EVLM fermés issus des 351 faces Sprocket. Une
face est extrudée selon son épaisseur, puis regroupée uniquement avec les faces
du même rôle et de la même épaisseur. Le fichier `.ext` applique directement les
valeurs obtenues, de `5` à `80 mm` sur l'AV-3.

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

Les roues utilisent les drivers rotatifs GoH et les roues porteuses sont enfants
de suspensions prismatiques générées. Les maillons utilisent maintenant le
layout `SKIN` vanilla : les portions basses suivent les quatre bogies de leur
côté et les autres portions restent liées à `body`. La déformation doit encore
être observée en mouvement dans GEM Editor.
