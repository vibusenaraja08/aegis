import { trpc } from "@/lib/trpc";

/** Minimal compatibility hook for the optional template dashboard; AEGIS itself remains public and local-first. */
export function useAuth() {
  const query = trpc.auth.me.useQuery();
  const logoutMutation = trpc.auth.logout.useMutation();
  return {
    user: query.data ?? null,
    loading: query.isLoading,
    error: query.error ?? null,
    isAuthenticated: Boolean(query.data),
    logout: () => logoutMutation.mutate(),
  };
}
