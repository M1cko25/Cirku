"""pin_header family: male / female 2.54 mm headers, rows x cols, straight.

add_header() writes geometry into an existing MeshBuilder (so a board's headers share one mesh)
and returns the contact points (mm, part-local) in pin order, row-major along +X.
Female contact point = top of the hole. Male contact point = tip of the pin.
"""
from .common import PITCH


def add_header(mb, origin, cols, rows=1, kind="female", pitch=PITCH, axis="x",
               body_mat="M_Plastic_Black", pin_mat="M_Metal_Gold", hole_mat="M_Hole",
               female_height=8.5, male_base=2.5, male_above=6.0, male_below=3.0):
    """origin = (x, y, z) mm of pin 1 at the seating plane (z = board top). axis: direction of cols."""
    ox, oy, oz = origin
    contacts = []
    dx, dy = (pitch, 0) if axis == "x" else (0, pitch)
    rx, ry = (0, -pitch) if axis == "x" else (pitch, 0)
    n_long = cols
    # positions
    pts = []
    for r in range(rows):
        for c in range(cols):
            pts.append((ox + c * dx + r * rx, oy + c * dy + r * ry))
    xs = [p[0] for p in pts]
    ys = [p[1] for p in pts]
    cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
    sx = max(xs) - min(xs) + pitch
    sy = max(ys) - min(ys) + pitch

    if kind == "female":
        mb.box_z0(cx, cy, oz, sx, sy, female_height, body_mat)
        for (x, y) in pts:
            mb.quad((x, y, oz + female_height + 0.01), (1.0, 1.0), hole_mat)
            contacts.append((x, y, oz + female_height))
    else:
        mb.box_z0(cx, cy, oz, sx, sy, male_base, body_mat)
        for (x, y) in pts:
            mb.box_z0(x, y, oz - male_below, 0.64, 0.64, male_below + male_base + male_above, pin_mat)
            contacts.append((x, y, oz + male_base + male_above))
    return contacts
