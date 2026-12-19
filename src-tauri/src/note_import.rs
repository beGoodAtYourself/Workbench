use crate::{
    files::{validate_name, Fault, Note, Result, Workspace},
    settings::{AppState, Settings},
    text_files::{self, display_path, ordinary_path, path_key, Identity},
};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

const PREFIX: &str = "external:";

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Reference {
    #[serde(
        rename = "fileKey",
        default,
        skip_deserializing,
        skip_serializing_if = "Option::is_none"
    )]
    file_key: Option<String>,
    pub path: String,
    pub location: String,
    identity: Identity,
}

pub fn external(path: &str) -> bool {
    path.starts_with(PREFIX)
}

pub fn missing(error: Fault, location: &str) -> Fault {
    if error.code == "missing" {
        return Fault::new("missing", format!("文件不存在：{location}"));
    }
    error
}

impl Settings {
    pub fn tree_settings(mut self) -> Self {
        for item in &mut self.references {
            item.file_key = Some(item.identity.key());
        }
        self
    }

    fn reference(&self, path: &str) -> Option<&Reference> {
        self.references
            .iter()
            .chain(&self.session_notes)
            .chain(&self.temporary_notes)
            .find(|item| item.path == path)
    }

    /// 只从经过宿主验证的引用恢复活动窗格，普通快照不能授予文件权限。
    pub fn remember_session(&mut self, mut snapshot: crate::settings::Snapshot) {
        snapshot
            .panes
            .retain(|pane| !external(&pane.path) || self.reference(&pane.path).is_some());
        self.session_notes = snapshot
            .panes
            .iter()
            .filter_map(|pane| {
                let item = self.reference(&pane.path)?;
                if self.references.iter().any(|entry| entry.path == item.path) {
                    return None;
                }
                Some(item.clone())
            })
            .collect();
        self.temporary_notes
            .retain(|item| !snapshot.panes.iter().any(|pane| pane.path == item.path));
        self.session = snapshot;
    }

    /// 原生选择器、系统打开入口和经用户确认的链接可签发单文件授权。
    pub fn select_markdown(&mut self, selected: &Path) -> Result<Reference> {
        self.select_checked(selected, None)
    }

    pub fn select_checked(
        &mut self,
        selected: &Path,
        expected: Option<&Identity>,
    ) -> Result<Reference> {
        let full =
            ordinary_path(selected, true).map_err(|e| missing(e, &display_path(selected)))?;
        let name = full
            .file_name()
            .and_then(|s| s.to_str())
            .ok_or_else(|| Fault::new("name", "文件名无法识别。"))?;
        validate_name(name)?;
        if !name.to_lowercase().ends_with(".md") || name.to_lowercase().starts_with(".shiye-") {
            return Err(Fault::new("type", "请选择普通 Markdown（.md）文件。"));
        }
        let location = display_path(&full);
        let identity = text_files::identity(&full)?;
        if expected.is_some_and(|id| *id != identity) {
            return Err(Fault::new(
                "authorization",
                "链接目标已被替换，请重新确认。",
            ));
        }
        if let Some(ws) = self
            .root
            .as_ref()
            .and_then(|root| Workspace::new(Path::new(root)).ok())
        {
            if full.starts_with(&ws.root) {
                let path = ws.rel(&full);
                ws.resolve(&path)?;
                return Ok(Reference {
                    file_key: None,
                    path,
                    location,
                    identity,
                });
            }
        }
        if let Some(item) = self
            .references
            .iter()
            .chain(&self.session_notes)
            .chain(&self.temporary_notes)
            .find(|item| {
                item.identity == identity
                    && (path_key(Path::new(&item.location)) == path_key(&full)
                        || text_files::identity(Path::new(&item.location))
                            .is_ok_and(|id| id == identity))
            })
        {
            return Ok(item.clone());
        }

        let path = format!("{PREFIX}{}/{name}", crate::text_session::nonce());
        let item = Reference {
            file_key: None,
            path,
            location,
            identity,
        };
        self.temporary_notes
            .retain(|old| self.session.panes.iter().any(|pane| pane.path == old.path));
        self.temporary_notes.push(item.clone());
        Ok(item)
    }

    pub fn set_reference(&mut self, path: &str, keep: bool) -> Result<()> {
        let item = self
            .reference(path)
            .cloned()
            .ok_or_else(|| Fault::new("authorization", "请重新选择原文件。"))?;
        if keep {
            self.note_source(path)?;
            self.references.retain(|old| {
                old.identity != item.identity && !old.location.eq_ignore_ascii_case(&item.location)
            });
            self.temporary_notes.retain(|old| old.path != path);
            self.session_notes.retain(|old| old.path != path);
            self.references.push(item);
        } else {
            self.references.retain(|old| old.path != path);
            if self.session.panes.iter().any(|pane| pane.path == path) {
                self.session_notes.retain(|old| old.path != path);
                self.session_notes.push(item);
            } else if !self.temporary_notes.iter().any(|old| old.path == path) {
                self.temporary_notes.push(item);
            }
        }
        Ok(())
    }

    pub fn pinned_path(&self, full: &Path) -> Option<String> {
        let key = path_key(full);
        self.references
            .iter()
            .find(|record| {
                path_key(Path::new(&record.location)) == key
                    && text_files::identity(full).is_ok_and(|id| id == record.identity)
            })
            .map(|record| record.path.clone())
    }

    pub fn note_source(&self, path: &str) -> Result<Source> {
        if !external(path) {
            let root = self
                .root
                .as_deref()
                .ok_or_else(|| Fault::new("workspace", "请先选择本地笔记文件夹。"))?;
            let ws = Workspace::new(Path::new(root))?;
            let full = ws.resolve(path)?;
            let relative = ws.rel(&full);
            return Ok(Source {
                ws,
                full,
                relative,
                reference: None,
            });
        }
        let item = self
            .reference(path)
            .ok_or_else(|| Fault::new("authorization", "笔记授权失效，请重新添加。"))?;
        let full = ordinary_path(Path::new(&item.location), true)
            .map_err(|e| missing(e, &item.location))?;
        let identity = text_files::identity(&full)?;
        if identity != item.identity {
            return Err(Fault::new(
                "authorization",
                "原文件已被替换，请重新选择文件。",
            ));
        }
        let ws = Workspace::new(full.parent().unwrap())?;
        let relative = ws.rel(&full);
        Ok(Source {
            ws,
            full,
            relative,
            reference: Some(item.clone()),
        })
    }
}

/// 临时工作区仅用于复用指定原件的编码、版本与原子写入逻辑，不向前端提供其目录。
pub struct Source {
    ws: Workspace,
    pub full: PathBuf,
    relative: String,
    reference: Option<Reference>,
}

impl Source {
    pub fn canonical_relative(&self) -> &str {
        &self.relative
    }

    pub fn read(&self, allow_large: bool) -> Result<Note> {
        let Some(item) = &self.reference else {
            return self.ws.read(&self.relative, allow_large);
        };
        let mut note = self
            .ws
            .read_checked(&self.relative, allow_large, Some(&item.identity))?;
        note.path = item.path.clone();
        Ok(note)
    }

    pub fn save(&self, text: &str, expected: &str) -> Result<(String, Option<Identity>)> {
        match &self.reference {
            Some(item) => {
                self.ws
                    .save_checked(&self.relative, text, expected, Some(&item.identity))
            }
            None => self
                .ws
                .save(&self.relative, text, expected)
                .map(|version| (version, None)),
        }
    }
}

impl AppState {
    pub fn select_markdown(&self, path: &Path) -> Result<Reference> {
        let _guard = self.io.lock().unwrap();
        self.settings.lock().unwrap().select_markdown(path)
    }

    /// 原子替换会改变 Windows 文件标识，只接受本次写入所创建文件的标识。
    pub fn update_note_identity(&self, path: &str, identity: Identity) -> Result<()> {
        {
            let mut settings = self.settings.lock().unwrap();
            if let Some(item) = settings
                .temporary_notes
                .iter_mut()
                .find(|item| item.path == path)
            {
                item.identity = identity;
                return Ok(());
            }
            let item = settings
                .references
                .iter_mut()
                .find(|item| item.path == path);
            if let Some(item) = item {
                item.identity = identity;
            } else if let Some(item) = settings
                .session_notes
                .iter_mut()
                .find(|item| item.path == path)
            {
                item.identity = identity;
            } else {
                return Err(Fault::new(
                    "authorization",
                    "原文件已写入，请重新添加以恢复引用。",
                ));
            }
        }
        self.change(|_| {})?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn different_names_for_one_file_reuse_the_verified_reference() {
        let base = tempfile::tempdir().unwrap();
        let original = base.path().join("正文.md");
        let alias = base.path().join("别名.md");
        fs::write(&original, "内容").unwrap();
        fs::hard_link(&original, &alias).unwrap();
        let mut settings = Settings::default();
        let path = settings.select_markdown(&original).unwrap().path;
        settings.set_reference(&path, true).unwrap();
        assert_eq!(settings.select_markdown(&alias).unwrap().path, path);
        assert_eq!(settings.references.len(), 1);
        let listed = Workspace::new(base.path()).unwrap().list("").unwrap();
        let view = settings.clone().tree_settings();
        let key = &view.references[0].file_key;
        assert!(key.is_some());
        assert_eq!(listed.len(), 2);
        assert!(listed.iter().all(|entry| &entry.file_key == key));
        assert!(settings.references[0].file_key.is_none());
    }

    #[test]
    fn opens_original_without_copy_and_keeps_identity_across_restart() {
        let base = tempfile::tempdir().unwrap();
        let root = base.path().join("笔记库");
        fs::create_dir(&root).unwrap();
        let original = base.path().join("原 件.MD");
        let local = root.join("原 件.MD");
        fs::write(&local, "库内").unwrap();
        fs::write(&original, "\u{feff}外部\r\n").unwrap();
        let mut settings = Settings {
            root: Some(display_path(&root)),
            ..Settings::default()
        };
        assert_eq!(settings.select_markdown(&local).unwrap().path, "原 件.MD");
        let path = settings.select_markdown(&original).unwrap().path;
        assert!(external(&path));
        settings.set_reference(&path, true).unwrap();
        assert_eq!(settings.select_markdown(&original).unwrap().path, path);
        assert_eq!(settings.references.len(), 1);
        let source = settings.note_source(&path).unwrap();
        let note = source.read(false).unwrap();
        assert_eq!(note.text, "外部\n");
        let (_, id) = source.save("新正文\n", &note.version).unwrap();
        settings.references[0].identity = id.unwrap();
        let mut restored: Settings =
            serde_json::from_slice(&serde_json::to_vec(&settings).unwrap()).unwrap();
        assert_eq!(
            restored
                .note_source(&path)
                .unwrap()
                .read(false)
                .unwrap()
                .text,
            "新正文\n"
        );
        assert_eq!(fs::read_to_string(&original).unwrap(), "\u{feff}新正文\r\n");
        assert_eq!(fs::read_to_string(local).unwrap(), "库内");
        assert_eq!(fs::read_dir(root).unwrap().count(), 1);
        restored.set_reference(&path, false).unwrap();
        assert!(restored.references.is_empty());
        assert!(original.exists());
    }

    #[test]
    fn unpinned_shell_note_recovers_only_while_in_the_snapshot() {
        use crate::settings::{PaneRecord, Snapshot};
        let base = tempfile::tempdir().unwrap();
        let file = base.path().join("系统打开.md");
        fs::write(&file, "原始内容").unwrap();
        let mut settings = Settings::default();
        let target = settings.select_markdown(&file).unwrap();
        settings.remember_session(Snapshot {
            panes: vec![
                PaneRecord {
                    path: target.path.clone(),
                    ..Default::default()
                },
                PaneRecord {
                    path: "external:forged/x.md".into(),
                    ..Default::default()
                },
            ],
            ..Default::default()
        });
        let mut restored: Settings =
            serde_json::from_slice(&serde_json::to_vec(&settings).unwrap()).unwrap();
        assert!(restored.references.is_empty());
        assert_eq!(restored.session.panes.len(), 1);
        assert_eq!(
            restored
                .note_source(&target.path)
                .unwrap()
                .read(false)
                .unwrap()
                .text,
            "原始内容"
        );
        restored.remember_session(Snapshot::default());
        assert!(restored.note_source(&target.path).is_err());
    }

    #[test]
    fn no_workspace_missing_file_forged_path_and_replacement() {
        let base = tempfile::tempdir().unwrap();
        let file = base.path().join("笔记.md");
        fs::write(&file, "A").unwrap();
        let mut settings: Settings = serde_json::from_str("{}").unwrap();
        let item = settings.select_markdown(&file).unwrap();
        assert!(settings.note_source("external:fake/笔记.md").is_err());
        assert!(settings.note_source(&item.location).is_err());
        let restored: Settings =
            serde_json::from_slice(&serde_json::to_vec(&settings).unwrap()).unwrap();
        assert!(restored.note_source(&item.path).is_err());
        settings.set_reference(&item.path, true).unwrap();
        let original = settings.note_source(&item.path).unwrap();
        let note = original.read(false).unwrap();
        fs::rename(&file, base.path().join("moved.md")).unwrap();
        assert_eq!(
            settings.note_source(&item.path).err().unwrap().code,
            "missing"
        );
        assert!(original.save("B", &note.version).is_err());
        assert!(!file.exists());
        fs::write(&file, "A").unwrap();
        assert!(settings.note_source(&item.path).is_err());
        assert!(original.save("B", &note.version).is_err());
        assert_eq!(fs::read_to_string(file).unwrap(), "A");
    }
}
