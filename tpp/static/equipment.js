import * as THREE from './vendor/three.module.min.js';

// Original illustrative assemblies. Dimensions, blade counts and motion are not
// manufacturer geometry or operational measurements of the catalog equipment.
const material=(color,metalness=.65,roughness=.35)=>new THREE.MeshStandardMaterial({color,metalness,roughness,side:THREE.DoubleSide});
const M={steel:material(0xa8b9c2,.85,.28),dark:material(0x243d4b,.7,.42),copper:material(0xbf955f,.8,.32),shell:material(0x719ba8,.72,.33),panel:material(0x8a9da3,.65,.4),gold:material(0xc7a266,.6,.35),concrete:material(0x495863,.05,.85),black:material(0x18232a,.35,.65),red:material(0xb55e42,.45,.4)};
// Fine brushed roughness, generated locally with a deterministic pattern.
const grainData=new Uint8Array(128*128*4);for(let y=0;y<128;y++)for(let x=0;x<128;x++){const i=(y*128+x)*4,n=165+((x*17+y*13+(x*y)%23)%80);grainData[i]=grainData[i+1]=grainData[i+2]=n;grainData[i+3]=255}
const grain=new THREE.DataTexture(grainData,128,128,THREE.RGBAFormat);grain.wrapS=grain.wrapT=THREE.RepeatWrapping;grain.repeat.set(2,5);grain.needsUpdate=true;for(const m of [M.steel,M.copper,M.panel,M.shell])m.roughnessMap=grain;
const GEO={bolt:new THREE.CylinderGeometry(.065,.065,.12,6),rail:new THREE.CylinderGeometry(.035,.035,1,6),tube:new THREE.CylinderGeometry(.06,.06,1,10),blade:new THREE.BoxGeometry(.07,.28,.16)};
function mesh(p,g,m,x=0,y=0,z=0){const o=new THREE.Mesh(g,m);o.position.set(x,y,z);o.castShadow=true;o.receiveShadow=true;p.add(o);return o}
const box=(p,x,y,z,w,h,d,m=M.steel)=>mesh(p,new THREE.BoxGeometry(w,h,d),m,x,y,z);
function cylinder(p,x,y,z,r,h,m=M.steel,axis='y',r2=r){const o=mesh(p,new THREE.CylinderGeometry(r2,r,h,32),m,x,y,z);if(axis==='x')o.rotation.z=Math.PI/2;if(axis==='z')o.rotation.x=Math.PI/2;return o}
function ring(p,x,y,z,r,t=.04,m=M.steel,axis='x'){const o=mesh(p,new THREE.TorusGeometry(r,t,8,40),m,x,y,z);if(axis==='x')o.rotation.y=Math.PI/2;if(axis==='y')o.rotation.x=Math.PI/2;return o}
function batch(p,geometry,mat,transforms){const o=new THREE.InstancedMesh(geometry,mat,transforms.length),d=new THREE.Object3D();transforms.forEach((v,i)=>{d.position.set(...v.p);d.rotation.set(...(v.r||[0,0,0]));d.scale.set(...(v.s||[1,1,1]));d.updateMatrix();o.setMatrixAt(i,d.matrix)});o.castShadow=true;o.receiveShadow=true;p.add(o);return o}
function beams(p,segments,mat=M.steel,r=.035){const d=new THREE.Object3D(),o=new THREE.InstancedMesh(GEO.rail,mat,segments.length);segments.forEach(([a,b],i)=>{const av=new THREE.Vector3(...a),bv=new THREE.Vector3(...b),v=bv.clone().sub(av);d.position.copy(av.add(bv).multiplyScalar(.5));d.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),v.clone().normalize());d.scale.set(r/.035,v.length(),r/.035);d.updateMatrix();o.setMatrixAt(i,d.matrix)});o.castShadow=true;p.add(o);return o}
function pipe(p,points,r=.1,m=M.steel){const curve=new THREE.CatmullRomCurve3(points.map(v=>new THREE.Vector3(...v)));mesh(p,new THREE.TubeGeometry(curve,32,r,10,false),m);return curve}
function flange(p,x,y,z,r,axis='x'){cylinder(p,x,y,z,r,.12,M.steel,axis);const tr=[];for(let i=0;i<12;i++){const a=i*Math.PI/6,v=axis==='x'?[x+.09,y+r*.8*Math.sin(a),z+r*.8*Math.cos(a)]:[x+r*.8*Math.sin(a),y+.09,z+r*.8*Math.cos(a)];tr.push({p:v,r:axis==='x'?[0,0,Math.PI/2]:[0,0,0]})}batch(p,GEO.bolt,M.dark,tr)}
function valve(p,x,y,z){cylinder(p,x,y,z,.18,.55,M.dark);cylinder(p,x,y+.4,z,.045,.5);ring(p,x,y+.7,z,.33,.035,M.red,'y');beams(p,[[[x-.3,y+.7,z],[x+.3,y+.7,z]],[[x,y+.7,z-.3],[x,y+.7,z+.3]]],M.steel,.025)}

const flameMaterial=new THREE.ShaderMaterial({transparent:true,depthWrite:false,side:THREE.DoubleSide,blending:THREE.AdditiveBlending,uniforms:{time:{value:0}},vertexShader:`varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,fragmentShader:`varying vec2 vUv;uniform float time;void main(){float y=vUv.y;float sway=sin(y*12.-time*3.)*.09*y;float width=(1.-y)*.47;float edge=1.-smoothstep(width*.3,width,abs(vUv.x-.5+sway));float pulse=.82+.18*sin(y*25.-time*6.);float a=edge*(1.-y)*smoothstep(0.,.08,y)*pulse;vec3 c=mix(vec3(1.,.24,.025),vec3(1.,.86,.35),pow(1.-y,2.));gl_FragColor=vec4(c,a*.85);}`});

export function createEquipment(asset){
 const root=new THREE.Group();root.userData.asset=asset;
 const interiors=new THREE.Group();root.add(interiors);interiors.visible=false;
 const movable=[],rotors=[],particles=[],parts=[];let reveal=0,explode=0;
 const part=(id,title,description,parent=root,position=[0,0,0])=>{const g=new THREE.Group();g.userData.part={id,title,description};g.position.set(...position);parent.add(g);parts.push(g);return g};
 const moving=(g,delta)=>{movable.push({g,start:g.position.clone(),delta:new THREE.Vector3(...delta)});return g};
 const base=part('base','Фундамент и опоры','Иллюстративный фундамент и площадки обслуживания.');
 const isTurbine=asset.type==='turbine',isWater=asset.type==='hot_water_boiler';
 box(base,0,.28,0,isTurbine?10:6.6,.5,isTurbine?7:7.8,M.concrete);
 box(base,0,.58,0,isTurbine?9.6:6.2,.1,isTurbine?6.6:7.4,M.dark);
 if(isTurbine){
  const casing=part('casing','Корпус турбины','Разъёмный корпус направляет пар через ступени. Раскрытие показывает принцип устройства, а не конструкцию конкретной модели.');
  const upper=moving(new THREE.Group(),[0,3.2,0]);casing.add(upper);
  const rotor=part('rotor','Ротор и рабочие лопатки','Пар отдаёт энергию рабочим лопаткам и вращает общий вал. Вращение замедлено для осмотра; скорость не является оборотами агрегата.',interiors,[0,3.5,0]);rotors.push(rotor);
  cylinder(rotor,0,0,0,.18,9.2,M.steel,'x');
  for(const [x,r,len] of [[-2.8,.9,2.5],[-.15,1.5,2.7]]){
   for(const top of [false,true]){const o=mesh(top?upper:casing,new THREE.CylinderGeometry(r,r,len,48,1,true,top?0:Math.PI,Math.PI),M.shell,x,3.5,0);o.rotation.z=Math.PI/2;
    for(const s of [-1,1]){const f=mesh(top?upper:casing,new THREE.TorusGeometry(r,.08,8,40,Math.PI),M.steel,x+s*len/2,3.5,0);f.rotation.y=Math.PI/2;f.rotation.z=top?0:Math.PI;}
   }
   box(casing,x,3.49,r,len+.2,.12,.23);box(casing,x,3.49,-r,len+.2,.12,.23);
   const bt=[];for(let xx=x-len/2;xx<=x+len/2;xx+=.3)for(const z of [-r,r])bt.push({p:[xx,3.61,z]});batch(casing,GEO.bolt,M.steel,bt);
   const blades=[];for(let k=0;k<6;k++){const xx=x-len*.4+k*len*.16,rr=r*(.48+k*.035);cylinder(rotor,xx,0,0,rr,.09,M.dark,'x');ring(rotor,xx,0,0,rr+.17,.025,M.copper);for(let j=0;j<28;j++){const a=j*Math.PI/14;blades.push({p:[xx,(rr+.12)*Math.sin(a),(rr+.12)*Math.cos(a)],r:[-a,0,.2],s:[1,r*1.2,1]})}}batch(rotor,GEO.blade,M.steel,blades);
   for(const xx of [x-len/2,x+len/2])box(base,xx,1.8,0,.5,2.3,r*1.5,M.dark);
  }
  const gen=part('generator','Генератор','Ротор генератора вращается на общем валу; статор содержит неподвижные обмотки. Геометрия обмоток условная.');
  const genUpper=moving(new THREE.Group(),[0,2.4,0]);gen.add(genUpper);
  for(const top of [false,true]){const o=mesh(top?genUpper:gen,new THREE.CylinderGeometry(1.12,1.12,2.5,48,1,true,top?0:Math.PI,Math.PI),M.panel,3.1,3.5,0);o.rotation.z=Math.PI/2;}
  for(const x of [2,4.2]){box(base,x,1.5,0,.65,1.8,2.6,M.dark);flange(gen,x,3.5,0,1.16)}
  const coils=part('coils','Обмотки статора','Медные проводники неподвижного статора. Визуальное пояснение электромеханического преобразования.',interiors);
  const wires=[];for(let j=0;j<20;j++){const a=j*Math.PI/10;wires.push({p:[3.1,3.5+.89*Math.sin(a),.89*Math.cos(a)],r:[0,0,Math.PI/2],s:[1,2,1]})}batch(coils,GEO.tube,M.copper,wires);cylinder(rotor,3.1,0,0,.63,2.1,M.dark,'x');
  const condenser=part('condenser','Конденсатор','Отработавший пар конденсируется на поверхности труб, охлаждаемых водой. Трубный пучок и расположение условные.');
  cylinder(condenser,.1,1.3,0,.8,3.3,M.panel,'x');
  const tubes=part('condenser-tubes','Трубы конденсатора','Охлаждающая вода движется внутри труб; пар находится снаружи. Тепловой расчёт этого узла здесь не выполняется.',interiors);
  const ts=[];for(let y=-2;y<=2;y++)for(let z=-2;z<=2;z++)ts.push({p:[.1,1.3+y*.21,z*.21],r:[0,0,Math.PI/2],s:[1,3.4,1]});batch(tubes,GEO.tube,M.copper,ts);
  // Only the central condenser casing is removed in cutaway mode.
  movable.push({g:condenser.children[0],start:condenser.children[0].position.clone(),delta:new THREE.Vector3(0,0,-2.7)});
  const steam=part('steam','Паропровод и регулирующая арматура','Подвод пара и условный отбор. Фактическая схема станции и положения арматуры не установлены.');
  const path=pipe(steam,[[-3,3.8,-.6],[-3,5.5,-.6],[-3,6,-2],[-3,6,-3]],.2,M.copper);flange(steam,-3,5.4,-.6,.36,'y');valve(steam,-3,5.6,-.6);
  pipe(steam,[[.7,3,-1],[.7,2.8,-2.5],[2,2.8,-2.5]],.18,M.copper);
  pipe(condenser,[[-1,1.2,1],[-1,1.2,2.4],[2.5,1.2,2.4]],.18,M.shell);valve(condenser,2,1.4,2.4);
  addFlow(path,0xffcd83,9,steam);
  for(const x of [-4.4,1.55,4.5]){box(root,x,3.2,0,.35,.75,.65,M.steel);ring(root,x,3.5,0,.28,.06,M.gold)}
  const rails=[];for(const z of [-2.9,2.9]){rails.push([[-4.7,1.7,z],[4.7,1.7,z]]);for(let x=-4.7;x<=4.7;x+=1.5)rails.push([[x,.65,z],[x,1.7,z]])}beams(base,rails,M.gold);
 }else{
  const H=isWater?7:11.5,S=isWater?.8:1;
  const shell=part('casing','Обшивка и каркас','Теплоизолированная обшивка котла. В разрезе открываются топка и поверхности нагрева.');
  const front=moving(new THREE.Group(),[-5.5,.8,1]);shell.add(front);
  const right=moving(new THREE.Group(),[3.5,.8,0]);shell.add(right);
  box(front,0,H/2+.6,2.5,4.8,H-1,.18,M.panel);box(right,2.4,H/2+.6,0,.18,H-1,5,M.panel);
  box(shell,0,H/2+.6,-2.5,4.8,H-1,.18,M.panel);box(shell,-2.4,H/2+.6,0,.18,H-1,5,M.panel);
  const roof=moving(new THREE.Group(),[0,2.4,0]);shell.add(roof);box(roof,0,H+.15,0,5.2,.25,5.4,M.dark);
  const ribs=[];for(let y=1;y<H;y+=1.3){ribs.push([[-2.4,y,2.63],[2.4,y,2.63]]);beams(right,[[[2.55,y,-2.5],[2.55,y,2.5]]],M.steel,.04)}beams(front,ribs,M.steel,.045);
  const frame=[];for(const x of [-2.7,2.7])for(const z of [-2.8,2.8])frame.push([[x,.6,z],[x,H+.4,z]]);for(const y of [1,H*.5,H])for(const z of [-2.8,2.8])frame.push([[-2.7,y,z],[2.7,y,z]]);beams(root,frame,M.dark,.11);
  const furnace=part('furnace','Топка и горелки','Здесь топливо сгорает и передаёт тепло экранным трубам. Пламя — иллюстративная анимация, не измерение факела или температуры.',interiors);
  const hopper=mesh(furnace,new THREE.CylinderGeometry(2.1,.65,1.5,4,1,true),M.dark,0,1.45,0);hopper.rotation.y=Math.PI/4;
  box(furnace,0,2.2,0,3.5,.15,3.4,M.black);
  const fire=new THREE.Group();furnace.add(fire);for(const x of [-1.1,0,1.1])for(const z of [-.8,.8])for(const angle of [0,Math.PI/2]){const f=mesh(fire,new THREE.PlaneGeometry(.95,3.2*S),flameMaterial,x,3.5*S+.5,z);f.rotation.y=angle;f.castShadow=false;}
  const burn=part('burners','Горелочные устройства','Условное расположение горелок; количество и ориентация не соответствуют подтверждённой заводской схеме.');
  for(const x of [-1.4,0,1.4]){cylinder(burn,x,2.6,2.9,.3,.7,M.dark,'z');ring(burn,x,2.6,3.3,.33,.06,M.copper,'z')}
  const walls=part('waterwall','Экранные трубы','Вода и пароводяная смесь проходят по трубам, которые воспринимают теплоту топки.',interiors);
  const tubes=[];for(let i=0;i<20;i++){const x=-2.08+i*.22;tubes.push({p:[x,H*.46,-2.1],s:[1,H*.68,1]});for(const sx of [-2.12,2.12])tubes.push({p:[sx,H*.46,-2.1+i*.22],s:[1,H*.68,1]})}batch(walls,GEO.tube,M.steel,tubes);
  for(const y of [1.3,H*.8])cylinder(walls,0,y,-2.1,.18,4.6,M.copper,'x');
  const exchange=part('superheater',isWater?'Конвективные поверхности':'Пароперегреватель',isWater?'Пучки труб передают тепло дымовых газов сетевой воде.':'Пар после барабана нагревается в трубных пакетах. Расположение пакетов показано схематично.',interiors);
  for(let k=0;k<3;k++){const segments=[];for(let x=-1.8;x<=1.8;x+=.24){segments.push([[x,H*.73+k*.6,-1.75],[x,H*.73+k*.6,1.7]]);}beams(exchange,segments,M.copper,.07)}
  for(const x of [-1.8,1.8])cylinder(exchange,x,H*.8,0,.18,3.8,M.steel,'z');
  const drum=part('drum',isWater?'Выходной коллектор':'Паровой барабан',isWater?'Коллектор объединяет потоки нагретой воды.':'Барабан отделяет пар от воды в контуре естественной циркуляции. Форма и подключения иллюстративные.');
  cylinder(drum,0,H+1,0,isWater?.35:.65,4.8,M.steel,'x');for(const x of [-2.4,2.4])flange(drum,x,H+1,0,isWater?.4:.69);for(const x of [-1.4,1.4]){box(drum,x,H+.45,0,.4,.7,1.3,M.dark);pipe(drum,[[x,H+1,-.5],[x,H,-1.6],[x,1.3,-2.1]],.13,M.shell)}
  const steam=part('outlet',isWater?'Выход нагретой воды':'Главный паропровод',isWater?'Условное подключение к сети теплоснабжения.':'Условный выход перегретого пара к турбинному цеху. Геометрия связей не является исполнительной схемой.');
  const path=pipe(steam,[[1,H+1,0],[2.9,H+1,0],[3.2,H*.7,1.5],[3.2,4,3.4]],.19,M.copper);valve(steam,2.8,H+1.15,0);addFlow(path,0xffd190,10,steam);
  const economizer=part('economizer','Конвективный газоход','Поверхности нагрева в газоходе. Стрелки показывают только принцип движения, без расчёта аэродинамики.',interiors);
  for(let j=0;j<8;j++)cylinder(economizer,0,2.8+j*.38,-1.4,.08,3.6,M.copper,'x');
  const fan=part('fan','Вентилятор','Вращение вентилятора условное и замедленное. Рабочие характеристики и расход воздуха не заданы.');
  cylinder(fan,-1.6,1.7,3.7,.63,.6,M.dark,'z');const fanRotor=new THREE.Group();fanRotor.position.set(-1.6,1.7,4.03);fanRotor.userData.axis='z';fan.add(fanRotor);rotors.push(fanRotor);cylinder(fanRotor,0,0,0,.15,.15,M.steel,'z');for(let j=0;j<8;j++){const a=j*Math.PI/4;const b=box(fanRotor,.33*Math.sin(a),.33*Math.cos(a),0,.2,.5,.04,M.steel);b.rotation.z=-a}ring(fan,-1.6,1.7,4.07,.63,.06,M.steel,'z');
  const rail=[];for(const y of [H*.42,H*.72,H+.35]){box(root,0,y,3,5.8,.1,.9,M.dark);rail.push([[-2.9,y+.8,3.4],[2.9,y+.8,3.4]]);for(let x=-2.9;x<=2.9;x+=1.45)rail.push([[x,y,3.4],[x,y+.8,3.4]])}beams(root,rail,M.gold);
  const ladder=[];for(const x of [-3.05,-2.5])ladder.push([[x,.6,-2.9],[x,H+.9,-2.9]]);for(let y=.8;y<H+.9;y+=.35)ladder.push([[-3.05,y,-2.9],[-2.5,y,-2.9]]);beams(root,ladder,M.gold);
 }
 function addFlow(path,color,count,parent){const o=new THREE.InstancedMesh(new THREE.SphereGeometry(.07,7,5),new THREE.MeshBasicMaterial({color}),count);parent.add(o);particles.push({o,path,count});}
 const dummy=new THREE.Object3D();
 return {root,parts,height:isTurbine?7:isWater?9:14,
  update(dt,t,opened,exploded,animate,flows){
   reveal=THREE.MathUtils.damp(reveal,opened?1:0,8,dt);explode=THREE.MathUtils.damp(explode,exploded?1:0,6,dt);
   interiors.visible=opened||reveal>.01;
   for(const m of movable){m.g.position.copy(m.start).addScaledVector(m.delta,explode);m.g.visible=!opened||exploded||reveal<.99;}
   if(animate)rotors.forEach(r=>r.rotation[r.userData.axis||'x']+=dt*.8);
   flameMaterial.uniforms.time.value=t;
   particles.forEach(({o,path,count})=>{o.visible=flows;for(let i=0;i<count;i++){dummy.position.copy(path.getPoint((t*.12+i/count)%1));dummy.updateMatrix();o.setMatrixAt(i,dummy.matrix)}o.instanceMatrix.needsUpdate=true;});
  }
 };
}
