const express=require('express');
const http=require('http');
const {Server}=require('socket.io');
const app=express(), server=http.createServer(app), io=new Server(server);
const path = require('path');
app.use(express.static(path.join(__dirname, 'public')));
app.get('/', (req, res) => {res.sendFile(path.join(__dirname, 'public', 'index.html'));
});
const rooms=new Map();
const N=15;
// PLACEHOLDER OBSTACLES ONLY. Replace with VERIFIED Alpha map island coordinates.
const ISLANDS=new Set(['C3','D3','H2','H3','L4','M4','B8','C8','G7','H7','M9','N9','D12','E12','J13','K13']);
const cols='ABCDEFGHIJKLMNO';
const coord=(x,y)=>cols[x]+(y+1);
function parse(s){const m=/^([A-O])(1[0-5]|[1-9])$/.exec(String(s||'').trim().toUpperCase());return m?{x:cols.indexOf(m[1]),y:+m[2]-1}:null}
function dist(a,b){return Math.abs(a.x-b.x)+Math.abs(a.y-b.y)}
function blast(a,b){const d=Math.max(Math.abs(a.x-b.x),Math.abs(a.y-b.y));return d===0?2:d===1?1:0}
function sub(){return {pos:null,path:[],damage:0,charges:{torpedo:0,mine:0,sonar:0,drone:0,silence:0},max:{torpedo:3,mine:3,sonar:3,drone:4,silence:6},mines:[],engineering:[],pending:false,firstDone:false,engDone:false,events:[]}}
function room(id){if(!rooms.has(id))rooms.set(id,{teams:{blue:sub(),yellow:sub()},seats:{},started:false,ended:false,events:[]});return rooms.get(id)}
function enemy(team){return team==='blue'?'yellow':'blue'}
function emit(id){const r=room(id);for(const [seat,socketId] of Object.entries(r.seats)){const [team,role]=seat.split(':');const s=io.sockets.sockets.get(socketId);if(s)s.emit('state',{team,role,me:r.teams[team],started:r.started,ended:r.ended,events:r.events.slice(-20),islands:[...ISLANDS],seats:Object.keys(r.seats)});}}
function log(r,text){r.events.push(new Date().toLocaleTimeString()+' '+text);if(r.events.length>300)r.events.shift()}
function damage(r,team,n){const s=r.teams[team];s.damage=Math.min(4,s.damage+n);if(s.damage>=4){r.ended=true;log(r,team.toUpperCase()+' submarine destroyed')}}
function charged(s,key){return s.charges[key]>=s.max[key]}
function handle(r,team,role,action,data){const s=r.teams[team],e=r.teams[enemy(team)];
 if(r.ended)throw Error('Game has ended');
 if(action==='dive'){if(role!=='captain'||s.pos)throw Error('Cannot dive');const p=parse(data.coord);if(!p||ISLANDS.has(coord(p.x,p.y)))throw Error('Choose a water square');s.pos=p;s.path=[coord(p.x,p.y)];log(r,team+' submarine ready');if(r.teams.blue.pos&&r.teams.yellow.pos){r.started=true;log(r,'Both submarines DIVE!')}return}
 if(!r.started)throw Error('Both captains must dive first');
 if(action==='move'){if(role!=='captain')throw Error('Captain only');if(s.pending)throw Error('Wait for First Mate and Engineer');const delta={N:[0,-1],S:[0,1],E:[1,0],W:[-1,0]}[data.dir];if(!delta)throw Error('Invalid heading');const p={x:s.pos.x+delta[0],y:s.pos.y+delta[1]};const c=(p.x>=0&&p.x<N&&p.y>=0&&p.y<N)?coord(p.x,p.y):'';if(!c||ISLANDS.has(c)||s.path.includes(c)||s.mines.some(m=>m.coord===c))throw Error('Illegal movement');s.pos=p;s.path.push(c);s.pending=true;s.firstDone=false;s.engDone=false;log(r,team+' HEAD '+data.dir);return}
 if(action==='charge'){if(role!=='first')throw Error('First Mate only');if(!s.pending||s.firstDone)throw Error('No charge available');const k=data.system;if(!(k in s.charges)||charged(s,k))throw Error('Invalid or full system');s.charges[k]++;s.firstDone=true;log(r,team+' First Mate charged '+k)}
 else if(action==='engineer'){if(role!=='engineer')throw Error('Engineer only');if(!s.pending||s.engDone)throw Error('No engineering mark available');const k=String(data.mark||'').trim();if(!k||k.length>30)throw Error('Choose a breakdown');s.engineering.push(k);s.engDone=true;log(r,team+' Engineer marked '+k)}
 else if(action==='torpedo'){if(role!=='captain')throw Error('Captain only');if(!charged(s,'torpedo'))throw Error('Torpedo not charged');const p=parse(data.coord);if(!p)throw Error('Invalid coordinate');s.charges.torpedo=0;const d=dist(s.pos,p);if(d<1||d>4){damage(r,team,1);log(r,team+' OUT-OF-RANGE TORPEDO '+data.coord+'; self-damage 1')}else{damage(r,team,blast(s.pos,p));damage(r,enemy(team),blast(e.pos,p));log(r,team+' TORPEDO '+coord(p.x,p.y))}return}
 else if(action==='mine'){if(role!=='captain')throw Error('Captain only');if(!charged(s,'mine'))throw Error('Mine system not charged');const p=parse(data.coord);if(!p)throw Error('Invalid coordinate');s.charges.mine=0;const c=coord(p.x,p.y);if(dist(s.pos,p)!==1||ISLANDS.has(c)||s.mines.some(m=>m.coord===c)||s.path.includes(c)){damage(r,team,1);log(r,team+' ILLEGAL MINE DEPLOY '+c+'; self-damage 1')}else{s.mines.push({coord:c});log(r,team+' deployed a mine')}return}
 else if(action==='detonate'){if(role!=='captain')throw Error('Captain only');const idx=s.mines.findIndex(m=>m.coord===data.coord);if(idx<0)throw Error('Mine not deployed');const p=parse(s.mines[idx].coord);s.mines.splice(idx,1);damage(r,team,blast(s.pos,p));damage(r,enemy(team),blast(e.pos,p));log(r,team+' MINE DETONATED '+coord(p.x,p.y));return}
 else throw Error('Unknown action');
 if(s.pending&&s.firstDone&&s.engDone){s.pending=false;log(r,team+' crew ready')}
}
io.on('connection',socket=>{socket.on('join',({code,team,role},cb)=>{code=String(code||'').trim().toUpperCase().replace(/[^A-Z0-9-]/g,'').slice(0,20);if(!code||!['blue','yellow'].includes(team)||!['captain','first','engineer'].includes(role))return cb({error:'Invalid room/team/station'});const r=room(code),seat=team+':'+role;if(r.seats[seat]&&io.sockets.sockets.has(r.seats[seat]))return cb({error:'Station already occupied'});r.seats[seat]=socket.id;socket.data={code,team,role};cb({ok:true});emit(code)});socket.on('action',({action,data},cb)=>{const {code,team,role}=socket.data||{};if(!code||room(code).seats[team+':'+role]!==socket.id)return cb({error:'Join a station first'});try{handle(room(code),team,role,action,data||{});cb({ok:true})}catch(e){cb({error:e.message})}emit(code)});socket.on('disconnect',()=>{const {code,team,role}=socket.data||{};if(code){const r=room(code);if(r.seats[team+':'+role]===socket.id)delete r.seats[team+':'+role];emit(code)}})});
server.listen(3000,'0.0.0.0',()=>console.log('Game ready at http://localhost:3000'));
