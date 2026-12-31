import {controlsEvent,tracksPermissionsSql,controlsEventSql,PERMISSION_EXEMPT_MESSAGE} from './permission-policy';
import {assignmentError,SERVICE_GROUP_SQL} from './service-groups';
import {DEFAULT_WORK_SETTINGS} from './workload';
import{env}from'cloudflare:workers';
import{validateRecord}from'./personnel';
export const cors={'Access-Control-Allow-Origin':'https://controlesmineras.github.io','Access-Control-Allow-Methods':'GET,POST,OPTIONS','Access-Control-Allow-Headers':'Content-Type,Authorization','Vary':'Origin'};
export const response=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store',...cors}});
export const db=()=>{if(!env.DB)throw Error('Almacenamiento no disponible.');return env.DB};
export const personColumns='id,document,name,company,first_name AS firstName,second_name AS secondName,first_surname AS firstSurname,second_surname AS secondSurname,role,service_group AS serviceGroup,phone,shirt_size AS shirtSize,pants_size AS pantsSize,status,status_detail AS statusDetail,notes,titles,strengths,documents_json AS documents,qualifications_json AS qualifications,contract_end AS contractEnd,contract_indefinite AS contractIndefinite';
export const eventColumns='id,person_id AS personId,kind,start,end,place,notes,authorized_by AS authorizedBy,extra_days AS extraDays,activity_id AS activityId,service_group AS serviceGroup';
export const hash=async(value:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),x=>x.toString(16).padStart(2,'0')).join('');
export function same(a:string,b:string){if(a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0}
export function originAllowed(req:Request){const origin=req.headers.get('Origin');return !origin||origin===cors['Access-Control-Allow-Origin']||origin===new URL(req.url).origin}
export async function passwordHash(password:string,salt:string){const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveBits']);const bits=await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:new TextEncoder().encode(salt),iterations:100000},key,256);return Array.from(new Uint8Array(bits),x=>x.toString(16).padStart(2,'0')).join('')}
export async function adminLevel(req:Request):Promise<'master'|'delegated'|'legacy'|null>{
  if(!originAllowed(req))return null;
  const token=req.headers.get('Authorization')?.replace(/^Bearer /,'')||'';
  if(!token)return null;
  const configured=await db().prepare('SELECT username,version FROM admin_credentials WHERE username=?').bind('admin').first<any>();
  if(!configured){
    const expected=(env as any).GP_ACCESS_HASH;
    if(expected&&same(await hash(token),expected))return 'legacy';
  }else{
    try{
      const parts=token.split('.');
      if(parts.length!==2||!same(await signature(parts[0]),parts[1]))return null;
      const payload=JSON.parse(atob(parts[0]));
      if(payload.kind==='admin'){
        return payload.username==='admin'&&payload.version===configured.version&&payload.exp>Date.now()?'master':null;
      }
    }catch{return null;}
  }
  const person=await employee(req);
  return person?.accessRole==='Administrador'?'delegated':null;
}
export async function admin(req:Request){return Boolean(await adminLevel(req));}
export async function adminSession(version:string){const payload=btoa(JSON.stringify({kind:'admin',username:'admin',version,exp:Date.now()+86400000}));return payload+'.'+await signature(payload)}
export async function setupAllowed(token:string){return !!(env as any).GP_ADMIN_SETUP_HASH&&same(await hash(token),(env as any).GP_ADMIN_SETUP_HASH)}

async function signature(payload:string){if(!(env as any).GP_ACCESS_HASH)throw Error('Acceso no configurado.');const key=await crypto.subtle.importKey('raw',new TextEncoder().encode((env as any).GP_ACCESS_HASH),{name:'HMAC',hash:'SHA-256'},false,['sign']);return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(payload))),x=>x.toString(16).padStart(2,'0')).join('')}
export async function sessionToken(id:string,version:string){const payload=btoa(JSON.stringify({id,version,exp:Date.now()+86400000}));return payload+'.'+await signature(payload)}
export async function employee(req:Request){if(!originAllowed(req))return null;try{const raw=req.headers.get('Authorization')?.replace(/^Bearer /,'')||'',parts=raw.split('.');if(parts.length!==2||!same(await signature(parts[0]),parts[1]))return null;const p=JSON.parse(atob(parts[0]));if(p.exp<=Date.now())return null;return await db().prepare('SELECT p.id,p.document,p.name,p.status,p.status_detail AS statusDetail,p.company,p.role,p.service_group AS serviceGroup,p.phone,p.shirt_size AS shirtSize,p.pants_size AS pantsSize,p.notes,p.titles,p.strengths,p.documents_json AS documents,p.qualifications_json AS qualifications,p.contract_end AS contractEnd,p.contract_indefinite AS contractIndefinite,c.access_role AS accessRole FROM people p JOIN employee_credentials c ON p.id=c.person_id WHERE p.id=? AND c.version=? AND p.status<>?').bind(p.id,p.version,'Inactivo').first<any>();}catch{return null}}
export async function saveEvent(input:any,owner?:string,execute?:(statement:any)=>Promise<any>){const r=validateRecord('event',input);if(owner&&(r.personId!==owner||!['Permiso','Permiso especial','Vacaciones','Incapacidad'].includes(r.kind)))throw Error('Solo puedes reportar tus propios permisos, vacaciones e incapacidades.');const person=await db().prepare('SELECT id,status,role,service_group AS serviceGroup FROM people WHERE id=?').bind(r.personId).first();if(!person||person.status==='Inactivo')throw Error('El funcionario no está disponible.');if(!controlsEvent(person,r))throw Error(PERMISSION_EXEMPT_MESSAGE);if(r.kind==='Servicio'){const error=assignmentError(person,r.serviceGroup);if(error)throw Error(error);}
const existing=await db().prepare('SELECT person_id,activity_id,kind,start,end,place,notes,authorized_by FROM events WHERE id=?').bind(r.id).first<any>();if(existing?.activity_id)throw Error('Esta labor pertenece a una actividad. Modifica la actividad completa.');if(existing&&existing.person_id!==r.personId)throw Error('No puedes trasladar este registro a otro funcionario.');if(owner&&existing){
 if(existing.kind===r.kind&&existing.start===r.start&&existing.end===r.end&&existing.place===r.place&&(existing.notes||'')===r.notes&&(existing.authorized_by||'')===r.authorizedBy)return r;
 throw Error('Solo Administración puede editar una novedad registrada.');
}
const statement=db().prepare(`INSERT INTO events (id,person_id,kind,start,end,place,notes,authorized_by,extra_days,updated_at,service_group) SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE (? NOT IN ('Permiso','Permiso especial') OR EXISTS (SELECT 1 FROM people WHERE id=? AND ${tracksPermissionsSql()})) AND (?<>'Servicio' OR EXISTS (SELECT 1 FROM people WHERE id=? AND role<>'Conductor' AND ((?='' AND (${SERVICE_GROUP_SQL}) NOT IN ('Escoltas','Administrativo')) OR (${SERVICE_GROUP_SQL})=?))) AND NOT EXISTS (SELECT 1 FROM events e JOIN people p ON p.id=e.person_id WHERE e.person_id=? AND e.id<>? AND e.start<? AND e.end>? AND ${controlsEventSql()}) ON CONFLICT(id) DO UPDATE SET person_id=excluded.person_id,kind=excluded.kind,start=excluded.start,end=excluded.end,place=excluded.place,notes=excluded.notes,authorized_by=excluded.authorized_by,extra_days=excluded.extra_days,updated_at=excluded.updated_at,service_group=excluded.service_group WHERE ? IS NULL AND events.person_id=excluded.person_id`).bind(r.id,r.personId,r.kind,r.start,r.end,r.place,r.notes,r.authorizedBy,r.extraDays,new Date().toISOString(),r.serviceGroup||'',r.kind,r.personId,r.kind,r.personId,r.serviceGroup||'',r.serviceGroup||'',r.personId,r.id,r.end,r.start,owner??null);const result=execute?await execute(statement):await statement.run();if(!result.meta.changes)throw Error('El horario se cruza con otro registro o cambió el grupo asignado o el cargo. Sincroniza y revisa el funcionario.');return r;}

export async function getWorkSettings(){return await db().prepare('SELECT id,min_rest_hours AS minRestHours,max_work_hours_24 AS maxWorkHours24 FROM work_settings WHERE id=?').bind('workload-settings').first<any>()||DEFAULT_WORK_SETTINGS}

export async function adminActor(req:Request){if(!await admin(req))return null;const person=await employee(req);return person?.accessRole==='Administrador'?{id:person.id,name:person.name,document:person.document}:{id:'admin',name:'admin',document:''};}

export async function getActivities(personId?:string){
 const list=await db().prepare('SELECT a.id,a.name,a.service_group AS serviceGroup,a.start,a.end,a.coordinator_id AS coordinatorId,p.name AS coordinatorName FROM activities a JOIN people p ON p.id=a.coordinator_id '+(personId?'WHERE EXISTS (SELECT 1 FROM activity_participants ap WHERE ap.activity_id=a.id AND ap.person_id=?) ':'')+'ORDER BY a.start DESC').bind(...(personId?[personId]:[])).all<any>();
 const attendees=await db().prepare('SELECT ap.activity_id AS activityId,ap.person_id AS personId,ap.function,p.name FROM activity_participants ap JOIN people p ON p.id=ap.person_id '+(personId?'WHERE ap.person_id=? ':'')+'ORDER BY p.name').bind(...(personId?[personId]:[])).all<any>();
 return list.results.map(a=>({...a,participants:attendees.results.filter(p=>p.activityId===a.id).map(({activityId,...p})=>p)}));
}
