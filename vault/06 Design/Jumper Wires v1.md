---
tags: [design, ui, scene]
updated: 2026-12-19
author: Claude (Opus 5.5)
status: approved by Mico 2026-12-19 (built, ADR-072)
---
# Jumper Wires v1

Mico asked (2026-12-19) for wires that look like real Dupont jumper wires (reference photo: black
plastic housings at both ends, a metal male pin or a female socket, thin coloured wire). Today a
wire is a plain 1.9 mm tube with no ends.

## Look
- **Cable:** thinner, about 1.3 mm across (real 26 AWG jumpers), matte with a soft sheen, in the
  wire's colour. Slight sag like now, but a bit stiffer near the ends so it leaves the housing
  straight before it bends.
- **Housing at each end:** a black plastic block, 2.5 × 2.5 × 14 mm, with a slightly lighter edge so
  it reads against dark boards. The cable enters it at the back.
- **Male end:** a 0.64 mm square silver pin, about 6 mm long, sticking out of the housing.
  Used where the end goes into a breadboard hole or a female header (e.g. the Uno's headers).
- **Female end:** the housing is open at the front with a small square hole; it slides over a
  male pin (module pin headers, Uno ICSP pins, the 2-pin header on the right of the Uno).
- **Choice of end:** automatic from what the end is plugged into (hole or female header → male;
  male pin → female). The wire's inspector shows "End A: Male / Female" and "End B: Male / Female"
  to change it by hand. So a wire is male-male, male-female or female-female, like real kits.
- **Seating:** a male pin goes into the hole so only the housing sits on top; a female housing
  sits down over the pin. The housing points along the pin, so a wire into a breadboard stands up
  from it and then bends over, as in real builds.
- **Selected / hovered wire:** the cable and housings get the same orange outline as other
  selected parts, instead of the thicker tube used today.
- **Colours:** unchanged (the wire colour picker). New wires cycle through the common jumper
  colours (red, black, yellow, green, blue, white, orange, purple, grey, brown) instead of all
  orange, with red/black picked first for 5V/3.3V and GND pins.

## Straight and bent wires: solderless jumpers (added 2026-12-19, approved by Mico 2026-12-19)
Mico asked for the pre-formed solderless breadboard jumpers (reference photo: solid coloured wire with
bare legs bent down at 90°) when a wire's style is **Straight** or **Bent**. **Curved** wires keep the
Dupont look above.
- **Cable:** solid-core wire, about 1.3 mm, in the wire's colour, with a slight gloss. It lies flat,
  1 mm above the surface it crosses (the breadboard top), with no sag.
- **Legs:** at each end the insulation stops and a bare silver leg (0.6 mm round) bends 90° straight
  down into the hole. About 1.5 mm of bare leg shows above the hole, like real kits. No housings.
- **Straight:** one straight run between the two holes.
- **Bent:** flat runs that turn at right angles (L or Z shape), following the bend points you add;
  the corners are tight, slightly rounded bends, still flat.
- **Different heights:** if the ends are at different heights (breadboard to an Uno header), the
  flat part stays at the higher end plus 1 mm and the leg at the lower end is longer, dropping
  straight down.
- **Ends:** always a bare leg, so the Male/Female switch in the inspector is hidden for straight and
  bent wires. Changing a wire to Curved brings the Dupont ends back (male/female as before).
- **Colours, selection, 2D view and Low graphics:** as above (selected outline; the 2D view shows a
  short silver tip instead of a dark end; Low graphics uses fewer sides).

## Other views
- **Breadboard (2D) view:** wires get small dark rectangles at the ends to match.
- **Low graphics (3.10):** housings are simple boxes and the pin a thin box; the cable keeps 6
  sides instead of 8. Many wires are drawn in one batch so big scenes stay fast.

## Not in this design
- No change to how you draw or move wires (that is step 7.12).
- No wire gauge or length limits, no bundles or cable ties.
