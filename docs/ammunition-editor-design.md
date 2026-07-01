# Éditeur de munitions prévu pour le logiciel

L'éditeur ne modifiera jamais le blueprint Sprocket. Il écrira un fichier
`s2g-ammunition-profile.json` à côté du rapport de conversion.

Pour chaque canon, l'interface proposera :

- les obus GoH réellement compatibles avec le canon apparié ;
- le type AP, APHE, APCBC, APCR, HE, HEAT, fumigène ou autre disponible ;
- une quantité par type, limitée par la capacité calculée des racks Sprocket ;
- le choix de l'obus chargé au spawn ;
- un résumé vitesse, pénétration, explosif et provenance vanilla/personnalisée.

Le mode personnalisé exposera calibre, masse, vitesse initiale, type de
projectile, charge explosive, pénétration par distance, traçante et effet. Le
logiciel refusera les valeurs invalides et affichera un avertissement pour les
valeurs très éloignées des performances calculées depuis Sprocket.

Le fichier restera éditable et reproductible. La régénération d'un mod relira
ce profil au lieu d'écraser silencieusement les choix de l'utilisateur.
