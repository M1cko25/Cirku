---
tags: [design, ui, plan]
updated: 2026-12-23
author: Claude
status: waiting for Mico's approval
---
# Moving Objects v1 (people, cars, balls and your own 3D files)

Plan and written UI description for v1.0.4, per [[Decisions]] ADR-015. Mico asked for it on 2026-12-23: replace "Add person" with moving objects that have presets (person, car, ball), and let users add their own 3D file. Replaces section B of [[World and Custom Parts v1]].

**Why:** only a walking person can move during a run. The Parking sensor template even uses a person named "Car". An imported 3D car can be detected, but it stands still until you press Stop.

**Name:** the section is called **Moving objects** and the button **+ Add object**. It says what the things do, and does not clash with "Obstacle" (an imported model that stands still).

## A. World panel: "Moving objects" replaces "People"

```
MOVING OBJECTS                 [+ Add object v]
                                 Person
  (car)    Car 1      ⏸ 👁 🗑     Car
  (person) Person 1   ⏸ 👁 🗑     Ball
  (ball)   Ball 1     ⏸ 👁 🗑     ---------------
                                 Your own 3D file…
```

- **+ Add object** opens the menu above. A preset appears in the room at once, selected, with a short path in front of the circuit.
- The list works as today (pause, hide, delete), with an icon for each kind.
- Empty text: "Nothing moves here yet. Add a person, car or ball to test motion and distance sensors."

## B. Settings of the selected object

```
[ Car 1                    ]
Looks like   [ Car        v]
Movement     [ Follow path ] [ Move by hand ]
[ Draw path              ]   2 pts
Speed        [Parking] [Slow] [Fast]  [ 0.5 ] m/s
Path mode    [ Loop ] [ Back-and-forth ]
On the way back  [ Reverse ] [ Turn around ]
Size         ----o------   4.2 m long
Gives off heat (PIR sees it)          [on]
```

- **Looks like:** Person, Car, Ball or an own 3D file. Changing it keeps the name and path, so an old "Car" person becomes a real car in one click. Size, speed and heat change to the new kind's defaults.
- **Speed:** three presets for each kind, plus a box for an exact speed (0 to 20 m/s).
- **On the way back:** only for cars and own 3D files in Back-and-forth. A car reverses out of the parking spot instead of spinning around.
- **Size:** one slider; the proportions stay the same.

| | Person | Car | Ball | Own 3D file |
|---|---|---|---|---|
| Default size | 1.70 m tall | 4.2 m long, 1.8 m wide, 1.5 m tall | 22 cm across | size of the file |
| Size range | 0.5 to 2.2 m | 0.2 to 6 m (0.2 m = toy car) | 4 cm to 1 m | 2 cm to 10 m, longest side |
| Speeds (m/s) | Slow walk 0.7, Walk 1.2, Run 2.6 | Parking 0.5, Slow 2.8, Fast 8.3 | Slow roll 0.5, Roll 1.5, Fast 4 | Slow 0.5, Medium 1.2, Fast 2.6 |
| Gives off heat | on | on (warm engine) | off | off |

The car is a simple low-poly car in the same grey style as the person, with no brand. The ball rolls as it moves.

## C. In the 3D view
- **Follow path:** as today. Draw points on the floor, drag the dots, right-click a dot to delete it. One point only means the object stands still.
- **Move by hand:** drag the object along the floor, also **while the simulation runs**. Sensors follow it live, so you can push a car towards the HC-SR04 and watch the distance fall. It stays where you let go. Pressing Stop puts it back where it started. Dragging while stopped changes the start position.
- Hovering an object you can drag shows a hand cursor. While dragging, a small label shows how far it is from its start position.

## D. Your own 3D file
- **Your own 3D file…** opens the import window the app already has (.glb, .gltf, .obj, .stl) with its size, units and rotation choices. The "Collider role" choice is hidden there, and the button reads **Add as moving object**.
- An already imported model gets a **Make it move** button in the inspector, so nobody has to import a file twice.
- The front of the model is its +Z side; the rotation choice in the import window fixes a car that drives sideways.
- The file is saved inside the project, like imported models today.

## E. What sensors see

| Sensor | Person | Car | Ball | Own 3D file |
|---|---|---|---|---|
| HC-SR04 distance, IR obstacle | yes | yes | yes | yes |
| PIR motion | while moving | while moving | no, unless heat is on | no, unless heat is on |
| Cameras (3D view source) | yes | yes | yes | yes |

- Shapes used for distance: person = upright cylinder (as today), ball = sphere, car and own file = a box around the model that turns with it and reaches the floor. So a sensor does not look under a car or through a chair's legs.
- The HC-SR04 is simulated as one straight line, so a small ball must pass right in front of it. That is how it works today for everything.
- Objects pass through walls and each other, and they do not weaken Wi-Fi. Neither is part of this version.

## F. Parking sensor template
- Gets the real car: it drives up to the sensor, stops close to it and reverses out. The car starts and ends at about the same distances from the sensor as today, so the "occupied below 80 cm" code still works.
- Other templates keep their walking person.

## G. Old projects
- Projects with people open and behave exactly as before; they are just listed under Moving objects.
- A v1.0.4 project opened in v1.0.3 or older shows a walking person in place of a car, ball or own file. Saving it there loses the new settings.

## H. Fixed along the way
Today, resuming a paused person or changing the speed mid-run makes them jump along the path, because the position is worked out from the clock alone. Objects will carry on from where they are.

## I. Outside AIs
New tools `add_moving_object`, `update_moving_object`, `remove_moving_object`. The `*_person` tools keep working. The AI building guide gets a parking example.

## J. Manual (Cirku-web)
- **The room and people** becomes **The room and moving objects** (same address, so links keep working): presets, moving by hand, own 3D file, the sensor table above, limits.
- Smaller updates: **Tour of the screen**, **Use your own 3D room** (Make it move), **Shortcuts**, **Why Cirku**, and the Parking sensor template page (through `sync-from-app.mjs`). New World panel screenshot.
- The pull request is prepared with the app work but merged only once v1.0.4 is published, because merging puts it live.

## Build steps
Same project format version; the new fields are optional and stay under `environment.people`. Own files stay in `scene.models` and the moving object points to one, so old versions can still read the file.

- [ ] MO.1 Format and commands: kind, size, heat, movement, way back, model link; AI tools.
- [ ] MO.2 Simulation: box and sphere shapes, heat, positions that carry on after pause or speed change, live positions by hand sent to the simulation.
- [ ] MO.3 3D: car and ball figures, own files, dragging during a run.
- [ ] MO.4 World panel, import window and **Make it move**.
- [ ] MO.5 Parking sensor template, first-run tour text, AI building guide.
- [ ] MO.6 Tests: old projects unchanged; HC-SR04 reads the car's bumper distance; PIR ignores the ball; resume does not jump; the template marks the spot taken and free again.
- [ ] MO.7 Manual pull request in Cirku-web; version 1.0.4 and release notes.

**Done when:** Mico runs the Parking sensor template, sees a car drive in and reverse out, switches it to Move by hand, drags it, and watches the distance change; then does the same with an own 3D file.

**One limit:** moves by hand are not recorded, so an automatic test should use a path.
