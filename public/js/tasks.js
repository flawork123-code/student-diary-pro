'use strict';

/* Student Diary Pro — Tasks: kanban, timetable, semester goals, profiles and editor forms. */

let taskSubjectFilter='';

function taskSubjects(){const set=new Set();(Array.isArray(tasks)?tasks:[]).forEach(task=>{const subject=String(task.subject||'').trim();if(subject)set.add(subject);});return Array.from(set).sort((a,b)=>a.localeCompare(b,'ru'));}

function taskProgress(task){const subtasks=Array.isArray(task?.subtasks)?task.subtasks:[];const done=subtasks.filter(item=>item&&item.done).length;return {total:subtasks.length,done,percent:subtasks.length?Math.round(done/subtasks.length*100):0};}

function renderTasks(){
 const subjects=taskSubjects();
 if(taskSubjectFilter&&!subjects.includes(taskSubjectFilter))taskSubjectFilter='';
 const filter=$('taskSubjectFilter');
 if(filter){filter.innerHTML='<option value="">Все предметы</option>'+subjects.map(subject=>`<option value="${escapeHTML(subject)}"${subject===taskSubjectFilter?' selected':''}>${escapeHTML(subject)}</option>`).join('');filter.value=taskSubjectFilter;}
 const filterNote=$('taskSubjectCount');if(filterNote)filterNote.textContent=taskSubjectFilter?`Показаны задачи по предмету «${taskSubjectFilter}»`:'Задачи по всем предметам';
 const visibleTasks=taskSubjectFilter?tasks.filter(task=>String(task.subject||'').trim()===taskSubjectFilter):tasks;
 const groups={todo:visibleTasks.filter(t=>t.status==='todo'),doing:visibleTasks.filter(t=>t.status==='doing'),done:visibleTasks.filter(t=>t.status==='done')};
 const completed=groups.done.length,all=visibleTasks.length;
 $('taskSummary').innerHTML=`<div class="task-summary-card"><span>Всего задач</span><b>${all}</b></div><div class="task-summary-card"><span>В работе</span><b>${groups.doing.length}</b></div><div class="task-summary-card"><span>Завершено</span><b>${completed}</b></div>`;
 $('todoTaskCount').textContent=groups.todo.length;$('doingTaskCount').textContent=groups.doing.length;$('doneTaskCount').textContent=groups.done.length;
 const targets={todo:'todoTasks',doing:'doingTasks',done:'doneTasks'};
 Object.entries(groups).forEach(([status,items])=>{
  const preview=items.slice(0,TASKS_PREVIEW_LIMIT);
  $(targets[status]).innerHTML=items.length?preview.map(t=>taskCardHTML(t)).join('')+(items.length>preview.length?listOpenButtonHTML('tasks',items.length,preview.length,{status,compact:true}):''):'<div class="task-empty">Здесь пока пусто</div>';
 });
 syncListModal('tasks');
}

function timetableDayName(day){return ['Пн','Вт','Ср','Чт','Пт','Сб','Вс'][Number(day)]||'';}

function renderTimetable(){
 const days=['Пн','Вт','Ср','Чт','Пт','Сб','Вс'];
 const hours=Array.from({length:14},(_,i)=>i+8);
 const monday=slotWeekStart(new Date());
 const weekDates=days.map((_,index)=>{const date=new Date(monday);date.setDate(monday.getDate()+index);return date;});
 const weekLabel=$('timetableWeekLabel');
 if(weekLabel){const end=new Date(weekDates[6]);weekLabel.textContent=`${monday.toLocaleDateString('ru-RU',{day:'numeric',month:'short'})} — ${end.toLocaleDateString('ru-RU',{day:'numeric',month:'short'})}`;}
 let activeCount=0;
 let markup='<div class="time-head">ВРЕМЯ</div>'+days.map((day,index)=>`<div class="day-head">${day}<small>${weekDates[index].getDate()}</small></div>`).join('');
 hours.forEach(hour=>{
  markup+=`<div class="time-cell hour">${String(hour).padStart(2,'0')}:00</div>`;
  for(let day=0;day<7;day++){
   const date=weekDates[day];
   const slots=timetableSlots.filter(slot=>Number(slot.day)===day&&Number(slot.hour)===hour&&slotActiveOnDate(slot,date)).sort((a,b)=>String(a.minute).localeCompare(String(b.minute)));
   activeCount+=slots.length;
   markup+=`<div class="time-cell slot-cell" data-day="${day}" data-hour="${hour}">${slots.map(slot=>`<button type="button" class="slot-chip" draggable="true" data-slot-edit="${slot.id}" data-slot-id="${slot.id}" title="Перетащите, чтобы перенести занятие. Нажмите, чтобы изменить.">${safeText(slot.title)}<small>${String(slot.hour).padStart(2,'0')}:${String(slot.minute||'00').padStart(2,'0')}${Number(slot.repeatWeeks)===2?' · раз в 2 нед.':(slot.startDate||slot.endDate?' · по датам':'')}</small></button>`).join('')}</div>`;
  }
 });
 $('timetableGrid').innerHTML=markup;
 const empty=$('timetableEmpty');
 if(empty){empty.hidden=activeCount>0;empty.textContent=timetableSlots.length?'На этой неделе занятий нет: возможно, действует повторение раз в 2 недели или диапазон дат.':'Пока нет регулярных занятий. Добавьте первое, чтобы заполнить расписание.';}
}

function renderGoals(){
 $('goalsGrid').innerHTML=semesterGoals.length?semesterGoals.map(g=>{const progress=Math.max(0,Math.min(100,Number(g.progress)||0));return `<article class="goal-card"><div class="goal-card-head"><h3>${safeText(g.title)}</h3><span class="goal-category">${safeText(g.category||'Учёба')}</span></div><p>${safeText(g.desc||'Цель на семестр')}</p><div class="goal-progress-label"><span>Прогресс</span><b>${progress}%</b></div><div class="goal-progress"><span style="width:${progress}%"></span></div><div class="goal-controls"><span class="goal-deadline">${g.deadline?'До '+taskDate(g.deadline):'Без срока'}</span><div><button data-goal-step="${g.id}" title="Увеличить прогресс">＋ 10%</button> <button data-goal-edit="${g.id}" title="Изменить">✎</button> <button data-goal-delete="${g.id}" title="Удалить">×</button></div></div></article>`}).join(''):'<div class="empty" style="grid-column:1/-1"><b>Пока нет целей</b><span>Создайте цель на семестр и отслеживайте её выполнение.</span></div>';
}

function renderProfile(){
 $('profileName').value=studentProfile.name||'';$('profileInstitution').value=studentProfile.institution||'';$('profileGroup').value=studentProfile.group||'';$('profileSemester').value=studentProfile.semester||'';
 $('profileAvatar').textContent=(studentProfile.name||'У').trim().charAt(0).toLocaleUpperCase('ru')||'У';
}

function renderStage4(){renderTasks();renderTimetable();renderGoals();if(typeof renderGrades==='function')renderGrades();}

function nextId(list){return Math.max(0,...list.map(x=>Number(x.id)||0))+1;}

function addTask(){openStage5Form('task');}

function editTask(id){openStage5Form('task',id);}

function moveTask(id,dir){
 const t=tasks.find(x=>x.id===Number(id));if(!t)return;
 const states=['todo','doing','done'],index=states.indexOf(t.status);t.status=states[Math.max(0,Math.min(2,index+dir))];
 if(t.status==='done')t.completedAt=t.completedAt||new Date().toISOString();else delete t.completedAt;
 log('Статус задачи',`${t.title}: ${TASK_STATUS_LABELS[t.status]||t.status}`);
 persistStage4();renderTasks();
}

function addSlot(){openStage5Form('slot');}

function editSlot(id){openStage5Form('slot',id);}

function addGoal(){openStage5Form('goal');}

function editGoal(id){openStage5Form('goal',id);}

function saveStudentProfile(){
 studentProfile={name:$('profileName').value.trim(),institution:$('profileInstitution').value.trim(),group:$('profileGroup').value.trim(),semester:$('profileSemester').value.trim()};
 persistStage4();renderProfile();$('profileSaved').textContent='Профиль сохранён';setTimeout(()=>$('profileSaved').textContent='',2500);
}

$('addTaskBtn').addEventListener('click',addTask);

$('taskBoardDummy');

$('tasksSection').addEventListener('click',handleTaskAction);

$('addSlotBtn').addEventListener('click',addSlot);

let draggedSlotId=null,slotDragJustEnded=false;
$('timetableGrid').addEventListener('dragstart',e=>{const chip=e.target.closest('.slot-chip');if(!chip)return;draggedSlotId=Number(chip.dataset.slotId);chip.classList.add('dragging');if(e.dataTransfer){e.dataTransfer.effectAllowed='move';try{e.dataTransfer.setData('text/plain',String(draggedSlotId));}catch{}}});
$('timetableGrid').addEventListener('dragend',e=>{const chip=e.target.closest('.slot-chip');if(chip)chip.classList.remove('dragging');document.querySelectorAll('#timetableGrid .slot-cell').forEach(cell=>cell.classList.remove('drop-target'));draggedSlotId=null;slotDragJustEnded=true;setTimeout(()=>{slotDragJustEnded=false;},220);});
$('timetableGrid').addEventListener('dragover',e=>{const cell=e.target.closest('.slot-cell');if(!cell||!draggedSlotId)return;e.preventDefault();if(e.dataTransfer)e.dataTransfer.dropEffect='move';cell.classList.add('drop-target');});
$('timetableGrid').addEventListener('dragleave',e=>{const cell=e.target.closest('.slot-cell');if(cell&&!cell.contains(e.relatedTarget))cell.classList.remove('drop-target');});
$('timetableGrid').addEventListener('drop',e=>{const cell=e.target.closest('.slot-cell');if(!cell)return;e.preventDefault();const slot=timetableSlots.find(item=>Number(item.id)===Number(draggedSlotId));const newDay=Number(cell.dataset.day),newHour=Number(cell.dataset.hour);if(slot&&Number.isFinite(newDay)&&Number.isFinite(newHour)&&(Number(slot.day)!==newDay||Number(slot.hour)!==newHour)){const oldDay=Number(slot.day),oldHour=Number(slot.hour);slot.day=newDay;slot.hour=newHour;persistStage4();log('Расписание',`${slot.title}: ${timetableDayName(oldDay)} ${String(oldHour).padStart(2,'0')}:${String(slot.minute||'00')} → ${timetableDayName(newDay)} ${String(newHour).padStart(2,'0')}:${String(slot.minute||'00')}`);renderAll();toast('Занятие перенесено');}cell.classList.remove('drop-target');});
$('timetableGrid').addEventListener('click',e=>{if(slotDragJustEnded)return;const b=e.target.closest('[data-slot-edit]');if(b)editSlot(b.dataset.slotEdit);});

$('addGoalBtn').addEventListener('click',addGoal);

$('goalsGrid').addEventListener('click',e=>{
 const b=e.target.closest('[data-goal-step],[data-goal-edit],[data-goal-delete]');if(!b)return;
 const id=Number(b.dataset.goalStep||b.dataset.goalEdit||b.dataset.goalDelete),g=semesterGoals.find(x=>x.id===id);if(!g)return;
 if(b.dataset.goalStep)g.progress=Math.min(100,(Number(g.progress)||0)+10);
 else if(b.dataset.goalEdit){editGoal(id);return;}
 else if(b.dataset.goalDelete){const target=semesterGoals.find(x=>x.id===id);if(!target)return;if(!confirm(`Удалить цель «${target.title}»? Она переместится в корзину, откуда её можно восстановить.`))return;trashAdd('goal',target);semesterGoals=semesterGoals.filter(x=>x.id!==id);log('В корзину',`Цель: ${target.title}`);}
 persistStage4();renderGoals();
});

let stage5Kind='',stage5EditId=null;

const stage5Today=()=>localDayKey();

function stage5Field(label,id,value='',type='text',extra=''){return `<div class="form-row"><label for="s5_${id}">${label}</label><input class="field" id="s5_${id}" type="${type}" value="${safeText(value)}" ${extra}></div>`;}

function stage5Area(label,id,value=''){return `<div class="form-row"><label for="s5_${id}">${label}</label><textarea class="field" id="s5_${id}" maxlength="1200">${safeText(value)}</textarea></div>`;}

function stage5Select(label,id,value,options){return `<div class="form-row"><label for="s5_${id}">${label}</label><select class="field" id="s5_${id}">${options.map(o=>`<option value="${o[0]}" ${String(value)===String(o[0])?'selected':''}>${o[1]}</option>`).join('')}</select></div>`;}

function openStage5Form(kind,id=null){stage5Kind=kind;stage5EditId=id===null?null:Number(id);let x=null,fields='',title='';
 if(kind==='task'){x=tasks.find(v=>v.id===stage5EditId)||{};title=stage5EditId?'Изменить задачу':'Новая задача';fields=stage5Field('Название *','title',x.title||'','text','required maxlength="120"')+stage5Field('Предмет','subject',x.subject||'','text','maxlength="80" placeholder="Например, математика"')+stage5Area('Описание','desc',x.desc||'')+stage5Field('Срок выполнения','due',x.due||'','date')+stage5Select('Приоритет','priority',x.priority||'normal',[['low','Низкий'],['normal','Обычный'],['high','Высокий']])+stage5Select('Статус','status',x.status||'todo',[['todo','К выполнению'],['doing','В процессе'],['done','Готово']])+stage5Area('Этапы выполнения (по одному в строке)','subtasks',(Array.isArray(x.subtasks)?x.subtasks.map(item=>item?.title||'').filter(Boolean).join('\n'):''),'')}
 if(kind==='slot'){x=timetableSlots.find(v=>v.id===stage5EditId)||{};title=stage5EditId?'Изменить занятие':'Новое занятие';fields=stage5Field('Название *','title',x.title||'','text','required maxlength="100"')+stage5Select('День недели','day',x.day??0,[['0','Понедельник'],['1','Вторник'],['2','Среда'],['3','Четверг'],['4','Пятница'],['5','Суббота'],['6','Воскресенье']])+stage5Field('Время','time',`${String(x.hour??9).padStart(2,'0')}:${String(x.minute??'00').padStart(2,'0')}`,'time','required min="08:00" max="21:59"')+stage5Select('Повторение','repeatWeeks',Number(x.repeatWeeks)===2?2:1,[['1','Каждую неделю'],['2','Каждую 2-ю неделю']])+stage5Field('Действует с','startDate',x.startDate||'','date')+stage5Field('Действует до','endDate',x.endDate||'','date')+stage5Area('Примечание','desc',x.desc||'')+'<p class="hint">Для повтора раз в 2 недели укажите дату начала — от неё считаются активные недели. Пустые даты — без ограничений. Перетаскивать занятия можно мышью; на телефоне меняйте день и время здесь.</p>'+(stage5EditId?'<button type="button" class="btn danger" id="stage5DeleteSlot">Удалить занятие</button>':'');}
 if(kind==='goal'){x=semesterGoals.find(v=>v.id===stage5EditId)||{};title=stage5EditId?'Изменить цель':'Новая цель';fields=stage5Field('Название *','title',x.title||'','text','required maxlength="120"')+stage5Select('Категория','category',x.category||'Учёба',[['Учёба','Учёба'],['Навыки','Навыки'],['Проект','Проект'],['Личное','Личное']])+stage5Area('Описание','desc',x.desc||'')+stage5Field('Срок','deadline',x.deadline||'','date')+stage5Field('Прогресс, %','progress',x.progress??0,'number','min="0" max="100"');}
 if(kind==='grade'){x=grades.find(v=>v.id===stage5EditId)||{};title=stage5EditId?'Изменить оценку':'Новая оценка';fields=stage5Field('Предмет *','subject',x.subject||'','text','required maxlength="80"')+stage5Select('Оценка','score',x.score||5,[['5','5 — отлично'],['4','4 — хорошо'],['3','3 — удовлетворительно'],['2','2 — неудовлетворительно'],['1','1']])+stage5Field('Дата','date',x.date||stage5Today(),'date','required')+stage5Area('Комментарий','note',x.note||'');}
 $('stage5ModalTitle').textContent=title;$('stage5Fields').innerHTML=fields;const delSlot=$('stage5DeleteSlot');if(delSlot)delSlot.addEventListener('click',()=>{if(confirm('Удалить это занятие из расписания?')){timetableSlots=timetableSlots.filter(v=>v.id!==stage5EditId);persistStage4();closeModal('stage5Modal');renderTimetable();toast('Занятие удалено');}});openModal('stage5Modal');}

$('stage5Form').addEventListener('submit',e=>{e.preventDefault();const val=id=>$(`s5_${id}`)?.value??'';const title=val('title').trim();if(stage5Kind!=='grade'&&!title)return;
 let logAction='',logTitle='';
 if(stage5Kind==='task'){
  const old=stage5EditId?tasks.find(t=>t.id===stage5EditId):null;
  const oldSubtasks=Array.isArray(old?.subtasks)?old.subtasks:[];
  const used=new Set();
  const lines=val('subtasks').split(/\r?\n/).map(line=>line.trim()).filter(Boolean).slice(0,30);
  const subtasks=lines.map((line,index)=>{
   const matchIndex=oldSubtasks.findIndex((item,itemIndex)=>!used.has(itemIndex)&&String(item?.title||'').trim()===line);
   if(matchIndex>=0){used.add(matchIndex);const item=oldSubtasks[matchIndex];return {id:item.id||('sub-'+(index+1)),title:line.slice(0,140),done:Boolean(item.done)};}
   return {id:'sub-'+Date.now().toString(36)+'-'+index+'-'+Math.random().toString(36).slice(2,5),title:line.slice(0,140),done:false};
  });
  const obj={id:stage5EditId??nextId(tasks),title,desc:val('desc').trim(),subject:val('subject').trim().slice(0,80),due:val('due'),priority:val('priority'),status:val('status'),subtasks};
  if(obj.status==='done')obj.completedAt=(old&&old.status==='done'&&old.completedAt)?old.completedAt:new Date().toISOString();else delete obj.completedAt;
  if(stage5EditId)tasks=tasks.map(t=>t.id===stage5EditId?obj:t);else tasks.push(obj);
  logAction=stage5EditId?'Изменение задачи':'Новая задача';logTitle=title;
 }
 if(stage5Kind==='slot'){const [hour,minute]=val('time').split(':');const repeatWeeks=Number(val('repeatWeeks'))===2?2:1;let startDate=val('startDate'),endDate=val('endDate');if(repeatWeeks===2&&!startDate)startDate=stage5Today();if(startDate&&endDate&&endDate<startDate){toast('Дата окончания не может быть раньше даты начала','error');return;}const obj={id:stage5EditId??nextId(timetableSlots),title,desc:val('desc').trim(),day:Number(val('day')),hour:Number(hour),minute,repeatWeeks,startDate,endDate};if(stage5EditId)timetableSlots=timetableSlots.map(t=>t.id===stage5EditId?obj:t);else timetableSlots.push(obj);logAction=stage5EditId?'Изменение занятия':'Новое занятие';logTitle=title;}
 if(stage5Kind==='goal'){const obj={id:stage5EditId??nextId(semesterGoals),title,category:val('category'),desc:val('desc').trim(),deadline:val('deadline'),progress:Math.max(0,Math.min(100,Number(val('progress'))||0))};if(stage5EditId)semesterGoals=semesterGoals.map(t=>t.id===stage5EditId?obj:t);else semesterGoals.push(obj);logAction=stage5EditId?'Изменение цели':'Новая цель';logTitle=title;}
 if(stage5Kind==='grade'){const subject=val('subject').trim(),score=Number(val('score')),obj={id:stage5EditId??nextId(grades),subject,score,date:val('date')||stage5Today(),note:val('note').trim()};if(stage5EditId)grades=grades.map(t=>t.id===stage5EditId?obj:t);else grades.push(obj);logAction=stage5EditId?'Изменение оценки':'Новая оценка';logTitle=`${subject}: ${score}`;}
 if(logAction)log(logAction,logTitle);
 persistStage4();closeModal('stage5Modal');renderStage4();renderGrades();toast(stage5EditId?'Изменения сохранены':'Запись добавлена');});

$('stage5Close').addEventListener('click',()=>closeModal('stage5Modal'));

$('stage5Cancel').addEventListener('click',()=>closeModal('stage5Modal'));

const taskStatusByTarget={todoTasks:'todo',doingTasks:'doing',doneTasks:'done'};

let draggedTaskId=null;

$('tasksSection').addEventListener('dragstart',e=>{const card=e.target.closest('.task-card[draggable="true"]');if(!card)return;draggedTaskId=Number(card.dataset.taskId);card.classList.add('dragging');e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',String(draggedTaskId));});

$('tasksSection').addEventListener('dragend',e=>{const card=e.target.closest('.task-card');if(card)card.classList.remove('dragging');document.querySelectorAll('.task-column').forEach(c=>c.classList.remove('drag-over'));draggedTaskId=null;});

document.querySelectorAll('.task-column').forEach(col=>{col.addEventListener('dragover',e=>{e.preventDefault();col.classList.add('drag-over');e.dataTransfer.dropEffect='move';});col.addEventListener('dragleave',e=>{if(!col.contains(e.relatedTarget))col.classList.remove('drag-over');});col.addEventListener('drop',e=>{e.preventDefault();col.classList.remove('drag-over');const target=col.querySelector('.task-list')?.id,status=taskStatusByTarget[target],id=draggedTaskId||Number(e.dataTransfer.getData('text/plain'));const t=tasks.find(x=>x.id===id);if(t&&status&&t.status!==status){t.status=status;if(status==='done')t.completedAt=t.completedAt||new Date().toISOString();else delete t.completedAt;log('Статус задачи',`${t.title}: ${TASK_STATUS_LABELS[status]||status}`);persistStage4();renderTasks();toast('Статус задачи обновлён');}});});

function taskCardHTML(t,draggable=true){
 const overdue=isTaskOverdue(t);
 const dueText=!t.due?'Без срока':overdue?`Просрочено · ${taskDate(t.due)}`:`До ${taskDate(t.due)}`;
 const subject=String(t.subject||'').trim(),progress=taskProgress(t);
 const subjectHtml=subject?`<span class="task-subject">${safeText(subject)}</span>`:'';
 const progressHtml=progress.total?`<div class="task-progress"><div class="task-progress-label"><span>Этапы</span><b>${progress.done}/${progress.total}</b></div><div class="task-progress-bar"><i style="width:${progress.percent}%"></i></div></div>`:'';
 return `<article class="task-card${overdue?' overdue':''}"${draggable?' draggable="true"':''} data-task-id="${t.id}"><div class="task-card-top"><h3>${safeText(t.title)}</h3><span class="task-priority ${t.priority}">${t.priority==='high'?'Важно':t.priority==='low'?'Низкий':'Обычный'}</span></div>${subjectHtml}${t.desc?`<p>${safeText(t.desc)}</p>`:''}${Number(t.copyCount)>1?`<p class="task-copy-note">Запись ${Number(t.copyIndex)||1} из ${Number(t.copyCount)} в журнале</p>`:''}${progressHtml}<div class="task-card-foot"><span class="task-due${overdue?' is-overdue':''}">${dueText}</span><div class="task-actions"><button data-task-detail="${t.id}" title="Этапы и вложения" aria-label="Этапы и вложения">☰</button><button data-task-prev="${t.id}" title="Предыдущий статус">←</button><button data-task-next="${t.id}" title="Следующий статус">→</button><button data-task-edit="${t.id}" title="Изменить">✎</button><button data-task-delete="${t.id}" title="Удалить">×</button></div></div></article>`;
}

function renderTasksListBody(){
 let status=listModalState.taskStatus;if(!TASK_STATUS_ORDER.includes(status)){status='todo';listModalState.taskStatus=status;}
 const items=tasks.filter(t=>t.status===status),label=TASK_STATUS_LABELS[status];
 listModalSetHead('Все задачи',`${label} · ${items.length} ${plural(items.length,['задача','задачи','задач'])}`);
 listModalSetBody(items.length?`<div class="task-list list-tasks-modal">${items.map(t=>taskCardHTML(t,false)).join('')}</div>`:'<div class="empty"><div style="font-size:30px">✓</div><b>В этом столбце пусто</b><span>Выберите другой столбец или добавьте новую задачу.</span></div>');
 listModalSetHint(items.length?'Меняйте статус стрелками ← →, редактируйте и удаляйте задачи прямо здесь.':'');
}

function renderTasksListModal(){
 let status=listModalState.taskStatus;if(!TASK_STATUS_ORDER.includes(status)){status='todo';listModalState.taskStatus=status;}
 const counts={};TASK_STATUS_ORDER.forEach(s=>{counts[s]=tasks.filter(t=>t.status===s).length;});
 listModalSetTools(`<div class="list-tools-row"><label class="list-filter" for="listTaskStatus"><span>Столбец</span><select class="field" id="listTaskStatus" data-list-filter="task-status">${TASK_STATUS_ORDER.map(s=>`<option value="${s}"${s===status?' selected':''}>${TASK_STATUS_LABELS[s]} · ${counts[s]}</option>`).join('')}</select></label><span class="list-tools-note">Полный список задач</span></div>`);
 renderTasksListBody();
}

function handleTaskAction(e){
 const b=e.target.closest('[data-task-detail],[data-task-next],[data-task-prev],[data-task-edit],[data-task-delete]');if(!b)return;
 const id=Number(b.dataset.taskDetail||b.dataset.taskNext||b.dataset.taskPrev||b.dataset.taskEdit||b.dataset.taskDelete);
 if(b.dataset.taskDetail)openTaskDetail(id);
 else if(b.dataset.taskNext)moveTask(id,1);
 else if(b.dataset.taskPrev)moveTask(id,-1);
 else if(b.dataset.taskEdit)editTask(id);
 else if(b.dataset.taskDelete){const task=tasks.find(x=>x.id===id);if(!task||!confirm(`Удалить задачу «${task.title}»? Она переместится в корзину, откуда её можно восстановить.`))return;trashAdd('task',task);tasks=tasks.filter(t=>t.id!==id);log('В корзину',`Задача: ${task.title}`);persistStage4();renderAll();toast('Задача перемещена в корзину');}
}

/* ---------- Task detail: stages, attachments and task archive ---------- */

let taskDetailId=null,taskDetailAttachments=[],taskDetailLoading=false,taskDetailError='';

function formatAttachmentSize(bytes){const size=Number(bytes)||0;if(size<1024)return `${size} Б`;if(size<1048576)return `${(size/1024).toFixed(1)} КБ`;return `${(size/1048576).toFixed(2)} МБ`;}

function currentTaskDetail(){return tasks.find(task=>Number(task.id)===Number(taskDetailId))||null;}

function openTaskDetail(id){
 const task=tasks.find(item=>Number(item.id)===Number(id));if(!task)return;
 taskDetailId=Number(task.id);taskDetailAttachments=[];taskDetailError='';taskDetailLoading=true;
 renderTaskDetail();
 if(typeof openModal==='function')openModal('taskDetailModal');
 loadTaskAttachments(taskDetailId);
}

function closeTaskDetail(){
 taskDetailId=null;taskDetailAttachments=[];taskDetailError='';
 if(typeof closeModal==='function')closeModal('taskDetailModal');
}

async function loadTaskAttachments(taskId){
 if(Number(taskId)!==Number(taskDetailId))return;
 taskDetailLoading=true;taskDetailError='';
 renderTaskDetailAttachments();
 if(!(typeof s9User!=='undefined'&&s9User)){taskDetailLoading=false;renderTaskDetailAttachments();return;}
 try{
  const response=await fetch(`/api/attachments?entityType=task&entityId=${encodeURIComponent(taskId)}`,{credentials:'same-origin'});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(data.error||`Не удалось загрузить вложения (${response.status}).`);
  if(Number(taskId)!==Number(taskDetailId))return;
  taskDetailAttachments=Array.isArray(data.attachments)?data.attachments:[];
 }catch(error){if(Number(taskId)===Number(taskDetailId))taskDetailError=error.message||'Не удалось загрузить вложения.';}
 finally{if(Number(taskId)===Number(taskDetailId)){taskDetailLoading=false;renderTaskDetailAttachments();}}
}

function renderTaskDetailAttachments(){
 const host=$('taskAttachments');if(!host)return;
 if(!(typeof s9User!=='undefined'&&s9User)){
  host.innerHTML='<div class="ai-empty">Войдите в аккаунт, чтобы прикреплять фотографии и файлы. После входа вложения будут доступны на всех ваших устройствах.</div>';
  return;
 }
 if(taskDetailLoading){host.innerHTML='<div class="ai-muted">Загружаем вложения…</div>';return;}
 let html='';
 if(taskDetailError)html+=`<div class="ai-journal-warning error">${escapeHTML(taskDetailError)}</div>`;
 html+=taskDetailAttachments.length?`<div class="task-attachment-list">${taskDetailAttachments.map(attachment=>{
  const isImage=String(attachment.mime||'').startsWith('image/');
  const url=`/api/attachments/${encodeURIComponent(attachment.id)}`;
  return `<div class="task-attachment" data-attachment-id="${escapeHTML(attachment.id)}">${isImage?`<a class="task-attachment-preview" href="${url}" target="_blank" rel="noopener"><img src="${url}" alt="${safeText(attachment.name)}" loading="lazy"></a>`:'<span class="task-attachment-icon">📎</span>'}<div class="task-attachment-info"><a href="${url}" target="_blank" rel="noopener">${safeText(attachment.name)}</a><small>${formatAttachmentSize(attachment.size)}${isImage?' · фото':''}</small></div><button type="button" class="task-attachment-remove" data-attachment-delete="${escapeHTML(attachment.id)}" title="Удалить вложение" aria-label="Удалить вложение">×</button></div>`;
 }).join('')}</div>`:'<div class="ai-muted">Вложений пока нет. Прикрепите фото, PDF или документ — файл сохранится на сервере и будет доступен с других устройств.</div>';
 html+=`<div class="task-attachment-upload"><input type="file" id="taskAttachmentInput" accept="image/png,image/jpeg,image/webp,image/gif,application/pdf,.txt,.csv,.doc,.docx,.xls,.xlsx,.zip" hidden><button class="btn" type="button" id="taskAttachmentPick">＋ Прикрепить файл</button><span class="ai-muted" id="taskAttachmentStatus">До 5 МБ: изображения, PDF, TXT, DOC/DOCX, XLS/XLSX, ZIP</span></div>`;
 host.innerHTML=html;
}

function renderTaskDetail(){
 const task=currentTaskDetail(),titleEl=$('taskDetailTitle'),body=$('taskDetailBody');if(!titleEl||!body)return;
 if(!task){titleEl.textContent='Задача';body.innerHTML='<div class="ai-empty">Задача не найдена — возможно, она была удалена.</div>';return;}
 titleEl.textContent=task.title;
 const progress=taskProgress(task),subtasks=Array.isArray(task.subtasks)?task.subtasks:[];
 const subject=String(task.subject||'').trim();
 const priority=task.priority==='high'?'Важно':task.priority==='low'?'Низкий':'Обычный';
 const status=TASK_STATUS_LABELS[task.status]||'К выполнению';
 const subtaskHtml=subtasks.length?subtasks.map((item,index)=>`<div class="task-subtask${item.done?' is-done':''}"><button type="button" class="task-subtask-check" data-subtask-toggle="${index}" aria-pressed="${item.done?'true':'false'}" aria-label="${item.done?'Вернуть этап в работу':'Отметить этап выполненным'}">${item.done?'✓':''}</button><span class="task-subtask-title">${safeText(item.title)}</span><button type="button" class="task-subtask-remove" data-subtask-remove="${index}" title="Убрать этап" aria-label="Убрать этап">×</button></div>`).join(''):'<div class="ai-empty">Этапов пока нет. Добавьте шаги вручную или нажмите «Разбить на этапы».</div>';
 body.innerHTML=`<div class="task-detail-meta">${subject?`<span class="task-subject">${safeText(subject)}</span>`:''}<span class="task-priority ${task.priority}">${priority}</span><span class="ai-pill">${status}</span><span class="task-detail-due${isTaskOverdue(task)?' is-overdue':''}">${task.due?`Срок: ${taskDate(task.due)}`:'Без срока'}</span></div>
  ${task.desc?`<p class="task-detail-desc">${safeText(task.desc)}</p>`:''}
  <div class="task-detail-progress"><div class="task-progress-label"><span>Выполнение этапов</span><b>${progress.total?`${progress.done}/${progress.total} · ${progress.percent}%`:'этапы не заданы'}</b></div><div class="task-progress-bar"><i style="width:${progress.percent}%"></i></div></div>
  <section class="task-detail-section"><h3>Этапы выполнения</h3><div class="task-subtask-list">${subtaskHtml}</div><form id="taskSubtaskForm" class="task-subtask-add"><input class="field" id="taskSubtaskInput" placeholder="Добавить этап…" maxlength="140" autocomplete="off"><button class="btn" type="submit">＋ Этап</button><button class="btn" type="button" id="taskAutoSubtasks">✦ Разбить на этапы</button></form></section>
  <section class="task-detail-section"><h3>Фото и файлы</h3><div id="taskAttachments"><div class="ai-muted">Загружаем вложения…</div></div></section>
  <div class="task-detail-actions"><button class="btn" type="button" id="taskDetailEdit">✎ Редактировать</button><button class="btn" type="button" id="taskDetailNote">✦ В заметку</button><button class="btn danger" type="button" id="taskDetailRemove">В корзину</button><button class="btn primary" type="button" data-close="taskDetailModal">Готово</button></div>`;
 renderTaskDetailAttachments();
}

function autoSubtasksFor(task){
 const title=String(task.title||'').toLowerCase();
 if(/лаб/.test(title))return ['Изучить методичку и требования к работе','Подготовить оборудование, данные и расчёты','Выполнить измерения или вычисления','Оформить отчёт и сформулировать выводы'];
 if(/доклад|реферат|презентац|эссе|сочинен/.test(title))return ['Выбрать тему и собрать источники','Составить план и тезисы','Подготовить текст и слайды','Отрепетировать выступление и проверить факты'];
 if(/экзамен|зачёт|зачет|контрольн/.test(title))return ['Составить список тем и оценить пробелы','Повторить теорию по слабым темам','Решить тренировочные задания','Проверить ответы и разобрать ошибки'];
 return ['Разобраться в условии и требованиях','Найти материалы и примеры','Выполнить основную часть работы','Проверить результат и оформить'];
}

function autoBreakTask(task){
 const steps=autoSubtasksFor(task);
 const existing=new Set((Array.isArray(task.subtasks)?task.subtasks:[]).map(item=>String(item?.title||'').trim().toLowerCase()));
 const additions=steps.filter(step=>!existing.has(step.toLowerCase())).map((step,index)=>({id:'sub-'+Date.now().toString(36)+'-auto-'+index,title:step.slice(0,140),done:false}));
 if(!additions.length){toast('Похожие этапы уже добавлены');return;}
 task.subtasks=[...(Array.isArray(task.subtasks)?task.subtasks:[]),...additions].slice(0,30);
 persistStage4();log('Этапы',`Задача разбита на этапы: ${task.title}`);renderTaskDetail();renderTasks();toast(`Добавлено этапов: ${additions.length}`);
}

async function uploadTaskAttachment(file){
 if(!file||!taskDetailId)return;
 if(!(typeof s9User!=='undefined'&&s9User)){toast('Войдите в аккаунт, чтобы прикреплять файлы','error');return;}
 const task=currentTaskDetail();if(!task)return;
 if(file.size>5*1024*1024){toast('Файл больше 5 МБ','error');return;}
 const status=$('taskAttachmentStatus');if(status)status.textContent='Загружаем файл…';
 try{
  const response=await fetch(`/api/attachments?entityType=task&entityId=${encodeURIComponent(task.id)}&name=${encodeURIComponent(file.name)}`,{method:'POST',credentials:'same-origin',headers:{'Content-Type':file.type||'application/octet-stream'},body:file});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(data.error||`Не удалось загрузить файл (${response.status}).`);
  log('Вложение',`${file.name} · ${task.title}`);if(typeof gameRender==='function')gameRender();
  toast('Файл прикреплён');
  await loadTaskAttachments(taskDetailId);
 }catch(error){toast(error.message||'Не удалось загрузить файл','error');if(status)status.textContent=error.message||'Ошибка загрузки';}
}

async function deleteTaskAttachment(id){
 if(!id||!confirm('Удалить вложение? Файл будет удалён с сервера.'))return;
 try{
  const response=await fetch(`/api/attachments/${encodeURIComponent(id)}`,{method:'DELETE',credentials:'same-origin'});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(data.error||'Не удалось удалить файл.');
  taskDetailAttachments=taskDetailAttachments.filter(item=>String(item.id)!==String(id));
  log('Вложение','Удалено вложение');if(typeof gameRender==='function')gameRender();
  renderTaskDetailAttachments();toast('Вложение удалено');
 }catch(error){toast(error.message||'Не удалось удалить файл','error');}
}

function handleTaskDetailClick(event){
 const target=event.target;
 if(target.closest('[data-close="taskDetailModal"]')){closeTaskDetail();return;}
 const task=currentTaskDetail();if(!task||!target.closest('#taskDetailModal'))return;
 if(target.closest('#taskDetailEdit')){const id=task.id;closeTaskDetail();editTask(id);return;}
 if(target.closest('#taskDetailNote')){const id=task.id;closeTaskDetail();if(typeof notesFromTask==='function')notesFromTask(id);else toast('Модуль заметок ещё не загружен','error');return;}
 if(target.closest('#taskDetailRemove')){if(!confirm(`Удалить задачу «${task.title}»? Она переместится в корзину.`))return;trashAdd('task',task);tasks=tasks.filter(item=>item.id!==task.id);log('В корзину',`Задача: ${task.title}`);persistStage4();closeTaskDetail();renderAll();toast('Задача перемещена в корзину');return;}
 const toggle=target.closest('[data-subtask-toggle]');
 if(toggle){const index=Number(toggle.dataset.subtaskToggle),subtask=Array.isArray(task.subtasks)?task.subtasks[index]:null;if(!subtask)return;subtask.done=!subtask.done;persistStage4();log(subtask.done?'Этап выполнен':'Этап возвращён',`${task.title}: ${subtask.title}`);renderTaskDetail();renderTasks();return;}
 const removeSubtask=target.closest('[data-subtask-remove]');
 if(removeSubtask){const index=Number(removeSubtask.dataset.subtaskRemove);if(!Array.isArray(task.subtasks)||!task.subtasks[index])return;const [removed]=task.subtasks.splice(index,1);persistStage4();log('Этап убран',`${task.title}: ${removed.title}`);renderTaskDetail();renderTasks();return;}
 if(target.closest('#taskAutoSubtasks')){autoBreakTask(task);return;}
 if(target.closest('#taskAttachmentPick')){$('taskAttachmentInput')?.click();return;}
 const deleteAttachment=target.closest('[data-attachment-delete]');if(deleteAttachment){deleteTaskAttachment(deleteAttachment.dataset.attachmentDelete);return;}
}

$('taskDetailModal')?.addEventListener('click',handleTaskDetailClick);
$('taskDetailModal')?.addEventListener('submit',event=>{
 if(event.target.id!=='taskSubtaskForm')return;
 event.preventDefault();
 const task=currentTaskDetail();if(!task)return;
 const input=$('taskSubtaskInput'),title=(input?.value||'').trim();if(!title)return;
 task.subtasks=Array.isArray(task.subtasks)?task.subtasks:[];
 if(task.subtasks.length>=30){toast('Достигнут лимит этапов','error');return;}
 task.subtasks.push({id:'sub-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,5),title:title.slice(0,140),done:false});
 persistStage4();log('Новый этап',`${task.title}: ${title}`);renderTaskDetail();renderTasks();toast('Этап добавлен');
});
$('taskDetailModal')?.addEventListener('change',event=>{
 if(event.target.id==='taskAttachmentInput'){const file=event.target.files?.[0];event.target.value='';if(file)uploadTaskAttachment(file);}
});
$('taskSubjectFilter')?.addEventListener('change',event=>{taskSubjectFilter=event.target.value;renderTasks();});
$('taskArchiveBtn')?.addEventListener('click',event=>{if(typeof openListModal==='function')openListModal('tasks',{status:'done',opener:event.currentTarget});});

$('saveProfileBtn').addEventListener('click',saveStudentProfile);
