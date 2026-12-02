// Validación de la fuente de verdad (servidor) para /api/board. Sin dependencias
// externas: funciones puras que devuelven el valor saneado o un error claro.
// El frontend repite parte de esto para feedback inmediato, pero aquí es donde
// se decide qué entra a la base (QA Fase 2).

import { BOARD_COLUMNS } from "@/lib/constants";
import { isValidStatus } from "@/lib/constants";
import { BoardType, Comment, Contact } from "@/lib/types";

export const NAME_MAX_LENGTH = 200;

// Correo con formato básico válido.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Teléfono: solo dígitos, espacios, + - ( ).
const PHONE_ALLOWED = /^[\d\s+()-]+$/;
const PHONE_MIN_DIGITS = 6;
const PHONE_MAX_DIGITS = 15;

export type Validated<T> = { ok: true; value: T } | { ok: false; error: string };

function fail(error: string): { ok: false; error: string } {
  return { ok: false, error };
}

function asTrimmed(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Correo válido si viene; vacío => null.
export function validateEmail(value: unknown): Validated<string | null> {
  const email = asTrimmed(value);
  if (!email) return { ok: true, value: null };
  if (!EMAIL_PATTERN.test(email)) return fail(`Correo electrónico inválido: "${email}".`);
  return { ok: true, value: email };
}

// Teléfono con caracteres permitidos y entre 6 y 15 dígitos; vacío => null.
export function validatePhone(value: unknown): Validated<string | null> {
  const phone = asTrimmed(value);
  if (!phone) return { ok: true, value: null };
  if (!PHONE_ALLOWED.test(phone)) {
    return fail(`Teléfono con caracteres inválidos: "${phone}".`);
  }
  const digits = phone.replace(/\D/g, "");
  if (digits.length < PHONE_MIN_DIGITS || digits.length > PHONE_MAX_DIGITS) {
    return fail(`El teléfono debe tener entre ${PHONE_MIN_DIGITS} y ${PHONE_MAX_DIGITS} dígitos.`);
  }
  return { ok: true, value: phone };
}

function validateComment(raw: unknown): Validated<Comment> {
  if (!isPlainObject(raw)) return fail("Comentario con formato inválido.");
  const id = asTrimmed(raw.id);
  const text = asTrimmed(raw.text);
  const createdAt = asTrimmed(raw.createdAt);
  if (!id) return fail("Comentario sin identificador.");
  if (!text) return fail("Un comentario no puede estar vacío.");
  if (!createdAt || Number.isNaN(new Date(createdAt).getTime())) {
    return fail("Comentario con fecha inválida.");
  }
  return { ok: true, value: { id, text, createdAt } };
}

function validateContact(raw: unknown): Validated<Contact> {
  if (!isPlainObject(raw)) return fail("Contacto con formato inválido.");

  // Email/teléfono: se SANEAN (dato inválido -> null) en vez de rechazar. Así
  // una tarjeta con un contacto heredado inválido (datos viejos de `deinsa`) se
  // puede seguir editando y guardando sin bloquearse, y nunca se guarda basura.
  // El frontend sí muestra un error duro sobre lo que el usuario teclea
  // (validateEmail/validatePhone), que es la fuente de feedback inmediato.
  const email = validateEmail(raw.email);
  const phone = validatePhone(raw.phone);
  const countryCode = asTrimmed(raw.countryCode);

  return {
    ok: true,
    value: {
      name: asTrimmed(raw.name) || null,
      role: asTrimmed(raw.role) || null,
      email: email.ok ? email.value : null,
      countryCode: countryCode || "+506",
      phone: phone.ok ? phone.value : null,
    },
  };
}

function validateComments(raw: unknown): Validated<Comment[]> {
  if (!Array.isArray(raw)) return fail("Los comentarios deben ser una lista.");
  const out: Comment[] = [];
  for (const item of raw) {
    const result = validateComment(item);
    if (!result.ok) return result;
    out.push(result.value);
  }
  return { ok: true, value: out };
}

function validateContacts(raw: unknown): Validated<Contact[]> {
  if (!Array.isArray(raw)) return fail("Los contactos deben ser una lista.");
  const out: Contact[] = [];
  for (const item of raw) {
    const result = validateContact(item);
    if (!result.ok) return result;
    out.push(result.value);
  }
  return { ok: true, value: out };
}

function has(obj: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

// Valida y sanea el payload de un add/update individual. Devuelve SOLO las
// claves permitidas y saneadas (lista blanca): nunca id, pipelineId ni createdAt.
export function validateCardPayload(
  payload: unknown,
  boardType: BoardType,
  mode: "add" | "update"
): Validated<Record<string, unknown>> {
  if (!isPlainObject(payload)) return fail("El cuerpo de la tarjeta es inválido.");
  const out: Record<string, unknown> = {};

  if (mode === "add" || has(payload, "name")) {
    const name = asTrimmed(payload.name);
    if (!name) return fail("El nombre es obligatorio.");
    if (name.length > NAME_MAX_LENGTH) {
      return fail(`El nombre no puede superar ${NAME_MAX_LENGTH} caracteres.`);
    }
    out.name = name;
  }

  if (mode === "add" || has(payload, "columnId")) {
    const validIds = new Set(BOARD_COLUMNS[boardType].map((c) => c.id));
    if (typeof payload.columnId !== "string" || !validIds.has(payload.columnId)) {
      return fail("La etapa (columna) no existe en este tablero.");
    }
    out.columnId = payload.columnId;
  }

  if (has(payload, "status")) {
    if (payload.status === null) {
      out.status = null;
    } else if (isValidStatus(payload.status)) {
      out.status = payload.status;
    } else {
      return fail("Estado inválido.");
    }
  }

  if (has(payload, "comments")) {
    const comments = validateComments(payload.comments);
    if (!comments.ok) return comments;
    out.comments = comments.value;
  }

  if (has(payload, "contacts")) {
    const contacts = validateContacts(payload.contacts);
    if (!contacts.ok) return contacts;
    out.contacts = contacts.value;
  }

  return { ok: true, value: out };
}

// Valida el payload de una carga masiva (importación). Es más tolerante con los
// contactos (el importador reporta esos errores por fila en la Fase 3), pero
// garantiza lo estructural: nombre, etapa válida, estado válido y fecha válida.
export function validateBulkPayload(
  payload: unknown,
  boardType: BoardType
): Validated<Record<string, unknown>[]> {
  if (!Array.isArray(payload)) return fail("El payload debe ser una lista para bulkAdd.");

  const validIds = new Set(BOARD_COLUMNS[boardType].map((c) => c.id));
  const firstColumn = BOARD_COLUMNS[boardType][0].id;
  const out: Record<string, unknown>[] = [];

  for (let i = 0; i < payload.length; i++) {
    const item = payload[i];
    if (!isPlainObject(item)) return fail(`La fila ${i + 1} tiene un formato inválido.`);

    const name = asTrimmed(item.name);
    if (!name) return fail(`La fila ${i + 1} no tiene nombre.`);
    if (name.length > NAME_MAX_LENGTH) {
      return fail(`La fila ${i + 1} tiene un nombre demasiado largo.`);
    }

    // Etapa/estado inválidos se saneen a un valor seguro (no se descarta la fila).
    const columnId =
      typeof item.columnId === "string" && validIds.has(item.columnId)
        ? item.columnId
        : firstColumn;
    const status = isValidStatus(item.status) ? item.status : null;

    const createdAtRaw = asTrimmed(item.createdAt);
    const createdAt =
      createdAtRaw && !Number.isNaN(new Date(createdAtRaw).getTime())
        ? new Date(createdAtRaw).toISOString()
        : undefined; // sin fecha válida => la pone el servidor/BD

    out.push({
      name,
      columnId,
      status,
      ...(createdAt ? { createdAt } : {}),
      comments: Array.isArray(item.comments) ? item.comments : [],
      contacts: Array.isArray(item.contacts) ? item.contacts : [],
    });
  }

  return { ok: true, value: out };
}
