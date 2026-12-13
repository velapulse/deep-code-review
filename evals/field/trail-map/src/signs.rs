//! The comparison sheet lines up signposts from several walks by distance.
//! Each active column borrows the suffix starting at its next signed visit.

use super::{Guide, Visit};

struct Column<'a> {
    number: usize,
    entries: &'a [Visit],
}

impl<'a> Column<'a> {
    fn new(number: usize, visits: &'a [Visit]) -> Option<Self> {
        let start = visits.iter().position(|v| v.signs != 0)?;
        Some(Self {
            number,
            entries: &visits[start..],
        })
    }

    fn key(&self) -> (u32, usize) {
        (self.entries[0].distance_m, self.number)
    }
}

// Move a changed column down the tree, choosing the earlier of its children.
fn settle(columns: &mut [Column<'_>], mut node: usize) {
    loop {
        let left = 2 * node + 1;
        if left >= columns.len() {
            return;
        }
        let right = left + 1;
        let child = if right < columns.len() && columns[right].key() < columns[left].key() {
            right
        } else {
            left
        };
        if columns[node].key() <= columns[child].key() {
            return;
        }
        columns.swap(node, child);
        node = child;
    }
}

/// Return the source column and visit for each row. Column numbers follow
/// input order, even when a walk has no signs to include in the sheet.
pub fn by_distance(guides: &[Guide]) -> Vec<(usize, &Visit)> {
    let mut columns: Vec<_> = guides
        .iter()
        .enumerate()
        .filter_map(|(number, guide)| Column::new(number, &guide.visits))
        .collect();
    for node in 0..columns.len() / 2 {
        settle(&mut columns, node);
    }

    let mut rows = Vec::new();
    while let Some(first) = columns.first_mut() {
        rows.push((first.number, &first.entries[0]));
        if let Some(next) = Column::new(first.number, &first.entries[1..]) {
            *first = next;
        } else {
            columns.swap_remove(0);
        }
        settle(&mut columns, 0);
    }
    rows
}
