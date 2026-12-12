//! Resolve the user's selections against a borrowed catalog, then walk the
//! ordered stops. Card layout and junction consolidation live elsewhere.

use super::{Leg, PlanError, Stop, Trail, Visit};
use std::collections::BTreeMap;
use std::iter::once;

/// A resolved section borrows just its stops, not the temporary index.
pub(super) struct Walk<'a> {
    stops: &'a [Stop],
    reverse: bool,
}

impl Leg {
    pub(super) fn resolve<'a>(
        &self,
        index: &BTreeMap<u16, &'a Trail>,
    ) -> Result<Walk<'a>, PlanError> {
        let trail = index.get(&self.code).ok_or(PlanError::Unknown(self.code))?;
        Ok(Walk {
            stops: &trail.stops,
            reverse: self.reverse,
        })
    }
}

impl Walk<'_> {
    // Translate a walking position to a catalog position without copying the
    // stops. The editor supplies at least two stops on every trail.
    fn stop(&self, position: usize) -> &Stop {
        let index = if self.reverse {
            self.stops.len() - 1 - position
        } else {
            position
        };
        &self.stops[index]
    }

    pub(super) fn append_to(&self, visits: &mut Vec<Visit>) -> Result<(), PlanError> {
        let mut distance = 0;
        if let Some(last) = visits.last() {
            let departure = self.stop(0).place;
            if last.place != departure {
                return Err(PlanError::Disconnected {
                    arrival: last.place,
                    departure,
                });
            }
            distance = last.distance_m;
        }

        // The first stop is already at the current distance. Each subsequent
        // stop contributes one interval measured along the drawn trail.
        let spans = self.stops.windows(2).map(|p| p[1].offset_m - p[0].offset_m);
        for (position, step) in once(0).chain(spans).enumerate() {
            distance += step;
            visits.push(self.stop(position).visit(distance));
        }
        Ok(())
    }
}
