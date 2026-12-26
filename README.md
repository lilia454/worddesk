# WordDesk / 词间

把自己的精读文章和课堂笔记变成词库，在电脑和手机之间接着练。项目使用 C17、SQLite 和原生浏览器界面。深色 IDE 工作台包含练习台、材料编辑器、词库、离线练习和服务设置。

[GitHub 仓库](https://github.com/lilia454/worddesk) · [下载 Windows x64 运行包](https://github.com/lilia454/worddesk/releases/latest)

![词间材料编辑器，左侧原图与右侧电子原文中的预选词相对应](docs/workspace.png)

## 直接运行

1. 从 Releases 下载 `WordDesk-1.1.0-Windows-x64.zip`，在 Windows 11 x64 上解压到可写文件夹。双击 **WordDesk.exe** 只在本机使用，双击 **手机电脑互通.cmd** 同时打开局域网入口。两种启动方式任选一种。
2. 电脑用自动打开的主机管理页。同一可信 Wi-Fi 的手机打开控制台的“手机配对地址”，保留 # 后的完整配对串。控制台要保持运行。第一次可在练习台或词库点“加入专业起步词库（84 词）”，一次加入机械加工、电气、计算机、自动控制四组常用术语；重复点击只补缺少的词条。
3. “材料与笔记”支持拍照、从相册选择、裁切和粘贴原文。纸面用黄色荧光笔标词，本地识字会根据字框内的颜色预选。视觉模型也可识别圈词。选择“整篇点词”时由你挑选。点原文或原图里的词可调整选择，连续的词可合成短语。
4. “课堂笔记”可配合视觉模型读出词、原句和课堂记法。点“逐词核对”，对照原图调整后再确认入库。已有词会显示原记法供比较。词库也支持搜索和编辑。
5. 练习支持看英选中、看中选英和完整拼写。同一份词库出题，每轮最多十题。两端在线时可接同一轮。短暂断线时，已提交的答案会暂存，恢复连接后自动交回。两端答同一道题只给主轮次计一次分。

专业起步词库保存在 `web/starter.js`，包含公差配合、车铣钻磨、电气量、计算机基础概念和自动控制术语等，每条有英文、中文义项和简短记法。来源会标为“专业起步词库 · 领域”，可在词库中搜索“专业起步词库”查看。加入词条不调用 AI，也不影响已有个人的词条。

## 识字与 AI

本地 OCR 使用主机已安装的 Windows 识字语言，可在 Windows 的语言功能中安装英语或中文 OCR。它能提取文字和位置，手写箭头、圈词与复杂版面可改用视觉模型。完全手动录入也可使用全部练习模式。

在电脑管理入口打开“服务设置”，选服务并输入自己的 API Key。预设填好聊天地址和模型，也支持自定义兼容 Chat Completions 的地址。图像模式发送选定的图片。取消图像模式时先在主机识字，再发送文字。“AI 整理已选词”只要求模型返回所选词的资料。每次模型调用由用户点击触发；费用由用户的服务商收取。配置保存在当前 Windows 用户加密的 provider.dpapi 中。

普通 HTTPS 服务和本机 http://127.0.0.1 兼容模型均可配置。模型名、读图能力及可用性以服务商账户为准。[DeepSeek 图片请求格式](https://api-docs.deepseek.com/guides/vision/) · [Windows OCR 接口](https://learn.microsoft.com/en-us/uwp/api/windows.media.ocr.ocrengine)

## 草稿、离线与数据位置

- 照片压缩后和核对进度暂存在当前浏览器。点“保存共享草稿”，另一端可以点“载入共享草稿”。并发修改会提示版本冲突，避免覆盖。
- 在线时先在设备上打开一次“离线练习”，缓存当前词表。之后该设备可以独立做三种题型。恢复连接时按事件编号补传，刷新和重试可去重。离线练习单独组卷，已补传作答计入累计练习数。
- HTTPS 和电脑 localhost 支持断网刷新页面。普通局域网 HTTP 可在已经打开的页面里断网练习，保持页面打开。重新启动主机程序后，用新配对链接重新连接，原数据库和已缓存的待传记录可继续使用。
- 默认数据库在程序旁的 vocabulary.sqlite3。启动独立工作区可使用 `WordDesk.exe --profile english --port 38742`，数据放在 profiles/english。每个实例有独立的配对凭据、词库、进度及服务设置。备份时先关闭服务，再复制数据库和同名 WAL、SHM 文件（存在时一起复制）。
- 配对链接持有者可读写该工作区并使用已配置的模型。只将手机配对链接分享给自己的设备，电脑管理链接留在主机。局域网 HTTP 适合自己信任的网络。

## 不同网络下连接

准备一个已指向自有 Windows 主机的域名，让外部可以访问主机的 80/443 端口，并安装 Caddy。在工程目录打开两个 PowerShell 窗口。第一个启动学习服务并打印异地配对链接。

```powershell
.\WordDesk.exe --origin https://words.example.org
```

第二个窗口启动 HTTPS 入口，把示例域名替换成自己的域名。

```powershell
$env:WORDDESK_HOST = 'words.example.org'
$env:WORDDESK_PORT = '38741'
caddy run --config .\deploy\Caddyfile --adapter caddyfile
```

手机用移动网络打开“异地配对地址”。C 服务默认只监听回环地址，由 Caddy 接收外部 HTTPS。GitHub 用于托管源码；该部署需要一台持续运行 C 服务的主机。[Caddy 反向代理指南](https://caddyserver.com/docs/quick-starts/reverse-proxy)

## 构建和验证

Windows x64、Visual Studio 的 C++ 桌面开发工具与较新的 Windows SDK。运行 `build.cmd` 生成 WordDesk.exe。运行时保留同目录 web 和 tools。源码包中不含可执行文件。

```powershell
.\build.cmd
python -X utf8 tests/integration.py
```

集成测试仅用 Python 标准库，使用隔离词库和本机模拟模型。带标记的测试图片位于 tests/fixtures/marked.jpg。测试实际调用 Windows OCR，因此主机需安装可识别英语的 OCR 语言。端到端双端界面测试使用 Node.js 22+ 与 Chrome，可设置 CHROME_PATH 后运行 `node tests/browser.cjs`。

| 位置 | 职责 |
| --- | --- |
| src/server.c | C HTTP 服务、配对鉴权、主机凭据写权限、工作区与并发请求 |
| src/study.c | SQLite 事务、词条、轮次快照、判分、版本冲突、补传、草稿 |
| src/provider.c、tools/provider.ps1 | C 调度系统适配器，Windows OCR、DPAPI、兼容模型 HTTP 请求 |
| web/ | IDE 工作台、照片点词和核对、断线缓存、离线题目 |
| deploy/Caddyfile | 自托管 HTTPS 入口 |
| 设计方案.md、接力交接.md | 产品规则、落地情况、复测步骤与交接 |

## 许可证

MIT。详见 LICENSE。
