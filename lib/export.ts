import { getCardContacts } from "./contact";
import { getStatusConfig } from "./constants";
import { CardItem, Column, Comment, Contact } from "./types";

export const EXPORT_HEADERS = [
  "Nombre",
  "Etapa",
  "Estado",
  "Contacto",
  "Puesto",
  "Correo",
  "Teléfono",
  "Fecha de creación",
  "Comentarios",
];

// El encabezado de la fecha se usa para darle formato de fecha en el Excel.
const DATE_COLUMN_HEADER = "Fecha de creación";
const CONTACT_NAME_INDEX = 3;
const CONTACT_EMAIL_INDEX = 5;
const COMMENTS_COLUMN_INDEX = EXPORT_HEADERS.length - 1;

function formatExportDate(iso: string) {
  return new Date(iso).toLocaleDateString("es", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function formatContactPhone(contact: Contact) {
  if (!contact.phone) return "";
  return contact.countryCode ? `${contact.countryCode} ${contact.phone}` : contact.phone;
}

// 5.2.3: en el Excel, los contactos y las notas múltiples van en una sola
// celda separados por ";" (el mismo formato que acepta la importación).
// Las celdas sin dato quedan VACÍAS (QA 3.7), no con el texto "null". Las
// posiciones de varios contactos se conservan con separadores aunque algún
// valor intermedio esté vacío; la importación trata cada hueco como null.
const EXCEL_SEPARATOR = "; ";

// El ";" es el separador, así que dentro de un valor se cambia por ",".
function sanitizeForExcel(value: string) {
  return value.replace(/;/g, ",").trim();
}

function formatContactsFieldForExcel(contacts: Contact[], pick: (contact: Contact) => string) {
  if (contacts.length === 0) return "";
  const values = contacts.map((contact) => sanitizeForExcel(pick(contact) ?? ""));
  // Todos vacíos => celda vacía. Si hay al menos un valor, se conservan las
  // posiciones (los huecos quedan entre separadores).
  if (values.every((value) => !value)) return "";
  return values.join(EXCEL_SEPARATOR);
}

function formatCommentsForExcel(comments: Comment[]) {
  const notes = comments.map((comment) => sanitizeForExcel(comment.text)).filter(Boolean);
  return notes.length > 0 ? notes.join(EXCEL_SEPARATOR) : "";
}

// Une el mismo campo de todos los contactos de la tarjeta en una sola celda,
// una línea por contacto (se combina con "wrapText"/"linebreak" al exportar).
function formatContactsField(contacts: Contact[], pick: (contact: Contact) => string) {
  return contacts
    .map((contact) => pick(contact) ?? "")
    .map((value) => value.trim())
    .filter(Boolean)
    .join("\n");
}

function formatComments(comments: Comment[]) {
  if (comments.length === 0) return "Sin comentarios";
  return comments
    .map((comment) => `[${formatExportDate(comment.createdAt)}] ${comment.text}`)
    .join("\n");
}

export function cardsToExportRows(
  cards: CardItem[],
  columns: Column[],
  format: "pdf" | "excel" = "pdf"
): (string | number | Date)[][] {
  const stageLabel = new Map(columns.map((column) => [column.id, column.label]));
  return cards.map((card) => {
    const contacts = getCardContacts(card);
    const statusLabel = getStatusConfig(card.status)?.label ?? null;
    if (format === "excel") {
      return [
        card.name,
        stageLabel.get(card.columnId) ?? card.columnId,
        statusLabel ?? "",
        formatContactsFieldForExcel(contacts, (c) => c.name ?? ""),
        formatContactsFieldForExcel(contacts, (c) => c.role ?? ""),
        formatContactsFieldForExcel(contacts, (c) => c.email ?? ""),
        formatContactsFieldForExcel(contacts, formatContactPhone),
        // Fecha real (no texto): Excel la muestra con formato y la importación
        // recupera la fecha/hora original con precisión completa.
        new Date(card.createdAt),
        formatCommentsForExcel(card.comments),
      ];
    }
    return [
      card.name,
      stageLabel.get(card.columnId) ?? card.columnId,
      statusLabel ?? "",
      formatContactsField(contacts, (c) => c.name ?? ""),
      formatContactsField(contacts, (c) => c.role ?? ""),
      formatContactsField(contacts, (c) => c.email ?? ""),
      formatContactsField(contacts, formatContactPhone),
      formatExportDate(card.createdAt),
      formatComments(card.comments),
    ];
  });
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export async function exportRowsToPdf({
  title,
  headers,
  rows,
  filename,
}: {
  title: string;
  headers: string[];
  rows: (string | number | Date)[][];
  filename: string;
}) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
  ]);

  const doc = new jsPDF({ orientation: "landscape" });
  doc.setFontSize(14);
  doc.text(title, 14, 16);
  doc.setFontSize(9);
  doc.setTextColor(120);
  doc.text(`Generado el ${new Date().toLocaleString("es")}`, 14, 22);

  autoTable(doc, {
    startY: 28,
    head: [headers],
    body: rows as (string | number)[][],
    styles: { fontSize: 8, cellPadding: 3, overflow: "linebreak", valign: "top" },
    headStyles: { fillColor: [38, 38, 38], textColor: 255 },
    alternateRowStyles: { fillColor: [245, 245, 245] },
    columnStyles: {
      [CONTACT_NAME_INDEX]: { cellWidth: 45 },
      [CONTACT_EMAIL_INDEX]: { cellWidth: 50 },
      [COMMENTS_COLUMN_INDEX]: { cellWidth: 80 },
    },
  });

  doc.save(filename);
}

const EXCEL_COLUMN_WIDTHS: Record<number, number> = {
  [CONTACT_NAME_INDEX]: 28,
  [CONTACT_EMAIL_INDEX]: 30,
  [COMMENTS_COLUMN_INDEX]: 50,
};

export async function exportSheetsToExcel({
  sheets,
  filename,
}: {
  sheets: { name: string; headers: string[]; rows: (string | number | Date)[][] }[];
  filename: string;
}) {
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Deinsa CRM";
  workbook.created = new Date();

  for (const sheet of sheets) {
    const worksheet = workbook.addWorksheet(sheet.name);
    worksheet.columns = sheet.headers.map((header, index) => ({
      header,
      width: EXCEL_COLUMN_WIDTHS[index] ?? 22,
    }));
    worksheet.addRows(sheet.rows);
    worksheet.getRow(1).font = { bold: true };
    worksheet.columns.forEach((column) => {
      column.alignment = { wrapText: true, vertical: "top" };
    });
    // Formato de fecha para la columna "Fecha de creación" (se guarda como
    // valor de fecha, no texto, para que la importación recupere la original).
    const dateCol = sheet.headers.indexOf(DATE_COLUMN_HEADER);
    if (dateCol >= 0) {
      worksheet.getColumn(dateCol + 1).numFmt = "dd/mm/yyyy hh:mm";
    }
  }

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  downloadBlob(blob, filename);
}
