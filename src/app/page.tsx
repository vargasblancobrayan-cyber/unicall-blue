"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { ArrowRight, ChartNoAxesColumnIncreasing, Check, Clock3, Eye, EyeOff, Headset, LoaderCircle, Play, ShieldCheck, Users, X } from "lucide-react";
import styles from "./login.module.css";
import { AppLogo } from "@/components/AppLogo";
import { credentials, Role } from "@/lib/data";
import { claimOperatorDeviceSession } from "@/lib/operator-device-session";
import { getSupabaseBrowserClient, isSupabaseConfigured } from "@/lib/supabase/client";

const loginSteps = {
  account: "Validamos tus credenciales.",
  profile: "Comprobamos los permisos de tu perfil.",
  device: "Comprobamos si ya tienes una sesión en otro equipo."
} as const;

function firstName(fullName?: string) {
  const name = fullName?.trim().split(/\s+/)[0];
  if (!name || name !== name.toLocaleUpperCase("es-CO")) return name;
  const [initial, ...rest] = Array.from(name.toLocaleLowerCase("es-CO"));
  return initial.toLocaleUpperCase("es-CO") + rest.join("");
}

export default function LoginPage() {
  const [welcome, setWelcome] = useState<{ name?: string; role: Role } | null>(null);
  const welcomeHeading = useRef<HTMLHeadingElement>(null);
  const tutorialDialog = useRef<HTMLDialogElement>(null);
  const tutorialVideo = useRef<HTMLVideoElement>(null);
  const [role, setRole] = useState<Role>("operator");
  const [login, setLogin] = useState(isSupabaseConfigured ? "" : credentials.operator.email);
  const [password, setPassword] = useState(isSupabaseConfigured ? "" : credentials.operator.password);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [blockedNotice, setBlockedNotice] = useState(false);
  const [notice, setNotice] = useState("");
  const [loginStep, setLoginStep] = useState<keyof typeof loginSteps>("account");
  const [loading, setLoading] = useState<false | "login" | "reset">(false);

  useEffect(() => {
    if (welcome) welcomeHeading.current?.focus();
  }, [welcome]);

  const selectedCredentials = useMemo(() => credentials[role], [role]);

  useEffect(() => {
    if (window.location.search.includes("blocked=1") || window.sessionStorage.getItem("unicall-blue-access-blocked") === "1") {
      setBlockedNotice(true);
    }
  }, []);

  function openTutorial() {
    tutorialDialog.current?.showModal();
  }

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
      setLoginStep("account");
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

      setLoginStep("profile");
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
        setLoginStep("device");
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

      setWelcome({ name: firstName(profile.full_name), role: profile.role });
      return;
    }

    if (login !== selectedCredentials.email || password !== selectedCredentials.password) {
      setError("Credenciales inválidas para el rol seleccionado.");
      return;
    }
    setWelcome({ role });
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
    <main className={`relative isolate grid min-h-dvh overflow-hidden lg:grid-cols-[minmax(0,10fr)_minmax(0,11fr)] ${styles.accessStage}`}>
      <aside className={`relative hidden flex-col justify-center gap-8 border-r border-white/10 p-10 text-white lg:flex xl:p-16 ${styles.storyPanel}`}>
        <div className="mx-auto w-full max-w-xl">
          <div className="mb-12"><AppLogo inverse /></div>
          <p className="mb-4 text-xs font-bold uppercase tracking-[0.18em] text-[#a8d7e1]">Plataforma de operaciones</p>
          <h2 className="max-w-md text-4xl font-bold leading-[1.08] tracking-tight xl:text-5xl">
            Ventas y jornadas, en un solo panel.
          </h2>
          <p className="mt-4 max-w-sm text-base leading-relaxed text-blue-100">
            Consulta la actividad de tu equipo y revisa el estado de tus registros.
          </p>

          <div className="mt-8 border-t border-white/20 pt-3">
            <h3 className="text-xs font-bold uppercase tracking-[0.18em] text-[#a8d7e1]">En tu panel</h3>
          </div>
          <ul className="mt-3 grid gap-2 xl:grid-cols-3">
            {[
              { label: "Ventas", detail: "Registra pedidos y consulta su estado.", Icon: ChartNoAxesColumnIncreasing },
              { label: "Jornadas", detail: "Consulta tus turnos y horas trabajadas.", Icon: Clock3 },
              { label: "Rechazos", detail: "Revisa el resultado de tus solicitudes.", Icon: ShieldCheck }
            ].map(({ label, detail, Icon }, index) => (
              <li key={label} style={{ animationDelay: `${index * 420}ms` }} className={`flex items-start gap-3 rounded-lg p-3 xl:flex-col xl:gap-2 ${styles.featureCard} ${styles.editorialEntry}`}>
                <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-white/5 text-[#a8d7e1]">
                  <Icon size={18} aria-hidden="true" />
                </span>
                <div>
                  <p className="font-serif text-xl font-semibold leading-tight text-white">{label}</p>
                  <p className="mt-1 text-xs leading-5 text-blue-100">{detail}</p>
                </div>
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={openTutorial}
            className={`mt-6 flex w-full items-center gap-4 rounded-xl p-3 text-left text-white hover:border-sky-200 focus-visible:outline focus-visible:outline-offset-4 focus-visible:outline-sky-200 ${styles.featureCard}`}
          >
            <span className="relative grid h-14 w-24 shrink-0 place-items-center overflow-hidden rounded-md">
              <Image src="/unicall-tutorial-guiado.webp" alt="" fill sizes="96px" className="object-cover" />
              <span className="relative grid size-8 place-items-center rounded-full bg-[#142b4a] text-white">
                <Play size={14} fill="currentColor" aria-hidden="true" />
              </span>
            </span>
            <span>
              <span className="block text-sm font-bold">Ver tutorial de Operador</span>
              <span className="mt-1 block text-xs text-blue-200">4 pasos narrados · 40 segundos</span>
            </span>
          </button>
        </div>
      </aside>

      <section className="relative flex items-center justify-center px-4 py-8 sm:px-8 sm:py-12">
        {welcome ? (
          <div className={`w-full max-w-[460px] overflow-hidden rounded-2xl ${styles.accessCard} ${styles.welcomeEntry}`}>
            <div className={`flex items-center justify-between gap-4 px-6 py-5 sm:px-8 ${styles.accessBanner}`}>
              <AppLogo inverse />
              <span className="rounded-full border border-white/20 px-3 py-1 text-xs font-semibold text-white">
                {welcome.role === "staff" ? "Staff" : "Operador"}
              </span>
            </div>
            <div className="p-6 sm:p-8">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#175347]">
                <span className="grid size-8 place-items-center rounded-full bg-[#e1f2eb]"><Check size={17} aria-hidden="true" /></span>
                Acceso confirmado
              </div>
              <h1 ref={welcomeHeading} tabIndex={-1} className="mt-4 break-words text-3xl font-bold tracking-tight text-[#142b4a] outline-none">
                {welcome.name ? `Hola, ${welcome.name}` : "Te damos la bienvenida"}
              </h1>
              <p className="mt-3 text-sm leading-relaxed text-[#465a70]">
                {welcome.role === "staff"
                  ? "Tu panel de Staff está listo. Desde allí puedes supervisar ventas, jornadas y equipo."
                  : "Tu panel de Operador está listo. Desde allí puedes registrar ventas y consultar tu jornada."}
              </p>
              <Link
                href={welcome.role === "staff" ? "/staff-dashboard" : "/operator-dashboard"}
                className={`${styles.accessButton} mt-7 flex min-h-12 items-center justify-center gap-2 rounded-xl text-sm font-bold`}
              >
                Ir a mi panel <ArrowRight size={18} aria-hidden="true" />
              </Link>
            </div>
          </div>
        ) : loading === "login" ? (
          <div className={`w-full max-w-[460px] rounded-2xl p-6 sm:p-8 ${styles.accessCard}`}>
            <AppLogo />
            <div role="status" className="mt-7">
              <div className="inline-flex items-center gap-2 rounded-full bg-[#e4eef4] px-3 py-1.5 text-xs font-bold text-[#274d65]">
                <LoaderCircle className="motion-safe:animate-spin" size={15} aria-hidden="true" />
                {role === "staff" ? "Acceso de Staff" : "Acceso de Operador"}
              </div>
              <h1 className="mt-4 text-3xl font-bold tracking-tight text-[#142b4a]">Verificando tu acceso</h1>
              <p className="mt-2 text-sm leading-relaxed text-[#465a70]">{loginSteps[loginStep]}</p>
            </div>
            <div className={styles.accessProgress} aria-hidden="true"><span /></div>
          </div>
        ) : (
          <div className={`w-full max-w-[460px] rounded-2xl p-5 sm:p-8 ${styles.accessCard} ${styles.formEntry}`}>
            <div className="mb-6 flex items-center justify-between gap-3 border-b border-[#d8e0e8] pb-5">
              <AppLogo />
              <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-[#d8e0e8] bg-[#edf4f6] text-[#a8d7e1]">
                <ShieldCheck size={19} aria-hidden="true" />
              </span>
            </div>
            <h1 className="text-3xl font-bold tracking-tight text-[#142b4a] sm:text-4xl">Inicia sesión</h1>
            <p className="mt-2 text-sm text-[#465a70]">Selecciona tu perfil para continuar.</p>

            <fieldset disabled={Boolean(loading)} className="mb-5 mt-6">
              <legend className="mb-2 text-sm font-semibold text-[#263b52]">Perfil de acceso</legend>
              <div className="grid grid-cols-2 gap-1 rounded-xl border border-[#d8e0e8] bg-[#eef3f6] p-1">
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
                    <span className="flex min-h-12 items-center justify-center gap-2 rounded-lg border border-transparent px-2 text-sm font-semibold text-[#465a70] hover:border-[#9badbf] peer-checked:bg-[#193b5b] peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-brand-500 peer-disabled:opacity-60">
                      <Icon size={17} aria-hidden="true" />
                      {label}
                      <Check size={16} className={role === value ? "visible shrink-0" : "invisible shrink-0"} aria-hidden="true" />
                    </span>
                  </label>
                ))}
              </div>
              <p aria-live="polite" className="mt-3 text-sm text-[#465a70]">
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
                <label htmlFor="login" className="mb-2 block text-sm font-semibold text-[#263b52]">Correo o usuario</label>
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
                <label htmlFor="password" className="mb-2 block text-sm font-semibold text-[#263b52]">Contraseña</label>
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
                    className="absolute inset-y-0 right-0 grid w-12 place-items-center rounded-r-lg text-[#465a70] hover:text-[#142b4a] focus-visible:outline focus-visible:-outline-offset-2 focus-visible:outline-brand-500"
                    onClick={() => setShowPassword((value) => !value)}
                    aria-controls="password"
                    aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
                  >
                    {showPassword ? <EyeOff size={19} /> : <Eye size={19} />}
                  </button>
                </div>
                {isSupabaseConfigured && (
                  <button type="button" className="mt-2 min-h-10 rounded text-sm font-semibold text-[#25516c] hover:underline disabled:opacity-60" onClick={requestPasswordReset} disabled={Boolean(loading)}>
                    {loading === "reset" ? "Enviando enlace…" : "¿Olvidaste tu contraseña?"}
                  </button>
                )}
              </div>

              {notice && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
              {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
              <button className={`${styles.accessButton} flex min-h-12 w-full items-center justify-center gap-2 rounded-xl text-sm font-bold disabled:opacity-65`} type="submit" disabled={Boolean(loading)}>
                Ingresar

                {!loading && <ArrowRight size={18} aria-hidden="true" />}
              </button>
            </form>

            {role === "operator" && (
              <p className="mt-6 border-t border-[#d8e0e8] pt-5 text-center text-sm text-[#465a70]">
                ¿Eres nuevo?{" "}
                <Link href="/operator-register" className="rounded font-semibold text-[#25516c] hover:underline">
                  Crear cuenta de operador
                </Link>
              </p>
            )}

            <button
              type="button"
              onClick={openTutorial}
              className="mt-6 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-[#bdcdd9] text-sm font-semibold text-[#25516c] hover:bg-sky-300/10 focus-visible:outline focus-visible:outline-offset-4 focus-visible:outline-sky-200 lg:hidden"
            >
              <Play size={16} aria-hidden="true" /> Ver tutorial de Operador
            </button>

            {!isSupabaseConfigured && (
              <div className="mt-6 rounded-xl border border-[#d8e0e8] bg-[#eef3f6] p-4 text-xs leading-5 text-[#465a70]">
                <p className="font-bold text-[#142b4a]">Modo de prueba</p>
                <p>Selecciona un perfil para cargar sus credenciales de demostración.</p>
              </div>
            )}
          </div>
        )}
      </section>
      <dialog
        ref={tutorialDialog}
        className={styles.tutorialDialog}
        aria-labelledby="tutorial-title"
        onClose={() => tutorialVideo.current?.pause()}
      >
        <div className="flex items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <h2 id="tutorial-title" className="text-lg font-bold text-white">Cómo usar Unicall Blue</h2>
          <form method="dialog">
            <button
              type="submit"
              aria-label="Cerrar tutorial"
              className="grid size-11 place-items-center rounded-xl text-sky-200 hover:bg-sky-300/10 focus-visible:outline focus-visible:outline-sky-200"
            >
              <X size={22} aria-hidden="true" />
            </button>
          </form>
        </div>
        <video
          ref={tutorialVideo}
          className="block aspect-video w-full bg-[#091731]"
          controls
          playsInline
          preload="none"
          poster="/unicall-tutorial-guiado.webp"
          aria-label="Tutorial de Operador de Unicall Blue"
        >
          <source src="/unicall-tutorial-co.mp4" type="video/mp4" />
          <track kind="captions" src="/unicall-tutorial-co-es.vtt" srcLang="es" label="Español" />
        </video>
        <details className="px-4 py-4 text-sm leading-6 text-blue-100 sm:px-6">
          <summary className="cursor-pointer font-semibold text-sky-200">Leer los pasos del tutorial</summary>
          <ol className="mt-2 list-decimal space-y-1 pl-5">
            <li>Entra con el perfil Operador. En el panel verás tus ventas, rechazos y el estado de tu jornada.</li>
            <li>Elige «Subir venta», completa los datos del pedido y pulsa «Guardar registro».</li>
            <li>En «Mi jornada» puedes consultar tus horas y calendario. Pulsa «Marcar jornada» para abrir el control del turno.</li>
            <li>En «Rechazos ocultos», filtra por mes y consulta qué registros están pendientes, aprobados o no aprobados.</li>
          </ol>
        </details>
      </dialog>
    </main>
  );
}
