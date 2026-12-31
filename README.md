# Agent Office · 老板办公室

一个跑在本地的虚拟办公室：你当老板，创建架构师、开发、测试、运维等虚拟员工，给他们派活，
看他们在扁平 Q 版办公室里干活、等待、卡住、交付。后端对接公司内部 **codeagent**（Claude Code 协议），
每个员工可以选择不同的模型。

## 下载与运行

**方式一：下载现成程序（推荐，无需装任何环境）**

到仓库的 **Releases** 页面下载对应系统的文件；如果还没有 Release，
到 **Actions** 页面点开最新一次 `build` 运行，下载 `agent-office-binaries` 压缩包解压。

**方式二：下载源码自己编译（需要 Go 1.24+）**

```bash
git clone https://github.com/bug400400/agent-office.git
cd agent-office
go build -o agent-office .        # Linux
# Windows 上：go build -o agent-office.exe .
```

或者在 GitHub 页面点 **Code → Download ZIP** 下载源码压缩包，解压后同样编译。
内网无法访问 GitHub 时，先在能联网的机器上下载 exe 或 ZIP，再按公司规定带入内网。

单个可执行文件，无需安装任何环境（前端页面已打包进程序）：

- **Windows**：双击 `agent-office-windows-amd64.exe`
- **Linux**：`./agent-office-linux-amd64`

启动后会自动打开浏览器到 <http://127.0.0.1:8787>（只监听本机，不对外暴露）。

可选参数：

```text
-port 9000        换端口
-data /path/data.json   指定数据文件（默认 ~/.agent-office/data.json）
-no-open          启动后不自动打开浏览器
```

## 3D 办公室

默认打开就是 **3D 办公室**（低多边形 Q 版，Three.js 本地打包、离线可用，不联网加载）：
员工没活时在休息区沙发边喝咖啡，派活后自己走回工位敲键盘，卡住时头顶冒红色感叹号，
干完跳跃庆祝。鼠标拖拽可旋转视角、滚轮缩放、点击员工可选中。
场景右上角可切换回 **2D 扁平版**（老电脑/显卡弱时更流畅），选择会被记住；
WebGL 不可用时自动回退 2D。

## 怎么玩

1. 办公室里默认 4 名员工：阿架（架构师/opus）、小码（开发/sonnet）、小测（测试/sonnet）、小运（运维/haiku）。
   右侧「团队成员」里可以**改名、招聘新员工、删除员工**，也可以换谁当对接人。
2. **老板只对接一个人**：默认对接人是阿架。你在右侧把任务交给他，他先拆分工，
   把子任务派给合适的成员（按阶段执行：方案→开发→测试→运维，后一阶段能看到前一阶段结果），
   全部完成后由他汇总汇报，你只验收他的汇报。打回时他会按你的意见重新分工。
3. 员工干活时跑回工位敲键盘，头顶气泡显示正在干什么；没活时在休息区喝咖啡。
   右侧终端实时滚动选中员工的执行日志；底部看板能看到主任务和每个子任务的进度。
4. 也可以勾选「手动派活」，绕过对接人直接给指定员工派活。
5. 进行中的任务可以**取消**（主任务取消会连带子任务）。
6. 「设置」里配置 codeagent 命令、模型列表和演示模式。

## 对接 codeagent

派活时后端实际执行的命令（Claude Code 协议）：

```bash
codeagent -p "<任务内容>" \
  --output-format stream-json --verbose \
  --model <所选模型> \
  --permission-mode <plan|acceptEdits|bypassPermissions> \
  --append-system-prompt "<角色+人设>" \
  --resume <上次会话ID>   # 有历史会话时自动带上，员工记得上下文
```

程序逐行解析它输出的 stream-json 事件（init / thinking / tool_use / tool_result / result），
映射成员工状态与气泡；任务完成保存结果摘要、耗时和费用（`total_cost_usd`，有则记）。

员工权限与 `--permission-mode` 的对应：只读=`plan`、可改代码=`acceptEdits`、全自动=`bypassPermissions`。

在「设置」里可以改：

- **codeagent 命令/路径**：默认 `codeagent`，不在 PATH 里就填绝对路径
- **额外启动参数**：如 `--max-turns 50`（空格分隔）
- **可选模型列表**：一行一个，填公司内部的模型名
- **演示模式**：开启后不调用真实 codeagent，模拟执行全过程

> 没装 codeagent 也没关系：检测不到命令时自动进入演示模式（界面有标注），
> 可以先完整体验派活、看板、验收流程。本地联调还可以用 `scripts/mock-codeagent`
> （把设置里的命令改成它的绝对路径），它会输出仿真的 stream-json。

API Key 等敏感信息不经过本程序，沿用 codeagent 自己的配置。

## 数据

员工、任务、设置保存在 `~/.agent-office/data.json`（或 `-data` 指定路径），重启不丢。

## 开发构建

需要 Go 1.24+，只用标准库，无第三方依赖：

```bash
go run . -no-open          # 本地开发运行
go test ./...              # 单元测试（stream-json 事件解析等）
./build.sh                 # 交叉编译 Windows/Linux 到 dist/（Windows 用 build.bat）
```

## 目录结构

```text
agent-office/
├── main.go            # 入口：参数、启动、自动打开浏览器
├── store.go           # 数据模型与 JSON 持久化、种子员工
├── agent.go           # codeagent 子进程、stream-json 解析、演示模式
├── server.go          # REST API + SSE 实时推送、任务队列调度
├── agent_test.go      # 事件解析等单元测试
├── web/index.html     # 前端单页（embed 进二进制，纯 HTML/CSS/JS）
├── scripts/mock-codeagent  # 仿真 codeagent，本地联调
├── build.sh / build.bat    # 交叉编译脚本
└── dist/              # 构建产物（不进 git）
```

## API 一览

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/state` | 完整状态（设置/员工/任务/演示标记） |
| GET | `/api/events` | SSE 实时推送状态变更 |
| POST/PUT/DELETE | `/api/employees[/{id}]` | 员工增删改 |
| POST | `/api/tasks` | 派活 |
| POST | `/api/tasks/{id}/accept` | 验收通过 |
| POST | `/api/tasks/{id}/reject` | 打回重做（body: `{feedback}`） |
| POST | `/api/tasks/{id}/cancel` | 取消任务 |
| PUT | `/api/settings` | 更新设置 |
