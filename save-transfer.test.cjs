const assert=require('node:assert/strict');
const test=require('node:test');
const api=require('./save-transfer.js');
const {KEYS,ROLLBACK}=api;
const econ={seen:['q1'],missed:['q1'],best:{0:8},finalBest:null,active:null};
const english={xp:10,cards:{q1:{times:1,correctRun:1}},errors:{},best:{},attempts:1,exams:[]};
class Store{
 constructor(o={}){this.m=new Map(Object.entries(o));this.fail=null;}
 getItem(k){return this.m.get(k)??null}
 setItem(k,v){if(this.fail===k){this.fail=null;throw Error('quota')}this.m.set(k,String(v))}
 removeItem(k){this.m.delete(k)}
}
const save=(e=econ,l=english)=>({[KEYS.economics]:JSON.stringify(e),[KEYS.english]:JSON.stringify(l)});
test('round-trip both existing games and no other localStorage',()=>{
 const a=new Store({...save(),secret:'private'}),b=new Store({secret:'unrelated'});
 const snap=api.parse(api.serialize(a));api.apply(b,snap);
 assert.equal(b.getItem(KEYS.economics),a.getItem(KEYS.economics));
 assert.equal(b.getItem(KEYS.english),a.getItem(KEYS.english));
 assert.equal(b.getItem('secret'),'unrelated');
 assert(!api.serialize(a).includes('private'));
 api.undo(b);assert.equal(b.getItem(KEYS.economics),null);assert.equal(b.getItem(KEYS.english),null);
});
test('partial imports preserve untouched game; rollback restores previous state',()=>{
 const a=new Store({[KEYS.economics]:JSON.stringify(econ)}),b=new Store(save({...econ,seen:[]},english));
 const before=b.getItem(KEYS.economics);api.apply(b,api.parse(api.serialize(a)));
 assert.equal(b.getItem(KEYS.english),JSON.stringify(english));
 api.undo(b);assert.equal(b.getItem(KEYS.economics),before);
});
test('invalid format, malformed game, unsafe keys and enormous input rejected',()=>{
 for(const invalid of ['not JSON','{}','{"format":"recall-arcade-save","version":1,"games":{"economics":{}}}','{"__proto__":{}}','x'.repeat(2500000)])
   assert.throws(()=>api.parse(invalid));
});
test('failed storage write rolls back both game keys and previous backup',()=>{
 const a=new Store(save({...econ,seen:[]},english)),b=new Store(save(econ,{...english,xp:99}));
 const before=[...b.m.entries()]; b.fail=KEYS.english;assert.throws(()=>api.apply(b,api.parse(api.serialize(a))));
 assert.deepEqual([...b.m.entries()],before);
});
test('active economics round and English exam history transfer intact',()=>{
 const game={...econ,active:{mode:'level',level:0,at:0,ids:['q1'],answers:[1],orders:[[0,1,2,3]]}};
 const exam={...english,exams:[{correct:15,percent:75,at:Date.now()}]};
 const a=new Store(save(game,exam)),b=new Store(); api.apply(b,api.parse(api.serialize(a)));
 assert.deepEqual(JSON.parse(b.getItem(KEYS.economics)),game);assert.deepEqual(JSON.parse(b.getItem(KEYS.english)),exam);
});
test('old english save imports; new workbook drafts preserved in both directions',()=>{
 const a=new Store(save(econ,{...english,workbook:{'1-0':{text:'My draft',checks:[0,2]}}})),b=new Store(save());
 api.apply(b,api.parse(api.serialize(a)));assert.deepEqual(JSON.parse(b.getItem(KEYS.english)).workbook,{'1-0':{text:'My draft',checks:[0,2]}});
 assert(api.summary(api.capture(b)).includes('合订本草稿 1 项'));
 api.undo(b);assert.equal(JSON.parse(b.getItem(KEYS.english)).workbook,undefined);
});

test('new outline practice draft, previous answers, and mode resume travel intact',()=>{
 const game={...econ,seen:['q1','fill:1.1'],missed:['write:1.2'],active:{
 mode:'outline',level:null,at:0,ids:['write:1.2'],orders:[[0,1,2,3]],answers:[],
 format:'write',studyChapter:1,studyStars:0,draft:['我的默写草稿'],revealed:false}};
 const a=new Store(save(game,english)),b=new Store(save());api.apply(b,api.parse(api.serialize(a)));
 assert.deepEqual(JSON.parse(b.getItem(KEYS.economics)),game);
 assert.equal(b.getItem(KEYS.english),JSON.stringify(english));
 a.setItem(KEYS.economics,JSON.stringify({...game,active:{...game.active,draft:[12]}}));
 assert.throws(()=>api.serialize(a));
});
