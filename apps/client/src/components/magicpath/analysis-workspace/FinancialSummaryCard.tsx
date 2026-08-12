import React from 'react';
import { AlertTriangle, BarChart3, Check, Clock3, Landmark, Percent, ShieldCheck } from 'lucide-react';
interface IndicatorMetric {
  id: string;
  label: string;
  formula: string;
  value: string;
  status: 'pass' | 'warn';
  icon: React.ComponentType<{
    size?: number;
    className?: string;
  }>;
}
const indicators: IndicatorMetric[] = [{
  id: 'razon-endeudamiento',
  label: 'Razon de Endeudamiento',
  formula: 'pasivos / activos',
  value: '0.5833',
  status: 'pass',
  icon: ShieldCheck
}, {
  id: 'margen-neto',
  label: 'Margen Neto',
  formula: 'utilidad_neta / ventas_anuales',
  value: '8.4%',
  status: 'pass',
  icon: Percent
}, {
  id: 'cobertura-servicio-deuda',
  label: 'Cobertura Servicio de Deuda',
  formula: 'cubre deuda nueva + vigente',
  value: '2.7x',
  status: 'pass',
  icon: Landmark
}, {
  id: 'relacion-monto-ventas',
  label: 'Relacion Monto/Ventas',
  formula: 'monto_solicitado / ventas_anuales',
  value: '0.21',
  status: 'pass',
  icon: BarChart3
}, {
  id: 'antiguedad',
  label: 'Antiguedad',
  formula: 'meses_operacion',
  value: '84 meses',
  status: 'pass',
  icon: Clock3
}];
export const FinancialSummaryCard: React.FC = () => {
  return <div className="bg-white border border-[#4A5568]/20 shadow-sm rounded-none">
      <div className="bg-[#F5F7F8] border-b border-[#4A5568]/20 px-4 py-2">
        <h3 className="text-[11px] font-bold text-[#1A1A1A] uppercase tracking-widest">
          Indicadores Deterministas (Factos)
        </h3>
      </div>
      <div className="divide-y divide-gray-100 p-2">
        {indicators.map(indicator => <div key={indicator.id} className="grid grid-cols-[2rem_minmax(0,1fr)_5.5rem_1.75rem] items-center gap-3 px-2 py-3">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center text-[#4A5568]" aria-hidden="true">
              <indicator.icon size={16} />
            </span>
            <span className="min-w-0">
              <span className="block text-xs font-semibold uppercase tracking-wider text-[#4A5568]">
                {indicator.label}
              </span>
              <span className="mt-0.5 block truncate font-mono text-[10px] text-[#718096]">
                {indicator.formula}
              </span>
            </span>
            <span className="text-right font-mono text-lg font-bold text-[#1A1A1A]">
              {indicator.value}
            </span>
            <span className={`flex h-7 w-7 shrink-0 items-center justify-center justify-self-end ${indicator.status === 'pass' ? 'text-green-600' : 'text-amber-600'}`} aria-label={indicator.status === 'pass' ? 'Cumple' : 'Advertencia'}>
              {indicator.status === 'pass' ? <Check size={16} /> : <AlertTriangle size={16} />}
            </span>
          </div>)}
      </div>
    </div>;
};