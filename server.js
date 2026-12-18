const express=require('express');
const http=require('http');
const path=require('path');
const {Server}=require('socket.io');
const app=express(), server=http.createServer(app),io=new Server(server);
app.use(express.static(path.join(__dirname,'public')));
app.get('/',(req,res)=>res.sendFile(path.join(__dirname,'public','index.html')));
const COLS='ABCDEFGHIJKLMNO',ISLANDS=new Set(['C3','D3','H2','H3','L4','M4','B8','C8','G7','H7','M9','N9','D12','E12','J13','K13']); // PLACEHOLDERS, NOT OFFICIAL ALPHA
const DIRS=['W','N','S','E'];
// Engineering layout inferred from the supplied low-resolution photo. Verify against a physical board before competitive play.
// Three central-circuit symbols and three reactor symbols per direction.
const ENGINEER_LAYOUT={
 W:[['WC1','central','weapons','orange'],['WC2','central','special','yellow'],['WC3','central','detection','gray'],['WR1','reactor','detection',null],['WR2','reactor','radiation',null],['WR3','reactor','radiation',null]],
 N:[['NC1','central','special','orange'],['NC2','central','weapons','yellow'],['NC3','central','special','gray'],['NR1','reactor','detection',null],['NR2','reactor','weapons',null],['NR3','reactor','radiation',null]],
 S:[['SC1','central','detection','orange'],['SC2','central','special','yellow'],['SC3','central','weapons','gray'],['SR1','reactor','weapons',null],['SR2','reactor','radiation',null],['SR3','reactor','special',null]],
 E:[['EC1','central','detection','orange'],['EC2','central','special','yellow'],['EC3','central','weapons','gray'],['ER1','reactor','radiation',null],['ER2','reactor','detection',null],['ER3','reactor','radiation',null]]
};
const SLOTS=Object.fromEntries(Object.entries(ENGINEER_LAYOUT).flatMap(([dir,arr])=>arr.map(([id,zone,type,circuit])=>[id,{id,dir,zone,type,circuit}])));
const ROOMS=new Map();
function sub(){return {pos:null,path:[],damage:0,charges:{torpedo:0,mine:0,sonar:0,drone:0,silence:0},max:{torpedo:3,mine:3,sonar:3,drone:4,silence:6},mines:[],marks:[],pending:false,heading:null,firstDone:false,engDone:false}}
function room(code){if(!ROOMS.has(code))ROOMS.set(code,{teams:{blue:sub(),yellow:sub()},seats:{},started:false,ended:false,events:[]});return ROOMS.get(code)}
function other(t){return t==='blue'?'yellow':'blue'}
function coord(p){return COLS[p.x]+(p.y+1)}
function parse(c){let m=/^([A-O])(1[0-5]|[1-9])$/.exec(String(c||'').trim().toUpperCase());return m?{x:COLS.indexOf(m[1]),y:Number(m[2])-1}:null}
function distance(a,b){return Math.abs(a.x-b.x)+Math.abs(a.y-b.y)}
function blast(a,b){const d=Math.max(Math.abs(a.x-b.x),Math.abs(a.y-b.y));return d===0?2:d===1?1:0}
function log(r,t){r.events.push(new Date().toLocaleTimeString()+' '+t);if(r.events.length>200)r.events.shift()}
function damage(r,t,n){if(!n)return;const s=r.teams[t];s.damage=Math.min(4,s.damage+n);log(r,t+' took '+n+' damage');if(s.damage>=4){r.ended=true;log(r,t+' submarine destroyed')}}
function blocked(s,system){const type={torpedo:'weapons',mine:'weapons',sonar:'detection',drone:'detection',silence:'special'}[system];return s.marks.some(id=>SLOTS[id]?.type===type)}
function resolveMark(r,t,id){const s=r.teams[t];s.marks.push(id);const slot=SLOTS[id];/* engineering choices are private */
 if(slot.circuit){const group=Object.values(SLOTS).filter(x=>x.circuit===slot.circuit).map(x=>x.id);if(group.every(x=>s.marks.includes(x))){s.marks=s.marks.filter(x=>!group.includes(x));/* private repair */}}
 const rad=Object.values(SLOTS).filter(x=>x.type==='radiation').map(x=>x.id);
 if(rad.every(x=>s.marks.includes(x))){damage(r,t,1);s.marks=[];log(r,t+' radiation overload: all breakdowns cleared');return}
 const group=ENGINEER_LAYOUT[slot.dir].map(x=>x[0]);
 if(group.every(x=>s.marks.includes(x))){damage(r,t,1);s.marks=[];log(r,t+' complete '+slot.dir+' area breakdown: all breakdowns cleared')}
}
function handle(r,t,role,a,d){const s=r.teams[t],e=r.teams[other(t)];if(r.ended)throw Error('Game over');
 if(a==='dive'){if(role!=='captain'||s.pos)throw Error('Cannot dive');let p=parse(d.coord);if(!p||ISLANDS.has(coord(p)))throw Error('Select a water square');s.pos=p;s.path=[coord(p)];log(r,t+' submarine ready');if(r.teams.blue.pos&&r.teams.yellow.pos){r.started=true;log(r,'DIVE! Both submarines ready')}return}
 if(!r.started)throw Error('Waiting for both captains');
 if(a==='move'){if(role!=='captain')throw Error('Captain only');if(s.pending)throw Error('Crew must finish first');const vec={N:[0,-1],S:[0,1],E:[1,0],W:[-1,0]}[d.dir];if(!vec)throw Error('Bad direction');const p={x:s.pos.x+vec[0],y:s.pos.y+vec[1]};if(p.x<0||p.y<0||p.x>=15||p.y>=15||ISLANDS.has(coord(p))||s.path.includes(coord(p))||s.mines.some(m=>m.coord===coord(p)))throw Error('Illegal movement');s.pos=p;s.path.push(coord(p));s.pending=true;s.heading=d.dir;s.firstDone=false;s.engDone=false;log(r,t+' HEAD '+d.dir);return}
 if(a==='charge'){if(role!=='first'||!s.pending||s.firstDone)throw Error('No First Mate action available');const k=d.system;if(!Object.hasOwn(s.charges,k)||s.charges[k]>=s.max[k])throw Error('System full or invalid');s.charges[k]++;s.firstDone=true;/* private charge */}
 else if(a==='engineer'){if(role!=='engineer'||!s.pending||s.engDone)throw Error('No Engineer action available');const slot=SLOTS[d.slot];if(!slot||slot.dir!==s.heading)throw Error('Choose an available symbol in the '+s.heading+' section');if(s.marks.includes(slot.id))throw Error('Symbol already crossed off');resolveMark(r,t,slot.id);s.engDone=true}
 else if(a==='torpedo'||a==='mine'){if(role!=='captain')throw Error('Captain only');const k=a;if(s.charges[k]<s.max[k])throw Error(k+' is not charged');if(blocked(s,k))throw Error(k+' is disabled by engineering');const p=parse(d.coord);if(!p)throw Error('Enter a valid coordinate A1-O15');s.charges[k]=0;
 if(a==='torpedo'){const n=distance(s.pos,p);if(n<1||n>4){damage(r,t,1);log(r,t+' out-of-range torpedo '+coord(p))}else{damage(r,t,blast(s.pos,p));damage(r,other(t),blast(e.pos,p));log(r,t+' fired torpedo at '+coord(p))}}
 else {const c=coord(p);if(distance(s.pos,p)!==1||ISLANDS.has(c)||s.path.includes(c)||s.mines.some(m=>m.coord===c)){damage(r,t,1);log(r,t+' illegal mine placement '+c)}else{s.mines.push({coord:c});log(r,t+' deployed mine')}}return}
 else if(a==='detonate'){if(role!=='captain')throw Error('Captain only');const idx=s.mines.findIndex(x=>x.coord===d.coord);if(idx<0)throw Error('Mine not deployed');const p=parse(s.mines[idx].coord);s.mines.splice(idx,1);damage(r,t,blast(s.pos,p));damage(r,other(t),blast(e.pos,p));log(r,t+' detonated mine at '+coord(p));return}
 else throw Error('Unsupported action');
 if(s.pending&&s.firstDone&&s.engDone){s.pending=false;log(r,t+' crew ready')}
}
function broadcast(code){const r=room(code);for(const [seat,sid] of Object.entries(r.seats)){const socket=io.sockets.sockets.get(sid);if(!socket)continue;const [team,role]=seat.split(':');const s=r.teams[team];socket.emit('state',{team,role,me:s,blocked:Object.fromEntries(Object.keys(s.charges).map(k=>[k,blocked(s,k)])),started:r.started,ended:r.ended,events:r.events.slice(-25),islands:[...ISLANDS],layout:ENGINEER_LAYOUT});}}
io.on('connection',socket=>{socket.on('join',(data,cb)=>{const code=String(data?.code||'').trim().toUpperCase().replace(/[^A-Z0-9-]/g,'').slice(0,20),team=data?.team,role=data?.role;if(!code||!['blue','yellow'].includes(team)||!['captain','first','engineer'].includes(role))return cb({error:'Invalid room/team/role'});const r=room(code),seat=team+':'+role;if(r.seats[seat]&&io.sockets.sockets.has(r.seats[seat]))return cb({error:'That station is already occupied'});r.seats[seat]=socket.id;socket.data={code,team,role};cb({ok:true});broadcast(code)});socket.on('action',(data,cb)=>{const {code,team,role}=socket.data||{};if(!code||room(code).seats[team+':'+role]!==socket.id)return cb({error:'Join first'});try{handle(room(code),team,role,data?.action,data?.data||{});cb({ok:true})}catch(err){cb({error:err.message})}broadcast(code)});socket.on('disconnect',()=>{const {code,team,role}=socket.data||{};if(!code)return;const r=room(code);if(r.seats[team+':'+role]===socket.id)delete r.seats[team+':'+role];broadcast(code)})});
server.listen(process.env.PORT||3000,'0.0.0.0',()=>console.log('Sonar Command server ready'));
