let data=[],meta,names,starts=[]
const types=['아이스바','얼음','귤','대파','아이스크림 컵','큐브','구','원기둥','링','평면','외부 모델'],colors=['#91ebdc','#caf2ff','#ff9024','#a7c951','#f3cc87','#d1fa68','#a9dcf4','#f5ad69','#e49fff','#f2f3f1'],stages=['모델링','라이팅','매치무브','로토','애니메이션'],views=['원본','합성','CG','매트'],T=THREE
function obj(type,x,y,size,r){return {type,x,y,size,r,yaw:20,tilt:9,w:100,color:colors[type],visible:true,front:false,spin:0}}
function init(j){let state={objects:[obj(5,480,270,90,0)],light:{power:j?2:1.45,fill:1.07,dir:42,height:38,tint:'#fff1d7',rough:48},track:{amount:100,x:0,y:0,keys:{}},roto:{use:true,cut:44,soft:2,paint:{}}}
 return state}
let states,j=0,f=0,tab=2,mode=1,sel=0,playing=false,historyStack=[],brush=26,pen=0,drag=null,cache=[],last=0
let ctx=view.getContext('2d'),outputScale=1;const webglTest=document.createElement('canvas')
if(!webglTest.getContext('webgl2')){document.body.insertAdjacentHTML('afterbegin','<p style="padding:30px">WebGL 2를 사용할 수 없습니다. 하드웨어 가속을 켠 Chrome에서 이 파일을 다시 여세요.</p>');throw Error('WebGL 2 required')}
const S=()=>states[j],O=()=>S().objects[sel],scene=new T.Scene(),cam=new T.OrthographicCamera(0,960,540,0,.1,3000),renderer=new T.WebGLRenderer({alpha:true,antialias:true,preserveDrawingBuffer:true})
renderer.setSize(960,540);cam.position.z=4000;cam.far=8000;cam.updateProjectionMatrix()
let sun=new T.DirectionalLight(),sky=new T.HemisphereLight(0xffffff,0xada39c),group=new T.Group()
scene.add(sun,sky,group)
// Project-local asset library. Source bytes persist separately from the undoable scene state.
let library=new Map(),matSlot=0,partSlot=0,solo=false,orbit={x:0,y:0,zoom:1},orbitDrag=null
const modelExtensions=/\.(glb|gltf|obj|fbx|stl)$/i
const modelName=o=>library.get(o.asset)?.name||types[o.type]
const texExt=/\.(png|jpe?g|webp)$/i
const fillLight=new T.DirectionalLight(),rimLight=new T.DirectionalLight()
scene.add(fillLight,rimLight)
const lookCam=new T.PerspectiveCamera(36,16/9,.1,40)
lookCam.position.z=2.25
const lightDefaults={exposure:0,tone:0,envPower:1,envYaw:0,envPitch:0,envRoll:0,ambientTint:'#ffffff',groundTint:'#ada39c',fillPower:0,fillYaw:-66,fillPitch:10,fillColor:'#c5dfff',rimPower:0,rimYaw:142,rimPitch:26,rimColor:'#ffe0ae',shadow:0,blur:12,sx:10,sy:20}
const objectDefaults={z:0,h:100,depth:100,px:0,py:0,pz:0}
function defaults(){S().light.softCG??=0;S().track.lift??=65;S().light.floorAlpha??=0;S().light.floorSoft??=3;for(let o of S().objects)o.range??=100;Object.assign(S().light,{...lightDefaults,...S().light});for(let o of S().objects){Object.assign(o,{...objectDefaults,...o});o.mats??={};o.parts??={}}}
function studioLight(){
 let L=S().light,E=library.get(L.env)?.texture||null
 scene.environment=E;scene.environmentIntensity=L.envPower
 scene.environmentRotation.set(L.envPitch*rad,L.envYaw*rad,L.envRoll*rad,'YXZ')
 for(let g of group.children)for(let item of g.userData.slots){
  let m=item.a
  if(!m.isMeshStandardMaterial)continue
  const reflected=E||((locked()&&m.metalness>.2)?plateReflection():null)
  if(m.envMap!==reflected){m.envMap=reflected;m.needsUpdate=true}
  m.envMapRotation.copy(scene.environmentRotation);m.envMapIntensity=(item.envValue??1)*L.envPower*(E?1:2.4)
 }
 scene.background=null
 renderer.toneMapping=[T.NoToneMapping,T.ACESFilmicToneMapping,T.AgXToneMapping,T.NeutralToneMapping,T.LinearToneMapping][L.tone]||T.NoToneMapping
 renderer.toneMappingExposure=2**L.exposure
 function aim(light,power,col,yaw,pitch){let x=yaw*rad,y=pitch*rad;light.color.set(col);light.intensity=power;light.position.set(Math.sin(x)*Math.cos(y),Math.sin(y),Math.cos(x)*Math.cos(y))}
 aim(sun,L.power,L.tint,L.dir,L.height);aim(fillLight,L.fillPower,L.fillColor,L.fillYaw,L.fillPitch);aim(rimLight,L.rimPower,L.rimColor,L.rimYaw,L.rimPitch)
 sky.intensity=L.fill;sky.color.set(L.ambientTint);sky.groundColor.set(L.groundTint)
}
async function parseAsset(kind,files){
 const main=kind==='model'?files.find(a=>modelExtensions.test(a.name)):files[0]
 if(!main)throw Error('모델 파일을 선택하세요.')
 let name=main.name,ext=name.split('.').pop().toLowerCase(),asset={kind,files,name}
 let urls=[],manager=new T.LoadingManager(),missing=new Set(),url=file=>{let u=URL.createObjectURL(file);urls.push(u);return u}
 let pending=0,complete,originalStart=manager.itemStart,originalEnd=manager.itemEnd
 manager.itemStart=(...a)=>{pending++;originalStart(...a)}
 manager.itemEnd=(...a)=>{originalEnd(...a);if(!--pending&&complete)complete()}
 manager.setURLModifier(u=>{
  if(/^(blob:|data:)/i.test(u))return u
  let base=decodeURIComponent(u.split(/[\\/]/).pop()).toLowerCase(),file=files.find(f=>f.name.toLowerCase()===base)
  if(file)return url(file)
  missing.add(base);return blank
 })
 try{
 if(kind==='env'||kind==='image'||kind==='texture'){
  let texture
  if(kind==='env'&&ext==='hdr')texture=await new T.RGBELoader(manager).loadAsync(url(main))
  else if(kind==='env'&&ext==='exr')texture=await new T.EXRLoader(manager).loadAsync(url(main))
  else if(texExt.test(name)){texture=await new T.TextureLoader(manager).loadAsync(url(main));texture.colorSpace=T.SRGBColorSpace}
  else throw Error('지원하지 않는 이미지 형식입니다.')
  if(kind==='env'){texture.mapping=T.EquirectangularReflectionMapping;texture.needsUpdate=true}
  asset.texture=texture
  let {width,height}=texture.image
  if(width>renderer.capabilities.maxTextureSize||height>renderer.capabilities.maxTextureSize)throw Error('GPU 텍스처 한도를 넘었습니다. 해상도를 낮춰 주세요.')
  asset.info=width+' × '+height+' · '+ext.toUpperCase()
  if(kind==='texture')return asset
  if(kind==='env'){
   let sample=makeCanvas(300,86),img=texture.image
   if(img.data){
    let frame=sample.createImageData(300,86),channels=img.data.length/width/height
    for(let i=0;i<300*86;i++){
     let n=(Math.floor(i%300/300*width)+width*Math.floor(Math.floor(i/300)/86*height))*channels
     for(let k=0;k<3;k++){let v=img.data[n+k];if(texture.type===T.HalfFloatType)v=T.DataUtils.fromHalfFloat(v);frame.data[i*4+k]=255*(Math.max(0,v)/(1+Math.max(0,v)))**.4545}
     frame.data[i*4+3]=255
    }
    sample.putImageData(frame,0,0)
   }else sample.drawImage(img,0,0,300,86)
   asset.preview=sample.canvas.toDataURL('image/jpeg')
   return asset
  }
  let max=Math.max(width,height)
  asset.root=new T.Mesh(new T.PlaneGeometry(width/max,height/max),new T.MeshBasicMaterial({map:texture,transparent:true,side:T.DoubleSide,toneMapped:false}))
 }else{
  let root,buf=await main.arrayBuffer()
  if(ext==='glb'||ext==='gltf')root=(await new T.GLTFLoader(manager).parseAsync(buf,'')).scene
  if(ext==='fbx')root=new T.FBXLoader(manager).parse(buf,'')
  if(ext==='obj'){
   let loader=new T.OBJLoader(manager),mtl=files.find(f=>/\.mtl$/i.test(f.name))
   if(mtl){let materials=new T.MTLLoader(manager).parse(await mtl.text(),'');materials.preload();loader.setMaterials(materials)}
   root=loader.parse(new TextDecoder().decode(buf))
  }
  if(ext==='stl'){let geo=new T.STLLoader(manager).parse(buf);root=new T.Mesh(geo,new T.MeshStandardMaterial({color:0xe0e2e5}))}
  if(pending)await new Promise(r=>complete=r)
  if(!root)throw Error('장면을 찾을 수 없습니다.')
  let count=0,tri=0,lights=[]
  root.traverse(m=>{if(m.isLight)lights.push(m);if(m.isMesh){count++;tri+=Math.floor((m.geometry.index||m.geometry.attributes.position).count/3);if(!m.geometry.attributes.normal)m.geometry.computeVertexNormals()}})
  for(let l of lights)l.removeFromParent()
  if(!count)throw Error('표시할 메시가 없습니다.')
  let box=new T.Box3().setFromObject(root,true),size=box.getSize(new T.Vector3()),center=box.getCenter(new T.Vector3()),side=Math.max(size.x,size.y,size.z)
  if(!Number.isFinite(side)||!side)throw Error('모델 크기를 확인할 수 없습니다.')
  let wrapper=new T.Group();wrapper.scale.setScalar(1/side);wrapper.position.copy(center).multiplyScalar(-1/side);wrapper.add(root)
  asset.root=wrapper;asset.info=count+' 메시 · '+tri.toLocaleString()+' tris'
 }
 if(missing.size)asset.warning='누락된 파일 '+[...missing].join(', ').slice(0,160)
 return asset
 }finally{urls.forEach(u=>URL.revokeObjectURL(u))}
}
function releaseLibrary(){unlink();
 for(let a of library.values()){
  a.texture?.dispose()
  a.root?.traverse(m=>{m.geometry?.dispose();if(m.material)for(let mat of [m.material].flat()){for(let v of Object.values(mat))if(v?.isTexture)v.dispose();mat.dispose()}})
 }
 library=new Map()
}
function putModel(id){
 let a=library.get(id),p=positionFromMouse(atCenter,{range:100})
 remember()
 let o=obj(10,p.x,p.y,198,0);Object.assign(o,{asset:id,tilt:0,yaw:0,color:'#ffffff'})
 sel=S().objects.push(o)-1;matSlot=partSlot=0;refresh()
}
function putEnv(id){
 remember();S().light.env=id||null
 if(id&&S().light.tone===0)S().light.tone=1
 ui();draw()
}
async function chooseAsset(input,kind){
 let files=[...input.files];input.value=''
 if(!files.length)return
 if(kind==='model'&&files.filter(f=>modelExtensions.test(f.name)).length!==1)return alert('모델 1개와 필요한 텍스처, MTL, BIN 파일만 함께 선택하세요.')
 files=files.filter(f=>kind!=='model'||modelExtensions.test(f.name)||/\.(mtl|bin|png|jpe?g|webp)$/i.test(f.name))
 await job(async()=>{
  await progress('에셋 불러오기',0,1)
  let a
  try{a=await parseAsset(kind,files)}catch(e){console.error(e);throw Error('불러오기 실패 · '+String(e.message||e).slice(0,180)+'\n압축되지 않은 GLB 또는 단일 레이어 HDR / EXR을 권장합니다.')}
  if(a.warning&&!confirm(a.warning+'\n텍스처 없이 계속할까요?'))return
  let id=crypto.randomUUID();library.set(id,a)
  if(kind==='texture'){remember();(O().mats[matSlot]??={})[textureSlot]=id;applySurface(group.children[sel],O());ui();draw()}
  else if(kind==='env')putEnv(id);else putModel(id)
 },false)
}
async function saveAssets(archive){
 let assets=[]
 for(let [id,a] of library){
  let entry={id,kind:a.kind,files:[]}
  for(let [i,f] of a.files.entries()){
   archive.file('library/'+id+'/'+i,await f.arrayBuffer())
   entry.files.push({name:f.name,type:f.type})
  }
  assets.push(entry)
 }
 return assets
}
async function readAssets(z,assets){
 let lib=new Map()
 for(let entry of assets||[]){
  if(!['env','image','model','texture'].includes(entry.kind)||!/^[-a-f0-9]{36}$/.test(entry.id))throw Error('에셋 형식 오류')
  await progress('모델과 환경맵 복원',lib.size,assets.length)
  let files=[]
  for(let [i,f] of entry.files.entries())files.push(new File([await z.file('library/'+entry.id+'/'+i).async('arraybuffer')],f.name,{type:f.type}))
  lib.set(entry.id,await parseAsset(entry.kind,files))
 }
 return lib
}
function setupRoot(root,o){
 let slots=[],parts=[],seen=new Map()
 root.traverse(m=>{
  if(!m.isMesh)return
  parts.push(m)
  function convert(old){
   if(seen.has(old))return seen.get(old)
   let a=old
   if(o.asset&&library.get(o.asset)?.kind==='model'&&!old.isMeshStandardMaterial){
    a=new T.MeshStandardMaterial({roughness:.55,color:old.color||0xffffff,map:old.map||null,transparent:old.transparent,opacity:old.opacity,side:old.side,vertexColors:old.vertexColors,normalMap:old.normalMap||null})
    a.name=old.name
   }else if(o.asset)a=old.clone()
   seen.set(old,a)
   slots.push({a,ids:{},original:Object.fromEntries(Object.keys(channels).map(key=>[key,a[key]])),base:{baseColor:'#'+a.color.getHexString(),roughness:a.roughness??.5,metalness:a.metalness??0,opacity:a.opacity,env:a.envMapIntensity??1,emission:'#'+(a.emissive?.getHexString()||'000000'),glow:a.emissiveIntensity??1,normal:a.normalScale?.x??1,double:a.side===T.DoubleSide,wire:false},side:a.side,transparent:a.transparent,normalY:a.normalScale?.y??1})
   return a
  }
  m.material=Array.isArray(m.material)?m.material.map(convert):convert(m.material)
 })
 root.userData={slots,parts,external:!!o.asset};applySurface(root,o)
}
function applySurface(root,o){
 let {slots,parts}=root.userData
 parts.forEach((m,i)=>{m.visible=o.parts[i]!==false})
 slots.forEach(({a,base,side,transparent,normalY},i)=>{
  let v={...base,...o.mats[i]};slots[i].envValue=v.env;applyMaps(slots[i],v,o)
  a.color.set(v.baseColor);a.roughness=v.roughness;a.metalness=v.metalness;a.opacity=v.opacity;a.envMapIntensity=v.env
  a.emissive?.set(v.emission);a.emissiveIntensity=v.glow;a.normalScale?.set(v.normal,Math.sign(normalY)*v.normal)
  let next=v.double?T.DoubleSide:side===T.DoubleSide?T.FrontSide:side,alpha=transparent||v.opacity<1
  if(a.side!==next||a.transparent!==alpha||a.wireframe!==v.wire){a.side=next;a.transparent=alpha;a.wireframe=v.wire;a.needsUpdate=true}
 })
}
function disposeGroup(){
 for(let g of group.children){
  if(!g.userData.external)g.traverse(m=>m.geometry?.dispose())
  g.userData.slots?.forEach(s=>{for(let k in s.ids)if(s.ids[k])s.a[k]?.dispose();s.a.dispose()})
 }
 group.clear()
}
function lookPreview(){
 let g=group.children[sel],o=animated(O()),L=S().light
 group.children.forEach(m=>m.visible=m===g)
 g.position.set(0,0,0);g.scale.set(o.w/100,o.h/100,o.depth/100).multiplyScalar(orbit.zoom)
 g.rotation.set(orbit.x+o.tilt*rad,orbit.y+o.yaw*rad,-(o.r+o.spin*f/fps())*rad,'YXZ')
 if(scene.environment){
  scene.background=scene.environment;scene.backgroundRotation.copy(scene.environmentRotation);scene.backgroundIntensity=L.envPower;scene.backgroundBlurriness=.2
 }else scene.background=new T.Color(0x26282e)
 renderer.render(scene,lookCam);ctx.drawImage(renderer.domElement,0,0,960,540);scene.background=null
 ctx.fillStyle='#101114cc';ctx.fillRect(13,13,356,31);ctx.fillStyle='#f3f4f6';ctx.font='13px system-ui';ctx.fillText('3D 검사　·　드래그 회전 / 휠 확대　·　출력에는 미반영',24,34)
}
function soloView(){play(false);solo=!solo;orbit={x:0,y:0,zoom:1};ui();draw()}
view.addEventListener('wheel',e=>{if(!solo)return;e.preventDefault();orbit.zoom=clamp(orbit.zoom*Math.exp(-e.deltaY*.002),.15,6);draw()},{passive:false})
const uiOpt=(s,i,match)=>'<option value="'+escapeText(String(i))+'" '+(match===i?'selected':'')+'>'+escapeText(String(s))+'</option>'
const optionList=(items,selected)=>items.map((s,i)=>uiOpt(s,i,selected)).join('')
function fieldGroup(title,body,expanded=true){return '<details class=fold '+(expanded?'open':'')+' ontoggle="folds[this.dataset.id]=this.open" data-id="'+title+'"><summary>'+title+'</summary><div>'+body+'</div></details>'}
let folds={}
function uiFolds(){for(let a of panel.querySelectorAll('.fold'))if(a.dataset.id in folds)a.open=folds[a.dataset.id]}
function slot(){return group.children[sel]?.userData.slots[matSlot]}
function readV(path){
 let [t,k]=path.split('.')
 return t==='o'?O()[k]:t==='l'?S().light[k]:O().mats[matSlot]?.[k]??slot().base[k]
}
function adjust(path,v){
 let [t,k]=path.split('.');dirty=true;if(tab===2&&k==='range'&&previewMode!=='final'){previewMode='final';mode=1;panel.querySelectorAll('.compareBtns button').forEach((b,i)=>b.classList.toggle('on',i===2))}
 if(t==='o')O()[k]=v
 if(t==='l'){
  S().light[k]=v
  if(k==='rough')build()
  if(k==='exposure'&&S().light.tone===0){S().light.tone=4;document.getElementById('toneSelect').value=4}
 }
 if(t==='m'){(O().mats[matSlot]??={})[k]=v;applySurface(group.children[sel],O())}
 draw()
}
function numeric(path,n,min,max,step=1){
 let v=round(readV(path),3)
 return '<label class=channel>'+n+'<input type=number aria-label="'+n+'" min="'+min+'" max="'+max+'" step="'+step+'" value="'+v+'" onchange="remember();this.value=clamp(+this.value,+this.min,+this.max);this.nextSibling.value=this.value;adjust(\''+path+'\',+this.value)"><input type=range min="'+min+'" max="'+max+'" step="'+step+'" value="'+v+'" onpointerdown="remember()" oninput="this.previousSibling.value=this.value;adjust(\''+path+'\',+this.value)"></label>'
}
function tint(path,n){return '<label class=swatch>'+n+'<input type=color value="'+readV(path)+'" onpointerdown="remember()" oninput="adjust(\''+path+'\',this.value)"></label>'}
function mark(path,n){return '<label><input type=checkbox '+(readV(path)?'checked':'')+' onchange="remember();adjust(\''+path+'\',this.checked)"> '+n+'</label>'}
function libraryOptions(env,choice){return [...library].filter(([k,v])=>v.kind!=='texture'&&(v.kind==='env')===env).map(([id,a])=>uiOpt(a.name,id,choice)).join('')}
function materialUI(o,slots){
 if(!slots.length)return ''
 let b='<select class=wide onchange="matSlot=+this.value;ui()">'+optionList(slots.map(({a},i)=>(i+1)+' · '+(a.name||'Material '+(i+1))),matSlot)+'</select>'
 b+=tint('m.baseColor','기본 색상 · 텍스처 곱')+numeric('m.opacity','불투명도',0,1,.01)
 if(!slot().a.isMeshBasicMaterial){
  b+=numeric('m.roughness','거칠기',0,1,.01)+numeric('m.metalness','금속성',0,1,.01)+numeric('m.env','환경 반사',0,5,.01)
  if(slot().a.normalMap)b+=numeric('m.normal','노멀 강도',0,5,.01)
  b+=tint('m.emission','발광 색상')+numeric('m.glow','발광 강도',0,25,.05)
 }
 b+='<div class=checks>'+mark('m.double','양면')+mark('m.wire','와이어')+btn('재질 복원',false,'remember();delete O().mats[matSlot];applySurface(group.children[sel],O());ui();draw()')+'</div>'
 return fieldGroup('재질 · PBR',b)+(slot().a.isMeshBasicMaterial?'':channelUI(o))
}
function modelUI(){
 let o=O(),{slots,parts}=group.children[sel].userData,a=library.get(o.asset)
 if(!slots[matSlot])matSlot=0
 if(!parts[partSlot])partSlot=0
 let html='<div class=trackTools>'+btn('＋ 3D 모델',false,'modelInput.click()')+btn('＋ 이미지',false,'imageInput.click()')+'</div><p class=hint>GLB · glTF · OBJ · FBX · STL　/　PNG · JPG<br>외부 텍스처와 MTL, BIN은 모델과 함께 선택하세요.</p>'
 let opts=libraryOptions(false,'')
 if(opts)html+='<select class=wide onchange="if(this.value)putModel(this.value)"><option value="">에셋 라이브러리에서 추가</option>'+opts+'</select>'
 html+='<div class="row compact"><select style="flex:1" id=kind>'+optionList(types.slice(0,10),5)+'</select>'+btn('기본형 추가',false,'add(false)')+'</div><hr>'
 html+='<div class=row><select style="flex:1" onchange="sel=+this.value;matSlot=partSlot=0;ui();draw()">'+optionList(S().objects.map((s,i)=>(i+1)+'　'+modelName(s)),sel)+'</select>'+btn('복제',false,'add(true)')+btn('삭제',false,'removeObj()')+'</div>'
 if(a)html+='<p class=hint>'+escapeText(a.info)+(a.warning?' · '+escapeText(a.warning):'')+'</p>'
 html+='<div class=checks style="margin-top:8px">'+mark('o.visible','표시')+mark('o.front','인물 앞')+btn('중앙 정렬',false,'centerModel()')+'</div>'
 let n=numeric
 html+=fieldGroup('위치 · 회전 · 크기',n('o.x','위치 X',-1920,2880,.1)+n('o.y','위치 Y',-1080,1620,.1)+(locked()?n('o.range','거리 Z %',12,500,.1):n('o.z','깊이 Z',-900,900,.1))+n('o.size','크기 px',1,1600,.1)+n('o.tilt','회전 X °',-360,360,.1)+n('o.yaw','회전 Y °',-360,360,.1)+n('o.r','화면 회전 °',-360,360,.1)+n('o.spin','자동 °/초',-360,360,.1)+'<p class=hint>첫 프레임 기준 좌표입니다. 3D 모드의 거리 Z는 첫 프레임의 크기를 유지하며 카메라와의 거리를 바꿉니다. 2D 모드에서는 겹침 순서만 바뀝니다.</p>')
 html+=fieldGroup('축별 비율 · 피벗',n('o.w','너비 %',1,400,.1)+n('o.h','높이 %',1,400,.1)+n('o.depth','깊이 %',1,400,.1)+n('o.px','피벗 X %',-100,100,.1)+n('o.py','피벗 Y %',-100,100,.1)+n('o.pz','피벗 Z %',-100,100,.1),false)
 if(parts.length>1)html+=fieldGroup('메시 표시 · '+parts.length,'<div class=row><select style="flex:1" onchange="partSlot=+this.value;ui()">'+optionList(parts.map((m,i)=>(o.parts[i]===false?'○ ':'● ')+(i+1)+' · '+(m.name||'Mesh')),partSlot)+'</select>'+btn(o.parts[partSlot]===false?'표시':'숨김',false,'remember();O().parts[partSlot]=O().parts[partSlot]===false;applySurface(group.children[sel],O());ui();draw()')+'</div>')
 return html+materialUI(o,slots)
}
function centerModel(){
 if(tab===2){mode=1;previewMode='final'}remember();let p=positionFromMouse(atCenter),delta=pose(O())
 O().x=p.x-delta.x;O().y=p.y-delta.y;ui();draw()
}
function lightingUI(){
 let L=S().light,a=library.get(L.env),n=numeric
 let html='<div class=trackTools>'+btn('＋ HDRI 불러오기',false,'envInput.click()')+btn('조명 복사',false,'copyLighting()')+'</div><p class=hint>360° 등거리 원통 투영 · HDR / EXR / JPG / PNG</p>'
 let opts=libraryOptions(true,L.env)
 if(opts)html+='<select class=wide onchange="putEnv(this.value)"><option value="">환경맵 끄기</option>'+opts+'</select>'
 if(a)html+='<img class=pano src="'+a.preview+'"><small>'+escapeText(a.info)+'</small>'+n('l.envPower','HDRI 세기',0,10,.01)+n('l.envYaw','방위각 °',-180,180,.1)+n('l.envPitch','상하 °',-180,180,.1)+n('l.envRoll','롤 °',-180,180,.1)
 html+=n('l.softCG','합성 블러 px',0,4,.05)
 html+=fieldGroup('톤 매핑 · CG 노출','<select id=toneSelect class=wide onchange="remember();adjust(\'l.tone\',+this.value)">'+optionList(['없음 · 노출 미적용','ACES Filmic','AgX','Neutral','Linear'],L.tone)+'</select>'+n('l.exposure','노출 EV',-8,8,.05)+'<p class=hint>원본 영상은 그대로 유지합니다. 노출 조절 시 톤 매핑이 꺼져 있으면 Linear로 전환됩니다.</p>')
 function light(title,col,power,yaw,pitch,open){return fieldGroup(title,tint('l.'+col,'광원 색상')+n('l.'+power,'광량',0,20,.01)+n('l.'+yaw,'방위각 °',-180,180,.1)+n('l.'+pitch,'고도 °',-90,90,.1),open)}
 html+=light('주광 · Key','tint','power','dir','height',true)+light('보조광 · Fill','fillColor','fillPower','fillYaw','fillPitch',false)+light('윤곽광 · Rim','rimColor','rimPower','rimYaw','rimPitch',false)
 html+=fieldGroup('반구광 · Ambient',n('l.fill','세기',0,6,.01)+tint('l.ambientTint','하늘 색상')+tint('l.groundTint','바닥 색상'),false)
 if(locked())html+=fieldGroup('바닥 투영 그림자',n('l.floorAlpha','농도',0,1,.01)+n('l.floorSoft','블러 px',0,24,.1)+'<p class=hint>주광 방향을 따라 모델의 실루엣을 바닥에 투영합니다. 합성 화면에만 적용됩니다.</p>')
 html+=fieldGroup('합성 그림자 · 2D',n('l.shadow','불투명도',0,1,.01)+n('l.blur','블러 px',0,64,.5)+n('l.sx','가로 px',-240,240)+n('l.sy','세로 px',-240,240)+'<p class=hint>소품 알파를 기준으로 화면에 그림자를 합성합니다.</p>',false)
 return html
}
function copyLighting(){
 if(states.length<2)return alert('컷이 두 개 이상일 때 다른 컷으로 조명을 복사할 수 있습니다.')
 if(!confirm('이 컷의 조명으로 다른 모든 컷의 조명 설정을 교체할까요?'))return
 dirty=true;for(let s of states)if(s!==S())s.light=structuredClone(S().light)
}

const generated=new Map()
function textureFor(kind){
 if(generated.has(kind))return generated.get(kind)
 const N=512,u=makeCanvas(N,N),px=u.createImageData(N,N),d=px.data
 let seed=27981
 const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
 for(let y=0;y<N;y++)for(let x=0;x<N;x++){
  let i=(y*N+x)*4
  let v=193+60*random()+14*Math.sin(.085*x+Math.sin(y*.05))*Math.sin(.134*y)+8*Math.cos(.17*y-.048*x)
  if(kind==='ice')v=207+45*random()+Math.sin(x*.076+y*.04+Math.sin(y*.021))*18
  if(kind==='rind')v=180+75*random()
  d[i]=d[i+1]=d[i+2]=v;d[i+3]=255
 }
 u.putImageData(px,0,0)
 if(kind==='lid'){
  u.fillStyle='#d5e8ec';u.fillRect(0,0,N,N)
  u.strokeStyle='#9b4228';u.lineWidth=12;u.beginPath();u.arc(256,256,229,0,2*Math.PI);u.stroke()
  u.fillStyle='#942c1f';u.font='italic 900 115px Arial';u.textAlign='center';u.fillText('ICE',256,283)
  u.font='bold 40px Arial';u.fillText('CREAM  SODA',256,341)
  u.fillStyle='#bd6734';u.beginPath();u.arc(256,120,37,0,2*Math.PI);u.fill()
 }
 let tex=new T.CanvasTexture(u.canvas);tex.wrapS=tex.wrapT=T.RepeatWrapping
 tex.colorSpace=T.SRGBColorSpace
 generated.set(kind,tex);return tex
}
function finishProp(o,root){
 if(o.asset||meta[j]?.preset===undefined)return
 const each=root.children
 function grain(m,kind,rough,strength){
  let t=textureFor(kind),a=m.material;a.map=t;a.bumpMap=t;a.bumpScale=strength;a.roughness=rough
 }
 if(o.type===0){
  grain(each[0],'ice',.44,.011)
  for(let m of each.slice(2))grain(m,'ice',.48,.006)
  let drops=new T.InstancedMesh(new T.SphereGeometry(1,6,5),new T.MeshStandardMaterial({color:0xdffafb,transparent:true,opacity:.44,roughness:.15}),64)
  for(let k=0;k<64;k++){
   let s=.002+.007*((k*63.818)%1)
   drops.setMatrixAt(k,new T.Matrix4().makeScale(s,s*1.3,s).setPosition(((k*41.1749)%1-.5)*.38,((k*17.739)%1-.5)*.639+.12,.12))
  }
  root.add(drops)
 }
 if(o.type===1){grain(each[0],'ice',.16,.024);each[0].material.opacity=.64;each[0].material.metalness=.32}
 if(o.type===2){grain(each[0],'rind',.54,.012);each[0].material.color.set('#ff9422')}
 if(o.type===4){
  each[1].material.map=textureFor('lid')
  each[1].material.roughness=.36
 }
}
function plateReflection(){
 if(meta[j]?.preset===undefined||!cache[0]?.[0].naturalWidth)return null
 if(meta[j]._reflection)return meta[j]._reflection
 let env=makeCanvas(1024,512),im=cache[0][0]
 env.drawImage(im,0,0,512,512);env.translate(1024,0);env.scale(-1,1);env.drawImage(im,0,0,512,512)
 let tex=new T.CanvasTexture(env.canvas);tex.mapping=T.EquirectangularReflectionMapping;tex.colorSpace=T.SRGBColorSpace
 Object.defineProperty(meta[j],'_reflection',{value:tex,configurable:true,enumerable:false})
 return tex
}

function build(){
 defaults();disposeGroup()
 for(let o of S().objects){
 let root=new T.Group(),pivot=new T.Group()
 group.add(pivot);pivot.add(root)
 if(o.asset)root.add(T.clone(library.get(o.asset).root))
 function mesh(g,col,y=0,x=0,z=0,opacity=1){let a=new T.Mesh(g,new T.MeshStandardMaterial({color:col,transparent:opacity<1,opacity,roughness:S().light.rough/100}));a.position.set(x,y,z);root.add(a);return a}
 const cyl=(a,b,h,...args)=>mesh(new T.CylinderGeometry(a,b,h,40),...args),ball=(r,...args)=>mesh(new T.SphereGeometry(r,36,24),...args),c=o.color
 function block(w,h,d,r,...args){let path=new T.Shape();let x=w/2-r,y=h/2-r;path.moveTo(-x,-h/2);path.lineTo(x,-h/2);path.absarc(x,-y,r,-Math.PI/2,0);path.absarc(x,y,r,0,Math.PI/2);path.absarc(-x,y,r,Math.PI/2,Math.PI);path.absarc(-x,-y,r,Math.PI,1.5*Math.PI);let g=new T.ExtrudeGeometry(path,{depth:d,bevelSize:r*.35,bevelThickness:r*.35,bevelSegments:5});g.center();return mesh(g,...args)}
 if(o.type===0){block(.41,.71,.18,.086,c,.12);block(.08,.36,.032,.038,'#e3b479',-.318);for(let x of [-.104,0,.104])block(.044,.5,.021,.02,c,.12,x,.12)}
 if(o.type===1){block(.86,.88,.77,.14,c,0,0,0,.51);for(let k=1;k<13;k++)ball(.013+k%4*.009,'white',.32*Math.sin(k*5),.34*Math.cos(k*2),.33,.6)}
 if(o.type===2){ball(.5,c).scale.y=.91;cyl(.087,.12,.07,'#64712e',.45);ball(.19,'#64923d',.47,.17).scale.set(1,.23,.53)}
 if(o.type===3){cyl(.047,.032,.54,'#f4efdc',-.23);for(let k=-1;k<=1;k++)cyl(.026,.034,.52,k?c:'#498737',.24,k*.045).rotation.z=-k*.18}
 if(o.type===5)block(.94,.94,.94,.045,c)
 if(o.type===6)ball(.5,c)
 if(o.type===7)cyl(.43,.43,1,c)
 if(o.type===8)mesh(new T.TorusGeometry(.4,.10,24,72),c)
 if(o.type===9)mesh(new T.BoxGeometry(1,.65,.02),c)
 if(o.type===4){cyl(.48,.36,.65,c);cyl(.5,.5,.085,'#f6eaca',.34);cyl(.465,.425,.22,'#b4472b',.08);cyl(.412,.41,.04,'#fcf4dc',-.17)}
 finishProp(o,root);setupRoot(pivot,o)
 }}
function surface(){let a=document.createElement('canvas');a.width=960;a.height=540;return a.getContext('2d',{willReadFrequently:true})}
let cg=surface();const mat=surface(),tmp=surface()
function mask(){
 let r=S().roto;tmp.drawImage(cache[f][1],0,0,960,540);let p=tmp.getImageData(0,0,960,540),d=p.data
 for(let i=0;i<d.length;i+=4){d[i+3]=(d[i]-r.cut*2.55)*3+128;d[i]=d[i+1]=d[i+2]=255}
 tmp.putImageData(p,0,0)
 for(let [v,b,x,y,X,Y] of r.paint[f]||[]){tmp.globalCompositeOperation=v===1?'source-over':'destination-out';tmp.strokeStyle='white';tmp.lineCap='round';tmp.lineWidth=b;tmp.beginPath();tmp.moveTo(x,y);tmp.lineTo(X,Y);tmp.stroke()}
 tmp.globalCompositeOperation='source-over';mat.clearRect(0,0,960,540);mat.filter='blur('+r.soft+'px)';mat.drawImage(tmp.canvas,0,0);mat.filter='none'
}
function offset(i=f){let keys=S().track.keys,a=Object.keys(keys).map(Number).sort((a,b)=>a-b);if(!a.length)return [0,0];let l=a.filter(x=>x<=i).pop()??a[0],r=a.find(x=>x>=i)??a.at(-1);return keys[l].map((v,k)=>v+(keys[r][k]-v)*(i-l)/(r-l||1))}
function transform(){return corrected(f)}
const rad=Math.PI/180
// Distances are relative to the reference Z plane. OpenCV camera axes to Three.js.

const spatial=()=>meta[j]?.spatial
const locked=()=>!!spatial()&&S().track.space!==false
const V=(x,y,z)=>new T.Vector3(x,y,z)
const threeV=a=>V(a[0],-a[1],-a[2])
const frustum=new T.PerspectiveCamera(48,960/540,.003,500)
const keyShadow=new T.MeshBasicMaterial({color:0x140e19,side:T.DoubleSide})
let pin=false,showFloor=false,showCloud=false,showPath=true,renderView='final',currentRig
function worldSetup(i=f,style='final'){
 let c=spatial(),q=c.poses[i],t=S().track,amt=style==='off'?0:style==='raw'?1:t.amount/100
 let w=threeV(q),ang=w.length(),rot=new T.Quaternion()
 if(ang>1e-8)rot.setFromAxisAngle(w.normalize(),ang*amt)
 let [u,v]=offset(i),center=threeV(q.slice(3)).multiplyScalar(amt)
 return {rot,center,dx:style==='final'?u+t.x:0,dy:style==='final'?v+t.y:0,F:c.focal,k:c.k||0}
}
function rayAt(x,y,c=spatial()){
 let u=(x-480)/c.focal,v=(270-y)/c.focal,s=1-(c.k||0)*(u*u+v*v)
 return V(u*s,v*s,-1)
}
function distanceOf(o){return (o.range??100)/100}
function positionOf(o){return rayAt(o.x,o.y).multiplyScalar(distanceOf(o))}
function projectPoint(p,rig){
 let q=p.clone().sub(rig.center).applyQuaternion(rig.rot),d=-q.z
 let u=q.x/d,v=-q.y/d,r=1+rig.k*Math.min(1.5,u*u+v*v)
 return {x:480+rig.dx+u*rig.F*r,y:270+rig.dy+v*rig.F*r,d}
}
function pixelProject(o,rig){
 let p=projectPoint(positionOf(o),rig);p.scale=distanceOf(o)/p.d
 return p
}
function groundInfo(point){
 let n=threeV(spatial().plane),norm=n.length(),height=1-n.dot(point)
 return {foot:point.clone().addScaledVector(n,height/(norm*norm)),height,down:n.normalize(),H:1/norm}
}
function firstCoordinates(q){
 let F=spatial().focal,u=q.x/-q.z,v=q.y/-q.z,k=spatial().k||0
 let s=1+k*(u*u+v*v)
 return {x:480+u*s*F,y:270-v*s*F}
}
function positionFromMouse(p,o=O(),i=f){
 if(!locked())return corrected(i).inverse().transformPoint(p)
 let rig=worldSetup(i),dir=rayAt(p.x-rig.dx,p.y-rig.dy).applyQuaternion(rig.rot.clone().invert())
 return firstCoordinates(rig.center.addScaledVector(dir,(-distanceOf(o)-rig.center.z)/dir.z))
}
function screenObject(o,M,i=f){
 if(!locked())return {...project2D(M,o),scale:Math.hypot(M.a,M.b)}
 return pixelProject(o,worldSetup(i))
}
function project2D(m,o){let p=m.transformPoint({x:o.x,y:o.y});return {x:p.x,y:p.y}}
function makeLens(rig,crop=full){
 let [x,y,w,h]=crop
 frustum.fov=2*Math.atan(270/rig.F)/rad
 frustum.position.copy(rig.center);frustum.quaternion.copy(rig.rot).invert()
 frustum.setViewOffset(960,540,x-rig.dx,y-rig.dy,w,h)
 frustum.updateProjectionMatrix();frustum.updateMatrixWorld(true)
 return frustum
}
function lensFor(other,crop=false){
 if(!locked())return other
 return makeLens(currentRig,crop?meta[j].rect:full)
}
function place3D(front,only){
 let seen=false
 group.children.forEach((g,k)=>{
  const o=animated(S().objects[k]),p=positionOf(o),s=distanceOf(o)*o.size/currentRig.F
  let projected=projectPoint(p,currentRig)
  g.visible=o.visible&&(front===null||front===o.front)&&(only<0||k===only)&&projected.d>.01
  if(!g.visible)return
  seen=true;g.position.copy(p)
  // Radial lens compensation at the object's center, preserving its local perspective.
  let q=p.clone().sub(currentRig.center).applyQuaternion(currentRig.rot)
  let delta=V(q.x,q.y,0).multiplyScalar(currentRig.k*(q.x*q.x+q.y*q.y)/(q.z*q.z))
  g.position.add(delta.applyQuaternion(currentRig.rot.clone().invert()))
  g.scale.set(s*o.w/100,s*o.h/100,s*o.depth/100)
  g.children[0].position.set(-o.px/100,-o.py/100,-o.pz/100)
  g.rotation.set(o.tilt*rad,o.yaw*rad,-(o.r+o.spin*f/fps())*rad,'ZXY')
 })
 return seen
}
function groundShadow(source){
 let L=S().light;if(!locked()||!(L.floorAlpha>0))return
 let n=threeV(spatial().plane),dir=sun.position.clone().normalize().negate(),den=n.dot(dir)
 if(den<=.03*n.length()||!place3D(null,-1))return
 let some=false
 for(let g of group.children){if(g.visible&&n.dot(g.position)>1.04)g.visible=false;some||=g.visible}
 if(!some)return
 let A=new T.Matrix4(),e=A.elements
 for(let a=0;a<3;a++)for(let b=0;b<3;b++)e[a+4*b]-=dir.getComponent(a)*n.getComponent(b)/den
 A.setPosition(dir.multiplyScalar(1/den))
 group.matrixAutoUpdate=false;group.matrix.copy(A);group.matrixWorldNeedsUpdate=true
 scene.overrideMaterial=keyShadow
 try{renderer.render(scene,lensFor(cam,!!source))}finally{scene.overrideMaterial=null;group.matrix.identity();group.matrixAutoUpdate=true;group.matrixWorldNeedsUpdate=true}
 let rect=source?meta[j].rect:full
 cg.clearRect(0,0,960,540);cg.save();cg.filter='blur('+(L.floorSoft*outputScale)+'px)';cg.drawImage(renderer.domElement,...rect);cg.restore()
 if(S().roto.use){cg.globalCompositeOperation='destination-out';cg.drawImage(mat.canvas,0,0);cg.globalCompositeOperation='source-over'}
 ctx.save();ctx.globalAlpha=L.floorAlpha;ctx.drawImage(cg.canvas,...rect);ctx.restore()
}
function useSpace(enable){
 remember();S().track.space=enable;pin=false;editingRegion=false;previewMode='final';mode=1;viz.all=true;ui();draw()
}
function moveToFloor(p){
 let rig=worldSetup(),n=threeV(spatial().plane),d=rayAt(p.x-rig.dx,p.y-rig.dy).applyQuaternion(rig.rot.clone().invert()),den=n.dot(d)
 let t=(1-rig.center.dot(n))/den
 if(!Number.isFinite(t)||t<.02||t>15){alert('지평선 아래의 가까운 바닥을 클릭하세요.');return}
 let base=rig.center.addScaledVector(d,t),v=groundInfo(base)
 let newPos=base.clone().addScaledVector(v.down,-v.H*S().track.lift/100)
 if(-newPos.z<.1||-newPos.z>12){alert('첫 프레임에서 카메라 앞쪽에 있는 바닥을 선택하세요.');return}
 let o=O(),a=pose(o),first=firstCoordinates(newPos)
 remember();o.size=o.size*distanceOf(o)/-newPos.z;o.range=round(-newPos.z*100,3);o.x=first.x-a.x;o.y=first.y-a.y
 pin=false;ui();draw()
}
function worldBar(){
 if(!spatial())return ''
 return '<div class="trackTools worldmode">'+btn('2D 평면',!locked(),'useSpace(false)')+btn('3D 공간 고정',locked(),'useSpace(true)')+'</div>'
}
function camCard(){
 let c=spatial()
 if(!locked())return worldBar()
 return worldBar()+'<div class=row><select aria-label="공간 제어 모델" style="flex:1" onchange="sel=+this.value;ui();draw()">'+optionList(S().objects.map((o,i)=>(i+1)+'　'+modelName(o)),sel)+'</select>'+btn('중앙 정렬',false,'centerModel()')+'</div>'+
 numeric('o.range','거리 Z %',12,500,.1)+
 '<div class="checks spaceChecks"><label><input type=checkbox '+(showFloor?'checked':'')+' onchange="showFloor=this.checked;draw()"> 바닥 격자</label><label><input type=checkbox '+(showPath?'checked':'')+' onchange="showPath=this.checked;draw()"> 궤적</label><label><input type=checkbox '+(showCloud?'checked':'')+' onchange="showCloud=this.checked;draw()"> 3D 점</label></div>'+
 '<div class="trackTools">'+btn(pin?'바닥 클릭 · 취소':'바닥에 위치 지정',pin,'startPin()')+btn('카메라 저장',false,'exportCamera()')+'</div>'+
 trackingInput('lift','배치 높이 %',0,220)+
 '<p class=hint>첫 카메라 높이의 몇 %만큼 띄울지 정한 뒤 바닥을 클릭하세요. 거리는 기준 깊이 대비 비율입니다.</p>'
}
function startPin(){
 play(false);pin=!pin;previewMode='final';mode=1;editingRegion=false;viz.all=true;ui();draw();view.scrollIntoView({block:'nearest'})
}
function worldStats(){
 let o=animated(O()),r=worldSetup(f,previewMode),p=pixelProject(o,r),c=spatial(),pos=positionOf(o),g=groundInfo(pos)
 let coord=(a)=>a.map(v=>v.toFixed(1)).join(' / ')
 let metric=(l,v,col='')=>'<div class="metric '+col+'"><span>'+l+'</span><b>'+v+'</b></div>'
 measure.innerHTML=metric('카메라 · F'+(f+1),'6 DoF　'+Math.round(c.focal)+' px','cyan')+
 metric('선택 모델 이동 X / Y',pair([p.x-o.x,p.y-o.y]),'lime')+
 metric('화면 배율 / 높이',(p.scale*100).toFixed(1)+'% / '+(g.height*100).toFixed(1)+'%')+
 (c.med?metric('재투영 오차 중앙값',c.med[f].toFixed(2)+' px'):'')
 measure.title='거리와 높이는 실측값이 아닌 상대 척도입니다. 재투영 오차는 카메라 추정에 쓴 특징점 기준입니다.'
 compareLabel.textContent=({off:'카메라 고정',raw:'3D 자동',final:'3D 적용'})[previewMode]
 keyValue.textContent='F '+(f+1)+'　'+pair(offset())
 trackKeys.innerHTML=Object.keys(S().track.keys).map(x=>btn('F '+(+x+1),+x===f,'seek('+x+')')).join('')
 pointDetails.textContent=pin?'선택한 소품 바로 아래에 해당하는 바닥을 클릭하세요.':'연두 원은 소품 중심, 흰 마름모는 바닥 수직점입니다. 화면을 드래그하면 전체 CG를 보정합니다.'
}
function worldGuide(){
 worldStats();plot();if((!viz.all||playing)&&!pin)return
 let rig=currentRig,c=spatial(),P=p=>projectPoint(p,rig),o=animated(O()),a=positionOf(o),info=groundInfo(a),p=P(a),b=P(info.foot),H=info.H
 ctx.save()
 const line=(a,b,color,w=1)=>{if(!(a.d>.02&&b.d>.02))return;ctx.lineWidth=w;ctx.strokeStyle=color;ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke()}
 if(showFloor||pin){
  let right=V(1,0,0).projectOnPlane(info.down).normalize(),forward=right.clone().cross(info.down).normalize()
  let base=info.down.clone().multiplyScalar(H),grid=(i,l)=>P(base.clone().addScaledVector(right,H*i*.5).addScaledVector(forward,H*l*.5))
  for(let i=-15;i<=15;i++)for(let l=1;l<=25;l++){
   let u=grid(i,l)
   line(u,grid(i+1,l),'#9deafa75');line(u,grid(i,l+1),'#9deafa75')
  }
 }
 if(showCloud){
  for(let pt of c.points||[]){let u=P(threeV(pt));if(u.d<.02)continue;ctx.fillStyle=cyan;ctx.fillRect(u.x-2,u.y-2,4,4)}
 }
 if(showPath||pin){
  ctx.save();ctx.setLineDash([3,4]);line(p,b,'#ffffffdd',1.3);ctx.restore()
  if(b.d>.02){ctx.strokeStyle='white';ctx.lineWidth=1.6;ctx.beginPath();ctx.moveTo(b.x,b.y-6);ctx.lineTo(b.x+6,b.y);ctx.lineTo(b.x,b.y+6);ctx.lineTo(b.x-6,b.y);ctx.closePath();ctx.stroke()}
  let prev
  for(let i=0;i<cache.length;i++){let v=pixelProject(animated(O(),i),worldSetup(i,previewMode));if(prev)line(prev,v,i<=f?lime:'#e2fca488',1.4);prev=v}
  if(p.d>.02){ctx.strokeStyle=lime;ctx.lineWidth=1.8;ctx.beginPath();ctx.arc(p.x,p.y,7,0,Math.PI*2);ctx.stroke()}
 }
 ctx.restore()
}
function exportCamera(){
 download(new Blob([JSON.stringify(spatial())],{type:'application/json'}),safeName(names[j])+'_camera.json')
}
function checkCamera(c,n){
 let arr=(a,k)=>Array.isArray(a)&&a.length===k&&a.every(Number.isFinite)
 return c&&Number.isFinite(c.focal)&&c.focal>=80&&c.focal<50000&&Number.isFinite(c.k??0)&&arr(c.plane,3)&&Math.hypot(...c.plane)>0&&Array.isArray(c.poses)&&c.poses.length===n&&c.poses.every(v=>arr(v,6))&&(!c.med||arr(c.med,n))&&(!c.points||c.points.every(v=>arr(v,3)))
}
async function readCamera(file){
 if(!file)return
 try{let c=JSON.parse(await file.text());if(!checkCamera(c,cache.length))throw Error()
 if(spatial()&&!confirm('현재 컷의 카메라 데이터를 교체할까요?'))return
 meta[j].spatial=c;useSpace(true)}catch{alert('이 컷과 프레임 수가 같은 Stillframe 카메라 JSON을 선택하세요.')}
}

function placeObjects(M,front,only=-1){if(locked())return place3D(front,only);
 let any=false
 group.children.forEach((g,k)=>{let o=animated(S().objects[k]),p=M.transformPoint({x:o.x,y:o.y});g.visible=o.visible&&(front===null||o.front===front)&&(only<0||only===k);if(!g.visible)return;any=true;let z=o.size*Math.hypot(M.a,M.b);g.scale.set(z*o.w/100,z*o.h/100,z*o.depth/100);g.children[0].position.set(-o.px/100,-o.py/100,-o.pz/100);g.position.set(p.x,540-p.y,k*.001+o.z);g.rotation.set(o.tilt*rad,o.yaw*rad,-(o.r+o.spin*f/fps())*rad-Math.atan2(M.b,M.a),'ZXY')})
return any
}
function draw(m=mode,guide=true,source=null){
 if(!cache[f]?.[1]?.naturalWidth||!cache[f]?.[0]?.naturalWidth)return
 let L=S().light,M=guide&&tab===2&&previewMode!=='final'?(previewMode==='off'?new DOMMatrix():rawAt(f)):transform();studioLight()
 if(guide&&solo){lookPreview();return}
 ctx.clearRect(0,0,960,540)
 if(source)ctx.drawImage(source,...meta[j].rect);else if(m<2)ctx.drawImage(cache[f][0],0,0)
 if(m===3||S().roto.use&&m)mask()
 if(m===3){ctx.fillStyle='black';ctx.fillRect(0,0,960,540);ctx.drawImage(mat.canvas,0,0)}
 if(locked())currentRig=worldSetup(f,guide&&tab===2?previewMode:'final')
 if(m===1||m===2){
 if(m===1)groundShadow(source)
 for(let front of [false,true]){
 let any=placeObjects(M,front)
 if(!any)continue;renderer.render(scene,lensFor(cam,!!source));cg.clearRect(0,0,960,540);cg.save();if(L.softCG>0&&m===1)cg.filter='blur('+(L.softCG*outputScale)+'px)';cg.drawImage(renderer.domElement,...(source?meta[j].rect:full));cg.restore()
 if(!front&&S().roto.use){cg.globalCompositeOperation='destination-out';cg.drawImage(mat.canvas,0,0);cg.globalCompositeOperation='source-over'}
 if(L.shadow>0){ctx.save();ctx.shadowColor='rgba(0,0,0,'+L.shadow+')';ctx.shadowBlur=L.blur*outputScale;ctx.shadowOffsetX=L.sx*outputScale;ctx.shadowOffsetY=L.sy*outputScale}
 ctx.drawImage(cg.canvas,...(source?meta[j].rect:full));if(L.shadow>0)ctx.restore()}
 if(guide&&!playing&&(tab===0||tab===4)&&O().visible){if(tab===4)pathGuide(M);let p=screenObject(animated(O()),M),s=animated(O()).size*.58*p.scale;ctx.strokeStyle='#d1fa68';ctx.lineWidth=2;for(let a of [-1,1])for(let b of [-1,1]){ctx.beginPath();ctx.moveTo(p.x+a*(s-10),p.y+b*s);ctx.lineTo(p.x+a*s,p.y+b*s);ctx.lineTo(p.x+a*s,p.y+b*(s-10));ctx.stroke()}}
 }
 if(guide&&tab===2)drawTracking(M)
}
const neutral={x:0,y:0,size:100,r:0,yaw:0,tilt:0,e:1},curves=['일정 속도','부드럽게','가속','감속','정지 유지']
const keysOf=o=>Object.keys(o.motion||{}).map(Number).sort((a,b)=>a-b)
function pose(o,t=f){
 let ks=keysOf(o)
 if(!ks.length)return {...neutral}
 let l=ks.filter(i=>i<=t).pop()??ks[0],h=ks.find(i=>i>t)??l,a=o.motion[l],b=o.motion[h],u=(t-l)/(h-l||1)
 if(t<=l||l===h)return {...a}
 u=[u,u*u*(3-2*u),u*u,1-(1-u)**2,0][a.e]
 let p={...a};for(let k in neutral)if(k!=='e')p[k]+=u*(b[k]-a[k])
 return p
}
function animated(o,t=f){
 let p=pose(o,t)
 return {...o,x:o.x+p.x,y:o.y+p.y,size:o.size*p.size/100,r:o.r+p.r,yaw:o.yaw+p.yaw,tilt:o.tilt+p.tilt}
}
function editMotion(p){
 let o=O(),v=pose(o);o.motion??={}
 if(!keysOf(o).length&&f>0)o.motion[0]={...neutral}
 o.motion[f]={...v,...p};laneDraw();draw()
}
function action(kind){if(kind==='freeze'&&cache.length<4)return alert('프리셋은 4프레임 이상에서 사용할 수 있습니다.');
 play(false);remember();let o=O(),end=cache.length-1
 if(kind==='add')editMotion({})
 if(kind==='del'&&o.motion)delete o.motion[f]
 if(kind==='reset')delete o.motion
 if(kind==='freeze'){
 let a=Math.round(end*.28),b=Math.round(end*.74)
 o.spin=0;o.motion={0:{...neutral,x:-85,y:85,r:-50,size:78,e:3},[a]:{...neutral,e:4},[b]:{...neutral,e:2},[end]:{...neutral,x:72,y:-40,r:35,size:115}}
 }
 ui();draw()
}
function jump(dir){let a=keysOf(O());seek(dir<0?a.filter(t=>t<f).pop()??0:a.find(t=>t>f)??cache.length-1)}
function motionUI(){
 let v=pose(O()),ks=keysOf(O())
 let h='<h3>소품 애니메이션 <small class=tag id=keyState></small></h3><select style="width:100%" onchange="play(false);sel=+this.value;ui();draw()">'+S().objects.map((o,i)=>'<option value="'+i+'" '+(i===sel?'selected':'')+'>'+(i+1)+'　'+escapeText(modelName(o))+'　 ·　'+keysOf(o).length+' 키</option>').join('')+'</select><p>프레임을 옮긴 뒤 소품을 드래그하거나 값을 바꾸면 키가 기록됩니다.</p>'
 h+='<div class=row>'+btn('‹',false,'jump(-1)')+btn('◆ 키 추가',true,"action('add')")+btn('키 삭제',false,"action('del')")+btn('›',false,'jump(1)')+'</div><label>다음 키까지　<select id=easing onchange="play(false);remember();editMotion({e:+this.value});ui()">'+curves.map((s,i)=>'<option value="'+i+'" '+(i===v.e?'selected':'')+'>'+s+'</option>').join('')+'</select></label>'
 for(let [k,n,min,max] of [['x','가로 이동 px',-960,960],['y','세로 이동 px',-540,540],['size','크기 %',1,400],['r','화면 회전 °',-720,720],['yaw','좌우 회전 °',-720,720],['tilt','상하 회전 °',-720,720]]){
 h+='<label class=channel>'+n+'<input type=number data-k="'+k+'" min="'+min+'" max="'+max+'" value="'+Math.round(v[k])+'" onchange="play(false);remember();editMotion({'+k+':Math.min(+this.max,Math.max(+this.min,+this.value))});ui()"><input type=range data-k="'+k+'" min="'+min+'" max="'+max+'" value="'+Math.round(v[k])+'" onpointerdown="play(false);remember()" oninput="play(false);this.previousSibling.value=this.value;editMotion({'+k+':+this.value})"></label>'
 }
 return h+'<hr>'+btn('✳　발사 → 정지 → 재출발',false,"action('freeze')")+'<p>프리셋은 선택한 소품의 키와 자동 회전을 교체합니다. 이동·회전은 모델링 값 기준입니다. 정지 중에도 매치무브는 유지됩니다.</p>'+(O().spin?'<p class=tag>자동 회전 중 · 완전히 멈추려면 모델링에서 회전 속도를 0으로 맞추세요.</p>':'')
}
function laneDraw(){
 lane.hidden=tab!==4
 if(tab!==4)return
 const ks=keysOf(O()),pct=t=>100*t/Math.max(1,cache.length-1)+'%'
 lane.innerHTML='<span style="left:'+pct(f)+'"></span>'+ks.map(t=>'<b data-t="'+t+'" title="F '+(t+1)+'" style="left:'+pct(t)+';background:'+(t===f?'var(--a)':'#c8cdd3')+'"></b>').join('')
 let el=document.getElementById('keyState');if(el)el.textContent='F '+(f+1)+(ks.includes(f)?' ◆':' ◇')+'  /  '+ks.length+' 키'
}
function syncMotion(){
 if(tab!==4)return
 laneDraw();let p=pose(O())
 panel.querySelectorAll('[data-k]').forEach(el=>el.value=Math.round(p[el.dataset.k]))
 easing.value=p.e
}
function laneTime(e){let b=lane.getBoundingClientRect();return Math.max(0,Math.min(cache.length-1,Math.round((e.clientX-b.left)/b.width*(cache.length-1))))}
let moving=null
lane.onpointerdown=e=>{
 lane.setPointerCapture(e.pointerId);moving=e.target.dataset.t===undefined?null:+e.target.dataset.t
 if(moving!==null)remember();seek(moving??laneTime(e))
}
lane.onpointermove=e=>{
 if(!lane.hasPointerCapture(e.pointerId))return
 let t=laneTime(e)
 if(moving!==null){if(O().motion[t])return;O().motion[t]=O().motion[moving];delete O().motion[moving];moving=t}
 seek(t)
}
function pathGuide(M){
 let o=O(),ks=keysOf(o);if(ks.length<2)return
 ctx.save();ctx.lineWidth=1.5;ctx.strokeStyle='#d1fa68';ctx.setLineDash([5,4]);ctx.beginPath()
 for(let t of ks){let p=screenObject(animated(o,t),M);ctx.lineTo(p.x,p.y)}
 ctx.stroke();ctx.fillStyle='#d1fa68';for(let t of ks){let p=screenObject(animated(o,t),M);ctx.fillRect(p.x-3,p.y-3,6,6)}ctx.restore()
}

function remember(){dirty=true;historyStack.push(JSON.stringify([j,S(),sel]));if(historyStack.length>60)historyStack.shift()}
function undo(){if(!historyStack.length)return;dirty=true;let [k,s,i]=JSON.parse(historyStack.pop());states[k]=s;sel=i;refresh()}
function resetStage(){if(tab===4)return action("reset");remember();let k=['objects','light','track','roto'][tab];S()[k]=init(j)[k];sel=0;refresh()}
function refresh(){build();ui();draw()}
function target(){return [O(),S().light,S().track,S().roto][tab]}
function set(k,v){dirty=true;if(tab===2&&previewMode!=='final'&&k!=='lift'){previewMode='final';mode=1;panel.querySelectorAll('.compareBtns button').forEach((b,i)=>b.classList.toggle('on',i===2))}target()[k]=v;if(['color','rough','type'].includes(k))build();draw()}
function range(k,label,a,b,step=1,v=target()[k]){return '<label>'+label+'<output>'+v+'</output><input type=range min="'+a+'" max="'+b+'" step="'+step+'" value="'+v+'" onpointerdown="remember()" oninput="this.previousSibling.value=this.value;'+(k==='brush'?'brush=+this.value':"set('"+k+"',+this.value)")+'"></label>'}
function check(k,label){return '<label><input type=checkbox '+(target()[k]?'checked':'')+' onchange="remember();set(\''+k+'\',this.checked)"> '+label+'</label>'}
function color(k,label){return '<label>'+label+'<input type=color value="'+target()[k]+'" onpointerdown="remember()" oninput="set(\''+k+'\',this.value)"></label>'}
function btn(t,on,action){return '<button class="'+(on?'on':'')+'" onclick="'+action+'">'+t+'</button>'}
function ui(){let use3=locked()
 document.querySelectorAll('#legend b').forEach(b=>b.hidden=use3)
 document.querySelector('#chartHead span').firstChild.textContent=use3?'선택 소품 · 카메라 이동　':'최종 중심 이동　'
 legend.hidden=graphPanel.hidden=tab!==2;
 resetBtn.textContent=tab===4?"선택 소품 키 초기화":"공정 초기화";tabs.innerHTML=stages.map((n,k)=>btn('0'+(k+1)+'　'+n,k===tab,'change('+k+')')).join('')
 modes.innerHTML=views.map((n,k)=>btn(n,!solo&&k===mode,'solo=false;mode='+k+';ui();draw()')).join('')+([0,1].includes(tab)?btn('3D 검사',solo,'soloView()'):'')+'<small class="push tag">CUT 0'+(j+1)+'　 /　 '+data[j].length+' F</small>'
 laneDraw();if(tab===4){panel.innerHTML=motionUI();laneDraw();return}
 let h='<h3>'+['소품 편집','공통 조명','카메라 추적','인물 가리기'][tab]+'<small>'+['3D','LIGHT','2D SOLVE','AI MATTE'][tab]+'</small></h3>',r=range
 if(tab===0)h=modelUI()
 if(tab===1)h=lightingUI()
 if(tab===2)h=camCard()+trackUI()+'<hr><input type=file hidden id=camFile accept=".json" onchange="readCamera(this.files[0]);this.value=String()">'+btn('3D 카메라 불러오기',false,'camFile.click()')
 if(tab===3)h+=(meta[j].ai?'':btn('AI 매트 생성 및 재추적',false,'retrack(true)'))+check('use',meta[j].ai?'AI 인물 매트 적용':'브러시 매트 적용')+r('cut','분리 기준 %',1,99)+r('soft','경계 흐림 px',0,12,.5)+'<hr><h3>현재 프레임 수정</h3><div class=row>'+['보기','추가','지우기'].map((n,i)=>btn(n,i===pen,'pen='+i+';mode=3;ui();draw()')).join('')+'</div>'+r('brush','브러시 지름',2,160,1,brush)+btn('현재 붓질 초기화',false,'remember();delete S().roto.paint[f];draw()')+'<p>흰 영역에서 소품이 가려집니다. 인물 앞에 배치한 소품은 영향을 받지 않습니다. 붓질은 현재 프레임에만 남습니다.</p>'
 panel.innerHTML=h;uiFolds()
}
function change(k){pin=false;document.querySelector('aside').scrollTop=0;if(k>1)solo=false;editingRegion=false;inspect=null;previewMode='final';tab=k;mode=k===3?3:1;pen=0;ui();draw()}
function key(v){remember();if(v)S().track.keys[f]=v;else delete S().track.keys[f];ui();draw()}
function add(copy){matSlot=partSlot=0;remember();let p=positionFromMouse(atCenter,{range:100}),a=copy?{...structuredClone(O()),x:O().x+40}:obj(kind.selectedIndex,p.x,p.y,86,0);sel=S().objects.push(a)-1;refresh()}
function removeObj(){if(S().objects.length===1)return alert('소품이 하나 남았습니다. 표시를 끄면 숨길 수 있습니다.');remember();S().objects.splice(sel,1);sel=0;refresh()}
function point(e){let b=view.getBoundingClientRect();return {x:(e.clientX-b.left)*960/b.width,y:(e.clientY-b.top)*540/b.height}}
view.onpointerdown=e=>{
 play(false);let p=point(e);view.setPointerCapture(e.pointerId)
 if(solo){orbitDrag={p,x:orbit.x,y:orbit.y};return}
 if(tab===0||tab===4){let best=Infinity;S().objects.forEach((o,k)=>{o=animated(o);let loc=screenObject(o,transform()),d=Math.hypot(loc.x-p.x,loc.y-p.y);if(o.visible&&d<best&&d<o.size*loc.scale*.7+8){best=d;sel=k}});if(!isFinite(best))return;remember();let q=positionFromMouse(p),a=tab===4?pose(O()):O();drag=[q.x-a.x,q.y-a.y];ui();draw()}
 if(tab===2)startTrack(p)
 if(tab===3&&pen){remember();drag=p;view.onpointermove(e)}
}
view.onpointermove=e=>{if(solo&&orbitDrag){let p=point(e);orbit.x=orbitDrag.x+(p.y-orbitDrag.p.y)*.008;orbit.y=orbitDrag.y+(p.x-orbitDrag.p.x)*.008;draw();return}if(!drag)return;let p=point(e)
 if(tab===4){let q=positionFromMouse(p);editMotion({x:q.x-drag[0],y:q.y-drag[1]});syncMotion()}
 if(tab===0){let q=positionFromMouse(p);O().x=q.x-drag[0];O().y=q.y-drag[1]}
 if(tab===2)moveTrack(p)
 if(tab===3){(S().roto.paint[f]??=[]).push([pen,brush,drag.x,drag.y,p.x,p.y]);drag=p}
 draw()}
view.onlostpointercapture=()=>{orbitDrag=null;if(drag?.roi){editingRegion=false;if(region[2]<12||region[3]<12)region=meta[j].region.slice()}drag=null;ui();draw()}
function frame(){inspect=null;syncMotion();marker.style.left=100*f/Math.max(1,cache.length-1)+'%';tc.textContent='F '+String(f+1).padStart(2,'0')+' / '+cache.length+'　 '+((starts[j]+f)/fps()).toFixed(3)+' s';draw()}
function seek(i){play(false);f=Math.max(0,Math.min(cache.length-1,i));frame()}
function step(i){seek(f+i)}
strip.onpointerdown=e=>{strip.setPointerCapture(e.pointerId);strip.onpointermove(e)}
strip.onpointermove=e=>{if(strip.hasPointerCapture(e.pointerId))seek(Math.round((cache.length-1)*e.offsetX/strip.clientWidth))}
function play(v){playing=v&&!!cache.length;playBtn.textContent=v?'Ⅱ':'▶';last=performance.now();draw()}
function loop(t){if(playing&&t-last>=1000/fps()/speed.value){last+=1000/fps()/speed.value;if(t-last>100)last=t;f=(f+1)%cache.length;frame()}requestAnimationFrame(loop)}
onkeydown=e=>{if(!data.length||document.querySelector('dialog[open]')||e.target.tagName==='SELECT'||['number','text'].includes(e.target.type))return;if(['Space','ArrowLeft','ArrowRight'].includes(e.code)){e.preventDefault();if(e.code==='Space')play(!playing);else step(e.code==='ArrowLeft'?-1:1)}if((e.metaKey||e.ctrlKey)&&e.key==='z')undo()}
let ready=Promise.resolve()
function download(blob,name){let a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000)}
function valid(d,rows){
 const number=v=>Number.isFinite(v)&&Math.abs(v)<100000,hex=v=>typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v)
 const match=(v,ref)=>Object.entries(ref).every(([k,b])=>typeof b==='number'?number(v[k]):typeof b==='boolean'?typeof v[k]==='boolean':typeof b==='string'?hex(v[k]):!!v[k])
 const dict=(v,n,test)=>Object.entries(v).every(([k,val])=>/^[0-9]+$/.test(k)&&+k<n&&test(val))
 return Number.isInteger(d.j)&&d.j>=0&&d.j<rows.length&&d.states.length===rows.length&&d.states.every((s,j)=>{let a=init(-1),n=rows[j].length
 return s.objects.length&&s.objects.every(o=>Number.isInteger(o.type)&&types[o.type]&&match(o,a.objects[0])&&(!("motion" in o)||(typeof o.motion==="object"&&!Array.isArray(o.motion)&&dict(o.motion,n,v=>match(v,neutral)&&Number.isInteger(v.e)&&!!curves[v.e]))))&&['light','track','roto'].every(k=>match(s[k],a[k]))&&dict(s.track.keys,n,x=>Array.isArray(x)&&x.length===2&&x.every(number))&&dict(s.roto.paint,n,x=>Array.isArray(x)&&x.every(z=>Array.isArray(z)&&z.length===6&&z.every(number)))})
}
let cancelRender=false,sourceLink=null
function updateOut(){
 let m=+pass.value
 resolution.disabled=![2,4,5,6].includes(m)
 if(resolution.disabled)resolution.value=1
 let use=m===7,linked=sourceLink?.cut===meta[j]
 sourceControls.hidden=!use
 outSize.textContent=use?(linked?sourceLink.w+' × '+sourceLink.h:'원본 연결 필요'):meta[j].rect.slice(2).map(v=>v*+resolution.value).join(' × ')
 formatText.textContent=m===5||m===6?'EXR Half':'PNG'
 renderHelp.textContent=use?'같은 편집본을 다시 연결하세요. 시작 '+(starts[j]/fps()).toFixed(3)+'초, '+round(fps(),4)+' fps. 원본 해상도에서 CG를 재렌더합니다. 인물 매트는 프록시, 색상은 브라우저 SDR 기준입니다.':m===5||m===6?'Linear sRGB · RGBA Half · 프리멀티플라이드. 뷰어 톤 매핑, 노출 EV, 로토와 2D 그림자는 제외됩니다. 한 장을 먼저 확인하세요.':m===4?'3D 장면을 선택한 해상도로 직접 렌더링합니다. 인물 매트는 제외됩니다.':m===2?'CG는 선택한 해상도에서 렌더링됩니다. 매트는 프록시 해상도 기준입니다.':'원본·매트·합성은 작업용 프록시 해상도입니다.'
 sourceDescription.textContent=linked?sourceLink.name:''
 selectionField.hidden=m!==6
 if(m===6)outputObject.innerHTML=optionList(S().objects.map((o,i)=>(i+1)+' · '+modelName(o)),sel)
}
function unlink(){
 if(sourceLink){sourceLink.video.removeAttribute('src');sourceLink.video.load();URL.revokeObjectURL(sourceLink.url)}
 sourceLink=null
}
async function linkOriginal(input){
 let file=input.files[0];input.value=''
 if(!file)return
 let v=document.createElement('video'),url=URL.createObjectURL(file)
 v.muted=true;v.preload='auto';v.playsInline=true
 try{
  let ready=once(v,'loadeddata');v.src=url;await ready
  let w=v.videoWidth,h=v.videoHeight,[x,y,W,H]=meta[j].rect
  if(!w||!h||Math.abs(w/h-W/H)>.01)throw Error('화면 비율이 일치하지 않습니다.')
  if(Math.max(w,h)>8192||w*h>10000000)throw Error('원본 합성은 최대 1,000만 화소를 지원합니다.')
  if(v.duration<(starts[j]+cache.length-.75)/fps())throw Error('영상 길이가 컷보다 짧습니다.')
  let at=(starts[j]+f+.35)/fps(),seek=once(v,'seeked');v.currentTime=at;await seek
  let c=makeCanvas(80,45)
  function sample(src){c.fillStyle='black';c.fillRect(0,0,80,45);c.drawImage(src,x/12,y/12,W/12,H/12);return c.getImageData(0,0,80,45).data}
  let a=sample(v)
  c.drawImage(cache[f][0],0,0,80,45)
  let b=c.getImageData(0,0,80,45).data
  if(a.reduce((acc,v,i)=>acc+Math.abs(v-b[i]),0)/10800>15&&!confirm('선택한 영상이 현재 프레임과 달라 보입니다. 이 영상을 사용할까요?')){URL.revokeObjectURL(url);return}
  unlink();sourceLink={cut:meta[j],name:file.name,video:v,url,w,h};updateOut()
 }catch(e){URL.revokeObjectURL(url);alert(e.message)}
}
async function exrFrame(rt,camera,only){
 studioLight();let M=transform()
 if(only>=0&&!S().objects[only]?.visible)throw Error('선택한 모델이 숨겨져 있습니다.')
 if(locked())currentRig=worldSetup();placeObjects(M,null,only)
 try{
  renderer.setRenderTarget(rt);renderer.setClearColor(0x000000,0);renderer.render(scene,lensFor(camera,true))
 }finally{renderer.setRenderTarget(null)}
 return new Blob([await new T.EXRExporter().parse(renderer,rt,{type:T.HalfFloatType})],{type:'image/x-exr'})
}
async function renderOut(all){
 let old=f,zip=new JSZip(),m=+pass.value,prefix=safeName(names[j])+'_C'+(j+1)+'_'+['plate','comp','cg','matte','cg_unmasked','linear','object'+(+outputObject.value+1),'source_comp'][m]
 let exr=m===5||m===6,online=m===7,k=+resolution.value,rt
 if(online&&sourceLink?.cut!==meta[j])return alert('원본 동영상을 연결하세요.')
 const previous=ctx,layer=cg,maskOn=S().roto.use
 cancelRender=false;exp.querySelectorAll('button,select,input').forEach(b=>b.disabled=true);stopRender.disabled=false;stopRender.hidden=false;exp.oncancel=e=>{e.preventDefault();cancelRender=true}
 try{
  await ready
  let [x,y,w,h]=meta[j].rect,W=online?sourceLink.w:w*k,H=online?sourceLink.h:h*k,R=exr?null:makeCanvas(W,H)
  let camera=cam.clone()
  if(exr){
   if(!renderer.extensions.has('EXT_color_buffer_float'))throw Error('이 GPU는 HDR 렌더 타깃을 지원하지 않습니다.')
   rt=new T.WebGLRenderTarget(W,H,{type:T.HalfFloatType,format:T.RGBAFormat,samples:Math.min(4,renderer.capabilities.maxSamples)})
   camera.left=x;camera.right=x+w;camera.top=540-y;camera.bottom=540-y-h;camera.updateProjectionMatrix()
  }else{
   if(m===4)S().roto.use=false
   if(online){cam.left=x;cam.right=x+w;cam.top=540-y;cam.bottom=540-y-h;cam.updateProjectionMatrix()}
   outputScale=W/w;renderer.setSize(online?W:960*k,online?H:540*k)
   ctx=online?R:makeCanvas(960*k,540*k);cg=makeCanvas(renderer.domElement.width,renderer.domElement.height)
   for(let a of [ctx,cg]){a.scale(W/w,H/h);if(online)a.translate(-x,-y)}
  }
  let total=0,start=clamp(Math.floor(+outStart.value)-1,0,cache.length-1),end=clamp(Math.floor(+outEnd.value),start+1,cache.length)
  for(let i=0;i<(all?end-start:1);i++){
   if(cancelRender)return
   f=all?start+i:old
   statusText.textContent=(i+1)+' / '+(all?end-start:1)+' F';await tick()
   let blob,name=prefix+'_'+String(starts[j]+f).padStart(6,'0')+(exr?'.exr':'.png')
   if(exr)blob=await exrFrame(rt,camera,m===6?+outputObject.value:-1)
   else{
    if(online){
     let v=sourceLink.video,at=Math.min(v.duration-.001,(starts[j]+f+.35)/fps())
     if(v.seeking||Math.abs(v.currentTime-at)>1e-6){let done=once(v,'seeked');v.currentTime=at;await done}
     draw(1,false,v)
    }else{
     draw(m===4?2:m,false)
     R.clearRect(0,0,W,H);R.drawImage(ctx.canvas,x*k,y*k,W,H,0,0,W,H)
    }
    blob=await new Promise(r=>R.canvas.toBlob(r))
   }
   if(!blob)throw Error('프레임을 출력하지 못했습니다.')
   if(cancelRender)return
   total+=blob.size
   if(total>1350000000)throw Error('ZIP이 1.35GB를 넘었습니다. 프레임 범위를 줄이세요.')
   if(all)zip.file(name,blob);else download(blob,name)
  }
  if(all&&!cancelRender){let archive=await zip.generateAsync({type:'blob'},p=>{statusText.textContent='ZIP '+Math.floor(p.percent)+' %'});if(!cancelRender)download(archive,prefix+'.zip')}
  if(!cancelRender)exp.close()
 }catch(e){alert(e.message)}
 finally{
  rt?.dispose();cam.left=0;cam.right=960;cam.top=540;cam.bottom=0;cam.updateProjectionMatrix()
  outputScale=1;S().roto.use=maskOn;ctx=previous;cg=layer;renderer.setSize(960,540);f=old;frame();statusText.textContent='';exp.oncancel=null;exp.querySelectorAll('button,select,input').forEach(b=>b.disabled=false);stopRender.hidden=true;updateOut()
 }
}
const channels={map:'베이스 컬러',normalMap:'노멀',roughnessMap:'거칠기 · G',metalnessMap:'금속성 · B',emissiveMap:'발광'}
let textureSlot='map'
function channelUI(o){
 let h='<p class=hint>PNG / JPG / WebP　 ·　원본 UV 사용</p>'
 for(let [key,n] of Object.entries(channels)){
  let name=library.get(o.mats[matSlot]?.[key])?.name
  h+='<div class="row texRow"><span>'+n+'</span><button class=push onclick="textureSlot=\''+key+'\';textureInput.click()">'+(name?escapeText(name):slot().original[key]?'원본 교체':'＋ 연결')+'</button>'+(name?btn('복원',false,"restoreMap('"+key+"')"):'')+'</div>'
 }
 return fieldGroup('재질 텍스처',h,false)
}
function restoreMap(key){
 remember();delete O().mats[matSlot][key];applySurface(group.children[sel],O());ui();draw()
}
function applyMaps(s,v,o){
 for(let key in channels){
  let id=v[key],image=library.get(id)?.texture
  if(s.ids[key]===id)continue
  if(s.ids[key])s.a[key]?.dispose()
  if(image){
   let tex=image.clone()
   tex.flipY=s.original[key]?.flipY??!(/\.(gltf|glb)$/i.test(modelName(o)))
   tex.colorSpace=['map','emissiveMap'].includes(key)?T.SRGBColorSpace:T.NoColorSpace
   if(s.original[key]){let src=s.original[key];tex.wrapS=src.wrapS;tex.wrapT=src.wrapT;tex.offset.copy(src.offset);tex.repeat.copy(src.repeat);tex.rotation=src.rotation}
   tex.needsUpdate=true;s.a[key]=tex
  }else s.a[key]=s.original[key]
  s.ids[key]=id;s.a.needsUpdate=true
 }
}
const baseMatrix=[1,0,0,1,0,0],refData=()=>({pts:[],count:0,error:0,status:'ref'})
const tick=()=>new Promise(r=>setTimeout(r,0)),clamp=(n,a,b)=>Math.max(a,Math.min(b,n))
const round=(n,d=2)=>+n.toFixed(d)
let net=null
function bytes(id){
 const raw=atob(document.getElementById(id).textContent.trim()),out=new Uint8Array(raw.length)
 for(let i=0;i<out.length;i++)out[i]=raw.charCodeAt(i)
 return out
}
async function segment(image){
 if(!net){
  ort.env.wasm.numThreads=1
  const url=URL.createObjectURL(new Blob([bytes('wasm64')],{type:'application/wasm'}))
  ort.env.wasm.wasmPaths={'ort-wasm-simd.wasm':url}
  try{net=await ort.InferenceSession.create(bytes('model64'),{executionProviders:['wasm']})}
  catch{throw Error('AI 인물 분리 엔진을 시작할 수 없습니다. Chrome을 업데이트하거나 인물 분리를 끄고 진행하세요.')}
  finally{URL.revokeObjectURL(url)}
 }
 const input=makeCanvas(192,192),n=192*192,x=new Float32Array(n*3)
 input.drawImage(image,0,0,192,192)
 let pixels=input.getImageData(0,0,192,192).data
 for(let i=0;i<n;i++)for(let k=0;k<3;k++)x[k*n+i]=pixels[4*i+k]/127.5-1
 const out=await net.run({[net.inputNames[0]]:new ort.Tensor('float32',x,[1,3,192,192])}),y=out[net.outputNames[0]].data
 const dst=input.createImageData(192,192)
 for(let i=0;i<n;i++){dst.data[4*i]=dst.data[4*i+1]=dst.data[4*i+2]=255*y[i+n];dst.data[4*i+3]=255}
 input.putImageData(dst,0,0)
 return input.canvas.toDataURL('image/jpeg',.94)
}
function makeCanvas(w,h){let a=document.createElement('canvas');a.width=w;a.height=h;return a.getContext('2d',{willReadFrequently:true})}
const emptyMask=makeCanvas(2,2)
emptyMask.fillRect(0,0,2,2)
const blank=emptyMask.canvas.toDataURL('image/jpeg')
function dist2([a,b,c,d,x,y],[u,v,p,q]){return (a*u+c*v+x-p)**2+(b*u+d*v+y-q)**2}
function similarity(points){
 // Least-squares fit for translation, uniform scale and rotation about the first image.
 let X=0,Y=0,U=0,V=0,n=points.length,A=0,B=0,D=0
 for(let [x,y,u,v] of points){X+=x;Y+=y;U+=u;V+=v}
 X/=n;Y/=n;U/=n;V/=n
 for(let [x,y,u,v] of points){x-=X;y-=Y;u-=U;v-=V;A+=x*u+y*v;B+=x*v-y*u;D+=x*x+y*y}
 if(D<64)return null
 A/=D;B/=D
 if(Math.hypot(A,B)<.65||Math.hypot(A,B)>1.5)return null
 return [A,B,-B,A,U-A*X+B*Y,V-B*X-A*Y]
}
function robust(pts){
 let best=[],score=0,seed=128331,n=pts.length,rand=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)%n)
 if(n>=5)for(let k=0;k<240;k++){
  let m=similarity([pts[rand()],pts[rand()]])
  if(!m)continue
  let inside=[],s=0
  for(let p of pts){let d=dist2(m,p);if(d<=9){inside.push(p);s+=1-d/18}}
  if(s>score){best=inside;score=s}
  if(score>.95*n)break
 }
 let result=null
 for(let i=0;i<3;i++){
  if(best.length<Math.max(5,n*.18)){result=null;break}
  result=similarity(best);if(!result)break
  best=pts.filter(p=>dist2(result,p)<=9)
 }
 if(best.length<5)result=null
 let total=0,count=0
 let points=pts.map(p=>{let e=result?dist2(result,p):0,ok=result&&e<=9?1:0;if(ok){count++;total+=e}return [...p.map(v=>round(v)),ok,round(Math.sqrt(e))]})
 return [result||baseMatrix,{pts:points,count,error:count?round(Math.sqrt(total/count),3):0,status:!result?'lost':count<15||count<n*.45?'weak':'ok'}]
}
function estimate(previous,current,mask,roi,useAI){
 let buffers=[],own=a=>{buffers.push(a);return a}
 try{
  let prev=own(cv.matFromImageData(previous)),cur=own(cv.matFromImageData(current)),bg=own(new cv.Mat(540,960,cv.CV_8UC1)),p=own(new cv.Mat()),q=own(new cv.Mat()),ok=own(new cv.Mat()),err=own(new cv.Mat())
  cv.cvtColor(prev,prev,cv.COLOR_RGBA2GRAY);cv.cvtColor(cur,cur,cv.COLOR_RGBA2GRAY)
  let [x,y,w,h]=roi,b=bg.data
  b.fill(0)
  for(let v=y;v<y+h;v++)b.fill(255,v*960+x,v*960+x+w)
  if(useAI){
   let maskMat=own(cv.matFromImageData(mask)),kernel=own(cv.Mat.ones(15,15,cv.CV_8U))
   cv.cvtColor(maskMat,maskMat,cv.COLOR_RGBA2GRAY);cv.dilate(maskMat,maskMat,kernel)
   b=bg.data;let m=maskMat.data
   for(let i=0;i<b.length;i++)if(m[i]>64)b[i]=0
  }
  cv.goodFeaturesToTrack(prev,p,420,.009,13,bg)
  if(p.rows<5)return robust([])
  cv.calcOpticalFlowPyrLK(prev,cur,p,q,ok,err)
  let ps=p.data32F,qs=q.data32F,s=ok.data,e=err.data32F,pts=[]
  for(let i=0;i<p.rows;i++){
   if(!s[i]||e[i]>=25||qs[i*2]<0||qs[i*2]>959||qs[i*2+1]<0||qs[i*2+1]>539)continue
   pts.push([ps[2*i],ps[2*i+1],qs[2*i],qs[2*i+1]])
  }
  return robust(pts)
 }finally{for(let m of buffers)m.delete()}
}
const decoded=async src=>{let image=new Image;image.src=src;await image.decode();return image}
function matrixArray({a,b,c,d,e,f}){return [a,b,c,d,e,f].map(v=>round(v,7))}
async function analyse(rows,region,exclude,generate=false){
 for(let i=0;i<150&&!cv.Mat;i++)await new Promise(r=>setTimeout(r,50))
 if(!cv.Mat)throw Error('OpenCV를 초기화하지 못했습니다.')
 let prev,mask,T=new DOMMatrix(),out=[],plate=surface(),alpha=surface()
 for(let i=0;i<rows.length;i++){
  await progress((generate?'인물 분리 · ':'')+'배경 추적',i,rows.length)
  let [src,ms]=rows[i],image=await decoded(src)
  plate.drawImage(image,0,0,960,540)
  if(generate)ms=await segment(plate.canvas)
  const current=plate.getImageData(0,0,960,540)
  let info=refData()
  if(i){
   const [D,d]=estimate(prev,current,mask,region,exclude)
   info=d;T=new DOMMatrix(D).multiply(T)
  }
  out.push([src,ms,matrixArray(T),info])
  prev=current
  if(exclude){alpha.drawImage(await decoded(ms),0,0,960,540);mask=alpha.getImageData(0,0,960,540)}
 }
 return out
}
let region=[0,0,960,540],skipPeople=true,editingRegion=false,inspect=null,previewMode='final'
const viz={points:true,vectors:true,grid:false,reject:true,anchor:true,all:true}
const atCenter={x:480,y:270},cyan='#55e3ff',lime='#d1fa68',orange='#ff896c'
function rawAt(i){return new DOMMatrix(data[j][i][2])}
function corrected(i){
 let t=S().track,k=t.amount/100,[a,b,c,d,x,y]=data[j][i][2],[u,v]=offset(i)
 return new DOMMatrix([1+(a-1)*k,b*k,c*k,1+(d-1)*k,x*k+t.x+u,y*k+t.y+v])
}
const shift=M=>{let p=M.transformPoint(atCenter);return [p.x-480,p.y-270]}
const signed=n=>(n>=.05?'+':'')+(Math.abs(n)<.05?'0.0':n.toFixed(1))
const pair=([x,y])=>signed(x)+' / '+signed(y)
const angle=m=>Math.atan2(m.b,m.a)/rad
function compareView(v){previewMode=v;mode=1;editingRegion=false;ui();draw()}
function toggleView(k,v){viz[k]=v;draw()}
function trackingInput(k,n,min,max){
 let v=S().track[k]
 return '<label class="channel trackChan">'+n+'<input type=number step=.1 min="'+min+'" max="'+max+'" value="'+v+'" onchange="remember();this.value=clamp(+this.value,+this.min,+this.max);this.nextSibling.value=this.value;set(\''+k+'\',+this.value)"><input type=range step=.1 min="'+min+'" max="'+max+'" value="'+v+'" onpointerdown="remember()" oninput="this.previousSibling.value=this.value;set(\''+k+'\',+this.value)"></label>'
}
function trackUI(){
 let t=S().track
 const vis=(key,title)=>'<label><input type=checkbox '+(viz[key]?'checked':'')+' onchange="toggleView(\''+key+'\',this.checked)"> '+title+'</label>'
 return '<div class="trackTools compareBtns">'+[['off','추적 끔'],['raw','자동 추적'],['final','최종 적용']].map(([v,l])=>btn(l,previewMode===v,"compareView('"+v+"')")).join('')+'</div><div id=measure></div><div class=checks '+(locked()?'hidden':'')+' style="margin:9px 0">'+vis('points','추적점')+vis('vectors','이동선')+vis('reject','제외점')+vis('grid','격자')+vis('anchor','중심 경로')+'</div>'+
 '<div id=traceControl>'+trackingInput('amount','배경 추적 %',0,160)+trackingInput('x','가로 px →',-480,480)+trackingInput('y','세로 px ↓',-270,270)+'</div>'+
 '<p class=hint>100%는 자동 추적값을 그대로 적용합니다. 가로·세로 보정은 모든 프레임의 CG만 이동합니다.</p>'+
 '<div class=trackTools>'+btn('보정값 초기화',false,'clearOffsets()')+btn(locked()?'소품 위치 CSV':'추적 검사 CSV',false,'reportTrack()')+'</div>'+
 '<hr><h3>프레임별 보정 <small id=keyValue></small></h3><p class=hint>뷰어를 드래그해 현재 프레임에 이동 키를 만드세요. 키 사이는 선형으로 이어집니다.</p><div class=row>'+btn('0 키 추가',false,'key([0,0])')+btn('현재 키 삭제',false,'key(null)')+'</div><div class=keyRow id=trackKeys></div>'+
 (locked()?'':'<hr><h3>배경 다시 추적</h3><div class=trackTools>'+btn(editingRegion?'영역 지정 중':'영역 지정',editingRegion,'chooseRegion()')+btn('전체 영역',false,'region=meta[j].rect.slice();editingRegion=false;ui();draw()')+btn('재추적',false,'retrack()')+'</div>'+
 (meta[j].ai?'<label><input type=checkbox '+(skipPeople?'checked':'')+' onchange="skipPeople=this.checked;draw()"> AI 인물 영역 제외</label>':'')+
 '<p class=hint id=roiText></p><p class=hint>고정된 화면 영역 안에서 이전 프레임과 현재 프레임의 특징점을 비교합니다. 움직이는 인물이나 반사를 피해 건물·바닥처럼 무늬가 있는 곳을 고르세요. 재추적하면 자동 추적 데이터만 교체됩니다.</p>')
}
function clearOffsets(){remember();Object.assign(S().track,{x:0,y:0,amount:100});compareView('final')}
function chooseRegion(){play(false);editingRegion=!editingRegion;mode=1;viz.all=true;ui();draw();view.scrollIntoView({block:'nearest'})}
async function retrack(generate=false){
 let roi=region.slice(),exclude=generate||skipPeople
 if(roi[2]<12||roi[3]<12){alert('조금 더 넓은 영역을 선택하세요.');return}
 await job(async()=>{
  let result=await analyse(data[j],roi,exclude,generate)
  if(cancelled)return
  let failed=result.filter(a=>a[3].status==='lost').length
  if(failed&&!confirm(failed+'개 프레임에서 추적이 실패했습니다. 해당 구간은 이전 변환을 유지합니다. 결과를 적용할까요?'))return
  let at=f;data[j]=result;meta[j].region=roi;meta[j].exclude=exclude
  if(generate){meta[j].ai=true;S().roto.use=true}
  dirty=true;shot(j,at)
 })
}
function metrics(){
 let info=data[j][f][3],m=rawAt(f),fin=corrected(f),o=offset(),a=shift(m),b=shift(fin),t=S().track
 let row=(k,v,c='')=>'<div class="metric '+c+'"><span>'+k+'</span><b>'+v+'</b></div>'
 let quality={ref:'기준 F01',weak:'주의 · 점 부족',lost:'실패 · 이전 값 유지',ok:'추적 중'}[info.status]
 let n=info.pts.length
 measure.innerHTML='<div class="metric slate" style="font-size:11px"><span>상태</span><span>채택 / 후보　·　RMS</span></div>'+row(quality,n?info.count+' / '+n+' 점　'+(info.count?info.error.toFixed(2)+' px':'—'):'—',info.status==='weak'||info.status==='lost'?'coral':'slate')+
 row('중심 이동 X / Y',pair(a),'cyan')+row('회전 / 배율',signed(angle(m))+'° / '+(Math.hypot(m.a,m.b)*100).toFixed(1)+'%')+
 row('전체 + 키 보정',pair([t.x+o[0],t.y+o[1]]))+row('최종 X / Y',pair(b),'lime')
 measure.title='채택점 / 후보점 · 채택점의 프레임 간 RMS 오차 (px). 중심 이동은 F01의 화면 중심을 기준으로 합니다.'
 keyValue.textContent='F '+(f+1)+'　'+pair(o)
 trackKeys.innerHTML=Object.keys(t.keys).map(x=>btn('F '+(+x+1),+x===f,'seek('+x+')')).join('')
 roiText.textContent=(editingRegion?'뷰어에서 사각형을 드래그하세요. ':'')+'영역 '+region.join(' · ')+(region.join()!==meta[j].region.join()||skipPeople!==meta[j].exclude?'　변경 후 재추적 필요':'　적용 중')
 let d=inspect
 pointDetails.textContent=d?'이전 ('+Math.round(d[0])+', '+Math.round(d[1])+')  →  현재 ('+Math.round(d[2])+', '+Math.round(d[3])+')　 Δ '+pair([d[2]-d[0],d[3]-d[1]])+' px　·　'+(d[4]?'채택':'제외')+(info.count?'　오차 '+d[5].toFixed(2)+' px':''):editingRegion?'추적할 배경을 드래그한 후 재추적을 누르세요.':!f?'F01은 기준입니다. 다음 프레임으로 이동하면 추적점이 표시됩니다.':info.status==='lost'?'추적 실패 · 직전 변환을 유지했습니다.':'점을 클릭하면 프레임 간 위치와 오차를 확인할 수 있습니다.'
 compareLabel.textContent=({off:'추적 끔',raw:'자동 추적 100%',final:'최종 적용'})[previewMode]
}
function plot(){
 const c=chart.getContext('2d'),w=chart.width,h=chart.height,n=data[j].length,dx=(w-20)/Math.max(1,n-1)
 c.clearRect(0,0,w,h)
 let vals=data[j].map((row,i)=>{if(!locked())return shift(corrected(i));let o=animated(O(),i),p=pixelProject(o,worldSetup(i));return [p.x-o.x,p.y-o.y]}),max=Math.max(2,...vals.flat().map(Math.abs))
 c.fillStyle='#40434b';c.fillRect(0,h/2,w,1)
 for(let [k,color] of [[0,cyan],[1,'#efa0ff']]){
  c.strokeStyle=color;c.lineWidth=2;c.beginPath()
  vals.forEach((v,i)=>c.lineTo(10+i*dx,h/2-(h/2-13)*v[k]/max));c.stroke()
 }
 for(let i=0;i<n;i++){
  let d=data[j][i][3];c.fillStyle=d.status==='lost'?orange:d.status==='weak'?'#ffcf72':'#659882'
  if(locked())c.fillStyle=(spatial().med?.[i]??0)>2?'#ffcf72':'#659882';if(i)c.fillRect(10+dx*i-dx/2,h-7,Math.max(1,dx-1),6)
  if(S().track.keys[i]){c.fillStyle=lime;c.fillRect(7+i*dx,1,6,6)}
 }
 c.fillStyle='white';c.fillRect(9+f*dx,0,2,h);scaleLabel.textContent='±'+Math.ceil(max)+' px'
}
chart.onpointerdown=e=>{chart.setPointerCapture(e.pointerId);chart.onpointermove(e)}
chart.onpointermove=e=>{if(chart.hasPointerCapture(e.pointerId))seek(Math.round((cache.length-1)*(e.offsetX/chart.clientWidth*chart.width-10)/(chart.width-20)))}
function drawTracking(M){if(locked())return worldGuide();
 metrics();plot()
 if(!viz.all&&!editingRegion)return
 const info=data[j][f][3],raw=rawAt(f),A=raw.transformPoint(atCenter),B=M.transformPoint(atCenter)
 ctx.save()
 function line(a,b,color,width=1){
  ctx.strokeStyle=color;ctx.lineWidth=width;ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke()
 }
 function cross(p,color,r){
  ctx.shadowColor='black';ctx.shadowBlur=3
  line({x:p.x-r,y:p.y},{x:p.x+r,y:p.y},color,2)
  line({x:p.x,y:p.y-r},{x:p.x,y:p.y+r},color,2);ctx.shadowBlur=0
 }
 if(viz.grid){
  ctx.save();ctx.transform(M.a,M.b,M.c,M.d,M.e,M.f);ctx.globalAlpha=.55
  for(let x=-4;x<=4;x++)line({x:480+x*96,y:0},{x:480+x*96,y:540},lime)
  for(let y=-2;y<=2;y++)line({x:0,y:270+y*96},{x:960,y:270+y*96},lime)
  ctx.restore()
 }
 if(viz.points){
  for(let d of info.pts){
   let [x,y,u,v,ok]=d,col=ok?cyan:orange
   if(!ok&&!viz.reject)continue
   if(viz.vectors)line({x,y},{x:u,y:v},col,1.25)
   ctx.fillStyle='rgba(0,0,0,.75)';ctx.fillRect(u-2.7,v-2.7,5.4,5.4);ctx.fillStyle=col;ctx.fillRect(u-1.8,v-1.8,3.6,3.6)
  }
  if(inspect){
   let [x,y,u,v]=inspect
   line({x,y},{x:u,y:v},'white',2);ctx.strokeStyle='white';ctx.beginPath();ctx.arc(u,v,10,0,Math.PI*2);ctx.stroke()
  }
 }
 if(viz.anchor){
  ctx.setLineDash([5,4]);ctx.lineWidth=2;ctx.strokeStyle=cyan;ctx.beginPath()
  for(let i=0;i<=f;i++){let p=rawAt(i).transformPoint(atCenter);ctx.lineTo(p.x,p.y)}ctx.stroke()
  ctx.setLineDash([]);cross(atCenter,'#fff',8);cross(A,cyan,14);line(A,B,lime,2);cross(B,lime,7)
  ctx.strokeStyle=lime;ctx.lineWidth=2;ctx.beginPath();ctx.arc(B.x,B.y,10,0,Math.PI*2);ctx.stroke()
  if(B.x<5||B.x>955||B.y<5||B.y>535)cross({x:clamp(B.x,8,952),y:clamp(B.y,8,532)},lime,8)
 }
 if(editingRegion||region.join()!=meta[j].rect.join()){
  ctx.beginPath();ctx.rect(0,0,960,540);ctx.rect(...region);ctx.fillStyle='rgba(0,0,0,.32)';ctx.fill('evenodd')
  ctx.strokeStyle='#ffda78';ctx.lineWidth=2;ctx.setLineDash([6,4]);ctx.strokeRect(...region);ctx.setLineDash([])
 }
 ctx.font='bold 13px system-ui';ctx.fillStyle='rgba(12,16,20,.84)';ctx.fillRect(12,12,208,30);ctx.fillStyle='white'
 ctx.fillText('F '+String(f+1).padStart(3,'0')+'   /   '+compareLabel.textContent+'    '+(f?info.count+' pts':'REF'),23,32)
 ctx.restore()
}
function startTrack(p){if(pin&&locked()){moveToFloor(p);return}
 inspect=null
 if(editingRegion){drag={roi:p};return}
 if(viz.points&&viz.all){
  let min=11
  for(let d of data[j][f][3].pts){
   if(!d[4]&&!viz.reject)continue
   let r=Math.hypot(p.x-d[2],p.y-d[3]);if(r<min){min=r;inspect=d}
  }
 }
 drag={p,base:offset()};draw()
}
function moveTrack(p){
 if(drag.roi){
  let a=drag.roi,[x,y,w,h]=meta[j].rect
  let l=clamp(Math.round(Math.min(a.x,p.x)),x,x+w),t=clamp(Math.round(Math.min(a.y,p.y)),y,y+h)
  region=[l,t,clamp(Math.round(Math.max(a.x,p.x)),x,x+w)-l,clamp(Math.round(Math.max(a.y,p.y)),y,y+h)-t]
  return
 }
 let dx=p.x-drag.p.x,dy=p.y-drag.p.y
 if(!drag.started){
  if(Math.hypot(dx,dy)<3)return
  remember();inspect=null;drag.started=true;previewMode='final';mode=1;ui()
  if(f&&!Object.keys(S().track.keys).length)S().track.keys[0]=[0,0]
 }
 S().track.keys[f]=[round(drag.base[0]+dx),round(drag.base[1]+dy)]
}
function reportTrack(){
 if(locked()){
  let rows=['frame,object,x_px,y_px,relative_z,projected_scale,cam_x,cam_y,cam_z']
  data[j].forEach((_,i)=>{let rig=worldSetup(i);S().objects.forEach((o,k)=>{let p=pixelProject(animated(o,i),rig);rows.push([i+1,k+1,p.x,p.y,p.d,p.scale,...rig.center.toArray()].map(x=>round(x,5)).join(','))})})
  download(new Blob([rows.join('\n')],{type:'text/csv'}),safeName(names[j])+'_projections.csv');return
 }
 let lines=['frame,source_sample,time_s,status,inliers,candidates,rms_px,center_x_px,center_y_px,rotation_deg,scale,amount_pct,offset_x,offset_y,key_x,key_y,final_x,final_y,a,b,c,d,tx,ty']
 data[j].forEach((row,i)=>{
  let d=row[3],m=rawAt(i),t=S().track,F=corrected(i)
  lines.push([i+1,starts[j]+i,(starts[j]+i)/fps(),d.status,d.count,d.pts.length,d.count?d.error:'',...shift(m),angle(m),Math.hypot(m.a,m.b),t.amount,t.x,t.y,...offset(i),...shift(F),...matrixArray(F)].map(v=>typeof v==='number'?round(v,6):v).join(','))
 })
 download(new Blob([lines.join('\n')],{type:'text/csv'}),safeName(names[j])+'_tracking.csv')
}
let fresh=false,cancelled=false,chosen=[],mediaURL='',dirty=false,serial=0
const safeName=s=>s.replace(/[\\/:*?"<>|]/g,'_').trim().slice(0,75)||'Stillframe'
const escapeText=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const fps=()=>meta[j]?.fps||24000/1001
const full=[0,0,960,540]
function metadata(name,fps,rect=full,ai=true){return {name,fps,rect,ai,exclude:ai,region:rect.slice()}}
async function progress(title,n,total){
 if(cancelled)throw Error('cancelled')
 workTitle.textContent=title;meter.value=n/total;workCount.textContent=n+' / '+total+'　 ·　 '+Math.round(100*n/total)+'%'
 await tick()
}
async function job(fn,canCancel=true){
 if(busy.open)return
 play(false);cancelled=false;stopBtn.hidden=!canCancel;stopBtn.disabled=false;busy.oncancel=e=>{e.preventDefault();if(canCancel)cancelled=true}
 busy.showModal()
 try{await progress('준비 중',0,1);await fn()}
 catch(e){if(e.message!=='cancelled'){console.error(e);alert(e.message||'작업 중 오류가 발생했습니다.')}}
 finally{busy.close()}
}
function startImport(isNew){fresh=isNew||!data.length;play(false);mediaFiles.click()}
mediaFiles.onchange=()=>{if(mediaFiles.files.length)prepare([...mediaFiles.files]);mediaFiles.value=''}
function replaceOK(){return !dirty||confirm('저장하지 않은 변경사항이 있습니다. 현재 작업을 닫고 진행할까요?')}
function release(){clip.pause();clip.removeAttribute('src');clip.load();stillPreview.removeAttribute('src');if(mediaURL)URL.revokeObjectURL(mediaURL);mediaURL=''}
importDialog.onclose=release
async function mp4Fps(file){
 // Read only the sample table and media time scale of the video track.
 async function read(at,len){return new DataView(await file.slice(at,at+len).arrayBuffer())}
 async function boxes(from,to){
  let res=[]
  for(let n=0;from+8<=to&&n<300;n++){
   let h=await read(from,16),size=h.getUint32(0),type=String.fromCharCode(...new Uint8Array(h.buffer,4,4)),skip=8
   if(size===1){skip=16;size=Number(h.getBigUint64(8))}
   if(!size||size<skip||from+size>to)break
   res.push({type,start:from+skip,end:from+size});from+=size
  }return res
 }
 let children=b=>boxes(b.start,b.end),child=async(b,t)=>(await children(b)).find(a=>a.type===t)
 let movie=await child({start:0,end:file.size},'moov')
 if(!movie)return
 for(let tr of (await children(movie)).filter(b=>b.type==='trak')){
  let md=await child(tr,'mdia'),hd=await child(md,'hdlr')
  if((await read(hd.start+8,4)).getUint32(0)!==0x76696465)continue
  let info=await read((await child(md,'mdhd')).start,32),scale=info.getUint32(info.getUint8(0)?20:12)
  let box=await child(await child(await child(md,'minf'),'stbl'),'stts')
  let st=await read(box.start,16)
  if(st.getUint32(4)===1&&st.getUint32(12))return scale/st.getUint32(12)
 }
}
function once(el,type){
 return new Promise((resolve,reject)=>{
  function done(){clearTimeout(timer);el.removeEventListener(type,ok);el.removeEventListener('error',fail)}
  function ok(){done();resolve()}
  function fail(){done();reject(Error('영상을 읽지 못했습니다. Chrome에서 재생되는 MP4(H.264), WebM 또는 이미지 시퀀스를 선택하세요.'))}
  let timer=setTimeout(fail,30000)
  el.addEventListener(type,ok);el.addEventListener('error',fail)
 })
}
let sequence=false
async function prepare(files){
 if(!files.length)return
 release();play(false)
 try{
  chosen=files.sort((a,b)=>a.name.localeCompare(b.name,'en',{numeric:true}))
  const src=chosen[0];sequence=chosen.every(a=>/\.(png|jpe?g|webp)$/i.test(a.name))
  if(!sequence&&chosen.length>1)throw Error('영상은 한 번에 한 컷씩 추가하세요. 이미지 시퀀스는 여러 장을 한꺼번에 선택할 수 있습니다.')
  fresh=fresh||!data.length;projField.hidden=!fresh
  importTitle.textContent=fresh?'새 프로젝트':'컷 추가'
  newName.value=cutName.value=src.name.replace(/\.[^.]+$/,'').slice(0,48)
  first.value=sequence?1:0;first.min=sequence?1:0;firstLabel.textContent=sequence?'시작 번호':'시작 (초)'
  clip.hidden=marks.hidden=sequence;stillPreview.hidden=!sequence
  mediaURL=URL.createObjectURL(src)
  let hint=''
  if(sequence){
   stillPreview.src=mediaURL;await stillPreview.decode();hint=chosen.length+'장 · 파일명 순서'
  }else{
   let canPlay=once(clip,'loadeddata');clip.src=mediaURL;await canPlay
   if(!Number.isFinite(clip.duration)||!clip.videoWidth)throw Error('길이를 확인할 수 있는 동영상 파일을 선택하세요.')
   let auto=await mp4Fps(src).catch(()=>0)
   if(auto>=1&&auto<=120){inputFps.value=round(auto,6);hint='FPS 감지됨'}else hint='FPS를 직접 확인하세요'
   hint=clip.videoWidth+' × '+clip.videoHeight+'　·　'+clip.duration.toFixed(2)+'초　·　'+hint
  }
  mediaLabel.textContent=src.name+'　 /　'+hint
  lengthF.value=sequence?Math.min(240,chosen.length):Math.round(+inputFps.value*2)
  syncRange();if(!importDialog.open)importDialog.showModal()
 }catch(e){release();alert(e.message)}
}
clip.ontimeupdate=()=>clockText.textContent=clip.currentTime.toFixed(3)+' s'
function setMark(start){
 clip.pause()
 if(start)first.value=clip.currentTime.toFixed(6)
 else lengthF.value=Math.floor((clip.currentTime-(+first.value))*+inputFps.value+.0001)+1
 syncRange()
}
function syncRange(preview=false){
 let rate=clamp(+inputFps.value||24,1,120);inputFps.value=rate
 let total=sequence?chosen.length:Math.max(1,Math.round(clip.duration*rate))
 let start=clamp(sequence?Math.round(+first.value)-1:Math.round(+first.value*rate),0,total-1)
 first.value=sequence?start+1:round(start/rate,6)
 lengthF.value=clamp(Math.round(+lengthF.value),1,Math.min(240,total-start))
 let n=+lengthF.value
 rangeSummary.textContent=(sequence?chosen[start].name+' → '+chosen[start+n-1].name:(start/rate).toFixed(3)+' → '+((start+n)/rate).toFixed(3)+' s')+'　 ·　 '+n+' F'
 if(preview){
  if(sequence){URL.revokeObjectURL(mediaURL);stillPreview.src=mediaURL=URL.createObjectURL(chosen[start])}
  else {clip.pause();clip.currentTime=start/rate}
 }
 return {rate,n,start}
}
function fitted(w,h){
 let k=Math.min(960/w,540/h),W=Math.max(1,Math.round(k*w)),H=Math.max(1,Math.round(k*h))
 return [Math.floor((960-W)/2),Math.floor((540-H)/2),W,H]
}
async function ingest(){
 clip.pause()
 if(fresh&&!replaceOK())return
 let {rate,n,start}=syncRange(),t=projectName.value,ai=aiOpt.checked
 await job(async()=>{
  let rows=[],plate=surface(),rect
  for(let i=0;i<n;i++){
   await progress('프록시 생성',i,n)
   let source
   if(sequence)source=await createImageBitmap(chosen[start+i])
   else{
    let at=Math.min((start+i+.35)/rate,clip.duration-.001)
    if(clip.seeking||Math.abs(clip.currentTime-at)>.000001){let done=once(clip,'seeked');clip.currentTime=at;await done}
    source=clip
   }
   let size=fitted(source.videoWidth||source.width,source.videoHeight||source.height)
   if(rect&&size.join()!=rect.join())throw Error('이미지 시퀀스의 화면 비율을 통일하세요.')
   rect=size;plate.fillStyle='black';plate.fillRect(0,0,960,540);plate.drawImage(source,...rect)
   if(sequence)source.close()
   rows.push([plate.canvas.toDataURL('image/jpeg',.93),blank])
  }
  let out=await analyse(rows,rect,ai,ai)
  if(cancelled)return
  if(fresh){releaseLibrary();states=[];meta=[];names=[];starts=[];data=[];projectName.value=newName.value.trim()||'새 프로젝트'}
  let label=cutName.value.trim()||'컷 '+(data.length+1)
  data.push(out);names.push(label);starts.push(start);meta.push(metadata(label,rate,rect,ai));states.push(init(data.length-1))
  dirty=true;tab=2;mode=1;importDialog.close();shot(data.length-1,Math.min(12,n-1))
 })
}
function renameCut(){names[j]=meta[j].name=cutLabel.value.trim()||names[j];dirty=true;cutEdit.close();navigation()}
function manageCut(){play(false);cutLabel.value=names[j];cutInfo.textContent=meta[j].rect.slice(2).join(' × ')+'　·　'+round(fps(),3)+' FPS　·　'+data[j].length+' F';cutEdit.showModal()}
function deleteCut(){
 if(!confirm('이 프로젝트에서 선택한 컷과 편집값을 삭제할까요?'))return
 cutEdit.close();for(let a of [names,states,meta,starts,data])a.splice(j,1)
 dirty=true;shot(Math.min(j,data.length-1))
}
function navigation(){
 let loaded=!!data.length;welcome.hidden=loaded;workspace.hidden=!loaded;saveBtn.disabled=exportBtn.disabled=!loaded
 if(!loaded)return
 fpsText.textContent=round(fps(),3)+' FPS'
 proxyText.textContent=meta[j].rect.slice(2).join(' × ')+'　·　PROXY　 /　 '+(meta[j].ai?'AI MATTE':'MANUAL MATTE')
 shots.innerHTML=names.map((n,i)=>btn('<img src="'+data[i][0][0]+'"><span><small>CUT '+String(i+1).padStart(2,'0')+'　'+data[i].length+' F</small>'+escapeText(n)+'</span>',i===j,'shot('+i+')')).join('')
 shots.children[j].scrollIntoView({block:'nearest',inline:'nearest'})
}
function shot(k,at=0){pin=false;
 let id=++serial;solo=false;matSlot=partSlot=0
 playing=false;playBtn.textContent='▶';j=Math.max(0,k);sel=0;f=at;historyStack=[];cache=[];inspect=null;editingRegion=false;previewMode='final'
 navigation()
 if(!data.length){projectName.value='새 프로젝트';dirty=false;return}
 region=meta[j].region.slice();skipPeople=meta[j].exclude
 cache=data[j].map(row=>row.slice(0,2).map(src=>{let a=new Image;a.src=src;return a}))
 strip.innerHTML=Array.from({length:10},(_,i)=>'<img src="'+data[j][Math.round(i*(cache.length-1)/9)][0]+'">').join('')+'<b id=marker></b>'
 ctx.clearRect(0,0,960,540);refresh()
 ready=Promise.all(cache.flat().map(a=>a.decode())).then(()=>{if(id===serial)frame()})
}
function save(){
 if(!data.length)return
 job(async()=>{
  let archive=new JSZip(),list=[],title=projectName.value.trim()||'새 프로젝트'
  for(let k=0;k<data.length;k++){
   await progress('프로젝트 저장',k,data.length)
   list.push(data[k].map(([src,ms,M,d],i)=>{
    archive.file(k+'/'+i+'.jpg',src.split(',')[1],{base64:true})
    if(meta[k].ai)archive.file(k+'/'+i+'-mask.jpg',ms.split(',')[1],{base64:true})
    return [M,d]
   }))
  }
  let assets=await saveAssets(archive);archive.file('project.json',JSON.stringify({version:3,assets,title,meta,states,starts,list,j,f,tab}),{compression:'DEFLATE'})
  let blob=await archive.generateAsync({type:'blob'},p=>{meter.value=p.percent/100;workCount.textContent=Math.floor(p.percent)+' %'})
  download(blob,safeName(title)+'.stillframe');dirty=false
 },false)
}
function validMeta(m){
 const rect=r=>Array.isArray(r)&&r.length===4&&r.every(Number.isInteger)&&r[0]>=0&&r[1]>=0&&r[2]>0&&r[3]>0&&r[0]+r[2]<=960&&r[1]+r[3]<=540
 return (m.preset===undefined||[0,1,2].includes(m.preset))&&typeof m.name==='string'&&Number.isFinite(m.fps)&&m.fps>=1&&m.fps<=120&&rect(m.region)&&rect(m.rect)&&typeof m.ai==='boolean'&&typeof m.exclude==='boolean'
}
async function loadProject(src){
 if(!replaceOK())return
 await job(async()=>{
  let d,newData,newMeta,lib=new Map()
  if(/\.json$/i.test(src.name)){
   throw Error('프로젝트는 .stillframe 형식을 선택하세요. 카메라 JSON은 매치무브 패널에서 불러오세요.')
  }else{
   let z=await JSZip.loadAsync(src);d=JSON.parse(await z.file('project.json').async('string'))
   if(d.version!==3||!d.meta.length||!d.meta.every(validMeta)||d.meta.length!==d.list.length)throw Error('프로젝트 형식을 확인하세요.')
   if(d.meta.some((m,i)=>m.spatial&&!checkCamera(m.spatial,d.list[i].length)))throw Error('카메라 데이터가 올바르지 않습니다.')
 newMeta=d.meta;newData=[];lib=await readAssets(z,d.assets)
   for(let k=0;k<newMeta.length;k++){
    let rows=[],n=d.list[k].length
    if(!n||n>240)throw Error('컷 길이가 잘못되었습니다.')
    async function jpeg(path){return 'data:image/jpeg;base64,'+await z.file(path).async('base64')}
    for(let i=0;i<n;i++){
     if(i%10===0)await progress('프로젝트 열기 · '+(k+1)+' / '+newMeta.length,i,n)
     let [m,diag]=d.list[k][i]
     if(!Array.isArray(m)||m.length!==6||!m.every(Number.isFinite)||!['ok','weak','ref','lost'].includes(diag.status)||!Number.isInteger(diag.count)||!Number.isFinite(diag.error)||!diag.pts.every(p=>Array.isArray(p)&&p.length===6&&p.every(Number.isFinite)))throw Error('추적 데이터를 읽을 수 없습니다.')
     rows.push([await jpeg(k+'/'+i+'.jpg'),newMeta[k].ai?await jpeg(k+'/'+i+'-mask.jpg'):blank,m,diag])
    }
    newData.push(rows)
   }
  }
  if(!Array.isArray(d.states)||!valid(d,newData)||d.starts.length!==newData.length||!d.starts.every(Number.isSafeInteger)||!Number.isSafeInteger(d.f)||d.f<0||d.f>=newData[d.j].length||![0,1,2,3,4].includes(d.tab))throw Error('프로젝트 데이터가 올바르지 않습니다.')
  if(cancelled)return
  for(let s of d.states){
   if(s.light.env&&lib.get(s.light.env)?.kind!=='env')throw Error('환경맵 누락')
   for(let o of s.objects){
    if(o.type===10&&!lib.get(o.asset)?.root||o.type!==10&&o.asset)throw Error('모델 파일 누락')
    for(let mat of Object.values(o.mats||{}))for(let key of ['baseColor','emission'])if(key in mat&&!/^#[a-f0-9]{6}$/i.test(mat[key]))throw Error('재질 색상 오류')
   }
   for(let key of Object.keys(lightDefaults))if(typeof lightDefaults[key]==='string'&&key in s.light&&!/^#[a-f0-9]{6}$/i.test(s.light[key]))throw Error('조명 색상 오류')
  }
  releaseLibrary();library=lib
 projectName.value=String(d.title);states=d.states;meta=newMeta;names=meta.map(m=>m.name);data=newData.slice();starts=d.starts;tab=d.tab;mode=tab===3?3:1;pen=0;dirty=false;shot(d.j,d.f)
 })
}
file.onchange=()=>{if(file.files[0])loadProject(file.files[0]);file.value=''}
window.ondragover=e=>e.preventDefault()
window.ondrop=e=>{e.preventDefault();if(document.querySelector('dialog[open]'))return;let files=[...e.dataTransfer.files];if(!files.length)return;if(/\.(zip|json|stillframe)$/i.test(files[0].name))loadProject(files[0]);else{fresh=!data.length;prepare(files)}}
window.onbeforeunload=e=>{if(dirty){e.preventDefault();e.returnValue=''}}

meta=[];names=[];states=[]
projectName.value='새 프로젝트'
shot(0);loop(0)
