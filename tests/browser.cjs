const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {spawn}=require('node:child_process');
const root=path.resolve(__dirname,'..');
const chromePath=process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe';
const wait=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'worddesk-ui-'));fs.cpSync(path.join(root,'web'),path.join(dir,'web'),{recursive:true});fs.copyFileSync(path.join(root,'WordDesk.exe'),path.join(dir,'WordDesk.exe'));
 fs.cpSync(path.join(root,'tools'),path.join(dir,'tools'),{recursive:true});
 const server=spawn(path.join(dir,'WordDesk.exe'),['--no-browser','--port','38749'],{windowsHide:true});
 const browsers=[],sockets=[];
 try{
 const out=await new Promise(r=>server.stdout.once('data',d=>r(d.toString())));const href=out.match(/http:\/\/127\.0\.0\.1:[0-9]+\/#[\w.]+/)[0];
 async function client(mobile){
 const profile=path.join(dir,mobile?'phone-browser':'desktop-browser');
 const chrome=spawn(chromePath,['--headless=new','--disable-gpu','--disable-background-networking','--no-first-run','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{windowsHide:true,stdio:'ignore'});
 browsers.push(chrome);let port;for(let i=0;i<100&&!port;i++){await wait(100);try{port=fs.readFileSync(path.join(profile,'DevToolsActivePort'),'utf8').split(/\s/)[0];}catch{}}
   const tab=await(await fetch('http://127.0.0.1:'+port+'/json/new?about:blank',{method:'PUT'})).json();
   const ws=new WebSocket(tab.webSocketDebuggerUrl);sockets.push(ws);await new Promise(r=>ws.onopen=r);
   let seq=0;const inflight=new Map();ws.onmessage=e=>{const m=JSON.parse(e.data);if(inflight.has(m.id)){inflight.get(m.id)(m);inflight.delete(m.id);}};
   const rpc=(method,params={})=>new Promise(r=>{const id=++seq;inflight.set(id,r);ws.send(JSON.stringify({id,method,params}));});
   if(mobile)await rpc('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
   const js=async expression=>{let m=await rpc('Runtime.evaluate',{expression,returnByValue:true});if(m.result?.exceptionDetails)throw Error(m.result.exceptionDetails.text);return m.result.result.value;};
   await rpc('Page.navigate',{url:mobile?href.replace(/(#[a-f0-9]+)\.[a-f0-9]+/,'$1'):href});
   const until=async expr=>{await rpc("Page.bringToFront");for(let i=0;i<140;i++){try{if(await js(expr))return;}catch{}await wait(100);}throw Error('Timed out: '+expr);};
   await until("document.getElementById('quiz')?.innerText.includes('第一组词')");
   return {js,until,rpc};
 }
 const pc=await client(false),phone=await client(true);
 await pc.js("document.querySelector('#navImport').click()");
 const jpeg=fs.readFileSync(path.join(root,'tests/fixtures/marked.jpg')).toString('base64');
 await pc.js(`(()=>{const dt=new DataTransfer();dt.items.add(new File([Uint8Array.from(atob('${jpeg}'),c=>c.charCodeAt(0))],'lesson.jpg',{type:'image/jpeg'}));const el=document.querySelector('#photo');el.files=dt.files;el.dispatchEvent(new Event('change'));})()`);
 await pc.until("!document.querySelector('#preview').hidden");
 await pc.js("document.querySelector('#ocr').click()");
 await pc.until("document.querySelector('#tokens [aria-pressed=true]')?.textContent.toLowerCase()==='preview'");
 await pc.js("document.querySelector('#review').click()");
 await pc.until("document.querySelector('#en').value.toLowerCase()==='preview'");
 await pc.js("document.querySelector('#zh').value='预习';document.querySelector('#note').value='pre + view';document.querySelector('#entry').requestSubmit()");
 await pc.until("document.querySelector('#wordCount').textContent==='1 个'");
 if(process.env.WORDDESK_PREVIEW){
   await pc.rpc('Emulation.setDeviceMetricsOverride',{width:1366,height:900,deviceScaleFactor:1,mobile:false});
   await pc.js("window.scrollTo(0,0)");
   const capture=await pc.rpc('Page.captureScreenshot',{format:'png'});
   fs.writeFileSync(process.env.WORDDESK_PREVIEW,Buffer.from(capture.result.data,'base64'));
 }
 await pc.js("document.querySelector('#shareDraft').click()");
 await pc.until("document.querySelector('#message').textContent.includes('共享草稿已保存')");
 await phone.js("document.querySelector('#navImport').click();document.querySelector('#restore').click()");
 await phone.until("document.querySelector('#article').value.toLowerCase().includes('preview')");
 await phone.js("document.querySelector('#navPractice').click()");
 await phone.until("document.querySelector('#quiz').innerText.includes('选择练习方式')");
 await phone.js("Array.from(document.querySelectorAll('.modes button')).at(2).click();document.querySelector('#quiz .primary').click()");
 await phone.until("!!document.querySelector('#quiz input')");
 await pc.js("document.querySelector('#navPractice').click()");
 await pc.until("!!document.querySelector('#quiz input')");
 await pc.rpc('Network.enable');
 await pc.rpc('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
 await pc.js("document.querySelector('#quiz input').value='another';document.querySelector('#quiz form').requestSubmit()");
 await pc.until("document.querySelector('#message').textContent.includes('本机')");
 await phone.js("document.querySelector('#quiz input').value='preview';document.querySelector('#quiz form').requestSubmit()");
 await phone.until("document.querySelector('#quiz').innerText.includes('答对了')");
 await pc.rpc('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});
 await pc.until("document.querySelector('#quiz').innerText.includes('another')");
 await phone.js("document.querySelector('#quiz .primary').click()");
 await pc.until("document.querySelector('#quiz').innerText.includes('本轮完成')");
 if(!await phone.js("document.documentElement.scrollWidth<=innerWidth"))throw Error('mobile overflow');
 await phone.js("document.querySelector('[data-page=offpage]').click()");
 await phone.until("!!document.querySelector('.offline-mode[data-mode=\"3\"]')");
 await phone.js("document.querySelector('.offline-mode[data-mode=\"3\"]').click()");
 await phone.until("!!document.querySelector('.offline-spell input')");
 await phone.rpc('Network.enable');
 await phone.rpc('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
 await phone.js("document.querySelector('.offline-spell input').value='preview';document.querySelector('.offline-spell').requestSubmit()");
 await phone.until("document.querySelector('.offline-study')?.innerText.includes('preview')");
 await phone.rpc('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});
 await pc.until("document.querySelector('#counts').textContent.includes('已练 2 题')");
 console.log('PASS: photo upload, real OCR and yellow highlight, human confirmation, draft on a second device, shared round, offline answer replay, mobile width.');
 }finally{for(const ws of sockets)ws.close();for(const chrome of browsers)chrome.kill();server.kill();
   for(let i=0;i<8;i++){await wait(250);try{fs.rmSync(dir,{recursive:true,force:true});break;}catch{}}}
})().catch(e=>{console.error(e);process.exitCode=1;});
