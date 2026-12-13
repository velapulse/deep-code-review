// Package placement schedules one worker's batch jobs. The ledger owns memory
// bookings; dispatch and launch reports arrive independently from the worker.
package placement

import (
	"sync"

	"example.com/dispatch-ledger/internal/ledger"
)

// Request describes the resources used by the worker process. Hold pauses a
// queued job without losing its original position in the dispatch order.
type Request struct {
	ID       string
	MemoryMB int
	MilliCPU int
	Hold     bool
}

// Planner serializes placement and worker reports. No other caller writes its
// ledger: the admission check and Bind belong to one critical section.
type Planner struct {
	mu        sync.Mutex
	book      *ledger.Ledger
	worker    string
	milliCPU  int
	active    map[string]Request
	started   map[string]bool
	waiting   backlog
	completed map[string]bool
}

// New opens a fresh planner. Capacities are fixed for the worker's lifetime.
func New(worker string, memoryMB, milliCPU int) *Planner {
	book := ledger.NewLedger()
	book.SetCapacity(worker, memoryMB)
	return &Planner{
		book: book, worker: worker, milliCPU: milliCPU,
		active: make(map[string]Request), started: make(map[string]bool),
		waiting: newBacklog(), completed: make(map[string]bool),
	}
}

// Submit returns true for a committed assignment. A repeated submission of a
// waiting job updates its requirements. Bound and completed jobs are immutable.
func (p *Planner) Submit(r Request) bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	if _, bound := p.active[r.ID]; bound {
		return true
	}
	if p.completed[r.ID] {
		return false
	}
	if _, known := p.waiting.jobs[r.ID]; !known {
		p.book.Register(r.ID)
	}
	return p.place(r)
}

// Ready records the first successful launch. Repeated or late reports do not
// recreate a job after its allocation has been released.
func (p *Planner) Ready(id string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if _, bound := p.active[id]; bound {
		p.started[id] = true
	}
}

// place runs with mu held. A failed admission keeps the original request in
// the backlog, including when the worker cannot supply enough memory.
func (p *Planner) place(r Request) bool {
	free := p.milliCPU
	for id := range p.started {
		free -= p.active[id].MilliCPU
	}
	if r.Hold || free < r.MilliCPU || p.book.Bind(r.ID, p.worker, r.MemoryMB) != nil {
		p.waiting.put(r)
		return false
	}
	p.waiting.remove(r.ID)
	p.active[r.ID] = r
	return true
}

// Status returns a detached copy suitable for the worker's launch request.
// Waiting and completed jobs have no assignment.
func (p *Planner) Status(id string) (request Request, bound, running bool) {
	p.mu.Lock()
	defer p.mu.Unlock()
	request, bound = p.active[id]
	return request, bound, p.started[id]
}
