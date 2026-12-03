import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api/nucleo";
import {
  centavosAInputStr,
  formatCentavos,
  hoyIso,
  parsePesosACentavos,
  type BajaResultado,
  type EmpleadoDetalle,
  type EmpleadoResumen,
  type EsquemaPago,
  type NaturalezaConcepto,
  type Sucursal,
} from "../types/nucleo";
import { NuevoEmpleadoModal } from "./NuevoEmpleadoModal";

interface Props {
  sucursales: Sucursal[];
  onRefreshSucursales: () => Promise<void>;
}

type TabFicha = "DATOS" | "SALARIOS" | "RECURRENTES" | "BAJA";

export function EmpleadosView({ sucursales, onRefreshSucursales }: Props) {
  const [empleados, setEmpleados] = useState<EmpleadoResumen[]>([]);
  const [filtroSucursal, setFiltroSucursal] = useState<number | "TODAS">("TODAS");
  const [filtroEstado, setFiltroEstado] = useState<"ACTIVO" | "BAJA" | "TODOS">("ACTIVO");
  const [busqueda, setBusqueda] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detalle, setDetalle] = useState<EmpleadoDetalle | null>(null);
  const [tab, setTab] = useState<TabFicha>("DATOS");
  const [showNuevoModal, setShowNuevoModal] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const searchRef = useRef<HTMLInputElement>(null);

  const cargarEmpleados = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const soloActivos =
        filtroEstado === "ACTIVO" ? true : filtroEstado === "BAJA" ? false : null;
      const suc = filtroSucursal === "TODAS" ? null : filtroSucursal;
      const list = await api.listarEmpleados(suc, soloActivos);
      setEmpleados(list);
      setSelectedId((prev) => {
        if (prev !== null && list.some((e) => e.id === prev)) return prev;
        return list[0]?.id ?? null;
      });
    } catch (err) {
      setError(typeof err === "string" ? err : JSON.stringify(err));
    } finally {
      setLoading(false);
    }
  }, [filtroEstado, filtroSucursal]);

  const cargarDetalle = useCallback(async (id: number | null) => {
    if (id === null) {
      setDetalle(null);
      return;
    }
    try {
      const det = await api.obtenerEmpleadoDetalle(id);
      setDetalle(det);
    } catch (err) {
      setError(typeof err === "string" ? err : JSON.stringify(err));
    }
  }, []);

  useEffect(() => {
    void cargarEmpleados();
  }, [cargarEmpleados]);

  useEffect(() => {
    void cargarDetalle(selectedId);
  }, [selectedId, cargarDetalle]);

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    if (!q) return empleados;
    return empleados.filter(
      (e) =>
        e.nombre_completo.toLowerCase().includes(q) ||
        e.numero_empleado.toLowerCase().includes(q) ||
        e.puesto.toLowerCase().includes(q)
    );
  }, [empleados, busqueda]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (showNuevoModal) return;
      if (e.ctrlKey && e.key.toLowerCase() === "n") {
        e.preventDefault();
        setShowNuevoModal(true);
        return;
      }
      if ((e.ctrlKey && e.key.toLowerCase() === "f") || (e.key === "/" && !isEditableTarget(e.target))) {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
        return;
      }
      if (isEditableTarget(e.target)) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        if (filtrados.length === 0) return;
        e.preventDefault();
        const idx = filtrados.findIndex((item) => item.id === selectedId);
        const nextIdx =
          e.key === "ArrowDown"
            ? Math.min(filtrados.length - 1, idx + 1)
            : Math.max(0, idx <= 0 ? 0 : idx - 1);
        setSelectedId(filtrados[nextIdx].id);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [filtrados, selectedId, showNuevoModal]);

  const handleCreated = async (nuevo: EmpleadoDetalle) => {
    await onRefreshSucursales();
    await cargarEmpleados();
    setSelectedId(nuevo.empleado.id);
    setDetalle(nuevo);
    setTab("DATOS");
    setFeedback(`Empleado ${nuevo.empleado.numero_empleado} registrado con salario inicial.`);
  };

  return (
    <div className="space-y-4">
      {/* Barra superior de filtros y atajos */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-zinc-800 bg-zinc-900/60 p-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[280px]">
          <input
            ref={searchRef}
            type="text"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar por nombre, número o puesto (/ o Ctrl+F)..."
            className="w-full sm:w-72 rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-sm text-zinc-100 focus:outline-none focus:border-emerald-500"
          />

          <select
            value={filtroSucursal}
            onChange={(e) =>
              setFiltroSucursal(e.target.value === "TODAS" ? "TODAS" : Number(e.target.value))
            }
            className="rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-sm text-zinc-100 focus:outline-none focus:border-emerald-500"
          >
            <option value="TODAS">Todas las sucursales</option>
            {sucursales.map((s) => (
              <option key={s.id} value={s.id}>
                {s.codigo} — {s.nombre}
              </option>
            ))}
          </select>

          <div className="inline-flex rounded border border-zinc-700 overflow-hidden text-xs">
            {(["ACTIVO", "BAJA", "TODOS"] as const).map((est) => (
              <button
                key={est}
                type="button"
                onClick={() => setFiltroEstado(est)}
                className={`px-3 py-1.5 font-medium transition ${
                  filtroEstado === est
                    ? "bg-emerald-600 text-zinc-950"
                    : "bg-zinc-950 text-zinc-300 hover:bg-zinc-800"
                }`}
              >
                {est === "ACTIVO" ? "Activos" : est === "BAJA" ? "Bajas" : "Todos"}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowNuevoModal(true)}
          className="px-3.5 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-zinc-950 text-sm font-semibold"
        >
          + Nuevo Empleado (Ctrl+N)
        </button>
      </div>

      {error && (
        <div className="rounded border border-red-500/40 bg-red-950/50 p-3 text-xs text-red-200">
          {error}
        </div>
      )}
      {feedback && (
        <div className="rounded border border-emerald-500/40 bg-emerald-950/40 p-3 text-xs text-emerald-200">
          {feedback}
        </div>
      )}

      {/* Pantalla dividida */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Lista izquierda */}
        <section className="lg:col-span-5 rounded-lg border border-zinc-800 bg-zinc-900/60 overflow-hidden flex flex-col max-h-[70vh]">
          <div className="px-4 py-2.5 border-b border-zinc-800 flex items-center justify-between text-xs text-zinc-400">
            <span>
              {loading ? "Cargando..." : `${filtrados.length} empleado(s)`}
            </span>
            <span className="font-mono">↑ ↓ navegar</span>
          </div>

          <div className="divide-y divide-zinc-800/70 overflow-y-auto flex-1">
            {filtrados.length === 0 ? (
              <div className="p-8 text-center text-sm text-zinc-500">
                No hay empleados que coincidan con el filtro.
              </div>
            ) : (
              filtrados.map((emp) => {
                const selected = emp.id === selectedId;
                return (
                  <button
                    key={emp.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(emp.id);
                      setFeedback(null);
                      setError(null);
                    }}
                    className={`w-full text-left px-4 py-3 transition flex items-start justify-between gap-3 ${
                      selected ? "bg-emerald-500/12 border-l-2 border-l-emerald-400" : "hover:bg-zinc-800/50"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs text-emerald-300">
                          {emp.numero_empleado}
                        </span>
                        <span className="font-medium text-sm text-zinc-100 truncate">
                          {emp.nombre_completo}
                        </span>
                      </div>
                      <div className="text-xs text-zinc-400 mt-0.5 truncate">
                        {emp.sucursal_nombre} · {emp.puesto}
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="font-mono text-xs text-zinc-100">
                        {formatCentavos(emp.sueldo_base_vigente_centavos)}
                      </div>
                      <div className="flex items-center justify-end gap-1 mt-1">
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300 border border-zinc-700">
                          {emp.esquema_pago}
                        </span>
                        {emp.estado === "BAJA" && (
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-red-500/20 text-red-300 border border-red-500/40">
                            BAJA
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Detalle derecha */}
        <section className="lg:col-span-7 rounded-lg border border-zinc-800 bg-zinc-900/60 overflow-hidden">
          {!detalle ? (
            <div className="p-10 text-center text-sm text-zinc-500">
              Selecciona un empleado de la lista o presiona <kbd className="px-1.5 py-0.5 rounded bg-zinc-800 border border-zinc-700 font-mono text-xs">Ctrl+N</kbd> para dar de alta uno nuevo.
            </div>
          ) : (
            <div>
              {/* Cabecera ficha */}
              <div className="px-5 py-4 border-b border-zinc-800 flex flex-wrap items-start justify-between gap-3 bg-zinc-950/40">
                <div>
                  <div className="flex items-center gap-2.5">
                    <span className="font-mono text-xs px-2 py-0.5 rounded bg-zinc-800 text-emerald-300 border border-zinc-700">
                      {detalle.empleado.numero_empleado}
                    </span>
                    <h2 className="text-base font-semibold text-zinc-100">
                      {detalle.empleado.nombre_completo}
                    </h2>
                    <span
                      className={`text-xs font-mono px-2 py-0.5 rounded border ${
                        detalle.empleado.estado === "ACTIVO"
                          ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                          : "bg-red-500/15 text-red-300 border-red-500/30"
                      }`}
                    >
                      {detalle.empleado.estado}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-400 mt-1">
                    {detalle.empleado.sucursal_nombre} · {detalle.empleado.puesto} · Ingreso:{" "}
                    <span className="font-mono text-zinc-300">{detalle.empleado.fecha_ingreso}</span>
                    {detalle.empleado.fecha_baja && (
                      <>
                        {" "}
                        · Baja:{" "}
                        <span className="font-mono text-red-300">
                          {detalle.empleado.fecha_baja}
                        </span>
                      </>
                    )}
                  </p>
                </div>

                <div className="text-right">
                  <div className="text-xs text-zinc-400">Sueldo Base Vigente</div>
                  <div className="text-lg font-mono font-semibold text-emerald-300">
                    {formatCentavos(detalle.empleado.sueldo_base_vigente_centavos)}
                  </div>
                  <div className="text-[11px] font-mono text-zinc-400">
                    Diario: {formatCentavos(detalle.empleado.sueldo_diario_vigente_centavos)}
                  </div>
                </div>
              </div>

              {/* Sub-pestañas */}
              <div className="px-5 pt-3 border-b border-zinc-800 flex flex-wrap gap-1.5 bg-zinc-950/20">
                {(
                  [
                    ["DATOS", "Ficha y Esquema"],
                    ["SALARIOS", `Historial Salarial (${detalle.historial_salarios.length})`],
                    ["RECURRENTES", `Programación (${detalle.empleado.recurrentes_activos_count})`],
                    ["BAJA", "Baja y Propagación"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setTab(key)}
                    className={`px-3 py-2 text-xs font-medium rounded-t border-b-2 transition ${
                      tab === key
                        ? key === "BAJA"
                          ? "border-red-400 text-red-300 bg-zinc-900"
                          : "border-emerald-400 text-emerald-300 bg-zinc-900"
                        : "border-transparent text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="p-5">
                {tab === "DATOS" && (
                  <DatosEsquemaPanel
                    detalle={detalle}
                    sucursales={sucursales}
                    onUpdated={async (msg) => {
                      setFeedback(msg);
                      setError(null);
                      await onRefreshSucursales();
                      await cargarEmpleados();
                      await cargarDetalle(detalle.empleado.id);
                    }}
                    onError={setError}
                  />
                )}
                {tab === "SALARIOS" && (
                  <HistorialSalarialPanel
                    detalle={detalle}
                    onChanged={async (msg) => {
                      setFeedback(msg);
                      setError(null);
                      await cargarEmpleados();
                      await cargarDetalle(detalle.empleado.id);
                    }}
                    onError={setError}
                  />
                )}
                {tab === "RECURRENTES" && (
                  <RecurrentesPanel
                    detalle={detalle}
                    onChanged={async (msg) => {
                      setFeedback(msg);
                      setError(null);
                      await cargarEmpleados();
                      await cargarDetalle(detalle.empleado.id);
                    }}
                    onError={setError}
                  />
                )}
                {tab === "BAJA" && (
                  <BajaPanel
                    detalle={detalle}
                    onBajaAplicada={async (res) => {
                      setFeedback(
                        `Baja aplicada (${res.fecha_baja}): ${res.salarios_cerrados} salario cerrado, ${res.recurrentes_cerrados} programación(es) cerrada(s), ${res.prestamos_congelados} préstamo(s) congelado(s) (${formatCentavos(res.saldo_prestamos_congelado_centavos)}).`
                      );
                      setError(null);
                      await onRefreshSucursales();
                      await cargarEmpleados();
                      await cargarDetalle(detalle.empleado.id);
                    }}
                    onError={setError}
                  />
                )}
              </div>
            </div>
          )}
        </section>
      </div>

      {showNuevoModal && (
        <NuevoEmpleadoModal
          sucursales={sucursales}
          onClose={() => setShowNuevoModal(false)}
          onCreated={handleCreated}
        />
      )}
    </div>
  );
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

function DatosEsquemaPanel({
  detalle,
  sucursales,
  onUpdated,
  onError,
}: {
  detalle: EmpleadoDetalle;
  sucursales: Sucursal[];
  onUpdated: (msg: string) => Promise<void>;
  onError: (err: string | null) => void;
}) {
  const emp = detalle.empleado;
  const esBaja = emp.estado === "BAJA";

  const [numeroEmpleado, setNumeroEmpleado] = useState(emp.numero_empleado);
  const [nombreCompleto, setNombreCompleto] = useState(emp.nombre_completo);
  const [sucursalId, setSucursalId] = useState(emp.sucursal_id);
  const [puesto, setPuesto] = useState(emp.puesto);
  const [esquemaPago, setEsquemaPago] = useState<EsquemaPago>(emp.esquema_pago);
  const [tarjetaFijaPesos, setTarjetaFijaPesos] = useState(
    emp.monto_tarjeta_fijo_centavos > 0 ? centavosAInputStr(emp.monto_tarjeta_fijo_centavos) : ""
  );
  const [banco, setBanco] = useState(emp.banco);
  const [clabe, setClabe] = useState(emp.clabe_o_cuenta);
  const [curp, setCurp] = useState(emp.curp ?? "");
  const [rfc, setRfc] = useState(emp.rfc ?? "");
  const [nss, setNss] = useState(emp.nss ?? "");
  const [notas, setNotas] = useState(emp.notas);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setNumeroEmpleado(emp.numero_empleado);
    setNombreCompleto(emp.nombre_completo);
    setSucursalId(emp.sucursal_id);
    setPuesto(emp.puesto);
    setEsquemaPago(emp.esquema_pago);
    setTarjetaFijaPesos(
      emp.monto_tarjeta_fijo_centavos > 0 ? centavosAInputStr(emp.monto_tarjeta_fijo_centavos) : ""
    );
    setBanco(emp.banco);
    setClabe(emp.clabe_o_cuenta);
    setCurp(emp.curp ?? "");
    setRfc(emp.rfc ?? "");
    setNss(emp.nss ?? "");
    setNotas(emp.notas);
  }, [emp]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    onError(null);
    let montoTarjeta = 0;
    if (esquemaPago === "MIXTO") {
      const parsed = parsePesosACentavos(tarjetaFijaPesos);
      if (parsed === null || parsed <= 0) {
        onError("En esquema MIXTO el monto fijo por tarjeta debe ser mayor a 0.");
        return;
      }
      montoTarjeta = parsed;
    }

    setSaving(true);
    try {
      await api.actualizarEmpleado({
        id: emp.id,
        numero_empleado: numeroEmpleado,
        nombre_completo: nombreCompleto,
        curp: curp.trim() || null,
        rfc: rfc.trim() || null,
        nss: nss.trim() || null,
        sucursal_id: sucursalId,
        puesto,
        esquema_pago: esquemaPago,
        monto_tarjeta_fijo_centavos: montoTarjeta,
        banco,
        clabe_o_cuenta: clabe,
        notas,
      });
      await onUpdated(`Ficha y esquema de pago de ${numeroEmpleado} actualizados.`);
    } catch (err) {
      onError(typeof err === "string" ? err : JSON.stringify(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
      {esBaja && (
        <div className="rounded border border-red-500/40 bg-red-950/40 p-3 text-xs text-red-200">
          Empleado dado de BAJA el {emp.fecha_baja} ({emp.motivo_baja}). Ficha en modo solo lectura.
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label className="block text-xs text-zinc-400 mb-1">No. Empleado</label>
          <input
            type="text"
            disabled={esBaja}
            value={numeroEmpleado}
            onChange={(e) => setNumeroEmpleado(e.target.value)}
            className="w-full rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-sm font-mono uppercase text-zinc-100 disabled:opacity-60"
          />
        </div>
        <div className="sm:col-span-2">
          <label className="block text-xs text-zinc-400 mb-1">Nombre Completo</label>
          <input
            type="text"
            disabled={esBaja}
            value={nombreCompleto}
            onChange={(e) => setNombreCompleto(e.target.value)}
            className="w-full rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-sm text-zinc-100 disabled:opacity-60"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs text-zinc-400 mb-1">Sucursal</label>
          <select
            disabled={esBaja}
            value={sucursalId}
            onChange={(e) => setSucursalId(Number(e.target.value))}
            className="w-full rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-sm text-zinc-100 disabled:opacity-60"
          >
            {sucursales.map((s) => (
              <option key={s.id} value={s.id} disabled={!s.activa && s.id !== emp.sucursal_id}>
                {s.codigo} — {s.nombre} {!s.activa ? "(Inactiva)" : ""}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs text-zinc-400 mb-1">Puesto</label>
          <input
            type="text"
            disabled={esBaja}
            value={puesto}
            onChange={(e) => setPuesto(e.target.value)}
            className="w-full rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-sm text-zinc-100 disabled:opacity-60"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-zinc-800">
        <div>
          <label className="block text-xs text-zinc-400 mb-1">Esquema de Pago</label>
          <select
            disabled={esBaja}
            value={esquemaPago}
            onChange={(e) => setEsquemaPago(e.target.value as EsquemaPago)}
            className="w-full rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-sm font-mono text-zinc-100 disabled:opacity-60"
          >
            <option value="EFECTIVO">EFECTIVO</option>
            <option value="TARJETA">TARJETA</option>
            <option value="MIXTO">MIXTO</option>
          </select>
        </div>

        {esquemaPago === "MIXTO" && (
          <div>
            <label className="block text-xs text-emerald-300 mb-1">Monto Fijo Tarjeta ($)</label>
            <input
              type="text"
              disabled={esBaja}
              value={tarjetaFijaPesos}
              onChange={(e) => setTarjetaFijaPesos(e.target.value)}
              placeholder="2000.00"
              className="w-full rounded bg-zinc-950 border border-emerald-600/60 px-3 py-1.5 text-sm font-mono text-zinc-100 disabled:opacity-60"
            />
          </div>
        )}

        <div>
          <label className="block text-xs text-zinc-400 mb-1">Banco</label>
          <input
            type="text"
            disabled={esBaja}
            value={banco}
            onChange={(e) => setBanco(e.target.value)}
            className="w-full rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-sm text-zinc-100 disabled:opacity-60"
          />
        </div>

        <div>
          <label className="block text-xs text-zinc-400 mb-1">CLABE / Cuenta</label>
          <input
            type="text"
            disabled={esBaja}
            value={clabe}
            onChange={(e) => setClabe(e.target.value)}
            className="w-full rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-sm font-mono text-zinc-100 disabled:opacity-60"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-zinc-800">
        <div>
          <label className="block text-xs text-zinc-400 mb-1">CURP</label>
          <input
            type="text"
            disabled={esBaja}
            value={curp}
            onChange={(e) => setCurp(e.target.value)}
            className="w-full rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-xs font-mono uppercase text-zinc-100 disabled:opacity-60"
          />
        </div>
        <div>
          <label className="block text-xs text-zinc-400 mb-1">RFC</label>
          <input
            type="text"
            disabled={esBaja}
            value={rfc}
            onChange={(e) => setRfc(e.target.value)}
            className="w-full rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-xs font-mono uppercase text-zinc-100 disabled:opacity-60"
          />
        </div>
        <div>
          <label className="block text-xs text-zinc-400 mb-1">NSS</label>
          <input
            type="text"
            disabled={esBaja}
            value={nss}
            onChange={(e) => setNss(e.target.value)}
            className="w-full rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-xs font-mono uppercase text-zinc-100 disabled:opacity-60"
          />
        </div>
      </div>

      <div>
        <label className="block text-xs text-zinc-400 mb-1">Notas</label>
        <input
          type="text"
          disabled={esBaja}
          value={notas}
          onChange={(e) => setNotas(e.target.value)}
          className="w-full rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-sm text-zinc-100 disabled:opacity-60"
        />
      </div>

      {!esBaja && (
        <div className="pt-2 flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 rounded bg-emerald-600 hover:bg-emerald-500 text-zinc-950 text-sm font-semibold disabled:opacity-50"
          >
            {saving ? "Guardando..." : "Guardar Ficha y Esquema"}
          </button>
        </div>
      )}
    </form>
  );
}

function HistorialSalarialPanel({
  detalle,
  onChanged,
  onError,
}: {
  detalle: EmpleadoDetalle;
  onChanged: (msg: string) => Promise<void>;
  onError: (err: string | null) => void;
}) {
  const esBaja = detalle.empleado.estado === "BAJA";
  const [sueldoBasePesos, setSueldoBasePesos] = useState("");
  const [diasRef, setDiasRef] = useState("15");
  const [fechaInicio, setFechaInicio] = useState(hoyIso());
  const [motivo, setMotivo] = useState("");
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    onError(null);
    const centavos = parsePesosACentavos(sueldoBasePesos);
    if (centavos === null || centavos <= 0) {
      onError("Captura un sueldo base válido en pesos (ej. 5200.00).");
      return;
    }

    setSaving(true);
    try {
      await api.cambiarSalario({
        empleado_id: detalle.empleado.id,
        sueldo_base_centavos: centavos,
        sueldo_diario_centavos: null,
        dias_periodo_referencia: Number.parseInt(diasRef, 10) || 15,
        fecha_inicio: fechaInicio,
        motivo_cambio: motivo,
      });
      setSueldoBasePesos("");
      setMotivo("");
      await onChanged("Nuevo salario vigente registrado; periodos pasados permanecen intactos.");
    } catch (err) {
      onError(typeof err === "string" ? err : JSON.stringify(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="overflow-x-auto rounded border border-zinc-800">
        <table className="w-full text-left text-xs">
          <thead className="bg-zinc-950 text-zinc-400 uppercase border-b border-zinc-800">
            <tr>
              <th className="px-3 py-2">Vigencia</th>
              <th className="px-3 py-2">Sueldo Base</th>
              <th className="px-3 py-2">Sueldo Diario</th>
              <th className="px-3 py-2">Motivo</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800/70">
            {detalle.historial_salarios.map((s) => (
              <tr key={s.id} className={s.fecha_fin === null ? "bg-emerald-500/8" : ""}>
                <td className="px-3 py-2 font-mono text-zinc-200">
                  {s.fecha_inicio} →{" "}
                  {s.fecha_fin ?? <span className="text-emerald-300 font-semibold">VIGENTE</span>}
                </td>
                <td className="px-3 py-2 font-mono text-zinc-100">
                  {formatCentavos(s.sueldo_base_centavos)}
                </td>
                <td className="px-3 py-2 font-mono text-zinc-300">
                  {formatCentavos(s.sueldo_diario_centavos)}
                </td>
                <td className="px-3 py-2 text-zinc-300">{s.motivo_cambio}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {!esBaja && (
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="rounded border border-zinc-800 bg-zinc-950/50 p-4 space-y-3"
        >
          <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
            Registrar Cambio Salarial (cierra la vigencia actual sin alterar periodos pasados)
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Nuevo Sueldo Base ($) *</label>
              <input
                type="text"
                required
                value={sueldoBasePesos}
                onChange={(e) => setSueldoBasePesos(e.target.value)}
                placeholder="5500.00"
                className="w-full rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-sm font-mono text-zinc-100"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Días Ref.</label>
              <select
                value={diasRef}
                onChange={(e) => setDiasRef(e.target.value)}
                className="w-full rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-sm font-mono text-zinc-100"
              >
                <option value="7">7 días</option>
                <option value="14">14 días</option>
                <option value="15">15 días</option>
                <option value="30">30 días</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Vigente Desde *</label>
              <input
                type="date"
                required
                value={fechaInicio}
                onChange={(e) => setFechaInicio(e.target.value)}
                className="w-full rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-sm font-mono text-zinc-100"
              />
            </div>
          </div>
          <div className="flex flex-col sm:flex-row gap-3 items-end">
            <div className="flex-1 w-full">
              <label className="block text-xs text-zinc-400 mb-1">Motivo del Cambio *</label>
              <input
                type="text"
                required
                value={motivo}
                onChange={(e) => setMotivo(e.target.value)}
                placeholder="Ajuste por desempeño, incremento anual..."
                className="w-full rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-sm text-zinc-100"
              />
            </div>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded bg-emerald-600 hover:bg-emerald-500 text-zinc-950 text-xs font-semibold shrink-0 disabled:opacity-50"
            >
              {saving ? "Aplicando..." : "Aplicar Cambio Salarial"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

function RecurrentesPanel({
  detalle,
  onChanged,
  onError,
}: {
  detalle: EmpleadoDetalle;
  onChanged: (msg: string) => Promise<void>;
  onError: (err: string | null) => void;
}) {
  const esBaja = detalle.empleado.estado === "BAJA";
  const [naturaleza, setNaturaleza] = useState<NaturalezaConcepto>("PERCEPCION");
  const [concepto, setConcepto] = useState("");
  const [montoPesos, setMontoPesos] = useState("");
  const [fechaInicio, setFechaInicio] = useState(hoyIso());
  const [saving, setSaving] = useState(false);

  const handleCrear = async (e: React.FormEvent) => {
    e.preventDefault();
    onError(null);
    const centavos = parsePesosACentavos(montoPesos);
    if (centavos === null || centavos <= 0) {
      onError("Captura un monto válido mayor a 0.");
      return;
    }
    setSaving(true);
    try {
      await api.crearRecurrente({
        empleado_id: detalle.empleado.id,
        naturaleza,
        concepto,
        monto_centavos: centavos,
        fecha_inicio: fechaInicio,
        fecha_fin: null,
      });
      setConcepto("");
      setMontoPesos("");
      await onChanged("Concepto recurrente programado.");
    } catch (err) {
      onError(typeof err === "string" ? err : JSON.stringify(err));
    } finally {
      setSaving(false);
    }
  };

  const handleCerrar = async (id: number) => {
    onError(null);
    try {
      await api.desactivarRecurrente(id, hoyIso(), "Cierre manual desde ficha de empleado");
      await onChanged("Programación recurrente cerrada.");
    } catch (err) {
      onError(typeof err === "string" ? err : JSON.stringify(err));
    }
  };

  return (
    <div className="space-y-4">
      <div className="overflow-x-auto rounded border border-zinc-800">
        <table className="w-full text-left text-xs">
          <thead className="bg-zinc-950 text-zinc-400 uppercase border-b border-zinc-800">
            <tr>
              <th className="px-3 py-2">Tipo</th>
              <th className="px-3 py-2">Concepto</th>
              <th className="px-3 py-2">Monto</th>
              <th className="px-3 py-2">Vigencia</th>
              <th className="px-3 py-2 text-right">Estado</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800/70">
            {detalle.conceptos_recurrentes.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-center text-zinc-500">
                  Sin programación recurrente registrada.
                </td>
              </tr>
            ) : (
              detalle.conceptos_recurrentes.map((r) => (
                <tr key={r.id}>
                  <td className="px-3 py-2 font-mono">
                    <span
                      className={
                        r.naturaleza === "PERCEPCION" ? "text-emerald-300" : "text-amber-300"
                      }
                    >
                      {r.naturaleza}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-zinc-100">{r.concepto}</td>
                  <td className="px-3 py-2 font-mono text-zinc-100">
                    {formatCentavos(r.monto_centavos)}
                  </td>
                  <td className="px-3 py-2 font-mono text-zinc-400">
                    {r.fecha_inicio} → {r.fecha_fin ?? "Abierta"}
                  </td>
                  <td className="px-3 py-2 text-right">
                    {r.activo ? (
                      <button
                        type="button"
                        onClick={() => void handleCerrar(r.id)}
                        className="px-2 py-0.5 rounded border border-zinc-700 bg-zinc-800 hover:bg-zinc-700 text-zinc-200"
                      >
                        Cerrar
                      </button>
                    ) : (
                      <span className="text-zinc-500 font-mono">CERRADO</span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {!esBaja && (
        <form
          onSubmit={(e) => void handleCrear(e)}
          className="rounded border border-zinc-800 bg-zinc-950/50 p-4 space-y-3"
        >
          <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
            Programar Percepción o Deducción Recurrente
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <select
              value={naturaleza}
              onChange={(e) => setNaturaleza(e.target.value as NaturalezaConcepto)}
              className="rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-xs font-mono text-zinc-100"
            >
              <option value="PERCEPCION">PERCEPCION</option>
              <option value="DEDUCCION">DEDUCCION</option>
            </select>
            <input
              type="text"
              required
              value={concepto}
              onChange={(e) => setConcepto(e.target.value)}
              placeholder="Concepto (ej. Bono transporte)"
              className="sm:col-span-2 rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-sm text-zinc-100"
            />
            <input
              type="text"
              required
              value={montoPesos}
              onChange={(e) => setMontoPesos(e.target.value)}
              placeholder="Monto $"
              className="rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-sm font-mono text-zinc-100"
            />
          </div>
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <label className="text-xs text-zinc-400">Inicio:</label>
              <input
                type="date"
                required
                value={fechaInicio}
                onChange={(e) => setFechaInicio(e.target.value)}
                className="rounded bg-zinc-950 border border-zinc-700 px-2.5 py-1 text-xs font-mono text-zinc-100"
              />
            </div>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-zinc-950 text-xs font-semibold disabled:opacity-50"
            >
              {saving ? "Guardando..." : "+ Programar Recurrente"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

function BajaPanel({
  detalle,
  onBajaAplicada,
  onError,
}: {
  detalle: EmpleadoDetalle;
  onBajaAplicada: (res: BajaResultado) => Promise<void>;
  onError: (err: string | null) => void;
}) {
  const emp = detalle.empleado;
  const [fechaBaja, setFechaBaja] = useState(hoyIso());
  const [motivoBaja, setMotivoBaja] = useState("");
  const [confirmado, setConfirmado] = useState(false);
  const [saving, setSaving] = useState(false);

  if (emp.estado === "BAJA") {
    return (
      <div className="rounded-lg border border-red-500/40 bg-red-950/30 p-4 space-y-2 text-sm">
        <p className="font-semibold text-red-200">Empleado dado de BAJA</p>
        <p className="text-xs text-zinc-300">
          Fecha de baja: <span className="font-mono">{emp.fecha_baja}</span> · Motivo:{" "}
          {emp.motivo_baja}
        </p>
        <p className="text-xs text-zinc-400">
          Saldo de préstamos congelado/pendiente:{" "}
          <span className="font-mono text-amber-300">
            {formatCentavos(emp.prestamos_activos_saldo_centavos)}
          </span>
        </p>
      </div>
    );
  }

  const handleBaja = async (e: React.FormEvent) => {
    e.preventDefault();
    onError(null);
    if (!confirmado) {
      onError("Marca la casilla de confirmación antes de ejecutar la baja.");
      return;
    }
    setSaving(true);
    try {
      const res = await api.darBajaEmpleado({
        empleado_id: emp.id,
        fecha_baja: fechaBaja,
        motivo_baja: motivoBaja,
      });
      await onBajaAplicada(res);
    } catch (err) {
      onError(typeof err === "string" ? err : JSON.stringify(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={(e) => void handleBaja(e)} className="space-y-4">
      <div className="rounded border border-amber-500/40 bg-amber-950/30 p-4 text-xs text-amber-100 space-y-1.5">
        <p className="font-semibold text-amber-300">Impacto de propagación automática al dar de baja:</p>
        <ul className="list-disc pl-5 space-y-1 text-zinc-300">
          <li>Se cerrará la vigencia del salario actual en la fecha de baja.</li>
          <li>
            Se cerrarán <span className="font-mono text-zinc-100">{emp.recurrentes_activos_count}</span>{" "}
            concepto(s) recurrente(s) / programación futura activa.
          </li>
          <li>
            Se congelará el saldo de préstamos pendientes (
            <span className="font-mono text-amber-300">
              {formatCentavos(emp.prestamos_activos_saldo_centavos)}
            </span>
            ) con estado <span className="font-mono">CONGELADO_BAJA</span>.
          </li>
          <li>Se registrará el evento completo en la bitácora inmutable de auditoría.</li>
        </ul>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label className="block text-xs text-zinc-400 mb-1">Fecha de Baja *</label>
          <input
            type="date"
            required
            value={fechaBaja}
            onChange={(e) => setFechaBaja(e.target.value)}
            className="w-full rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-sm font-mono text-zinc-100"
          />
        </div>
        <div className="sm:col-span-2">
          <label className="block text-xs text-zinc-400 mb-1">Motivo de Baja *</label>
          <input
            type="text"
            required
            value={motivoBaja}
            onChange={(e) => setMotivoBaja(e.target.value)}
            placeholder="Renuncia voluntaria, término de contrato..."
            className="w-full rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-sm text-zinc-100"
          />
        </div>
      </div>

      <label className="flex items-center gap-2 text-xs text-zinc-300">
        <input
          type="checkbox"
          checked={confirmado}
          onChange={(e) => setConfirmado(e.target.checked)}
          className="rounded border-zinc-700 bg-zinc-950 text-red-500"
        />
        Confirmo procesar la baja y propagar el cierre de salario, programación futura y congelamiento de préstamos.
      </label>

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={saving || !confirmado}
          className="px-4 py-2 rounded bg-red-600 hover:bg-red-500 text-white text-sm font-semibold disabled:opacity-40"
        >
          {saving ? "Procesando baja..." : "Ejecutar Baja con Propagación"}
        </button>
      </div>
    </form>
  );
}
