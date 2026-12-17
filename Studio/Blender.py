# Open this file in Blender's Text Editor and run it from its solve folder.
import bpy,json
from mathutils import Matrix
from pathlib import Path
base=Path(bpy.path.abspath(bpy.context.space_data.text.filepath)).parent
r=json.loads((base/'camera.json').read_text())
sc=bpy.context.scene
data=bpy.data.cameras.new('BB Camera');cam=bpy.data.objects.new('BB Camera',data)
sc.collection.objects.link(cam);sc.camera=cam
sc.render.resolution_x=r['w'];sc.render.resolution_y=r['h'];sc.render.resolution_percentage=100
sc.render.fps=round(r['fps']);sc.render.fps_base=sc.render.fps/r['fps']
sc.frame_start=1001;sc.frame_end=1000+r['n']
cam.rotation_mode='QUATERNION'
prev=None
for k,a in sorted(r['frames'].items(),key=lambda kv:int(kv[0])):
 m=Matrix(a['world']+[[0,0,0,1]]) @ Matrix.Diagonal((1,-1,-1,1))
 cam.location=m.to_translation();q=m.to_quaternion()
 if prev and prev.dot(q)<0:q.negate()
 prev=q;cam.rotation_quaternion=q
 data.lens=a['f']*data.sensor_width/r['w']
 for key in ['location','rotation_quaternion']:cam.keyframe_insert(data_path=key,frame=int(k))
points=[tuple(map(float,x.split()[1:4])) for x in (base/'points3D.txt').read_text().splitlines() if x and x[0]!='#']
mesh=bpy.data.meshes.new('BB Cloud');mesh.from_pydata(points,[],[]);mesh.update()
obj=bpy.data.objects.new('BB Cloud',mesh);sc.collection.objects.link(obj)
sc.frame_set(1001)
