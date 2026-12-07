"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import {
  CloseIcon,
  FilmIcon,
  FolderOutlineIcon,
  ImagesIcon,
  LogoutIcon,
  MenuIcon,
  PlayIcon,
  ShareIcon,
  TrashIcon,
  TvIcon,
  UsersIcon,
} from "./icons";

interface NavItem {
  href: string;
  label: string;
  icon: React.ReactNode;
  isActive: (pathname: string) => boolean;
  adminOnly?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  {
    href: "/",
    label: "Fájlok",
    icon: <FolderOutlineIcon className="h-[18px] w-[18px]" />,
    isActive: (path) => path === "/" || path.startsWith("/folders"),
  },
  {
    href: "/gallery",
    label: "Galéria",
    icon: <ImagesIcon className="h-[18px] w-[18px]" />,
    isActive: (path) => path.startsWith("/gallery"),
  },
  {
    href: "/movies",
    label: "Filmek",
    icon: <FilmIcon className="h-[18px] w-[18px]" />,
    isActive: (path) => path.startsWith("/movies"),
  },
  {
    href: "/series",
    label: "Sorozatok",
    icon: <TvIcon className="h-[18px] w-[18px]" />,
    isActive: (path) => path.startsWith("/series"),
  },
  {
    href: "/shared",
    label: "Megosztva velem",
    icon: <ShareIcon className="h-[18px] w-[18px]" />,
    isActive: (path) => path.startsWith("/shared"),
  },
  {
    href: "/trash",
    label: "Lomtár",
    icon: <TrashIcon className="h-[18px] w-[18px]" />,
    isActive: (path) => path.startsWith("/trash"),
  },
  {
    href: "/admin",
    label: "Felhasználók",
    icon: <UsersIcon className="h-[18px] w-[18px]" />,
    isActive: (path) => path.startsWith("/admin"),
    adminOnly: true,
  },
];

const PUBLIC_ROUTES = ["/login", "/register"];

/** A mozi-oldalak (10. fejezet) mindig sötétek; az oldalsáv ott ehhez igazodik. */
const THEMES = {
  standard: {
    sidebar: "border-line bg-surface text-foreground",
    item: "text-muted hover:bg-surface-hover hover:text-foreground",
    active: "bg-accent-soft text-accent",
    mobileBar: "border-line bg-surface/85 text-foreground",
    muted: "text-muted",
    divider: "border-line",
  },
  cinema: {
    sidebar: "border-zinc-800 bg-zinc-950 text-zinc-100",
    item: "text-zinc-400 hover:bg-white/5 hover:text-zinc-100",
    active: "bg-white/10 text-white",
    mobileBar: "border-zinc-800 bg-zinc-950/85 text-zinc-100",
    muted: "text-zinc-500",
    divider: "border-zinc-800",
  },
};

/**
 * Az alkalmazás kerete (11.2 alfejezet): asztali nézetben állandó bal oldali
 * navigációs sáv, mobilon felső sáv és behúzható menü. A korábbi vízszintes
 * fejlécet váltja fel — öt menüpont és a felhasználói blokk mobilon már nem
 * fért ki egy sorban.
 */
export function AppShell({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth();
  const pathname = usePathname() ?? "/";
  const router = useRouter();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const isCinema = pathname.startsWith("/movies") || pathname.startsWith("/series");
  const isPublic = PUBLIC_ROUTES.some((route) => pathname.startsWith(route));
  const theme = isCinema ? THEMES.cinema : THEMES.standard;

  useEffect(() => {
    if (!drawerOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setDrawerOpen(false);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [drawerOpen]);

  if (isPublic || !user) {
    return <div className="flex min-h-dvh flex-1 flex-col">{children}</div>;
  }

  async function handleLogout() {
    await logout();
    router.replace("/login");
  }

  const closeDrawer = () => setDrawerOpen(false);

  const navigation = (
    <nav aria-label="Fő navigáció" className="flex h-full flex-col p-3">
      <Link href="/" onClick={closeDrawer} className="mb-5 flex items-center gap-2.5 rounded-lg px-2 py-1.5">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 to-violet-500 text-white shadow-sm">
          <PlayIcon className="h-3.5 w-3.5 translate-x-px" />
        </span>
        <span className="text-[15px] font-semibold tracking-tight">BenzoLak</span>
      </Link>

      <ul className="space-y-0.5">
        {NAV_ITEMS.filter((item) => !item.adminOnly || user.role === "ADMIN").map((item) => {
          const active = item.isActive(pathname);
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                onClick={closeDrawer}
                aria-current={active ? "page" : undefined}
                className={`flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors ${
                  active ? theme.active : theme.item
                }`}
              >
                {item.icon}
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>

      <div className={`mt-auto border-t pt-3 ${theme.divider}`}>
        <div className="flex items-center gap-2.5 px-1.5 py-1">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent-soft text-sm font-semibold uppercase text-accent">
            {user.username.charAt(0)}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{user.username}</p>
            <p className={`truncate text-xs ${theme.muted}`}>{user.role === "ADMIN" ? "Rendszergazda" : "Felhasználó"}</p>
          </div>
          <button
            type="button"
            onClick={() => void handleLogout()}
            aria-label="Kijelentkezés"
            title="Kijelentkezés"
            className={`rounded-md p-1.5 transition-colors ${theme.item}`}
          >
            <LogoutIcon className="h-4 w-4" />
          </button>
        </div>
      </div>
    </nav>
  );

  return (
    <div className={`flex min-h-dvh flex-1 ${isCinema ? "bg-zinc-950" : ""}`}>
      <aside className={`sticky top-0 hidden h-dvh w-60 shrink-0 border-r lg:block ${theme.sidebar}`}>{navigation}</aside>

      {drawerOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px] animate-fade-in" onClick={closeDrawer} />
          <aside className={`absolute inset-y-0 left-0 w-72 max-w-[85vw] border-r shadow-elevated animate-slide-in-left ${theme.sidebar}`}>
            <button
              type="button"
              onClick={closeDrawer}
              aria-label="Menü bezárása"
              className={`absolute right-3 top-3.5 rounded-md p-1.5 ${theme.item}`}
            >
              <CloseIcon className="h-4 w-4" />
            </button>
            {navigation}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className={`sticky top-0 z-30 flex h-14 items-center gap-3 border-b px-4 backdrop-blur-lg lg:hidden ${theme.mobileBar}`}>
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Menü megnyitása"
            className={`-ml-1.5 rounded-md p-1.5 ${theme.item}`}
          >
            <MenuIcon className="h-5 w-5" />
          </button>
          <span className="text-[15px] font-semibold tracking-tight">BenzoLak</span>
        </header>
        <main className="flex min-w-0 flex-1 flex-col">{children}</main>
      </div>
    </div>
  );
}
