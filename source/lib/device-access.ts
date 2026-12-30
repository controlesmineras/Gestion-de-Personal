type SealedAccess = {salt:string;iv:string;box:string;failures:number};
type OpenAccess = {id:string;key:CryptoKey;salt:string;session:any;confirmedAt:number};
const active = new Map<string,OpenAccess>();
const sessions = new Map<string,string>();
const life = 24 * 60 * 60 * 1000;
const blocked = 'Se agotaron los 5 intentos. Conéctate a internet e inicia sesión correctamente para volver a entrar sin conexión.';
const expired = 'El acceso sin conexión venció. Inicia sesión de nuevo con internet. Tus registros pendientes se conservan.';
const first = 'Inicia sesión con internet en este dispositivo para habilitar el acceso sin conexión.';
const utf8 = new TextEncoder();

// v1 kept a bearer token and a password verifier together. Re-enrol on the
// next online sign-in. Never delete application data, queues or drafts.
if(typeof localStorage!=='undefined'){
  for(const name of ['gestion-personal-self-session','gestion-personal-v1-access',
    'gestion-personal-self:device-access:v1','gestion-personal-admin:device-access:v1']){
    localStorage.removeItem(name);
  }
}

// Authentication lives in this page only. A reload requires the password again.
export const liveSessions = {
  getItem(name:string){return sessions.get(name)||null;},
  setItem(name:string,token:string){sessions.set(name,token);},
  removeItem(name:string){
    const token=sessions.get(name);
    sessions.delete(name);
    if(token&&![...sessions.values()].includes(token)){
      for(const [scope,ctx] of active)if(ctx.session.token===token)active.delete(scope);
    }
  }
};

function pack(data:ArrayBuffer|Uint8Array){
  let result='';
  const bytes=new Uint8Array(data);
  for(let i=0;i<bytes.length;i+=8192)result+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(result);
}
function unpack(data:string){return Uint8Array.from(atob(data),c=>c.charCodeAt(0));}
function check(session:any,confirmedAt:number){
  let exp=0;
  try{exp=JSON.parse(atob(session.token.split('.')[0])).exp;}catch{}
  const now=Date.now();
  if(!Number.isSafeInteger(exp)||!Number.isSafeInteger(confirmedAt)||now<confirmedAt||
    now>=Math.min(exp,confirmedAt+life))throw Error(expired);
}
async function derive(password:string,salt:string){
  const input=await crypto.subtle.importKey('raw',utf8.encode(password),'PBKDF2',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',iterations:600000,salt:unpack(salt)},
    input,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
function params(id:string,iv:string){return {name:'AES-GCM',iv:unpack(iv),additionalData:utf8.encode(id)};}
async function seal(ctx:OpenAccess):Promise<SealedAccess>{
  const iv=pack(crypto.getRandomValues(new Uint8Array(12)));
  const data=utf8.encode(JSON.stringify({confirmedAt:ctx.confirmedAt,session:ctx.session}));
  const box=pack(await crypto.subtle.encrypt(params(ctx.id,iv),ctx.key,data));
  return {salt:ctx.salt,iv,box,failures:0};
}

// Keep attempts serialized across tabs where Web Locks is available.
const locks=new Map<string,Promise<unknown>>();
async function serial<T>(id:string,task:()=>Promise<T>):Promise<T>{
  if(typeof navigator!=='undefined'&&navigator.locks?.request)return navigator.locks.request(id,task);
  const current=Promise.resolve(locks.get(id)).then(task,task);
  locks.set(id,current);
  try{return await current;}finally{if(locks.get(id)===current)locks.delete(id);}
}

export function createDeviceAccess(namespace:string){
  const prefix=namespace+':device-access:v2:';
  async function identify(username:string){
    const name=String(username).trim().toLowerCase();
    return prefix+pack(await crypto.subtle.digest('SHA-256',utf8.encode(prefix+name)));
  }
  function read(id:string):SealedAccess|null{
    const raw=localStorage.getItem(id);
    if(!raw)return null;
    try{return JSON.parse(raw);}catch{throw Error(first);}
  }
  function fail(id:string,row:SealedAccess){
    const failures=row.failures+1;
    if(failures>=5){
      // Remove only the credential envelope. A successful online login
      // is the sole path that can create another one.
      localStorage.setItem(id,JSON.stringify({failures:5}));
      if(active.get(namespace)?.id===id)active.delete(namespace);
      throw Error(blocked);
    }
    localStorage.setItem(id,JSON.stringify({...row,failures}));
    if(failures>=3)throw Error('Contraseña incorrecta. '+(failures===3?'Te quedan 2 intentos.':'Te queda 1 intento.')+
      ' Si los agotas, tendrás que iniciar sesión con internet.');
    throw Error('Contraseña incorrecta.');
  }
  async function remember(username:string,password:string,session:any){
    const id=await identify(username);
    await serial(id,async()=>{
      const confirmedAt=Date.now();
      check(session,confirmedAt);
      const salt=pack(crypto.getRandomValues(new Uint8Array(16)));
      const ctx={id,key:await derive(password,salt),salt,session,confirmedAt};
      const row=await seal(ctx);
      localStorage.setItem(id,JSON.stringify(row));
      active.set(namespace,ctx);
    });
  }
  async function verify(username:string,password:string){
    const id=await identify(username);
    return serial(id,async()=>{
      const row=read(id);
      if(!row)throw Error(first);
      if(!Number.isInteger(row.failures)||row.failures<0||row.failures>=5)throw Error(blocked);
      const key=await derive(password,row.salt);
      let data:ArrayBuffer;
      try{data=await crypto.subtle.decrypt(params(id,row.iv),key,unpack(row.box));}
      catch{
        if(read(id)?.box!==row.box)throw Error(first);
        return fail(id,row);
      }
      const {session,confirmedAt}=JSON.parse(new TextDecoder().decode(data));
      if(read(id)?.box!==row.box)throw Error(first);
      check(session,confirmedAt);
      if(row.failures)localStorage.setItem(id,JSON.stringify({...row,failures:0}));
      active.set(namespace,{id,key,salt:row.salt,session,confirmedAt});
      return session;
    });
  }
  async function authenticate(username:string,password:string,online:()=>Promise<any>,onlineOnly=false){
    if(navigator.onLine){
      let session;
      try{session=await online();}
      catch(error:any){
        if(error.central&&[401,403].includes(error.status))await remove(username);
        // Never fall back on a rejected account, expired session or service error.
        if(error.central||onlineOnly||!(error instanceof TypeError||error.name==='TimeoutError'))throw error;
        return verify(username,password);
      }
      await remember(username,password,session);
      return session;
    }
    if(onlineOnly)throw Error(first);
    return verify(username,password);
  }
  async function remove(username:string){
    const id=await identify(username);
    await serial(id,async()=>{
      if(read(id)?.failures!==5)localStorage.removeItem(id);
      if(active.get(namespace)?.id===id)active.delete(namespace);
    });
  }
  function revokeToken(token:string){
    const ctx=active.get(namespace);
    if(!ctx||ctx.session.token!==token)return;
    if(read(ctx.id)?.salt===ctx.salt)localStorage.removeItem(ctx.id);
    active.delete(namespace);
  }
  function byToken(token:string){
    const ctx=active.get(namespace);
    return ctx?.session.token===token?ctx?.session:null;
  }
  async function refresh(token:string,session:any){
    const ctx=active.get(namespace);
    if(!ctx||ctx.session.token!==token||token!==session.token)return;
    await serial(ctx.id,async()=>{
      const next={...ctx,session};
      const row=await seal(next);
      const old=read(ctx.id);
      if(ctx!==active.get(namespace)||old?.salt!==ctx.salt)return;
      // Updating the snapshot does not extend the credential deadline,
      // and cannot clear failures from a different tab.
      localStorage.setItem(ctx.id,JSON.stringify({...row,failures:old.failures}));
      active.set(namespace,next);
    });
  }
  return {authenticate,remember,verify,remove,revokeToken,byToken,refresh};
}
