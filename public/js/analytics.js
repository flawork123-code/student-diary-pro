'use strict';

/* Student Diary Pro — Analytics: progress, grades, subject statistics and achievements. */

function renderAnalytics(){
 const done=events.filter(e=>e.done).length,total=events.length,rate=total?Math.round(done/total*100):0;
 $('completionRate').textContent=rate+'%';$('doneCount').textContent=done;$('todoCount').textContent=total-done;
 $('progressRing').style.background=document.body.classList.contains('dark')?`conic-gradient(#8b83ef ${rate}%,#26334e ${rate}% 100%)`:`conic-gradient(#7168df ${rate}%,#e9e9f4 ${rate}% 100%)`;
 const labels=['Пн','Вт','Ср','Чт','Пт','Сб','Вс'],counts=Array(7).fill(0);
 events.forEach(e=>counts[(new Date(e.date).getDay()+6)%7]++);
 const max=Math.max(1,...counts);
 $('weekdayChart').innerHTML=counts.map((n,i)=>`<div class="bar-column"><span class="bar-value">${n||''}</span><div class="bar-track"><div class="bar-fill" style="height:${n?Math.max(7,n/max*100):2}%"></div></div><span class="bar-label">${labels[i]}</span></div>`).join('');
 const today=new Date(),end=new Date(today);end.setDate(end.getDate()+7);
 const upcoming=events.filter(e=>!e.done&&new Date(e.date)>=new Date(today.getFullYear(),today.getMonth(),today.getDate())&&new Date(e.date)<end).sort((a,b)=>new Date(a.date)-new Date(b.date));
 $('weekOverview').innerHTML=upcoming.length?upcoming.slice(0,7).map(e=>`<div class="week-row"><span class="week-date">${new Intl.DateTimeFormat('ru-RU',{weekday:'short',day:'numeric'}).format(new Date(e.date))}</span><span class="week-name">${escapeHTML(e.title)}</span><span class="week-type">${escapeHTML(e.type)}</span></div>`).join(''):'<div class="week-empty">На ближайшие 7 дней пока ничего не запланировано.</div>';
 if(!total){$('insightTitle').textContent='Начните с одного шага';$('insightText').textContent='Добавьте первое занятие или экзамен. Здесь появится обзор вашей учебной нагрузки и прогресса.';}
 else if(rate===100){$('insightTitle').textContent='Отличная работа!';$('insightText').textContent='Все ваши записи отмечены как выполненные. Добавьте новые цели, чтобы продолжить планирование.';}
 else{$('insightTitle').textContent=rate>=60?'Хороший темп!':'Всё начинается с плана';$('insightText').textContent=`У вас ${total-done} незавершённых ${plural(total-done,['дело','дела','дел'])}. Отмечайте выполненные события — так будет проще видеть свой прогресс.`;}
}

function gradeQualityLabel(avg){return avg>=4.5?'Отлично':avg>=3.5?'Хорошо':avg>=2.5?'Удовлетворительно':'Нужно подтянуть';}

function renderGrades(){
 const valid=validGrades(),avg=valid.length?valid.reduce((a,g)=>a+Number(g.score),0)/valid.length:0;
 $('gradeAverage').textContent=valid.length?avg.toFixed(2).replace('.',','):'—';
 $('gradeCount').textContent=valid.length?`${valid.length} ${plural(valid.length,['оценка','оценки','оценок'])}`:'Пока нет оценок';
 $('gradeQuality').textContent=valid.length?gradeQualityLabel(avg):'Шкала 1–5';
 const journalCount=valid.filter(g=>g.source==='top-academy').length;
 $('gradeSummary').textContent=valid.length?`${journalCount?`${journalCount} из журнала TOP Academy`:'Только ваши ручные оценки'}${journalCount&&journalCount<valid.length?` · ${valid.length-journalCount} ${plural(valid.length-journalCount,['ручная','ручные','ручных'])}`:''} · среднее по шкале 1–5`: 'Ручные оценки и импорт из журнала появятся здесь.';
 const by={};valid.forEach(g=>{const k=String(g.subject||'Предмет').trim();(by[k]??=[]).push(Number(g.score));});
 const entries=Object.entries(by).map(([subject,arr])=>({subject,avg:arr.reduce((a,b)=>a+b,0)/arr.length,count:arr.length})).sort((a,b)=>b.avg-a.avg||a.subject.localeCompare(b.subject,'ru'));
 $('gradeChart').innerHTML=entries.length?entries.map(v=>`<div class="grade-bar-row"><span class="grade-bar-label" title="${safeText(v.subject)}">${safeText(v.subject)}</span><div class="grade-bar-track"><i style="width:${Math.max(0,Math.min(100,v.avg/5*100))}%"></i></div><b class="grade-bar-value" title="${v.avg.toFixed(2)} · ${v.count} ${plural(v.count,['оценка','оценки','оценок'])}">${v.avg.toFixed(2).replace('.',',')}</b></div>`).join(''):'<div class="grade-empty">Добавьте первую оценку, чтобы увидеть статистику.</div>';
 const ordered=orderGrades(valid),preview=ordered.slice(0,GRADES_PREVIEW_LIMIT);
 $('gradeTotal').textContent=ordered.length?`${ordered.length} ${plural(ordered.length,['запись','записи','записей'])}`:'0 записей';
 $('gradeList').innerHTML=ordered.length?preview.map(gradeRowHTML).join('')+(ordered.length>preview.length?listOpenButtonHTML('grades',ordered.length,preview.length):''):'<div class="empty"><b>Оценок пока нет</b><span>Добавьте результат контрольной, теста или экзамена.</span></div>';
 syncListModal('grades');
}

$('addGradeBtn').addEventListener('click',()=>openStage5Form('grade'));

$('gradeList').addEventListener('click',handleGradeAction);

function validGrades(){return grades.filter(g=>Number.isFinite(Number(g.score))&&Number(g.score)>=1&&Number(g.score)<=5);}

function gradeSubjectName(g){return String(g.subject||'Предмет').trim()||'Предмет';}

function orderGrades(valid){return valid.slice().sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))||gradeSubjectName(a).localeCompare(gradeSubjectName(b),'ru'));}

function gradeRowHTML(g){
 const score=Number(g.score),kind=score>=4.5?'excellent':score>=3.5?'good':score>=2.5?'warning':'low';
 return `<div class="grade-row"><div><div class="grade-subject">${safeText(g.subject)}</div>${g.note?`<div class="grade-note">${safeText(g.note)}</div>`:''}</div><span class="grade-mark mark-${kind}">${score.toLocaleString('ru-RU',{maximumFractionDigits:2})}</span><span class="grade-date">${taskDate(g.date)}</span><div class="grade-actions"><button data-grade-edit="${g.id}" title="Изменить">✎</button><button data-grade-delete="${g.id}" title="Удалить">×</button></div></div>`;
}

function gradeSubjectCounts(valid){
 const map=new Map();
 valid.forEach(g=>{const name=gradeSubjectName(g);map.set(name,(map.get(name)||0)+1);});
 return [...map.entries()].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],'ru'));
}

function renderGradesListBody(){
 const valid=validGrades(),ordered=orderGrades(valid),subject=listModalState.gradeSubject;
 const items=subject==='all'?ordered:ordered.filter(g=>gradeSubjectName(g)===subject);
 const countLabel=`${valid.length} ${plural(valid.length,['оценка','оценки','оценок'])}`;
 listModalSetBody(items.length?`<div class="grade-list list-grades-modal">${items.map(gradeRowHTML).join('')}</div>`:`<div class="empty"><div style="font-size:30px">✧</div><b>Оценок нет</b><span>${subject==='all'?'Добавьте первую оценку, чтобы увидеть историю.':`По предмету «${escapeHTML(subject)}» записей не осталось.`}</span></div>`);
 listModalSetHint(valid.length?(subject==='all'?`Показаны все ${countLabel}.`:`Показано ${items.length} из ${countLabel} · ${subject}.`):'');
}

function renderGradesListModal(){
 const valid=validGrades(),subjects=gradeSubjectCounts(valid);
 if(listModalState.gradeSubject!=='all'&&!subjects.some(([name])=>name===listModalState.gradeSubject))listModalState.gradeSubject='all';
 const avg=valid.length?valid.reduce((a,g)=>a+Number(g.score),0)/valid.length:0;
 listModalSetHead('Все оценки',valid.length?`${valid.length} ${plural(valid.length,['оценка','оценки','оценок'])} · средний балл ${avg.toFixed(2).replace('.',',')}`:'Оценок пока нет');
 if(!valid.length){listModalSetTools('');listModalSetBody('<div class="empty"><div style="font-size:30px">✧</div><b>Оценок пока нет</b><span>Добавьте результат контрольной, теста или экзамена — история появится здесь.</span></div>');listModalSetHint('');return;}
 listModalSetTools(`<div class="list-tools-row"><label class="list-filter" for="listGradeSubject"><span>Предмет</span><select class="field" id="listGradeSubject" data-list-filter="grade-subject"><option value="all"${listModalState.gradeSubject==='all'?' selected':''}>Все предметы · ${valid.length}</option>${subjects.map(([name,count])=>`<option value="${escapeHTML(name)}"${name===listModalState.gradeSubject?' selected':''}>${escapeHTML(name)} · ${count}</option>`).join('')}</select></label><span class="list-tools-note">Сначала новые</span></div>`);
 renderGradesListBody();
}

function handleGradeAction(e){
 const b=e.target.closest('[data-grade-edit],[data-grade-delete]');if(!b)return;
 const id=Number(b.dataset.gradeEdit||b.dataset.gradeDelete);
 if(b.dataset.gradeEdit)openStage5Form('grade',id);
 else{const item=grades.find(g=>g.id===id);if(!item||!confirm(`Удалить оценку по предмету «${item.subject}» (${item.score})? Она переместится в корзину.`))return;trashAdd('grade',item);grades=grades.filter(g=>g.id!==id);log('В корзину',`Оценка: ${item.subject} — ${item.score}`);persistStage4();renderGrades();renderAll();toast('Оценка перемещена в корзину');}
}

function s12RenderAnalytics(){
 const nums=grades.map(g=>Number(g.score)).filter(n=>Number.isFinite(n)&&n>=1&&n<=5);
 $('s12AvgGrade').textContent=nums.length?(nums.reduce((a,b)=>a+b,0)/nums.length).toFixed(2):'—';
 const done=tasks.filter(t=>t.status==='done').length;
 $('s12TaskRate').textContent=(tasks.length?Math.round(done/tasks.length*100):0)+'%';
 $('s12StudyHours').textContent=(timetableSlots.reduce((a,x)=>a+(Number(x.duration)||60),0)/60).toFixed(1);
 const by={};grades.forEach(g=>{const k=String(g.subject||'Другое');(by[k]??=[]).push(Number(g.score));});
 const rows=Object.entries(by).sort((a,b)=>a[0].localeCompare(b[0],'ru'));
 $('s12SubjectStats').innerHTML=rows.length?rows.map(([name,arr])=>`<div class="s12-subject"><span>${escapeHTML(name)}</span><b>${(arr.reduce((a,b)=>a+b,0)/arr.length).toFixed(2)} / 5 · ${arr.length} оцен.</b></div>`).join(''):'<small class="s12-muted">Добавьте оценки в разделе «Оценки», чтобы увидеть динамику по предметам.</small>';
}

function s12RenderAchievements(){
 if(typeof gameRenderAchievements==='function'){gameRenderAchievements('s12Achievements',true);return;}
 const completed=events.filter(e=>e.done).length,taskDone=tasks.filter(t=>t.status==='done').length,gradeCount=grades.length,examCount=events.filter(e=>e.type==='Экзамен').length;
 const items=[
  ['first_event','Первый шаг','Добавить первую запись',events.length>0],
  ['five_events','Организатор','Создать 5 записей',events.length>=5],
  ['first_done','Дело сделано','Выполнить первую запись',completed>=1],
  ['ten_done','Стабильный темп','Выполнить 10 записей',completed>=10],
  ['task_finish','Исполнитель','Закрыть первую задачу',taskDone>=1],
  ['grade_collector','На пути к знаниям','Добавить первую оценку',gradeCount>=1],
  ['exam_ready','Готов к экзамену','Запланировать экзамен',examCount>=1]
 ];
 items.forEach(([id])=>{if(items.find(x=>x[0]===id)[3])s12Achievements[id]=true;});
 s12SavePrefs();
 $('s12Achievements').innerHTML=items.map(([id,title,desc,earned])=>`<div class="s12-achievement ${earned?'':'locked'}"><span>${earned?'🏅':'🔒'} ${title}<small style="display:block;color:var(--muted);margin-top:3px">${desc}</small></span><b>${earned?'Получено':'В процессе'}</b></div>`).join('');
}
