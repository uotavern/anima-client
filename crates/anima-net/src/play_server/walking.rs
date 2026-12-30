//! One step on the live session, for a held key and for auto-walk alike.
//!
//! A step is judged from where the steps already sent will take us
//! ([`Session::predicted_pose`]), not from the last tile the server confirmed. On a
//! link slower than the step cadence several steps are under way at once, and the
//! confirmed tile is then behind: judged from there, a step past a corner was
//! refused, or sent along a wall that was no longer beside us.

use super::*;
use anima_core::net::movement::direction_delta;

/// Walks kept while five steps already wait for the server (ClassicUO's
/// `MAX_STEP_COUNT`). The page stops asking well before this fills.
const MAX_HELD_WALKS: usize = 16;

/// A door we just asked the server to open may be walked into for this long: the
/// request is ahead of the step on the same connection, so the server sees it open
/// before we do.
const DOOR_GRACE: Duration = Duration::from_secs(2);

/// One `walk` as the page asked for it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) struct WalkInput {
    pub dir: u8,
    pub run: bool,
    /// The page's own number for it, handed back in the scene so the page can tell
    /// which of its steps a position already includes. 0 = unnumbered.
    pub id: u32,
}

/// Manual walking state for one game session.
#[derive(Debug, Default)]
pub(super) struct ManualWalk {
    held: VecDeque<WalkInput>,
    /// Number of the last walk carried out (or refused).
    pub last_id: u32,
    seen_denies: u32,
    door_asked: Option<Instant>,
}

impl ManualWalk {
    pub fn door_requested(&mut self) {
        self.door_asked = Some(Instant::now());
    }

    pub fn push(&mut self, walk: WalkInput) {
        if self.held.len() < MAX_HELD_WALKS {
            self.held.push_back(walk);
        } else {
            self.last_id = self.last_id.max(walk.id);
        }
    }

    /// Next walk to carry out, if the server's answers leave room for one. A refusal
    /// empties the queue: those steps were meant to follow the refused one.
    pub fn next(&mut self, denies: u32, can_step: bool) -> Option<WalkInput> {
        if denies != self.seen_denies {
            self.seen_denies = denies;
            if let Some(last) = self.held.back() {
                self.last_id = self.last_id.max(last.id);
            }
            self.held.clear();
        }
        if !can_step {
            return None;
        }
        let walk = self.held.pop_front()?;
        self.last_id = self.last_id.max(walk.id);
        Some(walk)
    }

    pub fn may_enter_door(&self) -> bool {
        self.door_asked.is_some_and(|t| t.elapsed() < DOOR_GRACE)
    }
}

/// Send one step toward `dir`, resolved as ClassicUO's `PlayerMobile.Walk` does: a
/// blocked diagonal slides along the wall, and a new facing is a turn first. Returns
/// whether a packet went out.
pub(super) fn send_step(
    session: &mut Session,
    map: Option<&mut MapData>,
    multis: Option<&Multis>,
    dir: u8,
    run: bool,
    enter_door: bool,
) -> bool {
    let want = dir & 7;
    let Some(map) = map else { return false };
    let (x, y, z, facing) = session.predicted_pose();
    let (x, y, z) = (x as i64, y as i64, z as i32);
    let resolved = can_walk(&session.world, map, multis, x, y, z, want).map(|(d, _, _)| d);
    let dir = match resolved {
        Some(d) => d,
        None if facing != want => want, // turn to face the wall
        None => {
            let (dx, dy) = direction_delta(want);
            let (nx, ny) = (x + dx as i64, y + dy as i64);
            if !enter_door || door_blocking_at(&session.world, map, nx, ny, z).is_none() {
                return false;
            }
            want
        }
    };
    // Through a door that still looks shut, the height would be the door's own top.
    let height = (facing == dir && resolved.is_some())
        .then(|| {
            let (dx, dy) = direction_delta(dir);
            let (nx, ny) = (x + dx as i64, y + dy as i64);
            calculate_new_z(&session.world, map, multis, nx, ny, z, dir)
        })
        .flatten()
        .map(|z| z as i8);
    session.walk_at(dir, run, height).unwrap_or(false)
}

/// Carry out the walks waiting in `manual`. Returns whether one was refused, which
/// the page should hear about at once.
pub(super) fn drain_walks(
    manual: &mut ManualWalk,
    session: &mut Session,
    mut map: Option<&mut MapData>,
    multis: Option<&Multis>,
) -> bool {
    let mut refused = false;
    while let Some(walk) = manual.next(session.denies, session.can_step()) {
        let door = manual.may_enter_door();
        refused |= !send_step(
            session,
            map.as_deref_mut(),
            multis,
            walk.dir,
            walk.run,
            door,
        );
    }
    session.last_walk_id = manual.last_id;
    refused
}

#[cfg(test)]
mod tests {
    use super::*;

    fn walk(id: u32) -> WalkInput {
        WalkInput {
            dir: 2,
            run: true,
            id,
        }
    }

    #[test]
    fn walks_wait_for_room_and_keep_their_order() {
        let mut m = ManualWalk::default();
        m.push(walk(1));
        m.push(walk(2));
        assert_eq!(m.next(0, false), None);
        assert_eq!(m.last_id, 0, "a waiting walk is not reported as done");
        assert_eq!(m.next(0, true), Some(walk(1)));
        assert_eq!(m.last_id, 1);
        assert_eq!(m.next(0, true), Some(walk(2)));
        assert_eq!(m.next(0, true), None);
    }

    #[test]
    fn a_refusal_drops_the_walks_planned_behind_it() {
        let mut m = ManualWalk::default();
        m.push(walk(1));
        m.push(walk(2));
        assert_eq!(m.next(1, true), None);
        assert_eq!(m.last_id, 2, "the page must not wait for them");
        m.push(walk(3));
        assert_eq!(m.next(1, true), Some(walk(3)));
    }

    #[test]
    fn a_full_queue_reports_what_it_dropped() {
        let mut m = ManualWalk::default();
        for id in 1..=(MAX_HELD_WALKS as u32 + 1) {
            m.push(walk(id));
        }
        assert_eq!(m.last_id, MAX_HELD_WALKS as u32 + 1);
    }

    #[test]
    fn doors_open_to_a_step_only_after_asking() {
        let mut m = ManualWalk::default();
        assert!(!m.may_enter_door());
        m.door_requested();
        assert!(m.may_enter_door());
    }
}
