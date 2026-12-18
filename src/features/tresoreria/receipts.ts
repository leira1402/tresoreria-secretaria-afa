// Pure rules for the simulated receipts. reconcileReceipts only reports a status. A sync may
// then confirm an income on its own, reversibly, only on an unambiguous triple match; it never
// splits an income or changes a movement or a total amount.
import { courseMatcher, nameTokens, normalize } from "./matching";
import { SAMPLE_RECEIPTS } from "./sample-data";
import {
  RECEIPT_STATUS_LABELS,
  type AutoBlock,
  type AutoPlan,
  type Assignment,
  type Decision,
  type ManualLink,
  type Movement,
  type Proposal,
  type Receipt,
  type ReceiptResult,
  type ReceiptFilter,
  type ReceiptView,
  type ResolvedMovement,
  type SplitPart,
  type Student,
} from "./types";

export function buildSampleReceipts(): Receipt[] {
  return SAMPLE_RECEIPTS.map((r) => ({
    id: r.id,
    fullName: r.fullName,
    course: r.course,
    amountCents: Math.round(r.amount * 100),
    date: r.date,
    reference: r.reference ?? null,
    ...(r.covers ? { covers: r.covers.map((p) => ({ ...p })) } : {}),
  }));
}

/** Adds only receipts whose ID is not there yet, so repeating a sync never duplicates anything. */
export function mergeReceipts(
  current: Receipt[],
  incoming: Receipt[],
): { receipts: Receipt[]; added: number } {
  const seen = new Set(current.map((r) => r.id));
  const receipts = [...current];
  for (const r of incoming) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    receipts.push(r);
  }
  return { receipts, added: receipts.length - current.length };
}

const euros = (cents: number) => `${(cents / 100).toFixed(2).replace(".", ",")} €`;

function receiptKey(r: Receipt): string {
  return `${normalize(r.fullName)}|${normalize(r.course)}|${r.amountCents}|${r.date}`;
}

interface Profile {
  student: Student;
  tokens: string[];
  fullName: string;
  matchesCourse: (text: string) => boolean;
}

/** A concept names a student when it holds the given name and at least one more name word. */
function names(words: Set<string>, tokens: string[]): boolean {
  const first = tokens[0];
  if (first === undefined || !words.has(first)) return false;
  return tokens.filter((t) => words.has(t)).length >= 2;
}

export function reconcileReceipts(
  receipts: Receipt[],
  students: Student[],
  movements: Movement[],
): ReceiptResult[] {
  const profiles: Profile[] = students.map((student) => ({
    student,
    tokens: nameTokens(student.name),
    fullName: normalize(student.name),
    matchesCourse: courseMatcher(student.course),
  }));
  const incomes = movements
    .filter((m) => m.amountCents > 0)
    .map((movement) => {
      const words = new Set(normalize(movement.concept).split(" "));
      return { movement, named: profiles.filter((p) => names(words, p.tokens)) };
    });

  const keyCounts = new Map<string, number>();
  for (const r of receipts) keyCounts.set(receiptKey(r), (keyCounts.get(receiptKey(r)) ?? 0) + 1);

  return receipts.map((receipt): ReceiptResult => {
    const duplicate = (keyCounts.get(receiptKey(receipt)) ?? 0) > 1;
    const base = { receipt, duplicate, student: null, movement: null };
    const dupNote = duplicate ? " A més, hi ha un altre justificant igual." : "";
    const name = normalize(receipt.fullName);
    const course = normalize(receipt.course);

    // One receipt for several students is never matched to anyone or anything on its own.
    if (receipt.covers && receipt.covers.length > 1) {
      return {
        ...base,
        status: "per_revisar",
        reason: `Justificant únic de ${euros(receipt.amountCents)} per a ${receipt.covers.length} alumnes (${receipt.covers
          .map((p) => `${p.fullName}, ${p.course}`)
          .join("; ")}). No es concilia sol: només la tresorera el pot vincular, com a «Justificant compartit», en repartir a mà l'ingrés conjunt que hi correspon.${dupNote}`,
      };
    }

    if (profiles.length === 0) {
      return {
        ...base,
        status: "sense_identificar",
        reason: `Encara no hi ha inscripcions carregades.${dupNote}`,
      };
    }

    const exact = profiles.filter((p) => p.fullName === name);
    const exactWithCourse = exact.filter((p) => p.matchesCourse(course));
    const identified =
      exactWithCourse.length === 1 ? exactWithCourse[0] : undefined;

    if (!identified) {
      if (exact.length > 0) {
        return {
          ...base,
          status: "per_revisar",
          reason:
            exact.length > 1
              ? "Hi ha més d'un alumne amb aquest nom i el curs no els distingeix."
              : "El nom coincideix amb un alumne, però el curs del justificant no és el de la inscripció.",
        };
      }
      const words = new Set(name.split(" "));
      const partial = profiles.filter((p) => p.tokens.some((t) => words.has(t)));
      if (partial.length > 0) {
        return {
          ...base,
          status: "per_revisar",
          reason: `El nom només coincideix en part. Podria ser: ${partial
            .map((p) => `${p.student.name} (${p.student.course})`)
            .join(", ")}.`,
        };
      }
      return {
        ...base,
        status: "sense_identificar",
        reason: `Cap alumne de les inscripcions té aquest nom.${dupNote}`,
      };
    }

    const student = identified.student;
    if (duplicate) {
      return {
        ...base,
        student,
        status: "per_revisar",
        reason:
          "Possible justificant duplicat: n'hi ha un altre amb el mateix alumne, curs, import i data. No se n'ha eliminat cap.",
      };
    }

    const mine = incomes.filter((i) => i.named.some((p) => p.student.id === student.id));
    if (mine.length === 0) {
      return {
        ...base,
        student,
        status: "sense_ingres",
        reason:
          movements.length === 0
            ? "Encara no hi ha moviments carregats."
            : "Cap ingrés del fitxer carregat anomena aquest alumne.",
      };
    }
    if (mine.length > 1) {
      return {
        ...base,
        student,
        status: "per_revisar",
        reason: `Hi ha ${mine.length} ingressos que anomenen aquest alumne (possible duplicat): cal triar-ne un a mà.`,
      };
    }
    const only = mine[0];
    if (!only) return { ...base, student, status: "per_revisar", reason: "" };
    const movement = only.movement;
    if (only.named.length > 1) {
      return {
        ...base,
        student,
        movement,
        status: "per_revisar",
        reason: `Un únic ingrés de ${euros(movement.amountCents)} anomena més d'un alumne (${only.named
          .map((p) => p.student.name)
          .join(", ")}). No es reparteix automàticament.`,
      };
    }
    if (movement.amountCents !== receipt.amountCents) {
      return {
        ...base,
        student,
        movement,
        status: "per_revisar",
        reason: `L'import del justificant (${euros(receipt.amountCents)}) no és el de l'ingrés (${euros(movement.amountCents)}).`,
      };
    }
    return {
      ...base,
      student,
      movement,
      status: "coincidencia",
      reason: "El nom i el curs identifiquen un sol alumne, i un sol ingrés amb el mateix import l'anomena.",
    };
  });
}

// ---- Phase 2: reversible automatic confirmation, only on an unambiguous triple match ----

/** How far apart the receipt date and the bank date may be and still agree. */
export const RECEIPT_DATE_TOLERANCE_DAYS = 3;

const REF_RE = /(?<![a-z0-9])ref(?:erencia)?\s*0*(\d+)(?![a-z0-9])/g;

/** Explicit reference codes such as "REF-0003". Generic text ("Quota AFA 2026-27") yields none. */
export function referenceCodes(text: string): string[] {
  return [...normalize(text).matchAll(REF_RE)].map((m) => m[1] ?? "").filter((c) => c !== "");
}

function dayDiff(a: string, b: string): number {
  return Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000;
}

/**
 * Decides, for every receipt that lines up with one student and one income, whether the three
 * sources agree without any doubt. The amount alone never qualifies: the bank concept must name
 * the student with full name and course, and every other available datum must agree.
 */
export function planAutoConfirmations(
  results: ReceiptResult[],
  students: Student[],
  proposals: Map<string, Proposal>,
  quotaCents: number | null,
): Map<string, AutoPlan> {
  const nameCounts = new Map<string, number>();
  for (const s of students) nameCounts.set(normalize(s.name), (nameCounts.get(normalize(s.name)) ?? 0) + 1);
  const perMovement = new Map<string, number>();
  const perStudent = new Map<string, number>();
  for (const r of results) {
    if (r.movement) perMovement.set(r.movement.id, (perMovement.get(r.movement.id) ?? 0) + 1);
    if (r.student) perStudent.set(r.student.id, (perStudent.get(r.student.id) ?? 0) + 1);
  }

  const plans = new Map<string, AutoPlan>();
  for (const r of results) {
    const { receipt, student, movement } = r;
    if (r.status !== "coincidencia" || !student || !movement) continue;
    const proposal = proposals.get(movement.id);
    const words = new Set(normalize(movement.concept).split(" "));
    const receiptRefs = receipt.reference ? referenceCodes(receipt.reference) : [];
    const bankRefs = referenceCodes(movement.concept);
    const sameRefs =
      receiptRefs.every((c) => bankRefs.includes(c)) && bankRefs.every((c) => receiptRefs.includes(c));

    let fail: string | null = null;
    if (quotaCents === null) {
      fail = "Cal indicar l'import de la quota per poder validar cap ingrés.";
    } else if ((nameCounts.get(normalize(student.name)) ?? 0) > 1) {
      fail = "Hi ha més d'un alumne amb aquest nom (homònim).";
    } else if ((perStudent.get(student.id) ?? 0) > 1) {
      fail = "Hi ha més d'un justificant per a aquest alumne.";
    } else if ((perMovement.get(movement.id) ?? 0) > 1) {
      fail = "Més d'un justificant apunta al mateix ingrés.";
    } else if (receipt.amountCents !== quotaCents || movement.amountCents !== quotaCents) {
      fail = `L'import no és el d'una quota (${euros(quotaCents)}).`;
    } else if (!proposal || proposal.duplicate) {
      fail = "L'ingrés és un possible duplicat.";
    } else if (
      proposal.match !== "clara" ||
      proposal.studentId !== student.id ||
      !nameTokens(student.name).every((t) => words.has(t))
    ) {
      fail = "El concepte del banc no identifica inequívocament l'alumne amb el nom complet i el curs.";
    } else if (dayDiff(receipt.date, movement.date) > RECEIPT_DATE_TOLERANCE_DAYS) {
      fail = `La data del justificant i la de l'ingrés disten més de ${RECEIPT_DATE_TOLERANCE_DAYS} dies.`;
    } else if (receiptRefs.length > 0 && bankRefs.length > 0 && !sameRefs) {
      fail = "La referència del justificant no és la que consta al concepte del banc.";
    }

    if (fail !== null) {
      plans.set(receipt.id, { eligible: false, reason: fail });
      continue;
    }
    const refNote = receiptRefs.length > 0 && bankRefs.length > 0 ? ", data i referència" : " i data";
    plans.set(receipt.id, {
      eligible: true,
      movementId: movement.id,
      studentId: student.id,
      reason: `Triple coincidència: un sol alumne (${student.name}, ${student.course}), un sol ingrés que el concepte del banc identifica amb nom complet i curs, i un sol justificant (${receipt.id}) que hi concorda en import${refNote}.`,
    });
  }
  return plans;
}

function hasConfirmedFee(decisions: Record<string, Decision>, studentId: string, exceptId: string): boolean {
  return Object.entries(decisions).some(
    ([id, d]) =>
      id !== exceptId &&
      d.confirmed &&
      d.category === "quotes" &&
      (d.split ? d.split.some((p) => p.studentId === studentId) : d.studentId === studentId),
  );
}

/** Drops automatic confirmations whose triple match no longer holds (new files, another fee amount...). */
export function keepValidAuto(
  decisions: Record<string, Decision>,
  plans: Map<string, AutoPlan>,
): Record<string, Decision> {
  const next: Record<string, Decision> = {};
  for (const [id, d] of Object.entries(decisions)) {
    if (d.auto) {
      const plan = plans.get(d.auto.receiptId);
      if (!plan || !plan.eligible || plan.movementId !== id || plan.studentId !== d.studentId) continue;
    }
    next[id] = d;
  }
  return next;
}

/**
 * Adds the automatic confirmations of a sync. Never touches a movement that already has a decision,
 * that the treasurer has handled by hand, or whose automatic confirmation was undone this session.
 */
export function applyAutoConfirmations(
  decisions: Record<string, Decision>,
  plans: Map<string, AutoPlan>,
  blocked: Record<string, AutoBlock>,
): { decisions: Record<string, Decision>; applied: number; respected: number } {
  const next = { ...decisions };
  let applied = 0;
  let respected = 0;
  for (const [receiptId, plan] of plans) {
    if (!plan.eligible) continue;
    const existing = next[plan.movementId];
    if (existing?.auto?.receiptId === receiptId) continue;
    if (existing || blocked[plan.movementId] || hasConfirmedFee(next, plan.studentId, plan.movementId)) {
      respected += 1;
      continue;
    }
    next[plan.movementId] = {
      category: "quotes",
      studentId: plan.studentId,
      confirmed: true,
      auto: { receiptId, reason: plan.reason },
    };
    applied += 1;
  }
  return { decisions: next, applied, respected };
}

// ---- Manual reconciliation of receipts with the fees of a joint income ----

/** A receipt is spent once an automatic confirmation or another confirmed split uses it. */
function takenElsewhere(receiptId: string, resolved: ResolvedMovement[], movementId: string): boolean {
  return resolved.some(
    (r) =>
      r.movement.id !== movementId &&
      r.confirmed &&
      (r.auto?.receiptId === receiptId || (r.split ?? []).some((p) => p.receiptId === receiptId)),
  );
}

/**
 * Receipts the treasurer may link to one fee of a split: the receipt must identify that very
 * student (full name and course) for the fee amount, and must not be reconciled anywhere else.
 * Nothing is ever linked here: amount, concept or kinship alone never reconcile a receipt.
 */
export function linkableReceipts(
  results: ReceiptResult[],
  resolved: ResolvedMovement[],
  movementId: string,
  part: SplitPart,
): ReceiptResult[] {
  if (!part.studentId) return [];
  return results.filter(
    (r) =>
      r.student?.id === part.studentId &&
      r.receipt.amountCents === part.amountCents &&
      !takenElsewhere(r.receipt.id, resolved, movementId),
  );
}

/** The receipt every fee of the split points at, when the treasurer chose one shared receipt. */
export function sharedReceiptId(split: SplitPart[]): string | null {
  const id = split[0]?.receiptId;
  if (!id || split.length < 2) return null;
  return split.every((p) => p.receiptId === id) ? id : null;
}

/**
 * Why a receipt cannot vouch, alone, for every fee of a joint income; null when it can.
 * The amount is never enough: the receipt must state the very students of the split (full name
 * and course), the bank concept must name them too, and total and date must agree with the income.
 */
export function sharedReceiptProblem(result: ReceiptResult, joint: ResolvedMovement): string | null {
  const { receipt } = result;
  const people = receipt.covers ?? [];
  const parts = joint.split ?? [];
  if (people.length < 2) {
    return `El justificant ${receipt.id} és individual: no pot acreditar les dues quotes com a justificant compartit.`;
  }
  if (parts.length !== people.length || joint.assignments.length !== parts.length) {
    return "Tria un alumne per a cada quota abans de vincular un justificant compartit.";
  }
  const total = parts.reduce((a, p) => a + p.amountCents, 0);
  if (receipt.amountCents !== joint.movement.amountCents || receipt.amountCents !== total) {
    return `L'import del justificant ${receipt.id} (${euros(receipt.amountCents)}) no és el total de l'ingrés repartit (${euros(joint.movement.amountCents)}).`;
  }
  const stated = new Set<number>();
  for (const a of joint.assignments) {
    const matchesCourse = courseMatcher(a.student.course);
    const at = people.findIndex(
      (p, i) =>
        !stated.has(i) &&
        normalize(p.fullName) === normalize(a.student.name) &&
        matchesCourse(normalize(p.course)),
    );
    if (at < 0) {
      return `El justificant ${receipt.id} no anomena ${a.student.name} (${a.student.course}) amb nom complet i curs.`;
    }
    stated.add(at);
  }
  const words = new Set(normalize(joint.movement.concept).split(" "));
  const unnamed = joint.assignments.find((a) => !names(words, nameTokens(a.student.name)));
  if (unnamed) {
    return `El concepte d'aquest ingrés no anomena ${unnamed.student.name}: el justificant ${receipt.id} no correspon a aquest moviment.`;
  }
  if (dayDiff(receipt.date, joint.movement.date) > RECEIPT_DATE_TOLERANCE_DAYS) {
    return `La data del justificant ${receipt.id} i la de l'ingrés disten més de ${RECEIPT_DATE_TOLERANCE_DAYS} dies.`;
  }
  return null;
}

/**
 * Single receipts the treasurer may pick as «Justificant compartit» for a joint income.
 * Nothing is linked here, and a receipt reconciled with another income is never offered.
 */
export function shareableReceipts(
  results: ReceiptResult[],
  resolved: ResolvedMovement[],
  movementId: string,
): ReceiptResult[] {
  const joint = resolved.find((r) => r.movement.id === movementId);
  if (!joint) return [];
  return results.filter(
    (r) =>
      r.receipt.covers !== undefined &&
      sharedReceiptProblem(r, joint) === null &&
      !takenElsewhere(r.receipt.id, resolved, movementId),
  );
}

/** Why the links of a split cannot stand, or null when they can (or there are none). */
export function splitLinkError(
  results: ReceiptResult[],
  resolved: ResolvedMovement[],
  movementId: string,
  split: SplitPart[],
): string | null {
  // One receipt on every fee is only valid as an explicit shared receipt for this very income.
  const shared = sharedReceiptId(split);
  if (shared) {
    const result = results.find((r) => r.receipt.id === shared);
    const joint = resolved.find((r) => r.movement.id === movementId);
    if (!result || !joint) return `El justificant ${shared} no és a la llista de justificants.`;
    if (takenElsewhere(shared, resolved, movementId)) {
      return `El justificant ${shared} ja està conciliat amb un altre ingrés.`;
    }
    return sharedReceiptProblem(result, joint);
  }
  const seen = new Set<string>();
  for (const part of split) {
    const id = part.receiptId;
    if (!id) continue;
    if (seen.has(id)) return `El justificant ${id} no es pot vincular a dues quotes.`;
    seen.add(id);
    if (takenElsewhere(id, resolved, movementId)) {
      return `El justificant ${id} ja està conciliat amb un altre ingrés.`;
    }
    if (!linkableReceipts(results, resolved, movementId, part).some((r) => r.receipt.id === id)) {
      return `El justificant ${id} no correspon a l'alumne i a l'import d'aquesta quota.`;
    }
  }
  return null;
}

/** The explicit links of the confirmed splits. Undoing a split removes its links with it. */
export function manualLinks(results: ReceiptResult[], resolved: ResolvedMovement[]): Map<string, ManualLink> {
  const links = new Map<string, ManualLink>();
  for (const r of resolved) {
    if (!r.confirmed || !r.split) continue;
    if (splitLinkError(results, resolved, r.movement.id, r.split) !== null) continue;
    const fees = new Map<string, Assignment[]>();
    for (const part of r.split) {
      const student = r.assignments.find((a) => a.student.id === part.studentId)?.student;
      if (!part.receiptId || !student) continue;
      const list = fees.get(part.receiptId) ?? [];
      list.push({ student, amountCents: part.amountCents });
      fees.set(part.receiptId, list);
    }
    // A shared receipt is one link, with one fee per student: it is never counted twice.
    for (const [receiptId, list] of fees) {
      links.set(receiptId, { receiptId, movement: r.movement, fees: list, shared: list.length > 1 });
    }
  }
  return links;
}

/** Group a receipt is listed, filtered and counted under. */
export function matchesReceiptFilter(view: ReceiptView, filter: ReceiptFilter): boolean {
  if (filter === "tots") return true;
  if (filter === "confirmat_auto") return view.outcome === "confirmat_auto";
  if (filter === "conciliat_manual") return view.outcome === "conciliat_manual";
  return view.outcome !== "conciliat_manual" && view.result.status === filter;
}

/** What each receipt ended up as, with the reason shown to the treasurer and exported. */
export function describeReceipts(
  results: ReceiptResult[],
  plans: Map<string, AutoPlan>,
  decisions: Record<string, Decision>,
  blocked: Record<string, AutoBlock>,
  links: Map<string, ManualLink> = new Map(),
): ReceiptView[] {
  return results.map((result): ReceiptView => {
    const linked = links.get(result.receipt.id);
    if (linked?.shared) {
      return {
        result,
        outcome: "conciliat_manual",
        label: "Justificant compartit · conciliat manualment",
        reason: `Justificant compartit: la tresorera ha vinculat aquest únic justificant de ${euros(result.receipt.amountCents)} a les ${linked.fees.length} quotes de l'ingrés conjunt de ${euros(linked.movement.amountCents)} repartit a mà: ${linked.fees
          .map((f) => `${f.student.name} (${f.student.course}), ${euros(f.amountCents)}`)
          .join("; ")}. És un sol justificant i un sol ingrés: cap import es compta dues vegades.`,
        linked,
      };
    }
    const fee = linked?.fees[0];
    if (linked && fee) {
      return {
        result,
        outcome: "conciliat_manual",
        label: "Conciliat manualment",
        reason: `La tresorera l'ha vinculat a la quota de ${fee.student.name} (${fee.student.course}) dins l'ingrés conjunt de ${euros(linked.movement.amountCents)} repartit a mà.`,
        linked,
      };
    }
    const plan = plans.get(result.receipt.id);
    if (!plan) {
      return { result, outcome: null, label: RECEIPT_STATUS_LABELS[result.status], reason: result.reason };
    }
    if (!plan.eligible) {
      return { result, outcome: "revisio", label: "Per revisar: sense triple coincidència", reason: plan.reason };
    }
    const decision = decisions[plan.movementId];
    if (decision?.auto?.receiptId === result.receipt.id) {
      return { result, outcome: "confirmat_auto", label: "Confirmat automàticament", reason: plan.reason };
    }
    if (blocked[plan.movementId] === "desfet") {
      return {
        result,
        outcome: "desfet",
        label: "Desfet per la tresorera: a revisió",
        reason: "La confirmació automàtica s'ha desfet. No es tornarà a validar sola durant aquesta sessió.",
      };
    }
    if (decision || blocked[plan.movementId] === "manual") {
      return {
        result,
        outcome: "manual",
        label: "Decisió manual de la tresorera",
        reason: "La tresorera ha decidit aquest ingrés a mà i la sincronització no el toca.",
      };
    }
    if (hasConfirmedFee(decisions, plan.studentId, plan.movementId)) {
      return {
        result,
        outcome: "revisio",
        label: "Per revisar: sense triple coincidència",
        reason: "L'alumne ja té una quota confirmada en un altre moviment.",
      };
    }
    return {
      result,
      outcome: "triple_pendent",
      label: "Triple coincidència: es confirmarà en sincronitzar",
      reason: plan.reason,
    };
  });
}
