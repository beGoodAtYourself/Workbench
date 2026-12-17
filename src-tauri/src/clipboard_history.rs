use crate::{
    files::{Fault, Result},
    native::Clipboard,
};
use serde::Serialize;
use std::collections::VecDeque;

const CAPACITY: usize = 20;
const LIMIT: usize = 1024 * 1024;

#[derive(Serialize)]
pub struct Summary {
    id: u64,
    preview: String,
    truncated: bool,
}

#[derive(Default)]
pub struct History {
    entries: VecDeque<(u64, Clipboard)>,
    sequence: u32,
    next_id: u64,
}

/// 只转换允许保留的片段，避免从系统复制超大文本到应用内存。
pub fn decode(units: &[u16]) -> Clipboard {
    let mut text = String::with_capacity(4096);
    let mut truncated = false;
    for c in char::decode_utf16(units.iter().copied().take_while(|c| *c != 0)) {
        let c = c.unwrap_or(char::REPLACEMENT_CHARACTER);
        if text.len() + c.len_utf8() > LIMIT {
            truncated = true;
            break;
        }
        text.push(c);
    }
    Clipboard {
        status: if text.is_empty() { "empty" } else { "text" }.into(),
        text,
        truncated,
    }
}

impl History {
    pub fn record(&mut self, sequence: u32, result: Result<Clipboard>) {
        let Ok(mut clip) = result else {
            return;
        };
        if sequence != 0 && sequence == self.sequence {
            return;
        }
        self.sequence = sequence;
        if clip.status != "text" || clip.text.is_empty() {
            return;
        }
        if self.entries.front().is_some_and(|(_, previous)| {
            previous.text == clip.text && previous.truncated == clip.truncated
        }) {
            return;
        }
        if self.entries.len() == CAPACITY {
            self.entries.pop_back();
        }
        self.next_id += 1;
        clip.text.shrink_to_fit();
        self.entries.push_front((self.next_id, clip));
    }

    pub fn summaries(&self) -> Vec<Summary> {
        self.entries
            .iter()
            .map(|(id, clip)| Summary {
                id: *id,
                preview: clip.text.chars().take(96).collect(),
                truncated: clip.truncated,
            })
            .collect()
    }

    pub fn read(&self, id: u64) -> Result<Clipboard> {
        self.entries
            .iter()
            .find(|(key, _)| *key == id)
            .map(|(_, clip)| clip.clone())
            .ok_or_else(|| Fault::new("clip-expired", "该记录已移出最近 20 条历史。"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn clip(value: &str) -> Clipboard {
        decode(&value.encode_utf16().collect::<Vec<_>>())
    }

    #[test]
    fn latest_twenty_only_without_refresh_duplicates_or_invalid_entries() {
        let mut history = History::default();
        assert!(history.summaries().is_empty());
        history.record(1, Ok(clip("1")));
        history.record(1, Ok(clip("过期通知")));
        history.record(2, Ok(clip("1")));
        history.record(3, Ok(clip("")));
        history.record(
            4,
            Ok(Clipboard {
                status: "unsupported".into(),
                text: String::new(),
                truncated: false,
            }),
        );
        history.record(5, Err(Fault::new("clipboard", "繁忙")));
        assert_eq!(history.summaries().len(), 1);
        for i in 2..=20 {
            history.record(i + 5, Ok(clip(&i.to_string())));
        }
        assert_eq!(history.summaries().len(), 20);
        history.record(26, Ok(clip("21")));
        let items = history.summaries();
        assert_eq!(items.len(), 20);
        assert_eq!(items[0].preview, "21");
        assert_eq!(items[19].preview, "2");
        assert!(history.read(1).is_err());
        history.record(27, Ok(clip("2")));
        assert_eq!(history.read(items[0].id).unwrap().text, "21");
        assert_eq!(history.summaries()[0].preview, "2");
        assert!(history.read(items[19].id).is_err());
    }

    #[test]
    fn full_history_is_bounded_and_truncates_at_character_boundaries() {
        let mut history = History::default();
        for i in 1..=21 {
            let text = format!("{i:02}{}中😀", "x".repeat(LIMIT - 5));
            history.record(i, Ok(clip(&text)));
        }
        let items = history.summaries();
        let newest = history.read(items[0].id).unwrap();
        assert!(newest.truncated);
        assert!(newest.text.ends_with('中'));
        assert_eq!(newest.text.len(), LIMIT);
        assert_eq!(items[0].preview.len(), 96);
        assert_eq!(
            history
                .entries
                .iter()
                .map(|(_, c)| c.text.len())
                .sum::<usize>(),
            20 * LIMIT
        );
        assert!(!clip("😀\0后续").truncated);
        assert_eq!(clip("😀\0后续").text, "😀");
    }
}
