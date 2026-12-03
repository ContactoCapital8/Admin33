use serde::Serialize;
use thiserror::Error;

/// Errores de dominio e infraestructura serializables hacia el frontend Tauri.
#[derive(Debug, Error)]
pub enum AppError {
    #[error("Error de base de datos SQLite: {0}")]
    Sqlite(#[from] rusqlite::Error),

    #[error("Error de entrada/salida: {0}")]
    Io(#[from] std::io::Error),

    #[error("Error de integridad en base de datos: {0}")]
    Integridad(String),

    #[error("Validación fallida: {0}")]
    Validacion(String),

    #[error("Regla de negocio incumplida: {0}")]
    ReglaNegocio(String),

    #[error("Registro no encontrado: {0}")]
    NoEncontrado(String),

    #[error("Error de inicialización Tauri: {0}")]
    Tauri(String),
}

impl Serialize for AppError {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        serializer.serialize_str(&self.to_string())
    }
}

pub type AppResult<T> = Result<T, AppError>;
