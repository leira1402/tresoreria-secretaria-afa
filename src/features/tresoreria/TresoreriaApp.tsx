import { AlertTriangle, Check, Download, FileSpreadsheet, Lock, Split, Undo2, Upload } from "lucide-react";
import { useMemo, useRef, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import {
  buildExport,
  buildSampleMovements,
  buildSampleStudents,
  ImportError,
  parseMovements,
  parseStudents,
} from "./excel";
import {
  allowedCategories,
  computeTotals,
  formatDate,
  parseAmountText,
  proposeAll,
  resolveAll,
  reviewSummary,
} from "./matching";
import { ReceiptsSection } from "./ReceiptsSection";
import {
  applyAutoConfirmations,
  buildSampleReceipts,
  describeReceipts,
  keepValidAuto,
  linkableReceipts,
  manualLinks,
  shareableReceipts,
  sharedReceiptId,
  mergeReceipts,
  planAutoConfirmations,
  reconcileReceipts,
  splitLinkError,
} from "./receipts";
import { SAMPLE_QUOTA_EUROS } from "./sample-data";
import { buildSampleMails, mergeMails, viewMails, type Mail, type MailEdit } from "./secretaria";
import { SecretariaSection } from "./SecretariaSection";
import {
  CATEGORY_LABELS,
  MATCH_LABELS,
  type AutoBlock,
  type CategoryId,
  type Decision,
  type MatchLevel,
  type Movement,
  type Receipt,
  type ReceiptFilter,
  type ReceiptResult,
  type ResolvedMovement,
  type Student,
} from "./types";

export type ReviewFilter = "tots" | "per-confirmar" | "quotes" | "duplicats";

const FILTER_LABELS: Record<ReviewFilter, string> = {
  tots: "Tots",
  "per-confirmar": "Per confirmar",
  quotes: "Possibles quotes",
  duplicats: "Possibles duplicats",
};

interface Notice {
  kind: "error" | "info" | "ok";
  text: string;
  details?: string[];
}

interface LoadedFile {
  name: string;
  hash: string;
  count: number;
}

const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

const euro = new Intl.NumberFormat("ca-ES", { style: "currency", currency: "EUR" });
const formatEuro = (cents: number) => euro.format(cents / 100);

function downloadBlob(data: ArrayBuffer, filename: string) {
  const url = URL.createObjectURL(new Blob([data], { type: XLSX_MIME }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

async function sha256(data: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function errorNotice(error: unknown): Notice {
  if (error instanceof ImportError) return { kind: "error", text: error.message, details: error.details };
  return { kind: "error", text: "No s'ha pogut llegir el fitxer. Ha de ser un Excel en format .xlsx." };
}

export function TresoreriaApp({
  filter,
  onFilterChange,
  receiptFilter,
  onReceiptFilterChange,
}: {
  filter: ReviewFilter;
  onFilterChange: (filter: ReviewFilter) => void;
  receiptFilter: ReceiptFilter;
  onReceiptFilterChange: (filter: ReceiptFilter) => void;
}) {
  // Everything lives in component state only: closing or reloading the tab discards it.
  const [movements, setMovements] = useState<Movement[]>([]);
  const [movementFiles, setMovementFiles] = useState<LoadedFile[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [studentsFile, setStudentsFile] = useState<LoadedFile | null>(null);
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const [quotaText, setQuotaText] = useState(SAMPLE_QUOTA_EUROS.toFixed(2).replace(".", ","));
  const [movementsNotice, setMovementsNotice] = useState<Notice | null>(null);
  const [studentsNotice, setStudentsNotice] = useState<Notice | null>(null);
  const [exportNotice, setExportNotice] = useState<Notice | null>(null);
  // Simulated receipts. A sync may confirm an income only on an unambiguous triple match.
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  // Movements a sync must leave alone for the rest of the session.
  const [autoBlocked, setAutoBlocked] = useState<Record<string, AutoBlock>>({});
  const [receiptsNotice, setReceiptsNotice] = useState<string | null>(null);
  // Simulated inbox. The secretary's edits are keyed by mail id, so a new sync never touches them.
  const [mails, setMails] = useState<Mail[]>([]);
  const [mailEdits, setMailEdits] = useState<Record<string, MailEdit>>({});
  const mailViews = useMemo(() => viewMails(mails, mailEdits), [mails, mailEdits]);

  const parsedQuota = parseAmountText(quotaText);
  const quotaCents = parsedQuota !== null && parsedQuota > 0 ? parsedQuota : null;

  const proposals = useMemo(
    () => proposeAll(movements, students, quotaCents),
    [movements, students, quotaCents],
  );
  const receiptResults = useMemo(
    () => reconcileReceipts(receipts, students, movements),
    [receipts, students, movements],
  );
  const plans = useMemo(
    () => planAutoConfirmations(receiptResults, students, proposals, quotaCents),
    [receiptResults, students, proposals, quotaCents],
  );
  // An automatic confirmation only holds while its triple match does.
  const activeDecisions = useMemo(() => keepValidAuto(decisions, plans), [decisions, plans]);
  const resolved = useMemo(
    () => resolveAll(movements, students, proposals, activeDecisions, quotaCents),
    [movements, students, proposals, activeDecisions, quotaCents],
  );
  const totals = useMemo(() => computeTotals(resolved, movements), [resolved, movements]);
  // Explicit receipt links live inside the split decision, so undoing the split drops them.
  const links = useMemo(() => manualLinks(receiptResults, resolved), [receiptResults, resolved]);
  const receiptViews = useMemo(
    () => describeReceipts(receiptResults, plans, activeDecisions, autoBlocked, links),
    [receiptResults, plans, activeDecisions, autoBlocked, links],
  );

  function syncSampleReceipts() {
    const merged = mergeReceipts(receipts, buildSampleReceipts());
    const nextPlans = planAutoConfirmations(
      reconcileReceipts(merged.receipts, students, movements),
      students,
      proposals,
      quotaCents,
    );
    const auto = applyAutoConfirmations(keepValidAuto(decisions, nextPlans), nextPlans, autoBlocked);
    setReceipts(merged.receipts);
    setDecisions(auto.decisions);
    // Same button, same sync: the invented inbox is merged by id and its edits are left alone.
    const inbox = mergeMails(mails, buildSampleMails());
    setMails(inbox.mails);
    const mailText =
      inbox.added > 0
        ? ` Bústia simulada: s'han afegit ${inbox.added} correus de mostra.`
        : ` Cap correu nou: els ${inbox.mails.length} de mostra ja hi eren i es conserven les teves edicions.`;
    const added =
      merged.added > 0
        ? `S'han afegit ${merged.added} justificants de mostra.`
        : `Cap justificant nou: els ${merged.receipts.length} de mostra ja hi eren i no s'ha duplicat res.`;
    const confirmed =
      auto.applied > 0
        ? ` ${auto.applied} ${auto.applied === 1 ? "ingrés confirmat" : "ingressos confirmats"} automàticament per triple coincidència; es poden desfer al pas 2.`
        : " Cap confirmació automàtica nova.";
    const respected =
      auto.respected > 0
        ? ` ${auto.respected} ${auto.respected === 1 ? "ingrés no s'ha tocat perquè la tresorera ja l'havia decidit o desfet" : "ingressos no s'han tocat perquè la tresorera ja els havia decidit o desfet"}.`
        : "";
    setReceiptsNotice(`Simulació: ${added}${confirmed}${respected}${mailText}`);
  }

  async function importMovements(file: File) {
    try {
      const data = await file.arrayBuffer();
      const hash = await sha256(data);
      if (movementFiles.some((f) => f.hash === hash)) {
        setMovementsNotice({
          kind: "info",
          text: `«${file.name}» ja estava importat: és exactament el mateix fitxer i no s'ha tornat a carregar.`,
        });
        return;
      }
      const parsed = await parseMovements(data, file.name, hash.slice(0, 10));
      setMovements((prev) => [...prev, ...parsed]);
      setMovementFiles((prev) => [...prev, { name: file.name, hash, count: parsed.length }]);
      setMovementsNotice({
        kind: "ok",
        text: `S'han importat ${parsed.length} moviments de «${file.name}».`,
      });
    } catch (error) {
      setMovementsNotice(errorNotice(error));
    }
  }

  async function importStudents(file: File) {
    try {
      const data = await file.arrayBuffer();
      const hash = await sha256(data);
      if (studentsFile?.hash === hash) {
        setStudentsNotice({
          kind: "info",
          text: `«${file.name}» ja estava importat: és exactament el mateix fitxer i no s'ha tornat a carregar.`,
        });
        return;
      }
      const parsed = await parseStudents(data);
      const replaced = studentsFile !== null;
      setStudents(parsed);
      setStudentsFile({ name: file.name, hash, count: parsed.length });
      setStudentsNotice({
        kind: "ok",
        text: `S'han importat ${parsed.length} inscripcions de «${file.name}».${replaced ? " Substitueixen la llista anterior." : ""}`,
      });
    } catch (error) {
      setStudentsNotice(errorNotice(error));
    }
  }

  function clearAll() {
    setMovements([]);
    setMovementFiles([]);
    setStudents([]);
    setStudentsFile(null);
    setDecisions({});
    setMovementsNotice(null);
    setStudentsNotice(null);
    setExportNotice(null);
    setReceipts([]);
    setReceiptsNotice(null);
    setMails([]);
    setMailEdits({});
    // Undone automatic confirmations stay undone until the tab closes.
    setAutoBlocked((prev) => Object.fromEntries(Object.entries(prev).filter(([, v]) => v === "desfet")));
  }

  function setDecision(id: string, decision: Decision | null) {
    const undoesAuto = decision === null && Boolean(activeDecisions[id]?.auto);
    setAutoBlocked((prev) =>
      prev[id] === "desfet" ? prev : { ...prev, [id]: undoesAuto ? "desfet" : "manual" },
    );
    setDecisions((prev) => {
      const next = { ...prev };
      if (decision) next[id] = decision;
      else delete next[id];
      return next;
    });
  }

  async function exportReview() {
    try {
      const undoneIds = Object.keys(autoBlocked).filter((id) => autoBlocked[id] === "desfet");
      downloadBlob(
        await buildExport(resolved, totals, { receipts: receiptViews, undoneIds }),
        "tresoreria-afa-revisio.xlsx",
      );
      setExportNotice({
        kind: "ok",
        text: `S'ha generat l'Excel amb ${totals.count} moviments al teu navegador.`,
      });
    } catch {
      setExportNotice({ kind: "error", text: "No s'ha pogut generar l'Excel. Torna-ho a provar." });
    }
  }

  const visible = resolved.filter((r) => {
    if (filter === "per-confirmar") return !r.confirmed && r.effectiveCategory === "pendent";
    if (filter === "quotes") return r.proposal.match !== null;
    if (filter === "duplicats") return r.proposal.duplicate;
    return true;
  });
  const summary = reviewSummary(resolved);
  const pendingCount = summary.toReviewCount;
  const bothImported = movementFiles.length > 0 && studentsFile !== null;
  const hasData = movements.length > 0 || students.length > 0 || receipts.length > 0 || mails.length > 0;

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border bg-card">
        <div className="relative mx-auto flex max-w-6xl flex-col gap-4 px-5 py-8 sm:flex-row sm:items-end sm:justify-between">
          {bothImported ? (
            // Sits in the header's own top padding, so nothing below it moves or gets covered.
            <dl
              aria-label="Resum de tresoreria"
              data-testid="top-summary"
              className="absolute inset-x-5 top-2 flex justify-between gap-4 text-xs whitespace-nowrap text-muted-foreground sm:justify-end sm:gap-6"
            >
              <div className="flex items-baseline gap-1.5">
                <dt>Quotes confirmades</dt>
                <dd className="font-semibold text-foreground tabular-nums" data-testid="summary-fees">
                  {formatEuro(summary.confirmedFeesCents)}
                </dd>
              </div>
              <div className="flex items-baseline gap-1.5">
                <dt>Moviments per revisar</dt>
                <dd className="font-semibold text-foreground tabular-nums" data-testid="summary-review">
                  {summary.toReviewCount}
                </dd>
              </div>
            </dl>
          ) : null}
          <div className="min-w-0">
            <p className="text-xs font-semibold tracking-[0.18em] text-muted-foreground uppercase">
              Demo · dades inventades
            </p>
            <h1 className="mt-1 font-display text-4xl font-semibold tracking-tight text-foreground sm:text-5xl">
              Tresoreria + Secretaria AFA
            </h1>
            <p className="mt-2 max-w-xl text-sm text-muted-foreground">
              Comprova les quotes i ordena els moviments bancaris en tres passos: importa, revisa i
              exporta. A «Secretaria», una bústia simulada amb classificació suggerida i esborranys de resposta.
            </p>
          </div>
          <p className="flex max-w-xs items-start gap-2 rounded-md border border-border bg-muted px-3 py-2 text-xs text-muted-foreground">
            <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            Els fitxers es llegeixen només en aquest navegador. No s'envia ni es desa res: en tancar
            la pestanya, la revisió desapareix.
          </p>
        </div>
      </header>

      <main className="mx-auto flex max-w-6xl flex-col gap-12 px-5 py-10">
        <Step
          number={1}
          title="Importa"
          intro="Carrega l'Excel de moviments del banc i l'Excel d'inscripcions de l'AFA."
          aside={
            hasData ? (
              <Button variant="outline" size="sm" onClick={clearAll}>
                Buida-ho tot
              </Button>
            ) : null
          }
        >
          <div className="grid gap-5 md:grid-cols-2">
            <ImportCard
              title="Moviments bancaris"
              columns="Data, Concepte, Import i, si hi consta, Ordenant (qui paga)"
              inputLabel="Fitxer de moviments"
              sampleLabel="Baixa la mostra de moviments"
              onFile={importMovements}
              onSample={async () => downloadBlob(await buildSampleMovements(), "mostra-moviments.xlsx")}
              notice={movementsNotice}
              loaded={movementFiles.map((f) => `${f.name} · ${f.count} moviments`)}
            />
            <ImportCard
              title="Inscripcions AFA"
              columns="Alumne i Curs"
              inputLabel="Fitxer d'inscripcions"
              sampleLabel="Baixa la mostra d'inscripcions"
              onFile={importStudents}
              onSample={async () => downloadBlob(await buildSampleStudents(), "mostra-inscripcions.xlsx")}
              notice={studentsNotice}
              loaded={studentsFile ? [`${studentsFile.name} · ${studentsFile.count} alumnes`] : []}
            />
          </div>
        </Step>

        <ReceiptsSection
          views={receiptViews}
          notice={receiptsNotice}
          onSync={syncSampleReceipts}
          filter={receiptFilter}
          onFilterChange={onReceiptFilterChange}
        />

        <Step
          number={2}
          title="Revisa"
          intro="Cada ingrés queda pendent fins que el confirmes o el corregeixes. Només es confirma sol, i es pot desfer, quan un justificant simulat dona una triple coincidència inequívoca."
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium text-foreground">Import de la quota (€)</span>
              <input
                value={quotaText}
                onChange={(e) => setQuotaText(e.target.value)}
                inputMode="decimal"
                aria-invalid={quotaCents === null}
                className="h-9 w-36 rounded-md border border-input bg-card px-3 text-sm tabular-nums outline-hidden focus-visible:ring-3 focus-visible:ring-ring/40 aria-invalid:border-destructive"
              />
              <span className={cn("text-xs", quotaCents === null ? "text-destructive" : "text-muted-foreground")}>
                {quotaCents === null
                  ? "Escriu un import vàlid, per exemple 35,00."
                  : "Només filtra quins ingressos poden ser una quota."}
              </span>
            </label>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Filtre de moviments">
              {(Object.keys(FILTER_LABELS) as ReviewFilter[]).map((f) => (
                <button
                  key={f}
                  type="button"
                  aria-pressed={filter === f}
                  onClick={() => onFilterChange(f)}
                  className={cn(
                    "rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                    filter === f
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card text-muted-foreground hover:bg-accent hover:text-accent-foreground",
                  )}
                >
                  {FILTER_LABELS[f]}
                </button>
              ))}
            </div>
          </div>

          {movements.length === 0 ? (
            <EmptyState>Encara no hi ha moviments. Importa'n un fitxer al pas 1.</EmptyState>
          ) : (
            <>
              <p className="text-sm text-muted-foreground" data-testid="review-summary">
                {movements.length} moviments importats · {pendingCount} pendents de revisar
                {students.length === 0 ? " · sense inscripcions carregades, no es pot proposar cap alumne" : ""}
              </p>
              <div className="overflow-x-auto rounded-md border border-border bg-card">
                <table className="w-full min-w-[980px] border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-border bg-muted text-left text-xs tracking-wide text-muted-foreground uppercase">
                      <th className="px-3 py-2.5 font-semibold">Data</th>
                      <th className="px-3 py-2.5 font-semibold">Concepte original</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Import</th>
                      <th className="px-3 py-2.5 font-semibold">Proposta</th>
                      <th className="px-3 py-2.5 font-semibold">Categoria i alumne</th>
                      <th className="px-3 py-2.5 font-semibold">Revisió</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map((r) => (
                      <ReviewRow
                        key={r.movement.id}
                        r={r}
                        students={students}
                        quotaCents={quotaCents}
                        undone={autoBlocked[r.movement.id] === "desfet"}
                        receiptResults={receiptResults}
                        resolved={resolved}
                        onDecision={setDecision}
                      />
                    ))}
                    {visible.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-3 py-8 text-center text-muted-foreground">
                          Cap moviment amb aquest filtre.
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </Step>

        <Step
          number={3}
          title="Exporta"
          intro="Un Excel amb una fila per moviment i els totals per categoria, pendents inclosos, més fulls a part amb les assignacions conjuntes, la traçabilitat i els justificants."
        >
          {movements.length === 0 ? (
            <EmptyState>Els totals apareixeran quan hi hagi moviments importats.</EmptyState>
          ) : (
            <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
              <div className="overflow-x-auto rounded-md border border-border bg-card">
                <table className="w-full border-collapse text-sm" data-testid="totals-table">
                  <thead>
                    <tr className="border-b border-border bg-muted text-left text-xs tracking-wide text-muted-foreground uppercase">
                      <th className="px-3 py-2.5 font-semibold">Categoria</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Moviments</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Ingressos</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Despeses</th>
                    </tr>
                  </thead>
                  <tbody>
                    {totals.byCategory.map((c) => (
                      <tr key={c.category} className="border-b border-border">
                        <td className="px-3 py-2.5">{CATEGORY_LABELS[c.category]}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{c.count}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{formatEuro(c.incomeCents)}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{formatEuro(c.expenseCents)}</td>
                      </tr>
                    ))}
                    <tr className="font-semibold">
                      <td className="px-3 py-2.5">Total</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{totals.count}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{formatEuro(totals.incomeCents)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{formatEuro(totals.expenseCents)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <div className="flex flex-col gap-3">
                <p
                  className={cn(
                    "rounded-md px-3 py-2 text-sm",
                    totals.balanced ? "bg-ok-soft text-ok" : "bg-alert-soft text-alert",
                  )}
                >
                  {totals.balanced
                    ? `Els totals quadren amb els ${totals.importedCount} moviments importats (saldo ${formatEuro(totals.importedIncomeCents - totals.importedExpenseCents)}).`
                    : "Els totals no quadren amb els moviments importats."}
                </p>
                <Button onClick={() => void exportReview()}>
                  <Download aria-hidden />
                  Exporta l'Excel
                </Button>
                {pendingCount > 0 ? (
                  <p className="text-xs text-muted-foreground">
                    Encara hi ha {pendingCount} moviments pendents: s'exporten a «Pendents de revisar».
                  </p>
                ) : null}
                {exportNotice ? <NoticeBox notice={exportNotice} /> : null}
              </div>
            </div>
          )}
        </Step>

        <SecretariaSection
          views={mailViews}
          receiptViews={receiptViews}
          onEdit={(id, edit) => setMailEdits((prev) => ({ ...prev, [id]: edit }))}
        />
      </main>
    </div>
  );
}

function Step({
  number,
  title,
  intro,
  aside,
  children,
}: {
  number: number;
  title: string;
  intro: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={`pas-${number}`} className="flex flex-col gap-5">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-4 border-b border-foreground/80 pb-3">
        <div className="flex min-w-0 items-baseline gap-4">
          <span className="font-display text-4xl font-medium text-primary tabular-nums">{number}</span>
          <div className="min-w-0">
            <h2 id={`pas-${number}`} className="font-display text-2xl font-semibold text-foreground">
              {title}
            </h2>
            <p className="text-sm text-muted-foreground">{intro}</p>
          </div>
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

function EmptyState({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-md border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
      {children}
    </p>
  );
}

function NoticeBox({ notice }: { notice: Notice }) {
  const tone =
    notice.kind === "error"
      ? "bg-alert-soft text-alert"
      : notice.kind === "ok"
        ? "bg-ok-soft text-ok"
        : "bg-warn-soft text-warn";
  return (
    <div role={notice.kind === "error" ? "alert" : "status"} className={cn("rounded-md px-3 py-2 text-sm", tone)}>
      <p className="font-medium">{notice.text}</p>
      {notice.details && notice.details.length > 0 ? (
        <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs">
          {notice.details.map((d) => (
            <li key={d}>{d}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function ImportCard({
  title,
  columns,
  inputLabel,
  sampleLabel,
  onFile,
  onSample,
  notice,
  loaded,
}: {
  title: string;
  columns: string;
  inputLabel: string;
  sampleLabel: string;
  onFile: (file: File) => Promise<void>;
  onSample: () => Promise<void>;
  notice: Notice | null;
  loaded: string[];
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div className="flex flex-col gap-4 rounded-md border border-border bg-card p-5">
      <div>
        <h3 className="font-display text-lg font-semibold text-foreground">{title}</h3>
        <p className="mt-1 text-sm text-muted-foreground">Columnes: {columns}.</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <input
          ref={inputRef}
          type="file"
          accept=".xlsx"
          aria-label={inputLabel}
          className="sr-only"
          onChange={(e) => {
            const file = e.target.files?.[0];
            // Reset so choosing the same file again still fires a change.
            e.target.value = "";
            if (file) void onFile(file);
          }}
        />
        <Button onClick={() => inputRef.current?.click()}>
          <Upload aria-hidden />
          Tria un .xlsx
        </Button>
        <button
          type="button"
          onClick={() => void onSample()}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-primary underline underline-offset-4 hover:text-foreground"
        >
          <Download className="size-4" aria-hidden />
          {sampleLabel}
        </button>
      </div>
      {loaded.length > 0 ? (
        <ul className="space-y-1 text-sm text-foreground">
          {loaded.map((l) => (
            <li key={l} className="flex items-center gap-2">
              <FileSpreadsheet className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="min-w-0 truncate">{l}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {notice ? <NoticeBox notice={notice} /> : null}
    </div>
  );
}

const MATCH_TONES: Record<MatchLevel, string> = {
  clara: "bg-ok-soft text-ok",
  dubtosa: "bg-warn-soft text-warn",
  sense: "bg-alert-soft text-alert",
};

const selectClass =
  "h-8 w-full rounded-md border border-input bg-card px-2 text-sm outline-hidden focus-visible:ring-3 focus-visible:ring-ring/40 disabled:opacity-60";

function ReviewRow({
  r,
  students,
  quotaCents,
  undone,
  receiptResults,
  resolved,
  onDecision,
}: {
  r: ResolvedMovement;
  students: Student[];
  quotaCents: number | null;
  undone: boolean;
  receiptResults: ReceiptResult[];
  resolved: ResolvedMovement[];
  onDecision: (id: string, decision: Decision | null) => void;
}) {
  const { movement: m, proposal: p } = r;
  const split = r.split;
  const linkError = split ? splitLinkError(receiptResults, resolved, m.id, split) : null;
  // Set while one single receipt is linked to every fee of the split.
  const sharedId = split ? sharedReceiptId(split) : null;
  // Only an income of exactly two fees can be split, and only by hand.
  const canSplit = quotaCents !== null && m.amountCents === quotaCents * 2;
  const sorted = [...students].sort((a, b) => a.name.localeCompare(b.name, "ca"));
  const suggested = students.filter((s) => p.candidateIds.includes(s.id));
  const others = students
    .filter((s) => !p.candidateIds.includes(s.id))
    .sort((a, b) => a.name.localeCompare(b.name, "ca"));
  const option = (s: Student) => (
    <option key={s.id} value={s.id}>
      {s.name} · {s.course}
    </option>
  );

  return (
    <tr data-testid="movement-row" className={cn("border-b border-border align-top last:border-b-0", r.confirmed && "bg-ok-soft/40")}>
      <td className="px-3 py-3 whitespace-nowrap tabular-nums">{formatDate(m.date)}</td>
      <td className="px-3 py-3">
        <p className="text-foreground">{m.concept || "(sense concepte)"}</p>
        {m.payer ? <p className="mt-0.5 text-xs text-muted-foreground">Pista · paga: {m.payer}</p> : null}
      </td>
      <td
        className={cn(
          "px-3 py-3 text-right font-medium whitespace-nowrap tabular-nums",
          m.amountCents < 0 ? "text-alert" : "text-foreground",
        )}
      >
        {formatEuro(m.amountCents)}
      </td>
      <td className="max-w-64 px-3 py-3">
        <div className="flex flex-wrap gap-1.5">
          {p.match ? (
            <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", MATCH_TONES[p.match])}>
              {MATCH_LABELS[p.match]}
            </span>
          ) : (
            <span className="rounded-full bg-secondary px-2 py-0.5 text-xs font-semibold text-secondary-foreground">
              {CATEGORY_LABELS[p.category]}
            </span>
          )}
          {p.duplicate ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-warn-soft px-2 py-0.5 text-xs font-semibold text-warn">
              <AlertTriangle className="size-3" aria-hidden />
              Possible duplicat
            </span>
          ) : null}
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          {p.duplicate
            ? "Hi ha un altre moviment amb la mateixa data, concepte i import. No se n'ha eliminat cap. "
            : ""}
          {p.reason}
        </p>
      </td>
      <td className="w-64 px-3 py-3">
        <div className="flex flex-col gap-1.5">
          <select
            aria-label="Categoria"
            className={selectClass}
            value={r.category}
            disabled={r.confirmed}
            onChange={(e) => {
              const category = e.target.value as CategoryId;
              onDecision(m.id, {
                category,
                studentId: category === "quotes" ? r.studentId : null,
                confirmed: false,
              });
            }}
          >
            {allowedCategories(m).map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABELS[c]}
              </option>
            ))}
          </select>
          {split ? (
            <div data-testid="split-editor" className="flex flex-col gap-1.5 rounded-md border border-dashed border-border p-2">
              <p className="text-xs font-semibold text-foreground">Ingrés conjunt: dues quotes</p>
              {split.map((part, i) => (
                <label key={i} className="flex flex-col gap-0.5 text-xs text-muted-foreground">
                  <span>
                    Quota {i + 1} · <span className="tabular-nums">{formatEuro(part.amountCents)}</span>
                  </span>
                  <select
                    aria-label={`Alumne de la quota ${i + 1}`}
                    className={selectClass}
                    value={part.studentId ?? ""}
                    disabled={r.confirmed}
                    onChange={(e) =>
                      onDecision(m.id, {
                        category: "quotes",
                        studentId: null,
                        confirmed: false,
                        // Changing the student drops the receipt linked to this fee.
                        split: split.map((other, j) =>
                          j === i
                            ? {
                                studentId: e.target.value === "" ? null : e.target.value,
                                amountCents: other.amountCents,
                              }
                            : sharedId
                              ? { studentId: other.studentId, amountCents: other.amountCents }
                              : other,
                        ),
                      })
                    }
                  >
                    <option value="">Sense alumne assignat</option>
                    {sorted.map(option)}
                  </select>
                  {part.studentId && receiptResults.length > 0
                    ? (() => {
                        if (sharedId) {
                          return (
                            <span className="font-medium text-foreground" data-testid="shared-part-note">
                              Acreditada pel justificant compartit {sharedId}.
                            </span>
                          );
                        }
                        const options = linkableReceipts(receiptResults, resolved, m.id, part);
                        const current = part.receiptId ?? "";
                        if (options.length === 0 && current === "") {
                          return <span>Cap justificant d'aquest alumne per vincular.</span>;
                        }
                        return (
                          <select
                            aria-label={`Justificant de la quota ${i + 1}`}
                            className={selectClass}
                            value={current}
                            disabled={r.confirmed}
                            onChange={(e) =>
                              onDecision(m.id, {
                                category: "quotes",
                                studentId: null,
                                confirmed: false,
                                split: split.map((other, j) =>
                                  j === i
                                    ? { ...other, receiptId: e.target.value === "" ? null : e.target.value }
                                    : other,
                                ),
                              })
                            }
                          >
                            <option value="">Cap justificant vinculat</option>
                            {current !== "" && !options.some((o) => o.receipt.id === current) ? (
                              <option value={current}>{current}</option>
                            ) : null}
                            {options.map((o) => (
                              <option key={o.receipt.id} value={o.receipt.id}>
                                {o.receipt.id} · {o.receipt.fullName} · {formatDate(o.receipt.date)}
                              </option>
                            ))}
                          </select>
                        );
                      })()
                    : null}
                </label>
              ))}
              {(() => {
                const options = shareableReceipts(receiptResults, resolved, m.id);
                if (options.length === 0 && !sharedId) return null;
                return (
                  <label className="flex flex-col gap-0.5 border-t border-dashed border-border pt-1.5 text-xs text-muted-foreground">
                    <span>
                      Justificant compartit · un sol justificant de{" "}
                      <span className="tabular-nums">{formatEuro(m.amountCents)}</span> per a les dues quotes
                    </span>
                    <select
                      aria-label="Justificant compartit"
                      className={selectClass}
                      value={sharedId ?? ""}
                      disabled={r.confirmed}
                      onChange={(e) =>
                        onDecision(m.id, {
                          category: "quotes",
                          studentId: null,
                          confirmed: false,
                          split: split.map((part) =>
                            e.target.value === ""
                              ? { studentId: part.studentId, amountCents: part.amountCents }
                              : { ...part, receiptId: e.target.value },
                          ),
                        })
                      }
                    >
                      <option value="">Cap justificant compartit</option>
                      {sharedId && !options.some((o) => o.receipt.id === sharedId) ? (
                        <option value={sharedId}>{sharedId}</option>
                      ) : null}
                      {options.map((o) => (
                        <option key={o.receipt.id} value={o.receipt.id}>
                          {o.receipt.id} · Justificant compartit · {o.receipt.fullName} ·{" "}
                          {formatEuro(o.receipt.amountCents)}
                        </option>
                      ))}
                    </select>
                  </label>
                );
              })()}
              <p className="text-xs text-muted-foreground tabular-nums">
                {split.map((part) => formatEuro(part.amountCents)).join(" + ")} ={" "}
                {formatEuro(split.reduce((a, part) => a + part.amountCents, 0))} · continua sent un sol
                moviment de {formatEuro(m.amountCents)}
              </p>
              {r.splitError && !r.confirmed ? (
                <p className="text-xs font-medium text-alert" data-testid="split-error">
                  {r.splitError}
                </p>
              ) : null}
              {linkError ? (
                <p className="text-xs font-medium text-alert" data-testid="link-error">
                  {linkError}
                </p>
              ) : null}
              {!r.confirmed ? (
                <button
                  type="button"
                  className="self-start text-xs font-medium text-primary underline underline-offset-4 hover:text-foreground"
                  onClick={() => onDecision(m.id, { category: "quotes", studentId: null, confirmed: false })}
                >
                  Treu el repartiment
                </button>
              ) : null}
            </div>
          ) : r.category === "quotes" ? (
            <select
              aria-label="Alumne"
              className={selectClass}
              value={r.studentId ?? ""}
              disabled={r.confirmed}
              onChange={(e) =>
                onDecision(m.id, {
                  category: "quotes",
                  studentId: e.target.value === "" ? null : e.target.value,
                  confirmed: false,
                })
              }
            >
              <option value="">Sense alumne assignat</option>
              {suggested.length > 0 ? <optgroup label="Suggerits">{suggested.map(option)}</optgroup> : null}
              {others.length > 0 ? <optgroup label="Tots els alumnes">{others.map(option)}</optgroup> : null}
            </select>
          ) : null}
          {canSplit && !split && !r.confirmed && quotaCents !== null ? (
            <Button
              variant="outline"
              size="sm"
              className="self-start"
              onClick={() =>
                onDecision(m.id, {
                  category: "quotes",
                  studentId: null,
                  confirmed: false,
                  split: [
                    { studentId: null, amountCents: quotaCents },
                    { studentId: null, amountCents: quotaCents },
                  ],
                })
              }
            >
              <Split aria-hidden />
              Reparteix en dues quotes
            </Button>
          ) : null}
        </div>
      </td>
      <td className="w-52 px-3 py-3">
        <p className={cn("text-xs", r.confirmed ? "font-semibold text-ok" : "text-muted-foreground")}>{r.status}</p>
        {r.auto ? <p className="mt-1 text-xs text-muted-foreground">{r.auto.reason}</p> : null}
        {undone && !r.confirmed ? (
          <p className="mt-1 text-xs text-warn">
            Confirmació automàtica desfeta: no es tornarà a validar sola en aquesta sessió.
          </p>
        ) : null}
        <div className="mt-1.5">
          {r.confirmed ? (
            <Button variant="outline" size="sm" onClick={() => onDecision(m.id, null)}>
              <Undo2 aria-hidden />
              Desfés
            </Button>
          ) : r.effectiveCategory === "pendent" ? (
            <>
              <Button
                size="sm"
                disabled={!r.canConfirm || linkError !== null}
                onClick={() =>
                  onDecision(m.id, {
                    category: r.category,
                    studentId: r.studentId,
                    confirmed: true,
                    ...(split ? { split } : {}),
                  })
                }
              >
                <Check aria-hidden />
                Confirma
              </Button>
              {r.blockReason ? (
                <p className="mt-1 text-xs text-alert">{r.blockReason}</p>
              ) : !r.canConfirm && r.category === "quotes" && !split ? (
                <p className="mt-1 text-xs text-muted-foreground">Tria l'alumne per poder confirmar la quota.</p>
              ) : null}
            </>
          ) : null}
        </div>
      </td>
    </tr>
  );
}
