package main

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sync"
	"sync/atomic"
	"time"
)

// Settings 是全局设置，可在界面里修改并持久化。
type Settings struct {
	Command   string   `json:"command"`   // codeagent 可执行文件路径或命令名
	ExtraArgs string   `json:"extraArgs"` // 额外启动参数（空格分隔，不支持引号嵌套）
	Models    []string `json:"models"`    // 可选模型列表
	DemoMode  bool     `json:"demoMode"`  // 演示模式：不调用真实 codeagent，模拟执行
	LeadID    string   `json:"leadId"`    // 对接人（老板只跟他派活，他负责拆分工）
}

// Employee 是一名虚拟员工，对应一个 codeagent 会话。
type Employee struct {
	ID         string `json:"id"`
	Name       string `json:"name"`
	Role       string `json:"role"`
	Model      string `json:"model"`
	Color      string `json:"color"`     // 衣服颜色
	HairColor  string `json:"hairColor"` // 发型颜色
	Glasses    bool   `json:"glasses"`
	Persona    string `json:"persona"`    // 人设提示词（append-system-prompt）
	Permission string `json:"permission"` // readonly / edit / full
	SessionID  string `json:"sessionId"`  // codeagent 会话 ID，用于 --resume
	Status     string `json:"status"`     // waiting / working / blocked / done
	Bubble     string `json:"bubble"`     // 头顶气泡文案
	CreatedAt  string `json:"createdAt"`
}

// LogEntry 是任务执行日志的一行。
type LogEntry struct {
	Time string `json:"time"`
	Kind string `json:"kind"` // info/think/text/tool/result/error/demo
	Text string `json:"text"`
}

// Task 是老板派给员工的一件活。
type Task struct {
	ID         string     `json:"id"`
	EmployeeID string     `json:"employeeId"`
	Content    string     `json:"content"`
	Model      string     `json:"model"`
	Workdir    string     `json:"workdir"`
	Priority   int        `json:"priority"` // 1低 2中 3高
	Status     string     `json:"status"`   // todo/running/review/done/failed/cancelled
	Progress   int        `json:"progress"`
	Result     string     `json:"result"`
	Error      string     `json:"error"`
	Feedback   string     `json:"feedback"` // 老板打回意见
	CostUSD    float64    `json:"costUsd"`
	DurationMs int64      `json:"durationMs"`
	Logs       []LogEntry `json:"logs"`
	CreatedAt  string     `json:"createdAt"`
	StartedAt  string     `json:"startedAt"`
	FinishedAt string     `json:"finishedAt"`
	Kind       string     `json:"kind"`     // manual 手动派活 / lead 对接人主任务 / sub 子任务
	ParentID   string     `json:"parentId"` // 子任务所属主任务
	Phase      string     `json:"phase"`    // lead 任务阶段：plan 拆分工 / summary 汇总汇报
	Stage      int        `json:"stage"`    // 子任务阶段（同阶段并行，阶段间串行）
	Round      int        `json:"round"`    // 打回重做轮次
	Title      string     `json:"title"`    // 子任务标题
	Prompt     string     `json:"prompt"`   // 实际发给 codeagent 的提示词（为空用 Content）
}

// Data 是持久化到 JSON 文件的全部数据。
type Data struct {
	Settings  Settings   `json:"settings"`
	Employees []Employee `json:"employees"`
	Tasks     []Task     `json:"tasks"`
}

// Store 负责数据的内存持有与落盘。所有访问都要持有 mu。
type Store struct {
	mu   sync.Mutex
	path string
	data Data
}

var idCounter atomic.Int64

func newID(prefix string) string {
	return fmt.Sprintf("%s-%d-%d", prefix, time.Now().UnixMilli(), idCounter.Add(1))
}

func nowStr() string { return time.Now().Format("2006-01-02 15:04:05") }

// defaultData 返回首次启动时的种子数据：4 名预置员工。
func defaultData() Data {
	mk := func(name, role, model, color, hair string, glasses bool, persona, perm string) Employee {
		return Employee{
			ID: newID("emp"), Name: name, Role: role, Model: model,
			Color: color, HairColor: hair, Glasses: glasses,
			Persona: persona, Permission: perm,
			Status: "waiting", Bubble: "等老板派活", CreatedAt: nowStr(),
		}
	}
	emps := []Employee{
		mk("阿架", "架构师", "opus", "#2563eb", "#374151", true,
			"你是一名资深架构师。先分析需求与现有代码，给出清晰的模块划分、接口设计和风险点，再动手。输出要有条理。", "readonly"),
		mk("小码", "开发工程师", "sonnet", "#059669", "#111827", true,
			"你是一名开发工程师。写干净、可维护的代码，改完要自测，汇报改了哪些文件。", "edit"),
		mk("小测", "测试工程师", "sonnet", "#d97706", "#92400e", false,
			"你是一名测试工程师。设计覆盖正常与边界情况的测试用例，跑通后给出通过/失败清单。", "edit"),
		mk("小运", "运维工程师", "haiku", "#db2777", "#581c87", false,
			"你是一名运维工程师。操作谨慎，危险命令先说明影响，优先可回滚方案。", "edit"),
	}
	return Data{
		Settings: Settings{
			Command:  "codeagent",
			Models:   []string{"opus", "sonnet", "haiku"},
			DemoMode: false,
			LeadID:   emps[0].ID, // 默认对接人：阿架（架构师）
		},
		Employees: emps,
		Tasks:     []Task{},
	}
}

// loadStore 从 path 读取数据；文件不存在则用种子数据并落盘。
func loadStore(path string) (*Store, error) {
	s := &Store{path: path}
	raw, err := os.ReadFile(path)
	if err != nil {
		if os.IsNotExist(err) {
			s.data = defaultData()
			if err := s.saveLocked(); err != nil {
				return nil, err
			}
			return s, nil
		}
		return nil, err
	}
	if err := json.Unmarshal(raw, &s.data); err != nil {
		return nil, fmt.Errorf("数据文件损坏 %s: %w", path, err)
	}
	// 上次退出时正在跑的任务/员工状态重置，避免永远卡在“干活中”。
	for i := range s.data.Employees {
		if s.data.Employees[i].Status == "working" {
			s.data.Employees[i].Status = "waiting"
			s.data.Employees[i].Bubble = "等老板派活"
		}
	}
	for i := range s.data.Tasks {
		if s.data.Tasks[i].Status == "running" {
			s.data.Tasks[i].Status = "failed"
			s.data.Tasks[i].Error = "程序重启，任务中断"
		}
	}
	if len(s.data.Settings.Models) == 0 {
		s.data.Settings.Models = []string{"opus", "sonnet", "haiku"}
	}
	if s.data.Settings.Command == "" {
		s.data.Settings.Command = "codeagent"
	}
	if s.data.employee(s.data.Settings.LeadID) == nil && len(s.data.Employees) > 0 {
		s.data.Settings.LeadID = s.data.Employees[0].ID
	}
	return s, nil
}

// saveLocked 原子写盘：先写临时文件再 rename。调用方必须持有 mu。
func (s *Store) saveLocked() error {
	if err := os.MkdirAll(filepath.Dir(s.path), 0o755); err != nil {
		return err
	}
	raw, err := json.MarshalIndent(s.data, "", "  ")
	if err != nil {
		return err
	}
	tmp := s.path + ".tmp"
	if err := os.WriteFile(tmp, raw, 0o644); err != nil {
		return err
	}
	return os.Rename(tmp, s.path)
}

func (d *Data) employee(id string) *Employee {
	for i := range d.Employees {
		if d.Employees[i].ID == id {
			return &d.Employees[i]
		}
	}
	return nil
}

func (d *Data) task(id string) *Task {
	for i := range d.Tasks {
		if d.Tasks[i].ID == id {
			return &d.Tasks[i]
		}
	}
	return nil
}

// permissionMode 把界面权限映射为 Claude Code 协议的 --permission-mode。
func permissionMode(p string) string {
	switch p {
	case "readonly":
		return "plan"
	case "full":
		return "bypassPermissions"
	default: // edit
		return "acceptEdits"
	}
}
