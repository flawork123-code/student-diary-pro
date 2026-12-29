'use strict';

/* Student Diary Pro — AI center: grade analytics, overdue control, smart study planning, recommendations, TOP Academy and chat. */

const AI_CENTER_KEY='studentDiary.aiCenter';
const AI_CENTER_VERSION=1;
const AI_DEFAULT_SETTINGS={weeklyHours:8,blocksPerDay:2,sessionMinutes:45,startHour:16};
const AI_PLAN_TYPES=['task','exam','subject','other'];
const AI_SESSION_OPTIONS=[25,45,60];
const AI_TABS=['overview','grades','tasks','plan','recommendations','journal','reliability','chat'];

let aiActiveTab='overview';
let aiPlanNotice='';
let aiVisibleRecommendations=[];
let aiTaskSubjectFilter='';

function aiClamp(value,min,max,fallback){const number=Number(value);return Number.isFinite(number)?Math.min(max,Math.max(min,number)):fallback;}
function aiRoundHalf(value){return Math.round(value*2)/2;}
function aiHash(text){let hash=2166136261;const value=String(text??'');for(let i=0;i<value.length;i++){hash^=value.charCodeAt(i);hash=Math.imul(hash,16777619);}return (hash>>>0).toString(36);}
function aiNowIso(){return new Date().toISOString();}
function aiDateKey(value=new Date()){const d=new Date(value);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;}
function aiDayKeyOffset(days,from=new Date()){const d=new Date(from);d.setHours(12,0,0,0);d.setDate(d.getDate()+days);return aiDateKey(d);}
function aiDaysBetween(fromKey,toKey){const a=new Date(String(fromKey)+'T12:00:00'),b=new Date(String(toKey)+'T12:00:00');if(Number.isNaN(a.getTime())||Number.isNaN(b.getTime()))return 0;return Math.round((b-a)/86400000);}
function aiDueDate(dateKey){return taskDate(String(dateKey||''));}
function aiPriorityWeight(task){return task?.priority==='high'?0:task?.priority==='low'?2:1;}
function aiShortDate(dateKey){if(!dateKey)return '—';const d=new Date(String(dateKey)+'T12:00:00');return Number.isNaN(d.getTime())?'—':d.toLocaleDateString('ru-RU',{day:'numeric',month:'short'});}
function aiDayLabel(dateKey){const d=new Date(String(dateKey)+'T12:00:00');if(Number.isNaN(d.getTime()))return String(dateKey);const text=d.toLocaleDateString('ru-RU',{weekday:'long',day:'numeric',month:'long'});return text.charAt(0).toUpperCase()+text.slice(1);}
function aiTime(value){const d=new Date(value);if(Number.isNaN(d.getTime()))return '—';return `${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;}
function aiFmtScore(value){return Number(value).toFixed(2).replace('.',',');}
function aiPickSessionMinutes(value){const number=Number(value);if(!Number.isFinite(number))return 45;return AI_SESSION_OPTIONS.reduce((best,option)=>Math.abs(option-number)<Math.abs(best-number)?option:best,45);}
function aiCurrentUser(){return typeof s9User!=='undefined'?s9User:null;}
function aiJournalStatus(){return typeof taStatus!=='undefined'?taStatus:null;}

function aiNormalizeCenter(raw){
 const source=raw&&typeof raw==='object'&&!Array.isArray(raw)?raw:{};
 const stored=source.settings&&typeof source.settings==='object'&&!Array.isArray(source.settings)?source.settings:{};
 const settings={
  weeklyHours:aiRoundHalf(aiClamp(stored.weeklyHours,1,40,AI_DEFAULT_SETTINGS.weeklyHours)),
  blocksPerDay:Math.round(aiClamp(stored.blocksPerDay,1,4,AI_DEFAULT_SETTINGS.blocksPerDay)),
  sessionMinutes:aiPickSessionMinutes(stored.sessionMinutes??AI_DEFAULT_SETTINGS.sessionMinutes),
  startHour:Math.round(aiClamp(stored.startHour,14,19,AI_DEFAULT_SETTINGS.startHour))
 };
 const plan=[],seen=new Set();
 for(const item of Array.isArray(source.plan)?source.plan:[]){
  if(!item||typeof item!=='object')continue;
  const date=new Date(item.date);if(Number.isNaN(date.getTime()))continue;
  const title=String(item.title||'').trim().slice(0,160);if(!title)continue;
  let id=String(item.id||'').trim().slice(0,120)||('ai-plan-'+aiHash(title+'|'+date.toISOString()));
  if(seen.has(id)){let suffix=2;while(seen.has(`${id}-${suffix}`))suffix++;id=`${id}-${suffix}`;}
  seen.add(id);
  const linked=Number(item.linkedEventId);
  const created=new Date(item.createdAt);
  plan.push({
   id,title,date:date.toISOString(),
   minutes:Math.round(aiClamp(item.minutes,10,180,settings.sessionMinutes)),
   type:AI_PLAN_TYPES.includes(item.type)?item.type:'other',
   refId:item.refId!==undefined&&item.refId!==null&&String(item.refId)!==''?String(item.refId):null,
   reason:String(item.reason||'').slice(0,260),
   done:Boolean(item.done),
   createdAt:Number.isNaN(created.getTime())?aiNowIso():created.toISOString(),
   linkedEventId:Number.isFinite(linked)&&linked>0?linked:null
  });
  if(plan.length>=200)break;
 }
 const dismissed=Array.from(new Set((Array.isArray(source.dismissed)?source.dismissed:[]).map(value=>String(value)).filter(Boolean))).slice(0,120);
 const updated=new Date(source.updatedAt);
 return {version:AI_CENTER_VERSION,settings,plan,dismissed,updatedAt:Number.isNaN(updated.getTime())?null:updated.toISOString()};
}

let aiCenter=aiNormalizeCenter(safeParse(AI_CENTER_KEY,null));

function aiSaveLocal(){try{stateSet(AI_CENTER_KEY,JSON.stringify(aiCenter));}catch{}}

function aiPersist(options={}){
 const sync=options.sync!==false;
 aiCenter=aiNormalizeCenter(aiCenter);
 aiCenter.updatedAt=aiNowIso();
 aiSaveLocal();
 if(sync&&typeof s12QueueSync==='function')s12QueueSync();
 if(typeof s8ScheduleSnapshot==='function')s8ScheduleSnapshot();
 aiRender();
}

function aiHasMeaningfulData(raw){
 const state=aiNormalizeCenter(raw);
 const settings=state.settings,defaults=AI_DEFAULT_SETTINGS;
 return state.plan.length>0||state.dismissed.length>0||settings.weeklyHours!==defaults.weeklyHours||settings.blocksPerDay!==defaults.blocksPerDay||settings.sessionMinutes!==defaults.sessionMinutes||settings.startHour!==defaults.startHour;
}

function aiOnJournalUpdate(){aiRender();}

/* ---------- Grades analysis ---------- */

function aiGradeAnalysis(){
 const raw=(Array.isArray(grades)?grades:[]).map(g=>({...g,subject:String(g.subject||'').trim(),score:Number(g.score)})).filter(g=>g.subject&&Number.isFinite(g.score)&&g.score>=1&&g.score<=5);
 const sorted=raw.slice().sort((a,b)=>{const da=String(a.date||''),db=String(b.date||'');if(da!==db)return da.localeCompare(db);return (Number(a.id)||0)-(Number(b.id)||0);});
 const avgOf=list=>list.length?list.reduce((sum,g)=>sum+g.score,0)/list.length:null;
 const subjectMap=new Map();
 for(const grade of sorted){
  const item=subjectMap.get(grade.subject)||{name:grade.subject,scores:[],sum:0,count:0,best:0,worst:6,lastDate:null};
  item.scores.push(grade.score);item.sum+=grade.score;item.count++;item.best=Math.max(item.best,grade.score);item.worst=Math.min(item.worst,grade.score);
  if(grade.date&&(!item.lastDate||String(grade.date)>item.lastDate))item.lastDate=String(grade.date);
  subjectMap.set(grade.subject,item);
 }
 const subjects=Array.from(subjectMap.values()).map(item=>({...item,avg:item.sum/item.count})).sort((a,b)=>b.avg-a.avg||b.count-a.count||a.name.localeCompare(b.name,'ru'));
 const avg=avgOf(sorted);
 let trend=null;
 if(sorted.length>=4){
  const window=Math.min(5,Math.floor(sorted.length/2));
  const recent=sorted.slice(-window),previous=sorted.slice(-window*2,-window);
  if(recent.length===window&&previous.length===window){const diff=avgOf(recent)-avgOf(previous);trend={diff,recentAvg:avgOf(recent),previousAvg:avgOf(previous),window};}
 }
 return {all:raw,sorted,avg,subjects,strongest:subjects.slice(0,3),weakest:subjects.slice(-3).reverse(),trend,count:raw.length};
}

function aiWeakSubjects(analysis=aiGradeAnalysis()){
 return analysis.subjects.filter(subject=>subject.avg<4.0).slice().sort((a,b)=>a.avg-b.avg).slice(0,2);
}

function aiGradeInsight(analysis){
 const parts=[];
 if(analysis.avg>=4.5)parts.push(`Средний балл ${aiFmtScore(analysis.avg)} — отличный уровень.`);
 else if(analysis.avg>=4)parts.push(`Средний балл ${aiFmtScore(analysis.avg)} — хороший результат, база усвоена уверенно.`);
 else if(analysis.avg>=3.5)parts.push(`Средний балл ${aiFmtScore(analysis.avg)} — удовлетворительный уровень, отдельные темы стоит укрепить.`);
 else parts.push(`Средний балл ${aiFmtScore(analysis.avg)} — зона риска: сосредоточьтесь на базовых темах и практике.`);
 const weak=aiWeakSubjects(analysis);
 if(weak.length)parts.push(`В первую очередь обратите внимание на ${weak.map(subject=>`«${subject.name}» (${aiFmtScore(subject.avg)})`).join(', ')}.`);
 if(analysis.trend){
  const diff=analysis.trend.diff,sign=diff>0?'+':'',value=`${sign}${diff.toFixed(2).replace('.',',')}`;
  if(diff>0.15)parts.push(`Динамика положительная: ${value} к предыдущему окну из ${analysis.trend.window} оценок.`);
  else if(diff<-0.15)parts.push(`Динамика снижается: ${value} к предыдущему окну — стоит вернуться к повторению.`);
  else parts.push(`Динамика стабильная: ${value}.`);
 }else if(analysis.count>=2)parts.push('Для оценки динамики нужно минимум четыре оценки.');
 return parts.join(' ');
}

function aiGradeSummaryText(){
 const analysis=aiGradeAnalysis();
 if(!analysis.avg)return 'Оценок пока нет. Добавьте оценки или синхронизируйте журнал TOP Academy — и я посчитаю средний балл, динамику и слабые предметы.';
 const lines=[`Средний балл: ${aiFmtScore(analysis.avg)} по ${analysis.count} ${plural(analysis.count,['оценке','оценкам','оценкам'])}.`];
 if(analysis.strongest.length)lines.push(`Сильные предметы: ${analysis.strongest.map(subject=>`${subject.name} (${aiFmtScore(subject.avg)})`).join(', ')}.`);
 const weak=aiWeakSubjects(analysis);
 if(weak.length)lines.push(`Зона роста: ${weak.map(subject=>`${subject.name} (${aiFmtScore(subject.avg)})`).join(', ')}.`);
 if(analysis.trend){const diff=analysis.trend.diff;lines.push(diff>0.15?`Динамика положительная: +${diff.toFixed(2).replace('.',',')}.`:diff<-0.15?`Динамика снижается: ${diff.toFixed(2).replace('.',',')}.`:'Динамика стабильная.');}
 if(analysis.avg<3.5)lines.push('Есть риск по успеваемости — начните с повторения слабых тем и разберите ошибки в последних работах.');
 else if(analysis.avg>=4.5)lines.push('Отличный уровень — поддерживайте ритм.');else lines.push('Хороший уровень — закройте одну-две темы из зоны роста.');
 return lines.join(' ');
}

/* ---------- Tasks and overdue control ---------- */

function aiOpenTasks(){return (Array.isArray(tasks)?tasks:[]).filter(task=>task&&task.status!=='done');}
function aiOverdueTasks(){const today=localDayKey();return aiOpenTasks().filter(task=>isTaskOverdue(task,today)).sort((a,b)=>String(a.due).localeCompare(String(b.due))||aiPriorityWeight(a)-aiPriorityWeight(b));}
function aiDueSoonTasks(days=3){const today=localDayKey();return aiOpenTasks().filter(task=>task.due&&task.due>=today&&task.due<=aiDayKeyOffset(days)).sort((a,b)=>String(a.due).localeCompare(String(b.due))||aiPriorityWeight(a)-aiPriorityWeight(b));}
function aiUpcomingDeadlines(days=7){const today=localDayKey();return aiOpenTasks().filter(task=>task.due&&task.due>=today&&task.due<=aiDayKeyOffset(days)).sort((a,b)=>String(a.due).localeCompare(String(b.due))||aiPriorityWeight(a)-aiPriorityWeight(b));}
function aiDueLabel(dateKey){
 const days=aiDaysBetween(localDayKey(),String(dateKey));
 if(days===0)return 'Сегодня';if(days===1)return 'Завтра';if(days>1)return `Через ${days} ${plural(days,['день','дня','дней'])}`;
 if(days===-1)return 'Вчера';if(days<0)return `${Math.abs(days)} ${plural(Math.abs(days),['день','дня','дней'])} назад`;
 return aiDueDate(dateKey);
}

function aiUpcomingExams(days=45){
 const now=Date.now(),limit=now+days*86400000;
 return (Array.isArray(events)?events:[]).filter(event=>event&&event.type==='Экзамен'&&!event.done&&!Number.isNaN(new Date(event.date).getTime())).filter(event=>{const time=new Date(event.date).getTime();return time>=now&&time<=limit;}).sort((a,b)=>new Date(a.date)-new Date(b.date));
}

function aiUpcomingEvents(days=7){
 const start=dayStartMs(),end=start+days*86400000;
 return (Array.isArray(events)?events:[]).filter(event=>{if(!event||event.done||!event.date)return false;const time=new Date(event.date).getTime();return !Number.isNaN(time)&&time>=start&&time<end;}).sort((a,b)=>new Date(a.date)-new Date(b.date));
}

function aiUpcomingLoad(){
 const list=aiUpcomingEvents(7),byDay=new Map();
 for(const event of list){const key=aiDateKey(new Date(event.date));byDay.set(key,(byDay.get(key)||0)+1);}
 const busiest=Array.from(byDay.entries()).sort((a,b)=>b[1]-a[1])[0]||null;
 const start=dayStartMs(),end=start+7*86400000,today=localDayKey();
 return {
  events:list,total:list.length,
  lessons:list.filter(event=>event.type==='Занятие').length,
  exams:list.filter(event=>event.type==='Экзамен').length,
  notes:list.filter(event=>event.type==='Заметка').length,
  tasksDue:aiOpenTasks().filter(task=>task.due&&task.due>=today&&task.due<=aiDayKeyOffset(7)).length,
  planMinutes:aiCenter.plan.filter(item=>!item.done&&new Date(item.date).getTime()>=start&&new Date(item.date).getTime()<end).reduce((sum,item)=>sum+Number(item.minutes||0),0),
  busiest
 };
}

function aiLoadAdvice(load){
 if(!load.total)return 'На ближайшую неделю событий нет — можно спокойно заняться задачами и подготовкой.';
 if(load.busiest&&load.busiest[1]>=5)return `Пик нагрузки — ${aiDayLabel(load.busiest[0])}: ${load.busiest[1]} ${plural(load.busiest[1],['событие','события','событий'])}. Перенесите часть дел или запланируйте короткие блоки.`;
 if(load.total>=12)return 'Неделя насыщенная. Распределите подготовку по более свободным дням и оставьте время на отдых.';
 if(load.busiest&&load.busiest[1]>=4)return `Обратите внимание на ${aiDayLabel(load.busiest[0])}: ${load.busiest[1]} ${plural(load.busiest[1],['событие','события','событий'])}. Разгрузите день, если возможно.`;
 return 'Нагрузка распределена достаточно равномерно — можно двигаться по плану.';
}

function aiOpenTasksSummaryText(){
 const over=aiOverdueTasks(),dueSoon=aiDueSoonTasks(3),parts=[];
 if(over.length)parts.push(`Просрочено ${over.length} ${plural(over.length,['задача','задачи','задач'])}: ${over.slice(0,3).map(task=>`«${task.title}» (срок ${aiDueDate(task.due)})`).join(', ')}. Начните с самой срочной — отметьте выполнение или перенесите срок.`);
 if(dueSoon.length)parts.push(`В ближайшие 3 дня: ${dueSoon.slice(0,3).map(task=>`«${task.title}» — ${aiDueLabel(task.due).toLowerCase()}`).join('; ')}.`);
 if(!over.length&&!dueSoon.length)parts.push('Просроченных задач и дедлайнов на ближайшие 3 дня нет — отличная работа.');
 const next=aiNextPlanBlock();
 if(next)parts.push(`Ближайший блок подготовки: ${aiDayLabel(localDayKey(new Date(next.date)))} в ${aiTime(next.date)} — «${next.title}».`);
 else if(aiCenter.plan.length===0)parts.push('План подготовки ещё не составлен — нажмите «Составить план» или попросите меня составить план на неделю.');
 return parts.join(' ');
}

/* ---------- Study planning ---------- */

function aiPlanStats(){
 const plan=Array.isArray(aiCenter.plan)?aiCenter.plan:[];
 const total=plan.length,done=plan.filter(item=>item.done).length;
 return {total,done,progress:total?Math.round(done/total*100):0,minutesTotal:plan.reduce((sum,item)=>sum+Number(item.minutes||0),0),minutesDone:plan.filter(item=>item.done).reduce((sum,item)=>sum+Number(item.minutes||0),0)};
}

function aiNextPlanBlock(){
 const now=Date.now();
 const upcoming=aiCenter.plan.filter(item=>!item.done&&new Date(item.date).getTime()>=now).sort((a,b)=>new Date(a.date)-new Date(b.date));
 return upcoming[0]||aiCenter.plan.filter(item=>!item.done).sort((a,b)=>new Date(a.date)-new Date(b.date))[0]||null;
}

function aiWeeklyCapacity(settings=aiCenter.settings){return Math.max(1,Math.min(settings.blocksPerDay*7,Math.round(settings.weeklyHours*60/settings.sessionMinutes)));}

function aiHourOccupied(day,hour,ignoredEventIds=null){
 const weekday=(day.getDay()+6)%7;
 const slotBusy=(Array.isArray(timetableSlots)?timetableSlots:[]).some(slot=>{
  if(Number(slot.day)!==weekday)return false;
  if(typeof slotActiveOnDate==='function'&&!slotActiveOnDate(slot,day))return false;
  const start=Number(slot.hour);if(!Number.isFinite(start))return false;
  const duration=Math.max(60,Number(slot.duration)||60);
  return hour>=start&&hour<start+duration/60;
 });
 if(slotBusy)return true;
 const key=aiDateKey(day);
 return (Array.isArray(events)?events:[]).some(event=>{
  if(!event||event.done||!event.date)return false;
  if(ignoredEventIds&&ignoredEventIds.has(Number(event.id)))return false;
  const date=new Date(event.date);if(Number.isNaN(date.getTime()))return false;
  if(aiDateKey(date)!==key)return false;
  return date.getHours()===hour;
 });
}

function aiBuildPlanUnits(){
 const today=localDayKey(),units=[];let order=0;
 const pushTask=(task,blocks,reason,score)=>{for(let block=1;block<=blocks;block++)units.push({id:`ai-plan-task-${Number(task.id)}-${block}`,key:`task-${task.id}`,type:'task',refId:String(task.id),title:task.title,reason,score:score-block*0.2,order:order++});};
 const used=new Set();
 const over=aiOverdueTasks();
 for(const task of over.slice(0,4)){
  const days=Math.max(1,Math.abs(aiDaysBetween(String(task.due),today)));
  pushTask(task,task.priority==='high'?2:1,`Просрочено на ${days} ${plural(days,['день','дня','дней'])} · срок ${aiDueDate(task.due)}`,100);
  used.add(Number(task.id));
 }
 const open=aiOpenTasks().filter(task=>!used.has(Number(task.id))&&task.due);
 const soon=open.filter(task=>{const days=aiDaysBetween(today,String(task.due));return days>=0&&days<=3;}).sort((a,b)=>String(a.due).localeCompare(String(b.due))||aiPriorityWeight(a)-aiPriorityWeight(b));
 for(const task of soon.slice(0,3)){
  const days=aiDaysBetween(today,String(task.due));
  pushTask(task,task.priority==='high'?2:1,`Срок: ${days===0?'сегодня':days===1?'завтра':`через ${days} ${plural(days,['день','дня','дней'])}`} · ${aiDueDate(task.due)}`,90-days*3);
  used.add(Number(task.id));
 }
 const later=open.filter(task=>{const days=aiDaysBetween(today,String(task.due));return days>3&&days<=7;}).sort((a,b)=>String(a.due).localeCompare(String(b.due))||aiPriorityWeight(a)-aiPriorityWeight(b));
 for(const task of later.slice(0,3)){
  const days=aiDaysBetween(today,String(task.due));
  pushTask(task,task.priority==='high'?2:1,`Срок через ${days} ${plural(days,['день','дня','дней'])} · ${aiDueDate(task.due)}`,72-days);
  used.add(Number(task.id));
 }
 const highNoDue=aiOpenTasks().filter(task=>!used.has(Number(task.id))&&task.priority==='high'&&(!task.due||aiDaysBetween(today,String(task.due))>7)).slice(0,2);
 for(const task of highNoDue){
  pushTask(task,1,task.due?'Высокий приоритет · срок позже':'Высокий приоритет · без срока',55);
  used.add(Number(task.id));
 }
 for(const exam of aiUpcomingExams(45).slice(0,3)){
  const days=Math.max(0,Math.ceil((new Date(exam.date).getTime()-Date.now())/86400000));
  const blocks=days<=7?2:days<=21?3:2;
  const score=days<=7?95:days<=14?84:days<=30?70:62;
  for(let block=1;block<=blocks;block++)units.push({id:`ai-plan-exam-${Number(exam.id)}-${block}`,key:`exam-${exam.id}`,type:'exam',refId:String(exam.id),title:`Экзамен «${exam.title}»`,reason:`Экзамен через ${days} ${plural(days,['день','дня','дней'])} · ${formatDate(exam.date)}`,score:score-block*0.2,order:order++});
 }
 const weak=aiWeakSubjects(aiGradeAnalysis());
 for(const subject of weak){
  const blocks=subject.avg<3.5?2:1,score=subject.avg<3.5?66:52;
  for(let block=1;block<=blocks;block++)units.push({id:`ai-plan-subject-${aiHash(subject.name)}-${block}`,key:`subject-${aiHash(subject.name)}`,type:'subject',refId:subject.name,title:`Повторение: ${subject.name}`,reason:`Средний балл ${aiFmtScore(subject.avg)} · ${subject.count} ${plural(subject.count,['оценка','оценки','оценок'])}`,score:score-block*0.2,order:order++});
 }
 return units;
}

function aiPlanItemLinked(item){
 return Boolean(item.linkedEventId&&events.some(event=>Number(event.id)===Number(item.linkedEventId)));
}

function aiReadPlanSettings(){
 const weekly=aiClamp($('aiWeeklyHours')?.value,1,40,aiCenter.settings.weeklyHours);
 const blocks=Math.round(aiClamp($('aiBlocksPerDay')?.value,1,4,aiCenter.settings.blocksPerDay));
 const minutes=aiPickSessionMinutes($('aiSessionMinutes')?.value??aiCenter.settings.sessionMinutes);
 const start=Math.round(aiClamp($('aiStartHour')?.value,14,19,aiCenter.settings.startHour));
 aiCenter.settings={weeklyHours:aiRoundHalf(weekly),blocksPerDay:blocks,sessionMinutes:minutes,startHour:start};
}

function aiGeneratePlan(){
 aiReadPlanSettings();
 const settings=aiCenter.settings;
 const units=aiBuildPlanUnits();
 const existing=new Map(aiCenter.plan.map(item=>[String(item.id),item]));
 const keptDone=aiCenter.plan.filter(item=>item.done).map(item=>({...item}));
 const keptDoneIds=new Set(keptDone.map(item=>item.id));
 const todoUnits=units.filter(unit=>!keptDoneIds.has(unit.id)).sort((a,b)=>b.score-a.score||a.order-b.order);
 const capacity=aiWeeklyCapacity(settings);
 const scheduled=[],scheduledIds=new Set(),touchedEvents=new Set(),removedEvents=new Set();
 const managedEventIds=new Set();
 for(const previous of existing.values())if(!previous.done&&previous.linkedEventId)managedEventIds.add(Number(previous.linkedEventId));
 if(!todoUnits.length){
  aiCenter.plan=keptDone.sort((a,b)=>new Date(a.date)-new Date(b.date));
  aiPlanNotice=keptDone.length?'Новых задач и экзаменов для планирования нет — выполненные блоки сохранены.':'';
  aiPersist();renderAll();toast(keptDone.length?'Новых задач для плана нет':'Нет задач и экзаменов для планирования');return;
 }
 const now=Date.now();
 for(let offset=0;offset<7&&scheduled.length<capacity;offset++){
  const day=new Date();day.setHours(0,0,0,0);day.setDate(day.getDate()+offset);
  const usedKeys=new Set();let dayCount=0;
  for(let hour=settings.startHour;hour<=22&&dayCount<settings.blocksPerDay&&scheduled.length<capacity;hour++){
   const slot=new Date(day.getFullYear(),day.getMonth(),day.getDate(),hour,0,0);
   if(slot.getTime()<=now)continue;
   if(aiHourOccupied(day,hour,managedEventIds))continue;
   const unit=todoUnits.find(item=>!scheduledIds.has(item.id)&&!usedKeys.has(item.key));
   if(!unit)break;
   const slotIso=slot.toISOString(),previous=existing.get(unit.id);
   const linked=previous?.linkedEventId?events.find(event=>Number(event.id)===Number(previous.linkedEventId)):null;
   let linkedEventId=previous?.linkedEventId||null;
   if(previous?.linkedEventId&&!linked)linkedEventId=null;
   const item={id:unit.id,title:unit.title,date:slotIso,minutes:settings.sessionMinutes,type:unit.type,refId:unit.refId,reason:unit.reason,done:false,createdAt:previous?.createdAt||new Date(now).toISOString(),linkedEventId};
   if(linked){linked.date=slotIso;linked.title=`Подготовка: ${unit.title}`;linked.desc=`${settings.sessionMinutes} мин · ${unit.reason}`;touchedEvents.add(Number(linked.id));}
   scheduled.push(item);scheduledIds.add(unit.id);usedKeys.add(unit.key);dayCount++;
  }
 }
 const next=[...keptDone.filter(item=>!scheduledIds.has(item.id)),...scheduled].sort((a,b)=>new Date(a.date)-new Date(b.date)||String(a.title).localeCompare(String(b.title),'ru'));
 const nextIds=new Set(next.map(item=>item.id));
 for(const previous of existing.values()){
  if(previous.done||nextIds.has(previous.id))continue;
  const linked=previous.linkedEventId?events.find(event=>Number(event.id)===Number(previous.linkedEventId)):null;
  if(linked&&!linked.done&&linked.source==='ai-plan'&&linked.externalKey==='ai-plan:'+previous.id)removedEvents.add(Number(linked.id));
 }
 aiCenter.plan=next;
 const requested=todoUnits.length,placed=scheduled.length;
 if(removedEvents.size)events=events.filter(event=>!removedEvents.has(Number(event.id)));
 aiPlanNotice=placed<requested?`В неделю помещается ${placed} из ${requested} блоков — остальные перенесены на следующую неделю или требуют больше учебных часов.`:'';
 aiPersist();
 if(touchedEvents.size||removedEvents.size)persist();
 log('AI-план',`Составлено блоков: ${placed}${requested>placed?` · не поместилось: ${requested-placed}`:''}${removedEvents.size?` · обновлено событий: ${touchedEvents.size+removedEvents.size}`:''}`);
 renderAll();
 toast(placed?`План готов: ${placed} ${plural(placed,['блок','блока','блоков'])}${requested>placed?' · часть блоков на следующую неделю':''}`:'Не удалось найти свободные часы — измените настройки');
}

function aiApplyPlanToCalendar(){
 let added=0,updated=0;
 for(const item of aiCenter.plan){
  if(item.done)continue;
  const existing=item.linkedEventId?events.find(event=>Number(event.id)===Number(item.linkedEventId)):null;
  const byKey=events.find(event=>event.source==='ai-plan'&&event.externalKey==='ai-plan:'+item.id);
  if(existing)continue;
  if(byKey){
   byKey.date=item.date;byKey.title=`Подготовка: ${item.title}`;byKey.desc=`${item.minutes} мин · ${item.reason||'блок подготовки из AI-центра'}`;byKey.type='Занятие';
   item.linkedEventId=Number(byKey.id);updated++;continue;
  }
  const id=Math.max(0,...events.map(event=>Number(event.id)||0))+1;
  events.push({id,title:`Подготовка: ${item.title}`,type:'Занятие',date:item.date,desc:`${item.minutes} мин · ${item.reason||'блок подготовки из AI-центра'}`,done:false,source:'ai-plan',externalKey:'ai-plan:'+item.id});
  item.linkedEventId=id;added++;
 }
 if(added||updated){persist();log('AI-центр',`Календарь AI-плана: добавлено ${added}${updated?`, обновлено ${updated}`:''}`);}
 aiPersist();
 renderAll();
 toast(added?`В календарь добавлено ${added} ${plural(added,['блок','блока','блоков'])}${updated?` · обновлено ${updated}`:''}`:updated?`Блоки плана синхронизированы с календарём · обновлено ${updated}`:'Все блоки плана уже в календаре');
}

function aiClearPlan(){
 if(!aiCenter.plan.length){toast('План уже пуст');return;}
 if(!confirm('Очистить план подготовки? Блоки, добавленные в календарь, останутся там.'))return;
 aiCenter.plan=[];aiPlanNotice='';
 aiPersist();
 log('AI-план','План подготовки очищен');
 renderAll();
 toast('План очищен · события в календаре сохранены');
}

function aiTogglePlanItem(id){
 const item=aiCenter.plan.find(entry=>String(entry.id)===String(id));if(!item)return;
 item.done=!item.done;
 const linked=item.linkedEventId?events.find(event=>Number(event.id)===Number(item.linkedEventId)):null;
 if(linked){linked.done=item.done;linked.doneAt=item.done?(linked.doneAt||new Date().toISOString()):null;}
 if(linked)persist();
 aiPersist();
 log('AI-план',`${item.done?'Выполнен':'Возвращён'} блок: ${item.title}`);
 renderAll();
 toast(item.done?'Блок подготовки выполнен':'Блок возвращён в план');
}

function aiRemovePlanItem(id){
 const item=aiCenter.plan.find(entry=>String(entry.id)===String(id));if(!item)return;
 aiCenter.plan=aiCenter.plan.filter(entry=>String(entry.id)!==String(id));
 aiPersist();
 log('AI-план',`Блок убран из плана: ${item.title}`);
 renderAll();
 toast(item.linkedEventId?'Блок убран из плана · занятие в календаре осталось':'Блок убран из плана');
}

/* ---------- Personal recommendations ---------- */

function aiRecommendations(){
 const today=localDayKey(),recs=[];
 const over=aiOverdueTasks(),dueSoon=aiDueSoonTasks(3),analysis=aiGradeAnalysis(),weak=aiWeakSubjects(analysis),exams=aiUpcomingExams(14),plan=aiPlanStats(),load=aiUpcomingLoad();
 if(over.length)recs.push({id:'overdue',tone:'danger',icon:'!',title:'Разберитесь с просроченными заданиями',text:`${over.length} ${plural(over.length,['задача','задачи','задач'])} уже с истёкшим сроком. Начните с «${over[0].title}»: отметьте выполнение, перенесите срок на завтра или разбейте на шаги.`,action:{type:'tab',value:'tasks',label:'Открыть просроченные',primary:true}});
 if(dueSoon.length)recs.push({id:'deadlines',tone:'warn',icon:'◷',title:'Ближайшие дедлайны',text:`В течение трёх дней нужно завершить ${dueSoon.length} ${plural(dueSoon.length,['задачу','задачи','задач'])}: ${dueSoon.slice(0,2).map(task=>`«${task.title}» — ${aiDueLabel(task.due).toLowerCase()}`).join('; ')}. Выделите под них отдельные блоки.`,action:{type:'tab',value:'tasks',label:'Посмотреть сроки'}});
 if(exams.length){const exam=exams[0],days=Math.max(0,Math.ceil((new Date(exam.date).getTime()-Date.now())/86400000));recs.push({id:'exam-soon',tone:'exam',icon:'★',title:`Скоро экзамен: ${exam.title}`,text:`До экзамена ${days} ${plural(days,['день','дня','дней'])}. AI-центр добавит в план 2–3 блока подготовки с учётом свободных часов.`,action:{type:'generate-plan',label:'Составить план'}});}
 for(const subject of weak)recs.push({id:`weak-${aiHash(subject.name)}`,tone:subject.avg<3.5?'danger':'warn',icon:'★',title:`Подтяните предмет «${subject.name}»`,text:`Средний балл — ${aiFmtScore(subject.avg)} по ${subject.count} ${plural(subject.count,['оценке','оценкам','оценкам'])}.${subject.avg<3.5?' Это ниже безопасного уровня.':''} Запланируйте повторение сложных тем и разберите ошибки.`,action:{type:'generate-plan',label:'Добавить в план'}});
 if(!plan.total){const candidates=aiBuildPlanUnits().length;if(candidates)recs.push({id:'no-plan',tone:'warn',icon:'✦',title:'Составьте план подготовки',text:`AI-центр видит ${candidates} ${plural(candidates,['учебный блок','учебных блока','учебных блоков'])} с учётом сроков, экзаменов и слабых предметов. Распределите их по свободным часам недели.`,action:{type:'generate-plan',label:'Составить план',primary:true}});}
 else{
  const pastUndone=aiCenter.plan.filter(item=>!item.done&&new Date(item.date).getTime()<Date.now());
  const remaining=plan.total-plan.done;
  if(pastUndone.length)recs.push({id:'plan-overdue',tone:'danger',icon:'▷',title:'Часть блоков плана уже прошла',text:`${pastUndone.length} ${plural(pastUndone.length,['блок','блока','блоков'])} подготовки остались невыполненными. Отметьте их, перенесите или пересоберите план.`,action:{type:'tab',value:'plan',label:'Открыть план'}});
  else if(remaining>0)recs.push({id:'plan-in-progress',tone:'warn',icon:'▷',title:'Продолжайте план подготовки',text:`В плане осталось ${remaining} ${plural(remaining,['блок','блока','блоков'])}. Ближайший: ${aiNextPlanBlock()?`«${aiNextPlanBlock().title}» в ${aiTime(aiNextPlanBlock().date)}`:'—'}.`,action:{type:'tab',value:'plan',label:'Открыть план'}});
 }
 const user=aiCurrentUser(),status=aiJournalStatus();
 if(!user)recs.push({id:'journal-disconnected',tone:'warn',icon:'◈',title:'Подключите журнал TOP Academy',text:'Войдите в аккаунт Student Diary Pro и подключите журнал — AI-центр автоматически получит оценки, задания и расписание для анализа и планирования.',action:{type:'tab',value:'journal',label:'Открыть журнал'}});
 else if(status&&status.configured!==false){
  const connected=Boolean(status.connected&&status.lastStatus!=='reauth');
  if(!connected)recs.push({id:'journal-disconnected',tone:'warn',icon:'◈',title:'Журнал TOP Academy не подключён',text:status.lastStatus==='reauth'?'Сессия журнала истекла. Войдите в журнал заново в разделе «Журнал TOP», чтобы восстановить автоматическую синхронизацию.':'Подключите журнал, чтобы AI-центр получал актуальные оценки, задачи и расписание автоматически.',action:{type:'tab',value:'journal',label:'Открыть журнал'}});
  else{
   const last=status.lastSyncAt?new Date(status.lastSyncAt).getTime():0;
   if(status.lastStatus==='error')recs.push({id:'journal-error',tone:'danger',icon:'◈',title:'Последняя синхронизация журнала не удалась',text:status.lastError?`Ошибка: ${status.lastError}. Попробуйте синхронизировать журнал ещё раз.`:'Откройте раздел «Журнал TOP» и повторите синхронизацию.',action:{type:'journal-sync',label:'Синхронизировать журнал'}});
   else if(!last||Date.now()-last>24*60*60*1000)recs.push({id:'journal-stale',tone:'warn',icon:'◈',title:'Данные журнала устарели',text:last?`Последняя синхронизация была ${taFormatTime(status.lastSyncAt)}. Обновите данные, чтобы оценки и сроки были актуальными.`:'Журнал подключён, но данные ещё не загружены. Запустите синхронизацию.',action:{type:'journal-sync',label:'Синхронизировать журнал'}});
  }
 }
 if(load.busiest&&load.busiest[1]>=4)recs.push({id:'load-peak',tone:'warn',icon:'▥',title:`Насыщенный день: ${aiDayLabel(load.busiest[0])}`,text:`${aiLoadAdvice(load)} Задач со сроком на неделе: ${load.tasksDue}.`,action:{type:'tab',value:'plan',label:'Открыть план'}});
 else if(load.total>=12)recs.push({id:'load-heavy',tone:'warn',icon:'▥',title:'Неделя получается насыщенной',text:`${aiLoadAdvice(load)} Блоков подготовки в плане: ${load.planMinutes} мин.`,action:{type:'tab',value:'plan',label:'Открыть план'}});
 if(analysis.trend&&analysis.trend.diff<-0.15)recs.push({id:'trend-down',tone:'danger',icon:'↘',title:'Средний балл снижается',text:`За последние ${analysis.trend.window} оценок средний балл снизился на ${analysis.trend.diff.toFixed(2).replace('.',',')}. Стоит вернуться к повторению слабых тем и разобрать ошибки.`,action:{type:'tab',value:'grades',label:'Открыть оценки'}});
 if(analysis.trend&&analysis.trend.diff>0.15)recs.push({id:'trend-up',tone:'good',icon:'↗',title:'Оценки растут',text:`Средний балл за последние ${analysis.trend.window} оценок вырос на +${analysis.trend.diff.toFixed(2).replace('.',',')}. Сохраняйте текущий подход к подготовке.`,action:{type:'tab',value:'grades',label:'Открыть оценки'}});
 if(!events.length&&!tasks.length&&!grades.length&&!aiCenter.plan.length)recs.push({id:'start',tone:'',icon:'＋',title:'Начните вести учёбу в AI-центре',text:'Добавьте первую задачу или оценку — AI-центр начнёт следить за сроками, анализировать успеваемость и предлагать план подготовки.',action:{type:'add-task',label:'Добавить задачу',primary:true}});
 if(!recs.length)recs.push({id:'positive',tone:'good',icon:'✓',title:'Учебная ситуация под контролем',text:'Просроченных задач и срочных дедлайнов нет, оценки стабильны, данные журнала актуальны. Хороший момент, чтобы поработать над целями семестра или отдохнуть.',action:{type:'tab',value:'overview',label:'К обзору'}});
 return recs;
}

/* ---------- Readiness and priorities ---------- */

function aiReadiness(analysis,over,dueSoon){
 const parts=[];
 if(analysis.avg!==null)parts.push({key:'academic',label:'Средний балл',weight:50,score:aiClamp((analysis.avg-2)/3*100,0,100),detail:aiFmtScore(analysis.avg)});
 const open=aiOpenTasks();
 if(analysis.count||open.length||events.length||aiCenter.plan.length){
  let score=100-Math.min(60,over.length*20)-Math.min(24,dueSoon.length*8)-Math.min(12,open.filter(task=>task.priority==='high').length*4);
  score=aiClamp(score,0,100);
  parts.push({key:'tasks',label:'Сроки и задачи',weight:30,score,detail:over.length?`${over.length} просрочено`:`${open.length} в работе`});
 }
 const stats=aiPlanStats();
 if(aiCenter.plan.length)parts.push({key:'plan',label:'План подготовки',weight:10,score:aiClamp(stats.total?stats.done/stats.total*100:0,0,100),detail:`${stats.done} из ${stats.total} блоков`});
 else if(aiBuildPlanUnits().length)parts.push({key:'plan',label:'План подготовки',weight:10,score:30,detail:'план не составлен'});
 else if(parts.length)parts.push({key:'plan',label:'План подготовки',weight:10,score:100,detail:'срочных блоков нет'});
 if(analysis.trend!==null)parts.push({key:'trend',label:'Динамика оценок',weight:10,score:aiClamp(50+analysis.trend.diff*25,0,100),detail:`${analysis.trend.diff>0?'+':''}${analysis.trend.diff.toFixed(2).replace('.',',')}`});
 if(!parts.length)return {score:null,label:'Данных пока мало',hint:'Добавьте задачи, оценки или подключите журнал TOP Academy — AI-центр построит персональную картину готовности.',parts:[]};
 const weighted=parts.reduce((sum,part)=>sum+part.score*part.weight,0),weights=parts.reduce((sum,part)=>sum+part.weight,0);
 const score=Math.round(weighted/weights);
 const label=score>=80?'Отличная готовность':score>=60?'Хорошая готовность':score>=40?'Стоит подтянуть':'Нужно внимание';
 const hint=score>=80?'Учебная ситуация под контролем: сроки, оценки и подготовка сбалансированы. Поддерживайте ритм и не забывайте про отдых.':score>=60?'Хорошая база. Закройте ближайшие дедлайны и один-два слабых предмета — готовность заметно вырастет.':score>=40?'Есть зоны, которым нужно внимание. Начните с просроченных задач и составьте план на неделю.':'Сейчас нагрузка выше привычной. Выберите 1–2 приоритета, перенесите нереалистичные сроки и разбейте подготовку на короткие блоки.';
 return {score,label,hint,parts};
}

function aiPriorities(){
 const list=[],today=localDayKey();
 for(const task of aiOverdueTasks().slice(0,2)){
  const days=Math.max(1,Math.abs(aiDaysBetween(String(task.due),today)));
  list.push({icon:'!',tone:'danger',title:task.title,meta:`Просрочено на ${days} ${plural(days,['день','дня','дней'])} · срок ${aiDueDate(task.due)}`,tab:'tasks'});
 }
 if(list.length<4)for(const task of aiDueSoonTasks(3).slice(0,2))list.push({icon:'◷',tone:'warn',title:task.title,meta:`${aiDueLabel(task.due)} · срок ${aiDueDate(task.due)}`,tab:'tasks'});
 if(list.length<4){const exam=aiUpcomingExams(14)[0];if(exam){const days=Math.max(0,Math.ceil((new Date(exam.date).getTime()-Date.now())/86400000));list.push({icon:'★',tone:'exam',title:exam.title,meta:`Экзамен через ${days} ${plural(days,['день','дня','дней'])} · ${formatDate(exam.date)}`,tab:'plan'});}}
 if(list.length<4){const weak=aiWeakSubjects()[0];if(weak)list.push({icon:'↗',tone:'warn',title:`Подтянуть: ${weak.name}`,meta:`Средний балл ${aiFmtScore(weak.avg)} · ${weak.count} ${plural(weak.count,['оценка','оценки','оценок'])}`,tab:'grades'});}
 if(list.length<4){const next=aiNextPlanBlock();if(next){const past=new Date(next.date).getTime()<Date.now();list.push({icon:'▷',tone:past?'danger':'exam',title:next.title,meta:`${past?'Пропущен блок':'Блок подготовки'} · ${aiDayLabel(localDayKey(new Date(next.date)))} в ${aiTime(next.date)}`,tab:'plan'});}}
 return list.slice(0,4);
}

/* ---------- Rendering ---------- */

function aiRenderTabs(){
 document.querySelectorAll('#aiCenterSection .ai-tab').forEach(tab=>{const active=tab.dataset.aiTab===aiActiveTab;tab.classList.toggle('active',active);tab.setAttribute('aria-selected',active?'true':'false');tab.tabIndex=active?0:-1;});
 document.querySelectorAll('#aiCenterSection .ai-panel').forEach(panel=>{panel.hidden=panel.dataset.aiPanel!==aiActiveTab;});
}

function aiRenderCloudBadge(){
 const badge=$('aiCloudBadge');if(!badge)return;
 const user=aiCurrentUser(),busy=typeof s9SyncBusy!=='undefined'&&s9SyncBusy;
 const text=!user?'Локальный режим':busy?'Данные синхронизируются':'Облако подключено';
 badge.className='analytics-live'+(user?(busy?' is-syncing':''):' is-local');
 badge.innerHTML=`<i></i> ${text}`;
}

function aiSyncSettingsInputs(){
 const map=[['aiWeeklyHours',aiCenter.settings.weeklyHours],['aiBlocksPerDay',aiCenter.settings.blocksPerDay],['aiSessionMinutes',aiCenter.settings.sessionMinutes],['aiStartHour',aiCenter.settings.startHour]];
 for(const [id,value] of map){
  const el=$(id);if(!el||document.activeElement===el)continue;
  if(String(el.value)!==String(value))el.value=value;
 }
}

function aiRenderOverview(){
 const host=$('aiPanelOverview');if(!host)return;
 const analysis=aiGradeAnalysis(),over=aiOverdueTasks(),dueSoon=aiDueSoonTasks(3),stats=aiPlanStats();
 const readiness=aiReadiness(analysis,over,dueSoon),priorities=aiPriorities(),load=aiUpcomingLoad();
 const hasAny=Boolean(events.length||tasks.length||grades.length||aiCenter.plan.length);
 const ringColor=readiness.score===null?'var(--primary)':readiness.score>=75?'#35c99a':readiness.score>=50?'#f5b94c':'#ff6b7d';
 const kpis=[
  {label:'Средний балл',value:analysis.avg!==null?aiFmtScore(analysis.avg):'—',hint:analysis.count?`${analysis.count} ${plural(analysis.count,['оценка','оценки','оценок'])}${analysis.trend?` · ${analysis.trend.diff>0?'+':''}${analysis.trend.diff.toFixed(2).replace('.',',')}`:''}`:'оценок пока нет',tone:analysis.avg===null?'':analysis.avg>=4.5?'good':analysis.avg<3.5?'danger':''},
  {label:'Просрочено',value:String(over.length),hint:over.length?'Автоматически найдено по срокам':'Просроченных заданий нет',tone:over.length?'danger':'good'},
  {label:'Дедлайны ≤ 3 дней',value:String(dueSoon.length),hint:dueSoon.length?'Ближайшие сроки по задачам':'Срочных сроков нет',tone:dueSoon.length?'warn':'good'},
  {label:'План подготовки',value:stats.total?`${stats.done}/${stats.total}`:'—',hint:stats.total?`${stats.progress}% выполнено · ${stats.minutesTotal} мин`:'план ещё не составлен',tone:stats.total&&stats.progress>=100?'good':stats.total?'':'warn'}
 ];
 const kpiHtml=kpis.map(kpi=>`<article class="ai-kpi ${kpi.tone}"><span>${escapeHTML(kpi.label)}</span><b>${escapeHTML(kpi.value)}</b><small>${escapeHTML(kpi.hint)}</small></article>`).join('');
 const partsHtml=readiness.parts.map(part=>`<div class="ai-breakdown-row"><div class="ai-breakdown-label"><span>${escapeHTML(part.label)}</span><b>${escapeHTML(part.detail)}</b></div><div class="ai-meter ${part.score>=70?'':part.score>=45?'warn':'danger'}"><i style="width:${Math.max(0,Math.min(100,Math.round(part.score)))}%"></i></div></div>`).join('');
 const priorityHtml=priorities.length?`<div class="ai-priority-list">${priorities.map(priority=>`<button class="ai-priority ${priority.tone}" type="button" data-ai-goto="${priority.tab}"><span class="ai-priority-icon">${priority.icon}</span><span class="ai-priority-body"><b>${escapeHTML(priority.title)}</b><small>${escapeHTML(priority.meta)}</small></span><span class="ai-priority-arrow">→</span></button>`).join('')}</div>`:`<div class="ai-empty"><b>Срочных дел нет</b>${stats.total?'План подготовки составлен — двигайтесь по блокам в удобном темпе.':'Добавьте задачи или составьте план, чтобы увидеть фокус на ближайшие дни.'}</div>`;
 const loadHtml=[['Событий за 7 дней',load.total],['Занятий',load.lessons],['Экзаменов',load.exams],['Задач со сроком',load.tasksDue]].map(([label,value])=>`<div class="ai-load-item"><span>${escapeHTML(label)}</span><b>${value}</b></div>`).join('')+`<div class="ai-load-item"><span>Блоков подготовки</span><b>${stats.total?`${load.planMinutes} мин`:'—'}</b></div>`;
 const busiest=`<p class="ai-muted">${escapeHTML(aiLoadAdvice(load))}</p>`;
 const onboarding=!hasAny?`<div class="ai-onboarding"><b>AI-центр готов к работе</b>Добавьте задачу или оценку либо подключите журнал TOP Academy — рекомендации и план появятся автоматически.<div class="ai-empty-actions"><button class="btn primary" type="button" data-ai-action="add-task">＋ Добавить задачу</button><button class="btn" type="button" data-ai-goto="journal">Подключить журнал</button></div></div>`:'';
 host.innerHTML=`<div class="ai-overview-grid">
  <article class="ai-card ai-readiness"><div class="ai-card-head"><div><span class="ai-eyebrow">ИНДЕКС ГОТОВНОСТИ</span><h3>${escapeHTML(readiness.label)}</h3></div><span class="ai-pill ${readiness.score===null?'':readiness.score>=75?'good':readiness.score>=50?'warn':'danger'}">${readiness.score===null?'Нет данных':`${readiness.score} / 100`}</span></div>
  <div class="ai-readiness-body"><div class="ai-ring" style="--ai-score:${readiness.score??0};--ai-ring-color:${ringColor}" role="img" aria-label="Индекс готовности ${readiness.score===null?'пока не рассчитан':`${readiness.score} из 100`}"><div><b>${readiness.score??'—'}</b><small>${readiness.score===null?'мало данных':'из 100'}</small></div></div><div class="ai-breakdown">${partsHtml||'<div class="ai-subject-empty">Показатели появятся после первых записей.</div>'}</div></div>
  <p class="ai-muted">${escapeHTML(readiness.hint)}</p></article>
  <div class="ai-kpis">${kpiHtml}</div>
 </div>
 <div class="ai-overview-grid ai-overview-lower">
  <article class="ai-card"><div class="ai-card-head"><div><span class="ai-eyebrow">ФОКУС</span><h3>Что важно сейчас</h3></div><button class="btn ai-link-btn" type="button" data-ai-goto="recommendations">Все рекомендации</button></div>${priorityHtml}</article>
  <article class="ai-card"><div class="ai-card-head"><div><span class="ai-eyebrow">НАГРУЗКА</span><h3>Ближайшие 7 дней</h3></div><button class="btn ai-link-btn" type="button" data-ai-goto="plan">План</button></div><div class="ai-load-grid">${loadHtml}</div>${busiest}${onboarding}</article>
 </div>`;
}

function aiRenderGradesTab(){
 const host=$('aiPanelGrades');if(!host)return;
 const analysis=aiGradeAnalysis();
 if(!analysis.count){
  host.innerHTML=`<div class="ai-card"><div class="ai-empty ai-empty-lg"><div class="ai-empty-icon">★</div><b>Оценок пока нет</b>Добавьте оценки вручную или синхронизируйте журнал TOP Academy — AI-центр посчитает средний балл, динамику и слабые предметы.<div class="ai-empty-actions"><button class="btn primary" type="button" data-ai-action="add-grade">＋ Добавить оценку</button><button class="btn" type="button" data-ai-goto="journal">Подключить журнал</button></div></div></div>`;
  return;
 }
 const avgTone=analysis.avg>=4.5?'good':analysis.avg<3.5?'danger':'';
 const trend=analysis.trend;
 const trendLabel=!trend?'Мало данных':trend.diff>0.15?'Растёт':trend.diff<-0.15?'Снижается':'Стабильна';
 const trendTone=!trend?'':trend.diff>0.15?'good':trend.diff<-0.15?'danger':'warn';
 const trendDetail=trend?`Последние ${trend.window}: ${aiFmtScore(trend.recentAvg)} · ранее: ${aiFmtScore(trend.previousAvg)}`:'Нужно минимум 4 оценки';
 const last=analysis.sorted.slice(-12);
 const bars=last.map(grade=>{
  const color=grade.score>=4.5?'#35c99a':grade.score>=3.5?'#8175e8':grade.score>=3?'#f5b94c':'#ff6b7d';
  const height=Math.max(8,Math.round(grade.score/5*100));
  return `<div class="ai-bar-item" title="${escapeHTML(grade.subject)}: ${grade.score}${grade.date?` · ${escapeHTML(String(grade.date))}`:''}"><span class="ai-bar-value">${grade.score}</span><div class="ai-bar-track"><i style="height:${height}%;background:${color}"></i></div><small>${escapeHTML(aiShortDate(grade.date))}</small></div>`;
 }).join('');
 const strong=analysis.strongest.map(subject=>`<div class="ai-subject-row"><span>${safeText(subject.name)}</span><b class="${subject.avg>=4.5?'good':subject.avg>=3.5?'':'warn'}">${aiFmtScore(subject.avg)}</b></div>`).join('');
 const weakest=analysis.weakest.map(subject=>`<div class="ai-subject-row"><span>${safeText(subject.name)}</span><b class="${subject.avg<3.5?'danger':subject.avg<4?'warn':''}">${aiFmtScore(subject.avg)}</b></div>`).join('');
 host.innerHTML=`<div class="ai-grade-top">
  <article class="ai-grade-stat"><span>Средний балл</span><b class="${avgTone}">${aiFmtScore(analysis.avg)}</b><small>${analysis.count} ${plural(analysis.count,['оценка','оценки','оценок'])} · ${analysis.subjects.length} ${plural(analysis.subjects.length,['предмет','предмета','предметов'])}</small></article>
  <article class="ai-grade-stat"><span>Динамика</span><b class="${trendTone}">${trendLabel}</b><small>${escapeHTML(trendDetail)}</small></article>
  <article class="ai-grade-stat"><span>Зона роста</span><b class="${aiWeakSubjects(analysis).length?'warn':'good'}">${aiWeakSubjects(analysis).length?aiWeakSubjects(analysis).map(subject=>aiFmtScore(subject.avg)).join(' · '):'Нет'}</b><small>${aiWeakSubjects(analysis).length?'предметы со средним баллом ниже 4,0':'слабых предметов не найдено'}</small></article>
 </div>
 <div class="ai-grade-grid">
  <article class="ai-card"><div class="ai-card-head"><div><span class="ai-eyebrow">ПОСЛЕДНИЕ ОЦЕНКИ</span><h3>Динамика по работам</h3></div><span class="ai-pill">${last.length} из ${analysis.count}</span></div><div class="ai-bars" role="img" aria-label="Последние оценки по предметам">${bars}</div><p class="ai-muted">Высота столбца — оценка по пятибалльной шкале. Наведите курсор, чтобы увидеть предмет и дату.</p></article>
  <article class="ai-card"><div class="ai-card-head"><div><span class="ai-eyebrow">ПО ПРЕДМЕТАМ</span><h3>Сильные стороны и зона роста</h3></div></div><div class="ai-subject-columns"><div><h4>Лучшие</h4><div class="ai-subject-list">${strong||'<div class="ai-subject-empty">Недостаточно данных</div>'}</div></div><div><h4>Требуют внимания</h4><div class="ai-subject-list">${weakest||'<div class="ai-subject-empty">Недостаточно данных</div>'}</div></div></div></article>
 </div>
 <div class="ai-insight">${escapeHTML(aiGradeInsight(analysis))}</div>`;
}

function aiTaskRow(task,overdue=false){
 const today=localDayKey(),days=overdue&&task.due?Math.max(1,Math.abs(aiDaysBetween(String(task.due),today))):0;
 const dueText=overdue?`Просрочено${days?` на ${days} ${plural(days,['день','дня','дней'])}`:''}`:(task.due?aiDueLabel(task.due):'Без срока');
 const high=task.priority==='high'?'<span class="ai-mini-tag">Важно</span>':'';
 const subject=String(task.subject||'').trim(),progress=taskProgress(task);
 const description=task.desc?`<small>${safeText(String(task.desc).slice(0,160))}${String(task.desc).length>160?'…':''}</small>`:'';
 return `<div class="ai-task-row${overdue?' is-overdue':''}">
  <div class="ai-task-main"><b>${safeText(task.title)}${high}</b>${subject?`<span class="task-subject">${safeText(subject)}</span>`:''}${progress.total?`<small>Этапы: ${progress.done}/${progress.total}</small>`:''}${description}</div>
  <span class="ai-task-due">${escapeHTML(dueText)}</span>
  <div class="ai-task-row-actions">
   <button type="button" data-ai-task-done="${Number(task.id)}" title="Отметить выполненной" aria-label="Отметить задачу выполненной">✓</button>
   <button type="button" data-ai-task-tomorrow="${Number(task.id)}" title="Перенести срок на завтра" aria-label="Перенести срок на завтра">→</button>
   <button type="button" data-ai-task-edit="${Number(task.id)}" title="Редактировать задачу" aria-label="Редактировать задачу">✎</button>
   <button type="button" data-ai-task-detail="${Number(task.id)}" title="Этапы и вложения" aria-label="Этапы и вложения">☰</button>
  </div>
 </div>`;
}

function aiTaskSubjectList(){const set=new Set();(Array.isArray(tasks)?tasks:[]).forEach(task=>{const subject=String(task.subject||'').trim();if(subject)set.add(subject);});return Array.from(set).sort((a,b)=>a.localeCompare(b,'ru'));}

function aiRenderTasksTab(){
 const host=$('aiPanelTasks');if(!host)return;
 const subjects=aiTaskSubjectList();
 if(aiTaskSubjectFilter&&!subjects.includes(aiTaskSubjectFilter))aiTaskSubjectFilter='';
 const matches=task=>!aiTaskSubjectFilter||String(task.subject||'').trim()===aiTaskSubjectFilter;
 const over=aiOverdueTasks().filter(matches),upcoming=aiUpcomingDeadlines(7).filter(matches),open=aiOpenTasks().filter(matches),done=(Array.isArray(tasks)?tasks:[]).filter(task=>task.status==='done'&&matches(task)).length;
 const filterNote=aiTaskSubjectFilter?`Показаны задачи по предмету «${escapeHTML(aiTaskSubjectFilter)}»`:'Все предметы';
 host.innerHTML=`<div class="ai-task-toolbar"><label class="ai-field ai-task-subject-select"><span>Предмет</span><select class="field" id="aiTaskSubjectFilter"><option value="">Все предметы</option>${subjects.map(subject=>`<option value="${escapeHTML(subject)}"${subject===aiTaskSubjectFilter?' selected':''}>${escapeHTML(subject)}</option>`).join('')}</select></label><span class="ai-muted">${filterNote}</span><button class="btn" type="button" data-ai-action="open-archive">Архив выполненных</button></div>
 <div class="ai-task-stats">
  <div class="ai-task-stat ${over.length?'danger':''}"><span>Просрочено</span><b>${over.length}</b></div>
  <div class="ai-task-stat"><span>Срок в 7 дней</span><b>${upcoming.length}</b></div>
  <div class="ai-task-stat"><span>Открыто всего</span><b>${open.length}</b></div>
  <div class="ai-task-stat"><span>Выполнено</span><b>${done}</b></div>
 </div>
 <article class="ai-card ai-overdue-card${over.length?' has-overdue':''}"><div class="ai-card-head"><div><span class="ai-eyebrow">АВТОКОНТРОЛЬ СРОКОВ</span><h3>Просроченные задания</h3></div><span class="ai-pill ${over.length?'danger':'good'}">${over.length}</span></div>
  <p class="ai-muted">AI-центр автоматически проверяет сроки при каждом обновлении, после синхронизации журнала и при смене дня. Просроченные задачи также попадают в уведомления.</p>
  ${over.length?`<div class="ai-task-list">${over.map(task=>aiTaskRow(task,true)).join('')}</div>`:'<div class="ai-empty" style="margin-top:12px">Просроченных заданий нет — так держать. Новые просрочки появятся здесь автоматически.</div>'}
 </article>
 <article class="ai-card"><div class="ai-card-head"><div><span class="ai-eyebrow">БЛИЖАЙШИЕ СРОКИ</span><h3>Следующие 7 дней</h3></div><span class="ai-pill">${upcoming.length}</span></div>
  ${upcoming.length?`<div class="ai-task-list">${upcoming.map(task=>aiTaskRow(task,false)).join('')}</div>`:'<div class="ai-empty" style="margin-top:12px"><b>На неделю сроков нет</b>Добавьте задачи со сроками — AI-центр напомнит о них и предложит план подготовки.</div>'}
 </article>
 <div class="ai-task-actions"><button class="btn" type="button" data-ai-jump="tasksSection">Открыть все задачи</button><button class="btn primary" type="button" data-ai-action="add-task">＋ Добавить задачу</button></div>`;
}

function aiPlanItemHTML(item){
 const linked=aiPlanItemLinked(item);
 return `<div class="ai-plan-item${item.done?' is-done':''}">
  <button type="button" class="ai-plan-check" data-ai-plan-toggle="${escapeHTML(item.id)}" aria-pressed="${item.done?'true':'false'}" aria-label="${item.done?'Вернуть блок в работу':'Отметить блок выполненным'}">${item.done?'✓':''}</button>
  <span class="ai-plan-time">${aiTime(item.date)}</span>
  <div class="ai-plan-info"><b>${safeText(item.title)}</b><small>${escapeHTML(item.reason||'Блок подготовки из AI-центра')}${linked?' · в календаре':''}</small></div>
  <span class="ai-plan-min">${Number(item.minutes)||45} мин</span>
  <button type="button" class="ai-plan-remove" data-ai-plan-remove="${escapeHTML(item.id)}" title="Убрать блок из плана" aria-label="Убрать блок из плана">×</button>
 </div>`;
}

function aiRenderPlan(){
 const host=$('aiPlanList');if(!host)return;
 const stats=aiPlanStats();
 const meta=$('aiPlanMeta'),progress=$('aiPlanProgress'),apply=$('aiApplyPlan'),clear=$('aiClearPlan');
 if(progress){progress.textContent=stats.total?`${stats.progress}%`:'0%';progress.className=`ai-pill ${stats.total&&stats.progress>=100?'good':stats.total?'':'warn'}`;}
 if(meta){let text=stats.total?`Блоков: ${stats.total} · выполнено ${stats.done} · общая нагрузка ${stats.minutesTotal} мин.`:'План ещё не составлен. Нажмите «Составить план» — AI-центр распределит подготовку по свободным часам.';if(aiPlanNotice)text+=` ${aiPlanNotice}`;meta.textContent=text;}
 if(apply)apply.disabled=!aiCenter.plan.some(item=>!item.done&&!aiPlanItemLinked(item));
 if(clear)clear.disabled=!aiCenter.plan.length;
 if(!aiCenter.plan.length){host.innerHTML='<div class="ai-empty"><b>План пока пуст</b>Задачи с близкими сроками, экзамены и слабые предметы автоматически попадут в расписание подготовки.</div>';return;}
 const groups=new Map();
 for(const item of aiCenter.plan.slice().sort((a,b)=>new Date(a.date)-new Date(b.date))){const key=localDayKey(new Date(item.date));if(!groups.has(key))groups.set(key,[]);groups.get(key).push(item);}
 host.innerHTML=Array.from(groups.entries()).map(([key,items])=>`<div class="ai-plan-day"><div class="ai-plan-day-head"><b>${escapeHTML(aiDayLabel(key))}</b><span>${items.length} ${plural(items.length,['блок','блока','блоков'])} · ${items.reduce((sum,item)=>sum+Number(item.minutes||0),0)} мин</span></div>${items.map(aiPlanItemHTML).join('')}</div>`).join('');
}

function aiRenderRecommendations(){
 const host=$('aiRecommendations');if(!host)return;
 const all=aiRecommendations(),hiddenCount=aiCenter.dismissed.length;
 const visible=all.filter(rec=>!aiCenter.dismissed.includes(rec.id));
 aiVisibleRecommendations=visible;
 const restore=$('aiRestoreRecommendations');if(restore)restore.hidden=!hiddenCount;
 if(!visible.length){
  host.innerHTML=hiddenCount?`<div class="ai-empty"><b>Все рекомендации скрыты</b>Верните скрытые советы, чтобы снова видеть персональные подсказки.<div class="ai-empty-actions"><button class="btn" type="button" data-ai-restore-recs>Вернуть рекомендации</button></div></div>`:'<div class="ai-empty"><b>Пока всё спокойно</b>Новых персональных рекомендаций нет — AI-центр продолжает следить за сроками и оценками.</div>';
  return;
 }
 host.innerHTML=visible.map(rec=>`<article class="ai-rec ${rec.tone||''}" data-ai-rec-id="${escapeHTML(rec.id)}"><span class="ai-rec-icon">${escapeHTML(rec.icon||'✦')}</span><div class="ai-rec-body"><b>${escapeHTML(rec.title)}</b><p>${escapeHTML(rec.text)}</p><div class="ai-rec-actions"><button class="btn ${rec.action?.primary?'primary':''}" type="button" data-ai-rec-act="${escapeHTML(rec.action?.type||'')}" data-ai-rec-value="${escapeHTML(rec.action?.value||'')}">${escapeHTML(rec.action?.label||'Открыть')}</button></div></div><button type="button" class="ai-rec-dismiss" data-ai-rec-dismiss="${escapeHTML(rec.id)}" title="Скрыть рекомендацию" aria-label="Скрыть рекомендацию">×</button></article>`).join('');
}

function aiRenderJournal(){
 const host=$('aiJournal');if(!host)return;
 const user=aiCurrentUser(),status=aiJournalStatus(),busy=typeof taBusy!=='undefined'&&taBusy;
 if(!user){
  host.innerHTML=`<div class="ai-card"><div class="ai-empty ai-empty-lg"><div class="ai-empty-icon">◈</div><b>Журнал TOP Academy</b>Войдите в аккаунт Student Diary Pro, чтобы подключить журнал. AI-центр автоматически использует оценки, задачи и расписание из журнала для анализа и планирования.<div class="ai-empty-actions"><button class="btn primary" type="button" data-ai-jump="accountSection">Войти в аккаунт</button><button class="btn" type="button" data-ai-goto="chat">Спросить ИИ</button></div></div></div>`;
  return;
 }
 if(!status){
  host.innerHTML='<div class="ai-card"><div class="ai-empty"><b>Проверяем журнал TOP Academy…</b>Загружаем состояние интеграции. Это займёт несколько секунд.</div></div>';
  return;
 }
 if(status.configured===false){
  host.innerHTML='<div class="ai-card"><div class="ai-empty"><b>Интеграция с журналом не настроена</b>На сервере не заданы параметры подключения к TOP Academy. Обратитесь к администратору или попробуйте позже.</div></div>';
  return;
 }
 const connected=Boolean(status.connected&&status.lastStatus!=='reauth');
 const when=taFormatTime(status.lastSyncAt);
 const counts=status.summary?.counts||null,warnings=Array.isArray(status.summary?.warnings)?status.summary.warnings:[];
 const localSummary=`<p class="ai-journal-ai">Сейчас в AI-анализе: <b>${grades.length}</b> ${plural(grades.length,['оценка','оценки','оценок'])}, <b>${tasks.length}</b> ${plural(tasks.length,['задача','задачи','задач'])} и <b>${events.length}</b> ${plural(events.length,['событие','события','событий'])} календаря.</p>`;
 if(connected){
  const countItems=counts?[['Проведено занятий',counts.lessonsCompleted],['Предстоит занятий',counts.lessonsUpcoming],['Экзамены',counts.exams],['Активные задания',counts.tasks],['Оценки',counts.grades],['В архиве проверено',counts.checkedArchived||0]].map(([label,value])=>`<div class="ai-journal-count"><span>${escapeHTML(label)}</span><b>${Number(value)||0}</b></div>`).join(''):'';
  const errorBlock=status.lastStatus==='error'?`<div class="ai-journal-warning error">Последняя синхронизация не удалась${status.lastError?`: ${escapeHTML(status.lastError)}`:''}.</div>`:'';
  const warningBlock=warnings.map(warning=>`<div class="ai-journal-warning">! ${escapeHTML(warning)}</div>`).join('');
  host.innerHTML=`<div class="ai-journal-top">
   <article class="ai-card"><div class="ai-card-head"><div><span class="ai-eyebrow">ИНТЕГРАЦИЯ TOP ACADEMY</span><h3>Журнал подключён</h3></div><span class="ai-pill ${status.lastStatus==='error'?'danger':'good'}">${status.lastStatus==='error'?'Ошибка синхронизации':'Активен'}</span></div>
    <div class="ai-journal-user"><span class="ai-avatar">${safeText((status.username||'T').charAt(0).toUpperCase())}</span><div><b>${safeText(status.username||'Журнал TOP Academy')}</b><small>${when?`Последняя синхронизация: ${escapeHTML(when)}`:'Синхронизация ещё не выполнялась'}</small></div></div>
    <div class="ai-journal-actions"><button class="btn primary" type="button" data-ai-journal-sync ${busy?'disabled':''}>${busy?'↻ Синхронизируем…':'↻ Синхронизировать журнал'}</button><button class="btn" type="button" data-ai-jump="journalSection">Открыть журнал</button></div>
    ${errorBlock}${warningBlock}${localSummary}
   </article>
   <article class="ai-card"><div class="ai-card-head"><div><span class="ai-eyebrow">ДАННЫЕ ЖУРНАЛА</span><h3>Что уже в системе</h3></div></div>${counts?`<div class="ai-journal-counts">${countItems}</div>`:'<div class="ai-empty" style="margin-top:12px">Данные ещё не загружены — запустите синхронизацию.</div>'}<p class="ai-muted">Оценки, задания и расписание из журнала автоматически попадают в аналитику, просрочки и план подготовки. Синхронизация также запускается автоматически при открытии дневника.</p></article>
  </div>`;
  return;
 }
 const reauth=status.lastStatus==='reauth';
 host.innerHTML=`<div class="ai-card"><div class="ai-empty ai-empty-lg"><div class="ai-empty-icon">◈</div><b>${reauth?'Сессия журнала истекла':'Журнал TOP Academy не подключён'}</b>${reauth?'Войдите в журнал заново, чтобы восстановить автоматическую загрузку оценок, заданий и расписания.':'Подключите журнал, чтобы AI-центр получал актуальные оценки, задачи и расписание автоматически.'}<div class="ai-empty-actions"><button class="btn primary" type="button" data-ai-jump="journalSection">Открыть журнал TOP</button><button class="btn" type="button" data-ai-goto="chat">Спросить ИИ</button></div>${localSummary}</div></div>`;
}

function aiRenderChatMeta(){
 const mode=$('aiChatMode');if(mode)mode.textContent=settings.apiKey?'GPT подключён':'Локальный анализ';
}

function aiRenderBadges(){
 const over=aiOverdueTasks().length,tasksBadge=$('aiTasksTabBadge');
 if(tasksBadge){tasksBadge.hidden=!over;tasksBadge.textContent=String(over);}
 const recBadge=$('aiRecommendationsTabBadge'),count=aiVisibleRecommendations.length;
 if(recBadge){recBadge.hidden=!count;recBadge.textContent=String(count);}
 if(typeof reliabilityUpdateBadge==='function')reliabilityUpdateBadge();
}

function aiRender(){
 if(!$('aiCenterSection'))return;
 if(!AI_TABS.includes(aiActiveTab))aiActiveTab='overview';
 aiSyncSettingsInputs();
 aiRenderTabs();
 aiRenderCloudBadge();
 aiRenderOverview();
 aiRenderGradesTab();
 aiRenderTasksTab();
 aiRenderPlan();
 aiRenderRecommendations();
 aiRenderJournal();
 if(typeof reliabilityRender==='function')reliabilityRender();
 aiRenderChatMeta();
 aiRenderBadges();
}

function aiSetTab(name,options={}){
 if(!AI_TABS.includes(name))return;
 aiActiveTab=name;
 aiRender();
 if(options.focus){const tab=document.querySelector(`#aiCenterSection .ai-tab[data-ai-tab="${name}"]`);tab?.focus({preventScroll:true});}
 if(options.scroll){$('aiCenterSection')?.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});}
}

function aiOpenChat(){
 aiSetTab('chat');
 $('aiCenterSection')?.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});
 setTimeout(()=>$('chatInput')?.focus({preventScroll:true}),380);
}

function aiJumpTo(sectionId){
 const target=$(sectionId);if(!target)return;
 const navLink=document.querySelector(`.side-rail .rail-link[data-jump="${sectionId}"]`);
 if(navLink)navLink.click();else target.scrollIntoView({behavior:'smooth',block:'start'});
}

function aiDismissRecommendation(id){
 if(!id||aiCenter.dismissed.includes(id))return;
 aiCenter.dismissed=[...aiCenter.dismissed,id];
 aiPersist();toast('Рекомендация скрыта');
}

function aiRestoreRecommendations(){
 if(!aiCenter.dismissed.length){toast('Скрытых рекомендаций нет');return;}
 aiCenter.dismissed=[];
 aiPersist();toast('Скрытые рекомендации возвращены');
}

function aiJournalAction(){
 const user=aiCurrentUser(),status=aiJournalStatus();
 if(user&&status&&status.connected&&status.lastStatus!=='reauth'&&typeof taSync==='function'){
  if(typeof taBusy!=='undefined'&&taBusy){toast('Синхронизация журнала уже выполняется');return;}
  Promise.resolve(taSync()).catch(error=>toast(error?.message||'Не удалось синхронизировать журнал','error'));
 }else aiSetTab('journal');
}

function aiHandleRecAction(button){
 const type=button.dataset.aiRecAct,value=button.dataset.aiRecValue||'';
 if(type==='tab')aiSetTab(value);
 else if(type==='generate-plan'){aiSetTab('plan');aiGeneratePlan();}
 else if(type==='journal-sync')aiJournalAction();
 else if(type==='chat')aiOpenChat();
 else if(type==='add-task')openStage5Form('task');
 else if(type==='add-grade')openStage5Form('grade');
}

/* ---------- Chat and context ---------- */

function addMessage(text,who='bot'){const el=document.createElement('div');el.className='message '+who;el.textContent=text;$('chat').append(el);$('chat').scrollTop=$('chat').scrollHeight;return el;}

function aiBuildContext(futureOnly=false){
 const today=new Date(),analysis=aiGradeAnalysis(),over=aiOverdueTasks(),dueSoon=aiDueSoonTasks(3),open=aiOpenTasks(),exams=aiUpcomingExams(45),stats=aiPlanStats(),load=aiUpcomingLoad();
 const lines=[`Сегодня: ${today.toLocaleDateString('ru-RU',{weekday:'long',day:'numeric',month:'long',year:'numeric'})}, ${aiTime(today.toISOString())}.`];
 if(analysis.avg!==null){
  lines.push(`Оценки: средний балл ${aiFmtScore(analysis.avg)} по ${analysis.count} оценкам. По предметам: ${analysis.subjects.slice(0,14).map(subject=>`${subject.name} ${aiFmtScore(subject.avg)} (${subject.count})`).join('; ')}.`);
  const weak=aiWeakSubjects(analysis);
  if(weak.length)lines.push(`Слабые предметы: ${weak.map(subject=>`${subject.name} ${aiFmtScore(subject.avg)}`).join(', ')}.`);
  if(analysis.trend)lines.push(`Динамика оценок: ${analysis.trend.diff>0?'+':''}${analysis.trend.diff.toFixed(2).replace('.',',')} (последние ${analysis.trend.window} против предыдущих ${analysis.trend.window}).`);
 }else lines.push('Оценок пока нет.');
 lines.push(`Задачи: открыто ${open.length}, просрочено ${over.length}${over.length?` (${over.slice(0,6).map(task=>`${task.title} — срок ${task.due}`).join('; ')})`:''}, дедлайнов в 3 дня ${dueSoon.length}.`);
 if(open.length)lines.push(`Открытые задачи: ${open.slice(0,12).map(task=>`${task.title}${task.due?` — срок ${task.due}`:''}${task.priority==='high'?' — высокий приоритет':''}`).join('; ')}.`);
 const noteList=Array.isArray(notes)?notes:[];
 if(noteList.length){const recentNotes=noteList.slice().sort((a,b)=>new Date(b.updatedAt)-new Date(a.updatedAt)).slice(0,8);lines.push(`Заметки (${noteList.length}): ${recentNotes.map(note=>`${note.title}${note.folder?` — папка ${note.folder}`:''}`).join('; ')}.`);}
 else lines.push('Заметок пока нет.');
 const focusHistory=Array.isArray(focusData?.history)?focusData.history:[];
 if(focusHistory.length)lines.push(`Focus Mode: учебных сессий ${focusHistory.length}, всего ${focusHistory.reduce((sum,session)=>sum+Number(session.minutes||0),0)} мин; последние: ${focusHistory.slice(0,5).map(session=>`${session.minutes} мин${session.taskTitle?` (${session.taskTitle})`:''}`).join(', ')}.`);
 else lines.push('Focus Mode: завершённых учебных сессий пока нет.');
 lines.push(`Экзамены в ближайшие 45 дней: ${exams.length?exams.slice(0,6).map(exam=>`${exam.title} — ${formatDate(exam.date)}`).join('; '):'нет'}.`);
 const planNext=aiNextPlanBlock();
 lines.push(`План подготовки AI-центра: ${stats.total?`${stats.done} из ${stats.total} блоков выполнено; ${planNext?`ближайший: ${planNext.title} — ${formatDate(planNext.date)}`:''}`:'не составлен'}.`);
 const user=aiCurrentUser(),status=aiJournalStatus();
 if(user){
  if(status&&status.configured!==false){
   const connected=Boolean(status.connected&&status.lastStatus!=='reauth');
   const counts=status.summary?.counts;
   lines.push(`Журнал TOP Academy: ${connected?`подключён, последняя синхронизация ${status.lastSyncAt?taFormatTime(status.lastSyncAt):'ещё не выполнялась'}${counts?`, загружено занятий ${counts.lessonsCompleted||0}/${counts.lessonsUpcoming||0}, заданий ${counts.tasks||0}, оценок ${counts.grades||0}`:''}`:'не подключён'}.`);
  }else lines.push('Журнал TOP Academy: интеграция не настроена.');
 }else lines.push('Журнал TOP Academy: пользователь не вошёл в аккаунт.');
 const calendar=(futureOnly?events.filter(event=>new Date(event.date)>=today):events).slice().sort((a,b)=>new Date(a.date)-new Date(b.date));
 lines.push(`Календарь (всего ${events.length}, показано ${Math.min(calendar.length,futureOnly?18:35)}): ${calendar.length?calendar.slice(0,futureOnly?18:35).map(event=>`${event.type}: ${event.title} — ${formatDate(event.date)}${event.desc?` (${String(event.desc).slice(0,80)})`:''}`).join('; '):'пусто'}.`);
 lines.push(`Нагрузка на 7 дней: событий ${load.total} (занятий ${load.lessons}, экзаменов ${load.exams}), задач со сроком ${load.tasksDue}, блоков подготовки ${load.planMinutes} мин.`);
 return lines.join('\n').slice(0,14000);
}

function diaryContext(futureOnly=false){return aiBuildContext(futureOnly);}

async function askAI(promptText,context=aiBuildContext(),systemExtra=''){
 if(!settings.apiKey){toast('Сначала добавьте API-ключ в настройках','error');openSettings();return 'Добавьте API-ключ OpenAI в настройках.';}
 if(aiBusy)return 'Подождите завершения предыдущего запроса.';
 aiBusy=true;
 try{
  const response=await fetch('https://api.openai.com/v1/chat/completions',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+settings.apiKey},body:JSON.stringify({model:settings.model,messages:[{role:'system',content:'Ты полезный AI-помощник студента. Отвечай на русском, ясно и по делу. Используй данные AI-центра: оценки, задачи, просрочки, план подготовки, журнал и календарь. Не выдумывай факты, которых нет в контексте. Предлагай конкретные следующие шаги.\n'+systemExtra+'\nКонтекст:\n'+context},...chatHistory,{role:'user',content:promptText}],temperature:.5})});
  const data=await response.json();if(!response.ok)throw new Error(data.error?.message||`Ошибка API: ${response.status}`);
  return data.choices?.[0]?.message?.content||'ИИ не вернул ответ.';
 }catch(error){return 'Не удалось получить ответ: '+error.message;}finally{aiBusy=false;}
}

function aiJournalSummaryText(){
 const user=aiCurrentUser(),status=aiJournalStatus();
 if(!user)return 'Журнал TOP Academy не подключён: войдите в аккаунт Student Diary Pro, затем откройте раздел «Журнал TOP» и введите логин и пароль.';
 if(!status)return 'Проверяю состояние журнала TOP Academy — попробуйте через пару секунд.';
 if(status.configured===false)return 'Интеграция с журналом TOP Academy ещё не настроена на сервере.';
 const connected=Boolean(status.connected&&status.lastStatus!=='reauth');
 if(!connected)return status.lastStatus==='reauth'?'Сессия журнала TOP Academy истекла — введите логин и пароль заново в разделе «Журнал TOP».':'Журнал TOP Academy ещё не подключён — откройте раздел «Журнал TOP» и войдите в журнал.';
 const counts=status.summary?.counts,when=status.lastSyncAt?taFormatTime(status.lastSyncAt):'';
 if(status.lastStatus==='error')return `Журнал подключён, но последняя синхронизация не удалась${status.lastError?`: ${status.lastError}`:''}. Попробуйте синхронизировать ещё раз.`;
 return `Журнал TOP Academy подключён${when?`, последняя синхронизация: ${when}`:''}.${counts?` В нём ${counts.lessonsCompleted||0} проведённых и ${counts.lessonsUpcoming||0} предстоящих занятий, ${counts.tasks||0} активных заданий и ${counts.grades||0} оценок.`:''} Данные автоматически используются в аналитике, просрочках и плане подготовки.`;
}

function aiLoadSummaryText(){
 const load=aiUpcomingLoad(),stats=aiPlanStats();
 const parts=[`На ближайшие 7 дней: ${load.total} ${plural(load.total,['событие','события','событий'])} в календаре — ${load.lessons} ${plural(load.lessons,['занятие','занятия','занятий'])}, ${load.exams} ${plural(load.exams,['экзамен','экзамена','экзаменов'])}, ${load.notes} ${plural(load.notes,['заметка','заметки','заметок'])}.`];
 if(load.busiest)parts.push(`Самая насыщенная дата — ${aiDayLabel(load.busiest[0])} (${load.busiest[1]} ${plural(load.busiest[1],['событие','события','событий'])}).`);
 parts.push(`Задач со сроком на неделе: ${load.tasksDue}. Блоков подготовки в плане: ${stats.total?`${stats.total} (${load.planMinutes} мин на неделе)`:'план не составлен'}.`);
 return parts.join(' ');
}

function aiLocalReply(question){
 const text=String(question||'').trim(),lower=text.toLowerCase();
 if(/состав|сгенер|сделай план|план на недел|составить план/.test(lower)){
  aiGeneratePlan();
  const stats=aiPlanStats(),next=aiNextPlanBlock();
  if(!stats.total)return 'Недостаточно данных для плана: добавьте задачи со сроками, экзамены или оценки.';
  const lines=[`План подготовки обновлён: в нём ${stats.total} ${plural(stats.total,['блок','блока','блоков'])}, выполнено ${stats.done}.`];
  if(next)lines.push(`Ближайший блок: ${aiDayLabel(localDayKey(new Date(next.date)))} в ${aiTime(next.date)} — «${next.title}».`);
  lines.push('Откройте вкладку «Подготовка», чтобы проверить расписание и добавить блоки в календарь.');
  if(aiPlanNotice)lines.push(aiPlanNotice);
  return lines.join('\n');
 }
 const parts=[];
 const wantsGrades=/оценк|успеваем|средн|балл|предмет/.test(lower);
 const wantsTasks=/просроч|дедлайн|срок|задач|сегодня|делать|фокус|сейчас/.test(lower);
 const wantsLoad=/нагрузк|расписан|недел|занят|обзор|отч[её]т/.test(lower);
 const wantsJournal=/журнал|top|академ/.test(lower);
 const wantsAdvice=/рекоменд|совет/.test(lower);
 if(wantsGrades)parts.push(aiGradeSummaryText());
 if(wantsTasks)parts.push(aiOpenTasksSummaryText());
 if(wantsLoad)parts.push(aiLoadSummaryText());
 if(wantsJournal)parts.push(aiJournalSummaryText());
 if(wantsAdvice&&!parts.length){const recs=aiRecommendations().filter(rec=>!aiCenter.dismissed.includes(rec.id)).slice(0,3);parts.push(recs.length?`Персональные рекомендации:\n${recs.map((rec,index)=>`${index+1}. ${rec.title} — ${rec.text}`).join('\n')}`:'Новых рекомендаций нет — учебная ситуация под контролем.');}
 if(!parts.length){
  const analysis=aiGradeAnalysis(),over=aiOverdueTasks(),stats=aiPlanStats();
  parts.push(`Коротко: средний балл ${analysis.avg!==null?aiFmtScore(analysis.avg):'—'}, просрочено задач ${over.length}, план подготовки ${stats.total?`${stats.done}/${stats.total}`:'не составлен'}.`);
  parts.push('Я умею локально анализировать оценки, задачи и просрочки, нагрузку, журнал TOP Academy и составлять план подготовки. Спросите, например: «Проанализируй оценки», «Что делать сегодня?» или «Составь план на неделю». Для свободного диалога с GPT добавьте OpenAI API-ключ в настройках.');
 }
 return parts.join('\n\n');
}

function aiExplainLocal(topic){
 const analysis=aiGradeAnalysis();
 const subject=analysis.subjects.find(item=>String(topic).toLowerCase().includes(item.name.toLowerCase()));
 const related=aiOpenTasks().find(task=>String(task.title||'').toLowerCase().includes(String(topic).toLowerCase())||(subject&&String(task.subject||'').toLowerCase()===subject.name.toLowerCase()));
 const parts=[`Тема: «${topic}».`];
 if(subject)parts.push(`Предмет «${subject.name}»: средний балл ${aiFmtScore(subject.avg)} по ${subject.count} ${plural(subject.count,['оценке','оценкам','оценкам'])}.`);
 if(related)parts.push(`Связанная задача: «${related.title}»${related.due?` (срок ${aiDueDate(related.due)})`:''}.`);
 parts.push('Для развёрнутого объяснения с примерами подключите ключ OpenAI в настройках — тогда я разберу тему как преподаватель. Пока вот план разбора:');
 parts.push('1. Сформулируйте главную идею темы одним предложением.\n2. Выпишите 3–5 ключевых понятий, формул или правил.\n3. Разберите один пример до конца и проговорите каждый шаг.\n4. Найдите типичную ошибку и объясните, почему она возникает.\n5. Проверьте себя: решите похожее задание без подсказки.');
 if(related)parts.push('Совет: разбейте задачу на этапы в карточке задачи и отметьте первый шаг выполненным.');
 return parts.join('\n\n');
}

async function aiExplainTopic(rawTopic){
 const topic=String(rawTopic||'').trim();if(!topic){toast('Введите тему для объяснения','error');return;}
 const input=$('aiExplainInput');if(input)input.value='';
 addMessage(`Объясни тему: ${topic}`,'user');
 if(!settings.apiKey){const pending=addMessage('Готовлю план разбора темы…');const answer=aiExplainLocal(topic);pending.textContent=answer;chatHistory.push({role:'user',content:`Объясни тему: ${topic}`},{role:'assistant',content:answer});if(chatHistory.length>12)chatHistory=chatHistory.slice(-12);return;}
 if(aiBusy){addMessage('Подождите завершения предыдущего запроса.');return;}
 const pending=addMessage('Готовлю объяснение…');
 const prompt=`Объясни учебную тему «${topic}» простыми и точными словами. Структура: 1) главная идея; 2) ключевые понятия, формулы или правила; 3) пошаговый пример; 4) типичные ошибки; 5) как проверить понимание. Учитывай слабые предметы и задачи ученика из контекста, но не выдумывай факты.`;
 const answer=await askAI(prompt,aiBuildContext(),'Ты терпеливый преподаватель. Объясняй на русском, дроби материал на маленькие шаги, проверяй понимание. Если тема неоднозначна, уточни предмет и уровень.');
 pending.textContent=answer;
 chatHistory.push({role:'user',content:`Объясни тему: ${topic}`},{role:'assistant',content:answer});
 if(chatHistory.length>12)chatHistory=chatHistory.slice(-12);
}

async function sendChat(text){
 const question=String(text||'').trim();if(!question||aiBusy)return;
 addMessage(question,'user');
 if($('chatInput'))$('chatInput').value='';
 if(!settings.apiKey){
  const pending=addMessage('Анализирую данные…');
  const answer=aiLocalReply(question);
  pending.textContent=answer;
  chatHistory.push({role:'user',content:question},{role:'assistant',content:answer});
  if(chatHistory.length>12)chatHistory=chatHistory.slice(-12);
  return;
 }
 const pending=addMessage('Готовлю ответ…');
 const answer=await askAI(question);
 pending.textContent=answer;
 chatHistory.push({role:'user',content:question},{role:'assistant',content:answer});
 if(chatHistory.length>12)chatHistory=chatHistory.slice(-12);
}

async function analyze(){
 const prompt='Проанализируй учебную нагрузку по предстоящим событиям, задачам и срокам. Найди близкие по времени занятия и экзамены, отметь потенциально загруженные дни, оцени готовность и предложи практичный план подготовки. Не выдумывай расписание.';
 addMessage('Проанализируй мою учебную нагрузку','user');
 const pending=addMessage(settings.apiKey?'Анализирую расписание…':'Анализирую данные локально…');
 if(!settings.apiKey){pending.textContent=aiLocalReply('анализ нагрузки');return;}
 const answer=await askAI(prompt,aiBuildContext(true));pending.textContent=answer;
}

async function smartAdd(){
 if(!settings.apiKey){toast('Для умного добавления нужен API-ключ в настройках','error');openSettings();return;}
 const title=prompt('Как называется событие?');if(!title?.trim())return;
 const pending=addMessage(`Подбираю параметры для «${title.trim()}»…`);
 const raw=await askAI(`Для события «${title.trim()}» предложи тип (строго один из: Занятие, Экзамен, Заметка) и краткое описание. Верни только JSON вида {"type":"Занятие","desc":"..."}.`,'','Верни только валидный JSON.');
 try{
  const match=raw.match(/\{[\s\S]*\}/);if(!match)throw new Error('Нет JSON');
  const data=JSON.parse(match[0]);if(!TYPES.includes(data.type))throw new Error('Неизвестный тип');
  pending.textContent=`Предложение ИИ:\nТип: ${data.type}\nОписание: ${data.desc||'—'}`;
  if(confirm(`Добавить «${title.trim()}» как «${data.type}»?\n${data.desc||''}`)){
   const id=Math.max(0,...events.map(event=>Number(event.id)||0))+1;
   events.push({id,title:title.trim(),type:data.type,date:new Date(Date.now()+3600000).toISOString(),desc:String(data.desc||'')});
   persist();log('Умное добавление',title.trim());renderAll();toast('Запись добавлена на ближайший час');
  }
 }catch{pending.textContent='Не удалось разобрать предложение ИИ. Можно создать запись вручную.';}
}

/* ---------- Stage 12 exam planner (kept inside AI center module) ---------- */

function s12RenderPlanner(){
 const exams=events.filter(event=>event.type==='Экзамен'&&!event.done&&new Date(event.date)>new Date()).sort((a,b)=>new Date(a.date)-new Date(b.date));
 $('s12ExamSelect').innerHTML='<option value="">Выберите экзамен</option>'+exams.map(event=>`<option value="${Number(event.id)}">${escapeHTML(event.title)} — ${new Date(event.date).toLocaleDateString('ru-RU')}</option>`).join('');
}

function s12BuildStudyPlan(){
 const exam=events.find(event=>event.id===Number($('s12ExamSelect').value));
 if(!exam){toast('Выберите предстоящий экзамен','error');return;}
 const minutes=Math.max(15,Math.min(240,Number($('s12Minutes').value)||60));
 const days=Math.max(1,Math.min(21,Math.ceil((new Date(exam.date)-Date.now())/86400000)));
 const count=Math.min(days,10),created=[];
 for(let index=0;index<count;index++){
  const date=new Date();date.setDate(date.getDate()+index);date.setHours(17,0,0,0);
  if(date>=new Date(exam.date))break;
  const title=`Подготовка: ${exam.title} · блок ${index+1}`;
  if(events.some(event=>event.title===title))continue;
  const id=Math.max(0,...events.map(event=>Number(event.id)||0))+1;
  const item={id,title,type:'Занятие',date:date.toISOString(),desc:`Планировщик: ${minutes} минут подготовки. Повторите материал, решите практические задания и отметьте пробелы.`,done:false};
  events.push(item);created.push(item);
 }
 persist();log('План подготовки',`${exam.title}: ${created.length} блоков`);
 $('s12PlanPreview').innerHTML=created.length?created.map(event=>`<div class="s12-plan-row"><span>${escapeHTML(event.title)}</span><b>${new Date(event.date).toLocaleDateString('ru-RU')}</b></div>`).join(''):'<small class="s12-muted">Подходящие блоки уже существуют или экзамен слишком близко.</small>';
 renderAll();s12RenderPlanner();if(s9User)s12QueueSync();toast(`Создано блоков подготовки: ${created.length}`);
}

/* ---------- AI center event wiring ---------- */

$('aiBtn')?.addEventListener('click',aiOpenChat);

$('chatForm')?.addEventListener('submit',event=>{event.preventDefault();sendChat($('chatInput').value);});
$('analyzeBtn')?.addEventListener('click',analyze);
$('smartAddBtn')?.addEventListener('click',smartAdd);
$('aiExplainBtn')?.addEventListener('click',()=>aiExplainTopic($('aiExplainInput')?.value));
$('aiExplainInput')?.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();aiExplainTopic(event.target.value);}});

$('aiCenterSection')?.addEventListener('click',event=>{
 const target=event.target;
 const tab=target.closest('[data-ai-tab]');if(tab){aiSetTab(tab.dataset.aiTab);return;}
 const goto=target.closest('[data-ai-goto]');if(goto){aiSetTab(goto.dataset.aiGoto);return;}
 const jump=target.closest('[data-ai-jump]');if(jump){aiJumpTo(jump.dataset.aiJump);return;}
 const promptChip=target.closest('[data-ai-prompt]');if(promptChip){sendChat(promptChip.dataset.aiPrompt);return;}
 if(target.closest('#aiGeneratePlan')){aiGeneratePlan();return;}
 if(target.closest('#aiApplyPlan')){aiApplyPlanToCalendar();return;}
 if(target.closest('#aiClearPlan')){aiClearPlan();return;}
 if(target.closest('#aiRefreshRecommendations')){aiRender();toast('Рекомендации обновлены');return;}
 if(target.closest('#aiRestoreRecommendations,[data-ai-restore-recs]')){aiRestoreRecommendations();return;}
 const dismiss=target.closest('[data-ai-rec-dismiss]');if(dismiss){aiDismissRecommendation(dismiss.dataset.aiRecDismiss);return;}
 const recAction=target.closest('[data-ai-rec-act]');if(recAction){aiHandleRecAction(recAction);return;}
 const journalSync=target.closest('[data-ai-journal-sync]');if(journalSync){aiJournalAction();return;}
 const taskDone=target.closest('[data-ai-task-done]');if(taskDone){
  const task=tasks.find(item=>Number(item.id)===Number(taskDone.dataset.aiTaskDone));if(!task)return;
  task.status='done';task.completedAt=task.completedAt||new Date().toISOString();persistStage4();log('AI-центр',`Задача выполнена: ${task.title}`);renderAll();toast('Задача отмечена выполненной');return;
 }
 const taskTomorrow=target.closest('[data-ai-task-tomorrow]');if(taskTomorrow){
  const task=tasks.find(item=>Number(item.id)===Number(taskTomorrow.dataset.aiTaskTomorrow));if(!task)return;
  task.due=aiDayKeyOffset(1);persistStage4();log('AI-центр',`Срок перенесён на завтра: ${task.title}`);renderAll();toast('Срок перенесён на завтра');return;
 }
 const taskEdit=target.closest('[data-ai-task-edit]');if(taskEdit){editTask(Number(taskEdit.dataset.aiTaskEdit));return;}
 const taskDetail=target.closest('[data-ai-task-detail]');if(taskDetail){openTaskDetail(Number(taskDetail.dataset.aiTaskDetail));return;}
 const planToggle=target.closest('[data-ai-plan-toggle]');if(planToggle){aiTogglePlanItem(planToggle.dataset.aiPlanToggle);return;}
 const planRemove=target.closest('[data-ai-plan-remove]');if(planRemove){aiRemovePlanItem(planRemove.dataset.aiPlanRemove);return;}
 const action=target.closest('[data-ai-action]');if(action){
  if(action.dataset.aiAction==='add-task')openStage5Form('task');
  else if(action.dataset.aiAction==='add-grade')openStage5Form('grade');
  else if(action.dataset.aiAction==='open-archive'&&typeof openListModal==='function')openListModal('tasks',{status:'done',opener:action});
  return;
 }
});

document.querySelector('#aiCenterSection .ai-tabs')?.addEventListener('keydown',event=>{
 if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
 const tabs=[...document.querySelectorAll('#aiCenterSection .ai-tab')],current=tabs.indexOf(document.activeElement);
 if(current<0)return;
 event.preventDefault();
 let next=current;
 if(event.key==='ArrowRight')next=(current+1)%tabs.length;
 else if(event.key==='ArrowLeft')next=(current-1+tabs.length)%tabs.length;
 else if(event.key==='Home')next=0;
 else if(event.key==='End')next=tabs.length-1;
 aiSetTab(tabs[next].dataset.aiTab);tabs[next].focus();
});

$('aiPanelPlan')?.addEventListener('change',event=>{
 if(!event.target.closest('#aiWeeklyHours,#aiBlocksPerDay,#aiSessionMinutes,#aiStartHour'))return;
 aiReadPlanSettings();aiPersist();
});

$('aiCenterSection')?.addEventListener('change',event=>{
 if(event.target.id!=='aiTaskSubjectFilter')return;
 aiTaskSubjectFilter=event.target.value;aiRender();
});

$('s12BuildPlan')?.addEventListener('click',s12BuildStudyPlan);
$('timetablePlanBtn')?.addEventListener('click',()=>{
 aiSetTab('plan');
 aiGeneratePlan();
 $('aiCenterSection')?.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});
});

setInterval(()=>{
 if(document.hidden)return;
 const active=document.activeElement;
 if(active&&active.closest&&active.closest('#aiCenterSection')&&['INPUT','TEXTAREA','SELECT'].includes(active.tagName))return;
 aiRender();
},60000);
