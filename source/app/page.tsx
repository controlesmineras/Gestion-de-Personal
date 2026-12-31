'use client';
import './login.css';
import AdminMealReports from './admin-meal-reports';
import MealDateSelector from './meal-date-selector';
import {tracksPermissions,isPermissionStatus,controlsEvent,PERMISSION_EXEMPT_MESSAGE} from '@/lib/permission-policy';
import {SERVICE_GROUPS,serviceGroup,groupName,assignmentError,personnelForGroup,type ServiceGroup} from '@/lib/service-groups';
import {absenceKind,profileAbsenceDraft,prepareProfileAbsence} from '@/lib/profile-absence';
import {basicDataChanged} from '@/lib/basic-data';
import {createDeviceAccess,liveSessions} from '@/lib/device-access';
import {SESSION_EXPIRED_MESSAGE,requireSession,sessionExpired,sessionFetch,watchSession,takeSessionNotice} from '@/lib/session-lifecycle';
import {startAppUpdates,checkAppUpdate,preventUpdateWhile} from '@/lib/app-update';
const localAdminAccess=createDeviceAccess('gestion-personal-admin');
import{useEffect,useState,useRef}from'react';import{ArrowLeft,EllipsisVertical,Plus,Search,RefreshCw,Pencil}from'lucide-react';
import{Dialog,DialogContent,DialogTitle,DialogDescription}from'@/components/ui/dialog';import{Select,SelectTrigger,SelectValue,SelectContent,SelectItem}from'@/components/ui/select';import{Combobox,ComboboxInput,ComboboxContent,ComboboxList,ComboboxItem,ComboboxEmpty}from'@/components/ui/combobox';import{Toaster}from'@/components/ui/sonner';import{toast}from'sonner';import Employee from'./employee';
import SpecialPermissionFields from './special-permission-fields';
import {initialLoginMode,hasEmployeeProfile,readLoginMode,rememberLoginMode,type LoginMode} from '@/lib/login-mode';
import PersonnelOverview from './personnel-overview';
import {
 DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuLabel,
 DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuItem,
} from '@/components/ui/dropdown-menu';
import {documentLinks} from '@/lib/documents';
import {TwoSidedLinks,AttachmentFields} from './document-fields';
import AuditPanel from './audit-panel';
import {ActivitiesPanel,ActivityDialog} from './activity-panel';
import {type Activity,activityAvailability} from '@/lib/activities';
import {QualificationsForm,ProfileCard,TrainingPanel} from './personnel-cards';
import {workload,formatHours,DEFAULT_WORK_SETTINGS} from '@/lib/workload';
import WorkloadSummary from './workload-summary';
import {AbsenceDates,PersonReturn} from './absence-return';
import {personQualifications,qualificationItems,requirements,type TrainingRequirement} from '@/lib/qualifications';
import {JobTitleDialog} from './job-title-dialog';
import{type Person,type PersonnelEvent,type Data,roles,companies,statuses,validateRecord,personStatus,monthHours,hours,dateTime,currentMonth,listItems,bogotaDate,addDays,validDate}from'@/lib/personnel';
import {mergePersonnelData} from '@/lib/personnel-cache';
type Draft={type:'person'|'event'|'discipline'|'course'|'settings'|'activity';record:any;operationId?:string};const EMPTY:Data={people:[],events:[],discipline:[],meals:[],trainingRequirements:[]},KEY='gestion-personal-v1',API='https://gestion-de-personal.nelsoncaste86.chatgpt.site/api/data';
const gpFetch=(options:RequestInit={})=>sessionFetch(API,{...options,signal:options.signal||AbortSignal.timeout(15000),headers:{...options.headers,Authorization:'Bearer '+(liveSessions.getItem(KEY+'-access')||'')}});
const clean=(v:string)=>v.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
function pickData(data:Data,ops:Draft[]):Data{return mergePersonnelData(data,ops);}

function groupLabel(group: ServiceGroup) {
 if (group === 'Escoltas') return 'Escoltas E-SECURITY';
 if (group === 'Alimentos') return 'Cocina';
 return group;
}
function Choice({value,options,onChange,label,labels}:{value:string;options:string[];onChange:(v:string)=>void;label:string;labels?:Record<string,string>}){return <Select value={value} onValueChange={onChange}><SelectTrigger aria-label={label}><SelectValue placeholder="Seleccionar…"/></SelectTrigger><SelectContent>{options.map(v=><SelectItem key={v} value={v}>{labels?.[v]||v}</SelectItem>)}</SelectContent></Select>}
const localDate=(iso?:string)=>iso?new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Bogota',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(iso)).replace(' ','T'):'';
function ItemList({label,value,onChange}:{label:string;value:string[];onChange:(v:string[])=>void}){const items=value.length?value:[''];return <fieldset className="wide item-list"><legend>{label}</legend>{items.map((v,i)=><div key={i}><input aria-label={label+' '+(i+1)} value={v} maxLength={150} placeholder={label==='Títulos'?'Ej. Bachiller':'Ej. Trabajo en equipo'} onChange={e=>onChange(items.map((x,n)=>n===i?e.target.value:x))}/><button type="button" className="icon-button" aria-label={'Quitar '+label.toLowerCase()+' '+(i+1)} onClick={()=>onChange(items.filter((_,n)=>n!==i))}>×</button></div>)}<button type="button" className="secondary" onClick={()=>onChange([...items,''])} disabled={items.length>=50}><Plus size={16}/>{label==='Títulos'?'AGREGAR OTRO TÍTULO':'AGREGAR OTRA FORTALEZA'}</button></fieldset>}
const SELF_SESSION='gestion-personal-self-session';
const SWITCH_PAIR='gestion-personal-switch-pair';

function sessionPair(personal:string,admin:string){
 if(sessionExpired(personal)||sessionExpired(admin)||!personal.includes('.')||!admin.includes('.'))return '';
 // Only the public claims identify these two issued sessions. Their bearer signatures stay in the session store.
 return JSON.stringify([personal.split('.')[0],admin.split('.')[0]]);
}
function pairedPersonalSession(){
 const personal=liveSessions.getItem(SELF_SESSION)||'';
 const pair=sessionPair(personal,liveSessions.getItem(KEY+'-access')||'');
 return pair&&sessionStorage.getItem(SWITCH_PAIR)===pair?personal:'';
}
export default function Home(){
 const [screen, setScreen] = useState<'overview' | 'management' | 'meals'>('overview');
 const [selectedMealDate, setSelectedMealDate] = useState<string | null>(null);
 const managing = screen === 'management';
 const[group,setGroup]=useState<ServiceGroup>('Personal');
 const[uploads,setUploads]=useState(0);
 const[approvalToken,setApprovalToken]=useState(''),[approverUser,setApproverUser]=useState(''),[approverPassword,setApproverPassword]=useState(''),[approving,setApproving]=useState(false);

 const[activityDraft,setActivityDraft]=useState<Activity|null>(null);
 const[laboralSession,setLaboralSession]=useState('');
 const switchFromPersonal=useRef('');
 const[access,setAccess]=useState(false),[loginMode,setLoginMode]=useState<LoginMode>('seguridad'),[loginReady,setLoginReady]=useState(false),[accessInput,setAccessInput]=useState(''),[data,setData]=useState<Data>(EMPTY),[tab,setTab]=useState('personal'),[query,setQuery]=useState(''),[status,setStatus]=useState('Todos'),[month,setMonth]=useState(currentMonth()),[personFilter,setPersonFilter]=useState('Todos'),[loading,setLoading]=useState(true),[syncing,setSyncing]=useState(false),[pending,setPending]=useState(0),[error,setError]=useState(''),[lastSync,setLastSync]=useState(''),[dialog,setDialog]=useState<string|null>(null),[detail,setDetail]=useState<Person|null>(null),[draft,setDraft]=useState<any>({}),[saving,setSaving]=useState(false),[issued,setIssued]=useState<any>(null),[,tick]=useState(0);
 const [catalogMasterSession,setCatalogMasterSession]=useState('');
 const [catalogDialogSession,setCatalogDialogSession]=useState('');
 const lastCatalogChange=useRef<{session:string;titles:string[]}|null>(null);
 const canManageJobTitles=access && !!catalogMasterSession && catalogMasterSession===liveSessions.getItem(KEY+'-access');
 const catalogDialogOpen=canManageJobTitles && catalogDialogSession===catalogMasterSession;
 const activeJobTitles=data.jobTitles??roles;
 const existingPerson=data.people.find(p=>p.id===draft.id);
 const retiredJobTitle=existingPerson?.role && !activeJobTitles.includes(existingPerson.role) ? existingPerson.role : '';
 const personJobTitles=retiredJobTitle?[retiredJobTitle,...activeJobTitles]:activeJobTitles;
 useEffect(()=>{if(dialog!=='person'){setApprovalToken('');setApproverPassword('')}},[dialog]);
 const adminMode=loginMode==='admin';
 useEffect(()=>{if(!access||!adminMode)setScreen('overview')},[access,adminMode]);
 function showGroup(next: ServiceGroup) {
  setGroup(next);setTab('personal');setQuery('');setStatus('Todos');setPersonFilter('Todos');
 }
 function openManagement(){
  showGroup('Personal');
  setScreen('management');
 }
 function returnToOverview() {
  const trigger = screen === 'meals' ? 'open-meal-reports' : 'open-personnel-management';
  setScreen('overview');
  requestAnimationFrame(()=>document.getElementById(trigger)?.focus());
 }
 function goBackFromManagement() {
  if (tab === 'personal') {
   returnToOverview();
   return;
  }
  setTab('personal');
  requestAnimationFrame(()=>document.getElementById('management-personnel-tab')?.focus());
 }
 async function authorizeBasic(){setApproving(true);try{if(!navigator.onLine)throw Error('La autorización requiere conexión.');const r=await fetch(API.replace('/data','/admin-auth'),{method:'POST',signal:AbortSignal.timeout(15000),headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'login',username:approverUser,password:approverPassword})}),j:any=await r.json();if(!r.ok)throw Error(j.error||'No se pudo autorizar.');const identity=(token:string)=>{try{const p=JSON.parse(atob(token.split('.')[0]));return p.kind==='admin'?'admin':p.id}catch{return null}};if(!identity(j.token)||identity(j.token)===identity(liveSessions.getItem(KEY+'-access')||''))throw Error('Debe autorizar un administrador distinto al que está realizando el cambio.');setApprovalToken(j.token);toast.success('Otro administrador autorizó esta edición de datos básicos.');}catch(e){toast.error((e as Error).message)}finally{setApproverPassword('');setApproving(false)}}
 function chooseLoginMode(mode:LoginMode){if(mode===loginMode)return;rememberLoginMode(localStorage,mode);setLoginMode(mode);setAccessInput('');setConfirmPassword('');setError('');setActivationToken('');setSetupToken('');setLaboralSession('');}
 const recordSaving=useRef(false);
 useEffect(()=>{if(!dialog)recordSaving.current=false},[dialog]);
 const queue=useRef<Draft[]>([]),busy=useRef(false);
 const[accessPerson,setAccessPerson]=useState<Person|null>(null),[adminUsername,setAdminUsername]=useState('admin'),[activationToken,setActivationToken]=useState(''),[setupToken,setSetupToken]=useState(''),[confirmPassword,setConfirmPassword]=useState(''),[authBusy,setAuthBusy]=useState(false);
 async function centralAdminLogin(username:string,password:string){const r=await fetch(API.replace('/data','/admin-auth'),{method:'POST',signal:AbortSignal.timeout(15000),headers:{'Content-Type':'application/json'},body:JSON.stringify({action:setupToken?'setup':'login',username,password,setupToken})}),j:any=await r.json();if(!r.ok)throw Object.assign(Error(j.error||'No se pudo validar el acceso.'),{central:true,status:r.status});return j;}
 function openFromPersonal(personal:string,personalIsAdmin:boolean){
  if(personal!==liveSessions.getItem(SELF_SESSION)||sessionExpired(personal))return;
  setScreen('overview');
  const alreadyPaired=pairedPersonalSession()===personal;
  if(alreadyPaired||personalIsAdmin){
   if(!alreadyPaired)liveSessions.setItem(KEY+'-access',personal);
   setAccess(true);chooseLoginMode('admin');void sync();return;
  }
  switchFromPersonal.current=personal;
  sessionStorage.removeItem(SWITCH_PAIR);
  liveSessions.removeItem(KEY+'-access');
  setAccess(false);setAdminUsername('admin');chooseLoginMode('admin');
 }
 async function enterAdmin(e:React.FormEvent){
  e.preventDefault();setError('');
  if(setupToken&&accessInput!==confirmPassword){setError('Las contraseñas no coinciden.');return;}
  setAuthBusy(true);
  try{
   const username=setupToken?'admin':adminUsername,password=accessInput;
   const j=await localAdminAccess.authenticate(username,password,async()=>{
    const result=await centralAdminLogin(username,password);
    return {token:result.token,username};
   },!!setupToken);
   requireSession(j.token);
   const personal=switchFromPersonal.current;
   if(personal){
    if(personal!==liveSessions.getItem(SELF_SESSION)||sessionExpired(personal))throw Error('La sesión personal cambió. Vuelve a Seguridad para continuar.');
    const pair=sessionPair(personal,j.token);
    if(pair)sessionStorage.setItem(SWITCH_PAIR,pair);
    switchFromPersonal.current='';
   }
   liveSessions.setItem(KEY+'-access',j.token);takeSessionNotice(KEY+'-access');
   setAccessInput('');setConfirmPassword('');setSetupToken('');setAccess(true);setLoading(false);
   void sync();
  }catch(e){setAccessInput('');setConfirmPassword('');setError((e as Error).message)}finally{setAuthBusy(false)}
 }
 useEffect(()=>startAppUpdates(),[]);
 useEffect(()=>preventUpdateWhile(()=>busy.current||saving||authBusy||!!dialog||!!activityDraft||uploads>0||!!accessInput||catalogDialogOpen),[saving,authBusy,dialog,activityDraft,uploads,accessInput,catalogDialogOpen]);
 useEffect(()=>{
  const token=liveSessions.getItem(KEY+'-access');
  if(!token)return;
  return watchSession(token,()=>{
   setAccess(false);setLaboralSession('');setAccessInput('');setConfirmPassword('');
   setError(takeSessionNotice(KEY+'-access')||SESSION_EXPIRED_MESSAGE);
  });
 },[access,laboralSession]);
 useEffect(()=>{if(access&&!authBusy)void checkAppUpdate(true);},[access,authBusy]);

 function storeQueue(ops:Draft[]){localStorage.setItem(KEY+'-pending',JSON.stringify(ops));queue.current=ops;setPending(ops.length)}
 async function sync(){const activeToken=liveSessions.getItem(KEY+'-access');if(activeToken&&sessionExpired(activeToken)){try{requireSession(activeToken)}catch{setAccess(false);setError(SESSION_EXPIRED_MESSAGE);}return;}if(!navigator.onLine){setLoading(false);return;}if(!liveSessions.getItem(KEY+'-access')){setLoading(false);return;}if(busy.current)return;busy.current=true;setSyncing(true);setError('');let completed=false;try{while(queue.current.length){const op=queue.current[0];const r=await gpFetch({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(op)}),j:any=await r.json();if(r.status===401)setAccess(false);if(!r.ok)throw Error(j.error||'No se pudo sincronizar el registro.');const cached=JSON.parse(localStorage.getItem(KEY+'-cache')||'null')||EMPTY;localStorage.setItem(KEY+'-cache',JSON.stringify(pickData(cached,[op])));storeQueue(queue.current.filter(x=>x!==op));}
    const session=liveSessions.getItem(KEY+'-access');
    const changeBeforeDownload=lastCatalogChange.current;
    const r=await gpFetch({cache:'no-store'}),j=await r.json() as Data & {error?:string};
    if(session!==liveSessions.getItem(KEY+'-access'))return;
    if(r.status===401)setAccess(false);
    if(r.status===401||r.status===403)setCatalogMasterSession('');
    if(!r.ok)throw Error(j.error||'No se pudieron descargar los datos de personal.');
    const {canManageJobTitles,...snapshot}=j;
    setCatalogMasterSession(canManageJobTitles===true && session ? session : '');
    if(lastCatalogChange.current!==changeBeforeDownload && lastCatalogChange.current?.session===session){
      snapshot.jobTitles=lastCatalogChange.current.titles;
    }
    localStorage.setItem(KEY+'-cache',JSON.stringify(snapshot));setData(pickData(snapshot,queue.current));setLastSync(new Date().toLocaleTimeString('es-CO',{timeZone:'America/Bogota',hour:'2-digit',minute:'2-digit'}));completed=true;}catch(e){setError((e as Error).name==='TimeoutError'?'La conexión está tardando. Se conservan los registros pendientes.':(e as Error).message||'No hay conexión. Se conservan los registros pendientes.');}finally{setLoading(false);setSyncing(false);busy.current=false;if(completed&&queue.current.length&&navigator.onLine)void sync()}}
 useEffect(()=>{const params=new URLSearchParams(location.hash.slice(1)),setup=params.get('setup'),activation=params.get('activate');if(activation){setActivationToken(activation);history.replaceState(null,'',location.pathname+location.search);}if(setup){setSetupToken(setup);liveSessions.removeItem(KEY+'-access');history.replaceState(null,'',location.pathname+location.search);}const k=params.get('access');if(k){liveSessions.setItem(KEY+'-access',k);history.replaceState(null,'',location.pathname+location.search);}const activeToken=liveSessions.getItem(KEY+'-access')||'';const a=!!activeToken&&!sessionExpired(activeToken);setAccess(a);const notice=takeSessionNotice(KEY+'-access');if(notice)setError(notice);const mode=initialLoginMode({saved:readLoginMode(localStorage),activation:!!activation,setup:!!setup,accessLink:!!k,adminSession:a,securitySession:!!liveSessions.getItem('gestion-personal-self-session')});setLoginMode(mode);if(mode)rememberLoginMode(localStorage,mode);setLoginReady(true);try{queue.current=JSON.parse(localStorage.getItem(KEY+'-pending')||'[]');setPending(queue.current.length);setData(pickData(JSON.parse(localStorage.getItem(KEY+'-cache')||'null')||EMPTY,queue.current));}catch{setError('No se pudo leer la copia local.');}void sync();const online=()=>void sync();window.addEventListener('online',online);const timer=setInterval(()=>{tick(n=>n+1);if(navigator.onLine)void sync()},60000);if('serviceWorker'in navigator)navigator.serviceWorker.register(new URL('./sw.js',location.href).href,{updateViaCache:'none'}).catch(()=>{});return()=>{window.removeEventListener('online',online);clearInterval(timer)}},[]);
 const change=(key:string,value:any)=>setDraft((d:any)=>({...d,[key]:value}));
 async function changeJobTitle(action:'add'|'remove',name:string){
  const session=liveSessions.getItem(KEY+'-access');
  if(!session||session!==catalogMasterSession)throw Error('Inicia sesión como administrador maestro.');
  if(!navigator.onLine)throw Error('Conéctate a internet para actualizar los cargos.');
  const result=await gpFetch({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'jobTitle',action,name})});
  const reply=await result.json() as {error?:string;jobTitles?:string[]};
  if(session!==liveSessions.getItem(KEY+'-access'))throw Error('La sesión cambió. Vuelve a entrar.');
  if(!result.ok){
    if(result.status===401)setAccess(false);
    if(result.status===401||result.status===403)setCatalogMasterSession('');
    throw Error(reply.error||'No se pudo actualizar el cargo.');
  }
  const jobTitles=reply.jobTitles;
  if(!Array.isArray(jobTitles))throw Error('La central no confirmó el catálogo de cargos.');
  lastCatalogChange.current={session,titles:jobTitles};
  setData(current=>({...current,jobTitles}));
  try{
    const cached=localStorage.getItem(KEY+'-cache');
    if(cached)localStorage.setItem(KEY+'-cache',JSON.stringify({...JSON.parse(cached),jobTitles}));
  }catch{
    setError('El catálogo está actualizado en la central. Sincroniza para renovar la copia de este dispositivo.');
  }
 }
 function openPerson(p?:Person){setApprovalToken('');setApproverUser('');setApproverPassword('');setDraft(p?{...p,serviceGroup:serviceGroup(p),...profileAbsenceDraft(p,data.events),statusDetail:p.statusDetail||'',documents:documentLinks(p.documents),qualifications:personQualifications(p),contractEnd:p.contractEnd||'',contractIndefinite:!!p.contractIndefinite,titles:listItems(p.titles),strengths:listItems(p.strengths)}:{id:crypto.randomUUID(),...profileAbsenceDraft(undefined,[]),document:'',documents:documentLinks(undefined),firstName:'',secondName:'',firstSurname:'',secondSurname:'',company:'',serviceGroup:'',role:'',phone:'',status:'Disponible',statusDetail:'',notes:'',titles:[],strengths:[],qualifications:[],contractEnd:'',contractIndefinite:false});setDialog('person')}
 function openEvent(kind:string,e?:any,personId=''){const target=data.people.find(p=>p.id===(e?.personId||personId));if(['Permiso','Permiso especial'].includes(kind)&&target&&!tracksPermissions(target)){toast.error(PERMISSION_EXEMPT_MESSAGE);return;}const absence=['Permiso','Permiso especial','Vacaciones','Incapacidad'].includes(kind);setDraft(e?{...e,serviceGroup:groupName(e.serviceGroup),start:absence?bogotaDate(new Date(e.start)):localDate(e.start),end:absence?bogotaDate(new Date(Date.parse(e.end)-1)):localDate(e.end)}:{id:crypto.randomUUID(),personId,kind,serviceGroup:kind==='Servicio'?group:'',start:absence?bogotaDate():localDate(new Date().toISOString()),end:absence?addDays(bogotaDate(),9):'',place:'',authorizedBy:'',notes:''});setDialog(kind)}
 function openDiscipline(kind:string,r?:any,personId=''){setDraft(r||{id:crypto.randomUUID(),personId,kind,reason:'',start:bogotaDate(),end:bogotaDate(),notes:''});setDialog(kind)}
 const disciplineDialog=['Sanción','Llamado de atención'].includes(dialog||''),absenceDialog=['Permiso','Permiso especial','Vacaciones','Incapacidad'].includes(dialog||'');
 const days=absenceDialog&&validDate(draft.start)&&validDate(draft.end)&&draft.end>=draft.start?(Date.parse(draft.end+'T12:00:00Z')-Date.parse(draft.start+'T12:00:00Z'))/86400000+1:0;
 async function save(e:React.FormEvent){e.preventDefault();if(!dialog||uploads||recordSaving.current)return;recordSaving.current=true;setSaving(true);try{requireSession(liveSessions.getItem(KEY+'-access')||'');const type=dialog==='settings'?'settings':dialog==='course'?'course':dialog==='person'?'person':disciplineDialog?'discipline':'event';if(type==='person'&&!draft.serviceGroup)throw Error('Selecciona el grupo de servicio.');const profile=type==='person'?prepareProfileAbsence(draft,existingPerson,data.events):null;const input=type==='event'?{...draft,place:dialog==='Vacaciones'?(draft.place||'Vacaciones'):draft.place,start:absenceDialog?draft.start+'T00:00:00-05:00':draft.start+':00-05:00',end:absenceDialog?addDays(draft.end,1)+'T00:00:00-05:00':draft.end+':00-05:00'}:profile?.person||draft;if(type==='event'&&input.kind==='Permiso'&&!tracksPermissions(data.people.find(p=>p.id===input.personId)))throw Error(PERMISSION_EXEMPT_MESSAGE);const record=validateRecord(type,input,activeJobTitles,existingPerson?.role);if(type==='person'&&data.people.some(p=>p.id!==record.id&&p.document===record.document))throw Error('Ya existe ese documento.');if(type==='event'&&record.kind==='Servicio'){const p=data.people.find(p=>p.id===record.personId);if(!p)throw Error('Selecciona un funcionario.');const issue=assignmentError(p,record.serviceGroup);if(issue)throw Error(issue);}if(type==='event'&&data.events.some(x=>controlsEvent(data.people.find(p=>p.id===record.personId)||{},x)&&x.id!==record.id&&x.personId===record.personId&&x.start<record.end&&x.end>record.start))throw Error('El horario se cruza con otro registro.');const op:Draft={type,record,operationId:crypto.randomUUID()};const eventOp:Draft|null=profile?.event?{type:'event',record:profile.event,operationId:crypto.randomUUID()}:null;const ops=eventOp?[op,eventOp]:[op];if(type==='person'&&basicDataChanged(existingPerson,record)){if(!navigator.onLine||!approvalToken)throw Error('Solicita autorización de otro administrador con conexión.');if(busy.current||queue.current.length)throw Error('Sincroniza primero los registros pendientes antes de corregir datos básicos.');const response=await gpFetch({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...op,approvalToken})}),result:any=await response.json();if(!response.ok)throw Error(result.error||'No se pudo guardar la corrección.');if(eventOp){storeQueue([...queue.current,eventOp]);setData(d=>pickData(d,ops));}setApprovalToken('');setDialog(null);setDraft({});toast.success(eventOp?'Corrección guardada. Novedad pendiente de sincronizar.':'Corrección autorizada y guardada.');await sync();return;}storeQueue([...queue.current.filter(x=>!ops.some(next=>x.type===next.type&&x.record.id===next.record.id)),...ops]);setData(d=>pickData(d,ops));if(type==='person'&&!existingPerson){setGroup(serviceGroup(record));setTab('personal');setQuery('');setStatus('Todos');}setDialog(null);setDraft({});toast('Guardado en este dispositivo. Pendiente de sincronizar.');if(navigator.onLine)void sync();}catch(e){recordSaving.current=false;toast.error((e as Error).message)}finally{setSaving(false)}}
 function newActivity(){setActivityDraft({id:crypto.randomUUID(),serviceGroup:group,name:'',start:new Date().toISOString(),end:new Date(Date.now()+3600000).toISOString(),coordinatorId:'',participants:[]})}
 async function saveActivity(a:Activity){requireSession(liveSessions.getItem(KEY+'-access')||'');const record=validateRecord('activity',a);for(const p of record.participants){const person=data.people.find(x=>x.id===p.personId);if(!person)throw Error('Sincroniza los asistentes.');const available=activityAvailability(person,data,record.start,record.end,record.id,record.serviceGroup);if(!available.available)throw Error(person.name+': '+available.reason);}const op:Draft={type:'activity',record,operationId:crypto.randomUUID()};storeQueue([...queue.current.filter(x=>!(x.type==='activity'&&x.record.id===record.id)),op]);setData(d=>pickData(d,[op]));toast('Actividad guardada en este dispositivo. Pendiente de sincronizar.');if(navigator.onLine)void sync();return true;}
 function openCourse(r?:TrainingRequirement){setDraft(r||{id:crypto.randomUUID(),name:'',validityMonths:12});setDialog('course')}
 async function deleteAbsence(record:PersonnelEvent){
  if(saving||busy.current)return;
  if(!navigator.onLine){toast.error('Conéctate a internet para eliminar la novedad.');return;}
  if(queue.current.some(op=>op.type==='event'&&op.record.id===record.id)){toast.error('Sincroniza la novedad antes de eliminarla.');return;}
  if(!window.confirm(`¿Eliminar ${record.kind.toLowerCase()} del ${bogotaDate(new Date(record.start))} al ${bogotaDate(new Date(Date.parse(record.end)-1))}?`))return;
  setSaving(true);
  try{
   const response=await gpFetch({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'deleteAbsence',id:record.id,start:record.start,end:record.end,operationId:crypto.randomUUID()})});
   const result:any=await response.json();
   if(!response.ok)throw Error(result.error||'No se pudo eliminar la novedad.');
   setData(current=>({...current,events:current.events.filter(event=>event.id!==record.id)}));
   toast.success('Novedad eliminada.');
   await sync();
  }catch(error){toast.error((error as Error).message);}
  finally{setSaving(false);}
 }
 async function revokeAccess(person:Person,role:string){
  if(!window.confirm('¿Quitar el acceso de '+person.name+'? Se invalidarán sus sesiones y los enlaces pendientes de ese rol.'))return;
  setSaving(true);
  try{
   const response=await gpFetch({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'revokeAccess',personId:person.id,accessRole:role})});
   const result:any=await response.json();
   if(!response.ok)throw Error(result.error);
   setAccessPerson(null);
   toast.success('Acceso retirado.');
   await sync();
  }catch(error){toast.error((error as Error).message);}
  finally{setSaving(false);}
 }
 async function issueAccess(p:Person,role:string){setSaving(true);try{const r=await gpFetch({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'invite',personId:p.id,accessRole:role})}),j:any=await r.json();if(!r.ok)throw Error(j.error);setAccessPerson(null);setIssued({person:p,url:j.url,expiresAt:j.expiresAt,accessRole:j.accessRole});void sync();}catch(e){toast.error((e as Error).message)}finally{setSaving(false)}}
 const assignedPeople=managing?data.people.filter(person=>serviceGroup(person)===group):[];
 const registeredPeople=managing?personnelForGroup(data.people,group):[];
 const groupData={...data,people:assignedPeople,activities:(data.activities||[]).filter(a=>a.serviceGroup?groupName(a.serviceGroup)===group:a.participants.some(p=>assignedPeople.some(x=>x.id===p.personId)))};
 const people=registeredPeople.filter(p=>(!query||clean([p.name,p.document,p.company||'',p.role,p.titles||'',p.strengths||'',personStatus(p,data.events,Date.now(),data.workSettings)].join(' ')).includes(clean(query)))&&(status==='Todos'||status==='Con alerta'&&(workload(p,data.events,data.workSettings).overloaded||workload(p,data.events,data.workSettings).needsRest)||status==='Listos para asignar'&&workload(p,data.events,data.workSettings).canAssign&&!assignmentError(p,group)||personStatus(p,data.events,Date.now(),data.workSettings)===status&&(status!=='Disponible'||!assignmentError(p,group))));
 const noveltyTabs=[['permisos','Permiso'],['permisos-especiales','Permiso especial'],['vacaciones','Vacaciones'],['incapacidades','Incapacidad'],['sanciones','Sanción'],['llamados','Llamado de atención']];
 const noveltyTab=noveltyTabs.some(([key])=>key===tab);
 const tabKind:Record<string,string>={servicios:'Servicio',...Object.fromEntries(noveltyTabs)};
 const records=(['sanciones','llamados'].includes(tab)?data.discipline||[]:data.events).filter((e:any)=>e.kind===tabKind[tab]&&(e.serviceGroup?groupName(e.serviceGroup)===group:assignedPeople.some(p=>p.id===e.personId))&&(personFilter==='Todos'||e.personId===personFilter)&&(!month||e.start.slice(0,7)===month||e.end.slice(0,7)===month)).sort((a,b)=>b.start.localeCompare(a.start));
 const today = bogotaDate();
 const mealDate = selectedMealDate ?? today;
 const mealDateSelector = <MealDateSelector today={today} date={mealDate} onChange={setSelectedMealDate}/>;
 useEffect(() => {
  if (!access || !adminMode) return;
  const refreshDate = () => tick(n => n + 1);
  const midnight = Date.parse(addDays(today, 1) + 'T00:00:00-05:00');
  const timer = window.setTimeout(refreshDate, Math.max(0, midnight - Date.now()));
  document.addEventListener('visibilitychange', refreshDate);
  return () => {
   window.clearTimeout(timer);
   document.removeEventListener('visibilitychange', refreshDate);
  };
 }, [today, access, adminMode]);
 const stateClass=(s:string)=>s==='Disponible'?'available':s==='En servicio'?'service':s==='De permiso'||s==='De vacaciones'||s==='Incapacitado'||s==='Permiso extraordinario por calamidad'?'permission':'rest';
 if(!loginReady)return <div className="access-page"><p role="status">Preparando ingreso…</p></div>;
 if(!adminMode)return <Employee initialSession={laboralSession} invitation={activationToken} onOpenAdmin={openFromPersonal} onAdmin={()=>chooseLoginMode('admin')} onSignOut={()=>{sessionStorage.removeItem(SWITCH_PAIR);switchFromPersonal.current='';liveSessions.removeItem(KEY+'-access');setAccess(false);setLaboralSession('');}}/>;
 if(!access)return <div className="access-page skLoginPage"><div className="access-card skLoginCard"><div className="skLoginHero fullTitle">
  <h1>GESTIÓN DE PERSONAL</h1>
  <img className="skLoginLogo" src="./favicon.svg" decoding="sync" alt="" width={144} height={144}/>
 </div><p className="skLoginIntro">{setupToken?'Crea tu contraseña de administrador.':'Acceso de administración.'}</p><button type="button" className="secondary" disabled={authBusy} onClick={()=>{switchFromPersonal.current='';chooseLoginMode('seguridad')}}>Volver a Seguridad</button><form onSubmit={enterAdmin}><label>Usuario<input required value={setupToken?'admin':adminUsername} readOnly={!!setupToken||!!switchFromPersonal.current} onChange={e=>setAdminUsername(e.target.value)} autoComplete="username" placeholder="admin o número de documento"/></label><label>{setupToken?'Elige tu contraseña':'Contraseña'}<input type="password" required minLength={setupToken?8:undefined} maxLength={128} autoComplete={setupToken?'new-password':'current-password'} value={accessInput} onChange={e=>setAccessInput(e.target.value)}/></label>{setupToken&&<label>Confirmar contraseña<input type="password" required minLength={8} maxLength={128} autoComplete="new-password" value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)}/></label>}<button className="primary" disabled={authBusy}>{authBusy?'Espera…':setupToken?'Crear contraseña y entrar':'Entrar'}</button></form>{error&&<p role="alert">{error}</p>}</div></div>;
 const adminToken=liveSessions.getItem(KEY+'-access')||'';
 const personalReturn=pairedPersonalSession()||(hasEmployeeProfile(adminToken)?adminToken:'');
 return <div className="app"><Toaster richColors position="top-center"/><header className="top admin-header"><div className="brand"><span className="brand-icon"><img src="./favicon.svg?v=20261006-personal" alt="" width={40} height={40}/></span><div><h1>GESTIÓN DE PERSONAL</h1><span>ADMINISTRACIÓN</span></div></div><button type="button" className="admin-home" aria-current={screen==='overview'?'page':undefined}
 onClick={()=>{setScreen('overview');window.scrollTo(0,0)}}>INICIO</button><div className="header-actions">{personalReturn&&<button className="secondary" onClick={()=>{chooseLoginMode('seguridad');setLaboralSession(personalReturn)}}>Ir a Seguridad</button>}<button className="sync-button" onClick={()=>void sync()} disabled={syncing}><RefreshCw size={17} className={syncing?'spin':''}/>{syncing?'Sincronizando…':'Sincronizar'}</button><button className="secondary" onClick={()=>{sessionStorage.removeItem(SWITCH_PAIR);switchFromPersonal.current='';liveSessions.removeItem(KEY+'-access');liveSessions.removeItem(SELF_SESSION);setAccess(false);chooseLoginMode('seguridad')}}>Salir</button></div></header><main className={screen !== 'overview' ? 'management-page' : undefined}>{screen==='overview'&&<div className="heading"><span>{lastSync?'Sincronizado a las '+lastSync:'Sin sincronización confirmada'}</span></div>}{error&&<p className="notice" role="alert">{error}</p>}{pending>0&&<p className="notice">{pending} registros pendientes de sincronizar. Conserva este dispositivo.</p>}{screen==='overview' ? (
  <PersonnelOverview data={data} mealDate={mealDate} dateSelector={mealDateSelector} loading={loading && !data.people.length}
   onRegister={()=>openPerson()} onManage={openManagement} onMeals={()=>setScreen('meals')}/>
 ) : screen==='meals' ? (
  <section className="workspace" aria-labelledby="home-meals-title">
   <header className="workspace-head"><h2 id="home-meals-title">Alimentos</h2></header>
   {mealDateSelector}
   {loading && !data.people.length ? <div className="empty">Cargando reportes…</div> : <AdminMealReports data={data} date={mealDate}/>}
  </section>
 ) : <section className="workspace" aria-labelledby="workspace-title">
  <header className="workspace-head">
   <div className="management-heading">
    <button type="button" className="management-icon" aria-label="Volver al inicio" title="Volver al inicio" onClick={returnToOverview}><ArrowLeft size={18}/></button>
    <h2 id="workspace-title">Gestión · {groupLabel(group)}</h2>
    <DropdownMenu>
     <DropdownMenuTrigger asChild><button type="button" className="management-icon" aria-label="Opciones de gestión" title="Opciones de gestión"><EllipsisVertical size={18}/></button></DropdownMenuTrigger>
     <DropdownMenuContent align="end" className="management-menu">
      <DropdownMenuLabel>Grupo de servicio</DropdownMenuLabel>
      <DropdownMenuRadioGroup value={group} aria-label="Grupo de servicio">
       {SERVICE_GROUPS.map(item=><DropdownMenuRadioItem key={item} value={item} onSelect={()=>showGroup(item)}>{groupLabel(item)}</DropdownMenuRadioItem>)}
      </DropdownMenuRadioGroup>
      <DropdownMenuSeparator/>
      {canManageJobTitles && <DropdownMenuItem onSelect={()=>setCatalogDialogSession(catalogMasterSession)}>Administrar cargos</DropdownMenuItem>}
      <DropdownMenuItem onSelect={()=>{setDraft(data.workSettings||DEFAULT_WORK_SETTINGS);setDialog('settings')}}>Carga y descanso</DropdownMenuItem>
     </DropdownMenuContent>
    </DropdownMenu>
   </div>
   {tab==='personal'&&group==='Personal'&&<button className="primary" onClick={newActivity}><Plus size={18}/>Generar actividad</button>}{!['personal','alimentos','capacitaciones','historial'].includes(tab)&&<button className="primary" onClick={()=>tab==='actividades'?newActivity():['sanciones','llamados'].includes(tab)?openDiscipline(tabKind[tab]):openEvent(tabKind[tab])}><Plus size={18}/>{tab==='actividades'?'Generar actividad':'Registrar'}</button>}
  </header>
  <nav className="module-tabs workspace-modules" aria-label="Módulos del grupo">{[['personal','Personal'],['servicios','Servicios'],['actividades','ACTIVIDADES'],['historial','Historial de cambios'],['alimentos','Alimentos'],['novedades','Novedades de personal'],['capacitaciones','Capacitaciones']].map(([v,label])=><button key={v} id={v==='personal'?'management-personnel-tab':undefined} type="button" aria-pressed={v==='novedades'?noveltyTab:tab===v} className={(v==='novedades'?noveltyTab:tab===v)?'active':''} onClick={()=>setTab(v==='novedades'?'permisos':v)}>{label}</button>)}</nav>
  {noveltyTab&&<nav className="module-tabs" aria-label="Tipo de novedad">{noveltyTabs.map(([key,label])=><button key={key} className={tab===key?'active':''} aria-pressed={tab===key} onClick={()=>setTab(key)}>{label}</button>)}</nav>}<div className="filters" style={['capacitaciones','historial','actividades'].includes(tab)?{display:'none'}:undefined}>{tab==='personal'?<><div className="search"><Search size={18}/><input aria-label="Buscar personal" placeholder="Nombre, documento, empresa o cargo…" value={query} onChange={e=>setQuery(e.target.value)}/></div><Choice label="Disponibilidad" value={status} labels={{Incapacitado:'Excusados','De vacaciones':'En vacaciones'}} options={['Todos','Listos para asignar','Con alerta',...statuses,'En servicio','Asignado a conducción']} onChange={setStatus}/></>:tab==='alimentos'?mealDateSelector:<Choice label="Funcionario" value={personFilter} options={['Todos',...registeredPeople.map(p=>p.id)]} labels={Object.fromEntries(data.people.map(p=>[p.id,p.name]))} onChange={setPersonFilter}/>} {tab!=='alimentos'&&<label className="month-filter">Mes<input type="month" value={month} onChange={e=>setMonth(e.target.value||currentMonth())}/></label>}</div>

 {loading&&!data.people.length?<div className="empty">Cargando registros…</div>:tab==='actividades'?<ActivitiesPanel data={groupData} onEdit={setActivityDraft} pendingIds={queue.current.filter(x=>x.type==='activity').map(x=>x.record.id)}/>:tab==='historial'?<AuditPanel data={data}/>:tab==='capacitaciones'?<TrainingPanel data={groupData} onEditPerson={openPerson} onViewPerson={setDetail} onCourse={openCourse}/>:tab==='personal'?<div className="table-wrap"><table className="gp-table"><thead><tr><th>Funcionario</th><th>Disponibilidad</th><th>Último servicio</th><th>Horas del mes</th><th>Últimas 24 h</th><th>Descanso</th><th>Alerta</th><th>Acciones</th></tr></thead><tbody>{people.filter(p=>p.role!=='Conductor').map(p=>{const w=workload(p,data.events,data.workSettings),s=w.status,last=data.events.filter(e=>e.personId===p.id&&e.kind==='Servicio'&&Date.parse(e.start)<=Date.now()).sort((a,b)=>b.start.localeCompare(a.start))[0];return <tr key={p.id} className={'person-row'+(w.canAssign&&!assignmentError(p,group)?' person-available':'')} onClick={()=>setDetail(p)}><td><button className="person-name" onClick={()=>setDetail(p)}><span><strong>{p.name}</strong><small>{p.document} · {p.company||'Empresa por completar'} · {p.role}<small className="record-note">Grupo: {serviceGroup(p)}</small></small></span></button></td><td><span className={'status '+stateClass(s==='Disponible'&&assignmentError(p,group)?'Reservado':s)}>{s==='Disponible'&&assignmentError(p,group)?'Reservado para '+serviceGroup(p):s==='Incapacitado'?'Incapacidad':s}</span>{['Escoltas','Administrativo'].includes(serviceGroup(p))&&<small className="record-note">Reservado para {serviceGroup(p)}</small>}<PersonReturn person={p} events={data.events}/></td><td>{last?<>{last.place}<small className="record-note">{dateTime(last.start)}</small></>:'Sin servicios'}</td><td>{monthHours(p.id,data.events,month).toLocaleString('es-CO',{maximumFractionDigits:1})} h</td><td><strong>{formatHours(w.hours24)}</strong></td><td>{w.status==='En servicio'?'En servicio':w.restHours===null?'Sin registro':formatHours(w.restHours)}{w.needsRest&&<small className="record-note">Faltan {formatHours(w.restRemaining)}</small>}</td><td><span className={'status '+(w.overloaded?'expired':w.needsRest?'permission':'available')}>{w.alert}</span></td><td onClick={e=>e.stopPropagation()}><button className="secondary small-button" disabled={saving||syncing} onClick={()=>setAccessPerson(p)}>Administrar rol</button><small className="record-note">{p.accessRole==='Administrador'?'Administrador':p.accessRole?p.role==='Preparación de alimentos'?'Cocina':'SEGURIDAD':'Sin acceso activado'}{p.invitationRole?' · Enlace pendiente: '+(p.invitationRole==='Administrador'?'Administrador':p.role==='Preparación de alimentos'?'Cocina':'SEGURIDAD'):''}</small></td></tr>})}</tbody></table>{!people.length&&<div className="empty">No hay funcionarios para mostrar.</div>}{people.some(p=>p.role==='Conductor')&&<section className="employee-card" aria-label="Conductor"><h2>Conductor</h2><p>Solo alimentos · No se incluye en servicios.</p>{people.filter(p=>p.role==='Conductor').map(p=><article key={p.id}><strong>{p.name}</strong><p>{p.document}</p><button className="secondary" disabled={saving||syncing} onClick={()=>setAccessPerson(p)}>Administrar acceso a alimentos</button><button className="secondary" onClick={()=>openPerson(p)}>Editar datos</button><small className="record-note">{p.accessRole?'Acceso activo · Alimentos':'Sin acceso activado'}{p.invitationRole?' · Enlace pendiente':''}</small></article>)}</section>}</div>:tab==='alimentos'?<><p>Consulta global de alimentos para todos los grupos. Los reportes para mañana pueden cambiar hasta la medianoche de hoy.</p><AdminMealReports data={data} date={mealDate}/></>:<div className="table-wrap"><table className="gp-table"><thead><tr><th>Funcionario</th><th>{tab==='servicios'?'Puesto / lugar':'Motivo'}</th><th>Desde</th><th>Hasta</th><th>Información</th><th>Editar</th></tr></thead><tbody>{records.map((e:any)=><tr key={e.id}><td>{data.people.find(p=>p.id===e.personId)?.name}</td><td>{e.reason||e.place}<small className="record-note">{e.notes}</small></td><td>{['sanciones','llamados'].includes(tab)?e.start:tab==='servicios'?dateTime(e.start):bogotaDate(new Date(e.start))}</td><td>{['sanciones','llamados'].includes(tab)?e.end:tab==='servicios'?dateTime(e.end):bogotaDate(new Date(Date.parse(e.end)-1))}</td><td>{tab==='servicios'?hours(e).toLocaleString('es-CO',{maximumFractionDigits:1})+' h':e.extraDays?`${e.extraDays} días adicionales · Autorizados por ${e.authorizedBy}`:e.kind}{e.kind==='Permiso especial'&&e.authorizedBy&&<small className="record-note">Autorizado por {e.authorizedBy}</small>}</td><td><button className="icon-button" aria-label="Editar registro" onClick={()=>e.activityId?setActivityDraft((data.activities||[]).find(a=>a.id===e.activityId)||null):['sanciones','llamados'].includes(tab)?openDiscipline(e.kind,e):openEvent(e.kind,e)}><Pencil size={16}/></button></td></tr>)}</tbody></table>{!records.length&&<div className="empty">No hay registros en este mes.</div>}</div>}<footer className="workspace-footer">Hora de Colombia · Solo los servicios suman horas laboradas.</footer></section>}
 {screen !== 'overview' && (
  <button className="management-back" type="button" aria-label="Volver a la pantalla anterior" title="Volver" onClick={managing ? goBackFromManagement : returnToOverview}>
   <svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true" focusable="false">
    <path fill="currentColor" d="M10 5 2 12l8 7v-5h3c4.2 0 7 1.8 9 5-.8-6.5-4-10-9-10h-3V5Z"/>
   </svg>
  </button>
 )}
 </main>
 <ActivityDialog value={activityDraft} data={data} onClose={()=>setActivityDraft(null)} onSave={saveActivity} pendingIds={queue.current.filter(x=>x.type==='activity').map(x=>x.record.id)}/>
 <Dialog open={!!dialog} onOpenChange={open=>{if(!open&&!saving&&!uploads)setDialog(null)}}><DialogContent className="record-dialog"><DialogTitle>{dialog==='settings'?'Carga y descanso':dialog==='course'?'Capacitación obligatoria':dialog==='person'?'Funcionario':'Registrar '+(dialog||'').toLowerCase()}</DialogTitle><DialogDescription>{dialog==='settings'?'Los límites se aplican a todo el personal. Son alertas para apoyar la asignación de servicios.':dialog==='course'?'Este requisito se aplicará a todo el personal.':dialog==='person'?'Formulario único para Personal, Escoltas, Administrativo y Alimentos. Selecciona el cargo y el grupo del funcionario.':'Puedes programar permisos, vacaciones e incapacidades para fechas futuras. El día final está incluido.'}</DialogDescription><form className="record-form" onSubmit={save}><fieldset className="record-fields" disabled={uploads>0}>{dialog==='settings'?<><label>Descanso mínimo (horas)<input type="number" step={0.5} min={0} max={24} required value={draft.minRestHours??8} onChange={e=>change('minRestHours',Number(e.target.value))}/></label><label>Alerta de carga en 24 h (horas)<input type="number" step={0.5} min={0.5} max={24} required value={draft.maxWorkHours24??12} onChange={e=>change('maxWorkHours24',Number(e.target.value))}/></label><p className="wide">El descanso empieza al finalizar el último servicio. Solo se cuentan las horas efectivamente transcurridas dentro de las últimas 24 horas.</p></>:dialog==='course'?<><label className="wide">Nombre<input required maxLength={150} value={draft.name||''} onChange={e=>change('name',e.target.value)}/></label><label>Vigencia (meses)<input type="number" min={0} max={120} required value={draft.validityMonths??12} onChange={e=>change('validityMonths',Number(e.target.value))}/></label><small className="wide">12 meses equivale a un año. Usa 0 cuando no tenga vencimiento.</small></>:dialog==='person'?<>{existingPerson&&!approvalToken&&<section className="wide basic-authorization"><p>Nombres, apellidos y número de documento protegidos. Otro administrador debe autorizar su corrección.</p><label>Administrador que autoriza<input maxLength={40} autoComplete="off" placeholder="Documento o admin" value={approverUser} onChange={e=>setApproverUser(e.target.value)}/></label><label>Contraseña del otro administrador<input type="password" maxLength={128} autoComplete="off" value={approverPassword} onChange={e=>setApproverPassword(e.target.value)}/></label><button type="button" className="secondary" disabled={approving||!approverUser||!approverPassword} onClick={()=>void authorizeBasic()}>{approving?'Validando…':'Autorizar edición de datos básicos'}</button></section>}{existingPerson&&approvalToken&&<p className="wide success-notice">Edición autorizada por {approverUser}. Al guardar se verificará nuevamente su acceso.</p>}<fieldset className="wide basic-fields" disabled={!!existingPerson&&!approvalToken}><legend>Nombres, apellidos y documento</legend><label className="wide">Número de documento<input required maxLength={40} value={draft.document||''} onChange={e=>change('document',e.target.value)}/></label>{draft.name&&!draft.firstName&&<p className="wide notice">Nombre anterior: {draft.name}. Se conserva hasta que completes los campos separados.</p>}{[['firstName','Primer nombre',true],['secondName','Segundo nombre',false],['firstSurname','Primer apellido',true],['secondSurname','Segundo apellido',false]].map(([k,label,required])=><label key={String(k)}>{label}<input required={!!required} maxLength={60} value={draft[String(k)]||''} onChange={e=>change(String(k),e.target.value)}/></label>)}</fieldset><label>Empresa<Choice label="Empresa" value={draft.company||''} options={companies} onChange={v=>change('company',v)}/></label><label>Cargo<Choice label="Cargo" value={draft.role||''} options={personJobTitles} labels={retiredJobTitle?{[retiredJobTitle]:retiredJobTitle+' (retirado)'}:undefined} onChange={v=>{change('role',v);if(!tracksPermissions({role:v})&&isPermissionStatus(draft.status))change('status','Disponible');if(v==='Preparación de alimentos'||v==='Conductor')change('serviceGroup','Alimentos');else if(v==='Escolta')change('serviceGroup','Escoltas');else if(!draft.serviceGroup)change('serviceGroup','Personal')}}/></label><label>Grupo de servicio<Choice label="Grupo de servicio" value={draft.serviceGroup||''} options={draft.role==='Conductor'?['Alimentos']:[...SERVICE_GROUPS]} onChange={v=>change('serviceGroup',v)}/></label><p className="wide group-assignment-note">{draft.role==='Conductor'?'Se agrupa en Alimentos con su cargo de Conductor. No cuenta como disponible para servicios. Puedes registrar permisos, vacaciones e incapacidades con sus fechas y regreso previsto.':['Escoltas','Administrativo'].includes(draft.serviceGroup)?'Asignación a '+draft.serviceGroup+' hasta registrar un traslado. No estará disponible para servicios de Personal.':'El grupo organiza la disponibilidad y las asignaciones; el cargo se conserva por separado.'}{existingPerson&&serviceGroup(existingPerson)!==draft.serviceGroup&&' Este cambio registra un traslado de grupo en el historial; conserva los servicios anteriores.'}</p><label>Teléfono<input type="tel" value={draft.phone||''} onChange={e=>change('phone',e.target.value)}/></label><label>TALLA CAMISA<input maxLength={20} placeholder="Ej.: M o 38" value={draft.shirtSize||''} onChange={e=>change('shirtSize',e.target.value)}/></label><label>TALLA PANTALÓN<input maxLength={20} placeholder="Ej.: 32" value={draft.pantsSize||''} onChange={e=>change('pantsSize',e.target.value)}/></label><label>Disponibilidad / novedad<Choice label="Disponibilidad / novedad" value={draft.status||'Disponible'} labels={{Disponible:draft.role==='Conductor'?'Asignado a conducción':'Disponible','De permiso':'Permiso','De vacaciones':'Vacaciones',Incapacitado:'Incapacidad'}} options={statuses.filter(s=>tracksPermissions(draft)||!isPermissionStatus(s))} onChange={v=>change('status',v)}/></label>{!tracksPermissions(draft)&&<p className="wide group-assignment-note">{PERMISSION_EXEMPT_MESSAGE} Vacaciones e incapacidades conservan su seguimiento.</p>}{absenceKind(draft.status)&&<><label>Fecha de inicio<input type="date" required value={draft.absenceStart||''} onChange={e=>{change('absenceStart',e.target.value);if(!draft.absenceEnd||draft.absenceEnd<e.target.value)change('absenceEnd',e.target.value)}}/></label><label>Fecha final (incluida)<input type="date" required min={draft.absenceStart||undefined} value={draft.absenceEnd||''} onChange={e=>change('absenceEnd',e.target.value)}/></label>{draft.status!=='De vacaciones'&&<label className="wide">{draft.status==='Incapacitado'?'DETALLE':'Motivo'}<textarea required rows={2} maxLength={150} placeholder={draft.status==='Incapacitado'?'Ej.: esguince de tobillo':undefined} value={draft.absenceReason||''} onChange={e=>change('absenceReason',e.target.value)}/></label>}{draft.status==='De permiso'&&validDate(draft.absenceStart||'')&&validDate(draft.absenceEnd||'')&&(Date.parse(draft.absenceEnd)-Date.parse(draft.absenceStart))/86400000+1>10&&<label className="wide">Días adicionales autorizados por<input required maxLength={150} value={draft.absenceAuthorizedBy||''} onChange={e=>change('absenceAuthorizedBy',e.target.value)}/></label>}{validDate(draft.absenceEnd||'')&&<div className="wide"><AbsenceDates end={addDays(draft.absenceEnd,1)+'T00:00:00-05:00'} kind={absenceKind(draft.status)}/></div>}<p className="wide">La novedad se guardará en el historial. La fecha final se incluye completa; puedes registrar o programar el período.</p></>}<label>Contrato · vencimiento<input type="date" disabled={!!draft.contractIndefinite} value={draft.contractIndefinite?'':draft.contractEnd||''} onChange={e=>change('contractEnd',e.target.value)}/></label><label className="check-label"><input type="checkbox" checked={!!draft.contractIndefinite} onChange={e=>change('contractIndefinite',e.target.checked)}/>Contrato sin vencimiento</label><fieldset className="wide qualification-form"><legend>Cédula · enlaces del documento</legend><TwoSidedLinks front={documentLinks(draft.documents).frontUrl} back={documentLinks(draft.documents).backUrl} onChange={(side,v)=>change('documents',{...documentLinks(draft.documents),[side]:v})}/></fieldset><fieldset className="wide qualification-form"><legend>Documentos del funcionario</legend><AttachmentFields personId={draft.id} value={documentLinks(draft.documents).other} onChange={other=>change('documents',{...documentLinks(draft.documents),other})} onBusy={busy=>setUploads(n=>n+(busy?1:-1))}/></fieldset><QualificationsForm personId={draft.id} onBusy={busy=>setUploads(n=>n+(busy?1:-1))} value={qualificationItems(draft.qualifications)} requirements={requirements(data,{role:draft.role})} onChange={v=>{change('qualifications',v);change('titles',v.filter(q=>!q.requirementId).map(q=>q.name))}}/><ItemList label="Fortalezas" value={draft.strengths||[]} onChange={v=>change('strengths',v)}/></>:<>{dialog==='Servicio'&&<p className="wide group-assignment-note">Grupo del servicio: <strong>{draft.serviceGroup||'General (registro anterior)'}</strong>{draft.serviceGroup==='Escoltas'?' · Acompañamientos de Gerencia o del director de Seguridad.':''}</p>}<label className="wide">Funcionario{disciplineDialog||absenceDialog?<strong>{data.people.find(p=>p.id===draft.personId)?.name} · {data.people.find(p=>p.id===draft.personId)?.document}</strong>:<Combobox items={data.people.filter(p=>p.status!=='Inactivo'&&!assignmentError(p,draft.serviceGroup||''))} value={data.people.find(p=>p.id===draft.personId)||null} onValueChange={(p:Person|null)=>change('personId',p?.id||'')} itemToStringLabel={(p:Person)=>p.name+' · '+p.document}><ComboboxInput placeholder="Buscar nombre o documento…" aria-label="Funcionario"/><ComboboxContent><ComboboxEmpty>No hay coincidencias.</ComboboxEmpty><ComboboxList>{(p:Person)=><ComboboxItem key={p.id} value={p}>{p.name} · {p.document}</ComboboxItem>}</ComboboxList></ComboboxContent></Combobox>}</label>{dialog==='Servicio'&&data.people.find(p=>p.id===draft.personId)&&<div className="wide"><WorkloadSummary person={data.people.find(p=>p.id===draft.personId)!} data={data}/></div>}<label>{absenceDialog?'Fecha de inicio':'Desde'}<input type={absenceDialog||disciplineDialog?'date':'datetime-local'} required value={draft.start||''} onChange={e=>{change('start',e.target.value);if(absenceDialog&&(!draft.end||draft.end<e.target.value))change('end',e.target.value)}}/></label><label>{absenceDialog?'Fecha final (incluida)':disciplineDialog?'Hasta (incluido)':'Hasta'}<input type={absenceDialog||disciplineDialog?'date':'datetime-local'} required min={draft.start||undefined} value={draft.end||''} onChange={e=>change('end',e.target.value)}/></label>{dialog==='Permiso especial'?<SpecialPermissionFields reason={draft.place||''} authorizedBy={draft.authorizedBy||''} onReason={value=>change('place',value)} onAuthorizer={value=>change('authorizedBy',value)}/>:dialog!=='Vacaciones'&&<label className="wide">{dialog==='Servicio'?'Puesto / lugar':dialog==='Incapacidad'?'DETALLE':'Motivo'}<input required maxLength={disciplineDialog?1000:150} placeholder={dialog==='Incapacidad'?'Ej.: esguince de tobillo':undefined} value={(disciplineDialog?draft.reason:draft.place)||''} onChange={e=>change(disciplineDialog?'reason':'place',e.target.value)}/></label>}{absenceDialog&&draft.start>bogotaDate()&&<p className="wide success-notice">Novedad programada: iniciará el {draft.start.split('-').reverse().join('/')}.</p>}{absenceDialog&&validDate(draft.end||'')&&<div className="wide"><AbsenceDates end={addDays(draft.end,1)+'T00:00:00-05:00'} kind={dialog||undefined}/></div>}{absenceDialog&&<p className="wide duration">{days} días{dialog==='Permiso'?' · 10 días autorizados':''}</p>}{dialog==='Permiso'&&<label className="wide">Autorizado por<input required={days>10} maxLength={150} value={draft.authorizedBy||''} onChange={e=>change('authorizedBy',e.target.value)}/></label>}</>}{!['course','settings'].includes(dialog||'')&&<label className="wide">Observaciones<textarea rows={2} maxLength={500} value={draft.notes||''} onChange={e=>change('notes',e.target.value)}/></label>}<div className="form-actions wide"><button className="secondary" type="button" disabled={saving||uploads>0} onClick={()=>setDialog(null)}>Cancelar</button><button className="primary" disabled={saving||uploads>0}>{uploads?'Cargando documentos…':saving?'Guardando…':'Guardar registro'}</button></div></fieldset></form></DialogContent></Dialog>
 {catalogDialogOpen && <JobTitleDialog titles={activeJobTitles} onClose={()=>setCatalogDialogSession('')} onChange={changeJobTitle}/>}
 <Dialog open={!!detail} onOpenChange={open=>{if(!open)setDetail(null)}}><DialogContent className="record-dialog"><DialogTitle>Ficha del funcionario</DialogTitle><DialogDescription>{detail?.name}</DialogDescription>{detail&&<ProfileCard person={data.people.find(p=>p.id===detail.id)||detail} data={data} onEdit={()=>{const p=data.people.find(p=>p.id===detail.id)||detail;setDetail(null);openPerson(p)}} onDiscipline={(kind,record)=>{const p=data.people.find(p=>p.id===detail.id)||detail;setDetail(null);openDiscipline(kind,record,p.id)}} onAbsence={(kind,record)=>{const p=data.people.find(p=>p.id===detail.id)||detail;setDetail(null);openEvent(kind,record,p.id)}} onDeleteAbsence={saving||syncing?undefined:record=>void deleteAbsence(record)} onActivity={a=>{setDetail(null);setActivityDraft(a)}}/>}</DialogContent></Dialog>
 <Dialog open={!!accessPerson} onOpenChange={open=>{if(!open&&!saving)setAccessPerson(null)}}>
  <DialogContent>
   <DialogTitle>Administrar rol</DialogTitle>
   <DialogDescription>{accessPerson?.name} · {accessPerson?.document}. Cada funcionario puede tener un rol activo. Dar acceso a otro rol lo cambia cuando el funcionario activa el enlace.</DialogDescription>
   {accessPerson&&(accessPerson.role==='Conductor'?['Laboral']:['Administrador','Laboral']).map(role=>{
    const active=accessPerson.accessRole===role,pending=accessPerson.invitationRole===role;
    const label=role==='Administrador'?'ADMINISTRADOR':accessPerson.role==='Conductor'?'ALIMENTOS · CONDUCTOR':accessPerson.role==='Preparación de alimentos'?'COCINA':'SEGURIDAD';
    return <fieldset key={role}>
     <legend>{label}</legend>
     <p>{active?'Acceso activo':pending?'Enlace pendiente':'Sin acceso'}</p>
     <button type="button" className="secondary" disabled={saving||syncing} onClick={()=>void issueAccess(accessPerson,role)}>{active?'Restablecer contraseña':pending?'Generar nuevo enlace':'Dar acceso'}</button>
     {(active||pending)&&<button type="button" className="secondary" disabled={saving||syncing} onClick={()=>void revokeAccess(accessPerson,role)}>{active?'Quitar acceso':'Cancelar enlace'}</button>}
    </fieldset>;
   })}
  </DialogContent>
 </Dialog>
 <Dialog open={!!issued} onOpenChange={open=>{if(!open)setIssued(null)}}><DialogContent><DialogTitle>Enlace de acceso · {issued?.accessRole==='Administrador'?'Administrador':issued?.person.role==='Conductor'?'Alimentos · Conductor':issued?.person.role==='Preparación de alimentos'?'Cocina':'SEGURIDAD'}</DialogTitle><DialogDescription>Entrégalo únicamente a {issued?.person.name}. Valida su documento y le permite elegir su contraseña. Válido por 24 horas y para un solo uso. Generar otro enlace reemplaza el anterior.</DialogDescription><p>Documento: {issued?.person.document}</p><label>Enlace<input readOnly value={issued?.url||''} onFocus={e=>e.target.select()}/></label><p>Vence: {issued?.expiresAt?dateTime(issued.expiresAt):''}</p><button className="primary" onClick={()=>{navigator.clipboard.writeText(issued.url).then(()=>toast.success('Enlace copiado')).catch(()=>toast.error('No se pudo copiar. Selecciona el enlace y cópialo.'))}}>Copiar enlace</button></DialogContent></Dialog>
 </div>;
}
