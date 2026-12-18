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

/** One fee inside a joint income that the treasurer splits by hand. */
export interface SplitPart {
  studentId: string | null;
  amountCents: number;
  /** Receipt the treasurer explicitly linked to this fee. Lives and dies with the split. */
  receiptId?: string | null;
}

/** Set only on confirmations made by a sync, so they can be told apart and undone. */
export interface AutoInfo {
  receiptId: string;
  reason: string;
}

export interface Decision {
  category: CategoryId;
  studentId: string | null;
  confirmed: boolean;
  /** Manual split of one joint income into fees. The movement itself stays whole. */
  split?: SplitPart[];
  auto?: AutoInfo;
}

export interface Assignment {
  student: Student;
  amountCents: number;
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
  /** Manual split being edited or confirmed, if any. */
  split: SplitPart[] | null;
  splitError: string | null;
  /** Students of the split with their part. Informative: the amount is counted once, in the movement. */
  assignments: Assignment[];
  auto: AutoInfo | null;
  /** Why a fee cannot be confirmed even though a student is chosen. */
  blockReason: string | null;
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
  /**
   * Set only on a single receipt that states it pays for several students (a joint payment).
   * It never reconciles on its own: the treasurer links it by hand as a shared receipt.
   */
  covers?: { fullName: string; course: string }[];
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

/** Whether a receipt gives an unambiguous triple match (student, income, receipt) or why it does not. */
export type AutoPlan =
  | { eligible: true; movementId: string; studentId: string; reason: string }
  | { eligible: false; reason: string };

/** Movements a sync must leave alone: an undone automatic confirmation or a manual decision. */
export type AutoBlock = "desfet" | "manual";

export type ReceiptOutcome =
  | "confirmat_auto"
  | "conciliat_manual"
  | "desfet"
  | "manual"
  | "triple_pendent"
  | "revisio";

/**
 * A receipt the treasurer linked by hand inside a confirmed joint income: to one fee, or, when
 * `shared`, one single receipt for the whole income that vouches for every fee of the split.
 */
export interface ManualLink {
  receiptId: string;
  movement: Movement;
  fees: Assignment[];
  shared: boolean;
}

export type ReceiptFilter = "tots" | ReceiptStatus | "conciliat_manual" | "confirmat_auto";

export const RECEIPT_FILTERS: ReceiptFilter[] = [
  "tots",
  "coincidencia",
  "sense_ingres",
  "per_revisar",
  "sense_identificar",
  "conciliat_manual",
  "confirmat_auto",
];

export interface ReceiptView {
  result: ReceiptResult;
  /** Only set for receipts that line up with a single student and a single income. */
  outcome: ReceiptOutcome | null;
  label: string;
  reason: string;
  /** Set only when the receipt is manually reconciled with one fee of a joint income. */
  linked?: ManualLink;
}
