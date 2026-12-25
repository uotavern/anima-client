//! `Skills.idx` + `skills.mul` — skill names and the HasAction flag.
//!
//! ClassicUO `SkillsLoader`: each idx entry points at a mul record whose first
//! byte is HasAction (nonzero = the skill has a "use" verb) and the rest is a
//! NUL-trimmed ASCII name. Ids are the encounter order of valid records
//! (`count++` only when `Length > 0`), which is what the 0x3A packet uses.

use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;

#[derive(Debug, Clone)]
pub struct SkillInfo {
    pub id: u16,
    pub name: String,
    pub has_action: bool,
}

#[derive(Debug, Clone, Default)]
pub struct Skills {
    pub entries: Vec<SkillInfo>,
    /// `skillgrp.mul`: group names, and the group of each skill by id.
    pub groups: SkillGroups,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct SkillGroups {
    pub names: Vec<String>,
    pub of: Vec<u32>,
}

impl Skills {
    pub fn open(resource_dir: impl AsRef<Path>) -> std::io::Result<Skills> {
        let dir = resource_dir.as_ref();
        let idx = std::fs::read(dir.join("Skills.idx"))
            .or_else(|_| std::fs::read(dir.join("skills.idx")))?;
        let mut mul =
            File::open(dir.join("skills.mul")).or_else(|_| File::open(dir.join("Skills.mul")))?;
        Ok(Skills {
            entries: parse_skills(&idx, &mut mul),
            // Optional: without it the renderer has its own default groups.
            groups: std::fs::read(dir.join("skillgrp.mul"))
                .ok()
                .and_then(|bytes| parse_skill_groups(&bytes))
                .unwrap_or_default(),
        })
    }

    pub fn get(&self, id: u16) -> Option<&SkillInfo> {
        self.entries.iter().find(|s| s.id == id)
    }

    /// Compact JSON array for `GET /skillinfo.json`.
    pub fn to_json(&self) -> String {
        let mut out = String::from("[");
        for (i, s) in self.entries.iter().enumerate() {
            if i > 0 {
                out.push(',');
            }
            let quoted = |text: &str| text.replace('\\', "\\\\").replace('"', "\\\"");
            out.push_str(&format!(
                "{{\"id\":{},\"name\":\"{}\",\"use\":{}",
                s.id,
                quoted(&s.name),
                s.has_action
            ));
            let group = self.groups.of.get(s.id as usize);
            if let Some((at, name)) =
                group.and_then(|&at| Some((at, self.groups.names.get(at as usize)?)))
            {
                out.push_str(&format!(",\"gi\":{at},\"group\":\"{}\"", quoted(name)));
            }
            out.push('}');
        }
        out.push(']');
        out
    }
}

/// ClassicUO `SkillsGroupManager.LoadMULFile`: a count (preceded by -1 when names
/// are UTF-16), `count - 1` names of 17 characters, then each skill's group.
/// Group 0 is not named in the file; it is always "Miscellaneous".
pub fn parse_skill_groups(bytes: &[u8]) -> Option<SkillGroups> {
    let int = |at: usize| Some(i32::from_le_bytes(bytes.get(at..at + 4)?.try_into().ok()?));
    let wide = int(0)? == -1;
    let (start, unit) = if wide { (8, 2) } else { (4, 1) };
    let count = usize::try_from(int(start - 4)?)
        .ok()
        .filter(|n| (1..=64).contains(n))?;
    let size = 17 * unit;
    let mut names = vec!["Miscellaneous".to_string()];
    for i in 0..count - 1 {
        let raw = bytes.get(start + i * size..start + (i + 1) * size)?;
        let name: String = raw
            .chunks(unit)
            .map(|c| u16::from_le_bytes([c[0], c.get(1).copied().unwrap_or(0)]))
            .take_while(|&c| c != 0)
            .map(|c| char::from_u32(c.into()).unwrap_or('?'))
            .filter(|c| !c.is_control())
            .collect();
        names.push(name);
    }
    let of = bytes[start + (count - 1) * size..]
        .chunks_exact(4)
        .map(|c| u32::from_le_bytes([c[0], c[1], c[2], c[3]]))
        .collect();
    Some(SkillGroups { names, of })
}

fn parse_skills(idx: &[u8], mul: &mut File) -> Vec<SkillInfo> {
    let mut entries = Vec::new();
    let mut id = 0u16;
    let mut i = 0usize;
    while i + 8 <= idx.len() {
        let pos = u32::from_le_bytes([idx[i], idx[i + 1], idx[i + 2], idx[i + 3]]);
        let len = u32::from_le_bytes([idx[i + 4], idx[i + 5], idx[i + 6], idx[i + 7]]);
        i += 12; // idx records are 12 bytes (pos, len, extra)
        if pos == 0xFFFF_FFFF || len == 0 || len == 0xFFFF_FFFF {
            // Hole: ClassicUO `count++` only runs for `Length > 0`, so we
            // skip without consuming an id. A 1-byte record is HasAction
            // with an empty name and still consumes an id.
            continue;
        }
        if mul.seek(SeekFrom::Start(pos as u64)).is_err() {
            continue;
        }
        let mut buf = vec![0u8; len as usize];
        if mul.read_exact(&mut buf).is_err() {
            continue;
        }
        let has_action = buf[0] != 0;
        let name = std::str::from_utf8(&buf[1..])
            .unwrap_or("")
            .trim_end_matches('\0')
            .trim()
            .to_string();
        entries.push(SkillInfo {
            id,
            name,
            has_action,
        });
        id += 1;
    }
    entries
}

/// Parse from in-memory idx + mul bytes (tests).
pub fn parse_skills_bytes(idx: &[u8], mul: &[u8]) -> Vec<SkillInfo> {
    let mut entries = Vec::new();
    let mut id = 0u16;
    let mut i = 0usize;
    while i + 8 <= idx.len() {
        let pos = u32::from_le_bytes([idx[i], idx[i + 1], idx[i + 2], idx[i + 3]]);
        let len = u32::from_le_bytes([idx[i + 4], idx[i + 5], idx[i + 6], idx[i + 7]]);
        i += 12;
        if pos == 0xFFFF_FFFF || len == 0 || len == 0xFFFF_FFFF {
            continue;
        }
        let start = pos as usize;
        let end = start + len as usize;
        if end > mul.len() {
            continue;
        }
        let buf = &mul[start..end];
        let has_action = buf[0] != 0;
        let name = std::str::from_utf8(&buf[1..])
            .unwrap_or("")
            .trim_end_matches('\0')
            .trim()
            .to_string();
        entries.push(SkillInfo {
            id,
            name,
            has_action,
        });
        id += 1;
    }
    entries
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_skills_reads_has_action_and_name() {
        // Two idx records: Alchemy (no use), Anatomy (HasAction).
        let mut mul = Vec::new();
        mul.push(0);
        mul.extend_from_slice(b"Alchemy\0");
        let alchemy_len = mul.len() as u32;
        let anatomy_pos = mul.len() as u32;
        mul.push(1);
        mul.extend_from_slice(b"Anatomy");
        let anatomy_len = (mul.len() as u32) - anatomy_pos;

        let mut idx = Vec::new();
        idx.extend_from_slice(&0u32.to_le_bytes());
        idx.extend_from_slice(&alchemy_len.to_le_bytes());
        idx.extend_from_slice(&0u32.to_le_bytes());
        idx.extend_from_slice(&anatomy_pos.to_le_bytes());
        idx.extend_from_slice(&anatomy_len.to_le_bytes());
        idx.extend_from_slice(&0u32.to_le_bytes());

        let entries = parse_skills_bytes(&idx, &mul);
        assert_eq!(entries.len(), 2);
        assert_eq!(entries[0].id, 0);
        assert_eq!(entries[0].name, "Alchemy");
        assert!(!entries[0].has_action);
        assert_eq!(entries[1].id, 1);
        assert_eq!(entries[1].name, "Anatomy");
        assert!(entries[1].has_action);
        let json = Skills {
            entries,
            groups: SkillGroups {
                names: vec!["Miscellaneous".into(), "Combat".into()],
                of: vec![1],
            },
        }
        .to_json();
        assert!(json.contains("\"use\":false,\"gi\":1,\"group\":\"Combat\"}"));
        assert!(json.contains("\"name\":\"Alchemy\""));
        assert!(json.contains("\"use\":true"));
    }

    #[test]
    fn skill_groups_read_both_name_widths_and_refuse_short_files() {
        for wide in [false, true] {
            let mut file = Vec::new();
            if wide {
                file.extend_from_slice(&(-1i32).to_le_bytes());
            }
            file.extend_from_slice(&2i32.to_le_bytes());
            for i in 0..17 {
                file.push(*b"Combat".get(i).unwrap_or(&0));
                if wide {
                    file.push(0);
                }
            }
            for group in [1u32, 0, 1] {
                file.extend_from_slice(&group.to_le_bytes());
            }
            let groups = parse_skill_groups(&file).unwrap();
            assert_eq!(groups.names, ["Miscellaneous", "Combat"]);
            assert_eq!(groups.of, [1, 0, 1]);
            assert_eq!(parse_skill_groups(&file[..12]), None);
        }
    }

    #[test]
    fn parse_skills_empty_name_still_consumes_an_id() {
        // ClassicUO count++ for every Length > 0 record, empty name included.
        let mut mul = Vec::new();
        mul.push(0);
        mul.extend_from_slice(b"Alchemy\0");
        let alchemy_len = mul.len() as u32;
        let hole_pos = mul.len() as u32;
        mul.push(0); // HasAction + empty name
        let hole_len = 1u32;
        let anatomy_pos = mul.len() as u32;
        mul.push(1);
        mul.extend_from_slice(b"Anatomy");
        let anatomy_len = (mul.len() as u32) - anatomy_pos;

        let mut idx = Vec::new();
        for (pos, len) in [
            (0u32, alchemy_len),
            (hole_pos, hole_len),
            (anatomy_pos, anatomy_len),
        ] {
            idx.extend_from_slice(&pos.to_le_bytes());
            idx.extend_from_slice(&len.to_le_bytes());
            idx.extend_from_slice(&0u32.to_le_bytes());
        }
        let entries = parse_skills_bytes(&idx, &mul);
        assert_eq!(entries.len(), 3);
        assert_eq!(entries[1].id, 1);
        assert!(entries[1].name.is_empty());
        assert_eq!(entries[2].id, 2);
        assert_eq!(entries[2].name, "Anatomy");
    }

    #[test]
    #[ignore] // needs ~/dev/uo/uo-resource
    fn real_skills_mul_starts_with_alchemy() {
        let dir = format!("{}/dev/uo/uo-resource", std::env::var("HOME").unwrap());
        let s = Skills::open(&dir).expect("skills.mul");
        assert!(
            s.entries.len() >= 50,
            "expected a full skill table, got {}",
            s.entries.len()
        );
        assert_eq!(s.entries[0].id, 0);
        assert_eq!(s.entries[0].name, "Alchemy");
        assert_eq!(s.get(1).map(|e| e.name.as_str()), Some("Anatomy"));
        assert!(s.get(1).is_some_and(|e| e.has_action));
    }
}
