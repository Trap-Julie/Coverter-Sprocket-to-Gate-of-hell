# Index GoH et matching des canons

## Source et sûreté

Le jalon 2 lit uniquement :

`E:\SteamLibrary\steamapps\common\Call to Arms - Gates of Hell\resource\gamelogic.pak`

Le PAK est ouvert comme une archive ZIP. Les entrées SDL sont décompressées en
mémoire à la demande ; aucun fichier vanilla n'est extrait ni copié dans le
projet. L'index dérivé est écrit sous `out/cache/`, dossier ignoré par Git.

Le lecteur actuel gère ZIP classique, les méthodes `stored` et `deflate`, et
refuse les entrées chiffrées ou trop grandes. ZIP64 n'est pas encore supporté ;
cette limite n'affecte pas `gamelogic.pak`, mais devra être levée avant de lire
les très grosses archives de véhicules.

## Contenu indexé

Sur l'installation vérifiée le 28 juin 2026 :

- 240 définitions de canons ;
- 285 définitions d'obus ;
- zéro échec de parsing.

Pour chaque canon, l'index conserve :

- calibre et longueur en calibres lorsqu'elle peut être déterminée ;
- rôle estimé ;
- famille de munitions ;
- temps de rechargement ;
- vitesses initiales ;
- courbes de pénétration natives `a` à `e` ;
- précision et profil de portée ;
- identifiants exacts des obus associés.

Les points `a` à `e` sont volontairement conservés tels quels. Leur distance ne
doit pas être inventée avant résolution complète des macros de courbe GoH.

## Cache

Le cache contient le chemin, la taille, la date de modification et le SHA-256
de `gamelogic.pak`. Il est réutilisé si la version de schéma, le chemin, la
taille et la date correspondent. Une modification du jeu ou du schéma force sa
reconstruction.

## Matching

Le score compare :

- calibre : poids principal de 55 % ;
- longueur en calibres : 30 % ;
- disponibilité des munitions requises : 15 % ;
- compatibilité de rôle : pénalité additionnelle jusqu'à 10 %.

Les règles de munitions ajoutent :

- HE requis à partir de 20 mm ;
- fumigène optionnel à partir de 45 mm ;
- APCR optionnel pour un tube d'au moins L/35 ;
- HEAT optionnel pour un tube court inférieur à L/28.

Les types optionnels améliorent l'explication mais ne pénalisent pas le score.
Les alias GoH `sm`/`wp` sont reconnus comme fumigènes et `hvap`/`apds` comme
alternatives à l'APCR.

## Résultat de contrôle AV-3 F 1939

Le canon source est un 75 mm L/39,2 en tourelle. Les cinq premières références
sont :

| Rang | Référence GoH | Score | Longueur | Rôle |
|---:|---|---:|---:|---|
| 1 | `75mm_m3` | 99,4 % | L/40 | tank gun |
| 2 | `75mm_m1897a4` | 97,6 % | L/36 | tank gun |
| 3 | `75mm_kwk40` | 97,1 % | L/43 | tank gun |
| 4 | `76mm_m1902_30_40` | 96,0 % | L/40 | generic gun |
| 5 | `75mm_pak9738` | 95,1 % | L/36 | anti-tank |

Le choix provisoire est `75mm_m3`. Il fournit AP et HE requis, un fumigène
optionnel, un rechargement de 7 secondes et la longueur la plus proche. Ce choix
reste une référence d'équilibrage : le jalon gameplay pourra interpoler ou
sélectionner une autre famille selon l'époque et la doctrine choisies.

## Limites connues

- Les macros héritées par `{from ...}` ne sont pas encore toutes développées.
- La vitesse Sprocket n'est pas encore calculée depuis pression, projectile et
  longueur de propellant.
- L'époque, la nation et la rareté ne participent pas encore au score.
- Le score compare un canon, pas encore le volume interne ni l'efficacité du
  chargeur.
- Les données dérivées de l'installation restent locales et ne doivent pas être
  distribuées comme copie de la base vanilla.
