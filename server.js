'use strict';
const express=require('express'),http=require('http'),path=require('path'),crypto=require('crypto');
const {Server}=require('socket.io'),app=express(),server=http.createServer(app),io=new Server(server);
app.use(express.static(path.join(__dirname,'public')));
const letters='ABCDEFGHIJKLMNO',rooms=new Map(),islands=new Set(['C3','D3','H2','H3','L4','M4','B8','C8','G7','H7','M9','N9','D12','E12','J13','K13']);
const layout={W:[['WC1','weapons','yellow'],['WC2','special','yellow'],['WC3','detection','yellow'],['WR1','detection'],['WR2','radiation'],['WR3','radiation']],N:[['NC1','special','orange'],['NC2','weapons','orange'],['NC3','special','orange'],['NR1','detection'],['NR2','weapons'],['NR3','radiation']],S:[['SC1','detection','gray'],['SC2','special','gray'],['SC3','weapons','gray'],['SR1','weapons'],['SR2','radiation'],['SR3','special']],E:[['EC1','detection','orange'],['EC2','special','gray'],['EC3','weapons','yellow'],['ER1','radiation'],['ER2','detection'],['ER3','radiation']]};
const slots=Object.fromEntries(Object.entries(layout).flatMap(([dir,arr])=>arr.map(([id,type,circuit])=>[id,{dir,type,circuit}])));
const circuits={yellow:['WC1','WC2','WC3','EC3'],orange:['NC1','NC2','NC3','EC1'],gray:['SC1','SC2','SC3','EC2']},limits={torpedo:3,mine:3,sonar:3,drone:4,silence:6};
const opponent=t=>t==='blue'?'yellow':'blue';
function sub(){return {pos:null,path:[],damage:0,damageEvent:0,damageKind:'',charges:{torpedo:0,mine:0,sonar:0,drone:0,silence:0},mines:[],marks:[],pending:false,heading:null,lastHeading:null,firstDone:false,engDone:false,surfacedUntil:0,lastSystem:false,privateInfo:'',sonarRequest:null}}
function room(id){if(!rooms.has(id))rooms.set(id,{teams:{blue:sub(),yellow:sub()},seats:{},started:false,ended:false,winner:null,events:[],nextSonar:0,aiMode:null,aiCandidates:[],aiLastTick:0,aiFired:[],aiScanCount:0,aiLastSystem:null});return rooms.get(id)}
function parse(c){const m=/^([A-O])(1[0-5]|[1-9])$/.exec(String(c||'').trim().toUpperCase());return m?{x:letters.indexOf(m[1]),y:Number(m[2])-1}:null}
const coord=p=>letters[p.x]+(p.y+1),distance=(a,b)=>Math.abs(a.x-b.x)+Math.abs(a.y-b.y),blast=(a,b)=>{const d=Math.max(Math.abs(a.x-b.x),Math.abs(a.y-b.y));return d===0?2:d===1?1:0},sector=p=>Math.floor(p.y/5)*3+Math.floor(p.x/5)+1;
function log(r,text){r.events.push(new Date().toLocaleTimeString()+' '+text);if(r.events.length>180)r.events.shift()}
function damage(r,t,n,kind='other'){if(!n)return;const s=r.teams[t];s.damage=Math.min(4,s.damage+n);s.damageEvent++;s.damageKind=kind;log(r,t.toUpperCase()+' takes '+n+' damage');if(s.damage>=4){r.ended=true;r.winner=opponent(t);log(r,t.toUpperCase()+' submarine destroyed')}}
function disabled(s,k){const type={torpedo:'weapons',mine:'weapons',sonar:'detection',drone:'detection',silence:'special'}[k];return s.marks.some(id=>slots[id].type===type)}
function engineerMark(r,t,id){const s=r.teams[t];s.marks.push(id);for(const [color,ids] of Object.entries(circuits))if(ids.every(x=>s.marks.includes(x))){s.marks=s.marks.filter(x=>!ids.includes(x));log(r,t.toUpperCase()+' '+color+' circuit repaired')}const rad=Object.keys(slots).filter(id=>slots[id].type==='radiation');if(rad.every(id=>s.marks.includes(id))){damage(r,t,1);s.marks=[];log(r,t.toUpperCase()+' radiation reset');return}if(layout[slots[id].dir].every(([key])=>s.marks.includes(key))){damage(r,t,1);s.marks=[];log(r,t.toUpperCase()+' directional overload reset')}}
function ready(s){if(s.pending&&s.firstDone&&s.engDone){s.pending=false;s.heading=null}}
const dirs={N:[0,-1],S:[0,1],E:[1,0],W:[-1,0]};
function allWater(){const out=[];for(let y=0;y<15;y++)for(let x=0;x<15;x++)if(!islands.has(coord({x,y})))out.push(coord({x,y}));return out}
const pick=a=>a[Math.floor(Math.random()*a.length)];
function aiHeading(r,dir){if(!r.aiMode)return;const v=dirs[dir],next=[];for(const c of r.aiCandidates){const p=parse(c),q={x:p.x+v[0],y:p.y+v[1]};if(q.x>=0&&q.x<15&&q.y>=0&&q.y<15&&!islands.has(coord(q)))next.push(coord(q))}r.aiCandidates=next.length?next:allWater()}
function aiSurface(r,sec){if(!r.aiMode)return;r.aiCandidates=allWater().filter(c=>sector(parse(c))===sec)}
function move(r,t,dir,steps=1,silent=false){const s=r.teams[t],v=dirs[dir];if(!v)throw Error('Invalid heading');let p={...s.pos},route=[];for(let i=0;i<steps;i++){p={x:p.x+v[0],y:p.y+v[1]};if(p.x<0||p.x>=15||p.y<0||p.y>=15||islands.has(coord(p))||s.path.includes(coord(p))||route.includes(coord(p))||s.mines.some(m=>m.coord===coord(p)))throw Error('Illegal movement or path');route.push(coord(p))}s.pos=p;s.path.push(...route);if(steps>0)s.lastHeading=dir;s.pending=true;s.heading=dir;s.firstDone=false;s.engDone=false;s.lastSystem=silent;log(r,t.toUpperCase()+(silent?' ACTIVATES SILENCE':' HEAD '+dir));if(!silent){if(t==='blue')aiHeading(r,dir);const sid=r.seats[opponent(t)+':mapman']?.socketId;if(sid)io.to(sid).emit('enemy-heading',{direction:dir,team:t})}}
function mineChoices(s){if(!s.pos)return [];const v=dirs[s.lastHeading]||null,out=[];for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){if(!dx&&!dy)continue;if(v&&dx===-v[0]&&dy===-v[1])continue;const p={x:s.pos.x+dx,y:s.pos.y+dy};if(p.x<0||p.x>=15||p.y<0||p.y>=15)continue;const c=coord(p);if(islands.has(c)||s.mines.some(m=>m.coord===c))continue;out.push(c)}return out}
function parseClue(input){const m=/^([SCR])\s*([A-O]|1[0-5]|[1-9])$/i.exec(String(input||'').trim());if(!m)return null;const category=m[1].toUpperCase(),v=m[2].toUpperCase();if(category==='C')return /^[A-O]$/.test(v)?{category,value:v,display:'C'+v}:null;if(category==='R')return /^(1[0-5]|[1-9])$/.test(v)?{category,value:Number(v),display:'R'+v}:null;return /^[1-9]$/.test(v)?{category,value:Number(v),display:'S'+v}:null}
function clueTrue(clue,p){return clue.category==='C'?clue.value===letters[p.x]:clue.category==='R'?clue.value===p.y+1:clue.value===sector(p)}
function handle(r,t,role,a,d){const s=r.teams[t],e=r.teams[opponent(t)],now=Date.now();if(r.ended)throw Error('Game over');
 if(a==='dive'){if(role!=='captain'||s.pos)throw Error('Cannot dive');const p=parse(d.coord);if(!p||islands.has(coord(p)))throw Error('Choose water square');s.pos=p;s.path=[coord(p)];log(r,t.toUpperCase()+' ready');if(r.teams.blue.pos&&r.teams.yellow.pos){r.started=true;log(r,'Both submarines DIVE')}return}
 if(!r.started)throw Error('Both captains must dive first');
 if(a==='sonarReply'){if(role!=='captain')throw Error('Captain only');const req=s.sonarRequest;if(!req)throw Error('No pending sonar request');const first=parseClue(d.first),second=parseClue(d.second);if(!first||!second)throw Error('Use S1-S9 for sector, CA-CO for column, or R1-R15 for row.');if(first.category===second.category)throw Error('Sonar requires two different categories.');if(!clueTrue(first,s.pos)||clueTrue(second,s.pos))throw Error('TRUE must be true and LIE must be false. Two truths or two lies are not allowed.');const requester=r.teams[req.from],clues=Math.random()<0.5?[first.display,second.display]:[second.display,first.display];requester.privateInfo='SONAR RESPONSE: '+clues.join(' / ');if(t==='blue'&&r.aiMode&&req.from==='yellow'){const a=parseClue(clues[0]),b=parseClue(clues[1]);const filtered=r.aiCandidates.filter(c=>Number(clueTrue(a,parse(c)))+Number(clueTrue(b,parse(c)))===1);if(filtered.length)r.aiCandidates=filtered}requester.sonarRequest=null;s.sonarRequest=null;log(r,t.toUpperCase()+' transmitted SONAR response');return}
 if(s.surfacedUntil>now)throw Error('SURFACED: wait for countdown');
 if(a==='surface'){if(role!=='captain'||s.pending)throw Error('Captain only; finish crew action first');s.surfacedUntil=now+60000;if(t==='blue')aiSurface(r,sector(s.pos));s.marks=[];s.path=[coord(s.pos)];s.lastSystem=false;s.privateInfo='';log(r,t.toUpperCase()+' SURFACED IN SECTOR '+sector(s.pos)+'; locked for 60 seconds');return}
 if(a==='move'){if(role!=='captain'||s.pending)throw Error('Captain only; wait for crew');move(r,t,d.dir);return}
 if(a==='charge'){if(role!=='first'||!s.pending||s.firstDone)throw Error('No First Mate charge available');if(!Object.hasOwn(s.charges,d.system)||s.charges[d.system]>=limits[d.system])throw Error('Invalid or full system');s.charges[d.system]++;if(Object.keys(limits).every(k=>s.charges[k]===limits[k])){damage(r,t,1,'overload');for(const k of Object.keys(limits))s.charges[k]=0;log(r,t.toUpperCase()+' SYSTEM OVERLOAD: all five systems fully charged; 1 damage and charges reset')}s.firstDone=true;ready(s);return}
 if(a==='engineer'){if(role!=='engineer'||!s.pending||s.engDone)throw Error('No Engineer action available');const slot=slots[d.slot];if(!slot||slot.dir!==s.heading||s.marks.includes(d.slot))throw Error('Choose unmarked symbol in '+s.heading);engineerMark(r,t,d.slot);s.engDone=true;ready(s);return}
 if(a==='detonate'){if(role!=='captain')throw Error('Captain only');const i=s.mines.findIndex(x=>x.coord===d.coord);if(i<0)throw Error('Mine unavailable');const p=parse(s.mines[i].coord);s.mines.splice(i,1);damage(r,t,blast(s.pos,p),'explosion');damage(r,opponent(t),blast(e.pos,p),'explosion');log(r,t.toUpperCase()+' detonated mine '+coord(p));return}
 if(!['torpedo','mine','sonar','drone','silence'].includes(a))throw Error('Unsupported action');if(!(role==='captain'||(role==='first'&&['sonar','drone'].includes(a))))throw Error('Station not authorized');if(s.pending||s.lastSystem)throw Error('Finish crew action and move between system activations');if(s.charges[a]<limits[a]||disabled(s,a))throw Error('System not charged or disabled');
 if(a==='silence'){const n=Number(d.steps);if(!Number.isInteger(n)||n<0||n>4)throw Error('Silence requires 0-4 spaces');move(r,t,d.dir,n,true);s.charges.silence=0;return}
 if(a==='torpedo'||a==='mine'){const p=parse(d.coord);if(!p)throw Error('Invalid coordinate A1-O15');if(a==='mine'&&!mineChoices(s).includes(coord(p)))throw Error('Invalid mine square: choose an available adjacent square, not directly behind your heading');s.charges[a]=0;s.lastSystem=true;if(a==='torpedo'){if(distance(s.pos,p)<1||distance(s.pos,p)>4){damage(r,t,1,'other');log(r,t.toUpperCase()+' out-of-range torpedo '+coord(p))}else{damage(r,t,blast(s.pos,p),'explosion');damage(r,opponent(t),blast(e.pos,p),'explosion');log(r,t.toUpperCase()+' torpedo at '+coord(p))}}else{s.mines.push({coord:coord(p)});log(r,t.toUpperCase()+' mine deployed')}return}
 if(a==='drone'){const n=Number(d.sector);if(!Number.isInteger(n)||n<1||n>9)throw Error('Choose sector 1-9');s.privateInfo='DRONE sector '+n+': enemy '+(sector(e.pos)===n?'YES':'NO');log(r,t.toUpperCase()+' activated DRONE sector '+n)}
 if(a==='sonar'){if(e.sonarRequest||s.sonarRequest)throw Error('A sonar request is already pending');e.sonarRequest={id:++r.nextSonar,from:t};s.privateInfo='SONAR PENDING: awaiting enemy Captain response';log(r,t.toUpperCase()+' activated SONAR; awaiting '+opponent(t).toUpperCase()+' Captain response')}s.charges[a]=0;s.lastSystem=true;
}
function emit(id){const r=room(id);for(const [seat,entry] of Object.entries(r.seats)){const sock=io.sockets.sockets.get(entry.socketId);if(!sock)continue;const [team,role]=seat.split(':'),s=r.teams[team];sock.emit('state',{team,role,me:s,blocked:Object.fromEntries(Object.keys(limits).map(k=>[k,disabled(s,k)])),limits,started:r.started,ended:r.ended,winner:r.winner,events:r.events.slice(-30),islands:[...islands],layout,surfacedUntil:s.surfacedUntil,serverTime:Date.now(),mineChoices:role==='captain'?mineChoices(s):[],aiMode:r.aiMode})}}
function aiStart(r){if(!r.aiMode||r.teams.yellow.pos)return;handle(r,'yellow','captain','dive',{coord:pick(allWater())});r.aiCandidates=allWater();r.aiNextAt=Date.now()+2500;log(r,'YELLOW COMPUTER OPPONENT READY')}
function aiValidMove(s,dir){const v=dirs[dir],p={x:s.pos.x+v[0],y:s.pos.y+v[1]};return p.x>=0&&p.x<15&&p.y>=0&&p.y<15&&!islands.has(coord(p))&&!s.path.includes(coord(p))&&!s.mines.some(m=>m.coord===coord(p))}
function aiDirCount(s,dir){return layout[dir].filter(([id])=>s.marks.includes(id)).length}
function aiSlotScore(s,id){const slot=slots[id],group=slot.circuit?circuits[slot.circuit]:null,progress=group?group.filter(x=>s.marks.includes(x)).length:0;
 // Prefer repair circuits, avoid radiation, and strongly avoid filling a direction.
 return (group?20+progress*14:slot.type==='radiation'?-70:0)-aiDirCount(s,slot.dir)*18+(group&&progress===3?100:0)}
function aiEngineerChoice(s){const candidates=layout[s.heading].map(x=>x[0]).filter(id=>!s.marks.includes(id));return candidates.sort((a,b)=>aiSlotScore(s,b)-aiSlotScore(s,a))[0]||null}
function aiChargeChoice(s){const order=['torpedo','drone','sonar','mine','silence'];
 // Focus one system until it is ready. A ready system is used by the Captain before more charging.
 for(const k of order)if(s.charges[k]<limits[k]&&!disabled(s,k))return k;
 return order.find(k=>s.charges[k]<limits[k])||null}
function aiTarget(r){const s=r.teams.yellow,candidates=r.aiCandidates.length?r.aiCandidates:allWater();const targets=candidates.map(parse).filter(p=>distance(s.pos,p)>=2&&distance(s.pos,p)<=4&&Math.max(Math.abs(s.pos.x-p.x),Math.abs(s.pos.y-p.y))>=2);
 if(!targets.length)return null;const recent=new Set(r.aiFired.slice(-8));const fresh=targets.filter(p=>!recent.has(coord(p)));return coord(pick(fresh.length?fresh:targets))}
function aiBestDroneSector(r){const candidates=r.aiCandidates.length?r.aiCandidates:allWater(),counts=new Map();for(const c of candidates){const n=sector(parse(c));counts.set(n,(counts.get(n)||0)+1)}const sorted=[...counts.entries()].sort((a,b)=>b[1]-a[1]);return sorted[0]?.[0]||5}
function aiMoveDirection(s){const choices=Object.keys(dirs).filter(dir=>aiValidMove(s,dir)&&aiDirCount(s,dir)<=4);if(!choices.length)return null;
 const scored=choices.map(dir=>{const ids=layout[dir].map(x=>x[0]).filter(id=>!s.marks.includes(id));const best=ids.length?Math.max(...ids.map(id=>aiSlotScore(s,id))):-1000;return {dir,score:best-aiDirCount(s,dir)*20+Math.random()*8}}).sort((a,b)=>b.score-a.score);return scored[0].dir}
function aiAct(r,role,a,data){handle(r,'yellow',role,a,data);r.aiNextAt=Date.now()+(role==='captain'&&a==='move'?8500+Math.floor(Math.random()*3500):role==='captain'?1800:1000)}
function aiTick(r){if(!r.aiMode||r.ended||!r.started||Date.now()<(r.aiNextAt||0))return;const s=r.teams.yellow;if(s.surfacedUntil>Date.now())return;
 if(s.sonarRequest){const p=s.pos,first='S'+sector(p),second='C'+pick([...letters].filter(c=>c!==letters[p.x]));aiAct(r,'captain','sonarReply',{first,second});return}
 if(s.pending){if(!s.firstDone){const charge=aiChargeChoice(s);if(charge){aiAct(r,'first','charge',{system:charge});return}s.firstDone=true}
 if(!s.engDone){const id=aiEngineerChoice(s);if(id){aiAct(r,'engineer','engineer',{slot:id});return}s.engDone=true;ready(s)}return}
 // Surface when breakdown risk is high, rather than risking a directional overload.
 if(s.damage>=3||s.path.length>=22||Object.keys(layout).some(d=>aiDirCount(s,d)>=5)){aiAct(r,'captain','surface',{});return}
 if(!s.lastSystem){
  // Use detection tools and weapons before moving. Never shoot within self-blast radius.
  const target=aiTarget(r),knowledge=r.aiCandidates.length;
  if(s.charges.torpedo===limits.torpedo&&!disabled(s,'torpedo')&&target&&(knowledge<=28||r.aiScanCount>=2)){
   aiAct(r,'captain','torpedo',{coord:target});r.aiFired.push(target);if(r.aiFired.length>20)r.aiFired.shift();return}
  if(s.charges.drone===limits.drone&&!disabled(s,'drone')){const sec=aiBestDroneSector(r);aiAct(r,'captain','drone',{sector:sec});r.aiScanCount++;const yes=s.privateInfo.endsWith('YES'),filtered=r.aiCandidates.filter(c=>(sector(parse(c))===sec)===yes);if(filtered.length)r.aiCandidates=filtered;return}
  if(s.charges.sonar===limits.sonar&&!disabled(s,'sonar')&&!r.teams.blue.sonarRequest){aiAct(r,'captain','sonar',{});r.aiScanCount++;return}
  if(s.charges.torpedo===limits.torpedo&&!disabled(s,'torpedo')&&target){aiAct(r,'captain','torpedo',{coord:target});r.aiFired.push(target);return}
  if(s.charges.mine===limits.mine&&!disabled(s,'mine')&&Math.random()<.45){const options=mineChoices(s);if(options.length){aiAct(r,'captain','mine',{coord:pick(options)});return}}
 }
 const dir=aiMoveDirection(s);if(!dir){aiAct(r,'captain','surface',{});return}
 aiAct(r,'captain','move',{dir})
}
io.on('connection',sock=>{
 sock.on('join',(d,cb)=>{const code=String(d?.code||'').trim().toUpperCase().replace(/[^A-Z0-9-]/g,'').slice(0,20),team=d?.team,role=d?.role;
 if(!code||!['blue','yellow'].includes(team)||!['captain','first','engineer','mapman'].includes(role))return cb({error:'Invalid room/team/station'});
 const r=room(code),wantsAI=d?.ai===true,seat=team+':'+role,existing=r.seats[seat],provided=String(d?.token||'');
 if(r.aiMode===false&&wantsAI)return cb({error:'This room is standard multiplayer. Use a new room code for AI mode.'});
 if((r.aiMode===true||wantsAI)&&team==='yellow')return cb({error:'Yellow team is controlled by the computer.'});
 if(existing&&(!provided||provided!==existing.token))return cb({error:'Station reserved by another device. Reopen the original device to recover it.'});
 if(r.aiMode===null){r.aiMode=wantsAI;if(wantsAI)aiStart(r)}
 const token=existing?.token||crypto.randomBytes(24).toString('hex');if(existing?.socketId&&existing.socketId!==sock.id){const old=io.sockets.sockets.get(existing.socketId);if(old)old.disconnect(true)}
 r.seats[seat]={socketId:sock.id,token};sock.data={code,team,role,token};cb({ok:true,token,code,team,role,ai:r.aiMode});emit(code)});
 sock.on('action',(d,cb)=>{const {code,team,role,token}=sock.data||{},entry=code&&room(code).seats[team+':'+role];if(!entry||entry.socketId!==sock.id||entry.token!==token)return cb({error:'Station disconnected. Reconnecting...'});try{handle(room(code),team,role,d?.action,d?.data||{});cb({ok:true})}catch(e){cb({error:e.message})}emit(code)});
 sock.on('disconnect',()=>{const {code,team,role}=sock.data||{};if(code){const entry=room(code).seats[team+':'+role];if(entry?.socketId===sock.id)entry.socketId=null}});
});
setInterval(()=>{for(const [id,r] of rooms){let changed=false;for(const s of Object.values(r.teams))if(s.surfacedUntil&&s.surfacedUntil<=Date.now()){s.surfacedUntil=0;changed=true}if(changed){log(r,'Surfacing countdown complete');emit(id)}}},1000);
setInterval(()=>{for(const [id,r] of rooms){if(!r.aiMode||r.ended)continue;const before=JSON.stringify(r.teams.yellow),logs=r.events.length;try{aiTick(r)}catch(e){console.error('Yellow AI:',e.message);r.aiNextAt=Date.now()+3000}if(before!==JSON.stringify(r.teams.yellow)||logs!==r.events.length)emit(id)}},1000);
server.listen(process.env.PORT||3000,'0.0.0.0',()=>console.log('Sonar Command smarter AI ready'));
