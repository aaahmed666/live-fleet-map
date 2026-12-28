"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useCallback } from "react";
import { api } from "./api";

export const SESSION_KEY = ["session"];

/** Who is signed in, plus the CSRF token. Held in memory only, never in web storage. */
export const useSession = () => useQuery({ queryKey: SESSION_KEY, queryFn: api.me, staleTime: Infinity });

export function useLeave() {
  const router = useRouter();
  const queryClient = useQueryClient();
  return useCallback(() => {
    router.replace("/login");
    queryClient.removeQueries({ queryKey: SESSION_KEY });
  }, [router, queryClient]);
}
