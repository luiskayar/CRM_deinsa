import { getCountries, getCountryCallingCode } from "libphonenumber-js";
import { BoardType, Column, NegotiationStatus } from "./types";

// Nombre de la tabla de pipelines en Supabase.
export const PIPELINE_COLLECTION = "crm_pipelines";

export const PIPELINE_NAME_MAX_LENGTH = 50;

// Pipeline protegido con datos comerciales reales: no se puede eliminar desde la
// interfaz ni desde la API (QA 5.7).
export const PROTECTED_PIPELINE_ID = "deinsa";

// Slugs que no pueden usarse como pipeline: las rutas propias de la app. Ya no
// hay un pipeline "por defecto" hardcodeado; todos viven en la base de datos.
export const RESERVED_PIPELINE_SLUGS = new Set([
  "login",
  "api",
  "negociaciones",
  "alianzas",
]);

export const BOARD_COLUMNS: Record<BoardType, Column[]> = {
  negociaciones: [
    { id: "identificacion", label: "Identificación" },
    { id: "primeros_contactos", label: "Primeros contactos" },
    { id: "reunion_agendada", label: "Reunión agendada" },
    { id: "seguimiento", label: "Seguimiento" },
    { id: "venta", label: "Venta" },
    { id: "rechazo", label: "Rechazo" },
  ],
  alianzas: [
    { id: "identificacion", label: "Identificación" },
    { id: "reunion_agendada", label: "Reunión agendada" },
    { id: "seguimiento", label: "Seguimiento" },
    { id: "aliados", label: "Aliados" },
    { id: "rechazo", label: "Rechazo" },
  ],
};

// Tabla de Supabase de cada tablero (una por tablero, igual que las colecciones
// de Firebase). El prefijo "crm_" evita colisiones con otros proyectos Deinsa.
export const BOARD_COLLECTION: Record<BoardType, string> = {
  negociaciones: "crm_negociaciones",
  alianzas: "crm_alianzas",
};

export const BOARD_LABELS: Record<BoardType, string> = {
  negociaciones: "Negociaciones",
  alianzas: "Alianzas",
};

export const BOARD_ITEM_LABEL: Record<BoardType, string> = {
  negociaciones: "negociación",
  alianzas: "aliado",
};

export const BOARD_ITEM_OF_PHRASE: Record<BoardType, string> = {
  negociaciones: "de la",
  alianzas: "del",
};

// Frase con el artículo correcto para confirmar el borrado (QA 5.5): evita el
// "¿Eliminar esta aliado?" al construir el texto concatenando el artículo.
export const BOARD_ITEM_DELETE_PHRASE: Record<BoardType, string> = {
  negociaciones: "esta negociación",
  alianzas: "este aliado",
};

export const BOARD_ITEM_NEW_LABEL: Record<BoardType, string> = {
  negociaciones: "Nueva negociación",
  alianzas: "Nuevo aliado",
};

// Nombres de hoja requeridos para la exportación a Excel (RF-03).
export const EXPORT_SHEET_NAME: Record<BoardType, string> = {
  negociaciones: "Leads",
  alianzas: "Aliados",
};

// Lista completa de países con su prefijo internacional (RF-05), generada
// desde libphonenumber-js
const countryDisplayNames = new Intl.DisplayNames(["es"], { type: "region" });

const allCountryCodes = getCountries()
  .map((iso) => ({
    iso,
    country: countryDisplayNames.of(iso) ?? iso,
    code: `+${getCountryCallingCode(iso)}`,
  }))
  .sort((a, b) => a.country.localeCompare(b.country, "es"));

// Se conserva "iso" (único por país) además de "code": 39 países comparten
// prefijo telefónico (p. ej. +1 lo usan 25 países de Norteamérica/Caribe)
export const COUNTRY_CODES: { iso: string; country: string; code: string }[] = [
  ...allCountryCodes.filter((c) => c.iso === "CR"),
  ...allCountryCodes.filter((c) => c.iso !== "CR"),
];

// Indicador de estado de la negociación (RF-06, "mini bandera").
export const STATUS_CONFIG: Record<NegotiationStatus, { label: string; color: string }> = {
  pausada: { label: "Pausada", color: "#94a3b8" },
  activa: { label: "Activa", color: "#22c55e" },
  muyActiva: { label: "Muy activa", color: "#3b82f6" },
};

// Devuelve true solo si el valor es uno de los estados conocidos.
export function isValidStatus(status: unknown): status is NegotiationStatus {
  return typeof status === "string" && status in STATUS_CONFIG;
}

// Lectura segura del estado: si el valor está fuera del mapa (dato corrupto,
// p. ej. "hackeado"), devuelve null en vez de reventar al leer `.color`. El
// render lo trata como "Sin estado".
export function getStatusConfig(
  status: unknown
): { label: string; color: string } | null {
  return isValidStatus(status) ? STATUS_CONFIG[status] : null;
}

export type ColumnAccent = "neutral" | "blue" | "orange" | "amber" | "green" | "red";

// Misma columna (mismo id) usa el mismo color en ambos tableros.
export const COLUMN_ACCENT: Record<string, ColumnAccent> = {
  identificacion: "neutral",
  primeros_contactos: "blue",
  reunion_agendada: "orange",
  seguimiento: "amber",
  venta: "green",
  aliados: "green",
  rechazo: "red",
};

export const COLUMN_ACCENT_CLASSES: Record<
  ColumnAccent,
  { bar: string; badgeBg: string; badgeText: string }
> = {
  neutral: {
    bar: "bg-neutral-500",
    badgeBg: "bg-neutral-700",
    badgeText: "text-neutral-200",
  },
  blue: {
    bar: "bg-blue-500",
    badgeBg: "bg-blue-500/15",
    badgeText: "text-blue-400",
  },
  orange: {
    bar: "bg-deinsa-orange",
    badgeBg: "bg-deinsa-orange/15",
    badgeText: "text-deinsa-orange",
  },
  amber: {
    bar: "bg-amber-500",
    badgeBg: "bg-amber-500/15",
    badgeText: "text-amber-400",
  },
  green: {
    bar: "bg-green-500",
    badgeBg: "bg-green-500/15",
    badgeText: "text-green-400",
  },
  red: {
    bar: "bg-red-500",
    badgeBg: "bg-red-500/15",
    badgeText: "text-red-400",
  },
};