/* P18-13: Test-Einstieg für den Server der isolierten synthetischen Testumgebung des Entwurfsmodells.
   Aufruf NUR aus e2e/entwurf-testumgebung.mjs:  node --import e2e/uhr-vorlauf.mjs --import e2e/entwurf-testfreigabe.mjs server.mjs
   Nie im Image (Dockerfile kopiert e2e/ nicht, .dockerignore schließt es aus), nie in Staging oder Produktion.

   Erst alle Voraussetzungen (e2e/entwurf-freigabe.mjs testfreigabeVoraussetzungen: NODE_ENV nicht production, Marker, Ablage „dateien“,
   Datenordner des Seeds direkt im Temp-Verzeichnis mit Markerdatei), dann der Lade-Haken. Fehlt eine: Abbruch des Starts (fail closed). */
import { register } from "node:module";
import { realpathSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { testfreigabeVoraussetzungen } from "./entwurf-freigabe.mjs";

const v = testfreigabeVoraussetzungen(process.env, { tmpdir, realpath: (p) => realpathSync(p), lesen: (p) => readFileSync(p, "utf8") });
if (!v.ok) throw new Error(`e2e/entwurf-testfreigabe.mjs: keine Testfreigabe des Entwurfsmodells (${v.grund}). Start abgebrochen.`);
register("./entwurf-testfreigabe-haken.mjs", import.meta.url);
