// Pure rules for the simulated receipts. Phase 1 only reports a status: it never confirms,
// splits or changes movements, decisions or totals.
import { courseMatcher, nameTokens, normalize } from "./matching";
import { SAMPLE_RECEIPTS } from "./sample-data";
import type { Movement, Receipt, ReceiptResult, Student } from "./types";

export function buildSampleReceipts(): Receipt[] {
  return SAMPLE_RECEIPTS.map((r) => ({
    id: r.id,
    fullName: r.fullName,
    course: r.course,
    amountCents: Math.round(r.amount * 100),
    date: r.date,
    reference: r.reference ?? null,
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
