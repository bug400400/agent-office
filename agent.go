package main

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

// ParsedEvent 是把一行 stream-json 解析后得到的一条可展示事件。
type ParsedEvent struct {
	Kind      string // init/think/text/tool/result/error/raw
	Bubble    string // 员工头顶气泡（空表示不更新）
	Log       string
	SessionID string
	Result    string
	CostUSD   float64
	IsError   bool
	HasResult bool
}

// streamLine 对应 Claude Code stream-json 每行的结构（只取需要的字段）。
type streamLine struct {
	Type      string  `json:"type"`
	Subtype   string  `json:"subtype"`
	SessionID string  `json:"session_id"`
	Result    string  `json:"result"`
	IsError   bool    `json:"is_error"`
	TotalCost float64 `json:"total_cost_usd"`
	Message   *struct {
		Content []struct {
			Type  string          `json:"type"`
			Text  string          `json:"text"`
			Name  string          `json:"name"`
			Input json.RawMessage `json:"input"`
		} `json:"content"`
	} `json:"message"`
}

func truncate(s string, n int) string {
	s = strings.TrimSpace(strings.ReplaceAll(s, "\n", " "))
	r := []rune(s)
	if len(r) > n {
		return string(r[:n]) + "…"
	}
	return s
}

// toolBubble 把工具调用映射成气泡文案，如“写代码：login.ts”。
func toolBubble(name string, input json.RawMessage) (bubble, log string) {
	var in map[string]any
	_ = json.Unmarshal(input, &in)
	get := func(k string) string {
		if v, ok := in[k].(string); ok {
			return v
		}
		return ""
	}
	switch name {
	case "Read":
		f := filepath.Base(get("file_path"))
		return "读文件：" + f, "[tool] Read " + get("file_path")
	case "Edit", "Write", "MultiEdit", "NotebookEdit":
		f := filepath.Base(get("file_path"))
		return "写代码：" + f, "[tool] " + name + " " + get("file_path")
	case "Bash":
		return "跑命令中…", "[tool] Bash " + truncate(get("command"), 120)
	case "Grep", "Glob":
		return "搜索代码…", "[tool] " + name + " " + truncate(get("pattern"), 80)
	case "Task", "Agent":
		return "派子任务中…", "[tool] " + name + " " + truncate(get("description"), 80)
	case "WebSearch", "WebFetch":
		return "查资料…", "[tool] " + name
	case "TodoWrite":
		return "列计划中…", "[tool] TodoWrite"
	default:
		return "使用 " + name + "…", "[tool] " + name
	}
}

// parseStreamLine 解析一行 stream-json，返回 0~n 条事件。解析失败不报错，降级为 raw 日志。
func parseStreamLine(line string) []ParsedEvent {
	line = strings.TrimSpace(line)
	if line == "" {
		return nil
	}
	var sl streamLine
	if err := json.Unmarshal([]byte(line), &sl); err != nil {
		return []ParsedEvent{{Kind: "raw", Log: line}}
	}
	switch sl.Type {
	case "system":
		if sl.Subtype == "init" {
			return []ParsedEvent{{Kind: "init", Bubble: "开工了！", Log: "[init] 会话开始 " + sl.SessionID, SessionID: sl.SessionID}}
		}
		return nil
	case "assistant":
		if sl.Message == nil {
			return nil
		}
		var out []ParsedEvent
		for _, b := range sl.Message.Content {
			switch b.Type {
			case "thinking":
				out = append(out, ParsedEvent{Kind: "think", Bubble: "思考中…", Log: "[think] 思考中…"})
			case "text":
				if strings.TrimSpace(b.Text) != "" {
					out = append(out, ParsedEvent{Kind: "text", Bubble: truncate(b.Text, 24), Log: b.Text})
				}
			case "tool_use":
				bubble, log := toolBubble(b.Name, b.Input)
				out = append(out, ParsedEvent{Kind: "tool", Bubble: bubble, Log: log})
			}
		}
		return out
	case "user":
		// tool_result 回传：只记一条日志，不打扰气泡。
		if sl.Message != nil {
			for _, b := range sl.Message.Content {
				if b.Type == "tool_result" {
					return []ParsedEvent{{Kind: "tool", Bubble: "处理结果中…", Log: "[tool] 工具结果已返回"}}
				}
			}
		}
		return nil
	case "result":
		kind, bubble := "result", "干完啦，待验收"
		if sl.IsError {
			kind, bubble = "error", "出错了，老板看下"
		}
		return []ParsedEvent{{
			Kind: kind, Bubble: bubble, Log: "[result] " + truncate(sl.Result, 200),
			SessionID: sl.SessionID, Result: sl.Result, CostUSD: sl.TotalCost,
			IsError: sl.IsError, HasResult: true,
		}}
	default:
		// stream_event 等增量事件忽略，避免刷屏。
		return nil
	}
}

// commandFound 判断 codeagent 命令是否存在（支持路径或 PATH 查找）。
func commandFound(cmd string) bool {
	if cmd == "" {
		return false
	}
	if strings.ContainsRune(cmd, os.PathSeparator) {
		info, err := os.Stat(cmd)
		return err == nil && !info.IsDir()
	}
	_, err := exec.LookPath(cmd)
	return err == nil
}

// buildArgs 组装 codeagent 启动参数（Claude Code 协议）。
func buildArgs(emp Employee, task Task, settings Settings) []string {
	prompt := task.Content
	if task.Prompt != "" {
		prompt = task.Prompt
	}
	if task.Feedback != "" && task.Kind != "lead" {
		prompt += "\n\n【老板打回意见，请按此修改后重新交付】\n" + task.Feedback
	}
	args := []string{
		"-p", prompt,
		"--output-format", "stream-json",
		"--verbose",
		"--model", task.Model,
		"--permission-mode", permissionMode(emp.Permission),
	}
	if emp.Persona != "" {
		args = append(args, "--append-system-prompt",
			fmt.Sprintf("你是%s，名字叫%s。%s", emp.Role, emp.Name, emp.Persona))
	}
	if emp.SessionID != "" {
		args = append(args, "--resume", emp.SessionID)
	}
	if strings.TrimSpace(settings.ExtraArgs) != "" {
		args = append(args, strings.Fields(settings.ExtraArgs)...)
	}
	return args
}

// ---- 任务执行 ----

// appendLog 给任务追加日志（上限 500 行）并更新员工气泡/进度。调用方不持有锁。
func (a *App) applyEvent(taskID, empID string, ev ParsedEvent) {
	a.update(func(d *Data) {
		t := d.task(taskID)
		if t == nil {
			return
		}
		if ev.Log != "" {
			t.Logs = append(t.Logs, LogEntry{Time: nowStr(), Kind: ev.Kind, Text: ev.Log})
			if len(t.Logs) > 500 {
				t.Logs = t.Logs[len(t.Logs)-500:]
			}
		}
		if t.Progress < 95 {
			t.Progress += 7
			if t.Progress > 95 {
				t.Progress = 95
			}
		}
		if ev.SessionID != "" {
			if e := d.employee(empID); e != nil {
				e.SessionID = ev.SessionID
			}
		}
		if ev.Bubble != "" {
			if e := d.employee(empID); e != nil && e.Status == "working" {
				e.Bubble = ev.Bubble
			}
		}
	})
}

// executeTask 真正执行一个任务：真实子进程或演示模拟。
func (a *App) executeTask(ctx context.Context, emp Employee, task Task, settings Settings) {
	start := time.Now()
	demo := settings.DemoMode || !commandFound(settings.Command)

	var result string
	var cost float64
	var runErr error
	sawErrorResult := false

	if demo {
		reason := "演示模式"
		if !settings.DemoMode {
			reason = fmt.Sprintf("未检测到命令 %q，自动进入演示模式", settings.Command)
		}
		a.applyEvent(task.ID, emp.ID, ParsedEvent{Kind: "demo", Bubble: "开工了！（演示）", Log: "[demo] " + reason})
		result, runErr = a.runDemo(ctx, emp, task)
	} else {
		if task.Workdir != "" {
			if info, err := os.Stat(task.Workdir); err != nil || !info.IsDir() {
				runErr = fmt.Errorf("工作目录不存在：%s", task.Workdir)
			}
		}
		if runErr == nil {
			result, cost, sawErrorResult, runErr = a.runCodeagent(ctx, emp, task, settings)
		}
	}

	cancelled := ctx.Err() != nil
	a.finishTask(emp.ID, task.ID, result, cost, time.Since(start), cancelled, sawErrorResult, runErr)
	// 释放员工，接着干队列里的下一件。
	a.mu.Lock()
	delete(a.running, emp.ID)
	a.mu.Unlock()
	// 对接人编排：拆分工完成→派子任务；子任务完成→推进阶段/汇总汇报。
	a.afterTaskFinished(task.ID)
	a.startNext(emp.ID)
}

func (a *App) finishTask(empID, taskID, result string, cost float64, dur time.Duration, cancelled, sawErrorResult bool, runErr error) {
	a.update(func(d *Data) {
		t := d.task(taskID)
		e := d.employee(empID)
		if t == nil {
			return
		}
		t.FinishedAt = nowStr()
		t.DurationMs = dur.Milliseconds()
		t.CostUSD = cost
		if len([]rune(result)) > 8000 {
			result = string([]rune(result)[:8000]) + "\n…（已截断）"
		}
		t.Result = result
		switch {
		case cancelled:
			t.Status = "cancelled"
			t.Error = "老板取消了任务"
			if e != nil {
				e.Status, e.Bubble = "waiting", "被叫停了，等派活"
			}
		case runErr != nil || sawErrorResult:
			t.Status = "failed"
			if runErr != nil {
				t.Error = runErr.Error()
			} else {
				t.Error = "codeagent 返回错误"
			}
			t.Logs = append(t.Logs, LogEntry{Time: nowStr(), Kind: "error", Text: "[error] " + t.Error})
			if e != nil {
				e.Status, e.Bubble = "blocked", "卡住了，老板看下"
			}
		default:
			t.Status = "review"
			t.Progress = 100
			if e != nil {
				e.Status, e.Bubble = "done", "干完啦，待验收"
			}
		}
	})
}

// runCodeagent 启动子进程并逐行解析 stream-json。
func (a *App) runCodeagent(ctx context.Context, emp Employee, task Task, settings Settings) (string, float64, bool, error) {
	cmd := exec.CommandContext(ctx, settings.Command, buildArgs(emp, task, settings)...)
	if task.Workdir != "" {
		cmd.Dir = task.Workdir
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return "", 0, false, err
	}
	stderr, err := cmd.StderrPipe()
	if err != nil {
		return "", 0, false, err
	}
	if err := cmd.Start(); err != nil {
		return "", 0, false, fmt.Errorf("启动 %s 失败：%w", settings.Command, err)
	}
	go func() {
		sc := bufio.NewScanner(stderr)
		sc.Buffer(make([]byte, 64*1024), 1024*1024)
		for sc.Scan() {
			if s := strings.TrimSpace(sc.Text()); s != "" {
				a.applyEvent(task.ID, emp.ID, ParsedEvent{Kind: "error", Log: "[stderr] " + truncate(s, 300)})
			}
		}
	}()

	var result string
	var cost float64
	sawError := false
	sc := bufio.NewScanner(stdout)
	sc.Buffer(make([]byte, 64*1024), 10*1024*1024)
	for sc.Scan() {
		for _, ev := range parseStreamLine(sc.Text()) {
			if ev.HasResult {
				result, cost, sawError = ev.Result, ev.CostUSD, ev.IsError
			}
			a.applyEvent(task.ID, emp.ID, ev)
		}
	}
	waitErr := cmd.Wait()
	if ctx.Err() != nil {
		return result, cost, sawError, ctx.Err()
	}
	if waitErr != nil && result == "" {
		return result, cost, sawError, fmt.Errorf("codeagent 退出异常：%w", waitErr)
	}
	return result, cost, sawError, nil
}

// runDemo 模拟一串执行事件，让没装 codeagent 的人也能看到完整效果。
func (a *App) runDemo(ctx context.Context, emp Employee, task Task) (string, error) {
	steps := []ParsedEvent{
		{Kind: "think", Bubble: "思考中…", Log: "[think] 理解任务：" + truncate(task.Content, 60)},
		{Kind: "tool", Bubble: "读文件：main.go", Log: "[tool] Read main.go"},
		{Kind: "tool", Bubble: "搜索代码…", Log: "[tool] Grep 相关模块"},
		{Kind: "tool", Bubble: "写代码：feature.go", Log: "[tool] Edit feature.go (+42 -3)"},
		{Kind: "tool", Bubble: "跑命令中…", Log: "[tool] Bash 运行测试"},
		{Kind: "text", Bubble: "测试全绿，整理汇报", Log: "测试全部通过，正在整理交付说明。"},
	}
	delay := 900 * time.Millisecond
	if task.Kind == "sub" || task.Kind == "lead" {
		delay = 420 * time.Millisecond
	}
	for _, ev := range steps {
		select {
		case <-ctx.Done():
			return "", ctx.Err()
		case <-time.After(delay):
		}
		a.applyEvent(task.ID, emp.ID, ev)
	}
	var result string
	switch {
	case task.Kind == "lead" && task.Phase == "plan":
		result = demoPlanJSON(a, emp, task)
	case task.Kind == "lead" && task.Phase == "summary":
		result = fmt.Sprintf("【演示汇报】老板，任务「%s」已完成。团队各成员的子任务都已交付并通过我汇总检查（演示模式模拟）。真实模式下这里是对接人结合各成员结果写的完整汇报。",
			truncate(task.Content, 80))
	default:
		result = fmt.Sprintf("【演示结果】%s（%s）已完成任务：%s\n\n这是演示模式的模拟输出。装好 codeagent 并在设置里关掉演示模式后，这里会是真实执行结果。",
			emp.Name, emp.Role, truncate(task.Content, 100))
	}
	a.applyEvent(task.ID, emp.ID, ParsedEvent{Kind: "result", Bubble: "干完啦，待验收", Log: "[result] 演示任务完成"})
	return result, nil
}
