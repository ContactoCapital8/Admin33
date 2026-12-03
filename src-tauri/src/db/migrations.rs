use rusqlite::Connection;

use crate::error::AppResult;

struct Migration {
    version: i64,
    nombre: &'static str,
    sql: &'static str,
}

const MIGRATIONS: &[Migration] = &[Migration {
    version: 1,
    nombre: "001_initial",
    sql: include_str!("../../migrations/001_initial.sql"),
}];

/// Ejecuta todas las migraciones pendientes dentro de transacciones atómicas.
/// Devuelve la versión más alta aplicada y el conteo total de migraciones registradas.
pub fn run_migrations(conn: &mut Connection) -> AppResult<(i64, usize)> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS schema_migrations (
            version     INTEGER PRIMARY KEY,
            nombre      TEXT NOT NULL,
            applied_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
        );",
    )?;

    for migration in MIGRATIONS {
        let already_applied: bool = conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM schema_migrations WHERE version = ?1)",
            [migration.version],
            |row| row.get(0),
        )?;

        if already_applied {
            continue;
        }

        let tx = conn.transaction()?;
        tx.execute_batch(migration.sql)?;
        tx.execute(
            "INSERT INTO schema_migrations (version, nombre) VALUES (?1, ?2)",
            rusqlite::params![migration.version, migration.nombre],
        )?;
        tx.commit()?;
    }

    let (max_version, count): (i64, usize) = conn.query_row(
        "SELECT COALESCE(MAX(version), 0), COUNT(*) FROM schema_migrations",
        [],
        |row| Ok((row.get(0)?, row.get::<_, i64>(1)? as usize)),
    )?;

    Ok((max_version, count))
}
