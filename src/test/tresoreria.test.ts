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
import { computeTotals, proposeAll, resolveAll, reviewSummary } from "@/features/tresoreria/matching";
import {
  applyAutoConfirmations,
  buildSampleReceipts,
  describeReceipts,
  keepValidAuto,
  linkableReceipts,
  manualLinks,
  shareableReceipts,
  matchesReceiptFilter,
  mergeReceipts,
  planAutoConfirmations,
  reconcileReceipts,
  splitLinkError,
} from "@/features/tresoreria/receipts";
import {
  buildDraft,
  buildSampleMails,
  DRAFT_MARK,
  MAIL_CATEGORY_ORDER,
  mergeMails,
  viewMails,
  type MailEdit,
  type MailView,
} from "@/features/tresoreria/secretaria";
import type { AutoBlock, Decision, Movement, Receipt, Student } from "@/features/tresoreria/types";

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

  describe("justificants simulats", () => {
    const statusOf = async (id: string) => {
      const { movements, students } = await loadSample();
      const r = reconcileReceipts(buildSampleReceipts(), students, movements).find((x) => x.receipt.id === id);
      if (!r) throw new Error(`missing ${id}`);
      return r;
    };

    it("does not duplicate receipts when the sync is repeated", () => {
      const first = mergeReceipts([], buildSampleReceipts());
      const second = mergeReceipts(first.receipts, buildSampleReceipts());
      expect(first.added).toBe(first.receipts.length);
      expect(second.added).toBe(0);
      expect(second.receipts).toEqual(first.receipts);
    });

    it("reports a match only for a single student and a single income", async () => {
      const r = await statusOf("JUS-001");
      expect(r.status).toBe("coincidencia");
      expect(r.student?.name).toBe("Martina Soler Vidal");
      expect(r.movement?.concept).toContain("Martina Soler Vidal");
    });

    it("reports an identified student with no income in the loaded file", async () => {
      const r = await statusOf("JUS-004");
      expect(r.status).toBe("sense_ingres");
      expect(r.student?.name).toBe("Clara Mas Ribas");
    });

    it("lists receipts that match no student as unidentified", async () => {
      const r = await statusOf("JUS-005");
      expect(r.status).toBe("sense_identificar");
      expect(r.student).toBeNull();
    });

    it("leaves ambiguous names, duplicated incomes and duplicated receipts for review", async () => {
      expect((await statusOf("JUS-006")).status).toBe("per_revisar");
      expect((await statusOf("JUS-007")).status).toBe("per_revisar");
      const a = await statusOf("JUS-008");
      const b = await statusOf("JUS-009");
      expect([a.status, b.status]).toEqual(["per_revisar", "per_revisar"]);
      expect(a.duplicate && b.duplicate).toBe(true);
    });

    it("leaves a single 70 € income for two siblings for review, without splitting it", async () => {
      const nil = await statusOf("JUS-010");
      const mar = await statusOf("JUS-011");
      expect(nil.status).toBe("per_revisar");
      expect(mar.status).toBe("per_revisar");
      expect(nil.movement?.amountCents).toBe(7000);
      expect(mar.movement?.id).toBe(nil.movement?.id);
    });

    it("changes no movement, confirmation or total", async () => {
      const { movements, students } = await loadSample();
      const before = structuredClone(movements);
      const proposals = proposeAll(movements, students, QUOTA);
      const totalsBefore = computeTotals(resolveAll(movements, students, proposals, {}), movements);
      const synced = mergeReceipts(mergeReceipts([], buildSampleReceipts()).receipts, buildSampleReceipts());
      reconcileReceipts(synced.receipts, students, movements);
      expect(movements).toEqual(before);
      const totalsAfter = computeTotals(
        resolveAll(movements, students, proposeAll(movements, students, QUOTA), {}),
        movements,
      );
      expect(totalsAfter).toEqual(totalsBefore);
    });
  });

  describe("fase 2: confirmació automàtica i ingrés conjunt", () => {
    const sync = async (decisions: Record<string, Decision> = {}, blocked: Record<string, AutoBlock> = {}) => {
      const { movements, students } = await loadSample();
      const proposals = proposeAll(movements, students, QUOTA);
      const results = reconcileReceipts(buildSampleReceipts(), students, movements);
      const plans = planAutoConfirmations(results, students, proposals, QUOTA);
      const auto = applyAutoConfirmations(keepValidAuto(decisions, plans), plans, blocked);
      return { movements, students, proposals, results, plans, auto };
    };
    const balance = (movements: Movement[]) => movements.reduce((a, m) => a + m.amountCents, 0);

    it("confirms automatically only the unambiguous triple matches, and shows why", async () => {
      const { movements, students, proposals, auto } = await sync();
      const resolved = resolveAll(movements, students, proposals, auto.decisions, QUOTA);
      const autos = resolved.filter((r) => r.auto);
      expect(autos.map((r) => r.student?.name).sort()).toEqual([
        "Martina Soler Vidal",
        "Ona Riera Font",
        "Pol Ferrer Roca",
      ]);
      expect(autos.every((r) => r.confirmed && r.effectiveCategory === "quotes")).toBe(true);
      expect(autos[0]?.status).toContain("Confirmat automàticament");
      expect(autos[0]?.auto?.reason).toContain("Triple coincidència");
      const totals = computeTotals(resolved, movements);
      expect(totals.balanced).toBe(true);
      expect(totals.importedCount).toBe(15);
      expect(totals.incomeCents - totals.expenseCents).toBe(106595);
    });

    it("leaves ambiguous, duplicated, joint and unmatched cases for review", async () => {
      const { movements, students, proposals, auto } = await sync();
      const resolved = resolveAll(movements, students, proposals, auto.decisions, QUOTA);
      for (const text of ["família Soler", "Biel Costa Pons", "germans Nil i Mar", "Laia Vila", "Bizum"]) {
        const rows = resolved.filter((r) => r.movement.concept.includes(text));
        expect(rows.length).toBeGreaterThan(0);
        expect(rows.every((r) => !r.confirmed && r.effectiveCategory === "pendent")).toBe(true);
      }
    });

    it("never revalidates an undone confirmation and never overwrites a manual decision", async () => {
      const first = await sync();
      const ona = find(first.movements, "Ona Riera Font");
      const pol = find(first.movements, "Pol Ferrer Roca");
      expect(first.auto.decisions[ona.id]?.auto?.receiptId).toBe("JUS-003");

      const manual: Decision = { category: "altres_ingressos", studentId: null, confirmed: true };
      const again = await sync({ [pol.id]: manual }, { [ona.id]: "desfet", [pol.id]: "manual" });
      expect(again.auto.decisions[ona.id]).toBeUndefined();
      expect(again.auto.decisions[pol.id]).toEqual(manual);
      expect(again.auto.applied).toBe(1);
      expect(again.auto.respected).toBe(2);
      const views = describeReceipts(again.results, again.plans, again.auto.decisions, {
        [ona.id]: "desfet",
        [pol.id]: "manual",
      });
      expect(views.find((v) => v.result.receipt.id === "JUS-003")?.outcome).toBe("desfet");
      expect(views.find((v) => v.result.receipt.id === "JUS-002")?.outcome).toBe("manual");
      expect(views.find((v) => v.result.receipt.id === "JUS-001")?.outcome).toBe("confirmat_auto");
    });

    it("repeating the sync changes nothing", async () => {
      const first = await sync();
      const second = await sync(first.auto.decisions);
      expect(second.auto.applied).toBe(0);
      expect(second.auto.decisions).toEqual(first.auto.decisions);
    });

    describe("with invented one-off data", () => {
      const students: Student[] = [
        { id: "a", name: "Elna Roig Pla", course: "2n A" },
        { id: "b", name: "Bru Camps Dalmau", course: "4t A" },
      ];
      const movement = (concept: string, amountCents = QUOTA, date = "2026-10-05"): Movement => ({
        id: `m-${concept}`,
        fileName: "x.xlsx",
        row: 2,
        date,
        concept,
        amountCents,
        payer: null,
      });
      const receipt = (over: Partial<Receipt> = {}): Receipt => ({
        id: "J1",
        fullName: "Elna Roig Pla",
        course: "2n A",
        amountCents: QUOTA,
        date: "2026-10-05",
        reference: null,
        ...over,
      });
      const plan = (movements: Movement[], receipts: Receipt[], list = students) =>
        planAutoConfirmations(
          reconcileReceipts(receipts, list, movements),
          list,
          proposeAll(movements, list, QUOTA),
          QUOTA,
        );

      it("requires explicit references to match, and ignores generic ones", () => {
        const withRef = [movement("Quota AFA Elna Roig Pla 2n A REF-0042")];
        expect(plan(withRef, [receipt({ reference: "REF-0042" })]).get("J1")?.eligible).toBe(true);
        expect(plan(withRef, [receipt({ reference: "REF-0099" })]).get("J1")?.eligible).toBe(false);
        expect(plan(withRef, [receipt({ reference: "Quota AFA 2026-27" })]).get("J1")?.eligible).toBe(true);
        expect(plan(withRef, [receipt()]).get("J1")?.eligible).toBe(true);
      });

      it("never uses the amount alone or a generic reference to pick an income", () => {
        const plans = plan([movement("Transferència rebuda Quota AFA 2026-27")], [receipt({ reference: "Quota AFA 2026-27" })]);
        expect(plans.size).toBe(0);
      });

      it("sends homonyms, far dates and partial concepts to review", () => {
        const twins = [...students, { id: "c", name: "Elna Roig Pla", course: "5è B" }];
        const m = [movement("Quota AFA Elna Roig Pla 2n A")];
        expect(plan(m, [receipt()], twins).get("J1")?.eligible ?? false).toBe(false);
        expect(plan(m, [receipt({ date: "2026-10-20" })]).get("J1")?.eligible ?? false).toBe(false);
        expect(plan([movement("Quota AFA Elna Roig 2n A")], [receipt()]).get("J1")?.eligible ?? false).toBe(false);
      });
    });

    describe("ingrés conjunt de 70 €", () => {
      const setup = async () => {
        const { movements, students } = await loadSample();
        const proposals = proposeAll(movements, students, QUOTA);
        const joint = find(movements, "germans Nil i Mar");
        const id = (name: string) => {
          const s = students.find((x) => x.name === name);
          if (!s) throw new Error(name);
          return s.id;
        };
        const split = (a: string | null, b: string | null, cents = QUOTA): Decision => ({
          category: "quotes",
          studentId: null,
          confirmed: true,
          split: [
            { studentId: a, amountCents: cents },
            { studentId: b, amountCents: cents },
          ],
        });
        const resolve = (decisions: Record<string, Decision>) =>
          resolveAll(movements, students, proposals, decisions, QUOTA);
        return { movements, joint, id, split, resolve };
      };

      it("assigns two 35 € fees to two students and stays a single 70 € movement", async () => {
        const { movements, joint, id, split, resolve } = await setup();
        const resolved = resolve({ [joint.id]: split(id("Nil Bosch Sala"), id("Mar Bosch Sala")) });
        const row = resolved.find((r) => r.movement.id === joint.id);
        expect(row?.confirmed).toBe(true);
        expect(row?.assignments.map((a) => [a.student.name, a.amountCents])).toEqual([
          ["Nil Bosch Sala", 3500],
          ["Mar Bosch Sala", 3500],
        ]);
        const totals = computeTotals(resolved, movements);
        const quotes = totals.byCategory.find((c) => c.category === "quotes");
        expect(quotes).toMatchObject({ count: 1, incomeCents: 7000 });
        expect(totals.count).toBe(15);
        expect(totals.balanced).toBe(true);
        expect(totals.incomeCents - totals.expenseCents).toBe(balance(movements));
      });

      it("rejects the same student twice, a missing student and parts that do not add up", async () => {
        const { joint, id, split, resolve } = await setup();
        const nil = id("Nil Bosch Sala");
        for (const decision of [split(nil, nil), split(nil, null), split(nil, id("Mar Bosch Sala"), 4000)]) {
          const row = resolve({ [joint.id]: decision }).find((r) => r.movement.id === joint.id);
          expect(row?.confirmed).toBe(false);
          expect(row?.effectiveCategory).toBe("pendent");
          expect(row?.splitError).toBeTruthy();
        }
      });

      it("prevents assigning a student who already has a confirmed fee, in both directions", async () => {
        const { movements, joint, id, split, resolve } = await setup();
        const martina = find(movements, "Martina Soler Vidal");
        const taken = resolve({
          [martina.id]: { category: "quotes", studentId: id("Martina Soler Vidal"), confirmed: true },
          [joint.id]: split(id("Martina Soler Vidal"), id("Mar Bosch Sala")),
        });
        expect(taken.find((r) => r.movement.id === joint.id)?.confirmed).toBe(false);
        expect(taken.find((r) => r.movement.id === martina.id)?.confirmed).toBe(true);

        const later = resolve({
          [joint.id]: split(id("Martina Soler Vidal"), id("Mar Bosch Sala")),
          [martina.id]: { category: "quotes", studentId: id("Martina Soler Vidal"), confirmed: false },
        });
        const single = later.find((r) => r.movement.id === martina.id);
        expect(single?.canConfirm).toBe(false);
        expect(single?.blockReason).toContain("ingrés conjunt");
      });

      it("exports one 70 € row, the two assignments apart and the receipts on their own sheets", async () => {
        const { movements, students, proposals, results, plans, auto } = await sync();
        const joint = find(movements, "germans Nil i Mar");
        const sid = (name: string) => students.find((s) => s.name === name)?.id ?? null;
        const decisions: Record<string, Decision> = {
          ...auto.decisions,
          [joint.id]: {
            category: "quotes",
            studentId: null,
            confirmed: true,
            split: [
              { studentId: sid("Nil Bosch Sala"), amountCents: QUOTA },
              { studentId: sid("Mar Bosch Sala"), amountCents: QUOTA },
            ],
          },
        };
        const resolved = resolveAll(movements, students, proposals, decisions, QUOTA);
        const totals = computeTotals(resolved, movements);
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.load(
          await buildExport(resolved, totals, {
            receipts: describeReceipts(results, plans, decisions, {}),
            undoneIds: [],
          }),
        );
        const ws = wb.getWorksheet("Moviments");
        expect(ws?.rowCount).toBe(15 + 2);
        const last = ws?.getRow(16);
        expect(last?.getCell(5).value).toBe("Nil Bosch Sala + Mar Bosch Sala");
        expect(last?.getCell(7).value).toBe(70);
        const total = ws?.getRow(17);
        expect(Math.round((Number(total?.getCell(7).value) - Number(total?.getCell(8).value)) * 100)).toBe(106595);
        const js = wb.getWorksheet("Assignacions conjuntes");
        expect([js?.getRow(2).getCell(4).value, js?.getRow(3).getCell(4).value]).toEqual([
          "Nil Bosch Sala",
          "Mar Bosch Sala",
        ]);
        expect(js?.getRow(2).getCell(6).value).toBe(35);
        expect(wb.getWorksheet("Traçabilitat")?.rowCount).toBe(16);
        expect(wb.getWorksheet("Justificants sense ingrés")?.getRow(2).getCell(1).value).toBe("JUS-004");
        expect(wb.getWorksheet("Justificants sense identificar")?.getRow(2).getCell(1).value).toBe("JUS-005");
        expect(wb.getWorksheet("Justificants")?.rowCount).toBe(11);
      });

      describe("justificants vinculats a mà", () => {
        const linked = async (nilReceipt: string | null, marReceipt: string | null) => {
          const { movements, students, proposals, results, plans, auto } = await sync();
          const joint = find(movements, "germans Nil i Mar");
          const sid = (name: string) => students.find((s) => s.name === name)?.id ?? null;
          const decisions: Record<string, Decision> = {
            ...auto.decisions,
            [joint.id]: {
              category: "quotes",
              studentId: null,
              confirmed: true,
              split: [
                { studentId: sid("Nil Bosch Sala"), amountCents: QUOTA, receiptId: nilReceipt },
                { studentId: sid("Mar Bosch Sala"), amountCents: QUOTA, receiptId: marReceipt },
              ],
            },
          };
          const view = (d: Record<string, Decision>) => {
            const resolved = resolveAll(movements, students, proposals, d, QUOTA);
            const views = describeReceipts(results, plans, d, {}, manualLinks(results, resolved));
            return { resolved, views, label: (id: string) => views.find((v) => v.result.receipt.id === id)?.label };
          };
          return { movements, students, results, plans, auto, joint, sid, decisions, view };
        };

        it("shows only the receipt the treasurer linked as «Conciliat manualment»", async () => {
          const { movements, decisions, view, auto } = await linked("JUS-010", null);
          const before = view(auto.decisions);
          expect(before.label("JUS-010")).toBe("Per revisar");
          expect(before.label("JUS-011")).toBe("Per revisar");

          const { resolved, views, label } = view(decisions);
          expect(label("JUS-010")).toBe("Conciliat manualment");
          expect(label("JUS-011")).toBe("Per revisar");
          const count = (f: Parameters<typeof matchesReceiptFilter>[1]) =>
            views.filter((v) => matchesReceiptFilter(v, f)).length;
          const countBefore = (f: Parameters<typeof matchesReceiptFilter>[1]) =>
            before.views.filter((v) => matchesReceiptFilter(v, f)).length;
          expect(count("conciliat_manual")).toBe(1);
          expect(count("per_revisar")).toBe(countBefore("per_revisar") - 1);
          expect(count("confirmat_auto")).toBe(countBefore("confirmat_auto"));
          expect(count("tots")).toBe(12);
          // Unrelated confirmations and the single 70 € movement stay as they were.
          expect(label("JUS-001")).toBe("Confirmat automàticament");
          const totals = computeTotals(resolved, movements);
          expect(totals.count).toBe(15);
          expect(totals.incomeCents - totals.expenseCents).toBe(106595);
          expect(totals.byCategory.find((c) => c.category === "quotes")?.incomeCents).toBe(7000 + countBefore("confirmat_auto") * QUOTA);
        });

        it("returns the linked receipts to «Per revisar» when the split is undone, also after a new sync", async () => {
          const { decisions, joint, plans, view } = await linked("JUS-010", "JUS-011");
          expect(view(decisions).label("JUS-011")).toBe("Conciliat manualment");
          const undone = { ...decisions };
          delete undone[joint.id];
          expect(view(undone).label("JUS-010")).toBe("Per revisar");
          const resynced = applyAutoConfirmations(keepValidAuto(undone, plans), plans, { [joint.id]: "manual" });
          expect(resynced.decisions[joint.id]).toBeUndefined();
          const after = view(resynced.decisions);
          expect(after.label("JUS-010")).toBe("Per revisar");
          expect(after.label("JUS-011")).toBe("Per revisar");
          expect(after.label("JUS-001")).toBe("Confirmat automàticament");
        });

        it("never links by amount or kinship, and never reuses a reconciled receipt", async () => {
          // The sibling's receipt has the same amount and family, but names another student.
          const wrong = await linked("JUS-011", null);
          const w = wrong.view(wrong.decisions);
          const split = wrong.decisions[wrong.joint.id]?.split ?? [];
          expect(splitLinkError(wrong.results, w.resolved, wrong.joint.id, split)).toContain("no correspon");
          expect(w.label("JUS-011")).toBe("Per revisar");

          const twice = await linked("JUS-010", "JUS-010");
          expect(twice.view(twice.decisions).label("JUS-010")).toBe("Per revisar");

          // A receipt already used by an automatic confirmation is not offered for any other income.
          const { results, joint, sid, auto, view } = await linked(null, null);
          const part = { studentId: sid("Ona Riera Font"), amountCents: QUOTA };
          const ids = (resolved: Parameters<typeof manualLinks>[1]) =>
            linkableReceipts(results, resolved, joint.id, part).map((r) => r.receipt.id);
          expect(ids(view({}).resolved)).toEqual(["JUS-003"]);
          expect(ids(view(auto.decisions).resolved)).toEqual([]);
        });

        it("exports the manual reconciliation with its traceability", async () => {
          const { movements, decisions, view } = await linked("JUS-010", null);
          const { resolved, views } = view(decisions);
          const wb = new ExcelJS.Workbook();
          await wb.xlsx.load(
            await buildExport(resolved, computeTotals(resolved, movements), { receipts: views, undoneIds: [] }),
          );
          expect(wb.getWorksheet("Moviments")?.rowCount).toBe(15 + 2);
          const js = wb.getWorksheet("Assignacions conjuntes");
          expect(js?.getRow(1).getCell(7).value).toBe("Justificant vinculat");
          expect(js?.getRow(2).getCell(7).value).toBe("JUS-010");
          expect(js?.getRow(3).getCell(7).value).toBeNull();
          const rows: unknown[][] = [];
          wb.getWorksheet("Justificants")?.eachRow((row) => rows.push([row.getCell(1).value, row.getCell(7).value]));
          expect(rows).toContainEqual(["JUS-010", "Conciliat manualment"]);
          expect(rows).toContainEqual(["JUS-011", "Per revisar"]);
          const trace = wb.getWorksheet("Traçabilitat")?.getRow(16);
          expect(trace?.getCell(5).value).toBe("JUS-010");
          expect(String(trace?.getCell(6).value)).toContain("JUS-010 (Nil Bosch Sala)");
        });
      });
    });
  });
});

describe("Secretaria AFA (bústia simulada)", () => {
  const byId = (views: MailView[], id: string) => {
    const v = views.find((x) => x.mail.id === id);
    if (!v) throw new Error(`missing ${id}`);
    return v;
  };

  it("suggests a group with a short reason for each invented mail", () => {
    const views = viewMails(buildSampleMails(), {});
    expect(views.length).toBeGreaterThanOrEqual(4);
    expect(byId(views, "COR-001").category).toBe("quotes");
    expect(byId(views, "COR-002").category).toBe("altes");
    expect(byId(views, "COR-003").category).toBe("consultes");
    expect(byId(views, "COR-004").category).toBe("revisar");
    for (const v of views) expect(v.suggestion.reason.length).toBeGreaterThan(10);
  });

  it("sends ambiguous mails to review instead of guessing", () => {
    const views = viewMails(buildSampleMails(), {});
    expect(byId(views, "COR-004").suggestion.reason).toContain("no diu alumne, curs ni porta justificant");
    expect(byId(views, "COR-006").category).toBe("revisar");
    expect(byId(views, "COR-006").suggestion.reason).toContain("Barreja temes");
  });

  it("never confirms a payment in a draft, and marks every draft as simulated", () => {
    for (const mail of buildSampleMails()) {
      for (const category of MAIL_CATEGORY_ORDER) {
        const draft = buildDraft(mail, category);
        if (category === "publicitat") {
          expect(draft).toBe("");
          continue;
        }
        expect(draft.startsWith(DRAFT_MARK)).toBe(true);
        expect(draft.endsWith("\n\nSalutacions,\nSecretaria AFA (demo amb dades inventades)")).toBe(true);
        expect(draft).not.toMatch(/https?:|www\.|@/);
        expect(draft).not.toMatch(/hem rebut (el|l'|la) (pagament|ingrés|transferència)|consta com a pagad|està pagad|confirmem/i);
      }
    }
    expect(buildDraft(byId(viewMails(buildSampleMails(), {}), "COR-001").mail, "quotes")).toContain(
      "Un justificant no acredita l'ingrés",
    );
  });

  it("does not duplicate mails when the sync is repeated, and keeps edited groups and drafts", () => {
    const first = mergeMails([], buildSampleMails());
    const edits: Record<string, MailEdit> = {
      "COR-004": { category: "quotes" },
      "COR-003": { draft: "Text meu" },
    };
    const second = mergeMails(first.mails, buildSampleMails());
    expect(second.added).toBe(0);
    expect(second.mails).toHaveLength(first.mails.length);
    const views = viewMails(second.mails, edits);
    expect(byId(views, "COR-004").category).toBe("quotes");
    expect(byId(views, "COR-004").categoryEdited).toBe(true);
    expect(byId(views, "COR-003").draft).toBe("Text meu");
    expect(byId(views, "COR-003").draftEdited).toBe(true);
  });

  it("keeps the six family mails and adds four invented ones in «Centre» and «Publicitat»", () => {
    const views = viewMails(buildSampleMails(), {});
    expect(views).toHaveLength(10);
    expect(views.filter((v) => v.category === "centre").map((v) => v.mail.id)).toEqual(["COR-007", "COR-008"]);
    expect(views.filter((v) => v.category === "publicitat").map((v) => v.mail.id)).toEqual(["COR-009", "COR-010"]);
    expect(MAIL_CATEGORY_ORDER).toContain("centre");
    expect(MAIL_CATEGORY_ORDER).toContain("publicitat");
    for (const v of views) expect(`${v.mail.sender} ${v.mail.subject} ${v.mail.body}`).not.toMatch(/https?:|www\.|@|\.(cat|com|org|es)\b/);
  });

  it("highlights the date and agenda of a meeting and drafts a reply that depends on the board", () => {
    const v = byId(viewMails(buildSampleMails(), {}), "COR-007");
    expect(v.highlights).toEqual([
      { label: "Data", value: "dimecres 20 de gener de 2027" },
      { label: "Ordre del dia", value: "ús del gimnàs per a extraescolars, calendari de festes i incidències del menjador" },
    ]);
    expect(v.draft).toContain("dimecres 20 de gener de 2027");
    expect(v.draft).toContain("depèn de la disponibilitat de la junta");
    expect(v.draft).toContain("no confirma l'assistència");
    expect(v.draft).not.toMatch(/hi assistirem|confirmem/i);
  });

  it("highlights the date and timetable of a circular and proposes a text to review before spreading", () => {
    const v = byId(viewMails(buildSampleMails(), {}), "COR-008");
    expect(v.highlights).toEqual([
      { label: "Data", value: "22 de gener de 2027" },
      { label: "Horari", value: "de 9.00 a 13.30" },
    ]);
    expect(v.draft).toContain("per revisar abans de difondre");
    expect(v.draft).toContain("jornada intensiva el 22 de gener de 2027. Horari: de 9.00 a 13.30.");
    expect(v.draft).toContain("fictici");
  });

  it("generates nothing to send for advertising, and infers no expiry date for the insurance offer", () => {
    const views = viewMails(buildSampleMails(), {});
    const offer = byId(views, "COR-009");
    expect(offer.draft).toBe("");
    expect(offer.draftEdited).toBe(false);
    expect(offer.advice).toContain("No cal resposta");
    const insurance = byId(views, "COR-010");
    expect(insurance.draft).toBe("");
    expect(insurance.advice).toContain("només si s'acosta el venciment");
    expect(insurance.advice).not.toMatch(/\d/);
    expect(byId(views, "COR-001").advice).toBeNull();
  });

  it("keeps a hand-written draft word for word when the mail is moved to «Publicitat» and re-synced", () => {
    const mine = "Text meu\n\n\nSignat a mà";
    const edits: Record<string, MailEdit> = { "COR-003": { category: "publicitat", draft: mine } };
    const again = mergeMails(mergeMails([], buildSampleMails()).mails, buildSampleMails());
    const v = byId(viewMails(again.mails, edits), "COR-003");
    expect(v.category).toBe("publicitat");
    expect(v.draft).toBe(mine);
    expect(v.draftEdited).toBe(true);
  });

  it("points the receipt mail at a receipt that has no income, without touching the accounts", async () => {
    const { movements, students } = await loadSample();
    const results = reconcileReceipts(buildSampleReceipts(), students, movements);
    const mail = byId(viewMails(buildSampleMails(), {}), "COR-001").mail;
    expect(results.find((r) => r.receipt.id === mail.receiptId)?.status).toBe("sense_ingres");
    expect(movements).toHaveLength(15);
    expect(movements.filter((m) => m.amountCents === 7000)).toHaveLength(1);
    expect(movements.reduce((a, m) => a + m.amountCents, 0)).toBe(106595);
  });
});

describe("Resum de dalt: dues xifres", () => {
  async function setup() {
    const { movements, students } = await loadSample();
    const proposals = proposeAll(movements, students, QUOTA);
    const id = (name: string) => students.find((s) => s.name === name)?.id ?? null;
    const summary = (decisions: Record<string, Decision>) => {
      const resolved = resolveAll(movements, students, proposals, decisions, QUOTA);
      return { ...reviewSummary(resolved), totals: computeTotals(resolved, movements), resolved };
    };
    return { movements, id, summary };
  }

  it("adds a fee only while it is confirmed, by hand or automatically, and takes it back when undone", async () => {
    const { movements, id, summary } = await setup();
    const fee = find(movements, "Martina Soler Vidal");
    const student = id("Martina Soler Vidal");
    const before = summary({});
    expect(before.confirmedFeesCents).toBe(0);

    const manual = summary({ [fee.id]: { category: "quotes", studentId: student, confirmed: true } });
    expect(manual.confirmedFeesCents).toBe(3500);
    expect(manual.toReviewCount).toBe(before.toReviewCount - 1);

    const auto = summary({
      [fee.id]: { category: "quotes", studentId: student, confirmed: true, auto: { receiptId: "J-1", reason: "" } },
    });
    expect(auto.confirmedFeesCents).toBe(3500);

    // A chosen but unconfirmed fee is still pending, exactly as after «Desfés».
    const pending = summary({ [fee.id]: { category: "quotes", studentId: student, confirmed: false } });
    expect(pending.confirmedFeesCents).toBe(0);
    expect(pending.toReviewCount).toBe(before.toReviewCount);
  });

  it("counts a 70 € income assigned to two 35 € fees as 70 €, not 140 €", async () => {
    const { movements, id, summary } = await setup();
    const joint = find(movements, "germans Nil i Mar");
    const s = summary({
      [joint.id]: {
        category: "quotes",
        studentId: null,
        confirmed: true,
        split: [
          { studentId: id("Nil Bosch Sala"), amountCents: QUOTA },
          { studentId: id("Mar Bosch Sala"), amountCents: QUOTA },
        ],
      },
    });
    expect(s.confirmedFeesCents).toBe(7000);
  });

  it("leaves other confirmed incomes out and counts every pending row once", async () => {
    const { movements, summary } = await setup();
    const before = summary({});
    // Rows with a duplicate warning are pending like any other: one row, one count.
    expect(before.resolved.some((r) => r.proposal.duplicate && r.effectiveCategory === "pendent")).toBe(true);
    expect(before.toReviewCount).toBe(before.resolved.filter((r) => r.effectiveCategory === "pendent").length);
    expect(before.toReviewCount).toBe(before.totals.byCategory.find((c) => c.category === "pendent")?.count);

    const other = before.resolved.find((r) => r.movement.amountCents > 0 && r.proposal.match === null);
    if (!other) throw new Error("no other income in the sample");
    const s = summary({ [other.movement.id]: { category: "altres_ingressos", studentId: null, confirmed: true } });
    expect(s.confirmedFeesCents).toBe(0);
    expect(s.toReviewCount).toBe(before.toReviewCount - 1);
    expect(s.totals.balanced).toBe(true);
    expect(movements).toHaveLength(s.totals.importedCount);
  });
});

describe("Excel: Famílies sòcies", () => {
  async function setup() {
    const { movements, students } = await loadSample();
    const proposals = proposeAll(movements, students, QUOTA);
    const results = reconcileReceipts(buildSampleReceipts(), students, movements);
    const plans = planAutoConfirmations(results, students, proposals, QUOTA);
    const auto = applyAutoConfirmations({}, plans, {});
    const id = (name: string) => {
      const student = students.find((s) => s.name === name);
      if (!student) throw new Error(`missing ${name}`);
      return student.id;
    };
    async function workbook(decisions: Record<string, Decision>) {
      const resolved = resolveAll(movements, students, proposals, decisions, QUOTA);
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(await buildExport(resolved, computeTotals(resolved, movements), {
        receipts: describeReceipts(results, plans, decisions, {}), undoneIds: [],
      }));
      const sheet = wb.getWorksheet("Famílies sòcies");
      if (!sheet) throw new Error("missing Famílies sòcies");
      expect(sheet.getRow(1).values).toEqual([, "Alumne", "Curs", "Quota pagada"]);
      const rows: unknown[][] = [];
      sheet.eachRow((row, n) => {
        if (n === 1) return;
        expect(row.getCell(3).type).toBe(ExcelJS.ValueType.Number);
        rows.push([row.getCell(1).value, row.getCell(2).value, row.getCell(3).value]);
      });
      return { wb, rows };
    }
    return { movements, id, auto, workbook };
  }

  it("excludes pending fees and receipts without income before any confirmation", async () => {
    const { workbook } = await setup();
    expect((await workbook({})).rows).toEqual([]);
  });

  it("includes manual and automatic confirmations, but not pending or receipt-only students", async () => {
    const { movements, id, auto, workbook } = await setup();
    const martina = find(movements, "Martina Soler Vidal");
    const manual: Decision = { category: "quotes", studentId: id("Martina Soler Vidal"), confirmed: true };
    expect((await workbook({ [martina.id]: manual })).rows).toEqual([["Martina Soler Vidal", "3r A", 35]]);
    const combined = await workbook({ ...auto.decisions, [martina.id]: manual });
    expect(combined.rows).toEqual([
      ["Martina Soler Vidal", "3r A", 35], ["Pol Ferrer Roca", "1r B", 35], ["Ona Riera Font", "P5", 35],
    ]);
    // Clara and Jan have identified receipts but no income; Biel's duplicate fees remain pending.
    expect(combined.rows.flat()).not.toContain("Clara Mas Ribas");
    expect(combined.rows.flat()).not.toContain("Jan Soler Camps");
    expect(combined.rows.flat()).not.toContain("Biel Costa Pons");
  });

  it("exports a confirmed 70 euro split as two numeric 35 euro fees, never the whole income", async () => {
    const { movements, id, workbook } = await setup();
    const joint = find(movements, "germans Nil i Mar");
    const decision: Decision = { category: "quotes", studentId: null, confirmed: true, split: [
      { studentId: id("Nil Bosch Sala"), amountCents: QUOTA },
      { studentId: id("Mar Bosch Sala"), amountCents: QUOTA },
    ] };
    const { wb, rows } = await workbook({ [joint.id]: decision });
    expect(rows).toEqual([["Nil Bosch Sala", "4t B", 35], ["Mar Bosch Sala", "P3", 35]]);
    expect(wb.getWorksheet("Moviments")?.getRow(joint.row).getCell(7).value).toBe(70);
    expect((await workbook({ [joint.id]: { ...decision, confirmed: false } })).rows).toEqual([]);
  });

  it("drops undone automatic and manual confirmations and deduplicates confirmed students", async () => {
    const { movements, id, auto, workbook } = await setup();
    const martina = find(movements, "Martina Soler Vidal");
    const pol = find(movements, "Pol Ferrer Roca");
    const decisions = { ...auto.decisions };
    delete decisions[martina.id];
    delete decisions[pol.id];
    expect((await workbook(decisions)).rows).toEqual([["Ona Riera Font", "P5", 35]]);
    const duplicateFees = movements.filter((m) => m.concept.includes("Biel Costa Pons"));
    expect(duplicateFees).toHaveLength(2);
    const duplicated: Record<string, Decision> = {};
    for (const movement of duplicateFees) duplicated[movement.id] = {
      category: "quotes", studentId: id("Biel Costa Pons"), confirmed: true,
    };
    expect((await workbook(duplicated)).rows).toEqual([["Biel Costa Pons", "6è A", 35]]);
    for (const movement of duplicateFees) duplicated[movement.id] = {
      category: "quotes", studentId: id("Biel Costa Pons"), confirmed: false,
    };
    expect((await workbook(duplicated)).rows).toEqual([]);
  });
});

describe("Justificant compartit d'un ingrés conjunt", () => {
  async function setup(extra: Movement[] = []) {
    const sample = await loadSample();
    const movements = [...sample.movements, ...extra];
    const { students } = sample;
    const proposals = proposeAll(movements, students, QUOTA);
    const results = reconcileReceipts(buildSampleReceipts(), students, movements);
    const plans = planAutoConfirmations(results, students, proposals, QUOTA);
    const auto = applyAutoConfirmations({}, plans, {});
    const joint = find(movements, "germans Nil i Mar");
    const sid = (name: string) => {
      const s = students.find((x) => x.name === name);
      if (!s) throw new Error(`missing ${name}`);
      return s.id;
    };
    const split = (a: string | null, b: string | null, second = "Mar Bosch Sala"): Decision => ({
      category: "quotes",
      studentId: null,
      confirmed: true,
      split: [
        { studentId: sid("Nil Bosch Sala"), amountCents: QUOTA, receiptId: a },
        { studentId: sid(second), amountCents: QUOTA, receiptId: b },
      ],
    });
    const view = (decisions: Record<string, Decision>) => {
      const resolved = resolveAll(movements, students, proposals, decisions, QUOTA);
      const views = describeReceipts(results, plans, decisions, {}, manualLinks(results, resolved));
      const of = (id: string) => views.filter((v) => v.result.receipt.id === id);
      const fees = computeTotals(resolved, movements).byCategory.find((c) => c.category === "quotes");
      return { resolved, views, of, label: (id: string) => of(id)[0]?.label, feesCents: fees?.incomeCents ?? 0 };
    };
    async function workbook(decisions: Record<string, Decision>) {
      const { resolved, views } = view(decisions);
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(
        await buildExport(resolved, computeTotals(resolved, movements), { receipts: views, undoneIds: [] }),
      );
      const rows = (name: string) => {
        const out: unknown[][] = [];
        wb.getWorksheet(name)?.eachRow((row, n) => {
          if (n > 1) out.push((row.values as unknown[]).slice(1));
        });
        return out;
      };
      return { rows };
    }
    return { movements, results, auto, joint, sid, split, view, workbook };
  }

  it("leaves the single 70 € receipt for review until the treasurer links it, and only offers it for its own income", async () => {
    const { results, auto, joint, sid, split, view } = await setup();
    const before = view(auto.decisions);
    expect(before.label("JUS-012")).toBe("Per revisar");
    expect(before.feesCents).toBe(10500);

    const editing = view({ ...auto.decisions, [joint.id]: { ...split(null, null), confirmed: false } });
    expect(shareableReceipts(results, editing.resolved, joint.id).map((r) => r.receipt.id)).toEqual(["JUS-012"]);
    // It is not an individual receipt of either sibling, and a 35 € receipt is never a shared one.
    for (const name of ["Nil Bosch Sala", "Mar Bosch Sala"]) {
      const part = { studentId: sid(name), amountCents: QUOTA };
      expect(linkableReceipts(results, editing.resolved, joint.id, part).map((r) => r.receipt.id)).not.toContain("JUS-012");
    }
    const individual = view({ ...auto.decisions, [joint.id]: split("JUS-010", "JUS-010") });
    expect(splitLinkError(results, individual.resolved, joint.id, split("JUS-010", "JUS-010").split ?? [])).toContain("individual");
    expect(individual.label("JUS-010")).toBe("Per revisar");
    // Linked to one fee only, the shared receipt reconciles nothing.
    const half = view({ ...auto.decisions, [joint.id]: split("JUS-012", null) });
    expect(splitLinkError(results, half.resolved, joint.id, split("JUS-012", null).split ?? [])).not.toBeNull();
    expect(half.label("JUS-012")).toBe("Per revisar");
  });

  it("links one shared receipt to both fees without counting the income or the receipt twice", async () => {
    const { movements, auto, joint, split, view } = await setup();
    const { resolved, views, of, label, feesCents } = view({ ...auto.decisions, [joint.id]: split("JUS-012", "JUS-012") });
    expect(of("JUS-012")).toHaveLength(1);
    expect(label("JUS-012")).toBe("Justificant compartit · conciliat manualment");
    const link = of("JUS-012")[0]?.linked;
    expect(link?.shared).toBe(true);
    expect(link?.fees.map((f) => [f.student.name, f.amountCents])).toEqual([
      ["Nil Bosch Sala", 3500],
      ["Mar Bosch Sala", 3500],
    ]);
    expect(views.filter((v) => matchesReceiptFilter(v, "conciliat_manual"))).toHaveLength(1);
    // The siblings' individual receipts were not linked and stay as they were.
    expect(label("JUS-010")).toBe("Per revisar");
    expect(label("JUS-011")).toBe("Per revisar");
    expect(feesCents).toBe(17500);
    expect(reviewSummary(resolved).confirmedFeesCents).toBe(17500);
    const totals = computeTotals(resolved, movements);
    expect(totals.incomeCents - totals.expenseCents).toBe(106595);
    expect(movements.filter((m) => m.amountCents === 7000)).toHaveLength(1);
  });

  it("refuses a shared receipt for other students or one already reconciled with another income", async () => {
    const copy = (await loadSample()).movements.find((m) => m.amountCents === 7000);
    if (!copy) throw new Error("missing joint income");
    const second: Movement = { ...copy, id: "extra-joint", date: "2026-11-13", row: 99 };
    const { results, auto, joint, split, view } = await setup([second]);

    const other = split("JUS-012", "JUS-012", "Ona Riera Font");
    const wrong = view({ [joint.id]: other });
    expect(splitLinkError(results, wrong.resolved, joint.id, other.split ?? [])).toContain("no anomena Ona Riera Font");
    expect(wrong.label("JUS-012")).toBe("Per revisar");

    const taken = view({ ...auto.decisions, [joint.id]: split("JUS-012", "JUS-012") });
    expect(shareableReceipts(results, taken.resolved, second.id)).toEqual([]);
    expect(splitLinkError(results, taken.resolved, second.id, split("JUS-012", "JUS-012").split ?? [])).toContain(
      "ja està conciliat amb un altre ingrés",
    );
  });

  it("exports one movement of 70 €, one receipt entry and two 35 € fees, marked as shared", async () => {
    const { auto, joint, split, workbook } = await setup();
    const { rows } = await workbook({ ...auto.decisions, [joint.id]: split("JUS-012", "JUS-012") });
    const seventy = rows("Moviments").filter((r) => r[6] === 70);
    expect(seventy).toHaveLength(1);
    expect(seventy[0]?.[4]).toBe("Nil Bosch Sala + Mar Bosch Sala");
    const receipt = rows("Justificants").filter((r) => r[0] === "JUS-012");
    expect(receipt).toHaveLength(1);
    expect(receipt[0]?.[3]).toBe(70);
    expect(receipt[0]?.[6]).toBe("Justificant compartit · conciliat manualment");
    const fees = rows("Assignacions conjuntes").filter((r) => typeof r[5] === "number");
    expect(fees.map((r) => [r[2], r[3], r[5], r[6]])).toEqual([
      [70, "Nil Bosch Sala", 35, "JUS-012 · Justificant compartit"],
      [70, "Mar Bosch Sala", 35, "JUS-012 · Justificant compartit"],
    ]);
    const trace = rows("Traçabilitat").filter((r) => String(r[4] ?? "").includes("JUS-012"));
    expect(trace).toHaveLength(1);
    expect(trace[0]?.[4]).toBe("JUS-012 (justificant compartit)");
    expect(String(trace[0]?.[5])).toContain("un únic justificant de 70,00 €");
    expect(rows("Famílies sòcies").filter((r) => String(r[0]).includes("Bosch Sala"))).toEqual([
      ["Nil Bosch Sala", "4t B", 35],
      ["Mar Bosch Sala", "P3", 35],
    ]);
  });

  it("undoes both links at once and touches no other fee or receipt", async () => {
    const { auto, joint, split, view, workbook } = await setup();
    const confirmed = { ...auto.decisions, [joint.id]: split("JUS-012", "JUS-012") };
    const labelsBefore = view(auto.decisions).views.map((v) => v.label);
    const undone = { ...confirmed };
    delete undone[joint.id];
    const after = view(undone);
    expect(after.label("JUS-012")).toBe("Per revisar");
    expect(after.views.map((v) => v.label)).toEqual(labelsBefore);
    expect(after.feesCents).toBe(10500);
    const { rows } = await workbook(undone);
    expect(rows("Famílies sòcies")).toEqual([
      ["Martina Soler Vidal", "3r A", 35],
      ["Pol Ferrer Roca", "1r B", 35],
      ["Ona Riera Font", "P5", 35],
    ]);
    expect(rows("Assignacions conjuntes").filter((r) => typeof r[5] === "number")).toEqual([]);
  });
});
