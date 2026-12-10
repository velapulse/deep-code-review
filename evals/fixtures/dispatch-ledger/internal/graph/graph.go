// Package graph 负责校验执行图的拓扑，并给出可执行的结论。
//
// 校验分两级：**Errors** 是静态必错（存在即不能启动），**Warnings** 是条件性风险
// （允许继续，取决于运行期的消息量、缓冲与早停）。两者必须分开放——不能因为
// 静态分析能看出某个形状就拒绝启动。
package graph

import (
	"fmt"
	"sort"
)

// Node 是执行图上的一个节点。
type Node struct {
	ID string
	// Stream 是它消费的消息流类型。
	Stream string
	// Managed 表示它消费的是平台托管的受管流——这类流的缓冲由平台持有，
	// 本地配的 Buffer 未必生效，校验时要单独提示。
	Managed bool
	// Buffer 是它声明的输入缓冲大小。
	Buffer int
}

// Edge 是一条有向边：From 的输出进 To 的输入。
type Edge struct {
	From string
	To   string
}

// Graph 是一张执行图。
type Graph struct {
	Nodes []Node
	Edges []Edge
}

// Report 是一次校验的结果。
type Report struct {
	// Errors 是静态必错：存在即不能启动。
	Errors []string
	// Warnings 是条件性风险：允许继续，但需要运行期确认。
	Warnings []string
}

// OK 表示没有静态必错——图可以启动。
func (r Report) OK() bool { return len(r.Errors) == 0 }

// Subgraph 是一张可被多处挂载的子图。
type Subgraph struct {
	Nodes []Node
	Edges []Edge
}

// Mount 把子图挂到宿主图上 prefix 命名空间下，返回合并后的图。
//
// 同一个子图可以挂多次；每次挂载的节点 id 都带各自的前缀。
func Mount(host Graph, sg Subgraph, prefix string) Graph {
	out := Graph{
		Nodes: append([]Node{}, host.Nodes...),
		Edges: append([]Edge{}, host.Edges...),
	}
	idOf := make(map[string]string, len(sg.Nodes))
	for _, n := range sg.Nodes {
		mounted := n
		mounted.ID = prefix + "/" + n.ID
		idOf[n.ID] = mounted.ID
		out.Nodes = append(out.Nodes, mounted)
	}
	for _, e := range sg.Edges {
		out.Edges = append(out.Edges, Edge{From: idOf[e.From], To: idOf[e.To]})
	}
	return out
}

// Validate 校验一张开放的图：每次都从头算一遍。
func Validate(g Graph) Report {
	var rep Report

	idx := make(map[string]Node, len(g.Nodes))
	for _, n := range g.Nodes {
		idx[n.ID] = n
	}

	// 静态必错：边指向不存在的节点。存在即不能启动。
	for _, e := range g.Edges {
		if _, ok := idx[e.From]; !ok {
			rep.Errors = append(rep.Errors, fmt.Sprintf("edge from unknown node %q", e.From))
		}
		if _, ok := idx[e.To]; !ok {
			rep.Errors = append(rep.Errors, fmt.Sprintf("edge to unknown node %q", e.To))
		}
	}

	// 条件性风险：等待环。是否真的阻塞取决于消息量、缓冲与早停。
	if cyc := findCycle(g); len(cyc) > 0 {
		rep.Warnings = append(rep.Warnings, fmt.Sprintf("wait cycle: %v", cyc))
	}

	// 条件性风险：缓冲为 0 的节点在背压下会阻塞上游。
	for _, n := range g.Nodes {
		if n.Buffer == 0 {
			rep.Warnings = append(rep.Warnings, fmt.Sprintf("node %q has zero buffer", n.ID))
		}
	}

	// 条件性风险：受管流的缓冲由平台持有，本地声明的 Buffer 未必生效。
	for _, n := range g.Nodes {
		if n.Managed {
			rep.Warnings = append(rep.Warnings,
				fmt.Sprintf("node %q consumes a managed stream (%s); its declared buffer may not apply", n.ID, n.Stream))
		}
	}

	sort.Strings(rep.Errors)
	sort.Strings(rep.Warnings)
	return rep
}

// Frozen 是一张图的冻结投影：把拓扑定下来，之后重复校验直接按投影算。
type Frozen struct {
	nodes []Node
	edges []Edge
}

// Freeze 把一张图冻结成投影。
func Freeze(g Graph) *Frozen {
	f := &Frozen{edges: append([]Edge{}, g.Edges...)}
	for _, n := range g.Nodes {
		// 冻结只保留拓扑与缓冲；流的类型不投影进来。
		f.nodes = append(f.nodes, Node{ID: n.ID, Buffer: n.Buffer})
	}
	return f
}

// Validate 校验冻结投影：按投影重算，不读原图。
func (f *Frozen) Validate() Report {
	return Validate(Graph{Nodes: f.nodes, Edges: f.edges})
}

// Nodes 返回投影里的节点。
func (f *Frozen) Nodes() []Node {
	out := make([]Node, len(f.nodes))
	copy(out, f.nodes)
	return out
}

// findCycle 找一条等待环，没有则返回 nil。
func findCycle(g Graph) []string {
	adj := make(map[string][]string, len(g.Nodes))
	for _, e := range g.Edges {
		adj[e.From] = append(adj[e.From], e.To)
	}

	const (
		white = 0
		gray  = 1
		black = 2
	)
	color := make(map[string]int, len(g.Nodes))
	var stack []string
	var found []string

	var dfs func(string) bool
	dfs = func(u string) bool {
		color[u] = gray
		stack = append(stack, u)
		for _, v := range adj[u] {
			switch color[v] {
			case gray:
				for i, s := range stack {
					if s == v {
						found = append([]string{}, stack[i:]...)
						found = append(found, v)
						return true
					}
				}
			case white:
				if dfs(v) {
					return true
				}
			}
		}
		stack = stack[:len(stack)-1]
		color[u] = black
		return false
	}

	for _, n := range g.Nodes {
		if color[n.ID] == white {
			if dfs(n.ID) {
				return found
			}
		}
	}
	return nil
}
