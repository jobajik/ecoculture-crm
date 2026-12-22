// 3D-сцена магазина: теплица с выбранной культурой, стол упаковки, фургон. Ничего не знает о складе и ценах:
// получает культуру (`crop`), строки заказа с числом коробок (`sync`) и команду уехать (`depart`).
// Цветы — кадры из роликов владельца на карточках (`public/scene/*.webp`, по 4 вида), остальное — геометрия.
import * as T from 'three';
import {RoomEnvironment} from 'three/examples/jsm/environments/RoomEnvironment.js';
import {RoundedBoxGeometry} from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js';
const reduce=matchMedia('(prefers-reduced-motion:reduce)').matches;
const ease=t=>t<0?0:t>1?1:t*t*(3-2*t),back=t=>{t=Math.min(1,Math.max(0,t))-1;return 1+2.2*t*t*t+1.2*t*t};
const V=(x,y,z)=>new T.Vector3(x,y,z);
export function createScene(canvas,CROPS,hooks){
 const R=new T.WebGLRenderer({canvas,antialias:true,alpha:true,powerPreference:'high-performance'});
 R.setClearColor(0,0);R.shadowMap.enabled=true;R.shadowMap.type=T.PCFShadowMap;R.toneMapping=T.NeutralToneMapping;R.toneMappingExposure=1.02;
 const S=new T.Scene(),cam=new T.PerspectiveCamera(13,1,5,260);
 const pm=new T.PMREMGenerator(R);S.environment=pm.fromScene(new RoomEnvironment(),.03).texture;S.environmentIntensity=.55;
 const sun=new T.DirectionalLight('#fff1d8',2.7);sun.position.set(-9,15,9);sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);Object.assign(sun.shadow.camera,{left:-13,right:13,top:12,bottom:-12,near:2,far:45});sun.shadow.bias=-.0006;sun.shadow.normalBias=.03;sun.shadow.radius=4;S.add(sun,sun.target);sun.target.position.set(0,0,-2);
 S.add(new T.HemisphereLight('#ffffff','#c9b9a0',.7));
 const std=(color,roughness=.6,metalness=0,o={})=>new T.MeshStandardMaterial({color,roughness,metalness,...o});
 const paint=new T.MeshPhysicalMaterial({color:'#fbfaf5',roughness:.32,clearcoat:.8,clearcoatRoughness:.12});
 const M={frame:std('#f5f5ef',.45,.1),concrete:std('#e6e0d2',.9),gutter:std('#f3f1e8',.55),soil:std('#33432c',1),steel:std('#cfd4d2',.3,.8),dark:std('#22282a',.55),tire:std('#1c1e1f',.85),
  window:new T.MeshPhysicalMaterial({color:'#24363c',roughness:.08,metalness:.2,clearcoat:1}),green:std('#1d4a30',.5),inner:std('#d8cfb9',.8),ply:std('#c79a62',.75),
  glass:new T.MeshPhysicalMaterial({color:'#e9fbff',roughness:.05,transparent:true,opacity:.2,side:T.DoubleSide,depthWrite:false,envMapIntensity:2.2}),
  lamp:std('#fff6d8',.3,0,{emissive:'#ffd98a',emissiveIntensity:0}),red:std('#b3261e',.3,0,{emissive:'#ff2a14',emissiveIntensity:0}),orange:std('#e98324',.3)};
 const mesh=(g,m,p,parent=S,o={})=>{const x=new T.Mesh(g,m);p&&x.position.set(...p);x.castShadow=o.cast!==false;x.receiveShadow=o.receive!==false;parent.add(x);return x};
 const box=(w,h,d,m,p,par,r=0)=>mesh(r?new RoundedBoxGeometry(w,h,d,3,r):new T.BoxGeometry(w,h,d),m,p,par);
 /* земля и дорога */
 const ground=mesh(new T.PlaneGeometry(200,120),new T.ShadowMaterial({opacity:.17}),[0,-.13,0],S,{cast:false});ground.rotation.x=-Math.PI/2;
 const roadM=std('#777',.95);const road=mesh(new T.PlaneGeometry(200,4.5),roadM,[0,-.12,2.25],S,{cast:false});road.rotation.x=-Math.PI/2;
 {const g=[];for(let x=-60;x<60;x+=2.4){const q=new T.PlaneGeometry(1.15,.1);q.rotateX(-Math.PI/2);q.translate(x,-.11,4.02);g.push(q)}mesh(mergeGeometries(g),new T.MeshBasicMaterial({color:'#fff8ea',transparent:true,opacity:.75}),null,S,{cast:false,receive:false})}
 /* теплица, два пролёта */
 const GX=4.3,Z0=-3.1,Z1=-10.3,EH=2.75,RH=3.75,gh=new T.Group();S.add(gh);
 mesh(new RoundedBoxGeometry(GX*2+1.1,.22,8.4,4,.1),M.concrete,[0,-.02,-6.7],gh);
 {const bars=[],bar=(a,b,t=.07)=>{const d=b.clone().sub(a),l=d.length(),g=new T.BoxGeometry(t,t,l+t*.6);g.applyMatrix4(new T.Matrix4().lookAt(a,b,Math.abs(d.y)/l>.98?V(1,0,0):V(0,1,0)));g.translate((a.x+b.x)/2,(a.y+b.y)/2,(a.z+b.z)/2);bars.push(g)};
  const nz=6,zs=Array.from({length:nz+1},(_,i)=>Z0+(Z1-Z0)*i/nz);
  for(const x of[-GX,0,GX]){for(const z of zs)if(x||z===Z0||z===Z1||1)bar(V(x,.05,z),V(x,EH,z),x?.09:.08);bar(V(x,EH,Z0),V(x,EH,Z1),.11)}
  for(const c of[-GX/2,GX/2]){bar(V(c,RH,Z0),V(c,RH,Z1),.08);for(const z of zs){bar(V(c-GX/2,EH,z),V(c,RH,z),.055);bar(V(c+GX/2,EH,z),V(c,RH,z),.055)}
   bar(V(c-GX/2,EH,Z0),V(c+GX/2,EH,Z0),.08);bar(V(c-GX/2,EH,Z1),V(c+GX/2,EH,Z1),.08);bar(V(c,EH,Z0),V(c,RH,Z0),.05)}
  for(const x of[-GX,GX])bar(V(x,1.35,Z0),V(x,1.35,Z1),.05);bar(V(-GX,1.35,Z1),V(GX,1.35,Z1),.05);
  mesh(mergeGeometries(bars),M.frame,null,gh);
  const quad=(a,b,c,d)=>{const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute([...a,...b,...c,...a,...c,...d],3));g.computeVertexNormals();return g},gl=[];
  for(const c of[-GX/2,GX/2])for(const s of[-1,1])gl.push(quad([c+s*GX/2,EH,Z0],[c+s*GX/2,EH,Z1],[c,RH,Z1],[c,RH,Z0]));
  for(const x of[-GX,GX])gl.push(quad([x,.1,Z0],[x,.1,Z1],[x,EH,Z1],[x,EH,Z0]));gl.push(quad([-GX,.1,Z1],[GX,.1,Z1],[GX,EH,Z1],[-GX,EH,Z1]));
  mesh(mergeGeometries(gl),M.glass,null,gh,{cast:false,receive:false});
  const pipes=[];for(const x of[-3.23,-2.15,-1.07,1.07,2.15,3.23])for(const o of[-.13,.13]){const p=new T.CylinderGeometry(.035,.035,6.7,8);p.rotateX(Math.PI/2);p.translate(x+o,.15,-6.7);pipes.push(p)}mesh(mergeGeometries(pipes),M.frame,null,gh)}
 const BEDS=[-3.45,-1.55,1.55,3.45].map(x=>x*.93);
 for(const x of BEDS){box(1.5,.34,6.9,M.gutter,[x,.26,-6.7],gh,.06);box(1.34,.04,6.74,M.soil,[x,.43,-6.7],gh)}
 /* растения: снимки цветов на карточках, повернуты к камере */
 const AZ=.2,EL=.62,uT={value:0},plants={},W=.96,H=1.6,PG=new T.PlaneGeometry(W,H,1,4);PG.translate(0,H/2-.04,0);
 {const c=[];const p=PG.attributes.position;for(let i=0;i<p.count;i++){const y=p.getY(i)/H,s=.5+.5*Math.min(1,Math.max(0,y*1.9));c.push(s,s,s)}PG.setAttribute('color',new T.Float32BufferAttribute(c,3))}
 const patch=m=>{m.onBeforeCompile=s=>{s.uniforms.uT=uT;s.vertexShader='attribute vec2 aC;uniform float uT;\n'+s.vertexShader.replace('#include <uv_vertex>','#include <uv_vertex>\nvMapUv=vec2((aC.x+(aC.y>.5?1.-uv.x:uv.x))*.25,uv.y);').replace('#include <begin_vertex>',`#include <begin_vertex>
 float k=uv.y*uv.y;transformed.x+=sin(uT*1.3+instanceMatrix[3][0]*1.7+instanceMatrix[3][2]*.9)*.028*k;`)};return m};
 const loader=new T.TextureLoader();
 for(const k in CROPS){const tx=loader.load('/scene/'+k+'.webp');tx.colorSpace=T.SRGBColorSpace;tx.anisotropy=8;
  const mt=patch(new T.MeshBasicMaterial({map:tx,alphaTest:.42,vertexColors:true,side:T.DoubleSide,toneMapped:false,alphaToCoverage:true})),dm=patch(new T.MeshDepthMaterial({depthPacking:T.RGBADepthPacking,map:tx,alphaTest:.5,side:T.DoubleSide}));
  const list=[];for(const b of BEDS)for(let j=0;j<15;j++)for(let i=0;i<4;i++)list.push({x:b+(i-1.5)*.34+(Math.random()-.5)*.1+(j%2?.07:-.07),z:-3.5-j*.455+(Math.random()-.5)*.14,s:.92+Math.random()*.24,g:0,cut:0,d:j*.034+Math.random()*.16+Math.abs(b)*.03,c:Math.random()*4|0,f:Math.random()>.5?1:0});
  const g=PG.clone();g.setAttribute('aC',new T.InstancedBufferAttribute(new Float32Array(list.flatMap(p=>[p.c,p.f])),2));
  const im=new T.InstancedMesh(g,mt,list.length);im.customDepthMaterial=dm;im.castShadow=true;im.frustumCulled=false;im.userData.crop=k;S.add(im);plants[k]={im,list,tx,t:0,on:false,dirty:true}}
 const O=new T.Object3D();O.rotation.order='YXZ';
 function writePlants(P){P.list.forEach((p,i)=>{const s=Math.max(.0001,p.g*(1-p.cut));O.position.set(p.x,.44,p.z);O.rotation.set(-.2,AZ,0);O.scale.set(p.s*(.4+.6*s)*(s<.01?0:1),p.s*s,p.s);O.updateMatrix();P.im.setMatrixAt(i,O.matrix)});P.im.instanceMatrix.needsUpdate=true;P.im.visible=P.list.some(p=>p.g>.01)}
 /* машина */
 const van=new T.Group();S.add(van);const FL=1.04,BX0=-3.15,BX1=1.05,BZ=1.12,BH=2.05,ZC=2.0,XC=.75;van.position.set(XC,0,ZC);
 const body=new T.Group();van.add(body);
 box(BX1-BX0+.1,.12,BZ*2,M.dark,[(BX0+BX1)/2,FL-.09,0],body);box(BX1-BX0,.05,BZ*2-.08,M.ply,[(BX0+BX1)/2,FL,0],body);
 box(BX1-BX0+.12,.1,BZ*2+.1,paint,[(BX0+BX1)/2,FL+BH,0],body,.04);box(BX1-BX0,BH,.06,paint,[(BX0+BX1)/2,FL+BH/2,-BZ],body);
 box(.07,BH,BZ*2,paint,[BX0,FL+BH/2,0],body);box(.07,BH,BZ*2,paint,[BX1,FL+BH/2,0],body);
 for(const x of[BX0,BX1])box(.13,BH+.05,.13,M.frame,[x,FL+BH/2,BZ-.02],body,.03);box(BX1-BX0,.15,.07,M.green,[(BX0+BX1)/2,FL-.08,BZ+.02],body);
 const roll=mesh(new T.CylinderGeometry(.11,.11,BX1-BX0-.1,18),M.green,[(BX0+BX1)/2,FL+BH-.1,BZ+.07],body);roll.rotation.z=Math.PI/2;
 const cc=document.createElement('canvas');cc.width=2048;cc.height=1024;const cg=cc.getContext('2d'),ct=new T.CanvasTexture(cc);ct.colorSpace=T.SRGBColorSpace;ct.anisotropy=8;
 const drawCurtain=()=>{cg.fillStyle='#1d4a30';cg.fillRect(0,0,2048,1024);cg.fillStyle='rgba(255,255,255,.035)';for(let i=0;i<2048;i+=128)cg.fillRect(i,0,64,1024);cg.fillStyle='#fff8ea';cg.textAlign='center';cg.textBaseline='middle';cg.font="800 238px 'Unbounded Variable',sans-serif";let w=cg.measureText('ecoculture').width;cg.font=`800 ${Math.floor(238*1780/w)}px 'Unbounded Variable',sans-serif`;cg.fillText('ecoculture',1024,455);cg.font="500 74px 'Unbounded Variable',sans-serif";cg.fillText('цветы с теплицы',1024,690);ct.needsUpdate=true};drawCurtain();
 const cGeo=new T.PlaneGeometry(BX1-BX0-.12,BH-.1);cGeo.translate(0,-(BH-.1)/2,0);const curtain=mesh(cGeo,new T.MeshStandardMaterial({map:ct,roughness:.65,side:T.DoubleSide}),[(BX0+BX1)/2,FL+BH-.08,BZ+.07],body);curtain.scale.y=.001;
 /* кабина: профиль сбоку, выдавлен по ширине */
 const prof=(pts,r=.12)=>{const s=new T.Shape(),n=pts.length;pts.forEach((p,i)=>{const a=pts[(i+n-1)%n],b=pts[(i+1)%n],q=(u)=>{const dx=u[0]-p[0],dy=u[1]-p[1],l=Math.hypot(dx,dy),k=Math.min(p[2]??r,l*.45)/l;return[p[0]+dx*k,p[1]+dy*k]},A=q(a),B=q(b);i?s.lineTo(...A):s.moveTo(...A);s.quadraticCurveTo(p[0],p[1],...B)});s.closePath();return s};
 const ext=(sh,d,m,bev=.07)=>{const g=new T.ExtrudeGeometry(sh,{depth:d-bev*2,bevelEnabled:bev>0,bevelThickness:bev,bevelSize:bev,bevelOffset:-bev,bevelSegments:5,curveSegments:14});g.translate(0,0,-(d-bev*2)/2);return mesh(g,m,null,body)};
 const CW=2.02;ext(prof([[1.14,.5,.05],[3.42,.5,.16],[3.46,1.12,.2],[3.2,1.36,.25],[2.62,1.5,.16],[2.06,2.42,.26],[1.14,2.46,.12]]),CW,paint,.09);
 for(const s of[-1,1]){const g=new T.ShapeGeometry(prof([[1.42,1.5,.06],[2.42,1.5,.1],[1.97,2.22,.12],[1.42,2.24,.07]]),10);const w=mesh(g,M.window,[0,0,s*(CW/2+.006)],body);if(s<0){w.material=M.window.clone();w.material.side=T.BackSide}
  box(.02,.95,.012,M.steel,[1.34,1.1,s*(CW/2)],body);box(.02,.75,.012,M.steel,[2.5,1.05,s*(CW/2)],body);box(.2,.045,.03,M.dark,[1.52,1.3,s*(CW/2+.01)],body,.012);
  box(.1,.3,.16,M.dark,[2.5,1.72,s*(CW/2+.17)],body,.045);box(.06,.05,.2,M.dark,[2.42,1.6,s*(CW/2+.06)],body);
  box(.14,.2,.42,M.lamp,[3.4,.98,s*.72],body,.05);box(.05,.07,.12,M.orange,[3.3,.98,s*(CW/2-.03)],body,.02)}
 {const a=V(2.62,1.5,0),b=V(2.06,2.42,0),l=a.distanceTo(b),w=mesh(new RoundedBoxGeometry(l-.26,.03,CW-.3,3,.014),M.window,[(a.x+b.x)/2-.005,(a.y+b.y)/2-.01,0],body);w.rotation.z=Math.atan2(b.y-a.y,b.x-a.x)}
 box(.12,.24,.95,M.dark,[3.45,.95,0],body,.03);for(const y of[.88,.95,1.02])box(.03,.022,.86,M.steel,[3.515,y,0],body);box(.2,.26,CW+.04,M.dark,[3.42,.55,0],body,.07);box(.03,.12,.5,std('#fff'),[3.53,.55,0],body,.01);
 {const g=new T.ExtrudeGeometry(prof([[1.1,2.36,.05],[2.0,2.36,.2],[1.5,2.95,.3],[1.1,3.0,.08]]),{depth:1.6,bevelEnabled:true,bevelSize:.05,bevelThickness:.05,bevelSegments:4});g.translate(0,0,-.8);mesh(g,paint,null,body)}
 for(const s of[-1,1])box(.05,.24,.14,M.red,[BX0-.05,FL-.05,s*.9],body,.02);
 const wheels=[];for(const x of[-1.95,2.5])for(const s of[-1,1]){const w=new T.Group();w.position.set(x,.44,s*(CW/2-.12));van.add(w);wheels.push(w);const t=mesh(new T.CylinderGeometry(.44,.44,.28,36),M.tire,null,w);t.rotation.x=Math.PI/2;const h=mesh(new T.CylinderGeometry(.27,.27,.3,24),M.steel,null,w);h.rotation.x=Math.PI/2;const h2=mesh(new T.CylinderGeometry(.09,.09,.33,12),M.dark,null,w);h2.rotation.x=Math.PI/2;for(let i=0;i<5;i++){const a=i/5*6.283,b=mesh(new T.CylinderGeometry(.045,.045,.31,8),M.dark,[Math.cos(a)*.18,Math.sin(a)*.18,0],w);b.rotation.x=Math.PI/2}
  const ar=mesh(new T.TorusGeometry(.49,.045,8,28,Math.PI),M.dark,[x,.44,s*(CW/2+.005)],body)}
 for(const s of[-1,1]){box(3.0,.09,.06,M.dark,[.1,.62,s*1.0],body)}
 /* стол упаковки */
 const TX=-4.5,TZ=1.5,TY=.86;{box(1.35,.07,2.2,M.steel,[TX,TY-.04,TZ],S,.03);const g=[];for(const x of[-.58,.58])for(const z of[-.98,.98]){const b=new T.BoxGeometry(.06,.72,.06);b.translate(TX+x,.44,TZ+z);g.push(b);const c=new T.SphereGeometry(.075,12,8);c.translate(TX+x,-.03,TZ+z);g.push(c)}const s=new T.BoxGeometry(1.2,.04,2);s.translate(TX,.3,TZ);g.push(s);mesh(mergeGeometries(g),M.steel)}
 /* коробки */
 const BW=.8,BHh=.385,BD=2.04,kraft=std('#d9b27c',.85),kraftIn=std('#a57f4d',.95),texs={};
 function faceTex(L){const id=L.crop+L.label;if(texs[id])return texs[id];const c=document.createElement('canvas');c.width=560;c.height=256;const g=c.getContext('2d'),C=CROPS[L.crop];g.fillStyle='#dcb681';g.fillRect(0,0,560,256);g.fillStyle=C.box;g.fillRect(0,150,560,106);g.fillStyle='#17301f';g.font="800 60px 'Unbounded Variable',sans-serif";g.fillText('ecoculture',30,96);g.font="500 46px 'Unbounded Variable',sans-serif";const t=L.label;const w=g.measureText(t).width;if(w>500)g.font=`500 ${46*500/w}px 'Unbounded Variable',sans-serif`;g.fillText(t,30,220);const t2=new T.CanvasTexture(c);t2.colorSpace=T.SRGBColorSpace;t2.anisotropy=8;const m=new T.MeshStandardMaterial({map:t2,roughness:.8});return texs[id]=m}
 const lidG=new RoundedBoxGeometry(BW-.01,.05,BD-.02,2,.018),wallX=new T.BoxGeometry(BW-.04,BHh-.05,.03),wallZ=new T.BoxGeometry(.03,BHh-.05,BD-.05),botG=new T.BoxGeometry(BW-.05,.03,BD-.05);
 const COLS=5,ROWS=5,CAP=COLS*ROWS,slot=i=>V(BX1-.07-BW/2-(i%COLS)*(BW+.012),FL+.03+(i/COLS|0)*(BHh+.004),.02);
 function carton(L){const g=new T.Group();mesh(botG,kraftIn,[0,.02,0],g);const f=mesh(wallX,[kraft,kraft,kraft,kraft,faceTex(L),kraft],[0,(BHh-.05)/2,BD/2-.03],g);mesh(wallX,kraft,[0,(BHh-.05)/2,-BD/2+.03],g);for(const s of[-1,1])mesh(wallZ,kraft,[s*(BW/2-.03),(BHh-.05)/2,0],g);const lid=mesh(lidG,kraft,[0,BHh-.03,0],g);const band=mesh(new T.BoxGeometry(.16,.006,BD-.02),std(CROPS[L.crop].box,.7),[0,.028,0],lid);g.traverse(o=>{o.userData.carton=g});g.scale.setScalar(.001);g.userData={L};g.traverse(o=>{if(o!==g)o.userData.carton=g});return g}
 const cartons=[];let clock=0,anims=[];
 const run=(dur,fn,delay=0,end)=>anims.push({t0:clock+delay,dur:reduce?.001:dur,fn,end});
 const flyM={};function flower(crop,from,to,delay,dur){const P=plants[crop];if(!flyM[crop])flyM[crop]=[0,1,2,3].map(c=>{const t=P.tx.clone();t.repeat.set(.25,1);t.offset.set(c*.25,0);t.needsUpdate=true;return new T.MeshBasicMaterial({map:t,alphaTest:.4,toneMapped:false,side:T.DoubleSide})});
  const m=new T.Mesh(flyG,flyM[crop][Math.random()*4|0]);m.visible=false;m.castShadow=true;S.add(m);const mid=from.clone().lerp(to,.45);mid.y+=2.6;run(dur,(k)=>{m.visible=k>0;const e=ease(k),a=from.clone().lerp(mid,e),b=mid.clone().lerp(to,e);m.position.copy(a.lerp(b,e));m.rotation.set(-.2,AZ,-1.45*ease(k*1.15));m.scale.setScalar(1-.45*ease(k))},delay,()=>S.remove(m))}
 const flyG=new T.PlaneGeometry(W,H);
 function pick(crop,n){const P=plants[crop],L=P.list.filter(p=>p.cut<.01).sort((a,b)=>(b.z-a.z)+(Math.random()-.5)*2.4).slice(0,n);return L}
 function harvest(crop,to,n,delay){pick(crop,n).forEach((p,i)=>{const d=delay+i*.055;flower(crop,V(p.x,1.2,p.z),to,d,.78);run(.12,k=>{p.cut=ease(k);plants[crop].dirty=true},d);run(1.3,k=>{p.cut=1-ease(k);plants[crop].dirty=true},d+2.2)})}
 let busy=0;const world=v=>v.clone().add(van.position);
 function add(L){const c=carton(L);c.userData.i=cartons.length;cartons.push(c);S.add(c);c.position.set(TX,TY,TZ);const u=c.userData,lid=c.children[c.children.length-1];u.state='pack';const d=Math.max(0,busy-clock);busy=clock+d+(d>.9?.13:.5);if(reduce){busy=clock}
  const fl=d<1.6;lid.position.y=BHh+.5;lid.visible=false;run(.35,k=>c.scale.setScalar(Math.max(.001,back(k))),d);
  if(fl)harvest(L.crop,V(TX,TY+.28,TZ),6,d+.05);const t1=d+(fl?.98:.3);
  run(.22,k=>{lid.visible=k>0;lid.position.y=BHh-.03+.5*(1-ease(k))},t1);
  run(.85,k=>{if(k<=0)return;u.state='fly';const p0=V(TX,TY,TZ),p3=world(slot(Math.min(u.i,CAP-1))),p1=V(TX+.4,3.3,TZ+2.6),p2=p3.clone().add(V(-.1,.3,3.1)),e=ease(k),q=1-e;c.position.set(0,0,0).addScaledVector(p0,q*q*q).addScaledVector(p1,3*q*q*e).addScaledVector(p2,3*q*e*e).addScaledVector(p3,e*e*e);c.rotation.y=Math.sin(k*Math.PI)*.35},t1+.26,()=>{u.state='in';c.rotation.y=0;c.visible=u.i<CAP;run(.3,k=>{body.position.y=-.045*Math.sin(k*Math.PI)})})}
 function remove(c){const i=cartons.indexOf(c);if(i<0)return;cartons.splice(i,1);cartons.forEach((x,j)=>x.userData.i=j);c.userData.state='out';const p=c.position.clone();run(.55,k=>{const e=ease(k);c.position.set(p.x-1.2*e,p.y+1.2*Math.sin(e*2),p.z+2.4*e);c.scale.setScalar(Math.max(.001,1-e*e))},0,()=>S.remove(c))}
 function settle(dt){cartons.forEach(c=>{if(c.userData.state!=='in')return;c.visible=c.userData.i<CAP;c.position.lerp(world(slot(Math.min(c.userData.i,CAP-1))),reduce?1:1-Math.exp(-dt*9))})}
 let mode='idle',vx=0;
 function sync(lines){/* lines: [{key,crop,label,boxes}] */
  const want={};lines.forEach(l=>want[l.key]=l);const have={};cartons.forEach(c=>{(have[c.userData.L.key]??=[]).push(c)});
  for(const k in have){const n=want[k]?want[k].boxes:0;while(have[k].length>n)remove(have[k].pop())}
  for(const l of lines){let n=(have[l.key]||[]).length;while(n<l.boxes&&cartons.length<CAP+4){add(l);n++}}}
 function extra(L){const c=cartons.filter(c=>c.userData.L.key===L.key).pop();if(c)harvest(L.crop,c.userData.state==='in'?c.position.clone().add(V(0,.3,.7)):V(TX,TY+.3,TZ),4,0)}
 function depart(done){mode='go';const wait=Math.max(0,busy-clock)+(cartons.some(c=>c.userData.state!=='in')?2:0);
  run(.95,k=>{curtain.scale.y=Math.max(.001,ease(k))},wait);run(.3,k=>{M.lamp.emissiveIntensity=2.6*k;M.red.emissiveIntensity=2*k},wait+.95);
  run(.6,k=>{body.position.y=.012*Math.sin(k*70)},wait+1.15);
  const x0=van.position.x;run(2.7,k=>{const e=k*k*(1+.35*k)/1.35,x=x0+26*e;const dx=x-van.position.x;move(dx);body.rotation.z=.02*Math.sin(Math.min(1,k*3)*Math.PI)},wait+1.6);
  run(.01,()=>{},wait+4.4,()=>{cartons.splice(0).forEach(c=>S.remove(c));curtain.scale.y=.001;mode='away';done()})}
 function move(dx){van.position.x+=dx;cartons.forEach(c=>{if(c.userData.state==='in')c.position.x+=dx});wheels.forEach(w=>w.rotation.z-=dx/.44)}
 function arrive(){if(mode!=='away')return;mode='come';van.position.x=XC-24;run(2.4,k=>{const e=1-Math.pow(1-k,3);move(XC-24+24*e-van.position.x)},0,()=>{mode='idle';M.lamp.emissiveIntensity=0;M.red.emissiveIntensity=0})}
 /* выбор культуры */
 let cur=null;const col=new T.Color(),colT=new T.Color();
 function crop(k){if(cur===k)return;for(const j in plants){const P=plants[j];P.t=0;P.from=P.list.map(p=>p.g);P.on=j===k}cur=k;colT.set(CROPS[k].road);if(reduce)col.copy(colT)}
 /* камера */
 let vw=1,vh=1,inset={l:0,r:0,t:0,b:0},px=0,py=0,tx=0,ty=0;const C0=V(-.35,1.25,-2.6);
 function size(w,h,i){vw=w;vh=h;inset=i;R.setPixelRatio(Math.min(devicePixelRatio||1,w<721?2:1.75));R.setSize(w,h,false);
  const fw=w-i.l-i.r,fh=h-i.t-i.b;cam.aspect=w/h;const need=Math.max(12.9/fw,(w<861?11.6:11.7)/fh)*h;/* сколько метров по высоте кадра */cam.userData.dist=need/2/Math.tan(cam.fov*Math.PI/360);
  cam.setViewOffset(w,h,(i.r-i.l)/2,(i.b-i.t)/2,w,h);look();R.render(S,cam)}
 function look(){const a=AZ+px*.1,e=EL+py*.05,d=cam.userData.dist||30;cam.position.set(C0.x+d*Math.sin(a)*Math.cos(e),C0.y+d*Math.sin(e),C0.z+d*Math.cos(a)*Math.cos(e));cam.lookAt(C0)}
 const ray=new T.Raycaster(),nd=new T.Vector2();
 function hit(x,y){nd.set(x/vw*2-1,1-y/vh*2);cam.updateMatrixWorld();ray.setFromCamera(nd,cam);const h=ray.intersectObjects(cartons,true)[0];if(h&&h.object.userData.carton?.userData.state==='in'&&mode==='idle')return{type:'box',key:h.object.userData.carton.userData.L.key};
  const p=new T.Vector3();for(const[y0]of[[1.1]]){if(ray.ray.intersectPlane(new T.Plane(V(0,1,0),-y0),p)&&Math.abs(p.x)<GX&&p.z<Z0-.1&&p.z>Z1)return{type:'plants'}}return null}
 canvas.addEventListener('pointermove',e=>{const r=canvas.getBoundingClientRect();tx=(e.clientX-r.left)/vw*2-1;ty=(e.clientY-r.top)/vh*2-1;canvas.style.cursor=hit(e.clientX-r.left,e.clientY-r.top)?'pointer':''});
 canvas.addEventListener('click',e=>{const r=canvas.getBoundingClientRect(),h=hit(e.clientX-r.left,e.clientY-r.top);if(h)hooks.hit(h)});
 document.fonts&&document.fonts.load("800 60px 'Unbounded Variable'",'ecoculture цветы').then(()=>{drawCurtain();for(const k in texs)delete texs[k]});
 function step(dt){clock+=dt;if(!reduce)uT.value+=dt;
  for(const a of anims.slice()){if(clock<a.t0)continue;const k=Math.min(1,(clock-a.t0)/a.dur);a.fn(k);if(k>=1){anims.splice(anims.indexOf(a),1);a.end&&a.end()}}
  for(const j in plants){const P=plants[j];if(P.from&&P.t<2.2){P.t+=reduce?9:dt;P.list.forEach((p,i)=>{p.g=P.on?P.from[i]+(1-P.from[i])*back((P.t-.28-p.d)/.75):P.from[i]*(1-ease((P.t-p.d*.4)/.3))});P.dirty=true}if(P.dirty){writePlants(P);P.dirty=false}}
  if(mode==='idle')settle(dt);col.lerp(colT,1-Math.exp(-dt*5));roadM.color.copy(col);
  if(!reduce){px+=(tx-px)*(1-Math.exp(-dt*3));py+=(ty-py)*(1-Math.exp(-dt*3))}look()}
 const draw=()=>R.render(S,cam);let last=0,auto=true;
 function loop(t){if(!auto)return;const dt=Math.min(.05,(t-last)/1000||0);last=t;if(!document.hidden){step(dt);draw()}requestAnimationFrame(loop)}
 return{size,crop,sync,extra,depart,arrive,CAP,start(){requestAnimationFrame(loop)},get mode(){return mode},_test(sec){auto=false;for(let i=0;i<sec*30;i++)step(1/30);draw()},ready:Promise.all(Object.values(plants).map(P=>new Promise(r=>{const f=()=>P.tx.image&&P.tx.image.complete!==false?r():setTimeout(f,60);f()})))}
}
