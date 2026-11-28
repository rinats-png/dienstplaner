/* WP-I7/WP-I8-Abnahme: Test-Einstieg des Planers für den Server der isolierten synthetischen Testumgebung.
   Aufruf NUR aus e2e/planer-testumgebung.mjs:  node --import e2e/uhr-vorlauf.mjs --import e2e/planer-testfreigabe.mjs server.mjs
   Nie im Image (Dockerfile kopiert e2e/ nicht, .dockerignore schließt es aus), nie in Staging oder Produktion.

   Erst alle Voraussetzungen (e2e/planer-freigabe.mjs testfreigabeVoraussetzungen: NODE_ENV nicht production, Marker, Ablage „dateien“,
   Datenordner des Seeds direkt im Temp-Verzeichnis mit Markerdatei), dann der Lade-Haken. Fehlt eine: Abbruch des Starts (fail closed) —
   ein Server, der sich für einen Testserver hält, es aber nicht ist, startet gar nicht. */
import { register } from "node:module";
import { realpathSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { testfreigabeVoraussetzungen } from "./planer-freigabe.mjs";

const v = testfreigabeVoraussetzungen(process.env, { tmpdir, realpath: (p) => realpathSync(p), lesen: (p) => readFileSync(p, "utf8") });
if (!v.ok) throw new Error(`e2e/planer-testfreigabe.mjs: keine Testfreigabe des Planers (${v.grund}). Start abgebrochen.`);
register("./planer-testfreigabe-haken.mjs", import.meta.url);
