import { Copy, FlaskConical, RotateCcw } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";

import { formatDate } from "./matching";
import {
  MAIL_CATEGORY_LABELS,
  MAIL_CATEGORY_ORDER,
  type MailCategory,
  type MailEdit,
  type MailView,
} from "./secretaria";
import type { ReceiptView } from "./types";

const fieldClass =
  "rounded-md border border-input bg-card px-2 text-sm outline-hidden focus-visible:ring-3 focus-visible:ring-ring/40";

export function SecretariaSection({
  views,
  receiptViews,
  onEdit,
}: {
  views: MailView[];
  receiptViews: ReceiptView[];
  /** Replaces the edits of one mail. An empty object returns it to the suggestion. */
  onEdit: (mailId: string, edit: MailEdit) => void;
}) {
  const [copied, setCopied] = useState<{ id: string; ok: boolean } | null>(null);

  async function copyDraft(view: MailView) {
    try {
      await navigator.clipboard.writeText(view.draft);
      setCopied({ id: view.mail.id, ok: true });
    } catch {
      setCopied({ id: view.mail.id, ok: false });
    }
  }

  return (
    <section id="secretaria" aria-labelledby="secretaria-titol" className="flex flex-col gap-5">
      <div className="border-b border-foreground/80 pb-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 id="secretaria-titol" className="font-display text-2xl font-semibold text-foreground">
            Secretaria
          </h2>
          <span className="inline-flex items-center gap-1 rounded-full bg-warn-soft px-2.5 py-0.5 text-xs font-semibold tracking-wide text-warn uppercase">
            <FlaskConical className="size-3" aria-hidden />
            Simulació
          </span>
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          Bústia de correus inventats (famílies, centre i publicitat, tots ficticis), agrupats amb una classificació suggerida que pots canviar. Els
          esborranys de resposta surten de regles fixes d'aquest navegador: es poden editar i copiar,
          però aquí no s'envia res. Un justificant rebut no prova cap ingrés i res d'aquesta secció
          canvia la revisió ni els totals.
        </p>
      </div>

      {views.length === 0 ? (
        <p className="rounded-md border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
          Encara no hi ha correus. Prem «Sincronitza correus de mostra» a la secció Justificants.
        </p>
      ) : (
        MAIL_CATEGORY_ORDER.map((category) => {
          const group = views.filter((v) => v.category === category);
          return (
            <div
              key={category}
              role="group"
              aria-label={MAIL_CATEGORY_LABELS[category]}
              data-testid={`mail-group-${category}`}
              className="flex flex-col gap-3"
            >
              <h3 className="font-display text-lg font-semibold text-foreground">
                {MAIL_CATEGORY_LABELS[category]}{" "}
                <span className="text-sm font-normal text-muted-foreground tabular-nums">
                  · {group.length}
                </span>
              </h3>
              {group.length === 0 ? (
                <p className="text-sm text-muted-foreground">Cap correu en aquest grup.</p>
              ) : (
                group.map((view) => {
                  const { mail } = view;
                  const receipt = mail.receiptId
                    ? receiptViews.find((r) => r.result.receipt.id === mail.receiptId)
                    : undefined;
                  const edit: MailEdit = {
                    ...(view.categoryEdited ? { category: view.category } : {}),
                    ...(view.draftEdited ? { draft: view.draft } : {}),
                  };
                  return (
                    <article
                      key={mail.id}
                      data-testid="mail-card"
                      aria-label={`Correu ${mail.id}`}
                      className="grid gap-4 rounded-md border border-border bg-card p-4 lg:grid-cols-2"
                    >
                      <div className="flex min-w-0 flex-col gap-2">
                        <p className="text-xs text-muted-foreground tabular-nums">
                          {mail.id} · {formatDate(mail.date)} · {mail.sender}
                        </p>
                        <p className="font-semibold text-foreground">{mail.subject}</p>
                        <p className="text-sm text-foreground">{mail.body}</p>
                        {view.highlights.length > 0 ? (
                          <dl
                            data-testid="mail-highlights"
                            className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 rounded-md border border-border bg-muted px-3 py-2 text-sm"
                          >
                            {view.highlights.map((h) => (
                              <div key={h.label} className="contents">
                                <dt className="font-semibold text-foreground">{h.label}</dt>
                                <dd className="text-foreground">{h.value}</dd>
                              </div>
                            ))}
                          </dl>
                        ) : null}
                        {mail.receiptId ? (
                          <p className="rounded-md bg-muted px-2 py-1.5 text-xs text-muted-foreground">
                            Justificant simulat {mail.receiptId} (no és un fitxer adjunt real).{" "}
                            {receipt
                              ? `Estat a Justificants: ${receipt.label}.`
                              : "No és a la llista de justificants."}{" "}
                            No prova cap ingrés.
                          </p>
                        ) : null}
                        <label className="mt-1 flex flex-col gap-1 text-xs text-muted-foreground">
                          <span>
                            Classificació{" "}
                            {view.categoryEdited
                              ? `(canviada a mà; suggerida: ${MAIL_CATEGORY_LABELS[view.suggestion.category]})`
                              : "suggerida"}
                          </span>
                          <select
                            aria-label={`Classificació del correu ${mail.id}`}
                            className={`${fieldClass} h-8 max-w-xs text-foreground`}
                            value={view.category}
                            onChange={(e) => {
                              const next = e.target.value as MailCategory;
                              const { category: _old, ...rest } = edit;
                              onEdit(mail.id, next === view.suggestion.category ? rest : { ...rest, category: next });
                            }}
                          >
                            {MAIL_CATEGORY_ORDER.map((c) => (
                              <option key={c} value={c}>
                                {MAIL_CATEGORY_LABELS[c]}
                              </option>
                            ))}
                          </select>
                          <span data-testid="mail-reason">Motiu: {view.suggestion.reason}</span>
                        </label>
                      </div>

                      {view.draft === "" && !view.draftEdited ? (
                        <div className="flex min-w-0 flex-col gap-2" data-testid="mail-advice">
                          <p className="text-sm font-semibold text-foreground">Sense esborrany</p>
                          <p className="rounded-md border border-dashed border-border px-3 py-2 text-sm text-muted-foreground">
                            {view.advice ?? "No s'ha generat cap esborrany."}
                          </p>
                        </div>
                      ) : (
                      <div className="flex min-w-0 flex-col gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-semibold text-foreground">Esborrany de resposta</p>
                          <span className="rounded-full bg-warn-soft px-2 py-0.5 text-xs font-semibold text-warn">
                            Simulat · no s'envia
                          </span>
                          {view.draftEdited ? (
                            <span className="rounded-full bg-secondary px-2 py-0.5 text-xs font-semibold text-secondary-foreground">
                              Editat
                            </span>
                          ) : null}
                        </div>
                        <textarea
                          aria-label={`Esborrany de resposta del correu ${mail.id}`}
                          rows={11}
                          className={`${fieldClass} w-full py-2 leading-relaxed text-foreground`}
                          value={view.draft}
                          onChange={(e) => onEdit(mail.id, { ...edit, draft: e.target.value })}
                        />
                        <div className="flex flex-wrap items-center gap-2">
                          <Button variant="outline" size="sm" onClick={() => void copyDraft(view)}>
                            <Copy aria-hidden />
                            Copia l'esborrany
                          </Button>
                          {view.draftEdited ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                const { draft: _old, ...rest } = edit;
                                onEdit(mail.id, rest);
                              }}
                            >
                              <RotateCcw aria-hidden />
                              Torna a l'esborrany suggerit
                            </Button>
                          ) : null}
                          {copied?.id === mail.id ? (
                            <span role="status" className="text-xs text-muted-foreground">
                              {copied.ok
                                ? "Copiat al porta-retalls. No s'ha enviat res."
                                : "No s'ha pogut copiar: selecciona el text i copia'l a mà."}
                            </span>
                          ) : null}
                        </div>
                      </div>
                      )}
                    </article>
                  );
                })
              )}
            </div>
          );
        })
      )}
    </section>
  );
}
