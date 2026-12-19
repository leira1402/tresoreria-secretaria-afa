# Afa Fee Flow

Crea una demo en català anomenada «Tresoreria AFA» per comprovar les quotes i ordenar els moviments bancaris. Treballa només amb dades inventades. No activis Lovable Cloud, no connectis cap servei bancari, no contractis res i no publiquis el projecte. Processa els fitxers només al navegador, sense enviar-los a cap servidor (per exemple, llegint i generant els .xlsx amb una biblioteca d'Excel que funcioni al client, com ExcelJS). Mantén la revisió en memòria fins que es tanqui la pestanya, sense desar res al navegador de manera persistent (ni localStorage ni IndexedDB). Deixa-ho en previsualització per provar la importació, la revisió i l'exportació.

1. Importa dos fitxers Excel (.xlsx): moviments (data, concepte original, import i, si hi consta, nom de qui paga) i inscripcions AFA (nom fictici de l'alumne i curs). Inclou dos fitxers de mostra descarregables, amb dades inventades, per provar-ho. Mostra un error clar si falten columnes, sense perdre les dades.

2. Proposa coincidències pel nom i el curs. Fes servir l'import només de filtre: la quota és igual per a tothom. Si només hi surt qui paga, conserva-ho com a pista, sense assignar alumne. Marca cada possible quota com a coincidència clara, dubtosa o sense identificar. La tresorera confirma o corregeix les propostes; cap ingrés es valida sol. Si es torna a carregar exactament el mateix fitxer, no el tornis a importar. Si dos moviments tenen la mateixa data, concepte i import, marca'ls per revisar i no n'eliminis cap.

3. Classifica els moviments com a quotes AFA, altres ingressos, comissions o manteniment bancari, altres despeses o pendents de revisar. Exporta un Excel amb una fila per moviment, data, concepte original, categoria, estat de revisió, alumne i curs si estan confirmats, i columnes separades d'ingressos i despeses. Inclou totals per categoria; els totals han de quadrar amb els moviments importats, sense amagar els pendents.

La demo ha de permetre provar una quota clara, una de dubtosa, un ingrés sense identificar, un altre ingrés i una comissió. Prioritza que els tres passos (importar, revisar i exportar) funcionin. No afegeixis formularis d'alta, renovacions, càrrecs ni altres funcions.

This project was built with [Lovable](https://lovable.dev).

**Live app**: https://afa-fee-flow.lovable.app

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/96c75346-95fe-4e06-a551-6906c4afb927).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
