import { useCallback, useEffect, useState } from "react";
import { apiEtapa5 } from "../api/etapa5";
import type {
  RespaldoCifradoInfo,
  RolUsuario,
  SesionActual,
  UsuarioLocal,
} from "../types/etapa5";

interface Props {
  sesion: SesionActual | null;
  onSesionChange: (s: SesionActual) => void;
}

export function SeguridadView({ sesion, onSesionChange }: Props) {
  const [usuarios, setUsuarios] = useState<UsuarioLocal[]>([]);
  const [username, setUsername] = useState("");
  const [nombre, setNombre] = useState("");
  const [rol, setRol] = useState<RolUsuario>(
    sesion?.usuarios_configurados ? "NOMINA" : "ADMIN"
  );
  const [password, setPassword] = useState("");

  // Respaldo cifrado AES-256-GCM
  const [passCifrado, setPassCifrado] = useState("");
  const [respaldoInfo, setRespaldoInfo] = useState<RespaldoCifradoInfo | null>(null);
  const [verificacionMsg, setVerificacionMsg] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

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
      setError(typeof err === "string" ? err : JSON.stringify(err));
    }
  }, [sesion]);

  useEffect(() => {
    void cargarUsuarios();
  }, [cargarUsuarios]);

  const handleCrearUsuario = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFeedback(null);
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
        setFeedback(`Administrador inicial '${u.username}' activado con sesión iniciada.`);
      } else {
        setFeedback(`Usuario '${u.username}' (${u.rol}) creado.`);
      }
      setUsername("");
      setNombre("");
      setPassword("");
      await cargarUsuarios();
    } catch (err) {
      setError(typeof err === "string" ? err : JSON.stringify(err));
    } finally {
      setBusy(false);
    }
  };

  const handleToggleUsuario = async (u: UsuarioLocal) => {
    setError(null);
    try {
      await apiEtapa5.cambiarEstadoUsuario(u.id, !u.activo);
      await cargarUsuarios();
    } catch (err) {
      setError(typeof err === "string" ? err : JSON.stringify(err));
    }
  };

  const handleExportarCifrado = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setVerificacionMsg(null);
    try {
      const info = await apiEtapa5.exportarRespaldoCifrado(passCifrado);
      setRespaldoInfo(info);
      setFeedback("Respaldo cifrado AES-256-GCM (.rhbak) generado en disco.");
    } catch (err) {
      setError(typeof err === "string" ? err : JSON.stringify(err));
    } finally {
      setBusy(false);
    }
  };

  const handleVerificarCifrado = async () => {
    if (!respaldoInfo) return;
    setError(null);
    try {
      const bytes = await apiEtapa5.verificarRespaldoCifrado(
        respaldoInfo.ruta_archivo,
        passCifrado
      );
      setVerificacionMsg(
        `Verificación exitosa: firma AES-256-GCM válida y cabecera SQLite íntegra (${bytes} bytes).`
      );
    } catch (err) {
      setError(typeof err === "string" ? err : JSON.stringify(err));
    }
  };

  return (
    <div className="space-y-5 max-w-5xl">
      {error && (
        <div className="rounded border border-red-500/40 bg-red-950/50 p-3 text-xs text-red-200">
          {error}
        </div>
      )}
      {feedback && (
        <div className="rounded border border-emerald-500/40 bg-emerald-950/40 p-3 text-xs text-emerald-200">
          {feedback}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Gestión de usuarios y roles */}
        <section className="lg:col-span-7 rounded-lg border border-zinc-800 bg-zinc-900/60 p-4 space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-zinc-100">
              Control de Acceso Local (Usuarios y Roles)
            </h3>
            <p className="text-xs text-zinc-400 mt-0.5">
              {sesion?.usuarios_configurados
                ? "Control activo con PBKDF2-HMAC-SHA256. El rol CONSULTA ve CURP/RFC/NSS/CLABE enmascarados."
                : "Sin usuarios registrados aún. Crea el primer usuario ADMIN para activar bloqueo por contraseña."}
            </p>
          </div>

          {esAdmin && (
            <form onSubmit={(e) => void handleCrearUsuario(e)} className="space-y-3 border-t border-zinc-800 pt-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Usuario (ej. admin, rh1)"
                  className="rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-xs font-mono text-zinc-100"
                />
                <input
                  type="text"
                  required
                  value={nombre}
                  onChange={(e) => setNombre(e.target.value)}
                  placeholder="Nombre completo"
                  className="rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-sm text-zinc-100"
                />
                <select
                  value={sesion?.usuarios_configurados ? rol : "ADMIN"}
                  disabled={!sesion?.usuarios_configurados}
                  onChange={(e) => setRol(e.target.value as RolUsuario)}
                  className="rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-xs font-mono text-zinc-100 disabled:opacity-60"
                >
                  <option value="ADMIN">ADMIN (Control total + Usuarios + Backups)</option>
                  <option value="NOMINA">NOMINA (Operación RH, cálculo, cierre e impresión)</option>
                  <option value="CONSULTA">CONSULTA (Solo lectura + datos enmascarados)</option>
                </select>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Contraseña (mín. 6 caracteres)"
                  className="rounded bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-sm text-zinc-100"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-zinc-950 text-xs font-semibold"
              >
                {sesion?.usuarios_configurados ? "+ Crear Usuario Local" : "Activar Primer ADMIN"}
              </button>
            </form>
          )}

          {usuarios.length > 0 && (
            <div className="overflow-x-auto rounded border border-zinc-800">
              <table className="w-full text-left text-xs">
                <thead className="bg-zinc-950 text-zinc-400 uppercase border-b border-zinc-800">
                  <tr>
                    <th className="px-3 py-2">Usuario</th>
                    <th className="px-3 py-2">Nombre</th>
                    <th className="px-3 py-2">Rol</th>
                    <th className="px-3 py-2 text-right">Estado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/70">
                  {usuarios.map((u) => (
                    <tr key={u.id}>
                      <td className="px-3 py-2 font-mono text-emerald-300">{u.username}</td>
                      <td className="px-3 py-2 text-zinc-100">{u.nombre_completo}</td>
                      <td className="px-3 py-2 font-mono text-zinc-300">{u.rol}</td>
                      <td className="px-3 py-2 text-right">
                        <button
                          type="button"
                          onClick={() => void handleToggleUsuario(u)}
                          className={`px-2 py-0.5 rounded border font-mono text-[10px] ${
                            u.activo
                              ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                              : "bg-zinc-800 text-zinc-400 border-zinc-700"
                          }`}
                        >
                          {u.activo ? "ACTIVO" : "INACTIVO"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Respaldo Cifrado AES-256-GCM */}
        <section className="lg:col-span-5 rounded-lg border border-zinc-800 bg-zinc-900/60 p-4 space-y-4 h-fit">
          <div>
            <h3 className="text-sm font-semibold text-zinc-100">
              Respaldo Cifrado Local (AES-256-GCM)
            </h3>
            <p className="text-xs text-zinc-400 mt-0.5">
              Protege toda la base SQLite con cifrado autenticado para resguardo externo en USB.
            </p>
          </div>

          <form onSubmit={(e) => void handleExportarCifrado(e)} className="space-y-3">
            <input
              type="password"
              required
              minLength={8}
              value={passCifrado}
              onChange={(e) => setPassCifrado(e.target.value)}
              placeholder="Clave de cifrado (mín. 8 caracteres)"
              className="w-full rounded bg-zinc-950 border border-zinc-700 px-3 py-2 text-sm text-zinc-100"
            />
            <button
              type="submit"
              disabled={busy || !esAdmin}
              className="w-full px-4 py-2 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-xs font-semibold text-zinc-100 disabled:opacity-40"
            >
              Exportar Respaldo Cifrado (.rhbak)
            </button>
          </form>

          {respaldoInfo && (
            <div className="rounded border border-zinc-800 bg-zinc-950 p-3 text-xs space-y-2">
              <div className="font-mono text-zinc-300 break-all">{respaldoInfo.ruta_archivo}</div>
              <div className="text-zinc-400">
                Tamaño cifrado: <span className="font-mono">{respaldoInfo.bytes_totales}</span> bytes
              </div>
              <button
                type="button"
                onClick={() => void handleVerificarCifrado()}
                className="px-3 py-1 rounded bg-emerald-600 text-zinc-950 font-semibold"
              >
                Verificar Descifrado e Integridad
              </button>
              {verificacionMsg && <p className="text-emerald-300">{verificacionMsg}</p>}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
