use std::path::Path;

use serde::Deserialize;

use crate::error::AppError;
use crate::fs_util::write_file_atomic;
use crate::index::resolve_in_root;

use super::read::{content_hash, read_note_dir};
use super::save::SaveNoteOutput;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveCommandVarsInput {
    pub html: String,
    pub expected_hash: String,
}

// Yalnız tek görünürlük özniteliğinin eklenmesi veya kaldırılması kabul edilir.
fn visibility_change_only(before: &str, after: &str) -> bool {
    if before == after { return true; }
    let prefix: usize = before.chars().zip(after.chars()).take_while(|(a, b)| a == b).map(|(c, _)| c.len_utf8()).sum();
    let suffix: usize = before[prefix..].chars().rev().zip(after[prefix..].chars().rev())
        .take_while(|(a, b)| a == b).map(|(c, _)| c.len_utf8()).sum();
    let removed = &before[prefix..before.len() - suffix];
    let added = &after[prefix..after.len() - suffix];
    let attribute = if removed.is_empty() { added } else if added.is_empty() { removed } else { return false; };
    let Some((name, value)) = attribute.trim().split_once('=') else { return false; };
    name.trim().eq_ignore_ascii_case("data-htnote-vars") && matches!(value.trim(), "\"hidden\"" | "'hidden'" | "hidden")
}

pub fn save_command_vars_dir(dir: &Path, input: SaveCommandVarsInput) -> Result<SaveNoteOutput, AppError> {
    let base = read_note_dir(dir)?;
    if base.content_hash != input.expected_hash {
        return Err(AppError::Conflict("Note content changed on disk".into()));
    }
    if !visibility_change_only(&base.html, &input.html) {
        return Err(AppError::InvalidName("Only command variable visibility may change".into()));
    }
    // Genel kayıt başlık metadata'sını eşitler; burada HTML'in diğer baytları korunur.
    write_file_atomic(&resolve_in_root(dir, "index.html")?, input.html.as_bytes())?;
    Ok(SaveNoteOutput {
        metadata: base.metadata,
        content_hash: content_hash(input.html.as_bytes(), base.css.as_deref().map(str::as_bytes), base.js.as_deref().map(str::as_bytes)),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use crate::notes::model::{write_metadata_atomic, NoteMetadata};

    #[test]
    fn preserves_source_and_other_files_and_rejects_conflicts_and_broader_edits() {
        let dir = tempfile::tempdir().unwrap();
        let html = "<!doctype html>\r\n<!-- Türkçe 📝 --><html><head><title>Old title</title></head><body><li class='htnote-commands-item'>keep</li></body></html>";
        fs::write(dir.path().join("index.html"), html).unwrap();
        fs::write(dir.path().join("style.css"), " \r\n").unwrap();
        fs::write(dir.path().join("script.js"), "run();\r\n").unwrap();
        write_metadata_atomic(&dir.path().join("metadata.json"), &NoteMetadata::new("Different title")).unwrap();
        let metadata = fs::read(dir.path().join("metadata.json")).unwrap();
        let base = read_note_dir(dir.path()).unwrap();
        let updated = html.replace("class='htnote-commands-item'", "class='htnote-commands-item' data-htnote-vars=\"hidden\"");
        let result = save_command_vars_dir(dir.path(), SaveCommandVarsInput { html: updated.clone(), expected_hash: base.content_hash.clone() }).unwrap();
        assert_eq!(fs::read(dir.path().join("index.html")).unwrap(), updated.as_bytes());
        assert_eq!(fs::read(dir.path().join("metadata.json")).unwrap(), metadata);
        assert_eq!(fs::read(dir.path().join("style.css")).unwrap(), b" \r\n");
        assert_eq!(fs::read(dir.path().join("script.js")).unwrap(), b"run();\r\n");
        assert_eq!(read_note_dir(dir.path()).unwrap().content_hash, result.content_hash);
        assert!(matches!(save_command_vars_dir(dir.path(), SaveCommandVarsInput { html: html.into(), expected_hash: base.content_hash }), Err(AppError::Conflict(_))));
        assert!(matches!(save_command_vars_dir(dir.path(), SaveCommandVarsInput { html: updated.replace("keep", "changed"), expected_hash: result.content_hash.clone() }), Err(AppError::InvalidName(_))));
        let restored = updated.replace("data-htnote-vars=\"hidden\"", "");
        save_command_vars_dir(dir.path(), SaveCommandVarsInput { html: restored.clone(), expected_hash: result.content_hash }).unwrap();
        assert_eq!(fs::read(dir.path().join("index.html")).unwrap(), restored.as_bytes());
    }

    #[test]
    fn accepts_original_attribute_spelling_but_no_other_changes() {
        for attr in ["data-htnote-vars=\"hidden\"", "DATA-HTNOTE-VARS = 'hidden'", "data-htnote-vars=hidden"] {
            assert!(visibility_change_only(&format!("<li {attr}>"), "<li >"));
        }
        for source in ["<li data-htnote-vars='shown'>", "<li data-htnote-vars='hidden' onclick='run()'>", "<li title='hidden'>"] {
            assert!(!visibility_change_only("<li >", source));
        }
    }
}
