import { useEffect, useState } from 'react';
import { AlertTriangle, Bot, Check, ChevronRight, Circle, Database, FileSearch, Play, Search, Settings2, X, Zap } from 'lucide-react';
import { SidebarNav } from './SidebarNav';
import { FinancialSummaryCard } from './FinancialSummaryCard';
import { PolicyCitation } from './PolicyCitation';
import { DecisionStatusBadge } from './DecisionStatusBadge';
interface LogEntry {
  time: string;
  herramienta: string;
  mode: 'precalculado' | 'ai';
  snippet: string;
  latencyMs?: number;
  kind: 'database' | 'search' | 'dictamen';
}
interface PolicyCheck {
  id: string;
  seccion: string;
  detalle: string;
  passed: boolean;
}
const logEntries: LogEntry[] = [{
  time: '07:42:01',
  herramienta: 'obtener_solicitud',
  mode: 'precalculado',
  snippet: 'precalculado, inyectado en contexto',
  kind: 'database'
}, {
  time: '07:42:01',
  herramienta: 'calcular_indicadores',
  mode: 'precalculado',
  snippet: 'precalculado, inyectado en contexto',
  kind: 'database'
}, {
  time: '07:42:01',
  herramienta: 'evaluar_reglas_deterministas',
  mode: 'precalculado',
  snippet: 'ResultadoMotor: 5/5 reglas cumplen · sin bloqueo determinista',
  kind: 'database'
}, {
  time: '07:42:06',
  herramienta: 'buscar_politica',
  mode: 'ai',
  latencyMs: 1180,
  snippet: 'FragmentoPolitica: POL-2.3 exige razon_endeudamiento <= 0.65 para PyME manufactura.',
  kind: 'search'
}, {
  time: '07:42:13',
  herramienta: 'emitir_dictamen',
  mode: 'ai',
  latencyMs: 2140,
  snippet: 'Dictamen emitido: APROBADO con monto propuesto Q 300,000 y confianza 91%.',
  kind: 'dictamen'
}];
const policyChecks: PolicyCheck[] = [{
  id: 'POL-2.3',
  seccion: 'Endeudamiento máximo',
  detalle: 'razon_endeudamiento <= 0.65 -> cumple (0.5833)',
  passed: true
}, {
  id: 'POL-2.4',
  seccion: 'Rentabilidad mínima',
  detalle: 'margen_neto >= 5% -> cumple (8.4%)',
  passed: true
}, {
  id: 'POL-3.1',
  seccion: 'Cobertura de deuda',
  detalle: 'cobertura_servicio_deuda >= 1.25 -> cumple (2.7x)',
  passed: true
}, {
  id: 'POL-3.4',
  seccion: 'Exposición vs. ventas',
  detalle: 'relacion_monto_ventas <= 0.35 -> cumple (0.21)',
  passed: true
}, {
  id: 'POL-1.2',
  seccion: 'Antigüedad operativa',
  detalle: 'antiguedad >= 24 meses -> cumple (84 meses)',
  passed: true
}];
export const AnalysisWorkspace = () => {
  const [visibleLogs, setVisibleLogs] = useState(logEntries.length);
  const [isRunning, setIsRunning] = useState(false);
  useEffect(() => {
    if (!isRunning || visibleLogs >= logEntries.length) return;
    const timer = window.setTimeout(() => setVisibleLogs(count => count + 1), 650);
    return () => window.clearTimeout(timer);
  }, [isRunning, visibleLogs]);
  const startAnalysis = () => {
    setVisibleLogs(3);
    setIsRunning(true);
  };
  const cancelAnalysis = () => setIsRunning(false);
  const isComplete = visibleLogs === logEntries.length;
  return <div className="min-h-screen bg-[#1A1C20] text-[#F5F5F0] lg:flex">
      <aside className="shrink-0 lg:h-screen lg:sticky lg:top-0">
        <SidebarNav activeRoute="queue" />
      </aside>
      <main className="min-w-0 flex-1 pb-28">
        <header className="border-b border-[#3A3D43] bg-[#1A1C20] px-6 py-5 lg:px-8">
          <div className="mx-auto max-w-[1400px]">
            <div className="mb-4 flex items-center gap-2 text-[11px] font-mono uppercase tracking-[0.18em] text-[#858A92]">
              <span>Cola</span><ChevronRight size={13} /><span className="text-[#D4850A]">SOL-2024-0457</span>
            </div>
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-3">
                  <h1 className="text-2xl font-bold tracking-tight text-[#F5F5F0]">Mueblería Quetzaltenango</h1>
                  <span className="border border-[#555A62] px-2 py-1 text-[10px] font-mono uppercase tracking-widest text-[#B7BBC0]">Manufactura</span>
                </div>
                <p className="mt-1 text-xs text-[#858A92]">Expediente de crédito · Última actualización 07:42:13</p>
              </div>
              <div className="flex items-center gap-2 border border-[#6B4A13] bg-[#332713] px-3 py-2 text-[10px] font-bold uppercase tracking-widest text-[#E2A33A]">
                <span className="h-2 w-2 animate-pulse rounded-full bg-[#D4850A]" /> EN ANÁLISIS
              </div>
            </div>
          </div>
        </header>

        <div className="mx-auto grid max-w-[1400px] gap-5 p-5 lg:grid-cols-[38%_62%] lg:p-8">
          <section aria-labelledby="request-data" className="space-y-5">
            <div className="border border-[#3A3D43] bg-[#2C2F35]">
              <div className="border-b border-[#454950] px-4 py-3"><h2 id="request-data" className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#B7BBC0]">Datos de la solicitud</h2></div>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-4 p-4">
                <div><dt className="text-[10px] uppercase tracking-widest text-[#858A92]">Monto solicitado</dt><dd className="mt-1 font-mono text-lg font-bold text-[#F5F5F0]">Q 320,000</dd></div>
                <div><dt className="text-[10px] uppercase tracking-widest text-[#858A92]">Plazo solicitado</dt><dd className="mt-1 font-mono text-lg font-bold text-[#F5F5F0]">36 meses</dd></div>
                <div><dt className="text-[10px] uppercase tracking-widest text-[#858A92]">Tipo de crédito</dt><dd className="mt-1 text-sm text-[#E0E1DD]">Capital de Trabajo</dd></div>
                <div><dt className="text-[10px] uppercase tracking-widest text-[#858A92]">Fecha de solicitud</dt><dd className="mt-1 font-mono text-sm text-[#E0E1DD]">13 Jul 2024</dd></div>
              </dl>
            </div>

            <div className="border border-[#70541F] border-l-4 bg-[#282823] p-4">
              <div className="mb-3 flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-[#E2A33A]"><AlertTriangle size={14} /> <span>Texto del solicitante — no verificado</span></div>
              <p className="text-sm italic leading-6 text-[#D4D3C8]">Adquisición de maquinaria para ampliar producción de muebles de madera de exportación.</p>
            </div>

            <div className="financial-dark [&>div]:!border-[#454950] [&_div]:!bg-[#2C2F35] [&_h3]:!text-[#B7BBC0] [&_span]:!text-[#B7BBC0] [&_.text-green-600]:!text-[#65C18C] [&_.text-amber-600]:!text-[#E2A33A] [&_.text-red-600]:!text-[#E27474] [&_.text-lg]:!text-[#F5F5F0]"><FinancialSummaryCard /></div>

            <div className="border border-[#3A3D43] bg-[#2C2F35]">
              <div className="border-b border-[#454950] px-4 py-3"><h2 className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#B7BBC0]">Checklist vs. Políticas Vigentes</h2><p className="mt-1 text-[10px] text-[#858A92]">5 validaciones precomputadas</p></div>
              <ul className="divide-y divide-[#41444A]">
                {policyChecks.map(policy => <li key={policy.id} className="grid grid-cols-[1.5rem_minmax(0,1fr)] gap-3 px-4 py-3 text-xs">
                    <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center border ${policy.passed ? 'border-[#3D8E62] text-[#65C18C]' : 'border-[#9B4A4A] text-[#E27474]'}`} aria-label={policy.passed ? 'Cumple' : 'Advertencia'}>{policy.passed ? <Check size={12} /> : <X size={12} />}</span>
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                        <strong className="font-mono text-[10px] text-[#A7ABB1]">{policy.id}</strong>
                        <span className="text-[#D5D6D1]">{policy.seccion}</span>
                      </span>
                      <span className="mt-1 block font-mono text-[10px] text-[#858A92]">{policy.detalle}</span>
                    </span>
                  </li>)}
              </ul>
            </div>
          </section>

          <section aria-labelledby="analysis-log" className="space-y-5">
            <div className="border border-[#3A3D43] bg-[#22252A]">
              <div className="border-b border-[#454950] px-4 py-4">
                <div className="flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-2"><span className="h-2 w-2 animate-pulse rounded-full bg-[#D4850A]" /><h2 id="analysis-log" className="text-sm font-bold">Análisis en progreso…</h2></div><div className="flex gap-2"><button onClick={startAnalysis} className="inline-flex items-center gap-2 bg-[#D4850A] px-3 py-2 text-xs font-bold uppercase tracking-wide text-[#17181A] hover:bg-[#E3A02D] focus:outline-none focus:ring-2 focus:ring-[#D4850A]"><Play size={13} fill="currentColor" /> Iniciar Análisis</button><button onClick={cancelAnalysis} className="inline-flex items-center gap-2 border border-[#884848] px-3 py-2 text-xs font-bold uppercase tracking-wide text-[#E58A8A] hover:bg-[#3A2729]"><X size={13} /> Cancelar</button></div></div>
                <div className="mt-4 h-1 bg-[#3A3D43]"><div className="h-full bg-[#D4850A] transition-all duration-500" style={{
                  width: `${visibleLogs / logEntries.length * 100}%`
                }} /></div>
              </div>
              <ol className="divide-y divide-[#383B41] p-1">
                {logEntries.slice(0, visibleLogs).map(entry => <li key={`${entry.time}-${entry.herramienta}`} className={`grid grid-cols-[1.75rem_4.5rem_minmax(0,1fr)_4.5rem] gap-3 px-3 py-3 font-mono text-xs leading-5 ${entry.mode === 'precalculado' ? 'bg-[#2A2D32]/40' : ''}`}>
                    <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center ${entry.mode === 'precalculado' ? 'text-[#858A92]' : 'text-[#D4850A]'}`} aria-hidden="true">{entry.kind === 'database' ? <Database size={14} /> : entry.kind === 'dictamen' ? <Bot size={14} /> : <Search size={14} />}</span>
                    <time className="shrink-0 text-[#858A92]">{entry.time}</time>
                    <span className="min-w-0">
                      <span className={`block font-bold ${entry.mode === 'precalculado' ? 'text-[#B7BBC0]' : 'text-[#E2A33A]'}`}>{entry.herramienta}</span>
                      <span className="mt-0.5 block whitespace-normal text-[#C9CBC7]">{entry.snippet}</span>
                    </span>
                    <span className="justify-self-end text-right text-[10px] uppercase tracking-wider text-[#858A92]">{entry.latencyMs ? `${entry.latencyMs}ms` : 'instant'}</span>
                  </li>)}
                {isRunning && !isComplete && <li className="flex items-center gap-3 px-3 py-3 font-mono text-xs text-[#858A92]"><Circle size={10} className="animate-pulse text-[#D4850A]" /> procesando siguiente evento…</li>}
              </ol>
            </div>

            {isComplete && <div className="space-y-5">
              <div className="border border-[#3C7954] bg-[#202C27] p-5">
                <div className="mb-5 flex flex-wrap items-start justify-between gap-4"><div><p className="mb-2 text-[10px] font-bold uppercase tracking-[0.18em] text-[#8AD6A9]">Resultado del dictamen</p><DecisionStatusBadge type="APROBADO" size="md" /></div><div className="text-right"><p className="text-[10px] uppercase tracking-widest text-[#858A92]">Riesgo / Confianza</p><p className="mt-1 font-mono text-sm font-bold text-[#E2A33A]">MEDIO <span className="text-[#858A92]">|</span> 91%</p></div></div>
                <div className="grid grid-cols-2 gap-4 border-t border-[#395844] pt-4"><div><p className="text-[10px] uppercase tracking-widest text-[#858A92]">Monto propuesto</p><p className="mt-1 font-mono text-xl font-bold text-[#F5F5F0]">Q 300,000</p><p className="text-[10px] text-[#8AD6A9]">− Q 20,000 vs. solicitado</p></div><div><p className="text-[10px] uppercase tracking-widest text-[#858A92]">Plazo propuesto</p><p className="mt-1 font-mono text-xl font-bold text-[#F5F5F0]">36 meses</p></div></div>
              </div>

              <div><div className="mb-3 flex items-center gap-2"><Zap size={15} className="text-[#D4850A]" /><h2 className="text-sm font-bold">Políticas Citadas por el Agente</h2></div><div className="space-y-3 [&>div]:!my-0 [&>div]:!border-[#454950] [&>div]:!bg-[#2C2F35] [&_p]:!text-[#D5D6D1] [&_div.bg-\[\#F5F7F8\]]:!bg-[#22252A] [&_span]:!text-[#C4C6C1]"><PolicyCitation policyId="POL-CR-03" section="Sección 2.1" literalText="La razón de liquidez corriente no debe ser inferior a 1.20 para solicitudes de capital de trabajo con plazo mayor a 24 meses." /><PolicyCitation policyId="POL-CR-07" section="Sección 4.3" literalText="El índice de endeudamiento no debe superar 0.65 al momento de la solicitud." /><PolicyCitation policyId="POL-CR-12" section="Sección 3.4 — ⚠ EXCEPCIÓN APLICADA" literalText="El Ciclo de Conversión de Efectivo no debe exceder 75 días. Excepciones requieren aprobación analista con motivo documentado." isJustification={false} /></div></div>

              <div className="border-t border-[#3A3D43] pt-4"><h2 className="mb-3 text-sm font-bold">Motivos del Dictamen</h2><ul className="space-y-2 text-sm leading-5 text-[#C9CBC7]"><li>• Indicadores de liquidez y endeudamiento dentro de rangos admisibles.</li><li>• Historial crediticio sin incidencias.</li><li>• CCE de 87 días excede umbral; analista debe documentar excepción.</li><li>• Monto propuesto reducido en Q 20,000 para ajustar LTV a política.</li></ul></div>
            </div>}
          </section>
        </div>
      </main>

      <footer className="fixed inset-x-0 bottom-0 z-20 border-t border-[#4B4E55] bg-[#1A1C20]/95 px-5 py-3 backdrop-blur lg:pl-[calc(240px+2rem)]"><div className="mx-auto flex max-w-[1400px] flex-col items-center justify-between gap-2 sm:flex-row"><button className="text-xs font-bold uppercase tracking-wide text-[#858A92] underline-offset-4 hover:text-[#D5D6D1] hover:underline">Solicitar Segunda Opinión</button><div className="flex flex-col items-center gap-1 sm:items-end"><button className="inline-flex items-center gap-2 bg-[#D4850A] px-5 py-3 text-xs font-bold tracking-wide text-[#17181A] shadow-[0_0_18px_rgba(212,133,10,0.18)] hover:bg-[#E3A02D] focus:outline-none focus:ring-2 focus:ring-[#F0B94A]"><Check size={15} /> CONFIRMAR DICTAMEN</button><span className="text-[10px] text-[#A9ABA3]">Esta acción es requerida — el dictamen quedará <strong className="text-[#E2A33A]">EN FIRME</strong>.</span></div></div></footer>
    </div>;
};
void AlertTriangle;
void Zap;
void Settings2;
void FileSearch;
void ChevronRight;
void Search;
void Database;
void Bot;
void Play;
void X;
void Check;
void Circle;