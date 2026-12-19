use crate::{
    files::{validate_name, Fault, Result},
    note_import::external,
    settings::{AppState, Settings},
    text_files::{display_path, identity, path_key, Identity},
};
use serde::Serialize;
use std::path::{Path, PathBuf};

#[derive(Serialize)]
pub struct Confirmation {
    ticket: String,
    location: String,
}

/// 确认期间不占用文件锁。提交时只接受同一树、同一路径及同一原件。
pub struct Pending {
    ticket: String,
    path: String,
    root: Option<String>,
    revision: String,
    full: PathBuf,
    identity: Identity,
}

fn expired() -> Fault {
    Fault::new("authorization", "笔记或原文件已变化，请重新选择后再操作。")
}

fn tree_file(settings: &Settings, path: &str) -> Result<PathBuf> {
    if !path.to_lowercase().ends_with(".md")
        || (external(path) && !settings.references.iter().any(|item| item.path == path))
    {
        return Err(expired());
    }
    let source = settings.note_source(path)?;
    if !source.full.is_file()
        || (!external(path) && source.canonical_relative() != path)
        || path
            .split('/')
            .any(|part| part.to_lowercase().starts_with(".shiye-"))
    {
        return Err(expired());
    }
    Ok(source.full)
}

impl Pending {
    fn prepare(settings: &Settings, path: &str, revision: String) -> Result<Self> {
        let full = tree_file(settings, path)?;
        Ok(Self {
            ticket: crate::text_session::nonce(),
            root: settings.root.clone(),
            path: path.into(),
            identity: identity(&full)?,
            full,
            revision,
        })
    }

    fn check(&self, settings: &Settings, path: &str, ticket: &str, revision: &str) -> Result<()> {
        if self.ticket != ticket
            || self.path != path
            || self.revision != revision
            || self.root != settings.root
            || tree_file(settings, path)? != self.full
            || identity(&self.full)? != self.identity
        {
            return Err(expired());
        }
        Ok(())
    }

    fn rename(&self, input: &str) -> Result<(String, PathBuf)> {
        validate_name(input)?;
        if input.to_lowercase().starts_with(".shiye-") {
            return Err(Fault::new("name", "文件名使用了内部保留前缀。"));
        }
        let name = if input.to_lowercase().ends_with(".md") {
            input.to_owned()
        } else {
            format!("{input}.md")
        };
        validate_name(&name)?;
        let target = self.full.with_file_name(&name);
        let path = renamed_key(&self.path, &name);
        if target != self.full {
            crate::files::move_no_replace(&self.full, &target)?;
        }
        Ok((path, target))
    }
}

fn renamed_key(path: &str, name: &str) -> String {
    match path.rsplit_once('/') {
        Some((prefix, _)) => format!("{prefix}/{name}"),
        None => name.into(),
    }
}

impl Settings {
    fn record_file_change(&mut self, original: &Pending, next: Option<&(String, PathBuf)>) {
        let original_key = path_key(&original.full);
        let mut aliases = vec![original.path.clone()];
        for group in [
            &mut self.references,
            &mut self.session_notes,
            &mut self.temporary_notes,
        ] {
            group.retain_mut(|item| {
                if path_key(Path::new(&item.location)) != original_key {
                    return true;
                }
                aliases.push(item.path.clone());
                if let Some((path, full)) = next {
                    item.path = renamed_key(&item.path, path.rsplit('/').next().unwrap());
                    item.location = display_path(full);
                    true
                } else {
                    false
                }
            });
        }
        self.session.panes.retain_mut(|pane| {
            if !aliases.contains(&pane.path) {
                return true;
            }
            if let Some((path, _)) = next {
                pane.path = path.clone();
                true
            } else {
                false
            }
        });
        self.link_grants
            .retain(|grant| grant.source().0 != original.full && grant.target != original.full);
    }
}

impl AppState {
    fn tree_revision(&self, settings: &Settings, path: &str) -> Result<String> {
        let tree = self.folders.lock().unwrap().snapshot(settings, &self.data);
        if !tree.layout.visible(path) {
            return Err(expired());
        }
        Ok(tree.revision)
    }

    pub fn prepare_operation(&self, path: &str) -> Result<Confirmation> {
        let _guard = self.io.lock().unwrap();
        let settings = self.get();
        let revision = self.tree_revision(&settings, path)?;
        let pending = Pending::prepare(&settings, path, revision)?;
        self.text.lock().unwrap().protect(&pending.full)?;
        let confirmation = Confirmation {
            ticket: pending.ticket.clone(),
            location: display_path(&pending.full),
        };
        *self.note_operation.lock().unwrap() = Some(pending);
        Ok(confirmation)
    }

    pub fn apply_operation(&self, path: &str, ticket: &str, name: Option<&str>) -> Result<String> {
        let _guard = self.io.lock().unwrap();
        let original = self
            .note_operation
            .lock()
            .unwrap()
            .take()
            .ok_or_else(expired)?;
        let settings = self.get();
        let revision = self.tree_revision(&settings, path)?;
        let mut text = self.text.lock().unwrap();
        text.protect(&original.full)?;
        original.check(&settings, path, ticket, &revision)?;
        let next = if let Some(name) = name {
            let (path, full) = original.rename(name)?;
            text.note_renamed(&original.full, &full, &path);
            Some((path, full))
        } else {
            crate::files::recycle_note(&original.full)?;
            text.notes_recycled(&original.full);
            None
        };
        drop(text);

        // 磁盘结果已经生效。配置失败时仍使用新路径，下一次提交布局时重试保存。
        self.settings
            .lock()
            .unwrap()
            .record_file_change(&original, next.as_ref());
        if self.change(|_| {}).is_err() {
            self.folders.lock().unwrap().pending_settings = true;
        }
        Ok(next.map(|pair| pair.0).unwrap_or_default())
    }

    pub fn link_paths(&self, source: &str, target: &str) -> Result<(String, String)> {
        let _guard = self.io.lock().unwrap();
        let settings = self.get();
        let full = settings.note_source(source)?.full;
        if !self
            .text
            .lock()
            .unwrap()
            .active_note(source, &full, &identity(&full)?)
        {
            return Err(expired());
        }
        self.tree_revision(&settings, target)?;
        let destination = tree_file(&settings, target)?;
        Ok((display_path(&full), display_path(&destination)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn single_file_rename_and_restore_and_refuse_replacement() {
        let base = tempfile::tempdir().unwrap();
        let original = base.path().join("计划.md");
        let occupied = base.path().join("占用.md");
        fs::write(&original, "计划").unwrap();
        fs::write(&occupied, "保护").unwrap();
        let mut settings = Settings::default();
        let path = settings.select_markdown(&original).unwrap().path;
        assert!(Pending::prepare(&settings, &path, "0".into()).is_err());
        settings.set_reference(&path, true).unwrap();
        let item = Pending::prepare(&settings, &path, "1".into()).unwrap();
        assert!(item.check(&settings, &path, "forged", "1").is_err());
        assert!(item.check(&settings, &path, &item.ticket, "2").is_err());
        item.check(&settings, &path, &item.ticket, "1").unwrap();
        assert!(item.rename("../外部").is_err());
        assert!(item.rename("占用").is_err());
        let renamed = item.rename("评审").unwrap();
        settings.record_file_change(&item, Some(&renamed));
        let restored: Settings =
            serde_json::from_slice(&serde_json::to_vec(&settings).unwrap()).unwrap();
        let next = Pending::prepare(&restored, &renamed.0, "3".into()).unwrap();
        assert_eq!(fs::read_to_string(&next.full).unwrap(), "计划");
        assert_eq!(fs::read_to_string(occupied).unwrap(), "保护");
        assert!(!original.exists());
        fs::rename(&next.full, &original).unwrap();
        fs::write(&next.full, "替换").unwrap();
        assert!(next
            .check(&restored, &renamed.0, &next.ticket, "3")
            .is_err());
        assert_eq!(fs::read_to_string(next.full).unwrap(), "替换");
    }

    #[test]
    fn local_note_requires_canonical_markdown_and_unchanged_identity() {
        let base = tempfile::tempdir().unwrap();
        let settings = Settings {
            root: Some(display_path(base.path())),
            ..Default::default()
        };
        fs::create_dir(base.path().join("目录.md")).unwrap();
        fs::write(base.path().join("a.txt"), "保护").unwrap();
        fs::write(base.path().join("a.md"), "旧").unwrap();
        for path in [
            "a.txt",
            "目录.md",
            "../a.md",
            "z/../a.md",
            "external:fake/a.md",
        ] {
            assert!(Pending::prepare(&settings, path, "0".into()).is_err());
        }
        let item = Pending::prepare(&settings, "a.md", "0".into()).unwrap();
        fs::rename(&item.full, base.path().join("old.md")).unwrap();
        fs::write(&item.full, "新").unwrap();
        assert!(item.check(&settings, "a.md", &item.ticket, "0").is_err());
    }
}
