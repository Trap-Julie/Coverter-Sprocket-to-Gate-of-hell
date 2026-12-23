# S2G 0.65.4-graphics.5 — Addons structurels et suspensions

23 décembre 2026 · Windows x64

## Utilisation

Extraire l’archive dans un dossier distinct et lancer SprocketToGoH.exe. Repartir du blueprint Sprocket d’origine. Un fichier dont les sommets ont déjà été déplacés pour compenser l’ancien export conserve ce déplacement. Le convertisseur ne peut pas distinguer cette retouche d’un choix artistique.

La base vérifiée est S2G-Graphics-4, plus récente que le dossier 0.65.3. La copie de travail S2G-Structures a été créée avant les modifications. Pour revenir en arrière, relancer la version .4 conservée à côté, ou extraire son archive dans un dossier séparé. Pour annuler le test dans GEM, désactiver tp3a_structures avant de réactiver l’ancien mod. Aucun fichier original des deux jeux ni aucun blueprint n’a été modifié. Le lanceur et les environnements intégrés restent identiques.

## 1. Origine du décalage

Les données confirment les deux mouvements décrits. L’objet porte le pivot et le maillage porte les positions locales des sommets. Les deux existaient déjà dans S2G. L’erreur démontrée sur le TP-3A apparaît lors de leur combinaison.

Dans le TP - 3A de la faction International Metallurgical Federation, l’objet 412 renvoie au blueprint 34 et au maillage 3. La chaîne remonte des tourillons 401 au mantelet 396, puis à la tourelle 655, à la couronne 647 et à la caisse 0. Le pivot local vaut (−0,001255, −0,002039, 2,992707) m. La rotation de 90° autour de X transforme la plage Y des sommets, de −3,330 à −2,980 m, en déplacement longitudinal. La pièce dépend donc d’une compensation de près de trois mètres.

Le mantelet visuel possède une échelle (0,369004, 0,5, 0,5). L’ancienne fonction applyWorldTransformWithNormalizedAxes appliquait cette échelle à l’origine du pivot, puis normalisait les axes pour les sommets. Le pivot n’avançait que de 1,496354 m. Les sommets, eux, reculaient de la distance entière. Le problème est reproductible avec une seule pièce.

| Position longitudinale de 412 par rapport aux tourillons | Minimum en m | Maximum en m |
|---|---:|---:|
| Original IMF, export .4 | −1,833646 | −1,483646 |
| Copie compensée à la main, export .4 | −0,333646 | +0,016354 |
| Original IMF, export .5 | −0,337293 | +0,012707 |

Dans la copie compensée, les sommets locaux sont avancés de 1,500 m sur Y à pivot inchangé. Sur les 176 sommets du mantelet exporté, l’écart résiduel entre le nouveau résultat et cette référence manuelle est de 3,65 mm longitudinalement et de 3,87 mm au maximum en 3D. Sur l’autre pièce 438, rattachée au canon, la copie manuelle modifie à la fois pivot et sommets. L’écart 3D y atteint 35,97 mm. Cette seconde pièce mérite un contrôle rapproché.

### Transformation appliquée

- La définition addonPlateStructure du jeu identifie la famille de pièces. Aucun nom de véhicule ni numéro de pièce particulier ne déclenche la correction.
- Le calcul compose les pivots imbriqués du modèle vers le support. Il applique l’échelle locale, la rotation par quaternion dans l’ordre Z, X, Y, puis la translation. Les anciens calculs XYZ donnaient une autre orientation pour certains angles combinés. Ce deuxième effet n’explique pas à lui seul le TP-3A, dont la rotation est simple.
- L’origine mondiale du support conserve le repère du mécanisme existant. Les dimensions visuelles des mantelets et des casiers à munitions ne réduisent plus le déport ni les sommets de l’addon. Les signes de réflexion et les autres échelles explicites sont conservés. Le traitement des casiers est une interprétation à confirmer visuellement sur SAB-9 A.
- La conversion GEM reste (Z, −X, Y) à 20 unités par mètre pour ces exports. Les sommets sont ensuite exprimés relativement à la couronne ou aux tourillons. Le pivot du canon du TP-3A vaut (10,706930, 0,005989, 30,492299) en unités GEM avant mise à hauteur. Le fichier gun_mount.ply contient les abscisses −6,745853 à +0,254150 pour 412. Les volumes de blindage emploient la même transformation. La règle existante de miroir implicite de caisse reste inchangée.
- Sur le SAB-5A, l’addon 2448 porte la Browning 338. La branche de rendu à tourelle unique laissait cet addon de tourillons secondaires dans body.ply, tandis que son arme coaxiale et le volume de blindage suivaient gun_rot. La correction rassemble les addons de ces supports virtuels sur l’unique articulation déjà exportée pour une seule tourelle à un seul canon. Le fichier final regroupe 2386, 497 et 2448 dans le mantelet visible et son blindage. Cette solution conserve le mouvement coaxial commun. Elle ne crée aucune articulation indépendante.

### Vérifications

Le contrôle indépendant relit les coordonnées du blueprint brut, effectue les rotations axe par axe, relit les sommets EPLY et inverse le repère de chaque os. Il vérifie la cohérence des fichiers avec la convention testée. Seule une comparaison avec Sprocket en fonctionnement peut confirmer chaque convention sur tous les supports.

| Source originale | Addons | Sommets EPLY contrôlés | Triangles du véhicule | Dont chenilles | Rivets | Décalcomanies |
|---|---:|---:|---:|---:|---:|---:|
| TP-3A IMF | 3 | 380 | 174 140 | 1 952 | 2 715 | 4 |
| TP-1A IMF | 3 | 444 | 140 430 | 2 720 | 1 529 | 4 |
| SAB-5A | 3 | 976 | 149 278 | 3 008 | 2 061 | 0 |
| SAB-9 A | 16 | 1 300 | 129 936 | 1 760 | 1 667 | 0 |

Les quatre conversions finales et la suite de tests passent. Erreur maximale de reconstruction inférieure à 0,0001 mm sur 3 100 sommets. Sur le TP-3A, la caisse, l’addon 418 et la tourelle 655 restent aux mêmes positions. Même constat pour les deux addons de tourelle 381 et 400 du TP-1A.

Sur 187 fichiers repérés, 102 ont été lus par le parcours de test V2 et 86 contiennent des addons exploitables. Les 85 autres ne sont pas couverts par ce contrôle. Un essai en mémoire déplace le pivot et compense exactement ce mouvement dans les sommets locaux. Les 302 addons, dont 20 imbriqués, conservent leurs 41 942 sommets en place à moins de 10⁻¹³ m. Pour 157 addons, la nouvelle projection diffère de l’ancienne de plus de 0,1 mm sur au moins un sommet. Ce nombre mesure l’étendue du changement, pas le nombre de cas validés visuellement.

Les tests synthétiques couvrent les pivots centrés, le déplacement de chaque élément, les changements de sommets à pivot fixe, les rotations combinées, le fort déport, les parents imbriqués, la tourelle tournée, les échelles non uniformes, le miroir et le rattachement coaxial. Le parcours à plusieurs tourelles reste isolé par test unitaire.

### Non-régression et limites

- Les totaux de triangles, rivets, décalcomanies et octets de textures restent identiques à la .4 sur les quatre véhicules. Les empreintes des fichiers des chenilles, roues, suspensions, canons, mitrailleuses et accessoires restent identiques. Les atlas de plaques régénérés, les maillages concernés et les limites inscrites dans les modèles peuvent changer. Contrôles effectués sur les DDS, mipmaps, normales, UV, transparence, sens du défilement, fermeture, tangence et écartement des chenilles.
- Dans GEM, le journal confirme la désactivation de tp3a_imf et l’activation de tp3a_structures. Les 465 fichiers de la copie installée correspondent au mod préparé. Les 455 fichiers de resource sont identiques à ceux de la conversion finale du TP-3A. Sur la vue de profil observée dans l’éditeur, aucune pièce ne dépasse à l’arrière de la tourelle. Camouflage, rivets, marquage et chenille apparaissent. La vue ne montre pas l’intérieur.
- À vérifier en mouvement sur le TP-3A et le SAB-5A, en particulier le pointage vertical, la rotation, l’alignement de la Browning et les deux extrémités du débattement. Pas de nouvelle validation du tir, de la conduite ou de la balistique. Pas de comparaison simultanée dans les deux moteurs. Le Mark V n’a pas été retrouvé sous ce nom.
- Le TP-1D IMF bloque en .4 et en .5 sur la validation du compartiment ouvert et de l’enveloppe turret_s2g. Aucun contournement du validateur. Le SAB-9 A conserve une référence de texture manquante, 7df1ce88-cc63-4e24-8cff-8ce830492b43, déjà absente en .4.

## 2. Suspensions dynamiques

### Ce que fournissent les deux jeux

Les définitions de Sprocket dans StreamingAssets/Parts décrivent les composants, leurs références de maillage, leurs parents et parfois les déports locaux des articulations. Les liens fonctionnels par identifiants complètent la hiérarchie. Une position locale vide ne donne pas une trajectoire. Les paramètres de bras, angles, ressorts et amortissement suggèrent une animation calculée. Aucun clip de débattement prêt à exporter n’a été identifié dans ces définitions. Les équations internes de Sprocket n’ont pas été établies.

| Famille | Modèles référencés | Possibilités et limites |
|---|---:|---|
| Christie | 4 | Support, bras, axe et ressort distincts. Bon premier essai pour relier deux extrémités. |
| Barre de torsion | 4 | Support, bras, axe et barre. Premier candidat pour isoler un support rigide sans bogie. |
| HVSS | 5 | Support, deux bras et deux axes. Deux composants de ressort à volute, sans deux maillages de ressort indépendants démontrés. |
| VVSS | 5 | Même répartition. Sur le SAB-5A le modèle de support est VvssBogieMerged_LOD0. Les bras et axes sont séparés. |
| Lames | 9 | Support incluant les lames, deux bras, deux bogies, quatre axes. Le modèle des lames ne doit pas être entièrement figé sans vérifier les zones flexibles. |

Pour les lames du TP-3A, les bras sont placés à ±0,115 m longitudinalement. Les bogies sont à ±0,393 m, décalés verticalement de −0,086419 m. Les axes ont un déport longitudinal de ±0,198297 m par rapport aux bogies. Les deux bogies réemploient la même ressource avec des transformations distinctes. Les objets extraits confirment les fichiers LeafSpring, CradleA/B, BogieB et Axle. Pour le VVSS les bras ont des origines à ±0,062 m. Ces repères suffisent à séparer plusieurs pièces sans découper de triangles.

### Pourquoi le support monte

Dans geometry/sprocket-running-gear.js, S2G charge les modèles séparément, les aligne en bloc, puis les regroupe par matériau. Au moment de produire le modèle GEM, mountBlock et les roues revolute deviennent enfants du même os prizmatic. Toute la géométrie du support hérite alors du débattement. Sur le TP-3A le fichier produit six groupes mobiles de huit roues, soit trois groupes par côté. Chaque suspension à lames contient neuf références de modèles réparties sur deux fichiers visuels par côté. Les roues du groupe partagent un déplacement vertical.

L’export lit un angle cible de −5°, une longueur brute de 50, un amortissement de 10 000 et une limite haute brute de 1 000. Il estime une amplitude de 0,05 × cos(5°), soit ±0,04981 m, et une vitesse de 0,15. La limite haute brute ne pilote pas cette formule. Il s’agit d’une approximation du convertisseur. Sur le SAB-5A, dix groupes VVSS portent quatre roues chacun.

### Observations natives de Gates of Hell

L’archive resource/entity/-vehicle.pak contient les définitions de véhicule, modèles et géométries EPLY. Les fichiers .def renvoient notamment à tank.ext et aux définitions de dommages .ext. Les extraits étudiés y décrivent aussi mobilité, traces et réparation. Le montage visuel est explicite dans les .mdl et les poids SKIN des .ply. Les roues ont une rotation revolute et des paramètres trackleft ou trackright. Elles sont enfants d’un coulisseau prizmatic muni de limites, d’une vitesse et d’une position locale. Les sommets peuvent référencer ces mêmes coulisseaux.

| Modèle | Coulisseaux sur les deux côtés | Limites et vitesse relevées | Géométrie gauche |
|---|---:|---|---|
| Churchill Mk VII | 18 | ±0,04 et 0,15 | suspl.ply, 1 287 sommets dont 801 caisse, 414 coulisseau, 72 mixtes |
| M4A3 76W | 12 | ±0,08 et 0,15 | suspl.ply, 1 494 sommets dont 198 caisse, 264 coulisseau, 1 032 mixtes |
| M3 Lee | 12 | ±0,08 et 0,15 | 1 434 sommets, dont 1 248 sur un coulisseau, 12 mixtes et 174 à indices nuls non interprétés |
| Tiger I E | 16 | ±0,15 et 0,20 | 1 297 sommets de trackl.ply, dont 623 mixtes entre coulisseaux. Aucun suspl.ply équivalent identifié. |

Sur le M4A3, suspension_l2 est positionné en (38,7688, 0,2149, −4,4301) dans le repère parent et contient wheell2. Le maillage suspl utilise la caisse et les six coulisseaux gauches. Les triangles peuvent donc se déformer en fonction du mouvement de ces os. Les fichiers natifs de suspension utilisent notamment le drapeau matériau 0xF14 et des sommets de 56 octets. Une lecture séparée des blocs SKIN, MESH et VERT a été utilisée car le lecteur de production refuse ce drapeau. Aucun changement de format n’a été introduit dans S2G.

### Faisabilité et prochaine étape

1. **Support fixe réalisable sur les pièces distinctes.** Conserver l’alignement commun, puis classer par rôle mécanique avant de regrouper par matériau. Écrire le support rigide dans le repère de caisse en conservant sa position de repos. Laisser l’axe et la roue sur le coulisseau. Garder la correspondance des sommets entre les repères comme pour les addons.
2. **Déformation pilotée par la roue plausible.** Commencer sur une barre de torsion ou une Christie, avec un véhicule témoin inchangé. Donner aux deux extrémités du bras des poids liés à la caisse et au coulisseau. Mesurer la longueur du bras et la jonction au moyeu pendant le franchissement. Une interpolation linéaire peut étirer un bras rigide. Elle ne démontre ni une rotation mécanique exacte ni un amortisseur télescopique.
3. **Bogies plus complexes.** Il faudrait plusieurs déplacements indépendants pour reproduire le basculement des trains actuellement groupés. Les poids mixtes de GEM donnent une piste. Aucun lien natif vérifié ne convertit automatiquement la translation en rotation rigide exacte. Les clips en boucle ne conviennent pas. La faisabilité complète reste ouverte.
4. **Pas de prototype intégré.** La séparation statique seule risquerait de créer une rupture entre le support et le bras. Le système livré reste inchangé pendant cette étude.

### Références utiles pour la prochaine mission

- Un blueprint original par famille, en priorité un char à barre de torsion ou Christie avec bras visibles, puis le TP-3A à lames et le SAB-5A VVSS. Indiquer le véhicule et la version de Sprocket. Fournir le Mark V sous son vrai nom si disponible.
- Pour chaque essai, filmer dix à quinze secondes de profil strict, caméra fixe, idéalement à 60 images/s. Garder deux secondes au repos, franchir lentement une bosse avec une seule station, puis laisser la suspension revenir au repos. Garder dans le cadre un repère de caisse, la fixation, le bras, le moyeu, la roue suivante et le sol. Refaire en trois quarts bas pour voir les ressorts, puis en vue frontale si le mouvement latéral est visible.
- Pour isoler un décalage d’addon restant, enregistrer une pièce asymétrique en trois variantes. Garder la première intacte, décaler le modèle seul de 0,30 m sur un axe connu dans la seconde et tourner le pivot de 90° dans la troisième. Joindre les trois blueprints et des vues de profil et de dessus, avec le pivot visible. Une quatrième variante sur tourelle tournée ou casier redimensionné permettrait de contrôler le parent.

## 3. Fichiers et reproductibilité

Sous app/src/s2g, les changements concernent geometry/structure-transform.js, geometry/gem-mesh.js, geometry/sprocket-armor-volumes.js, geometry/sprocket-rig.js et goh/vehicle-visual.js. Les autres changements portent sur version.json, app/package.json, app/README.md, ce rapport et app/tests. Le rapport S2G précédent reste disponible à titre historique.

Les tests courants sont dans run.js et structure-transform.js. check-addon-export.js reçoit un blueprint V2 et son dossier de mod en arguments, pour les quatre configurations à tourelle unique décrites ici. Les mesures de la suite sont conservées dans app/tests/mesures-graphics.5.txt. Pour reproduire les contrôles depuis la racine du dossier portable dans PowerShell, utiliser les deux commandes suivantes avec les chemins correspondants.

~~~powershell
.\runtime\node\node.exe .\app\tests\run.js "chemin-du-mod"
.\runtime\node\node.exe .\app\tests\check-addon-export.js "chemin-du-vehicule.blueprint" "chemin-du-mod"
~~~

