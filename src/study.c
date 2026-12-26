#include "study.h"
#include <string.h>
#include <stdio.h>
#include <stdlib.h>

static sqlite3 *db;

static int run(const char *sql) {
    return sqlite3_exec(db, sql, NULL, NULL, NULL) == SQLITE_OK;
}

static sqlite3_stmt *prepare(const char *sql) {
    sqlite3_stmt *s = NULL;
    if (sqlite3_prepare_v2(db, sql, -1, &s, NULL) != SQLITE_OK) { fprintf(stderr,"SQLite: %s\n",sqlite3_errmsg(db)); return NULL; }
    return s;
}

static char *one_text(const char *sql, const char *input) {
    sqlite3_stmt *s = prepare(sql);
    char *result = NULL;
    if (s && input) sqlite3_bind_text(s, 1, input, -1, SQLITE_STATIC);
    if (s && sqlite3_step(s) == SQLITE_ROW && sqlite3_column_type(s,0) != SQLITE_NULL)
        result = sqlite3_mprintf("%s", sqlite3_column_text(s,0));
    sqlite3_finalize(s);
    return result;
}

static int scalar(const char *sql) {
    sqlite3_stmt *s = prepare(sql);
    int value = -1;
    if (s && sqlite3_step(s) == SQLITE_ROW) value = sqlite3_column_int(s,0);
    sqlite3_finalize(s);
    return value;
}

int study_open(const wchar_t *path) {
    if (sqlite3_open16(path, &db) != SQLITE_OK) return 0;
    sqlite3_busy_timeout(db, 4000);
    return run("PRAGMA journal_mode=WAL; BEGIN;"
        "CREATE TABLE IF NOT EXISTS words(id INTEGER PRIMARY KEY,en TEXT UNIQUE COLLATE NOCASE,"
        "zh TEXT NOT NULL,note TEXT NOT NULL);"
        "CREATE TABLE IF NOT EXISTS game(id INTEGER PRIMARY KEY CHECK(id=1),rev INT,mode INT,pos INT,phase INT,correct INT,last INT);"
        "INSERT OR IGNORE INTO game VALUES(1,0,1,1,0,0,0);"
        "CREATE TABLE IF NOT EXISTS queue(pos INTEGER PRIMARY KEY,word INT NOT NULL);"
        "CREATE TABLE IF NOT EXISTS options(slot INTEGER PRIMARY KEY,word INT NOT NULL);"
        "CREATE TABLE IF NOT EXISTS attempts(id INTEGER PRIMARY KEY,word INT,mode INT,ok INT,at TEXT DEFAULT CURRENT_TIMESTAMP);"
        "CREATE TABLE IF NOT EXISTS questions(rev INTEGER PRIMARY KEY,mode INT,en TEXT,zh TEXT,choices TEXT);"
        "CREATE TABLE IF NOT EXISTS submissions(event TEXT PRIMARY KEY,rev INT,answer TEXT,main INT);"
        "CREATE TABLE IF NOT EXISTS meta(id INTEGER PRIMARY KEY,identity TEXT,librev INTEGER);"
        "INSERT OR IGNORE INTO meta VALUES(1,lower(hex(randomblob(16))),0);"
        "CREATE TABLE IF NOT EXISTS detail(word INTEGER PRIMARY KEY,source TEXT NOT NULL,rev INTEGER NOT NULL);"
        "CREATE TABLE IF NOT EXISTS draft(id INTEGER PRIMARY KEY,rev INTEGER NOT NULL,payload TEXT NOT NULL);"
        "INSERT OR IGNORE INTO draft VALUES(1,0,'{}');"
        "CREATE TABLE IF NOT EXISTS offline(event TEXT PRIMARY KEY,en TEXT,mode INT,answer TEXT,ok INT,at TEXT DEFAULT CURRENT_TIMESTAMP);"
        "CREATE TABLE IF NOT EXISTS roundwords(id INTEGER PRIMARY KEY,en TEXT,zh TEXT,note TEXT);"
        "INSERT INTO roundwords SELECT * FROM words WHERE NOT EXISTS(SELECT 1 FROM roundwords);"
        "COMMIT;");
}

void study_close(void) { sqlite3_close(db); }

static char *state(void) {
    return one_text(
        "SELECT json_object('count',(SELECT count(*) FROM words),'attempts',(SELECT count(*) FROM attempts)+(SELECT count(*) FROM offline),'identity',(SELECT identity FROM meta),'librev',(SELECT librev FROM meta),"
        "'rev',rev,'mode',mode,'pos',g.pos,'phase',phase,'score',correct,'ok',last,'total',(SELECT count(*) FROM queue),"
        "'otherAnswer',(SELECT answer FROM submissions WHERE rev=g.rev-1 AND main=0 ORDER BY rowid DESC LIMIT 1),'prompt',CASE WHEN mode=1 THEN w.en ELSE w.zh END,"
        "'prefix',CASE WHEN mode!=1 THEN substr(w.en,1,min(2,max(0,length(w.en)-1))) END,"
        "'solution',CASE WHEN phase=2 THEN w.en || ' · ' || w.zh END,"
        "'note',CASE WHEN phase=2 OR mode=3 THEN w.note END,"
        "'choices',json((SELECT json_group_array(json_object('slot',slot,'label',label,'note',note)) FROM "
        "(SELECT o.slot,CASE WHEN g.mode=1 THEN a.zh ELSE a.en END label,a.note FROM options o JOIN roundwords a ON a.id=o.word ORDER BY o.slot)))) "
        "FROM game g LEFT JOIN queue q ON q.pos=g.pos LEFT JOIN roundwords w ON w.id=q.word",NULL);
}

static int options(void) {
    if (!run("DELETE FROM options")) return 0;
    if (scalar("SELECT mode=3 OR phase!=1 FROM game")==1) return 1;
    return run("WITH target AS (SELECT w.* FROM game g JOIN queue q ON q.pos=g.pos JOIN roundwords w ON w.id=q.word),"
        "other AS (SELECT min(w.id) id FROM roundwords w,target t WHERE w.zh!=t.zh AND w.id!=t.id "
        "GROUP BY w.zh ORDER BY random() LIMIT 3),"
        "pool AS (SELECT id FROM target UNION ALL SELECT id FROM other) "
        "INSERT INTO options(word) SELECT id FROM pool ORDER BY random()");
}

static char *reject(int *status, int code, const char *msg) {
    run("ROLLBACK");
    *status = code;
    return sqlite3_mprintf("{\"error\":\"%s\"}",msg);
}

static int bind_run(const char *sql, const char *body) {
    sqlite3_stmt *s = prepare(sql);
    if (!s) return 0;
    sqlite3_bind_text(s,1,body,-1,SQLITE_STATIC);
    int done = sqlite3_step(s) == SQLITE_DONE;
    sqlite3_finalize(s);
    return done;
}

/* Keep the question as delivered, so reconnecting devices can replay an answer
   even after the active round advances or the underlying card is edited. */
static int snapshot_question(void){
    return run("INSERT OR IGNORE INTO questions(rev,mode,en,zh,choices) "
        "SELECT g.rev,g.mode,w.en,w.zh,(SELECT json_group_array(CASE g.mode WHEN 1 THEN x.zh ELSE x.en END) "
        "FROM options o JOIN roundwords x ON x.id=o.word) FROM game g JOIN queue q ON g.pos=q.pos "
        "JOIN roundwords w ON w.id=q.word WHERE g.phase=1");
}

static char *replay(const char *body,int *status){
    if(!snapshot_question())return reject(status,500,"保存题面失败");
    char *already=one_text("SELECT main FROM submissions WHERE event=(?1->>'$.event')",body);
    int main_answer=0;
    if(already){main_answer=atoi(already);sqlite3_free(already);}
    else{
        char *graded=one_text("SELECT CASE mode WHEN 1 THEN trim(?1->>'$.answer')=zh ELSE lower(trim(?1->>'$.answer'))=lower(en) END "
            "FROM questions WHERE rev=(?1->>'$.rev') AND length(?1->>'$.event') BETWEEN 8 AND 150 "
            "AND length(trim(?1->>'$.answer')) BETWEEN 1 AND 400 AND (mode=3 OR EXISTS "
            "(SELECT 1 FROM json_each(choices) WHERE value=(?1->>'$.answer')))",body);
        if(!graded)return reject(status,400,"找不到原题或答案格式不正确");
        int correct=atoi(graded);sqlite3_free(graded);
        char *match=one_text("SELECT phase=1 AND rev=(?1->>'$.rev') FROM game",body);
        main_answer=match&&atoi(match);sqlite3_free(match);
        if(!bind_run("INSERT INTO submissions SELECT ?1->>'$.event',?1->>'$.rev',?1->>'$.answer',phase=1 AND rev=(?1->>'$.rev') FROM game",body))
            return reject(status,500,"作答写入失败");
        if(main_answer){
            if(!run(correct?"UPDATE game SET rev=rev+1,phase=2,last=1,correct=correct+1":"UPDATE game SET rev=rev+1,phase=2,last=0") ||
               !run("INSERT INTO attempts(word,mode,ok) SELECT word,mode,last FROM game JOIN queue ON game.pos=queue.pos"))
                return reject(status,500,"作答进度保存失败");
        }
    }
    char *current=state();
    if(!current||!run("COMMIT")){sqlite3_free(current);return reject(status,500,"作答未完成");}
    char *result=sqlite3_mprintf("{\"state\":%s,\"applied\":%d}",current,main_answer);
    sqlite3_free(current);return result;
}

char *study_request(const char *route, const char *body, int *status) {
    *status=200;
    if (!strcmp(route,"/api/state")) return state();
    if (!strcmp(route,"/api/words")) return one_text(
        "SELECT json_group_array(json_object('en',en,'zh',zh,'note',note,'source',source,'wordRev',wordRev)) FROM "
        "(SELECT w.*,coalesce(d.source,'') source,coalesce(d.rev,0) wordRev FROM words w LEFT JOIN detail d ON d.word=w.id ORDER BY w.id DESC)",NULL);
    if (!strcmp(route,"/api/draft")) return one_text("SELECT json_object('rev',rev,'payload',json(payload)) FROM draft",NULL);
    char *valid=one_text("SELECT json_valid(?1)",body);
    int good=valid && !strcmp(valid,"1");
    sqlite3_free(valid);
    if (!good) { *status=400; return sqlite3_mprintf("{\"error\":\"提交内容无效\"}"); }
    if (!run("BEGIN IMMEDIATE")) { *status=503; return NULL; }
    if (!strcmp(route,"/api/replay")) return replay(body,status);
    if (!strcmp(route,"/api/draft/save")) {
        if (!bind_run("UPDATE draft SET rev=rev+1,payload=json_extract(?1,'$.payload') WHERE rev=(?1->>'$.rev') AND json_type(?1,'$.payload')='object'",body))
            return reject(status,400,"草稿格式无效");
        if (!sqlite3_changes(db)) return reject(status,409,"另一端已有更新，可先载入共享草稿或保留本机版本");
        char *draft=one_text("SELECT json_object('rev',rev) FROM draft",NULL);
        if (!run("COMMIT")) {sqlite3_free(draft);return reject(status,500,"保存草稿失败");}
        return draft;
    }
    if (!strcmp(route,"/api/offline")) {
        char *ok=one_text("SELECT length(?1->>'$.event') BETWEEN 8 AND 150 AND (?1->>'$.mode') IN(1,2,3) AND length(?1->>'$.answer') BETWEEN 1 AND 400 AND EXISTS(SELECT 1 FROM words WHERE en=(?1->>'$.en'))",body);
        int valid_event=ok&&!strcmp(ok,"1");sqlite3_free(ok);
        if(!valid_event)return reject(status,400,"离线记录无效或该词不在词库");
        if(!bind_run("INSERT OR IGNORE INTO offline(event,en,mode,answer,ok) SELECT ?1->>'$.event',en,?1->>'$.mode',?1->>'$.answer',CASE WHEN (?1->>'$.mode')=1 THEN trim(?1->>'$.answer')=zh ELSE lower(trim(?1->>'$.answer'))=lower(en) END FROM words WHERE en=(?1->>'$.en')",body))
            return reject(status,500,"离线记录保存失败");
    } else if (!strcmp(route,"/api/add") || !strcmp(route,"/api/confirm")) {
        char *check=one_text("SELECT json_type(?1,'$.en')='text' AND json_type(?1,'$.zh')='text' "
            "AND length(trim(?1->>'$.en')) BETWEEN 1 AND 100 AND trim(?1->>'$.en') GLOB '[A-Za-z]*' "
            "AND trim(?1->>'$.en') NOT GLOB '*[^A-Za-z ''-]*' "
            "AND length(trim(?1->>'$.zh')) BETWEEN 1 AND 300 AND length(coalesce(?1->>'$.note',''))<=1000",body);
        good=check && !strcmp(check,"1");
        sqlite3_free(check);
        if (!good) return reject(status,400,"请填写英文单词或短语和中文义项，记法最多 1000 字");
        char *previous=one_text("SELECT coalesce(d.rev,0) FROM words w LEFT JOIN detail d ON d.word=w.id WHERE en=trim(?1->>'$.en')",body);
        int exists=previous!=NULL;sqlite3_free(previous);
        if(exists && !strcmp(route,"/api/confirm")){
            char *match=one_text("SELECT coalesce(d.rev,0)=(?1->>'$.expected') FROM words w LEFT JOIN detail d ON d.word=w.id WHERE en=trim(?1->>'$.en')",body);
            int matches=match&&!strcmp(match,"1");sqlite3_free(match);
            if(!matches)return reject(status,409,"词条已有修改，请重新核对现有记法");
            if(!bind_run("UPDATE words SET zh=trim(?1->>'$.zh'),note=trim(coalesce(?1->>'$.note','')) WHERE en=trim(?1->>'$.en')",body))
                return reject(status,500,"词条更新失败");
        } else {
        if (!bind_run("INSERT OR IGNORE INTO words(en,zh,note) VALUES(trim(?1->>'$.en'),trim(?1->>'$.zh'),trim(coalesce(?1->>'$.note','')))",body))
            return reject(status,500,"保存失败");
        if (!sqlite3_changes(db)) return reject(status,409,"这个英文词条已在词库中");
        }
        if(!bind_run("INSERT INTO detail(word,source,rev) SELECT id,substr(coalesce(?1->>'$.source',''),1,3000),1 FROM words WHERE en=trim(?1->>'$.en') ON CONFLICT(word) DO UPDATE SET source=excluded.source,rev=detail.rev+1",body)||!run("UPDATE meta SET librev=librev+1"))
            return reject(status,500,"来源保存失败");
    } else {
        char *current=one_text("SELECT rev=(?1->>'$.rev') FROM game",body);
        good=current && !strcmp(current,"1"); sqlite3_free(current);
        if (!good) return reject(status,409,"另一端已更新本轮，已重新读取进度");
        int phase=scalar("SELECT phase FROM game");
        if (!strcmp(route,"/api/start")) {
            char *mode=one_text("SELECT CAST(?1->>'$.mode' AS TEXT)",body);
            int m=mode && strlen(mode)==1 ? mode[0]-'0' : 0;
            sqlite3_free(mode);
            if (m<1 || m>3) return reject(status,400,"模式无效");
            if (phase==1 || phase==2) return reject(status,409,"请先完成当前轮次");
            if (!run("DELETE FROM queue; DELETE FROM options; DELETE FROM roundwords; INSERT INTO roundwords SELECT * FROM words;") ||
                !bind_run("UPDATE game SET mode=(?1->>'$.mode'),pos=1,correct=0,last=0,phase=1",body))
                return reject(status,500,"无法开始");
            /* Reverse questions with identical gloss and prefix cannot be graded fairly. */
            if (!run("INSERT INTO queue(word) SELECT w.id FROM words w,game g WHERE "
                "(g.mode=1 OR NOT EXISTS(SELECT 1 FROM words a WHERE a.id!=w.id AND a.zh=w.zh "
                "AND lower(substr(a.en,1,2))=lower(substr(w.en,1,2)))) AND "
                "(g.mode=3 OR EXISTS(SELECT 1 FROM words d WHERE d.zh!=w.zh)) ORDER BY random() LIMIT 10"))
                return reject(status,500,"生成题目失败");
            if (scalar("SELECT count(*) FROM queue")==0)
                return reject(status,400,"当前词库无法组成此模式的题目。请添加不同义项的词，或换一种模式");
            if (!options()) return reject(status,500,"生成选项失败");
        } else if (!strcmp(route,"/api/answer")) {
            if (phase!=1) return reject(status,409,"这道题已经提交");
            char *v=one_text("SELECT CASE WHEN mode=3 THEN lower(trim(?1->>'$.answer'))=lower(w.en) "
                "ELSE (SELECT word FROM options WHERE slot=(?1->>'$.slot'))=w.id END "
                "FROM game g JOIN queue q ON g.pos=q.pos JOIN roundwords w ON w.id=q.word",body);
            if (!v) return reject(status,400,"请选择选项或填写拼写");
            int ok=!strcmp(v,"1"); sqlite3_free(v);
            if (!run(ok ? "UPDATE game SET phase=2,last=1,correct=correct+1" : "UPDATE game SET phase=2,last=0") ||
                !run("INSERT INTO attempts(word,mode,ok) SELECT word,mode,last FROM game JOIN queue ON game.pos=queue.pos"))
                return reject(status,500,"无法记录作答");
        } else if (!strcmp(route,"/api/next")) {
            if (phase!=2) return reject(status,409,"请先提交当前题");
            if (!run("UPDATE game SET pos=pos+1,phase=CASE WHEN pos<(SELECT count(*) FROM queue) THEN 1 ELSE 3 END") || !options())
                return reject(status,500,"无法进入下一题");
        } else return reject(status,404,"接口不存在");
        if (!run("UPDATE game SET rev=rev+1") || !snapshot_question()) return reject(status,500,"保存进度失败");
    }
    char *result=state();
    if (!result || !run("COMMIT")) { sqlite3_free(result); return reject(status,500,"无法保存更改"); }
    return result;
}
