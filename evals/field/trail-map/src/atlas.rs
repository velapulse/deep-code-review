//! Editor overlays work on the original catalog grid, before the user picks
//! a walking direction. Distances on this drawing are in cells, not metres.

use super::Trail;

pub type Grid = (i32, i32);

// Widen before subtracting: the two points may be at opposite grid limits.
fn vector(origin: Grid, point: Grid) -> (i128, i128) {
    (
        i128::from(point.0) - i128::from(origin.0),
        i128::from(point.1) - i128::from(origin.1),
    )
}

fn cross(origin: Grid, a: Grid, b: Grid) -> i128 {
    let (ax, ay) = vector(origin, a);
    let (bx, by) = vector(origin, b);
    ax * by - ay * bx
}

fn is_loop(trail: &Trail) -> bool {
    let stops = &trail.stops;
    stops[0].place == stops[stops.len() - 1].place
}

/// Collect label anchors inside the circular selection, in drawing order.
/// The closing copy of a loop's first label shares its anchor.
pub fn labels(trail: &Trail, center: Grid, radius: u16) -> Vec<u16> {
    let stops = &trail.stops;
    let count = stops.len() - 1;
    let limit = i128::from(radius).pow(2);
    stops[..count]
        .iter()
        .filter(|stop| {
            let (x, y) = vector(center, stop.grid);
            x * x + y * y <= limit
        })
        .map(|stop| stop.place)
        .collect()
}

/// Return the starting stop index of every stroke under the cursor. At a
/// junction the outgoing stroke owns the shared point.
pub fn strokes_at(trail: &Trail, cursor: Grid) -> Vec<usize> {
    trail
        .stops
        .windows(2)
        .enumerate()
        .filter_map(|(index, pair)| {
            let a = pair[0].grid;
            let b = pair[1].grid;
            let on_line = cross(a, b, cursor) == 0
                && (a.0.min(b.0)..=a.0.max(b.0)).contains(&cursor.0)
                && (a.1.min(b.1)..=a.1.max(b.1)).contains(&cursor.1);
            (on_line && cursor.0 != b.0).then_some(index)
        })
        .collect()
}

/// An axis-aligned sheet or trail envelope with inclusive grid bounds.
pub struct Frame {
    pub min: Grid,
    pub max: Grid,
}

impl Frame {
    fn envelope(trail: &Trail) -> Self {
        let mut min = trail.stops[0].grid;
        let mut max = min;
        for stop in &trail.stops[1..] {
            let (x, y) = stop.grid;
            min = (min.0.min(x), min.1.min(y));
            max = (max.0.max(x), max.1.max(y));
        }
        Self { min, max }
    }

    fn meets(&self, sheet: &Self) -> bool {
        let x_overlap = self.min.0 <= sheet.max.0 && sheet.min.0 <= self.max.0;
        let y_overlap = self.min.1 <= sheet.max.1 && sheet.min.1 <= self.max.1;
        let columns = self.min.0..=self.max.0;
        let rows = self.min.1..=self.max.1;
        let vertical = columns.contains(&sheet.min.0) || columns.contains(&sheet.max.0);
        let horizontal = rows.contains(&sheet.min.1) || rows.contains(&sheet.max.1);
        (vertical && y_overlap) || (horizontal && x_overlap)
    }
}

/// Index by envelope so the editor can shortlist sheets before drawing lines.
pub fn sheets(trail: &Trail, pages: &[Frame]) -> Vec<usize> {
    let bounds = Frame::envelope(trail);
    pages
        .iter()
        .enumerate()
        .filter_map(|(index, page)| bounds.meets(page).then_some(index))
        .collect()
}

// The closing stop is already present. Each determinant contributes signed
// double area, keeping triangular half-cells exact throughout the calculation.
fn signed_units(trail: &Trail) -> i128 {
    trail
        .stops
        .windows(2)
        .map(|pair| cross((0, 0), pair[0].grid, pair[1].grid))
        .sum()
}

/// Budget half-cells of tint for independently printed loop layers.
/// Open paths have outlines only.
pub fn tint_units(trails: &[Trail]) -> u128 {
    trails
        .iter()
        .filter(|trail| is_loop(trail))
        .map(signed_units)
        .sum::<i128>()
        .unsigned_abs()
}
