//! Synced lyrics inside music files (the ID3 "SYLT" frame), turned into LRC text.
//!
//! lofty can parse these too, but it gives up on the whole frame when a UTF-16 line has no byte order mark
//! or the language is blank, which taggers do write.

/// A line longer than this means the line breaks in the file weren't there to separate lines.
const MAX_LINE_CHARS: usize = 200;

/// Reads one frame. `frame_ms` is the length of an MPEG frame, for files that count time in those.
/// Gives nothing when the frame isn't words, such as chords, or can't be read.
pub fn to_lrc(data: &[u8], frame_ms: Option<f64>) -> Option<String> {
    let (&[encoding, _, _, _, unit, content], rest) = data.split_first_chunk::<6>()?;
    // Other, lyrics and transcription. The rest are chords, events, links and so on.
    if content > 2 {
        return None;
    }
    let unit_ms = match unit {
        1 => frame_ms?,
        2 => 1.0,
        _ => return None,
    };

    let mut reader = Reader { rest, encoding, big_endian: encoding == 2 };
    reader.text()?; // A description
    let mut parts = Vec::new();
    // A damaged end keeps the lines before it
    while let Some(text) = reader.text() {
        let Some((time, rest)) = reader.rest.split_first_chunk::<4>() else { break };
        reader.rest = rest;
        parts.push(((f64::from(u32::from_be_bytes(*time)) * unit_ms).round() as u64, text));
    }

    let lines = into_lines(parts);
    if lines.iter().all(|(_, text)| text.is_empty()) {
        return None;
    }
    let timed = lines.iter().any(|(ms, _)| *ms > 0);
    let lines: Vec<String> = lines
        .into_iter()
        .map(|(ms, text)| match timed {
            true => format!("[{}]{text}", clock(ms)),
            false => text,
        })
        .collect();
    Some(lines.join("\n"))
}

/// A part is a whole line, or a word or syllable when line breaks show where the lines are.
/// Lines sung in several parts keep the time of each, written before it as `<mm:ss.mmm>`.
fn into_lines(parts: Vec<(u64, String)>) -> Vec<(u64, String)> {
    let tidy = |text: &str| text.split_whitespace().collect::<Vec<_>>().join(" ");
    if parts.iter().any(|(_, text)| text.contains(['\n', '\r'])) {
        let mut lines: Vec<Vec<(u64, &str)>> = vec![Vec::new()];
        for (ms, text) in &parts {
            for (i, piece) in text.split(['\n', '\r']).enumerate() {
                if i > 0 {
                    lines.push(Vec::new());
                }
                if let Some(line) = lines.last_mut() {
                    // The line starts with its first word, not with the break before it
                    if line.iter().all(|(_, text)| text.trim().is_empty()) {
                        line.clear();
                    }
                    line.push((*ms, piece));
                }
            }
        }
        lines.retain(|line| line.iter().any(|(_, text)| !text.trim().is_empty()));
        if lines.iter().all(|line| line.iter().map(|(_, text)| text.chars().count()).sum::<usize>() <= MAX_LINE_CHARS) {
            return lines
                .into_iter()
                .map(|line| {
                    let start = line[0].0;
                    let several = line.iter().any(|(ms, text)| *ms != start && !text.trim().is_empty());
                    let text: String = line
                        .iter()
                        .map(|(ms, text)| match several && !text.trim().is_empty() {
                            true => format!("<{}>{text}", clock(*ms)),
                            false => (*text).to_string(),
                        })
                        .collect();
                    (start, tidy(&text))
                })
                .collect();
        }
    }
    // An empty part is a pause
    parts.into_iter().map(|(ms, text)| (ms, tidy(&text))).collect()
}

fn clock(ms: u64) -> String {
    format!("{:02}:{:02}.{:03}", ms / 60_000, ms / 1000 % 60, ms % 1000)
}

struct Reader<'a> {
    rest: &'a [u8],
    encoding: u8,
    big_endian: bool,
}

impl Reader<'_> {
    /// The text up to the next zero character.
    fn text(&mut self) -> Option<String> {
        if !matches!(self.encoding, 1 | 2) {
            let end = self.rest.iter().position(|b| *b == 0)?;
            let text = crate::library::decode_text(&self.rest[..end]);
            self.rest = &self.rest[end + 1..];
            return Some(text);
        }
        let end = self.rest.chunks_exact(2).position(|c| c == [0, 0])? * 2;
        let mut bytes = &self.rest[..end];
        self.rest = &self.rest[end + 2..];
        // Often only the first text says which byte order the file uses
        if let [a @ (0xFF | 0xFE), b @ (0xFF | 0xFE), text @ ..] = bytes
            && a != b
        {
            self.big_endian = *a == 0xFE;
            bytes = text;
        }
        let units: Vec<u16> = bytes
            .chunks_exact(2)
            .map(|c| if self.big_endian { u16::from_be_bytes([c[0], c[1]]) } else { u16::from_le_bytes([c[0], c[1]]) })
            .collect();
        Some(String::from_utf16_lossy(&units))
    }
}

#[cfg(test)]
mod tests {
    use super::to_lrc;

    fn frame(encoding: u8, unit: u8, content: u8, parts: &[(&[u8], u32)]) -> Vec<u8> {
        let end: &[u8] = if matches!(encoding, 1 | 2) { &[0, 0] } else { &[0] };
        // Taggers leave the language blank too
        let mut data = vec![encoding, 0, 0, 0, unit, content];
        data.extend(end);
        for (text, time) in parts {
            data.extend(*text);
            data.extend(end);
            data.extend(time.to_be_bytes());
        }
        data
    }

    fn utf16(text: &str, big_endian: bool) -> Vec<u8> {
        text.encode_utf16().flat_map(|u| if big_endian { u.to_be_bytes() } else { u.to_le_bytes() }).collect()
    }

    #[test]
    fn reads_whole_lines_and_pauses() {
        let data = frame(3, 2, 1, &[("Olá".as_bytes(), 1_500), (b"", 61_002), (b"Bye", 6_000_000)]);
        assert_eq!(to_lrc(&data, None).unwrap(), "[00:01.500]Olá\n[01:01.002]\n[100:00.000]Bye");
    }

    #[test]
    fn joins_words_into_lines() {
        // The break can come before a line, after it, or on its own
        let before = frame(0, 2, 1, &[(b"Stran", 0), (b"gers", 10), (b" in", 20), (b"\nthe", 30), (b" night", 40)]);
        let after = frame(0, 2, 1, &[(b"Stran", 0), (b"gers", 10), (b" in\r\n", 20), (b"the ", 30), (b"night\n", 40)]);
        let alone = frame(0, 2, 1, &[(b"Stran", 0), (b"gers in", 10), (b"\n", 25), (b"the night", 30)]);
        let words = "[00:00.000]<00:00.000>Stran<00:00.010>gers<00:00.020> in\n[00:00.030]<00:00.030>the";
        assert_eq!(to_lrc(&before, None).unwrap(), format!("{words}<00:00.040> night"));
        assert_eq!(to_lrc(&after, None).unwrap(), format!("{words} <00:00.040>night"));
        assert_eq!(to_lrc(&alone, None).unwrap(), "[00:00.000]<00:00.000>Stran<00:00.010>gers in\n[00:00.030]the night");
    }

    #[test]
    fn one_stray_line_break_does_not_join_the_song() {
        let line = "x".repeat(90);
        let data = frame(0, 2, 1, &[(line.as_bytes(), 1), (b"a\nb", 2), (line.as_bytes(), 3), (line.as_bytes(), 4), (line.as_bytes(), 5)]);
        let lrc = to_lrc(&data, None).unwrap();
        assert_eq!(lrc.lines().count(), 5);
        assert!(lrc.contains("[00:00.002]a b"));
    }

    #[test]
    fn reads_utf16_with_and_without_byte_order_marks() {
        for big in [false, true] {
            let mark: &[u8] = if big { &[0xFE, 0xFF] } else { &[0xFF, 0xFE] };
            let first = [mark, &utf16("你好", big)].concat();
            let data = frame(1, 2, 1, &[(&first, 1000), (&utf16("Ā次", big), 2000)]);
            assert_eq!(to_lrc(&data, None).unwrap(), "[00:01.000]你好\n[00:02.000]Ā次");
        }
        let data = frame(2, 2, 1, &[(&utf16("次", true), 1000)]);
        assert_eq!(to_lrc(&data, None).unwrap(), "[00:01.000]次");
    }

    #[test]
    fn counts_time_in_mpeg_frames() {
        let data = frame(0, 1, 1, &[(b"Hi", 100)]);
        assert_eq!(to_lrc(&data, Some(1152.0 / 44.1)).unwrap(), "[00:02.612]Hi");
        assert_eq!(to_lrc(&data, None), None);
    }

    #[test]
    fn handles_odd_frames() {
        // No timing at all, chords, an unknown unit, no words
        assert_eq!(to_lrc(&frame(0, 2, 1, &[(b"One", 0), (b"Two", 0)]), None).unwrap(), "One\nTwo");
        assert_eq!(to_lrc(&frame(0, 2, 5, &[(b"Am", 1)]), None), None);
        assert_eq!(to_lrc(&frame(0, 9, 1, &[(b"Hi", 1)]), None), None);
        assert_eq!(to_lrc(&frame(0, 2, 1, &[(b" ", 1)]), None), None);
        // Cut off anywhere, it keeps whole lines and never panics
        for encoding in 0..5 {
            let data = frame(encoding, 2, 1, &[(b"abcd", 1), (b"efgh", 2)]);
            for end in 0..data.len() {
                to_lrc(&data[..end], None);
            }
        }
        let data = frame(0, 2, 1, &[(b"Kept", 1), (b"Lost", 2)]);
        assert_eq!(to_lrc(&data[..data.len() - 1], None).unwrap(), "[00:00.001]Kept");
    }
}
