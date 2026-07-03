# Distribution Windows portable

## Utilisation

1. Décompresser entièrement `SprocketToGoH-0.57.0-win-x64.zip` dans un dossier
   où l'utilisateur peut écrire, par exemple `Documents\SprocketToGoH`.
2. Lancer `SprocketToGoH.exe`.
3. Utiliser l'interface ouverte sur `127.0.0.1`. Le serveur n'écoute jamais sur
   le réseau.
4. Fermer avec **Quitter** depuis l'icône de la zone de notification Windows.

Node.js 24 et .NET 8 sont inclus. Aucune installation séparée de Node.js, npm,
.NET ou AssetStudio n'est nécessaire. Sprocket et Gates of Hell doivent en
revanche être installés localement et appartenir à l'utilisateur.

Le lanceur sélectionne un port local libre, transmet le runtime .NET embarqué à
AssetStudio et écrit son journal dans `logs\launcher.log`. Une seule instance
peut être active par session Windows. La fermeture demande d'abord l'annulation
des conversions actives, attend leur arrêt, puis force la terminaison après le
délai de sécurité.

## Vérification de l'archive

Le fichier `.sha256` livré à côté de l'archive permet de contrôler son intégrité :

```powershell
Get-FileHash .\SprocketToGoH-0.57.0-win-x64.zip -Algorithm SHA256
```

La valeur obtenue doit être identique à celle du fichier
`SprocketToGoH-0.57.0-win-x64.sha256`.

## Reconstruction reproductible

Les archives officielles suivantes doivent être placées à la racine du projet :

- `node-v24.17.0-win-x64.zip` ;
- `dotnet-runtime-8.0.28-win-x64.zip`.

AssetStudio doit être présent dans `tools\assetstudio\bin`. La construction se
lance ensuite avec :

```powershell
powershell -ExecutionPolicy Bypass -File tools\build-portable.ps1
```

Le script ne supprime que ses propres dossiers sous `dist`, compile le lanceur
avec le compilateur .NET Framework de Windows, crée l'archive versionnée et son
SHA-256. Les licences de Node.js, .NET et AssetStudio sont intégrées au paquet.

## Mise à jour

Une nouvelle version est distribuée dans un nouveau dossier. Il ne faut pas
écraser une application en cours d'exécution. Les mods déjà installés dans Gates
of Hell ne sont pas supprimés par une mise à jour du convertisseur. Avant de
supprimer une ancienne copie portable, conserver si nécessaire ses profils et
ses résultats situés sous `app\out`.

La signature Authenticode et le test sur une machine Windows propre restent des
étapes de publication distinctes du build reproductible.
