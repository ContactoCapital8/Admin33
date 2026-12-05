import { invoke } from "@tauri-apps/api/core";

export interface UpdaterConfigResponse {
  version_actual: string;
  github_repo: string;
  pubkey: string;
  configurado: boolean;
  endpoint_url: string | null;
}

export interface UpdateCheckResult {
  disponible: boolean;
  version_actual: string;
  version_nueva: string | null;
  notas: string | null;
  fecha: string | null;
}

export interface UpdateProgressEvent {
  downloaded: number;
  total: number | null;
}

export const apiUpdater = {
  obtenerConfigActualizador: () =>
    invoke<UpdaterConfigResponse>("obtener_config_actualizador"),
  guardarConfigActualizador: (githubRepo: string, pubkey: string) =>
    invoke<UpdaterConfigResponse>("guardar_config_actualizador", {
      githubRepo,
      pubkey,
    }),
  verificarActualizacionGithub: () =>
    invoke<UpdateCheckResult>("verificar_actualizacion_github"),
  instalarActualizacionGithub: () =>
    invoke<void>("instalar_actualizacion_github"),
};
