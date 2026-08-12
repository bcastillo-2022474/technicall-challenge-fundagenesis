import { useMemo, useState } from 'react';
import { Search, ChevronLeft, ChevronRight } from 'lucide-react';
import { SidebarNav } from './SidebarNav';
import { DecisionStatusBadge, type DecisionType, type StatusType } from './DecisionStatusBadge';
type FilterGroup = 'sector' | 'status';
type RowStatus = DecisionType | StatusType | 'PENDIENTE_AUTORIZACION' | 'EN ANÁLISIS';
interface RequestRow {
  id: string;
  company: string;
  sector: string;
  amount: string;
  date: string;
  status: RowStatus;
  selected?: boolean;
}
const requests: RequestRow[] = [{
  id: 'SOL-2024-0451',
  company: 'Panadería La Esperanza',
  sector: 'Manufactura',
  amount: 'Q 250,000',
  date: '2024-07-10',
  status: 'PENDIENTE'
}, {
  id: 'SOL-2024-0452',
  company: 'Textiles del Sur, S.A.',
  sector: 'Manufactura',
  amount: 'Q 1,200,000',
  date: '2024-07-10',
  status: 'ESCALADO'
}, {
  id: 'SOL-2024-0453',
  company: 'Construcciones GUA',
  sector: 'Construcción',
  amount: 'Q 3,500,000',
  date: '2024-07-11',
  status: 'PENDIENTE_AUTORIZACION'
}, {
  id: 'SOL-2024-0454',
  company: 'Distribuidora Ixil',
  sector: 'Retail',
  amount: 'Q 480,000',
  date: '2024-07-11',
  status: 'APROBADO'
}, {
  id: 'SOL-2024-0455',
  company: 'AgroExport Quetzal',
  sector: 'Agro',
  amount: 'Q 900,000',
  date: '2024-07-12',
  status: 'RECHAZADO'
}, {
  id: 'SOL-2024-0456',
  company: 'Tech Solutions GT',
  sector: 'Tech',
  amount: 'Q 650,000',
  date: '2024-07-12',
  status: 'PENDIENTE'
}, {
  id: 'SOL-2024-0457',
  company: 'Mueblería Quetzaltenango',
  sector: 'Manufactura',
  amount: 'Q 320,000',
  date: '2024-07-13',
  status: 'EN ANÁLISIS',
  selected: true
}, {
  id: 'SOL-2024-0458',
  company: 'Ferretería Central',
  sector: 'Retail',
  amount: 'Q 175,000',
  date: '2024-07-13',
  status: 'PENDIENTE'
}];
const sectors = ['Todos', 'Retail', 'Agro', 'Construcción', 'Tech', 'Manufactura'];
const statuses = ['Todos', 'Pendiente', 'En Análisis', 'Procesado'];
const statusLabel = (status: RowStatus) => {
  if (status === 'ESCALADO') return 'ESCALADO_A_COMITE';
  if (status === 'PENDIENTE_AUTORIZACION') return 'PENDIENTE_AUTORIZACION';
  if (status === 'EN ANÁLISIS') return 'EN ANÁLISIS';
  return status === 'APROBADO' ? 'APROBADO — EN_FIRME' : status === 'RECHAZADO' ? 'RECHAZADO — EN_FIRME' : 'PENDIENTE';
};
export const RequestQueue = () => {
  const [query, setQuery] = useState('');
  const [sector, setSector] = useState('Todos');
  const [status, setStatus] = useState('Todos');
  const [page, setPage] = useState(1);
  const filteredRequests = useMemo(() => requests.filter(request => {
    const matchesQuery = `${request.id} ${request.company}`.toLowerCase().includes(query.toLowerCase());
    const matchesSector = sector === 'Todos' || request.sector === sector;
    const matchesStatus = status === 'Todos' || status === 'Pendiente' && ['PENDIENTE', 'EN ANÁLISIS'].includes(request.status) || status === 'Procesado' && ['APROBADO', 'RECHAZADO'].includes(request.status);
    return matchesQuery && matchesSector && matchesStatus;
  }), [query, sector, status]);
  return <main className="min-h-screen bg-[#1A1C20] text-[#F5F5F0] font-sans lg:flex">
      <aside className="hidden lg:block lg:w-[240px] lg:shrink-0 [&>div]:!w-[240px] [&>div]:!h-screen [&>div]:!sticky [&>div]:!top-0 [&>div]:!bg-[#15171A] [&>div]:!border-[#373A40]">
        <SidebarNav activeRoute="queue" />
      </aside>
      <section className="min-w-0 flex-1 bg-[#1A1C20]">
        <header className="border-b border-[#373A40] px-6 py-6 md:px-10">
          <div className="flex flex-col gap-6 xl:flex-row xl:items-end xl:justify-between">
            <div>
              <p className="mb-2 font-mono text-[10px] uppercase tracking-[0.24em] text-[#899099]">CREDIFLOW / OPERACIONES</p>
              <h1 className="text-3xl font-semibold tracking-tight text-[#F5F5F0]">Cola de Solicitudes</h1>
              <p className="mt-2 text-sm text-[#9AA0A6]">Solicitudes pendientes de análisis</p>
            </div>
            <label className="flex h-10 w-full max-w-[360px] items-center gap-3 border border-[#454950] bg-[#23262B] px-3 text-[#9AA0A6] focus-within:border-[#D4850A]">
              <Search size={16} aria-hidden="true" />
              <span className="sr-only">Buscar solicitudes</span>
              <input value={query} onChange={event => setQuery(event.target.value)} placeholder="Buscar por empresa o ID…" className="w-full bg-transparent font-mono text-xs text-[#F5F5F0] outline-none placeholder:text-[#737A82]" />
            </label>
          </div>
        </header>

        <div className="border-b border-[#373A40] bg-[#202328] px-6 py-4 md:px-10">
          <div className="flex flex-col gap-4 xl:flex-row xl:items-center">
            <div className="flex items-center gap-3"><span className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#858C94]">Sector</span><div className="flex flex-wrap gap-1.5">{sectors.map(item => <button key={item} onClick={() => setSector(item)} className={`border px-3 py-1.5 font-mono text-[11px] transition-colors ${sector === item ? 'border-[#D4850A] bg-[#D4850A] text-[#17191C]' : 'border-[#454950] text-[#B8BDC2] hover:border-[#D4850A] hover:text-[#F5F5F0]'}`}>{item}</button>)}</div></div>
            <div className="hidden h-5 w-px bg-[#454950] xl:block" />
            <div className="flex items-center gap-3"><span className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#858C94]">Estado</span><div className="flex flex-wrap gap-1.5">{statuses.map(item => <button key={item} onClick={() => setStatus(item)} className={`border px-3 py-1.5 font-mono text-[11px] transition-colors ${status === item ? 'border-[#D4850A] bg-[#D4850A] text-[#17191C]' : 'border-[#454950] text-[#B8BDC2] hover:border-[#D4850A] hover:text-[#F5F5F0]'}`}>{item}</button>)}</div></div>
          </div>
        </div>

        <div className="overflow-x-auto px-6 py-6 md:px-10">
          <div className="min-w-[980px] border border-[#3A3D43] bg-[#202328]">
            <table className="w-full table-fixed border-collapse">
              <caption className="sr-only">Solicitudes de crédito en cola de análisis</caption>
              <colgroup><col className="w-[165px]" /><col className="w-[260px]" /><col className="w-[130px]" /><col className="w-[170px]" /><col className="w-[125px]" /><col className="w-[220px]" /><col className="w-[85px]" /></colgroup>
              <thead className="sticky top-0 bg-[#2C2F35]"><tr>{['ID SOLICITUD', 'EMPRESA', 'SECTOR', 'MONTO SOLICITADO (Q)', 'FECHA', 'ESTADO', ''].map(heading => <th key={heading} className="border-b border-[#4A4E55] px-4 py-3 text-left font-mono text-[10px] font-medium tracking-[0.13em] text-[#A8ADB2]">{heading}</th>)}</tr></thead>
              <tbody>{filteredRequests.map(request => <tr key={request.id} className={`group transition-colors hover:bg-[#2B2F34] ${request.selected ? 'bg-[#282B30]' : ''}`}>
                <td className="relative border-b border-[#373A40] px-4 py-4 font-mono text-xs text-[#D9DAD5]">{request.selected && <span className="absolute inset-y-0 left-0 w-1 bg-[#D4850A]" aria-label="Solicitud seleccionada" />}{request.id}</td>
                <td className="border-b border-[#373A40] px-4 py-4 text-sm font-medium text-[#F5F5F0]">{request.company}</td>
                <td className="border-b border-[#373A40] px-4 py-4 font-mono text-xs text-[#A8ADB2]">{request.sector}</td>
                <td className="border-b border-[#373A40] px-4 py-4 text-right font-mono text-xs tabular-nums text-[#F5F5F0]">{request.amount}</td>
                <td className="border-b border-[#373A40] px-4 py-4 font-mono text-xs tabular-nums text-[#A8ADB2]">{request.date}</td>
                <td className="border-b border-[#373A40] px-4 py-4">{request.status === 'EN ANÁLISIS' ? <span className="inline-flex items-center gap-2 border border-[#D4850A]/60 bg-[#D4850A]/10 px-2.5 py-1 font-mono text-[10px] font-bold tracking-wider text-[#E0A23D]"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#D4850A]" />EN ANÁLISIS</span> : <DecisionStatusBadge type={request.status === 'PENDIENTE_AUTORIZACION' ? 'ESCALADO' : request.status as DecisionType | StatusType} size="sm" />}{request.status !== 'PENDIENTE' && request.status !== 'EN ANÁLISIS' && <span className="ml-2 font-mono text-[10px] text-[#8B9198]">{statusLabel(request.status).split(' — ')[1] || ''}</span>}</td>
                <td className="border-b border-[#373A40] px-4 py-4 text-right"><button className="font-mono text-xs text-[#D4850A] opacity-80 transition-opacity hover:opacity-100 focus:outline-none focus:ring-1 focus:ring-[#D4850A]">Ver <span aria-hidden="true">→</span></button></td>
              </tr>)}</tbody>
            </table>
            {filteredRequests.length === 0 && <p className="px-5 py-12 text-center font-mono text-sm text-[#9AA0A6]">No se encontraron solicitudes con estos filtros.</p>}
          </div>
          <footer className="flex flex-col gap-4 border-x border-b border-[#373A40] bg-[#202328] px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="font-mono text-xs text-[#9AA0A6]">Mostrando {filteredRequests.length ? '1–8' : '0'} de 47 solicitudes</p>
            <div className="flex items-center gap-2"><span className="mr-3 font-mono text-xs text-[#737A82]">Página {page} de 6</span><button aria-label="Página anterior" onClick={() => setPage(Math.max(1, page - 1))} className="border border-[#454950] p-2 text-[#A8ADB2] hover:border-[#D4850A] hover:text-[#D4850A] disabled:opacity-40" disabled={page === 1}><ChevronLeft size={15} /></button><button aria-label="Página siguiente" onClick={() => setPage(Math.min(6, page + 1))} className="border border-[#454950] p-2 text-[#A8ADB2] hover:border-[#D4850A] hover:text-[#D4850A] disabled:opacity-40" disabled={page === 6}><ChevronRight size={15} /></button></div>
          </footer>
        </div>
      </section>
    </main>;
};