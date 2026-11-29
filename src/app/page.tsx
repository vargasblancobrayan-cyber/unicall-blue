"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowRight, ChartNoAxesColumnIncreasing, Clock3, Eye, EyeOff, Headset, LoaderCircle, ShieldCheck, Users } from "lucide-react";
import styles from "./login.module.css";
import { AppLogo } from "@/components/AppLogo";
import { credentials, Role } from "@/lib/data";
import { claimOperatorDeviceSession } from "@/lib/operator-device-session";
import { getSupabaseBrowserClient, isSupabaseConfigured } from "@/lib/supabase/client";

export default function LoginPage() {
  const router = useRouter();
  const [playIntro, setPlayIntro] = useState(false);
  const [role, setRole] = useState<Role>("operator");
  const [login, setLogin] = useState(isSupabaseConfigured ? "" : credentials.operator.email);
  const [password, setPassword] = useState(isSupabaseConfigured ? "" : credentials.operator.password);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [blockedNotice, setBlockedNotice] = useState(false);
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState<false | "login" | "reset">(false);

  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: no-preference)");
    function updateMotion() {
      setPlayIntro(motion.matches);
    }
    updateMotion();
    motion.addEventListener("change", updateMotion);
    return () => motion.removeEventListener("change", updateMotion);
  }, []);

  const selectedCredentials = useMemo(() => credentials[role], [role]);

  useEffect(() => {
    if (window.location.search.includes("blocked=1") || window.sessionStorage.getItem("unicall-blue-access-blocked") === "1") {
      setBlockedNotice(true);
    }
  }, []);

  function changeRole(nextRole: Role) {
    setRole(nextRole);
    setShowPassword(false);
    setNotice("");
    setLogin(isSupabaseConfigured ? "" : credentials[nextRole].email);
    setPassword(isSupabaseConfigured ? "" : credentials[nextRole].password);
    setError("");
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading) return;
    setNotice("");
    setError("");

    const supabase = getSupabaseBrowserClient();
    if (isSupabaseConfigured && supabase) {
      setLoading("login");
      const loginValue = login.trim();
      let accountEmail = loginValue;
      if (!loginValue.includes("@")) {
        const { data: resolvedEmail, error: resolveError } = await supabase.rpc("resolve_login_email", {
          login_value: loginValue
        });
        if (resolveError || !resolvedEmail) {
          setError("Ese usuario todavía no tiene cuenta creada. Primero debe abrir el enlace de registro, crear su contraseña y luego ingresar.");
          setLoading(false);
          return;
        }
        accountEmail = resolvedEmail;
      }

      const { data, error: signInError } = await supabase.auth.signInWithPassword({ email: accountEmail, password });
      if (signInError || !data.user) {
        const message = signInError?.message?.toLowerCase() || "";
        setError(
          message.includes("email not confirmed")
            ? "La cuenta fue creada, pero Supabase solicita confirmar el correo antes de entrar."
            : "Correo, usuario o contraseña incorrectos. Si es nuevo, primero debe registrarse con el enlace."
        );
        setLoading(false);
        return;
      }

      const { data: profile } = await supabase
        .from("profiles")
        .select("id, full_name, username, role, status")
        .eq("id", data.user.id)
        .single();

      if (!profile || profile.status === "blocked") {
        await supabase.auth.signOut();
        window.sessionStorage.setItem("unicall-blue-access-blocked", "1");
        setBlockedNotice(true);
        setLoading(false);
        return;
      }

      if (profile.role !== role) {
        await supabase.auth.signOut();
        setError(`Este usuario está registrado como ${profile.role === "staff" ? "Staff" : "Operador"}.`);
        setLoading(false);
        return;
      }

      if (profile.role === "operator") {
        const sessionAllowed = await claimOperatorDeviceSession();
        if (!sessionAllowed) {
          await supabase.auth.signOut();
          setError("Este operador ya tiene una sesión activa en otro dispositivo.");
          setLoading(false);
          return;
        }
      }

      window.sessionStorage.removeItem("unicall-blue-access-blocked");
      setBlockedNotice(false);

      window.localStorage.setItem(
        "unicall-blue-current-profile",
        JSON.stringify({
          id: data.user.id,
          fullName: profile.full_name,
          username: profile.username,
          role: profile.role,
          status: profile.status
        })
      );

      router.push(profile.role === "staff" ? "/staff-dashboard" : "/operator-dashboard");
      return;
    }

    if (login !== selectedCredentials.email || password !== selectedCredentials.password) {
      setError("Credenciales inválidas para el rol seleccionado.");
      return;
    }
    router.push(role === "staff" ? "/staff-dashboard" : "/operator-dashboard");
  }

  async function requestPasswordReset() {
    setError("");
    setNotice("");
    if (!login.trim()) {
      setError("Escribe primero el correo o usuario de la cuenta.");
      return;
    }

    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setError("La recuperación requiere la base central.");
      return;
    }

    setLoading("reset");
    let accountEmail = login.trim();
    if (!accountEmail.includes("@")) {
      const { data: resolvedEmail } = await supabase.rpc("resolve_login_email", { login_value: accountEmail });
      if (!resolvedEmail) {
        setError("No encontramos ese usuario activo.");
        setLoading(false);
        return;
      }
      accountEmail = resolvedEmail;
    }
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(accountEmail, {
      redirectTo: `${window.location.origin}/reset-password`
    });
    setLoading(false);
    if (resetError) {
      setError("No fue posible enviar el enlace. Intenta nuevamente en unos minutos.");
      return;
    }
    setNotice("Enlace enviado. Revisa Recibidos, Spam y Promociones.");
  }

  return (
    <main className="grid min-h-dvh bg-panel lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <aside className="relative isolate hidden flex-col justify-between overflow-hidden bg-[#0e1c3c] p-10 text-white lg:flex xl:p-14">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_bottom_right,#214dab,transparent_70%)]" />
        <div aria-hidden="true" className="pointer-events-none absolute -bottom-48 -right-48 -z-10 size-[560px] rounded-full border border-white/15 shadow-[0_0_0_48px_#ffffff0a,0_0_0_96px_#ffffff08,0_0_0_144px_#ffffff06]" />
        <AppLogo inverse />

        <div className="mt-8 max-w-md">
          <p className="mb-5 text-sm font-semibold text-sky-200">Plataforma de operaciones</p>
          <h2 className="text-4xl font-bold leading-[1.08] tracking-tight xl:text-5xl">
            Tu operación, en un solo lugar.
          </h2>
          <p className="mt-4 max-w-sm text-base leading-relaxed text-blue-100">
            Gestiona las ventas, los rechazos y las jornadas de tu equipo de call center.
          </p>
        </div>

        <div aria-hidden="true" className={styles.signal}>
          <span className={styles.orbit} />
          <span className={styles.orbit} />
          <span className={styles.orbit} />
          <div className={styles.wave}>
            {[16, 30, 48, 72, 102, 64, 38, 78, 48, 24, 12].map((height, index) => (
              <span key={index} style={{ height, animationDelay: `${index * 45}ms` }} />
            ))}
          </div>
        </div>
        <ul className="mb-7 grid grid-cols-3 gap-2.5">
          {[
            { label: "Ventas", Icon: ChartNoAxesColumnIncreasing },
            { label: "Jornadas", Icon: Clock3 },
            { label: "Rechazos", Icon: ShieldCheck }
          ].map(({ label, Icon }) => (
            <li key={label} className="rounded-xl border border-white/15 bg-white/5 px-3 py-3 text-sm font-semibold text-blue-50">
              <Icon className="mb-2 text-sky-200" size={18} aria-hidden="true" />
              {label}
            </li>
          ))}
        </ul>
        <p className="text-sm text-blue-200">© 2026 Unicall Blue</p>
      </aside>

      <section className={`relative isolate flex items-center justify-center overflow-hidden px-4 py-8 sm:px-8 sm:py-12 ${styles.accessStage}`}>
        {playIntro && (
          <video
            className={styles.introVideo}
            src="/unicall-ingreso.mp4"
            poster="/unicall-ingreso.webp"
            autoPlay
            muted
            playsInline
            aria-hidden="true"
          />
        )}
        <div className={`w-full max-w-[460px] rounded-[1.75rem] p-5 sm:p-8 ${styles.accessCard} ${styles.formEntry}`}>
          <div className="mb-6 flex items-center justify-between gap-3 border-b border-sky-200/15 pb-5">
            <AppLogo inverse />
            <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-sky-200/20 bg-sky-300/10 text-sky-200">
              <ShieldCheck size={19} aria-hidden="true" />
            </span>
          </div>
          <h1 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">Inicia sesión</h1>
          <p className="mt-2 text-sm text-blue-100">Ingresa a tu espacio de operaciones.</p>

          <fieldset disabled={Boolean(loading)} className="mb-5 mt-6">
            <legend className="mb-2 text-sm font-semibold text-blue-50">Perfil de acceso</legend>
            <div className="grid grid-cols-2 gap-1 rounded-xl border border-sky-200/15 bg-[#06112b] p-1">
              {([
                { value: "operator", label: "Operador", Icon: Headset },
                { value: "staff", label: "Staff", Icon: Users }
              ] as const).map(({ value, label, Icon }) => (
                <label key={value} className="relative cursor-pointer">
                  <input
                    type="radio"
                    name="role"
                    value={value}
                    checked={role === value}
                    onChange={() => changeRole(value)}
                    className="peer sr-only"
                  />
                  <span className="flex min-h-11 items-center justify-center gap-2 rounded-lg px-2 text-sm font-semibold text-blue-200 peer-checked:bg-[#234b99] peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-brand-500 peer-disabled:opacity-60">
                    <Icon size={17} aria-hidden="true" />
                    {label}
                  </span>
                </label>
              ))}
            </div>
            <p className="mt-3 text-sm text-blue-100">
              {role === "operator" ? "Registra tus ventas y consulta tu jornada." : "Supervisa ventas, jornadas y equipo."}
            </p>
          </fieldset>

          {blockedNotice && (
            <div role="alert" className="mb-5 flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
              <ShieldCheck className="shrink-0" size={20} aria-hidden="true" />
              <div>
                <p className="font-bold">Acceso bloqueado</p>
                <p className="mt-1">Comunícate con tu coordinador o supervisor para revisar el acceso.</p>
              </div>
            </div>
          )}

          <form className="space-y-4" onSubmit={submit} aria-busy={Boolean(loading)}>
            <div>
              <label htmlFor="login" className="mb-2 block text-sm font-semibold text-blue-50">Correo o usuario</label>
              <input
                id="login"
                name="username"
                className={styles.accessInput}
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                required
                value={login}
                onChange={(event) => setLogin(event.target.value)}
              />
            </div>

            <div>
              <label htmlFor="password" className="mb-2 block text-sm font-semibold text-blue-50">Contraseña</label>
              <div className="relative">
                <input
                  id="password"
                  name="password"
                  className={`${styles.accessInput} pr-14`}
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
                <button
                  type="button"
                  className="absolute inset-y-0 right-0 grid w-12 place-items-center rounded-r-lg text-blue-200 hover:text-white focus-visible:outline focus-visible:-outline-offset-2 focus-visible:outline-brand-500"
                  onClick={() => setShowPassword((value) => !value)}
                  aria-controls="password"
                  aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
                >
                  {showPassword ? <EyeOff size={19} /> : <Eye size={19} />}
                </button>
              </div>
              {isSupabaseConfigured && (
                <button type="button" className="mt-2 min-h-10 rounded text-sm font-semibold text-sky-200 hover:underline disabled:opacity-60" onClick={requestPasswordReset} disabled={Boolean(loading)}>
                  {loading === "reset" ? "Enviando enlace…" : "¿Olvidaste tu contraseña?"}
                </button>
              )}
            </div>

            {notice && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
            {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
            <button className={`${styles.accessButton} flex min-h-12 w-full items-center justify-center gap-2 rounded-xl text-sm font-bold disabled:opacity-65`} type="submit" disabled={Boolean(loading)}>
              {loading === "login" ? "Ingresando…" : "Ingresar"}
              {loading === "login" && <LoaderCircle className="motion-safe:animate-spin" size={18} aria-hidden="true" />}
              {!loading && <ArrowRight size={18} aria-hidden="true" />}
            </button>
          </form>

          {role === "operator" && (
            <p className="mt-6 border-t border-sky-200/15 pt-5 text-center text-sm text-blue-100">
              ¿Eres nuevo?{" "}
              <Link href="/operator-register" className="rounded font-semibold text-sky-200 hover:underline">
                Crear cuenta de operador
              </Link>
            </p>
          )}

          {!isSupabaseConfigured && (
            <div className="mt-6 rounded-xl border border-sky-200/15 bg-[#06112b] p-4 text-xs leading-5 text-blue-100">
              <p className="font-bold text-white">Modo de prueba</p>
              <p>Selecciona un perfil para cargar sus credenciales de demostración.</p>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
