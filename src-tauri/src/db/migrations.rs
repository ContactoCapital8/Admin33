use rusqlite::Connection;

use crate::error::{AppError, AppResult};

struct Migration {
    version: i64,
    nombre: &'static str,
    sql: &'static str,
}

const MIGRATIONS: &[Migration] = &[
    Migration {
        version: 1,
        nombre: "001_initial",
        sql: include_str!("../../migrations/001_initial.sql"),
    },
    Migration {
        version: 2,
        nombre: "002_patrones_horas_tarjeta_variable",
        sql: include_str!("../../migrations/002_patrones_horas_tarjeta_variable.sql"),
    },
    Migration {
        version: 3,
        nombre: "003_tablero_personal_y_expediente",
        sql: include_str!("../../migrations/003_tablero_personal_y_expediente.sql"),
    },
    Migration {
        version: 4,
        nombre: "004_agenda_y_vacaciones",
        sql: include_str!("../../migrations/004_agenda_y_vacaciones.sql"),
    },
    Migration {
        version: 5,
        nombre: "005_solicitudes_empleo",
        sql: include_str!("../../migrations/005_solicitudes_empleo.sql"),
    },
];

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

        // Apagamos temporalmente FK fuera de la transacción para reconstrucciones de tablas en SQLite
        conn.execute_batch("PRAGMA foreign_keys = OFF;")?;
        let res = (|| -> AppResult<()> {
            let tx = conn.transaction()?;
            tx.execute_batch(migration.sql)?;
            tx.execute(
                "INSERT INTO schema_migrations (version, nombre) VALUES (?1, ?2)",
                rusqlite::params![migration.version, migration.nombre],
            )?;
            tx.commit()?;
            Ok(())
        })();
        conn.execute_batch("PRAGMA foreign_keys = ON;")?;
        res?;

        let mut fk_stmt = conn.prepare("PRAGMA foreign_key_check;")?;
        let mut rows = fk_stmt.query([])?;
        if rows.next()?.is_some() {
            return Err(AppError::Integridad(format!(
                "La migración {} dejó llaves foráneas inválidas",
                migration.nombre
            )));
        }
    }

    let (max_version, count): (i64, usize) = conn.query_row(
        "SELECT COALESCE(MAX(version), 0), COUNT(*) FROM schema_migrations",
        [],
        |row| Ok((row.get(0)?, row.get::<_, i64>(1)? as usize)),
    )?;

    Ok((max_version, count))
}
