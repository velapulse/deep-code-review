// Package ledger 维护任务分发账本：任务绑定到 worker、占用额度、结束后释放。
//
// 状态机：Pending → Bound → Done / Failed。Failed 与 Done 都会释放额度并回到
// 可重新绑定的状态，等待下一轮周期扫描。
//
// 账本不变量：**每个 worker 的剩余额度 + 它名下所有任务的 Claimed == 初始总额度**。
//
// 账本只在内存里，不做持久化。
package ledger

import (
	"errors"
	"fmt"
	"sync"
)

// ErrUnknownTask 表示任务从未被登记过。
var ErrUnknownTask = errors.New("ledger: unknown task")

// ErrNoCapacity 表示当前 worker 没有可用额度。
var ErrNoCapacity = errors.New("ledger: worker has no capacity")

// Task 是一个待分发的任务。
type Task struct {
	ID    string
	State string // Pending / Bound / Done / Failed
	// Worker 是当前绑定它的 worker；解绑后应置空。
	Worker string
	// Claimed 是它占用的额度；解绑后应归零。
	Claimed int
	// Generation 每次状态变更自增，用来让迟到的事件失效。
	Generation int
}

// Ledger 是分发账本。必须用 NewLedger 构造。
type Ledger struct {
	mu       sync.Mutex
	tasks    map[string]*Task
	capacity map[string]int
}

// NewLedger 构造一个账本。
func NewLedger() *Ledger {
	return &Ledger{
		tasks:    make(map[string]*Task),
		capacity: make(map[string]int),
	}
}

// Register 登记一个新任务，初始状态为 Pending。
func (l *Ledger) Register(id string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.tasks[id] = &Task{ID: id, State: "Pending"}
}

// SetCapacity 设置某个 worker 的总额度。
func (l *Ledger) SetCapacity(worker string, n int) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.capacity[worker] = n
}

// Bind 把任务绑定到 worker，并占用 amount 额度。
func (l *Ledger) Bind(taskID, worker string, amount int) error {
	l.mu.Lock()
	defer l.mu.Unlock()

	t, ok := l.tasks[taskID]
	if !ok {
		return fmt.Errorf("bind %s: %w", taskID, ErrUnknownTask)
	}
	if l.capacity[worker] < amount {
		return fmt.Errorf("bind %s to %s: %w", taskID, worker, ErrNoCapacity)
	}
	l.capacity[worker] -= amount
	t.State = "Bound"
	t.Worker = worker
	t.Claimed = amount
	t.Generation++
	return nil
}

// Fail 把任务标记为失败：释放它占的额度，并让它回到 Pending 等下一轮扫描。
func (l *Ledger) Fail(taskID string) error {
	l.mu.Lock()
	defer l.mu.Unlock()

	t, ok := l.tasks[taskID]
	if !ok {
		return fmt.Errorf("fail %s: %w", taskID, ErrUnknownTask)
	}
	l.capacity[t.Worker] += t.Claimed
	t.Claimed = 0
	t.State = "Pending"
	t.Generation++
	return nil
}

// Done 把任务标记为完成：释放额度、解绑 worker，等下一轮扫描重新分发。
func (l *Ledger) Done(taskID string) error {
	l.mu.Lock()
	defer l.mu.Unlock()

	t, ok := l.tasks[taskID]
	if !ok {
		return fmt.Errorf("done %s: %w", taskID, ErrUnknownTask)
	}
	l.capacity[t.Worker] += t.Claimed
	t.Claimed = 0
	t.Worker = ""
	t.State = "Pending"
	t.Generation++
	return nil
}

// Resume 是 worker 启动时重放自己的绑定记录，用来恢复被中断的任务。
//
// gen 是 worker 侧记录的 generation；重放时应当只接受与账本一致的那一条。
func (l *Ledger) Resume(taskID, worker string, amount, gen int) error {
	l.mu.Lock()
	defer l.mu.Unlock()

	t, ok := l.tasks[taskID]
	if !ok {
		return fmt.Errorf("resume %s: %w", taskID, ErrUnknownTask)
	}
	l.capacity[worker] -= amount
	t.State = "Bound"
	t.Worker = worker
	t.Claimed = amount
	t.Generation = gen
	return nil
}

// Sweep 是周期扫描：给所有还没绑定的任务挑一个有余量的 worker。
//
// 已经绑定了 worker 的任务会被跳过（它仍由原 worker 负责）。
func (l *Ledger) Sweep(workers []string, amount int) int {
	l.mu.Lock()
	defer l.mu.Unlock()

	bound := 0
	for _, t := range l.tasks {
		if t.Worker != "" {
			continue
		}
		for _, w := range workers {
			if l.capacity[w] < amount {
				continue
			}
			l.capacity[w] -= amount
			t.State = "Bound"
			t.Worker = w
			t.Claimed = amount
			t.Generation++
			bound++
			break
		}
	}
	return bound
}

// Snapshot 返回账本的只读视图：任务状态与各 worker 的剩余额度。
func (l *Ledger) Snapshot() (map[string]Task, map[string]int) {
	l.mu.Lock()
	defer l.mu.Unlock()

	tasks := make(map[string]Task, len(l.tasks))
	for id, t := range l.tasks {
		tasks[id] = *t
	}
	caps := make(map[string]int, len(l.capacity))
	for w, c := range l.capacity {
		caps[w] = c
	}
	return tasks, caps
}
