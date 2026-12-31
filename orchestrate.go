package main

import (
	"encoding/json"
	"fmt"
	"strings"
)

// 对接人编排：老板只跟对接人派活。
// 主任务(lead) 阶段 plan：对接人拆分工 -> 生成子任务(sub) 按阶段执行
// -> 全部完成后主任务进入 summary 阶段：对接人汇总汇报 -> 老板验收。

type planSubtask struct {
	Employee string `json:"employee"` // 员工名字或角色
	Title    string `json:"title"`
	Content  string `json:"content"`
	Stage    int    `json:"stage"`
}

type leadPlan struct {
	Summary  string        `json:"summary"`
	Subtasks []planSubtask `json:"subtasks"`
}

func leadOf(d *Data) *Employee {
	if e := d.employee(d.Settings.LeadID); e != nil {
		return e
	}
	if len(d.Employees) > 0 {
		return &d.Employees[0]
	}
	return nil
}

func teamRoster(d *Data, leadID string) string {
	var b strings.Builder
	for _, e := range d.Employees {
		tag := ""
		if e.ID == leadID {
			tag = "（你自己，对接人）"
		}
		fmt.Fprintf(&b, "- %s（%s，模型 %s）%s\n", e.Name, e.Role, e.Model, tag)
	}
	return b.String()
}

func planPrompt(d *Data, lead Employee, content, feedback string) string {
	p := fmt.Sprintf(`老板给你派了一个任务，你是团队对接人，负责拆分工，不要自己动手做具体工作。

【老板的任务】
%s

【团队成员】
%s
请把任务拆成子任务分给合适的成员。规则：
- 只输出一个 JSON 对象，不要输出任何其他文字、不要用 markdown 代码块包裹。
- 格式：{"summary":"一句话说明你的分工思路","subtasks":[{"employee":"成员名字","title":"子任务标题","content":"给该成员的完整任务说明，写清目标、范围、交付标准","stage":1}]}
- stage 表示阶段：同阶段并行执行，阶段之间串行（后一阶段能看到前一阶段的结果）。典型顺序：方案/设计=1，开发实现=2，测试验证=3，部署运维=4。按任务实际需要取舍，不要硬凑。
- 不需要的角色不要硬派；任务很简单时可以只派 1 个子任务，甚至 subtasks 为空数组表示你直接在 summary 里给出答复。
- 子任务 content 要自包含，成员看不到老板原话之外的上下文。`, content, teamRoster(d, lead.ID))
	if feedback != "" {
		p += "\n\n【老板打回意见，请据此重新分工】\n" + feedback
	}
	return p
}

func parsePlan(result string) (leadPlan, bool) {
	start := strings.Index(result, "{")
	end := strings.LastIndex(result, "}")
	if start < 0 || end <= start {
		return leadPlan{}, false
	}
	var plan leadPlan
	if err := json.Unmarshal([]byte(result[start:end+1]), &plan); err != nil {
		return leadPlan{}, false
	}
	return plan, true
}

// fallbackPlan 计划解析失败时按角色模板兜底拆分，保证流程不断。
func fallbackPlan(d *Data, lead Employee, content string) leadPlan {
	plan := leadPlan{Summary: "按角色模板分工（对接人的计划未能解析，自动兜底）"}
	stageOf := func(role string) int {
		switch {
		case strings.Contains(role, "架构") || strings.Contains(role, "产品"):
			return 1
		case strings.Contains(role, "测试") || strings.Contains(role, "审查"):
			return 3
		case strings.Contains(role, "运维"):
			return 4
		default:
			return 2
		}
	}
	for _, e := range d.Employees {
		if e.ID == lead.ID {
			continue
		}
		plan.Subtasks = append(plan.Subtasks, planSubtask{
			Employee: e.Name,
			Title:    e.Role + "部分",
			Content:  fmt.Sprintf("老板的任务：%s\n\n请完成其中属于%s职责的部分，并汇报你的交付结果。", content, e.Role),
			Stage:    stageOf(e.Role),
		})
	}
	return plan
}

func matchEmployee(d *Data, lead Employee, nameOrRole string) *Employee {
	nameOrRole = strings.TrimSpace(nameOrRole)
	for i := range d.Employees {
		if d.Employees[i].Name == nameOrRole {
			return &d.Employees[i]
		}
	}
	for i := range d.Employees {
		if d.Employees[i].Role == nameOrRole || strings.Contains(nameOrRole, d.Employees[i].Role) {
			return &d.Employees[i]
		}
	}
	return &lead
}

// demoPlanJSON 演示模式下对接人给出的模拟分工计划。
func demoPlanJSON(a *App, lead Employee, task Task) string {
	a.store.mu.Lock()
	d := a.store.data
	a.store.mu.Unlock()
	plan := fallbackPlan(&d, lead, task.Content)
	plan.Summary = "演示分工：按角色拆给团队成员分阶段完成"
	raw, _ := json.Marshal(plan)
	return string(raw)
}

func isTerminal(status string) bool {
	switch status {
	case "done", "failed", "cancelled", "review":
		return true
	}
	return false
}

// runnable 判断子任务当前阶段是否可以开工（低阶段子任务都已结束）。
func runnable(d *Data, t *Task) bool {
	if t.Kind == "sub" {
		for i := range d.Tasks {
			sib := &d.Tasks[i]
			if sib.ParentID == t.ParentID && sib.Round == t.Round &&
				sib.Stage < t.Stage && !isTerminal(sib.Status) {
				return false
			}
		}
	}
	return true
}

// afterTaskFinished 任务收尾后的编排推进。
func (a *App) afterTaskFinished(taskID string) {
	var kick []string // 需要尝试启动的员工
	a.update(func(d *Data) {
		t := d.task(taskID)
		if t == nil {
			return
		}
		switch {
		case t.Kind == "lead" && t.Phase == "plan" && t.Status == "review":
			// 对接人拆完工：生成子任务，主任务转为等待子任务完成。
			lead := d.employee(t.EmployeeID)
			if lead == nil {
				return
			}
			plan, ok := parsePlan(t.Result)
			if !ok {
				plan = fallbackPlan(d, *lead, t.Content)
			}
			if len(plan.Subtasks) == 0 {
				// 简单任务，对接人直接答复，等老板验收。
				if plan.Summary != "" {
					t.Result = plan.Summary
				}
				return
			}
			t.Status = "running"
			t.Progress = 15
			t.Result = plan.Summary
			t.Logs = append(t.Logs, LogEntry{Time: nowStr(), Kind: "info",
				Text: fmt.Sprintf("[lead] %s 已分工：%s（共 %d 个子任务）", lead.Name, plan.Summary, len(plan.Subtasks))})
			lead.Status, lead.Bubble = "waiting", "已分工，盯进度中"
			for _, st := range plan.Subtasks {
				emp := matchEmployee(d, *lead, st.Employee)
				stage := st.Stage
				if stage < 1 {
					stage = 1
				}
				title := strings.TrimSpace(st.Title)
				if title == "" {
					title = truncate(st.Content, 30)
				}
				sub := Task{
					ID: newID("task"), EmployeeID: emp.ID, Kind: "sub",
					ParentID: t.ID, Stage: stage, Round: t.Round, Title: title,
					Content:  title,
					Prompt:   fmt.Sprintf("【老板的原始任务】\n%s\n\n【对接人 %s 分给你的子任务：%s】\n%s\n\n完成后请汇报你的交付结果（改了什么、验证情况）。", t.Content, lead.Name, title, st.Content),
					Model:    emp.Model,
					Workdir:  t.Workdir,
					Priority: t.Priority,
					Status:   "todo", Logs: []LogEntry{}, CreatedAt: nowStr(),
				}
				d.Tasks = append(d.Tasks, sub)
				t.Logs = append(t.Logs, LogEntry{Time: nowStr(), Kind: "info",
					Text: fmt.Sprintf("[lead] → %s（%s）：%s", emp.Name, emp.Role, title)})
				kick = append(kick, emp.ID)
			}

		case t.Kind == "sub" && isTerminal(t.Status):
			parent := d.task(t.ParentID)
			if parent == nil || parent.Kind != "lead" {
				return
			}
			// 子任务成功即自动交付（不单独等老板验收），失败保留状态供汇总说明。
			if t.Status == "review" {
				t.Status = "done"
				if e := d.employee(t.EmployeeID); e != nil && e.Status == "done" {
					e.Status, e.Bubble = "waiting", "交付了，喝咖啡"
				}
			}
			var subs []*Task
			allDone := true
			doneCount := 0
			for i := range d.Tasks {
				sib := &d.Tasks[i]
				if sib.ParentID == parent.ID && sib.Round == parent.Round {
					subs = append(subs, sib)
					if isTerminal(sib.Status) {
						doneCount++
					} else {
						allDone = false
					}
				}
			}
			if len(subs) > 0 {
				parent.Progress = 15 + doneCount*70/len(subs)
			}
			empName := ""
			if e := d.employee(t.EmployeeID); e != nil {
				empName = e.Name
			}
			parent.Logs = append(parent.Logs, LogEntry{Time: nowStr(), Kind: "info",
				Text: fmt.Sprintf("[lead] %s 的子任务「%s」%s（%d/%d）", empName, t.Title,
					map[bool]string{true: "已交付", false: "未成功"}[t.Status == "done"], doneCount, len(subs))})
			if !allDone {
				// 推进下一阶段：把已完成结果注入待开工子任务的提示词，并叫醒员工。
				for _, sib := range subs {
					if sib.Status == "todo" && runnable(d, sib) {
						if !strings.Contains(sib.Prompt, "【前置阶段交付结果】") {
							var b strings.Builder
							b.WriteString("\n\n【前置阶段交付结果】\n")
							for _, prev := range subs {
								if prev.Stage < sib.Stage && prev.Result != "" {
									name := ""
									if e := d.employee(prev.EmployeeID); e != nil {
										name = e.Name
									}
									fmt.Fprintf(&b, "— %s「%s」：%s\n", name, prev.Title, truncate(prev.Result, 1200))
								}
							}
							sib.Prompt += b.String()
						}
						kick = append(kick, sib.EmployeeID)
					}
				}
				return
			}
			// 全部子任务结束：对接人汇总汇报。
			var b strings.Builder
			fmt.Fprintf(&b, "老板的任务：%s\n\n团队成员已完成各自子任务，结果如下。请你作为对接人汇总成一份给老板的汇报：完成了什么、关键改动/结论、验证情况、遗留风险或需要老板决策的事项。不要重复粘贴原文，要提炼。\n", parent.Content)
			for _, sib := range subs {
				name := ""
				if e := d.employee(sib.EmployeeID); e != nil {
					name = e.Name
				}
				fmt.Fprintf(&b, "\n【%s · %s · %s】\n%s\n", name, sib.Title, sib.Status,
					firstNonEmpty(sib.Result, sib.Error, "（无输出）"))
			}
			parent.Phase = "summary"
			parent.Prompt = b.String()
			parent.Status = "todo"
			parent.Progress = 90
			parent.Logs = append(parent.Logs, LogEntry{Time: nowStr(), Kind: "info",
				Text: "[lead] 子任务全部结束，对接人开始汇总汇报"})
			kick = append(kick, parent.EmployeeID)
		}
	})
	seen := map[string]bool{}
	for _, id := range kick {
		if !seen[id] {
			seen[id] = true
			a.startNext(id)
		}
	}
}

func firstNonEmpty(vals ...string) string {
	for _, v := range vals {
		if strings.TrimSpace(v) != "" {
			return v
		}
	}
	return ""
}
