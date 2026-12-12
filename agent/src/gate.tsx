import { useEffect, useState, type ReactNode } from "react";
import { Wordmark } from "./logo";

type GateState = "loading" | "anon" | "authed" | "paywall" | "pendiente";
type Modo = "login" | "signup";

export function AuthGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<GateState>("loading");
  const [modo, setModo] = useState<Modo>("login");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmar, setConfirmar] = useState("");
  const [remember, setRemember] = useState(true);

  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function comprobarAcceso() {
    // Timeout: sin el, un fetch colgado deja la pantalla en "Cargando..." para siempre.
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    try {
      const me = await fetch("/api/me", { signal: ctrl.signal, cache: "no-store" });
      if (!me.ok) {
        setState("anon");
        return;
      }
      const meData = await me.json().catch(() => null);
      if (meData?.tenant?.id) localStorage.setItem("tenantId", meData.tenant.id);

      const access = await fetch("/api/access", { signal: ctrl.signal, cache: "no-store" });
      const data = await access.json().catch(() => ({ allowed: false }));
      setState(data.allowed ? "authed" : "paywall");
    } catch {
      setState("anon");
    } finally {
      clearTimeout(timer);
    }
  }

  useEffect(() => {
    comprobarAcceso();
  }, []);

  function limpiar() {
    setError(null);
    setAviso(null);
  }

  async function entrar(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    limpiar();

    try {
      const res = await fetch("/api/auth/password/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, remember }),
      });

      if (res.status === 403) {
        setState("pendiente");
        return;
      }

      if (res.status === 402) {
        setState("paywall");
        return;
      }

      if (!res.ok) {
        setError("Email o contraseña incorrectos");
        return;
      }

      await comprobarAcceso();
    } catch {
      setError("No se pudo conectar");
    } finally {
      setBusy(false);
    }
  }

  async function registrar(e: React.FormEvent) {
    e.preventDefault();
    limpiar();

    if (password.length < 8) {
      setError("La contraseña debe tener al menos 8 caracteres");
      return;
    }
    if (password !== confirmar) {
      setError("Las contraseñas no coinciden");
      return;
    }

    setBusy(true);

    try {
      const res = await fetch("/api/auth/password/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });

      if (res.status === 409) {
        setError("Ya existe una cuenta con ese email");
        return;
      }

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "No se pudo crear la cuenta");
        return;
      }

      const me = await fetch("/api/me");
      const meData = await me.json().catch(() => null);
      if (meData?.tenant?.id) localStorage.setItem("tenantId", meData.tenant.id);

      setState("pendiente");
    } catch {
      setError("No se pudo conectar");
    } finally {
      setBusy(false);
    }
  }

  async function pedirPassword() {
    if (!email) {
      setError("Escribe tu email primero");
      return;
    }
    setBusy(true);
    limpiar();

    try {
      const res = await fetch("/api/auth/password/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });

      if (!res.ok) {
        setError("Ese email no parece válido");
        return;
      }

      setAviso("Te hemos enviado una contraseña a " + email);
    } catch {
      setError("No se pudo conectar");
    } finally {
      setBusy(false);
    }
  }

  async function reenviarVerificacion() {
    if (!email) {
      setError("Escribe tu email primero");
      return;
    }
    setBusy(true);
    limpiar();
    try {
      const res = await fetch("/api/auth/password/resend-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      if (!res.ok) {
        setError("No se pudo reenviar el correo");
        return;
      }
      setAviso(
        "Te hemos enviado de nuevo el correo de verificación a " + email + ". El enlace caduca en 24 horas.",
      );
    } catch {
      setError("No se pudo conectar");
    } finally {
      setBusy(false);
    }
  }

  function borrarDatosYRecargar() {
    try {
      localStorage.removeItem("tenantId");
      localStorage.removeItem("activeConversation");
      localStorage.removeItem("conversations");
    } catch {
      // sin localStorage disponible: la recarga es lo importante
    }
    location.reload();
  }

  // Watchdog: jamas quedarse en "loading" (bundle viejo en cache, fetch colgado).
  useEffect(() => {
    if (state !== "loading") return;
    const t = setTimeout(() => setState("anon"), 10000);
    return () => clearTimeout(t);
  }, [state]);

  if (state === "loading") {
    return (
      <div className="brand-gate">
        <div className="brand-card">
          <p style={{ margin: 0 }}>
            Cargando… Si tarda más de unos segundos, recarga la página (Ctrl+Shift+R).
          </p>
          <button type="button" className="brand-link" onClick={borrarDatosYRecargar}>
            Borrar datos locales y reintentar
          </button>
        </div>
      </div>
    );
  }

  if (state === "pendiente") {
    return (
      <div className="brand-gate">
        <div className="brand-card">
          <div style={{ marginBottom: 4 }}>
            <Wordmark />
          </div>
          <h1 style={{ margin: 0, fontSize: 20 }}>Revisa tu correo</h1>
          <p style={{ margin: 0, fontSize: 14, color: "var(--brand-muted)" }}>
            Te hemos enviado un enlace de verificación a <strong>{email}</strong>.
            Púlsalo para confirmar tu cuenta y elegir un plan.
          </p>
          <p style={{ margin: 0, fontSize: 12, color: "var(--brand-faint)" }}>
            El enlace caduca en 24 horas. Si no lo ves, mira en spam.
          </p>

          {aviso && (
            <p style={{ margin: 0, fontSize: 13, color: "var(--brand-accent-2)" }}>{aviso}</p>
          )}
          {error && <p style={{ margin: 0, fontSize: 13, color: "#e5484d" }}>{error}</p>}

          <button
            type="button"
            className="brand-button"
            onClick={async () => {
              await comprobarAcceso();
            }}
          >
            Ya he verificado mi email
          </button>

          <button
            type="button"
            className="brand-link"
            onClick={reenviarVerificacion}
            disabled={busy}
          >
            No me ha llegado: reenviar correo de verificación
          </button>

          <button
            type="button"
            className="brand-link"
            onClick={() => {
              setState("anon");
              setModo("login");
              limpiar();
            }}
          >
            Volver al inicio de sesión
          </button>
        </div>
      </div>
    );
  }

  if (state === "paywall") {
    return (
      <div className="brand-gate">
        <div className="brand-card">
          <div style={{ marginBottom: 4 }}>
            <Wordmark />
          </div>
          <h1 style={{ margin: 0, fontSize: 20 }}>Elige tu plan</h1>
          <p style={{ margin: 0, fontSize: 14, color: "var(--brand-muted)" }}>
            Tu cuenta está verificada. Para usar el asistente necesitas una
            suscripción activa.
          </p>

          <a
            className="brand-button"
            href="https://trendiverse.org/precios/"
            style={{ textAlign: "center", textDecoration: "none" }}
          >
            Ver planes
          </a>

          <p style={{ margin: 0, fontSize: 12, color: "var(--brand-faint)" }}>
            Usa el mismo email con el que te registraste para que la cuenta se
            active automáticamente.
          </p>

          <button
            type="button"
            className="brand-button"
            style={{
              background: "transparent",
              border: "1px solid var(--brand-line)",
              color: "var(--brand-muted)",
            }}
            onClick={async () => {
              await comprobarAcceso();
            }}
          >
            Ya he pagado
          </button>

          <button
            type="button"
            className="brand-link"
            onClick={async () => {
              await fetch("/api/logout", { method: "POST" });
              setState("anon");
              setModo("login");
            }}
          >
            Cerrar sesión
          </button>
        </div>
      </div>
    );
  }

  if (state === "anon") {
    return (
      <div className="brand-gate">
        <form
          className="brand-card"
          onSubmit={modo === "login" ? entrar : registrar}
        >
          <div style={{ marginBottom: 4 }}>
            <Wordmark />
          </div>

          <h1 style={{ margin: 0, fontSize: 20 }}>
            {modo === "login" ? "Entrar" : "Crear cuenta"}
          </h1>
          <p style={{ margin: 0, fontSize: 14, color: "var(--brand-muted)" }}>
            {modo === "login"
              ? "Accede con tu email y contraseña."
              : "Crea tu cuenta y verifica tu email para empezar."}
          </p>

          <input
            className="brand-input"
            type="email"
            placeholder="tu@correo.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            autoFocus
            required
          />

          <input
            className="brand-input"
            type="password"
            placeholder={modo === "login" ? "Contraseña" : "Contraseña (mínimo 8 caracteres)"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={modo === "login" ? "current-password" : "new-password"}
            required
          />

          {modo === "signup" && (
            <input
              className="brand-input"
              type="password"
              placeholder="Repite la contraseña"
              value={confirmar}
              onChange={(e) => setConfirmar(e.target.value)}
              autoComplete="new-password"
              required
            />
          )}

          {modo === "login" && (
            <label className="brand-check">
              <input
                type="checkbox"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
              />
              <span>Recordarme en este dispositivo</span>
            </label>
          )}

          {error && <p style={{ margin: 0, fontSize: 13, color: "#e5484d" }}>{error}</p>}
          {aviso && (
            <p style={{ margin: 0, fontSize: 13, color: "var(--brand-accent-2)" }}>{aviso}</p>
          )}

          <button
            className="brand-button"
            disabled={busy || !email || !password || (modo === "signup" && !confirmar)}
          >
            {busy
              ? modo === "login"
                ? "Entrando..."
                : "Creando cuenta..."
              : modo === "login"
                ? "Entrar"
                : "Crear cuenta"}
          </button>

          {modo === "login" && (
            <button
              type="button"
              className="brand-link"
              onClick={pedirPassword}
              disabled={busy}
            >
              Enviarme una contraseña por email
            </button>
          )}

          <div className="brand-sep">
            <span>o</span>
          </div>

          <button
            type="button"
            className="brand-button brand-button-ghost"
            onClick={() => {
              setModo(modo === "login" ? "signup" : "login");
              limpiar();
              setConfirmar("");
            }}
          >
            {modo === "login" ? "Crear una cuenta nueva" : "Ya tengo cuenta"}
          </button>
        </form>
      </div>
    );
  }

  return <>{children}</>;
}
