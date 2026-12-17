//! 正文中的本地链接仅在用户主动打开并确认目标后授权。
use crate::{
    files::{validate_name, Fault, Result},
    note_import::missing,
    settings::Settings,
    startup::markdown,
    text_files::{display_path, identity, ordinary_path, Identity},
};
use serde::{Deserialize, Serialize};
use std::{
    os::windows::ffi::OsStrExt,
    path::{Component, Path, PathBuf, Prefix},
};

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct LinkGrant {
    source: PathBuf,
    source_id: Identity,
    pub target: PathBuf,
    pub target_id: Identity,
}

#[derive(Debug, PartialEq, Eq)]
pub enum Handler {
    Markdown,
    Text,
    System,
}

fn invalid() -> Fault {
    Fault::new(
        "link",
        "请选择本机磁盘上的普通文件，不支持设备路径、网络路径或特殊协议。",
    )
}

/// 输入是前端拆除标题片段、解码一次的文件名。相对路径以原件所在目录为准。
fn resolve_path(source: &Path, target: &str) -> Result<PathBuf> {
    if target.is_empty()
        || target.ends_with(['/', '\\'])
        || target.chars().any(|c| {
            c.is_control() || matches!(c, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
        })
    {
        return Err(invalid());
    }
    let source = PathBuf::from(display_path(source));
    let target = Path::new(target);
    let mut path = if target.is_absolute() {
        PathBuf::new()
    } else {
        source.parent().ok_or_else(invalid)?.to_path_buf()
    };
    for part in target.components() {
        match part {
            Component::Prefix(prefix)
                if matches!(prefix.kind(), Prefix::Disk(_)) && target.is_absolute() =>
            {
                path.push(prefix.as_os_str());
            }
            Component::RootDir if target.is_absolute() => path.push(r"\"),
            Component::CurDir => {}
            Component::ParentDir => {
                if !path.pop() {
                    return Err(invalid());
                }
            }
            Component::Normal(name) => {
                validate_name(&name.to_string_lossy())?;
                path.push(name);
            }
            _ => return Err(invalid()),
        }
    }
    let Some(Component::Prefix(prefix)) = path.components().next() else {
        return Err(invalid());
    };
    if !matches!(prefix.kind(), Prefix::Disk(_)) || !path.is_absolute() {
        return Err(invalid());
    }
    Ok(path)
}

fn handler(path: &Path) -> Result<Handler> {
    let extension = path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    match extension.as_str() {
        "md" => Ok(Handler::Markdown),
        "jpg" | "jpeg" | "png" | "gif" | "bmp" | "webp" | "tif" | "tiff" | "ico" | "avif"
        | "heic" | "heif" | "svg" | "pdf" | "doc" | "xls" | "ppt" | "docx" | "xlsx" | "pptx"
        | "odt" | "ods" | "odp" | "mp3" | "wav" | "flac" | "m4a" | "ogg" | "mp4" | "mkv"
        | "mov" | "avi" | "webm" => Ok(Handler::System),
        "exe" | "msi" | "msp" | "com" | "scr" | "cpl" | "lnk" | "url" | "pif" | "appref-ms"
        | "application" | "msc" | "hta" => Err(Fault::new(
            "link",
            "不能通过笔记链接启动程序、安装包或快捷方式。",
        )),
        _ => Ok(Handler::Text),
    }
}

impl LinkGrant {
    #[cfg(test)]
    pub fn resolve(settings: &Settings, source: &str, target: &str) -> Result<Self> {
        let full = settings.note_source(source)?.full;
        let id = identity(&full)?;
        Self::from_source(full, id, target)
    }

    pub fn from_source(full: PathBuf, source_id: Identity, target: &str) -> Result<Self> {
        if !markdown(&full) {
            return Err(invalid());
        }
        let path = resolve_path(&full, target)?;
        handler(&path)?;
        let path = ordinary_path(&path, true).map_err(|e| missing(e, &display_path(&path)))?;
        Ok(Self {
            source_id,
            source: full,
            target_id: identity(&path)?,
            target: path,
        })
    }

    pub fn source(&self) -> (&Path, &Identity) {
        (&self.source, &self.source_id)
    }

    pub fn handler(&self) -> Result<Handler> {
        handler(&self.target)
    }

    pub fn already_allowed(&self, settings: &Settings) -> bool {
        self.source == self.target || settings.link_grants.contains(self)
    }

    pub fn prompt(&self, mode: &Handler) -> String {
        let action = match mode {
            Handler::Markdown => "在笔记管理中打开",
            Handler::Text => "在文本编辑中打开",
            Handler::System => "用系统默认程序打开",
        };
        format!(
            "来源笔记\n{}\n\n要{}以下文件吗？\n{}\n\n仅记住这篇笔记对该文件的授权，其他文件仍需确认。",
            display_path(&self.source), action, display_path(&self.target)
        )
    }

    /// 对话框期间用户或其他程序可能移动、替换任一文件。
    pub fn verify(&self, current: &Self) -> Result<()> {
        if self != current {
            return Err(Fault::new(
                "authorization",
                "笔记或目标文件已改变，请重新点击链接。",
            ));
        }
        Ok(())
    }

    pub fn remember(&self, settings: &mut Settings) {
        settings
            .link_grants
            .retain(|entry| entry.source != self.source || entry.target != self.target);
        settings.link_grants.push(self.clone());
    }

    /// 仅将拾页自己完成的原子保存关联到新文件标识。
    pub fn saved(&mut self, path: &Path, before: &Identity, after: &Identity) -> bool {
        if self.source == path && self.source_id == *before {
            self.source_id = after.clone();
            return true;
        }
        if self.target == path && self.target_id == *before {
            self.target_id = after.clone();
            return true;
        }
        false
    }

    /// 仅向系统提交白名单内的文档路径，不解析命令行。
    pub fn open_document(&self) -> Result<()> {
        use windows_sys::Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL};

        if self.handler()? != Handler::System || identity(&self.target)? != self.target_id {
            return Err(Fault::new(
                "authorization",
                "目标文件发生变化，请重新打开。",
            ));
        }
        let location = display_path(&self.target);
        let path: Vec<u16> = std::ffi::OsStr::new(&location)
            .encode_wide()
            .chain(Some(0))
            .collect();
        let outcome = unsafe {
            ShellExecuteW(
                std::ptr::null_mut(),
                windows_sys::core::w!("open"),
                path.as_ptr(),
                std::ptr::null(),
                std::ptr::null(),
                SW_SHOWNORMAL,
            )
        };
        if (outcome as isize) <= 32 {
            return Err(Fault::new(
                "link",
                format!("系统无法打开 {location}，请检查默认应用或文件权限。"),
            ));
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn paths_are_relative_to_the_original_or_a_local_drive() {
        let source = Path::new(r"\\?\D:\资料\报告\原件.MD");
        assert_eq!(
            resolve_path(source, "../附件/预算 甲.pdf").unwrap(),
            Path::new(r"D:\资料\附件\预算 甲.pdf")
        );
        assert_eq!(
            resolve_path(source, "C:/本机/日记.md").unwrap(),
            Path::new(r"C:\本机\日记.md")
        );
        for unsafe_path in [
            r"\\server\a.md",
            r"\\?\C:\a.md",
            r"C:temp.txt",
            "/temp.txt",
            "../../../a",
            "NUL.txt",
            "file:abc",
            "a.txt:stream",
            "a\nb",
            "a\u{202e}txt",
        ] {
            assert!(resolve_path(source, unsafe_path).is_err(), "{unsafe_path}");
        }
    }

    #[test]
    fn only_known_documents_use_the_system_default() {
        for ext in ["JPG", "pdf", "WebP", "docx", "mp4"] {
            assert_eq!(
                handler(Path::new(&format!("test.{ext}"))).unwrap(),
                Handler::System
            );
        }
        for name in ["a.bat", "a.js", "README", "a.md.bak", "a.log"] {
            assert_eq!(handler(Path::new(name)).unwrap(), Handler::Text);
        }
        for name in ["a.exe", "a.LNK", "a.png.url", "a.pdf.MSI"] {
            assert!(handler(Path::new(name)).is_err());
        }
        assert_eq!(handler(Path::new("a.Md")).unwrap(), Handler::Markdown);
    }

    #[test]
    fn permission_is_specific_to_the_note_and_target_and_survives_restart() {
        let dir = tempfile::tempdir().unwrap();
        for name in ["原件.md", "另一篇.md", "附件.pdf", "另一份.pdf"] {
            fs::write(dir.path().join(name), "test").unwrap();
        }
        let mut settings = Settings::default();
        let source = settings
            .select_markdown(&dir.path().join("原件.md"))
            .unwrap();
        settings.set_reference(&source.path, true).unwrap();
        let other = settings
            .select_markdown(&dir.path().join("另一篇.md"))
            .unwrap();
        settings.set_reference(&other.path, true).unwrap();

        let link = LinkGrant::resolve(&settings, &source.path, "附件.pdf").unwrap();
        assert!(!link.already_allowed(&settings));
        assert!(link.prompt(&Handler::System).contains("附件.pdf"));
        link.remember(&mut settings);
        link.remember(&mut settings);
        let mut restored: Settings =
            serde_json::from_slice(&serde_json::to_vec(&settings).unwrap()).unwrap();
        assert_eq!(restored.link_grants.len(), 1);
        assert!(link.already_allowed(&restored));
        assert!(!LinkGrant::resolve(&restored, &other.path, "附件.pdf")
            .unwrap()
            .already_allowed(&restored));
        assert!(!LinkGrant::resolve(&restored, &source.path, "另一份.pdf")
            .unwrap()
            .already_allowed(&restored));
        assert!(LinkGrant::resolve(&restored, "external:fake/原件.md", "附件.pdf").is_err());
        let missing = LinkGrant::resolve(&restored, &source.path, "已移动.md").unwrap_err();
        assert_eq!(missing.code, "missing");
        assert!(missing.message.contains("已移动.md"));
        fs::rename(dir.path().join("附件.pdf"), dir.path().join("旧.pdf")).unwrap();
        fs::write(dir.path().join("附件.pdf"), "new").unwrap();
        let changed = LinkGrant::resolve(&restored, &source.path, "附件.pdf").unwrap();
        assert!(link.verify(&changed).is_err());
        assert!(!changed.already_allowed(&restored));
        let file = &mut restored.link_grants[0];
        assert!(file.saved(&link.target, &link.target_id, &changed.target_id));
        assert!(changed.already_allowed(&restored));
    }
}
