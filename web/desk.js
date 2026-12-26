'use strict';
let photoData='',originalPhoto='',img=null,candidates=[],boxes=[],activeBox=null,cropPoints=null,config=null;
let localLoaded='',sharedRev=0,localTimer,expected=null,expectedEn='',busy=false,activeItem=null;
const preview=byId('preview');
let publicAlias='';
async function recoverIdentity(){
  if(!token||!crypto.subtle)return;
  const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token)));
  publicAlias='worddesk.paired.'+Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
}
const ident=()=>state?.identity||sessionStorage.getItem('workspace:'+token)||(publicAlias&&localStorage.getItem(publicAlias));
const draftKey=()=>ident()?'worddesk.draft.'+ident():null;
const normalize=s=>String(s||'').trim().toLowerCase().replace(/\s+/g,' ');
const values=()=>Object.fromEntries(['en','zh','note','source'].map(id=>[id,byId(id).value]));
function fill(obj={}){for(const id of ['en','zh','note','source'])byId(id).value=obj[id]||'';}
function snapshot(){return {photoData,text:byId('article').value,kind:byId('kind').value,pieces,candidates,boxes,pending,activeItem,fields:values(),expected,expectedEn};}
function remember(){
  clearTimeout(localTimer);localTimer=setTimeout(()=>{const key=draftKey();if(!key)return;
    try{localStorage.setItem(key,JSON.stringify({rev:sharedRev,payload:snapshot()}));byId('draftState').textContent='本机草稿已保存';}
    catch{byId('draftState').textContent='本机缓存空间不足，可保存共享草稿';}},350);
}
function decode(src){return new Promise((ok,fail)=>{const im=new Image();im.onload=()=>ok(im);im.onerror=()=>fail(Error('图片无法读取，请选择 JPEG、PNG 或 WebP。'));im.src=src;});}
function validBox(b){return Array.isArray(b)&&b.length===4&&b.every(Number.isFinite)&&b[0]>=0&&b[1]>=0&&b[2]>0&&b[3]>0&&b[0]+b[2]<=1.02&&b[1]+b[3]<=1.02;}
function paint(){
  preview.hidden=!img;byId('crop').hidden=!img;byId('uncrop').hidden=!originalPhoto;
  if(!img)return;
  preview.width=img.naturalWidth;preview.height=img.naturalHeight;
  const g=preview.getContext('2d');g.drawImage(img,0,0);
  const mark=(b,c)=>{if(!validBox(b))return;g.strokeStyle=c;g.lineWidth=Math.max(2,img.width/270);g.strokeRect(b[0]*img.width,b[1]*img.height,b[2]*img.width,b[3]*img.height);};
  for(const p of pieces)if(p.on)mark(p.box,'#2175bc');mark(activeBox,'#e4521c');
  if(cropPoints?.length){g.fillStyle='red';g.fillRect(cropPoints[0][0]*img.width-4,cropPoints[0][1]*img.height-4,9,9);}
}
async function setImage(src){img=src?await decode(src):null;photoData=src||'';activeBox=null;cropPoints=null;paint();}
function jpeg(im,x,y,w,h){
  const scale=Math.min(1,2000/Math.max(w,h)),canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
  const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(im,x,y,w,h,0,0,canvas.width,canvas.height);
  let src=canvas.toDataURL('image/jpeg',.84);if(src.length>2200000)src=canvas.toDataURL('image/jpeg',.62);return src;
}
function resetRecognition(){candidates=[];boxes=[];pieces=[];pending=[];activeItem=null;expected=null;expectedEn='';byId('article').value='';fill();renderPieces();editorLabel();}
async function choosePhoto(e){
  const file=e.target.files[0];if(!file)return;const url=URL.createObjectURL(file);
  try{const im=await decode(url);const src=jpeg(im,0,0,im.width,im.height);originalPhoto='';resetRecognition();await setImage(src);remember();message('照片已载入，选择本地识字或 AI 整理。');}
  catch(err){message(err.message);}finally{URL.revokeObjectURL(url);e.target.value='';}
}
byId('photo').onchange=choosePhoto;byId('camera').onchange=choosePhoto;
byId('crop').onclick=()=>{cropPoints=[];message('在原图点选裁切范围的两个对角。');};
byId('uncrop').onclick=async()=>{const src=originalPhoto;originalPhoto='';resetRecognition();await setImage(src);remember();};
preview.onclick=async e=>{
  if(!img)return;const r=preview.getBoundingClientRect(),x=(e.clientX-r.left)/r.width,y=(e.clientY-r.top)/r.height;
  if(cropPoints){cropPoints.push([x,y]);if(cropPoints.length===1){paint();return;}
    const [a,b]=cropPoints,dx=Math.abs(a[0]-b[0]),dy=Math.abs(a[1]-b[1]);cropPoints=null;
    if(dx<.02||dy<.02){message('裁切范围太小。');paint();return;}
    originalPhoto=originalPhoto||photoData;const src=jpeg(img,Math.min(a[0],b[0])*img.width,Math.min(a[1],b[1])*img.height,dx*img.width,dy*img.height);
    resetRecognition();await setImage(src);remember();message('已裁切。');return;
  }
  const p=pieces.find(p=>validBox(p.box)&&x>=p.box[0]&&y>=p.box[1]&&x<=p.box[0]+p.box[2]&&y<=p.box[1]+p.box[3]);
  if(p){p.on=!p.on;renderPieces();remember();}
};
function segments(text){
  const out=[],re=/\[\[([a-z]+(?:[' -][a-z]+)*)\]\]|[a-z]+(?:['-][a-z]+)*|[^a-z[]+|\[/gi;
  for(const m of text.matchAll(re))out.push({text:m[1]||m[0],word:!!m[1]||/^[a-z]/i.test(m[0]),on:!!m[1],at:m.index});
  return out;
}
function yellow(box,ctx){
  if(!ctx||!validBox(box))return false;
  const x=Math.floor(box[0]*img.width),y=Math.floor(box[1]*img.height);
  const w=Math.max(1,Math.min(img.width-x,Math.round(box[2]*img.width))),h=Math.max(1,Math.min(img.height-y,Math.round(box[3]*img.height)));
  const pixels=ctx.getImageData(x,y,w,h).data;let hit=0,n=0;
  for(let i=0;i<pixels.length;i+=16){n++;const [r,g,b]=pixels.subarray(i,i+3);if(r>125&&g>110&&Math.min(r,g)-b>35)hit++;}
  return hit>n*.14;
}
function buildSelection(){
  const text=byId('article').value;pieces=segments(text);const kind=byId('kind').value;
  let ctx=null;if(img){const c=document.createElement('canvas');c.width=img.width;c.height=img.height;ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(img,0,0);}
  let cursor=0;
  for(const w of boxes){if(!w||typeof w.text!=='string')continue;
    const subs=segments(w.text).filter(s=>s.word);
    for(const sub of subs){const at=pieces.findIndex((p,i)=>i>=cursor&&p.word&&normalize(p.text)===normalize(sub.text));if(at<0)continue;
      cursor=at+1;pieces[at].box=w.box;if(kind!=='full'&&yellow(w.box,ctx))pieces[at].on=true;}}
  for(const c of candidates){
    const words=normalize(c.en).split(' ');if(!words[0])continue;
    let possible=[];
    for(let i=0;i<pieces.length;i++){
      if(!pieces[i].word)continue;
      let j=i,phrase=normalize(pieces[i].text);
      while(phrase.length<normalize(c.en).length&&j+2<pieces.length&&/^\s+$/.test(pieces[j+1].text)&&pieces[j+2].word){j+=2;phrase+=' '+normalize(pieces[j].text);}
      if(phrase===normalize(c.en))possible.push([i,j]);
    }
    if(!possible.length){
      if(kind==='notes'&&c.en){pieces.push({text:'\n',word:false},{text:c.en,word:true,on:true,box:c.box,item:c});}continue;
    }
    if(validBox(c.box))possible.sort((a,b)=>{const dist=t=>validBox(pieces[t[0]].box)?Math.hypot(pieces[t[0]].box[0]-c.box[0],pieces[t[0]].box[1]-c.box[1]):3;return dist(a)-dist(b);});
    const [i,j]=possible.find(pair=>!pieces[pair[0]].item)||possible[0];
    const on=pieces.slice(i,j+1).some(p=>p.on)||(kind!=='full'&&(c.marked===true||kind==='notes'));
    const p={...pieces[i],text:pieces.slice(i,j+1).map(p=>p.text).join(''),on,item:c,box:validBox(c.box)?c.box:pieces[i].box};
    pieces.splice(i,j-i+1,p);
  }
  renderPieces();remember();
}
function renderPieces(){
  const area=byId('tokens');area.replaceChildren();
  for(const p of pieces){if(!p.word){area.append(document.createTextNode(p.text));continue;}
    const b=action(p.text,()=>{p.on=!p.on;activeBox=p.box;renderPieces();remember();});b.setAttribute('aria-pressed',!!p.on);area.append(b);}
  const num=pieces.filter(p=>p.on).length;byId('pickStatus').textContent=pieces.length?'已选 '+num+' 项':'';byId('review').hidden=!num;byId('enrich').hidden=!num;byId('combine').hidden=num<2;paint();
}
byId('parse').onclick=buildSelection;byId('kind').onchange=buildSelection;
byId('combine').onclick=()=>{
  const a=pieces.findIndex(p=>p.on),b=pieces.map(p=>!!p.on).lastIndexOf(true),range=pieces.slice(a,b+1);
  if(range.some(p=>!p.on&&(p.word||!/^\s+$/.test(p.text)))){message('只选择一个短语中的连续词，再合并。');return;}
  const text=range.map(p=>p.text).join('').replace(/\s+/g,' ');pieces.splice(a,b-a+1,{text,word:true,on:true,at:range[0].at,item:candidates.find(c=>normalize(c.en)===normalize(text))});
  renderPieces();remember();message('');
};
function sourceAt(p){if(!Number.isInteger(p.at))return '';
  const text=byId('article').value,left=text.slice(0,p.at).split(/[.!?。！？\n]/).pop(),right=text.slice(p.at).match(/^[^.!?。！？\n]*[.!?。！？]?/);
  return (left+(right?.[0]||'')).replace(/\[\[|\]\]/g,'').trim().slice(0,3000);}
function editorLabel(){
  byId('skip').hidden=!pending.length;byId('editorTitle').textContent=pending.length?'核对词条 · 剩余 '+pending.length+' 项':'核对并入库';
}
function existing(w){expected=w?.wordRev??null;expectedEn=w?.en||'';byId('existing').hidden=!w;byId('existing').textContent=w?'已收录：'+w.en+' · '+w.zh+'　原记法：'+(w.note||'空')+'。确认后保存下方内容。':'';}
function showEntry(){
  editorLabel();activeItem=pending[0]||null;const item=activeItem||{},w=wordList.find(w=>normalize(w.en)===normalize(item.en));existing(w);
  fill({en:item.en,zh:item.zh||w?.zh,note:item.note||w?.note,source:item.source||w?.source});activeBox=item.box;paint();remember();
}
byId('review').onclick=async()=>{
  try{await list();const seen=new Set();pending=pieces.filter(p=>p.on).filter(p=>{const key=normalize(p.text);if(seen.has(key))return false;seen.add(key);return true;}).map(p=>({...p.item,en:p.text,source:p.item?.source||sourceAt(p),box:p.box}));
    showEntry();byId('zh').focus();}catch(e){message(e.message);}
};
async function editWord(w){view('importer');await loadLocal();pending=[];activeItem=null;existing(w);fill(w||{});editorLabel();byId('en').focus();remember();}
byId('skip').onclick=()=>{pending.shift();showEntry();};
byId('entry').onsubmit=async e=>{e.preventDefault();const button=e.target.querySelector('button');button.disabled=true;
  const fields=values();const match=normalize(fields.en)===normalize(expectedEn);
  try{accept(await api('confirm',{...fields,expected:match?expected:null}));await list();if(pending.length)pending.shift();showEntry();message('已保存到共享词库。');}
  catch(err){message(err.message);if(err.status===409){await list();existing(wordList.find(w=>normalize(w.en)===normalize(fields.en)));}}
  finally{button.disabled=false;}
};
async function applyDraft(d){
  candidates=Array.isArray(d.candidates)?d.candidates:[];boxes=d.boxes||[];pieces=d.pieces||[];pending=d.pending||[];activeItem=d.activeItem||null;
  byId('article').value=d.text||'';byId('kind').value=d.kind||'marked';originalPhoto='';await setImage(d.photoData||'');
  fill(d.fields||{});expected=d.expected??null;expectedEn=d.expectedEn||'';byId('existing').hidden=true;activeBox=activeItem?.box;editorLabel();renderPieces();
}
let loadingDraft=null;
async function loadLocal(){
  const key=draftKey();if(!key||key===localLoaded)return loadingDraft;
  localLoaded=key;loadingDraft=(async()=>{const raw=localStorage.getItem(key);if(!raw)return;
    const d=JSON.parse(raw);sharedRev=d.rev||0;await applyDraft(d.payload||{});})();return loadingDraft;
}
byId('shareDraft').onclick=async()=>{try{const d=await api('draft/save',{rev:sharedRev,payload:snapshot()});sharedRev=d.rev;remember();message('共享草稿已保存，另一端可载入。');}catch(e){message(e.message);}};
byId('restore').onclick=async()=>{try{if((photoData||byId('article').value||byId('en').value)&&!confirm('用共享草稿替换当前编辑内容？'))return;
  const d=await api('draft');if(!d.rev){message('尚无共享草稿。');return;}await applyDraft(d.payload);sharedRev=d.rev;remember();message('已载入共享草稿。');}catch(e){message(e.message);}};
for(const id of ['article','en','zh','source','note'])byId(id).addEventListener('input',remember);
const presets={deep:['https://api.deepseek.com/chat/completions','deepseek-flash',true],open:['https://api.openai.com/v1/chat/completions','gpt-4o-mini',true],custom:['','',false]};
function preset(){const [a,b,c]=presets[byId('preset').value];byId('endpoint').value=a;byId('model').value=b;byId('vision').checked=c;}
preset();byId('preset').onchange=preset;
async function readSettings(){
  try{config=await api('config');if(config.configured){byId('preset').value=Object.keys(presets).find(k=>presets[k][0]===config.endpoint)||'custom';
      byId('endpoint').value=config.endpoint;byId('model').value=config.model;byId('vision').checked=config.vision;}
    byId('configStatus').textContent=(config.configured?'已配置 '+config.model:'尚未配置')+(adminKey?' · 主机管理入口':' · 请在主机管理入口修改');
    for(const el of byId('provider').elements)el.disabled=!adminKey;
  }catch(e){message(e.message);}
}
byId('provider').onsubmit=async e=>{e.preventDefault();try{config=await api('config/save',{key:byId('secret').value,model:byId('model').value,endpoint:byId('endpoint').value,vision:byId('vision').checked});byId('secret').value='';await readSettings();message('设置已保存。');}catch(err){message(err.message);}};
byId('clearKey').onclick=async()=>{try{if(!confirm('移除主机上保存的 AI 凭据？'))return;await api('config/clear',{});await readSettings();message('已移除。');}catch(e){message(e.message);}};
async function recognize(useAI){
  if(busy)return;busy=true;for(const id of ['analyze','ocr','photo','camera','crop','uncrop','restore','kind'])byId(id).disabled=true;
  try{
    if(useAI)config=await api('config');
    if(useAI&&!config.configured)throw Error('请先在服务设置中填写 API Key，或使用本地识字。');
    const kind=byId('kind').value, data=photoData.split(',')[1],sendImage=useAI&&config.vision&&!!data;
    if(!useAI||(!sendImage&&data&&!byId('article').value.trim())){
      if(!data)throw Error('请先选择或拍摄照片。');message('主机正在本地识字…');
      const d=await api('ocr',{image:data});boxes=d.words||[];candidates=[];byId('article').value=d.text||'';buildSelection();
    }
    if(useAI){
      if(!sendImage&&!byId('article').value.trim())throw Error('没有可整理的文字，请更换清晰照片或编辑电子原文。');
      message('正在调用 '+config.model+'…');const text=byId('article').value;
      const d=await api('analyze',{kind,text:sendImage?'':text,image:sendImage?data:undefined});
      candidates=d.items.filter(i=>i&&typeof i.en==='string'&&i.en.length<=100).map(i=>({en:i.en,zh:String(i.zh||''),note:String(i.note||''),source:String(i.source||''),marked:i.marked===true,box:i.box}));
      byId('article').value=sendImage?d.text:text;buildSelection();
    }
    message(byId('article').value?'识别完成，请核对原图并确认要入库的词。':'未读出文字，可编辑原文或选择更清晰的照片。');
  }catch(e){message(e.message);}finally{busy=false;for(const id of ['analyze','ocr','photo','camera','crop','uncrop','restore','kind'])byId(id).disabled=false;remember();}
}
byId('ocr').onclick=()=>recognize(false);byId('analyze').onclick=()=>recognize(true);
async function openOffline(){
  if(!ident()){byId('offlineRoot').textContent='先连接一次个人工作区以建立本机缓存。';return;}
  let words;try{words=await api('words');}catch{}
  window.offlineStudy.mount(byId('offlineRoot'),words,async ev=>{accept(await api('offline',ev));},ident());
}
if('serviceWorker' in navigator&&window.isSecureContext)navigator.serviceWorker.register('/sw.js').catch(()=>{});
recoverIdentity().catch(()=>{}).then(refresh).then(()=>{if(!state){byId('quiz').textContent=ident()?'服务暂时离线，可在离线练习中继续。':'请从主机显示的配对链接打开工作区。';}});
setInterval(()=>{if(!document.hidden)refresh();},2500);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
let sendingShared=false;
function eventId(){const bytes=new Uint8Array(16);crypto.getRandomValues(bytes);return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');}
function eventPrefix(){return 'worddesk.answer.'+ident()+'.';}
async function submitShared(round,answer){
  if(!ident()||sendingShared)return;
  const prefix=eventPrefix();
  for(const key of Object.keys(localStorage).filter(k=>k.startsWith(prefix))){
    if(JSON.parse(localStorage.getItem(key)).rev===round.rev){message('这道题的答案已保存，正在等待同步。');return;}
  }
  const ev={event:eventId(),rev:round.rev,answer};
  try{localStorage.setItem(prefix+ev.event,JSON.stringify(ev));}
  catch{message('本机无法暂存答案，请检查浏览器存储。');return;}
  await flushShared();
}
async function flushShared(){
  if(sendingShared||!ident())return;sendingShared=true;
  try{for(const key of Object.keys(localStorage).filter(k=>k.startsWith(eventPrefix()))){
      const ev=JSON.parse(localStorage.getItem(key));const out=await api('replay',ev);
      localStorage.removeItem(key);accept(out.state);
      message(out.applied?'':'另一端已答过这题。你的答案「'+ev.answer+'」已另存，本轮只计一次。');
    }}catch(e){message(e.status?e.message:'答案已保存在本机，恢复连接后自动提交。');}finally{sendingShared=false;}
}

byId('enrich').onclick=async()=>{
  if(busy)return;busy=true;const button=byId('enrich');button.disabled=true;
  const chosen=pieces.filter(p=>p.on);
  try{
    message('正在整理 '+chosen.length+' 个已选词，按所选服务计费。');
    const material=byId('article').value+'\nSelected terms: '+JSON.stringify(chosen.map(p=>p.text));
    const result=await api('analyze',{kind:'Only supply items for the explicitly selected terms; use original sentences.',text:material});
    for(const p of chosen){
      const item=result.items.find(i=>i&&normalize(i.en)===normalize(p.text));if(!item)continue;
      p.item={...p.item,en:p.text,zh:String(item.zh||p.item?.zh||''),source:String(item.source||p.item?.source||''),note:String(p.item?.note||item.note||''),box:p.box,marked:true};
      const index=candidates.findIndex(c=>normalize(c.en)===normalize(p.text));
      if(index===-1)candidates.push(p.item);else candidates[index]=p.item;
    }
    remember();message('已整理选词，请逐词核对。');
  }catch(e){message(e.message);}finally{busy=false;button.disabled=false;}
};
