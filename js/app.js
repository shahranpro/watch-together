
"use strict";
/* Room: old short codes still work; new rooms are 16+ crypto chars */
let room=location.hash.slice(1);
if(!room){const a=new Uint8Array(12);crypto.getRandomValues(a);
  room=[...a].map(b=>'abcdefghijklmnopqrstuvwxyz0123456789'[b%36]).join('');
  location.hash=room}
document.getElementById('roomid').textContent=room;
document.getElementById('roomcode').textContent='#'+room.slice(0,6);
let name=localStorage.getItem('wtname')||'';
const nameEl=document.getElementById('name');nameEl.value=name;
nameEl.onchange=()=>{name=nameEl.value.trim();localStorage.setItem('wtname',name)};
const myName=()=>name||'Guest';
const clientId='wt-'+Math.random().toString(36).slice(2,10);

/* Privacy: AES-GCM, key+topic derived separately from room code */
let encKey=null,topic=null;
const enc=new TextEncoder(),dec=new TextDecoder();
async function derive(){
  const base=await crypto.subtle.digest('SHA-256',enc.encode('wt-key:'+room));
  encKey=await crypto.subtle.importKey('raw',base,'AES-GCM',false,['encrypt','decrypt']);
  const th=await crypto.subtle.digest('SHA-256',enc.encode('wt-topic:'+room));
  topic='watchtogether/'+[...new Uint8Array(th)].map(b=>b.toString(16).padStart(2,'0')).join('').slice(0,32);
}
async function encryptObj(o){
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const ct=await crypto.subtle.encrypt({name:'AES-GCM',iv},encKey,enc.encode(JSON.stringify(o)));
  return btoa(String.fromCharCode(...iv))+'.'+btoa(String.fromCharCode(...new Uint8Array(ct)));
}
async function decryptStr(s){
  const [ivb,ctb]=s.split('.');
  const iv=Uint8Array.from(atob(ivb),c=>c.charCodeAt(0));
  const ct=Uint8Array.from(atob(ctb),c=>c.charCodeAt(0));
  return JSON.parse(dec.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv},encKey,ct)));
}

const statusEl=document.getElementById('status');
let client=null;
async function pub(o){if(!client||!encKey)return;o.from=myName();o.cid=clientId;
  client.publish(topic,await encryptObj(o))}
let joinedOnce=false,partnerSeen=0,partnerName='';
async function startMqtt(){
  await derive();
  client=mqtt.connect('wss://broker.emqx.io:8084/mqtt',{clientId,keepalive:30,reconnectPeriod:2000});
  client.on('connect',()=>{client.subscribe(topic);client.subscribe(topic+'/recent',{qos:1});statusEl.className='on';statusEl.setAttribute('aria-label','connected');
    if(!joinedOnce){joinedOnce=true;pub({t:'join'})}
    pub({t:'state-req'});resendPending()});
  client.on('reconnect',()=>{statusEl.className='off';statusEl.setAttribute('aria-label','reconnecting')});
  client.on('offline',()=>{statusEl.className='off';statusEl.setAttribute('aria-label','offline')});
  client.on('message',onMessage);
  setInterval(()=>pub({t:'ping'}),15000);
  setInterval(()=>{if(partnerSeen&&Date.now()-partnerSeen>40000){partnerSeen=0;
    sysMsg((partnerName||'Partner')+' offline ho gaya')}},10000);
}

/* Toast + share */
function toast(t){const el=document.getElementById('toast');el.textContent=t;el.classList.add('show');
  setTimeout(()=>el.classList.remove('show'),2200)}
async function share(){try{await navigator.clipboard.writeText(location.href);toast('Link copy ho gaya ✓')}
  catch(e){prompt('Ye link copy karke bhej do:',location.href)}}
document.getElementById('sharebtn').onclick=share;
document.getElementById('sharebtn2').onclick=share;

/* Player: one instance, loadVideoById / cueVideoById */
let yt=null,ytReady=false,currentId=null,currentSite=null,currentFile=null;
const fileEl=document.getElementById('fileplayer');
let fileSuppress=false,filePending=null;
function isDirectVideo(u){try{return /\.(mp4|webm|mov|m4v|m3u8)$/i.test(new URL(u).pathname)}catch(e){return false}}
function fileTitle(u){try{return decodeURIComponent(new URL(u).pathname.split('/').pop())||u}catch(e){return u}}
function stopFile(){filePending=null;try{fileEl.pause();fileEl.removeAttribute('src');fileEl.load()}catch(e){}
  fileEl.hidden=true;currentFile=null}
function applyFile(v){ /* v:{url,time,playing} direct mp4/webm/m3u8 */
  currentFile=v.url;currentId=null;currentSite=null;onVideoLoaded('file',null,v.url);
  document.getElementById('player').style.display='none';fileEl.hidden=false;
  filePending={time:v.time||0,playing:v.playing!==false};fileSuppress=true;
  setOverlay('Loading…');
  if(/\.m3u8($|\?)/i.test(v.url)&&!fileEl.canPlayType('application/vnd.apple.mpegurl')){
    const sc=document.createElement('script');
    sc.src='https://cdn.jsdelivr.net/npm/hls.js@1/dist/hls.min.js';
    sc.onload=()=>{if(window.Hls&&Hls.isSupported()){const h=new Hls();h.loadSource(v.url);h.attachMedia(fileEl)}else setOverlay('Ye stream is phone par nahi chal sakti')};
    sc.onerror=()=>setOverlay('Ye stream load nahi hui');
    document.head.appendChild(sc);
  }else fileEl.src=v.url;
  fileEl.load();
}
fileEl.addEventListener('loadedmetadata',()=>{
  if(filePending){try{fileEl.currentTime=filePending.time||0}catch(e){}
    if(filePending.playing)fileEl.play().catch(()=>{tapBtn.style.display='block'});
    filePending=null}
  setOverlay('');updateRecentTitle(fileTitle(currentFile||''),fileEl.duration||0)});
fileEl.addEventListener('waiting',()=>setOverlay('Buffering…'));
fileEl.addEventListener('playing',()=>{setOverlay('');tapBtn.style.display='none'});
fileEl.addEventListener('error',()=>{if(currentFile)setOverlay('Ye video link nahi chala — direct mp4 link check karo')});
fileEl.addEventListener('play',()=>{if(fileSuppress){fileSuppress=false;return}
  if(!currentFile)return;leader=true;pub({t:'play',file:currentFile,time:fileEl.currentTime})});
fileEl.addEventListener('pause',()=>{if(fileSuppress){fileSuppress=false;return}
  if(!currentFile||fileEl.ended)return;leader=true;pub({t:'pause',file:currentFile,time:fileEl.currentTime})});
/* unified media helpers: YouTube ya direct file */
function hasMedia(){return !!(currentId||currentFile)}
function curTime(){return currentFile?fileEl.currentTime:(yt&&yt.getCurrentTime?yt.getCurrentTime():0)}
function curDur(){return currentFile?(fileEl.duration||0):(yt&&yt.getDuration?yt.getDuration()||0:0)}
function curPlaying(){return currentFile?!fileEl.paused:(!!(yt&&yt.getPlayerState&&yt.getPlayerState()===YT.PlayerState.PLAYING))}
function curSeek(t){if(currentFile){fileSuppress=true;try{fileEl.currentTime=t}catch(e){}}
  else if(yt)yt.seekTo(t,true)}
function curPlay(){if(currentFile){fileSuppress=true;fileEl.play().catch(()=>{tapBtn.style.display='block'})}
  else if(yt)yt.playVideo()}
function curPause(){if(currentFile){fileSuppress=true;fileEl.pause()}else if(yt)yt.pauseVideo()}
function pubPlayPause(){pub({t:curPlaying()?'play':'pause',id:currentId,file:currentFile,time:curTime()})}
let suppressUntilState=null; /* expected state after remote command; don't echo */
let leader=false; /* only last actor sends sync */
window.onYouTubeIframeAPIReady=()=>{ytReady=true;ensurePlayer()};
const overlay=document.getElementById('overlay'),tapBtn=document.getElementById('tapplay');
function setOverlay(t){overlay.textContent=t||'';overlay.style.display=t?'block':'none'}
function ensurePlayer(){
  if(yt||!ytReady)return;
  document.getElementById('player').innerHTML='<div id="yt"></div>';
  yt=new YT.Player('yt',{width:'100%',height:'100%',
    playerVars:{playsinline:1,rel:0,fs:0,controls:0,disablekb:1},
    events:{onReady:()=>{if(pendingLoad){const p=pendingLoad;pendingLoad=null;applyVideo(p)}},
      onStateChange:onState,
      onError:()=>setOverlay('Ye video yahan nahi chal sakti (embed band / link galat)')}});
}
let pendingLoad=null;
function applyVideo(v){ /* v:{id,time,playing} */
  stopFile();document.getElementById('player').style.display='';
  currentId=v.id;currentSite=null;onVideoLoaded('yt',v.id,null);
  if(!yt||!yt.loadVideoById){pendingLoad=v;ensurePlayer();return}
  suppressUntilState=v.playing?YT.PlayerState.PLAYING:YT.PlayerState.PAUSED;
  if(v.playing){yt.loadVideoById({videoId:v.id,startSeconds:v.time||0});checkAutoplay()}
  else yt.cueVideoById({videoId:v.id,startSeconds:v.time||0});
}
function checkAutoplay(){setTimeout(()=>{if(yt&&yt.getPlayerState&&
  yt.getPlayerState()!==YT.PlayerState.PLAYING&&yt.getPlayerState()!==YT.PlayerState.BUFFERING)
  tapBtn.style.display='block'},1500)}
tapBtn.onclick=()=>{tapBtn.style.display='none';if(currentFile)fileEl.play().catch(()=>{});else if(yt)yt.playVideo()};
function onState(e){
  if(e.data===YT.PlayerState.BUFFERING)setOverlay('Buffering…');
  else if([YT.PlayerState.PLAYING,YT.PlayerState.PAUSED,YT.PlayerState.CUED,YT.PlayerState.ENDED].includes(e.data))setOverlay('');
  if(e.data===YT.PlayerState.PLAYING)tapBtn.style.display='none';
  if(suppressUntilState!==null){
    if(e.data===suppressUntilState||e.data===YT.PlayerState.CUED)suppressUntilState=null;
    return; /* remote command echo — never publish */
  }
  if(!currentId)return;
  if(e.data===YT.PlayerState.PLAYING){leader=true;pub({t:'play',id:currentId,time:yt.getCurrentTime()})}
  if(e.data===YT.PlayerState.PAUSED){leader=true;pub({t:'pause',id:currentId,time:yt.getCurrentTime()})}
}
function ytId(u){try{const url=new URL(u);
  if(url.hostname.includes('youtu.be'))return url.pathname.slice(1)||null;
  if(url.hostname.includes('youtube.com')){
    if(url.searchParams.get('v'))return url.searchParams.get('v');
    const m=url.pathname.match(/\/(embed|shorts|live)\/([\w-]+)/);if(m)return m[2]}
  }catch(e){}
  const m=u.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/))([\w-]{6,})/);
  return m?m[1]:null}
function loadUrl(send){
  let u=document.getElementById('url').value.trim();if(!u){toast('Pehle link paste karo');return}
  const id=ytId(u);
  if(id){leader=true;applyVideo({id,time:0,playing:true});
    if(send)pub({t:'video',id,time:0,playing:true})}
  else{
    if(!/^https?:\/\//.test(u))u='https://'+u;
    if(isDirectVideo(u)){leader=true;applyFile({url:u,time:0,playing:true});
      if(send)pub({t:'file',u,time:0,playing:true});return}
    stopFile();document.getElementById('player').style.display='';
    currentSite=u;currentId=null;setOverlay('');onVideoLoaded('site',null,u);
    const f=document.createElement('iframe');f.src=u;f.allow='autoplay;fullscreen';f.allowFullscreen=true;
    const p=document.getElementById('player');p.innerHTML='';p.appendChild(f);yt=null;
    if(send)pub({t:'site',u});
  }
}
document.getElementById('playbtn').onclick=()=>loadUrl(true);
document.getElementById('url').addEventListener('keydown',e=>{if(e.key==='Enter')loadUrl(true)});

/* Sync: only leader, drift >2s */
setInterval(()=>{if(leader&&hasMedia())
  pub({t:'sync',id:currentId,file:currentFile,time:curTime(),playing:curPlaying()})},5000);

/* Fullscreen on wrapper (video+chat), CSS fallback iPhone */
document.getElementById('fsbtn').onclick=()=>{
  const el=document.getElementById('main');
  if(document.body.classList.contains('fake-fs')){document.body.classList.remove('fake-fs');return}
  if(document.fullscreenElement){document.exitFullscreen();return}
  if(el.requestFullscreen)el.requestFullscreen().then(()=>{if(screen.orientation&&screen.orientation.lock)screen.orientation.lock('landscape').catch(()=>{})}).catch(()=>document.body.classList.add('fake-fs'));
  else document.body.classList.add('fake-fs')};

/* Landscape chat open/close (portrait unaffected: class only styled in landscape) */
let unread=0;const badge=document.getElementById('badge');
document.getElementById('closechat').onclick=()=>document.body.classList.add('chat-closed');
document.getElementById('chatFab').onclick=()=>{
  if(document.body.classList.contains('chat-closed')){
    document.body.classList.remove('chat-closed');
    unread=0;badge.style.display='none';scrollMsgs(true);
  }else{document.body.classList.add('chat-closed');msgEl.blur()}};

/* Chat with localStorage history, ids, ack/resend */
const storeKey='wtchat:'+room;
let history=[];try{history=JSON.parse(localStorage.getItem(storeKey)||'[]')}catch(e){}
const seenIds=new Set(history.map(m=>m.id));
let pending=history.filter(m=>m.me&&!m.acked);
function saveHistory(){try{localStorage.setItem(storeKey,JSON.stringify(history.slice(-200)))}catch(e){}}
const msgsEl=document.getElementById('msgs');
let lastFrom=null,lastTime=0;
function nearBottom(){return msgsEl.scrollHeight-msgsEl.scrollTop-msgsEl.clientHeight<120}
function scrollMsgs(force){if(force||nearBottom()){msgsEl.scrollTop=msgsEl.scrollHeight;
  document.getElementById('newmsg').style.display='none'}}
document.getElementById('newmsg').onclick=()=>scrollMsgs(true);
msgsEl.addEventListener('scroll',()=>{if(nearBottom())document.getElementById('newmsg').style.display='none'});
function sysMsg(t){const d=document.createElement('div');d.className='sys';d.textContent=t;
  msgsEl.appendChild(d);scrollMsgs(false)}
function renderMsg(m){
  const wasNear=nearBottom();
  const wrap=document.createElement('div');wrap.className='msg'+(m.me?' me':'');wrap.dataset.id=m.id;
  const bubble=document.createElement('div');bubble.className='bubble';
  if(!m.me){const nm=document.createElement('span');nm.className='msgname';
    nm.textContent=m.from||'Guest';bubble.appendChild(nm)}
  const more=document.createElement('button');more.className='morebtn';more.textContent='⋯';
  more.setAttribute('aria-label','Message options');
  more.onclick=e=>{e.stopPropagation();toggleMoreMenu(wrap,m)};
  bubble.appendChild(more);
  const tx=document.createElement('div');tx.className='msgtext';
  if(m.gif&&/^https:\/\//.test(m.gif)){const img=document.createElement('img');
    img.className='gifimg';img.src=m.gif;img.alt='GIF';img.loading='lazy';tx.appendChild(img)}
  if(m.text)tx.appendChild(document.createTextNode(m.text));
  bubble.appendChild(tx);
  const meta=document.createElement('span');meta.className='msgmeta';
  meta.appendChild(document.createTextNode(
    new Date(m.ts).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})));
  if(m.me){const tk=document.createElement('span');tk.className='ticks';
    tk.textContent=m.acked?'✓✓':'✓';meta.appendChild(tk)}
  bubble.appendChild(meta);
  wrap.appendChild(bubble);msgsEl.appendChild(wrap);
  if(m.me||wasNear)scrollMsgs(true);
  else document.getElementById('newmsg').style.display='block';
  if(!m.me&&document.body.classList.contains('chat-closed')&&document.body.classList.contains('land')){
    unread++;badge.textContent=unread;badge.style.display='inline-block'}
}
function toggleMoreMenu(wrap,m){
  const old=wrap.querySelector('.moremenu');if(old){old.remove();return}
  document.querySelectorAll('.moremenu').forEach(x=>x.remove());
  const menu=document.createElement('div');menu.className='moremenu';
  const cp=document.createElement('button');cp.textContent='Copy';
  cp.onclick=()=>{navigator.clipboard&&navigator.clipboard.writeText(m.text||m.gif||'');
    toast('Copy ho gaya ✓');menu.remove()};
  const del=document.createElement('button');del.textContent='Delete for me';
  del.onclick=()=>{history=history.filter(x=>x.id!==m.id);saveHistory();wrap.remove()};
  menu.append(cp,del);wrap.appendChild(menu);
}
document.addEventListener('pointerdown',e=>{
  if(!e.target.closest('.moremenu')&&!e.target.closest('.morebtn'))
    document.querySelectorAll('.moremenu').forEach(x=>x.remove())});
history.forEach(renderMsg);scrollMsgs(true);
function addMsg(m){if(seenIds.has(m.id))return;seenIds.add(m.id);
  history.push(m);saveHistory();renderMsg(m)}
const msgEl=document.getElementById('msg'),sendBtn=document.getElementById('sendbtn');
let lastTyping=0;
msgEl.addEventListener('input',()=>{
  sendBtn.disabled=!msgEl.value.trim();
  msgEl.style.height='auto';msgEl.style.height=Math.min(msgEl.scrollHeight,90)+'px';
  const now=Date.now();if(now-lastTyping>2000){lastTyping=now;pub({t:'typing'})}});
msgEl.addEventListener('keydown',e=>{
  if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();sendChat()}});
function sendChat(){const v=msgEl.value.trim();if(!v)return;
  const m={id:clientId+'-'+Date.now()+'-'+Math.random().toString(36).slice(2,7),
           from:myName(),text:v,ts:Date.now(),me:true,acked:false};
  addMsg(m);pending.push(m);pub({t:'chat',id:m.id,text:v,ts:m.ts});
  msgEl.value='';sendBtn.disabled=true;msgEl.style.height='auto'}
sendBtn.onclick=sendChat;
function resendPending(){pending.filter(m=>!m.acked)
  .forEach(m=>pub({t:'chat',id:m.id,text:m.text,gif:m.gif,ts:m.ts}))}
setInterval(resendPending,8000);
let typingTimer=null;
function showTyping(from){const el=document.getElementById('typing');
  el.textContent=from+' likh raha/rahi hai…';
  clearTimeout(typingTimer);typingTimer=setTimeout(()=>el.textContent='',2500)}

/* Incoming */
async function onMessage(tp,payload){
  let o;try{o=await decryptStr(payload.toString())}catch(e){return}
  if(o.cid===clientId)return;
  if(o.t==='recent'){mergeRecent(o);return}
  const wasOffline=!partnerSeen;partnerSeen=Date.now();partnerName=o.from||partnerName;
  if(o.t==='join'){sysMsg(o.from+' joined the room');pub({t:'here'})}
  else if(o.t==='here'&&wasOffline)sysMsg(o.from+' online hai');
  else if(o.t==='chat'){addMsg({id:o.id,from:o.from,text:o.text,gif:o.gif,ts:o.ts||Date.now(),me:false});
    pub({t:'ack',id:o.id})}
  else if(o.t==='ack'){const m=history.find(x=>x.id===o.id);
    if(m&&!m.acked){m.acked=true;saveHistory();
      const el=msgsEl.querySelector('[data-id="'+CSS.escape(o.id)+'"] .ticks');
      if(el)el.textContent='✓✓'}}
  else if(o.t==='typing')showTyping(o.from);
  else if(o.t==='video'){leader=false;
    document.getElementById('url').value='https://youtube.com/watch?v='+o.id;
    applyVideo({id:o.id,time:o.time||0,playing:o.playing!==false})}
  else if(o.t==='site'){leader=false;document.getElementById('url').value=o.u;loadUrl(false)}
  else if(o.t==='file'){leader=false;document.getElementById('url').value=o.u;
    applyFile({url:o.u,time:o.time||0,playing:o.playing!==false})}
  else if(o.t==='state-req'){
    if(hasMedia())pub({t:'state',id:currentId,file:currentFile,time:curTime(),playing:curPlaying()});
    else if(currentSite)pub({t:'site',u:currentSite})}
  else if(o.t==='state'&&!hasMedia()){leader=false;
    if(o.file){document.getElementById('url').value=o.file;
      applyFile({url:o.file,time:o.time||0,playing:o.playing!==false})}
    else if(o.id)applyVideo(o)}
  else if(o.t==='sync'&&hasMedia()&&o.id===currentId&&o.file===currentFile){
    leader=false;
    if(Math.abs(curTime()-o.time)>2){curSeek(o.time);
      if(o.playing)curPlay();else curPause()}}
  else if(o.t==='play'||o.t==='pause'){
    leader=false;
    if(o.file&&o.file!==currentFile){document.getElementById('url').value=o.file;
      applyFile({url:o.file,time:o.time,playing:o.t==='play'});return}
    if(!o.file&&o.id&&o.id!==currentId){applyVideo({id:o.id,time:o.time,playing:o.t==='play'});return}
    if(!hasMedia())return;
    if(!currentFile)suppressUntilState=o.t==='play'?YT.PlayerState.PLAYING:YT.PlayerState.PAUSED;
    curSeek(o.time);
    if(o.t==='play'){curPlay();if(!currentFile)checkAutoplay()}else curPause()}
}

/* App switch back: resync */
document.addEventListener('visibilitychange',()=>{
  if(!document.hidden){pub({t:'state-req'});resendPending()}});

startMqtt();

if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});

/* Drawer */
document.getElementById('menubtn').onclick=()=>document.body.classList.add('drawer-open');
document.getElementById('closedrawer').onclick=()=>document.body.classList.remove('drawer-open');
document.getElementById('scrim').onclick=()=>document.body.classList.remove('drawer-open');
document.getElementById('playbtn').addEventListener('click',()=>document.body.classList.remove('drawer-open'));
/* Own controls */
function fmt(s){s=Math.max(0,Math.floor(s||0));const h=Math.floor(s/3600),m=Math.floor(s%3600/60),x=s%60;
  return (h?h+':':'')+m+':'+String(x).padStart(2,'0')}
function seekBy(d){if(!hasMedia())return;leader=true;
  const t=Math.max(0,curTime()+d);curSeek(t);pubPlayPause()}
document.getElementById('back10').onclick=()=>seekBy(-10);
document.getElementById('fwd10').onclick=()=>seekBy(10);
document.getElementById('playpause').onclick=()=>{if(!hasMedia())return;
  if(curPlaying())curPause();else curPlay();
  /* file ke play/pause events suppress hain (curPlay/curPause), is liye khud bhejo */
  if(currentFile){leader=true;setTimeout(pubPlayPause,60)}};
let seekDragging=false,seekTarget=null;
const seekbarEl=document.getElementById('seekbar');
function seekPos(e){const r=seekbarEl.getBoundingClientRect();
  return Math.min(1,Math.max(0,(e.clientX-r.left)/r.width))}
seekbarEl.addEventListener('pointerdown',e=>{
  if(!hasMedia()||!curDur())return;
  seekDragging=true;seekbarEl.setPointerCapture(e.pointerId);
  seekTarget=seekPos(e)*curDur();
  document.getElementById('seekfill').style.width=(seekPos(e)*100)+'%';showCtl(true)});
seekbarEl.addEventListener('pointermove',e=>{if(!seekDragging)return;
  seekTarget=seekPos(e)*curDur();
  document.getElementById('seekfill').style.width=(seekPos(e)*100)+'%';
  document.getElementById('time').textContent=fmtHMS(seekTarget)});
function endSeek(){if(!seekDragging)return;seekDragging=false;
  if(seekTarget===null||!hasMedia())return;leader=true;curSeek(seekTarget);pubPlayPause();
  seekTarget=null;showCtl()}
seekbarEl.addEventListener('pointerup',endSeek);
seekbarEl.addEventListener('pointercancel',endSeek);
function fmtHMS(s){s=Math.max(0,Math.floor(s||0));const h=Math.floor(s/3600),
  m=Math.floor(s%3600/60),x=s%60;
  return String(h).padStart(2,'0')+':'+String(m).padStart(2,'0')+':'+String(x).padStart(2,'0')}
setInterval(()=>{updatePlayerUI()},500);
function updatePlayerUI(){
  const timeEl=document.getElementById('time'),totEl=document.getElementById('timeTotal');
  if(hasMedia()&&curDur()>0){
    const c=curTime(),d=curDur();
    timeEl.textContent=fmtHMS(c);totEl.textContent=fmtHMS(d);
    if(!seekDragging)document.getElementById('seekfill').style.width=(c/d*100)+'%';
    document.getElementById('miniCur').textContent=fmt(c);
    document.getElementById('miniTot').textContent=fmt(d);
    document.getElementById('minifill').style.width=(c/d*100)+'%';
    try{const t=currentFile?fileTitle(currentFile):(yt.getVideoData&&yt.getVideoData().title);
      if(t){document.getElementById('vidtitle').textContent=t;
        document.getElementById('minititle').textContent=t;updateRecentTitle(t,d)}}catch(e){}
  }else{timeEl.textContent='—';totEl.textContent=''}
  if(hasMedia()){
    const playing=curPlaying();
    document.getElementById('playpause').textContent=playing?'❚❚':'▶';
    const cp=document.getElementById('cplay');
    if(cp.dataset.playing!==String(playing)){cp.dataset.playing=String(playing);
      cp.innerHTML=playing?PAUSE_SVG:PLAY_SVG}
    if(!playing)showCtl(true);
    else if(!ctlTimer&&!document.getElementById('playerwrap').classList.contains('hide-ctl'))
      showCtl(); /* playing shuru hua (remote/menu se bhi): auto-hide timer lazmi chalao */
  }
}
/* Center controls like WhatsApp player */
const PAUSE_SVG='<svg viewBox="0 0 24 24" width="54" height="54" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4.5" height="16" rx="1"/><rect x="13.5" y="4" width="4.5" height="16" rx="1"/></svg>';
const PLAY_SVG='<svg viewBox="0 0 24 24" width="54" height="54" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15c0 .8.9 1.3 1.6.9l12-7.5c.6-.4.6-1.4 0-1.8l-12-7.5c-.7-.4-1.6.1-1.6.9z"/></svg>';
let ctlTimer=null;
function hideCtl(){document.getElementById('playerwrap').classList.add('hide-ctl');
  document.body.classList.add('ctl-hidden');clearTimeout(ctlTimer);ctlTimer=null}
function showCtl(keep){const w=document.getElementById('playerwrap');w.classList.remove('hide-ctl');
  document.body.classList.remove('ctl-hidden');
  clearTimeout(ctlTimer);ctlTimer=null;
  if(!keep)ctlTimer=setTimeout(()=>{ctlTimer=null;if(!seekDragging&&
    !(hasMedia()&&!curPlaying()))
    hideCtl()},3000)}
document.getElementById('clicklayer').addEventListener('pointerdown',e=>{
  const w=document.getElementById('playerwrap');
  if(document.body.classList.contains('writing')){msgEl.blur();return}
  if(w.classList.contains('hide-ctl'))showCtl();
  else hideCtl()});
document.getElementById('cback').onclick=e=>{e.stopPropagation();seekBy(-10);showCtl()};
document.getElementById('cfwd').onclick=e=>{e.stopPropagation();seekBy(10);showCtl()};
document.getElementById('cplay').onclick=e=>{e.stopPropagation();
  document.getElementById('playpause').click();showCtl()};
showCtl();


/* ===== Tabs: Chat / Recently Watched (section 4,7) ===== */
const recentPane=document.getElementById('recentPane');
function setTab(which){
  const chat=which==='chat';
  document.getElementById('tab-chat').classList.toggle('active',chat);
  document.getElementById('tab-recent').classList.toggle('active',!chat);
  document.getElementById('tab-chat').setAttribute('aria-selected',chat);
  document.getElementById('tab-recent').setAttribute('aria-selected',!chat);
  document.getElementById('paneltitle').textContent=chat?'Chat':'Recently Watched';
  document.getElementById('clearRecent').hidden=chat;
  msgsEl.style.display=chat?'':'none';
  recentPane.hidden=chat;
  document.getElementById('typing').style.display=chat?'':'none';
  document.getElementById('chatbar').style.display=chat?'':'none';
  if(chat){document.getElementById('newmsg').style.display='none'}else renderRecent();
}
document.getElementById('tab-chat').onclick=()=>setTab('chat');
document.getElementById('tab-recent').onclick=()=>setTab('recent');

/* ===== Recently Watched (section 7) ===== */
const recentKey='wtrecent:'+room;
let recent=[];try{recent=JSON.parse(localStorage.getItem(recentKey)||'[]')}catch(e){}
function saveRecent(){try{localStorage.setItem(recentKey,JSON.stringify(recent))}catch(e){}}
let recentRemoved=[];try{recentRemoved=JSON.parse(localStorage.getItem(recentKey+':removed')||'[]')}catch(e){}
function saveRemoved(){try{localStorage.setItem(recentKey+':removed',JSON.stringify(recentRemoved))}catch(e){}}
let lastRecentSig='';
function recentSig(){return JSON.stringify({
  items:recent.map(r=>({k:r.key,u:r.upd||0,f:!!r.favourite,w:r.watchedAt})),
  removed:recentRemoved})}
async function pubRecent(){
  if(!client||!encKey||!topic)return;
  const sig=recentSig();if(sig===lastRecentSig)return;lastRecentSig=sig;
  const payload=await encryptObj({t:'recent',cid:clientId,from:myName(),
    items:recent,removed:recentRemoved});
  client.publish(topic+'/recent',payload,{retain:true,qos:1});
}
function mergeRecent(o){
  let changed=false;
  (o.removed||[]).forEach(rm=>{
    const ex=recentRemoved.find(r=>r.key===rm.key);
    if(!ex){recentRemoved.push(rm);changed=true}
    else if(rm.ts>ex.ts){ex.ts=rm.ts;changed=true}
  });
  (o.items||[]).forEach(it=>{
    const tomb=recentRemoved.find(r=>r.key===it.key);
    if(tomb&&tomb.ts>=(it.upd||0))return;
    const ex=recent.find(r=>r.key===it.key);
    if(!ex){recent.push(it);changed=true}
    else if((it.upd||0)>(ex.upd||0)){
      const keepTitle=ex.title,keepPos=ex.position;
      Object.assign(ex,it);
      /* title/position farq par loop na bane: local values rakho agar title placeholder hai */
      if(it.title==='YouTube video'&&keepTitle&&keepTitle!=='YouTube video')ex.title=keepTitle;
      if((keepPos||0)>(ex.position||0))ex.position=keepPos;
      changed=true}
  });
  const before=recent.length;
  recent=recent.filter(r=>{const t=recentRemoved.find(x=>x.key===r.key);
    return !(t&&t.ts>=(r.upd||0))});
  if(recent.length!==before)changed=true;
  recent.sort((a,b)=>b.watchedAt-a.watchedAt);
  if(changed){saveRecent();saveRemoved();lastRecentSig=recentSig();
    syncHeart();if(!recentPane.hidden)renderRecent()}
}
function tombstone(key){const ex=recentRemoved.find(r=>r.key===key);
  if(ex)ex.ts=Date.now();else recentRemoved.push({key,ts:Date.now()});saveRemoved()}
function currentKey(){return currentId?'yt:'+currentId:(currentFile?'file:'+currentFile:(currentSite?'site:'+currentSite:null))}
function onVideoLoaded(type,id,url){
  const key=type==='yt'?'yt:'+id:type+':'+url;
  let item=recent.find(r=>r.key===key);
  if(!item){item={key,type,videoId:id||null,url:url||null,
    title:type==='yt'?'YouTube video':(type==='file'?fileTitle(url):url),
    thumbnail:id?'https://i.ytimg.com/vi/'+id+'/mqdefault.jpg':null,
    duration:0,position:0,watchedAt:Date.now(),upd:Date.now(),favourite:false};recent.unshift(item)}
  else{item.watchedAt=Date.now();item.upd=Date.now();recent=[item,...recent.filter(r=>r!==item)]}
  /* max 50, never trim favourites */
  let nonFav=recent.filter(r=>!r.favourite);
  while(recent.length>50&&nonFav.length){const drop=nonFav[nonFav.length-1];
    recent=recent.filter(r=>r!==drop);nonFav=recent.filter(r=>!r.favourite)}
  saveRecent();syncHeart();pubRecent();
  document.getElementById('vidsource').textContent=type==='yt'?'YouTube':safeHost(url);
  document.getElementById('minisource').textContent=document.getElementById('vidsource').textContent;
  if(type!=='yt'){const tt=type==='file'?fileTitle(url):url;
    document.getElementById('vidtitle').textContent=tt;
    document.getElementById('minititle').textContent=tt}
  if(!recentPane.hidden)renderRecent();
}
function safeHost(u){try{return new URL(u).hostname}catch(e){return 'Website'}}
function updateRecentTitle(t,d){const item=recent.find(r=>r.key===currentKey());if(!item)return;
  if(item.title!==t||item.duration!==Math.floor(d)){item.title=t;item.duration=Math.floor(d);saveRecent()}}
setInterval(()=>{if(hasMedia()){
  const item=recent.find(r=>r.key===currentKey());if(!item)return;
  item.position=Math.floor(curTime());
  item.duration=Math.floor(curDur()||item.duration);
  saveRecent()}},5000);
function relTime(ts){const s=Math.floor((Date.now()-ts)/1000);
  if(s<60)return'abhi';if(s<3600)return Math.floor(s/60)+' min pehle';
  if(s<86400)return Math.floor(s/3600)+' ghante pehle';
  return Math.floor(s/86400)+' din pehle'}
function renderRecent(){
  recentPane.innerHTML='';
  if(!recent.length){const d=document.createElement('div');d.className='recent-empty';
    d.textContent='Abhi koi video nahi dekhi';recentPane.appendChild(d);return}
  const sorted=[...recent].sort((a,b)=>(b.favourite-a.favourite)||(b.watchedAt-a.watchedAt));
  sorted.forEach(item=>{
    const card=document.createElement('div');card.className='recent-card';
    const th=document.createElement('div');th.className='recent-thumb';
    if(item.thumbnail){const img=document.createElement('img');img.src=item.thumbnail;
      img.alt='';img.loading='lazy';th.appendChild(img)}
    if(item.duration>0){const pr=document.createElement('div');pr.className='recent-prog';
      pr.style.width=Math.min(100,item.position/item.duration*100)+'%';th.appendChild(pr)}
    const info=document.createElement('div');info.className='recent-info';
    const ti=document.createElement('div');ti.className='recent-title';ti.textContent=item.title;
    const meta=document.createElement('div');meta.className='recent-meta';
    meta.textContent=(item.type==='yt'?'YouTube':(item.type==='file'?'Video file · ':'')+safeHost(item.url))+' · '+relTime(item.watchedAt)+
      (item.duration?' · '+fmt(item.position)+' / '+fmt(item.duration):'');
    info.append(ti,meta);
    const acts=document.createElement('div');acts.className='recent-actions';
    const heart=document.createElement('button');heart.setAttribute('aria-label','Favourite');
    heart.className=item.favourite?'fav':'';
    heart.innerHTML='<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M12 20.5S3.5 15.4 3.5 9.6A4.6 4.6 0 0 1 12 6.7a4.6 4.6 0 0 1 8.5 2.9c0 5.8-8.5 10.9-8.5 10.9z"/></svg>';
    heart.onclick=e=>{e.stopPropagation();item.favourite=!item.favourite;item.upd=Date.now();saveRecent();renderRecent();syncHeart();pubRecent()};
    const rm=document.createElement('button');rm.textContent='✕';rm.setAttribute('aria-label','Remove');
    rm.onclick=e=>{e.stopPropagation();tombstone(item.key);recent=recent.filter(r=>r!==item);saveRecent();renderRecent();pubRecent()};
    acts.append(heart,rm);
    card.append(th,info,acts);
    card.onclick=()=>resumeRecent(item);
    recentPane.appendChild(card);
  });
}
function resumeRecent(item){
  leader=true;
  if(item.type==='yt'){document.getElementById('url').value='https://youtube.com/watch?v='+item.videoId;
    applyVideo({id:item.videoId,time:item.position||0,playing:true});
    pub({t:'video',id:item.videoId,time:item.position||0,playing:true})}
  else if(item.type==='file'){document.getElementById('url').value=item.url;
    applyFile({url:item.url,time:item.position||0,playing:true});
    pub({t:'file',u:item.url,time:item.position||0,playing:true})}
  else{document.getElementById('url').value=item.url;loadUrl(true)}
  setTab('chat');
}
document.getElementById('clearRecent').onclick=function(){
  if(this.dataset.confirm){recent.filter(r=>!r.favourite).forEach(r=>tombstone(r.key));recent=recent.filter(r=>r.favourite);saveRecent();renderRecent();pubRecent();
    this.textContent='Clear all';delete this.dataset.confirm}
  else{this.textContent='Pakka? Dobara dabao';this.dataset.confirm='1';
    setTimeout(()=>{this.textContent='Clear all';delete this.dataset.confirm},3000)}};
/* heart on player */
function syncHeart(){const item=recent.find(r=>r.key===currentKey());
  const b=document.getElementById('heartbtn');
  b.classList.toggle('fav',!!(item&&item.favourite));
  b.setAttribute('aria-pressed',!!(item&&item.favourite))}
document.getElementById('heartbtn').onclick=e=>{e.stopPropagation();
  const item=recent.find(r=>r.key===currentKey());
  if(!item){toast('Pehle video chalao');return}
  item.favourite=!item.favourite;item.upd=Date.now();saveRecent();syncHeart();pubRecent();showCtl()};

/* ===== GIF (section 6): KLIPY, key user bharega ===== */
const GIF_KEY='';
const gifPicker=document.getElementById('gifpicker');
document.getElementById('gifbtn').addEventListener('pointerdown',e=>e.preventDefault());
document.getElementById('gifbtn').onclick=()=>{
  if(!GIF_KEY){toast('GIF key abhi nahi lagi');return}
  gifPicker.hidden=!gifPicker.hidden;
  if(!gifPicker.hidden)searchGifs('')};
let gifTimer;
document.getElementById('gifsearch').addEventListener('input',e=>{
  clearTimeout(gifTimer);gifTimer=setTimeout(()=>searchGifs(e.target.value.trim()),400)});
async function searchGifs(q){
  const grid=document.getElementById('gifgrid');grid.innerHTML='';
  try{
    const url='https://api.klipy.com/api/v1/'+encodeURIComponent(GIF_KEY)+
      (q?'/gifs/search?q='+encodeURIComponent(q)+'&per_page=24':'/gifs/trending?per_page=24');
    const res=await fetch(url);const data=await res.json();
    const items=(data&&data.data&&data.data.data)||[];
    items.forEach(it=>{
      const src=it&&it.file&&it.file.md&&it.file.md.gif&&it.file.md.gif.url;
      if(!src||!/^https:\/\//.test(src))return;
      const img=document.createElement('img');img.src=src;img.alt='GIF';img.loading='lazy';
      img.onclick=()=>sendGif(src);grid.appendChild(img)});
    if(!grid.children.length)grid.textContent='Koi GIF nahi mila';
  }catch(e){grid.textContent='GIF load nahi hue'}
}
function sendGif(url){
  const m={id:clientId+'-'+Date.now()+'-'+Math.random().toString(36).slice(2,7),
           from:myName(),text:'',gif:url,ts:Date.now(),me:true,acked:false};
  addMsg(m);pending.push(m);pub({t:'chat',id:m.id,text:'',gif:url,ts:m.ts});
  gifPicker.hidden=true;
}
/* send tap: keyboard jaisa hai waisa rahe, focus kabhi wapas nahi (fix 2) */
sendBtn.addEventListener('touchend',e=>{e.preventDefault();sendChat()},{passive:false});
sendBtn.addEventListener('mousedown',e=>e.preventDefault());

/* ===== Landscape detect: body.land (section 9) ===== */
function detectLand(){
  const type=(screen.orientation&&screen.orientation.type)||'';
  const land=type?type.startsWith('landscape'):Math.abs(window.orientation||0)===90;
  const phone=Math.min(screen.width,screen.height)<600;
  document.body.classList.toggle('land',land&&phone);
}
window.addEventListener('orientationchange',()=>{detectLand();scheduleKbTimes()});
if(screen.orientation&&screen.orientation.addEventListener)
  screen.orientation.addEventListener('change',()=>{detectLand();scheduleKbTimes()});
detectLand();

/* ===== Keyboard: body.writing (fix 1) ===== */
const isTouch=window.matchMedia&&matchMedia('(pointer:coarse)').matches||'ontouchstart' in window;
let kbRaf=null;
function scheduleKb(){if(kbRaf)return;kbRaf=requestAnimationFrame(()=>{kbRaf=null;fitKeyboard()})}
function scheduleKbTimes(){[0,120,350,600].forEach(t=>setTimeout(scheduleKb,t))}
function fitKeyboard(){
  const vv=window.visualViewport;
  const shell=document.getElementById('shell');
  const vvH=vv?vv.height:window.innerHeight;
  window.scrollTo(0,0);
  shell.style.height=vvH+'px';
  shell.style.transform=vv?'translateY('+vv.offsetTop+'px)':'';
  shell.style.setProperty('--vvh',vvH+'px');
  document.getElementById('side').style.bottom='';
  const wasNear=nearBottom();
  if(wasNear)scrollMsgs(true);
}
if(window.visualViewport){
  window.visualViewport.addEventListener('resize',scheduleKb);
  window.visualViewport.addEventListener('scroll',scheduleKb);
}
window.addEventListener('resize',scheduleKb);
msgEl.addEventListener('focus',()=>{
  if(isTouch)document.body.classList.add('writing');
  scheduleKbTimes()});
msgEl.addEventListener('blur',()=>{
  document.body.classList.remove('writing');
  scheduleKbTimes()});
/* empty message area tap = keyboard band, scroll se nahi */
let msgsTapY=null;
msgsEl.addEventListener('pointerdown',e=>{msgsTapY=e.clientY});
msgsEl.addEventListener('pointerup',e=>{
  if(msgsTapY!==null&&Math.abs(e.clientY-msgsTapY)<8&&
     e.target===msgsEl&&document.body.classList.contains('writing'))msgEl.blur();
  msgsTapY=null});
fitKeyboard();
