use std::fs;
use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use tauri::{Emitter, Manager};
use tauri_plugin_updater::UpdaterExt;

use crate::error::{AppError, AppResult};

const UPDATER_CONFIG_FILE: &str = "github_updater.json";

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct GithubUpdaterConfig {
    pub github_repo: String,
    pub pubkey: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct UpdaterConfigResponse {
    pub version_actual: String,
    pub github_repo: String,
    pub pubkey: String,
    pub configurado: bool,
    pub endpoint_url: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct UpdateCheckResult {
    pub disponible: bool,
    pub version_actual: String,
    pub version_nueva: Option<String>,
    pub notas: Option<String>,
    pub fecha: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct UpdateProgressEvent {
    pub downloaded: usize,
    pub total: Option<u64>,
}

fn config_path(app: &tauri::AppHandle) -> AppResult<PathBuf> {
    let dir = app
        .path()
        .app_local_data_dir()
        .map_err(|e| AppError::Integridad(format!("No se pudo ubicar app_local_data_dir: {e}")))?;
    fs::create_dir_all(&dir)?;
    Ok(dir.join(UPDATER_CONFIG_FILE))
}

fn leer_config_archivo(app: &tauri::AppHandle) -> AppResult<GithubUpdaterConfig> {
    let path = config_path(app)?;
    if !path.exists() {
        return Ok(GithubUpdaterConfig::default());
    }
    let raw = fs::read_to_string(path)?;
    let cfg: GithubUpdaterConfig = serde_json::from_str(&raw).unwrap_or_default();
    Ok(cfg)
}

pub fn normalizar_github_repo(raw: &str) -> AppResult<String> {
    let trimmed = raw
        .trim()
        .trim_start_matches("https://github.com/")
        .trim_start_matches("http://github.com/")
        .trim_end_matches(".git")
        .trim_matches('/');

    let parts: Vec<&str> = trimmed.split('/').filter(|s| !s.is_empty()).collect();
    if parts.len() != 2 {
        return Err(AppError::Validacion(
            "El repositorio debe tener formato 'usuario/repositorio' (ej. aris/rh-prenomina)".into(),
        ));
    }
    Ok(format!("{}/{}", parts[0], parts[1]))
}

fn endpoint_para_repo(repo: &str) -> String {
    format!("https://github.com/{repo}/releases/latest/download/latest.json")
}

#[tauri::command]
pub fn obtener_config_actualizador(app: tauri::AppHandle) -> AppResult<UpdaterConfigResponse> {
    let cfg = leer_config_archivo(&app)?;
    let configurado = !cfg.github_repo.trim().is_empty() && !cfg.pubkey.trim().is_empty();
    let endpoint_url = if cfg.github_repo.trim().is_empty() {
        None
    } else {
        Some(endpoint_para_repo(cfg.github_repo.trim()))
    };
    Ok(UpdaterConfigResponse {
        version_actual: app.package_info().version.to_string(),
        github_repo: cfg.github_repo,
        pubkey: cfg.pubkey,
        configurado,
        endpoint_url,
    })
}

#[tauri::command]
pub fn guardar_config_actualizador(
    app: tauri::AppHandle,
    github_repo: String,
    pubkey: String,
) -> AppResult<UpdaterConfigResponse> {
    let repo_norm = normalizar_github_repo(&github_repo)?;
    let pubkey_trim = pubkey.trim().to_string();
    if pubkey_trim.is_empty() {
        return Err(AppError::Validacion(
            "La clave pública (pubkey) generada con 'tauri signer generate' es obligatoria para verificar actualizaciones firmadas".into(),
        ));
    }

    let cfg = GithubUpdaterConfig {
        github_repo: repo_norm,
        pubkey: pubkey_trim,
    };
    let path = config_path(&app)?;
    let json = serde_json::to_string_pretty(&cfg)
        .map_err(|e| AppError::Validacion(format!("Error serializando configuración: {e}")))?;
    fs::write(path, json)?;

    obtener_config_actualizador(app)
}

fn construir_updater(app: &tauri::AppHandle) -> AppResult<tauri_plugin_updater::Updater> {
    let cfg = leer_config_archivo(app)?;
    if cfg.github_repo.trim().is_empty() || cfg.pubkey.trim().is_empty() {
        return Err(AppError::ReglaNegocio(
            "Configura primero tu repositorio de GitHub (usuario/repositorio) y clave pública (pubkey).".into(),
        ));
    }
    let endpoint_str = endpoint_para_repo(cfg.github_repo.trim());
    let url = tauri::Url::parse(&endpoint_str)
        .map_err(|e| AppError::Validacion(format!("URL de actualización inválida: {e}")))?;

    app.updater_builder()
        .endpoints(vec![url])
        .map_err(|e| AppError::Validacion(format!("No se pudo configurar el endpoint GitHub: {e}")))?
        .pubkey(cfg.pubkey)
        .build()
        .map_err(|e| AppError::Integridad(format!("Error inicializando actualizador: {e}")))
}

#[tauri::command]
pub async fn verificar_actualizacion_github(app: tauri::AppHandle) -> AppResult<UpdateCheckResult> {
    let version_actual = app.package_info().version.to_string();
    let updater = construir_updater(&app)?;
    let update = updater
        .check()
        .await
        .map_err(|e| AppError::Integridad(format!("Error consultando GitHub Releases: {e}")))?;

    match update {
        Some(u) => Ok(UpdateCheckResult {
            disponible: true,
            version_actual,
            version_nueva: Some(u.version),
            notas: u.body,
            fecha: u.date.map(|d| d.to_string()),
        }),
        None => Ok(UpdateCheckResult {
            disponible: false,
            version_actual,
            version_nueva: None,
            notas: None,
            fecha: None,
        }),
    }
}

#[tauri::command]
pub async fn instalar_actualizacion_github(app: tauri::AppHandle) -> AppResult<()> {
    let updater = construir_updater(&app)?;
    let Some(update) = updater
        .check()
        .await
        .map_err(|e| AppError::Integridad(format!("Error consultando actualización: {e}")))?
    else {
        return Err(AppError::ReglaNegocio(
            "Ya tienes la versión más reciente instalada.".into(),
        ));
    };

    let app_handle = app.clone();
    update
        .download_and_install(
            move |chunk_len, content_len| {
                let _ = app_handle.emit(
                    "updater-progress",
                    UpdateProgressEvent {
                        downloaded: chunk_len,
                        total: content_len,
                    },
                );
            },
            || {},
        )
        .await
        .map_err(|e| AppError::Integridad(format!("Error descargando o instalando: {e}")))?;

    app.restart();
}
