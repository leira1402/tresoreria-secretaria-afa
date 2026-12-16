<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `get_connector_setup_url` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project rules

- Feature code lives in `src/features/tresoreria/`: `matching.ts` holds the pure rules (proposals, review resolution, totals), `excel.ts` the spreadsheet I/O, `TresoreriaApp.tsx` the UI. Why: rules stay testable without a browser (`src/test/tresoreria.test.ts`).
- Spreadsheets are read and written only in the browser with ExcelJS, loaded through a dynamic `import("exceljs")` inside `excel.ts`. No server functions or API routes for file handling. Why: files must never leave the user's tab.
- Review state is React state only; do not add localStorage, sessionStorage, IndexedDB or a backend. Why: the review must vanish when the tab closes.
- Amounts are integer cents everywhere; convert to euros only for display and Excel cells. Why: totals must match the imported movements exactly.
