# S2G 0.65.4-graphics.4 | Position des chenilles

Utiliser SprocketToGoH.exe dans le dossier complet S2G-Graphics-4. Pour une nouvelle conversion, choisir le plan original. Les anciens plans retouchés pour compenser le décalage conservent leurs réglages manuels, qui pourraient produire une double correction. Pour revenir en arrière, relancer S2G-Graphics-3. Aucun plan ni fichier du jeu n'a été modifié par le convertisseur pendant les essais.

## Comparaison du TP-3A

Le plan International Metallurgical Federation - IMF donne une séparation de 1 491 mm, un patin de 300 mm et une garde au sol de 188 mm. La copie Gate of hell version augmente la séparation de 86 mm et abaisse les roues d'extrémité et les rouleaux de 83 mm.

Le convertisseur ajoutait systématiquement 200 mm par côté. Le nouveau calcul déduit le bord intérieur des supports d'extrémité et ajoute la demi-largeur de la chenille pour placer son axe. Il tient compte de la largeur de la rangée de roues et de leurs intervalles. Les roues fixes sont référencées à la caisse. Les galets reposent sur la bande. La hauteur du char ne dépend plus du coin le plus bas d'un ancien maillon rigide virtuel. Cette interprétation provient de la comparaison des plans, des maillages et des captures.

| Mesure en mm | IMF avec graphics.3 | Copie ajustée avec graphics.3 | IMF avec graphics.4 |
| --- | ---: | ---: | ---: |
| Distance entre axes des bandes | 1891 | 1977 | 1991 |
| Bord intérieur au plan médian | 795,35 | 838,35 | 845,35 |
| Sommet du brin central au-dessus de l'origine de caisse | 940,9 | 826,1 | 837,3 |
| Point le plus haut de la bande au-dessus de cette origine | 986,0 | 864,9 | 875,8 |
| Pas par côté | 62 | 61 | 61 |

Les mesures proviennent de l'export, au repos. Le brin central est mesuré sur les 2,34 m du milieu. Le flanc principal de la caisse se situe à 833 mm du centre dans le plan. Le jeu latéral nominal passe d'une pénétration de 37,65 mm à un espace de 12,35 mm. Les ailes et reliefs locaux ne sont pas inclus dans ce calcul. Le contrôle de volume global peut encore signaler le recouvrement des ailes en projection.

## Vérifications

Les quatre exports ont passé les tests de maillage, de défilement, de position et de références. Les mesures se trouvent dans app/tests/mesures-graphics.4.txt, dans l'ordre TP-3A IMF, TP-1A IMF, SAB-5A original, SAB-5A adapté. Le TP-3A conserve les quatre marquages et le rendu des accessoires. Entre les deux conversions du même TP-3A IMF, seuls les deux fichiers de chenilles et les trois modèles .mdl changent sous resource. Le placement des addons structurels n'a pas été modifié.

Le mod tp3a_imf est issu du plan IMF original. Activer ce mod seul pour le test et ouvrir -vehicle / s2g / tank_light / s2g_tp_3a_native_playable. Le rendu exact en mouvement doit encore être confirmé dans GEM.

---

# Historique des versions précédentes

# S2G 0.65.4-graphics.3 | Sens de défilement des chenilles

Utiliser SprocketToGoH.exe dans le dossier complet S2G-Graphics-3. Le lanceur charge directement le code mis à jour. Pour le SAB-5A, placer sab_graphics_c dans le dossier mods du jeu et désactiver les autres mods SAB avant de l'activer. Pour revenir en arrière, désactiver sab_graphics_c, réactiver sab_graphics_b et utiliser S2G-Graphics-2.

Le joueur a confirmé les textures des accessoires de graphics.2 et signalé que les deux bandes défilaient en sens inverse. Les galets et les barbotins tournaient correctement.

## Correction

Les maillages gauche et droit des M3 Lee, M4A1 75 mid et M4A3 76W de l'installation locale présentent une coordonnée V décroissante en allant vers l'avant du char sur la partie au sol et croissante sur la partie supérieure. Les deux chenilles de graphics.2 suivaient la convention inverse. Le générateur inverse V sur les deux bandes, en gardant la demi-période de départ, un motif par pas et les commandes indépendantes de chaque côté. Aucune modification du moteur, des roues ou du squelette.

Le motif est donc lu dans l'autre sens sur la longueur du maillon. Les images DDS restent identiques. Les 3 088 sommets et 3 072 triangles des deux chenilles du SAB sont conservés. Sur les 427 fichiers de resource, seuls s2g_track_left_0.ply et s2g_track_right_0.ply changent. La comparaison des maillages décodés confirme que seule V diffère.

## Contrôles

Les six conversions et leurs audits sont passés. Sur les 2 718 fichiers de ressources des six véhicules, seuls les douze fichiers des bandes changent. La comparaison des données EPLY des 16 576 sommets de chenille confirme que seule la coordonnée V change.

La suite app/tests/run.js vérifie le sens du motif sur les deux brins, le pas et le raccord de la boucle. Sur le SAB-5A, la pente médiane V/X de la partie au sol passe de +0,30808 à -0,30808 pour chaque bande. Le sens correspond aux trois chars de référence. La densité de répétition reste propre au maillon Sprocket. Les observations dans l'annexe historique concernent les versions antérieures.

## Essai dans GEM

Les 437 fichiers de sab_graphics_c correspondent à l'archive. Le journal confirme son activation. Le SAB-5A a été observé en conduite directe à 11 et 14 km/h avec les cinq postes occupés. Le joueur a confirmé pendant l'essai en temps réel que les chenilles suivent les galets en marche avant, en marche arrière et en virage. Les deux avertissements d'icônes d'escouade déjà mentionnés dans l'annexe persistent. Les cinq autres véhicules ont été contrôlés sur fichiers uniquement.


---

# Annexe historique | Versions antérieures

# S2G 0.65.4-graphics.2 | Correctifs du 22 décembre 2026

## Installation

Ouvrir SprocketToGoH.exe dans le dossier complet S2G-Graphics-2. Le lanceur existant charge les fichiers JavaScript modifiés sur disque. Conserver app et runtime avec lui. Les chemins et noms de l'ancienne version figurent uniquement dans l'annexe historique.

Le mod de contrôle sab_graphics_b contient le SAB-5A complet. Copier le dossier entier dans le dossier mods du jeu. Vérifier que mod.info est directement dans sab_graphics_b. Désactiver sab et sab_graphics avant d'activer sab_graphics_b. Les trois définissent le même véhicule. Pour revenir en arrière, désactiver sab_graphics_b, réactiver l'ancien mod et relancer l'ancien convertisseur. Les dossiers S2G-Graphics et S2G-0.65.3 et les originaux des jeux ont été conservés.

## Correctifs et contrôles du SAB-5A

- Équipage. En l'absence de choix explicite, l'export automatique rendait visibles les postes autres que le pilote. Il suit maintenant le réglage initial de l'interface. Cinq postes masqués dans le fichier .def. Un choix manuel de poste visible reste prioritaire.
- Transparence. L'ancien fond brun opaque remplissait les zones sans maillon. La projection utilise la couverture des triangles et l'opacité de la source. Une extension de couleur protège les bords sans rendre les vides opaques. En décodant le premier niveau DDS DXT5 hors marges, 21,03 % des pixels sur les grandes faces et 31,92 % sur les tranches ont un alpha inférieur à 128, contre 0 % auparavant. Le seuil sert à la mesure. L'aspect en jeu dépend du filtrage de GEM.
- Trajet. L'ancien raccord reliait les points bas des roues et coupait le premier galet. Les tangentes extérieures et la pondération progressive entre les supports remplacent ce raccord. En coupe longitudinale du maillage gauche EPLY au repos, la pénétration maximale calculée dans le cercle nominal du galet de rayon 175 mm situé en (2,908 m, 0,025 m) passe de 80,9 à 4,7 mm. Le résidu vient des segments droits qui approchent le cercle. Le saut maximal du poids de suspension entre deux sections du raccord passe de 0,907 à 0,239. Le défilement conserve une répétition UV par pas et 96 pas par côté.
- Tube du canon. Dépliage cylindrique, extrémités séparées, cartes de couleur, de relief et de brillance 512 x 512 et variantes endommagées. La finition acier teinté et le noircissement de la bouche sont des approximations procédurales.
- Culasse et accessoires. Correction de l'axe vertical des UV des OBJ extraits. Les matériaux dédiés sont conservés. La cohérence des couleurs aux coutures a servi de critère, sans garantie de reproduction exacte de l'éclairage de Sprocket.

## Mesures du nouveau convertisseur

Durées d'une conversion locale par véhicule avec cache existant. Les triangles des deux chenilles sont inclus dans le total. Les tailles en octets concernent les sorties de test avant renommage du mod.

| Modèle | Durée (s) | Sommets | Triangles | Chenilles | DDS du véhicule | Mod |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| SAB-5A | 19,58 | 163700 | 147830 | 3072 | 67890232 | 104492211 |
| AAT-1m | 23,13 | 190996 | 172496 | 1440 | 89358560 | 128832712 |
| A3 Imp | 26,80 | 438748 | 335708 | 4896 | 90623848 | 154180855 |
| TP-1A | 19,93 | 145976 | 130946 | 2720 | 75714920 | 112159710 |
| ME. 2 | 15,23 | 85890 | 70034 | 1856 | 56323232 | 91673132 |
| AV-3 WW1 | 27,34 | 182048 | 162566 | 2496 | 101253344 | 140799293 |

Six conversions et six audits de fichiers réussis. Les tests de non-régression couvrent les réglages d'équipage, la tangence du tracé, les poids de suspension, l'orientation UV et, pour le SAB-5A, le masque alpha et les variantes du canon. Les mesures détaillées figurent dans app/tests/mesures-apres.txt. La peinture de l'AAT-1m, une référence et cinq marquages de l'A3 Imp restent introuvables. Aucune ressource manquante signalée pour le SAB-5A.

## Observation dans GEM avec sab_graphics_b

Le journal confirme l'activation du mod. Les 437 fichiers installés sont identiques aux fichiers de l'archive de test. Sur le SAB-5A affiché de profil sur la route dans l'éditeur, le raccord avant est continu au repos. En vue rapprochée, on voit le terrain dans les espaces entre maillons, la bouche sombre avec une bordure métallique, le grain du bois, les caisses et les sangles des couvertures. Aucun soldat ne dépasse sur les vues observées. La culasse interne n'est pas visible depuis ces angles. La rotation avait été confirmée par le joueur sur la version précédente. En conduite directe, les cinq postes apparaissent dans le HUD avec 100 % d'efficacité. Aucun soldat ne dépasse, à l'arrêt puis à 11 km/h hors route et après changement de direction. Les deux bandes sont en place. Ces vues ne permettent pas de mesurer la vitesse du motif ou de confirmer le comportement du premier galet en gros plan sur une forte pente.


---

# Annexe historique | Version précédente

Les mesures, les observations en jeu et les consignes ci-dessous concernent uniquement graphics.1.

# S2G 0.65.4-graphics.1 — Textures et chenilles

22 décembre 2026 · Branche locale issue du portable 0.65.3 · Windows x64

## Installation et retour en arrière

Conserver le dossier S2G-Graphics complet et lancer SprocketToGoH.exe. Pour le déplacer, copier ce dossier entier à côté de S2G-0.65.3 et conserver les sous-dossiers app et runtime. Le lanceur, Node 24.17 et .NET 8 sont ceux du portable. Le code modifié est chargé depuis app/src/s2g. Le numéro 0.59.10 dans le package.json de départ était plus ancien que celui de version.json.

Le mod sab_graphics sert uniquement à examiner le premier export du SAB-5A dans GEM. Une prochaine conversion utilise le nouveau pipeline automatiquement. Pour tester une nouvelle conversion, choisir un nom de mod distinct et désactiver les autres mods contenant le même identifiant de char. Éviter la fusion de fichiers générés par deux versions dans une même entité.

Le répertoire fourni dans Documents/ChatGPT/Sprocket/S2G-0.65.3 reste intact. La copie de sécurité S2G_analysis/Original, voisine de S2G-Graphics, a été comparée au point de départ par SHA-256 avant les changements, sans écart. Pour restaurer, fermer la nouvelle application et relancer l'ancienne. Pour revenir au véhicule précédent, désactiver sab_graphics et réactiver sab. Aucun changement dans les fichiers originaux de Sprocket et de Gates of Hell.

## Diagnostic

Le convertisseur lit les blueprints 2.x, crée une représentation intermédiaire, associe les armements, vérifie catalog.bin et résout les ressources Unity par GUID. AssetStudio extrait notamment les OBJ et les PNG. S2G construit les plaques en coordonnées GEM, sépare les composants articulés, écrit les EPLY, les matériaux et le squelette, puis prépare l'entité jouable et ses états endommagés. Le point d'entrée de cette chaîne est conversion-pipeline.js.

Au départ, la conversion ordinaire utilisait une projection plane répétitive pour le blindage et un seul matériau de peinture pour de nombreuses pièces. Les roues et certains décors disposaient déjà de textures propres. L'atlas optionnel recopiait le même motif par grandes zones. Les profils et nœuds de rivets disparaissaient lors de la lecture des maillages. Les marquages par géométrie étaient désactivés pour des raisons de stabilité. Une normale de secours de 4 × 4 pixels et une texture spéculaire de 4 × 4 étaient utilisées en l'absence de cartes dédiées. Le SAB-5A en fournit un exemple. Les fichiers de normales Unity extraits ne présentaient pas la même organisation de canaux que les cartes du jeu.

La chenille précédente transformait le maillage OBJ LOD0 complet une fois par pas et par côté. Pour le SAB-5A, 598 sommets et 466 triangles par maillon, multipliés par 96 puis par deux. Les faces de liaison et le détail interne étaient répétés, y compris entre maillons. Le gain mesuré ci-dessous porte sur la géométrie entière remplacée. Il ne représente pas un décompte de faces occultées par la caméra.

## Références lues dans le jeu

Archives resource/entity/-vehicle.pak et resource/texture/common/_vehicle.pak, répertoire USA tank_medium. Les .mdl, .mtl et .ply montrent un atlas partagé par des pièces du véhicule avec des UV principalement dans [0,1], un matériau de chenille séparé et des UV répétés sur V. Les EPLY de chenille ont un pas de sommet de 56 octets avec pondérations et indices d'os. Les EPLY de caisse étudiés utilisent 48 octets. Les .mtl observés utilisent material bump, diffuse, bump, specular et blend test. Les en-têtes DDS attestent des mipmaps et des formats indiqués. Pas de réglage de LOD additionnel observé dans les trois .mdl examinés. L'existence d'un système global de LOD n'est pas établie.

| Modèle | Diffuse / relief / spéculaire, côté en px | Texture chenille | Sommets / triangles par côté |
|---|---|---|---|
| M3 Lee | 2 560 / 3 072 / 2 048 | 768 × 384 | 1 512 / 1 540 |
| M4A1 75 Mid | 2 048 / 2 048 / 2 048 | 1 024 × 512 | 1 248 / 1 216 |
| M4A3 76W | 2 048 / 2 048 / 2 048 | 512 × 256 | 1 326 / 1 368 |

Les atlas de ces chars utilisent DXT1 pour la couleur et le spéculaire, DXT5 pour le relief. Les chenilles observées utilisent DXT5 pour la couleur et le relief, et DXT1 ou DXT5 pour le spéculaire. Les échantillons de normales présentent un rouge nul, un vert centré, un bleu généralement élevé et un alpha variable. Le codage choisi range X en alpha, Y en vert et Z reconstruit en bleu. Il s'agit d'une interprétation des données observées. Les shaders compilés ne permettent pas d'affirmer ici le traitement exact de chaque canal par le moteur.

## Modifications

- **Plaques.** Conservation des nœuds et profils de rivets. Dépliage des faces avant la séparation des tourelles et des mantelets. Chaque plaque dispose d'un rectangle à marge de 4 pixels dans un atlas 2 048 × 2 048, partagé par ses deux faces. Échantillonnage de la peinture dans l'espace du véhicule, calcul des tangentes après transformation. Le camouflage, la teinte, l'usure et la saleté dépendent des données sources et d'une approximation du rendu Sprocket.
- **Rivets et marquages.** Reconstruction barycentrique sur les triangles et quadrilatères, interpolation selon l'espacement des profils, empreintes dans les cartes de couleur, de normales et de réflexion. Les lignes sont une reconstruction, la forme et l'espacement ne sont pas certifiés identiques à Sprocket. Projection des PNG accessibles sur les plaques intersectées sans ajouter de plan flottant. Les décorations et les fixations présentes dans des modèles extraits gardent leur géométrie. Aucun cordon de soudure ou boulon absent des données n'est inventé. Pas de reconstruction procédurale indépendante des soudures.
- **Matériaux.** Les pièces extractibles sont groupées par matériau et par articulation. Les supports de suspension sont alignés ensemble puis séparés par matériau. Les armes et pièces sans texture exploitable ont un revêtement répétable distinct de l'atlas de blindage. Les états endommagés de la peinture et les modèles manuels de personnalisation sont conservés. Les matériaux génériques et les OBJ à plusieurs matériaux non séparables gardent des limites de fidélité. Le masque DPM est interprété via son canal vert.
- **Chenilles.** Bande fermée avec deux sections par pas, faces intérieure, extérieure et latérales. Les quatre vues du maillon source alimentent une texture répétable de 1 024 × 256. La projection de profondeur et les normales remplacent les détails internes. Les creux entre maillons sont simulés. Le trajet, la largeur, le nombre de pas, les pivots de roues, la cote d'appui, les noms des os et l'influence des suspensions sont conservés. Pas de nouveau pilote d'animation.
- **Compatibilité.** Pour l'A3 Imp, correction d'une normale nulle après inversion d'une face dans les calculs visuels et de volume. Lorsque le recalcul est impossible, la normale initiale est inversée. Les matériaux des accessoires de la tourelle principale sont rattachés aux groupes attendus dans le montage avec tourelles auxiliaires. Les valeurs de blindage et d'armement ne sont pas recalculées par ces corrections.

## Mesures

Les colonnes indiquent l'ancienne version puis la nouvelle. Sommets et triangles additionnés pour les références .ply du .mdl intact, y compris les occurrences multiples d'une roue. Les variantes détruites et les modèles d'édition sont exclus des comptes de triangles. La taille totale inclut tous les fichiers du mod local. Les textures comprennent le sous-dossier runtime, variantes de dégâts incluses. Mo décimaux. Temps écoulés d'une conversion CLI par véhicule et par version avec cache local évolutif. Ces relevés ne sont ni un benchmark à cache identique ni une mesure de FPS.

| Véhicule | Pas par côté | Sommets | Triangles | Triangles des deux chenilles | Textures Mo | Mod Mo | Secondes |
|---|---:|---:|---:|---:|---:|---:|---:|
| SAB-5A | 96 | 275 428 → 163 700 | 234 230 → 147 830 | 89 472 → 3 072 | 107,5 → 66,5 | 154,6 → 103,1 | 34,6 → 24,4 |
| AAT-1m | 45 | 243 360 → 190 996 | 212 996 → 172 496 | 41 940 → 1 440 | 37,9 → 88,0 | 91,1 → 127,4 | 23,0 → 23,7 |
| Panzerwagen A3 Imp | 154 | échec → 438 780 | échec → 335 740 | échec → 4 928 | échec → 89,2 | échec → 152,8 | échec → 26,4 |
| TP-1A | 85 | 212 260 → 145 976 | 183 306 → 130 946 | 55 080 → 2 720 | 40,7 → 75,7 | 86,6 → 112,2 | 15,7 → 19,0 |
| ME. 2 (1915) | 58 | 153 386 → 85 890 | 122 234 → 70 034 | 54 056 → 1 856 | 36,3 → 54,9 | 78,6 → 90,3 | 12,3 → 14,1 |
| AV-3 WW1 | 78 | 272 824 → 182 048 | 232 766 → 162 566 | 72 696 → 2 496 | 41,4 → 99,9 | 98,4 → 139,4 | 23,5 → 25,3 |

Pour le SAB-5A, les chenilles passent de 114 816 à 3 088 sommets et perdent 96,6 % de leurs triangles. Le véhicule entier perd 36,9 % de ses triangles. Le gain sur les chenilles est de 95,1 à 96,6 % selon les cinq véhicules comparables. Sur quatre autres mods, les matériaux supplémentaires et les cartes de relief augmentent le volume sur disque. Le coût des appels de rendu supplémentaires reste à mesurer.

## Contrôles et limites

- Six exports complets sur six validés par les contrôles visuels de fichiers et les contrôles d'entité jouable intégrés. Catalogue binaire Sprocket v2 de 474 GUID lu. L'ancienne version s'arrêtait sur le calcul UV de l'A3 Imp.
- Les 79 fichiers par véhicule portant les extensions .def, .ext, .vol, .ebm, .anm, .ani, .inc ou .set présents dans les cinq exports initiaux sont identiques octet pour octet après conversion. Les descriptions d'animation sont identiques, les largeurs et hauteurs de référence sont conservées à la précision numérique près.
- L'archive portable initiale annonçait tests/run.js mais ne le contenait pas. Les validations de production ont été réutilisées. Une suite de régression a été ajoutée dans app/tests/run.js pour les DDS et mipmaps, normales, coordonnées barycentriques, UV, fermeture des bandes et références des exports. Depuis le répertoire du portable, la commande facultative runtime\node\node.exe app\tests\run.js accepte également les dossiers des mods en arguments. Les six sorties finales ont passé cet audit.
- Le serveur répond en mémoire avec HTTP 200 pour / et /api/paths. Le test de connexion réseau locale a rencontré EACCES dans l'environnement de travail. Le lancement par double-clic de cette copie reste à confirmer. L'exécutable est identique à l'original par SHA-256.
- Le SAB-5A utilise 698 plaques et 584 points de contrôle, avec 2 059 empreintes calculées. Le TP-1A a quatre projections PNG appliquées. L'A3 Imp comporte trois tourelles. L'AV-3 comporte 84 instances d'accessoires. L'AAT-1m et l'AV-3 n'ont pas de lignes de rivets actives. Cela ne démontre pas à lui seul un assemblage soudé. Les autres véhicules restent à contrôler visuellement dans GEM.
- L'AAT-1m demande black_tan_camo.png, absent du dossier local. L'A3 Imp possède une référence de peinture non résolue et cinq fichiers de marquage introuvables ou non pris en charge, dont trois JPEG. Les projections ajoutées lisent le PNG. Les avertissements de chevauchement des enveloppes de garde-boue et de chenille préexistaient, notamment 0,4725 m sur le SAB-5A. Ils ne suffisent pas à établir une collision visuelle.
- **Observation réelle dans GEM.** Le journal confirme le chargement de sab_graphics. La vue de trois quarts à l'arrêt montre la caisse verte, les lignes de rivets sur la face avant et la tourelle, les équipements colorés et le motif des deux chenilles. L'export observé précède les derniers ajustements de matériaux des accessoires et supports. Les cartes de blindage et des chenilles, leurs maillages et ceux des mantelets du SAB-5A sont identiques octet pour octet entre cet export et la livraison. L'ensemble final des accessoires n'a pas été vérifié en jeu. Aucun essai prolongé de stabilité, de destruction ou de combat n'a été validé.
- Le journal confirme le passage de s2g_sab_5a_native_playable en conduite directe. La vitesse observée dans GEM passe de 0 à 2 puis 11 km/h. Les deux bandes sont visibles et en place pendant la progression. La vitesse du motif par rapport au terrain, les virages et la déformation sur un obstacle restent à vérifier précisément. Deux avertissements Unknown bitmap concernent icon_tank(fra)_00 et icon_tank(fra)_02 dans l'interface d'escouade. Leur origine n'est pas établie. Aucun fichier d'interface du jeu n'a été changé.

