pub mod backup;
pub mod migrations;

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use rusqlite::Connection;
use serde::Serialize;

use crate::error::{AppError, AppResult};

const DEFAULT_MAX_BACKUPS: usize = 15;

/// Diagnóstico retornado al inicializar o verificar la base de datos.
#[derive(Debug, Clone, Serialize)]
pub struct DbHealthSnapshot {
    pub db_path: String,
    pub backups_dir: String,
    pub journal_mode: String,
    pub foreign_keys_enabled: bool,
    pub integrity_ok: bool,
    pub integrity_message: String,
    pub schema_version: i64,
    pub applied_migrations: usize,
    pub last_backup_path: Option<String>,
    pub total_backups: usize,
}

/// Gestor central de SQLite para la aplicación offline.
/// Garantiza configuración WAL, llaves foráneas activas, migraciones y respaldos locales.
pub struct DbManager {
    db_path: PathBuf,
    backups_dir: PathBuf,
    max_backups: usize,
    conn_lock: Mutex<Connection>,
}

impl DbManager {
    /// Inicializa SQLite en `data_dir/nomina.db` y `data_dir/backups/`,
    /// aplica pragmas obligatorios, corre migraciones, valida integridad y crea respaldo de arranque.
    pub fn initialize_at(data_dir: &Path) -> AppResult<(Self, DbHealthSnapshot)> {
        fs::create_dir_all(data_dir)?;
        let backups_dir = data_dir.join("backups");
        fs::create_dir_all(&backups_dir)?;

        let db_path = data_dir.join("nomina.db");
        let mut conn = open_configured_connection(&db_path)?;

        let (schema_version, applied_migrations) = migrations::run_migrations(&mut conn)?;
        let (integrity_ok, integrity_message) = check_integrity(&conn)?;
        if !integrity_ok {
            return Err(AppError::Integridad(integrity_message));
        }

        let (backup_path, total_backups) =
            backup::create_rotating_backup(&conn, &backups_dir, DEFAULT_MAX_BACKUPS)?;

        let (journal_mode, foreign_keys_enabled) = read_connection_pragmas(&conn)?;

        let snapshot = DbHealthSnapshot {
            db_path: db_path.to_string_lossy().into_owned(),
            backups_dir: backups_dir.to_string_lossy().into_owned(),
            journal_mode,
            foreign_keys_enabled,
            integrity_ok,
            integrity_message,
            schema_version,
            applied_migrations,
            last_backup_path: Some(backup_path.to_string_lossy().into_owned()),
            total_backups,
        };

        let manager = Self {
            db_path,
            backups_dir,
            max_backups: DEFAULT_MAX_BACKUPS,
            conn_lock: Mutex::new(conn),
        };

        Ok((manager, snapshot))
    }

    /// Ejecuta un chequeo en vivo de conexión, pragmas, integridad y resumen de respaldos.
    pub fn health_snapshot(&self) -> AppResult<DbHealthSnapshot> {
        let conn = self
            .conn_lock
            .lock()
            .map_err(|_| AppError::Integridad("Bloqueo de conexión SQLite envenenado".into()))?;

        let (integrity_ok, integrity_message) = check_integrity(&conn)?;
        let (journal_mode, foreign_keys_enabled) = read_connection_pragmas(&conn)?;
        let (schema_version, applied_migrations): (i64, usize) = conn.query_row(
            "SELECT COALESCE(MAX(version), 0), COUNT(*) FROM schema_migrations",
            [],
            |row| Ok((row.get(0)?, row.get::<_, i64>(1)? as usize)),
        )?;

        let (last_backup, total_backups) = backup::backup_summary(&self.backups_dir)?;

        Ok(DbHealthSnapshot {
            db_path: self.db_path.to_string_lossy().into_owned(),
            backups_dir: self.backups_dir.to_string_lossy().into_owned(),
            journal_mode,
            foreign_keys_enabled,
            integrity_ok,
            integrity_message,
            schema_version,
            applied_migrations,
            last_backup_path: last_backup.map(|p| p.to_string_lossy().into_owned()),
            total_backups,
        })
    }

    /// Dispara un respaldo manual consistente en la carpeta `backups/`.
    pub fn create_manual_backup(&self) -> AppResult<String> {
        let conn = self
            .conn_lock
            .lock()
            .map_err(|_| AppError::Integridad("Bloqueo de conexión SQLite envenenado".into()))?;

        let (path, _) =
            backup::create_rotating_backup(&conn, &self.backups_dir, self.max_backups)?;
        Ok(path.to_string_lossy().into_owned())
    }

    /// Permite ejecutar operaciones sobre la conexión compartida manteniendo los pragmas.
    pub fn with_conn<F, T>(&self, f: F) -> AppResult<T>
    where
        F: FnOnce(&mut Connection) -> AppResult<T>,
    {
        let mut conn = self
            .conn_lock
            .lock()
            .map_err(|_| AppError::Integridad("Bloqueo de conexión SQLite envenenado".into()))?;
        f(&mut conn)
    }
}

/// Abre una conexión SQLite aplicando los pragmas obligatorios del sistema.
pub fn open_configured_connection(db_path: &Path) -> AppResult<Connection> {
    let conn = Connection::open(db_path)?;
    conn.execute_batch(
        "PRAGMA journal_mode = WAL;
         PRAGMA synchronous = NORMAL;
         PRAGMA foreign_keys = ON;
         PRAGMA busy_timeout = 5000;",
    )?;
    Ok(conn)
}

fn read_connection_pragmas(conn: &Connection) -> AppResult<(String, bool)> {
    let journal_mode: String = conn.query_row("PRAGMA journal_mode;", [], |row| row.get(0))?;
    let fk: i64 = conn.query_row("PRAGMA foreign_keys;", [], |row| row.get(0))?;
    Ok((journal_mode, fk == 1))
}

fn check_integrity(conn: &Connection) -> AppResult<(bool, String)> {
    let msg: String = conn.query_row("PRAGMA integrity_check;", [], |row| row.get(0))?;
    if !msg.eq_ignore_ascii_case("ok") {
        return Ok((false, msg));
    }

    let mut stmt = conn.prepare("PRAGMA foreign_key_check;")?;
    let mut rows = stmt.query([])?;
    if rows.next()?.is_some() {
        return Ok((
            false,
            "Se detectaron violaciones de integridad referencial (foreign_key_check)".into(),
        ));
    }

    Ok((true, msg))
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::params;
    use tempfile::TempDir;

    fn seed_sucursal_empleado_salario_periodo(conn: &Connection) -> (i64, i64, i64, i64) {
        conn.execute(
            "INSERT INTO sucursales (codigo, nombre) VALUES ('SUC01', 'Matriz')",
            [],
        )
        .unwrap();
        let sucursal_id = conn.last_insert_rowid();

        conn.execute(
            "INSERT INTO empleados (
                numero_empleado, nombre_completo, sucursal_id, puesto,
                fecha_ingreso, estado, esquema_pago, monto_tarjeta_fijo_centavos
             ) VALUES ('EMP-001', 'Ana López', ?1, 'Cajera', '2026-01-01', 'ACTIVO', 'MIXTO', 200000)",
            params![sucursal_id],
        )
        .unwrap();
        let empleado_id = conn.last_insert_rowid();

        conn.execute(
            "INSERT INTO salarios_historial (
                empleado_id, sueldo_base_centavos, sueldo_diario_centavos,
                fecha_inicio, fecha_fin, motivo_cambio
             ) VALUES (?1, 450000, 30000, '2026-01-01', NULL, 'Alta inicial')",
            params![empleado_id],
        )
        .unwrap();
        let salario_id = conn.last_insert_rowid();

        conn.execute(
            "INSERT INTO periodos (
                codigo, nombre, tipo_periodo, fecha_inicio, fecha_fin, fecha_pago, dias_periodo, estado
             ) VALUES ('2026-Q01', '1ra Quincena Ene', 'QUINCENAL', '2026-01-01', '2026-01-15', '2026-01-15', 15, 'BORRADOR')",
            [],
        )
        .unwrap();
        let periodo_id = conn.last_insert_rowid();

        (sucursal_id, empleado_id, salario_id, periodo_id)
    }

    #[test]
    fn inicializa_wal_fk_migraciones_y_backup_automatico() {
        let tmp = TempDir::new().unwrap();
        let (manager, snap) = DbManager::initialize_at(tmp.path()).unwrap();

        assert_eq!(snap.journal_mode.to_lowercase(), "wal");
        assert!(snap.foreign_keys_enabled);
        assert!(snap.integrity_ok);
        assert_eq!(snap.schema_version, 3);
        assert_eq!(snap.applied_migrations, 3);
        assert_eq!(snap.total_backups, 1);
        assert!(Path::new(snap.last_backup_path.as_ref().unwrap()).exists());

        // Re-ejecutar migraciones debe ser completamente idempotente.
        manager
            .with_conn(|conn| {
                let (ver, count) = migrations::run_migrations(conn)?;
                assert_eq!(ver, 3);
                assert_eq!(count, 3);
                Ok(())
            })
            .unwrap();
    }

    #[test]
    fn rotacion_de_respaldos_respeta_limite() {
        let tmp = TempDir::new().unwrap();
        let (manager, _) = DbManager::initialize_at(tmp.path()).unwrap();
        let backups_dir = tmp.path().join("backups");

        manager
            .with_conn(|conn| {
                for _ in 0..5 {
                    std::thread::sleep(std::time::Duration::from_millis(2));
                    backup::create_rotating_backup(conn, &backups_dir, 3)?;
                }
                Ok(())
            })
            .unwrap();

        let (_, total) = backup::backup_summary(&backups_dir).unwrap();
        assert_eq!(total, 3);
    }

    #[test]
    fn candado_1_prohibe_pago_doble_mismo_empleado_y_periodo() {
        let tmp = TempDir::new().unwrap();
        let (manager, _) = DbManager::initialize_at(tmp.path()).unwrap();

        manager
            .with_conn(|conn| {
                let (suc_id, emp_id, sal_id, per_id) = seed_sucursal_empleado_salario_periodo(conn);

                conn.execute(
                    "INSERT INTO recibos (
                        periodo_id, empleado_id, sucursal_id, salario_historial_id,
                        sueldo_base_usado_centavos, sueldo_diario_usado_centavos, esquema_pago_usado,
                        total_percepciones_centavos, total_deducciones_centavos, neto_centavos,
                        pago_tarjeta_centavos, pago_efectivo_centavos
                     ) VALUES (?1, ?2, ?3, ?4, 450000, 30000, 'MIXTO', 450000, 0, 450000, 200000, 250000)",
                    params![per_id, emp_id, suc_id, sal_id],
                )?;

                let dup = conn.execute(
                    "INSERT INTO recibos (
                        periodo_id, empleado_id, sucursal_id, salario_historial_id,
                        sueldo_base_usado_centavos, sueldo_diario_usado_centavos, esquema_pago_usado,
                        total_percepciones_centavos, total_deducciones_centavos, neto_centavos,
                        pago_tarjeta_centavos, pago_efectivo_centavos
                     ) VALUES (?1, ?2, ?3, ?4, 450000, 30000, 'MIXTO', 450000, 0, 450000, 200000, 250000)",
                    params![per_id, emp_id, suc_id, sal_id],
                );
                assert!(dup.is_err(), "Debe bloquear pago doble con UNIQUE(empleado_id, periodo_id)");
                Ok(())
            })
            .unwrap();
    }

    #[test]
    fn candado_2_prohibe_dos_salarios_vigentes_abiertos() {
        let tmp = TempDir::new().unwrap();
        let (manager, _) = DbManager::initialize_at(tmp.path()).unwrap();

        manager
            .with_conn(|conn| {
                let (_, emp_id, _, _) = seed_sucursal_empleado_salario_periodo(conn);
                let second_open = conn.execute(
                    "INSERT INTO salarios_historial (
                        empleado_id, sueldo_base_centavos, sueldo_diario_centavos,
                        fecha_inicio, fecha_fin, motivo_cambio
                     ) VALUES (?1, 500000, 33333, '2026-02-01', NULL, 'Aumento sin cerrar anterior')",
                    params![emp_id],
                );
                assert!(second_open.is_err(), "No puede haber dos salarios vigentes con fecha_fin NULL");
                Ok(())
            })
            .unwrap();
    }

    #[test]
    fn candado_4_exige_motivo_en_ajuste_manual_e_inmutabilidad_audit_log() {
        let tmp = TempDir::new().unwrap();
        let (manager, _) = DbManager::initialize_at(tmp.path()).unwrap();

        manager
            .with_conn(|conn| {
                let (suc_id, emp_id, sal_id, per_id) = seed_sucursal_empleado_salario_periodo(conn);

                conn.execute(
                    "INSERT INTO recibos (
                        periodo_id, empleado_id, sucursal_id, salario_historial_id,
                        sueldo_base_usado_centavos, sueldo_diario_usado_centavos, esquema_pago_usado,
                        total_percepciones_centavos, total_deducciones_centavos, neto_centavos,
                        pago_tarjeta_centavos, pago_efectivo_centavos
                     ) VALUES (?1, ?2, ?3, ?4, 450000, 30000, 'MIXTO', 450000, 0, 450000, 200000, 250000)",
                    params![per_id, emp_id, suc_id, sal_id],
                )?;
                let recibo_id = conn.last_insert_rowid();

                // Ajuste manual sin motivo debe fallar por CHECK.
                let sin_motivo = conn.execute(
                    "INSERT INTO recibo_partidas (
                        recibo_id, naturaleza, categoria, concepto, monto_centavos,
                        es_ajuste_manual, motivo_ajuste
                     ) VALUES (?1, 'PERCEPCION', 'AJUSTE_AUDITADO', 'Ajuste', 10000, 1, '   ')",
                    params![recibo_id],
                );
                assert!(sin_motivo.is_err());

                // Audit log es append-only: UPDATE y DELETE deben fallar.
                conn.execute(
                    "INSERT INTO audit_log (tabla, registro_id, accion, motivo) VALUES ('recibos', ?1, 'PRUEBA', 'Registro inicial')",
                    params![recibo_id],
                )?;
                let log_id = conn.last_insert_rowid();

                let upd = conn.execute(
                    "UPDATE audit_log SET motivo = 'Alterado' WHERE id = ?1",
                    params![log_id],
                );
                let del = conn.execute("DELETE FROM audit_log WHERE id = ?1", params![log_id]);
                assert!(upd.is_err());
                assert!(del.is_err());
                Ok(())
            })
            .unwrap();
    }

    #[test]
    fn candado_5_protege_recibo_congelado_de_periodo_cerrado() {
        let tmp = TempDir::new().unwrap();
        let (manager, _) = DbManager::initialize_at(tmp.path()).unwrap();

        manager
            .with_conn(|conn| {
                let (suc_id, emp_id, sal_id, per_id) = seed_sucursal_empleado_salario_periodo(conn);

                conn.execute(
                    "INSERT INTO recibos (
                        periodo_id, empleado_id, sucursal_id, salario_historial_id,
                        sueldo_base_usado_centavos, sueldo_diario_usado_centavos, esquema_pago_usado,
                        total_percepciones_centavos, total_deducciones_centavos, neto_centavos,
                        pago_tarjeta_centavos, pago_efectivo_centavos, congelado
                     ) VALUES (?1, ?2, ?3, ?4, 450000, 30000, 'MIXTO', 450000, 0, 450000, 200000, 250000, 1)",
                    params![per_id, emp_id, suc_id, sal_id],
                )?;
                let recibo_id = conn.last_insert_rowid();

                let upd = conn.execute(
                    "UPDATE recibos SET pago_efectivo_centavos = 0 WHERE id = ?1",
                    params![recibo_id],
                );
                let ins_partida = conn.execute(
                    "INSERT INTO recibo_partidas (
                        recibo_id, naturaleza, categoria, concepto, monto_centavos
                     ) VALUES (?1, 'PERCEPCION', 'BONO', 'Bono tardío', 5000)",
                    params![recibo_id],
                );
                assert!(upd.is_err(), "No debe permitir modificar un recibo congelado");
                assert!(ins_partida.is_err(), "No debe permitir agregar partidas a un recibo congelado");
                Ok(())
            })
            .unwrap();
    }
}
