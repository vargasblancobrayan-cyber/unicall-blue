"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowLeftRight,
  Bell,
  ChartNoAxesColumnIncreasing,
  CheckCircle2,
  Clock3,
  CreditCard,
  FileText,
  Headphones,
  Home,
  LogOut,
  Menu,
  PackageCheck,
  ShieldCheck,
  UserCog,
  Users,
  X
} from "lucide-react";
import { AppLogo } from "./AppLogo";
import { AppThemeControl } from "./AppThemeControl";
import { NotificationCenter } from "./NotificationCenter";
import { touchOperatorDeviceSession } from "@/lib/operator-device-session";
import { CurrentProfile, loadCurrentProfile } from "@/lib/cloud-shifts";
import { isPrimaryStaffIdentity } from "@/lib/primary-staff";
import { getSupabaseBrowserClient, isSupabaseConfigured } from "@/lib/supabase/client";
import { isPageVisible, shouldRefreshNow } from "@/lib/client-cache";
import { focusRefreshThrottleMs, notificationPollMs } from "@/lib/usage-controls";

const nav = {
  operator: [
    { label: "Panel", href: "/operator-dashboard", icon: Home },
    { label: "Galería", href: "/operator-gallery", icon: Headphones },
    { label: "Mis pedidos", href: "/operator-orders", icon: PackageCheck },
    { label: "Pagos", href: "/operator-payments", icon: CreditCard },
    { label: "Certificados", href: "/operator-certificates", icon: FileText },
    { label: "Jornada", href: "/operator-workday", icon: Clock3 },
    { label: "Notificaciones", href: "/operator-notifications", icon: Bell }
  ],
  staff: [
    { label: "Panel operativo", href: "/staff-dashboard", icon: Home },
    { label: "Operadores", href: "/staff-operators", icon: Users },
    { label: "Staff", href: "/staff-users", icon: UserCog },
    { label: "Galería", href: "/staff-gallery", icon: Headphones },
    { label: "Seguimiento", href: "/staff-sales", icon: CheckCircle2 },
    { label: "Rechazos ocultos", href: "/staff-hidden-rejections", icon: ShieldCheck },
    { label: "Pagos", href: "/staff-payments", icon: CreditCard },
    { label: "Certificados", href: "/staff-certificates", icon: FileText },
    { label: "Breaks y almuerzos", href: "/staff-schedules", icon: Clock3 },
    { label: "Cambios de turno", href: "/staff-shift-changes", icon: ArrowLeftRight },
    { label: "Avisos", href: "/staff-notifications", icon: Bell },
    { label: "Estadísticas", href: "/staff-performance", icon: ChartNoAxesColumnIncreasing },
    { label: "Reportes", href: "/staff-reports", icon: FileText }
  ]
};

const staffNavGroups = [
  { label: "Operación", paths: ["/staff-dashboard", "/staff-sales", "/staff-hidden-rejections", "/staff-payments"] },
  { label: "Equipo", paths: ["/staff-operators", "/staff-users", "/staff-schedules", "/staff-shift-changes", "/staff-certificates", "/staff-gallery", "/staff-notifications"] },
  { label: "Reportes", paths: ["/staff-performance", "/staff-reports"] }
];

const staffPanelTabs = [
  { label: "Panel", href: "/staff-dashboard" },
  { label: "Estadísticas", href: "/staff-performance" },
  { label: "Reportes", href: "/staff-reports" }
];

const staffScheduleTabs = [
  { label: "Breaks y almuerzos", href: "/staff-schedules" }
];

const profileCacheKey = "unicall-blue-current-profile";

function readCachedProfile() {
  if (typeof window === "undefined") return null;
  try {
    const rawProfile = window.localStorage.getItem(profileCacheKey);
    return rawProfile ? (JSON.parse(rawProfile) as CurrentProfile) : null;
  } catch {
    return null;
  }
}

export function AppLayout({
  role,
  title,
  children
}: {
  role: "operator" | "staff";
  title: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [profile, setProfile] = useState<CurrentProfile | null>(() => readCachedProfile());
  const [accessVerified, setAccessVerified] = useState(role !== "operator" || !isSupabaseConfigured);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const visibleNav = useMemo(
    () =>
      nav[role].filter((item) =>
        role !== "staff" ||
        !["/staff-users", "/staff-operators"].includes(item.href) ||
        isPrimaryStaffIdentity(profile || undefined)
      ),
    [profile, role]
  );
  const showStaffPanelTabs =
    role === "staff" && staffPanelTabs.some((item) => pathname === item.href);
  const showStaffScheduleTabs =
    role === "staff" && staffScheduleTabs.some((item) => pathname === item.href);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    let active = true;
    loadCurrentProfile()
      .then((loadedProfile) => {
        if (!active) return;
        if (role === "operator" && isSupabaseConfigured && !loadedProfile) {
          window.localStorage.removeItem(profileCacheKey);
          const supabase = getSupabaseBrowserClient();
          supabase?.auth.signOut().finally(() => {
            window.location.href = "/";
          });
          return;
        }
        if (role === "operator" && loadedProfile?.status === "blocked") {
          window.localStorage.removeItem(profileCacheKey);
          window.sessionStorage.setItem("unicall-blue-access-blocked", "1");
          const supabase = getSupabaseBrowserClient();
          supabase?.auth.signOut().finally(() => {
            window.location.href = "/?blocked=1";
          });
          return;
        }
        setProfile(loadedProfile);
        if (loadedProfile) {
          window.localStorage.setItem(profileCacheKey, JSON.stringify(loadedProfile));
        } else {
          window.localStorage.removeItem(profileCacheKey);
        }
        setAccessVerified(true);
      })
      .catch(() => {
        if (!active) return;
        setProfile(readCachedProfile());
        setAccessVerified(role !== "operator" || !isSupabaseConfigured);
      });
    return () => {
      active = false;
    };
  }, [role]);

  useEffect(() => {
      const routes = [
      ...visibleNav.map((item) => item.href),
      ...(role === "staff" ? ["/staff-notification-history"] : []),
      ...(role === "staff" ? staffPanelTabs.map((item) => item.href) : ["/operator-hidden-rejections"]),
      ...(role === "staff" ? staffScheduleTabs.map((item) => item.href) : [])
    ];
    routes.forEach((route) => router.prefetch(route));
  }, [role, router, visibleNav]);

  useEffect(() => {
    if (role !== "operator") return;
    let active = true;

    async function verifyDevice() {
      const latestProfile = await loadCurrentProfile(true).catch(() => null);
      if (!active) return;
      if (latestProfile?.status === "blocked") {
        window.localStorage.removeItem(profileCacheKey);
        window.sessionStorage.setItem("unicall-blue-access-blocked", "1");
        const supabase = getSupabaseBrowserClient();
        if (supabase) await supabase.auth.signOut();
        window.location.href = "/?blocked=1";
        return;
      }
      const allowed = await touchOperatorDeviceSession();
      if (!active || allowed) return;
      const supabase = getSupabaseBrowserClient();
      if (supabase) await supabase.auth.signOut();
      window.location.href = "/?session=closed";
    }

    verifyDevice();
    const timer = window.setInterval(() => {
      if (isPageVisible()) verifyDevice();
    }, notificationPollMs());
    const onFocus = () => {
      if (isPageVisible() && shouldRefreshNow("unicall-blue:device-focus", focusRefreshThrottleMs())) verifyDevice();
    };
    window.addEventListener("focus", onFocus);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [role]);

  async function signOut() {
    const supabase = getSupabaseBrowserClient();
    window.localStorage.removeItem(profileCacheKey);
    if (supabase) await supabase.auth.signOut();
  }

  if (!accessVerified) {
    return (
      <main className="grid min-h-dvh place-items-center bg-soft p-6">
        <section className="card w-full max-w-sm p-8 text-center shadow-panel-lg">
          <div className="mx-auto mb-6 w-fit"><AppLogo /></div>
          <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-brand-50">
            <ShieldCheck className="animate-pulse text-brand-600" size={26} />
          </div>
          <div className="mt-5 space-y-2">
            <div className="mx-auto h-4 w-40 animate-pulse rounded bg-slate-200/80" />
            <div className="mx-auto h-3 w-56 animate-pulse rounded bg-slate-200/60" />
          </div>
        </section>
      </main>
    );
  }

  const sidebarGroups = role === "staff"
    ? staffNavGroups.map(({ label, paths }) => ({
        label,
        items: paths.flatMap((path) => visibleNav.filter((item) => item.href === path))
      }))
    : [{ label: "Mi espacio", items: visibleNav }];

  function renderSidebar(mobile = false) {
    return (
      <>
        <div className="flex shrink-0 items-center justify-between gap-2 px-2 pb-4">
          <AppLogo inverse />
          {mobile && (
            <button
              type="button"
              aria-label="Cerrar menú"
              onClick={() => setMobileMenuOpen(false)}
              className="grid size-10 place-items-center rounded-lg text-slate-200 hover:bg-white/10"
            >
              <X size={20} />
            </button>
          )}
        </div>
        {role === "operator" && profile && (
          <div className="mb-3 shrink-0 rounded-lg border border-white/15 bg-white/5 px-3 py-2">
            <p className="text-xs text-slate-300">Operador conectado</p>
            <p className="mt-1 truncate text-sm font-semibold text-white" title={profile.fullName}>{profile.fullName}</p>
            <p className="truncate text-xs text-slate-300">{profile.username}</p>
          </div>
        )}
        <nav aria-label="Menú principal" className="min-h-0 flex-1 space-y-4 overflow-y-auto pb-3">
          {sidebarGroups.map(({ label, items }) => (
            <div key={label} className="space-y-1">
              <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-300">{label}</p>
              {items.map(({ label: itemLabel, href, icon: Icon }) => {
                const active = pathname === href ||
                  (href === "/staff-notifications" && pathname === "/staff-notification-history");
                return (
                  <Link
                    key={href}
                    href={href}
                    aria-current={active ? "page" : undefined}
                    onClick={mobile ? () => setMobileMenuOpen(false) : undefined}
                    className={`flex min-h-9 items-center gap-3 rounded-lg border-l-2 px-3 py-1.5 text-sm font-medium ${
                      active ? "border-sky-300 bg-white/15 text-white" : "border-transparent text-slate-200 hover:bg-white/10 hover:text-white"
                    }`}
                  >
                    <Icon size={17} aria-hidden="true" />
                    {itemLabel}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
        <Link href="/" onClick={signOut} className="mt-3 flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-lg border border-white/20 text-sm font-semibold text-white hover:bg-white/10">
          <LogOut size={16} aria-hidden="true" />
          Salir
        </Link>
      </>
    );
  }

  return (
    <div className="min-h-screen bg-soft">
      <aside className="fixed inset-y-0 left-0 hidden w-64 flex-col bg-[#112742] p-4 lg:flex">
        {renderSidebar()}
      </aside>

      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-slate-950/50" onClick={() => setMobileMenuOpen(false)} aria-hidden="true" />
          <aside className="absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col bg-[#112742] p-4 shadow-2xl">
            {renderSidebar(true)}
          </aside>
        </div>
      )}

      <main className="lg:pl-64">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-2 border-b border-line bg-white/95 px-3 pt-[env(safe-area-inset-top)] backdrop-blur sm:px-4 lg:px-8" style={{height: "calc(4rem + env(safe-area-inset-top))"}}>
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              aria-label="Abrir menú"
              aria-expanded={mobileMenuOpen}
              onClick={() => setMobileMenuOpen(true)}
              className="grid h-10 w-10 shrink-0 place-items-center rounded-md border border-line bg-white text-ink lg:hidden"
            >
              <Menu size={20} />
            </button>
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold uppercase text-muted">
                {role === "staff" ? "Vista Staff" : "Vista Operador"}
              </p>
              <h1 className="truncate text-lg font-bold text-ink sm:text-xl">{title}</h1>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <div className="hidden items-center gap-2 text-sm text-muted md:flex">
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              {isSupabaseConfigured ? "Datos centralizados" : "Modo local"}
            </div>
            <AppThemeControl role={role} profile={profile} />
            <NotificationCenter role={role} />
          </div>
        </header>
        <div className="mx-auto max-w-[1600px] p-3 pb-20 sm:p-5 lg:p-8">
          {showStaffPanelTabs ? (
            <div className="mb-5 rounded-md border border-line bg-white p-2">
              <div className="flex flex-wrap gap-2">
                {staffPanelTabs.map((item) => {
                  const active = pathname === item.href;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={`rounded-md px-4 py-2 text-sm font-bold ${
                        active ? "bg-brand-600 text-white" : "bg-soft text-muted hover:text-ink"
                      }`}
                    >
                      {item.label}
                    </Link>
                  );
                })}
              </div>
            </div>
          ) : null}
          {showStaffScheduleTabs ? (
            <div className="mb-5 rounded-md border border-line bg-white p-2">
              <div className="flex flex-wrap gap-2">
                {staffScheduleTabs.map((item) => {
                  const active = pathname === item.href;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={`rounded-md px-4 py-2 text-sm font-bold ${
                        active ? "bg-brand-600 text-white" : "bg-soft text-muted hover:text-ink"
                      }`}
                    >
                      {item.label}
                    </Link>
                  );
                })}
              </div>
            </div>
          ) : null}
          {children}
        </div>
      </main>

      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white/95 backdrop-blur lg:hidden" style={{paddingBottom: "env(safe-area-inset-bottom)"}}>
        <div className="flex overflow-x-auto snap-x snap-mandatory [scrollbar-width:none]">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const baseHref = item.href.split("#")[0];
            const active = pathname === baseHref;
            return (
              <Link
                key={item.label}
                href={item.href}
                className={`flex min-w-[76px] flex-1 snap-center flex-col items-center gap-1 px-2 py-2 text-[10px] font-semibold ${
                  active ? "text-brand-700" : "text-muted"
                }`}
              >
                <Icon size={20} />
                <span className="truncate w-full text-center">{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
