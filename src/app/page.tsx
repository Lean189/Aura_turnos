"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import { es } from "react-day-picker/locale";
import { Calendar } from "@/components/ui/calendar";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { getAnonSupabaseClient } from "@/lib/supabase";
import {
  Branch,
  Service,
  Staff,
  Booking,
  SupabaseBranchRow,
  SupabaseServiceRow,
  SupabaseStaffRow,
} from "@/types";

interface StaffServiceRelation {
  staff_id: string;
  service_id: string;
}

interface ConfirmedBooking extends Booking {
  priceCharged?: number;
}

export default function BookingPortal() {
  // Estado para datos remotos de Supabase
  const [branchesList, setBranchesList] = useState<Branch[]>([]);
  const [servicesList, setServicesList] = useState<Service[]>([]);
  const [staffList, setStaffList] = useState<Staff[]>([]);
  const [staffServices, setStaffServices] = useState<StaffServiceRelation[]>([]);
  const [isLoadingData, setIsLoadingData] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Estado para la sucursal seleccionada (Paso 0)
  const [selectedBranch, setSelectedBranch] = useState<Branch | null>(null);

  // Estados de selección del turno
  const [selectedService, setSelectedService] = useState<Service | null>(null);
  const [selectedStaff, setSelectedStaff] = useState<Staff | null>(null);
  const [selectedDate, setSelectedDate] = useState<Date | undefined>(new Date());
  const [selectedTimeSlot, setSelectedTimeSlot] = useState<string | null>(null);

  // Estados de carga e interfaz
  const [availableSlots, setAvailableSlots] = useState<string[]>([]);
  const [isLoadingSlots, setIsLoadingSlots] = useState<boolean>(false);
  const [slotsError, setSlotsError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const submitLockRef = useRef<boolean>(false);

  // Datos del formulario de contacto
  const [customerName, setCustomerName] = useState<string>("");
  const [phone, setPhone] = useState<string>("");
  const [email, setEmail] = useState<string>("");

  // Mensajes de error y modales
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successBooking, setSuccessBooking] = useState<ConfirmedBooking | null>(null);
  const [isSuccessOpen, setIsSuccessOpen] = useState<boolean>(false);

  // Cargar información inicial desde Supabase
  useEffect(() => {
    async function loadData() {
      setIsLoadingData(true);
      setLoadError(null);
      try {
        const supabase = getAnonSupabaseClient();

        const [
          { data: branches, error: branchesErr },
          { data: srvs, error: srvsErr },
          { data: staff, error: staffErr },
          { data: staffSrvRows, error: staffSrvErr },
        ] = await Promise.all([
          supabase.from("branches").select("*").order("name", { ascending: true }),
          supabase.from("services").select("*").eq("is_active", true).order("name", { ascending: true }),
          supabase.from("staff").select("*").eq("is_active", true).order("name", { ascending: true }),
          supabase.from("staff_services").select("staff_id, service_id"),
        ]);

        if (branchesErr || srvsErr || staffErr || staffSrvErr) {
          throw new Error("No pudimos cargar la información de la turnera.");
        }

        const rawBranches = (branches || []) as SupabaseBranchRow[];
        setBranchesList(rawBranches);

        const rawServices = (srvs || []) as SupabaseServiceRow[];
        const formattedServices: Service[] = rawServices.map((s) => ({
          id: s.id,
          tenantId: s.tenant_id,
          name: s.name,
          description: s.description,
          duration: s.duration_minutes,
          price: Number(s.price),
        }));
        setServicesList(formattedServices);

        const rawStaff = (staff || []) as SupabaseStaffRow[];
        const formattedStaff: Staff[] = rawStaff.map((st) => ({
          id: st.id,
          branchId: st.branch_id,
          name: st.name,
        }));
        setStaffList(formattedStaff);

        setStaffServices((staffSrvRows || []) as StaffServiceRelation[]);
      } catch (err) {
        console.error("Error al inicializar datos:", err);
        setLoadError("No se pudieron cargar las sucursales y servicios. Intenta recargar la página.");
      } finally {
        setIsLoadingData(false);
      }
    }
    loadData();
  }, []);

  // Limpiar selecciones dependientes al cambiar de sucursal
  const handleSelectBranch = (branch: Branch | null) => {
    setSelectedBranch(branch);
    setSelectedService(null);
    setSelectedStaff(null);
    setSelectedTimeSlot(null);
    setAvailableSlots([]);
    setSlotsError(null);
    setErrorMessage(null);
  };

  // Limpiar selecciones dependientes al cambiar de servicio
  const handleSelectService = (service: Service) => {
    setSelectedService(service);
    setSelectedTimeSlot(null);
    setAvailableSlots([]);
    setSlotsError(null);
    setErrorMessage(null);

    if (
      selectedStaff &&
      !staffServices.some((ss) => ss.staff_id === selectedStaff.id && ss.service_id === service.id)
    ) {
      setSelectedStaff(null);
    }
  };

  // Limpiar horario seleccionado al cambiar de profesional
  const handleSelectStaff = (staff: Staff) => {
    setSelectedStaff(staff);
    setSelectedTimeSlot(null);
    setAvailableSlots([]);
    setSlotsError(null);
    setErrorMessage(null);
  };

  // Limpiar horario seleccionado al cambiar de fecha
  const handleSelectDate = (date: Date | undefined) => {
    setSelectedDate(date);
    setSelectedTimeSlot(null);
    setAvailableSlots([]);
    setSlotsError(null);
    setErrorMessage(null);
  };

  const formatDateParam = (date: Date): string => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  };

  // Consultar disponibilidad cuando cambie sucursal, servicio, profesional o fecha
  const fetchAvailability = useCallback(
    async (signal?: AbortSignal) => {
      if (!selectedBranch || !selectedService || !selectedStaff || !selectedDate) {
        setAvailableSlots([]);
        setSelectedTimeSlot(null);
        setSlotsError(null);
        return;
      }

      setIsLoadingSlots(true);
      setSlotsError(null);
      setSelectedTimeSlot(null);

      const dateStr = formatDateParam(selectedDate);

      try {
        const response = await fetch(
          `/api/availability?staffId=${encodeURIComponent(selectedStaff.id)}&serviceId=${encodeURIComponent(selectedService.id)}&date=${encodeURIComponent(dateStr)}`,
          { signal }
        );
        const data = await response.json();

        if (signal?.aborted) return;

        if (response.ok) {
          const currentMs = Date.now();
          setNowMs(currentMs);
          const validSlots = ((data.slots || []) as string[]).filter(
            (slot) => new Date(slot).getTime() > currentMs
          );
          setAvailableSlots(validSlots);
        } else {
          setAvailableSlots([]);
          setSlotsError(data.error || "No pudimos consultar los horarios disponibles.");
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        console.error(err);
        setAvailableSlots([]);
        setSlotsError("Error de conexión al consultar disponibilidad.");
      } finally {
        if (!signal?.aborted) {
          setIsLoadingSlots(false);
        }
      }
    },
    [selectedBranch, selectedService, selectedStaff, selectedDate]
  );

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void fetchAvailability(controller.signal);
    }, 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [fetchAvailability]);

  useEffect(() => {
    const interval = window.setInterval(() => {
      setNowMs(Date.now());
    }, 30_000);
    return () => window.clearInterval(interval);
  }, []);

  // Manejar el envío de la reserva evitando envíos duplicados
  const handleSubmitBooking = async (e: React.FormEvent) => {
    e.preventDefault();

    if (submitLockRef.current || isSubmitting) {
      return;
    }

    if (!selectedBranch || !selectedService || !selectedStaff || !selectedDate || !selectedTimeSlot) {
      setErrorMessage("Por favor, selecciona sucursal, servicio, profesional, fecha y horario.");
      return;
    }

    if (new Date(selectedTimeSlot).getTime() <= Date.now()) {
      setErrorMessage("El horario seleccionado ya venció. Por favor, elige otro turno disponible.");
      setSelectedTimeSlot(null);
      fetchAvailability();
      return;
    }

    const cleanName = customerName.trim();
    const cleanPhone = phone.trim();
    const cleanEmail = email.trim();

    if (cleanName.length < 2) {
      setErrorMessage("Por favor, ingresa tu nombre completo (mínimo 2 caracteres).");
      return;
    }

    if (cleanPhone.length < 6) {
      setErrorMessage("Por favor, ingresa un número de teléfono válido (mínimo 6 dígitos).");
      return;
    }

    submitLockRef.current = true;
    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      const response = await fetch("/api/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          branchId: selectedBranch.id,
          staffId: selectedStaff.id,
          serviceId: selectedService.id,
          customerName: cleanName,
          phone: cleanPhone,
          email: cleanEmail || undefined,
          startTime: selectedTimeSlot,
        }),
      });

      const data = await response.json();

      if (response.ok) {
        setSuccessBooking(data.booking as ConfirmedBooking);
        setIsSuccessOpen(true);
        setSelectedTimeSlot(null);
        setAvailableSlots((prev) => prev.filter((slot) => slot !== selectedTimeSlot));
      } else if (response.status === 409) {
        setErrorMessage(
          data.error || "El horario seleccionado ya no está disponible. Por favor, elige otro horario."
        );
        setSelectedTimeSlot(null);
        await fetchAvailability();
      } else if (response.status === 400) {
        setErrorMessage(data.error || "Verifica los datos ingresados e intenta nuevamente.");
      } else {
        setErrorMessage(data.error || "Ocurrió un error al agendar tu cita.");
      }
    } catch (err) {
      console.error(err);
      setErrorMessage("Error de conexión al procesar la reserva.");
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  };

  const activeTimezone = selectedBranch?.timezone || "America/Argentina/Buenos_Aires";

  const formatTime = (isoString: string) => {
    const d = new Date(isoString);
    return d.toLocaleTimeString("es-AR", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: activeTimezone,
    });
  };

  const formatDateInBranchTz = (isoString: string) => {
    const d = new Date(isoString);
    return d.toLocaleDateString("es-AR", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: activeTimezone,
    });
  };

  // Filtrar servicios y profesionales reales por la sucursal y relación staff_services
  const branchStaff = staffList.filter((stf) => stf.branchId === selectedBranch?.id);
  const branchStaffIds = new Set(branchStaff.map((stf) => stf.id));

  const filteredServices = servicesList.filter((srv) => {
    if (srv.tenantId !== selectedBranch?.tenant_id) return false;
    if (staffServices.length === 0) return true;
    return staffServices.some((ss) => ss.service_id === srv.id && branchStaffIds.has(ss.staff_id));
  });

  const filteredStaffList = selectedService
    ? branchStaff.filter((stf) =>
        staffServices.some((ss) => ss.staff_id === stf.id && ss.service_id === selectedService.id)
      )
    : branchStaff;

  const visibleAvailableSlots = availableSlots.filter(
    (slot) => new Date(slot).getTime() > nowMs
  );

  if (isLoadingData) {
    return (
      <div className="min-h-screen bg-neutral-950 text-neutral-100 flex items-center justify-center font-sans">
        <div className="text-center space-y-4">
          <div className="w-10 h-10 border-4 border-amber-400 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-xs text-neutral-400 uppercase tracking-widest font-mono animate-pulse">Cargando Turnera...</p>
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="min-h-screen bg-neutral-950 text-neutral-100 flex items-center justify-center px-4 font-sans">
        <div className="max-w-md w-full bg-neutral-900/60 border border-red-500/30 rounded-2xl p-6 text-center space-y-4">
          <p className="text-sm text-red-400">{loadError}</p>
          <Button
            type="button"
            onClick={() => window.location.reload()}
            className="bg-amber-400 hover:bg-amber-300 text-neutral-950 font-semibold text-xs"
          >
            Reintentar
          </Button>
        </div>
      </div>
    );
  }

  // VISTA 1: Selección de Sucursal / Local (Paso 0)
  if (!selectedBranch) {
    return (
      <div className="min-h-screen bg-neutral-950 text-neutral-100 font-sans antialiased relative flex flex-col justify-between">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgba(251,191,36,0.06),transparent_60%)] pointer-events-none" />

        <header className="border-b border-neutral-900 bg-neutral-950/80 backdrop-blur-md sticky top-0 z-40">
          <div className="max-w-6xl mx-auto px-4 py-4 flex justify-between items-center">
            <span className="text-2xl font-bold tracking-widest bg-gradient-to-r from-amber-200 via-amber-400 to-yellow-500 bg-clip-text text-transparent">
              AURA
            </span>
            <div className="flex items-center gap-3">
              <span className="text-xs uppercase tracking-widest text-neutral-500 border border-neutral-800 rounded px-1.5 py-0.5 hidden sm:inline-block">
                SaaS Multi-Local
              </span>
              <Link
                href="/login"
                className="text-[11px] text-neutral-400 hover:text-amber-400 border border-neutral-800 hover:border-amber-400/40 rounded px-2.5 py-1 transition-colors"
              >
                Acceso equipo
              </Link>
            </div>
          </div>
        </header>

        <main className="max-w-4xl mx-auto px-4 py-16 flex flex-col items-center justify-center flex-1 relative z-10 w-full">
          <div className="text-center max-w-xl mb-12">
            <h1 className="text-4xl font-extrabold tracking-tight bg-gradient-to-b from-neutral-50 via-neutral-100 to-neutral-400 bg-clip-text text-transparent sm:text-5xl mb-4">
              Elige tu Cita
            </h1>
            <p className="text-sm text-neutral-400 leading-relaxed">
              Bienvenido a AURA. Contamos con locales especializados independientes. Selecciona a cuál deseas asistir para agendar tu turno.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 w-full max-w-3xl">
            {branchesList.map((branch) => {
              const isBarber = branch.name.toLowerCase().includes("vibra") || branch.name.toLowerCase().includes("barber");
              return (
                <button
                  key={branch.id}
                  onClick={() => handleSelectBranch(branch)}
                  className="flex flex-col text-left p-6 rounded-2xl border border-neutral-900 bg-neutral-900/20 hover:bg-neutral-900/50 hover:border-amber-400/40 hover:shadow-[0_0_30px_rgba(251,191,36,0.04)] transition-all duration-300 group relative overflow-hidden"
                >
                  <div className="absolute top-0 left-0 w-full h-[2px] bg-gradient-to-r from-amber-400/60 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
                  <span className="text-4xl mb-4 block filter drop-shadow">
                    {isBarber ? "💈" : "🧴"}
                  </span>
                  <h2 className="text-lg font-bold text-neutral-200 group-hover:text-amber-300 transition-colors mb-2">
                    {branch.name}
                  </h2>
                  <p className="text-xs text-neutral-400 leading-relaxed mb-6 flex-1">
                    {isBarber
                      ? "Cortes de cabello y estilo clásico, afeitado tradicional con navaja y toalla caliente, perfilado de barba y asesoramiento de imagen masculina."
                      : "Tratamientos de cutis profundos, exfoliaciones faciales, mascarillas hidratantes rejuvenecedoras y masajes faciales estéticos."}
                  </p>
                  <div className="text-[10px] text-neutral-500 border-t border-neutral-900/60 pt-3 flex justify-between items-center w-full font-mono">
                    <span>📍 {branch.address.split(", ")[0]}</span>
                    <span className="text-amber-400/80 font-medium group-hover:translate-x-1 transition-transform">
                      Reservar turno →
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </main>

        <footer className="py-6 border-t border-neutral-900 text-center text-xs text-neutral-600 font-mono">
          AURA © {new Date().getFullYear()} - Plataforma SaaS de Reservas Estéticas
        </footer>
      </div>
    );
  }

  // VISTA 2: Paso a paso dentro de la Sucursal Seleccionada
  return (
    <div className="min-h-screen bg-neutral-950 text-neutral-100 font-sans antialiased selection:bg-amber-400 selection:text-neutral-900 relative overflow-x-clip">
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgba(251,191,36,0.08),transparent_50%)] pointer-events-none" />

      <header className="border-b border-neutral-900 bg-neutral-950/80 backdrop-blur-md sticky top-0 z-40">
        <div className="max-w-6xl mx-auto px-4 py-4 flex justify-between items-center">
          <div className="flex items-center gap-3">
            <span className="text-2xl font-bold tracking-widest bg-gradient-to-r from-amber-200 via-amber-400 to-yellow-500 bg-clip-text text-transparent">
              AURA
            </span>
            <div className="flex items-center gap-1.5 bg-neutral-900 border border-neutral-800 rounded px-2 py-0.5">
              <span className="text-[10px] uppercase tracking-wider text-amber-400 font-medium">
                {selectedBranch.name}
              </span>
            </div>
            <button
              onClick={() => handleSelectBranch(null)}
              className="text-[10px] text-neutral-500 hover:text-neutral-300 underline underline-offset-2 ml-1"
            >
              Cambiar local
            </button>
          </div>
          <div className="flex items-center gap-4">
            <div className="text-xs text-neutral-500 font-mono hidden sm:block">
              {selectedBranch.address}
            </div>
            <Link
              href="/login"
              className="text-[11px] text-neutral-400 hover:text-amber-400 border border-neutral-800 hover:border-amber-400/40 rounded px-2.5 py-1 transition-colors shrink-0"
            >
              Acceso equipo
            </Link>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-6 lg:py-10 relative z-10">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 lg:gap-8">

          {/* Columna Izquierda: Configuración del Turno */}
          <div className="lg:col-span-2 space-y-6 lg:space-y-8 min-w-0">

            {/* Paso 1: Servicios de la Sucursal */}
            <section className="bg-neutral-900/40 border border-neutral-900 rounded-2xl p-6 backdrop-blur-sm relative overflow-hidden">
              <div className="absolute top-0 left-0 w-1 h-full bg-gradient-to-b from-amber-400 to-yellow-600" />
              <h2 className="text-lg font-semibold tracking-wide text-neutral-200 mb-4 flex items-center gap-3">
                <span className="flex items-center justify-center w-6 h-6 rounded-full bg-amber-400/10 text-amber-400 text-xs font-bold border border-amber-400/20">1</span>
                Selecciona tu Servicio
              </h2>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {filteredServices.map((srv) => (
                  <button
                    key={srv.id}
                    type="button"
                    onClick={() => handleSelectService(srv)}
                    className={`flex flex-col text-left p-4 rounded-xl border transition-all duration-300 relative group ${selectedService?.id === srv.id
                        ? "border-amber-400/60 bg-amber-400/5 shadow-[0_0_15px_rgba(251,191,36,0.05)]"
                        : "border-neutral-800 bg-neutral-950/40 hover:border-neutral-700 hover:bg-neutral-900/60"
                      }`}
                  >
                    <div className="flex justify-between items-start w-full mb-1">
                      <span className="font-medium text-neutral-200 group-hover:text-amber-300 transition-colors">
                        {srv.name.split(" (")[0]}
                      </span>
                    </div>
                    <p className="text-xs text-neutral-400 mb-4 leading-relaxed">
                      {srv.description || "Servicio especializado diseñado para ofrecerte el mejor resultado en tu local preferido."}
                    </p>
                    <div className="flex justify-between items-center w-full mt-auto pt-2 border-t border-neutral-900/60 text-xs">
                      <span className="text-neutral-400 flex items-center gap-1 font-mono">
                        ⏱ {srv.duration} min
                      </span>
                      <span className="text-amber-400 font-semibold text-sm font-mono">
                        ${srv.price.toFixed(2)}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </section>

            {/* Paso 2: Profesional de la Sucursal */}
            <section className="bg-neutral-900/40 border border-neutral-900 rounded-2xl p-6 backdrop-blur-sm relative overflow-hidden">
              <div className="absolute top-0 left-0 w-1 h-full bg-gradient-to-b from-amber-400 to-yellow-600" />
              <h2 className="text-lg font-semibold tracking-wide text-neutral-200 mb-4 flex items-center gap-3">
                <span className="flex items-center justify-center w-6 h-6 rounded-full bg-amber-400/10 text-amber-400 text-xs font-bold border border-amber-400/20">2</span>
                Selecciona al Profesional
              </h2>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {filteredStaffList.map((stf) => {
                  const isBarber = selectedBranch.name.toLowerCase().includes("vibra") || selectedBranch.name.toLowerCase().includes("barber");
                  return (
                    <button
                      key={stf.id}
                      type="button"
                      onClick={() => handleSelectStaff(stf)}
                      className={`flex items-center gap-4 text-left p-4 rounded-xl border transition-all duration-300 ${selectedStaff?.id === stf.id
                          ? "border-amber-400/60 bg-amber-400/5 shadow-[0_0_15px_rgba(251,191,36,0.05)]"
                          : "border-neutral-800 bg-neutral-950/40 hover:border-neutral-700 hover:bg-neutral-900/60"
                        }`}
                    >
                      <div className="w-12 h-12 rounded-full bg-neutral-800 border border-neutral-700 flex items-center justify-center text-lg font-bold text-neutral-300">
                        {stf.name[0]}
                      </div>
                      <div>
                        <h3 className="font-medium text-neutral-200">{stf.name}</h3>
                        <p className="text-xs text-neutral-400">
                          {isBarber ? "Experto en barba y corte tradicional" : "Especialista estética de cutis y cuidado facial"}
                        </p>
                        <div className="flex items-center gap-1 text-[10px] text-amber-400/80 mt-1">
                          ★ ★ ★ ★ ★ <span className="text-neutral-500 font-mono">(4.9)</span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Paso 3: Calendario e Horarios */}
            <section className="bg-neutral-900/40 border border-neutral-900 rounded-2xl p-6 backdrop-blur-sm relative overflow-hidden">
              <div className="absolute top-0 left-0 w-1 h-full bg-gradient-to-b from-amber-400 to-yellow-600" />
              <h2 className="text-lg font-semibold tracking-wide text-neutral-200 mb-4 flex items-center gap-3">
                <span className="flex items-center justify-center w-6 h-6 rounded-full bg-amber-400/10 text-amber-400 text-xs font-bold border border-amber-400/20">3</span>
                Fecha y Hora del Turno
              </h2>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
                {/* Calendario */}
                <div className="md:col-span-6 bg-neutral-950/50 rounded-xl border border-neutral-800 p-2 flex justify-center min-w-0 max-w-full overflow-x-auto">
                  <Calendar
                    mode="single"
                    locale={{ ...es, code: "es-AR" }}
                    selected={selectedDate}
                    onSelect={handleSelectDate}
                    className="rounded-md border-0 bg-transparent text-neutral-200"
                    disabled={(date) => {
                      const today = new Date();
                      today.setHours(0, 0, 0, 0);
                      return date.getTime() < today.getTime();
                    }}
                  />
                </div>

                {/* Horarios */}
                <div className="md:col-span-6 space-y-4 min-w-0">
                  <h3 className="text-sm font-medium text-neutral-300">
                    Horarios Disponibles para el{" "}
                    <span className="text-amber-400">
                      {selectedDate
                        ? selectedDate.toLocaleDateString("es-AR", { day: "numeric", month: "short" })
                        : "día seleccionado"}
                    </span>
                  </h3>

                  {isLoadingSlots ? (
                    <div className="flex flex-col items-center justify-center py-10 space-y-3">
                      <div className="w-6 h-6 border-2 border-amber-400 border-t-transparent rounded-full animate-spin" />
                      <span className="text-xs text-neutral-500 font-mono">Buscando horarios...</span>
                    </div>
                  ) : !selectedService || !selectedStaff ? (
                    <div className="text-center py-10 border border-dashed border-neutral-800 rounded-xl bg-neutral-950/20 px-4">
                      <p className="text-xs text-neutral-500">
                        Selecciona primero el servicio y profesional para ver disponibilidad.
                      </p>
                    </div>
                  ) : slotsError ? (
                    <div className="text-center py-8 px-4 border border-dashed border-red-500/30 rounded-xl bg-red-950/20 space-y-2">
                      <p className="text-xs text-red-400">{slotsError}</p>
                      <button
                        type="button"
                        onClick={() => fetchAvailability()}
                        className="text-[11px] text-amber-400 underline underline-offset-2"
                      >
                        Reintentar
                      </button>
                    </div>
                  ) : visibleAvailableSlots.length === 0 ? (
                    <div className="text-center py-10 border border-dashed border-amber-500/20 rounded-xl bg-amber-500/5 px-4">
                      <p className="text-xs text-amber-400/80">
                        No hay turnos disponibles para esta fecha. Intenta con otro día.
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-3 gap-2 max-h-64 overflow-y-auto pr-1">
                      {visibleAvailableSlots.map((slot) => {
                        const isSelected = selectedTimeSlot === slot;
                        return (
                          <button
                            key={slot}
                            type="button"
                            onClick={() => {
                              setSelectedTimeSlot(slot);
                              setErrorMessage(null);
                            }}
                            className={`py-2 rounded-lg text-xs font-mono font-medium transition-all duration-200 border ${isSelected
                                ? "bg-amber-400 text-neutral-950 border-amber-400 font-semibold"
                                : "bg-neutral-950/60 text-neutral-300 border-neutral-800 hover:border-neutral-700 hover:bg-neutral-900"
                              }`}
                          >
                            {formatTime(slot)}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </section>
          </div>

          {/* Columna Derecha: Confirmación de Cita */}
          <div className="min-w-0">
            <div className="bg-neutral-900/40 border border-neutral-900 rounded-2xl p-5 sm:p-6 static lg:sticky lg:top-24 backdrop-blur-sm">
              <h2 className="text-lg font-semibold tracking-wide text-neutral-200 mb-4 sm:mb-6 pb-2 border-b border-neutral-800">
                Resumen de la Cita
              </h2>

              <div className="space-y-3 sm:space-y-4 mb-5 sm:mb-6">
                <div className="flex justify-between items-start gap-3 text-xs">
                  <span className="text-neutral-500 shrink-0">Local:</span>
                  <span className="font-medium text-neutral-300 text-right break-words">{selectedBranch.name}</span>
                </div>
                <div className="flex justify-between items-start gap-3 text-xs">
                  <span className="text-neutral-500 shrink-0">Servicio:</span>
                  <span className="font-medium text-neutral-300 text-right break-words">
                    {selectedService ? selectedService.name.split(" (")[0] : "No seleccionado"}
                  </span>
                </div>
                <div className="flex justify-between items-start gap-3 text-xs">
                  <span className="text-neutral-500 shrink-0">Profesional:</span>
                  <span className="font-medium text-neutral-300 text-right break-words">
                    {selectedStaff ? selectedStaff.name : "No seleccionado"}
                  </span>
                </div>
                <div className="flex justify-between items-start gap-3 text-xs">
                  <span className="text-neutral-500 shrink-0">Fecha:</span>
                  <span className="font-medium text-neutral-300 text-right break-words">
                    {selectedDate ? selectedDate.toLocaleDateString("es-AR", { dateStyle: "long" }) : "No seleccionado"}
                  </span>
                </div>
                <div className="flex justify-between items-start gap-3 text-xs">
                  <span className="text-neutral-500 shrink-0">Horario:</span>
                  <span className="font-medium text-amber-400 font-mono text-right">
                    {selectedTimeSlot ? formatTime(selectedTimeSlot) + " hs" : "No seleccionado"}
                  </span>
                </div>

                {selectedService && (
                  <div className="pt-3 border-t border-neutral-800/80 flex justify-between items-baseline">
                    <span className="text-neutral-200 font-medium text-sm">Total a pagar:</span>
                    <span className="text-lg font-bold text-amber-400 font-mono">
                      ${selectedService.price.toFixed(2)}
                    </span>
                  </div>
                )}
              </div>

              {/* Formulario */}
              <form onSubmit={handleSubmitBooking} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="customer-name" className="text-neutral-400 text-xs">
                    Nombre Completo *
                  </Label>
                  <Input
                    id="customer-name"
                    type="text"
                    required
                    placeholder="Ej. Carlos Pérez"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    className="bg-neutral-950/60 border-neutral-800 focus:border-amber-400 focus:ring-0 text-xs"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="customer-phone" className="text-neutral-400 text-xs">
                    Teléfono (WhatsApp) *
                  </Label>
                  <Input
                    id="customer-phone"
                    type="tel"
                    required
                    placeholder="Ej. 11 2233 4455"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="bg-neutral-950/60 border-neutral-800 focus:border-amber-400 focus:ring-0 text-xs font-mono"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="customer-email" className="text-neutral-400 text-xs">
                    Email (Opcional)
                  </Label>
                  <Input
                    id="customer-email"
                    type="email"
                    placeholder="carlos@ejemplo.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="bg-neutral-950/60 border-neutral-800 focus:border-amber-400 focus:ring-0 text-xs"
                  />
                </div>

                {errorMessage && (
                  <div className="p-3 bg-red-950/30 border border-red-500/30 text-red-400 rounded-xl text-xs leading-relaxed">
                    ⚠️ {errorMessage}
                  </div>
                )}

                <Button
                  type="submit"
                  disabled={isSubmitting || !selectedTimeSlot}
                  className="w-full bg-gradient-to-r from-amber-400 to-yellow-500 hover:from-amber-300 hover:to-yellow-400 text-neutral-950 font-semibold py-6 rounded-xl text-xs tracking-wider uppercase transition-all duration-300 disabled:opacity-50 disabled:cursor-not-allowed shadow-[0_4px_20px_rgba(251,191,36,0.15)]"
                >
                  {isSubmitting ? (
                    <div className="flex items-center gap-2 justify-center">
                      <div className="w-4 h-4 border-2 border-neutral-950 border-t-transparent rounded-full animate-spin" />
                      Procesando...
                    </div>
                  ) : (
                    "Confirmar Cita"
                  )}
                </Button>
              </form>
            </div>
          </div>

        </div>
      </main>

      {/* Modal Éxito */}
      <Dialog open={isSuccessOpen} onOpenChange={setIsSuccessOpen}>
        <DialogContent className="bg-neutral-900 border-neutral-800 text-neutral-100 max-w-sm rounded-2xl">
          <DialogHeader className="text-center">
            <div className="w-12 h-12 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 flex items-center justify-center text-2xl mx-auto mb-4 animate-bounce">
              ✓
            </div>
            <DialogTitle className="text-lg font-bold text-neutral-200">
              ¡Turno Reservado!
            </DialogTitle>
            <DialogDescription className="text-neutral-400 text-xs">
              Tu reserva se ha registrado de manera correcta en el local {selectedBranch.name}.
            </DialogDescription>
          </DialogHeader>

          {successBooking && (
            <div className="p-4 bg-neutral-950 rounded-xl border border-neutral-800 space-y-2.5 text-xs">
              <div className="flex justify-between gap-3">
                <span className="text-neutral-500 shrink-0">Local:</span>
                <span className="font-medium text-neutral-300 text-right">{selectedBranch.name}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-neutral-500 shrink-0">Código de Turno:</span>
                <span className="font-semibold text-neutral-300 font-mono uppercase text-right break-all">
                  {successBooking.id}
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-neutral-500 shrink-0">Servicio:</span>
                <span className="font-medium text-neutral-300 text-right">
                  {servicesList.find((s) => s.id === successBooking.serviceId)?.name || "Servicio reservado"}
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-neutral-500 shrink-0">Especialista:</span>
                <span className="font-medium text-neutral-300 text-right">
                  {staffList.find((s) => s.id === successBooking.staffId)?.name || "Profesional asignado"}
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-neutral-500 shrink-0">Cliente:</span>
                <span className="font-medium text-neutral-300 text-right">{successBooking.customerName}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-neutral-500 shrink-0">Teléfono:</span>
                <span className="font-medium text-neutral-300 font-mono text-right">{successBooking.phone}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-neutral-500 shrink-0">Fecha:</span>
                <span className="font-medium text-neutral-300 text-right">
                  {formatDateInBranchTz(successBooking.startTime)}
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-neutral-500 shrink-0">Horario:</span>
                <span className="font-medium text-amber-400 font-mono text-right">
                  {formatTime(successBooking.startTime)} - {formatTime(successBooking.endTime)} hs
                </span>
              </div>
              {typeof successBooking.priceCharged === "number" && (
                <div className="flex justify-between gap-3 pt-2 border-t border-neutral-800/80">
                  <span className="text-neutral-400 font-medium shrink-0">Total:</span>
                  <span className="font-bold text-amber-400 font-mono">
                    ${Number(successBooking.priceCharged).toFixed(2)}
                  </span>
                </div>
              )}
            </div>
          )}

          <div className="text-center text-[10px] text-neutral-500 leading-normal bg-neutral-950/20 p-2 rounded border border-neutral-800/40">
            Se ha enviado un recordatorio simulado a tu WhatsApp. ¡Te esperamos!
          </div>

          <DialogFooter>
            <Button
              onClick={() => setIsSuccessOpen(false)}
              className="w-full bg-neutral-800 hover:bg-neutral-700 text-neutral-200 border-neutral-700 text-xs"
            >
              Entendido
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
