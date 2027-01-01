/* ==========================================================================
   Ausdrückliche Einteilungen im Zeitraum einer Abwesenheit
   --------------------------------------------------------------------------
   Eine Abwesenheit verdeckt eine Einteilung nur: Sie bleibt in `abweichungen` stehen, die Prüfung meldet „Dienst trotz …“,
   und beim Löschen der Abwesenheit lebt sie wieder auf. Vor dem Eintragen oder Genehmigen fragt die Oberfläche deshalb
   (src/app/einteilungsfrage.jsx), am Befund gibt es „Dienst freigeben“. Nichts ändert sich ohne diese Wahl.
   Freigeben = die ausdrückliche Einteilung entfernen (wie „Abweichung entfernen“; ohne Abwesenheit gilt dann wieder die
   Schichtfolge), mit Änderungsprotokoll und, im freigegebenen Monat, Mitteilung. Geschrieben wird über die vorhandenen
   Wege (PUT; im aktivierten Entwurfsmodell zellenSetzen). Rechte prüft der Server unverändert; hier wird nur nicht
   angeboten, was er abweisen würde. Abgeschlossene Monate bleiben unberührt.
   ========================================================================== */
import { einheitAm, planDienst, schichtfolgeOffen } from "../../server/lib/fachpruefung.mjs";
import { anheftungenLesen, anheftungSperrt } from "../../server/lib/engine/anheften.mjs";
import { monatAbgeschlossen } from "../../server/lib/monatsabschluss.mjs";
import { anBereichErlaubt, darfEinheit, istFreigegeben, vorlauf } from "./fachlogik.js";
import { darf } from "./berechtigung.js";
import { zellenSetzen, ENTWURFSMODELL_AN } from "./entwurfsweg.js";
import { baueMitteilung } from "./zustellung.js";
import { fKurz } from "./datum.js";
import { uid } from "./format.js";
import { REGELSTAND } from "../regelwerk.js";
import { behalten } from "./mitteilungsliste.js";
import { vorGestern } from "./vorgestern.js";

export const HINDERNIS_TEXT = Object.freeze({
  abgeschlossen: "Monat abgeschlossen",
  recht: "keine Berechtigung für diesen Tag",
  angeheftet: "angeheftet; ändern können sie Planung und Leitung",
  fenster: "außerhalb des Zeitraums, den dein Zugang bearbeiten kann",
  vergangen: "liegt vor gestern; freigeben in der Prüfung mit „Dienst freigeben“",
});

export { vorGestern };

/** Warum lässt sich die Einteilung dieser Person an diesem Tag hier nicht freigeben? (null: sie lässt sich freigeben) */
function hindernis(sitz, m, p, tag) {
  if (monatAbgeschlossen(m, tag)) return "abgeschlossen";
  if (!darfEinheit(sitz, einheitAm(p, tag))) return "recht";
  if (darf(sitz, "plan.edit.all")) return null;
  if (anheftungSperrt(anheftungenLesen(m), p.id, tag)) return "angeheftet";
  return schichtfolgeOffen(p, tag) ? "fenster" : null;
}

/**
 * Ausdrückliche Einteilungen (Abweichung mit Dienst) der Person von `von` bis `bis`, nach Tag sortiert.
 * `amBefund`: für „Dienst freigeben“ in der Prüfung — nur dort sind Tage vor gestern freigebbar (ggf. mit Plan-Nachtrag);
 * in der Rückfrage nicht, damit die Abwesenheit nie an einem Nachtrag-Grund hängt.
 * `danach` ist der Dienst laut Schichtfolge, der ohne Einteilung und ohne Abwesenheit gälte ("-" = frei).
 * @returns {Array<{ pid: string, tag: string, dienstId: string, danach: string, hindernis: string | null }>}
 */
export function einteilungenImZeitraum(sitz, m, pid, von, bis, { amBefund = false } = {}) {
  const p = (m.personen || []).find((x) => String(x.id) === String(pid));
  if (!p) return [];
  const s = sitz && !sitz.mandant && m ? { ...sitz, mandant: m } : sitz;
  const vorne = `${pid}|`;
  return Object.entries(m.abweichungen || {})
    .filter(([key, wert]) => wert && wert !== "-" && key.startsWith(vorne))
    .map(([key, wert]) => ({ tag: key.slice(vorne.length), dienstId: wert }))
    .filter((z) => z.tag >= von && z.tag <= bis)
    .sort((a, b) => (a.tag < b.tag ? -1 : 1))
    .map((z) => ({ pid, tag: z.tag, dienstId: z.dienstId, danach: planDienst(m, p, z.tag, einheitAm(p, z.tag)) || "-",
      hindernis: hindernis(s, m, p, z.tag) || (!amBefund && vorGestern(z.tag) ? "vergangen" : null) }));
}

/** Entfernt genau diese Einteilungen (rein). Was inzwischen anders ist oder in einem abgeschlossenen Monat liegt, bleibt. */
export function einteilungenFreigeben(sitz, m, zellen) {
  const ab = { ...m.abweichungen };
  const zeit = new Date().toLocaleString("de-DE", { timeZone: "Europe/Berlin" });
  const aend = [];
  const mitteilen = new Map();
  for (const z of zellen) {
    const key = `${z.pid}|${z.tag}`;
    if (ab[key] !== z.dienstId || monatAbgeschlossen(m, z.tag)) continue;
    delete ab[key];
    aend.push({ id: uid("c"), personId: z.pid, datum: z.tag, von: z.dienstId, nach: z.danach,
      zeit, regelstand: REGELSTAND.version, vorlauf: vorlauf(z.tag) });
    if (istFreigegeben(m, z.tag.slice(0, 7))) mitteilen.set(z.pid, [...(mitteilen.get(z.pid) || []), z.tag]);
  }
  if (!aend.length) return m;
  const next = { ...m, abweichungen: ab, aenderungen: [...aend, ...(m.aenderungen || [])].slice(0, 800) };
  const nachr = [...mitteilen].filter(([pid]) => anBereichErlaubt(sitz, m.personen.find((x) => x.id === pid)))
    .map(([pid, tage]) => baueMitteilung(next, pid, "planGeaendert",
      tage.length === 1 ? `Dienst am ${fKurz(tage[0])} freigegeben` : `${tage.length} Dienste freigegeben`,
      `${tage.map(fKurz).join(", ")} · wegen Abwesenheit`, "meine", tage[0])).filter(Boolean);
  return nachr.length ? { ...next, nachrichten: [...nachr, ...(next.nachrichten || [])].filter(behalten) } : next;
}

/* Freigeben mit Protokolleintrag in der Form von mUpd (App.jsx) — erst hier steht fest, wie viele wirklich entfernt sind. */
function freigebenMitProtokoll(sitz, m, zellen, text) {
  const n = einteilungenFreigeben(sitz, m, zellen);
  const zahl = n === m ? 0 : zellen.filter((z) => n.abweichungen[`${z.pid}|${z.tag}`] === undefined
    && m.abweichungen[`${z.pid}|${z.tag}`] !== undefined).length;
  const eintrag = text(zahl);
  return eintrag ? { ...n, protokoll: [{ id: uid("l"), zeit: new Date().toLocaleString("de-DE", { timeZone: "Europe/Berlin" }), text: eintrag }, ...(n.protokoll || [])].slice(0, 200) } : n;
}
const anzahl = (n) => (n === 1 ? "1 Einteilung" : `${n} Einteilungen`);

/**
 * Schreibt `davor` (Abwesenheit oder Genehmigung; null: nur freigeben) und gibt die gewählten Einteilungen frei — in
 * einem Speichervorgang. Gibt `davor` den Bestand unverändert zurück, bleibt auch die Einteilung stehen. Im aktivierten
 * Entwurfsmodell gehen die Zellen getrennt über Entwurf und Sofortweg (die Sperre wiese den PUT ab).
 * @param {any} k Kontext der Aktionen @param {((m: any) => any) | null} davor @param {any[]} zellen @param {string} text
 * @param {any} [an] Schalter — nur für Prüfungen
 */
export function mitFreigabeSchreiben(k, davor, zellen, text, an = ENTWURFSMODELL_AN) {
  if (!zellen.length) return davor ? k.mUpd(davor, text) : undefined;
  if (an !== true) {
    return k.mUpd((m) => {
      const n = davor ? davor(m) : m;
      if (davor && n === m) return m;
      return freigebenMitProtokoll(k.sitz, n, zellen,
        (zahl) => (davor ? `${text}${zahl ? ` · ${anzahl(zahl)} freigegeben` : ""}` : zahl ? text : null));
    }, null);
  }
  const zellenSenden = () => zellenSetzen(k, zellen.map((z) => ({ person: z.pid, tag: z.tag, wert: z.danach })),
    (nur) => k.mUpd((m) => freigebenMitProtokoll(k.sitz, m, nur ? zellen.filter((z) => nur.has(`${z.pid}|${z.tag}`)) : zellen,
      (zahl) => (zahl ? `${anzahl(zahl)} freigegeben` : null)), null),
    { folge: () => true, titel: "Dienst freigeben" }, an);
  if (!davor) return zellenSenden();
  /* Nur freigeben, wenn `davor` wirklich etwas geändert hat. Der Updater kann aufgeschoben laufen (und in React StrictMode doppelt) —
     deshalb wird direkt im Updater genau einmal aufgelöst statt über setTimeout(0). */
  if (k.ref && (!k.ref.current || !k.ref.current.session || !Array.isArray(k.ref.current.mandanten)
    || !k.ref.current.mandanten.some((x) => x.id === k.ref.current.session.mandantId))) {
    return undefined;
  }
  let aufgeloest = false;
  let geaendert = false;
  let hatFehler = false;
  /** @type {any} */
  let fehler;
  /** @type {((g: boolean) => void) | null} */
  let ok = null;
  /** @type {((e: any) => void) | null} */
  let fail = null;
  const abschliessen = (g) => {
    if (aufgeloest) return;
    aufgeloest = true;
    geaendert = g;
    if (ok) ok(g);
  };
  const abbrechen = (e) => {
    if (aufgeloest) return;
    aufgeloest = true;
    hatFehler = true;
    fehler = e;
    if (fail) fail(e);
  };
  k.mUpd((m) => {
    if (!m) { abschliessen(false); return m; }
    try {
      const n = davor(m);
      abschliessen(n !== m);
      return n;
    } catch (e) {
      abbrechen(e);
      return m;
    }
  }, text);
  if (aufgeloest) {
    if (hatFehler) throw fehler;
    return geaendert ? zellenSenden() : undefined;
  }
  return new Promise((resolve, reject) => {
    ok = resolve;
    fail = reject;
  }).then((g) => (g ? zellenSenden() : undefined));
}
