#pragma once
#include <windows.h>
#include <winsqlite/winsqlite3.h>
int study_open(const wchar_t *path);
void study_close(void);
/* The caller frees the response using sqlite3_free. */
char *study_request(const char *route, const char *json, int *status);
