'use strict';
const express=require('express'),http=require('http'),path=require('path');
const {Server}=require('socket.io');
const app=express(),server=http.createServer(app),io=new Server(server);
app.use(express.static(path.join(__dirname,'public')));
const letters='ABCDEFGHIJKLMNO',rooms=new Map();
// Temporary islands; NOT the verified Alpha island arrangement.
const islands=new Set(['C3','D3','H2','H3','L4','M4','B8','C8','G7','H7','M9','N9','D12','E12','J13','K13']);
const layout={
 W:[['WC1','weapons','yellow'],['WC2','special','yellow'],['WC3','detection','yellow'],['WR1','detection'],['WR2','radiation'],['WR3','radiation']],
 N:[['NC1','special','orange'],['NC2','weapons','orange'],['NC3','special','orange'],['NR1','detection'],['NR2','weapons'],['NR3','radiation']],
 S:[['SC1','detection','gray'],['SC2','special','gray'],['SC3','weapons','gray'],['SR1','weapons'],['SR2','radiation'],['SR3','special']],
 E:[['EC1','detection','orange'],['EC2','special','gray'],['EC3','weapons','yellow'],['ER1','radiation'],['ER2','detection'],['ER3','radiation']]
};
const slots=Object.fromEntries(Object.entries(layout).flatMap(([dir,arr])=>arr.map(([id,type,circuit])=>[id,{dir,type,circuit}])));
const circuits={yellow:['WC1','WC2','WC3','EC3'],orange:['NC1','NC2','NC3','EC1'],gray:['SC1','SC2','SC3','EC2']};
const limits={torpedo:3,mine:3,sonar:3,drone:4,silence:6};
function sub(){return {pos:null,path:[],damage:0,charges:{torpedo:0,mine:0,sonar:0,drone:0,silence:0},mines:[],marks:[],pending:false,heading:null,firstDone:false,engDone:false,surfacedUntil:0,lastSystem:false,privateInfo:'',damageEvent:0}}
function getRoom(id){if(!rooms.has(id))rooms.set(id,{teams:{blue:sub(),yellow:sub()},seats:{},started:false,ended:false,winner:null,events:[]});return rooms.get(id)}
const opponent=t=>t==='blue'?'yellow':'blue';
function parse(c){const m=/^([A-O])(1[0-5]|[1-9])$/.exec(String(c||'').trim().toUpperCase());return m?{x:letters.indexOf(m[1]),y:Number(m[2])-1}:null}
const coord=p=>letters[p.x]+(p.y+1);
const range=(a,b)=>Math.abs(a.x-b.x)+Math.abs(a.y-b.y);
const blast=(a,b)=>{const d=Math.max(Math.abs(a.x-b.x),Math.abs(a.y-b.y));return d===0?2:d===1?1:0};
const sector=p=>Math.floor(p.y/5)*3+Math.floor(p.x/5)+1;
function log(r,t){r.events.push(new Date().toLocaleTimeString()+' '+t);if(r.events.length>150)r.events.shift()}
function hurt(r,t,n){if(!n)return;const s=r.teams[t];s.damage=Math.min(4,s.damage+n);s.damageEvent++;log(r,t.toUpperCase()+' takes '+n+' damage');if(s.damage>=4){r.ended=true;r.winner=opponent(t);log(r,t.toUpperCase()+' submarine destroyed')}}
function disabled(s,k){const type={torpedo:'weapons',mine:'weapons',sonar:'detection',drone:'detection',silence:'special'}[k];return s.marks.some(id=>slots[id].type===type)}
function engineerMark(r,t,id){const s=r.teams[t];s.marks.push(id);
 for(const [color,ids] of Object.entries(circuits))if(ids.every(x=>s.marks.includes(x))){s.marks=s.marks.filter(x=>!ids.includes(x));log(r,t.toUpperCase()+' '+color+' circuit repaired')}
 const radiation=Object.keys(slots).filter(id=>slots[id].type==='radiation');
 if(radiation.every(id=>s.marks.includes(id))){hurt(r,t,1);s.marks=[];log(r,t.toUpperCase()+' reactor reset');return}
 if(layout[slots[id].dir].every(([key])=>s.marks.includes(key))){hurt(r,t,1);s.marks=[];log(r,t.toUpperCase()+' directional overload reset')}
}
function ready(s){if(s.pending&&s.firstDone&&s.engDone){s.pending=false;s.heading=null}}
function move(r,t,dir,steps=1,silent=false){const s=r.teams[t],vectors={N:[0,-1],S:[0,1],E:[1,0],W:[-1,0]},v=vectors[dir];if(!v)throw Error('Invalid direction');
 let p={...s.pos},route=[];for(let i=0;i<steps;i++){p={x:p.x+v[0],y:p.y+v[1]};if(p.x<0||p.x>=15||p.y<0||p.y>=15||islands.has(coord(p))||s.path.includes(coord(p))||route.includes(coord(p))||s.mines.some(m=>m.coord===coord(p)))throw Error('Illegal movement or path');route.push(coord(p))}
 s.pos=p;s.path.push(...route);s.pending=true;s.heading=dir;s.firstDone=false;s.engDone=false;s.lastSystem=silent;
 log(r,t.toUpperCase()+(silent?' ACTIVATES SILENCE':' HEAD '+dir));
 if(!silent){const captainSocket=r.seats[opponent(t)+':captain'];if(captainSocket)io.to(captainSocket).emit('enemy-heading',{direction:dir,team:t});}
}
function handle(r,t,role,a,d){const s=r.teams[t],e=r.teams[opponent(t)];if(r.ended)throw Error('Game over');const now=Date.now();
 if(a==='dive'){if(role!=='captain'||s.pos)throw Error('Cannot dive');const p=parse(d.coord);if(!p||islands.has(coord(p)))throw Error('Choose water square');s.pos=p;s.path=[coord(p)];log(r,t.toUpperCase()+' ready');if(r.teams.blue.pos&&r.teams.yellow.pos){r.started=true;log(r,'Both submarines DIVE')}return}
 if(!r.started)throw Error('Both captains must dive first');
 if(s.surfacedUntil>now)throw Error('SURFACED: wait for countdown');
 if(a==='surface'){if(role!=='captain')throw Error('Captain only');if(s.pending)throw Error('Crew must complete movement first');s.surfacedUntil=now+60000;s.marks=[];s.path=[coord(s.pos)];s.lastSystem=false;s.privateInfo='';log(r,t.toUpperCase()+' SURFACED IN SECTOR '+sector(s.pos)+'; locked for 60 seconds');return}
 if(a==='move'){if(role!=='captain')throw Error('Captain only');if(s.pending)throw Error('Wait for Engineer and First Mate');move(r,t,d.dir);return}
 if(a==='charge'){if(role!=='first'||!s.pending||s.firstDone)throw Error('No First Mate charge available');if(!Object.hasOwn(s.charges,d.system)||s.charges[d.system]>=limits[d.system])throw Error('Invalid or full system');s.charges[d.system]++;s.firstDone=true;ready(s);return}
 if(a==='engineer'){if(role!=='engineer'||!s.pending||s.engDone)throw Error('No Engineer action available');const x=slots[d.slot];if(!x||x.dir!==s.heading||s.marks.includes(d.slot))throw Error('Choose unmarked symbol in '+s.heading);engineerMark(r,t,d.slot);s.engDone=true;ready(s);return}
 if(a==='detonate'){if(role!=='captain')throw Error('Captain only');const i=s.mines.findIndex(x=>x.coord===d.coord);if(i<0)throw Error('Mine unavailable');const p=parse(s.mines[i].coord);s.mines.splice(i,1);hurt(r,t,blast(s.pos,p));hurt(r,opponent(t),blast(e.pos,p));log(r,t.toUpperCase()+' detonated mine '+coord(p));return}
 if(!['torpedo','mine','sonar','drone','silence'].includes(a))throw Error('Unsupported action');
 if(!(role==='captain'||(role==='first'&&['sonar','drone'].includes(a))))throw Error('Station not authorized');
 if(s.pending)throw Error('Finish crew processing before activating a system');
 if(s.lastSystem)throw Error('Announce a course between system activations');
 if(s.charges[a]<limits[a]||disabled(s,a))throw Error('System uncharged or disabled');
 if(a==='silence'){const n=Number(d.steps);if(!Number.isInteger(n)||n<0||n>4)throw Error('Silence requires 0-4 spaces');move(r,t,d.dir,n,true);s.charges.silence=0;return}
 if(a==='torpedo'||a==='mine'){const p=parse(d.coord);if(!p)throw Error('Invalid coordinate A1-O15');s.charges[a]=0;s.lastSystem=true;
 if(a==='torpedo'){if(range(s.pos,p)<1||range(s.pos,p)>4){hurt(r,t,1);log(r,t.toUpperCase()+' out-of-range torpedo '+coord(p))}else{hurt(r,t,blast(s.pos,p));hurt(r,opponent(t),blast(e.pos,p));log(r,t.toUpperCase()+' torpedo at '+coord(p))}}
 else {const c=coord(p);if(range(s.pos,p)!==1||islands.has(c)||s.path.includes(c)||s.mines.some(m=>m.coord===c)){hurt(r,t,1);log(r,t.toUpperCase()+' illegal mine placement')}else{s.mines.push({coord:c});log(r,t.toUpperCase()+' mine deployed')}}return}
 if(a==='drone'){const n=Number(d.sector);if(!Number.isInteger(n)||n<1||n>9)throw Error('Choose sector 1-9');s.privateInfo='DRONE sector '+n+': enemy '+(sector(e.pos)===n?'YES':'NO');log(r,t.toUpperCase()+' activated DRONE (sector '+n+')')}
 if(a==='sonar'){const trueRow=e.pos.y+1;const fakeSector=sector(e.pos)%9+1;s.privateInfo='SONAR response: ROW '+trueRow+' (TRUE), SECTOR '+fakeSector+' (FALSE)';log(r,t.toUpperCase()+' activated SONAR')}
 s.charges[a]=0;s.lastSystem=true;
}
function emit(id){const r=getRoom(id);for(const [seat,sid] of Object.entries(r.seats)){const sock=io.sockets.sockets.get(sid);if(!sock)continue;const [team,role]=seat.split(':'),s=r.teams[team];sock.emit('state',{team,role,me:s,blocked:Object.fromEntries(Object.keys(limits).map(k=>[k,disabled(s,k)])),limits,started:r.started,ended:r.ended,winner:r.winner,events:r.events.slice(-30),islands:[...islands],layout,surfacedUntil:s.surfacedUntil,serverTime:Date.now()})}}
io.on('connection',sock=>{sock.on('join',(d,cb)=>{const code=String(d?.code||'').trim().toUpperCase().replace(/[^A-Z0-9-]/g,'').slice(0,20),team=d?.team,role=d?.role;if(!code||!['blue','yellow'].includes(team)||!['captain','first','engineer'].includes(role))return cb({error:'Invalid room/team/station'});const r=getRoom(code),seat=team+':'+role;if(r.seats[seat]&&io.sockets.sockets.has(r.seats[seat]))return cb({error:'Station occupied'});r.seats[seat]=sock.id;sock.data={code,team,role};cb({ok:true});emit(code)});
 sock.on('action',(d,cb)=>{const {code,team,role}=sock.data||{};if(!code||getRoom(code).seats[team+':'+role]!==sock.id)return cb({error:'Join first'});try{handle(getRoom(code),team,role,d?.action,d?.data||{});cb({ok:true})}catch(e){cb({error:e.message})}emit(code)});
 sock.on('disconnect',()=>{const {code,team,role}=sock.data||{};if(!code)return;const r=getRoom(code);if(r.seats[team+':'+role]===sock.id)delete r.seats[team+':'+role];emit(code)})});
setInterval(()=>{for(const [code,r] of rooms){let changed=false;for(const s of Object.values(r.teams)){if(s.surfacedUntil&&s.surfacedUntil<=Date.now()){s.surfacedUntil=0;changed=true}}if(changed){log(r,'Surfacing countdown complete: team may dive again');emit(code)}}},1000);
server.listen(process.env.PORT||3000,'0.0.0.0',()=>console.log('Sonar Command ready'));
