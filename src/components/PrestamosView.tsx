import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../api/nucleo";
import { apiEtapa2 } from "../api/etapa2";
import type {
  EstadoCuentaPrestamo,
  EstadoPrestamo,
  PrestamoResumen,
  TipoPrestamo,
} from "../types/etapa2";
import {
  formatCentavos,
  hoyIso,
  parsePesosACentavos,
  type EmpleadoResumen,
} from "../types/nucleo";

export function PrestamosView() {
  const [prestamos, setPrestamos] = useState<PrestamoResumen[]>([]);
  const [empleados, setEmpleados] = useState<EmpleadoResumen[]>([]);
  const [filtroEstado, setFiltroEstado] = useState<string>("TODOS");
  const [busqueda, setBusqueda] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [estadoCuenta, setEstadoCuenta] = useState<EstadoCuentaPrestamo | null>(null);
  const [showNuevo, setShowNuevo] = useState(false);

  // Abono directo
  const [abonoMontoPesos, setAbonoMontoPesos] = useState("");
  const [abonoFecha, setAbonoFecha] = useState(hoyIso());
  const [abonoNotas, setAbonoNotas] = useState("");
  const [saving, setSaving] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const cargarPrestamos = useCallback(async () => {
    try {
      const est = filtroEstado === "TODOS" ? null : filtroEstado;
      const [list, emps] = await Promise.all([
        apiEtapa2.listarPrestamos(null, est),
        api.listarEmpleados(null, true),
      ]);
      setPrestamos(list);
      setEmpleados(emps);
      setSelectedId((prev) => {
        if (prev !== null && list.some((p) => p.id === prev)) return prev;
        return list[0]?.id ?? null;
      });
    } catch (err) {
      setError(typeof err === "string" ? err : JSON.stringify(err));
    }
  }, [filtroEstado]);

  const cargarEstadoCuenta = useCallback(async (id: number | null) => {
    if (id === null) {
      setEstadoCuenta(null);
      return;
    }
    try {
      const edo = await apiEtapa2.obtenerEstadoCuentaPrestamo(id);
      setEstadoCuenta(edo);
    } catch (err) {
      setError(typeof err === "string" ? err : JSON.stringify(err));
    }
  }, []);

  useEffect(() => {
    void cargarPrestamos();
  }, [cargarPrestamos]);

  useEffect(() => {
    void cargarEstadoCuenta(selectedId);
  }, [selectedId, cargarEstadoCuenta]);

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    if (!q) return prestamos;
    return prestamos.filter(
      (p) =>
        p.folio.toLowerCase().includes(q) ||
        p.nombre_completo.toLowerCase().includes(q) ||
        p.numero_empleado.toLowerCase().includes(q)
    );
  }, [prestamos, busqueda]);

  const handlePausarReanudar = async (p: PrestamoResumen) => {
    const esPausado = p.estado === "PAUSADO";
    const motivo = window.prompt(
      `Motivo obligatorio para ${esPausado ? "reanudar" : "pausar"} el préstamo ${p.folio}:`,
      esPausado ? "Reanudación autorizada" : "Pausa temporal solicitada"
    );
    if (!motivo || !motivo.trim()) return;
    setError(null);
    setFeedback(null);
    try {
      if (esPausado) {
        await apiEtapa2.reanudarPrestamo(p.id, motivo);
        setFeedback(`Préstamo ${p.folio} reanudado (activo en nómina).`);
      } else {
        await apiEtapa2.pausarPrestamo(p.id, motivo);
        setFeedback(`Préstamo ${p.folio} pausado.`);
      }
      await cargarPrestamos();
      await cargarEstadoCuenta(p.id);
    } catch (err) {
      setError(typeof err === "string" ? err : JSON.stringify(err));
    }
  };

  const handleRegistrarAbono = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!estadoCuenta) return;
    setError(null);
    setFeedback(null);
    const centavos = parsePesosACentavos(abonoMontoPesos);
    if (centavos === null || centavos <= 0) {
      setError("Captura un monto de abono válido mayor a 0.");
      return;
    }

    const p = estadoCuenta.prestamo;
    const origen = p.estado === "CONGELADO_BAJA" ? "LIQUIDACION_BAJA" : "PAGO_DIRECTO";

    setSaving(true);
    try {
      const nuevoEdo = await apiEtapa2.registrarAbonoDirecto({
        prestamo_id: p.id,
        monto_centavos: centavos,
        origen,
        fecha_abono: abonoFecha,
        notas: abonoNotas,
      });
      setAbonoMontoPesos("");
      setAbonoNotas("");
      setEstadoCuenta(nuevoEdo);
      setFeedback(
        `Abono registrado. Saldo actual: ${formatCentavos(nuevoEdo.prestamo.saldo_pendiente_centavos)}.`
      );
      await cargarPrestamos();
    } catch (err) {
      setError(typeof err === "string" ? err : JSON.stringify(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <input
            type="text"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar por folio o empleado..."
            className="w-full sm:w-64 rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-sm text-zinc-100"
          />
          <select
            value={filtroEstado}
            onChange={(e) => setFiltroEstado(e.target.value)}
            className="rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-sm text-zinc-100 font-mono"
          >
            <option value="TODOS">Todos los estados</option>
            <option value="ACTIVO">ACTIVO</option>
            <option value="PAUSADO">PAUSADO</option>
            <option value="CONGELADO_BAJA">CONGELADO_BAJA</option>
            <option value="LIQUIDADO">LIQUIDADO</option>
          </select>
        </div>

        <button
          type="button"
          onClick={() => setShowNuevo((v) => !v)}
          className="px-3.5 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-zinc-950 text-sm font-semibold"
        >
          {showNuevo ? "Cerrar Formulario" : "+ Nuevo Préstamo / Vale"}
        </button>
      </div>

      {showNuevo && (
        <NuevoPrestamoForm
          empleados={empleados}
          onCreated={async (p) => {
            setShowNuevo(false);
            await cargarPrestamos();
            setSelectedId(p.id);
            setFeedback(`Folio ${p.folio} otorgado por ${formatCentavos(p.monto_total_centavos)}.`);
          }}
          onError={setError}
        />
      )}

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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Lista izquierda */}
        <section className="lg:col-span-5 rounded-lg border border-zinc-800 bg-zinc-900/60 overflow-hidden flex flex-col max-h-[68vh]">
          <div className="px-4 py-2.5 border-b border-zinc-800 text-xs text-zinc-400">
            {filtrados.length} préstamo(s) / vale(s)
          </div>
          <div className="divide-y divide-zinc-800/70 overflow-y-auto flex-1">
            {filtrados.length === 0 ? (
              <div className="p-8 text-center text-sm text-zinc-500">
                No hay préstamos o vales registrados con este filtro.
              </div>
            ) : (
              filtrados.map((p) => {
                const selected = p.id === selectedId;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(p.id);
                      setError(null);
                      setFeedback(null);
                    }}
                    className={`w-full text-left px-4 py-3 transition flex items-start justify-between gap-3 ${
                      selected
                        ? "bg-emerald-500/12 border-l-2 border-l-emerald-400"
                        : "hover:bg-zinc-800/50"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs text-emerald-300">{p.folio}</span>
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300">
                          {p.tipo}
                        </span>
                      </div>
                      <div className="text-sm font-medium text-zinc-100 mt-0.5 truncate">
                        {p.numero_empleado} — {p.nombre_completo}
                      </div>
                      <div className="text-xs text-zinc-400">
                        Abono periódico: {formatCentavos(p.abono_periodico_centavos)}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono text-sm font-semibold text-zinc-100">
                        {formatCentavos(p.saldo_pendiente_centavos)}
                      </div>
                      <EstadoPrestamoBadge estado={p.estado} />
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Estado de cuenta derecha */}
        <section className="lg:col-span-7 rounded-lg border border-zinc-800 bg-zinc-900/60 overflow-hidden">
          {!estadoCuenta ? (
            <div className="p-10 text-center text-sm text-zinc-500">
              Selecciona un préstamo o vale para ver su estado de cuenta.
            </div>
          ) : (
            <div className="p-5 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-800 pb-4">
                <div>
                  <div className="flex items-center gap-2.5">
                    <span className="font-mono text-sm text-emerald-300">
                      {estadoCuenta.prestamo.folio}
                    </span>
                    <EstadoPrestamoBadge estado={estadoCuenta.prestamo.estado} />
                  </div>
                  <h2 className="text-base font-semibold text-zinc-100 mt-1">
                    {estadoCuenta.prestamo.numero_empleado} —{" "}
                    {estadoCuenta.prestamo.nombre_completo}
                  </h2>
                  <p className="text-xs text-zinc-400">
                    {estadoCuenta.prestamo.sucursal_nombre} · Otorgado:{" "}
                    <span className="font-mono">{estadoCuenta.prestamo.fecha_otorgamiento}</span>
                    {estadoCuenta.prestamo.motivo_estado &&
                      ` · ${estadoCuenta.prestamo.motivo_estado}`}
                  </p>
                </div>

                {(estadoCuenta.prestamo.estado === "ACTIVO" ||
                  estadoCuenta.prestamo.estado === "PAUSADO") && (
                  <button
                    type="button"
                    onClick={() => void handlePausarReanudar(estadoCuenta.prestamo)}
                    className={`px-3 py-1.5 rounded text-xs font-semibold border ${
                      estadoCuenta.prestamo.estado === "ACTIVO"
                        ? "border-amber-500/40 bg-amber-950/50 text-amber-200 hover:bg-amber-900/60"
                        : "border-emerald-500/40 bg-emerald-950/50 text-emerald-200 hover:bg-emerald-900/60"
                    }`}
                  >
                    {estadoCuenta.prestamo.estado === "ACTIVO"
                      ? "Pausar Abono Automático"
                      : "Reanudar Abono Automático"}
                  </button>
                )}
              </div>

              {/* Resumen financiero en centavos exactos */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <MetricBox
                  label="Monto Otorgado"
                  value={formatCentavos(estadoCuenta.prestamo.monto_total_centavos)}
                />
                <MetricBox
                  label="Abono Periódico"
                  value={formatCentavos(estadoCuenta.prestamo.abono_periodico_centavos)}
                />
                <MetricBox
                  label="Total Abonado"
                  value={formatCentavos(estadoCuenta.prestamo.total_abonado_centavos)}
                  accent="emerald"
                />
                <MetricBox
                  label="Saldo Pendiente"
                  value={formatCentavos(estadoCuenta.prestamo.saldo_pendiente_centavos)}
                  accent="amber"
                />
              </div>

              {/* Registrar abono directo o liquidación */}
              {estadoCuenta.prestamo.saldo_pendiente_centavos > 0 &&
                estadoCuenta.prestamo.estado !== "CANCELADO" && (
                  <form
                    onSubmit={(e) => void handleRegistrarAbono(e)}
                    className="rounded border border-zinc-800 bg-zinc-950/50 p-4 space-y-3"
                  >
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                      {estadoCuenta.prestamo.estado === "CONGELADO_BAJA"
                        ? "Registrar Liquidación por Baja"
                        : "Registrar Abono Directo en Caja"}
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                      <input
                        type="text"
                        required
                        value={abonoMontoPesos}
                        onChange={(e) => setAbonoMontoPesos(e.target.value)}
                        placeholder="Monto $"
                        className="rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-sm font-mono text-zinc-100"
                      />
                      <input
                        type="date"
                        required
                        value={abonoFecha}
                        onChange={(e) => setAbonoFecha(e.target.value)}
                        className="rounded bg-zinc-950 border border-zinc-700 px-2.5 py-1.5 text-xs font-mono text-zinc-100"
                      />
                      <input
                        type="text"
                        value={abonoNotas}
                        onChange={(e) => setAbonoNotas(e.target.value)}
                        placeholder="Notas / referencia..."
                        className="sm:col-span-2 rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-sm text-zinc-100"
                      />
                    </div>
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={saving}
                        className="px-4 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-zinc-950 text-xs font-semibold disabled:opacity-50"
                      >
                        {saving ? "Aplicando..." : "Aplicar Abono"}
                      </button>
                    </div>
                  </form>
                )}

              {/* Movimientos / Estado de cuenta */}
              <div className="overflow-x-auto rounded border border-zinc-800">
                <table className="w-full text-left text-xs">
                  <thead className="bg-zinc-950 text-zinc-400 uppercase border-b border-zinc-800">
                    <tr>
                      <th className="px-3 py-2">Fecha</th>
                      <th className="px-3 py-2">Origen</th>
                      <th className="px-3 py-2">Saldo Ant.</th>
                      <th className="px-3 py-2">Abono</th>
                      <th className="px-3 py-2">Saldo Nuevo</th>
                      <th className="px-3 py-2">Notas</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/70">
                    {estadoCuenta.abonos.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-3 py-6 text-center text-zinc-500">
                          Aún no se registran abonos para este folio.
                        </td>
                      </tr>
                    ) : (
                      estadoCuenta.abonos.map((a) => (
                        <tr key={a.id}>
                          <td className="px-3 py-2 font-mono text-zinc-300">{a.fecha_abono}</td>
                          <td className="px-3 py-2 font-mono text-zinc-300">{a.origen}</td>
                          <td className="px-3 py-2 font-mono text-zinc-400">
                            {formatCentavos(a.saldo_anterior_centavos)}
                          </td>
                          <td className="px-3 py-2 font-mono text-emerald-300">
                            -{formatCentavos(a.monto_centavos)}
                          </td>
                          <td className="px-3 py-2 font-mono text-zinc-100">
                            {formatCentavos(a.saldo_nuevo_centavos)}
                          </td>
                          <td className="px-3 py-2 text-zinc-400">{a.notas || "—"}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function EstadoPrestamoBadge({ estado }: { estado: EstadoPrestamo }) {
  const styles: Record<EstadoPrestamo, string> = {
    ACTIVO: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
    PAUSADO: "bg-amber-500/15 text-amber-300 border-amber-500/30",
    CONGELADO_BAJA: "bg-red-500/15 text-red-300 border-red-500/30",
    LIQUIDADO: "bg-zinc-800 text-zinc-300 border-zinc-700",
    CANCELADO: "bg-zinc-900 text-zinc-500 border-zinc-800",
  };
  return (
    <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${styles[estado]}`}>
      {estado}
    </span>
  );
}

function MetricBox({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent?: "emerald" | "amber";
}) {
  const color =
    accent === "emerald"
      ? "text-emerald-300"
      : accent === "amber"
      ? "text-amber-300"
      : "text-zinc-100";
  return (
    <div className="rounded border border-zinc-800 bg-zinc-950/60 p-3">
      <div className="text-[11px] text-zinc-400">{label}</div>
      <div className={`text-sm font-mono font-semibold mt-0.5 ${color}`}>{value}</div>
    </div>
  );
}

function NuevoPrestamoForm({
  empleados,
  onCreated,
  onError,
}: {
  empleados: EmpleadoResumen[];
  onCreated: (p: PrestamoResumen) => Promise<void>;
  onError: (e: string | null) => void;
}) {
  const [empleadoId, setEmpleadoId] = useState<number>(empleados[0]?.id ?? 0);
  const [tipo, setTipo] = useState<TipoPrestamo>("PRESTAMO");
  const [folio, setFolio] = useState("");
  const [montoPesos, setMontoPesos] = useState("");
  const [abonoPesos, setAbonoPesos] = useState("");
  const [fecha, setFecha] = useState(hoyIso());
  const [notas, setNotas] = useState("");
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    onError(null);
    const total = parsePesosACentavos(montoPesos);
    const abono = parsePesosACentavos(abonoPesos);
    if (total === null || total <= 0) {
      onError("Captura un monto total válido mayor a 0.");
      return;
    }
    if (abono === null || abono <= 0) {
      onError("Captura un abono periódico válido mayor a 0.");
      return;
    }

    setSaving(true);
    try {
      const p = await apiEtapa2.crearPrestamo({
        empleado_id: empleadoId,
        folio: folio.trim() || null,
        tipo,
        monto_total_centavos: total,
        abono_periodico_centavos: abono,
        fecha_otorgamiento: fecha,
        notas,
      });
      await onCreated(p);
    } catch (err) {
      onError(typeof err === "string" ? err : JSON.stringify(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      className="rounded-lg border border-emerald-500/30 bg-zinc-900/80 p-4 space-y-3"
    >
      <h3 className="text-xs font-semibold uppercase tracking-wider text-emerald-300">
        Otorgar Nuevo Préstamo / Vale / Anticipo
      </h3>
      <div className="grid grid-cols-1 sm:grid-cols-6 gap-3">
        <select
          value={empleadoId}
          onChange={(e) => setEmpleadoId(Number(e.target.value))}
          className="sm:col-span-2 rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-sm text-zinc-100"
        >
          {empleados.map((e) => (
            <option key={e.id} value={e.id}>
              {e.numero_empleado} — {e.nombre_completo}
            </option>
          ))}
        </select>
        <select
          value={tipo}
          onChange={(e) => setTipo(e.target.value as TipoPrestamo)}
          className="rounded bg-zinc-950 border border-zinc-700 px-2.5 py-1.5 text-xs font-mono text-zinc-100"
        >
          <option value="PRESTAMO">PRESTAMO</option>
          <option value="VALE">VALE</option>
          <option value="ANTICIPO">ANTICIPO</option>
        </select>
        <input
          type="text"
          required
          value={montoPesos}
          onChange={(e) => setMontoPesos(e.target.value)}
          placeholder="Monto Total $"
          className="rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-sm font-mono text-zinc-100"
        />
        <input
          type="text"
          required
          value={abonoPesos}
          onChange={(e) => setAbonoPesos(e.target.value)}
          placeholder="Abono/Periodo $"
          className="rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-sm font-mono text-zinc-100"
        />
        <input
          type="date"
          required
          value={fecha}
          onChange={(e) => setFecha(e.target.value)}
          className="rounded bg-zinc-950 border border-zinc-700 px-2.5 py-1.5 text-xs font-mono text-zinc-100"
        />
      </div>
      <div className="flex flex-wrap gap-3 items-center justify-between">
        <div className="flex flex-1 gap-3 min-w-[260px]">
          <input
            type="text"
            value={folio}
            onChange={(e) => setFolio(e.target.value)}
            placeholder="Folio opcional (automático si vacío)"
            className="w-56 rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-xs font-mono uppercase text-zinc-100"
          />
          <input
            type="text"
            value={notas}
            onChange={(e) => setNotas(e.target.value)}
            placeholder="Motivo / notas..."
            className="flex-1 rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-sm text-zinc-100"
          />
        </div>
        <button
          type="submit"
          disabled={saving || empleados.length === 0}
          className="px-4 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-zinc-950 text-xs font-semibold disabled:opacity-50"
        >
          {saving ? "Guardando..." : "Registrar Préstamo"}
        </button>
      </div>
    </form>
  );
}
