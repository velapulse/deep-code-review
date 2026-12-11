// Package api 是分发服务的 HTTP 入口：把请求转成账本调用。
package api

import (
	"encoding/json"
	"errors"
	"net/http"

	"example.com/dispatch-ledger/internal/ledger"
)

// Server 把 HTTP 请求转给账本。
type Server struct {
	L *ledger.Ledger
}

// NewServer 构造一个 Server。
func NewServer(l *ledger.Ledger) *Server {
	return &Server{L: l}
}

// TaskView 是任务在接口上的表示。
type TaskView struct {
	ID     string `json:"id"`
	State  string `json:"state"`
	Worker string `json:"worker,omitempty"`
}

// ToView 把账本任务转成接口视图。
func ToView(t ledger.Task) TaskView {
	return TaskView{ID: t.ID, State: t.State, Worker: t.Worker}
}

// ParseView 从请求体解析出任务视图。
func ParseView(r *http.Request) (TaskView, error) {
	var v TaskView
	if err := json.NewDecoder(r.Body).Decode(&v); err != nil {
		return TaskView{}, err
	}
	return v, nil
}

// HandleBind 处理绑定请求：POST /bind。
func (s *Server) HandleBind(w http.ResponseWriter, r *http.Request) {
	v, err := ParseView(r)
	if err != nil {
		http.Error(w, "bad request", http.StatusBadRequest)
		return
	}
	if v.Worker == "" {
		http.Error(w, "worker required", http.StatusBadRequest)
		return
	}
	if err := s.L.Bind(v.ID, v.Worker, 1); err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	tasks, _ := s.L.Snapshot()
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(ToView(tasks[v.ID]))
}

// HandleFail 处理失败上报：POST /fail。
func (s *Server) HandleFail(w http.ResponseWriter, r *http.Request) {
	v, err := ParseView(r)
	if err != nil {
		http.Error(w, "bad request", http.StatusBadRequest)
		return
	}
	if err := s.L.Fail(v.ID); err != nil {
		if errors.Is(err, ledger.ErrUnknownTask) {
			http.Error(w, "not found", http.StatusNotFound)
			return
		}
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	tasks, _ := s.L.Snapshot()
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(ToView(tasks[v.ID]))
}

// ValidateTask 校验一个任务视图，非法时返回错误。
func ValidateTask(v TaskView) error {
	if v.ID == "" {
		return errors.New("id required")
	}
	if v.State == "" {
		return errors.New("state required")
	}
	if v.State == "Bound" && v.Worker == "" {
		return errors.New("bound task requires worker")
	}
	return nil
}
