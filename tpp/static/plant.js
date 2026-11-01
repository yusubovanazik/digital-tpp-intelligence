import * as THREE from './vendor/three.module.min.js';
import {createEquipment} from './equipment.js';
import {createProcess,PROCESS_STEPS} from './process.js';
const $=s=>document.querySelector(s),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let renderer,raf,dead=false;
try{await init()}catch(e){$('#load').textContent='Не удалось открыть 3D-сцену. Проверьте поддержку WebGL 2 в браузере. '+e.message;console.error(e)}
async function init(){
 const res=await fetch('/api/catalog');if(!res.ok)throw Error('Реестр недоступен');const catalog=await res.json();
 $('#source-link').href=catalog.source.url;
 fetch('/api/health').then(r=>r.json()).then(h=>{$('#platform-twin').hidden=h.mode!=='platform'||!h.ditto}).catch(()=>{});
 const host=$('#viewport'),scene=new THREE.Scene();scene.fog=new THREE.FogExp2(0x142633,.0018);
 renderer=new THREE.WebGLRenderer({antialias:true,alpha:true});renderer.setPixelRatio(Math.min(devicePixelRatio,1.6));renderer.setClearColor(0,0);renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.28;host.appendChild(renderer.domElement);
 // Studio environment gives curved steel readable reflections at every camera angle.
 const ec=document.createElement('canvas');ec.width=512;ec.height=256;const ex=ec.getContext('2d'),eg=ex.createLinearGradient(0,0,0,256);eg.addColorStop(0,'#a2bdc9');eg.addColorStop(.5,'#35505f');eg.addColorStop(1,'#172630');ex.fillStyle=eg;ex.fillRect(0,0,512,256);ex.fillStyle='#e6edf0';ex.fillRect(25,20,110,65);ex.fillRect(350,35,80,100);ex.fillStyle='#d5b995';ex.fillRect(210,40,55,60);const et=new THREE.CanvasTexture(ec);et.mapping=THREE.EquirectangularReflectionMapping;et.colorSpace=THREE.SRGBColorSpace;const pm=new THREE.PMREMGenerator(renderer),environment=pm.fromEquirectangular(et);scene.environment=environment.texture;pm.dispose();et.dispose();
 const camera=new THREE.PerspectiveCamera(36,1,.2,600),target=new THREE.Vector3(0,3,0);let theta=.77,phi=.98,radius=145,auto=false,flow=true,selected=null,inspecting=false,opened=true,exploded=false,paused=false,simTime=0,processMode=false,processStep=-1,tour=false,tourElapsed=0;
 const ambient=new THREE.HemisphereLight(0xc4e5ff,0x253d48,2.2);scene.add(ambient);
 const sun=new THREE.DirectionalLight(0xffe6c7,3.7);sun.position.set(-30,60,25);sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);Object.assign(sun.shadow.camera,{left:-55,right:55,top:55,bottom:-55,near:1,far:150});sun.shadow.bias=-.0005;scene.add(sun);
 const rim=new THREE.DirectionalLight(0x83c9e8,2.3);rim.position.set(25,25,-40);scene.add(rim);
 const mat=(c,metal=.25,rough=.6)=>new THREE.MeshStandardMaterial({color:c,metalness:metal,roughness:rough});
 const steel=mat(0x77909b,.65,.35),dark=mat(0x263f50,.5),concrete=mat(0x345362,.1),orange=mat(0xc69563,.48,.38),teal=mat(0x90bec7,.68,.3),gold=mat(0xb4b77d,.4),white=mat(0xcbd5d4,.1),stripe=mat(0xac6959,.2),pipeHot=mat(0xe4a268,.6,.32),pipeCold=mat(0x6aafc6,.5,.32);
 const windows=new THREE.MeshStandardMaterial({color:0xaccdd1,emissive:0x416d78,emissiveIntensity:.55,metalness:.7,roughness:.2});
 const mesh=(geo,material,parent,x=0,y=0,z=0)=>{let m=new THREE.Mesh(geo,material);m.position.set(x,y,z);m.castShadow=true;m.receiveShadow=true;parent.add(m);return m};
 const box=(p,x,y,z,w,h,d,m)=>mesh(new THREE.BoxGeometry(w,h,d),m,p,x,y,z);
 const cyl=(p,x,y,z,r,h,m,rt=r)=>mesh(new THREE.CylinderGeometry(rt,r,h,24),m,p,x,y,z);
 const tube=(p,pts,r,m)=>{let path=new THREE.CatmullRomCurve3(pts.map(a=>new THREE.Vector3(...a)),false,'centripetal');mesh(new THREE.TubeGeometry(path,48,r,8,false),m,p);return path};
 const world=new THREE.Group();scene.add(world);
 box(world,0,-1.1,0,83,2,54,mat(0x1e3544,.2));box(world,0,-.03,0,81,.15,52,concrete);
 const grid=new THREE.GridHelper(80,40,0x4b7182,0x304e5f);grid.position.y=.08;grid.scale.z=.65;world.add(grid);
 // Architectural plinth and perimeter guide lights.
 const lightmat=new THREE.MeshBasicMaterial({color:0x69a4b5});for(let x=-40;x<41;x+=5){box(world,x,.15,-26,.65,.12,.17,lightmat);box(world,x,.15,26,.65,.12,.17,lightmat)}
 // Marked roads and service aisles; symbolic layout rather than an as-built survey.
 for(const z of [-21,4,20]){box(world,0,.11,z,76,.1,2.3,mat(0x223e4c));for(let x=-36;x<37;x+=4)box(world,x,.18,z,1.5,.025,.08,mat(0x9baaa3))}
 const assets=[],pickables=[],labels=[],shells=new THREE.Group();world.add(shells);shells.visible=false;
 function label(text,pos,color){let el=document.createElement('div');el.className='scene-label';el.style.setProperty('--label',color);el.textContent=text;$('#labels').appendChild(el);labels.push({el,pos:new THREE.Vector3(...pos)})}
 function register(group,asset){group.userData.asset=asset;assets.push(group);group.traverse(o=>{if(o.isMesh)pickables.push(o)});}
 function foundation(p,w,d){box(p,0,.4,0,w,.65,d,concrete);box(p,0,.79,0,w-.4,.1,d-.4,dark)}
 const boilers=catalog.assets.filter(a=>a.type==='boiler'),assemblies=new Map();
 for(const type of ['boiler','turbine','hot_water_boiler'])catalog.assets.filter(a=>a.type===type).forEach((a,i)=>{const detail=createEquipment(a),g=detail.root;if(type==='boiler')g.position.set(-29+i*8.1,0,-10);else if(type==='turbine')g.position.set(-27+i*10.8,0,10.3);else{g.position.set(35,0,-13+i*5.7);g.scale.setScalar(.7)}world.add(g);register(g,a);assemblies.set(g,detail)});
 label('01  КОТЕЛЬНЫЙ ЦЕХ',[-28,15,-11],'#efad71');label('02  ТУРБИННЫЙ ЦЕХ',[-25,8,12],'#77c6d3');label('03  ВОДОГРЕЙНЫЕ КОТЛЫ',[35,9,6],'#c8ce91');
 // Chimneys are illustrative architecture, never inventory twins or operational indicators.
 for(const x of [-21,17]){cyl(world,x,1.1,-21,2.6,2,concrete);cyl(world,x,15,-21,1.35,28,white,.85);for(let y of [18,21,24])cyl(world,x,y,-21,1.35-(y/30)*.5,1.4,stripe);cyl(world,x,29.2,-21,.95,.4,dark);for(let y of [10,17,27]){mesh(new THREE.TorusGeometry(1.55,.05,6,32),steel,world,x,y,-21).rotation.x=Math.PI/2}}
 // Pipe racks, supply/return headers and deterministic demonstration particles.
 const flowpaths=[];
 for(let z of [0,2]){tube(world,[[-34,6,z],[0,6,z],[30,6,z]],.28,z===0?pipeHot:pipeCold);for(let x=-32;x<=30;x+=8){box(world,x,3,z,.18,6,.18,steel);box(world,x,6,z,.8,.18,1,steel)}}
 for(let i=0;i<6;i++){let x=-27+i*10.8;flowpaths.push(tube(world,[[x,6,0],[x,7,3],[x-1.6,7,7],[x-1.6,5.8,10.3]],.17,pipeHot));}
 const particles=new THREE.Group();world.add(particles);particles.visible=false;const dots=[];
 for(const path of flowpaths)for(let i=0;i<4;i++){let d=mesh(new THREE.SphereGeometry(.18,8,6),new THREE.MeshBasicMaterial({color:0xffe3a1}),particles);dots.push({d,path,offset:i/4})}
 // Removable translucent massing helps read buildings without hiding equipment by default.
 const glass=new THREE.MeshPhysicalMaterial({color:0x7facbf,metalness:.1,roughness:.2,transparent:true,opacity:.13,depthWrite:false,side:THREE.DoubleSide});
 for(const [x,z,w,h,d] of [[-.5,-10,66,14,13],[0,10,66,9,12],[35,1,8,8,36]]){const b=box(shells,x,h/2,z,w,h,d,glass);b.castShadow=false;let e=new THREE.LineSegments(new THREE.EdgesGeometry(b.geometry),new THREE.LineBasicMaterial({color:0x85b6cb,transparent:true,opacity:.45}));e.position.copy(b.position);shells.add(e)}
 // Railings, perimeter fencing, two service buildings and landscaped edges.
 for(let x=-39;x<=39;x+=3){box(world,x,1.2,-25,.07,2.2,.07,steel)}tube(world,[[-39,2.2,-25],[39,2.2,-25]],.045,steel);
 for(const [x,z] of [[-35,11],[-34,-16]]){box(world,x,2,z,4,4,5,dark);box(world,x,4.2,z,4.3,.3,5.3,steel);for(let j=0;j<3;j++)box(world,x-1+j,2.3,z+2.51,.6,1.4,.04,windows)}

 // Added architectural detail is illustrative, not surveyed station geometry.
 const accent=new THREE.MeshStandardMaterial({color:0x71d2d4,emissive:0x297e92,emissiveIntensity:1.5,metalness:.5,roughness:.3});
 const warm=new THREE.MeshStandardMaterial({color:0xe6ad66,emissive:0x9d5626,emissiveIntensity:1.2,metalness:.4,roughness:.35});
 const railing=mat(0xc6b48a,.7,.35);
 function beam(p,a,b,r,m){const av=new THREE.Vector3(...a),bv=new THREE.Vector3(...b),v=bv.clone().sub(av);let o=mesh(new THREE.CylinderGeometry(r,r,v.length(),6),m,p);o.position.copy(av.add(bv).multiplyScalar(.5));o.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),v.normalize());return o}
 // Layered presentation plinth and luminous perimeter inset.
 box(world,0,-2.2,0,86,.55,57,mat(0x102835,.6,.3));
 for(const z of [-27,27])box(world,0,-1.5,z,83,.08,.1,accent);
 for(const x of [-41.5,41.5])box(world,x,-1.5,0,.1,.08,54,accent);
 // Cross-braced service bridge above the main headers.
 for(let x=-32;x<29;x+=8){beam(world,[x,1.2,0],[x+8,6,0],.06,steel);beam(world,[x,6,0],[x+8,1.2,0],.06,steel);}
 for(const z of [-.7,2.7]){beam(world,[-33,7.2,z],[31,7.2,z],.045,railing);for(let x=-32;x<=30;x+=4)beam(world,[x,6,z],[x,7.2,z],.04,railing)}
 for(const x of [-21,17]){
  for(const y of [10,17,27]){for(let a=0;a<Math.PI*2;a+=Math.PI/8){beam(world,[x+1.5*Math.cos(a),y,-21+1.5*Math.sin(a)],[x+1.5*Math.cos(a),y+.8,-21+1.5*Math.sin(a)],.025,steel)}mesh(new THREE.TorusGeometry(1.5,.035,6,32),railing,world,x,y+.8,-21).rotation.x=Math.PI/2}
  box(world,x+.9,28.7,-21,.15,.2,.15,warm);
 }
 const nightlights=new THREE.Group();scene.add(nightlights);nightlights.visible=false;
 for(const x of [-25,0,25]){let l=new THREE.PointLight(0x69c9ff,150,32,1.3);l.position.set(x,8,8);nightlights.add(l);let w=new THREE.PointLight(0xffa85c,100,24,1.3);w.position.set(x,8,-8);nightlights.add(w)}
 // Wireframe follows the current moving geometry, including inspection assemblies.
 const materialCache=new Map();world.traverse(o=>{if(o.isMesh&&o.parent!==shells)materialCache.set(o,o.material)});
 const blueprintMat=new THREE.MeshBasicMaterial({color:0x76bfcc,wireframe:true,transparent:true,opacity:.45});
 document.querySelectorAll('.modes button').forEach(b=>b.onclick=()=>{const mode=b.dataset.mode;document.body.dataset.mode=mode;document.querySelectorAll('.modes button').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));materialCache.forEach((m,o)=>o.material=mode==='blueprint'?blueprintMat:m);nightlights.visible=mode==='night'&&!inspecting;sun.intensity=mode==='night'?.65:3.7;ambient.intensity=mode==='night'?.8:2.2;rim.intensity=mode==='night'?1.8:2.3;windows.emissiveIntensity=mode==='night'?2.5:.55;scene.fog.color.set(mode==='night'?0x07111e:0x142633)});
 boilers.forEach(a=>{let b=document.createElement('div');b.style.height=(a.steam_t_h/550*100)+'%';b.dataset.value=a.steam_t_h;b.title=a.name+': '+a.steam_t_h+' т/ч';$('#capacity-bars').appendChild(b)});

 // The same assemblies are used on the station and during isolated inspection.
 const savedVisibility=new Map();const partBox=new THREE.BoxHelper(undefined,0xf2ce92);partBox.visible=false;scene.add(partBox);
 function showPart(part){if(!part)return;$('#part-title').textContent=part.userData.part.title;$('#part-description').textContent=part.userData.part.description;$('#part-readout').hidden=false;partBox.setFromObject(part);partBox.visible=true;$('#part-readout').scrollIntoView({block:'nearest',behavior:'smooth'});document.querySelectorAll('[data-part]').forEach(b=>b.classList.toggle('active',b.dataset.part===part.userData.part.id))}
 function syncInspection(){$('#shell').disabled=inspecting;document.body.classList.toggle('inspecting',inspecting);$('#inspection-tools').hidden=!inspecting;$('#inside-panel').hidden=!inspecting;$('#cut-note').hidden=!inspecting;$('#cutaway').setAttribute('aria-pressed',String(inspecting&&opened));$('#inside-cut').setAttribute('aria-pressed',String(opened&&!exploded));$('#inside-explode').setAttribute('aria-pressed',String(exploded));$('#inside-exterior').setAttribute('aria-pressed',String(!opened&&!exploded));$('#inspect').disabled=!selected;}
 function restoreContext(){if(processMode)stopProcess();if(inspecting){savedVisibility.forEach((v,o)=>o.visible=v);savedVisibility.clear()}inspecting=false;particles.visible=flow;partBox.visible=false;$('#part-readout').hidden=true;syncInspection();nightlights.visible=document.body.dataset.mode==='night';}
 function inspect(g){if(!g)return;restoreContext();inspecting=true;opened=true;exploded=false;world.children.forEach(o=>{savedVisibility.set(o,o.visible);o.visible=o===g});nightlights.visible=false;particles.visible=false;select(g);$('.inspector').scrollTop=0;$('#tooltip').style.display='none';selectionBox.visible=false;$('#parts').replaceChildren();for(const p of assemblies.get(g).parts){if(p.userData.part.id==='base')continue;const b=document.createElement('button');b.dataset.part=p.userData.part.id;b.textContent=p.userData.part.title;b.onclick=()=>{opened=true;syncInspection();showPart(p)};$('#parts').appendChild(b)}$('#part-readout').hidden=false;$('#part-title').textContent='Устройство агрегата';$('#part-description').textContent='Нажмите на внутренний узел или выберите его в списке. Разрез и разборка показывают принцип устройства.';$('#view-name').textContent='ОСМОТР · '+g.userData.asset.name;$('#view-number').textContent='';document.querySelectorAll('.chapter').forEach(b=>b.classList.remove('active'));syncInspection();const h=assemblies.get(g).height*g.scale.y;fly([g.position.x,h*.45,g.position.z],Math.max(g.userData.asset.type==='hot_water_boiler'?17:g.userData.asset.type==='turbine'?25:31,(g.userData.asset.type==='hot_water_boiler'?14:23)/camera.aspect),g.userData.asset.type==='turbine'?.55:.38,1.05);}
 $('#inside-cut').onclick=()=>{opened=true;exploded=false;partBox.visible=false;syncInspection()};
 $('#inside-exterior').onclick=()=>{opened=false;exploded=false;partBox.visible=false;$('#part-readout').hidden=true;syncInspection()};
 $('#inside-explode').onclick=()=>{opened=true;exploded=!exploded;partBox.visible=false;syncInspection();if(selected){const h=assemblies.get(selected).height*selected.scale.y;fly([selected.position.x,h*.48,selected.position.z],Math.max(selected.userData.asset.type==='hot_water_boiler'?(exploded?23:17):selected.userData.asset.type==='turbine'?(exploded?31:25):(exploded?37:31),(selected.userData.asset.type==='hot_water_boiler'?18:25)/camera.aspect),selected.userData.asset.type==='turbine'?.55:.38,1.05)}};
 $('#inspect').onclick=()=>inspect(selected);$('#cutaway').onclick=()=>{if(!inspecting)inspect(selected||assets[0]);else{opened=!opened;exploded=false;syncInspection()}};
 $('#pause-animation').onclick=e=>{paused=!paused;e.currentTarget.setAttribute('aria-pressed',String(paused));e.currentTarget.textContent=paused?'▶ Продолжить':'Ⅱ Пауза'};
 const selectionBox=new THREE.BoxHelper(undefined,0xc9f1de);selectionBox.material.transparent=true;selectionBox.material.opacity=.8;selectionBox.visible=false;scene.add(selectionBox);
 function select(g){selected=g;$('#platform-twin').href='http://127.0.0.1:3000/a/ertis-opentwins-app/twins/'+encodeURIComponent(g?.userData.asset.id||'org.openegiz:astana');$('#inspect').disabled=!g;selectionBox.visible=!!g;$('#equipment-select').value=g?.userData.asset.id||'';$('#asset-code').textContent=g?g.userData.asset.id.split(':')[1].toUpperCase():'ASTANA / CHP–02';document.querySelectorAll('[data-asset]').forEach(b=>b.classList.toggle('active',b.dataset.asset===g?.userData.asset.id));
  if(!g){$('#asset-name').textContent='Вся станция';$('#asset-model').textContent='20 основных агрегатов';$('#asset-icon').textContent='◈';$('#properties').innerHTML='<div class="prop"><span>Энергетические котлы</span><b>8</b></div><div class="prop"><span>Турбоагрегаты</span><b>6</b></div><div class="prop"><span>Водогрейные котлы</span><b>6</b></div>';return}
  selectionBox.setFromObject(g);const a=g.userData.asset;$('#asset-name').textContent=a.name;$('#asset-model').textContent=a.model;$('#asset-icon').textContent=a.type==='turbine'?'◎':'▥';
  let fields=[['Год ввода',a.year],[a.type==='turbine'?'Расход пара по паспорту':'Производительность',a.steam_t_h?`${a.steam_t_h} т/ч`:`${a.heat_gcal_h} Гкал/ч`]];if(a.fuel_t_h)fields.push(['Номинальный расход топлива',`${a.fuel_t_h} т/ч`]);fields.push(['Источник','2022 · таблица 7.1']);$('#properties').innerHTML=fields.map(([k,v])=>`<div class="prop"><span>${k}</span><b>${esc(v)}</b></div>`).join('');
 }
 catalog.assets.forEach(a=>{let o=document.createElement('option');o.value=a.id;o.textContent=a.name;$('#equipment-select').appendChild(o)});

 let transition=null;const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
 function fly(pos,r,th=.77,ph=.98){auto=false;$('#rotate').setAttribute('aria-pressed','false');transition={start:performance.now(),from:target.clone(),to:new THREE.Vector3(...pos),r0:radius,r,th0:theta,th,ph0:phi,ph,duration:reduced?1:1100}}
 const fit=()=>Math.max(145,153/Math.min(host.clientWidth/host.clientHeight,1.1));
 function focus(g){if(g)inspect(g);else reset()}
 $('#equipment-select').onchange=e=>focus(assets.find(g=>g.userData.asset.id===e.target.value));
 const views=[{name:'ОБЩИЙ ВИД',pos:[0,4,0],r:0,th:.77,ph:.98},{name:'КОТЕЛЬНЫЙ ЦЕХ',pos:[-2,6,-9],r:91,th:.45,ph:1.08},{name:'ТУРБИННЫЙ ЦЕХ',pos:[-3,3,10],r:83,th:.9,ph:.85},{name:'ТЕПЛОСНАБЖЕНИЕ',pos:[35,3,0],r:69,th:1.1,ph:.9}];
 function setView(i){restoreContext();const v=views[i];select(null);fly(v.pos,v.r||fit(),v.th,v.ph);$('#view-name').textContent=v.name;$('#view-number').textContent='0'+(i+1)+' / 04';document.querySelectorAll('.chapter').forEach((b,n)=>b.classList.toggle('active',n===i))}

 const processView=createProcess({scene,labelsHost:$('#process-labels'),onStep:i=>{tour=false;syncTour();setProcessStep(i)}});
 function setProcessStep(i){
  processStep=i;tourElapsed=0;$('#process-explainer').scrollTop=0;processView.setStep(i);const step=PROCESS_STEPS[i];
  $('#process-title').textContent=step?step.title:'От топлива — к свету и теплу';
  $('#process-description').textContent=step?step.text:'Проследите весь путь энергии и воды. Нажмите на номер в сцене или выберите этап ниже. Во время работы ТЭЦ эти процессы происходят одновременно.';
  $('#process-input').textContent=step?step.input:'Топливо + воздух + вода';$('#process-output').textContent=step?step.output:'Электроэнергия + тепло';
  $('#process-detail').textContent=step?step.note:'Показан один учебный контур. Это объяснение принципа, а не подтверждённая схема соединений агрегатов ТЭЦ-2.';
  $('#process-counter').textContent=i<0?'ВЕСЬ ЦИКЛ':`${i+1} / ${PROCESS_STEPS.length}`;
  $('#process-prev').disabled=i<0;$('#process-next').textContent=i===7?'Весь цикл ↺':'Далее →';
  document.querySelectorAll('[data-process-step]').forEach(b=>{b.classList.toggle('active',Number(b.dataset.processStep)===i);b.setAttribute('aria-current',Number(b.dataset.processStep)===i?'step':'false')});
  if(step)fly(step.focus,Math.max(step.radius,step.radius*.82/camera.aspect),.38,1.05);else fly([2,5,3],Math.max(80,80/camera.aspect),.38,.85);
  $('#process-progress').style.width='0%';
 }
 function startProcess(){restoreContext();select(null);processMode=true;world.visible=false;nightlights.visible=false;partBox.visible=false;selectionBox.visible=false;processView.setEnabled(true);document.body.classList.add('process-mode');$('.gesture').textContent='Нажимайте на этапы · вращайте сцену · исследуйте путь энергии';$('.eyebrow').textContent='УЧЕБНЫЙ КОНТУР / ПРИНЦИП РАБОТЫ';$('h1').innerHTML='Как работает ТЭЦ<span>Электричество и тепло.</span>';$('.status').textContent='○ Иллюстрация процесса';$('#process-explainer').hidden=false;$('#process-controls').hidden=false;$('#process-start').textContent='← К станции';$('#view-name').textContent='КАК РАБОТАЕТ ТЭЦ';$('#view-number').textContent='';$('#tooltip').style.display='none';$('.modes [data-mode="material"]').click();setProcessStep(-1);}
 function stopProcess(){processMode=false;tour=false;tourElapsed=0;world.visible=true;processView.setEnabled(false);document.body.classList.remove('process-mode');$('.gesture').textContent='Вращайте перетаскиванием · приближайте колесом · нажмите на агрегат, чтобы заглянуть внутрь';$('.eyebrow').textContent='КАЗАХСТАН / АСТАНА-ЭНЕРГИЯ';$('h1').innerHTML='ТЭЦ–2<span>Станция. Снаружи и внутри.</span>';$('.status').textContent='○ Справочные данные · 2022';$('#process-explainer').hidden=true;$('#process-controls').hidden=true;$('#process-start').textContent='▶ Процесс работы ТЭЦ';$('#process-tour').setAttribute('aria-pressed','false');$('#process-tour').textContent='▶ Автопоказ';}
 $('#process-start').onclick=()=>processMode?reset():startProcess();$('#process-close').onclick=()=>reset();
 $('#process-overview').onclick=()=>{tour=false;syncTour();setProcessStep(-1)};
 function syncTour(){$('#process-tour').setAttribute('aria-pressed',String(tour));$('#process-tour').textContent=tour?'■ Остановить показ':'▶ Автопоказ';}
 $('#process-tour').onclick=()=>{tour=!tour;syncTour();if(tour&&processStep<0)setProcessStep(0)};
 $('#process-prev').onclick=()=>{tour=false;syncTour();setProcessStep(Math.max(-1,processStep-1))};
 $('#process-next').onclick=()=>{tour=false;syncTour();setProcessStep(processStep===7?-1:processStep+1)};
 PROCESS_STEPS.forEach((step,i)=>{const b=document.createElement('button');b.dataset.processStep=i;b.style.setProperty('--route',step.color);b.innerHTML=`<b>${i+1}</b><span>${step.short}</span><i>↗</i>`;b.onclick=()=>{tour=false;syncTour();setProcessStep(i)};$('#process-steps').appendChild(b)});
 const reset=()=>setView(0);$('#home').onclick=reset;$('#clear').onclick=reset;$('#exit-inspection').onclick=reset;
 document.querySelectorAll('.chapter').forEach(b=>b.onclick=()=>setView(Number(b.dataset.view)));
 $('#topview').onclick=()=>{restoreContext();select(null);fly([0,0,0],fit(),0,.04);$('#view-name').textContent='ПЛАН СТАНЦИИ';$('#view-number').textContent='';document.querySelectorAll('.chapter').forEach(b=>b.classList.remove('active'))};
 for(const [type,title,color] of [['boiler','Энергетические котлы','#d4aa77'],['turbine','Турбоагрегаты','#82c8dc'],['hot_water_boiler','Водогрейные котлы','#c1cc95']]){const group=document.createElement('div');group.className='tree-group';group.innerHTML=`<h3 style="--color:${color}"><i></i>${title}</h3>`;assets.filter(g=>g.userData.asset.type===type).forEach(g=>{const a=g.userData.asset,b=document.createElement('button');b.dataset.asset=a.id;b.innerHTML=esc(a.name)+`<em>${a.year}</em>`;b.onclick=()=>focus(g);group.appendChild(b)});$('#asset-tree').appendChild(group)}
 $('#search-assets').oninput=e=>{const q=e.target.value.toLowerCase();document.querySelectorAll('[data-asset]').forEach(b=>b.hidden=!b.textContent.toLowerCase().includes(q))};
 $('#capture').onclick=()=>{renderer.render(scene,camera);const c=document.createElement('canvas');c.width=renderer.domElement.width;c.height=renderer.domElement.height;const ctx=c.getContext('2d');ctx.fillStyle='#102330';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(renderer.domElement,0,0);ctx.fillStyle='#d7eee9';ctx.font='16px Segoe UI';ctx.fillText('OpenEgiz / '+(processMode?'Принцип работы ТЭЦ · учебный контур':selected?selected.userData.asset.name:'Астана ТЭЦ-2')+' · Иллюстративная геометрия · данные 2022',24,c.height-25);c.toBlob(blob=>{if(!blob)return;const u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download='OpenEgiz-TPP-3D.png';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)},'image/png')};
 for(const [id,fn] of [['shell',v=>shells.visible=v],['flows',v=>{flow=v;particles.visible=v&&!inspecting;$('#flow-note').hidden=!v}],['rotate',v=>auto=v]]){$('#'+id).onclick=e=>{const b=e.currentTarget,v=b.getAttribute('aria-pressed')!=='true';b.setAttribute('aria-pressed',String(v));fn(v)}}
 $('#zoom-in').onclick=()=>{transition=null;radius=Math.max(inspecting||processMode?10:25,radius*.85)};$('#zoom-out').onclick=()=>{transition=null;radius=Math.min(260,radius*1.15)};
 $('#fullscreen').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.body.requestFullscreen()}catch{$('#fullscreen').textContent='↗';window.open('/static/plant.html','_blank','noopener')}};
 const ray=new THREE.Raycaster(),pointer=new THREE.Vector2();let down=null,hover=null;
 function hit(e){if(processMode)return null;const r=host.getBoundingClientRect();pointer.set((e.clientX-r.left)/r.width*2-1,-(e.clientY-r.top)/r.height*2+1);ray.setFromCamera(pointer,camera);const hits=ray.intersectObjects(pickables,false);for(const h of hits){let o=h.object,visible=true,part=null,asset=null;while(o){if(!o.visible){visible=false;break}if(o.userData.part&&!part)part=o;if(o.userData.asset)asset=o;o=o.parent}if(visible&&asset)return {asset,part};}return null}
 const canvas=renderer.domElement;
 canvas.onpointerdown=e=>{transition=null;down={x:e.clientX,y:e.clientY,lastX:e.clientX,lastY:e.clientY};canvas.setPointerCapture(e.pointerId)};
 canvas.onpointermove=e=>{if(down){theta-=(e.clientX-down.lastX)*.006;phi=THREE.MathUtils.clamp(phi+(e.clientY-down.lastY)*.005,.06,1.48);down.lastX=e.clientX;down.lastY=e.clientY;auto=false;$('#rotate').setAttribute('aria-pressed','false');$('#tooltip').style.display='none'}else{hover=hit(e);canvas.style.cursor=hover?'pointer':'grab';let t=$('#tooltip');t.style.display=hover?'block':'none';if(hover){t.textContent=(inspecting&&hover.part?hover.part.userData.part.title:hover.asset.userData.asset.name)+' · осмотреть';let r=host.getBoundingClientRect();t.style.left=Math.min(e.clientX-r.left+12,r.width-210)+'px';t.style.top=(e.clientY-r.top+16)+'px'}}};
 canvas.onpointerup=e=>{if(down&&Math.hypot(e.clientX-down.x,e.clientY-down.y)<5){const h=hit(e);if(h){if(inspecting)showPart(h.part);else focus(h.asset)}}down=null};canvas.onpointercancel=()=>down=null;canvas.onpointerleave=()=>$('#tooltip').style.display='none';canvas.addEventListener('wheel',e=>{e.preventDefault();transition=null;radius=THREE.MathUtils.clamp(radius*Math.exp(e.deltaY*.001),inspecting||processMode?10:25,260)},{passive:false});
 const resize=()=>{const w=host.clientWidth,h=host.clientHeight;renderer.setSize(w,h);camera.aspect=w/h;camera.updateProjectionMatrix()};const obs=new ResizeObserver(resize);obs.observe(host);resize();radius=fit();
 $('#load').hidden=true;$('#flows').setAttribute('aria-pressed','true');particles.visible=true;$('#flow-note').hidden=false;syncInspection();if(new URLSearchParams(location.search).get('process')==='1')startProcess();let last=0;
 function frame(t){if(dead)return;raf=requestAnimationFrame(frame);if(document.hidden)return;const dt=Math.min((t-last)/1000,.05);last=t;if(!paused)simTime+=dt;if(processMode){processView.update(dt,simTime,!paused);if(tour&&!paused){tourElapsed+=dt;$('#process-progress').style.width=Math.min(100,tourElapsed/10*100)+'%';if(tourElapsed>=10){if(processStep===7){tour=false;syncTour();setProcessStep(-1)}else setProcessStep(processStep+1)}}}if(!processMode)assemblies.forEach((a,g)=>{if(g.visible)a.update(dt,simTime,inspecting&&g===selected&&opened,inspecting&&g===selected&&exploded,!paused,flow)});if(partBox.visible)partBox.update();if(transition){const v=transition,k=Math.min((t-v.start)/v.duration,1),e=k*k*(3-2*k);target.lerpVectors(v.from,v.to,e);radius=THREE.MathUtils.lerp(v.r0,v.r,e);theta=THREE.MathUtils.lerp(v.th0,v.th,e);phi=THREE.MathUtils.lerp(v.ph0,v.ph,e);if(k===1)transition=null}if(auto)theta+=dt*.09;camera.position.set(target.x+radius*Math.sin(phi)*Math.sin(theta),target.y+radius*Math.cos(phi),target.z+radius*Math.sin(phi)*Math.cos(theta));camera.lookAt(target);if(flow)dots.forEach(({d,path,offset})=>d.position.copy(path.getPointAt((simTime*.07+offset)%1)));renderer.render(scene,camera);if(processMode)processView.project(camera,host.clientWidth,host.clientHeight);labels.forEach(({el,pos})=>{let v=pos.clone().project(camera);el.style.left=(v.x*.5+.5)*host.clientWidth+'px';el.style.top=(-v.y*.5+.5)*host.clientHeight+'px';el.style.display=processMode||inspecting||v.z>1||radius<65?'none':'block'})}
 raf=requestAnimationFrame(frame);
 window.addEventListener('pagehide',()=>{dead=true;cancelAnimationFrame(raf);obs.disconnect();scene.traverse(o=>{o.geometry?.dispose();if(o.material){for(let m of Array.isArray(o.material)?o.material:[o.material])m.dispose()}});environment.dispose();renderer.dispose()},{once:true});
}


