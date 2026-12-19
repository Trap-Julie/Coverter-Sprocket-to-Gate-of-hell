# Mod proxy Gates of Hell

## État vérifié

Le convertisseur génère un mod proxy GoH sans copier les assets vanilla. Pour
`AV-3 F 1939`, il utilise le modèle du M4A2 soviétique et l'arme `75mm_m3`,
sélectionnée avec un score de correspondance de 99,4 %.

Le mod généré se trouve dans :

`out\mods\sprocket_to_goh`

Il a également été installé explicitement dans :

`E:\SteamLibrary\steamapps\common\Call to Arms - Gates of Hell\mods\sprocket_to_goh`

La validation statique confirme la structure du mod, le SDL généré, les
includes, la définition d'entité et les références VFS du modèle vanilla.
Les assets provenant de `resource/entity/-vehicle.pak` doivent être référencés
avec le préfixe VFS `/entity/-vehicle/`.

## Contenu généré

- `mod.info` ;
- `s2g-proxy-manifest.json`, avec provenance et limitations ;
- localisation de `s2g_av_3_f_1939` ;
- définition `.def` dérivée du proxy ;
- extension `.ext` incluant le blindage vanilla.

La masse est remplacée par `20 462 kg`. La puissance est ajustée à environ
`263,5 hp` afin de conserver le rapport puissance/masse du proxy. Le modèle,
les volumes de blindage, les sièges et les armes secondaires restent ceux du
M4A2 tant que le pipeline géométrique n'est pas implémenté.

## Commandes

```powershell
node src/s2g/cli.js generate-proxy `
  "E:\Documents\My Games\Sprocket\Factions\Avilone\Blueprints\Vehicles\Autosave.blueprint" `
  --goh "E:\SteamLibrary\steamapps\common\Call to Arms - Gates of Hell" `
  --output "out\mods\sprocket_to_goh"

node src/s2g/cli.js validate-proxy `
  "out\mods\sprocket_to_goh" `
  --goh "E:\SteamLibrary\steamapps\common\Call to Arms - Gates of Hell"

node src/s2g/cli.js install-proxy `
  "out\mods\sprocket_to_goh" `
  --goh "E:\SteamLibrary\steamapps\common\Call to Arms - Gates of Hell" `
  --dry-run
```

Retirer `--dry-run` effectue la copie. La commande protège tout dossier de mod
homonyme qui ne contient pas le manifeste géré par le convertisseur.

## Validation dans GEM Editor

1. Fermer toute instance normale de Gates of Hell.
2. Dans Steam, ouvrir Gates of Hell et choisir l'option de lancement `Editor`.
   La configuration Steam installée associe cette option à
   `binaries\x64\call_to_arms_ed.exe` sans argument supplémentaire.
3. Activer uniquement `sprocket_to_goh`. Les mods Workshop actifs du profil
   actuel ne doivent pas être chargés pour ce test : l'un d'eux référence le
   fichier absent `resource/set/interaction_entity/gaw/sw_tanks.inc`.
4. Charger une carte et rechercher l'entité `s2g_av_3_f_1939` dans le navigateur
   d'entités.
5. Vérifier le spawn, le déplacement, la rotation de tourelle, le tir, le
   rechargement et l'entrée/sortie de l'équipage.
6. Consulter `E:\Documents\My Games\gates of hell\log\game.log` en cas d'erreur.

Le test runtime a été validé le 28 juin 2026 : le proxy spawn sans crash et les
soldats peuvent occuper les places du M4A2. L'éditeur ne doit pas être lancé en
parallèle d'une instance normale du jeu, car Steam réutilise alors cette
instance et masque l'option Editor.
