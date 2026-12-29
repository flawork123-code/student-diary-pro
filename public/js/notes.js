'use strict';

/* Student Diary Pro — Smart notes: summaries, folders, search, templates and attachments. */

const NOTES_KEY='studentDiary.notes';
const NOTE_CONTENT_LIMIT=12000;
const NOTE_MAX_COUNT=300;
const NOTE_CLOUD_BUDGET=850*1024;

function noteNewUid(){
 const random=(globalThis.crypto&&typeof globalThis.crypto.randomUUID==='function')?globalThis.crypto.randomUUID().replace(/-/g,''):`${Date.now().toString(36)}${Math.random().toString(36).slice(2,10)}`;
 return 'note-'+random.slice(0,24);
}

function noteEntityKey(note){return String(note&&note.uid?note.uid:note&&note.id!==undefined?note.id:'');}

function notesNormalize(raw){
 const list=Array.isArray(raw)?raw:[],out=[],seen=new Set(),seenUids=new Set();
 for(const item of list){
  if(!item||typeof item!=='object')continue;
  const content=String(item.content||'').slice(0,NOTE_CONTENT_LIMIT);
  const firstLine=content.split(/\r?\n/).map(line=>line.trim()).find(Boolean)||'';
  const title=String(item.title||'').trim().slice(0,160)||firstLine.slice(0,80)||'Без названия';
  const rawId=Number(item.id);
  let id=rawId;
  if(!Number.isFinite(id)||id<=0||seen.has(id))id=out.reduce((max,note)=>Math.max(max,Number(note.id)||0),0)+1;
  while(seen.has(id))id++;
  seen.add(id);
  let uid=String(item.uid||'').trim().slice(0,80);
  if(!uid)uid=(Number.isFinite(rawId)&&rawId>0&&id===rawId)?String(rawId):'';
  if(!uid||seenUids.has(uid)){do{uid=noteNewUid();}while(seenUids.has(uid));}
  seenUids.add(uid);
  const created=new Date(item.createdAt),updated=new Date(item.updatedAt);
  const tags=Array.from(new Set((Array.isArray(item.tags)?item.tags:[]).map(tag=>String(tag||'').trim().replace(/^#/,'')).filter(Boolean).map(tag=>tag.slice(0,30)))).slice(0,8);
  out.push({
   id,uid,title,content,
   folder:String(item.folder||'').trim().slice(0,60),
   tags,pinned:Boolean(item.pinned),
   createdAt:Number.isNaN(created.getTime())?new Date().toISOString():created.toISOString(),
   updatedAt:Number.isNaN(updated.getTime())?new Date().toISOString():updated.toISOString()
  });
  if(out.length>=NOTE_MAX_COUNT)break;
 }
 return out;
}

let notes=notesNormalize(safeParse(NOTES_KEY,[]));
let noteSearch='',noteFolderFilter='',noteSort='updated',noteEditId=null,noteAttachments=[],noteAttachmentsLoading=false,noteAttachmentsError='';

function notesSaveLocal(){try{stateSet(NOTES_KEY,JSON.stringify(notes));}catch{}}

function persistNotes(options={}){
 notes=notesNormalize(notes);
 notesSaveLocal();
 if(options.sync!==false){
  if(typeof s12QueueSync==='function')s12QueueSync();
  if(typeof s8ScheduleSnapshot==='function')s8ScheduleSnapshot();
 }
}

function notesFolders(){
 const folders=new Set(notes.map(note=>String(note.folder||'').trim()).filter(Boolean));
 return Array.from(folders).sort((a,b)=>a.localeCompare(b,'ru'));
}

function notesSubjectSuggestions(){
 const subjects=new Set();
 (Array.isArray(grades)?grades:[]).forEach(grade=>{const subject=String(grade.subject||'').trim();if(subject)subjects.add(subject);});
 (Array.isArray(tasks)?tasks:[]).forEach(task=>{const subject=String(task.subject||'').trim();if(subject)subjects.add(subject);});
 return Array.from(subjects).sort((a,b)=>a.localeCompare(b,'ru'));
}

function notesSnippet(content){
 return String(content||'').replace(/```[\s\S]*?```/g,' ').replace(/[#>*_`~\-]+/g,' ').replace(/\s+/g,' ').trim().slice(0,200);
}

function notesWordCount(content){const text=String(content||'').trim();return text?text.split(/\s+/).length:0;}

function notesCloudLimitMessage(){return 'Облачная копия почти заполнена (лимит 900 КБ). Сократите текст или удалите старые заметки, чтобы синхронизация продолжилась.';}

function notesFitsCloud(candidateNotes){
 if(typeof s9Payload!=='function')return true;
 try{const payload=s9Payload();payload.notes=candidateNotes;return new Blob([JSON.stringify(payload)]).size<=NOTE_CLOUD_BUDGET;}catch{return true;}
}

function notesFiltered(){
 const query=noteSearch.trim().toLowerCase();
 return notes.filter(note=>{
  if(noteFolderFilter&&String(note.folder||'').trim()!==noteFolderFilter)return false;
  if(!query)return true;
  const haystack=`${note.title}\n${note.content}\n${note.folder}\n${note.tags.join(' ')}`.toLowerCase();
  return haystack.includes(query);
 }).sort((a,b)=>{
  if(a.pinned!==b.pinned)return a.pinned?-1:1;
  if(noteSort==='title')return a.title.localeCompare(b.title,'ru');
  if(noteSort==='created')return new Date(b.createdAt)-new Date(a.createdAt);
  return new Date(b.updatedAt)-new Date(a.updatedAt);
 });
}

function notesRenderCard(note){
 const folder=String(note.folder||'').trim(),tags=Array.isArray(note.tags)?note.tags:[];
 const words=notesWordCount(note.content),snippet=notesSnippet(note.content);
 return `<article class="note-card${note.pinned?' is-pinned':''}" data-note-id="${note.id}">
  <div class="note-card-head"><button type="button" class="note-pin${note.pinned?' is-pinned':''}" data-note-pin="${note.id}" title="${note.pinned?'Открепить':'Закрепить'}" aria-label="${note.pinned?'Открепить заметку':'Закрепить заметку'}">${note.pinned?'★':'☆'}</button><div class="note-card-title"><h3><button type="button" class="note-open" data-note-edit="${note.id}">${safeText(note.title)}</button></h3><div class="note-meta">${folder?`<span class="task-subject">${safeText(folder)}</span>`:''}${tags.map(tag=>`<span class="note-tag">#${safeText(tag)}</span>`).join('')}</div></div></div>
  <p class="note-snippet">${safeText(snippet)||'Пустой конспект — откройте и добавьте материал.'}</p>
  <div class="note-card-foot"><small>${escapeHTML(new Date(note.updatedAt).toLocaleDateString('ru-RU',{day:'numeric',month:'short'}))} · ${words} ${plural(words,['слово','слова','слов'])}</small><div class="note-actions"><button type="button" data-note-edit="${note.id}" title="Открыть заметку" aria-label="Открыть заметку">✎</button><button type="button" data-note-delete="${note.id}" title="Удалить заметку" aria-label="Удалить заметку">×</button></div></div>
 </article>`;
}

function notesRender(){
 const grid=$('notesGrid');if(!grid)return;
 const folders=notesFolders(),filter=$('noteFolderFilter');
 if(noteFolderFilter&&!folders.includes(noteFolderFilter))noteFolderFilter='';
 if(filter){filter.innerHTML='<option value="">Все папки</option>'+folders.map(folder=>`<option value="${escapeHTML(folder)}"${folder===noteFolderFilter?' selected':''}>${escapeHTML(folder)}</option>`).join('');filter.value=noteFolderFilter;}
 const datalist=$('noteFolderList');if(datalist)datalist.innerHTML=Array.from(new Set([...folders,...notesSubjectSuggestions()])).map(folder=>`<option value="${escapeHTML(folder)}"></option>`).join('');
 const shown=notesFiltered();
 if($('noteCount'))$('noteCount').textContent=`${shown.length} ${plural(shown.length,['заметка','заметки','заметок'])}${notes.length!==shown.length?` из ${notes.length}`:''}`;
 if(!shown.length){
  grid.innerHTML=notes.length?`<div class="ai-empty ai-empty-lg"><div class="ai-empty-icon">✎</div><b>Ничего не найдено</b>Измените поисковый запрос или выберите другую папку.<div class="ai-empty-actions"><button class="btn" type="button" data-notes-clear-filter>Сбросить фильтры</button></div></div>`:`<div class="ai-empty ai-empty-lg"><div class="ai-empty-icon">✎</div><b>Заметок пока нет</b>Создайте первый конспект: добавьте текст, папку, теги и при необходимости прикрепите материалы.<div class="ai-empty-actions"><button class="btn primary" type="button" data-note-new>＋ Новая заметка</button></div></div>`;
  return;
 }
 grid.innerHTML=shown.map(notesRenderCard).join('');
}

function notesToast(message,type='success'){if(typeof toast==='function')toast(message,type);}

function notesHandleClick(event){
 const target=event.target;
 if(target.closest('[data-note-new]')){openNoteModal();return;}
 if(target.closest('[data-notes-clear-filter]')){noteSearch='';noteFolderFilter='';if($('noteSearch'))$('noteSearch').value='';notesRender();return;}
 const pin=target.closest('[data-note-pin]');
 if(pin){const note=notes.find(item=>item.id===Number(pin.dataset.notePin));if(!note)return;note.pinned=!note.pinned;note.updatedAt=new Date().toISOString();persistNotes();notesRender();return;}
 const edit=target.closest('[data-note-edit]');
 if(edit){openNoteModal(Number(edit.dataset.noteEdit));return;}
 const del=target.closest('[data-note-delete]');
 if(del){
  const note=notes.find(item=>item.id===Number(del.dataset.noteDelete));if(!note)return;
  if(!confirm(`Удалить заметку «${note.title}»? Она переместится в корзину, откуда её можно восстановить.`))return;
  trashAdd('note',note);notes=notes.filter(item=>item.id!==note.id);persistNotes();log('В корзину',`Заметка: ${note.title}`);renderAll();notesToast('Заметка перемещена в корзину');
 }
}

function notesUpdateWordCount(){
 const el=$('noteWordCount'),words=notesWordCount($('noteContent')?.value||'');
 if(el)el.textContent=`${words} ${plural(words,['слово','слова','слов'])}`;
}

function renderNoteAttachments(){
 const host=$('noteAttachments');if(!host)return;
 if(!noteEditId){host.innerHTML='<div class="ai-muted">Сохраните заметку, затем откройте её снова, чтобы прикрепить материалы.</div>';return;}
 if(!(typeof s9User!=='undefined'&&s9User)){host.innerHTML='<div class="ai-empty">Войдите в аккаунт, чтобы прикреплять материалы к заметкам.</div>';return;}
 if(noteAttachmentsLoading){host.innerHTML='<div class="ai-muted">Загружаем материалы…</div>';return;}
 let html='';
 if(noteAttachmentsError)html+=`<div class="ai-journal-warning error">${escapeHTML(noteAttachmentsError)}</div>`;
 html+=noteAttachments.length?`<div class="task-attachment-list">${noteAttachments.map(attachment=>{
  const isImage=String(attachment.mime||'').startsWith('image/'),url=`/api/attachments/${encodeURIComponent(attachment.id)}`;
  return `<div class="task-attachment" data-attachment-id="${escapeHTML(attachment.id)}">${isImage?`<a class="task-attachment-preview" href="${url}" target="_blank" rel="noopener"><img src="${url}" alt="${safeText(attachment.name)}" loading="lazy"></a>`:'<span class="task-attachment-icon">📎</span>'}<div class="task-attachment-info"><a href="${url}" target="_blank" rel="noopener">${safeText(attachment.name)}</a><small>${formatAttachmentSize(attachment.size)}${isImage?' · фото':''}</small></div><button type="button" class="task-attachment-remove" data-note-attachment-delete="${escapeHTML(attachment.id)}" title="Удалить вложение" aria-label="Удалить вложение">×</button></div>`;
 }).join('')}</div>`:'<div class="ai-muted">Материалов пока нет. Прикрепите фото, PDF или документ — файл сохранится на сервере.</div>';
 html+=`<div class="task-attachment-upload"><input type="file" id="noteAttachmentInput" accept="image/png,image/jpeg,image/webp,image/gif,application/pdf,.txt,.csv,.doc,.docx,.xls,.xlsx,.zip" hidden><button class="btn" type="button" id="noteAttachmentPick">＋ Прикрепить материал</button><span class="ai-muted" id="noteAttachmentStatus">До 5 МБ: изображения, PDF, TXT, DOC/DOCX, XLS/XLSX, ZIP</span></div>`;
 host.innerHTML=html;
}

async function loadNoteAttachments(noteId){
 if(!noteId||Number(noteId)!==Number(noteEditId))return;
 const note=notes.find(item=>Number(item.id)===Number(noteId));
 if(!note){noteAttachments=[];renderNoteAttachments();return;}
 noteAttachmentsLoading=true;noteAttachmentsError='';renderNoteAttachments();
 if(!(typeof s9User!=='undefined'&&s9User)){noteAttachmentsLoading=false;renderNoteAttachments();return;}
 try{
  const response=await fetch(`/api/attachments?entityType=note&entityId=${encodeURIComponent(noteEntityKey(note))}`,{credentials:'same-origin'});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(data.error||`Не удалось загрузить материалы (${response.status}).`);
  if(Number(noteId)!==Number(noteEditId))return;
  noteAttachments=Array.isArray(data.attachments)?data.attachments:[];
 }catch(error){if(Number(noteId)===Number(noteEditId))noteAttachmentsError=error.message||'Не удалось загрузить материалы.';}
 finally{if(Number(noteId)===Number(noteEditId)){noteAttachmentsLoading=false;renderNoteAttachments();}}
}

function openNoteModal(id=null){
 const note=id?notes.find(item=>item.id===Number(id)):null;
 noteEditId=note?note.id:null;noteAttachments=[];noteAttachmentsError='';noteAttachmentsLoading=false;
 if($('noteModalTitle'))$('noteModalTitle').textContent=note?'Заметка':'Новая заметка';
 if($('noteId'))$('noteId').value=note?String(note.id):'';
 if($('noteTitle'))$('noteTitle').value=note?note.title:'';
 if($('noteFolder'))$('noteFolder').value=note?note.folder:(noteFolderFilter||'');
 if($('noteTags'))$('noteTags').value=note?note.tags.join(', '):'';
 if($('noteContent'))$('noteContent').value=note?note.content:'';
 notesUpdateWordCount();renderNoteAttachments();
 if(typeof openModal==='function')openModal('noteModal');
 if(note&&noteEditId)loadNoteAttachments(noteEditId);
}

function closeNoteModal(){
 noteEditId=null;noteAttachments=[];noteAttachmentsError='';
 if(typeof closeModal==='function')closeModal('noteModal');
}

function notesOnAuth(){
 noteSearch='';noteFolderFilter='';
 if($('noteSearch'))$('noteSearch').value='';
 if($('noteFolderFilter'))$('noteFolderFilter').value='';
 if($('noteModal')?.classList.contains('open')&&typeof closeModal==='function')closeModal('noteModal');
 noteEditId=null;noteAttachments=[];noteAttachmentsLoading=false;noteAttachmentsError='';
}

function notesSaveForm(event){
 event.preventDefault();
 let title=String($('noteTitle')?.value||'').trim();
 const content=String($('noteContent')?.value||'').slice(0,NOTE_CONTENT_LIMIT);
 if(!title){title=content.split(/\r?\n/).map(line=>line.trim()).find(Boolean)?.slice(0,80)||'';}
 if(!title&&!content.trim()){notesToast('Добавьте название или текст заметки','error');return;}
 const folder=String($('noteFolder')?.value||'').trim().slice(0,60);
 const tags=Array.from(new Set(String($('noteTags')?.value||'').split(',').map(tag=>tag.trim().replace(/^#/,'')).filter(Boolean).map(tag=>tag.slice(0,30)))).slice(0,8);
 const now=new Date().toISOString();
 if(noteEditId){
  const note=notes.find(item=>item.id===Number(noteEditId));if(!note){closeNoteModal();return;}
  const updated={...note,title:title.slice(0,160),content,folder,tags,updatedAt:now};
  if(!notesFitsCloud(notes.map(item=>item.id===note.id?updated:item))){notesToast(notesCloudLimitMessage(),'error');return;}
  Object.assign(note,updated);
  persistNotes();log('Заметка',`Изменена: ${note.title}`);closeNoteModal();renderAll();notesToast('Заметка сохранена');
 }else{
  if(notes.length>=NOTE_MAX_COUNT){notesToast('Достигнут лимит заметок','error');return;}
  const note={id:nextId(notes),uid:noteNewUid(),title:title.slice(0,160),content,folder,tags,pinned:false,createdAt:now,updatedAt:now};
  if(!notesFitsCloud([note,...notes])){notesToast(notesCloudLimitMessage(),'error');return;}
  notes.unshift(note);persistNotes();log('Заметка',`Создана: ${note.title}`);closeNoteModal();renderAll();notesToast('Заметка создана');
 }
}

function notesInsertTemplate(){
 const area=$('noteContent');if(!area)return;
 const template=['Тема:','','Главная идея:','','Ключевые понятия','- ','','Примеры','- ','','Вопросы для самопроверки','- '].join('\n');
 area.value=area.value.trim()?`${area.value.trim()}\n\n${template}`:template;
 notesUpdateWordCount();area.focus();area.setSelectionRange(area.value.length,area.value.length);
}

async function notesUploadAttachment(file){
 if(!file||!noteEditId)return;
 if(!(typeof s9User!=='undefined'&&s9User)){notesToast('Войдите в аккаунт, чтобы прикреплять материалы','error');return;}
 const note=notes.find(item=>item.id===Number(noteEditId));if(!note)return;
 const entityKey=noteEntityKey(note),editId=noteEditId,ownerId=s9User.id;
 if(file.size>5*1024*1024){notesToast('Файл больше 5 МБ','error');return;}
 const status=$('noteAttachmentStatus');if(status)status.textContent='Загружаем файл…';
 try{
  const response=await fetch(`/api/attachments?entityType=note&entityId=${encodeURIComponent(entityKey)}&name=${encodeURIComponent(file.name)}`,{method:'POST',credentials:'same-origin',headers:{'Content-Type':file.type||'application/octet-stream'},body:file});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(data.error||`Не удалось загрузить файл (${response.status}).`);
  const current=notes.find(item=>Number(item.id)===Number(editId)&&noteEntityKey(item)===entityKey),currentUserId=(typeof s9User!=='undefined'&&s9User)?s9User.id:null;
  if(!current||currentUserId!==ownerId){notesToast('Аккаунт или заметка изменились — файл не добавлен к открытой заметке.','error');if(Number(noteEditId)===Number(editId))renderNoteAttachments();return;}
  current.updatedAt=new Date().toISOString();persistNotes();log('Вложение',`${file.name} · ${current.title}`);notesRender();if(typeof gameRender==='function')gameRender();
  notesToast('Материал прикреплён');
  await loadNoteAttachments(noteEditId);
 }catch(error){notesToast(error.message||'Не удалось загрузить файл','error');if(status)status.textContent=error.message||'Ошибка загрузки';}
}

async function notesDeleteAttachment(id){
 if(!id||!confirm('Удалить вложение? Файл будет удалён с сервера.'))return;
 try{
  const response=await fetch(`/api/attachments/${encodeURIComponent(id)}`,{method:'DELETE',credentials:'same-origin'});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(data.error||'Не удалось удалить файл.');
  const note=notes.find(item=>item.id===Number(noteEditId));if(note){note.updatedAt=new Date().toISOString();persistNotes();}
  noteAttachments=noteAttachments.filter(item=>String(item.id)!==String(id));
  log('Вложение','Удалён материал заметки');notesRender();if(typeof gameRender==='function')gameRender();renderNoteAttachments();notesToast('Вложение удалено');
 }catch(error){notesToast(error.message||'Не удалось удалить файл','error');}
}

function notesFromTask(taskId){
 const task=tasks.find(item=>Number(item.id)===Number(taskId));if(!task)return;
 if(notes.length>=NOTE_MAX_COUNT){notesToast('Достигнут лимит заметок','error');return;}
 const now=new Date().toISOString();
 const content=[`Задача: ${task.title}`,task.desc||'',task.due?`Срок: ${taskDate(task.due)}`:''].filter(Boolean).join('\n\n');
 const note={id:nextId(notes),uid:noteNewUid(),title:task.title.slice(0,160),content,folder:String(task.subject||'').trim().slice(0,60),tags:['из задачи'],pinned:false,createdAt:now,updatedAt:now};
 if(!notesFitsCloud([note,...notes])){notesToast(notesCloudLimitMessage(),'error');return;}
 notes.unshift(note);persistNotes();log('Заметка',`Из задачи: ${task.title}`);renderAll();openNoteModal(note.id);
}

function notesResetAll(){
 noteEditId=null;noteAttachments=[];noteAttachmentsError='';noteSearch='';noteFolderFilter='';
 notes=[];notesSaveLocal();
}

$('addNoteBtn')?.addEventListener('click',()=>openNoteModal());
$('notesSection')?.addEventListener('click',notesHandleClick);
$('noteSearch')?.addEventListener('input',event=>{noteSearch=event.target.value;notesRender();});
$('noteFolderFilter')?.addEventListener('change',event=>{noteFolderFilter=event.target.value;notesRender();});
$('noteSort')?.addEventListener('change',event=>{noteSort=event.target.value;notesRender();});
$('noteForm')?.addEventListener('submit',notesSaveForm);
$('noteContent')?.addEventListener('input',notesUpdateWordCount);
$('noteTemplateBtn')?.addEventListener('click',notesInsertTemplate);
$('noteModal')?.addEventListener('click',event=>{
 const target=event.target;
 if(target.closest('[data-close="noteModal"]')){closeNoteModal();return;}
 if(target.closest('#noteAttachmentPick')){$('noteAttachmentInput')?.click();return;}
 const remove=target.closest('[data-note-attachment-delete]');if(remove){notesDeleteAttachment(remove.dataset.noteAttachmentDelete);}
});
$('noteModal')?.addEventListener('change',event=>{
 if(event.target.id==='noteAttachmentInput'){const file=event.target.files?.[0];event.target.value='';if(file)notesUploadAttachment(file);}
});
