import {
  Banknote,
  CreditCard,
  Download,
  ExternalLink,
  FileText,
  Layers,
  Wallet,
} from "lucide-react";
import { formatCentavos } from "../types/nucleo";
import type { PdfGeneradoInfo, ResumenEfectivoPeriodo } from "../types/etapa4";
import { btnClass, cardClass, EmptyState, StatusBadge } from "./ui/primitives";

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
      <div className={cardClass()}>
        <EmptyState
          title="Sin resumen de efectivo disponible"
          description="Calcula la pre-nómina del periodo para generar la hoja de efectivo y billetes por sucursal."
        />
      </div>
    );
  }

  const granTotal = resumen.total_efectivo_centavos + resumen.total_tarjeta_centavos;

  return (
    <div className="space-y-4">
      <div className={`${cardClass("p-5")} space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-emerald-950/10 dark:border-white/10 pb-4">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-lg bg-[#F2FAF5] border border-emerald-950/10 dark:bg-[#18181B] dark:border-white/10 flex items-center justify-center text-amber-600 dark:text-amber-400">
              <Banknote className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[#0F1F18] dark:text-[#FAFAFA]">
                Hoja de Retiro Bancario y Billetes por Sucursal
              </h3>
              <p className="text-xs text-[#52635B] dark:text-[#A1A1AA]">
                Desglose exacto por denominaciones para armar los sobres de efectivo sin faltantes.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={generandoPdf}
            onClick={() => void onGenerarPdf()}
            className={btnClass("primary")}
          >
            <FileText className="w-4 h-4" />
            {generandoPdf ? "Generando PDF..." : "Exportar Hoja Efectivo en PDF"}
          </button>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-lg bg-[#F2FAF5]/80 border border-emerald-950/10 dark:bg-[#18181B] dark:border-white/10 p-3.5">
            <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-[#52635B] dark:text-[#A1A1AA]">
              <span>Sobres Efectivo</span>
              <Layers className="w-3.5 h-3.5 text-[#52635B] dark:text-zinc-500" />
            </div>
            <div className="text-xl font-semibold text-[#0F1F18] dark:text-[#FAFAFA] tabular-nums mt-1.5">
              {resumen.total_sobres}{" "}
              <span className="text-xs font-normal text-[#52635B] dark:text-[#A1A1AA]">
                / {resumen.total_empleados} emp.
              </span>
            </div>
          </div>

          <div className="rounded-lg bg-[#F2FAF5]/80 border border-emerald-950/10 dark:bg-[#18181B] dark:border-white/10 p-3.5">
            <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-[#52635B] dark:text-[#A1A1AA]">
              <span>Retiro Efectivo</span>
              <Banknote className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
            </div>
            <div className="text-xl font-semibold text-amber-700 dark:text-amber-300 tabular-nums mt-1.5">
              {formatCentavos(resumen.total_efectivo_centavos)}
            </div>
          </div>

          <div className="rounded-lg bg-[#F2FAF5]/80 border border-emerald-950/10 dark:bg-[#18181B] dark:border-white/10 p-3.5">
            <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-[#52635B] dark:text-[#A1A1AA]">
              <span>Dispersión Tarjeta</span>
              <CreditCard className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            </div>
            <div className="text-xl font-semibold text-emerald-700 dark:text-emerald-300 tabular-nums mt-1.5">
              {formatCentavos(resumen.total_tarjeta_centavos)}
            </div>
          </div>

          <div className="rounded-lg bg-[#F2FAF5]/80 border border-emerald-950/10 dark:bg-[#18181B] dark:border-white/10 p-3.5">
            <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-[#52635B] dark:text-[#A1A1AA]">
              <span>Gran Total Dispersado</span>
              <Wallet className="w-3.5 h-3.5 text-teal-600 dark:text-indigo-400" />
            </div>
            <div className="text-xl font-semibold text-[#0F1F18] dark:text-[#FAFAFA] tabular-nums mt-1.5">
              {formatCentavos(granTotal)}
            </div>
          </div>
        </div>
      </div>

      {ultimoPdf && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50/80 dark:border-indigo-500/30 dark:bg-indigo-500/10 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2.5 min-w-0">
            <StatusBadge tone="emerald">PDF Listo</StatusBadge>
            <span className="text-[#0F1F18] dark:text-[#FAFAFA] font-mono truncate">
              {ultimoPdf.ruta_archivo}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void onAbrirPdf(ultimoPdf.ruta_archivo)}
              className={btnClass("primary", "sm")}
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Abrir PDF para Imprimir
            </button>
            <button
              type="button"
              onClick={() =>
                void onDescargarPdf(ultimoPdf.ruta_archivo, "resumen_efectivo_sucursales.pdf")
              }
              className={btnClass("secondary", "sm")}
            >
              <Download className="w-3.5 h-3.5" />
              Guardar copia .pdf
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {resumen.sucursales.map((suc) => {
          const denoms = suc.desglose_denominaciones.filter((d) => d.cantidad > 0);
          return (
            <div key={suc.sucursal_id} className={`${cardClass("p-4")} space-y-3`}>
              <div className="flex items-start justify-between border-b border-emerald-950/10 dark:border-white/10 pb-3">
                <div>
                  <h3 className="text-sm font-semibold text-[#0F1F18] dark:text-[#FAFAFA]">
                    {suc.sucursal_nombre}
                  </h3>
                  <p className="text-xs text-[#52635B] dark:text-[#A1A1AA] tabular-nums mt-0.5">
                    {suc.cantidad_sobres} sobre(s) en efectivo · {suc.cantidad_empleados} emp. totales
                  </p>
                </div>
                <div className="text-right tabular-nums">
                  <div className="text-sm font-semibold text-amber-700 dark:text-amber-300">
                    {formatCentavos(suc.total_efectivo_centavos)}
                  </div>
                  <div className="text-[11px] text-[#52635B] dark:text-[#A1A1AA]">
                    Tarjeta: {formatCentavos(suc.total_tarjeta_centavos)}
                  </div>
                </div>
              </div>

              {denoms.length === 0 ? (
                <div className="text-xs text-[#52635B] dark:text-[#A1A1AA] py-2">
                  Sin billetes o monedas requeridos en esta sucursal.
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-2 text-xs tabular-nums">
                  {denoms.map((d) => (
                    <div
                      key={d.valor_centavos}
                      className="rounded-md bg-[#F2FAF5]/80 border border-emerald-950/10 dark:bg-[#18181B] dark:border-white/10 px-2.5 py-2 flex items-center justify-between"
                    >
                      <span className="text-[#52635B] dark:text-[#A1A1AA]">{d.etiqueta}</span>
                      <span className="text-[#0F1F18] dark:text-[#FAFAFA] font-semibold">
                        ×{d.cantidad}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className={`${cardClass("p-4")} space-y-3`}>
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[#52635B] dark:text-[#A1A1AA]">
            Consolidado Global de Billetes y Monedas (Suma exacta de todos los sobres)
          </h3>
          <span className="text-xs text-amber-700 dark:text-amber-300 font-medium tabular-nums">
            Total efectivo: {formatCentavos(resumen.total_efectivo_centavos)}
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2.5 text-xs tabular-nums">
          {resumen.desglose_global
            .filter((d) => d.cantidad > 0)
            .map((d) => (
              <div
                key={d.valor_centavos}
                className="rounded-md border border-emerald-950/10 bg-[#F2FAF5]/80 dark:border-white/10 dark:bg-[#18181B] p-2.5"
              >
                <div className="text-[#52635B] dark:text-[#A1A1AA]">{d.etiqueta}</div>
                <div className="text-sm font-semibold text-[#0F1F18] dark:text-[#FAFAFA] mt-0.5">
                  {d.cantidad} pza(s)
                </div>
                <div className="text-[11px] text-amber-700 dark:text-amber-300 mt-0.5">
                  {formatCentavos(d.subtotal_centavos)}
                </div>
              </div>
            ))}
        </div>
      </div>
    </div>
  );
}
