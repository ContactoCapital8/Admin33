import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Database,
  KeyRound,
  Lock,
  Shield,
  UserPlus,
} from "lucide-react";
import { apiEtapa5 } from "../api/etapa5";
import type {
  RespaldoCifradoInfo,
  RolUsuario,
  SesionActual,
  UsuarioLocal,
} from "../types/etapa5";
import { SistemaView } from "./SistemaView";
import { ConfirmDialog } from "./ui/ConfirmDialog";
import {
  btnClass,
  cardClass,
  inputClass,
  selectClass,
  StatusBadge,
} from "./ui/primitives";
import { useToast } from "./ui/ToastContext";

interface Props {
  sesion: SesionActual | null;
  onSesionChange: (s: SesionActual) => void;
}

const BAK_HISTORY_KEY = "rh_bak_history_paths";

function loadBakHistory(): string[] {
  try {
    const raw = localStorage.getItem(BAK_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function SeguridadView({ sesion, onSesionChange }: Props) {
  const [subTab, setSubTab] = useState<"ACCESO" | "SQLITE">("ACCESO");
  const [usuarios, setUsuarios] = useState<UsuarioLocal[]>([]);
  const [username, setUsername] = useState("");
  const [nombre, setNombre] = useState("");
  const [rol, setRol] = useState<RolUsuario>(
    sesion?.usuarios_configurados ? "NOMINA" : "ADMIN"
  );
  const [password, setPassword] = useState("");

  const [passCifrado, setPassCifrado] = useState("");
  const [bakHistory, setBakHistory] = useState<string[]>(() => loadBakHistory());
  const [rutaVerificar, setRutaVerificar] = useState<string>(() => loadBakHistory()[0] ?? "");
  const [respaldoInfo, setRespaldoInfo] = useState<RespaldoCifradoInfo | null>(null);
  const [verificacionMsg, setVerificacionMsg] = useState<string | null>(null);

  const [toggleTarget, setToggleTarget] = useState<UsuarioLocal | null>(null);
  const [busy, setBusy] = useState(false);

  const { notifyError, notifySuccess } = useToast();

  const esAdmin = !sesion?.usuarios_configurados || sesion?.usuario?.rol === "ADMIN";

  const cargarUsuarios = useCallback(async () => {
    if (!sesion?.usuarios_configurados || sesion?.usuario?.rol !== "ADMIN") {
      setUsuarios([]);
      return;
    }
    try {
      const list = await apiEtapa5.listarUsuariosLocales();
      setUsuarios(list);
    } catch (err) {
      notifyError(err);
    }
  }, [sesion, notifyError]);

  useEffect(() => {
    void cargarUsuarios();
  }, [cargarUsuarios]);

  const handleCrearUsuario = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const eraPrimero = !sesion?.usuarios_configurados;
      const u = await apiEtapa5.crearUsuarioLocal({
        username,
        nombre_completo: nombre,
        rol: eraPrimero ? "ADMIN" : rol,
        password,
      });
      if (eraPrimero) {
        const nuevaSes = await apiEtapa5.iniciarSesionLocal(username, password);
        onSesionChange(nuevaSes);
        notifySuccess(`Administrador inicial '${u.username}' activado con sesión iniciada.`);
      } else {
        notifySuccess(`Usuario '${u.username}' (${u.rol}) creado.`);
      }
      setUsername("");
      setNombre("");
      setPassword("");
      await cargarUsuarios();
    } catch (err) {
      notifyError(err);
    } finally {
      setBusy(false);
    }
  };

  const ejecutarToggleUsuario = async (u: UsuarioLocal) => {
    setBusy(true);
    try {
      await apiEtapa5.cambiarEstadoUsuario(u.id, !u.activo);
      setToggleTarget(null);
      notifySuccess(`Usuario '${u.username}' ${!u.activo ? "reactivado" : "desactivado"}.`);
      await cargarUsuarios();
    } catch (err) {
      notifyError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleExportarCifrado = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setVerificacionMsg(null);
    try {
      const info = await apiEtapa5.exportarRespaldoCifrado(passCifrado);
      setRespaldoInfo(info);
      setRutaVerificar(info.ruta_archivo);
      const updated = [info.ruta_archivo, ...bakHistory.filter((p) => p !== info.ruta_archivo)].slice(
        0,
        10
      );
      setBakHistory(updated);
      try {
        localStorage.setItem(BAK_HISTORY_KEY, JSON.stringify(updated));
      } catch {
        // ignore storage quota errors
      }
      notifySuccess("Respaldo cifrado AES-256-GCM (.rhbak) generado en disco.");
    } catch (err) {
      notifyError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleVerificarCifrado = async () => {
    if (!rutaVerificar.trim()) {
      notifyError("Selecciona o pega la ruta de un archivo .rhbak.");
      return;
    }
    try {
      const bytes = await apiEtapa5.verificarRespaldoCifrado(rutaVerificar.trim(), passCifrado);
      const msg = `Verificación exitosa: firma AES-256-GCM válida y cabecera SQLite íntegra (${bytes} bytes).`;
      setVerificacionMsg(msg);
      notifySuccess(msg);
    } catch (err) {
      setVerificacionMsg(null);
      notifyError(err);
    }
  };

  return (
    <div className="space-y-4 max-w-5xl">
      <div className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-[#F2FAF5] border border-emerald-950/10 dark:bg-[#111114] dark:border-white/10 p-1">
        <button
          type="button"
          onClick={() => setSubTab("ACCESO")}
          className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
            subTab === "ACCESO"
              ? "bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-xs dark:bg-none dark:bg-indigo-500 dark:shadow-none"
              : "text-[#52635B] hover:text-[#0F1F18] hover:bg-white/70 dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA] dark:hover:bg-[#18181B]"
          }`}
        >
          <Shield className="w-3.5 h-3.5" />
          Control de Acceso, Roles y Cifrado (.rhbak)
        </button>
        <button
          type="button"
          onClick={() => setSubTab("SQLITE")}
          className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
            subTab === "SQLITE"
              ? "bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-xs dark:bg-none dark:bg-indigo-500 dark:shadow-none"
              : "text-[#52635B] hover:text-[#0F1F18] hover:bg-white/70 dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA] dark:hover:bg-[#18181B]"
          }`}
        >
          <Database className="w-3.5 h-3.5" />
          Diagnóstico SQLite WAL y Respaldos
        </button>
      </div>

      {subTab === "SQLITE" ? (
        <SistemaView />
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div className={`${cardClass("p-3.5")} space-y-1.5`}>
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#0F1F18] dark:text-[#FAFAFA]">ADMIN</span>
                <StatusBadge tone="emerald">Control Total</StatusBadge>
              </div>
              <p className="text-[#52635B] dark:text-[#A1A1AA]">
                Crea/desactiva usuarios, genera respaldos manuales o cifrados{" "}
                <code className="text-[#0F1F18] dark:text-[#FAFAFA]">.rhbak</code> y opera todos los
                módulos sin restricciones.
              </p>
            </div>
            <div className={`${cardClass("p-3.5")} space-y-1.5`}>
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#0F1F18] dark:text-[#FAFAFA]">NOMINA</span>
                <StatusBadge tone="indigo">Operación RH</StatusBadge>
              </div>
              <p className="text-[#52635B] dark:text-[#A1A1AA]">
                Gestiona empleados, salarios, incidencias, préstamos, cálculo/cierre de nómina,
                auditoría Excel e impresión en lote.
              </p>
            </div>
            <div className={`${cardClass("p-3.5")} space-y-1.5`}>
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#0F1F18] dark:text-[#FAFAFA]">CONSULTA</span>
                <StatusBadge tone="amber">Solo Lectura</StatusBadge>
              </div>
              <p className="text-[#52635B] dark:text-[#A1A1AA]">
                Consulta recibos, analítica y exporta Excel; recibe{" "}
                <code className="text-[#0F1F18] dark:text-[#FAFAFA]">CURP / RFC / NSS / CLABE</code>{" "}
                enmascarados.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            <section className={`${cardClass("p-4")} lg:col-span-7 space-y-4`}>
              <div className="flex items-start gap-2.5">
                <div className="h-8 w-8 rounded-lg bg-[#F2FAF5] border border-emerald-950/10 dark:bg-[#18181B] dark:border-white/10 flex items-center justify-center text-emerald-600 dark:text-indigo-400 shrink-0">
                  <KeyRound className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-[#0F1F18] dark:text-[#FAFAFA]">
                    Usuarios Locales (PBKDF2-HMAC-SHA256)
                  </h3>
                  <p className="text-xs text-[#52635B] dark:text-[#A1A1AA] mt-0.5">
                    {sesion?.usuarios_configurados
                      ? "Control de acceso activo."
                      : "Sin usuarios registrados aún. Crea el primer usuario ADMIN para activar bloqueo por contraseña."}
                  </p>
                </div>
              </div>

              {esAdmin && (
                <form
                  onSubmit={(e) => void handleCrearUsuario(e)}
                  className="space-y-3 border-t border-emerald-950/10 dark:border-white/10 pt-3.5"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                      type="text"
                      required
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="Usuario (ej. admin, rh1)"
                      className={inputClass("w-full font-mono text-xs")}
                    />
                    <input
                      type="text"
                      required
                      value={nombre}
                      onChange={(e) => setNombre(e.target.value)}
                      placeholder="Nombre completo"
                      className={inputClass("w-full")}
                    />
                    <select
                      value={sesion?.usuarios_configurados ? rol : "ADMIN"}
                      disabled={!sesion?.usuarios_configurados}
                      onChange={(e) => setRol(e.target.value as RolUsuario)}
                      className={`${selectClass("font-mono text-xs")} w-full`}
                    >
                      <option value="ADMIN">ADMIN</option>
                      <option value="NOMINA">NOMINA</option>
                      <option value="CONSULTA">CONSULTA</option>
                    </select>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Contraseña (mín. 6 caracteres)"
                      className={inputClass("w-full")}
                    />
                  </div>
                  <button type="submit" disabled={busy} className={btnClass("primary")}>
                    <UserPlus className="w-4 h-4" />
                    {sesion?.usuarios_configurados ? "Crear Usuario Local" : "Activar Primer ADMIN"}
                  </button>
                </form>
              )}

              {usuarios.length > 0 && (
                <div className="overflow-x-auto rounded-lg border border-emerald-950/10 dark:border-white/10">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-emerald-50/90 dark:bg-[#09090B] text-[#52635B] dark:text-[#A1A1AA] uppercase border-b border-emerald-950/10 dark:border-white/10 text-[11px] tracking-wider">
                      <tr>
                        <th className="px-3.5 py-2.5">Usuario</th>
                        <th className="px-3.5 py-2.5">Nombre</th>
                        <th className="px-3.5 py-2.5">Rol</th>
                        <th className="px-3.5 py-2.5 text-right">Estado</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-emerald-950/[0.06] dark:divide-white/5">
                      {usuarios.map((u) => (
                        <tr key={u.id} className="hover:bg-emerald-50/40 dark:hover:bg-[#18181B]/60">
                          <td className="px-3.5 py-2.5 font-mono text-emerald-700 dark:text-indigo-400">
                            {u.username}
                          </td>
                          <td className="px-3.5 py-2.5 text-[#0F1F18] dark:text-[#FAFAFA]">
                            {u.nombre_completo}
                          </td>
                          <td className="px-3.5 py-2.5">
                            <StatusBadge
                              tone={
                                u.rol === "ADMIN"
                                  ? "emerald"
                                  : u.rol === "NOMINA"
                                  ? "indigo"
                                  : "amber"
                              }
                            >
                              {u.rol}
                            </StatusBadge>
                          </td>
                          <td className="px-3.5 py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() => setToggleTarget(u)}
                              className={btnClass("secondary", "sm")}
                            >
                              {u.activo ? "ACTIVO · Desactivar" : "INACTIVO · Reactivar"}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className={`${cardClass("p-4")} lg:col-span-5 space-y-4`}>
              <div className="flex items-start gap-2.5">
                <div className="h-8 w-8 rounded-lg bg-[#F2FAF5] border border-emerald-950/10 dark:bg-[#18181B] dark:border-white/10 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shrink-0">
                  <Lock className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-[#0F1F18] dark:text-[#FAFAFA]">
                    Respaldo Cifrado Local (AES-256-GCM)
                  </h3>
                  <p className="text-xs text-[#52635B] dark:text-[#A1A1AA] mt-0.5">
                    Protege toda la base SQLite con cifrado autenticado para resguardo externo.
                  </p>
                </div>
              </div>

              <form onSubmit={(e) => void handleExportarCifrado(e)} className="space-y-3">
                <input
                  type="password"
                  required
                  minLength={8}
                  value={passCifrado}
                  onChange={(e) => setPassCifrado(e.target.value)}
                  placeholder="Clave de cifrado (mín. 8 caracteres)"
                  className={inputClass("w-full")}
                />
                <button
                  type="submit"
                  disabled={busy || !esAdmin}
                  className={`${btnClass("secondary")} w-full`}
                >
                  <Lock className="w-4 h-4" />
                  Exportar Respaldo Cifrado (.rhbak)
                </button>
              </form>

              {(respaldoInfo || bakHistory.length > 0) && (
                <div className="rounded-lg border border-emerald-950/10 bg-[#F2FAF5]/80 dark:border-white/10 dark:bg-[#18181B] p-3.5 text-xs space-y-3">
                  {respaldoInfo && (
                    <div className="text-[#52635B] dark:text-[#A1A1AA] tabular-nums">
                      Último exportado:{" "}
                      <span className="font-mono text-[#0F1F18] dark:text-[#FAFAFA]">
                        {respaldoInfo.bytes_totales}
                      </span>{" "}
                      bytes
                    </div>
                  )}

                  {bakHistory.length > 0 && (
                    <div className="space-y-1.5">
                      <label className="block text-[11px] text-[#52635B] dark:text-[#A1A1AA]">
                        Seleccionar respaldo .rhbak reciente a verificar
                      </label>
                      <select
                        value={rutaVerificar}
                        onChange={(e) => setRutaVerificar(e.target.value)}
                        className={`${selectClass("font-mono text-[11px]")} w-full`}
                      >
                        {bakHistory.map((p) => (
                          <option key={p} value={p}>
                            {p}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={!esAdmin || passCifrado.length < 8 || !rutaVerificar}
                    onClick={() => void handleVerificarCifrado()}
                    className={`${btnClass("primary", "sm")} w-full`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Verificar Descifrado e Integridad
                  </button>
                  {verificacionMsg && (
                    <p className="text-emerald-700 dark:text-emerald-300 text-xs">
                      {verificacionMsg}
                    </p>
                  )}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={toggleTarget !== null}
        title={
          toggleTarget?.activo
            ? `Desactivar usuario '${toggleTarget.username}'`
            : `Reactivar usuario '${toggleTarget?.username ?? ""}'`
        }
        tone={toggleTarget?.activo ? "warning" : "primary"}
        confirmLabel={toggleTarget?.activo ? "Sí, desactivar" : "Reactivar"}
        busy={busy}
        description={
          toggleTarget?.activo
            ? "El usuario no podrá iniciar sesión hasta ser reactivado por un administrador."
            : "El usuario recuperará su acceso con su rol asignado."
        }
        onCancel={() => setToggleTarget(null)}
        onConfirm={() => {
          if (toggleTarget) return ejecutarToggleUsuario(toggleTarget);
        }}
      />
    </div>
  );
}
