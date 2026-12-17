import sys,json,shutil
from pathlib import Path
R=Path(__file__).resolve().parent
sys.path.insert(0,str(R/'vendor'))
import pycolmap as p
import numpy as np
d=Path(sys.argv[1]);out=Path(sys.argv[2]);imgs=out/'images';imgs.mkdir();db=str(out/'sfm.db');s=json.loads((d/'state.json').read_text())
def pct(n):(out/'progress').write_text(str(n))
for i in range(s['n']):shutil.copy(d/'proxy'/('full%d.png'%i),imgs/('%06d.png'%(i+1001)))
pct(9)
ext=p.FeatureExtractionOptions();ext.num_threads=4;ext.max_image_size=1200;ext.sift.max_num_features=3800
p.extract_features(db,str(imgs),camera_mode=p.CameraMode.SINGLE,camera_model='SIMPLE_RADIAL',extraction_options=ext,device=p.Device.cpu)
pct(28)
match=p.FeatureMatchingOptions();match.num_threads=4
pairs=p.SequentialPairingOptions();pairs.overlap=6;pairs.quadratic_overlap=True
p.match_sequential(db,matching_options=match,pairing_options=pairs,device=p.Device.cpu)
pct(52)
opt=p.IncrementalPipelineOptions();opt.num_threads=4;opt.min_model_size=3
opt.mapper.init_min_tri_angle=3.;opt.mapper.init_min_num_inliers=45
outdir=out/'sparse';outdir.mkdir()
n=0
def advance():
 global n
 n+=1;pct(min(95,52+int(43*n/s['n'])))
models=p.incremental_mapping(db,str(imgs),str(outdir),options=opt,next_image_callback=advance)
if not models:raise RuntimeError('no registered camera')
m=max(models.values(),key=lambda a:a.num_reg_images());print(m.summary(),flush=True)
m.write_text(str(out));m.export_PLY(str(out/'points.ply'))
frames={}
for a in m.images.values():
 cam=a.camera
 frames[Path(a.name).stem.lstrip('0')]=dict(world=a.cam_from_world().inverse().matrix().tolist(),f=cam.focal_length,points=a.num_points3D)
result=dict(w=s['w'],h=s['h'],fps=s['fps'],n=s['n'],error=m.compute_mean_reprojection_error(),count=m.num_points3D(),frames=frames)
(out/'camera.json').write_text(json.dumps(result))
