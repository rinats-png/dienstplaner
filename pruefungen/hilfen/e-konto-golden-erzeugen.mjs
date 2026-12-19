/* Erzeugt pruefungen/fixtures/e-konto-bestand-golden.json mit den Modulen des angegebenen Quellbaums (Stand VOR der Änderung).
   Aufruf: node pruefungen/hilfen/e-konto-golden-erzeugen.mjs <Quellbaum> > pruefungen/fixtures/e-konto-bestand-golden.json */
import path from "node:path";
import { pathToFileURL } from "node:url";
import { abgleich } from "./e-konto-bestand.mjs";

const baum = path.resolve(process.argv[2] || "");
const lade = (rel) => import(pathToFileURL(path.join(baum, rel)).href);
const M = { plan: await lade("server/lib/engine/plan.mjs"), zeit: await lade("server/lib/engine/zeit.mjs"),
  frieren: await lade("server/lib/isteinfrieren.mjs"), abschluss: await lade("server/lib/monatsabschluss.mjs"),
  rechte: await lade("server/lib/rechte.mjs"), kontostand: await lade("src/lib/kontostand.js"),
  leitung: { rolle: "leitung", bereich: "ALLE" } };
process.stdout.write(`${JSON.stringify(abgleich(M))}\n`);
