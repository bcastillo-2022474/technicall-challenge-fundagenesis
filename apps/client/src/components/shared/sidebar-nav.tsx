"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutDashboard, FileText, BarChart3 } from "lucide-react";

const navItems = [
  { href: "/", label: "Cola de Solicitudes", icon: LayoutDashboard, match: (path: string) => path === "/" },
  {
    href: "/",
    label: "Análisis Activo",
    icon: FileText,
    match: (path: string) => path.startsWith("/solicitudes/"),
  },
  { href: "/metricas", label: "Métricas de Portafolio", icon: BarChart3, match: (path: string) => path === "/metricas" },
] as const;

export function SidebarNav() {
  const pathname = usePathname();

  return (
    <div className="flex h-full w-64 flex-col border-r border-[#4A5568] bg-[#1A1A1A] text-[#F5F7F8]">
      <div className="border-b border-[#4A5568]/30 p-6">
        <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight">
          <div className="flex h-8 w-8 items-center justify-center rounded bg-[#004D40]">
            <span className="font-mono text-xs text-white">CF</span>
          </div>
          CrediFlow <span className="text-[#004D40]">PyME</span>
        </h1>
      </div>

      <nav className="flex-1 space-y-1 px-3 py-6">
        {navItems.map((item) => {
          const active = item.match(pathname);
          return (
            <Link
              key={item.label}
              href={item.href}
              className={`flex w-full items-center gap-3 rounded px-4 py-3 text-sm font-medium transition-colors ${
                active ? "bg-[#004D40] text-white shadow-sm" : "text-[#4A5568] hover:bg-white/5 hover:text-white"
              }`}
            >
              <item.icon size={18} />
              {item.label}
            </Link>
          );
        })}
      </nav>

      <div className="bg-black/20 p-6">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#4A5568] text-xs">JD</div>
          <div className="flex flex-col">
            <span className="text-xs font-semibold">Juan Delgado</span>
            <span className="text-[10px] text-[#4A5568]">Analista Senior</span>
          </div>
        </div>
      </div>
    </div>
  );
}
