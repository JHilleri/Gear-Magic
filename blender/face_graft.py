"""Give a unified body's own head a real face, taken from generated head models.

Used by unified_body.py (--faces a.glb,b.glb,c.glb). The heads come from image-to-3D of a bald
head (art/manifests/faces.json), standardised by fit_head.py into the shared head frame with
their eye positions. Nothing is spliced: the body's head stays one continuous surface. Its face
region is refined, then each vertex is moved, along the ray from the middle of the skull, onto
the first head's surface, fading to no change toward the scalp, the ears and the neck. That
head's skin detail (lips, nostrils, shading) is carried as a colour. The other heads become the
face morphs (face_1, face_2): the same vertices projected onto their surfaces instead, with the
eye area left alone so the lids always fit the eye globes.
"""
import json
import math
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

import common as C


def smoothstep(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


class Head:
    """One generated head, placed on the body's skull (Blender axes: front = -Y, up = +Z)."""

    def __init__(self, path, head, skin=None):
        path = Path(path)
        meta = json.loads(path.with_suffix('.meta.json').read_text())
        depth = float(head['depth'])
        origin = np.array([head['x'], -head['z'], head['y']])
        before = set(bpy.context.scene.objects)
        bpy.ops.import_scene.gltf(filepath=str(path.resolve()))
        new = [o for o in bpy.context.scene.objects if o not in before]
        mesh = max((o for o in new if o.type == 'MESH'), key=lambda o: len(o.data.vertices))
        self.verts = origin + np.array([tuple(mesh.matrix_world @ w.co) for w in mesh.data.vertices]) * depth
        self.faces = [tuple(f.vertices) for f in mesh.data.polygons]
        colors = C.vertex_texture_colors(mesh)
        self.colors = colors if colors is not None else np.ones((len(self.verts), 3)) * .6
        for o in new: bpy.data.objects.remove(o, do_unlink=True)
        # glTF head frame (+Y up, +Z forward) -> body: x across, z up.
        self.eyes = [(float(head['x'] + e[0] * depth), float(head['y'] + e[1] * depth)) for e in meta['eyes']]
        self.eye_z = sum(z for _, z in self.eyes) / 2
        self.skin = np.maximum(np.array(meta.get('skin', [.6, .45, .38]), float), .05)
        self.depth = depth
        self.scale = 1.0
        if skin is not None: self._fit_width(head, np.asarray(skin))
        self.mouth_z = self._mouth(head)
        self.chin_z = self._chin(head)
        self.tree = None
        # the open rim where the neck was cut: not anatomy, so nothing is taken from near it
        # (glTF splits vertices along UV seams: edges are compared by position, not by index)
        same = {}
        weld = [same.setdefault(tuple(np.round(q, 6)), i) for i, q in enumerate(self.verts)]
        count = {}
        for f in self.faces:
            for i in range(len(f)):
                e = tuple(sorted((weld[f[i]], weld[f[(i + 1) % len(f)]]))); count[e] = count.get(e, 0) + 1
        # (small tears elsewhere in the mesh have short rims and are ignored: only a long loop is the neck)
        parent = {}
        def find(i):
            while parent.setdefault(i, i) != i:
                parent[i] = parent[parent[i]]; i = parent[i]
            return i
        for (a_, b_), c in count.items():
            if c == 1: parent[find(a_)] = find(b_)
        loops = {}
        for i in list(parent): loops.setdefault(find(i), []).append(i)
        self.rim_ids = sorted(i for loop in loops.values() if len(loop) >= 40 for i in loop)
        self.rim = None

    def _fit_width(self, head, skin):
        """A generated head's face can be small for its skull (close-set eyes on a wide head). Placed
        by skull depth alone it then sits on the body like a mask on a larger head: narrow in front,
        the body's own jaw showing under it. Scale it, about the eye line, until the front of the
        face is as wide at eye level as the body's."""
        d = self.depth
        mid = -head['z'] - .45 * d
        def width(pts):
            band = pts[(np.abs(pts[:, 2] - self.eye_z) < .10 * d) & (pts[:, 1] < mid - .12 * d)]
            return float(np.percentile(np.abs(band[:, 0] - head['x']), 97)) if len(band) > 20 else 0.0
        mine, theirs = width(self.verts), width(skin)
        if mine <= 0 or theirs <= 0: return
        self.scale = float(np.clip(theirs / mine, .88, 1.35))
        pivot = np.array([head['x'], mid, self.eye_z])
        self.verts = pivot + (self.verts - pivot) * self.scale
        self.eyes = [(head['x'] + (x - head['x']) * self.scale, z) for x, z in self.eyes]

    def _mouth(self, head):
        """Height of the lips: the reddest skin on the centre line under the nose."""
        v, d = self.verts, self.depth
        sel = (np.abs(v[:, 0] - head['x']) < .05 * d) & (v[:, 1] < -head['z'] - .55 * d) \
            & (v[:, 2] < self.eye_z - .23 * d) & (v[:, 2] > self.eye_z - .43 * d)      # where a mouth can be: under the nose, above the chin
        if sel.sum() < 20: return self.eye_z - .30 * d
        c = self.colors[sel]
        red = c[:, 0] / (c[:, 1] + c[:, 2] + .02)
        return float(np.median(v[sel][red >= np.percentile(red, 88)][:, 2]))

    def _chin(self, head):
        """Height of the chin: the lowest point of the centre line that is still on the front of
        the face, before the surface turns back toward the throat."""
        v, d = self.verts, self.depth
        centre = (np.abs(v[:, 0] - head['x']) < .05 * d) & (v[:, 2] < self.mouth_z) & (v[:, 2] > self.mouth_z - .5 * d)
        if centre.sum() < 20: return self.mouth_z - .22 * d
        lips = v[centre & (v[:, 2] > self.mouth_z - .04 * d)]
        front = float(lips[:, 1].min()) if len(lips) else float(v[centre][:, 1].min())
        on_face = v[centre & (v[:, 1] < front + .16 * d)]
        return float(on_face[:, 2].min()) if len(on_face) else self.mouth_z - .22 * d

    def register(self, eye_z, mouth_z, chin_z):
        """Bring this head's eye line, lips and chin to the given heights, so features line up
        across faces: a long or short face then differs in width and relief, not in where it ends."""
        z = self.verts[:, 2]
        marks = [self.chin_z, self.mouth_z, self.eye_z]
        if not marks[0] < marks[1] < marks[2]: marks[0] = marks[1] - .22 * self.depth
        target = [chin_z, mouth_z, eye_z]
        shift = np.interp(z, marks, [t - m for t, m in zip(target, marks)])
        self.verts[:, 2] = z + shift
        self.eyes = [(x, zz + (eye_z - self.eye_z)) for x, zz in self.eyes]
        self.eye_z, self.mouth_z, self.chin_z = eye_z, mouth_z, chin_z

    def cast(self, centre, point):
        """Outermost surface point on the ray from the skull's middle through `point`, and its colour."""
        if self.tree is None:
            self.tree = BVHTree.FromPolygons([Vector(q) for q in self.verts], self.faces)
        direction = (point - centre)
        if direction.length < 1e-9: return None, None
        direction.normalize()
        hit = self.tree.ray_cast(centre + direction * (self.depth * 3), -direction)
        if hit[0] is None: return None, None
        # below the cut neck the ray enters the open end and lands on the far inside: not a face
        if (hit[0] - centre).dot(direction) < .15 * self.depth: return None, None
        return hit[0], self.colors[list(self.faces[hit[2]])].mean(0)

    def reach(self, point):
        """0..1: how far a surface point is from this head's cut neck rim."""
        from mathutils.kdtree import KDTree
        if self.rim is None:
            low = [i for i in self.rim_ids if self.verts[i][2] < self.eye_z - .45 * self.depth]
            self.rim = KDTree(max(1, len(low)))
            for n, i in enumerate(low): self.rim.insert(Vector(self.verts[i]), n)
            self.rim.balance(); self.rim_size = len(low)
        if not self.rim_size: return 1.0
        return smoothstep((self.rim.find(point)[2] - .05 * self.depth) / (.12 * self.depth))

    def _unused(self, z):
        raise NotImplementedError


def frame(head, first):
    depth = float(head['depth'])
    centre = Vector((head['x'], -head['z'] - .45 * depth, first.eye_z - .05 * depth))
    return centre, depth


def region(p, centre, depth, eye_z, chin_z):
    """How much of the generated face a point takes: 1 on the face, 0 on scalp, ears and neck.
    The whole jaw is taken, to under the chin and back to the jaw's angle below the ears: a body's
    own jaw left showing under a smaller grafted one reads as a second chin."""
    d = p - centre
    azimuth = math.degrees(math.atan2(abs(d.x), -d.y))
    below_ears = smoothstep((eye_z - .34 * depth - p.z) / (.14 * depth))
    side = 1 - smoothstep((azimuth - (58 + 24 * below_ears)) / 24)
    up = 1 - smoothstep((p.z - (eye_z + .20 * depth)) / (.20 * depth))
    down = smoothstep((p.z - (chin_z - .34 * depth)) / (.26 * depth))
    return side * up * down


def graft(obj, head, heads, edge=.0023, coarse=.0048):
    """Refine the face region and move it onto heads[0]. Leaves a 'Graft' colour: rgb = that
    head's skin detail relative to its cheeks, alpha = how far the vertex belongs to the face."""
    first = heads[0]
    centre, depth = frame(head, first)
    bm = bmesh.new(); bm.from_mesh(obj.data)
    weight = lambda w: region(w.co, centre, depth, first.eye_z, first.chin_z)
    for _ in range(4):
        bm.verts.ensure_lookup_table()
        near = {w.index for w in bm.verts if w.co.z > first.eye_z - 1.2 * depth and weight(w) > .02}
        # fine where the features are (eyes, nose, mouth), coarser over cheeks, jaw and brow
        def limit(e):
            m = (e.verts[0].co + e.verts[1].co) / 2
            fine = abs(m.x - head['x']) < .36 * depth and first.eye_z - .64 * depth < m.z < first.eye_z + .15 * depth
            return edge if fine else coarse
        long = [e for e in bm.edges if e.verts[0].index in near and e.verts[1].index in near and e.calc_length() > limit(e)]
        if not long: break
        bmesh.ops.subdivide_edges(bm, edges=long, cuts=1)
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
    layer = bm.verts.layers.float_color.new('Graft')
    moved = 0
    for w in bm.verts:
        k = weight(w) if w.co.z > first.eye_z - 1.2 * depth else 0
        if k <= 0:
            w[layer] = (1, 1, 1, 0); continue
        hit, colour = first.cast(centre, w.co)
        if hit is None:
            w[layer] = (1, 1, 1, 0); continue
        k *= first.reach(hit)
        w.co = w.co.lerp(hit, k); moved += 1
        # a little more contrast than the source, so lips and nostrils read at game distance
        detail = np.clip((np.maximum(colour, .02) / first.skin) ** 1.15, .25, 1.0)
        # Strong colour belongs to the mouth and nostrils. Elsewhere (cheeks, jaw, brow) the skin is
        # even: a dark texel there is a baked speck or a painted lash, not something to keep.
        features = abs(w.co.x - head['x']) < .24 * depth and first.eye_z - .66 * depth < w.co.z < first.eye_z - .16 * depth
        if not features: detail = np.maximum(detail, .86)
        w[layer] = (*detail, k)
    # A lone dark or bright texel under one vertex (a texture seam, a baked speck) is not a feature:
    # lips and nostrils are areas. A vertex far from the average of its neighbours takes that average.
    for _ in range(3):
        fixed = {}
        for w in bm.verts:
            if w[layer][3] <= 0 or not w.link_edges: continue
            around = [e.other_vert(w)[layer] for e in w.link_edges]
            mean = [sum(o[c] for o in around) / len(around) for c in range(3)]
            if abs(sum(w[layer][c] for c in range(3)) - sum(mean)) / 3 > .05: fixed[w] = mean
        for w, c in fixed.items(): w[layer] = (*c, w[layer][3])
    # texture seams leave single bright or dark texels under a vertex: even the detail out once
    for _ in range(2):
        mean = {w: tuple(sum(o[layer][c] for o in [w] + [e.other_vert(w) for e in w.link_edges]) / (len(w.link_edges) + 1) for c in range(3))
                for w in bm.verts if w[layer][3] > 0}
        for w, c in mean.items(): w[layer] = (*c, w[layer][3])
    # Where the old surface overhung (under the nose, the chin, an ear lobe) two of its vertices lay
    # on one ray and now share a point, leaving a flattened pocket of doubled faces: weld them and
    # drop the duplicates and slivers.
    bmesh.ops.remove_doubles(bm, verts=[w for w in bm.verts if w.co.z > first.eye_z - 1.2 * depth], dist=6e-5)
    bmesh.ops.dissolve_degenerate(bm, edges=list(bm.edges), dist=1e-6)
    seen = {}; extra = []
    for f in bm.faces:
        key = frozenset(w.index for w in f.verts)
        if key in seen: extra.append(f)
        else: seen[key] = f
    # both sheets of a pocket are surplus: the surface continues around it
    extra += [seen[frozenset(w.index for w in f.verts)] for f in extra]
    bmesh.ops.delete(bm, geom=list(set(extra)), context='FACES')
    bmesh.ops.delete(bm, geom=[w for w in bm.verts if not w.link_faces], context='VERTS')
    bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary and all(w[layer][3] > 0 for w in e.verts)], sides=8)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
    # one light relaxation where the weight fades, so the join has no crease
    rim = [w for w in bm.verts if 0 < w[layer][3] < .6]
    bmesh.ops.smooth_vert(bm, verts=rim, factor=.4, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    # A pinched tear in the source (several fans of faces meeting at one vertex, with open edges
    # between them) cannot be shaded: cut the pinch out and refill the opening. The head has no
    # other open edge at this point: the eyes are cut later.
    top = lambda w: w.co.z > first.eye_z - 1.2 * depth
    for _ in range(3):
        pinched = [w for w in bm.verts if top(w) and (not w.is_manifold or w.is_boundary)]
        if not pinched: break
        bmesh.ops.delete(bm, geom=list({f for w in pinched for f in w.link_faces}), context='FACES')
        bmesh.ops.delete(bm, geom=[w for w in bm.verts if not w.link_faces], context='VERTS')
        bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary and all(top(w) for w in e.verts)], sides=0)
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
    # The generated head has its own sculpted eyes: a bulge, lid ridges, a pinched outer corner.
    # Real globes and cut lids replace them, so the area around each eye is evened into a plain
    # orbit first, strongest at the eye and fading out by twice its width.
    for ex, ez in first.eyes:
        orbit = lambda w: ((w.co.x - ex) / (.19 * depth)) ** 2 + ((w.co.z - ez) / (.105 * depth)) ** 2
        ring = [w for w in bm.verts if w[layer][3] > 0 and w.co.y < centre.y and orbit(w) < 1]
        inner = [w for w in ring if orbit(w) < .45]
        for _ in range(10):
            bmesh.ops.smooth_vert(bm, verts=ring, factor=.35, use_axis_x=True, use_axis_y=True, use_axis_z=True)
            bmesh.ops.smooth_vert(bm, verts=inner, factor=.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    # A single vertex standing off the surface around it is a pit or a spike, not a feature; the
    # nose and mouth are allowed more relief than the cheeks.
    for _ in range(4):
        bm.normal_update(); calm = {}
        for w in bm.verts:
            if w[layer][3] <= 0 or len(w.link_edges) < 3: continue
            mean = sum((e.other_vert(w).co for e in w.link_edges), Vector()) / len(w.link_edges)
            features = abs(w.co.x - head['x']) < .24 * depth and first.eye_z - .66 * depth < w.co.z < first.eye_z - .16 * depth
            if abs((w.co - mean).dot(w.normal)) > (.0011 if features else .00045): calm[w] = mean
        for w, co in calm.items(): w.co = co
    # A triangle that came out folded over (facing the skull's middle, or edge-on to it) shades as
    # a dark or bright fleck. Relax the vertices of such triangles until the surface faces outward.
    for _ in range(12):
        bm.normal_update()
        bad = set()
        for f in bm.faces:
            if not all(w[layer][3] > 0 for w in f.verts): continue
            out = f.calc_center_median() - centre
            if out.length < 1e-9 or f.calc_area() < 1e-12 or f.normal.dot(out.normalized()) < .12:
                bad.update(f.verts)
        if not bad: break
        bad |= {e.other_vert(w) for w in bad for e in w.link_edges}
        bmesh.ops.smooth_vert(bm, verts=list(bad), factor=.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    # (the relaxation can close the last sliver at the rim: weld once more)
    bmesh.ops.remove_doubles(bm, verts=[w for w in bm.verts if w.co.z > first.eye_z - 1.2 * depth], dist=6e-5)
    bmesh.ops.dissolve_degenerate(bm, edges=list(bm.edges), dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.to_mesh(obj.data); bm.free(); obj.data.update()
    return moved


def morphs(obj, head, heads, eyes):
    """Shape keys face_1.. from the other heads, on the final topology. `eyes`: globe records."""
    first = heads[0]
    centre, depth = frame(head, first)
    obj.shape_key_add(name='Basis', from_mix=False)
    spots = [Vector((e['center'][0], 0, e['center'][1])) for e in eyes]     # glTF centre -> (x, ., z)
    for index, other in enumerate(heads[1:], 1):
        key = obj.shape_key_add(name=f'face_{index}', from_mix=False); key.value = 0
        deltas = {}
        for base, target in zip(obj.data.vertices, key.data):
            p = base.co
            if p.z < first.eye_z - 1.2 * depth: continue
            k = region(p, centre, depth, first.eye_z, first.chin_z)
            if k <= 0: continue
            # the lids stay as they are around the globes
            for spot in spots:
                gap = math.hypot(p.x - spot.x, p.z - spot.z)
                k *= smoothstep((gap - .11 * depth) / (.07 * depth))
            if k <= 0: continue
            here, _ = first.cast(centre, p)
            there, _ = other.cast(centre, p)
            if here is None or there is None: continue
            deltas[base.index] = (there - here) * (k * other.reach(there))
        # a pinched nostril or a stray shard in a generated head must not become a spike:
        # a vertex that leaves its neighbours behind takes their average instead
        links = {}
        for e in obj.data.edges:
            a_, b_ = e.vertices
            links.setdefault(a_, []).append(b_); links.setdefault(b_, []).append(a_)
        for _ in range(2):
            calm = {}
            for i, d in deltas.items():
                around = [deltas.get(j, Vector()) for j in links.get(i, [])]
                if not around: continue
                mean = sum(around, Vector()) / len(around)
                if (d - mean).length > .0010: calm[i] = mean
            deltas.update(calm)
        # The variants differ in build (jaw, cheeks, chin, nose length), not in fine detail: the
        # base face's own lips and nostrils are kept, moved with a smoothed displacement.
        for _ in range(40):
            deltas = {i: d.lerp(sum((deltas.get(j, Vector()) for j in links.get(i, [])), Vector()) / max(1, len(links.get(i, []))), .5)
                      for i, d in deltas.items()}
        for i, d in deltas.items(): key.data[i].co = obj.data.vertices[i].co + d
