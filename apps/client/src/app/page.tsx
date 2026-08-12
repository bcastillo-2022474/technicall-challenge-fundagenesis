import { Suspense } from "react";
import { dehydrate, HydrationBoundary, QueryClient } from "@tanstack/react-query";
import { tsr } from "@/lib/tsr";
import { RequestQueue } from "@/components/magicpath/request-queue/RequestQueue";

export default async function HomePage() {
  const queryClient = new QueryClient();
  const tsrQueryClient = tsr.initQueryClient(queryClient);

  await tsrQueryClient.listCreditRequests.prefetchQuery({ queryKey: ["solicitudes"] });

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <Suspense>
        <RequestQueue />
      </Suspense>
    </HydrationBoundary>
  );
}
