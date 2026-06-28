# Mapping observé du blueprint Sprocket 2.x

Ce document décrit uniquement les données vérifiées sur les blueprints locaux.
Il ne constitue pas une spécification officielle de Sprocket.

## Racine

| Champ | Usage |
|---|---|
| `v` | Version du conteneur ; adaptateur actuel : `2.x` |
| `header` | Nom, version du jeu, masse, date, description et coût |
| `blueprints[]` | Définitions partagées de composants |
| `objects[]` | Instances, hiérarchie et transformations |
| `meshes[]` | Géométrie des plate structures |

Le lien général est :

```text
object.<type>BlueprintVuid -> blueprints[].id
blueprint structure.bodyMeshVuid -> meshes[].vuid
object.pvuid -> object parent.vuid
```

## Composants exploités

| Type | Données extraites |
|---|---|
| `chassis` | longueur, largeur, garde au sol |
| `structure` | mesh, matériau et volume de blindage |
| `turretRing` + `turret` | présence de tourelle et arc horizontal |
| `layingDrive` | élévation et azimut |
| `cannon` | calibre, culasse, longueur et épaisseurs des segments, pression et obus |
| `shellSlot` | diamètre, propellant et fonctions de projectile |
| `ammoRack` | dimensions, calibre et obus associé |
| `crewSeat` | occupation, efficacité, priorité et contrôles bruts |
| `engine` | cylindres, régime, déplacement brut et technologie |
| `transmission` | type, rapports et couple d'entrée |
| `track` / `trackBelt` | séparation, contact, largeur, pitch et tension |
| `trackWheel`, `trackWheelMount`, `trackWheelArray` | diamètre, largeur, `wheelID`, position, groupes et espacement des roues |
| `suspension` | angle, course, amortissement et bras bruts |

Les unités ne sont converties que lorsqu'elles sont confirmées : dimensions du
châssis et des chenilles de millimètres vers mètres. Les données moteur dont
l'unité n'est pas prouvée restent marquées `Raw`.

Le train de roulement procédural associe les références
`trackInstanceInfo.{sprocketMountVuid,idlerMountVuid,rollerArrayVuid,roadwheelArrayVuid}`
aux objets `wheelMount` et `wheelMountArray`. Sur l'AV-3, cela donne deux
barbotins, deux tendeurs, huit rouleaux et seize petites roues de route.
Le champ `trackWheel.blueprint.diameter` est conservé comme diamètre. Le
`wheelID` et le `trackBelt.segmentID` sont reliés aux fichiers
`StreamingAssets/Parts`, puis leurs `meshGuid` sont résolus dans le catalogue
Addressables pour extraire la géométrie exacte sélectionnée dans Sprocket.

## Géométrie et blindage

`meshData.mesh.vertices` est une liste plate de triplets en mètres. Chaque face
référence ses sommets par `faces[].v` et porte les épaisseurs correspondantes
dans `faces[].t`.

Le `Vehicle IR` 0.2.0 conserve les vertices, indices de faces, épaisseurs et
transformations. Il calcule également :

- nombre de sommets et de faces ;
- bounding box locale ;
- minimum, maximum, moyenne et médiane du blindage ;
- moyenne pondérée par aire selon l'axe local dominant.

Les axes observés sont `(largeur, hauteur, longueur)`. `export-gltf` les mappe
provisoirement vers `(x, y, z)` sans changement d'échelle. Le signe
avant/arrière et la transformation finale vers GEM restent à valider.

## Détection du montage de canon

La détection utilise la hiérarchie, pas les noms :

1. retrouver l'objet qui référence le blueprint du canon ;
2. trouver le `layingDrive` le plus proche dans l'arbre ;
3. remonter jusqu'à un éventuel `turretRing` ;
4. associer le ring au blueprint `turret` de même ordre ;
5. classifier selon l'arc de rotation.

Règles actuelles :

- arc de tourelle supérieur à 180° : `TURRET_MAIN` ou `SECONDARY_TURRET` ;
- ring à arc limité supérieur à 2° : `CASEMATE_MAIN` ;
- sans ring, azimut supérieur à 2° : `CASEMATE_MAIN` ;
- sinon : `FIXED_HULL_GUN`.

Ce dernier point est important : Sprocket peut représenter une casemate avec un
`turretRing` limité. La seule présence du ring ne prouve donc pas une tourelle.

## Véhicules de contrôle

| Véhicule | Résultat observé |
|---|---|
| `AV-3 F 1939` | 20,462 t, 75 mm L/39,2, tourelle complète, cinq sièges |
| `StuG III Ausf.G` | canon de 75 mm, azimut ±10°, `CASEMATE_MAIN` |
| `Char B1 Bis` | 75 mm de caisse fixe + 47 mm en tourelle secondaire |
| `SP 17pdr Valentine Mk I Archer` | ring limité à ±12°, corrigé en `CASEMATE_MAIN` |

## Inconnues conservées explicitement

- rôle exact de chaque membre d'équipage ;
- puissance moteur en chevaux et vitesse calculée ;
- quantité réelle d'obus par volume de rack ;
- sémantique de tous les GUID d'accessoires ;
- transformations mondiales complètes des rotations Sprocket ;
- signe avant/arrière et facteur final vers GEM ;
- complexité de production dérivée du coût.

Ces valeurs ne doivent pas être inventées. Elles sont absentes, brutes ou
accompagnées d'un diagnostic dans le `Vehicle IR`.
