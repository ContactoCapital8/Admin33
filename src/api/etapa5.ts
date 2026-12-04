import { invoke } from "@tauri-apps/api/core";
import type {
  CrearUsuarioInput,
  ExcelExportadoInfo,
  RespaldoCifradoInfo,
  SesionActual,
  TableroAnalitica,
  UsuarioLocal,
} from "../types/etapa5";

export const apiEtapa5 = {
  exportarNominaXlsx: (periodoId: number) =>
    invoke<ExcelExportadoInfo>("exportar_nomina_xlsx", { periodoId }),
  obtenerTableroAnalitica: (periodoId: number | null) =>
    invoke<TableroAnalitica>("obtener_tablero_analitica", { periodoId }),

  estadoSesionActual: () => invoke<SesionActual>("estado_sesion_actual"),
  iniciarSesionLocal: (username: string, password: string) =>
    invoke<SesionActual>("iniciar_sesion_local", { username, password }),
  cerrarSesionLocal: () => invoke<SesionActual>("cerrar_sesion_local"),
  listarUsuariosLocales: () => invoke<UsuarioLocal[]>("listar_usuarios_locales"),
  crearUsuarioLocal: (input: CrearUsuarioInput) =>
    invoke<UsuarioLocal>("crear_usuario_local", { input }),
  cambiarEstadoUsuario: (usuarioId: number, activo: boolean) =>
    invoke<UsuarioLocal>("cambiar_estado_usuario", { usuarioId, activo }),
  exportarRespaldoCifrado: (passphrase: string) =>
    invoke<RespaldoCifradoInfo>("exportar_respaldo_cifrado", { passphrase }),
  verificarRespaldoCifrado: (rutaArchivo: string, passphrase: string) =>
    invoke<number>("verificar_respaldo_cifrado", { rutaArchivo, passphrase }),
};
