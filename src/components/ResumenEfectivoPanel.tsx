import { formatCentavos } from "../types/nucleo";
import type { PdfGeneradoInfo, ResumenEfectivoPeriodo } from "../types/etapa4";

interface Props {
  resumen: ResumenEfectivoPeriodo | null;
  generandoPdf: boolean;
  ultimoPdf: PdfGeneradoInfo | null;
  onGenerarPdf: () => Promise<void>;
  onAbrirPdf: (ruta: string) => Promise<void>;
  onDescargarPdf: (ruta: string, nombre: string) => Promise<void>;
}

export function ResumenEfectivoPanel({
  resumen,
  generandoPdf,
  ultimoPdf,
  onGenerarPdf,
  onAbrirPdf,
  onDescargarPdf,
}: Props) {
  if (!resumen) {
    return (
      <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-10 text-center text-sm text-zinc-500">
        Calcula la pre-nómina del periodo para generar la hoja resumen de efectivo y billetes.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 flex-1">
          <div>
            <div className="text-[11px] uppercase text-zinc-400">Sobres Efectivo</div>
            <div className="text-lg font-mono font-semibold text-zinc-100">
              {resumen.total_sobres} / {resumen.total_empleados} emp.
            </div>
          </div>
          <div>
            <div className="text-[11px] uppercase text-zinc-400">Total Retiro Efectivo</div>
            <div className="text-lg font-mono font-semibold text-amber-300">
              {formatCentavos(resumen.total_efectivo_centavos)}
            </div>
          </div>
          <div>
            <div className="text-[11px] uppercase text-zinc-400">Total Dispersión Tarjeta</div>
            <div className="text-lg font-mono font-semibold text-emerald-300">
              {formatCentavos(resumen.total_tarjeta_centavos)}
            </div>
          </div>
          <div>
            <div className="text-[11px] uppercase text-zinc-400">Gran Total Dispersado</div>
            <div className="text-lg font-mono font-semibold text-zinc-100">
              {formatCentavos(resumen.total_efectivo_centavos + resumen.total_tarjeta_centavos)}
            </div>
          </div>
        </div>

        <button
          type="button"
          disabled={generandoPdf}
          onClick={() => void onGenerarPdf()}
          className="px-4 py-2 rounded bg-emerald-600 hover:bg-emerald-500 text-zinc-950 text-xs font-semibold disabled:opacity-50"
        >
          {generandoPdf ? "Generando PDF..." : "Exportar Hoja Efectivo en PDF"}
        </button>
      </div>

      {ultimoPdf && (
        <div className="rounded border border-emerald-500/40 bg-emerald-950/30 p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <span className="text-emerald-200 font-mono truncate">{ultimoPdf.ruta_archivo}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void onAbrirPdf(ultimoPdf.ruta_archivo)}
              className="px-3 py-1 rounded bg-emerald-600 text-zinc-950 font-semibold"
            >
              Abrir PDF para Imprimir
            </button>
            <button
              type="button"
              onClick={() =>
                void onDescargarPdf(ultimoPdf.ruta_archivo, "resumen_efectivo_sucursales.pdf")
              }
              className="px-3 py-1 rounded border border-zinc-700 bg-zinc-800 text-zinc-100"
            >
              Guardar copia .pdf
            </button>
          </div>
        </div>
      )}

      {/* Desglose por sucursal */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {resumen.sucursales.map((suc) => (
          <div
            key={suc.sucursal_id}
            className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-4 space-y-3"
          >
            <div className="flex items-start justify-between border-b border-zinc-800 pb-2.5">
              <div>
                <h3 className="text-sm font-semibold text-zinc-100">{suc.sucursal_nombre}</h3>
                <p className="text-xs text-zinc-400">
                  {suc.cantidad_sobres} sobre(s) en efectivo · {suc.cantidad_empleados} emp. totales
                </p>
              </div>
              <div className="text-right font-mono">
                <div className="text-sm font-semibold text-amber-300">
                  {formatCentavos(suc.total_efectivo_centavos)}
                </div>
                <div className="text-[11px] text-zinc-400">
                  Tarjeta: {formatCentavos(suc.total_tarjeta_centavos)}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 text-xs font-mono">
              {suc.desglose_denominaciones
                .filter((d) => d.cantidad > 0)
                .map((d) => (
                  <div
                    key={d.valor_centavos}
                    className="rounded bg-zinc-950/70 border border-zinc-800 px-2.5 py-1.5 flex items-center justify-between"
                  >
                    <span className="text-zinc-400">{d.etiqueta}</span>
                    <span className="text-emerald-300 font-semibold">×{d.cantidad}</span>
                  </div>
                ))}
            </div>
          </div>
        ))}
      </div>

      {/* Consolidado global de denominaciones */}
      <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-4 space-y-3">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
          Consolidado Global de Billetes y Monedas (Suma exacta de todos los sobres)
        </h3>
        <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2.5 text-xs font-mono">
          {resumen.desglose_global
            .filter((d) => d.cantidad > 0)
            .map((d) => (
              <div
                key={d.valor_centavos}
                className="rounded border border-zinc-800 bg-zinc-950 p-2.5"
              >
                <div className="text-zinc-400">{d.etiqueta}</div>
                <div className="text-sm font-semibold text-zinc-100 mt-0.5">{d.cantidad} pza(s)</div>
                <div className="text-[11px] text-amber-300">
                  {formatCentavos(d.subtotal_centavos)}
                </div>
              </div>
            ))}
        </div>
      </div>
    </div>
  );
}
