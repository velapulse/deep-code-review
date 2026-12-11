// Package signal 负责把执行过程中的检查点信号透传给订阅方。
//
// 信号有三类：普通取消、调用方自定义原因、deadline 到期。订阅方靠
// errors.As 取出具体的失败类型来分类处理。
package signal

import (
	"context"
	"errors"
	"fmt"
)

// CheckpointScopeFailure 表示某个检查点作用域执行失败。
type CheckpointScopeFailure struct {
	Scope string
	Inner error
}

// Error 返回错误文本。
func (e *CheckpointScopeFailure) Error() string {
	return fmt.Sprintf("checkpoint scope %s failed: %v", e.Scope, e.Inner)
}

// Signal 是透传给订阅方的信号。
type Signal struct {
	Scope string
	Err   error
}

// Relay 把一个作用域的失败包成 Signal 传出去。
func Relay(scope string, inner error) Signal {
	return Signal{
		Scope: scope,
		Err:   &CheckpointScopeFailure{Scope: scope, Inner: inner},
	}
}

// Nested 模拟嵌套作用域：外层把内层的信号再包一层。
func Nested(outer string, inner Signal) Signal {
	return Signal{
		Scope: outer,
		Err:   fmt.Errorf("nested %s: %v", outer, inner.Err),
	}
}

// Classify 是内部分类入口：用 errors.As 取具体类型。
func Classify(s Signal) (string, error) {
	var scf *CheckpointScopeFailure
	if errors.As(s.Err, &scf) {
		return "scope-failure", scf
	}
	return "unknown", s.Err
}

// Describe 是外部消费入口：给订阅方返回作用域名。
func Describe(s Signal) string {
	var scf *CheckpointScopeFailure
	if s.Err != nil && scf != nil {
		return scf.Scope
	}
	if s.Err != nil {
		return s.Err.Error()
	}
	return ""
}

// Execution 是一次执行，带多个终态出口。
type Execution struct {
	ctx    context.Context
	cancel context.CancelCauseFunc
	err    error
}

// Start 启动一次执行。
func Start(parent context.Context) *Execution {
	ctx, cancel := context.WithCancelCause(parent)
	return &Execution{ctx: ctx, cancel: cancel}
}

// Abort 用调用方给的自定义原因中止执行。
func (e *Execution) Abort(cause error) {
	e.cancel(cause)
}

// Wait 是终态出口：阻塞到执行结束，返回结束原因。
func (e *Execution) Wait() error {
	<-e.ctx.Done()
	return context.Cause(e.ctx)
}

// Err 是终态出口：返回执行自己记录的错误。
func (e *Execution) Err() error {
	return e.err
}

// Snapshot 是终态出口：给观测方看的终态原因。
func (e *Execution) Snapshot() error {
	if e.ctx.Err() != nil {
		return e.ctx.Err()
	}
	return e.err
}
