'use strict';
const byId = id => document.getElementById(id);
const modes = ['看英文选中文','看中文选英文','看中文拼写'];
const starterPacks = Array.isArray(window.WORDDESK_STARTER_PACKS) ? window.WORDDESK_STARTER_PACKS : [];
const starterCount = starterPacks.reduce((total, pack) => total + (pack.words || []).length, 0);
const starterLabel = starterCount ? '加入专业起步词库（' + starterCount + ' 词）' : '加入专业起步词库';
const keyParts=location.hash.slice(1).split('.');
if(keyParts[0]){sessionStorage.setItem('pair',keyParts[0]);sessionStorage.setItem('admin',keyParts[1]||'');history.replaceState(null,'',location.pathname);}
const token=sessionStorage.getItem('pair')||'',adminKey=sessionStorage.getItem('admin')||'';
let state,mode=1,hints=false,page='practice',pollBusy=false,libraryRev=-1,wordList=[];
let pieces=[],pending=[];
let starterLoading=false;
const node=(tag,text,cls)=>{const el=document.createElement(tag);if(text!=null)el.textContent=text;if(cls)el.className=cls;return el;};
function action(text,fn,cls){const b=node('button',text,cls);b.onclick=fn;return b;}
function message(text){byId('message').textContent=text;byId('message').hidden=!text;}
async function api(path,body){
  const init={headers:{Authorization:'Bearer '+token}};
  if(path.startsWith('config/')&&adminKey)init.headers['X-Workspace-Admin']=adminKey;
  if(body!==undefined){init.method='POST';init.headers['Content-Type']='application/json';init.body=JSON.stringify(body);}
  const res=await fetch('/api/'+path,init), data=await res.json();
  if(!res.ok){const e=new Error(data.error||'请求失败');e.status=res.status;throw e;}return data;
}
function accept(next,force=false){
  if(state && (next.rev<state.rev || next.count<state.count))return;
  const changed=force || !state || state.rev!==next.rev || state.count!==next.count || state.librev!==next.librev || state.attempts!==next.attempts || state.otherAnswer!==next.otherAnswer;
  if(!state || next.rev!==state.rev)hints=false;
  state=next;
  byId('counts').textContent=state.count+' 个词条 · 已练 '+state.attempts+' 题';
  if(changed)draw();
  sessionStorage.setItem('workspace:'+token,state.identity);
  if(publicAlias)localStorage.setItem(publicAlias,state.identity);
  byId('connection').textContent='已连接 · 双端同步';
}
async function refresh(){
  if(pollBusy)return;pollBusy=true;
  try{accept(await api('state'));if(page==='library' && state.librev!==libraryRev)await list();await flushShared();}
  catch(e){byId('connection').textContent='未连接';if(e.status===401)message(e.message);}finally{pollBusy=false;}
}
async function update(path,body){
  try{accept(await api(path,body));message('');return true;}
  catch(e){message(e.message);if(e.status===409)await refresh();return false;}
}
function draw(){
  const q=byId('quiz');q.replaceChildren();if(!state)return;
  const s=state;
  if(s.phase===0 || s.phase===3){
    if(s.phase===3){q.append(node('h2','本轮完成'),node('p','答对 '+s.score+' / '+s.total+' 题','feedback'));}
    q.append(node('h2',s.count?'选择练习方式':'从自己的第一组词开始'));
    if(!s.count){
      q.append(node('p',starterCount ? '把课上记的词放进词库，也可以先用内置的 '+starterCount+' 个专业术语试一轮。' : '把课上记的词放进词库。','muted'));
      const start=action(starterLabel,loadSample,'primary starter-load');start.disabled=starterLoading;
      const a=node('div',null,'actions');a.append(start,action('去添加词条',()=>view('importer')));q.append(a);return;
    }
    const group=node('div',null,'modes');
    modes.forEach((name,i)=>{const b=action(name,()=>{mode=i+1;draw();});b.setAttribute('aria-pressed',mode===i+1);group.append(b);});
    q.append(group,action('开始练习',()=>update('start',{mode,rev:s.rev}),'primary'));return;
  }
  const row=node('div',null,'row');row.append(node('b',modes[s.mode-1]),node('small','第 '+s.pos+' / '+s.total+' 题'));
  const progress=node('progress',null,'progress');progress.max=s.total;progress.value=s.pos-1+(s.phase===2?1:0);
  q.append(row,progress,node('div',s.prompt,'question'));
  if(s.prefix)q.append(node('p','开头提示　'+s.prefix+'…','muted'));
  if(s.phase===2){
    q.append(node('p',(s.ok?'答对了　':'正确答案　')+s.solution,'feedback'));
    if(s.otherAnswer)q.append(node('p','另一端也提交了「'+s.otherAnswer+'」，本题已计分一次。','muted'));
    if(s.note)q.append(node('p','课堂记法　'+s.note));
    q.append(action(s.pos===s.total?'查看本轮结果':'下一题',()=>update('next',{rev:s.rev}),'primary'));return;
  }
  if(s.mode===3){
    const form=node('form'), field=node('input');field.autocomplete='off';field.autocapitalize='none';field.spellcheck=false;field.required=true;
    const label=node('label','输入完整英文');label.append(field);
    const submit=node('button','提交拼写','primary');submit.type='submit';form.append(label,submit);
    form.onsubmit=e=>{e.preventDefault();if(field.value.trim())submitShared(s,field.value.trim());};
    q.append(form);
    if(s.note){const details=node('details');details.append(node('summary','查看课堂记法'),node('p',s.note));q.append(details);}
  }else{
    const choices=node('div',null,'choices');
    for(const c of s.choices){const b=action(c.label,()=>submitShared(s,c.label));if(hints)b.append(node('small',c.note||'尚无记法'));choices.append(b);}
    q.append(choices,action(hints?'收起课堂记法':'查看选项记法',()=>{hints=!hints;draw();},'quiet'));
  }
}
async function list(){
  const version=state?.librev??-1;wordList=await api('words');libraryRev=version;paintList();return wordList;
}
function paintList(){
  const query=byId('filter').value.trim().toLowerCase();byId('wordCount').textContent=wordList.length+' 个';
  const root=byId('words');root.replaceChildren();
  if(!wordList.length)root.append(node('p','词库还是空的。','muted'));
  for(const w of wordList){if(![w.en,w.zh,w.note,w.source||''].some(x=>x.toLowerCase().includes(query)))continue;
    const row=node('div',null,'entry');row.append(action('编辑',()=>editWord(w)),node('strong',w.en),document.createTextNode('　'+w.zh));
    if(w.note)row.append(node('small',w.note));if(w.source)row.append(node('small',w.source));root.append(row);}
}
function view(next){
  page=next;for(const id of ['practice','importer','library','settings','offpage'])byId(id).hidden=id!==page;
  for(const b of document.querySelectorAll('nav [data-page]')){if(b.dataset.page===page){b.setAttribute('aria-current','page');byId('tablabel').textContent=b.textContent;}else b.removeAttribute('aria-current');}
  if(page==='library')list().catch(e=>message(e.message));
  if(page==='practice')refresh();
  if(page==='settings')readSettings();
  if(page==='offpage')openOffline();
  if(page==='importer')loadLocal().catch(e=>message(e.message));
}
async function loadSample(){
  if(starterLoading||!starterCount)return;
  starterLoading=true;
  const triggers=()=>document.querySelectorAll('#demo, .starter-load');
  triggers().forEach(button=>{button.disabled=true;});
  let added=0,existed=0,done=0;
  try{
    const current=await api('words');
    const have=new Set(current.map(word=>String(word.en).trim().replace(/\s+/g,' ').toLowerCase()));
    for(const pack of starterPacks){
      for(const word of pack.words||[]){
        done++;
        if(done===1||done%8===0||done===starterCount)message('正在加入专业起步词库 '+done+' / '+starterCount+'：'+word.en);
        const key=String(word.en).trim().replace(/\s+/g,' ').toLowerCase();
        if(have.has(key)){existed++;continue;}
        try{
          await api('add',{en:word.en,zh:word.zh,note:word.note||'',source:'专业起步词库 · '+pack.name});
          have.add(key);added++;
        }catch(e){if(e.status===409)existed++;else throw e;}
      }
    }
    await refresh();
    if(page==='library')await list();
    message('专业起步词库已就绪：新增 '+added+' 个，已存在 '+existed+' 个，共 '+starterCount+' 个专业词条。');
  }catch(e){message('加入起步词库时中断：'+e.message+'。可再次点击继续。');}
  finally{starterLoading=false;triggers().forEach(button=>{button.disabled=false;});}
}
for(const b of document.querySelectorAll('nav [data-page]'))b.onclick=()=>view(b.dataset.page);
byId('demo').onclick=loadSample;byId('demo').textContent=starterLabel;byId('filter').oninput=paintList;
byId('newWord').onclick=()=>editWord(null);byId('openSettings').onclick=()=>view('settings');
