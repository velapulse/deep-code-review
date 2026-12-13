//! Exercise each print view through a planned walk and the public crate API.

use std::fmt::Debug;
use trail_map::{plan, print::Panel, signs, Guide, Leg, Stop, Trail};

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
