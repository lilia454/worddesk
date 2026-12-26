#define WIN32_LEAN_AND_MEAN
#define _CRT_SECURE_NO_WARNINGS
#include <winsock2.h>
#include <ws2tcpip.h>
#include <windows.h>
#include <bcrypt.h>
#include <shellapi.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "study.h"
#include "provider.h"
#include <wincrypt.h>
#include <process.h>
#include <stdint.h>

static int port=38741;
#define HEADER_LIMIT 8192
#define BODY_LIMIT (5*1024*1024)
static char pairing[33],admin[33];
static wchar_t data_dir[1024];
static SRWLOCK db_lock=SRWLOCK_INIT;
static HANDLE clients,worker_gate;

static void send_all(SOCKET sock, const char *p, int n) {
    while (n>0) {
        int sent=send(sock,p,n,0);
        if (sent<=0) break;
        p+=sent; n-=sent;
    }
}

static void reply(SOCKET sock, int status, const char *mime, const char *data, int n) {
    char header[600];
    int size=snprintf(header,sizeof(header),"HTTP/1.1 %d %s\r\nContent-Type: %s\r\nContent-Length: %d\r\n"
        "Cache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\n"
        "Content-Security-Policy: default-src 'self'; img-src 'self' data: blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'\r\n"
        "Connection: close\r\n\r\n",status,status==200?"OK":"Error",mime,n);
    send_all(sock,header,size); send_all(sock,data,n);
}

static void error_reply(SOCKET sock, int code) {
    const char *msg=code==401?"{\"error\":\"请从电脑窗口提供的配对链接重新打开\"}":"{\"error\":\"请求无效\"}";
    reply(sock,code,"application/json; charset=utf-8",msg,(int)strlen(msg));
}

static void file_reply(SOCKET sock, const char *file, const char *mime) {
    FILE *f=fopen(file,"rb");
    if (!f) { error_reply(sock,404); return; }
    fseek(f,0,SEEK_END); long n=ftell(f); rewind(f);
    char *bytes=n>0 && n<512000 ? malloc((size_t)n) : NULL;
    if (bytes && fread(bytes,1,(size_t)n,f)==(size_t)n) reply(sock,200,mime,bytes,(int)n);
    else error_reply(sock,500);
    free(bytes); fclose(f);
}

static void handle(SOCKET sock) {
    char buf[HEADER_LIMIT+1],method[8],route[100],version[12];
    int used=0, len=0, auth=0, is_admin=0, has_length=0;
    char *line=NULL;
    while (used<HEADER_LIMIT) {
        int n=recv(sock,buf+used,HEADER_LIMIT-used,0);
        if (n<=0) return;
        used+=n; buf[used]=0;
        if ((line=strstr(buf,"\r\n\r\n"))!=NULL) break;
    }
    if (!line) { error_reply(sock,400); return; }
    char *body=line+4; *line=0;
    line=strstr(buf,"\r\n");
    if (!line) { error_reply(sock,400); return; }
    *line=0; line+=2;
    if (sscanf(buf,"%7s %99s %11s",method,route,version)!=3) {error_reply(sock,400);return;}
    while (*line) {
        char *end=strstr(line,"\r\n");
        if (end) *end=0;
        if (!_strnicmp(line,"Authorization: Bearer ",22)) auth=!strcmp(line+22,pairing);
        if (!_strnicmp(line,"X-Workspace-Admin: ",19)) is_admin=!strcmp(line+19,admin);
        if (!_strnicmp(line,"Transfer-Encoding:",18)) {error_reply(sock,400);return;}
        if (!_strnicmp(line,"Content-Length:",15)) {
            char *tail; long amount=strtol(line+15,&tail,10);
            if (*tail || amount<0 || amount>BODY_LIMIT || has_length) {error_reply(sock,400);return;}
            has_length=1; len=(int)amount;
        }
        if (!end) break;
        line=end+2;
    }
    if (!strcmp(method,"GET")) {
        if (!strcmp(route,"/")) {file_reply(sock,"web/index.html","text/html; charset=utf-8");return;}
        const char *javascript[]={"starter","desk","offline","sw"};
        for(size_t i=0;i<sizeof(javascript)/sizeof(*javascript);i++){
            char url[40],file[45];snprintf(url,sizeof(url),"/%s.js",javascript[i]);
            if(!strcmp(route,url)){snprintf(file,sizeof(file),"web%s",url);file_reply(sock,file,"application/javascript; charset=utf-8");return;}
        }
        if (!strcmp(route,"/app.js")) {file_reply(sock,"web/app.js","application/javascript; charset=utf-8");return;}
        if (!strcmp(route,"/style.css")) {file_reply(sock,"web/style.css","text/css; charset=utf-8");return;}
    }
    int reading=!strcmp(route,"/api/state") || !strcmp(route,"/api/words") || !strcmp(route,"/api/config") || !strcmp(route,"/api/draft");
    if (strncmp(route,"/api/",5)) {error_reply(sock,404);return;}
    if (!auth) {error_reply(sock,401);return;}
    if (strcmp(method,reading?"GET":"POST") || (!reading && !has_length)) {error_reply(sock,400);return;}
    int have=used-(int)(body-buf);
    char *payload=calloc((size_t)len+1,1);
    if(!payload){error_reply(sock,503);return;}
    if(have>len)have=len;
    memcpy(payload,body,have);
    while (have<len) {
        int n=recv(sock,payload+have,len-have,0); if(n<=0){free(payload);return;} have+=n;
    }
    const char *task=NULL;
    if(!strcmp(route,"/api/config"))task="config";
    if(!strcmp(route,"/api/config/save"))task="save";
    if(!strcmp(route,"/api/config/clear"))task="clear";
    if(!strcmp(route,"/api/ocr"))task="ocr";
    if(!strcmp(route,"/api/analyze"))task="analyze";
    int status=200;
    char *json=NULL;
    if(task){
        struct sockaddr_in peer={0};int size=sizeof(peer);
        int host=!getpeername(sock,(struct sockaddr*)&peer,&size) && (ntohl(peer.sin_addr.s_addr)>>24)==127;
        if((!strcmp(task,"save")||!strcmp(task,"clear")) && (!is_admin||!host)){
            status=403;json=sqlite3_mprintf("{\"error\":\"请用主机控制台的电脑管理入口设置密钥\"}");
        }else if(WaitForSingleObject(worker_gate,0)!=WAIT_OBJECT_0){
            status=429;json=sqlite3_mprintf("{\"error\":\"另一个识别任务正在运行，请稍后再试\"}");
        }else{
            json=provider_run(task,reading?"{}":payload,data_dir,&status);
            ReleaseSemaphore(worker_gate,1,NULL);
        }
    }else{
        AcquireSRWLockExclusive(&db_lock);
        json=study_request(route,payload,&status);
        ReleaseSRWLockExclusive(&db_lock);
    }
    SecureZeroMemory(payload,(size_t)len);free(payload);
    if (json) {reply(sock,status,"application/json; charset=utf-8",json,(int)strlen(json));sqlite3_free(json);}
    else error_reply(sock,status==200?500:status);
}

static void show_lan(void) {
    char host[256],addr[INET_ADDRSTRLEN]; struct addrinfo hints={0},*all=NULL;
    hints.ai_family=AF_INET;
    if (!gethostname(host,sizeof(host)) && !getaddrinfo(host,NULL,&hints,&all)) {
        for (struct addrinfo *p=all;p;p=p->ai_next) {
            struct sockaddr_in *v=(struct sockaddr_in*)p->ai_addr;
            if (inet_ntop(AF_INET,&v->sin_addr,addr,sizeof(addr)) && strncmp(addr,"127.",4))
                printf("手机配对地址  http://%s:%d/#%s\n",addr,port,pairing);
        }
        freeaddrinfo(all);
    }
}

static unsigned __stdcall serve_client(void *arg){
    SOCKET sock=(SOCKET)(uintptr_t)arg;handle(sock);closesocket(sock);ReleaseSemaphore(clients,1,NULL);return 0;
}

static int random_token(char *out){
    unsigned char bytes[16];
    if(BCryptGenRandom(NULL,bytes,sizeof(bytes),BCRYPT_USE_SYSTEM_PREFERRED_RNG)!=0)return 0;
    for(size_t i=0;i<sizeof(bytes);i++)snprintf(out+i*2,3,"%02x",bytes[i]);return 1;
}

int wmain(int argc, wchar_t **argv) {
    int lan=0,launch=1;
    const wchar_t *profile=NULL,*origin=NULL;
    for (int i=1;i<argc;i++) {
        if (!wcscmp(argv[i],L"--profile") && i+1<argc){profile=argv[++i];if(!*profile||wcslen(profile)>40||wcsspn(profile,L"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-")!=wcslen(profile))return 2;continue;}
        if (!wcscmp(argv[i],L"--port") && i+1<argc){port=_wtoi(argv[++i]);if(port<1||port>65535)return 2;continue;}
        if (!wcscmp(argv[i],L"--origin") && i+1<argc){origin=argv[++i];if(wcsncmp(origin,L"https://",8)||wcslen(origin)>250||!origin[8]||wcsspn(origin+8,L"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.:-")!=wcslen(origin+8))return 2;continue;}
        if (!wcscmp(argv[i],L"--lan")) lan=1;
        if (!wcscmp(argv[i],L"--no-browser")) launch=0;
    }
    SetConsoleOutputCP(CP_UTF8);
    wchar_t folder[32768]; DWORD size=GetModuleFileNameW(NULL,folder,32768);
    if (!size || size>=32768) return 1;
    wchar_t *slash=wcsrchr(folder,L'\\'); if (!slash) return 1;
    *slash=0; if (!SetCurrentDirectoryW(folder)) return 1;
    WSADATA ws; if (WSAStartup(MAKEWORD(2,2),&ws)) return 1;
    if(wcscpy_s(data_dir,1024,folder))return 1;
    if(profile){CreateDirectoryW(L"profiles",NULL);if(swprintf_s(data_dir,1024,L"%ls\\profiles\\%ls",folder,profile)<0)return 1;CreateDirectoryW(data_dir,NULL);}
    if(!random_token(pairing)||!random_token(admin))return 1;
    clients=CreateSemaphoreW(NULL,24,24,NULL);worker_gate=CreateSemaphoreW(NULL,1,1,NULL);
    if(!clients||!worker_gate)return 1;
    SOCKET listener=socket(AF_INET,SOCK_STREAM,IPPROTO_TCP);
    struct sockaddr_in local={0}; local.sin_family=AF_INET; local.sin_port=htons((unsigned short)port);
    local.sin_addr.s_addr=htonl(lan?INADDR_ANY:INADDR_LOOPBACK);
    BOOL exclusive=TRUE; setsockopt(listener,SOL_SOCKET,SO_EXCLUSIVEADDRUSE,(char*)&exclusive,sizeof(exclusive));
    if (bind(listener,(struct sockaddr*)&local,sizeof(local)) || listen(listener,16)) {
        fprintf(stderr,"启动失败，端口 %d 已被使用。请先关闭上一次启动的服务。\n",port);return 1;
    }
    wchar_t db_file[1200];swprintf_s(db_file,1200,L"%ls\\vocabulary.sqlite3",data_dir);
    if (!study_open(db_file)) {fprintf(stderr,"词库无法打开，请把程序解压到可写目录。\n");return 1;}
    char url[160]; snprintf(url,sizeof(url),"http://127.0.0.1:%d/#%s.%s",port,pairing,admin);
    printf("词间 · 电脑入口  %s\n",url);
    if(origin){char public_name[300];WideCharToMultiByte(CP_UTF8,0,origin,-1,public_name,sizeof(public_name),NULL,NULL);
        printf("异地配对地址  %s/#%s\n",public_name,pairing);}
    if (lan) {puts("局域网模式：请在自己的可信 Wi-Fi 使用，下列链接可读写本词库。");show_lan();}
    puts("保持此窗口打开。关闭后，进度仍保存在程序旁的 vocabulary.sqlite3。"); fflush(stdout);
    if (launch) ShellExecuteA(NULL,"open",url,NULL,NULL,SW_SHOWNORMAL);
    for (;;) {
        SOCKET client=accept(listener,NULL,NULL); if (client==INVALID_SOCKET) break;
        DWORD timeout=2500;
        setsockopt(client,SOL_SOCKET,SO_RCVTIMEO,(const char*)&timeout,sizeof(timeout));
        setsockopt(client,SOL_SOCKET,SO_SNDTIMEO,(const char*)&timeout,sizeof(timeout));
        if(WaitForSingleObject(clients,0)!=WAIT_OBJECT_0){closesocket(client);continue;}
        uintptr_t thread=_beginthreadex(NULL,0,serve_client,(void*)(uintptr_t)client,0,NULL);
        if(thread)CloseHandle((HANDLE)thread);else{closesocket(client);ReleaseSemaphore(clients,1,NULL);}
    }
    closesocket(listener); study_close(); WSACleanup(); return 0;
}
