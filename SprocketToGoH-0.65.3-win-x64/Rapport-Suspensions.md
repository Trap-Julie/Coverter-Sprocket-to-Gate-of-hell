# S2G 0.65.4-graphics.6 • Suspensions dynamiques

23 décembre 2026 • Windows x64 • Version expérimentale • Comparaison avec Graphics.5

## Résultat

Les neuf conversions issues des blueprints originaux utilisent le niveau 2. Le support est lié à la caisse, l’axe suit le galet et le mouvement des pièces intermédiaires dépend du déplacement des roues dans GEM. Il n’y a ni boucle animée, ni script de simulation à installer. Les fichiers confirment les liaisons. La fidélité en mouvement demande encore des essais visuels sur obstacle.

Utiliser **SprocketToGoH.exe** après extraction complète dans un nouveau dossier. Les versions embarquées de Node et .NET ne changent pas. Conserver les deux installations de jeux et le catalogue Sprocket à disposition. Reconvertir le blueprint original, sans les décalages compensatoires des anciennes versions. Un mod déjà exporté conserve ses anciens fichiers.

## Pourquoi le support suivait la roue

Graphics.5 regroupait le support, le bras et les éléments du train dans une même pièce rigide liée au déplacement du groupe. Les pièces ne pouvaient donc pas avoir des réactions distinctes. En outre, plusieurs essieux longitudinaux pouvaient dépendre du même déplacement. À l’inverse, certaines paires de roues côte à côte étaient comptées plusieurs fois.

Les fichiers suspl.ply du Sherman M4A3 76W et du Churchill Mk VII montrent une autre construction. Sur 1 494 sommets du Sherman, 198 sont solidaires de la caisse, 264 du mouvement de suspension et 1 032 ont une influence mixte. Sur 1 287 sommets du Churchill, ces nombres sont respectivement de 801, 414 et 72. Ces deux références suffisent à établir la possibilité d’un mélange de poids. Elles ne démontrent pas l’existence d’un solveur universel d’articulations. La variante atypique du M3 Lee n’a pas servi de modèle.

## Construction et limites

1. Lire les paramètres du blueprint et les composants d’origine via le registre Sprocket et le catalogue. Conserver les maillages séparés jusqu’à l’affectation des rôles. Transformer l’origine locale avec la même chaîne de parents, d’échelles et de symétries que les points. Distinguer l’origine de pièce du centre de sa boîte englobante.
2. Repérer les essieux de chaque ensemble. Une paire de roues coaxiales partage un déplacement vertical. Chaque roue conserve sa rotation. Les ensembles comportant plusieurs axes longitudinaux ont désormais plusieurs guides verticaux GEM de type `prizmatic`. Les roues restent en `revolute`. Les limites et vitesses de guidage utilisent le profil de suspension du convertisseur.
3. Placer les sommets en coordonnées de caisse. Construire la palette de chaque côté avec la caisse en première position, suivie des guides du même côté. Affecter tout le poids des supports à la caisse et celui des axes au guide correspondant. Les poids intermédiaires dépendent de la projection sur le levier ou de la hauteur sur le ressort. Deux influences par sommet. Le déplacement vient du moteur.
4. Regrouper par côté et matériau après cette affectation. Écrire des volumes SKIN EPLY de suspension de type 0xf14 sous suspl et suspr. Les chenilles conservent leur type 0xf15, leur défilement et leur tracé autour des roues. Leur liste de guides suit les nouveaux essieux. Le regroupement évite un volume par pièce, mais des stations distinctes occupent davantage d’espace disque qu’une pièce rigide instanciée.
5. Contrôler les ancrages, les extrémités, la palette et la relecture des deux côtés avant d’utiliser les nouveaux volumes. Si la reconstruction échoue, sélectionner le niveau 1 pour les deux côtés et consigner le motif. Ce repli conserve le montage rigide sur la disposition calculée. Il ne détecte pas un éventuel défaut de rendu après chargement dans le jeu.

Le journal indique la famille et le niveau. Dans s2g-vehicle-visual.json, consulter `sprocketRunningGear.suspension.mechanics` pour le mode, la raison du repli ou la liste des lots et des plages de sommets par composant.

**Limite du niveau 2.** Le mélange linéaire de deux mouvements verticaux approche la rotation d’un bras. Une grande course peut étirer visuellement le maillage. Il ne maintient pas exactement la longueur du levier sur un arc. Il n’y a pas de niveau 3 annoncé, de calcul de raideur physique propre à chaque ressort ou de vérin télescopique indépendant.

## Bilan par famille

Les mentions « fixe » et « mobile » ci-dessous décrivent les poids vérifiés dans les fichiers. Le nombre de guides inclut les deux côtés.

| Famille et références | Composants séparés et support | Articulations | Ressorts et amortisseurs | Galets et chenilles | Niveau | Essai en jeu |
|---|---|---|---|---|---|---|
| Torsion • Panther, A24 | 4 modèles, support et barre fixes | Bras pondéré du pivot à l’axe | Pas de torsion interne simulée | 16 et 10 guides, tracés et UV identiques | 2 | À vérifier |
| Christie • CI‑1 A, SAB‑4A | 4 modèles, support fixe | Bras et axe, liaison basse du ressort mobile | Haut fixe, spires déformées par les poids | 8 guides chacun, paires corrigées et bande recalculée | 2 | CI‑1 A vu à l’arrêt, ressorts cachés |
| HVSS • M24 Heliot | 5 modèles, support fixe | Deux bras opposés, deux axes par ensemble | Ressorts intégrés au support | 8 guides, bande recalculée | 2 | M24 vu à l’arrêt, quatre galets visibles |
| VVSS • SAB‑5A, SAB‑9 A | 5 modèles, support fixe | Deux bras opposés avec pivots après symétrie | Ressorts intégrés au support | 20 et 12 guides, tracés et UV identiques | 2 | SAB‑5A vu à l’arrêt |
| Lames • TP‑3A, TP‑1A | 9 modèles, support fixe | Deux bras et deux bogies par ensemble, quatre axes | Lames solidaires du support, sans flexion indépendante | 24 guides chacun, tracés et UV identiques | 2 | Activation TP confirmée dans le journal |

Le prototype initial sur le Panther a servi à contrôler la séparation des poids et les bandes avant les autres familles. Pour les bras simples, la longueur et l’angle du blueprint permettent de remonter du moyeu au pivot. Sur l’A24, chaque essieu reçoit son propre bras. Pour les bras opposés, les origines transformées, la longueur de référence et l’angle de prépliage permettent de placer les bras sur les deux centres de roue. Pour les bogies des TP, la traverse suit les deux moyeux adjacents. La liaison du bras vers cette traverse est approchée par tronçons pour tenir dans deux influences.

Les trois vues Sprocket du **CI‑1 A** montrent quatre stations de galets jumelés par flanc et des ressorts inclinés vers l’arrière à l’intérieur de la caisse. La disposition précédente produisait huit stations avec superpositions. La géométrie corrigée suit les quatre stations. Le blueprint donne un angle de −25°, une longueur de 650 mm et un diamètre de 150 mm. Les vues ne mesurent pas la course réelle. Les paramètres secondaires de butée ne sont pas simulés. Pour le M24, les deux tiges du modèle HVSS ont conduit à rétablir deux essieux par ensemble. Cette interprétation reste à confirmer visuellement dans Sprocket.

## Mesures comparées

La flèche va de Graphics.5 vers Graphics.6. Comptage des volumes référencés par le modèle, instances comprises. Taille du dossier de mod en Mo décimaux, y compris les rapports. Temps de conversion en secondes selon les journaux. Les neuf conversions finales ont été lancées avec deux files de travail simultanées. Les mesures de temps ne sont donc pas un test de vitesse à charge constante.

| Véhicule | Sommets | Triangles | Triangles des chenilles | Mo | Secondes |
|---|---:|---:|---:|---:|---:|
| Panther | 171 930 → 171 930 | 144 774 → 144 774 | 3 008 → 3 008 | 128,57 → 129,05 | 27,9 → 24,1 |
| CI‑1 A | 175 218 → 151 794 | 159 634 → 137 298 | 1 952 → 1 952 | 125,84 → 125,59 | 25,5 → 29,0 |
| M24 Heliot | 123 548 → 128 876 | 103 078 → 107 558 | 2 400 → 2 368 | 124,11 → 124,61 | 31,0 → 26,6 |
| SAB‑5A | 165 454 → 165 454 | 149 278 → 149 278 | 3 008 → 3 008 | 104,73 → 106,06 | 20,9 → 24,2 |
| TP‑3A | 169 232 → 169 232 | 174 140 → 174 140 | 1 952 → 1 952 | 115,53 → 116,12 | 20,4 → 24,8 |
| TP‑1A | 157 238 → 157 238 | 140 430 → 140 430 | 2 720 → 2 720 | 117,47 → 118,06 | 22,0 → 24,2 |
| SAB‑9 A | 149 442 → 149 442 | 129 936 → 129 936 | 1 760 → 1 760 | 129,19 → 129,86 | 26,6 → 27,0 |
| SAB‑4A | 141 108 → 129 780 | 129 774 → 120 110 | 2 496 → 2 496 | 112,87 → 112,63 | 23,5 → 23,0 |
| A24 Pamafor | 150 723 → 156 063 | 127 992 → 131 796 | 2 144 → 2 144 | 117,86 → 118,26 | 28,8 → 22,2 |

Les deux Christie perdent les doublons. Les nouveaux ensembles du M24 et les bras supplémentaires de l’A24 augmentent le nombre de triangles. La taille des textures mesurées est identique sur les neuf paires. Le gain ou le coût en images par seconde avec plusieurs véhicules reste inconnu.

## Vérifications reproductibles

- Les 18 dossiers avant et après passent les contrôles de la suite. Les neuf nouveaux exports passent la relecture des maillages de suspension. Les tests déplacent virtuellement chaque guide de −1, 0 et +1 unité GEM, vérifient les poids fixes, les axes, les extrémités des bras et les références aux roues. Il s’agit d’un test de données, pas d’une simulation de conduite.
- Cinq replis forcés réussissent sans altération des maillages fournis. Les cas couvrent un axe absent d’un seul côté, une palette trop grande, une famille inconnue, un bras de longueur nulle et un côté sans station.
- Sur six véhicules à tracé conservé, positions, indices et UV des deux bandes correspondent exactement aux références. Sur les Christie et le M24, vérification de la construction et du sens du défilement sans exiger la même trajectoire après changement des essieux. Le test de direction mesure le centre des huit sommets de section pour éviter de confondre l’encoche du profil avec une inversion.
- Comparaison SHA‑256 des DDS et des maillages hors supports de galets, suspensions et bandes entre les deux séries. Aucune différence relevée. Les données des neuf premières reconversions étaient identiques à celles des prototypes. Le dernier ajustement porte sur les déclarations de volumes dans les modèles. Les références de textures non résolues préexistantes restent identiques, une sur chacun des Panther, M24, SAB‑9 A et A24.
- Contrôle indépendant de 25 addons sur 3 100 points des SAB‑5A, TP‑3A, TP‑1A et SAB‑9 A. Écart maximal inférieur à 0,0000001 m. La suite couvre aussi la liaison du mantelet, les UV, les rivets, les canons et la configuration de l’équipage. Le Mark V n’était pas disponible.
- Les 2 321 fichiers des cinq dossiers de test installés localement correspondent aux copies préparées. Le serveur de l’interface a répondu en HTTP 200 avec le runtime livré. Le binaire du lanceur est identique à Graphics.5. Le double-clic n’a pas été retesté dans cette session.
- Résultats bruts dans `app/tests/mesures-graphics.6.txt`. Les 18 lignes de mesures suivent l’ordre du tableau, par paire. Les neuf lignes suivantes concernent les suspensions dans le même ordre. Les quatre dernières lignes concernent, dans l’ordre, SAB‑5A, TP‑3A, TP‑1A et SAB‑9 A.

Depuis la racine du dossier extrait, pour reproduire les contrôles avec ses propres dossiers de mods, remplacer les arguments entre chevrons. Omettre la référence du second appel pour les Christie et le M24.

```text
runtime\node\node.exe app\tests\run.js <mod-5> <mod-6>
runtime\node\node.exe app\tests\suspension-export.js <mod-6> [<mod-5>]
runtime\node\node.exe app\tests\check-addon-export.js <blueprint-original> <mod-6>
```

## Essais dans Gates of Hell

J’ai vu le SAB‑5A, le M24 et le CI‑1 A dans GEM pendant les essais de la première série. Le journal confirme également l’activation du mod TP. Les quatre stations sont visibles sur le CI‑1 A, mais une jupe rivetée du modèle donneur masque la suspension. Le M24 montre quatre galets et deux blocs clairs. L’herbe masque une partie du SAB. L’orientation choisie par le joueur et les pièces de blindage existantes ont été laissées intactes.

Après ces observations, j’ai séparé les lots de matériaux de suspension en nœuds distincts. Dans 931 modèles de chars du jeu, chacune des 5 117 paires consécutives de VolumeView trouvées référençait un niveau de détail en seconde position. Grouper les matériaux de cette manière risquait de faire disparaître une partie des pièces à distance. Le nouveau test vérifie un nœud par lot. La dernière révision n’a pas été revue en jeu. La fixation en mouvement, la marche avant et arrière, les virages, les obstacles, la compression, la détente et les performances de groupe restent à valider.

Pour actualiser les cinq premiers mods déjà installés, copier les cinq sous-dossiers de **Suspensions-G6-MDL** dans le répertoire mods et accepter le remplacement des quinze fichiers .mdl de ces seuls mods de test. Les premiers dossiers complets d’outputs restent disponibles pour restaurer ces fichiers. Les futures conversions intègrent directement cette révision.

Les cinq dossiers de test sont fournis séparément sur le PC, dans le répertoire outputs à côté de l’archive. Ils ont déjà été copiés dans les mods de l’installation de test. Pour une nouvelle installation, copier le dossier entier contenant mod.info. Ne pas superposer une ancienne conversion du même char. Dans GEM, activer un seul mod à la fois, puis chercher le véhicule sous `-vehicle/s2g`.

| Dossier | Véhicule | Catégorie | Point à observer en priorité |
|---|---|---|---|
| susp_panther | Panther | tank_medium | Pivot du bras immobile par rapport à la caisse |
| susp_christie | CI‑1 A | tank_light | Quatre stations par flanc et absence de doublons |
| susp_hvss | M24 Heliot | tank_medium | Deux galets longitudinaux par ensemble et contact de la bande |
| susp_sab | SAB‑5A | tank_medium | Le sommet du support doit rester aligné avec la même marque de caisse |
| susp_tp | TP‑3A | tank_light | Bascule du bogie sur deux roues et continuité de la chenille |

1. Choisir un bas-côté dégagé sans herbe haute. Immobiliser le char sur du plat. Cadrer de profil, à hauteur des moyeux, et choisir un repère de caisse près du support.
2. Avancer au pas sur une bosse étroite qui soulève un seul galet, marquer une pause à mi-course, puis redescendre et reculer. Observer le même support pendant compression et détente. Il doit rester fixe par rapport à la caisse. Vérifier que le bras reste relié et que le galet voisin réagit indépendamment.
3. Tourner dans les deux sens et franchir une pente en biais. Surveiller les deux brins de chenille, les barbotins, la rotation des roues et l’absence de pointes de géométrie. Un ressort Christie interne peut être caché par la caisse.
4. Comparer plusieurs exemplaires de la même conversion avec la version antérieure, à caméra et terrain identiques. Relever les images par seconde. En cas d’anomalie, conserver le nom du char et une courte vue de profil avant, pendant et après l’obstacle.

## Fichiers et restauration

- `version.json`, `app/package.json` et `app/README.md` indiquent la version et les consignes.
- Dans `app/src/s2g`, `sprocket/adapters/v2.js` lit les composants et les paramètres. `geometry/sprocket-part-models.js` transforme les origines. `geometry/sprocket-running-gear-layout.js` distingue les essieux. `geometry/sprocket-running-gear.js` prépare les composants et relie roues, bandes et volumes.
- Le nouveau module `geometry/suspension.js` affecte les rôles et les poids et choisit le repli. `goh/eply.js` écrit les volumes. `conversion-pipeline.js` consigne le niveau et le diagnostic.
- Dans `app/tests`, mise à jour de `run.js` et ajout de `suspension-export.js`, `suspension-fallback.js` et `mesures-graphics.6.txt`. Le présent rapport complète les rapports historiques fournis.
- Les 373 fichiers de la base Graphics.5 ont été contrôlés avant modification sur une copie de travail. Pour revenir en arrière, désactiver les mods de test et relancer la copie Graphics.5 conservée ou extraire son archive dans un autre dossier. Réactiver les anciens mods ou reconvertir les blueprints avec Graphics.5. Aucun fichier original des jeux n’a été modifié par le convertisseur.

