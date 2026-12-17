from pathlib import Path
import os,sys,time,threading,json,csv,shutil,uuid,subprocess as sp,traceback,re
import cv2 as cv,numpy as np
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from urllib.parse import urlsplit,parse_qs
R=Path(__file__).resolve().parent
P=R/'projects'
import imageio_ffmpeg
FF=imageio_ffmpeg.get_ffmpeg_exe()
lock=threading.Lock()
job=dict(busy=False,msg='',p=0)
def save(path,d):
 t=path.with_suffix('.'+uuid.uuid4().hex+'.tmp')
 t.write_text(json.dumps(d,ensure_ascii=False,allow_nan=False))
 t.replace(path)
def load(path):return json.loads(path.read_text())
def info(d,name):
 cap=cv.VideoCapture(str(d/'source.mp4'))
 n,w,h,fps=[cap.get(k) for k in (7,3,4,5)]
 ok,f=cap.read();cap.release()
 if not ok or min(n,w,h,fps)<=0:raise ValueError('영상을 읽을 수 없습니다. H.264 MP4로 다시 시도하세요.')
 h,w=f.shape[:2]
 return dict(name=name[:90],w=w,h=h,n=int(n),fps=fps,layers=[],notes=[],soft=2,grow=0)
def progress(msg,p):job.update(msg=msg,p=int(100*p))
def proxy(d,s):
 out=d/'proxy'
 out.mkdir(exist_ok=True)
 if (out/'done').exists() and (out/'full0.png').exists():return
 cap=cv.VideoCapture(str(d/'source.mp4'))
 for i in range(s['n']):
  ok,f=cap.read()
  if not ok:raise ValueError('읽기 실패 · F'+str(i+1001))
  if not cv.imwrite(str(out/('full'+str(i)+'.png')),f,[cv.IMWRITE_PNG_COMPRESSION,1]):raise IOError('원본 크기 캐시 저장 실패')
  if max(f.shape[:2])>1440:f=cv.resize(f,None,fx=1440/max(f.shape[:2]),fy=1440/max(f.shape[:2]),interpolation=cv.INTER_AREA)
  if not cv.imwrite(str(out/(str(i)+'.jpg')),f,[cv.IMWRITE_JPEG_QUALITY,93]):raise IOError('프록시 저장 실패')
  progress('프리뷰 준비',(i+1)/s['n'])
 cap.release();(out/'done').touch()
def floor_grid(d,s,ids):
 cam=load(sorted(d.glob('Camera*/camera.json'))[-1])
 layers=[s['layers'][k] for k in ids]
 if len(set(ids))!=3 or any(l['type']!='point' for l in layers):raise ValueError('서로 다른 고정점 3개를 지정하세요.')
 mats={}
 for k,v in cam['frames'].items():
  f=v['f'];K=np.array([[f,0,cam['w']/2],[0,f,cam['h']/2],[0,0,1]])
  mats[int(k)-1001]=K@np.linalg.inv(np.vstack([v['world'],[0,0,0,1]]))[:3]
 def tri(l):
  A=[]
  for i,M in mats.items():
   x,y=l['path'][i][0];A.extend([x*M[2]-M[0],y*M[2]-M[1]])
  v=np.linalg.svd(A,full_matrices=False)[2][-1]
  return v[:3]/v[3]
 a,b,c=map(tri,layers);e=b-a;t=c-a;e2=t-e*e.dot(t)/max(e.dot(e),1e-10)
 if np.linalg.norm(e2)<.04*np.linalg.norm(e):raise ValueError('한 직선 위에 있지 않은 점을 선택하세요.')
 e2*=min(1,np.linalg.norm(e)*.67/np.linalg.norm(e2))
 corners=np.column_stack([a,b,b+e2,a+e2]);path=[];bad=[];errors=[]
 for i in range(s['n']):
  M=mats[min(mats,key=lambda j:abs(i-j))]
  def proj(v):
   r=M@np.vstack([v,np.ones((1, v.shape[1]))])
   if np.min(r[2])<=0:raise ValueError('투영 불가 · 고정점을 다시 선택하세요.')
   return (r[:2]/r[2]).T
  q=proj(corners)
  path.append(q.round(2).tolist())
  error=np.max(np.linalg.norm(proj(np.column_stack([a,b,c]))-np.array([l['path'][i][0] for l in layers]),axis=1))
  if i not in mats or error>5:bad.append(i)
  errors.append(float(error))
 return dict(type='plane',name='3D 투영 검수',keys={'0':path[0]},path=path,bad=bad,source3D=True,median=round(float(np.median(errors)),2))

def planar(a,b,p):
 mask=np.zeros_like(a);cv.fillConvexPoly(mask,np.int32(p),255)
 pts=cv.goodFeaturesToTrack(a,160,.006,6,mask=mask)
 if pts is None or len(pts)<5:return p,8
 q,ok,err=cv.calcOpticalFlowPyrLK(a,b,pts,None,winSize=(25,25),maxLevel=3)
 back,valid,_=cv.calcOpticalFlowPyrLK(b,a,q,None,winSize=(25,25),maxLevel=3)
 keep=(ok.ravel()>0)&(valid.ravel()>0)&(np.linalg.norm((pts-back)[:,0],axis=1)<1.5)
 if keep.sum()<5:return p,8
 x=pts[keep];y=q[keep]
 M,inliers=cv.findHomography(x,y,cv.RANSAC,2.0)
 def check(z):
  return cv.isContourConvex(z) and .78<cv.contourArea(z)/max(cv.contourArea(p),1)<1.27 and np.max(np.linalg.norm(z-p,axis=1))<max(a.shape)*.12
 if M is not None and inliers.sum()>=12 and inliers.mean()>.68:
  z=cv.perspectiveTransform(p[None],M)[0]
  if check(z):return z,.1
 A,good=cv.estimateAffinePartial2D(x,y,ransacReprojThreshold=2)
 if A is not None:
  z=cv.transform(p[None],A)[0]
  if check(z):return z,1 if good.sum()>=10 and good.mean()>.68 else 8
 return p+np.median(y-x,axis=0),8
def checker(frame,points):
 grid=np.indices((160,240));tile=((grid[0]//40+grid[1]//40)%2)
 src=np.where(tile[:,:,None],np.array([235,245,245]),np.array([40,47,45])).astype(np.uint8)
 M=cv.getPerspectiveTransform(np.float32([[0,0],[239,0],[239,159],[0,159]]),np.float32(points))
 h,w=frame.shape[:2]
 a=cv.warpPerspective(src,M,(w,h))
 cv.addWeighted(frame,.46,a,.54,0,dst=a);m=np.zeros((h,w),np.uint8);cv.fillConvexPoly(m,np.int32(points),255);cv.copyTo(a,m,frame)

def track(d,s,ids):
 n=s['n'];ls=[s['layers'][i] for i in ids if not s['layers'][i].get('source3D')]
 if not ls:raise ValueError('레이어를 먼저 추가하세요.')
 def gray(i):return cv.imread(str(d/'proxy'/(str(i)+'.jpg')),0)
 h,w=gray(0).shape
 scale=np.array([w/s['w'],h/s['h']],np.float32)
 count=[len(next(iter(l['keys'].values()))) for l in ls]
 spans=np.cumsum([0]+count)
 paths=[];errors=[];dist=[]
 for direction in [1,-1]:
  p=np.zeros((n,sum(count),2),'f');e=np.zeros(p.shape[:2],'f');ds=np.full((n,len(ls)),np.inf)
  prev=None
  for ix,i in enumerate(range(n) if direction==1 else reversed(range(n))):
   cur=gray(i)
   if prev is not None:
    j=i-direction;old=p[j]
    opt=dict(winSize=(29,29),maxLevel=3)
    new,ok,err=cv.calcOpticalFlowPyrLK(prev,cur,old,None,**opt)
    back,ok2,_=cv.calcOpticalFlowPyrLK(cur,prev,new,None,**opt)
    delta=np.linalg.norm(old-back,axis=1)
    good=(ok[:,0]>0)&(ok2[:,0]>0)&(delta<2.8)&(err[:,0]<42)
    e[i]=np.where(good,delta,8)
    for k,l in enumerate(ls):
     sl=slice(spans[k],spans[k+1]);g=good[sl];a=old[sl];b=new[sl]
     if l['type']=='plane':
      p[i,sl],e[i,sl]=planar(prev,cur,a)
      continue
     fallback=a.copy()
     if g.sum()>=3:
      M,_=cv.estimateAffinePartial2D(a[g],b[g])
      if M is not None and .85<np.linalg.norm(M[0,:2])<1.17:fallback=cv.transform(a[None],M)[0]
     elif g.any():fallback=a+np.median(b[g]-a[g],axis=0)
     p[i,sl]=np.where(g[:,None],b if len(a)==1 else .62*b+.38*fallback,fallback)
    p[i]=np.clip(p[i],[0,0],[w-1,h-1]);ds[i]=ds[j]+1
   for k,l in enumerate(ls):
    if str(i) in l['keys']:
     sl=slice(spans[k],spans[k+1]);p[i,sl]=np.asarray(l['keys'][str(i)])*scale;ds[i,k]=0;e[i,sl]=0
   progress('정방향 추적' if direction==1 else '역방향 추적',(ix+1+(direction<0)*n)/(2*n))
   prev=cur
  paths.append(p);errors.append(e);dist.append(ds)
 for k,l in enumerate(ls):
  sl=slice(spans[k],spans[k+1]);a,b=[p[:,sl] for p in paths];u,v=[p[:,k] for p in dist]
  weight=np.divide(u,u+v,out=np.zeros_like(u),where=np.isfinite(u+v)&(u+v>0));weight[np.isinf(u)]=1
  mix=weight[:,None,None];q=((1-mix)*a+mix*b)/scale
  missed=np.where(weight[:,None]<.5,errors[0][:,sl],errors[1][:,sl])
  gap=np.linalg.norm(a-b,axis=2)
  risk=(np.mean(missed>1.6,axis=1)>.18)|((np.median(gap,axis=1)>9)&np.isfinite(u+v))
  l.update(path=q.round(2).tolist(),bad=np.where(risk)[0].tolist(),dirty=False)
def outline(d,i,box,s):
 f=cv.imread(str(d/'proxy'/(str(i)+'.jpg')))
 h,w=f.shape[:2];scale=np.array([w/s['w'],h/s['h']])
 (x,y),(r,b)=np.sort(np.rint(np.array(box)*scale).astype(int),axis=0)
 x,y=max(1,x),max(1,y);r,b=min(r,w-1),min(b,h-1)
 if r-x<12 or b-y<12:raise ValueError('영역을 조금 더 크게 그려 주세요.')
 pad=max(12,int(max(r-x,b-y)*.16));X,Y=max(0,x-pad),max(0,y-pad)
 crop=f[Y:b+pad,X:r+pad].copy()
 mask=np.zeros(crop.shape[:2],np.uint8)
 cv.setRNGSeed(10)
 cv.grabCut(crop,mask,(int(x-X),int(y-Y),int(r-x),int(b-y)),None,None,4,cv.GC_INIT_WITH_RECT)
 shape=cv.morphologyEx(mask%2,cv.MORPH_CLOSE,np.ones((5,5),np.uint8))
 contours=cv.findContours(shape,cv.RETR_EXTERNAL,cv.CHAIN_APPROX_SIMPLE)[0]
 if not contours or max(map(cv.contourArea,contours))<.03*(r-x)*(b-y):raise ValueError('경계를 찾지 못했어요. 피사체에 더 가깝게 감싸거나 로토 점을 찍어 주세요.')
 c=max(contours,key=cv.contourArea)
 pts=cv.approxPolyDP(c,max(1.1,cv.arcLength(c,True)*.0025),True).reshape(-1,2)
 return np.rint((pts+[X,Y])/scale).astype(int).tolist()
def matte(s,i):
 m=np.zeros((s['h'],s['w']),np.uint8)
 for kind,col in [('add',255),('sub',0)]:
  for l in s['layers']:
   if l['type']==kind:cv.fillPoly(m,[np.rint(l['path'][i]).astype('int32')],col)
 g=int(s['grow']);b=int(s['soft'])
 if g:m=cv.dilate(m,None,iterations=g) if g>0 else cv.erode(m,None,iterations=-g)
 if b:m=cv.GaussianBlur(m,(b*2+1,b*2+1),b*.5)
 return m
def version(d,s):
 dst=d/('V'+time.strftime('%Y%m%d_%H%M%S')+'_'+uuid.uuid4().hex[:3])
 dst.mkdir();save(dst/'state.json',s);return dst
def export(d,s):
 if any(l.get('dirty') for l in s['layers']):raise ValueError('수정한 키를 전체 추적으로 반영하세요.')
 dst=version(d,s);(dst/'ROTO').mkdir()
 (dst/'RGBA').mkdir()
 w,h,n,fps=[s[k] for k in ['w','h','n','fps']]
 planes=[l for l in s['layers'] if l['type']=='plane']
 pts=[l for l in s['layers'] if l['type']=='point']
 for plane in planes:
  for k in range(4):pts.append(dict(path=[[p[k]] for p in plane['path']],name=plane['name']+' '+str(k+1)))
 save(dst/'track_names.json',{'P'+str(k+1):l['name'] for k,l in enumerate(pts)})
 save(dst/'QC.json',dict(shot=s['name'],qc=s.get('qc',{}),manual_frames=s.get('edits',[]),flags={l['name']:[i+1001 for i in l['bad']] for l in s['layers']}))
 cap=cv.VideoCapture(str(d/'source.mp4'))
 proc=sp.Popen([FF,'-loglevel','error','-f','rawvideo','-pix_fmt','bgr24','-s',f'{w}x{h}','-r',str(fps),'-i','-','-i',str(d/'source.mp4'),'-map','0:v','-map','1:a?','-c:a','aac','-vf','pad=ceil(iw/2)*2:ceil(ih/2)*2','-pix_fmt','yuv420p','-c:v','libx264','-preset','veryfast','-crf','16',str(dst/'review.mp4')],stdin=sp.PIPE)
 try:
  with open(dst/'tracks.csv','w') as f:
   writer=csv.writer(f);writer.writerow(['frame']+[f'P{k+1}_{c}' for k in range(len(pts)) for c in 'xy'])
   for i in range(n):
    ok,frame=cap.read()
    if not ok:raise ValueError('프레임 읽기 실패')
    mask=matte(s,i)
    if not cv.imwrite(str(dst/'ROTO'/('%04d.png'%(i+1001))),mask):raise IOError('매트 저장 실패')
    if not cv.imwrite(str(dst/'RGBA'/('%04d.png'%(i+1001))),np.dstack((frame,mask)),[cv.IMWRITE_PNG_COMPRESSION,1]):raise IOError('RGBA 저장 실패')
    a=mask[:,:,None]/600
    frame[:]=frame*(1-a)+a*np.array([177,241,74])
    for plane in planes:checker(frame,plane["path"][i])
    row=[i]
    for k,l in enumerate(pts):
     x,y=l['path'][i][0];row.extend([x,y]);p=(round(x),round(y))
     cv.drawMarker(frame,p,(75,230,255),cv.MARKER_CROSS,26,2);cv.putText(frame,str(k+1),(p[0]+9,p[1]-6),0,.55,(75,230,255),2)
    writer.writerow(row);proc.stdin.write(frame.tobytes());progress('매트 · 검토 영상 저장',(i+1)/n)
 finally:
  cap.release();proc.stdin.close();rc=proc.wait()
 if rc:raise IOError('검토 영상 인코딩 실패')
 shutil.copyfile(d/'source.mp4',dst/'plate.mp4')
 (dst/'Import.jsx').write_text((R/'template.jsx').read_text().replace('META',json.dumps([w,h,n,fps])))
 save(dst/'feedback.json',s['notes'])
 job.update(folder=dst.name)
def run(d,s,cmd,data):
 try:
  proxy(d,s)
  if cmd=='track':track(d,s,data['ids'])
  if cmd=='export':export(d,s)
  if cmd=='camera':
   dst=d/('Camera'+time.strftime('%Y%m%d_%H%M%S'));dst.mkdir()
   with open(dst/'solve.log','w') as log:
    proc=sp.Popen([sys.executable,'-B',str(R/'solve.py'),str(d),str(dst)],stdout=log,stderr=log)
    while proc.poll() is None:
     try:progress('COLMAP · 카메라 복원',int((dst/'progress').read_text())/100)
     except (ValueError,OSError):pass
     time.sleep(.5)
   if proc.returncode:raise ValueError('카메라 복원 실패 · '+dst.name+'/solve.log 확인')
   shutil.copy(R/'Blender.py',dst)
   job.update(folder=dst.name)
  if cmd!='init':save(d/'state.json',s)
  job.update(msg='완료',p=100)
 except Exception as e:traceback.print_exc();job.update(error=str(e))
 finally:job.update(busy=False)
def folder(id):
 if not re.fullmatch('[A-Za-z0-9_]+',id):raise ValueError('잘못된 경로')
 return P/id
last=time.monotonic()
class H(BaseHTTPRequestHandler):
 def log_message(self,*a):pass
 def send(self,obj,mime='application/json',code=200):
  b=obj if isinstance(obj,bytes) else json.dumps(obj).encode()
  self.send_response(code);self.send_header('Content-Type',mime);self.send_header('Content-Length',str(len(b)));self.send_header('Cache-Control','no-store');self.end_headers();self.wfile.write(b)
 def do_GET(self):
  global last
  last=time.monotonic()
  u=urlsplit(self.path);q=parse_qs(u.query)
  try:
   d=folder(q.get('id',['empty'])[0]);i=int(q.get('i',['0'])[0])
   if u.path=='/':return self.send((R/'index.html').read_bytes(),'text/html;charset=utf-8')
   if u.path=='/projects':return self.send([x.parent.name for x in P.glob('*/state.json')])
   if u.path=='/job':return self.send(job)
   if u.path=='/full':return self.send((d/'proxy'/('full'+str(i)+'.png')).read_bytes(),'image/png')
   if u.path=='/frame':return self.send((d/'proxy'/(str(i)+'.jpg')).read_bytes(),'image/jpeg')
   if u.path=='/state':
    cam=None;files=sorted(d.glob('Camera*/camera.json'))
    if files:
     v=load(files[-1]);cam=dict(folder=files[-1].parent.name,frames=len(v['frames']),error=round(v['error'],3),count=v['count'],missing=[i for i in range(v['n']) if str(i+1001) not in v['frames']])
    return self.send(dict(camera=cam,s=load(d/'state.json'),projects={p.parent.name:load(p)['name'] for p in P.glob('*/state.json')},versions=sorted([p.parent.name for p in d.glob('V*/state.json')],reverse=True)))
   self.send_error(404)
  except Exception as e:self.send(dict(error=str(e)),code=400)
 def do_POST(self):
  if self.headers.get('X-Studio')!='1' or self.headers.get('Host')!=host:return self.send_error(403)
  try:
   length=int(self.headers['Content-Length'])
   with lock:
    if job['busy']:raise ValueError('진행 중인 작업이 있습니다.')
    if self.path=='/upload':
     d=P/uuid.uuid4().hex[:12];d.mkdir()
     with open(d/'source.mp4','wb') as out:
      while length:
       chunk=self.rfile.read(min(length,1024*1024))
       if not chunk:raise IOError('업로드 중단')
       out.write(chunk);length-=len(chunk)
     try:s=info(d,'새 컷')
     except Exception:shutil.rmtree(d);raise
     save(d/'state.json',s);return self.send(dict(id=d.name))
    data=json.loads(self.rfile.read(length));d=folder(data['id']);cmd=data['cmd'];s=data.get('s')
    if cmd=='outline':return self.send(outline(d,data['i'],data['box'],s))
    if cmd=='floor':return self.send(floor_grid(d,s,data['ids']))
    if cmd=='preset':save(R/'preset.json',data['preset']);return self.send({})
    if cmd=='recall':return self.send(load(R/'preset.json') if (R/'preset.json').exists() else [])
    if cmd=='capture':
     i=int(data['i']);m=matte(s,i);frame=cv.imread(str(d/'proxy'/('full'+str(i)+'.png')))
     frame[m>127]=frame[m>127]*.58+np.array([175,239,74])*.42
     for l in s['layers']:
      if l['type']=='plane':checker(frame,l['path'][i])
      if l['type']=='point':cv.drawMarker(frame,tuple(np.int32(l['path'][i][0])),(75,230,255),cv.MARKER_CROSS,26,2)
     if not cv.imwrite(str(d/('QC_'+str(i+1001)+'.png')),frame):raise IOError('저장 실패')
     return self.send({})
    if cmd=='mask':return self.send(cv.imencode('.png',matte(s,data['i']))[1].tobytes(),'image/png')
    if cmd=='open':sp.Popen(['open',str(d)]);return self.send({})
    if cmd=='restore':
     v=data['version']
     if not re.fullmatch('V[0-9a-f_]+',v):raise ValueError('버전 오류')
     old=load(d/v/'state.json');version(d,s);s=old
    if cmd=='snapshot':version(d,s)
    if cmd in ('init','export','track','camera'):
     job.update(busy=True,p=0,msg='준비 중',folder='',error='')
     threading.Thread(target=run,args=(d,s,cmd,data)).start()
    else:save(d/'state.json',s)
    self.send({})
  except Exception as e:self.send(dict(error=str(e)),code=400)
if __name__=='__main__':
 import fcntl,urllib.request
 latch=open(R/'session.lock','a+')
 try:fcntl.flock(latch,fcntl.LOCK_EX|fcntl.LOCK_NB)
 except BlockingIOError:
  latch.seek(0);url=latch.read().strip()
  if re.fullmatch(r'http://127[.]0[.]0[.]1:[0-9]+',url):sp.Popen(['open',url])
  sys.exit(0)
 P.mkdir(exist_ok=True)
 http=ThreadingHTTPServer(('127.0.0.1',0),H);host='127.0.0.1:'+str(http.server_port)
 url='http://'+host;print(url,flush=True)
 latch.seek(0);latch.truncate();latch.write(url);latch.flush()
 if '--test' not in sys.argv:sp.Popen(['open','-na','Google Chrome','--args','--app='+url,'--window-size=1480,930'])
 http.timeout=5
 while job['busy'] or time.monotonic()-last<240:
  http.handle_request()
