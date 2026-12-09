"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function AcceptInvitePage() {
  const router = useRouter();
  const [checkingSession, setCheckingSession] = useState(true);
  const [hasValidSession, setHasValidSession] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    async function initInviteSession() {
      try {
        const supabase = createBrowserSupabaseClient();

        // Soportar redirección implícita con #access_token=... si aplica
        if (typeof window !== "undefined" && window.location.hash) {
          const hashParams = new URLSearchParams(window.location.hash.substring(1));
          const accessToken = hashParams.get("access_token");
          const refreshToken = hashParams.get("refresh_token");
          if (accessToken && refreshToken) {
            await supabase.auth.setSession({
              access_token: accessToken,
              refresh_token: refreshToken,
            });
            window.history.replaceState(null, "", window.location.pathname + window.location.search);
          }
        }

        const {
          data: { user },
        } = await supabase.auth.getUser();

        if (active) {
          setHasValidSession(Boolean(user));
          if (!user) {
            setErrorMsg("El enlace de invitación es inválido o ha expirado.");
          }
        }
      } catch {
        if (active) {
          setErrorMsg("No fue posible validar la invitación.");
        }
      } finally {
        if (active) {
          setCheckingSession(false);
        }
      }
    }

    initInviteSession();
    return () => {
      active = false;
    };
  }, []);

  async function handleAcceptInvite(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (password.length < 6) {
      setErrorMsg("La contraseña debe tener al menos 6 caracteres.");
      return;
    }

    if (password !== confirmPassword) {
      setErrorMsg("Las contraseñas no coinciden.");
      return;
    }

    setLoading(true);
    try {
      const supabase = createBrowserSupabaseClient();

      const { error: pwdError } = await supabase.auth.updateUser({ password });
      if (pwdError) {
        setErrorMsg("No fue posible guardar tu contraseña. Solicitá una nueva invitación si el enlace expiró.");
        return;
      }

      const activateRes = await fetch("/api/auth/complete-invite", {
        method: "POST",
      });
      const activateData = await activateRes.json();

      if (!activateRes.ok) {
        setErrorMsg(activateData.error || "No fue posible activar tu cuenta en el negocio.");
        return;
      }

      // Refrescar sesión para obtener los claims JWT recién habilitados por el hook
      await supabase.auth.refreshSession();

      setSuccessMsg("Cuenta activada correctamente. Ingresando al panel...");
      setTimeout(() => {
        router.push("/dashboard");
        router.refresh();
      }, 900);
    } catch {
      setErrorMsg("Error inesperado al completar la invitación.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100 flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-xl border border-neutral-800 bg-neutral-900/90 p-8 shadow-2xl">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-amber-400/10 border border-amber-400/30">
            <span className="text-sm font-bold text-amber-400">AT</span>
          </div>
          <h1 className="text-xl font-semibold tracking-tight text-neutral-100">
            Activar Cuenta de Equipo
          </h1>
          <p className="mt-1 text-xs text-neutral-400">
            Definí tu contraseña personal para completar la invitación a Aura Turnos.
          </p>
        </div>

        {checkingSession ? (
          <p className="text-center text-xs text-neutral-400 py-6">
            Verificando invitación...
          </p>
        ) : (
          <>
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

            {hasValidSession && (
              <form onSubmit={handleAcceptInvite} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="invite-password" className="text-xs text-neutral-300">
                    Contraseña
                  </Label>
                  <Input
                    id="invite-password"
                    type="password"
                    autoComplete="new-password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Mínimo 6 caracteres"
                    className="border-neutral-800 bg-neutral-950 text-neutral-100"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="invite-confirm-password" className="text-xs text-neutral-300">
                    Confirmar contraseña
                  </Label>
                  <Input
                    id="invite-confirm-password"
                    type="password"
                    autoComplete="new-password"
                    required
                    minLength={6}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Repetí tu contraseña"
                    className="border-neutral-800 bg-neutral-950 text-neutral-100"
                  />
                </div>

                <Button
                  type="submit"
                  disabled={loading}
                  className="w-full bg-amber-400 text-neutral-950 hover:bg-amber-300 font-semibold"
                >
                  {loading ? "Activando cuenta..." : "Activar y Entrar"}
                </Button>
              </form>
            )}

            <div className="text-center pt-4">
              <Link href="/login" className="text-xs text-neutral-400 hover:text-amber-400 transition-colors">
                Ir al inicio de sesión
              </Link>
            </div>
          </>
        )}
      </div>
    </main>
  );
}
