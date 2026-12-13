package placement

// The dispatch console discovers machines before opening a per-worker planner.
// It reads reports on a single event loop and never reserves resources here.

// Device reports local accelerator memory, in MB. A zero total means the
// monitor could not read this device in the current sampling interval.
type Device struct {
	Slot, Kind      string
	FreeMB, TotalMB int
}

// Inventory is the equipment section of one immutable discovery report.
type Inventory struct {
	Devices []Device
}

// Machine names are stable across replacements. UID identifies a specific
// installation, and is also the key used to contact it for new assignments.
type Machine struct {
	Name, UID string
	Hardware  *Inventory
}

// Fleet holds the latest live installations indexed by UID.
type Fleet map[string]Machine

// Apply consumes one ordered change for a machine name. Either side may be
// absent for a creation or retirement. A replacement arrives as one change.
func (f Fleet) Apply(previous, current *Machine) {
	if current == nil {
		delete(f, previous.UID)
		return
	}
	f[current.UID] = *current
}

// ByKind supplies one view per accelerator family. Devices within each view
// keep discovery order so the console can use that order to break ties.
func (m Machine) ByKind() map[string]Machine {
	groups := make(map[string][]Device)
	var order []string
	for _, d := range m.Hardware.Devices {
		if _, seen := groups[d.Kind]; !seen {
			order = append(order, d.Kind)
		}
		groups[d.Kind] = append(groups[d.Kind], d)
	}
	views := make(map[string]Machine)
	for _, kind := range order {
		view := m
		view.Hardware.Devices = groups[kind]
		views[kind] = view
	}
	return views
}

// Candidates lists slots with at least the requested percentage of memory
// free. It accepts both whole-machine and single-family reports.
func (m Machine) Candidates(minPercent int) []string {
	var slots []string
	for _, d := range m.Hardware.Devices {
		percent := d.FreeMB * 100 / d.TotalMB
		if d.TotalMB == 0 || percent < minPercent {
			continue
		}
		slots = append(slots, d.Slot)
	}
	return slots
}
