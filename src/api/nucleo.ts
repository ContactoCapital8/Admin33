import { invoke } from "@tauri-apps/api/core";
import type {
  ActualizarEmpleadoInput,
  ActualizarSucursalInput,
  BajaResultado,
  CambiarSalarioInput,
  ConceptoRecurrente,
  CrearEmpleadoInput,
  CrearRecurrenteInput,
  CrearSucursalInput,
  DarBajaEmpleadoInput,
  EmpleadoDetalle,
  EmpleadoResumen,
  SalarioHistorial,
  Sucursal,
  SystemHealth,
} from "../types/nucleo";

export const api = {
  healthCheck: () => invoke<SystemHealth>("health_check"),
  createManualBackup: () => invoke<string>("create_manual_backup"),

  listarSucursales: () => invoke<Sucursal[]>("listar_sucursales"),
  crearSucursal: (input: CrearSucursalInput) => invoke<Sucursal>("crear_sucursal", { input }),
  actualizarSucursal: (input: ActualizarSucursalInput) =>
    invoke<Sucursal>("actualizar_sucursal", { input }),

  listarEmpleados: (
    sucursalId: number | null,
    soloActivos: boolean | null,
    patron?: string | null
  ) =>
    invoke<EmpleadoResumen[]>("listar_empleados", {
      sucursalId,
      soloActivos,
      patron: patron ?? null,
    }),
  obtenerEmpleadoDetalle: (empleadoId: number) =>
    invoke<EmpleadoDetalle>("obtener_empleado_detalle", { empleadoId }),
  crearEmpleado: (input: CrearEmpleadoInput) =>
    invoke<EmpleadoDetalle>("crear_empleado", { input }),
  actualizarEmpleado: (input: ActualizarEmpleadoInput) =>
    invoke<EmpleadoDetalle>("actualizar_empleado", { input }),
  darBajaEmpleado: (input: DarBajaEmpleadoInput) =>
    invoke<BajaResultado>("dar_baja_empleado", { input }),

  cambiarSalario: (input: CambiarSalarioInput) =>
    invoke<SalarioHistorial>("cambiar_salario", { input }),

  crearRecurrente: (input: CrearRecurrenteInput) =>
    invoke<ConceptoRecurrente>("crear_recurrente", { input }),
  desactivarRecurrente: (id: number, fechaFin: string, motivo: string) =>
    invoke<ConceptoRecurrente>("desactivar_recurrente", { id, fechaFin, motivo }),
};
