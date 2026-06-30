# Audit de bibliothèque

La commande suivante analyse uniquement les blueprints placés sous un dossier
`Blueprints/Vehicles` et ne modifie aucun fichier Sprocket :

```powershell
node src/s2g/cli.js audit-library `
  "E:\Documents\My Games\Sprocket\Factions" `
  --goh "E:\SteamLibrary\steamapps\common\Call to Arms - Gates of Hell" `
  --output "out\library-audit"
```

Elle écrit `audit.json`, destiné à la future interface graphique, et
`audit.md`, destiné au contrôle humain. Chaque véhicule reçoit un état :

- `ready` : les données nécessaires au pipeline mono-canon sont présentes ;
- `partial` : une valeur de repli documentée est nécessaire ;
- `blocked` : une fonction non prise en charge ou une donnée indispensable
  manque.

L'audit vérifie les structures blindées, le canon, l'équipage, les deux trains
de roulement, les racks, le carburant, le pointage et la qualité du meilleur
match de canon GoH. Le profil proxy est affiché à titre informatif mais n'est
plus une condition : la génération native utilise directement l'index GoH.

Résultat local du 30 juin 2026 : 564 véhicules, 236 prêts, 3 partiels et 325
bloqués. Les causes sont agrégées dans `statistics.issueCounts` pour guider
l'ordre d'implémentation du convertisseur.

Le layout `shared_primary_turret` est accepté : plusieurs canons montés sur le
même anneau partagent la rotation et l'élévation, mais conservent leurs propres
viseurs, références et munitions. Le layout `independent_mounts` reste bloqué.
