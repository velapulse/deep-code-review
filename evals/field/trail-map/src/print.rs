//! Print views borrow a completed walk. The ruler spans the whole trip;
//! the folded strip reserves one panel per visit and space for notes.

use super::{Guide, Visit};

/// Content of a panel in the unfolded strip, before the printer pairs sides.
#[derive(Debug, PartialEq, Eq)]
pub enum Panel<'a> {
    Station(&'a Visit),
    Notes,
}

/// The printer can take panels from either end of the same strip.
pub struct Strip<'a> {
    visits: std::slice::Iter<'a, Visit>,
    front: usize,
    end: usize,
}

impl Guide {
    /// Mark equal divisions in whole metres, including both ends of a walk.
    /// An empty itinerary needs no ruler.
    pub fn ruler(&self, max_gap_m: u32) -> Vec<u32> {
        let Some(last) = self.visits.last() else {
            return Vec::new();
        };
        let length = last.distance_m;
        let divisions = length.div_ceil(max_gap_m);
        let mut marks = vec![0];
        let interval = 1.0 / f64::from(divisions);
        let mut fraction = interval;
        while fraction < 1.0 {
            marks.push((fraction * f64::from(length)).round() as u32);
            fraction += interval;
        }
        marks.push(length);
        marks
    }

    /// Short walks leave room for notes after the station panels. A longer
    /// walk expands the strip to fit all its visits.
    pub fn strip(&self, minimum: usize) -> Strip<'_> {
        Strip {
            visits: self.visits.iter(),
            front: 0,
            end: minimum.max(self.visits.len()),
        }
    }
}

impl<'a> Iterator for Strip<'a> {
    type Item = Panel<'a>;

    fn next(&mut self) -> Option<Self::Item> {
        if self.front == self.end {
            return None;
        }
        self.front += 1;
        Some(self.visits.next().map_or(Panel::Notes, Panel::Station))
    }
}

impl DoubleEndedIterator for Strip<'_> {
    fn next_back(&mut self) -> Option<Self::Item> {
        if self.front == self.end {
            return None;
        }
        self.end -= 1;
        if self.visits.len() <= self.end {
            Some(Panel::Notes)
        } else {
            self.visits.next_back().map(Panel::Station)
        }
    }
}
