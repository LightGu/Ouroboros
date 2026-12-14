const AUDIO_EXT = /\.(mp3|wav|ogg|m4a|aac|flac|opus|webm)$/i;
const STORE_KEY = 'sound-deck-meta-v1';
const state = { sounds: [], filter: 'all', query: '', sort: 'name', layout: 'grid', master: 0.8, editingId: null };
const fadeTimers = new Map();
const saved = JSON.parse(localStorage.getItem(STORE_KEY) || '{}');
saved.collections ||= [];
saved.sounds ||= {};
saved.youtube ||= [];
state.master = Number.isFinite(saved.master) ? saved.master : .8;

const $ = s => document.querySelector(s);
const els = { grid: $('#soundGrid'), drop: $('#dropZone'), empty: $('#emptyResults'), count: $('#allCount'), favCount: $('#favoriteCount'), master: $('#masterVolume'), masterValue: $('#masterValue'), playing: $('#playingStatus'), title: $('#viewTitle'), subtitle: $('#viewSubtitle'), collections: $('#collectionList'), rename: $('#renameDialog'), renameInput: $('#renameInput'), fadeInput: $('#fadeInput'), collectionSelect: $('#collectionSelect'), collectionDialog: $('#collectionDialog'), collectionInput: $('#collectionInput'), toast: $('#toast') };

const idFor = file => `${file.name}|${file.size}|${file.lastModified}`;
const baseName = name => name.replace(/\.[^.]+$/, '');
const metaFor = id => (saved.sounds || {})[id] || {};
const collections = () => saved.collections || [];
saved.youtube.forEach(y => state.sounds.push({ ...y, type:'youtube', playing:false }));
function persist() {
  saved.master = state.master;
  saved.collections ||= [];
  saved.sounds ||= {};
  state.sounds.forEach(s => saved.sounds[s.id] = { name:s.name, favorite:s.favorite, collection:s.collection, volume:s.volume, fadeIn:s.fadeIn||0 });
  saved.youtube = state.sounds.filter(s=>s.type==='youtube').map(({id,videoId,name,favorite,collection,volume,fadeIn})=>({id,videoId,name,favorite,collection,volume,fadeIn:fadeIn||0}));
  localStorage.setItem(STORE_KEY, JSON.stringify(saved));
}
function notify(text) { els.toast.textContent = text; els.toast.classList.add('show'); clearTimeout(notify.t); notify.t = setTimeout(()=>els.toast.classList.remove('show'), 1800); }
function addFiles(files) {
  const incoming = [...files].filter(f => f.type.startsWith('audio/') || AUDIO_EXT.test(f.name));
  let added = 0;
  incoming.forEach(file => {
    const id = idFor(file); if (state.sounds.some(s=>s.id===id)) return;
    const meta = metaFor(id); const audio = new Audio(URL.createObjectURL(file)); audio.preload = 'metadata';
    const sound = { id, type:'local', file, audio, name:meta.name || baseName(file.name), favorite:!!meta.favorite, collection:meta.collection || '', volume:meta.volume ?? 1, fadeIn:meta.fadeIn||0, playing:false };
    audio.addEventListener('ended', ()=>{ cancelFade(sound); sound.playing=false; refreshCard(sound); });
    state.sounds.push(sound); added++;
  });
  persist(); render(); if (added) notify(`${added} ${added===1?'som adicionado':'sons adicionados'}`);
}
function visibleSounds() {
  let list = state.sounds.filter(s => state.filter==='all' || (state.filter==='favorites' ? s.favorite : s.collection===state.filter));
  if (state.query) list = list.filter(s => `${s.name} ${s.file?.name||'youtube'}`.toLowerCase().includes(state.query));
  return [...list].sort((a,b)=> state.sort==='name' ? a.name.localeCompare(b.name,'pt-BR') : (b.file?.lastModified||0)-(a.file?.lastModified||0));
}
function wave(id) { let h=0; for(const c of id) h=(h*31+c.charCodeAt(0))>>>0; return Array.from({length:30},(_,i)=>`<i style="height:${6+((h>>(i%16))*(i+3)%25)}px"></i>`).join(''); }
function esc(s){ const d=document.createElement('div'); d.textContent=s; return d.innerHTML; }
function render() {
  const list = visibleSounds(), total = state.sounds.length;
  els.drop.hidden = total > 0; els.grid.hidden = total === 0; els.empty.hidden = total===0 || list.length>0;
  els.count.textContent=total; els.favCount.textContent=state.sounds.filter(s=>s.favorite).length;
  els.grid.className=`sound-grid ${state.layout==='list'?'list':''}`;
  els.grid.innerHTML = list.map(s=>`<article class="sound-card ${s.type==='youtube'?'youtube-card':''} ${s.playing?'playing':''}" data-id="${esc(s.id)}">
    <div class="card-top"><button class="play-btn" data-action="play" aria-label="${s.playing?'Pausar':'Tocar'} ${esc(s.name)}">${s.playing?'Ⅱ':'▶'}</button><div class="sound-info"><div class="sound-name" title="${esc(s.name)}">${esc(s.name)}</div><div class="sound-file">${s.type==='youtube'?'YouTube · '+esc(s.videoId):esc(s.file.name)+' · '+formatBytes(s.file.size)}${s.fadeIn?` · fade ${s.fadeIn}s`:''}</div></div><button class="more-btn" data-action="edit" title="Editar">•••</button></div>
    ${s.type==='youtube'?`<iframe id="frame-${esc(s.id)}" class="yt-frame" src="https://www.youtube.com/embed/${esc(s.videoId)}?enablejsapi=1&playsinline=1&origin=${encodeURIComponent(location.origin)}" title="Player de ${esc(s.name)}" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe>`:`<div class="waveform">${wave(s.id)}</div>`}
    <div class="card-bottom"><span class="volume-icon">◖</span><input class="range sound-volume" type="range" min="0" max="100" value="${s.volume*100}" aria-label="Volume de ${esc(s.name)}"><span class="tag ${s.type==='youtube'?'youtube-tag':''}">${s.type==='youtube'?'YouTube':esc(s.collection||'Sem coleção')}</span><button class="favorite-btn ${s.favorite?'on':''}" data-action="favorite" title="Favorito">${s.favorite?'★':'☆'}</button></div>
  </article>`).join('');
  renderCollections(); updateHeader(list.length); updatePlaying();
}
function renderCollections(){ els.collections.innerHTML=collections().map(c=>`<div class="collection-item"><button class="nav-item ${state.filter===c?'active':''}" data-filter="${esc(c)}"><span>□</span>${esc(c)} <b>${state.sounds.filter(s=>s.collection===c).length}</b></button><button class="collection-delete" data-delete="${esc(c)}" title="Excluir coleção">×</button></div>`).join(''); }
function updateHeader(n){ const label=state.filter==='all'?'Todos os sons':state.filter==='favorites'?'Favoritos':state.filter; els.title.textContent=label; els.subtitle.textContent=state.sounds.length ? `${n} ${n===1?'som':'sons'} nesta visualização.` : 'Adicione uma pasta para começar.'; document.querySelectorAll('[data-filter]').forEach(b=>b.classList.toggle('active',b.dataset.filter===state.filter)); }
function updatePlaying(){ const n=state.sounds.filter(s=>s.playing).length; els.playing.textContent=n?`${n} ${n===1?'som tocando':'sons tocando'}`:'Nenhum som tocando'; }
function formatBytes(n){ return n<1e6?`${Math.round(n/1024)} KB`:`${(n/1e6).toFixed(1)} MB`; }
function ytCommand(s,func,args=[]){document.getElementById(`frame-${s.id}`)?.contentWindow?.postMessage(JSON.stringify({event:'command',func,args}),'*')}
function applyVolume(s,factor=1){s.fadeProgress=factor;const value=Math.max(0,Math.min(1,s.volume*state.master*factor));if(s.type==='youtube')ytCommand(s,'setVolume',[Math.round(value*100)]);else s.audio.volume=value}
function cancelFade(s){clearInterval(fadeTimers.get(s.id));fadeTimers.delete(s.id);s.fadeProgress=1}
function startFade(s){cancelFade(s);const seconds=Math.max(0,Number(s.fadeIn)||0);if(!seconds){applyVolume(s,1);return}const started=performance.now();applyVolume(s,0);fadeTimers.set(s.id,setInterval(()=>{const progress=Math.min(1,(performance.now()-started)/(seconds*1000));applyVolume(s,progress);if(progress>=1){clearInterval(fadeTimers.get(s.id));fadeTimers.delete(s.id)}},50))}
function refreshCard(s){const card=[...document.querySelectorAll('.sound-card')].find(c=>c.dataset.id===s.id);if(!card)return;card.classList.toggle('playing',s.playing);const b=card.querySelector('.play-btn');b.textContent=s.playing?'Ⅱ':'▶';b.setAttribute('aria-label',`${s.playing?'Pausar':'Tocar'} ${s.name}`);updatePlaying()}
function playToggle(s){if(s.type==='youtube'){s.playing=!s.playing;if(s.playing){startFade(s);ytCommand(s,'playVideo')}else{cancelFade(s);ytCommand(s,'pauseVideo')}refreshCard(s);return}if(s.audio.paused){startFade(s);s.audio.play().catch(()=>notify('Não foi possível tocar este formato.'));s.playing=true}else{cancelFade(s);s.audio.pause();s.playing=false}refreshCard(s)}
function stopAll(){state.sounds.forEach(s=>{cancelFade(s);if(s.type==='youtube')ytCommand(s,'stopVideo');else{s.audio.pause();s.audio.currentTime=0}s.playing=false});document.querySelectorAll('.sound-card').forEach(c=>c.classList.remove('playing'));document.querySelectorAll('.play-btn').forEach(b=>b.textContent='▶');updatePlaying();notify('Tudo parado')}

els.grid.addEventListener('click',e=>{ const card=e.target.closest('.sound-card'); if(!card)return; const s=state.sounds.find(x=>x.id===card.dataset.id); const action=e.target.closest('[data-action]')?.dataset.action; if(action==='play')playToggle(s); if(action==='favorite'){s.favorite=!s.favorite;persist();render()} if(action==='edit')openRename(s); });
els.grid.addEventListener('input',e=>{ if(!e.target.classList.contains('sound-volume'))return; const s=state.sounds.find(x=>x.id===e.target.closest('.sound-card').dataset.id); s.volume=e.target.value/100;applyVolume(s,s.playing?s.fadeProgress??1:1);persist(); });
function openRename(s){ state.editingId=s.id;els.renameInput.value=s.name;els.fadeInput.value=s.fadeIn||0;els.collectionSelect.innerHTML=`<option value="">Sem coleção</option>${collections().map(c=>`<option ${c===s.collection?'selected':''}>${esc(c)}</option>`).join('')}`;els.rename.showModal();setTimeout(()=>els.renameInput.select(),30); }
$('#renameForm').addEventListener('submit',e=>{ if(e.submitter?.value==='cancel')return; const s=state.sounds.find(x=>x.id===state.editingId); const name=els.renameInput.value.trim(); if(name)s.name=name;s.collection=els.collectionSelect.value;s.fadeIn=Math.max(0,Math.min(120,Number(els.fadeInput.value)||0));persist();render(); });
$('#newCollectionBtn').onclick=()=>{els.collectionInput.value='';els.collectionDialog.showModal();setTimeout(()=>els.collectionInput.focus(),30)};
$('#collectionForm').addEventListener('submit',e=>{if(e.submitter?.value==='cancel')return;const n=els.collectionInput.value.trim();if(n&&!collections().includes(n)){saved.collections.push(n);persist();render();notify('Coleção criada')}});
els.collections.addEventListener('click',e=>{const del=e.target.dataset.delete;if(del){if(confirm(`Excluir a coleção “${del}”? Os sons não serão apagados.`)){saved.collections=saved.collections.filter(c=>c!==del);state.sounds.forEach(s=>{if(s.collection===del)s.collection=''});if(state.filter===del)state.filter='all';persist();render()}return}const b=e.target.closest('[data-filter]');if(b){state.filter=b.dataset.filter;render()}});
document.querySelector('nav').addEventListener('click',e=>{const b=e.target.closest('[data-filter]');if(b){state.filter=b.dataset.filter;render()}});
els.master.value=state.master*100;els.masterValue.textContent=`${Math.round(state.master*100)}%`;
els.master.oninput=e=>{state.master=e.target.value/100;els.masterValue.textContent=`${e.target.value}%`;state.sounds.forEach(s=>applyVolume(s,s.playing?s.fadeProgress??1:1));persist()};
$('#stopAllBtn').onclick=stopAll;
$('#addFilesBtn').onclick=()=>$('#fileInput').click();$('#emptyAddBtn').onclick=()=>$('#folderInput').click();$('#addFolderBtn').onclick=()=>$('#folderInput').click();
$('#fileInput').onchange=e=>{addFiles(e.target.files);e.target.value=''};$('#folderInput').onchange=e=>{addFiles(e.target.files);e.target.value=''};
function youtubeId(value){try{const u=new URL(value);if(u.hostname==='youtu.be')return u.pathname.slice(1).split('/')[0];if(u.hostname.endsWith('youtube.com'))return u.searchParams.get('v')||u.pathname.match(/\/(?:shorts|embed)\/([^/?]+)/)?.[1]||''}catch{}return /^[\w-]{11}$/.test(value)?value:''}
$('#addYoutubeBtn').onclick=()=>{$('#youtubeInput').value='';$('#youtubeDialog').showModal();setTimeout(()=>$('#youtubeInput').focus(),30)};
$('#youtubeForm').addEventListener('submit',e=>{if(e.submitter?.value==='cancel')return;const videoId=youtubeId($('#youtubeInput').value.trim());if(!videoId){e.preventDefault();notify('Link do YouTube inválido');return}if(state.sounds.some(s=>s.type==='youtube'&&s.videoId===videoId)){notify('Este vídeo já está na biblioteca');return}state.sounds.push({id:`yt-${videoId}`,type:'youtube',videoId,name:`YouTube · ${videoId}`,favorite:false,collection:'',volume:1,fadeIn:0,playing:false});persist();render();notify('Vídeo adicionado')});
['dragenter','dragover'].forEach(type=>document.addEventListener(type,e=>{e.preventDefault();els.drop.classList.add('dragging')}));
['dragleave','drop'].forEach(type=>document.addEventListener(type,e=>{e.preventDefault();els.drop.classList.remove('dragging')}));document.addEventListener('drop',e=>addFiles(e.dataTransfer.files));
$('#searchInput').oninput=e=>{state.query=e.target.value.trim().toLowerCase();render()};
document.addEventListener('keydown',e=>{if(e.key==='/'&&!/INPUT|SELECT/.test(document.activeElement.tagName)){e.preventDefault();$('#searchInput').focus()}if(e.key==='Escape')stopAll()});
$('#sortBtn').onclick=()=>{state.sort=state.sort==='name'?'recent':'name';$('#sortLabel').textContent=state.sort==='name'?'Nome':'Recentes';render()};
$('#gridBtn').onclick=()=>setLayout('grid');$('#listBtn').onclick=()=>setLayout('list');function setLayout(v){state.layout=v;$('#gridBtn').classList.toggle('active',v==='grid');$('#listBtn').classList.toggle('active',v==='list');render()}
render();
