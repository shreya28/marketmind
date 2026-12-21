"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter, useSearchParams } from "next/navigation";
import * as React from "react";

import { Logo } from "@/components/shell/logo";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form";
import { Notice } from "@/components/ui/states";
import { api, ApiError } from "@/lib/api";
import type { User } from "@/lib/types";

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const qc = useQueryClient();
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setPending(true);
    try {
      const user = await api.post<User>("/auth/login", { email, password });
      qc.setQueryData(["me"], user);
      const next = params.get("next");
      router.replace(next && next.startsWith("/") && !next.startsWith("//") ? next : "/");
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 429
          ? "Too many attempts. Wait a few minutes, then try again."
          : err instanceof ApiError && err.status === 401
            ? "That email and password don’t match an active account."
            : "Sign-in isn’t available right now. Check that the API is running.",
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      {error && <Notice tone="danger">{error}</Notice>}
      <Field label="Email" htmlFor="email">
        <Input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
      </Field>
      <Field label="Password" htmlFor="password">
        <Input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
      <Button type="submit" size="lg" className="w-full" loading={pending} disabled={!email || !password}>
        Sign in
      </Button>
    </form>
  );
}

export default function LoginPage() {
  return (
    <div className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <section className="relative hidden overflow-hidden bg-[#15233b] text-white lg:block" aria-hidden>
        <svg className="absolute inset-0 h-full w-full" viewBox="0 0 800 900" preserveAspectRatio="xMidYMid slice">
          {Array.from({ length: 16 }).map((_, i) => {
            const r = 40 + i * 34;
            return (
              <path
                key={i}
                d={`M ${430 - r} ${470 + Math.sin(i) * 12} C ${430 - r} ${470 - r * 0.9}, ${430 + r * 1.1} ${470 - r * 1.05}, ${430 + r} ${470} S ${430 - r * 0.2} ${470 + r * 1.1}, ${430 - r} ${470 + Math.sin(i) * 12}`}
                fill="none"
                stroke={i % 4 === 0 ? "#5fb0a6" : "#8da68c"}
                strokeOpacity={i % 4 === 0 ? 0.55 : 0.2}
                strokeWidth={i % 4 === 0 ? 1.3 : 1}
              />
            );
          })}
          <circle cx="432" cy="468" r="7" fill="#5fb0a6" />
          <circle cx="432" cy="468" r="18" fill="none" stroke="#5fb0a6" strokeOpacity=".5" />
        </svg>
        <div className="relative flex h-full flex-col justify-between p-12">
          <div className="flex items-center gap-3">
            <Logo className="size-9" />
            <span className="font-display text-xl">MarketMind Intelligence</span>
          </div>
          <div className="max-w-md">
            <p className="font-display text-[40px] leading-[1.1]">Know the ground before you open the door.</p>
            <p className="mt-4 text-[15px] leading-7 text-white/70">
              Map existing businesses, size competition around a site, and test whether the numbers work, with every
              figure labelled by where it came from.
            </p>
          </div>
          <p className="text-[12px] text-white/50">Map data © OpenStreetMap contributors, ODbL.</p>
        </div>
      </section>
      <section className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <Logo className="size-9" />
            <span className="font-display text-xl">MarketMind</span>
          </div>
          <h1 className="font-display text-3xl text-ink">Sign in</h1>
          <p className="mt-2 mb-7 text-[14px] text-muted">Use the account your administrator created for you.</p>
          <React.Suspense>
            <LoginForm />
          </React.Suspense>
        </div>
      </section>
    </div>
  );
}
