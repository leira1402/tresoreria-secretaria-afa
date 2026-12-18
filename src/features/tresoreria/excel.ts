// All spreadsheet work runs in the browser: ExcelJS is loaded on demand and files never leave the tab.
import type * as ExcelNS from "exceljs";

import { formatDate, normalize, parseAmountText } from "./matching";
import { SAMPLE_MOVEMENTS, SAMPLE_STUDENTS } from "./sample-data";
import {
  CATEGORY_LABELS,
  type Movement,
  type ReceiptView,
  type ResolvedMovement,
  type Student,
  type Totals,
} from "./types";

export class ImportError extends Error {
  details: string[];
  constructor(message: string, details: string[] = []) {
    super(message);
    this.name = "ImportError";
    this.details = details;
  }
}

async function loadExcel(): Promise<typeof ExcelNS> {
  const mod = (await import("exceljs")) as typeof ExcelNS & { default?: typeof ExcelNS };
  return mod.default ?? mod;
}

type Primitive = string | number | Date | null;

function toPrimitive(value: unknown): Primitive {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value;
  if (typeof value === "number") return value;
  if (typeof value === "string") return value.trim() === "" ? null : value.trim();
  if (typeof value === "boolean") return String(value);
  if (typeof value === "object") {
    const v = value as { richText?: { text?: string }[]; result?: unknown; text?: unknown };
    if (Array.isArray(v.richText)) return toPrimitive(v.richText.map((r) => r.text ?? "").join(""));
    if ("result" in v) return toPrimitive(v.result);
    if ("text" in v) return toPrimitive(v.text);
  }
  return null;
}

interface SheetData {
  headerRow: number;
  headers: string[];
  rows: { rowNumber: number; cells: Primitive[] }[];
}

async function readFirstSheet(data: ArrayBuffer): Promise<SheetData> {
  const ExcelJS = await loadExcel();
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(data);
  } catch {
    throw new ImportError("No s'ha pogut llegir el fitxer. Ha de ser un Excel en format .xlsx.");
  }
  const ws = wb.worksheets[0];
  if (!ws) throw new ImportError("El fitxer no conté cap full.");
  const all: { rowNumber: number; cells: Primitive[] }[] = [];
  ws.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    const cells: Primitive[] = [];
    for (let c = 1; c <= ws.columnCount; c++) cells.push(toPrimitive(row.getCell(c).value));
    if (cells.some((v) => v !== null)) all.push({ rowNumber, cells });
  });
  const header = all[0];
  if (!header) throw new ImportError("El fitxer és buit: no hi ha cap fila amb dades.");
  return {
    headerRow: header.rowNumber,
    headers: header.cells.map((c) => (c === null ? "" : c instanceof Date ? "" : String(c))),
    rows: all.slice(1),
  };
}

function findColumns<K extends string>(
  headers: string[],
  aliases: Record<K, string[]>,
  required: NoInfer<K>[],
  labels: Record<K, string>,
): Record<K, number> {
  const normalized = headers.map((h) => normalize(h));
  const found = {} as Record<K, number>;
  for (const key of Object.keys(aliases) as K[]) {
    found[key] = normalized.findIndex((h) => h !== "" && aliases[key].includes(h));
  }
  const missing = required.filter((k) => found[k] < 0);
  if (missing.length > 0) {
    const names = missing.map((k) => `«${labels[k]}»`).join(", ");
    const present = headers.filter((h) => h.trim() !== "").map((h) => `«${h}»`);
    throw new ImportError(
      `${missing.length === 1 ? "Falta la columna" : "Falten les columnes"} ${names}. No s'ha importat res d'aquest fitxer.`,
      [
        `Columnes trobades a la primera fila: ${present.length > 0 ? present.join(", ") : "cap"}.`,
        "Posa els noms de columna a la primera fila i torna a carregar el fitxer.",
      ],
    );
  }
  return found;
}

function toIsoDate(value: Primitive): string | null {
  const build = (y: number, m: number, d: number) => {
    const date = new Date(Date.UTC(y, m - 1, d));
    if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
    return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  };
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return build(value.getUTCFullYear(), value.getUTCMonth() + 1, value.getUTCDate());
  }
  if (typeof value === "number") {
    if (value < 20000 || value > 80000) return null;
    const date = new Date(Math.round((value - 25569) * 86400000));
    return build(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
  }
  if (typeof value === "string") {
    const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(value);
    if (iso) return build(Number(iso[1]), Number(iso[2]), Number(iso[3]));
    const eu = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(value);
    if (eu) {
      const year = Number(eu[3]);
      return build(year < 100 ? 2000 + year : year, Number(eu[2]), Number(eu[1]));
    }
  }
  return null;
}

function toCents(value: Primitive): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? Math.round(value * 100) : null;
  if (typeof value === "string") return parseAmountText(value);
  return null;
}

function asText(value: Primitive | undefined): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return formatDate(value.toISOString().slice(0, 10));
  return String(value).trim();
}

function rowErrors(errors: string[]): ImportError {
  const shown = errors.slice(0, 8);
  if (errors.length > shown.length) shown.push(`… i ${errors.length - shown.length} files més.`);
  return new ImportError(
    "Hi ha files que no es poden llegir. No s'ha importat res d'aquest fitxer; corregeix-les i torna-ho a provar.",
    shown,
  );
}

export async function parseMovements(
  data: ArrayBuffer,
  fileName: string,
  idPrefix: string,
): Promise<Movement[]> {
  const sheet = await readFirstSheet(data);
  const cols = findColumns(
    sheet.headers,
    {
      date: ["data", "data operacio", "data moviment", "data valor", "fecha"],
      concept: ["concepte", "concepte original", "concepto", "descripcio", "descripcion"],
      amount: ["import", "importe", "quantitat", "import eur"],
      payer: ["ordenant", "nom de qui paga", "qui paga", "pagador", "nom ordenant", "nom pagador"],
    },
    ["date", "concept", "amount"],
    { date: "Data", concept: "Concepte", amount: "Import", payer: "Ordenant" },
  );
  const errors: string[] = [];
  const movements: Movement[] = [];
  for (const row of sheet.rows) {
    const date = toIsoDate(row.cells[cols.date] ?? null);
    const amountCents = toCents(row.cells[cols.amount] ?? null);
    const concept = asText(row.cells[cols.concept]);
    if (date === null) errors.push(`Fila ${row.rowNumber}: la data no és vàlida.`);
    if (amountCents === null) errors.push(`Fila ${row.rowNumber}: l'import no és un nombre.`);
    if (date === null || amountCents === null) continue;
    const payer = cols.payer >= 0 ? asText(row.cells[cols.payer]) : "";
    movements.push({
      id: `${idPrefix}-${row.rowNumber}`,
      fileName,
      row: row.rowNumber,
      date,
      concept,
      amountCents,
      payer: payer === "" ? null : payer,
    });
  }
  if (errors.length > 0) throw rowErrors(errors);
  if (movements.length === 0) throw new ImportError("El fitxer no conté cap moviment sota la fila de títols.");
  return movements;
}

export async function parseStudents(data: ArrayBuffer): Promise<Student[]> {
  const sheet = await readFirstSheet(data);
  const cols = findColumns(
    sheet.headers,
    {
      name: ["alumne", "alumna", "nom", "nom alumne", "nom de l alumne", "nom i cognoms", "alumne a"],
      course: ["curs", "curso", "classe", "grup"],
    },
    ["name", "course"],
    { name: "Alumne", course: "Curs" },
  );
  const errors: string[] = [];
  const students: Student[] = [];
  const seen = new Map<string, number>();
  for (const row of sheet.rows) {
    const name = asText(row.cells[cols.name]);
    const course = asText(row.cells[cols.course]);
    if (name === "") errors.push(`Fila ${row.rowNumber}: falta el nom de l'alumne.`);
    if (course === "") errors.push(`Fila ${row.rowNumber}: falta el curs.`);
    if (name === "" || course === "") continue;
    const key = `${normalize(name)}|${normalize(course)}`;
    const n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    students.push({ id: n === 0 ? key : `${key}#${n + 1}`, name, course });
  }
  if (errors.length > 0) throw rowErrors(errors);
  if (students.length === 0) throw new ImportError("El fitxer no conté cap inscripció sota la fila de títols.");
  return students;
}

const MONEY_FORMAT = "#,##0.00";
const DATE_FORMAT = "dd/mm/yyyy";

function styleHeader(row: ExcelNS.Row) {
  row.font = { bold: true };
  row.eachCell((cell) => {
    cell.border = { bottom: { style: "thin" } };
  });
}

function isoToDate(iso: string): Date {
  return new Date(`${iso}T00:00:00.000Z`);
}

async function write(wb: ExcelNS.Workbook): Promise<ArrayBuffer> {
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}

export async function buildSampleMovements(): Promise<ArrayBuffer> {
  const ExcelJS = await loadExcel();
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Moviments");
  ws.columns = [{ width: 12 }, { width: 58 }, { width: 12 }, { width: 28 }];
  styleHeader(ws.addRow(["Data", "Concepte", "Import", "Ordenant"]));
  for (const m of SAMPLE_MOVEMENTS) {
    const row = ws.addRow([isoToDate(m.date), m.concept, m.amount, m.payer === "" ? null : m.payer]);
    row.getCell(1).numFmt = DATE_FORMAT;
    row.getCell(3).numFmt = MONEY_FORMAT;
  }
  return write(wb);
}

export async function buildSampleStudents(): Promise<ArrayBuffer> {
  const ExcelJS = await loadExcel();
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Inscripcions AFA");
  ws.columns = [{ width: 30 }, { width: 10 }];
  styleHeader(ws.addRow(["Alumne", "Curs"]));
  for (const s of SAMPLE_STUDENTS) ws.addRow([s.name, s.course]);
  return write(wb);
}

/** Receipts and undone automatic confirmations, exported next to the movements for traceability. */
export interface ExportTrace {
  receipts: ReceiptView[];
  undoneIds: string[];
}

export async function buildExport(
  resolved: ResolvedMovement[],
  totals: Totals,
  trace: ExportTrace = { receipts: [], undoneIds: [] },
): Promise<ArrayBuffer> {
  const ExcelJS = await loadExcel();
  const wb = new ExcelJS.Workbook();

  const ws = wb.addWorksheet("Moviments");
  ws.columns = [
    { width: 12 },
    { width: 58 },
    { width: 32 },
    { width: 44 },
    { width: 28 },
    { width: 10 },
    { width: 14 },
    { width: 14 },
  ];
  styleHeader(
    ws.addRow([
      "Data",
      "Concepte original",
      "Categoria",
      "Estat de revisió",
      "Alumne",
      "Curs",
      "Ingressos",
      "Despeses",
    ]),
  );
  for (const r of resolved) {
    const m = r.movement;
    // A joint income stays one row with its whole amount; its two students share the cells.
    const feeStudents =
      r.confirmed && r.effectiveCategory === "quotes"
        ? r.split
          ? r.assignments.map((a) => a.student)
          : r.student
            ? [r.student]
            : []
        : [];
    const row = ws.addRow([
      isoToDate(m.date),
      m.concept,
      CATEGORY_LABELS[r.effectiveCategory],
      r.status,
      feeStudents.length > 0 ? feeStudents.map((s) => s.name).join(" + ") : null,
      feeStudents.length > 0 ? feeStudents.map((s) => s.course).join(" + ") : null,
      m.amountCents >= 0 ? m.amountCents / 100 : null,
      m.amountCents < 0 ? -m.amountCents / 100 : null,
    ]);
    row.getCell(1).numFmt = DATE_FORMAT;
    row.getCell(7).numFmt = MONEY_FORMAT;
    row.getCell(8).numFmt = MONEY_FORMAT;
  }
  const totalRow = ws.addRow([
    null,
    `TOTAL (${totals.count} moviments)`,
    null,
    null,
    null,
    null,
    totals.incomeCents / 100,
    totals.expenseCents / 100,
  ]);
  totalRow.font = { bold: true };
  totalRow.getCell(7).numFmt = MONEY_FORMAT;
  totalRow.getCell(8).numFmt = MONEY_FORMAT;

  const ts = wb.addWorksheet("Totals per categoria");
  ts.columns = [{ width: 36 }, { width: 12 }, { width: 14 }, { width: 14 }, { width: 14 }];
  styleHeader(ts.addRow(["Categoria", "Moviments", "Ingressos", "Despeses", "Saldo"]));
  const money = (row: ExcelNS.Row) => {
    for (const c of [3, 4, 5]) row.getCell(c).numFmt = MONEY_FORMAT;
  };
  for (const c of totals.byCategory) {
    money(
      ts.addRow([
        CATEGORY_LABELS[c.category],
        c.count,
        c.incomeCents / 100,
        c.expenseCents / 100,
        (c.incomeCents - c.expenseCents) / 100,
      ]),
    );
  }
  const sum = ts.addRow([
    "TOTAL",
    totals.count,
    totals.incomeCents / 100,
    totals.expenseCents / 100,
    (totals.incomeCents - totals.expenseCents) / 100,
  ]);
  sum.font = { bold: true };
  money(sum);
  ts.addRow([]);
  money(
    ts.addRow([
      "Moviments importats (comprovació)",
      totals.importedCount,
      totals.importedIncomeCents / 100,
      totals.importedExpenseCents / 100,
      (totals.importedIncomeCents - totals.importedExpenseCents) / 100,
    ]),
  );
  ts.addRow(["Els totals quadren amb els moviments importats", totals.balanced ? "Sí" : "No"]);

  // Informative sheets. None of them adds to the totals above.
  const js = wb.addWorksheet("Assignacions conjuntes");
  js.columns = [
    { width: 12 },
    { width: 58 },
    { width: 20 },
    { width: 28 },
    { width: 10 },
    { width: 22 },
    { width: 22 },
  ];
  // Receipts the treasurer linked by hand, by movement and student.
  const linkedReceipt = new Map<string, { id: string; shared: boolean; amountCents: number }>();
  for (const v of trace.receipts) {
    if (!v.linked) continue;
    for (const fee of v.linked.fees) {
      linkedReceipt.set(`${v.linked.movement.id}|${fee.student.id}`, {
        id: v.linked.receiptId,
        shared: v.linked.shared,
        amountCents: v.result.receipt.amountCents,
      });
    }
  }
  const eurosText = (cents: number) => `${(cents / 100).toFixed(2).replace(".", ",")} €`;
  let anyShared = false;
  styleHeader(
    js.addRow([
      "Data",
      "Concepte original",
      "Import del moviment",
      "Alumne",
      "Curs",
      "Quota assignada (informativa)",
      "Justificant vinculat",
    ]),
  );
  for (const r of resolved) {
    if (!r.confirmed || !r.split) continue;
    for (const a of r.assignments) {
      const link = linkedReceipt.get(`${r.movement.id}|${a.student.id}`);
      if (link?.shared) anyShared = true;
      const row = js.addRow([
        isoToDate(r.movement.date),
        r.movement.concept,
        r.movement.amountCents / 100,
        a.student.name,
        a.student.course,
        a.amountCents / 100,
        link ? (link.shared ? `${link.id} · Justificant compartit` : link.id) : null,
      ]);
      row.getCell(1).numFmt = DATE_FORMAT;
      row.getCell(3).numFmt = MONEY_FORMAT;
      row.getCell(6).numFmt = MONEY_FORMAT;
    }
  }
  js.addRow([]);
  js.addRow([
    null,
    "Cada ingrés conjunt és un sol moviment al full «Moviments» i als totals. Aquestes quotes ja hi són incloses: no s'han de tornar a sumar.",
  ]);
  if (anyShared) {
    js.addRow([
      null,
      "«Justificant compartit»: un únic justificant acredita les dues quotes del mateix ingrés. És un sol registre al full «Justificants», amb el seu import una sola vegada.",
    ]);
  }

  const undone = new Set(trace.undoneIds);
  const tr = wb.addWorksheet("Traçabilitat");
  tr.columns = [
    { width: 12 },
    { width: 58 },
    { width: 44 },
    { width: 40 },
    { width: 12 },
    { width: 90 },
    { width: 26 },
    { width: 8 },
  ];
  styleHeader(
    tr.addRow([
      "Data",
      "Concepte original",
      "Estat de revisió",
      "Origen de la decisió",
      "Justificant",
      "Motiu",
      "Fitxer d'origen",
      "Fila",
    ]),
  );
  for (const r of resolved) {
    const wasUndone = undone.has(r.movement.id);
    let origin: string;
    let reason = r.proposal.reason;
    const linkedHere =
      r.confirmed && r.split
        ? r.assignments.flatMap((a) => {
            const link = linkedReceipt.get(`${r.movement.id}|${a.student.id}`);
            return link ? [{ ...link, name: a.student.name }] : [];
          })
        : [];
    const first = linkedHere[0];
    // One receipt on every fee of the split: written once, as shared.
    const sharedHere =
      first && first.shared && linkedHere.length > 1 && linkedHere.every((l) => l.id === first.id) ? first : null;
    if (r.auto) {
      origin = "Automàtica (triple coincidència)";
      reason = r.auto.reason;
    } else if (r.confirmed) {
      origin = wasUndone ? "Automàtica desfeta; després confirmada a mà" : "Manual (tresorera)";
      reason = r.split
        ? `Repartiment manual en dues quotes: ${r.assignments.map((a) => a.student.name).join(" + ")}. ${
            sharedHere
              ? `Justificant compartit vinculat a mà: ${sharedHere.id}, un únic justificant de ${eurosText(sharedHere.amountCents)} que acredita les dues quotes (${linkedHere.map((l) => l.name).join(" i ")}). És un sol justificant i un sol moviment: cap import es compta dues vegades.`
              : linkedHere.length > 0
              ? `Justificants vinculats a mà: ${linkedHere.map((l) => `${l.id} (${l.name})`).join(", ")}.`
              : "Cap justificant vinculat."
          }`
        : "Confirmat a mà per la tresorera.";
    } else if (wasUndone) {
      origin = "Automàtica desfeta per la tresorera: a revisió";
    } else if (r.effectiveCategory !== "pendent") {
      origin = "Regla de categoria";
    } else {
      origin = "Pendent de revisió";
    }
    const row = tr.addRow([
      isoToDate(r.movement.date),
      r.movement.concept,
      r.status,
      origin,
      r.auto?.receiptId ??
        (sharedHere
          ? `${sharedHere.id} (justificant compartit)`
          : linkedHere.length > 0
            ? linkedHere.map((l) => l.id).join(", ")
            : null),
      reason,
      r.movement.fileName,
      r.movement.row,
    ]);
    row.getCell(1).numFmt = DATE_FORMAT;
  }

  const receiptSheet = (name: string, views: ReceiptView[]) => {
    const rs = wb.addWorksheet(name);
    rs.columns = [
      { width: 10 },
      { width: 28 },
      { width: 10 },
      { width: 12 },
      { width: 12 },
      { width: 22 },
      { width: 44 },
      { width: 90 },
      { width: 58 },
    ];
    styleHeader(
      rs.addRow([
        "ID",
        "Nom complet",
        "Curs",
        "Import del justificant",
        "Data",
        "Referència",
        "Estat del justificant",
        "Motiu",
        "Ingrés relacionat",
      ]),
    );
    for (const v of views) {
      const { receipt } = v.result;
      const movement = v.linked?.movement ?? v.result.movement;
      const row = rs.addRow([
        receipt.id,
        receipt.fullName,
        receipt.course === "" ? null : receipt.course,
        receipt.amountCents / 100,
        isoToDate(receipt.date),
        receipt.reference,
        v.label,
        v.reason,
        movement ? `${formatDate(movement.date)} · ${movement.concept}` : null,
      ]);
      row.getCell(4).numFmt = MONEY_FORMAT;
      row.getCell(5).numFmt = DATE_FORMAT;
    }
  };
  // A manually reconciled receipt always goes with the main list, whatever it was before.
  const byStatus = (wanted: string[]) =>
    trace.receipts.filter((v) => wanted.includes(v.linked ? "conciliat_manual" : v.result.status));
  receiptSheet("Justificants", byStatus(["coincidencia", "per_revisar", "conciliat_manual"]));
  receiptSheet("Justificants sense ingrés", byStatus(["sense_ingres"]));
  receiptSheet("Justificants sense identificar", byStatus(["sense_identificar"]));

  // Current confirmed fees only: receipts and pending/undone decisions never add members.
  const members = wb.addWorksheet("Famílies sòcies");
  members.columns = [{ width: 30 }, { width: 10 }, { width: 16 }];
  styleHeader(members.addRow(["Alumne", "Curs", "Quota pagada"]));
  const seenStudents = new Set<string>();
  for (const r of resolved) {
    if (!r.confirmed || r.effectiveCategory !== "quotes") continue;
    const fees = r.split
      ? r.assignments
      : r.student
        ? [{ student: r.student, amountCents: r.movement.amountCents }]
        : [];
    for (const { student, amountCents } of fees) {
      if (seenStudents.has(student.id)) continue;
      seenStudents.add(student.id);
      const row = members.addRow([student.name, student.course, amountCents / 100]);
      row.getCell(3).numFmt = MONEY_FORMAT;
    }
  }

  return write(wb);
}
