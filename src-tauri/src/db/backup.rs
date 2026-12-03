use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

use chrono::Local;
use rusqlite::{backup::Backup, Connection};

use crate::error::AppResult;

/// Genera un respaldo consistente de SQLite usando la API nativa `sqlite3_backup`
/// (segura incluso con WAL activo) y rota los archivos antiguos manteniendo `max_keep`.
pub fn create_rotating_backup(
    src_conn: &Connection,
    backups_dir: &Path,
    max_keep: usize,
) -> AppResult<(PathBuf, usize)> {
    fs::create_dir_all(backups_dir)?;

    let timestamp = Local::now().format("%Y%m%d_%H%M%S_%3f");
    let backup_filename = format!("nomina_{timestamp}.db");
    let backup_path = backups_dir.join(&backup_filename);

    {
        let mut dst_conn = Connection::open(&backup_path)?;
        let backup = Backup::new(src_conn, &mut dst_conn)?;
        backup.run_to_completion(100, Duration::from_millis(5), None)?;
    }

    let total_after_rotation = rotate_backups(backups_dir, max_keep)?;
    Ok((backup_path, total_after_rotation))
}

/// Lista los respaldos `.db` en `backups_dir` ordenados por nombre (cronológico)
/// y elimina los excedentes más antiguos por encima de `max_keep`.
pub fn rotate_backups(backups_dir: &Path, max_keep: usize) -> AppResult<usize> {
    if !backups_dir.exists() {
        return Ok(0);
    }

    let mut files: Vec<PathBuf> = fs::read_dir(backups_dir)?
        .filter_map(|entry| entry.ok())
        .map(|entry| entry.path())
        .filter(|path| {
            path.is_file()
                && path
                    .file_name()
                    .and_then(|n| n.to_str())
                    .is_some_and(|n| n.starts_with("nomina_") && n.ends_with(".db"))
        })
        .collect();

    files.sort();

    if max_keep > 0 && files.len() > max_keep {
        let excess = files.len() - max_keep;
        for old_file in files.drain(0..excess) {
            fs::remove_file(old_file)?;
        }
    }

    Ok(files.len())
}

/// Lista la ruta del respaldo más reciente y la cantidad total de respaldos existentes.
pub fn backup_summary(backups_dir: &Path) -> AppResult<(Option<PathBuf>, usize)> {
    if !backups_dir.exists() {
        return Ok((None, 0));
    }

    let mut files: Vec<PathBuf> = fs::read_dir(backups_dir)?
        .filter_map(|entry| entry.ok())
        .map(|entry| entry.path())
        .filter(|path| {
            path.is_file()
                && path
                    .file_name()
                    .and_then(|n| n.to_str())
                    .is_some_and(|n| n.starts_with("nomina_") && n.ends_with(".db"))
        })
        .collect();

    files.sort();
    let count = files.len();
    let latest = files.pop();
    Ok((latest, count))
}
