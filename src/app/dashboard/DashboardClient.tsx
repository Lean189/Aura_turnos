"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import { Booking, Branch, Service, Staff, TenantUser, WorkHour, TimeBlock } from "@/types";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface StaffServiceRelation {
  staff_id: string;
  service_id: string;
}

interface DashboardClientProps {
  tenantName: string;
  initialBookings: Booking[];
  branchesList: Branch[];
  servicesList: Service[];
  staffList: Staff[];
  initialUsersList: TenantUser[];
  initialStaffServices: StaffServiceRelation[];
  ownStaffId?: string;
  userBranchScopeId?: string | null;
  user: {
    id: string;
    name?: string | null;
    email?: string | null;
    role: string;
    tenantId?: string;
  };
}

export function DashboardClient({
  tenantName,
  initialBookings,
  branchesList: initialBranchesList,
  servicesList: initialServicesList,
  staffList: initialStaffList,
  initialUsersList,
  initialStaffServices,
  ownStaffId,
  userBranchScopeId,
  user,
}: DashboardClientProps) {
  const isStaffUser = user.role === "staff";
  const isReceptionistScoped = user.role === "receptionist" && !!userBranchScopeId;
  const isAdminUser = user.role === "admin" || user.role === "superadmin";
  const [activeTab, setActiveTab] = useState<
    "bookings" | "branches" | "users" | "services" | "staff" | "config"
  >("bookings");
  const [bookingsList, setBookingsList] = useState<Booking[]>(initialBookings);
  const [branchesList, setBranchesList] = useState<Branch[]>(initialBranchesList);
  const [servicesList, setServicesList] = useState<Service[]>(initialServicesList);
  const [staffList, setStaffList] = useState<Staff[]>(initialStaffList);
  const [usersList, setUsersList] = useState<TenantUser[]>(initialUsersList);
  const [staffServicesList, setStaffServicesList] = useState<StaffServiceRelation[]>(initialStaffServices);

  // Estados de administración de Sucursales
  const [branchModalOpen, setBranchModalOpen] = useState<boolean>(false);
  const [editingBranch, setEditingBranch] = useState<Branch | null>(null);
  const [brName, setBrName] = useState<string>("");
  const [brAddress, setBrAddress] = useState<string>("");
  const [brTimezone, setBrTimezone] = useState<string>("America/Argentina/Buenos_Aires");
  const [brIsActive, setBrIsActive] = useState<boolean>(true);

  // Estados de administración de Usuarios del Tenant
  const [userModalOpen, setUserModalOpen] = useState<boolean>(false);
  const [userModalMode, setUserModalMode] = useState<"create" | "edit" | "invite">("create");
  const [editingUser, setEditingUser] = useState<TenantUser | null>(null);
  const [usrName, setUsrName] = useState<string>("");
  const [usrEmail, setUsrEmail] = useState<string>("");
  const [usrRole, setUsrRole] = useState<"admin" | "receptionist" | "staff">("staff");
  const [usrBranchId, setUsrBranchId] = useState<string>("");
  const [usrStaffId, setUsrStaffId] = useState<string>("");
  const [usrIsActive, setUsrIsActive] = useState<boolean>(true);

  // Estados de administración de Servicios
  const [serviceModalOpen, setServiceModalOpen] = useState<boolean>(false);
  const [editingService, setEditingService] = useState<Service | null>(null);
  const [srvName, setSrvName] = useState<string>("");
  const [srvDescription, setSrvDescription] = useState<string>("");
  const [srvDuration, setSrvDuration] = useState<string>("45");
  const [srvPrice, setSrvPrice] = useState<string>("25");
  const [srvIsActive, setSrvIsActive] = useState<boolean>(true);
  const [isSavingConfig, setIsSavingConfig] = useState<boolean>(false);
  const configLockRef = useRef<boolean>(false);
  const [configFeedback, setConfigFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);

  // Estados de administración de Profesionales y Asignaciones
  const [staffModalOpen, setStaffModalOpen] = useState<boolean>(false);
  const [editingStaff, setEditingStaff] = useState<Staff | null>(null);
  const [stfName, setStfName] = useState<string>("");
  const [stfBranchId, setStfBranchId] = useState<string>(branchesList[0]?.id || "");
  const [stfEmail, setStfEmail] = useState<string>("");
  const [stfPhone, setStfPhone] = useState<string>("");
  const [stfIsActive, setStfIsActive] = useState<boolean>(true);
  const [stfServiceIds, setStfServiceIds] = useState<string[]>([]);
  const [assignModalStaff, setAssignModalStaff] = useState<Staff | null>(null);
  const [assignServiceIds, setAssignServiceIds] = useState<string[]>([]);

  // Estados para agregar bloque horario (jornada dividida)
  const [newWhDay, setNewWhDay] = useState<number>(1);
  const [newWhStart, setNewWhStart] = useState<string>("14:00");
  const [newWhEnd, setNewWhEnd] = useState<string>("18:00");

  // Filtros de reservas
  const [filterDate, setFilterDate] = useState<string>("");
  const [filterStatus, setFilterStatus] = useState<string>("all");
  const [filterBranch, setFilterBranch] = useState<string>("all");
  const [filterStaff, setFilterStaff] = useState<string>("all");

  // Estados de operación y feedback
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const actionLockRef = useRef<boolean>(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);

  // Modales operativos
  const [detailBooking, setDetailBooking] = useState<Booking | null>(null);
  const [cancelTarget, setCancelTarget] = useState<Booking | null>(null);
  const [rescheduleTarget, setRescheduleTarget] = useState<Booking | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState<string>("");
  const [rescheduleSlots, setRescheduleSlots] = useState<string[]>([]);
  const [selectedRescheduleSlot, setSelectedRescheduleSlot] = useState<string | null>(null);
  const [isLoadingRescheduleSlots, setIsLoadingRescheduleSlots] = useState<boolean>(false);
  const [rescheduleError, setRescheduleError] = useState<string | null>(null);

  // Determinar la sucursal del usuario
  const matchedStaffProfile =
    staffList.find((s) => s.id === ownStaffId) ||
    staffList.find((s) => s.name === user.name) ||
    staffList[0];
  const scopedBranch = userBranchScopeId
    ? branchesList.find((b) => b.id === userBranchScopeId)
    : undefined;
  const userBranch =
    scopedBranch ||
    branchesList.find((b) => b.id === matchedStaffProfile?.branchId) ||
    branchesList[0];
  const dashboardTitle = isStaffUser && userBranch
    ? `${tenantName} • ${userBranch.name}`
    : isReceptionistScoped && scopedBranch
      ? `${tenantName} • ${scopedBranch.name}`
      : tenantName;

  // Estados de configuración de agenda
  const initialConfigStaffId = isStaffUser
    ? (matchedStaffProfile?.id || "")
    : (staffList[0]?.id || "");
  const [configStaffId, setConfigStaffId] = useState<string>(initialConfigStaffId);
  const [workHoursList, setWorkHoursList] = useState<WorkHour[]>([]);
  const [timeBlocksList, setTimeBlocksList] = useState<TimeBlock[]>([]);
  const [isLoadingConfig, setIsLoadingConfig] = useState<boolean>(false);
  
  // Estados para nuevo bloqueo
  const [blockDate, setBlockDate] = useState<string>("");
  const [blockStart, setBlockStart] = useState<string>("");
  const [blockEnd, setBlockEnd] = useState<string>("");
  const [blockReason, setBlockReason] = useState<string>("");

  // Cargar configuración de agenda (Horarios y Bloqueos) de manera reutilizable
  const fetchConfig = useCallback(async (staffId: string) => {
    setIsLoadingConfig(true);
    try {
      const res = await fetch(`/api/config?staffId=${staffId}`);
      if (res.ok) {
        const data = await res.json();
        // Ordenar horarios por día de la semana (Lunes a Domingo)
        // día 1=Lunes, ..., 6=Sábado, 0=Domingo
        const sortedHours = (data.workHours || []).sort((a: WorkHour, b: WorkHour) => {
          const valA = a.dayOfWeek === 0 ? 7 : a.dayOfWeek;
          const valB = b.dayOfWeek === 0 ? 7 : b.dayOfWeek;
          return valA - valB;
        });
        setWorkHoursList(sortedHours);
        setTimeBlocksList(data.timeBlocks || []);
      }
    } catch (err) {
      console.error("Error al cargar configuración:", err);
    } finally {
      setIsLoadingConfig(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab !== "config") return;

    let isMounted = true;
    const controller = new AbortController();

    async function loadConfig() {
      setIsLoadingConfig(true);
      try {
        const res = await fetch(`/api/config?staffId=${configStaffId}`, {
          signal: controller.signal,
        });
        if (res.ok && isMounted) {
          const data = await res.json();
          const sortedHours = (data.workHours || []).sort((a: WorkHour, b: WorkHour) => {
            const valA = a.dayOfWeek === 0 ? 7 : a.dayOfWeek;
            const valB = b.dayOfWeek === 0 ? 7 : b.dayOfWeek;
            return valA - valB;
          });
          setWorkHoursList(sortedHours);
          setTimeBlocksList(data.timeBlocks || []);
        }
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        if (isMounted) {
          console.error("Error al cargar configuración:", err);
        }
      } finally {
        if (isMounted) {
          setIsLoadingConfig(false);
        }
      }
    }

    void loadConfig();

    return () => {
      isMounted = false;
      controller.abort();
    };
  }, [activeTab, configStaffId]);

  const getBranchTimezone = useCallback(
    (branchId: string) =>
      branchesList.find((br) => br.id === branchId)?.timezone || "America/Argentina/Buenos_Aires",
    [branchesList]
  );

  const getLocalDateKey = useCallback(
    (isoString: string, branchId: string) => {
      const tz = getBranchTimezone(branchId);
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: tz,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).formatToParts(new Date(isoString));
      const getPart = (type: string) => parts.find((p) => p.type === type)?.value || "01";
      return `${getPart("year")}-${getPart("month")}-${getPart("day")}`;
    },
    [getBranchTimezone]
  );

  const formatBookingDate = (isoString: string, branchId: string) =>
    new Date(isoString).toLocaleDateString([], {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: getBranchTimezone(branchId),
    });

  const formatBookingTime = (isoString: string, branchId: string) =>
    new Date(isoString).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: getBranchTimezone(branchId),
    });

  // Filtrar profesionales visibles en filtro según sucursal seleccionada o alcance
  const effectiveBranchFilter = isReceptionistScoped && userBranchScopeId ? userBranchScopeId : filterBranch;
  const filterableStaffList =
    effectiveBranchFilter === "all"
      ? staffList
      : staffList.filter((st) => st.branchId === effectiveBranchFilter);

  // Filtrar las reservas según permisos y filtros activos
  const filteredBookings = bookingsList.filter((b) => {
    if (!isStaffUser && effectiveBranchFilter !== "all" && b.branchId !== effectiveBranchFilter) return false;
    if (!isStaffUser && filterStaff !== "all" && b.staffId !== filterStaff) return false;
    if (filterStatus !== "all" && b.status !== filterStatus) return false;
    if (filterDate && getLocalDateKey(b.startTime, b.branchId) !== filterDate) return false;
    return true;
  });

  // Consultar horarios disponibles para reprogramación
  const fetchRescheduleSlots = useCallback(async (booking: Booking, dateStr: string) => {
    if (!dateStr) {
      setRescheduleSlots([]);
      return;
    }

    setIsLoadingRescheduleSlots(true);
    setRescheduleError(null);
    setSelectedRescheduleSlot(null);

    try {
      const res = await fetch(
        `/api/availability?staffId=${encodeURIComponent(booking.staffId)}&serviceId=${encodeURIComponent(booking.serviceId)}&date=${encodeURIComponent(dateStr)}`
      );
      const data = await res.json();
      if (res.ok) {
        setRescheduleSlots((data.slots || []) as string[]);
      } else {
        setRescheduleSlots([]);
        setRescheduleError(data.error || "No pudimos consultar horarios disponibles.");
      }
    } catch (err) {
      console.error(err);
      setRescheduleSlots([]);
      setRescheduleError("Error de conexión al consultar disponibilidad.");
    } finally {
      setIsLoadingRescheduleSlots(false);
    }
  }, []);

  const openRescheduleModal = (booking: Booking) => {
    const initialDate = getLocalDateKey(booking.startTime, booking.branchId);
    setRescheduleTarget(booking);
    setRescheduleDate(initialDate);
    setSelectedRescheduleSlot(null);
    setRescheduleError(null);
    void fetchRescheduleSlots(booking, initialDate);
  };

  // Mutación de estado de reserva con prevención de doble envío
  const handleUpdateStatus = async (bookingId: string, newStatus: string) => {
    if (actionLockRef.current || updatingId !== null) return;

    actionLockRef.current = true;
    setUpdatingId(bookingId);
    setFeedback(null);

    try {
      const response = await fetch(`/api/bookings/${bookingId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: newStatus }),
      });

      const data = await response.json();

      if (response.ok && data.booking) {
        const updatedBooking = data.booking as Booking;
        setBookingsList((prev) =>
          prev.map((b) => (b.id === bookingId ? { ...b, ...updatedBooking } : b))
        );
        if (detailBooking?.id === bookingId) {
          setDetailBooking((prev) => (prev ? { ...prev, ...updatedBooking } : null));
        }
        setCancelTarget(null);
        setFeedback({
          type: "success",
          message: data.message || "Reserva actualizada correctamente.",
        });
      } else {
        setFeedback({
          type: "error",
          message: data.error || "Error al actualizar la reserva.",
        });
      }
    } catch (err) {
      console.error(err);
      setFeedback({ type: "error", message: "Error de conexión al servidor." });
    } finally {
      actionLockRef.current = false;
      setUpdatingId(null);
    }
  };

  // Reprogramación de reserva con validación de disponibilidad y conflictos 409
  const handleConfirmReschedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rescheduleTarget || !selectedRescheduleSlot) return;
    if (actionLockRef.current || updatingId !== null) return;

    actionLockRef.current = true;
    setUpdatingId(rescheduleTarget.id);
    setRescheduleError(null);
    setFeedback(null);

    try {
      const response = await fetch(`/api/bookings/${rescheduleTarget.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ startTime: selectedRescheduleSlot }),
      });

      const data = await response.json();

      if (response.ok && data.booking) {
        const updatedBooking = data.booking as Booking;
        setBookingsList((prev) =>
          prev.map((b) => (b.id === rescheduleTarget.id ? { ...b, ...updatedBooking } : b))
        );
        if (detailBooking?.id === rescheduleTarget.id) {
          setDetailBooking((prev) => (prev ? { ...prev, ...updatedBooking } : null));
        }
        setRescheduleTarget(null);
        setFeedback({
          type: "success",
          message: data.message || "Reserva reprogramada correctamente.",
        });
      } else if (response.status === 409) {
        setRescheduleError(
          data.error || "El horario seleccionado ya no está disponible. Elige otro turno."
        );
        await fetchRescheduleSlots(rescheduleTarget, rescheduleDate);
      } else {
        setRescheduleError(data.error || "No fue posible reprogramar el turno.");
      }
    } catch (err) {
      console.error(err);
      setRescheduleError("Error de conexión al reprogramar el turno.");
    } finally {
      actionLockRef.current = false;
      setUpdatingId(null);
    }
  };

  // Guardar cambio en horario laboral existente
  const handleSaveWorkHour = async (whId: string, startTime: string, endTime: string, isActive: boolean) => {
    if (configLockRef.current || isSavingConfig) return;
    configLockRef.current = true;
    setIsSavingConfig(true);
    setConfigFeedback(null);

    try {
      const res = await fetch("/api/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update-work-hour",
          id: whId,
          startTime,
          endTime,
          isActive,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setConfigFeedback({ type: "success", message: data.message || "Horario laboral guardado con éxito." });
      } else {
        setConfigFeedback({ type: "error", message: data.error || "Error al guardar el horario." });
        void fetchConfig(configStaffId);
      }
    } catch (err) {
      console.error(err);
      setConfigFeedback({ type: "error", message: "Error de conexión al guardar horario." });
    } finally {
      configLockRef.current = false;
      setIsSavingConfig(false);
    }
  };

  // Agregar nuevo bloque horario (soporte de jornadas divididas)
  const handleAddWorkHourBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!configStaffId || configLockRef.current || isSavingConfig) return;

    configLockRef.current = true;
    setIsSavingConfig(true);
    setConfigFeedback(null);

    try {
      const res = await fetch("/api/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "add-work-hour",
          staffId: configStaffId,
          dayOfWeek: newWhDay,
          startTime: newWhStart,
          endTime: newWhEnd,
          isActive: true,
        }),
      });
      const data = await res.json();
      if (res.ok && data.workHour) {
        const added = data.workHour as WorkHour;
        setWorkHoursList((prev) =>
          [...prev, added].sort((a, b) => {
            const valA = a.dayOfWeek === 0 ? 7 : a.dayOfWeek;
            const valB = b.dayOfWeek === 0 ? 7 : b.dayOfWeek;
            if (valA !== valB) return valA - valB;
            return a.startTime.localeCompare(b.startTime);
          })
        );
        setConfigFeedback({ type: "success", message: data.message || "Bloque horario agregado." });
      } else {
        setConfigFeedback({ type: "error", message: data.error || "No se pudo agregar el bloque horario." });
      }
    } catch (err) {
      console.error(err);
      setConfigFeedback({ type: "error", message: "Error de conexión." });
    } finally {
      configLockRef.current = false;
      setIsSavingConfig(false);
    }
  };

  const handleDeleteWorkHourBlock = async (whId: string) => {
    if (configLockRef.current || isSavingConfig) return;
    configLockRef.current = true;
    setIsSavingConfig(true);
    setConfigFeedback(null);

    try {
      const res = await fetch(`/api/config?type=work-hour&id=${encodeURIComponent(whId)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (res.ok) {
        setWorkHoursList((prev) => prev.filter((wh) => wh.id !== whId));
        setConfigFeedback({ type: "success", message: data.message || "Bloque horario eliminado." });
      } else {
        setConfigFeedback({ type: "error", message: data.error || "No se pudo eliminar el bloque." });
      }
    } catch (err) {
      console.error(err);
      setConfigFeedback({ type: "error", message: "Error de conexión." });
    } finally {
      configLockRef.current = false;
      setIsSavingConfig(false);
    }
  };

      // --- CRUD de Sucursales ---
  const openCreateBranchModal = () => {
    setEditingBranch(null);
    setBrName("");
    setBrAddress("");
    setBrTimezone("America/Argentina/Buenos_Aires");
    setBrIsActive(true);
    setBranchModalOpen(true);
  };

  const openEditBranchModal = (br: Branch) => {
    setEditingBranch(br);
    setBrName(br.name);
    setBrAddress(br.address || "");
    setBrTimezone(br.timezone || "America/Argentina/Buenos_Aires");
    setBrIsActive(br.isActive !== false);
    setBranchModalOpen(true);
  };

  const handleSubmitBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (configLockRef.current || isSavingConfig) return;

    configLockRef.current = true;
    setIsSavingConfig(true);
    setConfigFeedback(null);

    try {
      const payload = editingBranch
        ? {
            action: "update-branch",
            id: editingBranch.id,
            name: brName,
            address: brAddress || null,
            timezone: brTimezone,
            isActive: brIsActive,
          }
        : {
            action: "create-branch",
            name: brName,
            address: brAddress || null,
            timezone: brTimezone,
            isActive: brIsActive,
          };

      const res = await fetch("/api/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();

      if (res.ok && data.branch) {
        const saved = data.branch as Branch;
        setBranchesList((prev) =>
          editingBranch
            ? prev.map((b) => (b.id === saved.id ? saved : b))
            : [...prev, saved].sort((a, b) => a.name.localeCompare(b.name))
        );
        setBranchModalOpen(false);
        setConfigFeedback({ type: "success", message: data.message });
      } else {
        setConfigFeedback({ type: "error", message: data.error || "Error al guardar la sucursal." });
      }
    } catch (err) {
      console.error(err);
      setConfigFeedback({ type: "error", message: "Error de conexión." });
    } finally {
      configLockRef.current = false;
      setIsSavingConfig(false);
    }
  };

  const handleToggleBranchActive = async (br: Branch) => {
    if (configLockRef.current || isSavingConfig) return;
    configLockRef.current = true;
    setIsSavingConfig(true);
    setConfigFeedback(null);

    try {
      const res = await fetch("/api/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update-branch",
          id: br.id,
          name: br.name,
          address: br.address || null,
          timezone: br.timezone,
          isActive: br.isActive === false,
        }),
      });
      const data = await res.json();
      if (res.ok && data.branch) {
        const saved = data.branch as Branch;
        setBranchesList((prev) => prev.map((b) => (b.id === saved.id ? saved : b)));
        setConfigFeedback({ type: "success", message: data.message });
      } else {
        setConfigFeedback({ type: "error", message: data.error || "No se pudo cambiar el estado de la sucursal." });
      }
    } catch (err) {
      console.error(err);
      setConfigFeedback({ type: "error", message: "Error de conexión." });
    } finally {
      configLockRef.current = false;
      setIsSavingConfig(false);
    }
  };

  // --- CRUD e Invitaciones de Usuarios del Tenant ---
  const openCreateUserModal = () => {
    setUserModalMode("create");
    setEditingUser(null);
    setUsrName("");
    setUsrEmail("");
    setUsrRole("staff");
    setUsrBranchId(branchesList[0]?.id || "");
    setUsrStaffId("");
    setUsrIsActive(true);
    setUserModalOpen(true);
  };

  const openInviteUserModal = (existingUser?: TenantUser) => {
    setUserModalMode("invite");
    if (existingUser) {
      setEditingUser(existingUser);
      setUsrName(existingUser.name);
      setUsrEmail(existingUser.email);
      const manageableRole =
        existingUser.role === "admin" ||
        existingUser.role === "receptionist" ||
        existingUser.role === "staff"
          ? existingUser.role
          : "staff";
      setUsrRole(manageableRole);
      setUsrBranchId(existingUser.branchId || "");
      const linkedStaff = staffList.find((st) => st.userId === existingUser.id);
      setUsrStaffId(linkedStaff?.id || "");
      setUsrIsActive(false);
    } else {
      setEditingUser(null);
      setUsrName("");
      setUsrEmail("");
      setUsrRole("staff");
      setUsrBranchId(branchesList[0]?.id || "");
      setUsrStaffId("");
      setUsrIsActive(false);
    }
    setUserModalOpen(true);
  };

  const openEditUserModal = (u: TenantUser) => {
    setUserModalMode("edit");
    setEditingUser(u);
    setUsrName(u.name);
    setUsrEmail(u.email);
    const manageableRole =
      u.role === "admin" || u.role === "receptionist" || u.role === "staff" ? u.role : "staff";
    setUsrRole(manageableRole);
    setUsrBranchId(u.branchId || "");
    const linkedStaff = staffList.find((st) => st.userId === u.id);
    setUsrStaffId(linkedStaff?.id || "");
    setUsrIsActive(u.isActive !== false);
    setUserModalOpen(true);
  };

  const handleSubmitUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (configLockRef.current || isSavingConfig) return;

    configLockRef.current = true;
    setIsSavingConfig(true);
    setConfigFeedback(null);

    try {
      const payload =
        userModalMode === "invite"
          ? {
              action: "invite-user",
              ...(editingUser ? { userId: editingUser.id } : {}),
              name: usrName,
              email: usrEmail,
              role: usrRole,
              branchId: usrRole === "admin" ? null : (usrBranchId || null),
              staffId: usrRole === "staff" ? (usrStaffId || null) : null,
            }
          : userModalMode === "edit" && editingUser
            ? {
                action: "update-user",
                id: editingUser.id,
                name: usrName,
                email: usrEmail,
                role: usrRole,
                branchId: usrRole === "admin" ? null : (usrBranchId || null),
                staffId: usrRole === "staff" ? (usrStaffId || null) : null,
                isActive: usrIsActive,
              }
            : {
                action: "create-user",
                name: usrName,
                email: usrEmail,
                role: usrRole,
                branchId: usrRole === "admin" ? null : (usrBranchId || null),
                staffId: usrRole === "staff" ? (usrStaffId || null) : null,
                isActive: usrIsActive,
              };

      const res = await fetch("/api/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();

      if (res.ok && data.user) {
        const saved = data.user as TenantUser;
        setUsersList((prev) => {
          const exists = prev.some((item) => item.id === saved.id);
          return exists
            ? prev.map((item) => (item.id === saved.id ? saved : item))
            : [...prev, saved].sort((a, b) => a.name.localeCompare(b.name));
        });
        const linkedStaffId = (data.linkedStaffId as string | null) ?? null;
        setStaffList((prev) =>
          prev.map((st) => {
            if (st.id === linkedStaffId) {
              return { ...st, userId: saved.id, ...(saved.branchId ? { branchId: saved.branchId } : {}) };
            }
            if (st.userId === saved.id && st.id !== linkedStaffId) {
              return { ...st, userId: null };
            }
            return st;
          })
        );
        setUserModalOpen(false);
        setConfigFeedback({ type: "success", message: data.message });
      } else {
        setConfigFeedback({ type: "error", message: data.error || "Error al guardar el usuario." });
      }
    } catch (err) {
      console.error(err);
      setConfigFeedback({ type: "error", message: "Error de conexión." });
    } finally {
      configLockRef.current = false;
      setIsSavingConfig(false);
    }
  };

  const handleRevokeInvitation = async (u: TenantUser) => {
    if (configLockRef.current || isSavingConfig) return;

    configLockRef.current = true;
    setIsSavingConfig(true);
    setConfigFeedback(null);

    try {
      const res = await fetch("/api/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "revoke-invitation",
          userId: u.id,
        }),
      });
      const data = await res.json();
      if (res.ok && data.user) {
        const saved = data.user as TenantUser;
        setUsersList((prev) => prev.map((item) => (item.id === saved.id ? saved : item)));
        setConfigFeedback({ type: "success", message: data.message });
      } else {
        setConfigFeedback({
          type: "error",
          message: data.error || "No se pudo revocar la invitación.",
        });
      }
    } catch (err) {
      console.error(err);
      setConfigFeedback({ type: "error", message: "Error de conexión." });
    } finally {
      configLockRef.current = false;
      setIsSavingConfig(false);
    }
  };

  const handleToggleUserActive = async (u: TenantUser) => {
    if (u.id === user.id || configLockRef.current || isSavingConfig) return;
    const manageableRole =
      u.role === "admin" || u.role === "receptionist" || u.role === "staff" ? u.role : null;
    if (!manageableRole) return;

    configLockRef.current = true;
    setIsSavingConfig(true);
    setConfigFeedback(null);

    try {
      const linkedStaff = staffList.find((st) => st.userId === u.id);
      const res = await fetch("/api/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update-user",
          id: u.id,
          name: u.name,
          email: u.email,
          role: manageableRole,
          branchId: u.branchId || null,
          staffId: linkedStaff?.id || null,
          isActive: u.isActive === false,
        }),
      });
      const data = await res.json();
      if (res.ok && data.user) {
        const saved = data.user as TenantUser;
        setUsersList((prev) => prev.map((item) => (item.id === saved.id ? saved : item)));
        setConfigFeedback({ type: "success", message: data.message });
      } else {
        setConfigFeedback({ type: "error", message: data.error || "No se pudo actualizar el usuario." });
      }
    } catch (err) {
      console.error(err);
      setConfigFeedback({ type: "error", message: "Error de conexión." });
    } finally {
      configLockRef.current = false;
      setIsSavingConfig(false);
    }
  };

  // --- CRUD de Servicios ---
  const openCreateServiceModal = () => {
    setEditingService(null);
    setSrvName("");
    setSrvDescription("");
    setSrvDuration("45");
    setSrvPrice("25");
    setSrvIsActive(true);
    setServiceModalOpen(true);
  };

  const openEditServiceModal = (srv: Service) => {
    setEditingService(srv);
    setSrvName(srv.name);
    setSrvDescription(srv.description || "");
    setSrvDuration(String(srv.duration));
    setSrvPrice(String(srv.price));
    setSrvIsActive(srv.isActive !== false);
    setServiceModalOpen(true);
  };

  const handleSubmitService = async (e: React.FormEvent) => {
    e.preventDefault();
    if (configLockRef.current || isSavingConfig) return;

    configLockRef.current = true;
    setIsSavingConfig(true);
    setConfigFeedback(null);

    try {
      const payload = editingService
        ? {
            action: "update-service",
            id: editingService.id,
            name: srvName,
            description: srvDescription || null,
            durationMinutes: Number(srvDuration),
            price: Number(srvPrice),
            isActive: srvIsActive,
          }
        : {
            action: "create-service",
            name: srvName,
            description: srvDescription || null,
            durationMinutes: Number(srvDuration),
            price: Number(srvPrice),
            isActive: srvIsActive,
          };

      const res = await fetch("/api/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();

      if (res.ok && data.service) {
        const saved = data.service as Service;
        setServicesList((prev) =>
          editingService
            ? prev.map((s) => (s.id === saved.id ? saved : s))
            : [...prev, saved].sort((a, b) => a.name.localeCompare(b.name))
        );
        setServiceModalOpen(false);
        setConfigFeedback({ type: "success", message: data.message });
      } else {
        setConfigFeedback({ type: "error", message: data.error || "Error al guardar el servicio." });
      }
    } catch (err) {
      console.error(err);
      setConfigFeedback({ type: "error", message: "Error de conexión." });
    } finally {
      configLockRef.current = false;
      setIsSavingConfig(false);
    }
  };

  const handleToggleServiceActive = async (srv: Service) => {
    if (configLockRef.current || isSavingConfig) return;
    configLockRef.current = true;
    setIsSavingConfig(true);
    setConfigFeedback(null);

    try {
      const res = await fetch("/api/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update-service",
          id: srv.id,
          name: srv.name,
          description: srv.description || null,
          durationMinutes: srv.duration,
          price: srv.price,
          isActive: srv.isActive === false,
        }),
      });
      const data = await res.json();
      if (res.ok && data.service) {
        const saved = data.service as Service;
        setServicesList((prev) => prev.map((s) => (s.id === saved.id ? saved : s)));
        setConfigFeedback({ type: "success", message: data.message });
      } else {
        setConfigFeedback({ type: "error", message: data.error || "No se pudo cambiar el estado del servicio." });
      }
    } catch (err) {
      console.error(err);
      setConfigFeedback({ type: "error", message: "Error de conexión." });
    } finally {
      configLockRef.current = false;
      setIsSavingConfig(false);
    }
  };

  const handleDeleteService = async (srv: Service) => {
    if (configLockRef.current || isSavingConfig) return;
    configLockRef.current = true;
    setIsSavingConfig(true);
    setConfigFeedback(null);

    try {
      const res = await fetch(`/api/config?type=service&id=${encodeURIComponent(srv.id)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (res.ok) {
        setServicesList((prev) => prev.filter((s) => s.id !== srv.id));
        setStaffServicesList((prev) => prev.filter((ss) => ss.service_id !== srv.id));
        setConfigFeedback({ type: "success", message: data.message });
      } else {
        setConfigFeedback({ type: "error", message: data.error || "No se pudo eliminar el servicio." });
      }
    } catch (err) {
      console.error(err);
      setConfigFeedback({ type: "error", message: "Error de conexión." });
    } finally {
      configLockRef.current = false;
      setIsSavingConfig(false);
    }
  };

  // --- CRUD de Profesionales y Asignación de Servicios ---
  const openCreateStaffModal = () => {
    setEditingStaff(null);
    setStfName("");
    setStfBranchId(branchesList[0]?.id || "");
    setStfEmail("");
    setStfPhone("");
    setStfIsActive(true);
    setStfServiceIds([]);
    setStaffModalOpen(true);
  };

  const openEditStaffModal = (stf: Staff) => {
    setEditingStaff(stf);
    setStfName(stf.name);
    setStfBranchId(stf.branchId);
    setStfEmail(stf.email || "");
    setStfPhone(stf.phone || "");
    setStfIsActive(stf.isActive !== false);
    setStaffModalOpen(true);
  };

  const handleSubmitStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (configLockRef.current || isSavingConfig) return;

    configLockRef.current = true;
    setIsSavingConfig(true);
    setConfigFeedback(null);

    try {
      const payload = editingStaff
        ? {
            action: "update-staff",
            id: editingStaff.id,
            name: stfName,
            branchId: stfBranchId,
            email: stfEmail,
            phone: stfPhone,
            isActive: stfIsActive,
          }
        : {
            action: "create-staff",
            name: stfName,
            branchId: stfBranchId,
            email: stfEmail,
            phone: stfPhone,
            isActive: stfIsActive,
            serviceIds: stfServiceIds,
          };

      const res = await fetch("/api/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();

      if (res.ok && data.staff) {
        const saved = data.staff as Staff;
        if (editingStaff) {
          setStaffList((prev) => prev.map((st) => (st.id === saved.id ? saved : st)));
        } else {
          setStaffList((prev) => [...prev, saved].sort((a, b) => a.name.localeCompare(b.name)));
          if (Array.isArray(data.serviceIds) && data.serviceIds.length > 0) {
            setStaffServicesList((prev) => [
              ...prev,
              ...(data.serviceIds as string[]).map((srvId) => ({ staff_id: saved.id, service_id: srvId })),
            ]);
          }
        }
        setStaffModalOpen(false);
        setConfigFeedback({ type: "success", message: data.message });
      } else {
        setConfigFeedback({ type: "error", message: data.error || "Error al guardar el profesional." });
      }
    } catch (err) {
      console.error(err);
      setConfigFeedback({ type: "error", message: "Error de conexión." });
    } finally {
      configLockRef.current = false;
      setIsSavingConfig(false);
    }
  };

  const handleToggleStaffActive = async (stf: Staff) => {
    if (configLockRef.current || isSavingConfig) return;
    configLockRef.current = true;
    setIsSavingConfig(true);
    setConfigFeedback(null);

    try {
      const res = await fetch("/api/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update-staff",
          id: stf.id,
          name: stf.name,
          branchId: stf.branchId,
          email: stf.email || "",
          phone: stf.phone || "",
          isActive: stf.isActive === false,
        }),
      });
      const data = await res.json();
      if (res.ok && data.staff) {
        const saved = data.staff as Staff;
        setStaffList((prev) => prev.map((st) => (st.id === saved.id ? saved : st)));
        setConfigFeedback({ type: "success", message: data.message });
      } else {
        setConfigFeedback({ type: "error", message: data.error || "No se pudo actualizar el estado." });
      }
    } catch (err) {
      console.error(err);
      setConfigFeedback({ type: "error", message: "Error de conexión." });
    } finally {
      configLockRef.current = false;
      setIsSavingConfig(false);
    }
  };

  const openAssignServicesModal = (stf: Staff) => {
    setAssignModalStaff(stf);
    setAssignServiceIds(
      staffServicesList.filter((ss) => ss.staff_id === stf.id).map((ss) => ss.service_id)
    );
  };

  const handleSaveStaffServices = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignModalStaff || configLockRef.current || isSavingConfig) return;

    configLockRef.current = true;
    setIsSavingConfig(true);
    setConfigFeedback(null);

    try {
      const res = await fetch("/api/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "set-staff-services",
          staffId: assignModalStaff.id,
          serviceIds: assignServiceIds,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setStaffServicesList((prev) => [
          ...prev.filter((ss) => ss.staff_id !== assignModalStaff.id),
          ...assignServiceIds.map((srvId) => ({ staff_id: assignModalStaff.id, service_id: srvId })),
        ]);
        setAssignModalStaff(null);
        setConfigFeedback({ type: "success", message: data.message });
      } else {
        setConfigFeedback({ type: "error", message: data.error || "Error al asignar servicios." });
      }
    } catch (err) {
      console.error(err);
      setConfigFeedback({ type: "error", message: "Error de conexión." });
    } finally {
      configLockRef.current = false;
      setIsSavingConfig(false);
    }
  };

  // Agregar un bloqueo de franja horaria
  const handleAddBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!blockDate || !blockStart || !blockEnd) {
      alert("Por favor, completa la fecha, hora de inicio y fin.");
      return;
    }

    const startIso = new Date(`${blockDate}T${blockStart}:00`).toISOString();
    const endIso = new Date(`${blockDate}T${blockEnd}:00`).toISOString();

    if (new Date(startIso) >= new Date(endIso)) {
      alert("La hora de inicio debe ser anterior a la hora de fin.");
      return;
    }

    try {
      const res = await fetch("/api/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "add-time-block",
          staffId: configStaffId,
          startTime: startIso,
          endTime: endIso,
          reason: blockReason || "Bloqueo administrativo",
        }),
      });

      if (res.ok) {
        const data = await res.json();
        setTimeBlocksList((prev) => [...prev, data.timeBlock]);
        setBlockDate("");
        setBlockStart("");
        setBlockEnd("");
        setBlockReason("");
        alert("Horario bloqueado con éxito.");
      } else {
        const data = await res.json();
        alert(data.error || "Error al bloquear la franja horaria.");
      }
    } catch (err) {
      console.error(err);
      alert("Error de conexión.");
    }
  };

  // Eliminar un bloqueo
  const handleDeleteBlock = async (blockId: string) => {
    try {
      const res = await fetch(`/api/config?id=${blockId}`, {
        method: "DELETE",
      });
      if (res.ok) {
        setTimeBlocksList((prev) => prev.filter((tb) => tb.id !== blockId));
        alert("Bloqueo eliminado correctamente.");
      } else {
        alert("Error al eliminar el bloqueo.");
      }
    } catch (err) {
      console.error(err);
      alert("Error de conexión.");
    }
  };

  function handleLocalHourChange(whId: string, field: "isActive", value: boolean): void;
  function handleLocalHourChange(whId: string, field: "startTime" | "endTime", value: string): void;
  function handleLocalHourChange(
    whId: string,
    field: "startTime" | "endTime" | "isActive",
    value: string | boolean
  ) {
    setWorkHoursList((prev) =>
      prev.map((wh) => (wh.id === whId ? { ...wh, [field]: value } : wh))
    );
  }

  const getDayName = (dayNum: number) => {
    const days = [
      "Domingo",
      "Lunes",
      "Martes",
      "Miércoles",
      "Jueves",
      "Viernes",
      "Sábado",
    ];
    return days[dayNum];
  };

  // Cálculos de KPI/Estadísticas usando precios reales
  const activeBookings = bookingsList.filter((b) => b.status !== "cancelled");
  const completedBookings = bookingsList.filter((b) => b.status === "completed");

  const getBookingPrice = (b: Booking) => {
    if (typeof b.priceCharged === "number" && !Number.isNaN(b.priceCharged)) {
      return b.priceCharged;
    }
    const srv = servicesList.find((s) => s.id === b.serviceId);
    return srv ? srv.price : 0;
  };

  const totalRevenue = activeBookings.reduce((sum, b) => sum + getBookingPrice(b), 0);
  const completedRevenue = completedBookings.reduce((sum, b) => sum + getBookingPrice(b), 0);

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "pending":
        return <span className="bg-yellow-500/10 text-yellow-300 border border-yellow-500/20 px-2 py-0.5 rounded text-[10px] font-mono uppercase">Pendiente</span>;
      case "completed":
        return <span className="bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 px-2 py-0.5 rounded text-[10px] font-mono uppercase">Completado</span>;
      case "cancelled":
        return <span className="bg-red-500/10 text-red-400 border border-red-500/20 px-2 py-0.5 rounded text-[10px] font-mono uppercase">Cancelado</span>;
      case "no_show":
        return <span className="bg-amber-500/10 text-amber-400 border border-amber-500/20 px-2 py-0.5 rounded text-[10px] font-mono uppercase">No Show</span>;
      default:
        return <span className="bg-blue-500/10 text-blue-400 border border-blue-500/20 px-2 py-0.5 rounded text-[10px] font-mono uppercase">Confirmado</span>;
    }
  };

  return (
    <div className="min-h-screen bg-neutral-950 text-neutral-100 font-sans selection:bg-amber-400 selection:text-neutral-900">
      
      {/* Cabecera del Dashboard */}
      <header className="border-b border-neutral-900 bg-neutral-950 sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 py-4 flex justify-between items-center">
          <div className="flex items-center gap-3">
            <span className="text-sm font-bold tracking-widest bg-gradient-to-r from-amber-200 to-yellow-500 bg-clip-text text-transparent sm:text-base">
              {dashboardTitle.toUpperCase()}
            </span>
            <span className="text-[9px] text-neutral-400 bg-neutral-900 border border-neutral-800 rounded px-1.5 py-0.5 font-mono uppercase">
              {user.role}
            </span>
          </div>

          <div className="flex items-center gap-4">
            <div className="text-right hidden sm:block">
              <p className="text-xs text-neutral-300 font-medium">{user.name}</p>
              <p className="text-[10px] text-neutral-500 font-mono">{user.email}</p>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={async () => {
                const supabase = createBrowserSupabaseClient();
                await supabase.auth.signOut();
                window.location.assign("/login");
              }}
              className="border-neutral-800 text-neutral-400 hover:text-neutral-100 hover:bg-neutral-900 text-xs py-1 px-3"
            >
              Cerrar Sesión
            </Button>
          </div>
        </div>
      </header>

      {/* Tabs de Navegación */}
      <div className="max-w-7xl mx-auto px-4 mt-6">
        <div className="flex flex-wrap gap-6 border-b border-neutral-900">
          <button
            type="button"
            onClick={() => setActiveTab("bookings")}
            className={`pb-3 text-xs font-semibold tracking-wider uppercase border-b-2 transition-all cursor-pointer ${
              activeTab === "bookings"
                ? "border-amber-400 text-amber-400"
                : "border-transparent text-neutral-400 hover:text-neutral-200"
            }`}
          >
            Gestión de Turnos
          </button>
          {isAdminUser && (
            <>
              <button
                type="button"
                onClick={() => {
                  setActiveTab("branches");
                  setConfigFeedback(null);
                }}
                className={`pb-3 text-xs font-semibold tracking-wider uppercase border-b-2 transition-all cursor-pointer ${
                  activeTab === "branches"
                    ? "border-amber-400 text-amber-400"
                    : "border-transparent text-neutral-400 hover:text-neutral-200"
                }`}
              >
                Sucursales
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab("users");
                  setConfigFeedback(null);
                }}
                className={`pb-3 text-xs font-semibold tracking-wider uppercase border-b-2 transition-all cursor-pointer ${
                  activeTab === "users"
                    ? "border-amber-400 text-amber-400"
                    : "border-transparent text-neutral-400 hover:text-neutral-200"
                }`}
              >
                Usuarios
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab("services");
                  setConfigFeedback(null);
                }}
                className={`pb-3 text-xs font-semibold tracking-wider uppercase border-b-2 transition-all cursor-pointer ${
                  activeTab === "services"
                    ? "border-amber-400 text-amber-400"
                    : "border-transparent text-neutral-400 hover:text-neutral-200"
                }`}
              >
                Servicios
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab("staff");
                  setConfigFeedback(null);
                }}
                className={`pb-3 text-xs font-semibold tracking-wider uppercase border-b-2 transition-all cursor-pointer ${
                  activeTab === "staff"
                    ? "border-amber-400 text-amber-400"
                    : "border-transparent text-neutral-400 hover:text-neutral-200"
                }`}
              >
                Profesionales
              </button>
            </>
          )}
          {(isAdminUser || isStaffUser) && (
            <button
              type="button"
              onClick={() => {
                setActiveTab("config");
                setConfigFeedback(null);
              }}
              className={`pb-3 text-xs font-semibold tracking-wider uppercase border-b-2 transition-all cursor-pointer ${
                activeTab === "config"
                  ? "border-amber-400 text-amber-400"
                  : "border-transparent text-neutral-400 hover:text-neutral-200"
              }`}
            >
              Horarios y Bloqueos
            </button>
          )}
        </div>
      </div>

      <main className="max-w-7xl mx-auto px-4 py-8 space-y-8">
        {activeTab !== "bookings" && configFeedback && (
          <div
            className={`p-3 rounded-xl border text-xs flex items-center justify-between gap-3 ${
              configFeedback.type === "success"
                ? "bg-emerald-950/30 border-emerald-500/30 text-emerald-300"
                : "bg-red-950/30 border-red-500/30 text-red-400"
            }`}
          >
            <span>{configFeedback.message}</span>
            <button
              type="button"
              onClick={() => setConfigFeedback(null)}
              className="text-neutral-400 hover:text-neutral-200 text-xs"
            >
              ✕
            </button>
          </div>
        )}
        
        {activeTab === "bookings" ? (
          <>
            {/* Sección de Tarjetas de KPI */}
            <section className="grid grid-cols-1 md:grid-cols-4 gap-6">
              
              <div className="bg-neutral-900/30 border border-neutral-900 rounded-2xl p-5 relative overflow-hidden">
                <div className="absolute top-0 left-0 w-full h-[1px] bg-gradient-to-r from-amber-500/30 to-transparent" />
                <p className="text-xs text-neutral-500 uppercase tracking-wider font-mono">Turnos Totales</p>
                <h3 className="text-3xl font-bold font-mono text-neutral-100 mt-2">{bookingsList.length}</h3>
                <p className="text-[10px] text-neutral-500 mt-1">Registrados en este local</p>
              </div>

              <div className="bg-neutral-900/30 border border-neutral-900 rounded-2xl p-5 relative overflow-hidden">
                <div className="absolute top-0 left-0 w-full h-[1px] bg-gradient-to-r from-amber-500/30 to-transparent" />
                <p className="text-xs text-neutral-500 uppercase tracking-wider font-mono">Facturado Estimado</p>
                <h3 className="text-3xl font-bold font-mono text-amber-400 mt-2">${totalRevenue.toFixed(2)}</h3>
                <p className="text-[10px] text-neutral-500 mt-1">Suma de reservas activas</p>
              </div>

              <div className="bg-neutral-900/30 border border-neutral-900 rounded-2xl p-5 relative overflow-hidden">
                <div className="absolute top-0 left-0 w-full h-[1px] bg-gradient-to-r from-emerald-500/30 to-transparent" />
                <p className="text-xs text-neutral-500 uppercase tracking-wider font-mono">Cobrado (Completados)</p>
                <h3 className="text-3xl font-bold font-mono text-emerald-400 mt-2">${completedRevenue.toFixed(2)}</h3>
                <p className="text-[10px] text-neutral-500 mt-1">Suma de turnos concretados</p>
              </div>

              <div className="bg-neutral-900/30 border border-neutral-900 rounded-2xl p-5 relative overflow-hidden">
                <div className="absolute top-0 left-0 w-full h-[1px] bg-gradient-to-r from-amber-500/30 to-transparent" />
                <p className="text-xs text-neutral-500 uppercase tracking-wider font-mono">Tasa de Concreción</p>
                <h3 className="text-3xl font-bold font-mono text-neutral-100 mt-2">
                  {bookingsList.length > 0
                    ? Math.round((completedBookings.length / bookingsList.length) * 100)
                    : 0}
                  %
                </h3>
                <p className="text-[10px] text-neutral-500 mt-1">{completedBookings.length} turnos completados</p>
              </div>

            </section>

            {/* Sección de Filtros y Tabla */}
            <section className="bg-neutral-900/30 border border-neutral-900 rounded-2xl p-6 relative space-y-6">
              
              {/* Barra de Filtros */}
              <div className="flex flex-col lg:flex-row justify-between items-start lg:items-end gap-4 pb-6 border-b border-neutral-900">
                <div>
                  <h2 className="text-lg font-semibold text-neutral-200">Agenda de Citas</h2>
                  <p className="text-xs text-neutral-400">Administra el estado y programación de los turnos en tiempo real</p>
                </div>
                
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:flex-wrap items-end gap-3 w-full lg:w-auto">
                  {/* Filtro Fecha */}
                  <div className="space-y-1">
                    <label className="block text-[10px] text-neutral-500 font-mono uppercase">Fecha</label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="date"
                        value={filterDate}
                        onChange={(e) => setFilterDate(e.target.value)}
                        className="bg-neutral-950 border border-neutral-800 text-neutral-200 rounded-lg text-xs py-1.5 px-2.5 focus:outline-none focus:border-amber-400 font-mono w-full"
                      />
                      {filterDate && (
                        <button
                          type="button"
                          onClick={() => setFilterDate("")}
                          className="text-[10px] text-neutral-400 hover:text-neutral-200 px-2 py-1.5 border border-neutral-800 rounded-lg"
                          title="Limpiar fecha"
                        >
                          ✕
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Filtro Estado */}
                  <div className="space-y-1">
                    <label className="block text-[10px] text-neutral-500 font-mono uppercase">Estado</label>
                    <select
                      value={filterStatus}
                      onChange={(e) => setFilterStatus(e.target.value)}
                      className="bg-neutral-950 border border-neutral-800 text-neutral-200 rounded-lg text-xs py-1.5 px-2.5 focus:outline-none focus:border-amber-400 w-full cursor-pointer"
                    >
                      <option value="all">Todos los estados</option>
                      <option value="pending">Pendiente</option>
                      <option value="confirmed">Confirmado</option>
                      <option value="completed">Completado</option>
                      <option value="cancelled">Cancelado</option>
                      <option value="no_show">No Show</option>
                    </select>
                  </div>

                  {/* Filtro Sucursal (solo roles sin alcance fijo de sucursal) */}
                  {!isStaffUser && !isReceptionistScoped && (
                    <div className="space-y-1">
                      <label className="block text-[10px] text-neutral-500 font-mono uppercase">Sucursal</label>
                      <select
                        value={filterBranch}
                        onChange={(e) => {
                          setFilterBranch(e.target.value);
                          setFilterStaff("all");
                        }}
                        className="bg-neutral-950 border border-neutral-800 text-neutral-200 rounded-lg text-xs py-1.5 px-2.5 focus:outline-none focus:border-amber-400 w-full cursor-pointer"
                      >
                        <option value="all">Todas las sucursales</option>
                        {branchesList.map((br) => (
                          <option key={br.id} value={br.id}>
                            {br.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {/* Filtro Profesional (solo roles administrativos) */}
                  {!isStaffUser && (
                    <div className="space-y-1">
                      <label className="block text-[10px] text-neutral-500 font-mono uppercase">Profesional</label>
                      <select
                        value={filterStaff}
                        onChange={(e) => setFilterStaff(e.target.value)}
                        className="bg-neutral-950 border border-neutral-800 text-neutral-200 rounded-lg text-xs py-1.5 px-2.5 focus:outline-none focus:border-amber-400 w-full cursor-pointer"
                      >
                        <option value="all">Todos los profesionales</option>
                        {filterableStaffList.map((stf) => (
                          <option key={stf.id} value={stf.id}>
                            {stf.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              </div>

              {/* Feedback Operativo */}
              {feedback && (
                <div
                  className={`p-3 rounded-xl border text-xs flex items-center justify-between gap-3 ${
                    feedback.type === "success"
                      ? "bg-emerald-950/30 border-emerald-500/30 text-emerald-300"
                      : "bg-red-950/30 border-red-500/30 text-red-400"
                  }`}
                >
                  <span>{feedback.message}</span>
                  <button
                    type="button"
                    onClick={() => setFeedback(null)}
                    className="text-neutral-400 hover:text-neutral-200 text-xs"
                  >
                    ✕
                  </button>
                </div>
              )}

              {/* Tabla de Reservas */}
              <div className="overflow-x-auto">
                {filteredBookings.length === 0 ? (
                  <div className="text-center py-12 border border-dashed border-neutral-800 rounded-xl bg-neutral-950/20">
                    <p className="text-xs text-neutral-500">No hay reservas que coincidan con los filtros seleccionados.</p>
                  </div>
                ) : (
                  <table className="w-full text-left text-xs border-collapse min-w-[780px]">
                    <thead>
                      <tr className="border-b border-neutral-900 text-neutral-500 uppercase tracking-wider font-mono text-[10px]">
                        <th className="pb-3 font-medium">Horario / Fecha</th>
                        <th className="pb-3 font-medium">Local</th>
                        <th className="pb-3 font-medium">Cliente</th>
                        <th className="pb-3 font-medium">Servicio</th>
                        <th className="pb-3 font-medium">Especialista</th>
                        <th className="pb-3 font-medium">Precio</th>
                        <th className="pb-3 font-medium">Estado</th>
                        <th className="pb-3 font-medium text-right">Acciones</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-900/60">
                      {filteredBookings.map((b) => {
                        const srv = servicesList.find((s) => s.id === b.serviceId);
                        const staff = staffList.find((st) => st.id === b.staffId);
                        const branch = branchesList.find((br) => br.id === b.branchId);
                        const isBusy = updatingId === b.id;
                        const canManage = b.status === "pending" || b.status === "confirmed";

                        return (
                          <tr key={b.id} className="hover:bg-neutral-900/10 transition-colors">
                            <td className="py-4 font-mono text-neutral-300">
                              {formatBookingDate(b.startTime, b.branchId)}{" "}
                              <span className="text-amber-400 font-semibold ml-1">
                                {formatBookingTime(b.startTime, b.branchId)} hs
                              </span>
                            </td>
                            <td className="py-4 text-neutral-400 font-medium">
                              {branch ? branch.name : "Desconocido"}
                            </td>
                            <td className="py-4">
                              <p className="font-medium text-neutral-200">{b.customerName}</p>
                              <p className="text-[10px] text-neutral-500 font-mono">{b.phone}</p>
                            </td>
                            <td className="py-4 text-neutral-300">
                              {srv ? srv.name : "Desconocido"}
                            </td>
                            <td className="py-4 text-neutral-400">
                              {staff ? staff.name : "Desconocido"}
                            </td>
                            <td className="py-4 font-mono text-neutral-200">
                              ${getBookingPrice(b).toFixed(2)}
                            </td>
                            <td className="py-4">
                              {getStatusBadge(b.status)}
                            </td>
                            <td className="py-4 text-right">
                              <div className="flex justify-end flex-wrap gap-1.5">
                                <Button
                                  size="xs"
                                  type="button"
                                  onClick={() => setDetailBooking(b)}
                                  className="bg-neutral-900 border border-neutral-800 hover:bg-neutral-800 text-neutral-300 px-2 py-0.5 rounded text-[10px] h-6 cursor-pointer"
                                >
                                  Detalle
                                </Button>

                                {b.status === "pending" && (
                                  <Button
                                    size="xs"
                                    type="button"
                                    disabled={updatingId !== null}
                                    onClick={() => handleUpdateStatus(b.id, "confirmed")}
                                    className="bg-blue-500 hover:bg-blue-400 text-neutral-950 font-semibold px-2 py-0.5 rounded text-[10px] h-6 cursor-pointer"
                                  >
                                    {isBusy ? "..." : "Confirmar"}
                                  </Button>
                                )}

                                {b.status === "confirmed" && (
                                  <>
                                    <Button
                                      size="xs"
                                      type="button"
                                      disabled={updatingId !== null}
                                      onClick={() => handleUpdateStatus(b.id, "completed")}
                                      className="bg-emerald-500 hover:bg-emerald-400 text-neutral-950 font-semibold px-2 py-0.5 rounded text-[10px] h-6 cursor-pointer"
                                    >
                                      {isBusy ? "..." : "Completar"}
                                    </Button>
                                    <Button
                                      size="xs"
                                      type="button"
                                      disabled={updatingId !== null}
                                      onClick={() => handleUpdateStatus(b.id, "no_show")}
                                      className="bg-amber-500 hover:bg-amber-400 text-neutral-950 font-semibold px-2 py-0.5 rounded text-[10px] h-6 cursor-pointer"
                                    >
                                      No Show
                                    </Button>
                                  </>
                                )}

                                {canManage && (
                                  <>
                                    <Button
                                      size="xs"
                                      type="button"
                                      disabled={updatingId !== null}
                                      onClick={() => openRescheduleModal(b)}
                                      className="bg-neutral-800 hover:bg-neutral-700 text-amber-300 border border-amber-400/30 font-medium px-2 py-0.5 rounded text-[10px] h-6 cursor-pointer"
                                    >
                                      Reprogramar
                                    </Button>
                                    <Button
                                      size="xs"
                                      type="button"
                                      disabled={updatingId !== null}
                                      onClick={() => setCancelTarget(b)}
                                      className="bg-red-500 hover:bg-red-400 text-neutral-950 font-semibold px-2 py-0.5 rounded text-[10px] h-6 cursor-pointer"
                                    >
                                      Cancelar
                                    </Button>
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>

            </section>
          </>
        ) : activeTab === "branches" && isAdminUser ? (
          /* PESTAÑA SUCURSALES */
          <section className="bg-neutral-900/30 border border-neutral-900 rounded-2xl p-6 space-y-6">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 pb-4 border-b border-neutral-900">
              <div>
                <h2 className="text-lg font-semibold text-neutral-200">Sucursales del Negocio</h2>
                <p className="text-xs text-neutral-400">
                  Administra locales, direcciones, huso horario y estado operativo sin afectar reservas históricas.
                </p>
              </div>
              <Button
                type="button"
                onClick={openCreateBranchModal}
                className="bg-amber-400 hover:bg-amber-300 text-neutral-950 font-semibold text-xs px-4 py-2 rounded-lg cursor-pointer"
              >
                + Nueva Sucursal
              </Button>
            </div>

            {branchesList.length === 0 ? (
              <div className="text-center py-10 border border-dashed border-neutral-800 rounded-xl">
                <p className="text-xs text-neutral-500">No hay sucursales registradas en este negocio.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {branchesList.map((br) => {
                  const active = br.isActive !== false;
                  return (
                    <div
                      key={br.id}
                      className="bg-neutral-950/60 border border-neutral-800 rounded-xl p-4 flex flex-col justify-between gap-4"
                    >
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="font-semibold text-sm text-neutral-100">{br.name}</h3>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-mono uppercase border ${
                              active
                                ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
                                : "bg-neutral-800 text-neutral-400 border-neutral-700"
                            }`}
                          >
                            {active ? "Activa" : "Inactiva"}
                          </span>
                        </div>
                        <p className="text-xs text-neutral-400">{br.address || "Sin dirección especificada."}</p>
                        <p className="text-[11px] text-amber-400/90 font-mono">🌐 {br.timezone}</p>
                      </div>

                      <div className="flex flex-wrap gap-2 pt-3 border-t border-neutral-900">
                        <Button
                          size="xs"
                          type="button"
                          disabled={isSavingConfig}
                          onClick={() => openEditBranchModal(br)}
                          className="bg-neutral-800 hover:bg-neutral-700 text-neutral-200 text-[11px] px-2.5 h-7 cursor-pointer"
                        >
                          Editar
                        </Button>
                        <Button
                          size="xs"
                          type="button"
                          disabled={isSavingConfig}
                          onClick={() => handleToggleBranchActive(br)}
                          className="bg-neutral-900 border border-neutral-700 hover:bg-neutral-800 text-neutral-300 text-[11px] px-2.5 h-7 cursor-pointer ml-auto"
                        >
                          {active ? "Desactivar" : "Activar"}
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        ) : activeTab === "users" && isAdminUser ? (
          /* PESTAÑA USUARIOS Y PERMISOS */
          <section className="bg-neutral-900/30 border border-neutral-900 rounded-2xl p-6 space-y-6">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 pb-4 border-b border-neutral-900">
              <div>
                <h2 className="text-lg font-semibold text-neutral-200">Usuarios y Permisos</h2>
                <p className="text-xs text-neutral-400">
                  Gestiona cuentas internas (`admin`, `receptionist`, `staff`), estado de acceso y alcance por sucursal.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  onClick={() => openInviteUserModal()}
                  className="bg-amber-400 hover:bg-amber-300 text-neutral-950 font-semibold text-xs px-4 py-2 rounded-lg cursor-pointer"
                >
                  + Invitar usuario
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={openCreateUserModal}
                  className="border-neutral-700 text-neutral-300 hover:bg-neutral-800 text-xs px-3 py-2 rounded-lg cursor-pointer"
                >
                  + Nuevo Usuario
                </Button>
              </div>
            </div>

            {usersList.length === 0 ? (
              <div className="text-center py-10 border border-dashed border-neutral-800 rounded-xl">
                <p className="text-xs text-neutral-500">No hay usuarios internos registrados.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {usersList.map((u) => {
                  const active = u.isActive !== false;
                  const isSelf = u.id === user.id;
                  const assignedBranch = branchesList.find((br) => br.id === u.branchId);
                  const linkedStaff = staffList.find((st) => st.userId === u.id);

                  return (
                    <div
                      key={u.id}
                      className="bg-neutral-950/60 border border-neutral-800 rounded-xl p-4 flex flex-col justify-between gap-4"
                    >
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h3 className="font-semibold text-sm text-neutral-100">
                              {u.name} {isSelf && <span className="text-[10px] text-amber-400 font-mono">(Tú)</span>}
                            </h3>
                            <p className="text-xs text-neutral-400 font-mono">{u.email}</p>
                          </div>
                          <div className="flex flex-wrap items-center justify-end gap-1.5">
                            <span className="px-2 py-0.5 rounded text-[10px] font-mono uppercase bg-amber-500/10 text-amber-300 border border-amber-500/20">
                              {u.role}
                            </span>
                            {u.invitationStatus === "pending" ? (
                              <span className="px-2 py-0.5 rounded text-[10px] font-mono uppercase border bg-amber-500/10 text-amber-300 border-amber-500/30">
                                Invitación pendiente
                              </span>
                            ) : u.invitationStatus === "revoked" ? (
                              <span className="px-2 py-0.5 rounded text-[10px] font-mono uppercase border bg-red-500/10 text-red-300 border-red-500/30">
                                Revocada
                              </span>
                            ) : (
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-mono uppercase border ${
                                  active
                                    ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
                                    : "bg-neutral-800 text-neutral-400 border-neutral-700"
                                }`}
                              >
                                {active ? "Activo" : "Inactivo"}
                              </span>
                            )}
                            {u.invitationStatus === "active" && !u.authLinked && (
                              <span className="px-2 py-0.5 rounded text-[10px] font-mono border bg-neutral-900 text-neutral-400 border-neutral-700">
                                Sin cuenta
                              </span>
                            )}
                          </div>
                        </div>
                        <p className="text-[11px] text-neutral-400">
                          Alcance:{" "}
                          <span className="text-neutral-200">
                            {u.role === "admin" || u.role === "superadmin"
                              ? "Todo el negocio"
                              : assignedBranch
                                ? assignedBranch.name
                                : "Todas las sucursales del negocio"}
                          </span>
                        </p>
                        {linkedStaff && (
                          <p className="text-[11px] text-neutral-400">
                            Agenda vinculada: <span className="text-amber-300">{linkedStaff.name}</span>
                          </p>
                        )}
                      </div>

                      {u.role !== "superadmin" && (
                        <div className="flex flex-wrap gap-2 pt-3 border-t border-neutral-900">
                          <Button
                            size="xs"
                            type="button"
                            disabled={isSavingConfig}
                            onClick={() => openEditUserModal(u)}
                            className="bg-neutral-800 hover:bg-neutral-700 text-neutral-200 text-[11px] px-2.5 h-7 cursor-pointer"
                          >
                            Editar
                          </Button>
                          {(!u.authLinked || u.invitationStatus !== "active") && (
                            <Button
                              size="xs"
                              type="button"
                              disabled={isSavingConfig}
                              onClick={() => openInviteUserModal(u)}
                              className="bg-amber-500/15 border border-amber-500/30 hover:bg-amber-500/25 text-amber-300 text-[11px] px-2.5 h-7 cursor-pointer"
                            >
                              {u.invitationStatus === "pending" ? "Reenviar invitación" : "Invitar"}
                            </Button>
                          )}
                          {u.invitationStatus === "pending" && (
                            <Button
                              size="xs"
                              type="button"
                              disabled={isSavingConfig}
                              onClick={() => handleRevokeInvitation(u)}
                              className="bg-red-500/10 border border-red-500/30 hover:bg-red-500/20 text-red-300 text-[11px] px-2.5 h-7 cursor-pointer"
                            >
                              Revocar invitación
                            </Button>
                          )}
                          {!isSelf && u.invitationStatus === "active" && (
                            <Button
                              size="xs"
                              type="button"
                              disabled={isSavingConfig}
                              onClick={() => handleToggleUserActive(u)}
                              className="bg-neutral-900 border border-neutral-700 hover:bg-neutral-800 text-neutral-300 text-[11px] px-2.5 h-7 cursor-pointer ml-auto"
                            >
                              {active ? "Desactivar" : "Activar"}
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        ) : activeTab === "services" && isAdminUser ? (
          /* PESTAÑA SERVICIOS */
          <section className="bg-neutral-900/30 border border-neutral-900 rounded-2xl p-6 space-y-6">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 pb-4 border-b border-neutral-900">
              <div>
                <h2 className="text-lg font-semibold text-neutral-200">Catálogo de Servicios</h2>
                <p className="text-xs text-neutral-400">Crea, edita y activa o desactiva los tratamientos disponibles.</p>
              </div>
              <Button
                type="button"
                onClick={openCreateServiceModal}
                className="bg-amber-400 hover:bg-amber-300 text-neutral-950 font-semibold text-xs px-4 py-2 rounded-lg cursor-pointer"
              >
                + Nuevo Servicio
              </Button>
            </div>

            {servicesList.length === 0 ? (
              <div className="text-center py-10 border border-dashed border-neutral-800 rounded-xl">
                <p className="text-xs text-neutral-500">No hay servicios configurados.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {servicesList.map((srv) => {
                  const active = srv.isActive !== false;
                  return (
                    <div
                      key={srv.id}
                      className="bg-neutral-950/60 border border-neutral-800 rounded-xl p-4 flex flex-col justify-between gap-4"
                    >
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="font-semibold text-sm text-neutral-100">{srv.name}</h3>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-mono uppercase border ${
                              active
                                ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
                                : "bg-neutral-800 text-neutral-400 border-neutral-700"
                            }`}
                          >
                            {active ? "Activo" : "Inactivo"}
                          </span>
                        </div>
                        <p className="text-xs text-neutral-400">{srv.description || "Sin descripción."}</p>
                        <div className="flex items-center gap-4 text-xs font-mono pt-1">
                          <span className="text-neutral-300">⏱ {srv.duration} min</span>
                          <span className="text-amber-400 font-semibold">${srv.price.toFixed(2)}</span>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-2 pt-3 border-t border-neutral-900">
                        <Button
                          size="xs"
                          type="button"
                          disabled={isSavingConfig}
                          onClick={() => openEditServiceModal(srv)}
                          className="bg-neutral-800 hover:bg-neutral-700 text-neutral-200 text-[11px] px-2.5 h-7 cursor-pointer"
                        >
                          Editar
                        </Button>
                        <Button
                          size="xs"
                          type="button"
                          disabled={isSavingConfig}
                          onClick={() => handleToggleServiceActive(srv)}
                          className="bg-neutral-900 border border-neutral-700 hover:bg-neutral-800 text-neutral-300 text-[11px] px-2.5 h-7 cursor-pointer"
                        >
                          {active ? "Desactivar" : "Activar"}
                        </Button>
                        <Button
                          size="xs"
                          type="button"
                          disabled={isSavingConfig}
                          onClick={() => handleDeleteService(srv)}
                          className="bg-red-950/50 border border-red-800/40 hover:bg-red-900/60 text-red-300 text-[11px] px-2.5 h-7 cursor-pointer ml-auto"
                        >
                          Eliminar
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        ) : activeTab === "staff" && isAdminUser ? (
          /* PESTAÑA PROFESIONALES */
          <section className="bg-neutral-900/30 border border-neutral-900 rounded-2xl p-6 space-y-6">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 pb-4 border-b border-neutral-900">
              <div>
                <h2 className="text-lg font-semibold text-neutral-200">Equipo de Profesionales</h2>
                <p className="text-xs text-neutral-400">Administra sucursales, estado y servicios asignados a cada especialista.</p>
              </div>
              <Button
                type="button"
                onClick={openCreateStaffModal}
                className="bg-amber-400 hover:bg-amber-300 text-neutral-950 font-semibold text-xs px-4 py-2 rounded-lg cursor-pointer"
              >
                + Nuevo Profesional
              </Button>
            </div>

            {staffList.length === 0 ? (
              <div className="text-center py-10 border border-dashed border-neutral-800 rounded-xl">
                <p className="text-xs text-neutral-500">No hay profesionales registrados.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {staffList.map((stf) => {
                  const active = stf.isActive !== false;
                  const branch = branchesList.find((br) => br.id === stf.branchId);
                  const assignedIds = staffServicesList
                    .filter((ss) => ss.staff_id === stf.id)
                    .map((ss) => ss.service_id);
                  const assignedNames = servicesList
                    .filter((srv) => assignedIds.includes(srv.id))
                    .map((srv) => srv.name);

                  return (
                    <div
                      key={stf.id}
                      className="bg-neutral-950/60 border border-neutral-800 rounded-xl p-4 flex flex-col justify-between gap-4"
                    >
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h3 className="font-semibold text-sm text-neutral-100">{stf.name}</h3>
                            <p className="text-xs text-amber-400">{branch?.name || "Sin sucursal"}</p>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-mono uppercase border ${
                              active
                                ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
                                : "bg-neutral-800 text-neutral-400 border-neutral-700"
                            }`}
                          >
                            {active ? "Activo" : "Inactivo"}
                          </span>
                        </div>
                        <p className="text-[11px] text-neutral-400 font-mono">
                          {stf.email || "Sin email"} {stf.phone ? `• ${stf.phone}` : ""}
                        </p>
                        <div className="pt-1 flex flex-wrap gap-1.5">
                          {assignedNames.length === 0 ? (
                            <span className="text-[11px] text-neutral-500 italic">Sin servicios asignados</span>
                          ) : (
                            assignedNames.map((name) => (
                              <span
                                key={name}
                                className="text-[10px] bg-neutral-900 border border-neutral-800 text-neutral-300 px-2 py-0.5 rounded"
                              >
                                {name}
                              </span>
                            ))
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-2 pt-3 border-t border-neutral-900">
                        <Button
                          size="xs"
                          type="button"
                          disabled={isSavingConfig}
                          onClick={() => openEditStaffModal(stf)}
                          className="bg-neutral-800 hover:bg-neutral-700 text-neutral-200 text-[11px] px-2.5 h-7 cursor-pointer"
                        >
                          Editar
                        </Button>
                        <Button
                          size="xs"
                          type="button"
                          disabled={isSavingConfig}
                          onClick={() => openAssignServicesModal(stf)}
                          className="bg-neutral-800 hover:bg-neutral-700 text-amber-300 border border-amber-400/30 text-[11px] px-2.5 h-7 cursor-pointer"
                        >
                          Servicios
                        </Button>
                        <Button
                          size="xs"
                          type="button"
                          disabled={isSavingConfig}
                          onClick={() => handleToggleStaffActive(stf)}
                          className="bg-neutral-900 border border-neutral-700 hover:bg-neutral-800 text-neutral-300 text-[11px] px-2.5 h-7 cursor-pointer ml-auto"
                        >
                          {active ? "Desactivar" : "Activar"}
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        ) : (
          /* PESTAÑA CONFIGURACIÓN DE AGENDA */
          <div className="space-y-8">
            
            {/* Control de Selección de Profesional para Administradores */}
            {user.role !== "staff" && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-neutral-900/30 border border-neutral-900 rounded-2xl p-5 relative overflow-hidden">
                <div className="absolute top-0 left-0 w-full h-[1px] bg-gradient-to-r from-amber-500/20 to-transparent" />
                <div>
                  <h3 className="text-sm font-semibold text-neutral-200">Panel de Configuración Multi-Profesional</h3>
                  <p className="text-xs text-neutral-400">Selecciona el profesional para configurar sus horarios de atención y bloqueos.</p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-xs text-neutral-400 font-mono uppercase">Profesional:</span>
                  <select
                    value={configStaffId}
                    onChange={(e) => setConfigStaffId(e.target.value)}
                    className="bg-neutral-950 border border-neutral-800 text-neutral-200 rounded-lg text-xs py-1.5 px-3 focus:outline-none focus:border-amber-400 cursor-pointer"
                  >
                    {staffList.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            {isLoadingConfig ? (
              <div className="text-center py-12">
                <p className="text-xs text-neutral-500 animate-pulse">Cargando configuración de agenda...</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                
                {/* PANEL DE HORARIOS LABORALES Y JORNADAS DIVIDIDAS */}
                <div className="lg:col-span-2 bg-neutral-900/30 border border-neutral-900 rounded-2xl p-6 relative overflow-hidden space-y-6">
                  <div className="absolute top-0 left-0 w-full h-[1px] bg-gradient-to-r from-amber-500/20 to-transparent" />
                  <div>
                    <h3 className="text-base font-semibold text-neutral-200">Horarios Laborales Semanales</h3>
                    <p className="text-xs text-neutral-400">
                      Configura bloques por día. Puedes agregar múltiples franjas en un mismo día para jornadas divididas y descansos.
                    </p>
                  </div>

                  {isAdminUser && (
                    <form
                      onSubmit={handleAddWorkHourBlock}
                      className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end bg-neutral-950/60 border border-neutral-800 rounded-xl p-4"
                    >
                      <div className="space-y-1">
                        <label className="text-[10px] text-neutral-500 font-mono uppercase">Día</label>
                        <select
                          value={newWhDay}
                          onChange={(e) => setNewWhDay(Number(e.target.value))}
                          className="w-full bg-neutral-950 border border-neutral-800 text-neutral-200 rounded-lg text-xs py-1.5 px-2"
                        >
                          {[1, 2, 3, 4, 5, 6, 0].map((d) => (
                            <option key={d} value={d}>
                              {getDayName(d)}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] text-neutral-500 font-mono uppercase">Desde</label>
                        <input
                          type="time"
                          value={newWhStart}
                          onChange={(e) => setNewWhStart(e.target.value)}
                          className="w-full bg-neutral-950 border border-neutral-800 text-neutral-200 rounded-lg text-xs py-1.5 px-2 font-mono"
                          required
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] text-neutral-500 font-mono uppercase">Hasta</label>
                        <input
                          type="time"
                          value={newWhEnd}
                          onChange={(e) => setNewWhEnd(e.target.value)}
                          className="w-full bg-neutral-950 border border-neutral-800 text-neutral-200 rounded-lg text-xs py-1.5 px-2 font-mono"
                          required
                        />
                      </div>
                      <Button
                        type="submit"
                        disabled={isSavingConfig}
                        className="bg-amber-400 hover:bg-amber-300 text-neutral-950 font-semibold text-xs py-1.5 rounded-lg cursor-pointer"
                      >
                        + Agregar Bloque
                      </Button>
                    </form>
                  )}

                  <div className="divide-y divide-neutral-900">
                    {workHoursList.map((wh) => (
                      <div key={wh.id} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div className="flex items-center gap-3 w-32">
                          <input
                            type="checkbox"
                            checked={wh.isActive}
                            disabled={!isAdminUser}
                            onChange={(e) => handleLocalHourChange(wh.id, "isActive", e.target.checked)}
                            className="w-4 h-4 accent-amber-400 bg-neutral-950 border-neutral-800 rounded focus:ring-amber-500 focus:ring-offset-neutral-950 cursor-pointer disabled:opacity-50"
                            id={`active-${wh.id}`}
                          />
                          <label
                            htmlFor={`active-${wh.id}`}
                            className={`text-xs font-semibold select-none cursor-pointer ${
                              wh.isActive ? "text-neutral-200" : "text-neutral-500 line-through"
                            }`}
                          >
                            {getDayName(wh.dayOfWeek)}
                          </label>
                        </div>

                        <div className="flex flex-1 flex-wrap items-center gap-3">
                          <div className="flex items-center gap-2">
                            <span className="text-[10px] text-neutral-500 font-mono">DESDE:</span>
                            <input
                              type="time"
                              value={wh.startTime}
                              disabled={!wh.isActive || !isAdminUser}
                              onChange={(e) => handleLocalHourChange(wh.id, "startTime", e.target.value)}
                              className="bg-neutral-950 border border-neutral-800 text-neutral-300 rounded text-xs py-1 px-2 focus:outline-none focus:border-amber-400 disabled:opacity-40 disabled:cursor-not-allowed font-mono"
                            />
                          </div>

                          <div className="flex items-center gap-2">
                            <span className="text-[10px] text-neutral-500 font-mono">HASTA:</span>
                            <input
                              type="time"
                              value={wh.endTime}
                              disabled={!wh.isActive || !isAdminUser}
                              onChange={(e) => handleLocalHourChange(wh.id, "endTime", e.target.value)}
                              className="bg-neutral-950 border border-neutral-800 text-neutral-300 rounded text-xs py-1 px-2 focus:outline-none focus:border-amber-400 disabled:opacity-40 disabled:cursor-not-allowed font-mono"
                            />
                          </div>
                        </div>

                        {isAdminUser && (
                          <div className="flex items-center gap-2">
                            <Button
                              size="sm"
                              type="button"
                              disabled={isSavingConfig}
                              onClick={() => handleSaveWorkHour(wh.id, wh.startTime, wh.endTime, wh.isActive)}
                              className="bg-neutral-900 border border-neutral-800 hover:bg-neutral-800 text-neutral-300 hover:text-white px-3 py-1 text-xs cursor-pointer font-medium"
                            >
                              Guardar
                            </Button>
                            <Button
                              size="sm"
                              type="button"
                              disabled={isSavingConfig}
                              onClick={() => handleDeleteWorkHourBlock(wh.id)}
                              className="bg-red-950/40 border border-red-900/40 hover:bg-red-900/60 text-red-300 px-2.5 py-1 text-xs cursor-pointer"
                            >
                              Quitar
                            </Button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* PANEL DE BLOQUEOS DE AGENDA */}
                <div className="space-y-8">
                  
                  {/* FORMULARIO DE NUEVO BLOQUEO */}
                  <div className="bg-neutral-900/30 border border-neutral-900 rounded-2xl p-6 relative overflow-hidden">
                    <div className="absolute top-0 left-0 w-full h-[1px] bg-gradient-to-r from-red-500/20 to-transparent" />
                    <h3 className="text-base font-semibold text-neutral-200 mb-2">Bloquear Franja Horaria</h3>
                    <p className="text-xs text-neutral-400 mb-4">Evita que se agenden turnos en un rango de fecha/hora puntual.</p>

                    <form onSubmit={handleAddBlock} className="space-y-4">
                      <div className="space-y-1">
                        <label className="text-[10px] text-neutral-500 font-mono uppercase">Fecha del Bloqueo</label>
                        <input
                          type="date"
                          value={blockDate}
                          onChange={(e) => setBlockDate(e.target.value)}
                          className="w-full bg-neutral-950 border border-neutral-800 text-neutral-300 rounded-lg text-xs py-2 px-3 focus:outline-none focus:border-amber-400 font-mono"
                          required
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <label className="text-[10px] text-neutral-500 font-mono uppercase">Hora Inicio</label>
                          <input
                            type="time"
                            value={blockStart}
                            onChange={(e) => setBlockStart(e.target.value)}
                            className="w-full bg-neutral-950 border border-neutral-800 text-neutral-300 rounded-lg text-xs py-2 px-3 focus:outline-none focus:border-amber-400 font-mono"
                            required
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[10px] text-neutral-500 font-mono uppercase">Hora Fin</label>
                          <input
                            type="time"
                            value={blockEnd}
                            onChange={(e) => setBlockEnd(e.target.value)}
                            className="w-full bg-neutral-950 border border-neutral-800 text-neutral-300 rounded-lg text-xs py-2 px-3 focus:outline-none focus:border-amber-400 font-mono"
                            required
                          />
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label className="text-[10px] text-neutral-500 font-mono uppercase">Motivo (Opcional)</label>
                        <input
                          type="text"
                          value={blockReason}
                          onChange={(e) => setBlockReason(e.target.value)}
                          placeholder="Ej: Almuerzo, Trámite personal"
                          className="w-full bg-neutral-950 border border-neutral-800 text-neutral-300 rounded-lg text-xs py-2 px-3 focus:outline-none focus:border-amber-400"
                        />
                      </div>

                      <Button
                        type="submit"
                        className="w-full bg-red-600/90 hover:bg-red-500 text-white font-semibold text-xs py-2 rounded-lg cursor-pointer"
                      >
                        Bloquear Horario
                      </Button>
                    </form>
                  </div>

                  {/* LISTA DE BLOQUEOS EXISTENTES */}
                  <div className="bg-neutral-900/30 border border-neutral-900 rounded-2xl p-6 relative overflow-hidden">
                    <div className="absolute top-0 left-0 w-full h-[1px] bg-gradient-to-r from-amber-500/20 to-transparent" />
                    <h3 className="text-sm font-semibold text-neutral-200 mb-1">Bloqueos Activos</h3>
                    <p className="text-[11px] text-neutral-400 mb-4">Listado de horas bloqueadas en la agenda.</p>

                    {timeBlocksList.length === 0 ? (
                      <div className="text-center py-6 border border-dashed border-neutral-800 rounded-xl bg-neutral-950/20">
                        <p className="text-[11px] text-neutral-500">No hay bloqueos activos registrados.</p>
                      </div>
                    ) : (
                      <div className="space-y-3 max-h-64 overflow-y-auto pr-1">
                        {timeBlocksList.map((tb) => {
                          const start = new Date(tb.startTime);
                          const end = new Date(tb.endTime);
                          return (
                            <div
                              key={tb.id}
                              className="bg-neutral-950 border border-neutral-900 rounded-xl p-3 flex items-center justify-between gap-3 text-xs"
                            >
                              <div className="space-y-1">
                                <p className="font-semibold text-neutral-200">
                                  {start.toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" })}
                                </p>
                                <p className="text-[10px] text-amber-400 font-mono">
                                  {start.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false })} hs - {end.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false })} hs
                                </p>
                                {tb.reason && (
                                  <p className="text-[10px] text-neutral-400 italic">Motivo: {tb.reason}</p>
                                )}
                              </div>
                              <Button
                                size="xs"
                                onClick={() => handleDeleteBlock(tb.id)}
                                className="bg-neutral-900 border border-neutral-800 hover:bg-red-950 hover:border-red-900 text-neutral-400 hover:text-red-300 px-2 py-1 text-[10px] cursor-pointer"
                              >
                                Eliminar
                              </Button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                </div>

              </div>
            )}

          </div>
        )}

      </main>

      {/* Modal: Vista de Detalle de Reserva */}
      <Dialog open={!!detailBooking} onOpenChange={(open) => !open && setDetailBooking(null)}>
        <DialogContent className="bg-neutral-900 border-neutral-800 text-neutral-100 max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-neutral-100">Detalle del Turno</DialogTitle>
            <DialogDescription className="text-xs text-neutral-400">
              Información completa y trazabilidad de la reserva.
            </DialogDescription>
          </DialogHeader>

          {detailBooking && (() => {
            const srv = servicesList.find((s) => s.id === detailBooking.serviceId);
            const staff = staffList.find((st) => st.id === detailBooking.staffId);
            const branch = branchesList.find((br) => br.id === detailBooking.branchId);
            return (
              <div className="p-4 bg-neutral-950 rounded-xl border border-neutral-800 space-y-2.5 text-xs">
                <div className="flex justify-between gap-3 items-center">
                  <span className="text-neutral-500">Estado:</span>
                  {getStatusBadge(detailBooking.status)}
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-neutral-500 shrink-0">Código:</span>
                  <span className="font-mono text-neutral-300 text-right break-all">{detailBooking.id}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-neutral-500 shrink-0">Local:</span>
                  <span className="text-neutral-200 text-right">{branch?.name || "Desconocido"}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-neutral-500 shrink-0">Cliente:</span>
                  <span className="text-neutral-200 text-right font-medium">{detailBooking.customerName}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-neutral-500 shrink-0">Teléfono:</span>
                  <span className="text-neutral-300 font-mono text-right">{detailBooking.phone}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-neutral-500 shrink-0">Servicio:</span>
                  <span className="text-neutral-200 text-right">
                    {srv ? `${srv.name} (${srv.duration} min)` : "Desconocido"}
                  </span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-neutral-500 shrink-0">Profesional:</span>
                  <span className="text-neutral-200 text-right">{staff?.name || "Desconocido"}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-neutral-500 shrink-0">Fecha:</span>
                  <span className="text-neutral-200 text-right">
                    {formatBookingDate(detailBooking.startTime, detailBooking.branchId)}
                  </span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-neutral-500 shrink-0">Horario:</span>
                  <span className="text-amber-400 font-mono text-right">
                    {formatBookingTime(detailBooking.startTime, detailBooking.branchId)} -{" "}
                    {formatBookingTime(detailBooking.endTime, detailBooking.branchId)} hs
                  </span>
                </div>
                <div className="flex justify-between gap-3 pt-2 border-t border-neutral-800">
                  <span className="text-neutral-400 font-medium">Importe:</span>
                  <span className="text-amber-400 font-mono font-bold">
                    ${getBookingPrice(detailBooking).toFixed(2)}
                  </span>
                </div>
                {detailBooking.notes && (
                  <div className="pt-2 border-t border-neutral-800 space-y-1">
                    <span className="text-neutral-500 block">Notas:</span>
                    <p className="text-neutral-300">{detailBooking.notes}</p>
                  </div>
                )}
              </div>
            );
          })()}

          <DialogFooter>
            <Button
              type="button"
              onClick={() => setDetailBooking(null)}
              className="w-full bg-neutral-800 hover:bg-neutral-700 text-neutral-200 text-xs"
            >
              Cerrar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal: Confirmación de Cancelación */}
      <Dialog open={!!cancelTarget} onOpenChange={(open) => !open && setCancelTarget(null)}>
        <DialogContent className="bg-neutral-900 border-neutral-800 text-neutral-100 max-w-sm rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-red-400">Confirmar Cancelación</DialogTitle>
            <DialogDescription className="text-xs text-neutral-400">
              Esta acción marcará el turno como cancelado y liberará el horario. El registro histórico se conservará.
            </DialogDescription>
          </DialogHeader>

          {cancelTarget && (
            <div className="p-3 bg-neutral-950 rounded-xl border border-neutral-800 text-xs space-y-1">
              <p className="font-medium text-neutral-200">{cancelTarget.customerName}</p>
              <p className="text-amber-400 font-mono">
                {formatBookingDate(cancelTarget.startTime, cancelTarget.branchId)} -{" "}
                {formatBookingTime(cancelTarget.startTime, cancelTarget.branchId)} hs
              </p>
            </div>
          )}

          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={updatingId !== null}
              onClick={() => setCancelTarget(null)}
              className="border-neutral-700 text-neutral-300 hover:bg-neutral-800 text-xs"
            >
              Volver
            </Button>
            <Button
              type="button"
              disabled={updatingId !== null || !cancelTarget}
              onClick={() => cancelTarget && handleUpdateStatus(cancelTarget.id, "cancelled")}
              className="bg-red-600 hover:bg-red-500 text-white text-xs font-semibold"
            >
              {updatingId === cancelTarget?.id ? "Cancelando..." : "Sí, cancelar turno"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal: Reprogramar Turno */}
      <Dialog
        open={!!rescheduleTarget}
        onOpenChange={(open) => {
          if (!open && updatingId === null) {
            setRescheduleTarget(null);
          }
        }}
      >
        <DialogContent className="bg-neutral-900 border-neutral-800 text-neutral-100 max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-neutral-100">Reprogramar Turno</DialogTitle>
            <DialogDescription className="text-xs text-neutral-400">
              Elige una nueva fecha y un horario disponible según la duración del servicio.
            </DialogDescription>
          </DialogHeader>

          {rescheduleTarget && (
            <form onSubmit={handleConfirmReschedule} className="space-y-4">
              <div className="p-3 bg-neutral-950 rounded-xl border border-neutral-800 text-xs space-y-1">
                <p className="font-medium text-neutral-200">{rescheduleTarget.customerName}</p>
                <p className="text-neutral-400">
                  {servicesList.find((s) => s.id === rescheduleTarget.serviceId)?.name} —{" "}
                  {staffList.find((st) => st.id === rescheduleTarget.staffId)?.name}
                </p>
              </div>

              <div className="space-y-1.5">
                <label className="block text-[10px] text-neutral-400 font-mono uppercase">Nueva Fecha</label>
                <input
                  type="date"
                  value={rescheduleDate}
                  min={new Date().toISOString().split("T")[0]}
                  onChange={(e) => {
                    const nextDate = e.target.value;
                    setRescheduleDate(nextDate);
                    void fetchRescheduleSlots(rescheduleTarget, nextDate);
                  }}
                  className="w-full bg-neutral-950 border border-neutral-800 text-neutral-200 rounded-lg text-xs py-2 px-3 focus:outline-none focus:border-amber-400 font-mono"
                  required
                />
              </div>

              <div className="space-y-2">
                <label className="block text-[10px] text-neutral-400 font-mono uppercase">
                  Horarios Disponibles
                </label>

                {isLoadingRescheduleSlots ? (
                  <p className="text-xs text-neutral-500 font-mono py-4 text-center">Buscando horarios...</p>
                ) : rescheduleSlots.length === 0 ? (
                  <p className="text-xs text-amber-400/80 border border-dashed border-amber-500/20 rounded-xl py-4 px-3 text-center">
                    No hay horarios disponibles para esta fecha.
                  </p>
                ) : (
                  <div className="grid grid-cols-3 gap-2 max-h-48 overflow-y-auto pr-1">
                    {rescheduleSlots.map((slot) => {
                      const isPicked = selectedRescheduleSlot === slot;
                      return (
                        <button
                          key={slot}
                          type="button"
                          onClick={() => {
                            setSelectedRescheduleSlot(slot);
                            setRescheduleError(null);
                          }}
                          className={`py-2 rounded-lg text-xs font-mono border transition-all ${
                            isPicked
                              ? "bg-amber-400 text-neutral-950 border-amber-400 font-semibold"
                              : "bg-neutral-950 text-neutral-300 border-neutral-800 hover:border-neutral-700"
                          }`}
                        >
                          {formatBookingTime(slot, rescheduleTarget.branchId)}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {rescheduleError && (
                <div className="p-2.5 bg-red-950/30 border border-red-500/30 text-red-400 rounded-lg text-xs">
                  {rescheduleError}
                </div>
              )}

              <DialogFooter className="gap-2 sm:gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={updatingId !== null}
                  onClick={() => setRescheduleTarget(null)}
                  className="border-neutral-700 text-neutral-300 hover:bg-neutral-800 text-xs"
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  disabled={updatingId !== null || !selectedRescheduleSlot}
                  className="bg-amber-400 hover:bg-amber-300 text-neutral-950 font-semibold text-xs"
                >
                  {updatingId === rescheduleTarget.id ? "Guardando..." : "Guardar Reprogramación"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* Modal: Crear / Editar Servicio */}
      <Dialog open={serviceModalOpen} onOpenChange={(open) => !isSavingConfig && setServiceModalOpen(open)}>
        <DialogContent className="bg-neutral-900 border-neutral-800 text-neutral-100 max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-neutral-100">
              {editingService ? "Editar Servicio" : "Nuevo Servicio"}
            </DialogTitle>
            <DialogDescription className="text-xs text-neutral-400">
              Configura duración, precio y visibilidad del servicio en la turnera.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmitService} className="space-y-4 text-xs">
            <div className="space-y-1">
              <label className="text-neutral-400">Nombre *</label>
              <input
                type="text"
                required
                value={srvName}
                onChange={(e) => setSrvName(e.target.value)}
                className="w-full bg-neutral-950 border border-neutral-800 rounded-lg py-2 px-3 text-neutral-100"
              />
            </div>
            <div className="space-y-1">
              <label className="text-neutral-400">Descripción</label>
              <textarea
                rows={2}
                value={srvDescription}
                onChange={(e) => setSrvDescription(e.target.value)}
                className="w-full bg-neutral-950 border border-neutral-800 rounded-lg py-2 px-3 text-neutral-100"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-neutral-400">Duración (min) *</label>
                <input
                  type="number"
                  min={5}
                  max={480}
                  step={5}
                  required
                  value={srvDuration}
                  onChange={(e) => setSrvDuration(e.target.value)}
                  className="w-full bg-neutral-950 border border-neutral-800 rounded-lg py-2 px-3 text-neutral-100 font-mono"
                />
              </div>
              <div className="space-y-1">
                <label className="text-neutral-400">Precio ($) *</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  required
                  value={srvPrice}
                  onChange={(e) => setSrvPrice(e.target.value)}
                  className="w-full bg-neutral-950 border border-neutral-800 rounded-lg py-2 px-3 text-neutral-100 font-mono"
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-neutral-300 cursor-pointer">
              <input
                type="checkbox"
                checked={srvIsActive}
                onChange={(e) => setSrvIsActive(e.target.checked)}
                className="accent-amber-400"
              />
              Servicio activo para reservas públicas
            </label>
            <DialogFooter className="gap-2 sm:gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={isSavingConfig}
                onClick={() => setServiceModalOpen(false)}
                className="border-neutral-700 text-neutral-300 text-xs"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={isSavingConfig}
                className="bg-amber-400 hover:bg-amber-300 text-neutral-950 font-semibold text-xs"
              >
                {isSavingConfig ? "Guardando..." : "Guardar Servicio"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal: Crear / Editar Profesional */}
      <Dialog open={staffModalOpen} onOpenChange={(open) => !isSavingConfig && setStaffModalOpen(open)}>
        <DialogContent className="bg-neutral-900 border-neutral-800 text-neutral-100 max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-neutral-100">
              {editingStaff ? "Editar Profesional" : "Nuevo Profesional"}
            </DialogTitle>
            <DialogDescription className="text-xs text-neutral-400">
              Asocia el profesional a una sucursal de tu negocio.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmitStaff} className="space-y-4 text-xs">
            <div className="space-y-1">
              <label className="text-neutral-400">Nombre *</label>
              <input
                type="text"
                required
                value={stfName}
                onChange={(e) => setStfName(e.target.value)}
                className="w-full bg-neutral-950 border border-neutral-800 rounded-lg py-2 px-3 text-neutral-100"
              />
            </div>
            <div className="space-y-1">
              <label className="text-neutral-400">Sucursal *</label>
              <select
                value={stfBranchId}
                onChange={(e) => setStfBranchId(e.target.value)}
                className="w-full bg-neutral-950 border border-neutral-800 rounded-lg py-2 px-3 text-neutral-100"
              >
                {branchesList.map((br) => (
                  <option key={br.id} value={br.id}>
                    {br.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-neutral-400">Email</label>
                <input
                  type="email"
                  value={stfEmail}
                  onChange={(e) => setStfEmail(e.target.value)}
                  className="w-full bg-neutral-950 border border-neutral-800 rounded-lg py-2 px-3 text-neutral-100"
                />
              </div>
              <div className="space-y-1">
                <label className="text-neutral-400">Teléfono</label>
                <input
                  type="tel"
                  value={stfPhone}
                  onChange={(e) => setStfPhone(e.target.value)}
                  className="w-full bg-neutral-950 border border-neutral-800 rounded-lg py-2 px-3 text-neutral-100 font-mono"
                />
              </div>
            </div>
            {!editingStaff && servicesList.length > 0 && (
              <div className="space-y-1.5">
                <label className="text-neutral-400 block">Servicios iniciales</label>
                <div className="max-h-32 overflow-y-auto space-y-1.5 border border-neutral-800 rounded-lg p-2 bg-neutral-950">
                  {servicesList.map((srv) => (
                    <label key={srv.id} className="flex items-center gap-2 text-neutral-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={stfServiceIds.includes(srv.id)}
                        onChange={(e) =>
                          setStfServiceIds((prev) =>
                            e.target.checked ? [...prev, srv.id] : prev.filter((id) => id !== srv.id)
                          )
                        }
                        className="accent-amber-400"
                      />
                      {srv.name}
                    </label>
                  ))}
                </div>
              </div>
            )}
            <label className="flex items-center gap-2 text-neutral-300 cursor-pointer">
              <input
                type="checkbox"
                checked={stfIsActive}
                onChange={(e) => setStfIsActive(e.target.checked)}
                className="accent-amber-400"
              />
              Profesional activo
            </label>
            <DialogFooter className="gap-2 sm:gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={isSavingConfig}
                onClick={() => setStaffModalOpen(false)}
                className="border-neutral-700 text-neutral-300 text-xs"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={isSavingConfig}
                className="bg-amber-400 hover:bg-amber-300 text-neutral-950 font-semibold text-xs"
              >
                {isSavingConfig ? "Guardando..." : "Guardar Profesional"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal: Asignar Servicios al Profesional */}
      <Dialog open={!!assignModalStaff} onOpenChange={(open) => !open && !isSavingConfig && setAssignModalStaff(null)}>
        <DialogContent className="bg-neutral-900 border-neutral-800 text-neutral-100 max-w-sm rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-neutral-100">Servicios Asignados</DialogTitle>
            <DialogDescription className="text-xs text-neutral-400">
              Selecciona qué servicios presta {assignModalStaff?.name}.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveStaffServices} className="space-y-4 text-xs">
            <div className="max-h-56 overflow-y-auto space-y-2 border border-neutral-800 rounded-xl p-3 bg-neutral-950">
              {servicesList.map((srv) => (
                <label key={srv.id} className="flex items-center justify-between gap-2 text-neutral-200 cursor-pointer">
                  <span className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={assignServiceIds.includes(srv.id)}
                      onChange={(e) =>
                        setAssignServiceIds((prev) =>
                          e.target.checked ? [...prev, srv.id] : prev.filter((id) => id !== srv.id)
                        )
                      }
                      className="accent-amber-400"
                    />
                    {srv.name}
                  </span>
                  <span className="text-[10px] text-neutral-500 font-mono">{srv.duration}m</span>
                </label>
              ))}
            </div>
            <DialogFooter className="gap-2 sm:gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={isSavingConfig}
                onClick={() => setAssignModalStaff(null)}
                className="border-neutral-700 text-neutral-300 text-xs"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={isSavingConfig}
                className="bg-amber-400 hover:bg-amber-300 text-neutral-950 font-semibold text-xs"
              >
                {isSavingConfig ? "Guardando..." : "Guardar Asignación"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal: Crear / Editar Sucursal */}
      <Dialog open={branchModalOpen} onOpenChange={(open) => !isSavingConfig && setBranchModalOpen(open)}>
        <DialogContent className="bg-neutral-900 border-neutral-800 text-neutral-100 max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-neutral-100">
              {editingBranch ? "Editar Sucursal" : "Nueva Sucursal"}
            </DialogTitle>
            <DialogDescription className="text-xs text-neutral-400">
              Configura los datos operativos y la zona horaria del local.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmitBranch} className="space-y-4 text-xs">
            <div className="space-y-1">
              <label className="text-neutral-400">Nombre de la Sucursal *</label>
              <input
                type="text"
                required
                value={brName}
                onChange={(e) => setBrName(e.target.value)}
                className="w-full bg-neutral-950 border border-neutral-800 rounded-lg py-2 px-3 text-neutral-100"
              />
            </div>
            <div className="space-y-1">
              <label className="text-neutral-400">Dirección</label>
              <input
                type="text"
                value={brAddress}
                onChange={(e) => setBrAddress(e.target.value)}
                className="w-full bg-neutral-950 border border-neutral-800 rounded-lg py-2 px-3 text-neutral-100"
              />
            </div>
            <div className="space-y-1">
              <label className="text-neutral-400">Zona Horaria (IANA) *</label>
              <input
                type="text"
                required
                value={brTimezone}
                onChange={(e) => setBrTimezone(e.target.value)}
                placeholder="America/Argentina/Buenos_Aires"
                className="w-full bg-neutral-950 border border-neutral-800 rounded-lg py-2 px-3 text-neutral-100 font-mono"
              />
            </div>
            <label className="flex items-center gap-2 text-neutral-300 cursor-pointer">
              <input
                type="checkbox"
                checked={brIsActive}
                onChange={(e) => setBrIsActive(e.target.checked)}
                className="accent-amber-400"
              />
              Sucursal activa para reservas públicas
            </label>
            <DialogFooter className="gap-2 sm:gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={isSavingConfig}
                onClick={() => setBranchModalOpen(false)}
                className="border-neutral-700 text-neutral-300 text-xs"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={isSavingConfig}
                className="bg-amber-400 hover:bg-amber-300 text-neutral-950 font-semibold text-xs"
              >
                {isSavingConfig ? "Guardando..." : "Guardar Sucursal"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal: Crear / Editar Usuario del Negocio */}
      <Dialog open={userModalOpen} onOpenChange={(open) => !isSavingConfig && setUserModalOpen(open)}>
        <DialogContent className="bg-neutral-900 border-neutral-800 text-neutral-100 max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-neutral-100">
              {userModalMode === "invite"
                ? editingUser
                  ? "Invitar / Vincular Usuario"
                  : "Invitar Usuario"
                : editingUser
                  ? "Editar Usuario"
                  : "Nuevo Usuario"}
            </DialogTitle>
            <DialogDescription className="text-xs text-neutral-400">
              {userModalMode === "invite"
                ? `Enviá un enlace oficial de Supabase Auth para que el empleado active su cuenta en ${tenantName} y defina su contraseña.`
                : `Asigna rol y alcance dentro de ${tenantName}. Las credenciales se gestionan mediante Supabase Auth sin almacenar contraseñas en texto plano.`}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmitUser} className="space-y-4 text-xs">
            <div className="space-y-1">
              <label className="text-neutral-400">Nombre Completo *</label>
              <input
                type="text"
                required
                value={usrName}
                onChange={(e) => setUsrName(e.target.value)}
                className="w-full bg-neutral-950 border border-neutral-800 rounded-lg py-2 px-3 text-neutral-100"
              />
            </div>
            <div className="space-y-1">
              <label className="text-neutral-400">Correo Electrónico *</label>
              <input
                type="email"
                required
                value={usrEmail}
                onChange={(e) => setUsrEmail(e.target.value)}
                className="w-full bg-neutral-950 border border-neutral-800 rounded-lg py-2 px-3 text-neutral-100 font-mono"
              />
            </div>
            <div className="space-y-1">
              <label className="text-neutral-400">Rol *</label>
              <select
                value={usrRole}
                disabled={editingUser?.id === user.id}
                onChange={(e) => setUsrRole(e.target.value as "admin" | "receptionist" | "staff")}
                className="w-full bg-neutral-950 border border-neutral-800 rounded-lg py-2 px-3 text-neutral-100 disabled:opacity-50"
              >
                <option value="admin">Administrador (admin)</option>
                <option value="receptionist">Recepcionista (receptionist)</option>
                <option value="staff">Profesional (staff)</option>
              </select>
            </div>

            {usrRole !== "admin" && (
              <div className="space-y-1">
                <label className="text-neutral-400">Alcance de Sucursal</label>
                <select
                  value={usrBranchId}
                  onChange={(e) => setUsrBranchId(e.target.value)}
                  className="w-full bg-neutral-950 border border-neutral-800 rounded-lg py-2 px-3 text-neutral-100"
                >
                  <option value="">Todas las sucursales del negocio</option>
                  {branchesList.map((br) => (
                    <option key={br.id} value={br.id}>
                      {br.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {usrRole === "staff" && (
              <div className="space-y-1">
                <label className="text-neutral-400">Vincular Perfil de Profesional (Agenda)</label>
                <select
                  value={usrStaffId}
                  onChange={(e) => setUsrStaffId(e.target.value)}
                  className="w-full bg-neutral-950 border border-neutral-800 rounded-lg py-2 px-3 text-neutral-100"
                >
                  <option value="">Sin vincular</option>
                  {staffList.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {userModalMode !== "invite" && (
              <label className="flex items-center gap-2 text-neutral-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={usrIsActive}
                  disabled={editingUser?.id === user.id || (editingUser?.invitationStatus !== undefined && editingUser.invitationStatus !== "active")}
                  onChange={(e) => setUsrIsActive(e.target.checked)}
                  className="accent-amber-400 disabled:opacity-50"
                />
                Usuario activo
              </label>
            )}

            <DialogFooter className="gap-2 sm:gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={isSavingConfig}
                onClick={() => setUserModalOpen(false)}
                className="border-neutral-700 text-neutral-300 text-xs"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={isSavingConfig}
                className="bg-amber-400 hover:bg-amber-300 text-neutral-950 font-semibold text-xs"
              >
                {isSavingConfig
                  ? userModalMode === "invite"
                    ? "Enviando invitación..."
                    : "Guardando..."
                  : userModalMode === "invite"
                    ? "Enviar Invitación"
                    : "Guardar Usuario"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

