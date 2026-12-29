'use strict';

/* Student Diary Pro — AI assistant: chat, recommendations and planning tools (extended in the AI-center stage). */

function addMessage(text,who='bot'){const el=document.createElement('div');el.className='message '+who;el.textContent=text;$('chat').append(el);$('chat').scrollTop=$('chat').scrollHeight;return el;}

function diaryContext(futureOnly=false){const list=(futureOnly?events.filter(e=>new Date(e.date)>=new Date()):events).slice().sort((a,b)=>new Date(a.date)-new Date(b.date));return list.length?list.map(e=>`• ${e.type}: ${e.title}; ${formatDate(e.date)}; ${e.desc||'без описания'}`).join('\n'):'Записей пока нет.';}

async function askAI(promptText,context=diaryContext(),systemExtra=''){if(!settings.apiKey){toast('Сначала добавьте API-ключ в настройках','error');openSettings();return 'Добавьте API-ключ OpenAI в настройках.';}if(aiBusy)return 'Подождите завершения предыдущего запроса.';aiBusy=true;try{const response=await fetch('https://api.openai.com/v1/chat/completions',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+settings.apiKey},body:JSON.stringify({model:settings.model,messages:[{role:'system',content:'Ты полезный помощник студента. Отвечай на русском, ясно и по делу. Учитывай контекст ежедневника, но не выдумывай данные.\n'+systemExtra+'\nКонтекст:\n'+context},...chatHistory,{role:'user',content:promptText}],temperature:.6})});const data=await response.json();if(!response.ok)throw new Error(data.error?.message||`Ошибка API: ${response.status}`);return data.choices?.[0]?.message?.content||'ИИ не вернул ответ.';}catch(err){return 'Не удалось получить ответ: '+err.message;}finally{aiBusy=false;}}

async function sendChat(text){const q=text.trim();if(!q||aiBusy)return;addMessage(q,'user');$('chatInput').value='';chatHistory.push({role:'user',content:q});const pending=addMessage('Готовлю ответ…');const answer=await askAI(q);pending.textContent=answer;chatHistory.push({role:'assistant',content:answer});if(chatHistory.length>12)chatHistory=chatHistory.slice(-12);}

async function analyze(){const prompt='Проанализируй учебную нагрузку по предстоящим событиям. Найди близкие по времени занятия и экзамены, отметь потенциально загруженные дни и предложи практичный план подготовки. Не выдумывай расписание.';addMessage('Проанализируй мою учебную нагрузку','user');const pending=addMessage('Анализирую расписание…');const answer=await askAI(prompt,diaryContext(true));pending.textContent=answer;}

async function smartAdd(){const title=prompt('Как называется событие?');if(!title?.trim())return;const pending=addMessage(`Подбираю параметры для «${title.trim()}»…`);const raw=await askAI(`Для события «${title.trim()}» предложи тип (строго один из: Занятие, Экзамен, Заметка) и краткое описание. Верни только JSON вида {"type":"Занятие","desc":"..."}.`,'','Верни только валидный JSON.');try{const match=raw.match(/\{[\s\S]*\}/);if(!match)throw new Error('Нет JSON');const data=JSON.parse(match[0]);if(!TYPES.includes(data.type))throw new Error('Неизвестный тип');pending.textContent=`Предложение ИИ:\nТип: ${data.type}\nОписание: ${data.desc||'—'}`;if(confirm(`Добавить «${title.trim()}» как «${data.type}»?\n${data.desc||''}`)){const id=Math.max(0,...events.map(e=>Number(e.id)||0))+1;events.push({id,title:title.trim(),type:data.type,date:new Date(Date.now()+3600000).toISOString(),desc:String(data.desc||'')});persist();log('Умное добавление',title.trim());renderAll();toast('Запись добавлена на ближайший час');}}catch{pending.textContent='Не удалось разобрать предложение ИИ. Можно создать запись вручную.';}}

$('aiBtn').addEventListener('click',()=>{openModal('aiModal');});

$('chatForm').addEventListener('submit',e=>{e.preventDefault();sendChat($('chatInput').value);});

$('analyzeBtn').addEventListener('click',analyze);

$('smartAddBtn').addEventListener('click',smartAdd);

let s7Draft=[];

const s7Today=()=>{const d=new Date();d.setHours(0,0,0,0);return d;};

const s7DateKey=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;

const s7Esc=v=>safeText(String(v??''));

function s7Recommendations(){
 const host=$('s7Recommendations');if(!host)return;
 const now=s7Today(),todayKey=s7DateKey(now);
 const open=tasks.filter(t=>t.status!=='done');
 const overdue=open.filter(t=>t.due&&t.due<todayKey);
 const dueSoon=open.filter(t=>t.due&&t.due>=todayKey&&t.due<=s7DateKey(new Date(now.getTime()+3*86400000)));
 const high=open.filter(t=>t.priority==='high');
 const weak={};grades.forEach(g=>(weak[g.subject]??=[]).push(Number(g.score)));
 const weakest=Object.entries(weak).map(([name,a])=>({name,avg:a.reduce((x,y)=>x+y,0)/a.length})).sort((a,b)=>a.avg-b.avg)[0];
 const goalBehind=semesterGoals.filter(g=>Number(g.progress||0)<35);
 const tips=[];
 if(overdue.length)tips.push(['!','Разберите просроченные задачи',`${overdue.length} незавершённых задач уже имеют прошедший срок. Пересмотрите сроки или начните с самой важной.`]);
 if(dueSoon.length)tips.push(['◷','Ближайшие дедлайны',`${dueSoon.length} задач нужно завершить в течение трёх дней. Разделите каждую на небольшие шаги.`]);
 if(high.length&&!overdue.length)tips.push(['◆','Начните с высокого приоритета',`У вас ${high.length} задач с высоким приоритетом. Выделите для них отдельные блоки времени.`]);
 if(weakest)tips.push(['★','Уделите внимание предмету',`Средний балл по предмету «${weakest.name}» — ${weakest.avg.toFixed(2).replace('.',',')}. Запланируйте повторение сложных тем.`]);
 if(goalBehind.length)tips.push(['◎','Вернитесь к целям семестра',`${goalBehind.length} целей имеют прогресс ниже 35%. Выберите один небольшой следующий шаг.`]);
 if(!tips.length)tips.push(['✓','План выглядит сбалансированно','Нет очевидных срочных проблем. Поддерживайте текущий ритм и оставляйте время на отдых.']);
 if(!open.length&&tasks.length===0)tips.push(['＋','Добавьте первую задачу','Запишите ближайшее учебное дело — планировщик сможет распределить его по неделе.']);
 host.innerHTML=tips.map(t=>`<div class="s7-reco"><span class="s7-reco-icon">${t[0]}</span><div><b>${s7Esc(t[1])}</b><p>${s7Esc(t[2])}</p></div></div>`).join('');
 const avg=grades.length?grades.reduce((s,g)=>s+Number(g.score),0)/grades.length:null;
 $('s7Summary').textContent=`Открытых задач: ${open.length}. Завершено: ${tasks.filter(t=>t.status==='done').length}. ${avg===null?'Оценок пока нет.':`Средний балл: ${avg.toFixed(2).replace('.',',')}.`} Целей на семестр: ${semesterGoals.length}.`;
}

function s7IsOccupied(day,hour){
 const weekday=(day.getDay()+6)%7;
 const slotBusy=timetableSlots.some(s=>Number(s.day)===weekday&&Number(s.hour)===hour);
 const eventBusy=events.some(e=>{const d=new Date(e.date);return !Number.isNaN(d.getTime())&&s7DateKey(d)===s7DateKey(day)&&d.getHours()===hour;});
 return slotBusy||eventBusy;
}

function s7Generate(){
 const open=tasks.filter(t=>t.status!=='done').slice().sort((a,b)=>{
  const p={high:0,normal:1,low:2};
  const pa=p[a.priority]??1,pb=p[b.priority]??1;if(pa!==pb)return pa-pb;
  if(a.due&&b.due)return a.due.localeCompare(b.due);
  if(a.due)return -1;if(b.due)return 1;return a.id-b.id;
 });
 if(!open.length){$('s7Plan').innerHTML='<div class="s7-empty">Нет незавершённых задач. Добавьте задачу в разделе «Задачи», чтобы составить план.</div>';$('s7Apply').disabled=true;s7Draft=[];return;}
 const perDay=Number($('s7Blocks').value)||2,startHour=Number($('s7Start').value)||16;
 const draft=[],cursor=s7Today();let taskIndex=0;
 for(let offset=0;offset<7&&taskIndex<open.length;offset++){
  const day=new Date(cursor);day.setDate(cursor.getDate()+offset);
  let count=0;
  for(let h=startHour;h<=21&&count<perDay&&taskIndex<open.length;h++){
   if(s7IsOccupied(day,h))continue;
   const task=open[taskIndex++];
   draft.push({taskId:task.id,title:task.title,date:new Date(day.getFullYear(),day.getMonth(),day.getDate(),h,0,0).toISOString(),hour:h,priority:task.priority||'normal'});
   count++;
  }
 }
 s7Draft=draft;
 if(!draft.length){$('s7Plan').innerHTML='<div class="s7-empty">Не удалось найти свободные часы в выбранном диапазоне. Измените время начала или проверьте расписание.</div>';$('s7Apply').disabled=true;return;}
 const grouped={};draft.forEach(x=>{const d=new Date(x.date),key=s7DateKey(d);(grouped[key]??=[]).push(x);});
 $('s7Plan').innerHTML=Object.entries(grouped).map(([key,items])=>{const d=new Date(key+'T12:00:00');return `<div class="s7-plan-day"><div class="s7-plan-day-head"><b>${d.toLocaleDateString('ru-RU',{weekday:'long',day:'numeric',month:'long'})}</b><span>${items.length} учебн. ${items.length===1?'блок':'блока'}</span></div>${items.map(x=>`<div class="s7-plan-item"><span class="s7-time">${String(x.hour).padStart(2,'0')}:00</span><div><strong>${s7Esc(x.title)}</strong><small>${x.priority==='high'?'Высокий приоритет':x.priority==='low'?'Низкий приоритет':'Обычный приоритет'} · блок 45 минут</small></div></div>`).join('')}</div>`;}).join('');
 $('s7Apply').disabled=false;
}

$('s7Generate').addEventListener('click',s7Generate);

$('s7Refresh').addEventListener('click',()=>{s7Recommendations();toast('Рекомендации обновлены');});

$('s7Apply').addEventListener('click',()=>{
 if(!s7Draft.length)return;
 let added=0;
 s7Draft.forEach(x=>{
  const duplicate=events.some(e=>e.title===`Подготовка: ${x.title}`&&Math.abs(new Date(e.date)-new Date(x.date))<60000);
  if(duplicate)return;
  events.push({id:nextId(events),title:`Подготовка: ${x.title}`,type:'Занятие',date:x.date,desc:'Учебный блок на 45 минут, созданный умным планировщиком.'});
  added++;
 });
 if(added){persist();log('Умный план',`Добавлено блоков: ${added}`);renderAll();toast(`В календарь добавлено блоков: ${added}`);}
 else toast('Эти блоки уже есть в календаре');
 $('s7Apply').disabled=true;
});

$('s7OpenAi').addEventListener('click',()=>{openModal('aiModal');});

function s12RenderPlanner(){
 const exams=events.filter(e=>e.type==='Экзамен'&&!e.done&&new Date(e.date)>new Date()).sort((a,b)=>new Date(a.date)-new Date(b.date));
 $('s12ExamSelect').innerHTML='<option value="">Выберите экзамен</option>'+exams.map(e=>`<option value="${Number(e.id)}">${escapeHTML(e.title)} — ${new Date(e.date).toLocaleDateString('ru-RU')}</option>`).join('');
}

function s12BuildStudyPlan(){
 const exam=events.find(e=>e.id===Number($('s12ExamSelect').value));
 if(!exam){toast('Выберите предстоящий экзамен','error');return;}
 const minutes=Math.max(15,Math.min(240,Number($('s12Minutes').value)||60));
 const days=Math.max(1,Math.min(21,Math.ceil((new Date(exam.date)-Date.now())/86400000)));
 const count=Math.min(days,10),created=[];
 for(let i=0;i<count;i++){
  const d=new Date();d.setDate(d.getDate()+i);d.setHours(17,0,0,0);
  if(d>=new Date(exam.date))break;
  const title=`Подготовка: ${exam.title} · блок ${i+1}`;
  if(events.some(e=>e.title===title))continue;
  const id=Math.max(0,...events.map(e=>Number(e.id)||0))+1;
  const item={id,title,type:'Занятие',date:d.toISOString(),desc:`Планировщик: ${minutes} минут подготовки. Повторите материал, решите практические задания и отметьте пробелы.`,done:false};
  events.push(item);created.push(item);
 }
 persist();log('План подготовки',`${exam.title}: ${created.length} блоков`);
 $('s12PlanPreview').innerHTML=created.length?created.map(e=>`<div class="s12-plan-row"><span>${escapeHTML(e.title)}</span><b>${new Date(e.date).toLocaleDateString('ru-RU')}</b></div>`).join(''):'<small class="s12-muted">Подходящие блоки уже существуют или экзамен слишком близко.</small>';
 renderAll();s12RenderPlanner();if(s9User)s12QueueSync();toast(`Создано блоков подготовки: ${created.length}`);
}

$('s12BuildPlan').addEventListener('click',s12BuildStudyPlan);
