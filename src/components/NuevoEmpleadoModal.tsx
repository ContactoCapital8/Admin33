import { useEffect, useRef, useState } from "react";
import { UserPlus, X } from "lucide-react";
import { api } from "../api/nucleo";
import {
  formatCentavos,
  hoyIso,
  parsePesosACentavos,
  type EmpleadoDetalle,
  type EsquemaPago,
  type ModalidadSueldo,
  type PatronEmpleado,
  type Sucursal,
} from "../types/nucleo";
import type { CandidatoPrefill } from "../types/etapa9";
import { btnClass, inputClass, selectClass } from "./ui/primitives";
import { useToast } from "./ui/ToastContext";

interface Props {
  sucursales: Sucursal[];
  prefillCandidato?: CandidatoPrefill | null;
  onClose: () => void;
  onCreated: (detalle: EmpleadoDetalle) => Promise<void>;
}

export function NuevoEmpleadoModal({
  sucursales,
  prefillCandidato = null,
  onClose,
  onCreated,
}: Props) {
  const activas = sucursales.filter((s) => s.activa);
  const sucursalInicial =
    prefillCandidato?.sucursal_id && activas.some((s) => s.id === prefillCandidato.sucursal_id)
      ? prefillCandidato.sucursal_id
      : activas[0]?.id ?? 0;

  const [numeroEmpleado, setNumeroEmpleado] = useState("");
  const [nombreCompleto, setNombreCompleto] = useState(
    prefillCandidato?.nombre_completo ?? ""
  );
  const [sucursalId, setSucursalId] = useState<number>(sucursalInicial);
  const [patron, setPatron] = useState<PatronEmpleado>("CESAR");
  const [puesto, setPuesto] = useState(prefillCandidato?.puesto ?? "");
  const [fechaIngreso, setFechaIngreso] = useState(hoyIso());
  const [esquemaPago, setEsquemaPago] = useState<EsquemaPago>("EFECTIVO");
  const [tarjetaFijaPesos, setTarjetaFijaPesos] = useState("");
  const [modalidadSueldo, setModalidadSueldo] = useState<ModalidadSueldo>("FIJO_PERIODO");
  const [tarifaHoraPesos, setTarifaHoraPesos] = useState("");
  const [banco, setBanco] = useState("");
  const [clabe, setClabe] = useState("");
  const [sueldoBasePesos, setSueldoBasePesos] = useState("");
  const [diasRef, setDiasRef] = useState("15");
  const [curp, setCurp] = useState("");
  const [rfc, setRfc] = useState("");
  const [nss, setNss] = useState("");
  const [notas, setNotas] = useState(prefillCandidato?.notas ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const numRef = useRef<HTMLInputElement>(null);
  const { notifyError } = useToast();

  useEffect(() => {
    numRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !saving) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, saving]);

  const sueldoCentavosPreview = parsePesosACentavos(sueldoBasePesos);
  const diasNum = Number.parseInt(diasRef, 10);
  const diarioEstimadoCentavos =
    sueldoCentavosPreview && sueldoCentavosPreview > 0 && diasNum > 0
      ? Math.round(sueldoCentavosPreview / diasNum)
      : null;

  const tarjetaPreview = parsePesosACentavos(tarjetaFijaPesos);
  const tarjetaInvalida =
    esquemaPago === "MIXTO" &&
    tarjetaFijaPesos.trim().length > 0 &&
    (tarjetaPreview === null || tarjetaPreview <= 0);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    let sueldoCentavos = 0;
    let tarifaHoraCentavos = 0;
    if (modalidadSueldo === "POR_HORA") {
      const parsedTarifa = parsePesosACentavos(tarifaHoraPesos);
      if (parsedTarifa === null || parsedTarifa <= 0) {
        setError("En modalidad POR_HORA debes capturar una tarifa por hora válida (ej. 50.00).");
        return;
      }
      tarifaHoraCentavos = parsedTarifa;
      const parsedRef = parsePesosACentavos(sueldoBasePesos);
      sueldoCentavos = parsedRef && parsedRef > 0 ? parsedRef : 0;
    } else {
      const parsed = parsePesosACentavos(sueldoBasePesos);
      if (parsed === null || parsed <= 0) {
        setError("Captura un sueldo base válido en pesos (ej. 4500.00).");
        return;
      }
      sueldoCentavos = parsed;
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
        patron,
        puesto,
        fecha_ingreso: fechaIngreso,
        esquema_pago: esquemaPago,
        monto_tarjeta_fijo_centavos: montoTarjetaCentavos,
        modalidad_sueldo: modalidadSueldo,
        tarifa_hora_centavos: tarifaHoraCentavos,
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
      const msg = typeof err === "string" ? err : JSON.stringify(err);
      setError(msg);
      notifyError(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-emerald-950/30 dark:bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-2xl rounded-xl border border-emerald-950/15 dark:border-white/10 bg-white dark:bg-[#111114] shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-emerald-950/10 dark:border-white/10 bg-[#F2FAF5]/80 dark:bg-[#18181B]/70 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="h-8 w-8 rounded-lg bg-white border border-emerald-950/10 dark:bg-[#18181B] dark:border-white/10 flex items-center justify-center text-emerald-600 dark:text-indigo-400">
              <UserPlus className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-[#0F1F18] dark:text-[#FAFAFA]">
                Alta de Empleado
              </h2>
              <p className="text-xs text-[#52635B] dark:text-[#A1A1AA]">
                {prefillCandidato
                  ? `Datos precargados desde solicitud #${prefillCandidato.solicitud_id} — completa No. Empleado, esquema y sueldo`
                  : "Crea el registro, su esquema de pago y su primer sueldo vigente atómicamente"}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className={btnClass("ghost", "sm")}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="p-5 space-y-4 max-h-[82vh] overflow-y-auto"
        >
          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 text-red-800 dark:border-red-500/40 dark:bg-red-500/10 p-3 text-xs dark:text-red-200">
              {error}
            </div>
          )}

          {activas.length === 0 ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/10 p-3 text-xs dark:text-amber-200">
              Primero debes registrar al menos una sucursal activa en Sucursales.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
                    No. Empleado *
                  </label>
                  <input
                    ref={numRef}
                    type="text"
                    required
                    value={numeroEmpleado}
                    onChange={(e) => setNumeroEmpleado(e.target.value)}
                    placeholder="EMP-001"
                    className={inputClass("w-full font-mono uppercase")}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
                    Nombre Completo *
                  </label>
                  <input
                    type="text"
                    required
                    value={nombreCompleto}
                    onChange={(e) => setNombreCompleto(e.target.value)}
                    placeholder="Nombre y apellidos"
                    className={inputClass("w-full")}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
                    Sucursal *
                  </label>
                  <select
                    value={sucursalId}
                    onChange={(e) => setSucursalId(Number(e.target.value))}
                    className={`${selectClass()} w-full`}
                  >
                    {activas.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.codigo} — {s.nombre}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
                    Patrón *
                  </label>
                  <select
                    value={patron}
                    onChange={(e) => setPatron(e.target.value as PatronEmpleado)}
                    className={`${selectClass("font-medium")} w-full`}
                  >
                    <option value="CESAR">CESAR</option>
                    <option value="ROCIO">ROCIO</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
                    Puesto *
                  </label>
                  <input
                    type="text"
                    required
                    value={puesto}
                    onChange={(e) => setPuesto(e.target.value)}
                    placeholder="Cajero, Auxiliar..."
                    className={inputClass("w-full")}
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
                    Fecha Ingreso *
                  </label>
                  <input
                    type="date"
                    required
                    value={fechaIngreso}
                    onChange={(e) => setFechaIngreso(e.target.value)}
                    className={inputClass("w-full font-mono tabular-nums")}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-3 border-t border-emerald-950/10 dark:border-white/10">
                <div>
                  <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
                    Modalidad Sueldo *
                  </label>
                  <select
                    value={modalidadSueldo}
                    onChange={(e) => setModalidadSueldo(e.target.value as ModalidadSueldo)}
                    className={`${selectClass()} w-full`}
                  >
                    <option value="FIJO_PERIODO">Fijo por Periodo</option>
                    <option value="POR_HORA">Por Hora Trabajada</option>
                  </select>
                </div>
                {modalidadSueldo === "POR_HORA" ? (
                  <div>
                    <label className="block text-xs text-emerald-700 dark:text-emerald-300 mb-1">
                      Tarifa por Hora ($) *
                    </label>
                    <input
                      type="text"
                      required
                      value={tarifaHoraPesos}
                      onChange={(e) => setTarifaHoraPesos(e.target.value)}
                      placeholder="50.00"
                      className={inputClass("w-full font-mono tabular-nums")}
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
                      Sueldo Base Periodo ($) *
                    </label>
                    <input
                      type="text"
                      required
                      value={sueldoBasePesos}
                      onChange={(e) => setSueldoBasePesos(e.target.value)}
                      placeholder="4500.00"
                      className={inputClass("w-full font-mono tabular-nums")}
                    />
                    {diarioEstimadoCentavos !== null ? (
                      <p className="text-[11px] font-mono text-emerald-700 dark:text-emerald-300 mt-1 tabular-nums">
                        ≈ {formatCentavos(diarioEstimadoCentavos)} / día
                      </p>
                    ) : sueldoBasePesos.trim() ? (
                      <p className="text-[11px] text-red-600 dark:text-red-300 mt-1">
                        Formato numérico inválido
                      </p>
                    ) : null}
                  </div>
                )}
                <div>
                  <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
                    Días Periodo Ref.
                  </label>
                  <select
                    value={diasRef}
                    onChange={(e) => setDiasRef(e.target.value)}
                    className={`${selectClass("font-mono tabular-nums")} w-full`}
                  >
                    <option value="7">7 días (Semanal)</option>
                    <option value="14">14 días (Catorcenal)</option>
                    <option value="15">15 días (Quincenal)</option>
                    <option value="30">30 días (Mensual)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
                    Esquema de Pago *
                  </label>
                  <select
                    value={esquemaPago}
                    onChange={(e) => setEsquemaPago(e.target.value as EsquemaPago)}
                    className={`${selectClass("font-mono")} w-full`}
                  >
                    <option value="EFECTIVO">EFECTIVO</option>
                    <option value="MIXTO_VARIABLE">MIXTO VARIABLE (Contadora)</option>
                    <option value="TARJETA">TARJETA</option>
                    <option value="MIXTO">MIXTO (Tarjeta Fija)</option>
                  </select>
                </div>
              </div>

              {esquemaPago !== "EFECTIVO" && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {esquemaPago === "MIXTO" && (
                    <div>
                      <label className="block text-xs text-teal-700 dark:text-indigo-300 mb-1">
                        Monto Fijo Tarjeta ($) *
                      </label>
                      <input
                        type="text"
                        required
                        value={tarjetaFijaPesos}
                        onChange={(e) => setTarjetaFijaPesos(e.target.value)}
                        placeholder="2000.00"
                        className={inputClass(
                          "w-full font-mono tabular-nums border-emerald-500/50 dark:border-indigo-500/50"
                        )}
                      />
                      {tarjetaInvalida && (
                        <p className="text-[11px] text-red-600 dark:text-red-300 mt-1">
                          Debe ser mayor a $0.00
                        </p>
                      )}
                    </div>
                  )}
                  <div>
                    <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
                      Banco
                    </label>
                    <input
                      type="text"
                      value={banco}
                      onChange={(e) => setBanco(e.target.value)}
                      placeholder="BBVA, Santander..."
                      className={inputClass("w-full")}
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
                      CLABE / Cuenta
                    </label>
                    <input
                      type="text"
                      value={clabe}
                      onChange={(e) => setClabe(e.target.value)}
                      className={inputClass("w-full font-mono")}
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-emerald-950/10 dark:border-white/10">
                <div>
                  <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
                    CURP
                  </label>
                  <input
                    type="text"
                    value={curp}
                    onChange={(e) => setCurp(e.target.value)}
                    className={inputClass("w-full font-mono uppercase text-xs")}
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
                    RFC
                  </label>
                  <input
                    type="text"
                    value={rfc}
                    onChange={(e) => setRfc(e.target.value)}
                    className={inputClass("w-full font-mono uppercase text-xs")}
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
                    NSS
                  </label>
                  <input
                    type="text"
                    value={nss}
                    onChange={(e) => setNss(e.target.value)}
                    className={inputClass("w-full font-mono uppercase text-xs")}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-[#52635B] dark:text-[#A1A1AA] mb-1">
                  Notas
                </label>
                <input
                  type="text"
                  value={notas}
                  onChange={(e) => setNotas(e.target.value)}
                  className={inputClass("w-full")}
                />
              </div>

              <div className="pt-3 flex justify-end gap-2 border-t border-emerald-950/10 dark:border-white/10">
                <button
                  type="button"
                  disabled={saving}
                  onClick={onClose}
                  className={btnClass("secondary")}
                >
                  Cancelar (Esc)
                </button>
                <button type="submit" disabled={saving} className={btnClass("primary")}>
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
