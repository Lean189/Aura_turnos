"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

function sanitizeNextPath(raw: string | null): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) {
    return "/dashboard";
  }
  return raw;
}

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = sanitizeNextPath(searchParams.get("next"));

  const [mode, setMode] = useState<"login" | "recovery">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setLoading(true);

    try {
      const supabase = createBrowserSupabaseClient();
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });

      if (error) {
        setErrorMsg("Credenciales inválidas o cuenta no autorizada.");
        return;
      }

      router.push(nextPath);
      router.refresh();
    } catch {
      setErrorMsg("No fue posible iniciar sesión en este momento.");
    } finally {
      setLoading(false);
    }
  }

  async function handleRecovery(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setLoading(true);

    try {
      const supabase = createBrowserSupabaseClient();
      const redirectTo = `${window.location.origin}/auth/callback?next=/auth/reset-password`;
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
        redirectTo,
      });

      if (error) {
        setErrorMsg("No fue posible enviar el correo de recuperación.");
        return;
      }

      setSuccessMsg(
        "Si el correo está registrado, recibirás un enlace para restablecer tu contraseña."
      );
    } catch {
      setErrorMsg("Error al procesar la solicitud de recuperación.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="w-full max-w-md rounded-xl border border-neutral-800 bg-neutral-900/90 p-8 shadow-2xl">
      <div className="mb-6 text-center">
        <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-amber-400/10 border border-amber-400/30">
          <span className="text-sm font-bold text-amber-400">AT</span>
        </div>
        <h1 className="text-xl font-semibold tracking-tight text-neutral-100">
          {mode === "login" ? "Acceso al Panel Operativo" : "Recuperar Contraseña"}
        </h1>
        <p className="mt-1 text-xs text-neutral-400">
          {mode === "login"
            ? "Ingresá con tu cuenta autorizada de Aura Turnos."
            : "Te enviaremos un enlace seguro para actualizar tu contraseña."}
        </p>
      </div>

      {errorMsg && (
        <div className="mb-4 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
          {errorMsg}
        </div>
      )}

      {successMsg && (
        <div className="mb-4 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
          {successMsg}
        </div>
      )}

      {mode === "login" ? (
        <form onSubmit={handleLogin} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="email" className="text-xs text-neutral-300">
              Correo electrónico
            </Label>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="usuario@negocio.com"
              className="border-neutral-800 bg-neutral-950 text-neutral-100 placeholder:text-neutral-600"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="password" className="text-xs text-neutral-300">
              Contraseña
            </Label>
            <Input
              id="password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="border-neutral-800 bg-neutral-950 text-neutral-100 placeholder:text-neutral-600"
            />
          </div>

          <Button
            type="submit"
            disabled={loading}
            className="w-full bg-amber-400 text-neutral-950 hover:bg-amber-300 font-semibold"
          >
            {loading ? "Validando..." : "Iniciar Sesión"}
          </Button>

          <div className="flex items-center justify-between pt-2 text-xs">
            <button
              type="button"
              onClick={() => {
                setMode("recovery");
                setErrorMsg(null);
                setSuccessMsg(null);
              }}
              className="text-neutral-400 hover:text-amber-400 transition-colors cursor-pointer"
            >
              ¿Olvidaste tu contraseña?
            </button>
            <Link href="/" className="text-neutral-500 hover:text-neutral-300 transition-colors">
              Volver a reservas
            </Link>
          </div>
        </form>
      ) : (
        <form onSubmit={handleRecovery} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="recovery-email" className="text-xs text-neutral-300">
              Correo electrónico
            </Label>
            <Input
              id="recovery-email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="usuario@negocio.com"
              className="border-neutral-800 bg-neutral-950 text-neutral-100 placeholder:text-neutral-600"
            />
          </div>

          <Button
            type="submit"
            disabled={loading}
            className="w-full bg-amber-400 text-neutral-950 hover:bg-amber-300 font-semibold"
          >
            {loading ? "Enviando..." : "Enviar enlace de recuperación"}
          </Button>

          <div className="text-center pt-2">
            <button
              type="button"
              onClick={() => {
                setMode("login");
                setErrorMsg(null);
                setSuccessMsg(null);
              }}
              className="text-xs text-neutral-400 hover:text-amber-400 transition-colors cursor-pointer"
            >
              Volver al inicio de sesión
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

export default function LoginPage() {
  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100 flex items-center justify-center p-4">
      <Suspense
        fallback={
          <div className="w-full max-w-md rounded-xl border border-neutral-800 bg-neutral-900 p-8 text-center text-xs text-neutral-400">
            Cargando formulario de acceso...
          </div>
        }
      >
        <LoginForm />
      </Suspense>
    </main>
  );
}
