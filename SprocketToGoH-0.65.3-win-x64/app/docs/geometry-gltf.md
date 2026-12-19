# Export géométrique glTF

## Sortie actuelle

La commande `export-gltf` reconstruit les `plate structures` à partir du
blueprint Sprocket et génère un glTF 2.0 autonome. Le buffer binaire est embarqué
en Base64 : le fichier `.gltf` peut donc être déplacé seul.

```powershell
node src/s2g/cli.js export-gltf `
  "E:\Documents\My Games\Sprocket\Factions\Avilone\Blueprints\Vehicles\Autosave.blueprint" `
  --output "out\av_3_f_1939\geometry"
```

Fichiers produits :

- `av-3_f_1939.gltf` : géométrie, hiérarchie et métadonnées ;
- `geometry-report.json` : hypothèses, diagnostics et statistiques.

Sur l'AV-3, l'export contient 6 meshes, 345 sommets, 351 faces source,
610 triangles et 11 nœuds hiérarchiques. Le buffer, les accessors, les indices
de nœuds et les limites de buffer ont été contrôlés après génération. Les
bounds mondiales mesurent `1,698 x 2,486 x 6,034 m` et commencent à `y = 0`.
Ces valeurs sont cohérentes avec le châssis déclaré `1,662 x 6,000 m`.

## Données préservées

- positions des sommets en mètres ;
- faces polygonales triangulées en éventail ;
- normales de sommets pondérées par l'aire des triangles ;
- hiérarchie caisse, ring, tourelle, mantlet, trunnions et canon ;
- translations, rotations et échelles locales ;
- rôle de chaque structure ;
- résumé de blindage et épaisseurs source par face dans `mesh.extras` ;
- identifiants `vuid` pour relier le glTF au blueprint et au `Vehicle IR`.

Les axes Sprocket observés `(largeur, hauteur, longueur)` sont actuellement
conservés comme glTF `(x, y, z)`. Les trois premières composantes de rotation
sont interprétées comme angles d'Euler XYZ en degrés. Aucun nœud participant à
la géométrie de l'AV-3 n'utilise la quatrième composante de rotation Sprocket.

## Limites avant rig GEM

- aucun UV ou texture n'est encore produit ;
- les roues, chenilles et accessoires GUID ne possèdent pas toujours de mesh
  dans le blueprint et ne sont pas reconstruits ;
- les faces concaves exigent une triangulation plus robuste que l'éventail ;
- le sens avant/arrière doit être confirmé visuellement ;
- les transformations doivent être comparées dans Blender à la silhouette
  Sprocket ;
- l'échelle et le remappage final vers les unités GEM ne sont pas appliqués ;
  l'export natif utilise 20 unités GEM par mètre.

Le fichier glTF est une scène de contrôle et un contrat intermédiaire. Il ne
remplace pas encore un mesh binaire `EPLY`, un squelette `.mdl` ni les volumes
de collision GoH.
