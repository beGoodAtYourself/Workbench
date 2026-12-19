use crate::{
    files::{validate_name, version, Fault, Result, Workspace},
    note_import::external,
    settings::Settings,
    text_files::path_key,
};
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, HashSet},
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
};

const LIMIT: usize = 1024 * 1024;

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct TreeItem {
    #[serde(skip_serializing_if = "Option::is_none")]
    at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    id: Option<String>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    removed: bool,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    hidden: bool,
}

/// 只记录手动调整。没有记录的项目仍按磁盘层级展示。
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Layout {
    parents: BTreeMap<String, Vec<String>>,
    #[serde(default)]
    items: BTreeMap<String, TreeItem>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct FolderOrder {
    pub root: String,
    pub revision: String,
    #[serde(flatten)]
    pub layout: Layout,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub warning: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct FolderAction {
    source: String,
    parent: String,
    anchor: Option<String>,
    placement: String,
}

#[derive(Serialize, Deserialize)]
struct Record {
    version: u32,
    root: String,
    #[serde(flatten)]
    layout: Layout,
}

struct Cached {
    key: String,
    path: PathBuf,
    order: FolderOrder,
    baseline: Option<String>,
}

#[derive(Default)]
pub struct FolderStore {
    pub pending_settings: bool,
    current: Option<Cached>,
}

fn invalid() -> Fault {
    Fault::new("order", "笔记树记录无效，已保留原记录。")
}

fn stale() -> Fault {
    Fault::new("stale", "笔记树或文件已变化，请刷新后重试。")
}

fn parent(path: &str) -> &str {
    if external(path) || path.starts_with("group:") {
        return "";
    }
    path.rsplit_once('/').map_or("", |(p, _)| p)
}

fn valid_key(path: &str, allow_root: bool) -> bool {
    if let Some(id) = path.strip_prefix("group:") {
        return crate::text_files::valid_id(id);
    }
    if let Some(token) = path.strip_prefix("external:") {
        return token.split_once('/').is_some_and(|(id, name)| {
            crate::text_files::valid_id(id)
                && validate_name(name).is_ok()
                && name.to_lowercase().ends_with(".md")
        });
    }
    (allow_root && path.is_empty())
        || (!path.is_empty() && path.split('/').all(|name| validate_name(name).is_ok()))
}

impl Layout {
    /// 单文件在其他库改名后，按宿主签发的标识找回本库的分组和排序。
    fn refresh_references(&mut self, settings: &Settings) {
        let current: BTreeMap<_, _> = settings
            .references
            .iter()
            .filter_map(|item| item.path.split_once('/').map(|(id, _)| (id, &item.path)))
            .collect();
        let lookup = |path: &str| {
            if !external(path) {
                return None;
            }
            let (id, _) = path.split_once('/')?;
            current
                .get(id)
                .copied()
                .filter(|name| name.as_str() != path)
        };
        let renamed: Vec<_> = self
            .items
            .keys()
            .filter_map(|old| lookup(old).map(|new| (old.clone(), new.clone())))
            .collect();
        for (old, new) in renamed {
            if let Some(item) = self.items.remove(&old) {
                self.items.entry(new).or_insert(item);
            }
        }
        for children in self.parents.values_mut() {
            let mut seen = HashSet::new();
            children.retain_mut(|child| {
                if let Some(new) = lookup(child) {
                    child.clone_from(new);
                }
                seen.insert(child.to_lowercase())
            });
        }
    }

    fn direct_parent<'a>(&'a self, path: &'a str) -> &'a str {
        self.items
            .get(path)
            .and_then(|item| item.at.as_deref())
            .unwrap_or_else(|| parent(path))
    }

    fn visible_parent<'a>(&'a self, path: &'a str) -> Result<&'a str> {
        let mut p = self.direct_parent(path);
        let mut seen = HashSet::new();
        while self.items.get(p).is_some_and(|item| item.removed) {
            if !seen.insert(p) {
                return Err(invalid());
            }
            p = self.direct_parent(p);
        }
        Ok(p)
    }

    fn validate(&self, legacy: bool) -> Result<()> {
        let mut keys = HashSet::new();
        let mut verified = HashSet::new();
        for (path, item) in &self.items {
            if !valid_key(path, false)
                || !keys.insert(path.to_lowercase())
                || item
                    .at
                    .as_ref()
                    .is_some_and(|at| !valid_key(at, true) || external(at))
                || item
                    .name
                    .as_ref()
                    .is_some_and(|name| name.trim().is_empty() || name.len() > 1024)
                || (path.starts_with("group:") && item.name.is_none())
            {
                return Err(invalid());
            }
            let mut seen = HashSet::new();
            let mut current = path.as_str();
            while !current.is_empty() && !verified.contains(current) {
                if !seen.insert(current) {
                    return Err(invalid());
                }
                current = self.direct_parent(current);
            }
            verified.extend(seen);
        }
        keys.clear();
        for (path, children) in &self.parents {
            if !valid_key(path, true) || !keys.insert(path.to_lowercase()) || external(path) {
                return Err(invalid());
            }
            let mut seen = HashSet::new();
            for child in children {
                if !valid_key(child, false)
                    || !seen.insert(child.to_lowercase())
                    || (legacy
                        && (child.contains(':')
                            || parent(child).to_lowercase() != path.to_lowercase()))
                {
                    return Err(invalid());
                }
            }
        }
        Ok(())
    }

    pub fn visible(&self, path: &str) -> bool {
        !self
            .items
            .get(path)
            .is_some_and(|item| item.hidden || item.removed)
    }

    fn folder(&self, settings: &Settings, path: &str) -> Result<bool> {
        if !self.visible(path) || !valid_key(path, true) {
            return Err(stale());
        }
        if path.is_empty() {
            return Ok(true);
        }
        if path.starts_with("group:") {
            return self
                .items
                .contains_key(path)
                .then_some(true)
                .ok_or_else(stale);
        }
        if external(path) {
            if !settings.references.iter().any(|item| item.path == path) {
                return Err(stale());
            }
            settings.note_source(path)?;
            return Ok(false);
        }
        let root = settings.root.as_deref().ok_or_else(stale)?;
        let ws = Workspace::new(Path::new(root))?;
        let full = ws.resolve(path)?;
        if ws.rel(&full) != path {
            return Err(stale());
        }
        Ok(crate::files::movable_kind(&full)? == "folder")
    }

    fn check_action(
        &self,
        settings: &Settings,
        action: &FolderAction,
        next: &Layout,
    ) -> Result<()> {
        if !self.folder(settings, &action.parent)? {
            return Err(stale());
        }
        if action.placement == "reset" && action.source.is_empty() && action.anchor.is_none() {
            return Ok(());
        }
        let source = &action.source;
        if source.is_empty() || next.visible_parent(source)? != action.parent {
            return Err(stale());
        }
        let folder = self.folder(settings, source)?;
        match (action.placement.as_str(), &action.anchor) {
            ("inside", None) => Ok(()),
            ("before" | "after", Some(anchor))
                if source != anchor
                    && self.visible_parent(anchor)? == action.parent
                    && self.folder(settings, anchor)? == folder =>
            {
                Ok(())
            }
            _ => Err(stale()),
        }
    }
}

fn read_bytes(path: &Path) -> Result<Option<Vec<u8>>> {
    let file = match fs::File::open(path) {
        Ok(file) => file,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e.into()),
    };
    let mut bytes = Vec::new();
    file.take(LIMIT as u64 + 1).read_to_end(&mut bytes)?;
    if bytes.len() > LIMIT {
        return Err(Fault::new(
            "order",
            "列表顺序记录超过 1 MiB，已保留原记录。",
        ));
    }
    Ok(Some(bytes))
}

fn load(path: &Path, key: &str) -> Result<(Layout, Option<String>)> {
    let Some(bytes) = read_bytes(path)? else {
        return Ok(Default::default());
    };
    let record: Record = serde_json::from_slice(&bytes).map_err(|_| invalid())?;
    if !matches!(record.version, 1 | 2)
        || record.root != key
        || (record.version == 1 && !record.layout.items.is_empty())
    {
        return Err(invalid());
    }
    record.layout.validate(record.version == 1)?;
    Ok((record.layout, Some(version(&bytes))))
}

impl FolderStore {
    pub fn clear(&mut self) {
        self.current = None;
    }

    fn current(&mut self, settings: &Settings, data: &Path) -> &mut Cached {
        let root = settings.root.clone().unwrap_or_default();
        let key = path_key(Path::new(&root));
        if self.current.as_ref().is_none_or(|cached| cached.key != key) {
            let path = data
                .join("tree-order")
                .join(format!("{}.json", version(key.as_bytes())));
            let loaded = load(&path, &key);
            let warning = loaded
                .as_ref()
                .err()
                .map(|e| format!("{} 暂用默认布局，不会覆盖原记录。", e.message));
            let (mut layout, baseline) = loaded.unwrap_or_default();
            layout.refresh_references(settings);
            self.current = Some(Cached {
                key,
                path,
                baseline,
                order: FolderOrder {
                    root,
                    revision: crate::text_session::nonce(),
                    layout,
                    warning,
                },
            });
        }
        self.current.as_mut().unwrap()
    }

    pub fn snapshot(&mut self, settings: &Settings, data: &Path) -> FolderOrder {
        self.current(settings, data).order.clone()
    }

    pub fn save(
        &mut self,
        settings: &Settings,
        data: &Path,
        mut next: FolderOrder,
        action: Option<FolderAction>,
    ) -> Result<FolderOrder> {
        let cached = self.current(settings, data);
        if next.root != cached.order.root || next.revision != cached.order.revision {
            return Err(stale());
        }
        if cached.order.warning.is_some() {
            return Err(invalid());
        }
        next.layout.validate(false)?;
        if let Some(action) = action {
            cached
                .order
                .layout
                .check_action(settings, &action, &next.layout)?;
        }
        let record = Record {
            version: 2,
            root: cached.key.clone(),
            layout: next.layout.clone(),
        };
        let bytes = serde_json::to_vec(&record).map_err(|_| invalid())?;
        if bytes.len() > LIMIT {
            return Err(Fault::new("order", "笔记树记录超过 1 MiB，原记录已保留。"));
        }
        let dir = cached.path.parent().unwrap();
        fs::create_dir_all(dir)?;
        let mut temp = tempfile::Builder::new()
            .prefix(".shiye-order-")
            .tempfile_in(dir)?;
        temp.write_all(&bytes)?;
        temp.as_file().sync_all()?;
        if read_bytes(&cached.path)?.as_ref().map(|b| version(b)) != cached.baseline {
            return Err(stale());
        }
        temp.persist(&cached.path)
            .map_err(|e| Fault::from(e.error))?;
        cached.baseline = Some(version(&bytes));
        next.revision = crate::text_session::nonce();
        next.warning = None;
        cached.order = next.clone();
        Ok(next)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn setup() -> (tempfile::TempDir, Settings, FolderStore) {
        let base = tempfile::tempdir().unwrap();
        let root = base.path().join("笔记");
        fs::create_dir_all(root.join("A")).unwrap();
        fs::create_dir_all(root.join("B")).unwrap();
        fs::write(root.join("A/test.md"), "正文").unwrap();
        let settings = Settings {
            root: Some(root.to_string_lossy().into_owned()),
            ..Default::default()
        };
        (base, settings, FolderStore::default())
    }

    #[test]
    fn changing_the_filename_in_another_workspace_keeps_its_group() {
        let (base, mut settings, mut store) = setup();
        let file = base.path().join("旧.md");
        fs::write(&file, "内容").unwrap();
        let old = settings.select_markdown(&file).unwrap().path;
        settings.set_reference(&old, true).unwrap();
        let mut order = store.snapshot(&settings, base.path());
        order.layout.items.insert(
            old.clone(),
            TreeItem {
                at: Some("B".into()),
                ..Default::default()
            },
        );
        order.layout.parents.insert("B".into(), vec![old.clone()]);
        store.save(&settings, base.path(), order, None).unwrap();
        store.clear();
        let new = old.replace("旧.md", "新.md");
        settings.references[0].path = new.clone();
        let restored = store.snapshot(&settings, base.path());
        assert_eq!(restored.layout.visible_parent(&new).unwrap(), "B");
        assert_eq!(restored.layout.parents["B"], [new]);
        assert!(!restored.layout.items.contains_key(&old));
    }

    #[test]
    fn legacy_sort_is_loaded_without_modifying_disk() {
        let (base, settings, mut store) = setup();
        let data = base.path();
        let cached = store.current(&settings, data);
        fs::create_dir_all(cached.path.parent().unwrap()).unwrap();
        let raw = serde_json::json!({"root": cached.key, "version":1, "parents":{"":["B","A"]}});
        fs::write(&cached.path, raw.to_string()).unwrap();
        store.clear();
        let mut next = store.snapshot(&settings, data);
        assert_eq!(next.layout.parents[""], ["B", "A"]);
        next.layout.items.insert(
            "A/test.md".into(),
            TreeItem {
                at: Some("B".into()),
                ..Default::default()
            },
        );
        let action = FolderAction {
            source: "A/test.md".into(),
            parent: "B".into(),
            placement: "inside".into(),
            anchor: None,
        };
        store
            .save(&settings, data, next.clone(), Some(action))
            .unwrap();
        assert!(store.save(&settings, data, next, None).is_err());
        store.clear();
        assert_eq!(
            store
                .snapshot(&settings, data)
                .layout
                .visible_parent("A/test.md")
                .unwrap(),
            "B"
        );
        assert_eq!(
            fs::read_to_string(data.join("笔记/A/test.md")).unwrap(),
            "正文"
        );
        assert!(!data.join("笔记/B/test.md").exists());
        assert!(store
            .snapshot(&Settings::default(), data)
            .layout
            .items
            .is_empty());
    }

    #[test]
    fn cycles_stale_anchors_and_oversize_writes_are_rejected() {
        let (base, settings, mut store) = setup();
        let data = base.path();
        let original = store.snapshot(&settings, data);
        let mut next = original.clone();
        next.layout.items.insert(
            "A".into(),
            TreeItem {
                at: Some("A/child".into()),
                ..Default::default()
            },
        );
        assert!(store.save(&settings, data, next, None).is_err());
        for anchor in ["missing", "A/test.md", "A"] {
            let action = FolderAction {
                source: "A".into(),
                parent: "".into(),
                placement: "before".into(),
                anchor: Some(anchor.into()),
            };
            assert!(store
                .save(&settings, data, original.clone(), Some(action))
                .is_err());
        }
        let mut next = original.clone();
        next.layout.parents.insert(
            "".into(),
            (0..5000)
                .map(|i| format!("{}{}", i, "字".repeat(80)))
                .collect(),
        );
        assert!(store.save(&settings, data, next, None).is_err());
        assert_eq!(store.snapshot(&settings, data).revision, original.revision);
    }

    #[test]
    fn damaged_or_externally_changed_record_is_never_replaced() {
        let (base, settings, mut store) = setup();
        let data = base.path();
        let path = store.current(&settings, data).path.clone();
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        let order = store.snapshot(&settings, data);
        fs::write(&path, "broken").unwrap();
        assert!(store.save(&settings, data, order, None).is_err());
        for raw in ["broken".into(), " ".repeat(LIMIT + 1)] {
            fs::write(&path, &raw).unwrap();
            store.clear();
            let order = store.snapshot(&settings, data);
            assert!(order.warning.is_some());
            assert!(store.save(&settings, data, order, None).is_err());
            assert_eq!(fs::read_to_string(&path).unwrap(), raw);
        }
    }
}
