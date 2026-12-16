import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";

import {
  buildExport,
  buildSampleMovements,
  buildSampleStudents,
  ImportError,
  parseMovements,
  parseStudents,
} from "@/features/tresoreria/excel";
import { computeTotals, proposeAll, resolveAll } from "@/features/tresoreria/matching";
import type { Decision, Movement, Student } from "@/features/tresoreria/types";

async function loadSample(): Promise<{ movements: Movement[]; students: Student[] }> {
  const movements = await parseMovements(await buildSampleMovements(), "moviments.xlsx", "a");
  const students = await parseStudents(await buildSampleStudents());
  return { movements, students };
}

const QUOTA = 3500;
const find = (movements: Movement[], text: string) => {
  const m = movements.find((x) => x.concept.includes(text));
  if (!m) throw new Error(`missing ${text}`);
  return m;
};

describe("Tresoreria AFA", () => {
  it("marks a fee as clear when name and course match", async () => {
    const { movements, students } = await loadSample();
    const p = proposeAll(movements, students, QUOTA).get(find(movements, "Martina Soler Vidal").id);
    expect(p?.match).toBe("clara");
    expect(students.find((s) => s.id === p?.studentId)?.name).toBe("Martina Soler Vidal");
  });

  it("marks a fee as doubtful when several students fit or the course differs", async () => {
    const { movements, students } = await loadSample();
    const proposals = proposeAll(movements, students, QUOTA);
    const family = proposals.get(find(movements, "família Soler").id);
    expect(family?.match).toBe("dubtosa");
    expect(family?.studentId).toBeNull();
    expect(family?.candidateIds).toHaveLength(2);
    expect(proposals.get(find(movements, "Laia Vila").id)?.match).toBe("dubtosa");
  });

  it("keeps the payer only as a hint and assigns no student", async () => {
    const { movements, students } = await loadSample();
    const m = find(movements, "Transferència a favor vostre");
    const p = proposeAll(movements, students, QUOTA).get(m.id);
    expect(m.payer).toBe("Carme Pons Giralt");
    expect(p?.match).toBe("sense");
    expect(p?.studentId).toBeNull();
    expect(p?.reason).toContain("Carme Pons Giralt");
  });

  it("uses the amount only as a filter: other amounts are never proposed as fees", async () => {
    const { movements, students } = await loadSample();
    const proposals = proposeAll(movements, students, QUOTA);
    expect(proposals.get(find(movements, "samarretes").id)?.category).toBe("altres_ingressos");
    expect(proposals.get(find(movements, "Comissió manteniment").id)?.category).toBe("comissions");
    expect(proposals.get(find(movements, "Factura material").id)?.category).toBe("altres_despeses");
    // Same amount as the fee but no recognisable student: still not assigned to anyone.
    expect(proposals.get(find(movements, "Bizum").id)?.studentId).toBeNull();
  });

  it("validates no income on its own", async () => {
    const { movements, students } = await loadSample();
    const resolved = resolveAll(movements, students, proposeAll(movements, students, QUOTA), {});
    const incomes = resolved.filter((r) => r.movement.amountCents > 0);
    expect(incomes.length).toBeGreaterThan(0);
    expect(incomes.every((r) => !r.confirmed && r.effectiveCategory === "pendent")).toBe(true);
  });

  it("counts a fee only after the treasurer confirms it, and needs a student", async () => {
    const { movements, students } = await loadSample();
    const proposals = proposeAll(movements, students, QUOTA);
    const clear = find(movements, "Martina Soler Vidal");
    const unknown = find(movements, "Bizum");
    const decisions: Record<string, Decision> = {
      [clear.id]: { category: "quotes", studentId: proposals.get(clear.id)?.studentId ?? null, confirmed: true },
      [unknown.id]: { category: "quotes", studentId: null, confirmed: true },
    };
    const resolved = resolveAll(movements, students, proposals, decisions);
    expect(resolved.find((r) => r.movement.id === clear.id)?.effectiveCategory).toBe("quotes");
    expect(resolved.find((r) => r.movement.id === unknown.id)?.effectiveCategory).toBe("pendent");
  });

  it("flags identical movements for review and keeps both", async () => {
    const { movements, students } = await loadSample();
    const twins = movements.filter((m) => m.concept.includes("Biel Costa Pons"));
    expect(twins).toHaveLength(2);
    const resolved = resolveAll(movements, students, proposeAll(movements, students, QUOTA), {});
    for (const t of twins) {
      const r = resolved.find((x) => x.movement.id === t.id);
      expect(r?.proposal.duplicate).toBe(true);
      expect(r?.status).toContain("duplicat");
    }
    expect(resolved).toHaveLength(movements.length);
  });

  it("rejects a file with missing columns with a clear error", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("x");
    ws.addRow(["Data", "Concepte"]);
    ws.addRow(["05/10/2026", "Quota AFA"]);
    const data = (await wb.xlsx.writeBuffer()) as ArrayBuffer;
    await expect(parseMovements(data, "x.xlsx", "x")).rejects.toThrow(ImportError);
    await expect(parseMovements(data, "x.xlsx", "x")).rejects.toThrow(/«Import»/);
  });

  it("exports one row per movement with totals that match the imported movements", async () => {
    const { movements, students } = await loadSample();
    const proposals = proposeAll(movements, students, QUOTA);
    const clear = find(movements, "Martina Soler Vidal");
    const resolved = resolveAll(movements, students, proposals, {
      [clear.id]: { category: "quotes", studentId: proposals.get(clear.id)?.studentId ?? null, confirmed: true },
    });
    const totals = computeTotals(resolved, movements);
    expect(totals.balanced).toBe(true);
    const rawSum = movements.reduce((a, m) => a + m.amountCents, 0);
    expect(totals.incomeCents - totals.expenseCents).toBe(rawSum);
    expect(totals.byCategory.find((c) => c.category === "pendent")?.count).toBeGreaterThan(0);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await buildExport(resolved, totals));
    const ws = wb.getWorksheet("Moviments");
    expect(ws?.rowCount).toBe(movements.length + 2);
    const first = ws?.getRow(2);
    expect(first?.getCell(3).value).toBe("Quotes AFA");
    expect(first?.getCell(5).value).toBe("Martina Soler Vidal");
    expect(first?.getCell(6).value).toBe("3r A");
    // An unconfirmed proposal exports no student.
    expect(ws?.getRow(3).getCell(5).value).toBeNull();
    const ts = wb.getWorksheet("Totals per categoria");
    let income = 0;
    for (let r = 2; r <= 6; r++) income += Number(ts?.getRow(r).getCell(3).value ?? 0);
    expect(Math.round(income * 100)).toBe(totals.importedIncomeCents);
  });
});
