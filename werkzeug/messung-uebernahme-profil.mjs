// Profil der Planer-Übernahme (Prüfen) an einem synthetischen Pflegebetrieb: Zeit der Gesamtprüfung und ihrer Teile.
// Aufruf: werkzeug/isoliert.sh --zeit 900 -- node [--cpu-prof --cpu-prof-dir=.messdaten] werkzeug/messung-uebernahme-profil.mjs [personen=200] [eintraege=400]
import { performance } from "node:perf_hooks";
import { pflegebetriebBauen } from "./pflegebetrieb-synthetisch.mjs";
import { planeVorschlag, nachpruefen } from "../server/lib/engine/planer.mjs";
import { vorschlagBasis, uebernahmePruefen } from "../server/lib/engine/planer-uebernahme.mjs";
import { neuesVorgabenBudget } from "../server/lib/vorgabenwirkung.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";

const N = Number(process.argv[2] || 200), MAX = Number(process.argv[3] || 2000);
const sb = pflegebetriebBauen({ n: N });
const m = sb.mandant, ym = sb.planMonat, heute = sb.heute;
let t0 = performance.now();
const e = mitTagesdatum(heute, () => planeVorschlag(m, ym, { freigabe: true, sollOrientiert: true }));
console.log("planeVorschlag", Math.round(performance.now() - t0), "ms", e.status, "gesetzt", e.gesetzt && e.gesetzt.length);
const gesetzt = e.gesetzt.slice(0, MAX);
const vs = { status: "ok", ym, gesetzt, basis: vorschlagBasis(m, ym) };
const auswahl = gesetzt.map((g) => ({ personId: g.personId, datum: g.datum, dienstId: g.dienstId }));
const kontext = { rolle: "planer", demo: false, jetzt: new Date().toISOString(), freigabe: true, bestaetigt: false };
t0 = performance.now();
const p = uebernahmePruefen(m, ym, vs, auswahl, kontext);
console.log(`uebernahmePruefen (${auswahl.length} Einträge)`, Math.round(performance.now() - t0), "ms", p.ok, p.grund || "");
const stand = { ...m, abweichungen: { ...m.abweichungen, ...Object.fromEntries(auswahl.map((a) => [`${a.personId}|${a.datum}`, a.dienstId])) } };
t0 = performance.now();
const n = mitTagesdatum(heute, () => nachpruefen(m, stand, auswahl, neuesVorgabenBudget()));
console.log("  davon nachpruefen allein", Math.round(performance.now() - t0), "ms", n.durch);
