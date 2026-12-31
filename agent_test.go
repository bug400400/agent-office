package main

import (
	"strings"
	"testing"
)

func TestParseInit(t *testing.T) {
	evs := parseStreamLine(`{"type":"system","subtype":"init","session_id":"sess-123"}`)
	if len(evs) != 1 || evs[0].Kind != "init" || evs[0].SessionID != "sess-123" {
		t.Fatalf("init 解析错误: %+v", evs)
	}
}

func TestParseToolUseEdit(t *testing.T) {
	line := `{"type":"assistant","message":{"content":[{"type":"tool_use","name":"Edit","input":{"file_path":"/proj/auth/login.ts"}}]}}`
	evs := parseStreamLine(line)
	if len(evs) != 1 || evs[0].Kind != "tool" {
		t.Fatalf("tool_use 解析错误: %+v", evs)
	}
	if evs[0].Bubble != "写代码：login.ts" {
		t.Fatalf("气泡文案错误: %q", evs[0].Bubble)
	}
}

func TestParseThinkingAndText(t *testing.T) {
	line := `{"type":"assistant","message":{"content":[{"type":"thinking","thinking":"..."},{"type":"text","text":"我先看一下目录结构"}]}}`
	evs := parseStreamLine(line)
	if len(evs) != 2 || evs[0].Kind != "think" || evs[1].Kind != "text" {
		t.Fatalf("thinking/text 解析错误: %+v", evs)
	}
}

func TestParseResult(t *testing.T) {
	line := `{"type":"result","subtype":"success","is_error":false,"result":"搞定了","total_cost_usd":0.0123,"session_id":"sess-9"}`
	evs := parseStreamLine(line)
	if len(evs) != 1 || !evs[0].HasResult || evs[0].Result != "搞定了" || evs[0].CostUSD != 0.0123 || evs[0].IsError {
		t.Fatalf("result 解析错误: %+v", evs)
	}
}

func TestParseResultError(t *testing.T) {
	line := `{"type":"result","is_error":true,"result":"模型不可用"}`
	evs := parseStreamLine(line)
	if len(evs) != 1 || !evs[0].IsError || evs[0].Kind != "error" {
		t.Fatalf("错误 result 解析错误: %+v", evs)
	}
}

func TestParseGarbageLine(t *testing.T) {
	evs := parseStreamLine("这不是 JSON")
	if len(evs) != 1 || evs[0].Kind != "raw" {
		t.Fatalf("非 JSON 行应降级为 raw: %+v", evs)
	}
	if evs := parseStreamLine("   "); evs != nil {
		t.Fatalf("空行应返回 nil: %+v", evs)
	}
}

func TestPermissionMode(t *testing.T) {
	cases := map[string]string{"readonly": "plan", "edit": "acceptEdits", "full": "bypassPermissions", "x": "acceptEdits"}
	for in, want := range cases {
		if got := permissionMode(in); got != want {
			t.Errorf("permissionMode(%q)=%q, want %q", in, got, want)
		}
	}
}

func TestBuildArgs(t *testing.T) {
	emp := Employee{Name: "小码", Role: "开发工程师", Persona: "写好代码", Permission: "edit", SessionID: "sess-1"}
	task := Task{Content: "修 bug", Model: "sonnet", Feedback: "注意边界"}
	args := buildArgs(emp, task, Settings{ExtraArgs: "--max-turns 50"})
	joined := strings.Join(args, " ")
	for _, want := range []string{"-p", "--output-format stream-json", "--model sonnet",
		"--permission-mode acceptEdits", "--append-system-prompt", "--resume sess-1", "--max-turns 50", "注意边界"} {
		if !strings.Contains(joined, want) {
			t.Errorf("参数缺少 %q，实际: %s", want, joined)
		}
	}
}
