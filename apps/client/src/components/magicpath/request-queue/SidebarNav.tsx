import React from 'react';
import { LayoutDashboard, BarChart3, LogOut } from 'lucide-react';
interface SidebarNavProps {
  activeRoute?: 'queue' | 'analysis' | 'metrics';
  onNavigate?: (route: 'queue' | 'analysis' | 'metrics') => void;
}
export const SidebarNav: React.FC<SidebarNavProps> = ({
  activeRoute = 'queue',
  onNavigate
}) => {
  const navItems = [{
    id: 'queue',
    label: 'Cola de Solicitudes',
    icon: LayoutDashboard
  }, {
    id: 'metrics',
    label: 'Métricas de Portafolio',
    icon: BarChart3
  }] as const;
  return <div className="flex h-full w-64 flex-col border-r border-[#373A40] bg-[#15171A] text-[#F5F5F0]">
    <header className="border-b border-[#373A40] px-5 py-6">
      <div className="flex items-center gap-3">
        <span className="flex h-8 w-8 items-center justify-center border border-[#D4850A] font-mono text-[11px] font-bold text-[#D4850A]">CF</span>
        <div><h2 className="text-base font-semibold tracking-tight">CrediFlow</h2><p className="font-mono text-[9px] uppercase tracking-[0.2em] text-[#738089]">PyME Assistant</p></div>
      </div>
    </header>
    <nav aria-label="Navegación principal" className="flex-1 space-y-1 px-3 py-6">
      <p className="mb-3 px-3 font-mono text-[9px] uppercase tracking-[0.2em] text-[#687078]">Workspace</p>
      {navItems.map(item => <button key={item.id} onClick={() => onNavigate?.(item.id)} className={`flex w-full items-center gap-3 border-l-2 px-3 py-3 text-left text-xs font-medium transition-colors ${activeRoute === item.id ? 'border-[#D4850A] bg-[#D4850A]/10 text-[#F0B34B]' : 'border-transparent text-[#8A9299] hover:bg-[#23262B] hover:text-[#F5F5F0]'}`}><item.icon size={16} aria-hidden="true" /><span>{item.label}</span></button>)}
    </nav>
    <footer className="border-t border-[#373A40]">
      <div className="flex items-center gap-3 px-5 py-4"><span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#34383E] font-mono text-[10px] text-[#D9DAD5]">JD</span><div><p className="text-xs font-medium">Juan Delgado</p><p className="font-mono text-[9px] uppercase tracking-wider text-[#737A82]">Analista Senior</p></div></div>
      <button className="flex w-full items-center gap-3 border-t border-[#373A40] px-5 py-3 text-xs text-[#899099] hover:text-[#D4850A]"><LogOut size={15} aria-hidden="true" /><span>Cerrar sesión</span></button>
    </footer>
  </div>;
};