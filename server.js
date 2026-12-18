const express=require('express'),http=require('http'),path=require('path');
const {Server}=require('socket.io');const app=express(),srv=http.createServer(app),io=new Server(srv);
app.use(express.static(path.join(__dirname,'public')));app.get('/',(req,res)=>res.sendFile(path.join(__dirname,'public','index.html')));
const COLS='ABCDEFGHIJKLMNO';
// Sample obstacles. Replace with verified original Alpha map before competitive play.
const ISLANDS=new Set(['C3','D3','H2','H3','L4','M4','B8','C8','G7','H7','M9','N9','D12','E12','J13','K13']);
// Each directional panel has 3 central and 3 reactor symbols. Circuits follow the supplied board image.
const LAYOUT={
 W:[['WC1','central','weapons','yellow'],['WC2','central','special','yellow'],['WC3','central','detection','yellow'],['WR1','reactor','detection',null],['WR2','reactor','radiation',null],['WR3','reactor','radiation',null]],
 N:[['NC1','central','special','orange'],['NC2','central','weapons','orange'],['NC3','central','special','orange'],['NR1','reactor','detection',null],['NR2','reactor','weapons',null],['NR3','reactor','radiation',null]],
 S:[['SC1','central','detection','gray'],['SC2','central','special','gray'],['SC3','central','weapons','gray'],['SR1','reactor','weapons',null],['SR2','reactor','radiation',null],['SR3','reactor','special',null]],
 E:[['EC1','central','detection','orange'],['EC2','central','special','gray'],['EC3','central','weapons','yellow'],['ER1','reactor','radiation',null],['ER2','reactor','detection',null],['ER3','reactor','radiation',null]]
};
const SLOTS=Object.fromEntries(Object.entries(LAYOUT).flatMap(([dir,arr])=>arr.map(([id,zone,type,circuit])=>[id,{id,dir,zone,type,circuit}])));
const CIRCUITS={yellow:['WC1','WC2','WC3','EC3'],orange:['NC1','NC2','NC3','EC1'],gray:['SC1','SC2','SC3','EC2']};
const ROOMS=new Map();
function sub(){return {pos:null,path:[],damage:0,charges:{torpedo:0,mine:0,sonar:0,drone:0,silence:0},max:{torpedo:3,mine:3,sonar:3,drone:4,silence:6},mines:[],marks:[],pending:false,heading:null,firstDone:false,engDone:false}}
function room(id){if(!ROOMS.has(id))ROOMS.set(id,{teams:{blue:sub(),yellow:sub()},seats:{},started:false,ended:false,events:[]});return ROOMS.get(id)}
function opp(t){return t==='blue'?'yellow':'blue'}
function pos(c){const m=/^([A-O])(1[0-5]|[1-9])$/.exec(String(c||'').trim().toUpperCase());return m?{x:COLS.indexOf(m[1]),y:Number(m[2])-1}:null}
function co(p){return COLS[p.x]+(p.y+1)}
function dist(a,b){return Math.abs(a.x-b.x)+Math.abs(a.y-b.y)}
function blast(a,b){let n=Math.max(Math.abs(a.x-b.x),Math.abs(a.y-b.y));return n===0?2:n===1?1:0}
function log(r,t){r.events.push(new Date().toLocaleTimeString()+' '+t);if(r.events.length>200)r.events.shift()}
function damage(r,t,n){if(!n)return;const s=r.teams[t];s.damage=Math.min(4,s.damage+n);log(r,t+' takes '+n+' damage');if(s.damage>=4){r.ended=true;log(r,t+' submarine destroyed')}}
function blocked(s,k){const type={torpedo:'weapons',mine:'weapons',sonar:'detection',drone:'detection',silence:'special'}[k];return s.marks.some(id=>SLOTS[id].type===type)}
function mark(r,t,id){const s=r.teams[t],slot=SLOTS[id];s.marks.push(id);
 // Repairs occur immediately when all four members of a colored circuit are marked.
 for(const [color,ids] of Object.entries(CIRCUITS)){if(ids.every(x=>s.marks.includes(x))){s.marks=s.marks.filter(x=>!ids.includes(x));log(r,t+' completed '+color+' circuit repair')}}
 const rad=Object.values(SLOTS).filter(x=>x.type==='radiation').map(x=>x.id);
 if(rad.every(x=>s.marks.includes(x))){damage(r,t,1);s.marks=[];log(r,t+' radiation reset');return}
 const panel=LAYOUT[slot.dir].map(x=>x[0]);if(panel.every(x=>s.marks.includes(x))){damage(r,t,1);s.marks=[];log(r,t+' '+slot.dir+' panel overload reset')}
}
function action(r,t,role,a,d){const s=r.teams[t],e=r.teams[opp(t)];if(r.ended)throw Error('Game over');
 if(a==='dive'){if(role!=='captain'||s.pos)throw Error('Cannot dive');const p=pos(d.coord);if(!p||ISLANDS.has(co(p)))throw Error('Choose a water square');s.pos=p;s.path=[co(p)];log(r,t+' ready to dive');if(r.teams.blue.pos&&r.teams.yellow.pos){r.started=true;log(r,'Both submarines dive')}return}
 if(!r.started)throw Error('Both captains must dive first');
 if(a==='move'){if(role!=='captain')throw Error('Captain only');if(s.pending)throw Error('Wait for Engineer and First Mate');const v={N:[0,-1],S:[0,1],E:[1,0],W:[-1,0]}[d.dir];if(!v)throw Error('Bad heading');const p={x:s.pos.x+v[0],y:s.pos.y+v[1]};if(p.x<0||p.x>=15||p.y<0||p.y>=15||ISLANDS.has(co(p))||s.path.includes(co(p))||s.mines.some(m=>m.coord===co(p)))throw Error('Illegal movement');s.pos=p;s.path.push(co(p));s.pending=true;s.heading=d.dir;s.firstDone=false;s.engDone=false;log(r,t+' HEAD '+d.dir);return}
 if(a==='charge'){if(role!=='first'||!s.pending||s.firstDone)throw Error('No charge available');const k=d.system;if(!Object.hasOwn(s.charges,k)||s.charges[k]>=s.max[k])throw Error('Invalid or full system');s.charges[k]++;s.firstDone=true}
 else if(a==='engineer'){if(role!=='engineer'||!s.pending||s.engDone)throw Error('No engineering action available');const x=SLOTS[d.slot];if(!x||x.dir!==s.heading||s.marks.includes(x.id))throw Error('Select an unmarked '+s.heading+' symbol');mark(r,t,x.id);s.engDone=true}
 else if(a==='torpedo'||a==='mine'){if(role!=='captain')throw Error('Captain only');if(s.charges[a]<s.max[a]||blocked(s,a))throw Error('Weapon not charged or disabled');const p=pos(d.coord);if(!p)throw Error('Invalid coordinate');s.charges[a]=0;if(a==='torpedo'){if(dist(s.pos,p)<1||dist(s.pos,p)>4){damage(r,t,1);log(r,t+' out-of-range torpedo '+co(p))}else{damage(r,t,blast(s.pos,p));damage(r,opp(t),blast(e.pos,p));log(r,t+' torpedo at '+co(p))}}else{const c=co(p);if(dist(s.pos,p)!==1||ISLANDS.has(c)||s.path.includes(c)||s.mines.some(m=>m.coord===c)){damage(r,t,1);log(r,t+' illegal mine placement')}else{s.mines.push({coord:c});log(r,t+' mine deployed')}}return}
 else if(a==='detonate'){if(role!=='captain')throw Error('Captain only');const i=s.mines.findIndex(x=>x.coord===d.coord);if(i<0)throw Error('Mine unavailable');const p=pos(s.mines[i].coord);s.mines.splice(i,1);damage(r,t,blast(s.pos,p));damage(r,opp(t),blast(e.pos,p));log(r,t+' mine detonated '+co(p));return}
 else throw Error('Unsupported action');
 if(s.pending&&s.firstDone&&s.engDone){s.pending=false;log(r,t+' crew ready')}
}
function broadcast(code){const r=room(code);for(const [seat,id] of Object.entries(r.seats)){const socket=io.sockets.sockets.get(id);if(!socket)continue;const [team,role]=seat.split(':');const s=r.teams[team];socket.emit('state',{team,role,me:s,blocked:Object.fromEntries(Object.keys(s.charges).map(k=>[k,blocked(s,k)])),started:r.started,ended:r.ended,events:r.events.slice(-20),islands:[...ISLANDS],layout:LAYOUT,circuits:CIRCUITS})}}
io.on('connection',socket=>{socket.on('join',(d,cb)=>{const code=String(d?.code||'').trim().toUpperCase().replace(/[^A-Z0-9-]/g,'').slice(0,20),team=d?.team,role=d?.role;if(!code||!['blue','yellow'].includes(team)||!['captain','first','engineer'].includes(role))return cb({error:'Invalid room/team/station'});const r=room(code),seat=team+':'+role;if(r.seats[seat]&&io.sockets.sockets.has(r.seats[seat]))return cb({error:'Station occupied'});r.seats[seat]=socket.id;socket.data={code,team,role};cb({ok:true});broadcast(code)});socket.on('action',(d,cb)=>{const {code,team,role}=socket.data||{};if(!code||room(code).seats[team+':'+role]!==socket.id)return cb({error:'Join first'});try{action(room(code),team,role,d?.action,d?.data||{});cb({ok:true})}catch(e){cb({error:e.message})}broadcast(code)});socket.on('disconnect',()=>{const {code,team,role}=socket.data||{};if(!code)return;const r=room(code);if(r.seats[team+':'+role]===socket.id)delete r.seats[team+':'+role];broadcast(code)})});
srv.listen(process.env.PORT||3000,'0.0.0.0',()=>console.log('Sonar Command ready'));
