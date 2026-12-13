//! Exercise print views and catalog overlays through the public crate API.

use std::fmt::Debug;
use trail_map::{atlas, plan, print::Panel, signs, Guide, Leg, Stop, Trail};

fn observe<T: Debug + PartialEq>(id: &str, actual: T, original: T, contract: T) {
    let fixed = std::env::var("DCR_FIXED").unwrap_or_default();
    let repaired = fixed.split(',').any(|s| s == id);
    println!("{id}: fixed={repaired} actual={actual:?} contract={contract:?}");
    assert_ne!(original, contract);
    assert_eq!(actual, if repaired { contract } else { original });
}

// One forward trail per walk. All places have consistent heights and grids;
// offsets and sign masks are specific to this trail.
fn walk(points: &[(u32, u8)]) -> Guide {
    let stops = points
        .iter()
        .enumerate()
        .map(|(index, &(offset_m, signs))| Stop {
            place: index as u16 + 1,
            grid: (index as i32, 0),
            height_m: 10,
            offset_m,
            signs,
        })
        .collect();
    let trail = Trail { code: 1, stops };
    let leg = Leg {
        code: 1,
        reverse: false,
    };
    plan(&[trail], &[leg]).unwrap()
}

#[test]
fn rs7_six_intervals() {
    observe(
        "RS7",
        walk(&[(0, 0), (597, 0)]).ruler(100),
        vec![0, 100, 199, 299, 398, 497, 597, 597],
        vec![0, 100, 199, 299, 398, 498, 597],
    );
}

#[test]
fn rsc3_even_divisions() {
    assert_eq!(walk(&[(0, 0), (350, 0)]).ruler(100), [0, 88, 175, 263, 350]);
    assert!(plan(&[], &[]).unwrap().ruler(100).is_empty());
}

// F and B select the two ends. Keep a notes panel distinct from exhaustion.
fn read_strip(guide: &Guide, minimum: usize, sides: &str) -> String {
    let mut strip = guide.strip(minimum);
    sides
        .chars()
        .map(|side| match side {
            'F' => strip.next(),
            'B' => strip.next_back(),
            _ => unreachable!(),
        })
        .map(|panel| match panel {
            Some(Panel::Station(visit)) => visit.place.to_string(),
            Some(Panel::Notes) => "notes".into(),
            None => "end".into(),
        })
        .collect::<Vec<_>>()
        .join(",")
}

#[test]
fn rs8_two_ends() {
    let guide = walk(&[(0, 0), (100, 0)]);
    observe(
        "RS8",
        read_strip(&guide, 4, "FBBBFB").as_str(),
        "1,notes,notes,notes,end,end",
        "1,notes,notes,2,end,end",
    );
}

#[test]
fn rsc4_one_end() {
    let guide = walk(&[(0, 0), (100, 0)]);
    assert_eq!(read_strip(&guide, 4, "BBBBB"), "notes,notes,2,1,end");
    assert_eq!(read_strip(&guide, 1, "FFF"), "1,2,end");
}

fn rows(guides: &[Guide]) -> Vec<(usize, u32)> {
    signs::by_distance(guides)
        .into_iter()
        .map(|(column, visit)| (column, visit.distance_m))
        .collect()
}

#[test]
fn rs9_first_signs() {
    let guides = [300, 200, 100, 50].map(|distance| walk(&[(0, 0), (distance, 1)]));
    observe(
        "RS9",
        rows(&guides),
        vec![(2, 100), (3, 50), (1, 200), (0, 300)],
        vec![(3, 50), (2, 100), (1, 200), (0, 300)],
    );
}

#[test]
fn rsc5_ties_and_gaps() {
    let guides = [
        walk(&[(0, 0), (100, 3), (150, 0), (250, 2)]),
        walk(&[(0, 0), (120, 0)]),
        plan(&[], &[]).unwrap(),
        walk(&[(0, 0), (100, 2), (200, 1)]),
    ];
    assert_eq!(rows(&guides), [(0, 100), (3, 100), (3, 200), (0, 250)]);
    assert!(rows(&[]).is_empty());
}

// The editor reads the catalog itself. Use ordinary, plannable trails with
// distinct adjacent places and increasing mileages, even for closed loops.
fn sketch(code: u16, points: &[(u16, atlas::Grid)]) -> Trail {
    let stops = points
        .iter()
        .enumerate()
        .map(|(index, &(place, grid))| Stop {
            place,
            grid,
            offset_m: index as u32 * 100,
            height_m: 10,
            signs: 0,
        })
        .collect();
    let trail = Trail { code, stops };
    let leg = Leg {
        code,
        reverse: false,
    };
    plan(std::slice::from_ref(&trail), &[leg]).unwrap();
    trail
}

#[test]
fn rs10_open_labels() {
    let trail = sketch(1, &[(1, (0, 0)), (2, (2, 0)), (3, (5, 4))]);
    observe(
        "RS10",
        atlas::labels(&trail, (2, 0), 5),
        vec![1, 2],
        vec![1, 2, 3],
    );
}

#[test]
fn rsc6_loop_labels() {
    let points = [
        (1, (0, 0)),
        (2, (3, 4)),
        (1, (0, 0)),
        (3, (1, 1)),
        (1, (0, 0)),
    ];
    let trail = sketch(1, &points);
    assert_eq!(atlas::labels(&trail, (0, 0), 5), [1, 2, 1, 3]);
    assert!(atlas::labels(&trail, (9, 9), 1).is_empty());
}

#[test]
fn rs11_vertical_stroke() {
    let trail = sketch(1, &[(1, (5, 1)), (2, (5, 7)), (3, (8, 7))]);
    observe("RS11", atlas::strokes_at(&trail, (5, 4)), vec![], vec![0]);
}

#[test]
fn rsc7_outgoing_stroke() {
    let trail = sketch(1, &[(1, (5, 1)), (2, (5, 7)), (3, (8, 7))]);
    assert_eq!(atlas::strokes_at(&trail, (5, 7)), [1]);
    assert!(atlas::strokes_at(&trail, (8, 7)).is_empty());
    assert!(atlas::strokes_at(&trail, (5, 8)).is_empty());
}

fn sheet(min: atlas::Grid, max: atlas::Grid) -> atlas::Frame {
    atlas::Frame { min, max }
}

#[test]
fn rs12_enclosing_page() {
    let trail = sketch(1, &[(1, (2, 2)), (2, (6, 3)), (3, (4, 5))]);
    let pages = [sheet((0, 0), (8, 8))];
    observe("RS12", atlas::sheets(&trail, &pages), vec![], vec![0]);
}

#[test]
fn rsc8_sheet_contacts() {
    let trail = sketch(1, &[(1, (2, 2)), (2, (6, 3)), (3, (4, 5))]);
    let pages = [
        sheet((3, 3), (4, 4)),
        sheet((6, 5), (8, 8)),
        sheet((7, 0), (9, 2)),
        sheet((1, 3), (7, 4)),
    ];
    assert_eq!(atlas::sheets(&trail, &pages), [0, 1, 3]);
    assert!(atlas::sheets(&trail, &[]).is_empty());
}

#[test]
fn rs13_opposite_layers() {
    let west = sketch(1, &[(1, (1, 1)), (2, (5, 1)), (3, (1, 4)), (1, (1, 1))]);
    let east = sketch(2, &[(4, (6, 1)), (5, (6, 3)), (6, (9, 1)), (4, (6, 1))]);
    observe("RS13", atlas::tint_units(&[west, east]), 6, 18);
}

#[test]
fn rsc9_clockwise_layers() {
    let west = sketch(1, &[(1, (1, 1)), (3, (1, 4)), (2, (5, 1)), (1, (1, 1))]);
    let east = sketch(2, &[(4, (6, 1)), (5, (6, 3)), (6, (9, 1)), (4, (6, 1))]);
    let open = sketch(3, &[(7, (2, 6)), (8, (3, 7)), (9, (6, 6))]);
    assert_eq!(atlas::tint_units(&[west, east, open]), 18);
    assert_eq!(atlas::tint_units(&[]), 0);
}

#[test]
fn rs10_distinct_places_in_the_same_cell() {
    // A shared grid position does not make two distinct places a loop.
    let trail = sketch(1, &[(1, (0, 0)), (2, (2, 0)), (3, (0, 0))]);
    observe(
        "RS10",
        atlas::labels(&trail, (0, 0), 1),
        vec![1],
        vec![1, 3],
    );
}
