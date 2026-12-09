import { z } from "zod";

const uuidFormatRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const uuidParamSchema = z.string().regex(uuidFormatRegex, "El identificador no es válido.");

// Validaciones para la creación de turnos (reservas)
export const createBookingSchema = z.object({
  branchId: z
    .string()
    .regex(uuidFormatRegex, "El identificador de la sucursal no es válido.")
    .optional(),
  staffId: z
    .string()
    .min(1, "El profesional es obligatorio.")
    .regex(uuidFormatRegex, "El identificador del profesional no es válido."),
  serviceId: z
    .string()
    .min(1, "El servicio es obligatorio.")
    .regex(uuidFormatRegex, "El identificador del servicio no es válido."),
  customerName: z
    .string()
    .trim()
    .min(2, "El nombre del cliente debe tener al menos 2 caracteres.")
    .max(255, "El nombre del cliente no puede superar los 255 caracteres."),
  phone: z
    .string()
    .trim()
    .min(6, "El número de teléfono debe tener al menos 6 dígitos.")
    .max(50, "El número de teléfono no puede superar los 50 caracteres."),
  email: z
    .string()
    .trim()
    .email("El correo electrónico no es válido.")
    .max(255, "El correo electrónico no puede superar los 255 caracteres.")
    .optional()
    .or(z.literal("")),
  startTime: z.string().refine((val) => !isNaN(Date.parse(val)), {
    message: "La fecha y hora de inicio no tiene un formato ISO válido.",
  }),
});

// Validaciones para actualización y creación de horarios laborales (incluye jornadas divididas)
export const updateWorkHourSchema = z.object({
  id: z.string().regex(uuidFormatRegex, "El ID del horario no es válido."),
  startTime: z.string().regex(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/, {
    message: "La hora de inicio debe estar en formato HH:MM (24 hs).",
  }),
  endTime: z.string().regex(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/, {
    message: "La hora de fin debe estar en formato HH:MM (24 hs).",
  }),
  isActive: z.boolean(),
});

export const createWorkHourSchema = z.object({
  staffId: z.string().regex(uuidFormatRegex, "El profesional no es válido."),
  dayOfWeek: z.number().int().min(0).max(6, "Día de la semana inválido."),
  startTime: z.string().regex(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/, {
    message: "La hora de inicio debe estar en formato HH:MM (24 hs).",
  }),
  endTime: z.string().regex(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/, {
    message: "La hora de fin debe estar en formato HH:MM (24 hs).",
  }),
  isActive: z.boolean().default(true),
});

// Validaciones para administración de servicios
export const createServiceSchema = z.object({
  name: z.string().trim().min(2, "El nombre del servicio debe tener al menos 2 caracteres.").max(255),
  description: z.string().trim().max(1000).optional().nullable(),
  durationMinutes: z.number().int("La duración debe ser un número entero.").min(5, "La duración mínima es 5 minutos.").max(480, "La duración máxima es 480 minutos."),
  price: z.number().min(0, "El precio no puede ser negativo.").max(10000000),
  isActive: z.boolean().default(true),
});

export const updateServiceSchema = createServiceSchema.extend({
  id: z.string().regex(uuidFormatRegex, "El ID del servicio no es válido."),
});

// Validaciones para administración de profesionales y asignaciones
export const createStaffSchema = z.object({
  name: z.string().trim().min(2, "El nombre del profesional debe tener al menos 2 caracteres.").max(255),
  branchId: z.string().regex(uuidFormatRegex, "La sucursal seleccionada no es válida."),
  email: z.string().trim().email("El correo electrónico no es válido.").max(255).optional().or(z.literal("")),
  phone: z.string().trim().max(50).optional().or(z.literal("")),
  isActive: z.boolean().default(true),
  serviceIds: z.array(z.string().regex(uuidFormatRegex)).optional(),
});

export const updateStaffSchema = z.object({
  id: z.string().regex(uuidFormatRegex, "El ID del profesional no es válido."),
  name: z.string().trim().min(2, "El nombre del profesional debe tener al menos 2 caracteres.").max(255),
  branchId: z.string().regex(uuidFormatRegex, "La sucursal seleccionada no es válida."),
  email: z.string().trim().email("El correo electrónico no es válido.").max(255).optional().or(z.literal("")),
  phone: z.string().trim().max(50).optional().or(z.literal("")),
  isActive: z.boolean(),
});

export const setStaffServicesSchema = z.object({
  staffId: z.string().regex(uuidFormatRegex, "El ID del profesional no es válido."),
  serviceIds: z.array(z.string().regex(uuidFormatRegex, "Identificador de servicio inválido.")),
});

function isValidIanaTimezone(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

// Validaciones para administración de sucursales
export const createBranchSchema = z.object({
  name: z.string().trim().min(2, "El nombre de la sucursal debe tener al menos 2 caracteres.").max(255),
  address: z.string().trim().max(500).optional().nullable(),
  timezone: z
    .string()
    .trim()
    .min(3, "La zona horaria es obligatoria.")
    .max(100)
    .refine(isValidIanaTimezone, { message: "La zona horaria indicada no es válida." }),
  isActive: z.boolean().default(true),
});

export const updateBranchSchema = createBranchSchema.extend({
  id: z.string().regex(uuidFormatRegex, "El ID de la sucursal no es válido."),
});

// Validaciones para administración de usuarios del tenant (sin escalación a superadmin)
export const MANAGEABLE_USER_ROLES = ["admin", "receptionist", "staff"] as const;

export const createTenantUserSchema = z.object({
  name: z.string().trim().min(2, "El nombre debe tener al menos 2 caracteres.").max(255),
  email: z.string().trim().toLowerCase().email("El correo electrónico no es válido.").max(255),
  role: z.enum(MANAGEABLE_USER_ROLES, {
    message: "El rol debe ser admin, receptionist o staff.",
  }),
  branchId: z
    .string()
    .regex(uuidFormatRegex, "La sucursal seleccionada no es válida.")
    .optional()
    .nullable()
    .or(z.literal("")),
  staffId: z
    .string()
    .regex(uuidFormatRegex, "El perfil profesional seleccionado no es válido.")
    .optional()
    .nullable()
    .or(z.literal("")),
  isActive: z.boolean().default(true),
});

export const updateTenantUserSchema = createTenantUserSchema.extend({
  id: z.string().regex(uuidFormatRegex, "El ID del usuario no es válido."),
});

export const inviteTenantUserSchema = z.object({
  userId: z
    .string()
    .regex(uuidFormatRegex, "El ID del usuario no es válido.")
    .optional()
    .nullable()
    .or(z.literal("")),
  name: z.string().trim().min(2, "El nombre debe tener al menos 2 caracteres.").max(255),
  email: z.string().trim().toLowerCase().email("El correo electrónico no es válido.").max(255),
  role: z.enum(MANAGEABLE_USER_ROLES, {
    message: "El rol debe ser admin, receptionist o staff.",
  }),
  branchId: z
    .string()
    .regex(uuidFormatRegex, "La sucursal seleccionada no es válida.")
    .optional()
    .nullable()
    .or(z.literal("")),
  staffId: z
    .string()
    .regex(uuidFormatRegex, "El perfil profesional seleccionado no es válido.")
    .optional()
    .nullable()
    .or(z.literal("")),
});

export const revokeInvitationSchema = z.object({
  userId: z.string().regex(uuidFormatRegex, "El ID del usuario no es válido."),
});

// Validaciones para actualización operativa de turnos (estado y/o reprogramación)
export const BOOKING_STATUS_VALUES = [
  "pending",
  "confirmed",
  "cancelled",
  "completed",
  "no_show",
] as const;

export const updateBookingSchema = z
  .object({
    status: z.enum(BOOKING_STATUS_VALUES).optional(),
    startTime: z
      .string()
      .refine((val) => !isNaN(Date.parse(val)), {
        message: "La nueva fecha y hora de inicio no tiene un formato ISO válido.",
      })
      .optional(),
  })
  .refine((data) => data.status !== undefined || data.startTime !== undefined, {
    message: "Debes indicar un nuevo estado o una nueva fecha y horario.",
  });

// Validaciones para bloquear franjas horarias
export const createTimeBlockSchema = z.object({
  staffId: z.string().min(1, "El profesional es obligatorio."),
  startTime: z.string().refine((val) => !isNaN(Date.parse(val)), {
    message: "La fecha de inicio no es válida.",
  }),
  endTime: z.string().refine((val) => !isNaN(Date.parse(val)), {
    message: "La fecha de fin no es válida.",
  }),
  reason: z.string().max(255, "El motivo no puede exceder los 255 caracteres.").optional(),
});
