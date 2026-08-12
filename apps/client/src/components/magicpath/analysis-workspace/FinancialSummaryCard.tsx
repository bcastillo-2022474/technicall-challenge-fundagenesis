import React from 'react';
import { BarChart3, Clock3, Landmark, Percent, ShieldCheck } from 'lucide-react';
import type { Indicadores } from '@origination/contract';

interface IndicatorMetric {
  id: string;
  label: string;
  formula: string;
  value: string;
  icon: React.ComponentType<{
    size?: number;
    className?: string;
  }>;
}

function buildIndicators(indicadores: Indicadores): IndicatorMetric[] {
  return [
    {
      id: 'razon-endeudamiento',
      label: 'Razon de Endeudamiento',
      formula: 'pasivos / activos',
      value: indicadores.razon_endeudamiento,
      icon: ShieldCheck,
    },
    {
      id: 'margen-neto',
      label: 'Margen Neto',
      formula: 'utilidad_neta / ventas_anuales',
      value: indicadores.margen_neto,
      icon: Percent,
    },
    {
      id: 'cobertura-servicio-deuda',
      label: 'Cobertura Servicio de Deuda',
      formula: 'cubre deuda nueva + vigente',
      value: indicadores.cobertura_servicio_deuda,
      icon: Landmark,
    },
    {
      id: 'relacion-monto-ventas',
      label: 'Relacion Monto/Ventas',
      formula: 'monto_solicitado / ventas_anuales',
      value: indicadores.relacion_monto_ventas,
      icon: BarChart3,
    },
    {
      id: 'antiguedad',
      label: 'Antiguedad',
      formula: 'meses_operacion',
      value: `${indicadores.antiguedad_meses} meses`,
      icon: Clock3,
    },
  ];
}

export const FinancialSummaryCard: React.FC<{ indicadores: Indicadores }> = ({ indicadores }) => {
  const indicators = buildIndicators(indicadores);
  return <div className="bg-[#2C2F35] border border-[#454950] shadow-sm rounded-none">
      <div className="bg-[#22252A] border-b border-[#454950] px-4 py-2">
        <h3 className="text-[11px] font-bold text-[#F5F5F0] uppercase tracking-widest">
          Indicadores Deterministas (Hechos)
        </h3>
      </div>
      <div className="divide-y divide-[#3A3D43] p-2">
        {indicators.map(indicator => <div key={indicator.id} className="grid grid-cols-[2rem_minmax(0,1fr)_5.5rem] items-center gap-3 px-2 py-3">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center text-[#B7BBC0]" aria-hidden="true">
              <indicator.icon size={16} />
            </span>
            <span className="min-w-0">
              <span className="block text-xs font-semibold uppercase tracking-wider text-[#B7BBC0]">
                {indicator.label}
              </span>
              <span className="mt-0.5 block truncate font-mono text-[10px] text-[#858A92]">
                {indicator.formula}
              </span>
            </span>
            <span className="text-right font-mono text-lg font-bold text-[#F5F5F0]">
              {indicator.value}
            </span>
          </div>)}
      </div>
    </div>;
};