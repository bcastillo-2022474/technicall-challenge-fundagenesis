import { dehydrate, HydrationBoundary, QueryClient } from "@tanstack/react-query";
import { tsr } from "@/lib/tsr";
import { AnalysisWorkspace } from "@/components/magicpath/analysis-workspace/AnalysisWorkspace";

export default async function SolicitudDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const queryClient = new QueryClient();
  const tsrQueryClient = tsr.initQueryClient(queryClient);

  await Promise.all([
    tsrQueryClient.getSolicitudDetail.prefetchQuery({ queryKey: ["solicitud-detail", id], queryData: { params: { id } } }),
    tsrQueryClient.getDecisionsForCreditRequest.prefetchQuery({
      queryKey: ["solicitud-dictamenes", id],
      queryData: { params: { id } },
    }),
  ]);

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <AnalysisWorkspace id={id} />
    </HydrationBoundary>
  );
}
