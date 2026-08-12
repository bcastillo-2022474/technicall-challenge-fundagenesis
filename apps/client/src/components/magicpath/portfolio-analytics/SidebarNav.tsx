import React from 'react';
import { LayoutDashboard, FileText, BarChart3, Settings, LogOut } from 'lucide-react';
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
    label: 'Bandeja de Entrada',
    icon: LayoutDashboard
  }, {
    id: 'analysis',
    label: 'Análisis Activo',
    icon: FileText
  }, {
    id: 'metrics',
    label: 'Métricas de Portafolio',
    icon: BarChart3
  }] as const;
  return <div className="flex flex-col h-full w-64 bg-[#1A1A1A] text-[#F5F7F8] border-r border-[#4A5568]">
      <div className="p-6 border-b border-[#4A5568]/30">
        <h1 className="text-xl font-bold tracking-tight flex items-center gap-2">
          <div className="w-8 h-8 bg-[#004D40] rounded flex items-center justify-center">
            <span className="text-white text-xs font-mono">CF</span>
          </div>
          CrediFlow <span className="text-[#004D40]">PyME</span>
        </h1>
      </div>

      <nav className="flex-1 py-6 px-3 space-y-1">
        {navItems.map(item => <button key={item.id} onClick={() => onNavigate?.(item.id)} className={`w-full flex items-center gap-3 px-4 py-3 rounded text-sm font-medium transition-colors ${activeRoute === item.id ? 'bg-[#004D40] text-white shadow-sm' : 'text-[#4A5568] hover:bg-white/5 hover:text-white'}`}>
            <item.icon size={18} />
            {item.label}
          </button>)}
      </nav>

      <div className="p-4 border-t border-[#4A5568]/30 space-y-1">
        <button className="w-full flex items-center gap-3 px-4 py-2 text-sm font-medium text-[#4A5568] hover:text-white transition-colors">
          <Settings size={18} />
          Configuración
        </button>
        <button className="w-full flex items-center gap-3 px-4 py-2 text-sm font-medium text-red-400 hover:text-red-300 transition-colors">
          <LogOut size={18} />
          Cerrar Sesión
        </button>
      </div>

      <div className="p-6 bg-black/20">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-full bg-[#4A5568] flex items-center justify-center text-xs">
            JD
          </div>
          <div className="flex flex-col">
            <span className="text-xs font-semibold">Juan Delgado</span>
            <span className="text-[10px] text-[#4A5568]">Analista Senior</span>
          </div>
        </div>
      </div>
    </div>;
};