import { useEffect, useRef, useState } from "react";
import { Building2, MapPin, Pencil, Plus, Users, X } from "lucide-react";
import { api } from "../api/nucleo";
import type { Sucursal } from "../types/nucleo";
import { ConfirmDialog } from "./ui/ConfirmDialog";
import {
  btnClass,
  cardClass,
  EmptyState,
  inputClass,
  ShortcutBar,
  StatusBadge,
} from "./ui/primitives";
import { useToast } from "./ui/ToastContext";

interface Props {
  sucursales: Sucursal[];
  onRefresh: () => Promise<void>;
}

export function SucursalesView({ sucursales, onRefresh }: Props) {
  const [editId, setEditId] = useState<number | null>(null);
  const [codigo, setCodigo] = useState("");
  const [nombre, setNombre] = useState("");
  const [direccion, setDireccion] = useState("");
  const [activa, setActiva] = useState(true);
  const [saving, setSaving] = useState(false);
  const [confirmToggle, setConfirmToggle] = useState<Sucursal | null>(null);
  const [toggling, setToggling] = useState(false);

  const codigoRef = useRef<HTMLInputElement>(null);
  const { notifyError, notifySuccess } = useToast();

  const resetForm = () => {
    setEditId(null);
    setCodigo("");
    setNombre("");
    setDireccion("");
    setActiva(true);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key.toLowerCase() === "n") {
        e.preventDefault();
        resetForm();
        codigoRef.current?.focus();
      } else if (e.key === "Escape" && editId !== null && !confirmToggle) {
        e.preventDefault();
        resetForm();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editId, confirmToggle]);

  const handleSelectEdit = (s: Sucursal) => {
    setEditId(s.id);
    setCodigo(s.codigo);
    setNombre(s.nombre);
    setDireccion(s.direccion);
    setActiva(s.activa);
    setTimeout(() => codigoRef.current?.focus(), 0);
  };

  const codigoTrim = codigo.trim().toUpperCase();
  const nombreTrim = nombre.trim();
  const formValido = codigoTrim.length > 0 && nombreTrim.length > 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formValido) return;
    setSaving(true);
    try {
      if (editId === null) {
        await api.crearSucursal({ codigo: codigoTrim, nombre: nombreTrim, direccion });
        notifySuccess(`Sucursal "${nombreTrim}" creada.`);
      } else {
        await api.actualizarSucursal({
          id: editId,
          codigo: codigoTrim,
          nombre: nombreTrim,
          direccion,
          activa,
        });
        notifySuccess(`Sucursal "${nombreTrim}" actualizada.`);
      }
      resetForm();
      await onRefresh();
    } catch (err) {
      notifyError(err);
    } finally {
      setSaving(false);
    }
  };

  const ejecutarToggleActiva = async (s: Sucursal) => {
    setToggling(true);
    try {
      await api.actualizarSucursal({
        id: s.id,
        codigo: s.codigo,
        nombre: s.nombre,
        direccion: s.direccion,
        activa: !s.activa,
      });
      await onRefresh();
      notifySuccess(`Sucursal "${s.nombre}" marcada como ${!s.activa ? "activa" : "inactiva"}.`);
      setConfirmToggle(null);
    } catch (err) {
      notifyError(err);
    } finally {
      setToggling(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <section className={`${cardClass("overflow-hidden")} lg:col-span-7`}>
          <div className="px-4 py-3.5 border-b border-emerald-950/10 dark:border-white/10 bg-[#F2FAF5]/70 dark:bg-[#18181B]/60 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="h-8 w-8 rounded-lg bg-white border border-emerald-950/10 dark:bg-[#18181B] dark:border-white/10 flex items-center justify-center text-emerald-600 dark:text-indigo-400">
                <Building2 className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-[#0F1F18] dark:text-[#FAFAFA]">
                  Sucursales Registradas
                </h2>
                <p className="text-xs text-[#52635B] dark:text-[#A1A1AA] tabular-nums">
                  {sucursales.length} sucursal(es) · Haz clic en una fila para editar
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                resetForm();
                codigoRef.current?.focus();
              }}
              className={btnClass("secondary", "sm")}
            >
              <Plus className="w-3.5 h-3.5" />
              Nueva (Ctrl+N)
            </button>
          </div>

          <div className="overflow-x-auto max-h-[65vh] overflow-y-auto">
            {sucursales.length === 0 ? (
              <EmptyState
                title="Aún no hay sucursales registradas"
                description="Registra tu primera sucursal en el panel derecho (ej. Matriz Centro) para poder dar de alta empleados."
                action={
                  <button
                    type="button"
                    onClick={() => codigoRef.current?.focus()}
                    className={btnClass("primary")}
                  >
                    <Plus className="w-4 h-4" />
                    Crear primera sucursal
                  </button>
                }
              />
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-emerald-50/90 dark:bg-[#09090B] text-[11px] uppercase tracking-wider text-[#52635B] dark:text-[#A1A1AA] border-b border-emerald-950/10 dark:border-white/10 backdrop-blur">
                  <tr>
                    <th className="px-4 py-2.5">Código</th>
                    <th className="px-4 py-2.5">Nombre / Dirección</th>
                    <th className="px-4 py-2.5 text-right">Activos</th>
                    <th className="px-4 py-2.5">Estado</th>
                    <th className="px-4 py-2.5 text-right">Acción</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-emerald-950/[0.06] dark:divide-white/5">
                  {sucursales.map((s) => (
                    <tr
                      key={s.id}
                      onClick={() => handleSelectEdit(s)}
                      className={`cursor-pointer transition ${
                        editId === s.id
                          ? "bg-emerald-500/10 dark:bg-indigo-500/12"
                          : "hover:bg-emerald-50/40 dark:hover:bg-[#18181B]/70"
                      }`}
                    >
                      <td className="px-4 py-3 font-mono text-emerald-700 dark:text-indigo-400 tabular-nums">
                        {s.codigo}
                      </td>
                      <td className="px-4 py-3">
                        <div className="text-sm font-medium text-[#0F1F18] dark:text-[#FAFAFA]">
                          {s.nombre}
                        </div>
                        {s.direccion && (
                          <div className="text-xs text-[#52635B] dark:text-[#A1A1AA] flex items-center gap-1 mt-0.5">
                            <MapPin className="w-3 h-3 shrink-0" />
                            <span>{s.direccion}</span>
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right text-[#0F1F18] dark:text-[#FAFAFA] tabular-nums">
                        <span className="inline-flex items-center gap-1">
                          <Users className="w-3 h-3 text-[#52635B] dark:text-[#A1A1AA]" />
                          {s.empleados_activos}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge tone={s.activa ? "emerald" : "neutral"}>
                          {s.activa ? "ACTIVA" : "INACTIVA"}
                        </StatusBadge>
                      </td>
                      <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => {
                            if (s.activa) {
                              setConfirmToggle(s);
                            } else {
                              void ejecutarToggleActiva(s);
                            }
                          }}
                          className={btnClass("secondary", "sm")}
                        >
                          {s.activa ? "Desactivar" : "Reactivar"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>

        <section
          className={`lg:col-span-5 ${cardClass("p-5")} space-y-4 transition ${
            editId !== null ? "border-emerald-500/40 dark:border-indigo-500/40" : ""
          }`}
        >
          <div className="flex items-center justify-between border-b border-emerald-950/10 dark:border-white/10 pb-3">
            <div className="flex items-center gap-2">
              {editId !== null ? (
                <Pencil className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              ) : (
                <Plus className="w-4 h-4 text-emerald-600 dark:text-indigo-400" />
              )}
              <h3 className="text-sm font-semibold text-[#0F1F18] dark:text-[#FAFAFA]">
                {editId === null ? "Nueva Sucursal" : "Editar Sucursal"}
              </h3>
              {editId !== null && (
                <StatusBadge tone="amber">{codigoTrim || `#${editId}`}</StatusBadge>
              )}
            </div>
            {editId !== null && (
              <button type="button" onClick={resetForm} className={btnClass("ghost", "sm")}>
                <X className="w-3.5 h-3.5" />
                Cancelar (Esc)
              </button>
            )}
          </div>

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#0F1F18] dark:text-[#FAFAFA]">
                Código *
              </label>
              <input
                ref={codigoRef}
                type="text"
                required
                value={codigo}
                onChange={(e) => setCodigo(e.target.value)}
                placeholder="Ej. SUC-01"
                className={inputClass("w-full font-mono uppercase")}
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#0F1F18] dark:text-[#FAFAFA]">
                Nombre de Sucursal *
              </label>
              <input
                type="text"
                required
                value={nombre}
                onChange={(e) => setNombre(e.target.value)}
                placeholder="Ej. Matriz Centro"
                className={inputClass("w-full")}
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#0F1F18] dark:text-[#FAFAFA]">
                Dirección
              </label>
              <input
                type="text"
                value={direccion}
                onChange={(e) => setDireccion(e.target.value)}
                placeholder="Calle, número, colonia"
                className={inputClass("w-full")}
              />
            </div>

            {editId !== null && (
              <label className="flex items-center gap-2 text-xs text-[#0F1F18] dark:text-[#FAFAFA] pt-1">
                <input
                  type="checkbox"
                  checked={activa}
                  onChange={(e) => setActiva(e.target.checked)}
                  className="rounded border-emerald-950/20 bg-white text-emerald-600 dark:border-white/20 dark:bg-[#18181B] dark:text-indigo-500"
                />
                Sucursal activa
              </label>
            )}

            <div className="pt-2 flex items-center gap-2">
              <button
                type="submit"
                disabled={saving || !formValido}
                className={btnClass(editId === null ? "primary" : "warning")}
              >
                {saving
                  ? "Guardando..."
                  : editId === null
                  ? "Registrar Sucursal"
                  : "Guardar Cambios"}
              </button>
            </div>
          </form>
        </section>
      </div>

      <ShortcutBar
        items={[
          { key: "Ctrl+N", label: "Nueva sucursal" },
          { key: "Enter", label: "Guardar" },
          { key: "Esc", label: "Cancelar edición" },
        ]}
      />

      <ConfirmDialog
        open={confirmToggle !== null}
        title={`Desactivar sucursal ${confirmToggle?.codigo ?? ""}`}
        tone="warning"
        confirmLabel="Sí, desactivar"
        busy={toggling}
        description={
          <p>
            ¿Seguro que deseas desactivar <strong>{confirmToggle?.nombre}</strong>? No podrás asignar
            nuevos empleados a esta sucursal hasta reactivarla.
            {confirmToggle && confirmToggle.empleados_activos > 0 && (
              <span className="block mt-2 text-amber-700 dark:text-amber-300 tabular-nums">
                Nota: actualmente tiene {confirmToggle.empleados_activos} empleado(s) activo(s).
              </span>
            )}
          </p>
        }
        onCancel={() => setConfirmToggle(null)}
        onConfirm={() => {
          if (confirmToggle) return ejecutarToggleActiva(confirmToggle);
        }}
      />
    </div>
  );
}
