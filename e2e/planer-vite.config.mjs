/* WP-I7/WP-I8-Abnahme: Bau der Oberfläche für die isolierte synthetische Testumgebung (nur e2e/planer-testumgebung.mjs). Wie die
   Produktions-Konfiguration vite.config.js, dazu das Plugin planerTestfreigabeVite (e2e/planer-freigabe.mjs): In diesem Bau sieht die
   Oberfläche den Planer als freigegeben. Die Produktion baut mit `vite build` (vite.config.js) und kennt diese Datei nicht. */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mergeConfig } from "vite";
import basis from "../vite.config.js";
import { planerTestfreigabeVite } from "./planer-freigabe.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export default mergeConfig(basis, { root: WURZEL, plugins: [planerTestfreigabeVite(WURZEL)] });
