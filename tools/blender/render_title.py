# render_title.py: original title keyart scene, modelled and lit in Blender.
# Sunset landscape: sky ramp, sun, three ridges of hills, a winding path, a
# low-poly traveller (Kian, seen from behind) and an original round amber fox-cub companion
# (Voltik). Everything is built from primitives in code, no imported meshes,
# textures or reference images.
# Run with a Python that has bpy:  python render_title.py out.png
import sys, math
import bpy

out = sys.argv[-1]
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = 64; sc.cycles.use_denoising = False
sc.render.resolution_x = 512; sc.render.resolution_y = 384
sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGB'
sc.view_settings.view_transform = 'Standard'

def lin(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(x ** 2.2 for x in c)

def mat(name, hexcol, emit=0.0, rough=1.0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    n = m.node_tree.nodes; n.clear(); o = n.new('ShaderNodeOutputMaterial')
    if emit:
        e = n.new('ShaderNodeEmission'); e.inputs['Color'].default_value = (*lin(hexcol), 1); e.inputs['Strength'].default_value = emit
        m.node_tree.links.new(e.outputs[0], o.inputs[0])
    else:
        b = n.new('ShaderNodeBsdfDiffuse'); b.inputs['Color'].default_value = (*lin(hexcol), 1)
        m.node_tree.links.new(b.outputs[0], o.inputs[0])
    return m

def add(kind, loc, scale, m, rot=(0, 0, 0), **kw):
    getattr(bpy.ops.mesh, kind)(location=loc, **kw)
    o = bpy.context.active_object; o.scale = scale; o.rotation_euler = rot
    o.data.materials.append(m); bpy.ops.object.shade_smooth(); return o

# ---- sky: world gradient (indigo top to warm orange at the horizon) ----
w = bpy.data.worlds.new('sky'); sc.world = w; w.use_nodes = True
nt = w.node_tree; nt.nodes.clear()
tc = nt.nodes.new('ShaderNodeTexCoord'); sep = nt.nodes.new('ShaderNodeSeparateXYZ')
ramp = nt.nodes.new('ShaderNodeValToRGB'); bg = nt.nodes.new('ShaderNodeBackground'); wo = nt.nodes.new('ShaderNodeOutputWorld')
nt.links.new(tc.outputs['Generated'], sep.inputs[0]); nt.links.new(sep.outputs['Z'], ramp.inputs['Fac'])
nt.links.new(ramp.outputs[0], bg.inputs['Color']); nt.links.new(bg.outputs[0], wo.inputs[0])
cr = ramp.color_ramp; cr.elements[0].position = 0.45; cr.elements[1].position = 0.82
cr.elements[0].color = (*lin('#f09a5a'), 1); cr.elements[1].color = (*lin('#2f3566'), 1)
mid = cr.elements.new(0.62); mid.color = (*lin('#b8567a'), 1)
bg.inputs['Strength'].default_value = 1.1

# ---- sun disc ----
add('primitive_circle_add', (7, 30, 3.4), (1.5, 1.5, 1.5), mat('sun', '#ffe9a8', emit=14), rot=(math.radians(90), 0, 0), fill_type='NGON', vertices=48)

# ---- land: three ridges and a near field ----
far = mat('far', '#5a4a7a'); midr = mat('mid', '#2f5a54'); near = mat('near', '#4f8a3c'); path = mat('path', '#d6a066')
add('primitive_uv_sphere_add', (-6, 46, -9), (26, 6, 12), far, segments=48, ring_count=24)
add('primitive_uv_sphere_add', (9, 38, -9.5), (24, 6, 11.5), far, segments=48, ring_count=24)
add('primitive_uv_sphere_add', (-3, 26, -9), (22, 8, 10), midr, segments=48, ring_count=24)
add('primitive_uv_sphere_add', (14, 20, -9.2), (16, 7, 9.5), midr, segments=48, ring_count=24)
add('primitive_plane_add', (0, 10, 0), (22, 24, 1), near)
# winding path: a few flattened slabs from the horizon to the foreground
for i, (x, y, sx, rz) in enumerate([(1.0, 22, 0.55, -8), (0.5, 17, 0.8, -14), (0.9, 12, 1.1, 8), (0.2, 8, 1.5, 15), (-0.6, 4.6, 1.9, -6), (-0.8, 1.2, 2.4, 4)]):
    add('primitive_plane_add', (x, y, 0.02 + i * 0.001), (sx, 3.2, 1), path, rot=(0, 0, math.radians(rz)))

# ---- Kian from behind: jacket, head, red cap, pack ----
jacket = mat('jacket', '#4a5aa8'); skin = mat('skin', '#f0c8a0'); cap = mat('cap', '#2f9a8a'); pack = mat('pack', '#e8a23a'); dark = mat('dark', '#2a2a3a')
kx, ky = -0.45, 3.9
add('primitive_cylinder_add', (kx, ky, 0.55), (0.28, 0.2, 0.42), jacket, vertices=16)     # torso
add('primitive_cylinder_add', (kx - 0.1, ky, 0.14), (0.09, 0.09, 0.14), dark, vertices=10)  # leg
add('primitive_cylinder_add', (kx + 0.1, ky, 0.14), (0.09, 0.09, 0.14), dark, vertices=10)  # leg
add('primitive_uv_sphere_add', (kx, ky, 1.16), (0.22, 0.22, 0.22), skin, segments=20, ring_count=12)   # head
add('primitive_uv_sphere_add', (kx, ky, 1.24), (0.245, 0.245, 0.16), cap, segments=20, ring_count=12)  # cap dome
add('primitive_cylinder_add', (kx, ky - 0.2, 1.17), (0.2, 0.1, 0.02), cap, vertices=16)  # brim
add('primitive_cube_add', (kx, ky + 0.22, 0.62), (0.2, 0.09, 0.26), pack)               # backpack

# ---- Voltik: original round fox-cub companion, amber with a cream-tipped curled tail ----
fur = mat('fur', '#d9843a'); cream = mat('cream', '#f4e2c0'); nose = mat('nose', '#3a2a2a')
vx, vy = 0.55, 3.7
add('primitive_uv_sphere_add', (vx, vy, 0.3), (0.3, 0.27, 0.3), fur, segments=20, ring_count=12)       # body
add('primitive_uv_sphere_add', (vx, vy, 0.62), (0.23, 0.21, 0.2), fur, segments=20, ring_count=12)      # head
add('primitive_uv_sphere_add', (vx - 0.17, vy, 0.84), (0.09, 0.06, 0.11), fur, segments=14, ring_count=8)  # rounded ear
add('primitive_uv_sphere_add', (vx + 0.17, vy, 0.84), (0.09, 0.06, 0.11), fur, segments=14, ring_count=8)  # rounded ear
add('primitive_uv_sphere_add', (vx, vy - 0.12, 0.5), (0.16, 0.1, 0.1), cream, segments=16, ring_count=10)  # muzzle patch
add('primitive_torus_add', (vx + 0.32, vy + 0.2, 0.34), (1, 1, 1), fur, rot=(0, math.radians(20), math.radians(40)), major_radius=0.2, minor_radius=0.075)  # curled tail
add('primitive_uv_sphere_add', (vx + 0.43, vy + 0.2, 0.52), (0.09, 0.09, 0.09), cream, segments=12, ring_count=8)  # tail tip

# ---- light: low warm sun from behind-right, cool sky fill ----
sun = bpy.data.lights.new('sunl', 'SUN'); sun.energy = 4.0; sun.color = (1.0, 0.72, 0.45)
so = bpy.data.objects.new('sunl', sun); bpy.context.collection.objects.link(so)
so.rotation_euler = (math.radians(78), 0, math.radians(165))
fill = bpy.data.lights.new('fill', 'SUN'); fill.energy = 0.8; fill.color = (0.55, 0.62, 1.0)
fo = bpy.data.objects.new('fill', fill); bpy.context.collection.objects.link(fo); fo.rotation_euler = (math.radians(50), 0, math.radians(-30))

cam = bpy.data.cameras.new('cam'); cam.lens = 38
co = bpy.data.objects.new('cam', cam); bpy.context.collection.objects.link(co)
co.location = (0.2, -2.2, 1.15); co.rotation_euler = (math.radians(88.5), 0, 0)
sc.camera = co
sc.render.filepath = out
bpy.ops.render.render(write_still=True)
print('rendered', out)
