import { FlaskConical, RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { formatDate } from "./matching";
import {
  RECEIPT_STATUS_LABELS,
  RECEIPT_STATUS_ORDER,
  type ReceiptOutcome,
  type ReceiptStatus,
  type ReceiptView,
} from "./types";

const euro = new Intl.NumberFormat("ca-ES", { style: "currency", currency: "EUR" });
const formatEuro = (cents: number) => euro.format(cents / 100);

const STATUS_TONES: Record<ReceiptStatus, string> = {
  coincidencia: "bg-ok-soft text-ok",
  sense_ingres: "bg-secondary text-secondary-foreground",
  per_revisar: "bg-warn-soft text-warn",
  sense_identificar: "bg-alert-soft text-alert",
};

const OUTCOME_TONES: Record<ReceiptOutcome, string> = {
  confirmat_auto: "bg-ok-soft text-ok",
  desfet: "bg-warn-soft text-warn",
  manual: "bg-secondary text-secondary-foreground",
  triple_pendent: "bg-secondary text-secondary-foreground",
  revisio: "bg-warn-soft text-warn",
};

export function ReceiptsSection({
  views,
  notice,
  onSync,
}: {
  views: ReceiptView[];
  notice: string | null;
  onSync: () => void;
}) {
  const results = views.map((v) => v.result);
  const identified = views.filter((v) => v.result.status !== "sense_identificar");
  const unidentified = views.filter((v) => v.result.status === "sense_identificar");
  const autoCount = views.filter((v) => v.outcome === "confirmat_auto").length;

  return (
    <section aria-labelledby="justificants" className="flex flex-col gap-5">
      <div className="border-b border-foreground/80 pb-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 id="justificants" className="font-display text-2xl font-semibold text-foreground">
            Justificants
          </h2>
          <span className="inline-flex items-center gap-1 rounded-full bg-warn-soft px-2.5 py-0.5 text-xs font-semibold tracking-wide text-warn uppercase">
            <FlaskConical className="size-3" aria-hidden />
            Simulació
          </span>
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          Creua justificants de pagament ficticis amb les inscripcions i els ingressos carregats. En
          sincronitzar, només es confirma sol un ingrés amb triple coincidència inequívoca (un sol
          alumne, un sol ingrés i un sol justificant); es pot desfer al pas 2. La resta queda per
          revisar. No es reparteix cap ingrés ni canvia cap import.
        </p>
      </div>

      <div className="flex flex-col gap-3 rounded-md border border-dashed border-border bg-card p-5 sm:flex-row sm:items-center sm:justify-between">
        <p className="max-w-xl text-sm text-muted-foreground">
          <strong className="font-semibold text-foreground">Això és una simulació.</strong> No es
          connecta a cap bústia ni a Gmail: carrega uns correus i justificants inventats, només en
          memòria. No es desa ni s'envia res.
        </p>
        <Button variant="outline" onClick={onSync} className="shrink-0">
          <RefreshCw aria-hidden />
          Sincronitza justificants de mostra
        </Button>
      </div>

      {notice ? (
        <p role="status" data-testid="receipts-notice" className="rounded-md bg-ok-soft px-3 py-2 text-sm font-medium text-ok">
          {notice}
        </p>
      ) : null}

      {results.length === 0 ? (
        <p className="rounded-md border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
          Encara no hi ha justificants. Carrega els dos fitxers al pas 1 i sincronitza els de mostra.
        </p>
      ) : (
        <>
          <ul className="flex flex-wrap gap-2 text-xs" data-testid="receipts-summary">
            <li className="rounded-full border border-border bg-card px-3 py-1 font-medium text-foreground">
              {results.length} justificants
            </li>
            {RECEIPT_STATUS_ORDER.map((s) => (
              <li key={s} className={cn("rounded-full px-3 py-1 font-medium", STATUS_TONES[s])}>
                {results.filter((r) => r.status === s).length} · {RECEIPT_STATUS_LABELS[s]}
              </li>
            ))}
            <li className="rounded-full bg-ok-soft px-3 py-1 font-medium text-ok" data-testid="receipts-auto-count">
              {autoCount} · Confirmats automàticament
            </li>
          </ul>

          <ReceiptsTable views={identified} testId="receipts-table" />

          <div className="flex flex-col gap-3">
            <h3 className="font-display text-lg font-semibold text-foreground">
              Justificants sense identificar
            </h3>
            {unidentified.length === 0 ? (
              <p className="text-sm text-muted-foreground">No n'hi ha cap.</p>
            ) : (
              <ReceiptsTable views={unidentified} testId="receipts-unidentified" />
            )}
          </div>
        </>
      )}
    </section>
  );
}

function ReceiptsTable({ views, testId }: { views: ReceiptView[]; testId: string }) {
  return (
    <div className="overflow-x-auto rounded-md border border-border bg-card">
      <table className="w-full min-w-[860px] border-collapse text-sm" data-testid={testId}>
        <thead>
          <tr className="border-b border-border bg-muted text-left text-xs tracking-wide text-muted-foreground uppercase">
            <th className="px-3 py-2.5 font-semibold">ID</th>
            <th className="px-3 py-2.5 font-semibold">Nom complet i curs</th>
            <th className="px-3 py-2.5 text-right font-semibold">Import</th>
            <th className="px-3 py-2.5 font-semibold">Data</th>
            <th className="px-3 py-2.5 font-semibold">Referència</th>
            <th className="px-3 py-2.5 font-semibold">Estat del justificant</th>
          </tr>
        </thead>
        <tbody>
          {views.map(({ result: r, outcome, label, reason }) => (
            <tr key={r.receipt.id} data-testid="receipt-row" className="border-b border-border align-top last:border-b-0">
              <td className="px-3 py-3 font-medium whitespace-nowrap tabular-nums">{r.receipt.id}</td>
              <td className="px-3 py-3">
                <p className="text-foreground">{r.receipt.fullName}</p>
                <p className="text-xs text-muted-foreground">{r.receipt.course || "Sense curs"}</p>
              </td>
              <td className="px-3 py-3 text-right whitespace-nowrap tabular-nums">
                {formatEuro(r.receipt.amountCents)}
              </td>
              <td className="px-3 py-3 whitespace-nowrap tabular-nums">{formatDate(r.receipt.date)}</td>
              <td className="px-3 py-3 text-muted-foreground">{r.receipt.reference ?? "—"}</td>
              <td className="max-w-96 px-3 py-3">
                <span
                  className={cn(
                    "inline-block rounded-full px-2 py-0.5 text-xs font-semibold",
                    outcome ? OUTCOME_TONES[outcome] : STATUS_TONES[r.status],
                  )}
                >
                  {label}
                </span>
                <p className="mt-1 text-xs text-muted-foreground">{reason}</p>
                {r.movement ? (
                  <p className="mt-1 text-xs text-foreground">
                    Ingrés: {formatDate(r.movement.date)} · {r.movement.concept} ·{" "}
                    {formatEuro(r.movement.amountCents)}
                  </p>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
