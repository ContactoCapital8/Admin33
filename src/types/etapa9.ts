export type FuenteSolicitud = "SOLICITUD_FISICA" | "WHATSAPP" | "GOOGLE_FORMS" | "OTRO";

export type EstatusSolicitud =
  | "NUEVO"
  | "EN_PRESELECCION"
  | "ENTREVISTA"
  | "APROBADO"
  | "DESCARTADO";

export type TipoDocumentoSolicitud = "SOLICITUD" | "CV" | "IDENTIFICACION" | "OTRO";

export interface RespuestaEncuesta {
  pregunta: string;
  respuesta: string;
}

export interface SolicitudArchivo {
  id: number;
  solicitud_id: number;
  nombre_archivo: string;
  mime_type: string;
  tamano_bytes: number;
  tipo_documento: TipoDocumentoSolicitud | string;
  subido_por: string;
  created_at: string;
}

export interface SolicitudResumen {
  id: number;
  fecha_recepcion: string;
  marca_temporal_raw: string | null;
  nombre_completo: string;
  telefono: string;
  correo: string;
  puesto_aplica: string;
  sucursal_interes_id: number | null;
  sucursal_interes_nombre: string | null;
  fuente: FuenteSolicitud | string;
  estatus: EstatusSolicitud | string;
  notas_reclutador: string;
  tiene_encuesta: boolean;
  total_respuestas_encuesta: number;
  total_archivos: number;
  empleado_contratado_id: number | null;
  empleado_contratado_numero: string | null;
  usuario_responsable: string;
  created_at: string;
  updated_at: string;
}

export interface SolicitudDetalle {
  solicitud: SolicitudResumen;
  encuesta: RespuestaEncuesta[];
  encuesta_vinculada_at: string | null;
  archivos: SolicitudArchivo[];
}

export interface TableroSolicitudesResumen {
  total: number;
  nuevos: number;
  en_preseleccion: number;
  entrevista: number;
  aprobados: number;
  descartados: number;
  puestos_disponibles: string[];
  solicitudes: SolicitudResumen[];
}

export interface ArchivoSolicitudInput {
  nombre_archivo: string;
  bytes: number[];
  mime_type?: string | null;
  tipo_documento?: TipoDocumentoSolicitud;
}

export interface GuardarSolicitudInput {
  id?: number | null;
  fecha_recepcion: string;
  nombre_completo: string;
  telefono?: string;
  correo?: string;
  puesto_aplica: string;
  sucursal_interes_id?: number | null;
  fuente: FuenteSolicitud;
  estatus?: EstatusSolicitud;
  notas_reclutador?: string;
  archivo_inicial?: ArchivoSolicitudInput | null;
}

export interface ArchivoSolicitudDescarga {
  nombre_archivo: string;
  mime_type: string;
  bytes: number[];
}

export interface FilaGoogleFormsPreview {
  fila_numero: number;
  fecha_recepcion: string;
  marca_temporal_raw: string;
  nombre_completo: string;
  telefono: string;
  correo: string;
  puesto_aplica: string;
  sucursal_texto: string;
  sucursal_sugerida_id: number | null;
  estado_deteccion: "NUEVO" | "COINCIDE_MANUAL" | "DUPLICADO" | "INVALIDO" | string;
  accion_sugerida: "CREAR_NUEVO" | "VINCULAR_ENCUESTA" | "OMITIR" | string;
  solicitud_coincidente_id: number | null;
  solicitud_coincidente_nombre: string | null;
  motivo_deteccion: string;
  encuesta: RespuestaEncuesta[];
}

export interface GoogleFormsImportPreview {
  nombre_archivo: string;
  total_filas: number;
  nuevas_count: number;
  coincidencias_manuales_count: number;
  duplicadas_count: number;
  invalidas_count: number;
  columnas_detectadas: string[];
  filas: FilaGoogleFormsPreview[];
}

export interface FilaConfirmarGoogleForms {
  fecha_recepcion: string;
  marca_temporal_raw: string;
  nombre_completo: string;
  telefono: string;
  correo: string;
  puesto_aplica: string;
  sucursal_interes_id?: number | null;
  accion: "CREAR_NUEVO" | "VINCULAR_ENCUESTA" | "OMITIR";
  solicitud_destino_id?: number | null;
  encuesta: RespuestaEncuesta[];
}

export interface ResultadoImportGoogleForms {
  creadas: number;
  vinculadas: number;
  omitidas: number;
}

export interface CandidatoPrefill {
  solicitud_id: number;
  nombre_completo: string;
  puesto: string;
  sucursal_id: number | null;
  notas: string;
}
