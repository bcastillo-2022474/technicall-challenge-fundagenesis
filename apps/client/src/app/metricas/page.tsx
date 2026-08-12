import { Suspense } from "react";
import { dehydrate, HydrationBoundary, QueryClient } from "@tanstack/react-query";
import { tsr } from "@/lib/tsr";
import { PortfolioAnalytics } from "@/components/magicpath/portfolio-analytics/PortfolioAnalytics";

export default async function MetricasPage() {
  const queryClient = new QueryClient();
  const tsrQueryClient = tsr.initQueryClient(queryClient);

  await Promise.all([
    tsrQueryClient.getMetrics.prefetchQuery({ queryKey: ["metricas"] }),
    tsrQueryClient.listDecisions.prefetchQuery({ queryKey: ["dictamenes"] }),
  ]);

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <Suspense>
        <PortfolioAnalytics />
      </Suspense>
    </HydrationBoundary>
  );
}
