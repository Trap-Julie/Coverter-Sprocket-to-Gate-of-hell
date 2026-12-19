# Sprocket to Gates of Hell Converter

An experimental converter that turns a vehicle created in **Sprocket** into a
playable mod for **Call to Arms: Gates of Hell – Ostfront**.

The goal of this project is simple: to let players enjoy their own Sprocket
creations on a real battlefield, using the gameplay, weapons, damage system, and
crews of Gates of Hell.

> **Current status: functional, but still under development.**
>
> The converter can produce playable vehicles, but the result will not always
> be a perfect reproduction of the original vehicle.

## Main Features

Depending on the blueprint configuration, the converter can generate:

- the hull, turrets, mantlets, and armored structures;
- guns, certain machine guns, and their ammunition;
- wheels, tracks, suspensions, sprockets, idlers, and return rollers;
- the main external parts placed on the vehicle;
- armor, mass, mobility, fuel, and crew data;
- the animations required for turrets, guns, and the running gear;
- destructible components and destruction effects;
- an installable mod that can be used in the Gates of Hell editor.

The currently supported format is **Sprocket 2.x** blueprints.

## Important Limitations

The converter is not perfect yet, and some vehicles may require several attempts
before producing a good result.

- Some parts may be slightly misplaced, incorrectly oriented, or offset after
  conversion.
- You may need to deliberately modify the vehicle in **Sprocket** to work around
  a placement issue in Gates of Hell.
- Complex track and suspension configurations are the most likely to cause
  problems.
- The **Grouped** or **Interval** layout modes may not work correctly with
  certain suspension types.
- Some combinations of wheels, return rollers, sprockets, idlers, or suspension
  mounts may still produce an incorrect result.
- Complex weapon layouts, especially vehicles with multiple independent turrets
  or guns, may only be partially supported.
- **Hand-made custom textures are not supported yet.** This includes textures
  created manually in software such as Microsoft Paint and then imported into
  Sprocket.
- The converter does not currently transfer Sprocket's **Condition** or
  **Dirt** settings, and it does not use Sprocket's default texture. Before
  conversion, assign a non-default custom texture or camouflage to the vehicle
  inside Sprocket; otherwise its surfaces may be missing or displayed
  incorrectly in Gates of Hell.
- Visual or functional bugs may still occur, even when a vehicle has been
  successfully converted and validated.

The current priority is to produce a functional and enjoyable vehicle, not yet
an exact millimeter-perfect copy.

## Preparing a Vehicle in Sprocket

To reduce conversion issues:

1. Always keep a copy of the original blueprint before modifying it.
2. Use a simple and conventional running-gear configuration whenever possible.
3. Avoid any **chassis synchronization** options affecting the tracks, wheels,
   suspensions, or other running-gear components.
4. If possible, avoid highly complex combinations of groups, intervals, and
   different mount types on the same vehicle.
5. Carefully check the spacing and placement of the wheels, suspensions, return
   rollers, sprocket, and idler.
6. Perform an initial conversion, inspect the vehicle in the Gates of Hell
   editor, and then adjust its placement directly in Sprocket before converting
   it again if necessary.

Sometimes a component may need to look slightly offset in Sprocket for it to
appear correctly after conversion. These workarounds are temporary and may no
longer be necessary as the converter improves.

## Playing with Converted Vehicles

Generated vehicles are currently playable through the **Gates of Hell in-game
editor**.

The converter does not automatically add them to:

- Conquest mode;
- campaigns;
- doctrines or unit trees;
- standard multiplayer matches.

To use converted vehicles in these modes, you currently need to create and code
the required Gates of Hell mod files and scripts yourself. A separate tool may
be developed later to simplify or automate this process.

## Using the Portable Version

The portable Windows release includes the launcher and all required
dependencies.

1. Launch `SprocketToGoH.exe`.
2. Select the Sprocket blueprint you want to convert.
3. Check the Sprocket and Gates of Hell installation paths.
4. Configure the suggested guns, machine guns, and ammunition.
5. Start the conversion.
6. Install the generated mod.
7. Enable the mod in Gates of Hell and test the vehicle in the editor.

It is strongly recommended to test each vehicle individually before using it in
a larger mod project.

## Using the Source Version

Requirement: **Node.js 16 or later**.

```powershell
# Run the tests
npm test

# Open the local interface
npm run gui

# Automatically detect the game installations
node src/s2g/cli.js detect-paths --output "out\detected-paths.json"

# Convert a blueprint
node src/s2g/cli.js convert `
  "C:\Path\To\Vehicle.blueprint" `
  --sprocket "C:\Path\To\Sprocket" `
  --goh "C:\Path\To\Call to Arms - Gates of Hell" `
  --output "out\mods\sprocket_to_goh" `
  --progress-json

# Validate the result
node src/s2g/cli.js validate-conversion "out\mods\sprocket_to_goh"

# Install the generated mod
node src/s2g/cli.js install-mod `
  "out\mods\sprocket_to_goh" `
  --goh "C:\Path\To\Call to Arms - Gates of Hell"
```

Installing the mod into Gates of Hell remains an explicit action. Sprocket
blueprints and the original files from both games remain read-only. The
converter works in a separate output directory and manages its own backups when
replacing an already installed mod.

## Reporting an Issue

To make a bug easier to investigate, please provide:

- the original `.blueprint` file of the affected Sprocket vehicle. This is one
  of the most useful files for reproducing the problem and identifying which
  component or setting is causing it;
- a screenshot of the original vehicle in Sprocket;
- a screenshot of the converted result in the Gates of Hell editor;
- the suspension type and layout mode used (`Uniform`, `Grouped`, or
  `Interval`);
- the logs and conversion report generated by the tool.

Feedback is especially helpful for placement issues involving tracks, wheels,
suspensions, return rollers, weapons, and parts attached to turrets or
mantlets.

## Disclaimer

This project is an independent experimental tool. It may contain bugs and
require manual adjustments, but it is functional enough to test and play with
many Sprocket creations in the Gates of Hell editor.
