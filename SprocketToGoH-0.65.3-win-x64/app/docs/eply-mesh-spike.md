# Spike mesh GEM `EPLY`

## Objectif

Valider une voie d'export GEM native sans dépendre de 3ds Max. L'installation
fournit bien `GemExport`, mais aucun 3ds Max n'est disponible sur la machine.

L'analyse du cube vanilla `misc/test_box/box001.ply` et des meshes du mod
Denmark a confirmé la structure binaire minimale :

1. signature `EPLY` ;
2. chunk `BNDS` avec six `float32` ;
3. un ou plusieurs chunks `MESH` ;
4. chunk `VERT` avec positions, normales et UV ;
5. chunk `INDX` avec indices `uint16`.

L'encodeur utilise les mêmes constantes que le cube vanilla : flags mesh
`0x112`, flags matériau `0x404`, stride de sommet `32` et flags vertex `7`.
GEM/DirectX considère les triangles horaires comme faces avant ; le winding
émis suit donc l'ordre vanilla `2,1,0` puis `0,3,2` pour chaque quad.

## Entité de contrôle

```powershell
node src/s2g/cli.js generate-mesh-spike "out\mods\sprocket_to_goh"
node src/s2g/cli.js validate-mesh-spike "out\mods\sprocket_to_goh"
```

La commande génère dans le mod proxy :

- `s2g_mesh_spike.def` ;
- `s2g_mesh_spike.mdl` ;
- `body.ply` encodé par le projet ;
- `s2g_spike.mtl` utilisant les textures vanilla du M24.

Le cube mesure 1 m : bounds GEM `(-10, -10, 0)` à `(10, 10, 20)`. Il contient
24 sommets, 12 triangles, des normales par face et des UV simples. Son point
bas est placé à zéro pour éviter un spawn sous le terrain.

## Porte de validation

Après installation du mod et redémarrage de l'éditeur, spawner l'entité
`s2g_mesh_spike` sous `-vehicle/s2g/development`. Le test réussit si le cube :

- est visible et mesure environ 1 m ;
- repose sur le sol ;
- affiche un matériau de véhicule ;
- ne provoque ni exception ni gel.

Après cette réussite, l'encodeur pourra recevoir les meshes triangulés du
`Vehicle IR`, avec conversion Sprocket `(largeur, hauteur, longueur)` vers GEM
`(longueur, largeur, hauteur)` et facteur d'échelle 20.

**Résultat :** porte validée le 28 juin 2026. Après correction du winding vers
l'ordre horaire attendu par GEM, le cube est visible et texturé depuis
l'extérieur sans crash.
