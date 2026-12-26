"""Run after build.cmd. Exercises real Windows OCR and a local, zero-cost model fixture."""
import base64
import concurrent.futures
import http.server
import json
from pathlib import Path
import re
import shutil
import socket
import sqlite3
import subprocess
import tempfile
import threading
import urllib.error
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
calls = []
class Model(http.server.BaseHTTPRequestHandler):
    def log_message(self, *args): pass
    def do_POST(self):
        calls.append(json.loads(self.rfile.read(int(self.headers['Content-Length']))))
        if self.path == '/fail':
            self.send_error(429)
            return
        answer = {'text': 'Please preview the lesson.', 'items': [
            {'en':'preview','zh':'预习','source':'Please preview the lesson.','note':'pre + view','marked':True,'box':[.2,.3,.2,.3]}]}
        data=json.dumps({'choices':[{'message':{'content':json.dumps(answer)}}]}).encode()
        self.send_response(200);self.send_header('Content-Length',str(len(data)));self.end_headers();self.wfile.write(data)

def run():
    model=http.server.ThreadingHTTPServer(('127.0.0.1',0),Model)
    threading.Thread(target=model.serve_forever,daemon=True).start()
    try:
        with tempfile.TemporaryDirectory() as temp:
            path=Path(temp)
            shutil.copy(ROOT/'WordDesk.exe',path)
            for name in ['tools','web']:shutil.copytree(ROOT/name,path/name)
            with socket.socket() as sock:sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
            proc=subprocess.Popen([path/'WordDesk.exe','--no-browser','--port',str(port),'--profile','fixture'],stdout=subprocess.PIPE,creationflags=subprocess.CREATE_NO_WINDOW)
            try:
                line=proc.stdout.readline().decode();base,token,admin=re.search(r'(http://[^/]+)/#(\w+)\.(\w+)',line).groups()
                def api(route,data=None,admin_access=False):
                    headers={'Authorization':'Bearer '+token,'Content-Type':'application/json'}
                    if admin_access:headers['X-Workspace-Admin']=admin
                    req=urllib.request.Request(base+'/api/'+route,None if data is None else json.dumps(data).encode(),headers)
                    try:r=urllib.request.urlopen(req,timeout=125)
                    except urllib.error.HTTPError as err:r=err
                    with r:return r.status,json.load(r)
                def must(route,data=None,admin_access=False):
                    code,result=api(route,data,admin_access)
                    assert code==200,(route,code,result)
                    return result
                assert not must('config')['configured']
                endpoint='http://127.0.0.1:'+str(model.server_port)
                cfg={'endpoint':endpoint+'/chat','key':'fixture-only','model':'fixture','vision':True}
                assert api('config/save',cfg)[0]==403
                must('config/save',cfg,True)
                assert 'key' not in must('config')
                image=base64.b64encode((ROOT/'tests/fixtures/marked.jpg').read_bytes()).decode()
                ocr=must('ocr',{'image':image})
                assert 'preview' in ocr['text'].lower() and len(ocr['words'])>=3,ocr
                print('PASS native OCR read and located the English words.')
                response=must('analyze',{'image':image,'text':'','kind':'notes'})
                assert calls[-1]['messages'][-1]['content'][1]['type']=='image_url'
                assert must('words')==[]
                fields=response['items'][0];must('confirm',fields)
                saved=must('words')[0];assert saved['note']=='pre + view' and saved['source']==fields['source']
                assert api('confirm',{**fields,'expected':0})[0]==409
                must('confirm',{**fields,'note':'修改后','expected':saved['wordRev']})
                d=must('draft/save',{'rev':0,'payload':{'photoData':image,'text':ocr['text']}})
                assert d['rev']==1 and must('draft')['payload']['photoData']==image
                assert api('draft/save',{'rev':0,'payload':{}})[0]==409
                must('config/save',{**cfg,'vision':False},True)
                assert api('analyze',{'image':image,'kind':'notes'})[0]==422
                must('analyze',{'text':ocr['text'],'kind':'marked'})
                assert isinstance(calls[-1]['messages'][-1]['content'],str)
                must('config/save',{**cfg,'endpoint':endpoint+'/fail'},True)
                code,error=api('analyze',{'text':'test','kind':'notes'});assert code==422 and '429' in error['error']
                private=path/'profiles/fixture/provider.dpapi';assert b'fixture-only' not in private.read_bytes()
                must('config/clear',{},True);assert not private.exists()
                ev={'event':'fixture-event-id','en':'preview','mode':3,'answer':'preview'}
                with concurrent.futures.ThreadPoolExecutor(2) as pool:list(pool.map(lambda _:must('offline',ev),range(2)))
                assert must('state')['attempts']==1
                s=must('start',{'mode':3,'rev':must('state')['rev']})
                event={'event':'first-device','rev':s['rev'],'answer':'preview'}
                assert must('replay',event)['applied']==1 and must('replay',event)['applied']==1
                late=must('replay',{**event,'event':'second-device','answer':'mistake'})
                assert not late['applied'] and late['state']['otherAnswer']=='mistake' and late['state']['attempts']==2
                s=must('next',{'rev':late['state']['rev']})
                library={'preview':'预习','adapt':'调整','adjust':'调整','harvest':'收获','look up':'查阅'}
                for en,zh in library.items():
                    if en!='preview':must('add',{'en':en,'zh':zh})
                for mode in (1,2,3):
                    s=must('start',{'mode':mode,'rev':s['rev']})
                    assert s['total']==(5 if mode==1 else 3)
                    while s['phase']==1:
                        correct=library[s['prompt']] if mode==1 else next(en for en,zh in library.items() if zh==s['prompt'])
                        if mode<3:
                            labels=[c['label'] for c in s['choices']]
                            assert len(labels)==len(set(labels)) and correct in labels
                        response=must('replay',{'event':'question-'+str(s['rev']),'rev':s['rev'],'answer':correct})
                        assert response['state']['ok']==1
                        s=must('next',{'rev':response['state']['rev']})
                    assert s['phase']==3 and s['score']==s['total']
                print('PASS visual and text transport, 429 recovery, host-only settings, DPAPI, confirmed notes, draft conflicts, offline deduplication.')
            finally:proc.terminate();proc.wait()
    finally:model.shutdown();model.server_close()

if __name__=='__main__':run()
