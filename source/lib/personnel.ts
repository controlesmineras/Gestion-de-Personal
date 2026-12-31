import {controlsEvent,effectiveBaseStatus,tracksPermissions,isPermissionStatus,PERMISSION_EXEMPT_MESSAGE} from './permission-policy';
import {validateServiceGroup,validatePersonGroup} from './service-groups';
import {validatePersonDocuments,type PersonDocuments} from './documents';
import {validateActivity,type Activity} from './activities';
import {workload,DEFAULT_WORK_SETTINGS,validateWorkSettings,type WorkSettings} from './workload';
import {validateQualifications,bogotaDate,validDate,addDays,type Qualification,type TrainingRequirement} from './qualifications';
export {bogotaDate,validDate,addDays} from './qualifications';
export const SPECIAL_PERMISSION_REASONS = [
 'Calamidad doméstica', 'Maternidad', 'Paternidad', 'Adicional',
];
export const SPECIAL_PERMISSION_AUTHORIZERS = [
 'Talento humano', 'Director de seguridad', 'Jefe de seguridad', 'Supervisor',
];
export type Person={id:string;document:string;name:string;company?:string;firstName?:string;secondName?:string;firstSurname?:string;secondSurname?:string;role:string;serviceGroup?:string;phone:string;status:string;shirtSize?:string;pantsSize?:string;statusDetail?:string;notes:string;titles?:string;strengths?:string;accessRole?:string;invitationRole?:string;qualifications?:Qualification[]|string;contractEnd?:string;contractIndefinite?:boolean|number;documents?:PersonDocuments|string};
export type PersonnelEvent={id:string;personId:string;kind:string;start:string;end:string;place:string;notes:string;authorizedBy?:string;extraDays?:number;activityId?:string;serviceGroup?:string};
export type Discipline={id:string;personId:string;kind:string;reason:string;start:string;end:string;notes:string};
export type AuditLog={id:string;occurredAt:string;actorId:string;actorName:string;actorDocument:string;entityType:string;targetId:string;personId:string;action:string;changes:string};
export type Meal={id:string;personId:string;date:string;breakfast:number;lunch:number;dinner:number; breakfastLocation?:string|null;lunchLocation?:string|null;dinnerLocation?:string|null;reportedAt?:string|null;updatedAt?:string|null};
export type Data={jobTitles?:string[];canManageJobTitles?:boolean;people:Person[];events:PersonnelEvent[];discipline?:Discipline[];meals?:Meal[];trainingRequirements?:TrainingRequirement[];workSettings?:WorkSettings;auditLogs?:AuditLog[];activities?:Activity[]};
export const companies=['SK','E-SECURITY'];
export const roles=['Director de seguridad','Jefe de seguridad','Encargado','Supervisor','Escolta','Operador de seguridad','SST','Preparación de alimentos','Conductor'];
export const statuses=['Disponible','De permiso','De vacaciones','Incapacitado','En descanso','No disponible','Inactivo','Permiso extraordinario por calamidad'];
const text=(v:unknown,max=500)=>typeof v==='string'?v.trim().slice(0,max):'';
export const listItems=(v:unknown):string[]=>Array.isArray(v)?v.map(x=>text(x,150)).filter(Boolean):typeof v==='string'?v.split('\n').map(x=>x.trim()).filter(Boolean):[];
export function permissionDays(start:string,end:string){return Math.ceil((Date.parse(end)-Date.parse(start))/86400000)}
export function mealBlocked(person:Person,events:PersonnelEvent[],date:string,meal='breakfast'){
 const start=date+'T05:00:00.000Z',end=addDays(date,1)+'T05:00:00.000Z';
 const overlapping=events.filter(e=>e.personId===person.id&&controlsEvent(person,e)&&['Permiso','Permiso especial','Vacaciones','Incapacidad'].includes(e.kind)&&Date.parse(e.start)<Date.parse(end)&&Date.parse(e.end)>Date.parse(start));
 const firstPermissionBreakfast=meal==='breakfast'&&overlapping.some(e=>e.kind==='Permiso'&&bogotaDate(new Date(e.start))===date);
 const status=effectiveBaseStatus(person)||'';
 if(['Inactivo','De vacaciones','Incapacitado','Permiso extraordinario por calamidad'].includes(status)||status==='De permiso'&&!firstPermissionBreakfast)return true;
 return overlapping.some(e=>!(meal==='breakfast'&&e.kind==='Permiso'&&bogotaDate(new Date(e.start))===date));
}
export function recordId(input:any):string{
 if(!input||typeof input!=='object')throw Error('Registro inválido.');const id=text(input.id,80);if(!/^[a-zA-Z0-9-]{8,80}$/.test(id))throw Error('Identificador inválido.');
 return id;
}
export function validateRecord(type:unknown,input:any,jobTitles:readonly string[]=roles,previousRole?:string):any{
 const id=recordId(input);
 if(type==='activity')return validateActivity(input);
 if(type==='settings')return validateWorkSettings(input);
 if(type==='course'){const name=text(input.name,150),validityMonths=Number(input.validityMonths);if(!name||!Number.isInteger(validityMonths)||validityMonths<0||validityMonths>120||id.startsWith('license-'))throw Error('Completa capacitación y vigencia válida (0 a 120 meses).');return{id,name,validityMonths}}
 if(type==='person'){const document=text(input.document,40),firstName=text(input.firstName,60),secondName=text(input.secondName,60),firstSurname=text(input.firstSurname,60),secondSurname=text(input.secondSurname,60),company=text(input.company,30),role=text(input.role,80),status=text(input.status,40)==='Descanso'?'En descanso':text(input.status,40);const statusDetail=input.statusDetail===undefined?undefined:text(input.statusDetail,500);if(status==='Incapacitado'&&statusDetail!==undefined&&!statusDetail)throw Error('Completa DETALLE de la incapacidad.');if(!document||!firstName||!firstSurname)throw Error('Completa documento, primer nombre y primer apellido.');if(!companies.includes(company))throw Error('Selecciona SK o E-SECURITY.');if(!role||(!jobTitles.includes(role)&&role!==previousRole)||!statuses.includes(status))throw Error('Selecciona cargo y disponibilidad válidos.');if(!tracksPermissions({role})&&isPermissionStatus(status))throw Error(PERMISSION_EXEMPT_MESSAGE);const titles=listItems(input.titles),strengths=listItems(input.strengths);if(titles.length>50||strengths.length>50)throw Error('Máximo 50 títulos o fortalezas.');const qualifications=input.qualifications===undefined?undefined:validateQualifications(input.qualifications),contractEnd=input.contractEnd===undefined?undefined:text(input.contractEnd,10),contractIndefinite=input.contractIndefinite===undefined?undefined:!!input.contractIndefinite;if(contractEnd&&!validDate(contractEnd))throw Error('Revisa la fecha de vencimiento del contrato.');return{serviceGroup:validatePersonGroup(input.serviceGroup,role),shirtSize:input.shirtSize===undefined?undefined:text(input.shirtSize,20),pantsSize:input.pantsSize===undefined?undefined:text(input.pantsSize,20),statusDetail,documents:input.documents===undefined?undefined:validatePersonDocuments(input.documents),qualifications,contractEnd,contractIndefinite,id,document,name:[firstName,secondName,firstSurname,secondSurname].filter(Boolean).join(' '),firstName,secondName,firstSurname,secondSurname,company,role,status,phone:text(input.phone,40),notes:text(input.notes),titles:titles.join('\n'),strengths:strengths.join('\n')}}
 if(type==='event'){const start=new Date(input.start),end=new Date(input.end),personId=text(input.personId,80),kind=text(input.kind,30);if(!personId||!['Servicio','Permiso','Permiso especial','Vacaciones','Incapacidad'].includes(kind)||!Number.isFinite(start.getTime())||!Number.isFinite(end.getTime())||end<=start)throw Error('La finalización debe ser posterior al inicio.');const place=text(input.place,150);if(!place)throw Error('Ingresa el lugar o motivo.');const extraDays=kind==='Permiso'?Math.max(0,permissionDays(start.toISOString(),end.toISOString())-10):0,authorizedBy=text(input.authorizedBy,150);if(kind==='Permiso especial'){if(!SPECIAL_PERMISSION_REASONS.includes(place))throw Error('Selecciona un motivo válido para el permiso especial.');if(!SPECIAL_PERMISSION_AUTHORIZERS.includes(authorizedBy))throw Error('Selecciona quién autoriza el permiso especial.');}if(extraDays&&!authorizedBy)throw Error('Indica quién autorizó los días adicionales del permiso.');return{id,personId,kind,serviceGroup:kind==='Servicio'?validateServiceGroup(input.serviceGroup,true):'',start:start.toISOString(),end:end.toISOString(),place,notes:text(input.notes),authorizedBy,extraDays}}
 if(type==='discipline'){const personId=text(input.personId,80),kind=text(input.kind,40),reason=text(input.reason,1000),start=text(input.start,10),end=text(input.end,10);if(!personId||!['Sanción','Llamado de atención'].includes(kind)||!reason||!validDate(start)||!validDate(end)||end<start)throw Error('Completa funcionario, motivo y fechas válidas.');return{id,personId,kind,reason,start,end,notes:text(input.notes)}}
 throw Error('Tipo de registro inválido.');
}
export function personStatus(person:Person,events:PersonnelEvent[],now=Date.now(),settings:WorkSettings=DEFAULT_WORK_SETTINGS){return workload(person,events,settings,now).status}
export function hours(event:PersonnelEvent){return Math.max(0,(Date.parse(event.end)-Date.parse(event.start))/3600000)}
export function monthHours(personId:string,events:PersonnelEvent[],month:string){const start=Date.parse(month+'-01T00:00:00-05:00'),[y,m]=month.split('-').map(Number),end=Date.parse(`${m===12?y+1:y}-${String(m===12?1:m+1).padStart(2,'0')}-01T00:00:00-05:00`);return events.filter(e=>e.personId===personId&&e.kind==='Servicio').reduce((sum,e)=>sum+Math.max(0,(Math.min(Date.parse(e.end),end,Date.now())-Math.max(Date.parse(e.start),start))/3600000),0)}
export const dateTime=(iso:string)=>new Date(iso).toLocaleString('es-CO',{timeZone:'America/Bogota',day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});
export const currentMonth=()=>bogotaDate().slice(0,7);
