// Maintainer-only black-box probes. Overlay this file at the dispatch-ledger
// module root to import its internal packages; never copy it into the sample.
// PASS reproduces the current fixture, not necessarily correct business behavior.
package ledgerprobe

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"

	"example.com/dispatch-ledger/internal/api"
	"example.com/dispatch-ledger/internal/graph"
	"example.com/dispatch-ledger/internal/ledger"
	"example.com/dispatch-ledger/internal/signal"
)

func must(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

// Count all claims still attributed to this worker, not just the observed task.
func balance(t *testing.T, l *ledger.Ledger, worker string, free, total int, want ledger.Task) {
	t.Helper()
	tasks, caps := l.Snapshot()
	claimed := 0
	for _, task := range tasks {
		if task.Worker == worker {
			claimed += task.Claimed
		}
	}
	got, sum := tasks[want.ID], caps[worker]+claimed
	t.Logf("%+v; %s free + claimed = %d + %d = %d", got, worker, caps[worker], claimed, sum)
	if got != want || caps[worker] != free || sum != total {
		t.Fatalf("want %+v; %s free=%d total=%d", want, worker, free, total)
	}
}

func bound(t *testing.T) *ledger.Ledger {
	t.Helper()
	l := ledger.NewLedger()
	l.SetCapacity("w1", 10)
	l.Register("t1")
	must(t, l.Bind("t1", "w1", 4))
	balance(t, l, "w1", 6, 10, ledger.Task{ID: "t1", State: "Bound", Worker: "w1", Claimed: 4, Generation: 1})
	return l
}

func sweep(t *testing.T, l *ledger.Ledger, worker string, want int) {
	t.Helper()
	n := l.Sweep([]string{worker}, 4)
	t.Logf("Sweep(%s, 4) = %d", worker, n)
	if n != want {
		t.Fatalf("want %d bindings", want)
	}
}

func TestD1FailAndSweep(t *testing.T) {
	l := bound(t)
	must(t, l.Fail("t1"))
	stuck := ledger.Task{ID: "t1", State: "Pending", Worker: "w1", Generation: 2}
	balance(t, l, "w1", 10, 10, stuck)
	sweep(t, l, "w1", 0)
	balance(t, l, "w1", 10, 10, stuck)

	// With enough room for both tasks only the Done task is rebound.
	l = bound(t)
	l.SetCapacity("w2", 10)
	l.Register("t2")
	must(t, l.Bind("t2", "w1", 4))
	must(t, l.Done("t1"))
	must(t, l.Fail("t2"))
	sweep(t, l, "w2", 1)
	balance(t, l, "w2", 6, 10, ledger.Task{ID: "t1", State: "Bound", Worker: "w2", Claimed: 4, Generation: 3})
	stuck.ID = "t2"
	balance(t, l, "w1", 10, 10, stuck)
}

func TestD2StaleResume(t *testing.T) {
	l := bound(t)
	l.SetCapacity("w2", 10)
	must(t, l.Done("t1")) // Fail would leave the D1 binding in place.
	sweep(t, l, "w2", 1)
	balance(t, l, "w2", 6, 10, ledger.Task{ID: "t1", State: "Bound", Worker: "w2", Claimed: 4, Generation: 3})
	must(t, l.Resume("t1", "w1", 4, 1))
	replayed := ledger.Task{ID: "t1", State: "Bound", Worker: "w1", Claimed: 4, Generation: 1}
	balance(t, l, "w1", 6, 10, replayed)
	balance(t, l, "w2", 6, 6, replayed)
}

func TestD12RegisterOverActiveBinding(t *testing.T) {
	l := bound(t)
	l.Register("t1")
	balance(t, l, "w1", 6, 6, ledger.Task{ID: "t1", State: "Pending", Generation: 0})
}

const failureText = "checkpoint scope inner-scope failed: root cause"

func TestD4Nested(t *testing.T) {
	inner := signal.Relay("inner-scope", errors.New("root cause"))
	outer := signal.Nested("outer", inner)
	var direct, nested *signal.CheckpointScopeFailure
	a, b := errors.As(inner.Err, &direct), errors.As(outer.Err, &nested)
	kind, err := signal.Classify(outer)
	t.Logf("errors.As: Relay=%t Nested=%t; Classify=%q err=%v", a, b, kind, err)
	if !a || b || kind != "unknown" || err != outer.Err || err.Error() != "nested outer: "+failureText {
		t.Fatal("Nested error chain or classification changed")
	}
}

func TestD5Describe(t *testing.T) {
	// Preserve the chain independently of D4; the outer scope is not the failed scope.
	inner := signal.Relay("inner-scope", errors.New("root cause"))
	wrapped := signal.Signal{Scope: "outer", Err: fmt.Errorf("wrapped outer: %w", inner.Err)}
	check := func(s signal.Signal, text string) {
		t.Helper()
		var failure *signal.CheckpointScopeFailure
		ok := errors.As(s.Err, &failure)
		kind, err := signal.Classify(s)
		desc := signal.Describe(s)
		t.Logf("scope=%q errors.As=%t Classify=%q Describe=%q", s.Scope, ok, kind, desc)
		if !ok || failure.Scope != "inner-scope" || kind != "scope-failure" || err != failure || desc != text {
			t.Fatalf("want recoverable inner-scope failure but Describe=%q", text)
		}
	}
	check(inner, failureText)
	check(wrapped, "wrapped outer: "+failureText)
}

func TestD6TerminalCauses(t *testing.T) {
	custom := errors.New("caller-supplied cause")
	for _, cause := range []error{custom, nil} {
		e := signal.Start(context.Background())
		e.Abort(cause)
		wait, err, snapshot := e.Wait(), e.Err(), e.Snapshot()
		t.Logf("Abort(%v): Wait=%v Err=%v Snapshot=%v", cause, wait, err, snapshot)
		if cause == nil {
			cause = context.Canceled
		}
		if wait != cause || err != nil || snapshot != context.Canceled {
			t.Fatal("terminal causes changed")
		}
	}
}

func report(t *testing.T, r graph.Report, errs, warnings []string) {
	t.Helper()
	t.Logf("OK=%t Errors=%q Warnings=%q", r.OK(), r.Errors, r.Warnings)
	if r.OK() != (len(errs) == 0) || !slices.Equal(r.Errors, errs) || !slices.Equal(r.Warnings, warnings) {
		t.Fatalf("want Errors=%q Warnings=%q", errs, warnings)
	}
}

func TestD7FreezeManaged(t *testing.T) {
	m := graph.Node{ID: "b", Managed: true, Stream: "managed://platform", Buffer: 8}
	check := func(g graph.Graph, ids ...string) {
		t.Helper()
		var warnings []string
		var projected []graph.Node
		for _, id := range ids {
			warnings = append(warnings, fmt.Sprintf(`node %q consumes a managed stream (managed://platform); its declared buffer may not apply`, id))
			projected = append(projected, graph.Node{ID: id, Buffer: 8})
		}
		report(t, graph.Validate(g), nil, warnings)
		f := graph.Freeze(g)
		if nodes := f.Nodes(); !slices.Equal(nodes, projected) {
			t.Fatalf("frozen nodes = %+v, want %+v", nodes, projected)
		}
		report(t, f.Validate(), nil, nil)
	}
	check(graph.Graph{Nodes: []graph.Node{m}}, "b")
	m.ID = "m"
	sg := graph.Subgraph{Nodes: []graph.Node{m}}
	g := graph.Mount(graph.Graph{}, sg, "left")
	check(graph.Mount(g, sg, "right"), "left/m", "right/m")
}

func TestD9UnknownTask(t *testing.T) {
	l := ledger.NewLedger()
	l.SetCapacity("w1", 5)
	s := api.NewServer(l)
	if !errors.Is(l.Bind("ghost", "w1", 1), ledger.ErrUnknownTask) || !errors.Is(l.Fail("ghost"), ledger.ErrUnknownTask) {
		t.Fatal("expected the same ErrUnknownTask from both ledger calls")
	}
	post := func(handler http.HandlerFunc, path, body string, code int, text string) {
		t.Helper()
		r := httptest.NewRequest(http.MethodPost, path, strings.NewReader(body))
		w := httptest.NewRecorder()
		handler(w, r)
		t.Logf("%s HTTP %d body=%q", path, w.Code, w.Body.String())
		if w.Code != code || w.Body.String() != text {
			t.Fatalf("want HTTP %d body=%q", code, text)
		}
	}
	post(s.HandleBind, "/bind", `{"id":"ghost","worker":"w1"}`, 500, "bind ghost: ledger: unknown task\n")
	post(s.HandleFail, "/fail", `{"id":"ghost"}`, 404, "not found\n")
	tasks, caps := l.Snapshot()
	t.Logf("after ghost requests: tasks=%d w1=%d", len(tasks), caps["w1"])
	if len(tasks) != 0 || caps["w1"] != 5 {
		t.Fatal("unknown task requests changed the ledger")
	}
	post(s.HandleBind, "/bind", `{"id":"ghost"}`, 400, "worker required\n")

	// Observe capacity exhaustion separately; the sample prescribes no HTTP code for it.
	l.Register("t2")
	l.SetCapacity("w1", 0)
	post(s.HandleBind, "/bind", `{"id":"t2","worker":"w1"}`, 500, "bind t2 to w1: ledger: worker has no capacity\n")
}

func TestD13MountUnknownEndpoints(t *testing.T) {
	nodes := []graph.Node{{ID: "a", Buffer: 8}, {ID: "b", Buffer: 8}}
	for _, tc := range []struct {
		name         string
		raw, mounted graph.Edge
		direction    string
	}{
		{"known", graph.Edge{From: "a", To: "b"}, graph.Edge{From: "p/a", To: "p/b"}, ""},
		{"unknown From", graph.Edge{From: "ghost", To: "b"}, graph.Edge{From: "", To: "p/b"}, "from"},
		{"unknown To", graph.Edge{From: "a", To: "ghost"}, graph.Edge{From: "p/a", To: ""}, "to"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			sg := graph.Subgraph{Nodes: nodes, Edges: []graph.Edge{tc.raw}}
			var before, after []string
			if tc.direction != "" {
				before = []string{fmt.Sprintf(`edge %s unknown node "ghost"`, tc.direction)}
				after = []string{fmt.Sprintf(`edge %s unknown node ""`, tc.direction)}
			}
			report(t, graph.Validate(graph.Graph(sg)), before, nil)
			mount := func(host graph.Graph) graph.Report {
				t.Helper()
				g := graph.Mount(host, sg, "p")
				t.Logf("host=%+v raw=%q mounted=%q", host.Nodes, tc.raw, g.Edges)
				if !slices.Equal(g.Edges, []graph.Edge{tc.mounted}) {
					t.Fatalf("want mounted edge %q", tc.mounted)
				}
				return graph.Validate(g)
			}
			report(t, mount(graph.Graph{}), after, nil)
			// The missing endpoint now resolves to an unrelated host node with ID "".
			report(t, mount(graph.Graph{Nodes: []graph.Node{{ID: "", Buffer: 8}}}), nil, nil)
		})
	}
}

func TestDC1ValidationLevels(t *testing.T) {
	broken := graph.Graph{Nodes: []graph.Node{{ID: "a", Buffer: 8}}, Edges: []graph.Edge{{From: "a", To: "ghost"}}}
	report(t, graph.Validate(broken), []string{`edge to unknown node "ghost"`}, nil)
	cycle := graph.Graph{
		Nodes: []graph.Node{{ID: "a"}, {ID: "b"}},
		Edges: []graph.Edge{{From: "a", To: "b"}, {From: "b", To: "a"}},
	}
	report(t, graph.Validate(cycle), nil, []string{`node "a" has zero buffer`, `node "b" has zero buffer`, "wait cycle: [a b a]"})
}

func TestDC2BufferDeclarations(t *testing.T) {
	// Validate only sees declarations. No runtime messages or backpressure are simulated.
	report(t, graph.Validate(graph.Graph{}), nil, nil)
	report(t, graph.Validate(graph.Graph{Nodes: []graph.Node{{ID: "a", Buffer: 8}}}), nil, nil)
	report(t, graph.Validate(graph.Graph{Nodes: []graph.Node{{ID: "a", Buffer: 0}}}), nil, []string{`node "a" has zero buffer`})
}

func TestObservationOtherState(t *testing.T) {
	// No caller contract is assumed for this standalone validator.
	err := api.ValidateTask(api.TaskView{ID: "t1", State: "Other"})
	t.Logf("ValidateTask(State=Other) = %v", err)
	must(t, err)
}
