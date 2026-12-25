//! `fonts.mul` (ASCII) + `unifont*.mul` (Unicode). ClassicUO `FontsLoader`.
//!
//! ASCII: up to ~10 fonts, each a header byte then 224 glyphs (codes 32..255)
//! of `width, height, unk` + `width*height` little-endian ARGB1555 pixels.
//! Unicode: a 0x10000-entry little-endian lookup table of file offsets; each
//! glyph is `xoff, yoff, w, h` (i8) then 1-bit packed rows.

use std::path::Path;

use crate::art::Image;

/// One ASCII font's glyphs, indexed by `ch.wrapping_sub(32)` for printable
/// characters (ClassicUO walks 224 slots starting at space).
pub struct AsciiFont {
    pub glyphs: Vec<Option<Image>>,
}

pub struct UnicodeFont {
    data: Vec<u8>,
}

pub struct Fonts {
    pub ascii: Vec<AsciiFont>,
    unicode: Vec<Option<UnicodeFont>>,
}

impl Fonts {
    pub fn open(resource_dir: impl AsRef<Path>) -> std::io::Result<Self> {
        let dir = resource_dir.as_ref();
        let ascii = parse_ascii(&std::fs::read(dir.join("fonts.mul"))?);
        let mut unicode = Vec::with_capacity(20);
        for i in 0..20 {
            let name = if i == 0 {
                "unifont.mul".to_string()
            } else {
                format!("unifont{i}.mul")
            };
            unicode.push(
                std::fs::read(dir.join(&name))
                    .ok()
                    .map(|data| UnicodeFont { data }),
            );
        }
        if unicode.get(1).is_some_and(|u| u.is_none()) {
            unicode[1] = unicode.first().cloned().flatten();
        }
        Ok(Self { ascii, unicode })
    }

    pub fn ascii_glyph(&self, font: usize, ch: u8) -> Option<&Image> {
        let slot = ch.saturating_sub(32) as usize;
        self.ascii.get(font)?.glyphs.get(slot)?.as_ref()
    }

    pub fn unicode_glyph(&self, font: usize, ch: u32) -> Option<Image> {
        Some(self.unicode.get(font)?.as_ref()?.glyph(ch)?.image)
    }

    /// Rasterize `text` with the given font. Unicode fonts are used when
    /// `unicode` is true (ClassicUO's overhead/journal path); ASCII otherwise.
    /// Lines longer than `max_width` pixels (0 = no limit) break at a space and
    /// are centered under each other. Caps at 300 characters so a runaway
    /// journal line cannot allocate a megapixel strip.
    pub fn render_text(
        &self,
        font: usize,
        unicode: bool,
        text: &str,
        max_width: u32,
    ) -> Option<Image> {
        let glyph = |ch: char| -> Option<Glyph> {
            if ch.is_whitespace() {
                return Some(Glyph::space());
            }
            if unicode {
                return self.unicode.get(font)?.as_ref()?.glyph(ch as u32);
            }
            let image = self.ascii_glyph(font, u8::try_from(ch).ok()?)?.clone();
            Some(Glyph { x: 0, y: 0, image })
        };
        let glyphs: Vec<Glyph> = text.chars().take(300).filter_map(glyph).collect();
        let lines = break_lines(&glyphs, max_width);
        let width = lines.iter().map(|l| line_width(l)).max()?.max(1);
        // ClassicUO's line height: 14, more only for a taller glyph.
        let bottom = |g: &Glyph| g.y + g.image.height;
        let tallest = glyphs.iter().map(bottom).max()?;
        let pitch = tallest.max(if unicode { 14 } else { 1 });
        let height = pitch * (lines.len() as u32 - 1) + tallest.max(1);
        let mut rgba = vec![0u8; (width * height * 4) as usize];
        for (row, line) in lines.iter().enumerate() {
            let mut x = (width - line_width(line)) / 2;
            for g in *line {
                let top = row as u32 * pitch
                    + if unicode {
                        g.y
                    } else {
                        tallest - g.image.height // the ASCII fonts share a bottom edge
                    };
                for yy in 0..g.image.height {
                    for xx in 0..g.image.width {
                        let si = ((yy * g.image.width + xx) * 4) as usize;
                        if g.image.rgba.get(si + 3).copied().unwrap_or(0) == 0 {
                            continue;
                        }
                        let di = (((top + yy) * width + x + g.x + xx) * 4) as usize;
                        rgba[di..di + 4].copy_from_slice(&g.image.rgba[si..si + 4]);
                    }
                }
                x += g.advance();
            }
        }
        Some(Image {
            width,
            height,
            rgba,
        })
    }
}

/// One character and where its picture sits: `y` down from the top of the line,
/// which is what puts the tail of a "p" below the baseline.
struct Glyph {
    x: u32,
    y: u32,
    image: Image,
}

impl Glyph {
    /// ClassicUO `UNICODE_SPACE_WIDTH`, less the pixel every glyph is followed by.
    fn space() -> Self {
        let image = Image {
            width: 7,
            height: 0,
            rgba: Vec::new(),
        };
        Glyph { x: 0, y: 0, image }
    }
    fn is_space(&self) -> bool {
        self.image.height == 0
    }
    fn advance(&self) -> u32 {
        self.x + self.image.width + 1
    }
}

fn line_width(line: &[Glyph]) -> u32 {
    let sum: u32 = line.iter().map(Glyph::advance).sum();
    sum.saturating_sub(1)
}

/// Break before the word that would pass `max_width`; a single longer word is
/// cut where it has to be. The space a line breaks at belongs to neither line.
fn break_lines(glyphs: &[Glyph], max_width: u32) -> Vec<&[Glyph]> {
    let mut lines = Vec::new();
    let mut start = 0;
    while start < glyphs.len() {
        let (mut end, mut width, mut space) = (start, 0, None);
        while end < glyphs.len() {
            let g = &glyphs[end];
            width += g.advance();
            if g.is_space() {
                space = Some(end);
            } else if max_width > 0 && width - 1 > max_width && end > start {
                break;
            }
            end += 1;
        }
        if end == glyphs.len() {
            lines.push(&glyphs[start..]);
            break;
        }
        let cut = space.filter(|&s| s > start).unwrap_or(end);
        lines.push(&glyphs[start..cut]);
        start = cut;
        while start < glyphs.len() && glyphs[start].is_space() {
            start += 1;
        }
    }
    lines
}

impl Clone for UnicodeFont {
    fn clone(&self) -> Self {
        Self {
            data: self.data.clone(),
        }
    }
}

fn parse_ascii(data: &[u8]) -> Vec<AsciiFont> {
    let mut fonts = Vec::new();
    let mut p = 0usize;
    while p < data.len() {
        p += 1; // per-font header byte
        let mut glyphs = Vec::with_capacity(224);
        let mut ok = true;
        for _ in 0..224 {
            if p + 3 > data.len() {
                ok = false;
                break;
            }
            let w = data[p] as usize;
            let h = data[p + 1] as usize;
            p += 3;
            let n = w.saturating_mul(h).saturating_mul(2);
            if p + n > data.len() {
                ok = false;
                break;
            }
            glyphs.push(if w == 0 || h == 0 {
                None
            } else {
                Some(decode_ascii_glyph(w, h, &data[p..p + n]))
            });
            p += n;
        }
        if !ok {
            break;
        }
        fonts.push(AsciiFont { glyphs });
    }
    fonts
}

fn decode_ascii_glyph(w: usize, h: usize, px: &[u8]) -> Image {
    let mut rgba = vec![0u8; w * h * 4];
    for i in 0..w * h {
        let c = u16::from_le_bytes([px[i * 2], px[i * 2 + 1]]);
        let pix = argb1555(c);
        rgba[i * 4..i * 4 + 4].copy_from_slice(&pix);
    }
    Image {
        width: w as u32,
        height: h as u32,
        rgba,
    }
}

fn argb1555(c: u16) -> [u8; 4] {
    if c == 0 {
        return [0, 0, 0, 0];
    }
    let r = ((c >> 10) & 0x1F) as u8;
    let g = ((c >> 5) & 0x1F) as u8;
    let b = (c & 0x1F) as u8;
    [
        (r << 3) | (r >> 2),
        (g << 3) | (g >> 2),
        (b << 3) | (b >> 2),
        255,
    ]
}

impl UnicodeFont {
    fn glyph(&self, ch: u32) -> Option<Glyph> {
        let index = ch as usize;
        if index >= 0x10000 {
            return None;
        }
        let look = index * 4;
        let data = &self.data;
        if look + 4 > data.len() {
            return None;
        }
        let lookup =
            i32::from_le_bytes([data[look], data[look + 1], data[look + 2], data[look + 3]]);
        if lookup <= 0 {
            return None;
        }
        let p = lookup as usize;
        if p + 4 > data.len() {
            return None;
        }
        let w = data[p + 2] as i8 as i32;
        let h = data[p + 3] as i8 as i32;
        if w <= 0 || h <= 0 {
            return None;
        }
        let row_bytes = ((w as usize - 1) / 8) + 1;
        let bytes = row_bytes * h as usize;
        let src = data.get(p + 4..p + 4 + bytes)?;
        let mut rgba = vec![0u8; w as usize * h as usize * 4];
        for y in 0..h as usize {
            for x in 0..w as usize {
                let byte = src[y * row_bytes + x / 8];
                let bit = 7 - (x % 8);
                if byte & (1 << bit) != 0 {
                    let o = (y * w as usize + x) * 4;
                    rgba[o..o + 4].copy_from_slice(&[255, 255, 255, 255]);
                }
            }
        }
        Some(Glyph {
            x: (data[p] as i8).max(0) as u32,
            y: (data[p + 1] as i8).max(0) as u32,
            image: Image {
                width: w as u32,
                height: h as u32,
                rgba,
            },
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ascii_empty_file_yields_no_fonts() {
        assert!(parse_ascii(&[]).is_empty());
    }

    #[test]
    fn ascii_one_space_glyph() {
        // header + 224 glyphs of 0×0 (3 bytes each) = 1 + 672.
        let mut buf = vec![0u8; 1 + 224 * 3];
        buf[0] = 0; // font header
                    // first glyph (space): 1×1 black pixel
        buf[1] = 1;
        buf[2] = 1;
        buf[3] = 0;
        // insert 2 pixel bytes after the first header — rebuild a tiny valid font
        // instead: one font, one 1×1 glyph, 223 empty 0×0 glyphs.
        let mut buf = vec![0u8]; // font header
        buf.extend_from_slice(&[1, 1, 0, 0, 0]); // 1×1, unk, pixel 0
        for _ in 1..224 {
            buf.extend_from_slice(&[0, 0, 0]);
        }
        let fonts = parse_ascii(&buf);
        assert_eq!(fonts.len(), 1);
        assert!(fonts[0].glyphs[0].is_some());
        assert_eq!(fonts[0].glyphs[0].as_ref().unwrap().width, 1);
    }

    /// A unicode font of solid 4-wide boxes: "a" 6 tall from row 4, "p" the same
    /// but starting lower.
    fn boxes() -> Fonts {
        let mut data = vec![0u8; 0x200 * 4];
        for (ch, y) in [(b'a', 4u8), (b'p', 6)] {
            let at = data.len() as i32;
            data[ch as usize * 4..][..4].copy_from_slice(&at.to_le_bytes());
            data.extend_from_slice(&[0, y, 4, 6]);
            data.extend_from_slice(&[0xF0; 6]);
        }
        Fonts {
            ascii: Vec::new(),
            unicode: vec![Some(UnicodeFont { data })],
        }
    }

    #[test]
    fn a_glyph_keeps_its_height_on_the_line() {
        let img = boxes().render_text(0, true, "ap", 0).unwrap();
        assert_eq!((img.width, img.height), (9, 12));
        let inked = |x: u32, y: u32| img.rgba[((y * img.width + x) * 4 + 3) as usize] != 0;
        assert!(inked(0, 4) && !inked(0, 10), "a stands on the baseline");
        assert!(!inked(5, 4) && inked(5, 11), "p hangs below it");
    }

    #[test]
    fn long_text_breaks_at_spaces_and_an_endless_word_anywhere() {
        let size = |text: &str, max| {
            let img = boxes().render_text(0, true, text, max).unwrap();
            (img.width, img.height)
        };
        assert_eq!(size("aa aa", 0), (27, 10), "one line, an 8-pixel space");
        assert_eq!(size("aa aa", 20), (9, 24), "two lines, 14 apart");
        assert_eq!(size("aaaaaa", 20), (19, 24), "4 + 2 letters");
        assert!(boxes().render_text(0, true, "", 20).is_none());
    }
}
