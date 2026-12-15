# render_lamp.py: original procedural lamp post, modelled and lit in Blender.
# Run with a Python that has the bpy module:  python render_lamp.py out.png
# Everything is built from primitives in code. No imported meshes, textures or
# reference images. Output: 256x256 RGBA PNG with a transparent background.
import sys, math
import bpy

out = sys.argv[-1]
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'
sc.cycles.device = 'CPU'
sc.cycles.samples = 48
sc.cycles.use_denoising = False
sc.render.resolution_x = 256
sc.render.resolution_y = 256
sc.render.film_transparent = True
sc.render.image_settings.file_format = 'PNG'
sc.render.image_settings.color_mode = 'RGBA'
sc.view_settings.view_transform = 'Standard'

def mat(name, rgb, emit=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    n = m.node_tree.nodes
    n.clear()
    out_n = n.new('ShaderNodeOutputMaterial')
    if emit > 0:
        e = n.new('ShaderNodeEmission')
        e.inputs['Color'].default_value = (*rgb, 1)
        e.inputs['Strength'].default_value = emit
        m.node_tree.links.new(e.outputs[0], out_n.inputs[0])
    else:
        b = n.new('ShaderNodeBsdfDiffuse')
        b.inputs['Color'].default_value = (*rgb, 1)
        m.node_tree.links.new(b.outputs[0], out_n.inputs[0])
    return m

def lin(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(x ** 2.2 for x in c)

iron = mat('iron', lin('#46586e'))
wood = mat('wood', lin('#5a3a24'))
glass = mat('glass', lin('#ffd873'), emit=1.7)

def add(kind, loc, scale, m, **kw):
    getattr(bpy.ops.mesh, kind)(location=loc, **kw)
    o = bpy.context.active_object
    o.scale = scale
    o.data.materials.append(m)
    bpy.ops.object.shade_smooth()
    return o

add('primitive_cylinder_add', (0, 0, 0.09), (0.38, 0.38, 0.09), wood, vertices=24)      # base plinth
add('primitive_cylinder_add', (0, 0, 0.26), (0.26, 0.26, 0.08), iron, vertices=24)      # collar
add('primitive_cylinder_add', (0, 0, 1.00), (0.11, 0.11, 0.75), iron, vertices=16)    # pole
add('primitive_cylinder_add', (0, 0, 1.78), (0.30, 0.30, 0.05), wood, vertices=24)      # lantern floor
add('primitive_uv_sphere_add', (0, 0, 2.0), (0.26, 0.26, 0.26), glass, segments=24, ring_count=16)  # glass
add('primitive_cone_add', (0, 0, 2.30), (0.40, 0.40, 0.16), wood, vertices=24)          # roof
add('primitive_uv_sphere_add', (0, 0, 2.46), (0.07, 0.07, 0.07), iron, segments=12, ring_count=8)   # finial

# lights: cool sky fill from upper left, a warm point light from the lantern
sun = bpy.data.lights.new('sun', 'SUN'); sun.energy = 3.2; sun.color = (0.85, 0.92, 1.0)
so = bpy.data.objects.new('sun', sun); bpy.context.collection.objects.link(so)
so.rotation_euler = (math.radians(55), math.radians(10), math.radians(-35))
pt = bpy.data.lights.new('warm', 'POINT'); pt.energy = 60; pt.color = (1.0, 0.82, 0.45)
po = bpy.data.objects.new('warm', pt); bpy.context.collection.objects.link(po); po.location = (0.0, -0.5, 1.98)
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
w.node_tree.nodes['Background'].inputs['Color'].default_value = (0.35, 0.4, 0.5, 1)
w.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.35

cam = bpy.data.cameras.new('cam'); cam.type = 'ORTHO'; cam.ortho_scale = 2.75
co = bpy.data.objects.new('cam', cam); bpy.context.collection.objects.link(co)
elev = math.radians(18)
co.location = (0, -8 * math.cos(elev), 1.28 + 8 * math.sin(elev))
co.rotation_euler = (math.radians(90) - elev, 0, 0)
sc.camera = co
sc.render.filepath = out
bpy.ops.render.render(write_still=True)
print('rendered', out)
