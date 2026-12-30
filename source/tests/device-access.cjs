const fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript'),assert=require('node:assert/strict');
const js=ts.transpileModule(fs.readFileSync('lib/device-access.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const scope='gestion-personal-self',pending='gestion-personal-self-pending:123',draft='gestion-personal-self-draft:123';
const values=new Map([[pending,'[{"id":"pending"}]'],[draft,'draft'],[scope+':device-access:v1','old'],[scope+'-session','old']]);
const storage={getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
const navigator={onLine:false};
const start=1000000,day=86400000;
let now=start;
function restart(){
 const mod={exports:{}};
 vm.runInNewContext(js,{module:mod,exports:mod.exports,localStorage:storage,navigator,crypto:globalThis.crypto,TextEncoder,TextDecoder,Uint8Array,atob,btoa,TypeError,
  Date:class extends Date{static now(){return now;}}});
 return mod.exports;
}
const session={token:btoa(JSON.stringify({id:'test',exp:start+day}))+'.synthetic',info:{name:'Offline profile'}};
const password='local test password';
(async()=>{
 const loaded=restart();
 assert(!values.has(scope+':device-access:v1')&&!values.has(scope+'-session'));
 const a=loaded.createDeviceAccess(scope),admin=loaded.createDeviceAccess('gestion-personal-admin');
 await assert.rejects(a.verify('123',password),/internet/);
 await a.remember('123',password,session);
 await admin.remember('123',password,session);
 await a.remember('456',password,session);
 const raw=[...values.values()].join('');
 for(const secret of [password,session.token,session.info.name])assert(!raw.includes(secret));
 assert.equal((await a.verify('123',password)).token,session.token);
 await a.refresh(session.token,{...session,info:{name:'Updated'}});
 assert.equal((await restart().createDeviceAccess(scope).verify('123',password)).info.name,'Updated');
 await assert.rejects(a.verify('123','bad'),/incorrecta/);
 await a.verify('123',password); // A valid local attempt resets only an unblocked counter.
 for(const expected of [/incorrecta/ ,/incorrecta/,/2 intentos.*internet/,/1 intento.*internet/,/5 intentos.*internet/]){
   await assert.rejects(restart().createDeviceAccess(scope).verify(' 123 ','bad'),expected);
 }
 const locked=restart().createDeviceAccess(scope);
 await assert.rejects(locked.verify('123',password),/5 intentos/);
 assert.equal((await admin.verify('123',password)).token,session.token);
 assert.equal((await a.verify('456',password)).token,session.token);
 navigator.onLine=true;
 await assert.rejects(locked.authenticate('123',password,async()=>{throw new TypeError('network')}),/5 intentos/);
 await assert.rejects(locked.authenticate('123',password,async()=>{throw {central:true,status:401}}),e=>e.status===401);
 await assert.rejects(locked.verify('123',password),/5 intentos/);
 await locked.authenticate('123',password,async()=>session);
 assert.equal((await locked.verify('123',password)).token,session.token);
 locked.revokeToken(session.token);
 await assert.rejects(locked.verify('123',password),/internet/);
 await locked.remember('123',password,session);
 now=start+day-1;
 assert.equal((await locked.verify('123',password)).token,session.token);
 now++;await assert.rejects(locked.verify('123',password),/venció/);
 assert.equal(values.get(pending),'[{"id":"pending"}]');
 assert.equal(values.get(draft),'draft');
 console.log('PASS encrypted device access, warning 3/4, lock 5, restart, isolation, online recovery, exact 24 h, drafts and pending reports');
})().catch(e=>{console.error(e);process.exitCode=1});
