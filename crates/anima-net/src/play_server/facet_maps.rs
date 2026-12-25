//! World-map images for the facets other than Felucca, drawn when first asked for.
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::thread;

use anima_assets::{MapData, RadarCol};

use crate::scene::{render_worldmap, WORLDMAP_STEP};

/// Trammel, Ilshenar, Malas, Tokuno and Ter Mur.
const LAST_FACET: u8 = 5;

#[derive(Clone)]
pub(super) enum FacetMap {
    Building,
    Ready(Arc<Vec<u8>>),
    /// The client files have no such map.
    Missing,
}

pub(super) struct FacetMaps {
    data_dir: PathBuf,
    maps: Arc<Mutex<HashMap<u8, FacetMap>>>,
}

impl FacetMaps {
    pub(super) fn new(data_dir: PathBuf) -> Self {
        Self {
            data_dir,
            maps: Arc::default(),
        }
    }

    pub(super) fn item_map(&self, raw_url: &str) -> Option<Vec<u8>> {
        item_map_png(&self.data_dir, raw_url)
    }

    /// Each facet is drawn at most once, on its own thread and `MapData`, so a
    /// request never waits for it and the game loop never shares a lock with it.
    pub(super) fn get(&self, facet: u8) -> FacetMap {
        if facet == 0 || facet > LAST_FACET {
            return FacetMap::Missing;
        }
        let mut maps = self.maps.lock().unwrap();
        if let Some(map) = maps.get(&facet) {
            return map.clone();
        }
        maps.insert(facet, FacetMap::Building);
        let (slot, dir) = (self.maps.clone(), self.data_dir.clone());
        thread::spawn(move || {
            let drawn = match (MapData::open_facet(&dir, facet), RadarCol::open(&dir)) {
                (Ok(mut map), Ok(radar)) => {
                    FacetMap::Ready(Arc::new(render_worldmap(&mut map, &radar, WORLDMAP_STEP)))
                }
                _ => FacetMap::Missing,
            };
            slot.lock().unwrap().insert(facet, drawn);
        });
        FacetMap::Building
    }
}

/// The `facet` of `/worldmap.png?facet=N`; anything unreadable is Felucca.
pub(super) fn requested_facet(raw_url: &str) -> u8 {
    raw_url
        .split_once('?')
        .and_then(|(_, query)| {
            query
                .split('&')
                .find_map(|pair| pair.strip_prefix("facet="))
        })
        .and_then(|value| value.parse().ok())
        .unwrap_or(0)
}

/// `/itemmap.png?facet=&x1=&y1=&x2=&y2=&w=&h=`: the picture on a map item.
pub(super) fn item_map_png(data_dir: &Path, raw_url: &str) -> Option<Vec<u8>> {
    let (_, query) = raw_url.split_once('?')?;
    let get = |name: &str| -> Option<u32> {
        query
            .split('&')
            .filter_map(|pair| pair.split_once('='))
            .find(|(key, _)| *key == name)
            .and_then(|(_, value)| value.parse::<u16>().ok())
            .map(u32::from)
    };
    let size = |name| get(name).filter(|n| (1..=1024).contains(n));
    let bounds = (get("x1")?, get("y1")?, get("x2")?, get("y2")?);
    let facet = get("facet")?.try_into().ok()?;
    Some(anima_assets::item_map(data_dir, facet, bounds, size("w")?, size("h")?)?.to_png())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_facet_comes_from_the_query() {
        assert_eq!(requested_facet("/worldmap.png?v=2"), 0);
        assert_eq!(requested_facet("/worldmap.png?v=2&facet=3"), 3);
        assert_eq!(requested_facet("/worldmap.png?facet=999"), 0);
    }

    #[test]
    fn a_missing_map_is_reported_and_unknown_facets_start_nothing() {
        let maps = FacetMaps::new(PathBuf::from("/nonexistent"));
        assert!(matches!(maps.get(9), FacetMap::Missing));
        assert!(maps.maps.lock().unwrap().is_empty());
        for _ in 0..200 {
            if matches!(maps.get(2), FacetMap::Missing) {
                return;
            }
            thread::sleep(std::time::Duration::from_millis(5));
        }
        panic!("the missing facet was never reported");
    }
}
