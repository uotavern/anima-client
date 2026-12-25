//! `Multimap.rle` — the classic client's own facet bitmap (ClassicUO
//! `MultiMapLoader`). The play server's world map already rasters from
//! map+radarcol; this decoder exists so that file is not a silent gap, and so
//! `GET /multimap.png` can serve the original RLE when the file is present.

use std::path::Path;

use crate::art::Image;
use crate::hues::{rgb1555, Hues};

/// Decoded `Multimap.rle` (width×height occupancy counts, ClassicUO's first
/// pass before it hues them).
pub struct MultiMap {
    pub width: i32,
    pub height: i32,
    /// Run-length occupancy: 0 = empty, 1+ = land density.
    pub density: Vec<u8>,
}

impl MultiMap {
    /// Open `Multimap.rle` if present. Missing file → `None`, matching
    /// ClassicUO's warn-and-skip.
    pub fn open(resource_dir: impl AsRef<Path>) -> Option<Self> {
        let data = std::fs::read(resource_dir.as_ref().join("Multimap.rle")).ok()?;
        Self::parse(&data)
    }

    fn parse(data: &[u8]) -> Option<Self> {
        if data.len() < 8 {
            return None;
        }
        let w = i32::from_le_bytes([data[0], data[1], data[2], data[3]]);
        let h = i32::from_le_bytes([data[4], data[5], data[6], data[7]]);
        if w < 1 || h < 1 || w > 8192 || h > 8192 {
            return None;
        }
        let mut density = vec![0u8; (w as usize) * (h as usize)];
        let mut x = 0i32;
        let mut y = 0i32;
        let mut p = 8usize;
        while p < data.len() && y < h {
            let pic = data[p];
            p += 1;
            let size = (pic & 0x7F) as i32;
            let colored = pic & 0x80 != 0;
            for _ in 0..size {
                if colored && x >= 0 && x < w && y >= 0 && y < h {
                    let i = (y * w + x) as usize;
                    if density[i] < 0xFF {
                        density[i] = density[i].saturating_add(1);
                    }
                }
                x += 1;
                if x >= w {
                    x = 0;
                    y += 1;
                    if y >= h {
                        break;
                    }
                }
            }
        }
        Some(Self {
            width: w,
            height: h,
            density,
        })
    }

    /// Greyscale PNG-ready image: empty cells transparent, occupied cells
    /// white at density-scaled alpha. Enough to prove the file decoded; the
    /// live world map still uses radarcol.
    pub fn to_image(&self) -> Image {
        let w = self.width.max(1) as u32;
        let h = self.height.max(1) as u32;
        let mut rgba = vec![0u8; (w * h * 4) as usize];
        for (i, &d) in self.density.iter().enumerate() {
            if d == 0 {
                continue;
            }
            let a = (d as u16 * 16).min(255) as u8;
            let o = i * 4;
            rgba[o] = 220;
            rgba[o + 1] = 200;
            rgba[o + 2] = 160;
            rgba[o + 3] = a;
        }
        Image {
            width: w,
            height: h,
            rgba,
        }
    }
}

/// The picture on a map item: `bounds` (x1, y1, x2, y2 in tiles) of `facet`, drawn
/// `width`×`height`. ClassicUO crops the client's own colored `facet0N.mul`; clients
/// without that file have the brown outlines of `Multimap.rle` instead.
pub fn item_map(
    resource_dir: impl AsRef<Path>,
    facet: u8,
    bounds: (u32, u32, u32, u32),
    width: u32,
    height: u32,
) -> Option<Image> {
    let dir = resource_dir.as_ref();
    if width == 0 || height == 0 || bounds.0 >= bounds.2 || bounds.1 >= bounds.3 {
        return None;
    }
    if let Ok(data) = std::fs::read(dir.join(format!("facet{facet:02}.mul"))) {
        if let Some(image) = facet_map(&data, bounds, width, height) {
            return Some(image);
        }
    }
    let outlines = MultiMap::open(dir)?;
    Some(outlines.item_map(&Hues::open(dir).ok()?, bounds, width, height))
}

/// `facet0N.mul`: `[w:u16][h:u16]`, then per row `[bytes:u32]` and runs of
/// `[length:u8][color:u16]`. Every pixel is averaged over the tiles it covers.
fn facet_map(
    data: &[u8],
    (x1, y1, x2, y2): (u32, u32, u32, u32),
    width: u32,
    height: u32,
) -> Option<Image> {
    let word = |at: usize| Some(u16::from_le_bytes([*data.get(at)?, *data.get(at + 1)?]));
    let rows = word(2)? as u32;
    let mut sums = vec![[0u32; 4]; (width * height) as usize];
    let mut at = 4;
    // Where a tile lands; a picture larger than its bounds gives a tile several pixels.
    let span = |tile: u32, from: u32, to: u32, size: u32| {
        let (n, d) = (tile - from, to - from);
        let first = (n as u64 * size as u64 / d as u64) as u32;
        let end = ((n as u64 + 1) * size as u64).div_ceil(d as u64) as u32;
        first..end.max(first + 1).min(size)
    };
    for y in 0..rows.min(y2) {
        let bytes = word(at)? as usize | (word(at + 2)? as usize) << 16;
        at += 4;
        let row = data.get(at..at.checked_add(bytes)?)?;
        at += bytes;
        if y < y1 {
            continue;
        }
        let mut x = 0u32;
        for run in row.chunks_exact(3) {
            let end = x + run[0] as u32;
            let c = rgb1555(u16::from_le_bytes([run[1], run[2]]));
            for tile in x.max(x1)..end.min(x2) {
                for py in span(y, y1, y2, height) {
                    for px in span(tile, x1, x2, width) {
                        let sum = &mut sums[(py * width + px) as usize];
                        for i in 0..3 {
                            sum[i] += c[i] as u32;
                        }
                        sum[3] += 1;
                    }
                }
            }
            x = end;
        }
    }
    let rgba = sums
        .iter()
        .flat_map(|s| match s[3] {
            0 => [0; 4],
            n => [(s[0] / n) as u8, (s[1] / n) as u8, (s[2] / n) as u8, 255],
        })
        .collect();
    Some(Image {
        width,
        height,
        rgba,
    })
}

impl MultiMap {
    /// ClassicUO `MultiMapLoader.LoadMap`: outline cells (one per two tiles) are
    /// counted into the picture's pixels, and the fuller a pixel the darker its brown.
    fn item_map(
        &self,
        hues: &Hues,
        (x1, y1, x2, y2): (u32, u32, u32, u32),
        width: u32,
        height: u32,
    ) -> Image {
        /// The hue at the place in hues.mul that ClassicUO points its table at.
        const BROWN: u16 = 349;
        let (x1, y1, x2, y2) = (x1 / 2, y1 / 2, x2 / 2, y2 / 2);
        let (dx, dy) = ((x2 - x1).max(1), (y2 - y1).max(1));
        let mut counts = vec![0u32; (width * height) as usize];
        for y in y1..y2.min(self.height as u32) {
            for x in x1..x2.min(self.width as u32) {
                if self.density[(y * self.width as u32 + x) as usize] > 0 {
                    let (px, py) = ((x - x1) * width / dx, (y - y1) * height / dy);
                    counts[(py * width + px) as usize] += 1;
                }
            }
        }
        let most = counts.iter().copied().max().unwrap_or(0).max(1);
        let rgba = counts
            .iter()
            .flat_map(|&n| match n {
                0 => [0; 4],
                n => hues.color(BROWN, (31 * (most - n) / most) as u8),
            })
            .collect();
        Image {
            width,
            height,
            rgba,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn empty_buffer_is_none() {
        assert!(MultiMap::parse(&[]).is_none());
    }

    #[test]
    fn parses_a_one_pixel_colored_run() {
        let mut buf = Vec::new();
        buf.extend_from_slice(&1i32.to_le_bytes());
        buf.extend_from_slice(&1i32.to_le_bytes());
        buf.push(0x81); // colored run of 1
        let m = MultiMap::parse(&buf).expect("parse");
        assert_eq!(m.width, 1);
        assert_eq!(m.height, 1);
        assert_eq!(m.density[0], 1);
        let img = m.to_image();
        assert_eq!(img.width, 1);
        assert!(img.rgba[3] > 0);
    }

    /// Two rows of four tiles: red red blue blue / green green green green.
    fn facet() -> Vec<u8> {
        let mut d = vec![4, 0, 2, 0, 6, 0, 0, 0];
        d.extend([2, 0x00, 0x7C, 2, 0x1F, 0x00]);
        d.extend([3, 0, 0, 0, 4, 0xE0, 0x03]);
        d
    }

    #[test]
    fn a_map_item_shows_its_part_of_the_facet() {
        let img = facet_map(&facet(), (1, 0, 3, 2), 2, 2).unwrap();
        let px: Vec<_> = img.rgba.chunks(4).map(|p| (p[0], p[1], p[2])).collect();
        assert_eq!(px, [(255, 0, 0), (0, 0, 255), (0, 255, 0), (0, 255, 0)]);
        let small = facet_map(&facet(), (0, 0, 4, 1), 1, 1).unwrap();
        assert_eq!(small.rgba, [127, 0, 127, 255], "averaged");
        let large = facet_map(&facet(), (1, 0, 3, 1), 5, 1).unwrap();
        assert!(large.rgba.chunks(4).all(|p| p[3] == 255), "no gaps");
        let beyond = facet_map(&facet(), (0, 1, 8, 9), 2, 2).unwrap();
        assert_eq!(beyond.rgba[7], 0, "off the facet is empty");
        assert!(facet_map(&facet()[..12], (0, 0, 4, 2), 2, 2).is_none());
    }
}
