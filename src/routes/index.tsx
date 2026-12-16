import { createFileRoute } from "@tanstack/react-router";

import { TresoreriaApp, type ReviewFilter } from "@/features/tresoreria/TresoreriaApp";

const FILTERS: ReviewFilter[] = ["tots", "per-confirmar", "quotes", "duplicats"];

const DESCRIPTION =
  "Demo per comprovar les quotes de l'AFA i ordenar els moviments bancaris, amb dades inventades i sense sortir del navegador.";

export const Route = createFileRoute("/")({
  validateSearch: (search: Record<string, unknown>): { filtre?: string } => {
    const value = search["filtre"];
    return typeof value === "string" ? { filtre: value } : {};
  },
  head: () => ({
    meta: [
      { title: "Tresoreria AFA — demo de quotes i moviments" },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: "Tresoreria AFA — demo de quotes i moviments" },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Index,
});

function Index() {
  const { filtre } = Route.useSearch();
  const navigate = Route.useNavigate();
  const filter = FILTERS.find((f) => f === filtre) ?? "tots";
  return (
    <TresoreriaApp
      filter={filter}
      onFilterChange={(next) =>
        void navigate({
          to: ".",
          search: (prev) => (next === "tots" ? {} : { ...prev, filtre: next }),
          replace: true,
          resetScroll: false,
        })
      }
    />
  );
}
