/* P18-13: Bau der Oberfläche für die isolierte synthetische Testumgebung des Entwurfsmodells (nur e2e/entwurf-testumgebung.mjs). Wie
   die Produktions-Konfiguration vite.config.js, dazu das Plugin entwurfTestfreigabeVite (e2e/entwurf-freigabe.mjs): In diesem Bau ist
   ENTWURFSMODELL_AN true. Die Produktion baut mit `vite build` (vite.config.js) und kennt diese Datei nicht. */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mergeConfig } from "vite";
import basis from "../vite.config.js";
import { entwurfTestfreigabeVite } from "./entwurf-freigabe.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export default mergeConfig(basis, { root: WURZEL, plugins: [entwurfTestfreigabeVite(WURZEL)] });
