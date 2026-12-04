export interface ExcelExportadoInfo {
  ruta_archivo: string;
  total_recibos: number;
  periodo_codigo: string;
}

export interface CostoSucursalAnalitica {
  sucursal_id: number;
  sucursal_nombre: string;
  empleados_pagados: number;
  total_percepciones_centavos: number;
  total_deducciones_centavos: number;
  total_neto_centavos: number;
  total_tarjeta_centavos: number;
  total_efectivo_centavos: number;
  participacion_centesimas_pct: number;
}

export interface AusentismoSucursal {
  sucursal_nombre: string;
  faltas_centesimas: number;
  permisos_sin_goce_centesimas: number;
  incapacidades_centesimas: number;
  retardos_count: number;
}

export interface RotacionPersonal {
  activos_actuales: number;
  bajas_totales: number;
  altas_en_periodo: number;
  bajas_en_periodo: number;
  tasa_rotacion_centesimas_pct: number;
}

export interface CarteraPrestamos {
  total_otorgado_centavos: number;
  total_recuperado_centavos: number;
  saldo_activo_centavos: number;
  saldo_pausado_centavos: number;
  saldo_congelado_baja_centavos: number;
  folios_activos: number;
  folios_pausados: number;
  folios_congelados: number;
  folios_liquidados: number;
}

export interface EvolucionPeriodo {
  periodo_id: number;
  codigo: string;
  nombre: string;
  estado: string;
  empleados_pagados: number;
  total_neto_centavos: number;
  total_tarjeta_centavos: number;
  total_efectivo_centavos: number;
}

export interface TableroAnalitica {
  periodo_analizado_id: number | null;
  periodo_analizado_codigo: string | null;
  costo_por_sucursal: CostoSucursalAnalitica[];
  ausentismo_por_sucursal: AusentismoSucursal[];
  rotacion: RotacionPersonal;
  cartera_prestamos: CarteraPrestamos;
  evolucion_periodos: EvolucionPeriodo[];
}

export type RolUsuario = "ADMIN" | "NOMINA" | "CONSULTA";

export interface UsuarioLocal {
  id: number;
  username: string;
  nombre_completo: string;
  rol: RolUsuario;
  activo: boolean;
  created_at: string;
}

export interface SesionActual {
  usuarios_configurados: boolean;
  autenticado: boolean;
  usuario: UsuarioLocal | null;
}

export interface CrearUsuarioInput {
  username: string;
  nombre_completo: string;
  rol: RolUsuario;
  password: string;
}

export interface RespaldoCifradoInfo {
  ruta_archivo: string;
  bytes_totales: number;
}

export function formatPctCentesimas(centesimas: number): string {
  const ent = Math.floor(centesimas / 100);
  const dec = String(Math.abs(centesimas % 100)).padStart(2, "0");
  return `${ent}.${dec}%`;
}
