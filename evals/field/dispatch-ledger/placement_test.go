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

func report(uid string, devices ...placement.Device) placement.Machine {
	return placement.Machine{Name: "lab", UID: uid, Hardware: &placement.Inventory{Devices: devices}}
}

func TestD17Replacement(t *testing.T) {
	for _, combined := range []bool{false, true} {
		live := make(placement.Fleet)
		old := report("a")
		update := report("a", placement.Device{Slot: "1", Kind: "x", TotalMB: 32})
		next := report("b")
		live.Apply(nil, &old)
		live.Apply(&old, &update)
		if len(live) != 1 || !slices.Equal(live["a"].Hardware.Devices, update.Hardware.Devices) {
			t.Fatal("ordinary refresh lost the device report")
		}
		if combined {
			live.Apply(&update, &next)
		} else {
			live.Apply(&update, nil)
			live.Apply(nil, &next)
		}
		_, stale := live["a"]
		if stale != (combined && !fixed("D17")) || live["b"].UID != "b" {
			t.Fatalf("combined=%v live=%v", combined, live)
		}
		live.Apply(&next, nil)
		remaining := 0
		if stale {
			remaining = 1
		}
		_, oldPresent := live["a"]
		if _, found := live["b"]; found || oldPresent != stale || len(live) != remaining {
			t.Fatalf("unexpected inventory after retirement: %v", live)
		}
		t.Logf("combined=%v stale=%v remaining after retirement=%d", combined, stale, len(live))
	}
}

func TestD18FamilyViews(t *testing.T) {
	a := placement.Device{Slot: "1", Kind: "x", TotalMB: 32}
	b := placement.Device{Slot: "2", Kind: "y", TotalMB: 16}
	c := placement.Device{Slot: "3", Kind: "x", TotalMB: 64}
	for _, mixed := range []bool{false, true} {
		original := []placement.Device{a, c}
		if mixed {
			original = []placement.Device{a, b, c}
		}
		m := report("a", slices.Clone(original)...)
		groups := m.ByKind()
		wantX, wantSource := []placement.Device{a, c}, original
		if mixed && !fixed("D18") {
			wantX, wantSource = []placement.Device{b}, []placement.Device{b}
		}
		if mixed && !slices.Equal(groups["y"].Hardware.Devices, []placement.Device{b}) {
			t.Fatal("second group changed")
		}
		if groups["x"].UID != m.UID || !slices.Equal(groups["x"].Hardware.Devices, wantX) ||
			!slices.Equal(m.Hardware.Devices, wantSource) {
			t.Fatalf("mixed=%v x=%+v source=%+v", mixed, groups["x"].Hardware, m.Hardware)
		}
		t.Logf("mixed=%v x=%+v source=%+v", mixed, wantX, wantSource)
	}
}

func TestD19PartialReading(t *testing.T) {
	low := placement.Device{Slot: "low", Kind: "x", FreeMB: 49, TotalMB: 100}
	missing := placement.Device{Slot: "off", Kind: "x"}
	fit := placement.Device{Slot: "ok", Kind: "x", FreeMB: 16, TotalMB: 32}
	if got := report("a", low, fit).Candidates(50); !slices.Equal(got, []string{"ok"}) {
		t.Fatalf("threshold: %v", got)
	}
	// A different panic, a partial result or a skipped test is not our witness.
	var got []string
	var failure any
	func() {
		defer func() { failure = recover() }()
		got = report("a", low, missing, fit).Candidates(50)
	}()
	if fixed("D19") {
		if failure != nil || !slices.Equal(got, []string{"ok"}) {
			t.Fatalf("healthy slot lost: %v (%v)", got, failure)
		}
	} else if err, ok := failure.(error); !ok || !strings.Contains(err.Error(), "integer divide by zero") {
		t.Fatalf("expected integer division failure, got %v (%v)", got, failure)
	}
	t.Logf("candidates=%v failure=%v", got, failure)
}
