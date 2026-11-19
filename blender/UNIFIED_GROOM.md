# Fitted unified-body grooms

```bash
blender -b -t 2 --factory-startup -P blender/unified_groom.py -- \
  --body game/public/assets/models/units/human_m_base.glb \
  --gender m --out game/public/assets/models/hair
blender -b -t 2 --factory-startup -P blender/unified_groom.py -- \
  --body game/public/assets/models/units/human_f_base.glb \
  --gender f --out game/public/assets/models/hair
```

`--styles short,curly,beard_short` limits an iteration. `--meta FILE` overrides the
default body `.meta.json` sidecar. A measured `head: {x,y,z,depth}` is preferred;
without it the script estimates the skull frame from the bind-pose mesh.

The builder reads the continuous body's skull geometry in its bind pose. It
casts rays from inside that skull, then places a dark root cap, rounded swept
locks and fine layered strand cards directly above the measured surface. The forehead/temple/nape
hairline follows the head; ears and shoulders are not used to scale a wig. Card
offsets range from sub-millimeter cropped hair to a few millimeters for curls,
relative to a 1.0-high character. There are no separately generated heads.
Long hair has a front part, overlapping wavy layers and face-framing locks.
Braids contain three interlacing rounded bundles and an unplaited end tuft.
Beards follow curved cheek and jaw boundaries, with a fitted root layer and
stratified random fibres instead of visible rows or a square mouth cutout. A
packed PNG alpha falloff feathers that root layer into the face, and fibre
density decreases near its edges. Lower-jaw rays reject neck hits.

Outputs use **global body bind coordinates**, not the old generic head frame:

- `unified_m_<style>.glb` and `unified_f_<style>.glb`: eleven haircuts each.
- `unified_m_beard_<style>.glb`: short, full, moustache, goatee and long.
- `.meta.json`: source SHA-256, fit frame, bounds, triangle count, scalp clearance
  and dynamic-node names.

Materials begin `Hair_`, use an embedded neutral strand texture, and are matte,
nonmetallic and nonemissive. The runtime multiplies their color per character.
Hair scenes should be parented through the head's inverse bind transform.
`swing_*` groups have pivots at their roots. Long, bob and swept hair use one
pivot for each hanging layer, so every lock keeps its own root fixed. Runtime
spring rotations can move the ends while leaving the fitted scalp anchored.

Each style uses fewer than 8,000 triangles. These are layered mesh-card grooms,
with restrained secondary motion. They are not per-strand physics or salon-grade
hair simulation. Face/jaw morphs that substantially alter the scalp or beard
surface need corresponding groom morphs or a refit.

## Generated wigs and beards (the shipped set)

Every shipped haircut and beard is now a sculpted piece from image-to-3D, not mesh cards; the
card builder above remains as a fallback and its outputs are no longer in the repository.

The pieces are head-frame models made by the earlier appearance pipeline (a blonde wig or beard
on a green mannequin: `art/tools/gen.py`, `art/tools/i2m.py`, then `fit_hair.py`), kept as
`game/public/assets/models/hair/hair_<style>.glb` and `beard_<style>.glb`. `hair_wavy` was added
the same way (`art/manifests/hair_wavy.json`). To fit them all to both bodies:

```bash
blender/fit_hair_pieces.sh     # unified_hair_piece.py for every wig and beard
```

`unified_hair_piece.py` maps the head frame onto the body's skull and seats the piece on the
scalp (whole triangles, not only vertices, are lifted clear). A wig's side locks are cut where
they meet the shoulders and what hangs behind the neck is slid clear of the back; a beard
(`--kind beard`) is seated on the face and slid forward where it would enter the chest. Each
piece also gets the body's face variants (`face_1`, `face_2`) as morphs, taken from the nearest
skin, so hair and beard follow a broader or leaner jaw. Pieces are rigid on the head bone.

Women: pixie, curly (short); bob, wavy (mid-length); long. Men: short, crop; swept, curly; tail
(long, tied back). Beards: short, full, moustache, goatee. Retired styles (women's braid, bun and
ponytail, the long beard) stay valid in saves and are worn as a listed replacement
(`as` in `game/src/data/appearance.ts`). Refit after any body rebuild: the sidecar records the
body's hash.
