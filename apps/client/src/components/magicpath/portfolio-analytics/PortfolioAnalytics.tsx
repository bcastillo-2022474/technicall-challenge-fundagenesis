'use client';

import React from 'react';
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { SidebarNav } from '@/components/shared/sidebar-nav';
import { useQueryParamState } from '@/hooks/use-query-param-state';
import { tsr } from '@/lib/tsr';

const PAGE_SIZE = 10;

type DecisionKey = 'APROBADO' | 'RECHAZADO' | 'ESCALADO_A_COMITE';
type EstadoKey = 'EN_FIRME' | 'PENDIENTE_AUTORIZACION';

const DECISION_STYLE: Record<DecisionKey, { colorClass: string; textClass: string }> = {
  APROBADO: { colorClass: 'bg-[#16734B]', textClass: 'text-[#16734B]' },
  RECHAZADO: { colorClass: 'bg-[#B34444]', textClass: 'text-[#B34444]' },
  ESCALADO_A_COMITE: { colorClass: 'bg-[#B07818]', textClass: 'text-[#B07818]' },
};

const ESTADO_STYLE: Record<EstadoKey, { colorClass: string; textClass: string }> = {
  EN_FIRME: { colorClass: 'bg-[#164E47]', textClass: 'text-[#164E47]' },
  PENDIENTE_AUTORIZACION: { colorClass: 'bg-[#C06B22]', textClass: 'text-[#A55418]' },
};

const formatPercent = (value: number, total: number) => (total > 0 ? `${((value / total) * 100).toFixed(1)}%` : '0.0%');
const truncateUuid = (id: string) => `${id.slice(0, 8)}…${id.slice(-4)}`;
const formatMonto = (value: string | null) =>
  value ? `Q ${Number(value).toLocaleString('es-GT', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}` : '—';
const formatDate = (iso: string) =>
  new Date(iso).toLocaleString('es-GT', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

const decisionBadgeClass = (decision: DecisionKey) => {
  if (decision === 'APROBADO') return 'border-[#16734B]/25 bg-[#16734B]/10 text-[#16734B]';
  if (decision === 'RECHAZADO') return 'border-[#B34444]/25 bg-[#B34444]/10 text-[#B34444]';
  return 'border-[#B07818]/30 bg-[#B07818]/10 text-[#8A5B10]';
};
const estadoBadgeClass = (estado: EstadoKey) => {
  if (estado === 'EN_FIRME') return 'border-[#164E47] bg-[#164E47] text-white';
  return 'border-[#C06B22] bg-white text-[#A55418]';
};

export const PortfolioAnalytics: React.FC = () => {
  const [{ page }, setParams] = useQueryParamState({ page: 1 });
  const { data: metricsData, isPending: isMetricsPending, isError: isMetricsError } = tsr.getMetrics.useQuery({
    queryKey: ['metricas'],
  });
  const { data: decisionsData } = tsr.listDecisions.useQuery({ queryKey: ['dictamenes'] });

  if (isMetricsPending) return <PortfolioAnalyticsSkeleton />;
  if (isMetricsError || metricsData?.status !== 200) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#F5F7F8] text-[#1A1A1A]">
        <p className="text-sm text-[#B34444]">No se pudieron cargar las métricas.</p>
      </main>
    );
  }

  const metrics = metricsData.body;
  const allDictamenes = (decisionsData?.status === 200 ? decisionsData.body : [])
    .slice()
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const totalPages = Math.max(1, Math.ceil(allDictamenes.length / PAGE_SIZE));
  const ultimosDictamenes = allDictamenes.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const solicitudesPorDecision = metrics.solicitudes_por_decision.map((d) => ({
    key: d.decision as DecisionKey,
    label: d.decision,
    value: d.total,
    ...DECISION_STYLE[d.decision as DecisionKey],
  }));
  const solicitudesPorEstado = metrics.solicitudes_por_estado.map((e) => ({
    key: e.estado as EstadoKey,
    label: e.estado,
    value: e.total,
    ...ESTADO_STYLE[e.estado as EstadoKey],
  }));

  const aprobados = solicitudesPorDecision.find((item) => item.key === 'APROBADO')?.value ?? 0;
  const rechazados = solicitudesPorDecision.find((item) => item.key === 'RECHAZADO')?.value ?? 0;
  const maxDecisionValue = Math.max(1, ...solicitudesPorDecision.map((item) => item.value));
  const maxEstadoValue = Math.max(1, ...solicitudesPorEstado.map((item) => item.value));
  const totalDictamenes = metrics.total_dictamenes;

  return (
    <main className="flex min-h-screen bg-[#F5F7F8] text-[#1A1A1A]">
      <aside className="hidden h-screen shrink-0 md:block md:w-60 lg:fixed lg:inset-y-0 lg:left-0">
        <SidebarNav />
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
            </div>
            <button
              className="flex h-10 items-center gap-3 border border-[#AEB9BD] bg-white px-3 text-left text-xs font-medium text-[#34434A] transition-colors hover:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30"
              aria-label="Seleccionar rango de fechas"
              type="button"
            >
              <CalendarDays size={15} className="text-[#0F766E]" aria-hidden="true" />
              <span>Todo el período</span>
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
                  <span>Q {metrics.monto_promedio_recomendado.toLocaleString('es-GT', { maximumFractionDigits: 0 })}</span>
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
                  <span>{(metrics.tasa_escalamiento * 100).toFixed(1)}%</span>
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
                {solicitudesPorDecision.map((decision) => (
                  <div key={decision.key}>
                    <div className="mb-2 flex items-center justify-between gap-3 text-xs">
                      <span className="truncate font-bold tracking-wide text-[#34434A]">{decision.label}</span>
                      <span className="shrink-0 font-mono text-[#68777D]">
                        <strong className="font-mono text-[#1A1A1A]">{decision.value}</strong>
                        <span className="ml-2 text-[11px]">{formatPercent(decision.value, totalDictamenes)}</span>
                      </span>
                    </div>
                    <div className="h-8 bg-[#EEF1F2]" aria-hidden="true">
                      <div
                        className={`flex h-full items-center justify-end px-2 text-[10px] font-bold text-white ${decision.colorClass}`}
                        style={{ width: `${Math.max((decision.value / maxDecisionValue) * 100, decision.value > 0 ? 18 : 0)}%` }}
                      >
                        <span>{decision.value}</span>
                      </div>
                    </div>
                  </div>
                ))}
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
                {solicitudesPorEstado.map((estado) => (
                  <div
                    key={estado.key}
                    className={`flex items-center justify-center px-2 font-mono text-[10px] font-bold text-white ${estado.colorClass}`}
                    style={{ width: `${totalDictamenes > 0 ? (estado.value / totalDictamenes) * 100 : 0}%` }}
                  >
                    <span>{estado.value}</span>
                  </div>
                ))}
              </div>

              <div className="space-y-4">
                {solicitudesPorEstado.map((estado) => (
                  <div key={estado.key}>
                    <div className="mb-2 flex items-center justify-between gap-3 text-xs">
                      <span className={`truncate font-bold tracking-wide ${estado.textClass}`}>{estado.label}</span>
                      <span className="shrink-0 font-mono text-[#68777D]">
                        <strong className="font-mono text-[#1A1A1A]">{estado.value}</strong>
                        <span className="ml-2 text-[11px]">{formatPercent(estado.value, totalDictamenes)}</span>
                      </span>
                    </div>
                    <div className="h-5 bg-[#EEF1F2]" aria-hidden="true">
                      <div
                        className={estado.colorClass}
                        style={{ width: `${Math.max((estado.value / maxEstadoValue) * 100, estado.value > 0 ? 22 : 0)}%`, height: '100%' }}
                      />
                    </div>
                  </div>
                ))}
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
                  <span>Últimos Dictámenes Registrados</span>
                </h2>
              </div>
              <p className="font-mono text-xs text-[#68777D]">
                {allDictamenes.length
                  ? `${(page - 1) * PAGE_SIZE + 1}–${Math.min(page * PAGE_SIZE, allDictamenes.length)} de ${allDictamenes.length}`
                  : '0 dictámenes'}
              </p>
            </div>
            <div className="overflow-x-auto">
              <div className="min-w-[1040px]">
                <table className="w-full table-fixed border-collapse">
                  <caption className="sr-only">Últimos dictámenes registrados</caption>
                  <colgroup>
                    <col className="w-[140px]" />
                    <col className="w-[220px]" />
                    <col className="w-[140px]" />
                    <col className="w-[170px]" />
                    <col className="w-[210px]" />
                    <col className="w-[170px]" />
                    <col className="w-[150px]" />
                  </colgroup>
                  <thead className="bg-[#F5F7F8]">
                    <tr>
                      {['id_dictamen', 'nombre_empresa', 'monto_recomendado', 'decision', 'estado', 'modelo', 'created_at'].map((heading) => (
                        <th
                          key={heading}
                          className="border-b border-[#CBD3D6] px-4 py-3 text-left font-mono text-[10px] font-bold uppercase tracking-widest text-[#68777D]"
                        >
                          {heading}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {ultimosDictamenes.map((row) => (
                      <tr key={row.id_dictamen} className="hover:bg-[#F8FAFA]">
                        <td className="truncate border-b border-[#E1E7E9] px-4 py-3 font-mono text-xs text-[#68777D]" title={row.id_dictamen}>
                          {truncateUuid(row.id_dictamen)}
                        </td>
                        <td className="truncate border-b border-[#E1E7E9] px-4 py-3 text-sm font-medium text-[#34434A]">{row.nombre_empresa}</td>
                        <td className="border-b border-[#E1E7E9] px-4 py-3 font-mono text-xs text-[#1A1A1A]">{formatMonto(row.monto_recomendado)}</td>
                        <td className="border-b border-[#E1E7E9] px-4 py-3">
                          <span className={`inline-flex items-center rounded-sm border px-2 py-0.5 text-[9px] font-bold tracking-widest ${decisionBadgeClass(row.decision as DecisionKey)}`}>
                            {row.decision}
                          </span>
                        </td>
                        <td className="border-b border-[#E1E7E9] px-4 py-3">
                          <span className={`inline-flex items-center rounded-sm border px-2 py-0.5 text-[9px] font-bold tracking-widest ${estadoBadgeClass(row.estado as EstadoKey)}`}>
                            {row.estado}
                          </span>
                        </td>
                        <td className="truncate border-b border-[#E1E7E9] px-4 py-3 text-xs text-[#68777D]">{row.modelo}</td>
                        <td className="border-b border-[#E1E7E9] px-4 py-3 text-xs text-[#68777D]">{formatDate(row.created_at)}</td>
                      </tr>
                    ))}
                    {ultimosDictamenes.length === 0 && (
                      <tr>
                        <td colSpan={7} className="border-b border-[#E1E7E9] py-6 text-center text-xs text-[#68777D]">
                          Aún no hay dictámenes registrados.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
            {allDictamenes.length > 0 && (
              <div className="flex items-center justify-end gap-2 border-t border-[#CBD3D6] px-5 py-3">
                <span className="mr-3 font-mono text-xs text-[#68777D]">
                  Página {page} de {totalPages}
                </span>
                <button
                  aria-label="Página anterior"
                  onClick={() => setParams({ page: Math.max(1, page - 1) })}
                  className="border border-[#CBD3D6] p-2 text-[#68777D] hover:border-[#0F766E] hover:text-[#0F766E] disabled:opacity-40"
                  disabled={page === 1}
                >
                  <ChevronLeft size={15} />
                </button>
                <button
                  aria-label="Página siguiente"
                  onClick={() => setParams({ page: Math.min(totalPages, page + 1) })}
                  className="border border-[#CBD3D6] p-2 text-[#68777D] hover:border-[#0F766E] hover:text-[#0F766E] disabled:opacity-40"
                  disabled={page === totalPages}
                >
                  <ChevronRight size={15} />
                </button>
              </div>
            )}
          </section>
        </div>
      </section>
    </main>
  );
};

function PortfolioAnalyticsSkeleton() {
  return (
    <main className="flex min-h-screen animate-pulse bg-[#F5F7F8] text-[#1A1A1A]">
      <aside className="hidden h-screen shrink-0 md:block md:w-60 lg:fixed lg:inset-y-0 lg:left-0 lg:bg-[#1A1A1A]" />
      <section className="min-w-0 flex-1 p-8 lg:ml-60">
        <div className="mb-6 h-8 w-64 rounded bg-[#E1E7E9]" />
        <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-32 rounded bg-[#E1E7E9]" />
          ))}
        </div>
        <div className="h-64 rounded bg-[#E1E7E9]" />
      </section>
    </main>
  );
}
