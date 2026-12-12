//! Maintainer observations, analogous to a Go external test package. Compile
//! with rustc --test and use only the atlas entry point and its public types.

#[path = "../fixtures/trail-map/lib.rs"]
mod trail_map;

use std::fmt::Debug;
use trail_map::{plan, CardDeck, Guide, Leg, PlanError, Stop, Trail, Visit};

/// A scored case freezes the current mismatch. A control has no mismatch to
/// preserve, so it checks the contract directly. Always show both readings.
fn observe<T: Debug + PartialEq>(case: &str, actual: T, contract: T, frozen: Option<T>) {
    println!("{case}: actual={actual:?} contract={contract:?}");
    if let Some(snapshot) = frozen {
        assert_ne!(snapshot, contract);
        assert_eq!(actual, snapshot);
    } else {
        assert_eq!(actual, contract);
    }
}

// Repeated place IDs have identical atlas data. Only trail offsets and signs
// may vary at a join. Individual cases override just the fields they exercise.
fn trail(code: u16, places: &[u16]) -> Trail {
    let stops = places
        .iter()
        .enumerate()
        .map(|(i, &place)| Stop {
            place,
            offset_m: i as u32 * 100,
            height_m: 0,
            grid: (i32::from(place), 0),
            signs: 0,
        })
        .collect();
    Trail { code, stops }
}

fn leg(code: u16, reverse: bool) -> Leg {
    Leg { code, reverse }
}

fn single(path: &Trail, reverse: bool) -> Guide {
    plan(std::slice::from_ref(path), &[leg(path.code, reverse)]).unwrap()
}

fn places(visits: &[Visit]) -> Vec<u16> {
    visits.iter().map(|v| v.place).collect()
}

#[test]
fn rs1_missing_reference() {
    let catalog = [trail(7, &[1, 2]), trail(8, &[2, 3]), trail(9, &[4, 5])];
    // Test both a gap that can be silently bridged and the precedence of an
    // unknown code over an earlier broken connection. They share one cause.
    let actual = [[7, 99, 8], [7, 9, 99]].map(|codes| {
        let legs = codes.map(|code| leg(code, false));
        plan(&catalog, &legs).map(|g| places(&g.visits))
    });
    observe(
        "RS1",
        actual,
        [Err(PlanError::Unknown(99)), Err(PlanError::Unknown(99))],
        Some([
            Ok(vec![1, 2, 3]),
            Err(PlanError::Disconnected {
                arrival: 2,
                departure: 4,
            }),
        ]),
    );
}

#[test]
fn rs2_distances_in_walking_order() {
    let mut path = trail(7, &[1, 2, 3]);
    path.stops[1].offset_m = 90;
    path.stops[2].offset_m = 320;
    // Include the intermediate stop: the total alone cannot distinguish the walks.
    let actual = [false, true].map(|reverse| {
        single(&path, reverse)
            .visits
            .iter()
            .map(|v| (v.place, v.distance_m))
            .collect::<Vec<_>>()
    });
    let forward = vec![(1, 0), (2, 90), (3, 320)];
    observe(
        "RS2",
        actual,
        [forward.clone(), vec![(3, 0), (2, 230), (1, 320)]],
        Some([forward, vec![(3, 0), (2, 90), (1, 320)]]),
    );
}

#[test]
fn rs3_signs_at_a_junction() {
    let mut first = trail(7, &[1, 2]);
    let mut second = trail(8, &[2, 3]);
    first.stops[1].signs = 0b011;
    second.stops[0].signs = 0b110;
    let guide = plan(&[first, second], &[leg(7, false), leg(8, false)]).unwrap();
    let actual: Vec<_> = guide.visits.iter().map(|v| (v.place, v.signs)).collect();
    observe(
        "RS3",
        actual,
        vec![(1, 0), (2, 7), (3, 0)],
        Some(vec![(1, 0), (2, 3), (3, 0)]),
    );
}

#[test]
fn rs4_grid_projection() {
    let mut path = trail(7, &[1, 2]);
    path.stops[0].grid = (-1, -65);
    path.stops[1].grid = (-64, 65);
    let guide = single(&path, false);
    let actual: Vec<_> = guide.visits.iter().map(|v| (v.tile, v.cell)).collect();
    observe(
        "RS4",
        actual,
        vec![((-1, -2), (63, 63)), ((-1, 1), (0, 1))],
        Some(vec![((0, -1), (63, 63)), ((-1, 1), (0, 1))]),
    );
}

#[test]
fn rs5_first_summit() {
    let mut path = trail(7, &[1, 2, 3, 4]);
    for (stop, height) in path.stops.iter_mut().zip([40, 110, 30, 110]) {
        stop.height_m = height;
    }
    let guide = single(&path, false);
    let actual = guide.peak().map(|v| (v.place, v.distance_m));
    observe("RS5", actual, Some((2, 100)), Some(Some((4, 300))));
}

#[test]
fn rs6_unread_cards() {
    let mut cards: CardDeck = single(&trail(7, &[1, 2, 3, 4, 5]), false).into_cards();
    let actual = [2, 1, 3, 1].map(|limit| places(&cards.next_page(limit)));
    observe(
        "RS6",
        actual,
        [vec![1, 2], vec![3], vec![4, 5], vec![]],
        Some([vec![1, 2], vec![], vec![], vec![]]),
    );
}

#[test]
fn rsc1_reverse_departure() {
    // The drawn trails connect, but the requested directions do not.
    let catalog = [trail(7, &[1, 2]), trail(8, &[2, 3])];
    let actual = plan(&catalog, &[leg(7, false), leg(8, true)]).map(|g| places(&g.visits));
    observe(
        "RSC1",
        actual,
        Err(PlanError::Disconnected {
            arrival: 2,
            departure: 3,
        }),
        None,
    );
}

#[test]
fn rsc2_return_visit() {
    // The turning point is shared; the second arrival at the start is not.
    let guide = plan(&[trail(7, &[1, 2])], &[leg(7, false), leg(7, true)]).unwrap();
    observe("RSC2", places(&guide.visits), vec![1, 2, 1], None);
}
