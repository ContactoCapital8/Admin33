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
- [ ] Pruebas unitarias en Rust para validación de sucursales, historial salarial por vigencia, esquemas de pago y propagación de baja
- [ ] CRUD de sucursales
- [ ] CRUD de empleados con esquema de pago (`EFECTIVO`, `TARJETA`, `MIXTO`)
- [ ] Gestión de historial salarial con `fecha_inicio` / `fecha_fin` sin alterar periodos pasados
- [ ] Flujo de baja con propagación (cierre de `conceptos_recurrentes` futuros y congelamiento de saldo de préstamos)
- [ ] Interfaz React oscura de alto contraste con navegación por teclado para Etapa 1
- [ ] `cargo check`, `cargo test` y `git commit` de Etapa 1

---

## Etapa 2 — Incidencias y Préstamos
- [ ] Pruebas unitarias en Rust de cálculo de incidencias, parser de pegado desde Excel y aritmética exacta de préstamos/abonos
- [ ] Registro ágil de incidencias (faltas, retardos, permisos, horas extra, bonos, descuentos) y pegado de tablas (`Ctrl+V`)
- [ ] Módulo de préstamos y vales: alta, abono periódico automático, pausa de abono y estado de cuenta
- [ ] Interfaz React correspondiente y validación completa
- [ ] `cargo check`, `cargo test` y `git commit` de Etapa 2

---

## Etapa 3 — Motor de Pre-nómina y Auditor de Contadora
- [ ] Pruebas unitarias exhaustivas en `cargo test` en centavos exactos (efectivo, tarjeta, mixto, faltas, abonos, cero pagos dobles, alertas)
- [ ] Motor determinista de cálculo de pre-nómina y transición `BORRADOR` -> `CERRADO`
- [ ] Sistema de alertas matemáticas (cero asistencias, variación > 20%, descuentos > salario)
- [ ] Módulo Comparador de Excel de Contadora (`calamine` + `Ctrl+V`)
- [ ] Interfaz React de pre-nómina, alertas y auditor de contadora
- [ ] `cargo check`, `cargo test` y `git commit` de Etapa 3

---

## Etapa 4 — Revisión e Impresión de Recibos en Lote
- [ ] Pruebas unitarias de desglose de billetes, agrupación por sucursal/esquema y generación ESC/POS
- [ ] Pantalla dividida: lista filtrable con navegación por flechas + vista previa viva + ajustes auditados con motivo obligatorio
- [ ] Generación/impresión en lote media carta (2 recibos por hoja carta PDF)
- [ ] Impresión térmica directa 80 mm ESC/POS (compatible Epson TM-T200) y recuperación de lote ante atasco de papel
- [ ] Hoja resumen de efectivo por sucursal con desglose de billetes
- [ ] `cargo check`, `cargo test` y `git commit` de Etapa 4

---

## Etapa 5 — Reportes, Analítica y Seguridad
- [ ] Exportación a Excel con fórmulas usando `rust_xlsxwriter`
- [ ] Tablero de analítica local (costo por sucursal, ausentismo, rotación, cartera de préstamos)
- [ ] Control de acceso local con usuarios/roles y protección local de datos sensibles
- [ ] `cargo check`, `cargo test` y `git commit` de Etapa 5
