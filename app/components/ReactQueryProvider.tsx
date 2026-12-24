"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { CLIENT_CACHE_POLICY } from "@/lib/caching/policy";
import NavigationPerformance from "./NavigationPerformance";

export default function ReactQueryProvider({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            ...CLIENT_CACHE_POLICY,
          },
        },
      })
  );

  return <QueryClientProvider client={queryClient}><NavigationPerformance />{children}</QueryClientProvider>;
}
