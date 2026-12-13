// The waiting list and its dashboard counters are protected by Planner.mu.
// Worker notifications may be coalesced between two periodic sweeps.
package placement

import "slices"

// Counts reports current waiting jobs, not cumulative transitions.
type Counts struct{ Capacity, Held int }

func (c *Counts) change(held bool, delta int) {
	if held {
		c.Held += delta
	} else {
		c.Capacity += delta
	}
}

type backlog struct {
	jobs  map[string]Request
	order []string
	stats Counts
}

func newBacklog() backlog { return backlog{jobs: make(map[string]Request)} }

func (q *backlog) put(r Request) {
	if _, exists := q.jobs[r.ID]; !exists {
		q.order = append(q.order, r.ID)
		q.stats.change(r.Hold, 1)
	}
	q.jobs[r.ID] = r
}

func (q *backlog) remove(id string) {
	if r, ok := q.jobs[id]; ok {
		q.stats.change(r.Hold, -1)
		delete(q.jobs, id)
		i := slices.Index(q.order, id)
		q.order = slices.Delete(q.order, i, i+1)
	}
}

// Waiting reads both categories in one snapshot.
func (p *Planner) Waiting() Counts {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.waiting.stats
}

// Sweep retries each job at most once. An earlier request that does not fit
// does not prevent a smaller request from using the remaining resources.
func (p *Planner) Sweep() {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.retry()
}

func (p *Planner) retry() {
	// Successful placement removes the job from order while we iterate.
	for _, id := range slices.Clone(p.waiting.order) {
		p.place(p.waiting.jobs[id])
	}
}

// Release is the worker's terminal update. Cleanup may send Removed next.
func (p *Planner) Release(id string) { p.finish(id, false) }

// Removed is the final deletion notice for the same allocation.
func (p *Planner) Removed(id string) { p.finish(id, true) }

func (p *Planner) finish(id string, deleted bool) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if _, bound := p.active[id]; !bound {
		return
	}
	if err := p.book.Done(id); err != nil {
		return
	}
	delete(p.active, id)
	delete(p.started, id)
	p.completed[id] = true
	if !deleted {
		p.retry()
	}
}
