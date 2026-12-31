package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"sort"
	"strings"
	"sync"
	"time"
)

// App 汇集存储、SSE 订阅者和正在运行的任务。
type App struct {
	store   *Store
	mu      sync.Mutex                    // 保护 running / subs
	running map[string]context.CancelFunc // employeeID -> 取消函数
	subs    map[chan []byte]bool
}

// Snapshot 是推给前端的完整状态。
type Snapshot struct {
	Settings      Settings   `json:"settings"`
	Employees     []Employee `json:"employees"`
	Tasks         []Task     `json:"tasks"`
	CommandFound  bool       `json:"commandFound"`
	DemoEffective bool       `json:"demoEffective"` // 实际是否在演示模式
}

func newApp(store *Store) *App {
	return &App{store: store, running: map[string]context.CancelFunc{}, subs: map[chan []byte]bool{}}
}

func (a *App) snapshotLocked() Snapshot {
	d := a.store.data
	found := commandFound(d.Settings.Command)
	// 深拷贝切片，避免广播时与后续修改竞态（元素为值类型，拷贝切片即可）。
	emps := append([]Employee{}, d.Employees...)
	tasks := append([]Task{}, d.Tasks...)
	return Snapshot{
		Settings: d.Settings, Employees: emps, Tasks: tasks,
		CommandFound: found, DemoEffective: d.Settings.DemoMode || !found,
	}
}

func (a *App) snapshot() Snapshot {
	a.store.mu.Lock()
	defer a.store.mu.Unlock()
	return a.snapshotLocked()
}

// update 在锁内修改数据、落盘并广播新状态。
func (a *App) update(fn func(*Data)) {
	a.store.mu.Lock()
	fn(&a.store.data)
	_ = a.store.saveLocked()
	snap := a.snapshotLocked()
	a.store.mu.Unlock()
	a.broadcast(snap)
}

func (a *App) broadcast(snap Snapshot) {
	raw, err := json.Marshal(snap)
	if err != nil {
		return
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	for ch := range a.subs {
		select {
		case ch <- raw:
		default: // 慢消费者直接丢弃，下一帧会补上
		}
	}
}

// startNext 若员工空闲，从队列里挑一件待办（优先级高、创建早的先干）开始执行。
func (a *App) startNext(empID string) {
	a.mu.Lock()
	if _, busy := a.running[empID]; busy {
		a.mu.Unlock()
		return
	}
	ctx, cancel := context.WithCancel(context.Background())
	a.running[empID] = cancel // 先占位，防止并发重复启动
	a.mu.Unlock()

	var emp Employee
	var task Task
	var settings Settings
	claimed := false
	a.update(func(d *Data) {
		e := d.employee(empID)
		if e == nil {
			return
		}
		var candidates []*Task
		for i := range d.Tasks {
			if d.Tasks[i].EmployeeID == empID && d.Tasks[i].Status == "todo" && runnable(d, &d.Tasks[i]) {
				candidates = append(candidates, &d.Tasks[i])
			}
		}
		if len(candidates) == 0 {
			return
		}
		sort.Slice(candidates, func(i, j int) bool {
			if candidates[i].Priority != candidates[j].Priority {
				return candidates[i].Priority > candidates[j].Priority
			}
			return candidates[i].CreatedAt < candidates[j].CreatedAt
		})
		t := candidates[0]
		t.Status = "running"
		if t.Kind != "lead" || t.Phase == "plan" {
			t.Progress = 5
		}
		t.StartedAt = nowStr()
		t.Error = ""
		t.Logs = append(t.Logs, LogEntry{Time: nowStr(), Kind: "info",
			Text: fmt.Sprintf("[start] %s 开始干活（模型 %s）", e.Name, t.Model)})
		e.Status = "working"
		switch {
		case t.Kind == "lead" && t.Phase == "plan":
			e.Bubble = "收到，我来分工"
		case t.Kind == "lead" && t.Phase == "summary":
			e.Bubble = "汇总汇报中…"
		case t.Kind == "sub":
			e.Bubble = "收到，干活！"
		default:
			e.Bubble = "收到，老板！"
		}
		emp, task, settings = *e, *t, d.Settings
		claimed = true
	})
	if !claimed {
		a.mu.Lock()
		delete(a.running, empID)
		a.mu.Unlock()
		cancel()
		return
	}
	go a.executeTask(ctx, emp, task, settings)
}

// ---- HTTP ----

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}

func writeErr(w http.ResponseWriter, code int, msg string) {
	writeJSON(w, code, map[string]string{"error": msg})
}

func decodeBody(r *http.Request, v any) error {
	defer r.Body.Close()
	return json.NewDecoder(r.Body).Decode(v)
}

func (a *App) routes() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/state", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, 200, a.snapshot())
	})
	mux.HandleFunc("GET /api/events", a.handleSSE)
	mux.HandleFunc("POST /api/employees", a.createEmployee)
	mux.HandleFunc("PUT /api/employees/{id}", a.updateEmployee)
	mux.HandleFunc("DELETE /api/employees/{id}", a.deleteEmployee)
	mux.HandleFunc("POST /api/tasks", a.createTask)
	mux.HandleFunc("POST /api/tasks/{id}/accept", a.acceptTask)
	mux.HandleFunc("POST /api/tasks/{id}/reject", a.rejectTask)
	mux.HandleFunc("POST /api/tasks/{id}/cancel", a.cancelTask)
	mux.HandleFunc("PUT /api/settings", a.updateSettings)
	mux.Handle("/", http.FileServerFS(webFS))
	return mux
}

func (a *App) handleSSE(w http.ResponseWriter, r *http.Request) {
	flusher, ok := w.(http.Flusher)
	if !ok {
		writeErr(w, 500, "不支持流式推送")
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	ch := make(chan []byte, 16)
	a.mu.Lock()
	a.subs[ch] = true
	a.mu.Unlock()
	defer func() {
		a.mu.Lock()
		delete(a.subs, ch)
		a.mu.Unlock()
	}()
	if raw, err := json.Marshal(a.snapshot()); err == nil {
		fmt.Fprintf(w, "data: %s\n\n", raw)
		flusher.Flush()
	}
	ping := time.NewTicker(25 * time.Second)
	defer ping.Stop()
	for {
		select {
		case <-r.Context().Done():
			return
		case raw := <-ch:
			fmt.Fprintf(w, "data: %s\n\n", raw)
			flusher.Flush()
		case <-ping.C:
			fmt.Fprint(w, ": ping\n\n")
			flusher.Flush()
		}
	}
}

func validateEmployee(e *Employee) string {
	if strings.TrimSpace(e.Name) == "" {
		return "员工名字不能为空"
	}
	if strings.TrimSpace(e.Role) == "" {
		e.Role = "开发工程师"
	}
	if e.Model == "" {
		e.Model = "sonnet"
	}
	if e.Color == "" {
		e.Color = "#2563eb"
	}
	if e.HairColor == "" {
		e.HairColor = "#374151"
	}
	switch e.Permission {
	case "readonly", "edit", "full":
	default:
		e.Permission = "edit"
	}
	return ""
}

func (a *App) createEmployee(w http.ResponseWriter, r *http.Request) {
	var e Employee
	if err := decodeBody(r, &e); err != nil {
		writeErr(w, 400, "请求格式错误")
		return
	}
	if msg := validateEmployee(&e); msg != "" {
		writeErr(w, 400, msg)
		return
	}
	e.ID = newID("emp")
	e.Status, e.Bubble, e.CreatedAt = "waiting", "新来的，等派活", nowStr()
	e.SessionID = ""
	a.update(func(d *Data) { d.Employees = append(d.Employees, e) })
	writeJSON(w, 201, e)
}

func (a *App) updateEmployee(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var in Employee
	if err := decodeBody(r, &in); err != nil {
		writeErr(w, 400, "请求格式错误")
		return
	}
	if msg := validateEmployee(&in); msg != "" {
		writeErr(w, 400, msg)
		return
	}
	found := false
	a.update(func(d *Data) {
		e := d.employee(id)
		if e == nil {
			return
		}
		found = true
		// 保留运行时字段，只更新可编辑字段。
		e.Name, e.Role, e.Model = in.Name, in.Role, in.Model
		e.Color, e.HairColor, e.Glasses = in.Color, in.HairColor, in.Glasses
		e.Persona, e.Permission = in.Persona, in.Permission
	})
	if !found {
		writeErr(w, 404, "员工不存在")
		return
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) deleteEmployee(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	a.mu.Lock()
	_, busy := a.running[id]
	a.mu.Unlock()
	if busy {
		writeErr(w, 409, "该员工正在干活，先取消任务再删除")
		return
	}
	found := false
	a.update(func(d *Data) {
		for i := range d.Employees {
			if d.Employees[i].ID == id {
				d.Employees = append(d.Employees[:i], d.Employees[i+1:]...)
				found = true
				break
			}
		}
		if d.Settings.LeadID == id {
			d.Settings.LeadID = ""
			if len(d.Employees) > 0 {
				d.Settings.LeadID = d.Employees[0].ID
			}
		}
		// 其未完成任务一并取消，历史任务保留。
		for i := range d.Tasks {
			if d.Tasks[i].EmployeeID == id && d.Tasks[i].Status == "todo" {
				d.Tasks[i].Status = "cancelled"
			}
		}
	})
	if !found {
		writeErr(w, 404, "员工不存在")
		return
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}

type createTaskReq struct {
	Mode       string `json:"mode"` // lead 交给对接人分工（默认）/ manual 手动派给指定员工
	EmployeeID string `json:"employeeId"`
	Content    string `json:"content"`
	Model      string `json:"model"`
	Workdir    string `json:"workdir"`
	Priority   int    `json:"priority"`
}

func (a *App) createTask(w http.ResponseWriter, r *http.Request) {
	var req createTaskReq
	if err := decodeBody(r, &req); err != nil {
		writeErr(w, 400, "请求格式错误")
		return
	}
	if strings.TrimSpace(req.Content) == "" {
		writeErr(w, 400, "任务内容不能为空")
		return
	}
	if req.Priority < 1 || req.Priority > 3 {
		req.Priority = 2
	}
	var task Task
	empOK := false
	a.update(func(d *Data) {
		var e *Employee
		if req.Mode == "manual" {
			e = d.employee(req.EmployeeID)
		} else {
			e = leadOf(d) // 默认只对接一个人：对接人拆分工
			if e != nil {
				d.Settings.LeadID = e.ID
			}
		}
		if e == nil {
			return
		}
		empOK = true
		model := req.Model
		if model == "" {
			model = e.Model
		}
		task = Task{
			ID: newID("task"), EmployeeID: e.ID,
			Content: strings.TrimSpace(req.Content), Model: model,
			Workdir: strings.TrimSpace(req.Workdir), Priority: req.Priority,
			Status: "todo", Logs: []LogEntry{}, CreatedAt: nowStr(),
		}
		if req.Mode != "manual" {
			task.Kind = "lead"
			task.Phase = "plan"
			task.Prompt = planPrompt(d, *e, task.Content, "")
			task.Logs = append(task.Logs, LogEntry{Time: nowStr(), Kind: "info",
				Text: fmt.Sprintf("[lead] 老板把任务交给了对接人 %s，由他拆分工", e.Name)})
		} else {
			task.Kind = "manual"
		}
		d.Tasks = append(d.Tasks, task)
	})
	if !empOK {
		writeErr(w, 404, "员工不存在，先招聘一名员工")
		return
	}
	a.startNext(task.EmployeeID)
	writeJSON(w, 201, task)
}

func (a *App) acceptTask(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	ok := false
	a.update(func(d *Data) {
		t := d.task(id)
		if t == nil || t.Status != "review" {
			return
		}
		ok = true
		t.Status = "done"
		if e := d.employee(t.EmployeeID); e != nil && e.Status == "done" {
			e.Status, e.Bubble = "waiting", "验收通过，喝咖啡去"
		}
	})
	if !ok {
		writeErr(w, 409, "只有待验收的任务可以验收通过")
		return
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) rejectTask(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var req struct {
		Feedback string `json:"feedback"`
	}
	_ = decodeBody(r, &req)
	var empID string
	ok := false
	a.update(func(d *Data) {
		t := d.task(id)
		if t == nil || (t.Status != "review" && t.Status != "failed") {
			return
		}
		ok = true
		empID = t.EmployeeID
		t.Status = "todo"
		t.Progress = 0
		t.Feedback = strings.TrimSpace(req.Feedback)
		t.Result, t.Error = "", ""
		if t.Kind == "lead" {
			t.Round++
			t.Phase = "plan"
			if lead := d.employee(t.EmployeeID); lead != nil {
				t.Prompt = planPrompt(d, *lead, t.Content, t.Feedback)
			}
		}
		t.Logs = append(t.Logs, LogEntry{Time: nowStr(), Kind: "info",
			Text: "[reject] 老板打回重做：" + t.Feedback})
		if e := d.employee(t.EmployeeID); e != nil {
			e.Status, e.Bubble = "waiting", "被打回了，马上改"
		}
	})
	if !ok {
		writeErr(w, 409, "只有待验收/失败的任务可以打回")
		return
	}
	a.startNext(empID)
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) cancelTask(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var cancelEmps []string
	ok := false
	a.update(func(d *Data) {
		t := d.task(id)
		if t == nil {
			return
		}
		switch t.Status {
		case "todo":
			t.Status = "cancelled"
			t.FinishedAt = nowStr()
			ok = true
		case "running":
			cancelEmps = append(cancelEmps, t.EmployeeID) // 由执行协程在 ctx 取消后收尾
			ok = true
			if t.Kind == "lead" && t.Phase != "summary" {
				// 主任务在等子任务时没有自己的子进程，直接取消并连带子任务。
				t.Status = "cancelled"
				t.FinishedAt = nowStr()
			}
		}
		if ok && t.Kind == "lead" {
			for i := range d.Tasks {
				sub := &d.Tasks[i]
				if sub.ParentID == t.ID && sub.Round == t.Round {
					if sub.Status == "todo" {
						sub.Status = "cancelled"
						sub.FinishedAt = nowStr()
					} else if sub.Status == "running" {
						cancelEmps = append(cancelEmps, sub.EmployeeID)
					}
				}
			}
		}
	})
	if !ok {
		writeErr(w, 409, "该任务当前不能取消")
		return
	}
	a.mu.Lock()
	var cancels []context.CancelFunc
	for _, empID := range cancelEmps {
		if c := a.running[empID]; c != nil {
			cancels = append(cancels, c)
		}
	}
	a.mu.Unlock()
	for _, c := range cancels {
		c() // 杀子进程 / 中止演示
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (a *App) updateSettings(w http.ResponseWriter, r *http.Request) {
	var s Settings
	if err := decodeBody(r, &s); err != nil {
		writeErr(w, 400, "请求格式错误")
		return
	}
	if strings.TrimSpace(s.Command) == "" {
		s.Command = "codeagent"
	}
	models := []string{}
	for _, m := range s.Models {
		if m = strings.TrimSpace(m); m != "" {
			models = append(models, m)
		}
	}
	if len(models) == 0 {
		models = []string{"opus", "sonnet", "haiku"}
	}
	s.Models = models
	a.update(func(d *Data) {
		if d.employee(s.LeadID) == nil {
			s.LeadID = d.Settings.LeadID
		}
		d.Settings = s
		if lead := leadOf(d); lead != nil {
			d.Settings.LeadID = lead.ID
		}
	})
	writeJSON(w, 200, a.snapshot())
}
