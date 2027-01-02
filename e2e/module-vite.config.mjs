/* E1 (WP-19, Browser-E2E der Branchenmodule): Bau der Oberfläche für die isolierte synthetische Testumgebung der Module (nur
   e2e/module-testumgebung.mjs). Wie die Produktions-Konfiguration vite.config.js, dazu das Plugin moduleTestfreigabeVite
   (e2e/module-freigabe.mjs): In diesem Bau sieht die Oberfläche die zwölf Module als „vorlaeufig“. Die Produktion baut mit `vite build`
   (vite.config.js) und kennt diese Datei nicht. */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mergeConfig } from "vite";
import basis from "../vite.config.js";
import { moduleTestfreigabeVite } from "./module-freigabe.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export default mergeConfig(basis, { root: WURZEL, plugins: [moduleTestfreigabeVite(WURZEL)] });
