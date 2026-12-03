import { useEffect, useRef, useState } from "react";
import { api } from "../api/nucleo";
import {
  hoyIso,
  parsePesosACentavos,
  type EmpleadoDetalle,
  type EsquemaPago,
  type Sucursal,
} from "../types/nucleo";

interface Props {
  sucursales: Sucursal[];
  onClose: () => void;
  onCreated: (detalle: EmpleadoDetalle) => Promise<void>;
}

export function NuevoEmpleadoModal({ sucursales, onClose, onCreated }: Props) {
  const activas = sucursales.filter((s) => s.activa);
  const [numeroEmpleado, setNumeroEmpleado] = useState("");
  const [nombreCompleto, setNombreCompleto] = useState("");
  const [sucursalId, setSucursalId] = useState<number>(activas[0]?.id ?? 0);
  const [puesto, setPuesto] = useState("");
  const [fechaIngreso, setFechaIngreso] = useState(hoyIso());
  const [esquemaPago, setEsquemaPago] = useState<EsquemaPago>("EFECTIVO");
  const [tarjetaFijaPesos, setTarjetaFijaPesos] = useState("");
  const [banco, setBanco] = useState("");
  const [clabe, setClabe] = useState("");
  const [sueldoBasePesos, setSueldoBasePesos] = useState("");
  const [diasRef, setDiasRef] = useState("15");
  const [curp, setCurp] = useState("");
  const [rfc, setRfc] = useState("");
  const [nss, setNss] = useState("");
  const [notas, setNotas] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const numRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    numRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const sueldoCentavos = parsePesosACentavos(sueldoBasePesos);
    if (sueldoCentavos === null || sueldoCentavos <= 0) {
      setError("Captura un sueldo base válido en pesos (ej. 4500.00).");
      return;
    }

    let montoTarjetaCentavos = 0;
    if (esquemaPago === "MIXTO") {
      const parsed = parsePesosACentavos(tarjetaFijaPesos);
      if (parsed === null || parsed <= 0) {
        setError("En esquema MIXTO debes capturar un monto fijo por tarjeta mayor a 0.");
        return;
      }
      montoTarjetaCentavos = parsed;
    }

    const diasNum = Number.parseInt(diasRef, 10);
    if (!Number.isFinite(diasNum) || diasNum <= 0) {
      setError("Los días de periodo de referencia deben ser un entero positivo (ej. 7, 15 o 30).");
      return;
    }

    setSaving(true);
    try {
      const detalle = await api.crearEmpleado({
        numero_empleado: numeroEmpleado,
        nombre_completo: nombreCompleto,
        curp: curp.trim() || null,
        rfc: rfc.trim() || null,
        nss: nss.trim() || null,
        sucursal_id: sucursalId,
        puesto,
        fecha_ingreso: fechaIngreso,
        esquema_pago: esquemaPago,
        monto_tarjeta_fijo_centavos: montoTarjetaCentavos,
        banco,
        clabe_o_cuenta: clabe,
        notas,
        sueldo_base_centavos: sueldoCentavos,
        sueldo_diario_centavos: null,
        dias_periodo_referencia: diasNum,
      });
      await onCreated(detalle);
      onClose();
    } catch (err) {
      setError(typeof err === "string" ? err : JSON.stringify(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
      <div className="w-full max-w-2xl rounded-lg border border-zinc-700 bg-zinc-900 shadow-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-zinc-800 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-zinc-100">Alta de Empleado</h2>
            <p className="text-xs text-zinc-400">
              Crea el registro, su esquema de pago y su primer sueldo vigente atómicamente
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-xs px-2 py-1 rounded border border-zinc-700 text-zinc-300 hover:bg-zinc-800"
          >
            Cerrar (Esc)
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
          {error && (
            <div className="rounded border border-red-500/40 bg-red-950/50 p-3 text-xs text-red-200">
              {error}
            </div>
          )}

          {activas.length === 0 ? (
            <div className="rounded border border-amber-500/40 bg-amber-950/40 p-3 text-xs text-amber-200">
              Primero debes registrar al menos una sucursal activa en la pestaña Sucursales.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">No. Empleado *</label>
                  <input
                    ref={numRef}
                    type="text"
                    required
                    value={numeroEmpleado}
                    onChange={(e) => setNumeroEmpleado(e.target.value)}
                    placeholder="EMP-001"
                    className="w-full rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-sm font-mono uppercase text-zinc-100 focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs text-zinc-400 mb-1">Nombre Completo *</label>
                  <input
                    type="text"
                    required
                    value={nombreCompleto}
                    onChange={(e) => setNombreCompleto(e.target.value)}
                    placeholder="Nombre y apellidos"
                    className="w-full rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-sm text-zinc-100 focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Sucursal *</label>
                  <select
                    value={sucursalId}
                    onChange={(e) => setSucursalId(Number(e.target.value))}
                    className="w-full rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-sm text-zinc-100 focus:outline-none focus:border-emerald-500"
                  >
                    {activas.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.codigo} — {s.nombre}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Puesto *</label>
                  <input
                    type="text"
                    required
                    value={puesto}
                    onChange={(e) => setPuesto(e.target.value)}
                    placeholder="Cajero, Auxiliar..."
                    className="w-full rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-sm text-zinc-100 focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Fecha Ingreso *</label>
                  <input
                    type="date"
                    required
                    value={fechaIngreso}
                    onChange={(e) => setFechaIngreso(e.target.value)}
                    className="w-full rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-sm font-mono text-zinc-100 focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1 border-t border-zinc-800">
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Sueldo Base Periodo ($) *</label>
                  <input
                    type="text"
                    required
                    value={sueldoBasePesos}
                    onChange={(e) => setSueldoBasePesos(e.target.value)}
                    placeholder="4500.00"
                    className="w-full rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-sm font-mono text-zinc-100 focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Días Periodo Ref.</label>
                  <select
                    value={diasRef}
                    onChange={(e) => setDiasRef(e.target.value)}
                    className="w-full rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-sm font-mono text-zinc-100 focus:outline-none focus:border-emerald-500"
                  >
                    <option value="7">7 días (Semanal)</option>
                    <option value="14">14 días (Catorcenal)</option>
                    <option value="15">15 días (Quincenal)</option>
                    <option value="30">30 días (Mensual)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Esquema de Pago *</label>
                  <select
                    value={esquemaPago}
                    onChange={(e) => setEsquemaPago(e.target.value as EsquemaPago)}
                    className="w-full rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-sm font-mono text-zinc-100 focus:outline-none focus:border-emerald-500"
                  >
                    <option value="EFECTIVO">EFECTIVO</option>
                    <option value="TARJETA">TARJETA</option>
                    <option value="MIXTO">MIXTO</option>
                  </select>
                </div>
              </div>

              {esquemaPago !== "EFECTIVO" && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {esquemaPago === "MIXTO" && (
                    <div>
                      <label className="block text-xs text-emerald-300 mb-1">
                        Monto Fijo Tarjeta ($) *
                      </label>
                      <input
                        type="text"
                        required
                        value={tarjetaFijaPesos}
                        onChange={(e) => setTarjetaFijaPesos(e.target.value)}
                        placeholder="2000.00"
                        className="w-full rounded bg-zinc-950 border border-emerald-600/60 px-3 py-1.5 text-sm font-mono text-zinc-100 focus:outline-none focus:border-emerald-400"
                      />
                    </div>
                  )}
                  <div>
                    <label className="block text-xs text-zinc-400 mb-1">Banco</label>
                    <input
                      type="text"
                      value={banco}
                      onChange={(e) => setBanco(e.target.value)}
                      placeholder="BBVA, Santander..."
                      className="w-full rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-sm text-zinc-100 focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-zinc-400 mb-1">CLABE / Cuenta</label>
                    <input
                      type="text"
                      value={clabe}
                      onChange={(e) => setClabe(e.target.value)}
                      className="w-full rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-sm font-mono text-zinc-100 focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1 border-t border-zinc-800">
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">CURP</label>
                  <input
                    type="text"
                    value={curp}
                    onChange={(e) => setCurp(e.target.value)}
                    className="w-full rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-xs font-mono uppercase text-zinc-100"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">RFC</label>
                  <input
                    type="text"
                    value={rfc}
                    onChange={(e) => setRfc(e.target.value)}
                    className="w-full rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-xs font-mono uppercase text-zinc-100"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">NSS</label>
                  <input
                    type="text"
                    value={nss}
                    onChange={(e) => setNss(e.target.value)}
                    className="w-full rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-xs font-mono uppercase text-zinc-100"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-zinc-400 mb-1">Notas</label>
                <input
                  type="text"
                  value={notas}
                  onChange={(e) => setNotas(e.target.value)}
                  className="w-full rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-sm text-zinc-100"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2 border-t border-zinc-800">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded border border-zinc-700 bg-zinc-800 hover:bg-zinc-700 text-sm text-zinc-200"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded bg-emerald-600 hover:bg-emerald-500 text-zinc-950 text-sm font-semibold disabled:opacity-50"
                >
                  {saving ? "Guardando..." : "Crear Empleado"}
                </button>
              </div>
            </>
          )}
        </form>
      </div>
    </div>
  );
}
