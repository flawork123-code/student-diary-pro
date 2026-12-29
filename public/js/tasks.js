'use strict';

/* Student Diary Pro — Tasks: kanban, timetable, semester goals, profiles and editor forms. */

function renderTasks(){
 const groups={todo:tasks.filter(t=>t.status==='todo'),doing:tasks.filter(t=>t.status==='doing'),done:tasks.filter(t=>t.status==='done')};
 const completed=groups.done.length,all=tasks.length;
 $('taskSummary').innerHTML=`<div class="task-summary-card"><span>Всего задач</span><b>${all}</b></div><div class="task-summary-card"><span>В работе</span><b>${groups.doing.length}</b></div><div class="task-summary-card"><span>Завершено</span><b>${completed}</b></div>`;
 $('todoTaskCount').textContent=groups.todo.length;$('doingTaskCount').textContent=groups.doing.length;$('doneTaskCount').textContent=groups.done.length;
 const targets={todo:'todoTasks',doing:'doingTasks',done:'doneTasks'};
 Object.entries(groups).forEach(([status,items])=>{
  const preview=items.slice(0,TASKS_PREVIEW_LIMIT);
  $(targets[status]).innerHTML=items.length?preview.map(t=>taskCardHTML(t)).join('')+(items.length>preview.length?listOpenButtonHTML('tasks',items.length,preview.length,{status,compact:true}):''):'<div class="task-empty">Здесь пока пусто</div>';
 });
 syncListModal('tasks');
}

function renderTimetable(){
 const days=['Пн','Вт','Ср','Чт','Пт','Сб','Вс'];
 const hours=Array.from({length:14},(_,i)=>i+8);
 let markup='<div class="time-head">ВРЕМЯ</div>'+days.map(d=>`<div class="day-head">${d}</div>`).join('');
 hours.forEach(h=>{
  markup+=`<div class="time-cell hour">${String(h).padStart(2,'0')}:00</div>`;
  for(let day=0;day<7;day++){
   const slots=timetableSlots.filter(s=>Number(s.day)===day&&Number(s.hour)===h).sort((a,b)=>String(a.minute).localeCompare(String(b.minute)));
   markup+=`<div class="time-cell">${slots.map(s=>`<button class="slot-chip" data-slot-edit="${s.id}">${safeText(s.title)}<small>${String(s.hour).padStart(2,'0')}:${String(s.minute||'00').padStart(2,'0')}</small></button>`).join('')}</div>`;
  }
 });
 $('timetableGrid').innerHTML=markup;
 $('timetableEmpty').hidden=timetableSlots.length>0;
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

$('timetableGrid').addEventListener('click',e=>{const b=e.target.closest('[data-slot-edit]');if(b)editSlot(b.dataset.slotEdit);});

$('addGoalBtn').addEventListener('click',addGoal);

$('goalsGrid').addEventListener('click',e=>{
 const b=e.target.closest('[data-goal-step],[data-goal-edit],[data-goal-delete]');if(!b)return;
 const id=Number(b.dataset.goalStep||b.dataset.goalEdit||b.dataset.goalDelete),g=semesterGoals.find(x=>x.id===id);if(!g)return;
 if(b.dataset.goalStep)g.progress=Math.min(100,(Number(g.progress)||0)+10);
 else if(b.dataset.goalEdit){editGoal(id);return;}
 else if(confirm('Удалить эту цель?'))semesterGoals=semesterGoals.filter(x=>x.id!==id);
 persistStage4();renderGoals();
});

let stage5Kind='',stage5EditId=null;

const stage5Today=()=>new Date().toISOString().slice(0,10);

function stage5Field(label,id,value='',type='text',extra=''){return `<div class="form-row"><label for="s5_${id}">${label}</label><input class="field" id="s5_${id}" type="${type}" value="${safeText(value)}" ${extra}></div>`;}

function stage5Area(label,id,value=''){return `<div class="form-row"><label for="s5_${id}">${label}</label><textarea class="field" id="s5_${id}" maxlength="1200">${safeText(value)}</textarea></div>`;}

function stage5Select(label,id,value,options){return `<div class="form-row"><label for="s5_${id}">${label}</label><select class="field" id="s5_${id}">${options.map(o=>`<option value="${o[0]}" ${String(value)===String(o[0])?'selected':''}>${o[1]}</option>`).join('')}</select></div>`;}

function openStage5Form(kind,id=null){stage5Kind=kind;stage5EditId=id===null?null:Number(id);let x=null,fields='',title='';
 if(kind==='task'){x=tasks.find(v=>v.id===stage5EditId)||{};title=stage5EditId?'Изменить задачу':'Новая задача';fields=stage5Field('Название *','title',x.title||'','text','required maxlength="120"')+stage5Area('Описание','desc',x.desc||'')+stage5Field('Срок выполнения','due',x.due||'','date')+stage5Select('Приоритет','priority',x.priority||'normal',[['low','Низкий'],['normal','Обычный'],['high','Высокий']])+stage5Select('Статус','status',x.status||'todo',[['todo','К выполнению'],['doing','В процессе'],['done','Готово']]);}
 if(kind==='slot'){x=timetableSlots.find(v=>v.id===stage5EditId)||{};title=stage5EditId?'Изменить занятие':'Новое занятие';fields=stage5Field('Название *','title',x.title||'','text','required maxlength="100"')+stage5Select('День недели','day',x.day??0,[['0','Понедельник'],['1','Вторник'],['2','Среда'],['3','Четверг'],['4','Пятница'],['5','Суббота'],['6','Воскресенье']])+stage5Field('Время','time',`${String(x.hour??9).padStart(2,'0')}:${String(x.minute??'00').padStart(2,'0')}`,'time','required min="08:00" max="21:59"')+stage5Area('Примечание','desc',x.desc||'')+(stage5EditId?'<button type="button" class="btn danger" id="stage5DeleteSlot">Удалить занятие</button>':'');}
 if(kind==='goal'){x=semesterGoals.find(v=>v.id===stage5EditId)||{};title=stage5EditId?'Изменить цель':'Новая цель';fields=stage5Field('Название *','title',x.title||'','text','required maxlength="120"')+stage5Select('Категория','category',x.category||'Учёба',[['Учёба','Учёба'],['Навыки','Навыки'],['Проект','Проект'],['Личное','Личное']])+stage5Area('Описание','desc',x.desc||'')+stage5Field('Срок','deadline',x.deadline||'','date')+stage5Field('Прогресс, %','progress',x.progress??0,'number','min="0" max="100"');}
 if(kind==='grade'){x=grades.find(v=>v.id===stage5EditId)||{};title=stage5EditId?'Изменить оценку':'Новая оценка';fields=stage5Field('Предмет *','subject',x.subject||'','text','required maxlength="80"')+stage5Select('Оценка','score',x.score||5,[['5','5 — отлично'],['4','4 — хорошо'],['3','3 — удовлетворительно'],['2','2 — неудовлетворительно'],['1','1']])+stage5Field('Дата','date',x.date||stage5Today(),'date','required')+stage5Area('Комментарий','note',x.note||'');}
 $('stage5ModalTitle').textContent=title;$('stage5Fields').innerHTML=fields;const delSlot=$('stage5DeleteSlot');if(delSlot)delSlot.addEventListener('click',()=>{if(confirm('Удалить это занятие из расписания?')){timetableSlots=timetableSlots.filter(v=>v.id!==stage5EditId);persistStage4();closeModal('stage5Modal');renderTimetable();toast('Занятие удалено');}});openModal('stage5Modal');}

$('stage5Form').addEventListener('submit',e=>{e.preventDefault();const val=id=>$(`s5_${id}`)?.value??'';const title=val('title').trim();if(stage5Kind!=='grade'&&!title)return;
 if(stage5Kind==='task'){const obj={id:stage5EditId??nextId(tasks),title,desc:val('desc').trim(),due:val('due'),priority:val('priority'),status:val('status')};if(stage5EditId)tasks=tasks.map(t=>t.id===stage5EditId?obj:t);else tasks.push(obj);}
 if(stage5Kind==='slot'){const [hour,minute]=val('time').split(':');const obj={id:stage5EditId??nextId(timetableSlots),title,desc:val('desc').trim(),day:Number(val('day')),hour:Number(hour),minute};if(stage5EditId)timetableSlots=timetableSlots.map(t=>t.id===stage5EditId?obj:t);else timetableSlots.push(obj);}
 if(stage5Kind==='goal'){const obj={id:stage5EditId??nextId(semesterGoals),title,category:val('category'),desc:val('desc').trim(),deadline:val('deadline'),progress:Math.max(0,Math.min(100,Number(val('progress'))||0))};if(stage5EditId)semesterGoals=semesterGoals.map(t=>t.id===stage5EditId?obj:t);else semesterGoals.push(obj);}
 if(stage5Kind==='grade'){const subject=val('subject').trim(),obj={id:stage5EditId??nextId(grades),subject,score:Number(val('score')),date:val('date')||stage5Today(),note:val('note').trim()};if(stage5EditId)grades=grades.map(t=>t.id===stage5EditId?obj:t);else grades.push(obj);}
 persistStage4();closeModal('stage5Modal');renderStage4();renderGrades();toast(stage5EditId?'Изменения сохранены':'Запись добавлена');});

$('stage5Close').addEventListener('click',()=>closeModal('stage5Modal'));

$('stage5Cancel').addEventListener('click',()=>closeModal('stage5Modal'));

const taskStatusByTarget={todoTasks:'todo',doingTasks:'doing',doneTasks:'done'};

let draggedTaskId=null;

$('tasksSection').addEventListener('dragstart',e=>{const card=e.target.closest('.task-card[draggable="true"]');if(!card)return;draggedTaskId=Number(card.dataset.taskId);card.classList.add('dragging');e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',String(draggedTaskId));});

$('tasksSection').addEventListener('dragend',e=>{const card=e.target.closest('.task-card');if(card)card.classList.remove('dragging');document.querySelectorAll('.task-column').forEach(c=>c.classList.remove('drag-over'));draggedTaskId=null;});

document.querySelectorAll('.task-column').forEach(col=>{col.addEventListener('dragover',e=>{e.preventDefault();col.classList.add('drag-over');e.dataTransfer.dropEffect='move';});col.addEventListener('dragleave',e=>{if(!col.contains(e.relatedTarget))col.classList.remove('drag-over');});col.addEventListener('drop',e=>{e.preventDefault();col.classList.remove('drag-over');const target=col.querySelector('.task-list')?.id,status=taskStatusByTarget[target],id=draggedTaskId||Number(e.dataTransfer.getData('text/plain'));const t=tasks.find(x=>x.id===id);if(t&&status){t.status=status;persistStage4();renderTasks();toast('Статус задачи обновлён');}});});

function taskCardHTML(t,draggable=true){
 const overdue=isTaskOverdue(t);
 const dueText=!t.due?'Без срока':overdue?`Просрочено · ${taskDate(t.due)}`:`До ${taskDate(t.due)}`;
 return `<article class="task-card${overdue?' overdue':''}"${draggable?' draggable="true"':''} data-task-id="${t.id}"><div class="task-card-top"><h3>${safeText(t.title)}</h3><span class="task-priority ${t.priority}">${t.priority==='high'?'Важно':t.priority==='low'?'Низкий':'Обычный'}</span></div>${t.desc?`<p>${safeText(t.desc)}</p>`:''}${Number(t.copyCount)>1?`<p class="task-copy-note">Запись ${Number(t.copyIndex)||1} из ${Number(t.copyCount)} в журнале</p>`:''}<div class="task-card-foot"><span class="task-due${overdue?' is-overdue':''}">${dueText}</span><div class="task-actions"><button data-task-prev="${t.id}" title="Предыдущий статус">←</button><button data-task-next="${t.id}" title="Следующий статус">→</button><button data-task-edit="${t.id}" title="Изменить">✎</button><button data-task-delete="${t.id}" title="Удалить">×</button></div></div></article>`;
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
 const b=e.target.closest('[data-task-next],[data-task-prev],[data-task-edit],[data-task-delete]');if(!b)return;
 const id=Number(b.dataset.taskNext||b.dataset.taskPrev||b.dataset.taskEdit||b.dataset.taskDelete);
 if(b.dataset.taskNext)moveTask(id,1);
 else if(b.dataset.taskPrev)moveTask(id,-1);
 else if(b.dataset.taskEdit)editTask(id);
 else if(b.dataset.taskDelete){if(confirm('Удалить задачу?')){tasks=tasks.filter(t=>t.id!==id);persistStage4();renderTasks();}}
}

$('saveProfileBtn').addEventListener('click',saveStudentProfile);
