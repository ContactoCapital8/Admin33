# PLAN.md — Hoja de Ruta Viva

> **Regla operativa:** Ninguna etapa se da por cerrada si `cargo check` o `cargo test` fallan. No avanzar a la siguiente etapa sin confirmación explícita del usuario.

---

## Etapa 0 — Cimiento
- [x] Verificar herramientas en Windows (`rustc`, `cargo`, `node`, `npm`, `git`, MSVC Build Tools, Windows SDK, WebView2)
- [x] Inicializar Git con `.gitignore` adecuado para Rust/Tauri/Node/SQLite
- [x] Crear `SPEC.md` y `PLAN.md` con el esquema SQLite completo
- [x] Inicializar proyecto Tauri v2 + React + TypeScript + Vite + Tailwind CSS
- [x] Implementar capa base SQLite en Rust (`rusqlite` `bundled`, `WAL`, `foreign_keys = ON`, migraciones, verificación de integridad y respaldo automático rotativo en `backups/`)
- [x] Exponer comando Tauri v2 de diagnóstico (`health_check` y `create_manual_backup`) y ventana funcional conectada al backend Rust
- [x] Ejecutar `cargo check`, `cargo test` (7/7 pruebas aprobadas, 0 warnings) y `cargo build`
- [x] Actualizar `PLAN.md` y realizar el primer `git commit` limpio

### Decisiones técnicas (Etapa 0)
- **Toolchain detectado:** `rustc 1.100.1`, `cargo 1.100.1`, `Node.js v24.18.0`, `npm 11.16.0`, `Git 2.56.1`, `MSVC Build Tools`, `Windows SDK 10.0.26100.0`, `WebView2 158.0.4370.45`.
- **Almacenamiento monetario:** Todos los montos en SQLite son `INTEGER` en centavos (`i64` en Rust) y las cantidades fraccionarias de incidencias son `INTEGER` en centésimas. Se agregó el módulo base [money.rs](file:///d:/ARIS/Documents/12.- RH/src-tauri/src/money.rs) con conversión exacta `centavos <-> rust_decimal::Decimal` sin punto flotante.
- **Protección a nivel motor SQLite:** Además de los `CHECK` y `UNIQUE(empleado_id, periodo_id)`, se incluyen triggers que impiden `UPDATE`/`DELETE` en `audit_log` y mutaciones sobre recibos/partidas con `congelado = 1`.
- **Respaldo seguro con WAL:** Los respaldos automáticos al arranque usan `rusqlite::backup::Backup` (copia atómica consistente aunque haya WAL activo) hacia `backups/nomina_YYYYMMDD_HHMMSS_mmm.db` dentro del directorio local de datos (`app_local_data_dir`), conservando los últimos 15 respaldos.
- **Siguiente paso:** Esperar confirmación del usuario sobre el esquema SQLite antes de iniciar la **Etapa 1 — Núcleo y Bajas**.

---

## Etapa 1 — Núcleo y Bajas
- [x] Pruebas unitarias en Rust para validación de sucursales, historial salarial por vigencia, esquemas de pago y propagación de baja (4 pruebas en `domain::tests`, 11/11 totales aprobadas)
- [x] CRUD de sucursales (impidiendo desactivar sucursales con personal activo)
- [x] CRUD de empleados con esquema de pago (`EFECTIVO`, `TARJETA`, `MIXTO`) y alta atómica con salario inicial
- [x] Gestión de historial salarial con `fecha_inicio` / `fecha_fin` sin alterar periodos pasados (`CERRADO`)
- [x] Flujo de baja con propagación (cierre de salario vigente, cierre de `conceptos_recurrentes` futuros y congelamiento de saldo de préstamos a `CONGELADO_BAJA`)
- [x] Interfaz React oscura de alto contraste con navegación por teclado (`Alt+1/2/3`, `/`, `Ctrl+N`, `↑`/`↓`, `Esc`)
- [x] `cargo check`, `cargo test`, `npm run build` y `git commit` de Etapa 1

### Decisiones técnicas (Etapa 1)
- **Conversión exacta en frontend:** [nucleo.ts](file:///d:/ARIS/Documents/12.-%20RH/src/types/nucleo.ts) usa `parsePesosACentavos` mediante separación de cadena (sin `parseFloat` / aritmética de punto flotante) para enviar centavos enteros exactos a Rust.
- **Protección contra retroactividad salarial:** `cambiar_salario` en [salarios.rs](file:///d:/ARIS/Documents/12.-%20RH/src-tauri/src/domain/salarios.rs) cierra automáticamente la vigencia previa en `nueva_fecha - 1 día` (sin solapamientos) y bloquea cambios con fecha anterior o igual al fin de un periodo ya `CERRADO` con recibo emitido.
- **Propagación atómica en baja:** `dar_baja_empleado` en [empleados.rs](file:///d:/ARIS/Documents/12.-%20RH/src-tauri/src/domain/empleados.rs) ejecuta el cambio de estado, cierre de salario, cierre de recurrentes, congelamiento de préstamos (`CONGELADO_BAJA`) y registro en `audit_log` dentro de una única transacción SQLite.
- **Siguiente paso:** Esperar confirmación explícita del usuario para iniciar la **Etapa 2 — Incidencias y Préstamos**.

---

## Etapa 2 — Incidencias y Préstamos
- [x] Pruebas unitarias en Rust de cálculo de incidencias, parser de pegado desde Excel y aritmética exacta de préstamos/abonos (13/13 pruebas aprobadas)
- [x] Gestión de periodos en `BORRADOR` y registro ágil de incidencias (faltas, retardos, permisos, horas extra, bonos, descuentos, incapacidades, vacaciones)
- [x] Pegado de tablas desde Excel (`Ctrl+V`) con previsualización fila por fila e importación atómica validada en Rust
- [x] Módulo de préstamos y vales: alta con folio único, cálculo de abono periódico automático, pausa/reanudación auditada, abono directo/liquidación y estado de cuenta
- [x] Interfaz React correspondiente (`IncidenciasView` y `PrestamosView`) con validación completa (`npm run build`, `cargo check`, `cargo test`)
- [x] `cargo check`, `cargo test` y `git commit` de Etapa 2

### Decisiones técnicas (Etapa 2)
- **Parser sin flotantes (`parse_escalado_100`):** Tanto cantidades fraccionarias de incidencias (centésimas) como montos en pesos (centavos) se parsean con `rust_decimal::Decimal` en [money.rs](file:///d:/ARIS/Documents/12.-%20RH/src-tauri/src/money.rs) antes de convertirse a `i64`.
- **Pegado Excel todo-o-nada:** `previsualizar_pegado_incidencias` en [incidencias.rs](file:///d:/ARIS/Documents/12.-%20RH/src-tauri/src/domain/incidencias.rs) acepta TSV/CSV/`,`, normaliza sinónimos (`HE`, `F`, `PSG`, etc.) y fechas `DD/MM/YYYY` o `YYYY-MM-DD`; `confirmar_pegado_incidencias` exige 0 filas con error y periodo en `BORRADOR`.
- **Estado de préstamos congelados:** `registrar_abono_directo` en [prestamos.rs](file:///d:/ARIS/Documents/12.-%20RH/src-tauri/src/domain/prestamos.rs) bloquea abonos ordinarios a préstamos `CONGELADO_BAJA` (salvo origen `LIQUIDACION_BAJA`) y liquida automáticamente el folio cuando el saldo llega a 0.
- **Siguiente paso:** Esperar confirmación explícita del usuario para iniciar la **Etapa 3 — Motor de Pre-nómina y Auditor de Contadora**.

---

## Etapa 3 — Motor de Pre-nómina y Auditor de Contadora
- [x] Pruebas unitarias exhaustivas en `cargo test` en centavos exactos (efectivo, tarjeta, mixto, faltas, horas extra, abonos de préstamo, alertas y auditor Excel; 15/15 aprobadas)
- [x] Motor determinista de cálculo de pre-nómina y transición atómica `BORRADOR` -> `CERRADO` con congelamiento de recibos y aplicación definitiva de abonos
- [x] Sistema de alertas matemáticas (`CERO_ASISTENCIAS`, `VARIACION_MAYOR_20`, `DESCUENTO_EXCEDE_SALARIO`, `NETO_NEGATIVO`, `SALARIO_FALTANTE`) con resolución auditada
- [x] Módulo Comparador de Excel de Contadora (`calamine v0.39` para `.xlsx`/`.xls` + `Ctrl+V`) detectando `PAGO_DOBLE`, `CAMBIO_SUELDO_NO_AUTORIZADO`, `OMISION_PRESTAMO`, `DIFERENCIA_NETO`, `EMPLEADO_NO_ENCONTRADO` y `FALTANTE_EN_EXCEL`
- [x] Interfaz React de pre-nómina, alertas y auditor de contadora (`PrenominaView` y `AuditorExcelView`)
- [x] `cargo check`, `cargo test`, `npm run build` y `git commit` de Etapa 3

### Decisiones técnicas (Etapa 3)
- **Abonos de préstamo en BORRADOR vs CERRADO:** Durante `BORRADOR`, los abonos automáticos se proyectan en las partidas del recibo sin descontar el saldo del préstamo; al ejecutar `cerrar_periodo` en [nomina.rs](file:///d:/ARIS/Documents/12.-%20RH/src-tauri/src/domain/nomina.rs), se insertan los movimientos en `prestamo_abonos`, se actualiza `prestamos.saldo_pendiente_centavos` y se congelan todos los recibos (`congelado = 1`) antes de cerrar el periodo.
- **Horas extra y faltas sin flotantes:** Las horas extra sin monto explícito se calculan al doble LFT (`(sueldo_diario_centavos * cantidad_centesimas) / 400`) y las faltas como `(sueldo_diario_centavos * cantidad_centesimas) / 100` usando `rust_decimal::Decimal` redondeado a centavos enteros.
- **Lectura segura de Excel con `calamine v0.39`:** Se actualizó `calamine` a `0.39` para compatibilidad con `zip`; en [conciliacion.rs](file:///d:/ARIS/Documents/12.-%20RH/src-tauri/src/domain/conciliacion.rs) los archivos `.xlsx`/`.xls` se leen desde memoria (`Cursor`) sin plugins externos y toda celda numérica se normaliza de inmediato a centavos enteros.
- **Siguiente paso:** Esperar confirmación explícita del usuario para iniciar la **Etapa 4 — Revisión e Impresión de Recibos en Lote**.

---

## Etapa 4 — Revisión e Impresión de Recibos en Lote
- [x] Pruebas unitarias de ajustes auditados, desglose de billetes, PDF media carta, ESC/POS y recuperación ante atasco (16/16 pruebas aprobadas)
- [x] Pantalla dividida: lista filtrable por sucursal/esquema con navegación por flechas (`↑`/`↓`), vista previa viva y ajustes auditados con motivo obligatorio (Candado 4)
- [x] Generación de PDF en lote formato media carta (2 recibos por hoja Carta) para impresoras normales con apertura directa y descarga `.pdf`
- [x] Impresión térmica directa 80 mm ESC/POS vía `winspool.drv` (compatible Epson TM-T200) y recuperación exacta de lote ante atasco de papel
- [x] Hoja resumen de efectivo por sucursal con desglose de billetes/monedas por sobre y exportación a PDF
- [x] `cargo check`, `cargo test`, `npm run build` y `git commit` de Etapa 4

### Decisiones técnicas (Etapa 4)
- **Generador PDF 1.4 nativo en Rust:** [pdf_recibos.rs](file:///d:/ARIS/Documents/12.-%20RH/src-tauri/src/domain/pdf_recibos.rs) genera documentos PDF 1.4 Carta (`612×792 pt`, 2 recibos media carta por hoja con línea de corte y codificación WinAnsi) y hojas de efectivo sin dependencias externas de renderizado.
- **Desglose de billetes por sobre individual:** `obtener_resumen_efectivo_sucursales` en [impresion.rs](file:///d:/ARIS/Documents/12.-%20RH/src-tauri/src/domain/impresion.rs) calcula las piezas de billetes/monedas para cada sobre en efectivo y suma esos conteos por sucursal y total global para garantizar que alcancen las denominaciones pequeñas al embolsar.
- **Impresión RAW en Windows y recuperación por orden:** [escpos.rs](file:///d:/ARIS/Documents/12.-%20RH/src-tauri/src/domain/escpos.rs) envía comandos CP1252 + corte parcial (`GS V 66 3`) por `winspool.drv`; `impresion_lotes` / `impresion_items` registran cada recibo impreso y permiten reportar atasco y reanudar desde cualquier orden `#k` tanto en ESC/POS como en PDF.
- **Siguiente paso:** Esperar confirmación explícita del usuario para iniciar la **Etapa 5 — Reportes, Analítica y Seguridad**.

---

## Etapa 5 — Reportes, Analítica y Seguridad
- [x] Exportación a Excel con fórmulas dinámicas usando `rust_xlsxwriter` (`Nomina_Detalle` con `=F-G` y `=SUM`, `Resumen_Sucursales` con `=COUNTIF` y `=SUMIF`, `Bitacora_Audit`)
- [x] Tablero de analítica local 100% offline en enteros exactos (costo por sucursal, ausentismo, rotación de personal, cartera de préstamos y evolución histórica)
- [x] Control de acceso local con usuarios/roles (`ADMIN`, `NOMINA`, `CONSULTA`), hashing PBKDF2-HMAC-SHA256, enmascaramiento de CURP/RFC/NSS/CLABE para `CONSULTA` y respaldo cifrado local `AES-256-GCM` (`.rhbak`)
- [x] `cargo check`, `cargo test` (17/17 aprobadas), `npm run build`, `cargo build` y `git commit` de Etapa 5

### Decisiones técnicas (Etapa 5)
- **Excel con fórmulas y verificación cruzada:** [reportes.rs](file:///d:/ARIS/Documents/12.-%20RH/src-tauri/src/domain/reportes.rs) exporta libros `.xlsx` mediante `rust_xlsxwriter` con fórmulas reales (`=F{row}-G{row}`, `=SUM`, `=COUNTIF`, `=SUMIF`) y la prueba unitaria valida las hojas resultantes con `calamine`.
- **Seguridad y cifrado local offline:** [seguridad.rs](file:///d:/ARIS/Documents/12.-%20RH/src-tauri/src/domain/seguridad.rs) implementa PBKDF2-HMAC-SHA256 (100,000 iteraciones con sal aleatoria de 16 bytes) para contraseñas, verificación en tiempo constante, control de roles en [commands.rs](file:///d:/ARIS/Documents/12.-%20RH/src-tauri/src/commands.rs) y cifrado autenticado `AES-256-GCM` para respaldos `.rhbak`.
- **Estado del proyecto:** Todas las etapas (0 a 5) completadas y verificadas. Listo para uso en Windows o empaquetado de instalador con `npm run tauri build`.

---

## Rediseño Visual 2026 (Dark Precision)
- [x] **Fase 1 — Layout General y Dashboard Bento:**
  - Verificado Tailwind CSS v4 (`@tailwindcss/vite` + `@import "tailwindcss"` + `@theme` en [index.css](file:///d:/ARIS/Documents/12.-%20RH/src/index.css), sin `tailwind.config.js`).
  - Instalados `lucide-react ^1.87.0` y `recharts ^3.11.3` compatibles con React 19.
  - Reescritos [App.tsx](file:///d:/ARIS/Documents/12.-%20RH/src/App.tsx), [primitives.tsx](file:///d:/ARIS/Documents/12.-%20RH/src/components/ui/primitives.tsx), [SlideDrawer.tsx](file:///d:/ARIS/Documents/12.-%20RH/src/components/ui/SlideDrawer.tsx), [CommandPalette.tsx](file:///d:/ARIS/Documents/12.-%20RH/src/components/ui/CommandPalette.tsx) (`Ctrl+K`) y [DashboardView.tsx](file:///d:/ARIS/Documents/12.-%20RH/src/components/DashboardView.tsx) (4 KPIs, barras apiladas Efectivo vs. Tarjeta, tendencia de costo, progreso de revisión/impresión, alertas accionables con Drawer y modo vista previa demo).
  - Validado `npm run build`, `cargo check` y `cargo test` (17/17 aprobadas) sin modificar `src-tauri/`.
- [x] **Fase 2 — Revisión e Impresión de Recibos en Lote (`RecibosImpresionView` y `ResumenEfectivoPanel`):**
  - Reconstruidos [RecibosImpresionView.tsx](file:///d:/ARIS/Documents/12.-%20RH/src/components/RecibosImpresionView.tsx) y [ResumenEfectivoPanel.tsx](file:///d:/ARIS/Documents/12.-%20RH/src/components/ResumenEfectivoPanel.tsx) con el sistema visual Dark Precision (`#09090B`/`#111114`/`#18181B`, `border-white/10`, acento único `indigo-500`, `tabular-nums`, iconos `lucide-react` y `StatusBadge` con punto indicador).
  - Añadidas barras de progreso superiores (*X de Y recibos revisados* y *A de B impresos en lote*), vista dividida con 4 tarjetas KPI de resumen del empleado y formulario de ajuste auditado (Candado 4) en `SlideDrawer`.
  - Validado `npm run build`, `cargo check --all-targets` y `cargo test` (17/17 aprobadas) sin tocar `src-tauri/`.
- [x] **Fase 3 — Pre-nómina y Auditor de Contadora (`PrenominaView` y `AuditorExcelView`):**
  - Reconstruidos [PrenominaView.tsx](file:///d:/ARIS/Documents/12.-%20RH/src/components/PrenominaView.tsx) y [AuditorExcelView.tsx](file:///d:/ARIS/Documents/12.-%20RH/src/components/AuditorExcelView.tsx) con Dark Precision 2026 (`#09090B`/`#111114`/`#18181B`, `border-white/10`, acento `indigo-500`, `tabular-nums`, iconos `lucide-react` y `StatusBadge`).
  - Movido el desglose matemático de recibos en `PrenominaView` a `SlideDrawer` para dar amplitud a las tablas de recibos y alertas; agregadas métricas KPI de coincidencia y filas analizadas en `AuditorExcelView`.
  - Validado `npm run build`, `cargo check --all-targets` y `cargo test` (17/17 aprobadas) sin tocar `src-tauri/`.
- [x] **Fase 4 — Préstamos y Vales (`PrestamosView`):**
  - Reconstruido [PrestamosView.tsx](file:///d:/ARIS/Documents/12.-%20RH/src/components/PrestamosView.tsx) con Dark Precision 2026 (`#111114`/`#18181B`, `border-white/10`, acento `indigo-500`, `tabular-nums`, iconos `lucide-react` y `StatusBadge`).
  - Añadidas barras KPI de cartera filtrada, barra de progreso visual de saldo pagado vs. pendiente dentro de cada fila del catálogo de préstamos, y formulario de creación en `SlideDrawer` (`Ctrl+N`).
  - Validado `npm run build`, `cargo check --all-targets` y `cargo test` (17/17 aprobadas) sin tocar `src-tauri/`.
- [x] **Fase 5 — Empleados, Incidencias, Sucursales, Reportes y Seguridad (`EmpleadosView`, `IncidenciasView`, `SucursalesView`, `AnaliticaReportesView`, `SeguridadView`, `SistemaView`):**
  - Reconstruidas todas las vistas restantes con Dark Precision 2026 (`#09090B`/`#111114`/`#18181B`, `border-white/10`, acento único `indigo-500`, `tabular-nums`, iconos `lucide-react` y `StatusBadge` con punto indicador).
  - Incorporados `SlideDrawer` para creación de periodos en `IncidenciasView`, actualización completa de [NuevoEmpleadoModal.tsx](file:///d:/ARIS/Documents/12.-%20RH/src/components/NuevoEmpleadoModal.tsx), [AnaliticaReportesView.tsx](file:///d:/ARIS/Documents/12.-%20RH/src/components/AnaliticaReportesView.tsx) y [SistemaView.tsx](file:///d:/ARIS/Documents/12.-%20RH/src/components/SistemaView.tsx).
  - Validado `npm run build`, `cargo check --all-targets` y `cargo test` (17/17 aprobadas) sin modificar `src-tauri/`.
