import React from 'react';
import { CalendarDays, ChevronDown, ArrowUpRight } from 'lucide-react';
import { SidebarNav } from './SidebarNav';
type DecisionKey = 'APROBADO' | 'RECHAZADO' | 'ESCALADO_A_COMITE';
type EstadoKey = 'EN_FIRME' | 'PENDIENTE_AUTORIZACION';
type DecisionMetric = {
  key: DecisionKey;
  label: string;
  value: number;
  colorClass: string;
  textClass: string;
  mpid?: string;
};
type EstadoMetric = {
  key: EstadoKey;
  label: string;
  value: number;
  colorClass: string;
  textClass: string;
  mpid?: string;
};
type RecentDictamen = {
  id_dictamen: string;
  nombre_empresa: string;
  monto_recomendado: string;
  decision: DecisionKey;
  estado: EstadoKey;
  modelo: string;
  created_at: string;
  mpid?: string;
};
const totalDictamenes = 47;
const montoPromedioRecomendado = 'Q 487,250';
const tasaEscalamiento = 0.149;
const solicitudesPorDecision: DecisionMetric[] = [{
  key: 'APROBADO',
  label: 'APROBADO',
  value: 29,
  colorClass: 'bg-[#16734B]',
  textClass: 'text-[#16734B]'
}, {
  key: 'RECHAZADO',
  label: 'RECHAZADO',
  value: 11,
  colorClass: 'bg-[#B34444]',
  textClass: 'text-[#B34444]'
}, {
  key: 'ESCALADO_A_COMITE',
  label: 'ESCALADO_A_COMITE',
  value: 7,
  colorClass: 'bg-[#B07818]',
  textClass: 'text-[#B07818]'
}];
const solicitudesPorEstado: EstadoMetric[] = [{
  key: 'EN_FIRME',
  label: 'EN_FIRME',
  value: 36,
  colorClass: 'bg-[#164E47]',
  textClass: 'text-[#164E47]'
}, {
  key: 'PENDIENTE_AUTORIZACION',
  label: 'PENDIENTE_AUTORIZACION',
  value: 11,
  colorClass: 'bg-[#C06B22]',
  textClass: 'text-[#A55418]'
}];
const ultimosDictamenes: RecentDictamen[] = [{
  id_dictamen: '4f6d8f20-7c1a-4b5f-a40f-9128d9a0c117',
  nombre_empresa: 'Distribuidora La Ceiba',
  monto_recomendado: 'Q 650,000',
  decision: 'APROBADO',
  estado: 'EN_FIRME',
  modelo: 'gemini-3.1-flash-lite',
  created_at: '13 Jul 2024, 07:41'
}, {
  id_dictamen: 'a93b1f4e-2368-44a8-bcb9-54bfa7c5a9d2',
  nombre_empresa: 'Agroinsumos del Sur',
  monto_recomendado: 'Q 480,000',
  decision: 'ESCALADO_A_COMITE',
  estado: 'PENDIENTE_AUTORIZACION',
  modelo: 'gemini-3.1-flash-lite',
  created_at: '12 Jul 2024, 18:12'
}, {
  id_dictamen: 'd21f59e0-9d41-4b36-b2c0-77f17d8162ec',
  nombre_empresa: 'Textiles Maya S.A.',
  monto_recomendado: 'Q 0',
  decision: 'RECHAZADO',
  estado: 'EN_FIRME',
  modelo: 'gemini-3.1-flash-lite',
  created_at: '12 Jul 2024, 15:29'
}, {
  id_dictamen: '71acaf55-5837-4f2b-bcb2-8e0e7bb24a3d',
  nombre_empresa: 'Construcciones Roca',
  monto_recomendado: 'Q 925,000',
  decision: 'APROBADO',
  estado: 'EN_FIRME',
  modelo: 'gemini-3.1-flash-lite',
  created_at: '11 Jul 2024, 11:08'
}, {
  id_dictamen: '0b672de8-6d26-4a75-b552-cd6b0a48231f',
  nombre_empresa: 'TecnoServicios GT',
  monto_recomendado: 'Q 210,000',
  decision: 'APROBADO',
  estado: 'PENDIENTE_AUTORIZACION',
  modelo: 'gemini-3.1-flash-lite',
  created_at: '10 Jul 2024, 16:44'
}];
const aprobados = solicitudesPorDecision.find(item => item.key === 'APROBADO')?.value ?? 0;
const rechazados = solicitudesPorDecision.find(item => item.key === 'RECHAZADO')?.value ?? 0;
const maxDecisionValue = Math.max(...solicitudesPorDecision.map(item => item.value));
const maxEstadoValue = Math.max(...solicitudesPorEstado.map(item => item.value));
const formatPercent = (value: number, total: number) => `${(value / total * 100).toFixed(1)}%`;
const truncateUuid = (id: string) => `${id.slice(0, 8)}…${id.slice(-4)}`;
const decisionBadgeClass = (decision: DecisionKey) => {
  if (decision === 'APROBADO') {
    return 'border-[#16734B]/25 bg-[#16734B]/10 text-[#16734B]';
  }
  if (decision === 'RECHAZADO') {
    return 'border-[#B34444]/25 bg-[#B34444]/10 text-[#B34444]';
  }
  return 'border-[#B07818]/30 bg-[#B07818]/10 text-[#8A5B10]';
};
const estadoBadgeClass = (estado: EstadoKey) => {
  if (estado === 'EN_FIRME') {
    return 'border-[#164E47] bg-[#164E47] text-white';
  }
  return 'border-[#C06B22] bg-white text-[#A55418]';
};
export const PortfolioAnalytics: React.FC = () => {
  return <main className="flex min-h-screen bg-[#F5F7F8] text-[#1A1A1A]">
      <aside className="hidden h-screen shrink-0 md:block md:w-60 lg:fixed lg:inset-y-0 lg:left-0">
        <SidebarNav activeRoute="metrics" />
      </aside>

      <section className="min-w-0 flex-1 lg:ml-60">
        <div className="mx-auto max-w-[1440px] px-5 py-6 sm:px-8 lg:px-10">
          <header className="mb-7 flex flex-col gap-5 border-b border-[#CBD3D6] pb-6 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <p className="mb-2 font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-[#0F766E]">
                <span>Reporte de portafolio / GET /metricas</span>
              </p>
              <h1 className="text-[26px] font-bold leading-tight tracking-[-0.03em]">
                <span>Métricas de Portafolio</span>
              </h1>
              <p className="mt-1 text-sm text-[#68777D]">
                <span>Resumen del período: Julio 2024</span>
              </p>
            </div>
            <button className="flex h-10 items-center gap-3 border border-[#AEB9BD] bg-white px-3 text-left text-xs font-medium text-[#34434A] transition-colors hover:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30" aria-label="Seleccionar rango de fechas" type="button">
              <CalendarDays size={15} className="text-[#0F766E]" aria-hidden="true" />
              <span>[01 Jul 2024 → 13 Jul 2024]</span>
              <ChevronDown size={14} className="text-[#68777D]" aria-hidden="true" />
            </button>
          </header>

          <section aria-labelledby="kpi-heading" className="mb-6">
            <h2 id="kpi-heading" className="sr-only">
              <span>Indicadores principales respaldados por MetricasCartera</span>
            </h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <article className="min-h-[132px] border border-[#CBD3D6] bg-white p-5">
                <p className="max-w-[210px] text-[11px] font-bold uppercase leading-snug tracking-[0.08em] text-[#68777D]">
                  <span>Total Dictamenes</span>
                </p>
                <p className="mt-4 font-mono text-[27px] font-bold tracking-[-0.04em] text-[#1A1A1A]">
                  <span>{totalDictamenes}</span>
                </p>
                <p className="mt-1 text-xs text-[#68777D]">
                  <span>dictamenes registrados</span>
                </p>
              </article>

              <article className="min-h-[132px] border border-[#CBD3D6] bg-white p-5">
                <p className="max-w-[230px] text-[11px] font-bold uppercase leading-snug tracking-[0.08em] text-[#68777D]">
                  <span>Monto Promedio Recomendado</span>
                </p>
                <p className="mt-4 font-mono text-[27px] font-bold tracking-[-0.04em] text-[#0F766E]">
                  <span>{montoPromedioRecomendado}</span>
                </p>
                <p className="mt-1 text-xs text-[#68777D]">
                  <span>promedio recomendado por el agente</span>
                </p>
              </article>

              <article className="min-h-[132px] border border-[#CBD3D6] bg-white p-5">
                <p className="max-w-[210px] text-[11px] font-bold uppercase leading-snug tracking-[0.08em] text-[#68777D]">
                  <span>Tasa de Escalamiento</span>
                </p>
                <p className="mt-4 font-mono text-[27px] font-bold tracking-[-0.04em] text-[#B07818]">
                  <span>{(tasaEscalamiento * 100).toFixed(1)}%</span>
                </p>
                <p className="mt-1 text-xs text-[#68777D]">
                  <span>solicitudes enviadas a comite</span>
                </p>
              </article>

              <article className="min-h-[132px] border border-[#CBD3D6] bg-white p-5">
                <p className="max-w-[210px] text-[11px] font-bold uppercase leading-snug tracking-[0.08em] text-[#68777D]">
                  <span>Aprobados vs Rechazados</span>
                </p>
                <div className="mt-4 flex items-end gap-5">
                  <p className="font-mono text-[24px] font-bold tracking-[-0.04em] text-[#16734B]">
                    <span>{aprobados}</span>
                    <span className="ml-1 font-body text-[11px] font-bold uppercase tracking-[0.08em]">aprobados</span>
                  </p>
                  <p className="font-mono text-[24px] font-bold tracking-[-0.04em] text-[#B34444]">
                    <span>{rechazados}</span>
                    <span className="ml-1 font-body text-[11px] font-bold uppercase tracking-[0.08em]">rechazados</span>
                  </p>
                </div>
                <p className="mt-1 text-xs text-[#68777D]">
                  <span>calculado de solicitudes_por_decision</span>
                </p>
              </article>
            </div>
          </section>

          <section className="mb-6 grid grid-cols-1 gap-4 xl:grid-cols-[55fr_45fr]" aria-label="Distribuciones disponibles en MetricasCartera">
            <article className="border border-[#CBD3D6] bg-white p-5">
              <div className="mb-6 flex items-start justify-between gap-4">
                <div>
                  <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#0F766E]">
                    <span>solicitudes_por_decision[]</span>
                  </p>
                  <h2 className="mt-1 text-base font-bold">
                    <span>Distribucion por Decision</span>
                  </h2>
                </div>
                <p className="font-mono text-[11px] text-[#68777D]">
                  <span>{totalDictamenes} total</span>
                </p>
              </div>

              <div className="space-y-5">
                {solicitudesPorDecision.map(decision => <div key={decision.key}>
                    <div className="mb-2 flex items-center justify-between gap-3 text-xs">
                      <span className="truncate font-bold tracking-wide text-[#34434A]">{decision.label}</span>
                      <span className="shrink-0 font-mono text-[#68777D]">
                        <strong className="font-mono text-[#1A1A1A]">{decision.value}</strong>
                        <span className="ml-2 text-[11px]">{formatPercent(decision.value, totalDictamenes)}</span>
                      </span>
                    </div>
                    <div className="h-8 bg-[#EEF1F2]" aria-hidden="true">
                      <div className={`flex h-full items-center justify-end px-2 text-[10px] font-bold text-white ${decision.colorClass}`} style={{
                    width: `${Math.max(decision.value / maxDecisionValue * 100, 18)}%`
                  }}>
                        <span>{decision.value}</span>
                      </div>
                    </div>
                  </div>)}
              </div>
              <p className="mt-5 border-t border-[#E1E7E9] pt-3 font-mono text-[10px] uppercase tracking-[0.1em] text-[#879398]">
                <span>fuente: solicitudes_por_decision[]</span>
              </p>
            </article>

            <article className="border border-[#CBD3D6] bg-white p-5">
              <div className="mb-6">
                <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#0F766E]">
                  <span>solicitudes_por_estado[]</span>
                </p>
                <h2 className="mt-1 text-base font-bold">
                  <span>Distribucion por Estado</span>
                </h2>
              </div>

              <div className="mb-6 flex h-10 overflow-hidden border border-[#CBD3D6] bg-[#EEF1F2]" aria-label="Distribucion compacta por estado">
                {solicitudesPorEstado.map(estado => <div key={estado.key} className={`flex items-center justify-center px-2 font-mono text-[10px] font-bold text-white ${estado.colorClass}`} style={{
                width: `${estado.value / totalDictamenes * 100}%`
              }}>
                    <span>{estado.value}</span>
                  </div>)}
              </div>

              <div className="space-y-4">
                {solicitudesPorEstado.map(estado => <div key={estado.key}>
                    <div className="mb-2 flex items-center justify-between gap-3 text-xs">
                      <span className={`truncate font-bold tracking-wide ${estado.textClass}`}>{estado.label}</span>
                      <span className="shrink-0 font-mono text-[#68777D]">
                        <strong className="font-mono text-[#1A1A1A]">{estado.value}</strong>
                        <span className="ml-2 text-[11px]">{formatPercent(estado.value, totalDictamenes)}</span>
                      </span>
                    </div>
                    <div className="h-5 bg-[#EEF1F2]" aria-hidden="true">
                      <div className={estado.colorClass} style={{
                    width: `${Math.max(estado.value / maxEstadoValue * 100, 22)}%`,
                    height: '100%'
                  }} />
                    </div>
                  </div>)}
              </div>

              <p className="mt-5 text-xs leading-relaxed text-[#5E6E74]">
                <span>PENDIENTE_AUTORIZACION requiere confirmacion del analista</span>
              </p>
              <p className="mt-3 border-t border-[#E1E7E9] pt-3 font-mono text-[10px] uppercase tracking-[0.1em] text-[#879398]">
                <span>fuente: solicitudes_por_estado[]</span>
              </p>
            </article>
          </section>

          <section className="border border-[#CBD3D6] bg-white" aria-labelledby="decisions-heading">
            <div className="flex flex-col gap-3 border-b border-[#CBD3D6] p-5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#0F766E]">
                  <span>GET /dictamenes</span>
                </p>
                <h2 id="decisions-heading" className="mt-1 text-base font-bold">
                  <span>Ultimos Dictamenes Registrados</span>
                </h2>
              </div>
              <button className="flex items-center gap-1 text-xs font-semibold text-[#0F766E] hover:underline" type="button">
                <span>Ver registro completo</span>
                <ArrowUpRight size={13} aria-hidden="true" />
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1040px] table-fixed border-collapse">
                <thead>
                  <tr>
                    <th className="w-[140px]">id_dictamen</th>
                    <th className="w-[220px]">nombre_empresa</th>
                    <th className="w-[140px]">monto_recomendado</th>
                    <th className="w-[170px]">decision</th>
                    <th className="w-[210px]">estado</th>
                    <th className="w-[170px]">modelo</th>
                    <th className="w-[150px]">created_at</th>
                  </tr>
                </thead>
                <tbody>
                  {ultimosDictamenes.map(row => <tr key={row.id_dictamen} className="hover:bg-[#F8FAFA]">
                      <td className="truncate font-mono text-xs text-[#68777D]" title={row.id_dictamen}>
                        {truncateUuid(row.id_dictamen)}
                      </td>
                      <td className="truncate font-medium text-[#34434A]">{row.nombre_empresa}</td>
                      <td className="font-mono text-xs text-[#1A1A1A]">{row.monto_recomendado}</td>
                      <td>
                        <span className={`inline-flex items-center rounded-sm border px-2 py-0.5 text-[9px] font-bold tracking-widest ${decisionBadgeClass(row.decision)}`}>
                          {row.decision}
                        </span>
                      </td>
                      <td>
                        <span className={`inline-flex items-center rounded-sm border px-2 py-0.5 text-[9px] font-bold tracking-widest ${estadoBadgeClass(row.estado)}`}>
                          {row.estado}
                        </span>
                      </td>
                      <td className="truncate text-xs text-[#68777D]">{row.modelo}</td>
                      <td className="text-xs text-[#68777D]">{row.created_at}</td>
                    </tr>)}
                </tbody>
              </table>
            </div>
          </section>

          <footer className="py-5 text-right font-mono text-[10px] uppercase tracking-[0.08em] text-[#879398]">
            <span>Datos de GET /metricas — actualizado al 13 Jul 2024, 07:45 GT</span>
          </footer>
        </div>
      </section>
    </main>;
};