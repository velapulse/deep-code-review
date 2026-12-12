//! Map layout and the handheld card reader. These views use the compiled
//! walking order; neither needs to reopen the trail catalog.

use super::{Stop, Visit};
use std::collections::VecDeque;

const SIDE: i32 = 64;

// Horizontal and vertical coordinates use the same tile convention.
fn axis(value: i32) -> (i32, i32) {
    (value / SIDE, value.rem_euclid(SIDE))
}

impl Stop {
    pub(super) fn visit(&self, distance_m: u32) -> Visit {
        let (column, x) = axis(self.grid.0);
        let (row, y) = axis(self.grid.1);
        Visit {
            place: self.place,
            distance_m,
            height_m: self.height_m,
            signs: self.signs,
            tile: (column, row),
            cell: (x, y),
        }
    }
}

/// The complete walk, shared by the overview and the card reader.
#[derive(Debug)]
pub struct Guide {
    pub visits: Vec<Visit>,
}

impl Guide {
    /// Select the overview's high point. An empty guide has no highlight.
    pub fn peak(&self) -> Option<&Visit> {
        self.visits.iter().max_by_key(|visit| visit.height_m)
    }

    /// Hand ownership of the cards to a reader without cloning each visit.
    pub fn into_cards(self) -> CardDeck {
        CardDeck {
            pending: self.visits.into(),
        }
    }
}

/// Unread cards, in walking order. The screen capacity can change per page.
pub struct CardDeck {
    pending: VecDeque<Visit>,
}

impl CardDeck {
    /// Return up to `limit` more cards, or an empty page after exhaustion.
    pub fn next_page(&mut self, limit: usize) -> Vec<Visit> {
        self.pending.drain(..).take(limit).collect()
    }
}
