/**
 * Registra errores del lado servidor de forma sanitizada sin exponer
 * payloads de solicitud, credenciales, tokens ni mensajes crudos de base de datos.
 */
export function logServerError(context: string, err?: unknown): void {
  if (!err || typeof err !== "object") {
    console.error(`[Server Error] ${context}`);
    return;
  }

  const record = err as { code?: unknown; status?: unknown; name?: unknown };
  const safeMeta: Record<string, string | number> = {};

  if (typeof record.code === "string" || typeof record.code === "number") {
    safeMeta.code = record.code;
  }
  if (typeof record.status === "number") {
    safeMeta.status = record.status;
  }
  if (typeof record.name === "string" && record.name !== "Error") {
    safeMeta.name = record.name;
  }

  if (Object.keys(safeMeta).length > 0) {
    console.error(`[Server Error] ${context}`, safeMeta);
  } else {
    console.error(`[Server Error] ${context}`);
  }
}
