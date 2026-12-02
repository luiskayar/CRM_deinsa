import { BOARD_COLUMNS, BOARD_LABELS, EXPORT_SHEET_NAME, COUNTRY_CODES, STATUS_CONFIG } from "./constants";
import { normalizeText } from "./search";
import { validateEmail, validatePhone } from "./validation/board";
import { BoardType, Comment, Contact, NegotiationStatus } from "./types";

export type ImportRowOutcome = {
  row: number;
  name: string;
  status: "importado" | "duplicado" | "error" | "omitida";
  detail?: string;
};

export type ImportSheetOutcome = {
  sheetName: string;
  boardType: BoardType | null;
  rows: ImportRowOutcome[];
  /** Mensaje general de la hoja (p. ej. cuando no se encontró la hoja buscada). */
  message?: string;
};

// 5.2.3: las celdas con varios valores (notas, contactos) se separan con ";".
// Ejemplo: "nota 1; nota 2; nota 3".
const MULTI_VALUE_SEPARATOR = ";";

// Alias aceptados (ya normalizados: sin tildes, en minúsculas) para cada columna.
// Incluye los encabezados de la plantilla ("Respuesta") y los de la exportación.
const HEADER_ALIASES = {
  company: ["empresa", "compania"],
  contactName: ["nombre", "contacto"],
  role: ["cargo", "puesto"],
  email: ["correo", "email"],
  phone: ["numero", "telefono"],
  country: ["pais"],
  stage: ["columna", "etapa"],
  notes: ["notas", "nota", "comentarios", "comentario", "respuesta"],
  status: ["estado"],
  createdAt: ["fecha de creacion", "fecha creacion", "fecha"],
};

// Mapa etiqueta/clave (normalizadas) -> clave de estado, para re-leer la
// columna "Estado" de la exportación ("Activa" -> "activa", etc.).
const STATUS_BY_LABEL = new Map<string, NegotiationStatus>();
for (const [key, cfg] of Object.entries(STATUS_CONFIG)) {
  STATUS_BY_LABEL.set(normalizeText(cfg.label), key as NegotiationStatus);
  STATUS_BY_LABEL.set(normalizeText(key), key as NegotiationStatus);
}

function parseStatus(raw: string): NegotiationStatus | null {
  const text = toNullable(raw);
  if (!text) return null;
  return STATUS_BY_LABEL.get(normalizeText(text)) ?? null;
}

// La exportación guarda la fecha como valor de fecha (ISO al leerla). Se
// recupera la original; si no viene o no es válida, se deja null (hoy).
function parseCreatedAt(raw: string): string | null {
  const text = toNullable(raw);
  if (!text) return null;
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function resolveBoardType(sheetName: string): BoardType | null {
  const normalized = normalizeText(sheetName.trim());
  for (const boardType of Object.keys(BOARD_LABELS) as BoardType[]) {
    const candidates = [BOARD_LABELS[boardType], EXPORT_SHEET_NAME[boardType], boardType];
    if (candidates.some((candidate) => normalizeText(candidate) === normalized)) {
      return boardType;
    }
  }
  return null;
}

function resolveColumnId(boardType: BoardType, etapaRaw: string): string | null {
  const columns = BOARD_COLUMNS[boardType];
  if (!etapaRaw.trim()) return columns[0].id;
  const normalized = normalizeText(etapaRaw.trim());
  const match = columns.find((column) => normalizeText(column.label) === normalized);
  return match ? match.id : null;
}

// 🔥 Se mejoró la lectura de celdas para evitar que los correos salgan como "[object Object]"
function cellText(cell: import("exceljs").Cell): string {
  const value = cell.value;
  if (value === null || value === undefined) return "";
  if (typeof value === "object") {
    if ("hyperlink" in value) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const textVal = (value as any).text;
      if (textVal && typeof textVal === "object" && "richText" in textVal) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        return textVal.richText.map((p: any) => p.text).join("");
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return String(textVal || (value as any).hyperlink || "").trim();
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    if ("richText" in value) return (value as any).richText.map((part: any) => part.text).join("");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    if ("text" in value) return String((value as any).text).trim();
    if ("result" in value) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const result = (value as any).result;
      if (result === undefined || result === null) return "";
      if (result instanceof Date) return result.toISOString();
      if (typeof result === "object") {
        // p. ej. { error: '#VALUE!' }: usar el texto de la fórmula como respaldo.
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        return "error" in result ? String((result as any).error) : String((value as any).formula ?? "").trim();
      }
      return String(result).trim();
    }
    if (value instanceof Date) return value.toISOString();
  }
  return String(value).trim();
}

// ¿La celda contiene una fecha de Excel? Sirve para detectar fechas donde se
// espera texto (p. ej. una fecha en la columna "Empresa"/"Nombre").
function cellIsDate(cell: import("exceljs").Cell): boolean {
  return cell.value instanceof Date;
}

// Un valor vacío, o el literal "null" (así exporta la app los datos faltantes),
// se registra como null.
function toNullable(raw: string | undefined): string | null {
  const text = (raw ?? "").trim();
  if (!text || text.toLowerCase() === "null") return null;
  return text;
}

function splitMultiValue(raw: string): string[] {
  return raw.split(MULTI_VALUE_SEPARATOR);
}

function createCommentId() {
  return `comment-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

// "nota 1; nota 2" -> 2 notas. Cada nota vacía (o "null") se descarta.
export function parseNotes(raw: string): Comment[] {
  const createdAt = new Date().toISOString();
  return splitMultiValue(raw)
    .map(toNullable)
    .filter((text): text is string => text !== null && normalizeText(text) !== "sin comentarios")
    .map((text) => ({ id: createCommentId(), text, createdAt }));
}

const KNOWN_CALLING_CODES = new Set(COUNTRY_CODES.map((c) => c.code));

// La exportación escribe el teléfono como "+506 8888 8888": si trae un
// prefijo conocido se separa; si no, se usa el del país de la fila.
function splitPhone(phone: string | null, fallbackCode: string) {
  if (!phone) return { countryCode: fallbackCode, phone: null };
  if (phone.startsWith("+")) {
    const digits = phone.slice(1);
    for (let length = 4; length >= 1; length--) {
      const code = `+${digits.slice(0, length)}`;
      if (digits.length > length && KNOWN_CALLING_CODES.has(code)) {
        return { countryCode: code, phone: toNullable(digits.slice(length).replace(/^[\s-]+/, "")) };
      }
    }
  }
  return { countryCode: fallbackCode, phone };
}

// Los campos de contacto se leen por posición: el n-ésimo valor de cada
// columna pertenece al n-ésimo contacto. Lo que falte se registra como null.
export function parseContacts(
  raw: { names: string; roles: string; emails: string; phones: string },
  fallbackCountryCode: string
): Contact[] {
  const names = splitMultiValue(raw.names);
  const roles = splitMultiValue(raw.roles);
  const emails = splitMultiValue(raw.emails);
  const phones = splitMultiValue(raw.phones);
  const total = Math.max(names.length, roles.length, emails.length, phones.length);

  const contacts: Contact[] = [];
  for (let i = 0; i < total; i++) {
    const name = toNullable(names[i]);
    const role = toNullable(roles[i]);
    const email = toNullable(emails[i]);
    const { countryCode, phone } = splitPhone(toNullable(phones[i]), fallbackCountryCode);
    // Posición sin ningún dato (p. ej. un ";" sobrante al final): no es un contacto.
    if (!name && !role && !email && !phone) continue;
    contacts.push({ name, role, email, countryCode, phone });
  }
  return contacts;
}

// Primer problema de correo/teléfono entre los contactos de una fila, o null si
// todos son válidos (QA 3.5). Reusa la validación del servidor (fuente de verdad).
function findContactError(contacts: Contact[]): string | null {
  for (const contact of contacts) {
    if (contact.email && !validateEmail(contact.email).ok) {
      return `Correo inválido: "${contact.email}".`;
    }
    if (contact.phone && !validatePhone(contact.phone).ok) {
      return `Teléfono inválido: "${contact.phone}".`;
    }
  }
  return null;
}

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function bulkAddCards(boardType: BoardType, pipelineId: string, items: any[]) {
  for (const group of chunk(items, 500)) {
    const res = await fetch("/api/board", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: boardType,
        pipelineId,
        action: "bulkAdd",
        payload: group,
      }),
    });
    if (!res.ok) {
      throw new Error("Error al realizar la importación masiva");
    }
  }
}

export async function downloadImportTemplate() {
  const link = document.createElement("a");
  link.href = "/plantilla-importacion-deinsa-crm.xlsx";
  link.download = "plantilla-importacion-deinsa-crm.xlsx";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

// Nombres ya existentes en el pipeline+tipo, leídos del servidor (base
// COMPLETA, no solo lo que el cliente tenga cargado). Antes se comparaba contra
// las tarjetas visibles y, con >1000 registros, reimportar creaba repetidos.
async function fetchExistingNames(
  boardType: BoardType,
  pipelineId: string
): Promise<string[]> {
  const params = new URLSearchParams({ type: boardType, pipeline: pipelineId });
  const res = await fetch(`/api/board/names?${params}`);
  if (!res.ok) {
    throw new Error(`No se pudieron verificar los duplicados (HTTP ${res.status}).`);
  }
  return (await res.json()) as string[];
}

export async function importWorkbookFile(
  file: File,
  currentBoardType: BoardType,
  pipelineId: string
): Promise<ImportSheetOutcome[]> {
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  const buffer = await file.arrayBuffer();
  await workbook.xlsx.load(buffer);

  const outcomes: ImportSheetOutcome[] = [];

  for (const worksheet of workbook.worksheets) {
    const sheetBoardType = resolveBoardType(worksheet.name);
    
    // Solo importa la pestaña correspondiente al tablero actual
    if (sheetBoardType !== currentBoardType) continue;

    // Duplicados contra la base COMPLETA del pipeline+tipo (servidor), más los
    // que vayan apareciendo dentro del propio archivo.
    const existingNames = await fetchExistingNames(currentBoardType, pipelineId);
    const seenNames = new Set(existingNames.map((name) => normalizeText(name)));

    const rows: ImportRowOutcome[] = [];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const toCreate: any[] = [];

    // MAPEO DINÁMICO DE COLUMNAS
    const headers: Record<string, number> = {};
    worksheet.getRow(1).eachCell((cell, colNumber) => {
      headers[normalizeText(cellText(cell)).trim()] = colNumber;
    });

    // Formato de la exportación: "Nombre" es la tarjeta y "Contacto" son los
    // contactos. En la plantilla, "Empresa" es la tarjeta y "Nombre" el contacto.
    const isExportLayout =
      !HEADER_ALIASES.company.some((key) => headers[key]) && Boolean(headers["contacto"]);

    worksheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      if (rowNumber === 1) return; // Saltamos encabezados

      const getVal = (keys: string[]) => {
        for (const k of keys) {
          if (headers[k]) return cellText(row.getCell(headers[k]));
        }
        return "";
      };
      const getCell = (keys: string[]) => {
        for (const k of keys) {
          if (headers[k]) return row.getCell(headers[k]);
        }
        return null;
      };

      // Solo extraemos los datos que nos interesan (se omiten Industria, Sector, etc.)
      const contactNamesRaw = isExportLayout ? getVal(["contacto"]) : getVal(HEADER_ALIASES.contactName);

      // Fecha donde se espera el nombre/empresa (QA 3.2): marcar la fila con error.
      const nameCell = isExportLayout ? getCell(["nombre"]) : getCell(HEADER_ALIASES.company);
      if (nameCell && cellIsDate(nameCell)) {
        rows.push({
          row: rowNumber,
          name: "",
          status: "error",
          detail: "La columna del nombre contiene una fecha, no un texto.",
        });
        return;
      }

      const name = isExportLayout
        ? toNullable(getVal(["nombre"]))
        : toNullable(getVal(HEADER_ALIASES.company)) ??
          toNullable(splitMultiValue(contactNamesRaw)[0]);

      // Fila sin empresa ni nombre: se cuenta como "omitida" (QA 3.4), no en silencio.
      if (!name) {
        rows.push({
          row: rowNumber,
          name: "",
          status: "omitida",
          detail: "Fila sin empresa ni nombre.",
        });
        return;
      }

      const normalizedName = normalizeText(name);

      if (seenNames.has(normalizedName)) {
        rows.push({
          row: rowNumber,
          name,
          status: "duplicado",
          detail: "Ya existe un registro con este nombre en este tablero.",
        });
        return;
      }

      const pais = getVal(HEADER_ALIASES.country);
      const mappedCountry =
        COUNTRY_CODES.find((c) => normalizeText(c.country) === normalizeText(pais.trim())) ||
        COUNTRY_CODES[0];

      // N contactos y N notas por fila, separados por ";"
      const contacts = parseContacts(
        {
          names: contactNamesRaw,
          roles: getVal(HEADER_ALIASES.role),
          emails: getVal(HEADER_ALIASES.email),
          phones: getVal(HEADER_ALIASES.phone),
        },
        mappedCountry.code
      );

      // Correo/teléfono inválidos (QA 3.5): se reporta la fila y NO se importa.
      const contactError = findContactError(contacts);
      if (contactError) {
        rows.push({ row: rowNumber, name, status: "error", detail: contactError });
        return;
      }

      const comments = parseNotes(getVal(HEADER_ALIASES.notes));
      const status = parseStatus(getVal(HEADER_ALIASES.status));
      const createdAt =
        parseCreatedAt(getVal(HEADER_ALIASES.createdAt)) ?? new Date().toISOString();

      let columnId = resolveColumnId(currentBoardType, getVal(HEADER_ALIASES.stage));
      if (!columnId) {
         columnId = BOARD_COLUMNS[currentBoardType][0].id;
      }

      seenNames.add(normalizedName);

      toCreate.push({
        name,
        columnId,
        createdAt,
        comments,
        contacts,
        status,
      });
      rows.push({ row: rowNumber, name, status: "importado" });
    });

    if (toCreate.length > 0) {
      await bulkAddCards(currentBoardType, pipelineId, toCreate);
    }

    outcomes.push({ sheetName: worksheet.name, boardType: currentBoardType, rows });
  }

  if (outcomes.length === 0) {
    // QA 3.3: no se encontró la hoja esperada; listamos las hojas del archivo.
    const found = workbook.worksheets.map((w) => w.name).join(", ") || "(ninguna)";
    outcomes.push({
      sheetName: `No se encontró la hoja "${BOARD_LABELS[currentBoardType]}"`,
      boardType: null,
      rows: [],
      message: `No se encontró la hoja "${BOARD_LABELS[currentBoardType]}". Hojas encontradas: ${found}.`,
    });
  }

  return outcomes;
}