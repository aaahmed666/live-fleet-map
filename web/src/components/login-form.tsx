"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { api, ApiError } from "@/lib/api";
import { SESSION_KEY } from "@/lib/session";

function messageFor(error: Error): string {
  const status = error instanceof ApiError ? error.status : 0;
  if (status === 401) return "That email and password do not match.";
  if (status === 429) return "Too many attempts. Wait 15 minutes, then try again.";
  return "Could not reach the server. Check that the API is running, then try again.";
}

const field = "mt-1 block w-full rounded-md border border-line bg-white px-3 py-2";

export function LoginForm() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const login = useMutation({
    mutationFn: (form: FormData) => api.login(String(form.get("email")), String(form.get("password"))),
    onSuccess: (session) => {
      queryClient.setQueryData(SESSION_KEY, session);
      router.replace("/");
    },
  });

  // Stay busy after success too, until the dashboard has opened.
  const busy = login.isPending || login.isSuccess;

  return (
    <form
      method="post"
      className="w-full max-w-sm space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        login.mutate(new FormData(e.currentTarget));
      }}
    >
      <h1 className="text-2xl font-semibold">Sign in to the fleet map</h1>
      <p className="text-muted">Demo accounts are listed in the project README.</p>
      <label className="block font-medium">
        Email
        <input name="email" type="email" autoComplete="username" required className={field} />
      </label>
      <label className="block font-medium">
        Password
        <input name="password" type="password" autoComplete="current-password" required className={field} />
      </label>
      {login.error && <p role="alert" className="text-red-700">{messageFor(login.error)}</p>}
      <button disabled={busy} className="w-full rounded-md bg-ink py-2.5 font-medium text-white disabled:opacity-60">
        {busy ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
