'use client';

import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Check, ChevronRight, FileSearch, Loader2, ScanSearch, ShieldCheck, X } from 'lucide-react';
import { SidebarNav } from '@/components/shared/sidebar-nav';
import { useAnalysisMachine } from '@/hooks/use-analysis-machine';
import { cn } from '@/lib/utils';
import { FinancialSummaryCard } from './FinancialSummaryCard';
import { PolicyCitation } from './PolicyCitation';
import { DecisionStatusBadge } from '@/components/magicpath/request-queue/DecisionStatusBadge';
import { tsr } from '@/lib/tsr';

const DECISION_THEME = {
  APROBADO: { border: 'border-[#3C7954]', bg: 'bg-[#202C27]', label: 'text-[#8AD6A9]', divider: 'border-[#395844]' },
  RECHAZADO: { border: 'border-[#9B4A4A]', bg: 'bg-[#2C2320]', label: 'text-[#E27474]', divider: 'border-[#584040]' },
  ESCALADO_A_COMITE: { border: 'border-[#B07818]', bg: 'bg-[#2C2620]', label: 'text-[#E2A33A]', divider: 'border-[#584C33]' },
} as const;

const STEP_LABELS: Record<string, { label: string; icon: typeof FileSearch }> = {
  obtener_solicitud: { label: 'Solicitud cargada', icon: FileSearch },
  calcular_indicadores: { label: 'Indicadores financieros calculados', icon: ScanSearch },
  evaluar_reglas_deterministas: { label: 'Reglas deterministas evaluadas', icon: ShieldCheck },
  buscar_politica: { label: 'Corpus de políticas consultado', icon: FileSearch },
  registrar_dictamen: { label: 'Dictamen registrado', icon: Check },
};

function stepMeta(herramienta: string) {
  const key = herramienta.split(' ')[0] ?? herramienta;
  return STEP_LABELS[key] ?? { label: herramienta, icon: FileSearch };
}

type LiveCitation = { id_politica: string; seccion: string; texto_literal: string };

function extractCitations(steps: { herramienta: string; resultado?: unknown }[]): LiveCitation[] {
  const seen = new Map<string, LiveCitation>();
  for (const step of steps) {
    if (!step.herramienta.startsWith('buscar_politica')) continue;
    const resultado = step.resultado;
    if (!Array.isArray(resultado)) continue;
    for (const item of resultado) {
      if (item && typeof item === 'object' && 'id_politica' in item) {
        const cita = item as LiveCitation;
        seen.set(cita.id_politica, cita);
      }
    }
  }
  return [...seen.values()];
}

interface AnalysisWorkspaceProps {
  id: string;
}

export const AnalysisWorkspace = ({ id }: AnalysisWorkspaceProps) => {
  const queryClient = useQueryClient();
  const { data: detailData, isPending: isDetailPending, isError: isDetailError } = tsr.getSolicitudDetail.useQuery({
    queryKey: ['solicitud-detail', id],
    queryData: { params: { id } },
  });
  const { data: decisionsData } = tsr.getDecisionsForCreditRequest.useQuery({
    queryKey: ['solicitud-dictamenes', id],
    queryData: { params: { id } },
  });
  const machine = useAnalysisMachine(id, () => {
    queryClient.invalidateQueries({ queryKey: ['solicitud-dictamenes', id] });
  });
  const confirmMutation = tsr.confirmDecision.useMutation({
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['solicitud-dictamenes', id] });
    },
  });

  if (isDetailPending) return <AnalysisWorkspaceSkeleton />;
  if (isDetailError || detailData?.status !== 200) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#1A1C20] text-[#F5F5F0]">
        <p className="font-mono text-sm text-[#E27474]">No se pudo cargar la solicitud.</p>
      </main>
    );
  }

  const { solicitud, indicadores, veredictos } = detailData.body;
  const persistedDictamenes = decisionsData?.status === 200 ? decisionsData.body : [];
  const latestPersisted = persistedDictamenes[persistedDictamenes.length - 1] ?? null;

  // Single machine, single status -- see use-analysis-machine.ts for the
  // full state chart. Every render decision below reads machine.state.status
  // directly; there is exactly one status at any instant, never two
  // independently-tracked hook statuses that can disagree with each other.
  const { state } = machine;
  const isChecking = state.status === 'checking';
  const isIdle = state.status === 'idle';
  const isActivelyStreaming = state.status === 'live' || state.status === 'polling';
  const isCancelling = state.status === 'cancelling';
  const isCancelled = state.status === 'cancelled';
  const isReconnected = state.status === 'polling';
  const hasError = state.status === 'error';

  const liveDictamen = state.status === 'done' ? state.dictamen : null;
  const liveFinalEstado = state.status === 'done' ? state.finalEstado : null;
  const displayDictamen = liveDictamen ?? latestPersisted;
  const displayEstado = liveDictamen ? liveFinalEstado : latestPersisted?.estado;
  const aplicableVeredictos = veredictos.veredictos.filter((v) => v.aplicable);
  const canConfirm = displayEstado === 'PENDIENTE_AUTORIZACION' && latestPersisted != null;
  const activeSteps = state.status === 'live' || state.status === 'polling' || state.status === 'cancelling' ? state.steps : [];
  const liveCitations = isActivelyStreaming ? extractCitations(activeSteps) : [];
  const decisionTheme = displayDictamen ? DECISION_THEME[displayDictamen.decision] : null;

  return (
    <div className="min-h-screen bg-[#1A1C20] text-[#F5F5F0] lg:flex">
      <aside className="shrink-0 lg:sticky lg:top-0 lg:h-screen">
        <SidebarNav />
      </aside>
      <main className="min-w-0 flex-1 pb-28">
        <header className="sticky top-0 z-10 border-b border-[#3A3D43] bg-[#1A1C20] px-6 py-5 lg:px-8">
          <div className="mx-auto max-w-[1400px]">
            <div className="mb-4 flex items-center gap-2 text-[11px] font-mono uppercase tracking-[0.18em] text-[#858A92]">
              <span>Cola</span>
              <ChevronRight size={13} />
              <span className="text-[#D4850A]">{solicitud.id_solicitud.slice(0, 8)}</span>
            </div>
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-3">
                  <h1 className="text-2xl font-bold tracking-tight text-[#F5F5F0]">{solicitud.nombre_empresa}</h1>
                  <span className="border border-[#555A62] px-2 py-1 text-[10px] font-mono uppercase tracking-widest text-[#B7BBC0]">
                    {solicitud.sector}
                  </span>
                </div>
                <p className="mt-1 text-xs text-[#858A92]">Expediente de crédito</p>
              </div>
            </div>
          </div>
        </header>

        <div className="mx-auto grid max-w-[1400px] gap-5 p-5 lg:grid-cols-[38%_62%] lg:p-8">
          <section aria-labelledby="request-data" className="space-y-5">
            <div className="border border-[#3A3D43] bg-[#2C2F35]">
              <div className="border-b border-[#454950] px-4 py-3">
                <h2 id="request-data" className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#B7BBC0]">
                  Datos de la solicitud
                </h2>
              </div>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-4 p-4">
                <div>
                  <dt className="text-[10px] uppercase tracking-widest text-[#858A92]">Monto solicitado</dt>
                  <dd className="mt-1 font-mono text-lg font-bold text-[#F5F5F0]">
                    Q {Number(solicitud.monto_solicitado).toLocaleString('es-GT', { minimumFractionDigits: 2 })}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase tracking-widest text-[#858A92]">Plazo solicitado</dt>
                  <dd className="mt-1 font-mono text-lg font-bold text-[#F5F5F0]">{solicitud.plazo_meses} meses</dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase tracking-widest text-[#858A92]">Garantía ofrecida</dt>
                  <dd className="mt-1 text-sm text-[#E0E1DD]">{solicitud.garantia_ofrecida}</dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase tracking-widest text-[#858A92]">Fecha de solicitud</dt>
                  <dd className="mt-1 font-mono text-sm text-[#E0E1DD]">{solicitud.fecha_solicitud}</dd>
                </div>
              </dl>
            </div>

            <div className="border border-[#70541F] border-l-4 bg-[#282823] p-4">
              <div className="mb-3 flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-[#E2A33A]">
                <AlertTriangle size={14} /> <span>Texto del solicitante — no verificado</span>
              </div>
              <p className="text-sm italic leading-6 text-[#D4D3C8]">{solicitud.destino_fondos}</p>
            </div>

            <FinancialSummaryCard indicadores={indicadores} />

            <div className="border border-[#3A3D43] bg-[#2C2F35]">
              <div className="border-b border-[#454950] px-4 py-3">
                <h2 className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#B7BBC0]">Checklist vs. Políticas Vigentes</h2>
                <p className="mt-1 text-[10px] text-[#858A92]">{aplicableVeredictos.length} validaciones precomputadas</p>
              </div>
              <ul className="divide-y divide-[#41444A]">
                {aplicableVeredictos.map((veredicto) => (
                  <li key={veredicto.id_politica} className="grid grid-cols-[1.5rem_minmax(0,1fr)] gap-3 px-4 py-3 text-xs">
                    <span
                      className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center border ${veredicto.cumple ? 'border-[#3D8E62] text-[#65C18C]' : 'border-[#9B4A4A] text-[#E27474]'}`}
                      aria-label={veredicto.cumple ? 'Cumple' : 'Advertencia'}
                    >
                      {veredicto.cumple ? <Check size={12} /> : <X size={12} />}
                    </span>
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                        <strong className="font-mono text-[10px] text-[#A7ABB1]">{veredicto.id_politica}</strong>
                        <span className="text-[#D5D6D1]">{veredicto.seccion}</span>
                      </span>
                      <span className="mt-1 block font-mono text-[10px] text-[#858A92]">{veredicto.detalle}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </section>

          <section aria-labelledby="analysis-log" className="space-y-5">
            {isChecking && !displayDictamen && (
              <div className="flex items-center justify-center gap-2 border border-[#3A3D43] bg-[#2C2F35] p-10 text-sm text-[#858A92]">
                <Loader2 size={14} className="animate-spin" /> Verificando estado del análisis…
              </div>
            )}

            {isIdle && !displayDictamen && (
              <div className="flex flex-col items-center justify-center gap-4 border border-[#3A3D43] bg-[#2C2F35] p-10 text-center">
                <p className="max-w-xs text-sm text-[#B7BBC0]">
                  Ejecuta el análisis del agente para generar un dictamen basado en las políticas vigentes.
                </p>
                <button
                  onClick={() => machine.start()}
                  className="inline-flex items-center gap-2 bg-[#D4850A] px-5 py-3 text-xs font-bold uppercase tracking-wide text-[#17181A] hover:bg-[#E3A02D] focus:outline-none focus:ring-2 focus:ring-[#F0B94A]"
                >
                  Iniciar Análisis
                </button>
              </div>
            )}

            {(isActivelyStreaming || isCancelling) && (
              <div className="space-y-5">
                <div className="border border-[#3A3D43] bg-[#2C2F35]">
                  <div className="flex items-center justify-between border-b border-[#454950] px-4 py-3">
                    <h2 className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.16em] text-[#B7BBC0]">
                      <Loader2 size={13} className="animate-spin text-[#D4850A]" />
                      {isCancelling ? 'Cancelando…' : isReconnected ? 'Análisis en curso (reconectado)…' : 'Agente trabajando…'}
                    </h2>
                    <button
                      onClick={() => machine.cancel()}
                      disabled={isCancelling}
                      className="text-[10px] font-bold uppercase tracking-widest text-[#E27474] hover:underline disabled:cursor-not-allowed disabled:opacity-40 disabled:no-underline"
                    >
                      Cancelar
                    </button>
                  </div>
                  <ul className="divide-y divide-[#41444A]">
                    {activeSteps.map((step, i) => {
                      const meta = stepMeta(step.herramienta);
                      return (
                        <li key={i} className="animate-in fade-in slide-in-from-left-2 flex items-center gap-2 px-4 py-3 text-xs duration-300">
                          <meta.icon size={13} className="shrink-0 text-[#65C18C]" />
                          <span className="text-[#D5D6D1]">{meta.label}</span>
                          {step.latencia_ms > 0 && <span className="ml-auto text-[10px] text-[#858A92]">{step.latencia_ms}ms</span>}
                        </li>
                      );
                    })}
                    <li className="flex items-center gap-2 px-4 py-3 text-xs text-[#858A92]">
                      <Loader2 size={12} className="shrink-0 animate-spin text-[#D4850A]" />
                      <span>{activeSteps.length === 0 ? 'Cargando contexto de la solicitud…' : 'Evaluando siguiente paso…'}</span>
                    </li>
                  </ul>
                </div>

                {liveCitations.length > 0 && (
                  <div>
                    <h2 className="mb-3 flex items-center gap-2 text-sm font-bold text-[#B7BBC0]">
                      <FileSearch size={14} className="text-[#D4850A]" /> Políticas consultadas hasta ahora
                    </h2>
                    <div className="space-y-3 [&>div]:!my-0">
                      {liveCitations.map((cita) => (
                        <div key={cita.id_politica} className="animate-in fade-in slide-in-from-left-3 duration-300">
                          <PolicyCitation policyId={cita.id_politica} section={cita.seccion} literalText={cita.texto_literal} />
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {hasError && (
              <div className="border border-[#9B4A4A] bg-[#2C2320] p-4">
                <p className="text-sm text-[#E27474]">Error durante el análisis: {state.status === 'error' ? state.message : ''}</p>
                <button onClick={() => machine.start()} className="mt-3 text-xs font-bold uppercase tracking-widest text-[#B7BBC0] hover:underline">
                  Reintentar
                </button>
              </div>
            )}

            {isCancelled && (
              <div className="border border-[#4B4E55] bg-[#2C2F35] p-4">
                <p className="text-sm text-[#B7BBC0]">Análisis cancelado.</p>
                <button onClick={() => machine.start()} className="mt-3 text-xs font-bold uppercase tracking-widest text-[#D4850A] hover:underline">
                  Iniciar de nuevo
                </button>
              </div>
            )}

            {displayDictamen && decisionTheme && (
              <div className="space-y-5">
                <div className={cn('animate-in fade-in slide-in-from-bottom-2 border p-5 duration-500', decisionTheme.border, decisionTheme.bg)}>
                  <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <p className={cn('mb-2 text-[10px] font-bold uppercase tracking-[0.18em]', decisionTheme.label)}>Resultado del dictamen</p>
                      <DecisionStatusBadge type={displayDictamen.decision} size="md" />
                    </div>
                    <div className="text-right">
                      <p className="text-[10px] uppercase tracking-widest text-[#858A92]">Riesgo / Confianza</p>
                      <p className="mt-1 font-mono text-sm font-bold text-[#E2A33A]">
                        {displayDictamen.nivel_riesgo} <span className="text-[#858A92]">|</span> {(displayDictamen.confianza * 100).toFixed(0)}%
                      </p>
                    </div>
                  </div>
                  <div className={cn('grid grid-cols-2 gap-4 border-t pt-4', decisionTheme.divider)}>
                    <div>
                      <p className="text-[10px] uppercase tracking-widest text-[#858A92]">Monto propuesto</p>
                      <p className="mt-1 font-mono text-xl font-bold text-[#F5F5F0]">
                        {displayDictamen.monto_recomendado
                          ? `Q ${Number(displayDictamen.monto_recomendado).toLocaleString('es-GT', { minimumFractionDigits: 2 })}`
                          : '—'}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] uppercase tracking-widest text-[#858A92]">Plazo propuesto</p>
                      <p className="mt-1 font-mono text-xl font-bold text-[#F5F5F0]">
                        {displayDictamen.plazo_recomendado_meses ? `${displayDictamen.plazo_recomendado_meses} meses` : '—'}
                      </p>
                    </div>
                  </div>
                </div>

                <div>
                  <h2 className="mb-3 text-sm font-bold">Políticas Citadas por el Agente</h2>
                  <div className="space-y-3 [&>div]:!my-0">
                    {displayDictamen.politicas_citadas.map((cita) => (
                      <PolicyCitation key={cita.id_politica} policyId={cita.id_politica} section={cita.seccion} literalText={cita.texto_literal} />
                    ))}
                  </div>
                </div>

                <div className="border-t border-[#3A3D43] pt-4">
                  <h2 className="mb-3 text-sm font-bold">Motivos del Dictamen</h2>
                  <ul className="space-y-2 text-sm leading-5 text-[#C9CBC7]">
                    {displayDictamen.motivos.map((motivo, i) => (
                      <li key={i}>• {motivo}</li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
          </section>
        </div>
      </main>

      {canConfirm && latestPersisted && (
        <footer className="fixed inset-x-0 bottom-0 z-20 border-t border-[#4B4E55] bg-[#1A1C20]/95 px-5 py-3 backdrop-blur lg:pl-[calc(240px+2rem)]">
          <div className="mx-auto flex max-w-[1400px] flex-col items-center justify-end gap-2 sm:flex-row">
            <div className="flex flex-col items-center gap-1 sm:items-end">
              <button
                onClick={() => confirmMutation.mutate({ params: { id: latestPersisted.id_dictamen } })}
                disabled={confirmMutation.isPending}
                className="inline-flex items-center gap-2 bg-[#D4850A] px-5 py-3 text-xs font-bold tracking-wide text-[#17181A] shadow-[0_0_18px_rgba(212,133,10,0.18)] hover:bg-[#E3A02D] focus:outline-none focus:ring-2 focus:ring-[#F0B94A] disabled:opacity-50"
              >
                <Check size={15} /> {confirmMutation.isPending ? 'CONFIRMANDO…' : 'CONFIRMAR DICTAMEN'}
              </button>
              <span className="text-[10px] text-[#A9ABA3]">
                Esta acción es requerida — el dictamen quedará <strong className="text-[#E2A33A]">EN FIRME</strong>.
              </span>
            </div>
          </div>
        </footer>
      )}
    </div>
  );
};

function AnalysisWorkspaceSkeleton() {
  return (
    <div className="min-h-screen animate-pulse bg-[#1A1C20] text-[#F5F5F0] lg:flex">
      <aside className="hidden shrink-0 lg:sticky lg:top-0 lg:block lg:h-screen lg:w-64 lg:bg-[#1A1A1A]" />
      <main className="min-w-0 flex-1 p-8">
        <div className="mb-6 h-8 w-64 rounded bg-[#2C2F35]" />
        <div className="grid gap-5 lg:grid-cols-[38%_62%]">
          <div className="space-y-4">
            <div className="h-32 rounded bg-[#2C2F35]" />
            <div className="h-20 rounded bg-[#2C2F35]" />
            <div className="h-48 rounded bg-[#2C2F35]" />
          </div>
          <div className="h-96 rounded bg-[#2C2F35]" />
        </div>
      </main>
    </div>
  );
}
