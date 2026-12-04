use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Nonce};
use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine;
use chrono::Local;
use hmac::Hmac;
use pbkdf2::pbkdf2;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use sha2::Sha256;

use crate::domain::audit::registrar_auditoria;
use crate::error::{AppError, AppResult};

const PBKDF2_ITERATIONS: u32 = 100_000;
const BACKUP_MAGIC: &[u8; 5] = b"RHBK1";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UsuarioLocal {
    pub id: i64,
    pub username: String,
    pub nombre_completo: String,
    pub rol: String,
    pub activo: bool,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SesionActual {
    pub usuarios_configurados: bool,
    pub autenticado: bool,
    pub usuario: Option<UsuarioLocal>,
}

/// Estado en memoria de la sesión local del usuario autenticado.
pub struct SessionState {
    inner: Mutex<Option<UsuarioLocal>>,
}

impl Default for SessionState {
    fn default() -> Self {
        Self {
            inner: Mutex::new(None),
        }
    }
}

impl SessionState {
    pub fn get(&self) -> Option<UsuarioLocal> {
        self.inner.lock().ok().and_then(|g| g.clone())
    }

    pub fn set(&self, user: Option<UsuarioLocal>) {
        if let Ok(mut g) = self.inner.lock() {
            *g = user;
        }
    }

    pub fn actor_name(&self) -> String {
        self.get()
            .map(|u| format!("{} ({})", u.username, u.rol))
            .unwrap_or_else(|| "SISTEMA_LOCAL".to_string())
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct CrearUsuarioInput {
    pub username: String,
    pub nombre_completo: String,
    pub rol: String,
    pub password: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct RespaldoCifradoInfo {
    pub ruta_archivo: String,
    pub bytes_totales: usize,
}

fn random_bytes<const N: usize>() -> AppResult<[u8; N]> {
    let mut buf = [0u8; N];
    getrandom::getrandom(&mut buf)
        .map_err(|e| AppError::Integridad(format!("Error generando entropía aleatoria: {e}")))?;
    Ok(buf)
}

fn derive_key_32(password: &str, salt: &[u8]) -> AppResult<[u8; 32]> {
    let mut key = [0u8; 32];
    pbkdf2::<Hmac<Sha256>>(password.as_bytes(), salt, PBKDF2_ITERATIONS, &mut key)
        .map_err(|e| AppError::Integridad(format!("Error derivando clave PBKDF2: {e}")))?;
    Ok(key)
}

/// Genera un hash PBKDF2-HMAC-SHA256 con sal aleatoria de 16 bytes.
pub fn hash_password(password: &str) -> AppResult<String> {
    if password.len() < 6 {
        return Err(AppError::Validacion(
            "La contraseña debe tener al menos 6 caracteres".into(),
        ));
    }
    let salt = random_bytes::<16>()?;
    let derived = derive_key_32(password, &salt)?;
    Ok(format!(
        "pbkdf2_sha256${PBKDF2_ITERATIONS}${}${}",
        B64.encode(salt),
        B64.encode(derived)
    ))
}

/// Verifica una contraseña contra el hash almacenado usando comparación en tiempo constante.
pub fn verify_password(password: &str, stored: &str) -> bool {
    let parts: Vec<&str> = stored.split('$').collect();
    if parts.len() != 4 || parts[0] != "pbkdf2_sha256" {
        return false;
    }
    let Ok(iters) = parts[1].parse::<u32>() else {
        return false;
    };
    let Ok(salt) = B64.decode(parts[2]) else {
        return false;
    };
    let Ok(expected) = B64.decode(parts[3]) else {
        return false;
    };
    if expected.len() != 32 {
        return false;
    }
    let mut candidate = [0u8; 32];
    if pbkdf2::<Hmac<Sha256>>(password.as_bytes(), &salt, iters, &mut candidate).is_err() {
        return false;
    }
    // Comparación en tiempo constante
    let mut diff: u8 = 0;
    for (a, b) in candidate.iter().zip(expected.iter()) {
        diff |= a ^ b;
    }
    diff == 0
}

/// Enmascara datos sensibles (CURP, RFC, NSS, CLABE) para roles de solo consulta.
pub fn enmascarar_dato_sensible(valor: &str) -> String {
    let trimmed = valor.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    let chars: Vec<char> = trimmed.chars().collect();
    if chars.len() <= 4 {
        return "*".repeat(chars.len());
    }
    let visible: String = chars[chars.len() - 4..].iter().collect();
    format!("{}{visible}", "*".repeat(chars.len() - 4))
}

/// Cifra bytes localmente con AES-256-GCM y clave derivada con PBKDF2-HMAC-SHA256.
pub fn cifrar_bytes_sensibles(datos: &[u8], passphrase: &str) -> AppResult<Vec<u8>> {
    if passphrase.len() < 8 {
        return Err(AppError::Validacion(
            "La clave de cifrado debe tener al menos 8 caracteres".into(),
        ));
    }
    let salt = random_bytes::<16>()?;
    let nonce_bytes = random_bytes::<12>()?;
    let key = derive_key_32(passphrase, &salt)?;

    let cipher = Aes256Gcm::new_from_slice(&key)
        .map_err(|e| AppError::Integridad(format!("Error inicializando AES-GCM: {e}")))?;
    let nonce = Nonce::from_slice(&nonce_bytes);
    let ciphertext = cipher
        .encrypt(nonce, datos)
        .map_err(|e| AppError::Integridad(format!("Error cifrando datos locales: {e}")))?;

    let mut out = Vec::with_capacity(BACKUP_MAGIC.len() + 16 + 12 + ciphertext.len());
    out.extend_from_slice(BACKUP_MAGIC);
    out.extend_from_slice(&salt);
    out.extend_from_slice(&nonce_bytes);
    out.extend_from_slice(&ciphertext);
    Ok(out)
}

/// Descifra y verifica integridad autenticada (GCM) de un paquete cifrado localmente.
pub fn descifrar_bytes_sensibles(paquete: &[u8], passphrase: &str) -> AppResult<Vec<u8>> {
    let header_len = BACKUP_MAGIC.len() + 16 + 12;
    if paquete.len() <= header_len || &paquete[..5] != BACKUP_MAGIC {
        return Err(AppError::Validacion(
            "Formato de archivo cifrado inválido o dañado".into(),
        ));
    }
    let salt = &paquete[5..21];
    let nonce_bytes = &paquete[21..33];
    let ciphertext = &paquete[33..];

    let key = derive_key_32(passphrase, salt)?;
    let cipher = Aes256Gcm::new_from_slice(&key)
        .map_err(|e| AppError::Integridad(format!("Error inicializando AES-GCM: {e}")))?;
    let nonce = Nonce::from_slice(nonce_bytes);
    cipher
        .decrypt(nonce, ciphertext)
        .map_err(|_| AppError::Validacion("Contraseña incorrecta o respaldo cifrado corrupto".into()))
}

pub fn contar_usuarios_activos(conn: &Connection) -> AppResult<i64> {
    conn.query_row(
        "SELECT COUNT(*) FROM usuarios_locales WHERE activo = 1",
        [],
        |r| r.get(0),
    )
    .map_err(AppError::Sqlite)
}

pub fn estado_sesion_actual(conn: &Connection, session: &SessionState) -> AppResult<SesionActual> {
    let total_usuarios = contar_usuarios_activos(conn)?;
    let user = session.get();
    Ok(SesionActual {
        usuarios_configurados: total_usuarios > 0,
        autenticado: total_usuarios == 0 || user.is_some(),
        usuario: user,
    })
}

/// Valida que el usuario tenga uno de los roles permitidos cuando el control de acceso está activo.
pub fn exigir_rol(
    conn: &Connection,
    session: &SessionState,
    roles_permitidos: &[&str],
) -> AppResult<String> {
    let total = contar_usuarios_activos(conn)?;
    if total == 0 {
        return Ok("SISTEMA_LOCAL".into());
    }
    let Some(u) = session.get() else {
        return Err(AppError::ReglaNegocio(
            "Debes iniciar sesión local para realizar esta operación".into(),
        ));
    };
    if !roles_permitidos.iter().any(|r| *r == u.rol) {
        return Err(AppError::ReglaNegocio(format!(
            "Tu rol '{}' no tiene permisos para esta operación (requiere: {})",
            u.rol,
            roles_permitidos.join(" o ")
        )));
    }
    Ok(format!("{} ({})", u.username, u.rol))
}

pub fn listar_usuarios_locales(conn: &Connection) -> AppResult<Vec<UsuarioLocal>> {
    let mut stmt = conn.prepare(
        "SELECT id, username, nombre_completo, rol, activo, created_at
         FROM usuarios_locales
         ORDER BY (rol = 'ADMIN') DESC, username ASC",
    )?;
    let rows = stmt.query_map([], |r| {
        Ok(UsuarioLocal {
            id: r.get(0)?,
            username: r.get(1)?,
            nombre_completo: r.get(2)?,
            rol: r.get(3)?,
            activo: r.get::<_, i64>(4)? == 1,
            created_at: r.get(5)?,
        })
    })?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

/// Crea un usuario local. Si aún no existen usuarios en la base, permite crear el primer `ADMIN` sin sesión previa.
pub fn crear_usuario_local(
    conn: &mut Connection,
    session: &SessionState,
    input: CrearUsuarioInput,
) -> AppResult<UsuarioLocal> {
    let total_existentes: i64 =
        conn.query_row("SELECT COUNT(*) FROM usuarios_locales", [], |r| r.get(0))?;
    let rol = input.rol.trim().to_uppercase();
    if !matches!(rol.as_str(), "ADMIN" | "NOMINA" | "CONSULTA") {
        return Err(AppError::Validacion(
            "Rol inválido: use ADMIN, NOMINA o CONSULTA".into(),
        ));
    }

    let actor = if total_existentes == 0 {
        if rol != "ADMIN" {
            return Err(AppError::Validacion(
                "El primer usuario configurado debe tener rol ADMIN".into(),
            ));
        }
        "INICIALIZACION_ADMIN".to_string()
    } else {
        exigir_rol(conn, session, &["ADMIN"])?
    };

    let username = input.username.trim().to_lowercase();
    let nombre_completo = input.nombre_completo.trim().to_string();
    if username.is_empty() || nombre_completo.is_empty() {
        return Err(AppError::Validacion(
            "Usuario y nombre completo son obligatorios".into(),
        ));
    }
    let hash = hash_password(&input.password)?;

    let tx = conn.transaction()?;
    tx.execute(
        "INSERT INTO usuarios_locales (username, nombre_completo, rol, password_hash, activo)
         VALUES (?1, ?2, ?3, ?4, 1)",
        params![username, nombre_completo, rol, hash],
    )?;
    let id = tx.last_insert_rowid();

    registrar_auditoria(
        &tx,
        "usuarios_locales",
        Some(id),
        "CREAR_USUARIO",
        &format!("Alta de usuario local '{username}' con rol {rol}"),
        None,
        Some(&serde_json::json!({"username": username, "rol": rol}).to_string()),
        &actor,
    )?;
    tx.commit()?;

    obtener_usuario_por_id(conn, id)
}

pub fn iniciar_sesion_local(
    conn: &Connection,
    session: &SessionState,
    username: &str,
    password: &str,
) -> AppResult<SesionActual> {
    let uname = username.trim().to_lowercase();
    let row: Option<(UsuarioLocal, String)> = conn
        .query_row(
            "SELECT id, username, nombre_completo, rol, activo, created_at, password_hash
             FROM usuarios_locales
             WHERE LOWER(username) = ?1",
            params![uname],
            |r| {
                Ok((
                    UsuarioLocal {
                        id: r.get(0)?,
                        username: r.get(1)?,
                        nombre_completo: r.get(2)?,
                        rol: r.get(3)?,
                        activo: r.get::<_, i64>(4)? == 1,
                        created_at: r.get(5)?,
                    },
                    r.get::<_, String>(6)?,
                ))
            },
        )
        .optional()?;

    let Some((user, hash)) = row else {
        return Err(AppError::Validacion("Usuario o contraseña incorrectos".into()));
    };
    if !user.activo {
        return Err(AppError::ReglaNegocio(
            "Esta cuenta de usuario local está desactivada".into(),
        ));
    }
    if !verify_password(password, &hash) {
        return Err(AppError::Validacion("Usuario o contraseña incorrectos".into()));
    }

    session.set(Some(user));
    estado_sesion_actual(conn, session)
}

pub fn cambiar_estado_usuario(
    conn: &mut Connection,
    session: &SessionState,
    usuario_id: i64,
    activo: bool,
) -> AppResult<UsuarioLocal> {
    let actor = exigir_rol(conn, session, &["ADMIN"])?;
    let target = obtener_usuario_por_id(conn, usuario_id)?;

    if !activo && target.rol == "ADMIN" {
        let admins_activos: i64 = conn.query_row(
            "SELECT COUNT(*) FROM usuarios_locales WHERE rol = 'ADMIN' AND activo = 1",
            [],
            |r| r.get(0),
        )?;
        if admins_activos <= 1 {
            return Err(AppError::ReglaNegocio(
                "No se puede desactivar el último usuario ADMIN activo".into(),
            ));
        }
    }

    let tx = conn.transaction()?;
    tx.execute(
        "UPDATE usuarios_locales SET activo = ?1 WHERE id = ?2",
        params![if activo { 1 } else { 0 }, usuario_id],
    )?;
    registrar_auditoria(
        &tx,
        "usuarios_locales",
        Some(usuario_id),
        "CAMBIO_ESTADO_USUARIO",
        if activo { "Usuario reactivado" } else { "Usuario desactivado" },
        None,
        None,
        &actor,
    )?;
    tx.commit()?;
    obtener_usuario_por_id(conn, usuario_id)
}

/// Exporta una copia consistente de la base de datos SQLite cifrada con AES-256-GCM (`.rhbak`).
pub fn exportar_respaldo_cifrado(
    conn: &Connection,
    backups_dir: &Path,
    passphrase: &str,
) -> AppResult<RespaldoCifradoInfo> {
    if passphrase.len() < 8 {
        return Err(AppError::Validacion(
            "La contraseña de cifrado debe tener al menos 8 caracteres".into(),
        ));
    }
    fs::create_dir_all(backups_dir)?;
    let tmp_db: PathBuf = backups_dir.join(format!(".tmp_snapshot_{}.db", std::process::id()));
    let _ = fs::remove_file(&tmp_db);
    let copy_res = (|| -> AppResult<Vec<u8>> {
        {
            let mut dst = Connection::open(&tmp_db)?;
            let backup = rusqlite::backup::Backup::new(conn, &mut dst)?;
            backup.run_to_completion(100, std::time::Duration::from_millis(5), None)?;
        }
        Ok(fs::read(&tmp_db)?)
    })();
    let _ = fs::remove_file(&tmp_db);
    let raw_bytes = copy_res?;
    let encrypted = cifrar_bytes_sensibles(&raw_bytes, passphrase)?;
    let ts = Local::now().format("%Y%m%d_%H%M%S");
    let out_path: PathBuf = backups_dir.join(format!("nomina_segura_{ts}.rhbak"));
    fs::write(&out_path, &encrypted)?;

    Ok(RespaldoCifradoInfo {
        ruta_archivo: out_path.to_string_lossy().into_owned(),
        bytes_totales: encrypted.len(),
    })
}

/// Verifica y descifra un respaldo `.rhbak` en memoria comprobando que la clave y la cabecera SQLite sean válidas.
pub fn verificar_respaldo_cifrado(ruta_archivo: &Path, passphrase: &str) -> AppResult<usize> {
    let paquete = fs::read(ruta_archivo)?;
    let plain = descifrar_bytes_sensibles(&paquete, passphrase)?;
    if !plain.starts_with(b"SQLite format 3\0") {
        return Err(AppError::Integridad(
            "El archivo descifrado no corresponde a una base SQLite válida".into(),
        ));
    }
    Ok(plain.len())
}

fn obtener_usuario_por_id(conn: &Connection, id: i64) -> AppResult<UsuarioLocal> {
    conn.query_row(
        "SELECT id, username, nombre_completo, rol, activo, created_at
         FROM usuarios_locales WHERE id = ?1",
        params![id],
        |r| {
            Ok(UsuarioLocal {
                id: r.get(0)?,
                username: r.get(1)?,
                nombre_completo: r.get(2)?,
                rol: r.get(3)?,
                activo: r.get::<_, i64>(4)? == 1,
                created_at: r.get(5)?,
            })
        },
    )
    .map_err(|e| match e {
        rusqlite::Error::QueryReturnedNoRows => {
            AppError::NoEncontrado(format!("Usuario {id} no encontrado"))
        }
        other => AppError::Sqlite(other),
    })
}
