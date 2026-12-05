import { invoke } from "@tauri-apps/api/core";
import type {
  DispersionTarjetaItem,
  GuardarDispersionTarjetaInput,
  PlantillaContadoraInput,
  PlantillaGeneradaInfo,
  PlantillaImportPreview,
  ResultadoImportPlantilla,
} from "../types/etapa6";

export const apiEtapa6 = {
  listarDispersionTarjetaPeriodo: (periodoId: number) =>
    invoke<DispersionTarjetaItem[]>("listar_dispersion_tarjeta_periodo", { periodoId }),
  guardarDispersionTarjeta: (input: GuardarDispersionTarjetaInput) =>
    invoke<void>("guardar_dispersion_tarjeta", { input }),
  generarPlantillaContadoraXlsx: (periodoId: number) =>
    invoke<PlantillaGeneradaInfo>("generar_plantilla_contadora_xlsx", { periodoId }),
  previsualizarPlantillaContadora: (input: PlantillaContadoraInput) =>
    invoke<PlantillaImportPreview>("previsualizar_plantilla_contadora", { input }),
  confirmarPlantillaContadora: (input: PlantillaContadoraInput) =>
    invoke<ResultadoImportPlantilla>("confirmar_plantilla_contadora", { input }),
};
