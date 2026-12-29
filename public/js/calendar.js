'use strict';

/* Student Diary Pro — Calendar: events, filters, nearest-first ordering and the month grid. */

function eventFilterLabel(filter){return filter==='lesson-past'?'проведённые занятия':filter==='lesson-future'?'предстоящие занятия':filter;}

function eventMatchesFilter(event,filter,startOfDay){
  if(!filter)return true;
  if(filter==='lesson-past')return event.type==='Занятие'&&new Date(event.date).getTime()<startOfDay;
  if(filter==='lesson-future')return event.type==='Занятие'&&new Date(event.date).getTime()>=startOfDay;
  return event.type===filter;
}

function render(){
  const now=Date.now(),todayStart=dayStartMs(now),future=events.filter(e=>new Date(e.date).getTime()>=now).sort((a,b)=>new Date(a.date)-new Date(b.date));
  const lessonEvents=events.filter(e=>e.type==='Занятие');
  $('totalStat').textContent=events.length;
  $('pastLessonStat').textContent=lessonEvents.filter(e=>new Date(e.date).getTime()<todayStart).length;
  $('upcomingLessonStat').textContent=lessonEvents.filter(e=>new Date(e.date).getTime()>=todayStart).length;
  $('examStat').textContent=events.filter(e=>e.type==='Экзамен').length;$('noteStat').textContent=events.filter(e=>e.type==='Заметка').length;
  if(future.length){const next=future[0],diff=new Date(next.date)-now,days=Math.floor(diff/86400000),hours=Math.floor(diff%86400000/3600000),mins=Math.floor(diff%3600000/60000);$('heroTitle').textContent=next.title;$('heroText').textContent=TYPE_LABEL(next.type)+' · '+formatDate(next.date);$('countValue').textContent=days?`${days} дн. ${hours} ч.`:hours?`${hours} ч. ${mins} мин.`:`${mins} мин.`;$('countLabel').textContent='до ближайшего события';}
  else{$('heroTitle').textContent='Всё под контролем';$('heroText').textContent='Нет предстоящих событий. Самое время добавить планы.';$('countValue').textContent='—';$('countLabel').textContent='нет ближайших событий';}
  document.querySelectorAll('.stat').forEach(b=>b.classList.toggle('active',b.dataset.filter===activeFilter));
  const shown=getShownEvents();
  $('resultCount').textContent=`${shown.length} ${plural(shown.length,['запись','записи','записей'])}`;
  if(!shown.length){$('events').innerHTML='<div class="empty"><div style="font-size:34px">✧</div><b>Ничего не найдено</b><span>Измените фильтр или создайте новую запись.</span></div>';}
  else{const preview=shown.slice(0,EVENTS_PREVIEW_LIMIT);$('events').innerHTML=preview.map(eventCardHTML).join('')+(shown.length>preview.length?listOpenButtonHTML('events',shown.length,preview.length):'');}
  syncListModal('events');
}

function newEvent(){ $('eventForm').reset();$('eventId').value='';$('eventModalTitle').textContent='Новая запись';$('eventDate').value=localInputValue(new Date(Date.now()+3600000));openModal('eventModal');}

function editEvent(id){const e=events.find(x=>x.id===Number(id));if(!e)return;$('eventId').value=e.id;$('eventTitle').value=e.title;$('eventType').value=e.type;$('eventDate').value=localInputValue(e.date);$('eventDesc').value=e.desc||'';$('eventModalTitle').textContent='Редактирование записи';openModal('eventModal');}

function saveEvent(ev){ev.preventDefault();const id=$('eventId').value,title=$('eventTitle').value.trim(),type=$('eventType').value,date=$('eventDate').value,desc=$('eventDesc').value.trim();if(!title||!date){toast('Заполните обязательные поля','error');return;}const parsed=new Date(date);if(Number.isNaN(parsed.getTime())){toast('Проверьте дату и время','error');return;}if(id){const item=events.find(e=>e.id===Number(id));if(!item)return;Object.assign(item,{title,type,date:parsed.toISOString(),desc});log('Изменение',title);toast('Запись обновлена');}else{const duplicate=events.some(e=>e.title.toLocaleLowerCase()===title.toLocaleLowerCase()&&e.type===type&&Math.abs(new Date(e.date)-parsed)<300000);if(duplicate&&!confirm('Похоже, такая запись уже есть. Всё равно добавить?'))return;const nextId=Math.max(0,...events.map(e=>Number(e.id)||0))+1;events.push({id:nextId,title,type,date:parsed.toISOString(),desc});log('Добавление',title);toast('Запись добавлена');}persist();closeModal('eventModal');renderAll();}

function deleteEvent(id){const item=events.find(e=>e.id===Number(id));if(!item||!confirm(`Удалить запись «${item.title}»? Она переместится в корзину, откуда её можно восстановить.`))return;trashAdd('event',item);events=events.filter(e=>e.id!==Number(id));persist();log('В корзину',`Запись: ${item.title}`);renderAll();toast('Запись перемещена в корзину');}

$('addBtn').addEventListener('click',newEvent);

$('eventForm').addEventListener('submit',saveEvent);

$('events').addEventListener('click',handleEventAction);

$('stats').addEventListener('click',e=>{const b=e.target.closest('[data-filter]');if(!b)return;activeFilter=activeFilter===b.dataset.filter?'':b.dataset.filter;$('typeFilter').value='';render();});

$('search').addEventListener('input',render);

$('typeFilter').addEventListener('change',()=>{activeFilter='';render();});

$('sort').addEventListener('change',render);

let calendarCursor = new Date(new Date().getFullYear(),new Date().getMonth(),1);

function sameDay(a,b){return a.getFullYear()===b.getFullYear()&&a.getMonth()===b.getMonth()&&a.getDate()===b.getDate();}

function renderCalendar(){
 const y=calendarCursor.getFullYear(),m=calendarCursor.getMonth();
 $('calendarMonth').textContent=new Intl.DateTimeFormat('ru-RU',{month:'long',year:'numeric'}).format(calendarCursor);
 const first=new Date(y,m,1),offset=(first.getDay()+6)%7,start=new Date(y,m,1-offset),today=new Date(),cells=[];
 for(let i=0;i<42;i++){const d=new Date(start);d.setDate(start.getDate()+i);const items=events.filter(e=>sameDay(new Date(e.date),d)).sort((a,b)=>new Date(a.date)-new Date(b.date));
  const chips=items.slice(0,3).map(e=>`<span class="day-chip ${typeClass(e.type)}" title="${escapeHTML(e.title)}">${escapeHTML(e.title)}</span>`).join('');
  cells.push(`<button class="calendar-day ${d.getMonth()!==m?'outside':''} ${sameDay(d,today)?'today':''}" data-calendar-date="${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}"><span class="day-number">${d.getDate()}</span><span class="day-events">${chips}${items.length>3?`<span class="muted">+${items.length-3} ещё</span>`:''}</span></button>`);
 }
 $('calendarGrid').innerHTML=cells.join('');
}

$('prevMonth').addEventListener('click',()=>{calendarCursor.setMonth(calendarCursor.getMonth()-1);renderCalendar();});

$('nextMonth').addEventListener('click',()=>{calendarCursor.setMonth(calendarCursor.getMonth()+1);renderCalendar();});

$('todayMonth').addEventListener('click',()=>{calendarCursor=new Date(new Date().getFullYear(),new Date().getMonth(),1);renderCalendar();});

$('calendarGrid').addEventListener('click',e=>{const cell=e.target.closest('[data-calendar-date]');if(!cell)return;const [y,m,d]=cell.dataset.calendarDate.split('-').map(Number);$('eventForm').reset();$('eventId').value='';$('eventModalTitle').textContent='Новая запись';$('eventDate').value=localInputValue(new Date(y,m-1,d,9,0));openModal('eventModal');});

$('insightAdd').addEventListener('click',newEvent);

function eventSortLabel(){const sort=$('sort').value;return sort==='asc'?'сначала старые':sort==='desc'?'сначала новые':sort==='title'?'по названию':sort==='type'?'по типу':'сначала ближайшие';}

function getShownEvents(){
 const now=Date.now(),todayStart=dayStartMs(now),query=$('search').value.trim().toLocaleLowerCase('ru'),filter=$('typeFilter').value||activeFilter,sort=$('sort').value;
 const shown=events.filter(e=>eventMatchesFilter(e,filter,todayStart)&&(!query||(e.title+' '+e.desc).toLocaleLowerCase('ru').includes(query)));
 const time=e=>new Date(e.date).getTime();
 shown.sort((a,b)=>{
  if(sort==='nearest'){const ta=time(a),tb=time(b),fa=ta>=todayStart,fb=tb>=todayStart;if(fa!==fb)return fa?-1:1;return fa?ta-tb:tb-ta;}
  if(sort==='asc')return time(a)-time(b);
  if(sort==='desc')return time(b)-time(a);
  if(sort==='title')return a.title.localeCompare(b.title,'ru');
  return a.type.localeCompare(b.type,'ru');
 });
 return shown;
}

function eventCardHTML(e){
 const d=new Date(e.date);
 return `<article class="event ${typeClass(e.type)} ${e.done?'is-complete':''}" data-id="${e.id}"><div class="datebox"><b>${d.getDate()}</b><span>${EVENT_MONTHS[d.getMonth()]}</span><small>${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}</small></div><div><h3>${escapeHTML(e.title)}</h3><div class="meta"><span class="tag ${typeClass(e.type)}">${escapeHTML(e.type)}</span><span class="muted">${formatDate(e.date)}</span></div>${e.desc?`<p class="desc">${escapeHTML(e.desc)}</p>`:''}</div><div class="event-buttons"><button data-done="${e.id}" class="done-toggle ${e.done?'is-done':''}" title="${e.done?'Вернуть в активные':'Отметить выполненным'}" aria-label="Статус">${e.done?'✓':'○'}</button><button data-edit="${e.id}" title="Редактировать" aria-label="Редактировать">✎</button><button class="remove" data-delete="${e.id}" title="Удалить" aria-label="Удалить">×</button></div></article>`;
}

function renderEventsListModal(){
 const shown=getShownEvents(),filter=$('typeFilter').value||activeFilter,query=$('search').value.trim();
 let subtitle=shown.length?`${shown.length} ${plural(shown.length,['запись','записи','записей'])} · ${eventSortLabel()}`:'';
 if(filter)subtitle+=` · фильтр: ${eventFilterLabel(filter)}`;
 if(query)subtitle+=` · поиск: «${query}»`;
 listModalSetHead('Все записи',subtitle);
 listModalSetTools('');
 listModalSetBody(shown.length?`<div class="events list-events">${shown.map(eventCardHTML).join('')}</div>`:'<div class="empty"><div style="font-size:30px">✧</div><b>Записей нет</b><span>Измените фильтр или добавьте новую запись.</span></div>');
 listModalSetHint(shown.length?'Отмечайте выполненные, редактируйте и удаляйте записи прямо в этом списке.':'');
}

function handleEventAction(e){
 const done=e.target.closest('[data-done]');
 if(done){const item=events.find(x=>x.id===Number(done.dataset.done));if(!item)return;item.done=!item.done;item.doneAt=item.done?new Date().toISOString():null;item.doneTouched=true;persist();log(item.done?'Выполнено':'Возвращено в план',item.title);renderAll();toast(item.done?'Отмечено как выполненное':'Снова в активных');return;}
 const edit=e.target.closest('[data-edit]'),del=e.target.closest('[data-delete]');
 if(edit)editEvent(edit.dataset.edit);
 if(del)deleteEvent(del.dataset.delete);
}
