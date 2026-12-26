#define _CRT_SECURE_NO_WARNINGS
#include <windows.h>
#include <wincrypt.h>
#include <objbase.h>
#include <winsqlite/winsqlite3.h>
#include <stdio.h>
#include <wchar.h>
#include <string.h>
#include "provider.h"

static int save(const wchar_t *dir,const wchar_t *name,const void *data,size_t n) {
    wchar_t path[2048];
    if(swprintf_s(path,2048,L"%ls\\%ls",dir,name)<0)return 0;
    FILE *f=_wfopen(path,L"wb"); if(!f)return 0;
    int ok=fwrite(data,1,n,f)==n; if(fclose(f))ok=0; return ok;
}

char *provider_run(const char *action,const char *json,const wchar_t *data_dir,int *status) {
    wchar_t temp[MAX_PATH],job[1024],guid[48],cmd[8192],exe[MAX_PATH],path[2048];
    const wchar_t *files[]={L"request.bin",L"action",L"reply.json",L"page.jpg"};
    GUID id; DATA_BLOB input={(DWORD)strlen(json),(BYTE*)json},sealed={0};
    char *result=NULL; *status=500;
    if(!GetTempPathW(MAX_PATH,temp)||FAILED(CoCreateGuid(&id))||!StringFromGUID2(&id,guid,48))goto fail;
    if(swprintf_s(job,1024,L"%lsWordDesk-%ls",temp,guid)<0||!CreateDirectoryW(job,NULL))goto fail;
    if(!CryptProtectData(&input,NULL,NULL,NULL,NULL,CRYPTPROTECT_UI_FORBIDDEN,&sealed))goto cleanup;
    int saved=save(job,L"request.bin",sealed.pbData,sealed.cbData);LocalFree(sealed.pbData);
    if(!saved||!save(job,L"action",action,strlen(action)))goto cleanup;
    if(!GetSystemDirectoryW(exe,MAX_PATH)||wcscat_s(exe,MAX_PATH,L"\\WindowsPowerShell\\v1.0\\powershell.exe"))goto cleanup;
    if(swprintf_s(cmd,8192,L"\"%ls\" -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File tools\\provider.ps1 -Job \"%ls\" -DataDir \"%ls\"",exe,job,data_dir)<0)goto cleanup;
    STARTUPINFOW si={sizeof(si)};PROCESS_INFORMATION pi={0};
    if(!CreateProcessW(exe,cmd,NULL,NULL,FALSE,CREATE_NO_WINDOW,NULL,NULL,&si,&pi))goto cleanup;
    if(WaitForSingleObject(pi.hProcess,115000)!=WAIT_OBJECT_0){TerminateProcess(pi.hProcess,1);WaitForSingleObject(pi.hProcess,5000);}
    DWORD code=1; GetExitCodeProcess(pi.hProcess,&code); CloseHandle(pi.hThread);CloseHandle(pi.hProcess);
    swprintf_s(path,2048,L"%ls\\reply.json",job);
    FILE *f=_wfopen(path,L"rb");
    if(f){
        fseek(f,0,SEEK_END);long n=ftell(f);rewind(f);
        if(n>0&&n<=4*1024*1024){
            result=sqlite3_malloc(n+1);
            if(result&&fread(result,1,n,f)==(size_t)n){result[n]=0;*status=code?422:200;}
            else{sqlite3_free(result);result=NULL;}
        }
        fclose(f);
    }
cleanup:
    for(int i=0;i<4;i++){swprintf_s(path,2048,L"%ls\\%ls",job,files[i]);DeleteFileW(path);}
    RemoveDirectoryW(job);
fail:
    return result?result:sqlite3_mprintf("{\"error\":\"处理程序未完成，请检查 Windows PowerShell、语言包与可写目录。\"}");
}
