# Travaux requis avant l'EXE

Cette liste est une porte de sortie technique, pas une liste de fonctions
facultatives. L'interface ne doit pas masquer les limites du convertisseur.

## 1. Validation runtime de l'apparence

- vérifier dans GEM Editor le bake teinte/saturation/condition/grime sur plusieurs
  peintures claires, sombres et camouflées ;
- calibrer l'échelle UV Sprocket et confirmer le canal vert du `DPMask` ;
- vérifier les normal maps et les cartes ARM converties en specular GoH ;
- contrôler les roues, barbotins, tendeurs, maillons et emblèmes sur au moins
  cinq trains de roulement différents ;
- ajouter un réglage manuel seulement lorsque le blueprint ne permet pas une
  conversion déterministe.

## 2. Généralisation des architectures

- valider un char à tourelle conventionnel autre que l'AV-3 ;
- valider dans GEM Editor le profil casemate désormais généré avec B4 Bratten ;
- implémenter plusieurs tourelles et les canons sur montages indépendants ;
- définir le périmètre des véhicules sans chenilles, semi-chenillés et canons
  remorqués ;
- supporter ou refuser proprement les anciens formats Sprocket avec un diagnostic.

## 3. Fidélité 3D complète

- appliquer les matériaux Addressables aux accessoires, suspensions et armes,
  pas seulement au train de roulement ;
- vérifier toutes les pièces guidées, leur miroir, leur pivot et leur LOD0 ;
- produire des variantes détruites cohérentes au lieu de réutiliser toujours le
  modèle intact ;
- traiter explicitement les pièces non exportables et les collisions atypiques.

## 4. Gameplay et dégâts

- tester équipage, hitboxes, moteur, transmission, carburant, racks et incendies
  avec plusieurs calibres ;
- valider le panneau de dégâts sur une installation propre ;
- finaliser les armes secondaires, leurs opérateurs, arcs et réserves de munitions ;
- générer des obus personnalisés quand aucun canon GoH n'est assez proche ;
- [x] ajouter l'éditeur de chargement permettant de répartir les obus GoH
  proposés et leur quantité dans la capacité réelle des racks ;
- [x] permettre le choix de l'arme et de la réserve sur chaque position MG 3D
  reconnue dans le blueprint ;
- [x] ajouter un profil d'obus personnalisé validé lorsque les références GoH
  ne conviennent pas (vitesse, masse, charge et courbe de pénétration) ;
- ajouter des tests d'équilibrage déterministes contre cibles légères, moyennes
  et lourdes.

## 5. Validation de bibliothèque

- convertir automatiquement un échantillon représentatif des 564 blueprints ;
- maintenir une matrice de véhicules prêts, partiels et bloqués ;
- ajouter des tests de non-régression pour tourelle, casemate, multi-canon,
  plusieurs suspensions, plusieurs équipages et plusieurs peintures ;
- vérifier les mods générés dans GEM Editor, pas uniquement avec les validateurs
  statiques.

## 6. Sécurité et exploitation

- [x] rendre l'installation transactionnelle et supprimer les anciens fichiers
  du même mod sans toucher aux mods non gérés ;
- [x] sauvegarder, désinstaller et restaurer un mod installé avant remplacement ;
- [x] fournir désinstallation, progression structurée, annulation par point de
  contrôle et logs JSONL ;
- [x] fournir l'invalidation manuelle et limitée aux caches gérés ;
- [x] détecter automatiquement les chemins Steam/Sprocket/Factions/GoH tout en
  permettant leur modification ;
- garantir qu'aucun asset Sprocket ou GoH n'est distribué avec le logiciel :
  ils doivent être extraits localement depuis les jeux possédés par l'utilisateur.

## 7. Interface et distribution Windows

- figer l'API `convert`, `validate-conversion`, `install-mod` et `audit-library` ;
- [x] créer les écrans chemins, sélection du blueprint, audit, armement,
  inventaire, options, conversion, installation et journal ;
- [x] afficher les avertissements et bloqueurs avant toute écriture dans GoH ;
- [x] emballer Node.js, .NET et AssetStudio dans une archive portable avec un
  lanceur EXE reproductible et une fermeture authentifiée ;
- tester l'EXE sur une machine Windows propre, sans Node installé ;
- [x] versionner l'archive, produire son SHA-256 et fournir une procédure de mise
  à jour ;
- signer l'EXE et l'archive si un certificat Authenticode est disponible.
