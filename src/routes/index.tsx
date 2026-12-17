import { createFileRoute } from "@tanstack/react-router";

import { TresoreriaApp, type ReviewFilter } from "@/features/tresoreria/TresoreriaApp";
import { RECEIPT_FILTERS } from "@/features/tresoreria/types";

const FILTERS: ReviewFilter[] = ["tots", "per-confirmar", "quotes", "duplicats"];

const DESCRIPTION =
  "Demo per comprovar les quotes de l'AFA i ordenar els moviments bancaris, amb una bústia de secretaria simulada, dades inventades i sense sortir del navegador.";

export const Route = createFileRoute("/")({
  validateSearch: (search: Record<string, unknown>): { filtre?: string; justificants?: string } => {
    const value = search["filtre"];
    const receipts = search["justificants"];
    return {
      ...(typeof value === "string" ? { filtre: value } : {}),
      ...(typeof receipts === "string" ? { justificants: receipts } : {}),
    };
  },
  head: () => ({
    meta: [
      { title: "Tresoreria + Secretaria AFA — demo amb dades inventades" },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: "Tresoreria + Secretaria AFA — demo amb dades inventades" },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Index,
});

function Index() {
  const { filtre, justificants } = Route.useSearch();
  const receiptFilter = RECEIPT_FILTERS.find((f) => f === justificants) ?? "tots";
  const navigate = Route.useNavigate();
  const filter = FILTERS.find((f) => f === filtre) ?? "tots";
  return (
    <TresoreriaApp
      filter={filter}
      onFilterChange={(next) =>
        void navigate({
          to: ".",
          search: ({ filtre: _old, ...rest }) => (next === "tots" ? rest : { ...rest, filtre: next }),
          replace: true,
          resetScroll: false,
        })
      }
      receiptFilter={receiptFilter}
      onReceiptFilterChange={(next) =>
        void navigate({
          to: ".",
          search: ({ justificants: _old, ...rest }) =>
            next === "tots" ? rest : { ...rest, justificants: next },
          replace: true,
          resetScroll: false,
        })
      }
    />
  );
}
