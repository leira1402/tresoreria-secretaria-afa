export type CategoryId = "quotes" | "altres_ingressos" | "comissions" | "altres_despeses" | "pendent";

export const CATEGORY_LABELS: Record<CategoryId, string> = {
  quotes: "Quotes AFA",
  altres_ingressos: "Altres ingressos",
  comissions: "Comissions o manteniment bancari",
  altres_despeses: "Altres despeses",
  pendent: "Pendents de revisar",
};

export const CATEGORY_ORDER: CategoryId[] = [
  "quotes",
  "altres_ingressos",
  "comissions",
  "altres_despeses",
  "pendent",
];

export type MatchLevel = "clara" | "dubtosa" | "sense";

export const MATCH_LABELS: Record<MatchLevel, string> = {
  clara: "Coincidència clara",
  dubtosa: "Coincidència dubtosa",
  sense: "Sense identificar",
};

export interface Movement {
  id: string;
  fileName: string;
  row: number;
  /** ISO yyyy-mm-dd */
  date: string;
  concept: string;
  amountCents: number;
  payer: string | null;
}

export interface Student {
  id: string;
  name: string;
  course: string;
}

export interface Proposal {
  category: CategoryId;
  /** Only set when the movement could be a fee (income equal to the fee amount). */
  match: MatchLevel | null;
  studentId: string | null;
  candidateIds: string[];
  reason: string;
  duplicate: boolean;
  /** Incomes and possible duplicates never count until the treasurer confirms them. */
  needsConfirmation: boolean;
}

export interface Decision {
  category: CategoryId;
  studentId: string | null;
  confirmed: boolean;
}

export interface ResolvedMovement {
  movement: Movement;
  proposal: Proposal;
  /** Category currently selected in the review (proposal or treasurer's choice). */
  category: CategoryId;
  studentId: string | null;
  student: Student | null;
  confirmed: boolean;
  canConfirm: boolean;
  /** Category the movement counts under in totals and export. */
  effectiveCategory: CategoryId;
  status: string;
}

export interface CategoryTotal {
  category: CategoryId;
  count: number;
  incomeCents: number;
  expenseCents: number;
}

export interface Totals {
  byCategory: CategoryTotal[];
  count: number;
  incomeCents: number;
  expenseCents: number;
  importedCount: number;
  importedIncomeCents: number;
  importedExpenseCents: number;
  balanced: boolean;
}

/** A simulated, already structured payment receipt. Kept in memory only. */
export interface Receipt {
  id: string;
  fullName: string;
  course: string;
  amountCents: number;
  /** ISO yyyy-mm-dd */
  date: string;
  reference: string | null;
}

export type ReceiptStatus = "coincidencia" | "sense_ingres" | "per_revisar" | "sense_identificar";

export const RECEIPT_STATUS_LABELS: Record<ReceiptStatus, string> = {
  coincidencia: "Coincideix amb un únic alumne i un únic ingrés",
  sense_ingres: "Alumne identificat, sense ingrés al fitxer carregat",
  per_revisar: "Per revisar",
  sense_identificar: "Justificant sense identificar",
};

export const RECEIPT_STATUS_ORDER: ReceiptStatus[] = [
  "coincidencia",
  "sense_ingres",
  "per_revisar",
  "sense_identificar",
];

/** Informative only: a receipt status never confirms, splits or changes any movement. */
export interface ReceiptResult {
  receipt: Receipt;
  status: ReceiptStatus;
  reason: string;
  student: Student | null;
  /** The single income it lines up with, when there is exactly one. */
  movement: Movement | null;
  duplicate: boolean;
}
