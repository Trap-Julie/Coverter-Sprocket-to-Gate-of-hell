# Surcharges de matériaux prévues

Le futur fichier `s2g-material-overrides.json` permettra de modifier une zone
sans repeindre tout le véhicule. Les cibles seront basées sur des rôles stables :

- caisse, tourelle et mantelet ;
- chaque canon ;
- roues, barbotins, tendeurs et chenilles ;
- accessoires ou pièces Sprocket identifiés par GUID/VUID ;
- emblèmes individuels.

Chaque surcharge pourra définir texture, teinte, saturation, condition, grime,
roughness et metallic. Le fichier conservera les valeurs originales et les
valeurs remplacées afin qu'une conversion puisse être régénérée sans modifier
le blueprint source.
