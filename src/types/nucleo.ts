export type PatronEmpleado = "CESAR" | "ROCIO";
export type ModalidadSueldo = "FIJO_PERIODO" | "POR_HORA";
export type EsquemaPago = "EFECTIVO" | "TARJETA" | "MIXTO" | "MIXTO_VARIABLE";
export type EstadoEmpleado = "ACTIVO" | "BAJA";
export type NaturalezaConcepto = "PERCEPCION" | "DEDUCCION";

export interface SystemHealth {
  app_version: string;
  db_path: string;
  backups_dir: string;
  journal_mode: string;
  foreign_keys_enabled: boolean;
  integrity_ok: boolean;
  integrity_message: string;
  schema_version: number;
  applied_migrations: number;
  last_backup_path: string | null;
  total_backups: number;
  offline_mode: boolean;
}

export interface Sucursal {
  id: number;
  codigo: string;
  nombre: string;
  direccion: string;
  activa: boolean;
  empleados_activos: number;
  created_at: string;
  updated_at: string;
}

export interface CrearSucursalInput {
  codigo: string;
  nombre: string;
  direccion: string;
}

export interface ActualizarSucursalInput {
  id: number;
  codigo: string;
  nombre: string;
  direccion: string;
  activa: boolean;
}

export interface SalarioHistorial {
  id: number;
  empleado_id: number;
  sueldo_base_centavos: number;
  sueldo_diario_centavos: number;
  fecha_inicio: string;
  fecha_fin: string | null;
  motivo_cambio: string;
  created_at: string;
}

export interface ConceptoRecurrente {
  id: number;
  empleado_id: number;
  naturaleza: NaturalezaConcepto;
  concepto: string;
  monto_centavos: number;
  fecha_inicio: string;
  fecha_fin: string | null;
  activo: boolean;
  created_at: string;
}

export interface EmpleadoResumen {
  id: number;
  numero_empleado: string;
  nombre_completo: string;
  curp: string | null;
  rfc: string | null;
  nss: string | null;
  sucursal_id: number;
  sucursal_nombre: string;
  patron: PatronEmpleado;
  puesto: string;
  fecha_ingreso: string;
  fecha_baja: string | null;
  motivo_baja: string | null;
  estado: EstadoEmpleado;
  esquema_pago: EsquemaPago;
  monto_tarjeta_fijo_centavos: number;
  modalidad_sueldo: ModalidadSueldo;
  tarifa_hora_centavos: number;
  banco: string;
  clabe_o_cuenta: string;
  notas: string;
  sueldo_base_vigente_centavos: number | null;
  sueldo_diario_vigente_centavos: number | null;
  salario_vigente_desde: string | null;
  prestamos_activos_saldo_centavos: number;
  recurrentes_activos_count: number;
}

export interface EmpleadoDetalle {
  empleado: EmpleadoResumen;
  historial_salarios: SalarioHistorial[];
  conceptos_recurrentes: ConceptoRecurrente[];
}

export interface CrearEmpleadoInput {
  numero_empleado: string;
  nombre_completo: string;
  curp: string | null;
  rfc: string | null;
  nss: string | null;
  sucursal_id: number;
  patron: PatronEmpleado;
  puesto: string;
  fecha_ingreso: string;
  esquema_pago: EsquemaPago;
  monto_tarjeta_fijo_centavos: number;
  modalidad_sueldo: ModalidadSueldo;
  tarifa_hora_centavos: number;
  banco: string;
  clabe_o_cuenta: string;
  notas: string;
  sueldo_base_centavos: number;
  sueldo_diario_centavos: number | null;
  dias_periodo_referencia: number | null;
}

export interface ActualizarEmpleadoInput {
  id: number;
  numero_empleado: string;
  nombre_completo: string;
  curp: string | null;
  rfc: string | null;
  nss: string | null;
  sucursal_id: number;
  patron: PatronEmpleado;
  puesto: string;
  esquema_pago: EsquemaPago;
  monto_tarjeta_fijo_centavos: number;
  modalidad_sueldo: ModalidadSueldo;
  tarifa_hora_centavos: number;
  banco: string;
  clabe_o_cuenta: string;
  notas: string;
}

export interface DarBajaEmpleadoInput {
  empleado_id: number;
  fecha_baja: string;
  motivo_baja: string;
}

export interface BajaResultado {
  empleado_id: number;
  fecha_baja: string;
  salarios_cerrados: number;
  recurrentes_cerrados: number;
  prestamos_congelados: number;
  saldo_prestamos_congelado_centavos: number;
}

export interface CambiarSalarioInput {
  empleado_id: number;
  sueldo_base_centavos: number;
  sueldo_diario_centavos: number | null;
  dias_periodo_referencia: number | null;
  fecha_inicio: string;
  motivo_cambio: string;
}

export interface CrearRecurrenteInput {
  empleado_id: number;
  naturaleza: NaturalezaConcepto;
  concepto: string;
  monto_centavos: number;
  fecha_inicio: string;
  fecha_fin: string | null;
}

/** Formatea centavos enteros a moneda MXN sin operaciones de punto flotante. */
export function formatCentavos(centavos: number | null | undefined): string {
  if (centavos === null || centavos === undefined) return "—";
  const sign = centavos < 0 ? "-" : "";
  const abs = Math.abs(Math.trunc(centavos));
  const pesos = Math.floor(abs / 100);
  const dec = String(abs % 100).padStart(2, "0");
  const pesosFmt = pesos.toLocaleString("es-MX");
  return `${sign}$${pesosFmt}.${dec}`;
}

/** Convierte centavos enteros a cadena editable "1234.50". */
export function centavosAInputStr(centavos: number | null | undefined): string {
  if (centavos === null || centavos === undefined) return "";
  const abs = Math.abs(Math.trunc(centavos));
  const sign = centavos < 0 ? "-" : "";
  const pesos = Math.floor(abs / 100);
  const dec = String(abs % 100).padStart(2, "0");
  return `${sign}${pesos}.${dec}`;
}

/**
 * Parsea un texto monetario ("4,500.50" o "4500") a centavos enteros exactos
 * sin utilizar números de punto flotante. Devuelve null si es inválido.
 */
export function parsePesosACentavos(raw: string): number | null {
  const cleaned = raw.trim().replace(/[$,\s]/g, "");
  if (!cleaned) return null;
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(cleaned);
  if (!match) return null;
  const pesos = Number.parseInt(match[1], 10);
  const fracRaw = match[2] ?? "";
  const centavos = Number.parseInt(fracRaw.padEnd(2, "0"), 10);
  return pesos * 100 + centavos;
}

export function hoyIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
