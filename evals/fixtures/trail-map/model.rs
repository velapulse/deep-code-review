//! Value types shared by the atlas and the guide, like exported Go structs.
//! Positions are cells on an illustrated grid, not geographic coordinates.

/// A catalog entry in the editor's drawing order, including both endpoints.
#[derive(Debug)]
pub struct Trail {
    pub code: u16,
    pub stops: Vec<Stop>,
}

/// Place identity, height and grid position belong to the atlas. Offsets and
/// the sign bitmask belong to this particular occurrence on a trail.
#[derive(Debug, Clone, Copy)]
pub struct Stop {
    pub place: u16,
    pub offset_m: u32,
    pub height_m: i16,
    pub grid: (i32, i32),
    pub signs: u8,
}

/// One selection from the itinerary editor. A trail can be chosen repeatedly.
#[derive(Debug, Clone, Copy)]
pub struct Leg {
    pub code: u16,
    pub reverse: bool,
}

/// Errors refer to the user's trail code or the two places at a broken join.
#[derive(Debug, PartialEq, Eq)]
pub enum PlanError {
    Unknown(u16),
    Disconnected { arrival: u16, departure: u16 },
}

/// A guide card uses cumulative distance and a tile-local drawing position.
#[derive(Debug, PartialEq, Eq)]
pub struct Visit {
    pub place: u16,
    pub distance_m: u32,
    pub height_m: i16,
    pub signs: u8,
    pub tile: (i32, i32),
    pub cell: (i32, i32),
}
