/* E1 (WP-19, Browser-E2E der Branchenmodule): Test-Einstieg für den Server der isolierten synthetischen Testumgebung der Module.
   Aufruf NUR aus e2e/module-testumgebung.mjs:  node --import e2e/uhr-vorlauf.mjs --import e2e/module-testfreigabe.mjs server.mjs
   Nie im Image (Dockerfile kopiert e2e/ nicht, .dockerignore schließt es aus), nie in Staging oder Produktion.

   Erst alle Voraussetzungen (e2e/module-freigabe.mjs testfreigabeVoraussetzungen: NODE_ENV nicht production, Marker, Ablage „dateien“,
   Datenordner des Seeds direkt im Temp-Verzeichnis mit Markerdatei), dann der Lade-Haken. Fehlt eine: Abbruch des Starts (fail closed). */
import { register } from "node:module";
import { realpathSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { testfreigabeVoraussetzungen } from "./module-freigabe.mjs";

const v = testfreigabeVoraussetzungen(process.env, { tmpdir, realpath: (p) => realpathSync(p), lesen: (p) => readFileSync(p, "utf8") });
if (!v.ok) throw new Error(`e2e/module-testfreigabe.mjs: keine Testfreigabe der Branchenmodule (${v.grund}). Start abgebrochen.`);
register("./module-testfreigabe-haken.mjs", import.meta.url);
