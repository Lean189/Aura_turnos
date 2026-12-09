"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function ResetPasswordPage() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  async function handleUpdatePassword(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (password.length < 6) {
      setErrorMsg("La nueva contraseña debe tener al menos 6 caracteres.");
      return;
    }

    if (password !== confirmPassword) {
      setErrorMsg("Las contraseñas no coinciden.");
      return;
    }

    setLoading(true);
    try {
      const supabase = createBrowserSupabaseClient();
      const { error } = await supabase.auth.updateUser({ password });

      if (error) {
        setErrorMsg("No fue posible actualizar la contraseña. Verificá que el enlace siga vigente.");
        return;
      }

      setSuccessMsg("Contraseña actualizada correctamente. Redirigiendo...");
      setTimeout(() => {
        router.push("/dashboard");
        router.refresh();
      }, 1000);
    } catch {
      setErrorMsg("Error inesperado al actualizar la contraseña.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100 flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-xl border border-neutral-800 bg-neutral-900/90 p-8 shadow-2xl">
        <div className="mb-6 text-center">
          <h1 className="text-xl font-semibold tracking-tight text-neutral-100">
            Nueva Contraseña
          </h1>
          <p className="mt-1 text-xs text-neutral-400">
            Ingresá una nueva contraseña segura para tu cuenta.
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

        <form onSubmit={handleUpdatePassword} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="new-password" className="text-xs text-neutral-300">
              Nueva contraseña
            </Label>
            <Input
              id="new-password"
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
            <Label htmlFor="confirm-password" className="text-xs text-neutral-300">
              Confirmar contraseña
            </Label>
            <Input
              id="confirm-password"
              type="password"
              autoComplete="new-password"
              required
              minLength={6}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Repetí la nueva contraseña"
              className="border-neutral-800 bg-neutral-950 text-neutral-100"
            />
          </div>

          <Button
            type="submit"
            disabled={loading}
            className="w-full bg-amber-400 text-neutral-950 hover:bg-amber-300 font-semibold"
          >
            {loading ? "Guardando..." : "Guardar Contraseña"}
          </Button>

          <div className="text-center pt-2">
            <Link href="/login" className="text-xs text-neutral-400 hover:text-amber-400 transition-colors">
              Volver al inicio de sesión
            </Link>
          </div>
        </form>
      </div>
    </main>
  );
}
