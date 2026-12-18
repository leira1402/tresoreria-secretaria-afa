import {
  CATEGORY_LABELS,
  CATEGORY_ORDER,
  MATCH_LABELS,
  type CategoryId,
  type Decision,
  type Movement,
  type Proposal,
  type ResolvedMovement,
  type SplitPart,
  type Student,
  type Totals,
} from "./types";

export function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const NAME_STOPWORDS = new Set(["del", "dels", "les", "los", "las"]);

export function nameTokens(name: string): string[] {
  return normalize(name)
    .split(" ")
    .filter((t) => t.length >= 3 && !NAME_STOPWORDS.has(t));
}

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Builds a matcher that finds a course such as "3r A", "3A" or "P4" inside a normalized concept. */
export function courseMatcher(course: string): (normalizedText: string) => boolean {
  const n = normalize(course);
  if (!n) return () => false;
  const parsed = /^([a-z]{0,3}?)\s*(\d{1,2})\s*(?:er|on|r|n|t|e)?\s*([a-z])?$/.exec(n);
  let source: string;
  if (parsed) {
    const prefix = parsed[1] ?? "";
    const digit = parsed[2] ?? "";
    const letter = parsed[3] ?? "";
    source = `${prefix ? `${prefix}\\s*` : ""}${digit}\\s*(?:er|on|r|n|t|e)?\\s*${letter}`;
  } else {
    source = escapeRegex(n).replace(/ /g, "\\s*");
  }
  const re = new RegExp(`(?<![a-z0-9])${source}(?![a-z0-9])`);
  return (text) => re.test(text);
}

const COMMISSION_RE = /\b(comissio|comissions|comision|comisiones|manteniment|mantenimiento)\b/;

export function isCommission(concept: string): boolean {
  return COMMISSION_RE.test(normalize(concept));
}

export function duplicateKey(m: Movement): string {
  return `${m.date}|${m.concept.trim().replace(/\s+/g, " ").toLowerCase()}|${m.amountCents}`;
}

export function findDuplicateIds(movements: Movement[]): Set<string> {
  const groups = new Map<string, string[]>();
  for (const m of movements) {
    const key = duplicateKey(m);
    const list = groups.get(key);
    if (list) list.push(m.id);
    else groups.set(key, [m.id]);
  }
  const ids = new Set<string>();
  for (const list of groups.values()) {
    if (list.length > 1) for (const id of list) ids.add(id);
  }
  return ids;
}

interface StudentProfile {
  student: Student;
  tokens: string[];
  matchesCourse: (text: string) => boolean;
}

/**
 * Proposes a category for every movement and, for incomes equal to the fee, a student match.
 * The amount only filters which incomes can be a fee; the payer name is never used to pick a student.
 */
export function proposeAll(
  movements: Movement[],
  students: Student[],
  quotaCents: number | null,
): Map<string, Proposal> {
  const duplicates = findDuplicateIds(movements);
  const profiles: StudentProfile[] = students.map((student) => ({
    student,
    tokens: nameTokens(student.name),
    matchesCourse: courseMatcher(student.course),
  }));
  const result = new Map<string, Proposal>();

  for (const m of movements) {
    const duplicate = duplicates.has(m.id);
    const base = { studentId: null, candidateIds: [] as string[], duplicate, match: null };

    if (m.amountCents < 0) {
      const commission = isCommission(m.concept);
      result.set(m.id, {
        ...base,
        category: commission ? "comissions" : "altres_despeses",
        reason: commission
          ? "El concepte indica una comissió o manteniment bancari."
          : "Despesa sense paraules de comissió bancària.",
        needsConfirmation: duplicate,
      });
      continue;
    }

    if (m.amountCents === 0) {
      result.set(m.id, {
        ...base,
        category: "pendent",
        reason: "Moviment amb import zero.",
        needsConfirmation: true,
      });
      continue;
    }

    if (quotaCents === null || m.amountCents !== quotaCents) {
      result.set(m.id, {
        ...base,
        category: "altres_ingressos",
        reason:
          quotaCents === null
            ? "Indica l'import de la quota per detectar possibles quotes."
            : "L'import no és el de la quota.",
        needsConfirmation: true,
      });
      continue;
    }

    result.set(m.id, { ...matchFee(m, profiles), duplicate, needsConfirmation: true });
  }

  // Two clear matches for the same student cannot both be taken for granted.
  const clearByStudent = new Map<string, string[]>();
  for (const [id, p] of result) {
    if (p.match === "clara" && p.studentId) {
      const list = clearByStudent.get(p.studentId);
      if (list) list.push(id);
      else clearByStudent.set(p.studentId, [id]);
    }
  }
  for (const ids of clearByStudent.values()) {
    if (ids.length < 2) continue;
    for (const id of ids) {
      const p = result.get(id);
      if (p) {
        result.set(id, {
          ...p,
          match: "dubtosa",
          reason: "Hi ha més d'un possible pagament de quota per a aquest alumne.",
        });
      }
    }
  }
  return result;
}

function matchFee(
  m: Movement,
  profiles: StudentProfile[],
): Omit<Proposal, "duplicate" | "needsConfirmation"> {
  const text = normalize(m.concept);
  const words = new Set(text.split(" "));
  const hint = m.payer ? ` Pista: paga ${m.payer}.` : "";

  const scored = profiles
    .map((p) => {
      const matched = p.tokens.filter((t) => words.has(t)).length;
      const first = p.tokens[0];
      const given = first !== undefined && words.has(first);
      const course = p.matchesCourse(text);
      return { p, matched, given, course, score: matched * 2 + (given ? 1 : 0) + (course ? 1 : 0) };
    })
    .filter((s) => s.matched > 0)
    .sort((a, b) => b.score - a.score);

  if (scored.length === 0) {
    return {
      category: "quotes",
      match: "sense",
      studentId: null,
      candidateIds: [],
      reason:
        profiles.length === 0
          ? `Encara no hi ha inscripcions carregades.${hint}`
          : `El concepte no hi reconeix cap alumne.${hint}`,
    };
  }

  const candidateIds = scored.map((s) => s.p.student.id);
  const clear = scored.filter((s) => s.given && s.matched >= 2 && s.course);
  const onlyClear = clear[0];
  if (clear.length === 1 && onlyClear) {
    return {
      category: "quotes",
      match: "clara",
      studentId: onlyClear.p.student.id,
      candidateIds,
      reason: "Hi coincideixen el nom i el curs.",
    };
  }

  const top = scored[0];
  const second = scored[1];
  const uniqueTop = top !== undefined && (second === undefined || second.score < top.score);
  let reason: string;
  if (!uniqueTop) {
    reason = `Pot ser de més d'un alumne.${hint}`;
  } else if (!top.course) {
    reason = `El nom s'hi assembla, però el curs no coincideix o no hi consta.${hint}`;
  } else {
    reason = `El nom només hi coincideix en part.${hint}`;
  }
  return {
    category: "quotes",
    match: "dubtosa",
    studentId: uniqueTop ? top.p.student.id : null,
    candidateIds,
    reason,
  };
}

export function allowedCategories(m: Movement): CategoryId[] {
  return m.amountCents < 0
    ? ["comissions", "altres_despeses", "pendent"]
    : ["quotes", "altres_ingressos", "pendent"];
}

const euros = (cents: number) => `${(cents / 100).toFixed(2).replace(".", ",")} €`;

/** A joint income can only be split into two fees, for two different students, that add up to it. */
export function validateSplit(
  movement: Movement,
  parts: SplitPart[],
  byId: Map<string, Student>,
  quotaCents: number | null,
): string | null {
  if (quotaCents === null) return "Indica l'import de la quota per poder repartir l'ingrés.";
  if (movement.amountCents <= 0) return "Només es pot repartir un ingrés.";
  if (parts.length !== 2) return "El repartiment ha de tenir exactament dues quotes.";
  if (parts.some((p) => p.amountCents !== quotaCents)) {
    return `Cada part ha de ser una quota de ${euros(quotaCents)}.`;
  }
  const sum = parts.reduce((a, p) => a + p.amountCents, 0);
  if (sum !== movement.amountCents) {
    return `Les dues quotes sumen ${euros(sum)} i l'ingrés és de ${euros(movement.amountCents)}.`;
  }
  const ids = parts.map((p) => p.studentId);
  if (ids.some((id) => id === null || !byId.has(id))) return "Tria un alumne per a cada quota.";
  if (ids[0] === ids[1]) return "Han de ser dos alumnes diferents.";
  return null;
}

/**
 * Applies the decisions on top of the proposals. Nothing unconfirmed counts as income.
 * A split movement stays one movement: its parts are only listed as assignments.
 */
export function resolveAll(
  movements: Movement[],
  students: Student[],
  proposals: Map<string, Proposal>,
  decisions: Record<string, Decision>,
  quotaCents: number | null = null,
): ResolvedMovement[] {
  const byId = new Map(students.map((s) => [s.id, s]));
  const first = movements.map((movement): ResolvedMovement => {
    const proposal = proposals.get(movement.id) ?? {
      category: "pendent" as const,
      match: null,
      studentId: null,
      candidateIds: [],
      reason: "",
      duplicate: false,
      needsConfirmation: true,
    };
    const decision = decisions[movement.id];
    const allowed = allowedCategories(movement);
    const wanted = decision?.category ?? proposal.category;
    const category = allowed.includes(wanted) ? wanted : "pendent";
    const split = category === "quotes" && decision?.split ? decision.split : null;
    const splitError = split ? validateSplit(movement, split, byId, quotaCents) : null;
    const assignments = split
      ? split.flatMap((p) => {
          const s = p.studentId ? byId.get(p.studentId) : undefined;
          return s ? [{ student: s, amountCents: p.amountCents }] : [];
        })
      : [];
    const wantedStudent = decision ? decision.studentId : proposal.studentId;
    const student =
      !split && category === "quotes" && wantedStudent ? (byId.get(wantedStudent) ?? null) : null;
    const canConfirm =
      category !== "pendent" &&
      (category !== "quotes" || (split ? splitError === null : student !== null));
    const confirmed = Boolean(decision?.confirmed) && canConfirm;
    const automatic = !decision && !proposal.needsConfirmation;
    const auto = confirmed && decision?.auto ? decision.auto : null;

    let effectiveCategory: CategoryId = "pendent";
    let status: string;
    if (confirmed) {
      effectiveCategory = category;
      if (split) status = "Confirmat (ingrés conjunt repartit en 2 quotes)";
      else if (auto) status = `Confirmat automàticament (justificant ${auto.receiptId})`;
      else status = proposal.duplicate ? "Confirmat (revisat com a possible duplicat)" : "Confirmat";
    } else if (automatic) {
      effectiveCategory = category;
      status = "Classificat automàticament";
    } else if (proposal.duplicate) {
      status = "Per revisar: possible duplicat";
    } else if (category === "pendent") {
      status = "Pendent de revisar";
    } else if (!decision && proposal.match) {
      status = `Pendent de confirmar (proposta: quota, ${MATCH_LABELS[proposal.match].toLowerCase()})`;
    } else {
      status = `Pendent de confirmar (proposta: ${CATEGORY_LABELS[category]})`;
    }

    return {
      movement,
      proposal,
      category,
      studentId: student?.id ?? null,
      student,
      confirmed,
      canConfirm,
      effectiveCategory,
      status,
      split,
      splitError,
      assignments,
      auto,
      blockReason: null,
    };
  });

  // No student may hold a fee in a joint income and another confirmed fee at the same time.
  const feeStudents = (r: ResolvedMovement) =>
    r.split ? r.assignments.map((a) => a.student.id) : r.studentId ? [r.studentId] : [];
  const owners = new Map<string, Set<string>>();
  for (const r of first) {
    if (!r.confirmed || r.effectiveCategory !== "quotes") continue;
    for (const sid of feeStudents(r)) {
      const set = owners.get(sid) ?? new Set<string>();
      set.add(r.movement.id);
      owners.set(sid, set);
    }
  }
  const takenElsewhere = (sid: string, selfId: string) =>
    [...(owners.get(sid) ?? [])].some((id) => id !== selfId);

  const second = first.map((r): ResolvedMovement => {
    if (!r.split) return r;
    const clash = r.assignments.find((a) => takenElsewhere(a.student.id, r.movement.id));
    if (!clash) return r;
    const reason = `${clash.student.name} ja té una quota confirmada en un altre moviment.`;
    return {
      ...r,
      canConfirm: false,
      confirmed: false,
      effectiveCategory: "pendent",
      splitError: r.splitError ?? reason,
      status: r.confirmed ? `Per revisar: ${reason}` : r.status,
    };
  });

  const inSplit = new Map<string, string>();
  for (const r of second) {
    if (r.split && r.confirmed) for (const a of r.assignments) inSplit.set(a.student.id, r.movement.id);
  }
  return second.map((r): ResolvedMovement => {
    if (r.split || r.confirmed || r.category !== "quotes" || !r.student) return r;
    const other = inSplit.get(r.student.id);
    if (other === undefined || other === r.movement.id) return r;
    return {
      ...r,
      canConfirm: false,
      blockReason: `${r.student.name} ja té una quota assignada en un ingrés conjunt confirmat.`,
    };
  });
}

export function computeTotals(resolved: ResolvedMovement[], movements: Movement[]): Totals {
  const byCategory = CATEGORY_ORDER.map((category) => ({
    category,
    count: 0,
    incomeCents: 0,
    expenseCents: 0,
  }));
  for (const r of resolved) {
    const row = byCategory.find((c) => c.category === r.effectiveCategory);
    if (!row) continue;
    row.count += 1;
    if (r.movement.amountCents >= 0) row.incomeCents += r.movement.amountCents;
    else row.expenseCents += -r.movement.amountCents;
  }
  const count = byCategory.reduce((a, c) => a + c.count, 0);
  const incomeCents = byCategory.reduce((a, c) => a + c.incomeCents, 0);
  const expenseCents = byCategory.reduce((a, c) => a + c.expenseCents, 0);
  // Computed straight from the imported movements, independently of the categories.
  let importedIncomeCents = 0;
  let importedExpenseCents = 0;
  for (const m of movements) {
    if (m.amountCents >= 0) importedIncomeCents += m.amountCents;
    else importedExpenseCents += -m.amountCents;
  }
  return {
    byCategory,
    count,
    incomeCents,
    expenseCents,
    importedCount: movements.length,
    importedIncomeCents,
    importedExpenseCents,
    balanced:
      count === movements.length &&
      incomeCents === importedIncomeCents &&
      expenseCents === importedExpenseCents,
  };
}

export function parseAmountText(raw: string): number | null {
  let s = raw.replace(/[€\s\u00a0]/g, "").replace(/−/g, "-");
  if (!s) return null;
  const hasComma = s.includes(",");
  const hasDot = s.includes(".");
  if (hasComma && hasDot) {
    s =
      s.lastIndexOf(",") > s.lastIndexOf(".")
        ? s.replace(/\./g, "").replace(",", ".")
        : s.replace(/,/g, "");
  } else if (hasComma) {
    s = s.replace(",", ".");
  } else if (hasDot && /^[+-]?\d{1,3}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, "");
  }
  if (!/^[+-]?\d+(\.\d+)?$/.test(s)) return null;
  return Math.round(Number(s) * 100);
}

export function formatDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d ?? ""}/${m ?? ""}/${y ?? ""}`;
}

/**
 * The two figures of the top summary, read from states that already exist. A joint income counts
 * once, as the movement it is, and a movement counts once however many warnings it carries.
 */
export function reviewSummary(resolved: ResolvedMovement[]): {
  confirmedFeesCents: number;
  toReviewCount: number;
} {
  let confirmedFeesCents = 0;
  let toReviewCount = 0;
  for (const r of resolved) {
    if (r.effectiveCategory === "pendent") toReviewCount += 1;
    else if (r.confirmed && r.effectiveCategory === "quotes") confirmedFeesCents += r.movement.amountCents;
  }
  return { confirmedFeesCents, toReviewCount };
}
