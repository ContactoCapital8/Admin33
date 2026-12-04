export interface AgregarAjusteReciboInput {
  recibo_id: number;
  naturaleza: "PERCEPCION" | "DEDUCCION";
  concepto: string;
  monto_centavos: number;
  motivo: string;
}

export interface DenominacionCantidad {
  valor_centavos: number;
  etiqueta: string;
  cantidad: number;
  subtotal_centavos: number;
}

export interface ResumenEfectivoSucursal {
  sucursal_id: number;
  sucursal_nombre: string;
  cantidad_empleados: number;
  cantidad_sobres: number;
  total_efectivo_centavos: number;
  total_tarjeta_centavos: number;
  desglose_denominaciones: DenominacionCantidad[];
}

export interface ResumenEfectivoPeriodo {
  periodo_id: number;
  total_empleados: number;
  total_sobres: number;
  total_efectivo_centavos: number;
  total_tarjeta_centavos: number;
  sucursales: ResumenEfectivoSucursal[];
  desglose_global: DenominacionCantidad[];
}

export interface ImpresionLote {
  id: number;
  periodo_id: number;
  formato: "MEDIA_CARTA_PDF" | "TERMICA_80MM_ESCPOS";
  estado: "PENDIENTE" | "EN_PROCESO" | "INTERRUMPIDO" | "COMPLETADO";
  total_recibos: number;
  ultimo_indice_impreso: number;
  created_at: string;
  updated_at: string;
}

export interface ImpresionItemDetalle {
  id: number;
  lote_id: number;
  recibo_id: number;
  orden: number;
  numero_empleado: string;
  nombre_completo: string;
  sucursal_nombre: string;
  esquema_pago_usado: string;
  neto_centavos: number;
  estado: "PENDIENTE" | "IMPRESO" | "ERROR";
  error_msg: string;
  impreso_at: string | null;
}

export interface ImpresionLoteDetalle {
  lote: ImpresionLote;
  items: ImpresionItemDetalle[];
}

export interface PdfGeneradoInfo {
  ruta_archivo: string;
  total_recibos: number;
  total_paginas: number;
  lote_id: number | null;
}
