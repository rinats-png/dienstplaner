/* Eigene Datei ohne weitere Abhängigkeiten: abwesenheit-einteilungen.js und veraltet.js brauchen sie, ohne Importkreis. */
import { addDays } from "../regelwerk.js";
import { betriebstag } from "../../server/lib/betriebszeit.mjs";

/** Vor gestern — dieselbe Grenze wie server/lib/plan-nachtrag.mjs: dort kann eine Änderung einen Grund verlangen. */
export const vorGestern = (tag, heute = betriebstag()) => tag < addDays(heute, -1);
