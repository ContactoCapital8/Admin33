import { useEffect, useRef, useState } from "react";
import { api } from "../api/nucleo";
import type { Sucursal } from "../types/nucleo";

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
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const codigoRef = useRef<HTMLInputElement>(null);

  const resetForm = () => {
    setEditId(null);
    setCodigo("");
    setNombre("");
    setDireccion("");
    setActiva(true);
    setError(null);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key.toLowerCase() === "n") {
        e.preventDefault();
        resetForm();
        codigoRef.current?.focus();
      } else if (e.key === "Escape" && editId !== null) {
        e.preventDefault();
        resetForm();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editId]);

  const handleSelectEdit = (s: Sucursal) => {
    setEditId(s.id);
    setCodigo(s.codigo);
    setNombre(s.nombre);
    setDireccion(s.direccion);
    setActiva(s.activa);
    setError(null);
    setMsg(null);
    setTimeout(() => codigoRef.current?.focus(), 0);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setMsg(null);
    try {
      if (editId === null) {
        await api.crearSucursal({ codigo, nombre, direccion });
        setMsg(`Sucursal "${nombre.trim()}" creada.`);
      } else {
        await api.actualizarSucursal({ id: editId, codigo, nombre, direccion, activa });
        setMsg(`Sucursal "${nombre.trim()}" actualizada.`);
      }
      resetForm();
      await onRefresh();
    } catch (err) {
      setError(typeof err === "string" ? err : JSON.stringify(err));
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActiva = async (s: Sucursal) => {
    setError(null);
    setMsg(null);
    try {
      await api.actualizarSucursal({
        id: s.id,
        codigo: s.codigo,
        nombre: s.nombre,
        direccion: s.direccion,
        activa: !s.activa,
      });
      await onRefresh();
      setMsg(`Sucursal "${s.nombre}" marcada como ${!s.activa ? "activa" : "inactiva"}.`);
    } catch (err) {
      setError(typeof err === "string" ? err : JSON.stringify(err));
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <section className="lg:col-span-7 rounded-lg border border-zinc-800 bg-zinc-900/60 overflow-hidden">
        <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">Catálogo de Sucursales</h2>
            <p className="text-xs text-zinc-400">
              {sucursales.length} registrada(s) · Haz clic en una fila para editar
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              resetForm();
              codigoRef.current?.focus();
            }}
            className="px-3 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-xs font-medium text-zinc-100"
          >
            + Nueva (Ctrl+N)
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-zinc-950/70 text-xs uppercase text-zinc-400 border-b border-zinc-800">
              <tr>
                <th className="px-4 py-2.5">Código</th>
                <th className="px-4 py-2.5">Nombre</th>
                <th className="px-4 py-2.5">Activos</th>
                <th className="px-4 py-2.5">Estado</th>
                <th className="px-4 py-2.5 text-right">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/70">
              {sucursales.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-zinc-500 text-sm">
                    No hay sucursales registradas. Crea la primera en el panel derecho.
                  </td>
                </tr>
              ) : (
                sucursales.map((s) => (
                  <tr
                    key={s.id}
                    onClick={() => handleSelectEdit(s)}
                    className={`cursor-pointer transition ${
                      editId === s.id ? "bg-emerald-500/10" : "hover:bg-zinc-800/50"
                    }`}
                  >
                    <td className="px-4 py-2.5 font-mono text-xs text-emerald-300">{s.codigo}</td>
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-zinc-100">{s.nombre}</div>
                      {s.direccion && <div className="text-xs text-zinc-400">{s.direccion}</div>}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs text-zinc-300">
                      {s.empleados_activos}
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`text-xs font-mono px-2 py-0.5 rounded border ${
                          s.activa
                            ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                            : "bg-zinc-800 text-zinc-400 border-zinc-700"
                        }`}
                      >
                        {s.activa ? "ACTIVA" : "INACTIVA"}
                      </span>
                    </td>
                    <td
                      className="px-4 py-2.5 text-right"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => void handleToggleActiva(s)}
                        className="text-xs px-2.5 py-1 rounded border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-zinc-200"
                      >
                        {s.activa ? "Desactivar" : "Reactivar"}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="lg:col-span-5 rounded-lg border border-zinc-800 bg-zinc-900/60 p-5 space-y-4 h-fit">
        <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
          <h3 className="text-sm font-semibold text-zinc-100">
            {editId === null ? "Nueva Sucursal" : "Editar Sucursal"}
          </h3>
          {editId !== null && (
            <button
              type="button"
              onClick={resetForm}
              className="text-xs text-zinc-400 hover:text-zinc-200"
            >
              Cancelar (Esc)
            </button>
          )}
        </div>

        {error && (
          <div className="rounded border border-red-500/40 bg-red-950/50 p-3 text-xs text-red-200">
            {error}
          </div>
        )}
        {msg && (
          <div className="rounded border border-emerald-500/40 bg-emerald-950/40 p-3 text-xs text-emerald-200">
            {msg}
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
          <div>
            <label className="block text-xs text-zinc-400 mb-1">Código *</label>
            <input
              ref={codigoRef}
              type="text"
              required
              value={codigo}
              onChange={(e) => setCodigo(e.target.value)}
              placeholder="Ej. SUC-01"
              className="w-full rounded bg-zinc-950 border border-zinc-700 px-3 py-2 text-sm text-zinc-100 font-mono uppercase focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div>
            <label className="block text-xs text-zinc-400 mb-1">Nombre de Sucursal *</label>
            <input
              type="text"
              required
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              placeholder="Ej. Matriz Centro"
              className="w-full rounded bg-zinc-950 border border-zinc-700 px-3 py-2 text-sm text-zinc-100 focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div>
            <label className="block text-xs text-zinc-400 mb-1">Dirección</label>
            <input
              type="text"
              value={direccion}
              onChange={(e) => setDireccion(e.target.value)}
              placeholder="Calle, número, colonia"
              className="w-full rounded bg-zinc-950 border border-zinc-700 px-3 py-2 text-sm text-zinc-100 focus:outline-none focus:border-emerald-500"
            />
          </div>

          {editId !== null && (
            <label className="flex items-center gap-2 text-xs text-zinc-300 pt-1">
              <input
                type="checkbox"
                checked={activa}
                onChange={(e) => setActiva(e.target.checked)}
                className="rounded border-zinc-700 bg-zinc-950 text-emerald-500"
              />
              Sucursal activa
            </label>
          )}

          <div className="pt-2 flex items-center gap-2">
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded bg-emerald-600 hover:bg-emerald-500 text-zinc-950 text-sm font-semibold transition disabled:opacity-50"
            >
              {saving ? "Guardando..." : editId === null ? "Registrar Sucursal" : "Guardar Cambios"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
