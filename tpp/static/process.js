import * as THREE from './vendor/three.module.min.js';
import {createEquipment} from './equipment.js';

export const PROCESS_STEPS = [
 {title:'Топливо сгорает',short:'Горение',color:'#f2ab67',anchor:[-16,6,3],focus:[-10,5,1],radius:30,
  text:'Подготовленное топливо и воздух поступают в топку. При горении выделяется теплота, которая нагревает трубы с водой.',input:'Топливо + воздух',output:'Теплота горения',note:'Продукты сгорания и вода движутся раздельно. Дымовые газы не поступают в турбину.'},
 {title:'Вода превращается в пар',short:'Образование пара',color:'#8ed7ff',anchor:[-8,14.7,0],focus:[-8,7,0],radius:28,
  text:'В экранных трубах вода нагревается и частично испаряется. В барабане пар отделяется от воды, затем проходит через пароперегреватель.',input:'Питательная вода + теплота',output:'Перегретый пар',note:'Голубые частицы условно обозначают воду; светлые — пароводяную смесь, оранжевые — пар.'},
 {title:'Пар идёт к турбине',short:'Паропровод',color:'#ffba75',anchor:[-.6,10.2,-3],focus:[-1,6,-1],radius:34,
  text:'Перегретый пар направляется по главному паропроводу через регулирующую арматуру к ступеням турбины.',input:'Перегретый пар из котла',output:'Поток пара к лопаткам',note:'Движущиеся стрелки показывают направление. Скорость и размеры частиц условные.'},
 {title:'Пар вращает турбину',short:'Турбина',color:'#f5d3a3',anchor:[5.1,7.4,0],focus:[6,3.5,0],radius:23,
  text:'Расширяясь в ступенях, пар отдаёт часть своей энергии лопаткам. Ротор турбины вращает общий вал с генератором.',input:'Энергия пара',output:'Механическая энергия вала',note:'Вал и лопатки вращаются замедленно для осмотра. Это не фактические обороты станции.'},
 {title:'Генератор вырабатывает ток',short:'Электричество',color:'#9cf4ba',anchor:[19,6,-6],focus:[13,3,-2],radius:31,
  text:'Вращение ротора создаёт изменяющееся магнитное поле относительно обмоток статора. В них возникает электрическое напряжение; при подключении нагрузки передаётся электрическая энергия.',input:'Вращение вала',output:'Электроэнергия → трансформатор → сеть',note:'Зелёные импульсы обозначают передачу энергии, а не скорость движения электронов.'},
 {title:'Тепло поступает в город',short:'Теплоснабжение',color:'#ff8098',anchor:[18,6,10],focus:[12,3,10],radius:33,
  text:'Часть пара отбирается из турбины в сетевой подогреватель. Пар конденсируется и нагревает отдельный поток сетевой воды, который идёт к потребителям.',input:'Пар отбора + обратная сетевая вода',output:'Горячая вода → теплосеть',note:'Сетевая вода и пар не смешиваются. После передачи тепла вода возвращается из города.'},
 {title:'Пар снова становится водой',short:'Конденсация',color:'#b1cfff',anchor:[8,1.4,4],focus:[7,1.8,1],radius:21,
  text:'Оставшийся пар поступает в конденсатор под турбиной. Охлаждающая вода забирает теплоту через стенки труб, и пар превращается в конденсат.',input:'Отработавший пар',output:'Конденсат + отведённая теплота',note:'Охлаждающая вода — отдельный контур: она не смешивается с конденсатом.'},
 {title:'Вода возвращается в котёл',short:'Возврат воды',color:'#63c4ff',anchor:[-4,3.8,9],focus:[-3,3,6],radius:31,
  text:'Конденсат проходит систему подготовки питательной воды. Насосы повышают давление и возвращают воду в котёл — цикл замыкается.',input:'Конденсат',output:'Питательная вода в котёл',note:'Подготовка воды, деаэрация и регенеративный подогрев объединены в один условный узел.'}
];

export function createProcess({scene,labelsHost,onStep}) {
 const root=new THREE.Group();root.visible=false;scene.add(root);
 const metal=new THREE.MeshStandardMaterial({color:0x9aadb8,metalness:.8,roughness:.3});
 const dark=new THREE.MeshStandardMaterial({color:0x29414e,metalness:.55,roughness:.4});
 const copper=new THREE.MeshStandardMaterial({color:0xba9164,metalness:.7,roughness:.35});
 const ground=new THREE.MeshStandardMaterial({color:0x1b303e,metalness:.25,roughness:.7});
 const mesh=(g,m,p=root,pos=[0,0,0])=>{const o=new THREE.Mesh(g,m);o.position.set(...pos);o.castShadow=true;o.receiveShadow=true;p.add(o);return o};
 const box=(pos,size,m=metal,p=root)=>mesh(new THREE.BoxGeometry(...size),m,p,pos);
 const cylinder=(pos,r,h,m=metal,axis='y',p=root)=>{const o=mesh(new THREE.CylinderGeometry(r,r,h,40),m,p,pos);if(axis==='x')o.rotation.z=Math.PI/2;if(axis==='z')o.rotation.x=Math.PI/2;return o};
 const boiler=createEquipment({type:'boiler',name:'Котёл · принцип работы',id:'illustrative:process-boiler'});boiler.root.position.x=-8;root.add(boiler.root);
 const turbine=createEquipment({type:'turbine',name:'Турбина · принцип работы',id:'illustrative:process-turbine'});turbine.root.position.x=7;root.add(turbine.root);
 box([1,-.55,3],[44,.8,27],ground);box([1,-1,3],[44.5,.2,27.5],dark);
 const grid=new THREE.GridHelper(44,44,0x3d596b,0x29404f);grid.scale.z=27/44;grid.position.set(1,-.13,3);root.add(grid);
 // Fuel preparation is deliberately aggregated into one labeled feed unit.
 const fuel=new THREE.Group();root.add(fuel);
 box([-17,1,3],[3,2,3],dark,fuel);const hopper=mesh(new THREE.CylinderGeometry(1.7,.6,2.2,4),metal,fuel,[-17,3.1,3]);hopper.rotation.y=Math.PI/4;
 box([-17,4.23,3],[2.1,.12,2.1],new THREE.MeshStandardMaterial({color:0x242522,roughness:1}),fuel);
 for(const x of [-18,-16])box([x,.9,3],[.16,1.8,.16],metal,fuel);
 // Schematic turbine extraction heater and separate district-water connections.
 const heater=new THREE.Group();root.add(heater);
 cylinder([8,2,10],1,5,metal,'x',heater);
 for(const x of [6,10]){box([x,.8,10],[.5,1.5,1.8],dark,heater);cylinder([x,2,10],1.08,.15,dark,'x',heater)}
 for(let j=0;j<7;j++)cylinder([8,2+(j-3)*.2,10.87],.055,4.4,copper,'x',heater);
 // Cooling loop terminal and feedwater preparation; no invented plant inventory.
 box([13,1,5],[3,2,2],dark);for(let j=0;j<7;j++)box([13,1.2,4.05+j*.28],[2.8,.08,.09],metal);
 cylinder([-3,2.5,8],1,4,metal,'x');for(const x of [-4.5,-1.5])box([x,1,8],[.4,2,.9],dark);
 const pump=cylinder([-6,1,7],.6,1.3,copper,'x');cylinder([-6.8,1,7],.4,.6,dark,'x');box([-6,.3,7],[2,.35,1.6],metal);
 // Electrical transformer and receiving network.
 box([16,.2,-5],[4,.4,3],ground);box([16,1.5,-5],[2.5,2.4,1.8],metal);
 for(let x=14.5;x<17.6;x+=.24)box([x,1.5,-5],[.08,2,2.1],dark);
 for(const x of [15.3,16,16.7]){cylinder([x,3.2,-5],.12,1.2,copper);for(let y=2.8;y<3.9;y+=.2)cylinder([x,y,-5],.22,.08,metal)}
 for(const x of [20,23]){box([x,2.8,-5],[.2,5.6,.2],metal);box([x,5.2,-5],[2.3,.15,.2],metal)}
 const city=new THREE.Group();root.add(city);
 const windowMat=new THREE.MeshStandardMaterial({color:0xbbe6e4,emissive:0x6c9b8c,emissiveIntensity:.6,roughness:.4});
 for(const [x,z,h] of [[18,9,4],[21,9,5.5],[18,12,3],[21,12,4]]){box([x,h/2,z],[1.8,h,1.8],metal,city);for(let y=.7;y<h;y+=.8)for(const xx of [-.5,.5])box([x+xx,y,z+.91],[.35,.35,.03],windowMat,city)}
 const routes=[],dummy=new THREE.Object3D(),up=new THREE.Vector3(0,1,0);
 function route(id,points,color,steps,{count=14,speed=.095,radius=.11,kind='matter',endColor=null}={}){
  const curve=new THREE.CatmullRomCurve3(points.map(p=>new THREE.Vector3(...p)),false,'centripetal');
  const mat=new THREE.MeshBasicMaterial({color,transparent:true,opacity:.8,toneMapped:false});
  const pipe=mesh(new THREE.TubeGeometry(curve,90,radius,8,false),mat);pipe.castShadow=false;
  const particleMat=new THREE.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:1,toneMapped:false});
  const particles=new THREE.InstancedMesh(kind==='fuel'?new THREE.IcosahedronGeometry(.17,0):new THREE.SphereGeometry(.17,8,6),particleMat,count);root.add(particles);
  const arrows=new THREE.InstancedMesh(new THREE.ConeGeometry(.23,.6,8),new THREE.MeshBasicMaterial({color,toneMapped:false}),3);root.add(arrows);
  const begin=new THREE.Color(color),end=endColor?new THREE.Color(endColor):begin;
  routes.push({id,curve,mat,particles,arrows,steps,count,speed,kind,begin,end});
 }
 route('fuel',[[-17,2.3,3],[-14,2.3,3],[-11,2.6,3],[-8,2.6,2.8]],0xe4b77d,[0],{kind:'fuel',count:18});
 route('air',[[-18,1.2,6],[-14,1.2,6],[-10,1.7,4],[-9.6,1.7,4]],0xadc4cc,[0],{count:8});
 route('boiling',[[-10,1.4,1],[-10,4.3,1],[-10,8,1],[-9.4,11,0],[-8,12.5,0]],0x63c4ff,[1],{endColor:0xffe3ad,count:20,speed:.075});
 route('superheat',[[-8,12.5,0],[-6.2,11.9,.4],[-7,9.4,1],[-8,9.4,.2]],0xffe3ad,[1,2],{endColor:0xffad67,count:10});
 route('main-steam',[[-8,9.4,.2],[-4,9.4,-2],[1,8,-3],[4,6,-3],[4,5.5,-.6],[4,3.8,-.6]],0xffad67,[2,3],{count:24});
 route('expansion',[[3.2,3.6,0],[5,3.6,0],[7,3.6,0],[8.1,3.6,0]],0xffd4a1,[3],{endColor:0xcbd9f5,count:16});
 route('electricity',[[10.1,3.5,0],[13,4,-1],[14,3.9,-5],[16,3.9,-5],[20,5.2,-5],[23,5.2,-5]],0x9cf4ba,[4],{kind:'energy',count:22,speed:.16});
 route('exhaust',[[8,3.5,0],[8.4,2.4,.6],[7.1,1.3,0]],0xcbd9f5,[6],{endColor:0x63c4ff,count:12});
 route('condensate',[[6,1.3,0],[4,1,3],[1,1,8],[-3,2.5,8]],0x63c4ff,[6,7],{count:20});
 route('feedwater',[[-3,2.5,8],[-5,1.4,8],[-6,1,7],[-10,1,6],[-10,1.4,1]],0x63c4ff,[7,1],{count:20});
 route('extraction',[[7.7,3,-1],[9,4,3],[8,4,7],[8,2.8,10]],0xffad67,[5],{count:18});
 route('heater-drain',[[7,1.4,10],[5,1.1,10],[1,1,8]],0x63c4ff,[5,7],{count:12});
 route('district-supply',[[10.6,2,10],[14,2,10],[16,2,10],[18,1,10]],0xff8098,[5],{count:15});
 route('district-return',[[18,1,12.7],[13,.8,12.7],[7,.8,12.7],[5.5,2,10]],0x8baee9,[5],{count:15});
 route('cooling-in',[[13,1,5],[10,1,4],[6,1.2,2.4],[6,1.3,0]],0x74cbd3,[6],{count:12});
 route('cooling-out',[[8,1.3,0],[10,1.8,1],[13,1.8,5]],0xb1e1db,[6],{count:12});
 // One gas outlet ends at a separate terminal; no smoke is routed to the turbine.
 route('flue',[[-9,9,-2.5],[-12,10,-4],[-15,10,-5],[-15,14,-5]],0x96a3ad,[0],{count:9,speed:.06,radius:.16});
 cylinder([-15,6.8,-5],.6,13.6,metal);cylinder([-15,13.8,-5],.7,.2,dark);
 const terminals=[{text:'Дымовые газы → очистка и дымовая труба',pos:[-16,15,-5],color:'#a9b5bd'},{text:'Электросеть',pos:[22,6.5,-5],color:'#9cf4ba'},{text:'Теплосеть города',pos:[20,6,12],color:'#ff8098'},{text:'Охлаждающая вода',pos:[13,2.8,5],color:'#74cbd3'}];
 const ns='http://www.w3.org/2000/svg',leaders=document.createElementNS(ns,'svg');leaders.classList.add('process-leaders');leaders.setAttribute('aria-hidden','true');labelsHost.appendChild(leaders);
 function leader(color){const line=document.createElementNS(ns,'line');line.setAttribute('stroke',color);line.setAttribute('stroke-width','1');line.setAttribute('stroke-opacity','.55');leaders.appendChild(line);return line;}
 const labels=PROCESS_STEPS.map((s,i)=>{const el=document.createElement('button');el.className='process-marker';el.style.setProperty('--route',s.color);el.innerHTML=`<b>${i+1}</b><span>${s.short}</span>`;el.onclick=()=>onStep(i);labelsHost.appendChild(el);return {el,line:leader(s.color),pos:new THREE.Vector3(...s.anchor),index:i};});
 const terminalLabels=terminals.map(s=>{const el=document.createElement('div');el.className='process-terminal';el.textContent=s.text;el.style.color=s.color;labelsHost.appendChild(el);return {el,line:leader(s.color),pos:new THREE.Vector3(...s.pos)};});
 let active=-1,enabled=false;const colour=new THREE.Color();
 function setStep(i){active=i;labels.forEach(({el,index})=>el.classList.toggle('active',index===i));routes.forEach(r=>{const strong=i<0||r.steps.includes(i);r.mat.opacity=strong?.9:.12;r.mat.emissiveIntensity=strong?.8:.05;r.particles.material.opacity=strong?1:.12;r.arrows.material.transparent=true;r.arrows.material.opacity=strong?.95:.08;});}
 return {root,
  setEnabled(v){enabled=v;root.visible=v;labelsHost.hidden=!v;},setStep,
  update(dt,time,animate){if(!enabled)return;boiler.update(dt,time,true,false,animate,false);turbine.update(dt,time,true,false,animate,false);
   for(const r of routes){for(let i=0;i<r.count;i++){const u=(time*r.speed+i/r.count)%1;dummy.position.copy(r.curve.getPointAt(u));dummy.scale.setScalar(r.kind==='energy'?1.2:1);dummy.rotation.set(0,0,0);dummy.updateMatrix();r.particles.setMatrixAt(i,dummy.matrix);colour.copy(r.begin).lerp(r.end,u);r.particles.setColorAt(i,colour)}r.particles.instanceMatrix.needsUpdate=true;r.particles.instanceColor.needsUpdate=true;
    for(let i=0;i<3;i++){const u=(time*r.speed/2+i/3)%1;dummy.position.copy(r.curve.getPointAt(u));dummy.quaternion.setFromUnitVectors(up,r.curve.getTangentAt(u).normalize());dummy.scale.setScalar(1);dummy.updateMatrix();r.arrows.setMatrixAt(i,dummy.matrix)}r.arrows.instanceMatrix.needsUpdate=true;}
   windowMat.emissiveIntensity=.55+.16*Math.sin(time*2);
  },
  project(camera,width,height){
   if(!enabled)return;leaders.setAttribute('viewBox',`0 0 ${width} ${height}`);const placed=[];
   for(const l of [...labels,...terminalLabels]){
    const p=l.pos.clone().project(camera),visible=p.z<1&&p.z>-1&&Math.abs(p.x)<1.1&&Math.abs(p.y)<1.1&&(active<0||l.index===active);
    l.el.hidden=!visible;l.line.style.display=visible?'':'none';if(!visible)continue;
    const px=(p.x*.5+.5)*width,py=(-p.y*.5+.5)*height,w=l.el.offsetWidth,h=l.el.offsetHeight;
    const candidates=[];for(const dx of [0,-140,140,-280,280])for(const dy of [0,-38,38,-76,76,-114,114,152,-152])candidates.push({dx,dy,d:dx*dx+dy*dy});candidates.sort((a,b)=>a.d-b.d);
    let spot=null;
    for(const c of candidates){const x=Math.max(w/2+10,Math.min(width-w/2-10,px+c.dx)),y=Math.max(165,Math.min(height-110,py+c.dy));const r={left:x-w/2-5,right:x+w/2+5,top:y-h-5,bottom:y+5};if(!placed.some(a=>r.left<a.right&&r.right>a.left&&r.top<a.bottom&&r.bottom>a.top)){spot={x,y,r};break}}
    if(!spot){l.el.hidden=true;l.line.style.display='none';continue}const {x,y,r}=spot;placed.push(r);l.el.style.left=x+'px';l.el.style.top=y+'px';l.line.setAttribute('x1',x);l.line.setAttribute('y1',y+3);l.line.setAttribute('x2',px);l.line.setAttribute('y2',py);
   }
  }
 };
}
