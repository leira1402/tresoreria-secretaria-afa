# Tresoreria + Secretaria AFA

Demo del Hackathon de Vibe Coding E8. Ajuda la tresorera d’una AFA a identificar quotes, revisar moviments bancaris i gestionar una bústia de mostra.

**[Obre la demo publicada](https://afa-fee-flow.lovable.app/)**. No cal iniciar sessió.

## Com provar-la

1. A **Importa**, descarrega i carrega els dos fitxers de mostra: moviments bancaris i inscripcions.
2. Prem **Sincronitza correus de mostra**. La demo simula la recepció de 12 justificants i 10 correus. Només confirma automàticament una quota si la coincidència entre alumne, ingrés i justificant és inequívoca. Es pot desfer; els casos dubtosos queden per revisar.
3. Per provar el pagament dels germans, reparteix el moviment de 70 € en dues quotes de 35 €, selecciona els dos alumnes i tria el **justificant compartit JUS-012**. Un sol justificant acredita les dues quotes i l’ingrés només es compta una vegada.
4. A **Exporta**, descarrega l’Excel. A **Famílies sòcies** hi ha una fila per alumne amb quota confirmada. També hi ha els moviments, els totals, els repartiments i la traçabilitat.
5. A **Secretaria**, revisa la classificació dels correus ficticis i edita o copia una resposta de mostra. L’aplicació no envia correus.

## Dades i funcionament

Projecte creat amb Lovable. La importació i l’exportació dels Excel es fan al navegador amb ExcelJS i la revisió es manté temporalment en memòria. La demo no es connecta al banc ni a cap bústia real. Fes servir només els fitxers ficticis de mostra.

## Execució local

Amb Bun instal·lat:

```sh
git clone https://github.com/leira1402/tresoreria-secretaria-afa.git
cd tresoreria-secretaria-afa
bun install
bun run dev
```
