//! Public entry point for an offline trail atlas. The caller owns the catalog;
//! the returned guide owns its visits and can outlive the source trails.

mod guide;
mod model;
mod route;

use std::collections::BTreeMap;

pub use guide::{CardDeck, Guide};
pub use model::{Leg, PlanError, Stop, Trail, Visit};

/// Compile a sequence of whole trails, checking references before connections.
/// A failed plan has no partial guide. An empty itinerary needs no trails.
pub fn plan(trails: &[Trail], itinerary: &[Leg]) -> Result<Guide, PlanError> {
    let index: BTreeMap<_, _> = trails.iter().map(|trail| (trail.code, trail)).collect();
    let sections = itinerary.iter().map(|leg| leg.resolve(&index));
    let walks: Vec<_> = sections.flatten().collect();

    let mut visits = Vec::new();
    for walk in walks {
        walk.append_to(&mut visits)?;
    }

    // Each section includes both endpoints. At a shared junction the guide
    // needs one card with the signs supplied by the two trail editors.
    visits.dedup_by(|a, b| {
        if a.place != b.place {
            return false;
        }
        a.signs |= b.signs;
        true
    });
    Ok(Guide { visits })
}
