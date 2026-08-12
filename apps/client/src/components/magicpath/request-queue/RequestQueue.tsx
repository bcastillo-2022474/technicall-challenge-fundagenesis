"use client";

import { useMemo } from "react";
import Link from "next/link";
import { Search, ChevronLeft, ChevronRight } from "lucide-react";
import { SidebarNav } from "@/components/shared/sidebar-nav";
import { useQueryParamState } from "@/hooks/use-query-param-state";
import { DecisionStatusBadge } from "./DecisionStatusBadge";
import { tsr } from "@/lib/tsr";
import type { SolicitudResumen } from "@origination/contract";

const SECTORS = ["Todos", "comercio", "manufactura", "servicios", "agropecuario", "transporte", "construccion", "otros"] as const;
const LANES = [
  { value: "", label: "Todas" },
  { value: "sin_analizar", label: "Sin analizar" },
  { value: "pendiente_autorizacion", label: "Analizadas" },
] as const;
const PAGE_SIZE = 10;

export function RequestQueue() {
  const [{ q: query, sector: rawSector, filtro, page }, setParams] = useQueryParamState({
    q: "",
    sector: "Todos",
    filtro: "",
    page: 1,
  });
  const sector = (SECTORS as readonly string[]).includes(rawSector) ? (rawSector as (typeof SECTORS)[number]) : "Todos";
  const lane = (LANES as readonly { value: string }[]).some((l) => l.value === filtro) ? filtro : "";

  const { data, isPending, isError } = tsr.listCreditRequests.useQuery({
    queryKey: ["solicitudes", lane],
    queryData: { query: { filtro: lane === "" ? undefined : (lane as "sin_analizar" | "pendiente_autorizacion") } },
  });

  const solicitudes: SolicitudResumen[] = data?.status === 200 ? data.body : [];

  const filtered = useMemo(() => {
    return solicitudes.filter((s) => {
      const matchesQuery = `${s.id_solicitud} ${s.nombre_empresa}`.toLowerCase().includes(query.toLowerCase());
      const matchesSector = sector === "Todos" || s.sector === sector;
      return matchesQuery && matchesSector;
    });
  }, [solicitudes, query, sector]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageRows = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  return (
    <main className="min-h-screen bg-[#1A1C20] text-[#F5F5F0] font-sans lg:flex">
      <aside className="hidden lg:block lg:w-64 lg:shrink-0 lg:sticky lg:top-0 lg:h-screen">
        <SidebarNav />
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
              <input
                value={query}
                onChange={(event) => setParams({ q: event.target.value, page: 1 })}
                placeholder="Buscar por empresa o ID…"
                className="w-full bg-transparent font-mono text-xs text-[#F5F5F0] outline-none placeholder:text-[#737A82]"
              />
            </label>
          </div>
        </header>

        <div className="border-b border-[#373A40] bg-[#202328] px-6 md:px-10">
          <div className="flex gap-1">
            {LANES.map((item) => (
              <button
                key={item.value}
                onClick={() => setParams({ filtro: item.value, page: 1 })}
                className={`border-b-2 px-4 py-3 font-mono text-[11px] uppercase tracking-[0.1em] transition-colors ${
                  lane === item.value ? "border-[#D4850A] text-[#F5F5F0]" : "border-transparent text-[#858C94] hover:text-[#D5D6D1]"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div className="border-b border-[#373A40] bg-[#202328] px-6 py-4 md:px-10">
          <div className="flex items-center gap-3">
            <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#858C94]">Sector</span>
            <div className="flex flex-wrap gap-1.5">
              {SECTORS.map((item) => (
                <button
                  key={item}
                  onClick={() => setParams({ sector: item, page: 1 })}
                  className={`border px-3 py-1.5 font-mono text-[11px] transition-colors ${
                    sector === item
                      ? "border-[#D4850A] bg-[#D4850A] text-[#17191C]"
                      : "border-[#454950] text-[#B8BDC2] hover:border-[#D4850A] hover:text-[#F5F5F0]"
                  }`}
                >
                  {item}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto px-6 py-6 md:px-10">
          {isPending && <RequestQueueSkeleton />}
          {isError && <p className="px-5 py-12 text-center font-mono text-sm text-[#E27474]">No se pudo cargar la lista de solicitudes.</p>}
          {!isPending && !isError && (
            <>
              <div className="min-w-[980px] border border-[#3A3D43] bg-[#202328]">
                <table className="w-full table-fixed border-collapse">
                  <caption className="sr-only">Solicitudes de crédito en cola de análisis</caption>
                  <colgroup>
                    <col className="w-[36px]" />
                    <col className="w-[165px]" />
                    <col className="w-[260px]" />
                    <col className="w-[130px]" />
                    <col className="w-[170px]" />
                    <col className="w-[125px]" />
                    <col className="w-[85px]" />
                  </colgroup>
                  <thead className="sticky top-0 bg-[#2C2F35]">
                    <tr>
                      {["", "ID SOLICITUD", "EMPRESA", "SECTOR", "MONTO SOLICITADO (Q)", "FECHA", ""].map((heading, i) => (
                        <th
                          key={i}
                          className="border-b border-[#4A4E55] px-4 py-3 text-left font-mono text-[10px] font-medium tracking-[0.13em] text-[#A8ADB2]"
                        >
                          {heading}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {pageRows.map((request) => (
                      <tr key={request.id_solicitud} className="group transition-colors hover:bg-[#2B2F34]">
                        <td className="border-b border-[#373A40] px-4 py-4">
                          <span
                            className={`block h-2.5 w-2.5 rounded-sm ${
                              request.estado_dictamen === "PENDIENTE_AUTORIZACION" ? "bg-[#D4850A]" : "bg-[#4A4E55]"
                            }`}
                            title={request.estado_dictamen === "PENDIENTE_AUTORIZACION" ? "Analizada, pendiente de confirmación" : "Sin analizar"}
                            aria-label={request.estado_dictamen === "PENDIENTE_AUTORIZACION" ? "Analizada, pendiente de confirmación" : "Sin analizar"}
                          />
                        </td>
                        <td className="border-b border-[#373A40] px-4 py-4 font-mono text-xs text-[#D9DAD5]">
                          {request.id_solicitud.slice(0, 8)}
                        </td>
                        <td className="border-b border-[#373A40] px-4 py-4 text-sm font-medium text-[#F5F5F0]">{request.nombre_empresa}</td>
                        <td className="border-b border-[#373A40] px-4 py-4 font-mono text-xs text-[#A8ADB2]">{request.sector}</td>
                        <td className="border-b border-[#373A40] px-4 py-4 text-right font-mono text-xs tabular-nums text-[#F5F5F0]">
                          Q {Number(request.monto_solicitado).toLocaleString("es-GT", { minimumFractionDigits: 2 })}
                        </td>
                        <td className="border-b border-[#373A40] px-4 py-4 font-mono text-xs tabular-nums text-[#A8ADB2]">{request.fecha_solicitud}</td>
                        <td className="border-b border-[#373A40] px-4 py-4 text-right">
                          <Link
                            href={`/solicitudes/${request.id_solicitud}`}
                            className="font-mono text-xs text-[#D4850A] opacity-80 transition-opacity hover:opacity-100 focus:outline-none focus:ring-1 focus:ring-[#D4850A]"
                          >
                            Ver <span aria-hidden="true">→</span>
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {filtered.length === 0 && <p className="px-5 py-12 text-center font-mono text-sm text-[#9AA0A6]">No se encontraron solicitudes con estos filtros.</p>}
              </div>
              <footer className="flex flex-col gap-4 border-x border-b border-[#373A40] bg-[#202328] px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
                <p className="font-mono text-xs text-[#9AA0A6]">
                  Mostrando {filtered.length ? `${(page - 1) * PAGE_SIZE + 1}–${Math.min(page * PAGE_SIZE, filtered.length)}` : "0"} de {filtered.length} solicitudes
                </p>
                <div className="flex items-center gap-2">
                  <span className="mr-3 font-mono text-xs text-[#737A82]">
                    Página {page} de {totalPages}
                  </span>
                  <button
                    aria-label="Página anterior"
                    onClick={() => setParams({ page: Math.max(1, page - 1) })}
                    className="border border-[#454950] p-2 text-[#A8ADB2] hover:border-[#D4850A] hover:text-[#D4850A] disabled:opacity-40"
                    disabled={page === 1}
                  >
                    <ChevronLeft size={15} />
                  </button>
                  <button
                    aria-label="Página siguiente"
                    onClick={() => setParams({ page: Math.min(totalPages, page + 1) })}
                    className="border border-[#454950] p-2 text-[#A8ADB2] hover:border-[#D4850A] hover:text-[#D4850A] disabled:opacity-40"
                    disabled={page === totalPages}
                  >
                    <ChevronRight size={15} />
                  </button>
                </div>
              </footer>
            </>
          )}
        </div>
      </section>
    </main>
  );
}

function RequestQueueSkeleton() {
  return (
    <div className="min-w-[980px] animate-pulse border border-[#3A3D43] bg-[#202328] p-4">
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="flex gap-4 border-b border-[#373A40] py-4 last:border-b-0">
          <div className="h-4 w-24 rounded bg-[#2C2F35]" />
          <div className="h-4 flex-1 rounded bg-[#2C2F35]" />
          <div className="h-4 w-20 rounded bg-[#2C2F35]" />
          <div className="h-4 w-28 rounded bg-[#2C2F35]" />
          <div className="h-4 w-20 rounded bg-[#2C2F35]" />
        </div>
      ))}
    </div>
  );
}
