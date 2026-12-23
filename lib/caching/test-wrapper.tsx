import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { ApplicationCacheScope } from "./application-query";
import type { CacheScope } from "./policy";

export const testScope: CacheScope = {
  tenantId: "tenant-a",
  userId: "user-a",
  role: "admin",
  accessRevision: "all",
};

export function createCacheTestWrapper(
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  }),
) {
  return function CacheTestWrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={client}>
        <ApplicationCacheScope scope={testScope}>
          {children}
        </ApplicationCacheScope>
      </QueryClientProvider>
    );
  };
}
