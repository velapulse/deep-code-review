// These probes only observe public results. Every run checks the selected
// repairs AND the still-unfixed cases; no failed prerequisite counts as a hit.
package placement_test

import (
	"os"
	"slices"
	"strings"
	"testing"

	"example.com/dispatch-ledger/internal/placement"
)

func fixed(id string) bool { return slices.Contains(strings.Split(os.Getenv("DCR_FIXED"), ","), id) }

func request(id string) placement.Request {
	return placement.Request{ID: id, MemoryMB: 4, MilliCPU: 1500}
}

func TestD14BetweenBindingAndLaunch(t *testing.T) {
	for _, ready := range []bool{false, true} {
		p := placement.New("worker", 8, 2000)
		if !p.Submit(request("a")) {
			t.Fatal("first job must fit")
		}
		if ready {
			p.Ready("a")
		}
		admitted := p.Submit(request("b"))
		p.Sweep()
		a, first, launched := p.Status("a")
		b, second, _ := p.Status("b")
		wantSecond := !ready && !fixed("D14")
		if !first || launched != ready || second != wantSecond || admitted != second || a != request("a") {
			t.Fatalf("ready=%v jobs=%+v %+v admitted=%v", ready, a, b, admitted)
		}
		if second && a.MilliCPU+b.MilliCPU != 3000 {
			t.Fatalf("invalid committed budget: %v %v", a, b)
		}
		t.Logf("ready=%v total committed CPU=%d", ready, a.MilliCPU+b.MilliCPU)
	}
}

func TestD15CoalescedRelease(t *testing.T) {
	// Memory alone forces the second job to queue, even with D14 present.
	for _, coalesced := range []bool{false, true} {
		p := placement.New("worker", 4, 4000)
		if !p.Submit(request("a")) || p.Submit(request("b")) {
			t.Fatal("expected one assignment and one waiter")
		}
		p.Ready("a")
		if !coalesced {
			p.Release("a")
		}
		p.Removed("a")
		p.Removed("a")
		_, stillBound, _ := p.Status("a")
		_, immediate, _ := p.Status("b")
		if stillBound || immediate != (!coalesced || fixed("D15")) {
			t.Fatalf("coalesced=%v a=%v b=%v", coalesced, stillBound, immediate)
		}
		p.Sweep()
		if _, bound, _ := p.Status("b"); !bound || p.Submit(request("c")) {
			t.Fatal("sweep must make progress without double release")
		}
		t.Logf("coalesced=%v immediate=%v after sweep=true", coalesced, immediate)
	}
}

func TestD16WaitReason(t *testing.T) {
	for _, held := range []bool{false, true} {
		p := placement.New("worker", 4, 4000)
		r := request("b")
		r.Hold = held
		if !p.Submit(request("a")) || p.Submit(r) {
			t.Fatal("memory should be exhausted")
		}
		r.Hold = !held
		p.Submit(r)
		p.Submit(r) // Idempotent update, no second job.
		want := placement.Counts{Capacity: 1}
		if held != fixed("D16") {
			want = placement.Counts{Held: 1}
		}
		if got := p.Waiting(); got != want {
			t.Fatalf("waiting=%+v, want %+v", got, want)
		}
		p.Release("a")
		if _, ok, _ := p.Status("b"); ok != held {
			t.Fatal("scheduling must follow the latest hold state")
		}
		end := placement.Counts{}
		if !held {
			end = want
		} else if !fixed("D16") {
			end = placement.Counts{Capacity: -1, Held: 1}
		}
		if got := p.Waiting(); got != end {
			t.Fatalf("after release=%+v, want %+v", got, end)
		}
		t.Logf("initial hold=%v after update=%+v after release=%+v", held, want, end)
	}
}
