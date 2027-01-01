/* ==========================================================================
   INTELLIGENCE — F15 ÄNDERUNGSÜBERSICHT, SERVERSEITIGER KERN (WP-I24)

   Die Liste „was hat sich im Plan geändert" ist DETERMINISTISCH (engine/aenderungen.mjs); ein Sprachmodell erzeugt sie
   nicht. Ein optionaler Zusammenfassungstext kommt NUR über ein übergebenes Gateway (WP-I13; in diesem Stand höchstens
   die Attrappe) und nur für Planung/Leitung; ohne Gateway oder bei jedem Fehler ist er „nicht verfügbar" (Rückfall).
   Diese Datei importiert kein Gateway und keinen Anbieter, liest keine Umgebung und schreibt nichts.

   Zwei Sichten, drei Einstiege:
   - `aenderungsuebersicht`    Planung/Leitung: der Plan ihrer Rollensicht (alle Personen, die sie sehen darf).
   - `meineAenderungen`        Beschäftigte: NUR die eigene Person und nur veröffentlichte Tage (Entwurfstage sind leer,
                               wie in der Sicht der Beschäftigten); nie eine andere Person, nie ein Text vom Modell.
   - `aenderungsstandErzeugen` der Schnappschuss, den der Aufrufer beim Quittieren („gesehen") ablegt (Zellen).

   Reihenfolge (jede Stufe verweigert im Zweifel):
   1  Schalter: gatewayAn(schalter) — Vorgabe AUS (KI_AUS). Vor allem anderen; der Aufrufer bildet die zweite Ebene aus
      dem Betrieb (Hauptschalter, Pause, Mitbestimmungsfrage, Schalter F15: ki-steuerung.mjs).
   2  Sitzung: Rolle, Person, Raum, Betrieb stammen aus der Sitzung, nie aus der Anfrage; Demo-, Sicherungs-,
      Intelligence- und Platzhaltersitzungen nie.
   3  Rolle: Planung/Leitung gegen die Positivliste (nie Betriebsrat, Betreiber, Schichtverantwortung, Kunde);
      Beschäftigte nur über `meineAenderungen`/`aenderungsstandErzeugen`.
   4  Freigabe der Funktion (funktionenFreigegeben enthält "F15").
   5  Anfrage: nur { zeitraum: { von, bis } }, höchstens 62 Tage; kein weiterer Schlüssel.
   6  Der heutige Stand nur über bestandFuerRolle (Rollensicht). Abwesenheiten (Krankmeldungen, Gründe, Notizen) werden
      im Vergleich ausgeblendet.
   7  Ausgabe: Kennungen, Namen aus der Sicht, Dienstkurzname, Art, Tag, Dienstzeiten — sonst nichts.

   Der Vergleichsstand kommt vom Aufrufer: `ladeStand` (Zellenschnappschuss je Person, aenderungsstand.mjs) oder — Altweg —
   `ladeVergleich` (ein früherer Bestand). Ohne Vergleichsstand: status "kein_vergleich".
   ========================================================================== */
import { bestandFuerRolle } from "../../rechte.mjs";
import { planZellen, zellenVergleichen, zellenGueltig, AENDERUNGEN_GRENZEN, AenderungenEingabeFehler } from "../../engine/aenderungen.mjs";
import { istEntwurfstag } from "../../planfreigabe.mjs";
import { funktionEintrag, rolleDarf } from "../positivliste.mjs";
import { betriebIndexAusSitzung } from "../alias.mjs";
import { sperrlisteBilden, leckPruefen, bekannteAliasPlatzhalterEntfernen } from "../leckpruefung.mjs";
import { KiFehler } from "../fehler.mjs";
import { mitVergleichImLauf, dispatcherBruecke } from "./aenderungs-kontext.mjs";

export const F15_ZUSAMMENFASSUNG_TEXT = "Die Textzusammenfassung ist derzeit nicht verfügbar. Die Liste der Änderungen unten ist berechnet.";
export const F15_EIGEN_ROLLE = "mitarbeiter";
const F15_GEMINI_TEXT_MAX = 4000;
const F15_VERGLEICH_MAX_EREIGNISSE = 201; // AENDERUNG_FAKTEN_MAX (200) + 1 für Kürzungshinweis im Rechenkern
const TAG = /^\d{4}-\d{2}-\d{2}$/;
/* Kein Import aus gateway/*: Der Server-Graph (server/funktionen/planaenderungen.mjs) darf das Gateway nicht erreichen
   (pruefungen/abnahme-c-schalter.test.js, D). Die Zwei-Ebenen-Regel ist dieselbe wie gatewayAn (gateway/schalter.mjs): beide
   Ebenen müssen genau "an" liefern; alles andere — auch ein Wurf — heißt aus (pruefungen/intelligence-aenderungsuebersicht.test.js). */
const ebeneAn = (lies) => { try { return typeof lies === "function" && lies() === "an"; } catch { return false; } };
const zweiEbenenAn = (s) => !!s && ebeneAn(s.prozess) && ebeneAn(s.laufzeit);
class AusFehler extends KiFehler {
  constructor() { super("KI_INTERN", "Intelligence ist ausgeschaltet."); this.name = "GatewayFehler"; this.code = "KI_AUS"; }
}
const istObj = (w) => !!w && typeof w === "object" && !Array.isArray(w);
const tageZwischen = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
const tagePlus = (s, n) => new Date(Date.parse(`${s}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const tagGueltig = (s) => typeof s === "string" && TAG.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

function anfrageLesen(anfrage) {
  const ok = istObj(anfrage) && Object.keys(anfrage).every((k) => k === "zeitraum") && istObj(anfrage.zeitraum)
    && Object.keys(anfrage.zeitraum).every((k) => k === "von" || k === "bis")
    && tagGueltig(anfrage.zeitraum.von) && tagGueltig(anfrage.zeitraum.bis)
    && anfrage.zeitraum.bis >= anfrage.zeitraum.von && tageZwischen(anfrage.zeitraum.von, anfrage.zeitraum.bis) + 1 <= AENDERUNGEN_GRENZEN.tage;
  if (!ok) throw new KiFehler("KI_EINGABE", "Anfrage ungültig.");
  return { von: anfrage.zeitraum.von, bis: anfrage.zeitraum.bis };
}

function sichtVon(bestand, sitzung, idx) {
  const sb = bestandFuerRolle(bestand, { ...sitzung, betrieb: idx });
  const m = sb && Array.isArray(sb.mandanten) ? sb.mandanten[0] : null;
  if (!istObj(m)) throw new KiFehler("KI_NICHT_GEFUNDEN", "Nicht gefunden.");
  return m;
}

/** Sitzungen, die nie Intelligence-Funktionen auslösen (Demo, Sicherungsschlüssel, Dienstzugang der Intelligence, Platzhalter, Support). */
const fremdeSitzung = (s) => s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true;

/**
 * Stufen 1–6: alles, was vor dem Rechnen verweigert. Gibt die Bausteine der Rechnung zurück.
 * @param {"voll"|"eigen"} art
 */
async function vorbereiten(o, art) {
  if (!zweiEbenenAn(o && o.schalter)) throw new AusFehler();
  const sitzung = o.sitzung;
  if (!istObj(sitzung) || typeof sitzung.rolle !== "string" || typeof sitzung.person !== "string" || typeof sitzung.bestand !== "string"
    || !sitzung.person || !sitzung.bestand) throw new KiFehler("KI_NICHT_ANGEMELDET", "Nicht angemeldet.");
  if (fremdeSitzung(sitzung)) throw new KiFehler("KI_ROLLE", "Diese Rolle darf die Funktion nicht auslösen.");
  const rolleOk = art === "eigen" ? sitzung.rolle === F15_EIGEN_ROLLE : rolleDarf(funktionEintrag("F15"), sitzung.rolle);
  if (!rolleOk) throw new KiFehler("KI_ROLLE", "Diese Rolle darf die Funktion nicht auslösen.");
  if (!new Set(o.funktionenFreigegeben || []).has("F15")) throw new KiFehler("KI_FUNKTION", "Diese Funktion ist nicht freigeschaltet.");
  const zr = anfrageLesen(o.anfrage);
  if (!tagGueltig(o.heute)) throw new KiFehler("KI_EINGABE", "Anfrage ungültig.");

  const bestand = await o.ladeBestand(sitzung.bestand);
  const idx = betriebIndexAusSitzung(sitzung, bestand);
  if (idx === null) throw new KiFehler("KI_NICHT_GEFUNDEN", "Nicht gefunden.");
  const roh = bestand && Array.isArray(bestand.mandanten) ? bestand.mandanten[idx] : null;
  if (!istObj(roh)) throw new KiFehler("KI_NICHT_GEFUNDEN", "Nicht gefunden.");
  const gesamt = sichtVon(bestand, sitzung, idx);
  if (String(gesamt.id) !== String(roh.id)) throw new KiFehler("KI_NICHT_GEFUNDEN", "Nicht gefunden.");
  let jetzt = gesamt;
  if (art === "eigen") {
    /* Die Sicht der Beschäftigten enthält den ganzen Plan des Betriebs; hier bleibt NUR die eigene Person. */
    const ich = (Array.isArray(gesamt.personen) ? gesamt.personen : []).find((p) => istObj(p) && String(p.id) === sitzung.person);
    if (!ich) throw new KiFehler("KI_NICHT_GEFUNDEN", "Nicht gefunden.");
    jetzt = { ...gesamt, personen: [ich] };
  }
  return { sitzung, zr, heute: o.heute, idx, roh, jetzt, art };
}

/** Beschäftigte: Entwurfstage sind leer (sie sehen sie nicht, auch nicht als „neu" oder „entfernt"). */
function ohneEntwurf(z, roh, heute) {
  const tage = [];
  for (let d = z.von; d <= z.bis; d = tagePlus(d, 1)) tage.push(d);
  const weg = tage.map((d) => istEntwurfstag(roh, d, heute));
  if (!weg.some(Boolean)) return z;
  const zellen = {};
  for (const id of z.personen) zellen[id] = z.zellen[id].map((x, i) => (weg[i] ? "" : x));
  return { ...z, zellen };
}

function zellenVon(b) {
  const z = planZellen(b.jetzt, { ...b.zr, heute: b.heute });
  return b.art === "eigen" ? ohneEntwurf(z, b.roh, b.heute) : z;
}

/**
 * Der Schnappschuss, den der Aufrufer beim Quittieren ablegt — geprüft über dieselben Stufen wie die Anzeige.
 * Beschäftigte (Rolle mitarbeiter) bekommen Art „eigen", alle anderen berechtigten Rollen Art „voll".
 */
export async function aenderungsstandErzeugen(o) {
  const art = o && o.sitzung && o.sitzung.rolle === F15_EIGEN_ROLLE ? "eigen" : "voll";
  const b = await vorbereiten(o, art);
  let z;
  try { z = zellenVon(b); } catch (e) {
    if (e instanceof AenderungenEingabeFehler) throw new KiFehler("KI_EINGABE", "Anfrage ungültig.");
    throw new KiFehler("KI_INTERN", "Vergleich nicht möglich.");
  }
  return { art, betrieb: String(b.jetzt.id), zellen: z };
}

const KOPF = (zr) => ({ funktion: "F15", quelle: "berechnet", zeitraum: zr, zusammenfassung: { verfuegbar: false, text: F15_ZUSAMMENFASSUNG_TEXT } });

async function vergleichen(o, art) {
  const b = await vorbereiten(o, art);
  const kopf = KOPF(b.zr);
  const keiner = { ...kopf, status: "kein_vergleich", ereignisse: [], zaehler: { neu: 0, geaendert: 0, entfernt: 0 } };

  let vorher = null;   // Zellenschnappschuss des früheren Stands
  let seit;
  if (typeof o.ladeStand === "function") {
    const g = await o.ladeStand(b.sitzung.bestand, b.sitzung, { art, betrieb: String(b.jetzt.id) });
    if (g && zellenGueltig(g.zellen)) {
      vorher = g.zellen;
      seit = typeof g.am === "string" && /^\d{4}-\d{2}-\d{2}/.test(g.am) ? g.am.slice(0, 10) : undefined;
    }
  } else if (art === "voll" && typeof o.ladeVergleich === "function") {
    const vglBestand = await o.ladeVergleich(b.sitzung.bestand, b.sitzung);
    const vglIdx = vglBestand && Array.isArray(vglBestand.mandanten)
      ? vglBestand.mandanten.findIndex((m) => istObj(m) && String(m.id) === String(b.jetzt.id)) : -1;
    /* Die Sicht des Vergleichsstands wird genau wie die des heutigen Stands gebildet (Rollenfilter, Bereich). */
    if (vglIdx >= 0) {
      try { vorher = planZellen(sichtVon(vglBestand, b.sitzung, vglIdx), { ...b.zr, heute: b.heute }); } catch (e) {
        if (e instanceof AenderungenEingabeFehler) throw new KiFehler("KI_EINGABE", "Anfrage ungültig.");
        throw e;
      }
    }
  }
  if (!vorher) return keiner;

  /* Verglichen wird nur, was beide Stände abdecken. */
  const von = vorher.von > b.zr.von ? vorher.von : b.zr.von;
  const bis = vorher.bis < b.zr.bis ? vorher.bis : b.zr.bis;
  if (bis < von) return keiner;
  let jetztZ, r;
  try {
    jetztZ = zellenVon(b);
    const v = art === "eigen" ? ohneEntwurf(vorher, b.roh, b.heute) : vorher;
    r = zellenVergleichen(v, jetztZ, { von, bis });
  } catch (e) {
    if (e instanceof AenderungenEingabeFehler) throw new KiFehler("KI_EINGABE", "Anfrage ungültig.");
    throw new KiFehler("KI_INTERN", "Vergleich nicht möglich.");
  }
  const personen = new Map((Array.isArray(b.jetzt.personen) ? b.jetzt.personen : []).filter(istObj).map((p) => [String(p.id), p]));
  const dienste = { ...vorher.dienste, ...jetztZ.dienste };
  const dk = (id) => { if (id === null) return null; const d = dienste[id]; return { id, kurz: d && typeof d.kurz === "string" ? d.kurz : id }; };
  const ereignisse = r.ereignisse.map((e) => {
    const p = personen.get(e.personId);
    return { personId: e.personId, name: p ? `${p.vorname ?? ""} ${p.nachname ?? ""}`.trim() : null, datum: e.datum, art: e.art,
      von: dk(e.von), nach: dk(e.nach), zeiten: e.zeiten, entwurf: art === "eigen" ? false : istEntwurfstag(b.jetzt, e.datum, b.heute) };
  });
  const aus = { ...kopf, status: "ok", ereignisse, zaehler: r.zaehler, ohneVergleich: r.ohneVergleich, gekuerzt: r.gekuerzt };
  if (von !== b.zr.von || bis !== b.zr.bis) aus.vergleichZeitraum = { von, bis };
  if (seit !== undefined) aus.seit = seit;
  const kiKanal = istObj(o.gateway) ? o.gateway : dispatcherBruecke(o.dispatcher);
  if (art === "voll" && istObj(kiKanal) && ereignisse.length) aus.zusammenfassung = await zusammenfassungHolen(kiKanal, b, vergleichFuerEreignisse(vorher, r.ereignisse), { von, bis });
  return aus;
}

/**
 * Optionaler Text vom Gateway (nur Planung/Leitung). Jeder Fehler, jede unvollständige Kennzeichnung und jeder leere
 * Text ergibt den Rückfall „nicht verfügbar"; der Text einer Ausnahme verlässt das Modul nie.
 */
function vergleichFuerEreignisse(vorher, ereignisse) {
  const ids = new Set();
  const limit = Math.min(ereignisse.length, F15_VERGLEICH_MAX_EREIGNISSE);
  for (let i = 0; i < limit; i += 1) ids.add(ereignisse[i].personId);
  const personen = vorher.personen.filter((id) => ids.has(id));
  if (personen.length === vorher.personen.length) return vorher;
  const zellen = {};
  for (const id of personen) Object.defineProperty(zellen, id, { value: vorher.zellen[id], enumerable: true, writable: true, configurable: true });
  return { version: vorher.version, von: vorher.von, bis: vorher.bis, personen, zellen, dienste: vorher.dienste };
}

async function zusammenfassungHolen(gateway, b, vorher, zr) {
  const rueckfall = { verfuegbar: false, text: F15_ZUSAMMENFASSUNG_TEXT };
  if (typeof gateway.ausfuehren !== "function") return rueckfall;
  try {
    const r = await mitVergleichImLauf(vorher, () => gateway.ausfuehren({ ...b.sitzung, betrieb: b.idx }, { funktion: "F15", eingabe: { zeitraum: zr } }));
    const t = istObj(r) && r.status === "fertig" && istObj(r.ergebnis) && typeof r.ergebnis.text === "string" ? r.ergebnis.text.trim() : "";
    const k = istObj(r) ? r.kennzeichnung : null;
    if (t && [...t].length <= F15_GEMINI_TEXT_MAX && istObj(k) && k.kiGestuetzt === true && k.entwurf === true && k.veroeffentlicht === false) {
      const sperrliste = sperrlisteBilden(b.roh, { raum: b.sitzung.bestand });
      const pruefText = bekannteAliasPlatzhalterEntfernen(t, b.jetzt);
      if (!/[{}]/.test(pruefText) && leckPruefen({ text: pruefText }, sperrliste).ok === true) {
        return { verfuegbar: true, quelle: "gemini", text: t, kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: k.geprueft === true } };
      }
    }
  } catch { /* nie der Text der Ausnahme */ }
  return rueckfall;
}

/**
 * Planung und Leitung.
 * @param {{
 *   sitzung: { rolle: string, person: string, bestand: string, betrieb?: number|string },
 *   anfrage: { zeitraum: { von: string, bis: string } },
 *   heute: string,
 *   ladeBestand: (raum: string) => any|Promise<any>,
 *   ladeStand?: (raum: string, sitzung: any, k: { art: string, betrieb: string }) => ({ zellen: any, am?: string }|null)|Promise<({ zellen: any, am?: string }|null)>,
 *   ladeVergleich?: (raum: string, sitzung: any) => any|Promise<any>,
 *   gateway?: { ausfuehren: Function } | null,
 *   dispatcher?: { status: () => any, ausfuehren: Function } | null,
 *   schalter?: { prozess: () => unknown, laufzeit: () => unknown },
 *   funktionenFreigegeben?: Iterable<string>,
 * }} o
 */
export const aenderungsuebersicht = (o) => vergleichen(o, "voll");

/** Beschäftigte: nur die eigene Person, nur veröffentlichte Tage, nie ein Text vom Modell (ein übergebenes Gateway wird ignoriert). */
export const meineAenderungen = (o) => vergleichen({ ...o, gateway: null, dispatcher: null, ladeVergleich: undefined }, "eigen");
