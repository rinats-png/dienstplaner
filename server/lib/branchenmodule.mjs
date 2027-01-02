/* ==========================================================================
   BRANCHENMODULE — Registry und Aktivierung je Betrieb (WP-19, Kern)

   Ein Branchenpaket (src/stufen.js, PAKETE) verkauft Merkmale. Zwölf davon
   sind Fachmodule, die erst gebaut werden: Posten, Wachbuch, Objektbericht
   (Sicherheit); Bereichsplan, Pflegequalifikation (Pflege);
   Bereitschaftsdienst, geteilter Dienst, Funktionsdienst, Rotation (Klinik);
   Anlagen, Maschinenqualifikation, Kontimodelle (Industrie).

   Diese Datei ist der gemeinsame Kern, den alle zwölf teilen — und der
   stabile Vertrag zwischen Kern und Modul:

     - BRANCHENMODULE   die Registry: je Modul Merkmal, Pakete, Status,
                        Abhängigkeiten, Parameter (mit Typ und Vorgabe),
                        Registerregeln und Datenfelder.
     - modulAktiv       gebucht (Paket, Vertrag des Betreibers) UND Status
                        auf der Allowlist (statusWirksam: „vorlaeufig“,
                        „freigegeben“; alles andere fail-closed) UND vom
                        Betrieb eingeschaltet.
     - branchenmoduleZusammen
                        Schreibweg der Moduleinstellungen auf dem Server:
                        Schalter, Mitbestimmungsbestätigung (G6),
                        betriebliche Regelwerte (G4) und Modulprotokoll —
                        nur org.edit (Leitung, Kundenrolle), feste Form,
                        Wann und Wer setzt der Server (WP-19.0).
     - modulNurLesen, moduleinstellungenSicht, modulZustand
                        Abschalten (G3), Sicht je Rolle, Stand für die
                        Oberfläche (WP-19.0).

   Was diese Datei NICHT ist: eine Prüfmaschine. Fachliche Regeln eines
   Moduls stehen als Einträge im einen Regelregister (server/lib/
   branchenkatalog.mjs → src/regelregister.js) und werden dort bewertet.
   Kein Modul bringt eine eigene Stufenlogik mit.

   Jedes Modul ist „geplant", bis sein Paket abgenommen ist (WP-19.13,
   pruefeModulStatus): Es lässt sich nicht einschalten und wirkt nicht, auch
   wenn ein Schalter gespeichert wäre. Der gemeinsame Kern (WP-19.0) hebt
   kein Modul an; Nachweis docs/acc45/wp19-0-nachweis.md.

   Rein: keine Ablage, keine Uhr außer dem Zeitstempel beim Schreiben.
   ========================================================================== */
/* Gegenseitiger Import mit dem Katalog: beide lesen einander nur in
   Funktionen, nie beim Laden. */
import { REGELN_BRANCHEN } from "./branchenkatalog.mjs";
import { kanonischerStatus, regelGeprueft } from "./regelstatus.mjs";
/* Gegenseitiger Import (nur in Funktionen gelesen): die Registerwache der fünf älteren Module. */
import { altmoduldatenVerwerfen } from "./modul-altwege.mjs";
/* Gegenseitiger Import (nur in Funktionen gelesen): die Form eines Postenwechsels für das Wertschema der Berichtigung. */
import { postenAbschnitte } from "./modul-posten.mjs";
import { MODUL_WIRKT_NICHT_CODE } from "./regelwerk.mjs";
/* Gegenseitiger Import mit paketstand-basis.mjs: beide lesen einander nur in Funktionen, nie beim Laden. */
import { kanonischesPaket, paketGekuendigtZum, paketTag, tagGueltig } from "./paketstand-basis.mjs";
import { monatAbgeschlossen } from "./monatsabschluss-stand.mjs";

const stichtagGueltig = (s) => typeof s === "string"
  && (tagGueltig(s) || (/^\d{4}-(0[1-9]|1[0-2])$/.test(s) && tagGueltig(`${s}-01`)));

/**
 * Status eines Moduls.
 *   geplant      nicht gebaut oder fachlich nicht entschieden — lässt sich nicht einschalten, wirkt nie
 *   vorlaeufig   gebaut, Fachregeln vorläufig (höchstens Hinweis); einschaltbar
 *   freigegeben  vom Nutzer abgenommen
 * @typedef {"geplant" | "vorlaeufig" | "freigegeben"} ModulStatus
 */
export const MODUL_STATUS = Object.freeze(["geplant", "vorlaeufig", "freigegeben"]);

/**
 * Die Status, mit denen ein Modul wirken kann (Allowlist, WP-19 B4) — die eine Stelle für
 * modulAktiv und die Registerwache der fünf älteren Module (modul-altwege.mjs). Alles andere
 * (geplant, unbekannt, fehlend, null, andere Schreibweise, Leerzeichen, Objekt, Prototyp-Name)
 * wirkt nicht: fail-closed.
 */
export const WIRKSAME_STATUS = Object.freeze(["vorlaeufig", "freigegeben"]);

/** Kann ein Modul mit diesem Status wirken? Nur exakt ein Eintrag aus WIRKSAME_STATUS. */
export const statusWirksam = (status) => typeof status === "string" && WIRKSAME_STATUS.includes(status);

/** @typedef {"boolean" | "zahl" | "text" | "auswahl"} ParameterTyp */
export const PARAMETER_TYPEN = Object.freeze(["boolean", "zahl", "text", "auswahl"]);

/**
 * Ein Parameter, den der Betrieb an einem Modul einstellt.
 * `vorlaeufig: true` heißt: Die Vorgabe ist eine Annahme, keine Nutzerentscheidung.
 * @typedef {{
 *   typ: ParameterTyp,
 *   standard: any,
 *   min?: number, max?: number, ganzzahl?: boolean,
 *   werte?: string[],
 *   maxLaenge?: number,
 *   vorlaeufig?: boolean,
 *   text?: string,
 *   grundlage?: { gesetzMax?: number, gesetzText?: string, bezeichnung: string, einheit?: string, nichtGeprueft?: boolean, rechtsgrundlagen?: readonly string[] },
 * }} ParameterSchema
 */

/**
 * Ein Branchenmodul — der Vertrag zwischen Kern und Modul.
 * @typedef {{
 *   id: string,
 *   merkmal: string,
 *   name: string,
 *   pakete: string[],
 *   status: ModulStatus,
 *   abhaengigVon: string[],
 *   mitbestimmung: boolean,
 *   parameter: Record<string, ParameterSchema>,
 *   regelIds: string[],
 *   datenfelder: string[],
 *   personenfelder?: string[],
 *   sachfelder?: string[],
 *   ausnahmeUi?: boolean,
 *   bewachvFrist?: boolean,
 *   berichtigungsWerte?: Record<string, (wert: any, mandant: any) => boolean>,
 *   beschreibung?: string,
 *   abnahme?: { datum: string, nachweis: string },
 * }} BranchenModul
 *
 * id            stabile Kennung, gleich dem Merkmal in PAKETE (src/stufen.js)
 * pakete        die Pakete, die das Merkmal verkaufen (Vertragstest gegen PAKETE)
 * abhaengigVon  Module, die aktiv sein müssen, damit dieses wirkt
 * mitbestimmung Einschalten berührt § 87 Abs. 1 Nr. 6 BetrVG: nur mit Bestätigung der Leitung (Entscheidung G6)
 * regelIds      Kennungen im Regelregister (REGELN_BRANCHEN), die zu diesem Modul gehören
 * datenfelder   Betriebsfelder, die das Modul anlegt — jedes braucht einen Eintrag im
 *               Positivkatalog (server/lib/sicht.mjs) und eine Zeile in RECHTEMATRIX.md,
 *               bevor das Modul „vorlaeufig" wird
 * personenfelder Datenfelder mit Personenbezug in der Form { "personId|JJJJ-MM-TT": … } —
 *               der Löschlauf (server/lib/aufbewahrung.mjs) räumt sie ab: Zuordnungen
 *               anonymisierter Personen und Einträge hinter der Plandatenfrist (G3, WP-26)
 * bewachvFrist  Aufzeichnungen des Bewachungsgewerbes (Wachbuch, Objektbericht): Ihre Personenfelder
 *               löscht der Lauf auch bei geprüfter Regel nur, wenn die Regel einen BewachV-Fristtyp
 *               nennt (T-08, BEWACHV_FRISTTYPEN) — die Frist knüpft dort nicht am Eintragstag an.
 * sachfelder    Datenfelder ohne Personenbezug (Liste von Datensätzen mit `id`)
 *               Jedes Datenfeld steht in genau einer der beiden Listen, bevor das Modul
 *               „geplant" verlässt (pruefeModulStatus).
 * ausnahmeUi    Die Oberfläche des Ausnahmewegs (Art. 16/17/18, src/module/kern.jsx, AusnahmewegKarte)
 *               deckt die Datenfelder des Moduls ab (vom Modulpaket geprüft). Ohne sie verlässt
 *               ein Modul mit Datenfeldern „geplant" nicht (pruefeModulStatus, zweiter Opus-Review).
 * berichtigungsWerte Wertschema der Berichtigung (Art. 16) je Personenfeld: (wert, gespeicherter Betrieb)
 *               → true, wenn der berichtigte Wert zulässig ist (etwa eine bekannte Posten-Kennung).
 *               Der Ausnahmeweg berichtigt nur darüber (ohne Schema: nur Löschung); ohne Schema für
 *               jedes Personenfeld verlässt ein Modul „geplant" nicht (dritter Opus-Review F6).
 */
const kennungenVon = (liste, unter) => new Set((Array.isArray(liste) ? liste : []).flatMap((x) =>
  (x && typeof x === "object" && Array.isArray(x[unter]) ? x[unter] : []).map((y) => (y && typeof y === "object" ? y.id : undefined)))
  .filter((id) => typeof id === "string" && id !== ""));
/** Ein Posten, den es im Betrieb gibt (objekte[].posten[].id). */
const bekannterPosten = (w, m) => typeof w === "string" && kennungenVon(m && m.objekte, "posten").has(w);
/** Berichtigung postenPlan (R2, Betreiberentscheidung 2026-11-30, Option A): eine bekannte Posten-Kennung ODER ein Postenwechsel
    in gültiger Form (postenAbschnitte: W1/W13, Reihenfolge, Folgeposten verschieden), dessen Posten alle im Betrieb bekannt sind
    (Waisenschutz: kein Verweis auf einen Posten, den es nicht gibt). Ob der Wechsel zum Dienst passt, prüft der Schreibweg
    zusätzlich (PW-4, postenZusammen mit `dienst`). */
const bekannterPostenOderWechsel = (w, m) => {
  if (typeof w === "string") return bekannterPosten(w, m);
  if (!Array.isArray(w)) return false;
  const a = postenAbschnitte(w);
  return !!a && a.every((x) => bekannterPosten(x.posten, m));
};
/** Berichtigung bereichsPlan: ein Bereich, den es im Betrieb gibt (einheiten[].bereiche[].id). */
const bekannterBereich = (w, m) => typeof w === "string" && kennungenVon(m && m.einheiten, "bereiche").has(w);
/** Berichtigung funktionsPlan: ein Funktionsbereich, den es im Betrieb gibt (funktionsbereiche[].id). */
const bekannterFunktionsbereich = (w, m) => typeof w === "string" && Array.isArray(m && m.funktionsbereiche)
  && m.funktionsbereiche.some((b) => b && b.id === w);
const UHRZEIT_REG = /^([01]\d|2[0-3]):[0-5]\d$/;
const uhrMinReg = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
const schlichtReg = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const idReg = (s) => typeof s === "string" && s.length >= 1 && s.length <= 60 && s.trim() === s && !/[\s|]/.test(s)
  && s !== "__proto__" && s !== "constructor" && s !== "prototype";
/** Berichtigung tourenPlan: bekannte Tour-ID oder geordnete, überschneidungsfreie Abschnittsliste bekannter Touren (ohne Klardaten). */
const bekannteTourOderAbschnittReg = (w, m) => {
  const ix = new Map((Array.isArray(m && m.touren) ? m.touren : []).filter((t) => schlichtReg(t) && idReg(t.id)).map((t) => [t.id, t]));
  if (typeof w === "string") return idReg(w) && ix.has(w);
  if (!Array.isArray(w) || w.length < 1 || w.length > 12) return false;
  let vorherBis = -1;
  for (const a of w) {
    if (!schlichtReg(a) || Object.keys(a).some((k) => k !== "tour" && k !== "von" && k !== "bis")) return false;
    if (!ix.has(a.tour) || typeof a.von !== "string" || typeof a.bis !== "string" || !UHRZEIT_REG.test(a.von) || !UHRZEIT_REG.test(a.bis)) return false;
    const v = uhrMinReg(a.von), b = uhrMinReg(a.bis);
    if (b <= v || v < vorherBis) return false;
    vorherBis = b;
  }
  return true;
};
/** Berichtigung wellenPlan: bekanntes { bereich, welle } oder eindeutige, überschneidungsfreie Liste bekannter Wellen. */
const bekannteWelleOderListeReg = (w, m) => {
  const aufloesen = (e) => {
    if (!schlichtReg(e) || Object.keys(e).some((k) => k !== "bereich" && k !== "welle") || !idReg(e.bereich) || !idReg(e.welle)) return null;
    const b = (Array.isArray(m && m.lagerbereiche) ? m.lagerbereiche : []).find((x) => schlichtReg(x) && x.id === e.bereich);
    const wl = b && Array.isArray(b.wellen) ? b.wellen.find((x) => schlichtReg(x) && x.id === e.welle) : null;
    if (!wl || typeof wl.von !== "string" || typeof wl.bis !== "string" || !UHRZEIT_REG.test(wl.von)
      || !/^(([01]\d|2[0-3]):[0-5]\d|24:00)$/.test(wl.bis)) return null;
    const v = uhrMinReg(wl.von), bi = uhrMinReg(wl.bis);
    return bi > v ? { key: `${b.id}|${wl.id}`, v, bi } : null;
  };
  if (schlichtReg(w)) return aufloesen(w) !== null;
  if (!Array.isArray(w) || w.length < 1 || w.length > 12) return false;
  const seen = new Set();
  const fenster = [];
  for (const e of w) {
    const r = aufloesen(e);
    if (!r || seen.has(r.key) || fenster.some((f) => Math.max(f.v, r.v) < Math.min(f.bi, r.bi))) return false;
    seen.add(r.key);
    fenster.push(r);
  }
  return true;
};
/** Berichtigung revierPlan: bekannte Revier-ID oder überschneidungsfreie Abschnittsliste bekannter Reviere/Kontrollpunkte. */
const bekanntesRevierOderAbschnittReg = (w, m) => {
  const ix = new Map((Array.isArray(m && m.reviere) ? m.reviere : []).filter((r) => schlichtReg(r) && idReg(r.id)).map((r) => [r.id, r]));
  if (typeof w === "string") return idReg(w) && ix.has(w);
  if (!Array.isArray(w) || w.length < 1 || w.length > 24) return false;
  const ivs = [];
  for (const a of w) {
    if (!schlichtReg(a) || Object.keys(a).some((k) => k !== "revier" && k !== "von" && k !== "bis" && k !== "kontrollpunkte")) return false;
    const rev = ix.get(a.revier);
    if (!rev || typeof a.von !== "string" || typeof a.bis !== "string" || !UHRZEIT_REG.test(a.von) || !UHRZEIT_REG.test(a.bis)) return false;
    const s = uhrMinReg(a.von);
    let e = uhrMinReg(a.bis);
    if (e === s) return false;
    if (e < s) e += 1440;
    if (ivs.some((f) => Math.max(f.s, s) < Math.min(f.e, e) || Math.max(f.s + 1440, s) < Math.min(f.e + 1440, e) || Math.max(f.s, s + 1440) < Math.min(f.e, e + 1440))) return false;
    if (!Array.isArray(a.kontrollpunkte) || a.kontrollpunkte.length > 100) return false;
    const kpBek = new Set((Array.isArray(rev.kontrollpunkte) ? rev.kontrollpunkte : []).filter(schlichtReg).map((kp) => kp.id));
    const kpSeen = new Set();
    for (const kpid of a.kontrollpunkte) {
      if (!idReg(kpid) || kpSeen.has(kpid) || !kpBek.has(kpid)) return false;
      kpSeen.add(kpid);
    }
    ivs.push({ s, e });
  }
  return true;
};
/** Berichtigung wechselPlan: bekannte Gruppen-ID oder { gruppe, phase? } innerhalb der Zyklusfolge. */
const bekannteWechselgruppeOderEintragReg = (w, m) => {
  const gruppen = Array.isArray(m && m.wechselgruppen) ? m.wechselgruppen : [];
  const finde = (id) => (idReg(id) ? gruppen.find((g) => schlichtReg(g) && g.id === id) : null);
  if (typeof w === "string") return !!finde(w);
  if (!schlichtReg(w)) return false;
  const keys = Object.keys(w);
  if (!keys.length || keys.some((k) => k !== "gruppe" && k !== "phase")) return false;
  const g = finde(w.gruppe);
  if (!g) return false;
  if (w.phase === undefined || w.phase === null) return true;
  return Number.isInteger(w.phase) && w.phase >= 0 && Array.isArray(g.zyklusfolge) && w.phase < g.zyklusfolge.length;
};

/**
 * Die gespeicherte Einstellung eines Moduls am Betrieb
 * (`mandant.einstellungen.branchenmodule[modulId]`).
 * `eingeschaltetAm` setzt nur der Server beim ersten echten Einschalten und behält es danach
 * (auch nach dem Ausschalten) — erst damit werden Moduldaten nach dem Ausschalten nur lesbar.
 * @typedef {{ an: boolean, parameter?: Record<string, any>, geaendertAm?: string, geaendertVon?: string | null,
 *   eingeschaltetAm?: string, grundlagen?: Record<string, GrenzGrundlage>,
 *   mitbestimmung?: { grundlage: string, bestaetigtAm: string, bestaetigtVon: string | null } }} ModulEinstellung
 */

/** @param {Omit<BranchenModul, "status" | "abhaengigVon" | "mitbestimmung" | "parameter" | "regelIds" | "datenfelder"> & Partial<BranchenModul>} e
    @returns {BranchenModul} */
/** Betreiberentscheidung 2026-12-02 (Live-Aktivierung aller implementierten Module): Alle zwölf Module wirken mit Status „vorlaeufig“.
 *  Technische Grundlage: pruefeModulStatus meldet für alle zwölf nichts (Datenfelder eingeordnet, Ausnahmeweg-Oberfläche, Wertschemata).
 *  Wirkung bleibt je Betrieb: Paket gebucht, Modul vom Betrieb eingeschaltet, Mitbestimmungsgrundlage bestätigt (mitbestimmung). */
const ABNAHME_LIVE = Object.freeze({ datum: "2026-12-02", nachweis: "Betreiberentscheidung 2026-12-02 (Live-Aktivierung); pruefeModulStatus ohne Meldung" });
const modul = (e) => Object.freeze({ status: "vorlaeufig", abnahme: ABNAHME_LIVE, abhaengigVon: [], mitbestimmung: false, parameter: {},
  regelIds: [], datenfelder: [], personenfelder: [], sachfelder: [], ...e });

/* Die zwölf Module. Alle „geplant" — fachliche Fragen stehen in der
   Entscheidungsmatrix, Akzeptanzkriterien (vorläufig) in
   docs/acc45/wp19-module.md. Parameter werden erst mit der Entscheidung
   eingetragen; eine Vorgabe ohne Entscheidung trägt `vorlaeufig: true`. */
/** @type {readonly BranchenModul[]} */
export const BRANCHENMODULE = Object.freeze([
  /* Sicherheit */
  modul({ id: "posten", merkmal: "posten", name: "Objektbezogene Posten", pakete: ["sicherheit", "werk_objektschutz"],
    beschreibung: "Objekte mit Posten, Sollbesetzung und Anforderungen je Posten; Einteilung auf Posten.",
    /* modul-posten.mjs: zwei Betriebsfelder (Positivkatalog sicht.mjs, RECHTEMATRIX); Posten-Dienstarten des Bestands unverändert (G10 a).
       ausnahmeUi (R2, Option A): Die Karte berichtigt auch Postenwechsel-Abschnittslisten (Textform postenWertText/postenWertAusText,
       src/module/ausnahmeweg.js); Wertschema bekannterPostenOderWechsel, Dienstprüfung und Waisenschutz im Schreibweg
       (wp19-modul-rest-nachweis §2a, pruefungen/modul-posten-berichtigung.test.js). Status: „vorlaeufig“ (ABNAHME_LIVE, wirksam je Betrieb). */
    datenfelder: ["objekte", "postenPlan"], personenfelder: ["postenPlan"], sachfelder: ["objekte"], regelIds: ["POSTEN-BESETZUNG-01", "POSTEN-QUAL-01"],
    ausnahmeUi: true, berichtigungsWerte: Object.freeze({ postenPlan: bekannterPostenOderWechsel }) }),
  modul({ id: "wachbuch", merkmal: "wachbuch", name: "Wachbuch", pakete: ["sicherheit", "werk_objektschutz"], mitbestimmung: true,
    beschreibung: "Fortlaufende Einträge je Objekt mit Datum und Uhrzeit (Vorkommnisse, Kontrollgänge, Übergaben, Hinweise); gespeicherte Einträge bleiben unverändert.",
    /* server/lib/modul-wachbuch.mjs: eigenes Betriebsfeld `wachbuch`, Form „Kennung|Tag“ (W1 a); der Verfasser je
       Eintrag macht es zum Personenfeld. Berichtigung über den Ausnahmeweg gibt es nicht (W2 a): nur Löschung. */
    datenfelder: ["wachbuch"], personenfelder: ["wachbuch"], ausnahmeUi: true, bewachvFrist: true,
    berichtigungsWerte: Object.freeze({ wachbuch: () => false }),
    parameter: {
      kontrollIntervallMinuten: { typ: "zahl", standard: 0, min: 0, max: 1440, ganzzahl: true, vorlaeufig: true,
        text: "Längste erlaubte Zeit zwischen zwei Kontrollgängen; 0 = keine Meldung (standardmäßig aus)." },
    } }),
  modul({ id: "objektbericht", merkmal: "objektbericht", name: "Objektbericht", pakete: ["sicherheit", "werk_objektschutz"], mitbestimmung: true,
    abhaengigVon: ["posten"], bewachvFrist: true,
    /* server/lib/modul-objektbericht.mjs: nur Ausgabe (CSV), keine eigenen Betriebsfelder. */
    beschreibung: "Bericht je Objekt und Zeitraum für den Auftraggeber: Soll- und Ist-Besetzung der Posten und die Wachbuchereignisse mit Datum, Uhrzeit und Art (ohne Text, ohne Namen)." }),
  /* Pflege — W54 (P-4): auch im Paket Klinik enthalten (ein Modul, gebucht über Pflege ODER Klinik; Schalter, Rollen und
     Voraussetzungen des Moduls gelten unverändert). */
  modul({ id: "bereichsplan", merkmal: "bereichsplan", name: "Bereichs- und Wachabteilungsplanung", pakete: ["pflege", "klinik"],
    beschreibung: "Zuordnung der Personen eines Dienstes zu Bereichen (Tageseinsatzplan) mit Besetzung je Bereich.",
    /* server/lib/modul-bereichsplan.mjs: Bereiche je Einheit (einheiten[].bereiche) und das Betriebsfeld bereichsPlan. */
    datenfelder: ["bereichsPlan"], personenfelder: ["bereichsPlan"], ausnahmeUi: true, regelIds: ["BEREICH-BESETZUNG-01"],
    berichtigungsWerte: Object.freeze({ bereichsPlan: bekannterBereich }) }),
  modul({ id: "pflegequal", merkmal: "pflegequal", name: "Pflegequalifikationen", pakete: ["pflege", "klinik", "ambulante_pflege"],
    beschreibung: "Qualifikationsniveaus und Betreuungskräfte nach § 43b SGB XI in der Besetzung je Dienst.",
    /* server/lib/modul-pflegequal.mjs: Niveaus als Sachfeld (Konfiguration, keine Personendaten). Betreuung wird getrennt
       gezählt (Q2 a). Q3 b (W21-P): Registerregel PFLEGEQUAL-BESETZUNG-01 mit Mindestwerten je Betrieb als Moduleinstellung;
       die Werte sind offen (Fachnachweis), Vorgabe 0 = keine Prüfung, höchstens Hinweis. */
    datenfelder: ["pflegeNiveaus"], sachfelder: ["pflegeNiveaus"], ausnahmeUi: true, regelIds: ["PFLEGEQUAL-BESETZUNG-01"],
    parameter: {
      mindestFachkraefte: { typ: "zahl", standard: 0, min: 0, max: 200, ganzzahl: true, vorlaeufig: true,
        text: "Mindestzahl Fachkräfte je Dienst; 0 = keine Prüfung. Den Wert legt der Betrieb nach seinem Versorgungsvertrag fest." },
      mindestPflegekraefte: { typ: "zahl", standard: 0, min: 0, max: 200, ganzzahl: true, vorlaeufig: true,
        text: "Mindestzahl Pflegekräfte (Fachkräfte und Assistenz, ohne Betreuungskräfte) je Dienst; 0 = keine Prüfung." },
    } }),
  /* Klinik */
  modul({ id: "bereitschaftsdienst", merkmal: "bereitschaftsdienst", name: "Bereitschaftsdienst und Rufbereitschaft mit Anrechnung",
    pakete: ["klinik", "komplexe_wechselschicht"],
    beschreibung: "Bereitschaftsstufen mit Anrechnungsfaktor und Inanspruchnahme. Eine wöchentliche Höchstarbeitszeit einschließlich Bereitschaft stellt die Leitung als betriebliche Grenze mit Grundlage (Tarifvertrag oder Betriebsvereinbarung) ein; sie wird in der Planprüfung als Hinweis geprüft. Die Anrechnung wird berechnet und neben dem Ist angezeigt; eine Anrechnung im Stundenkonto ist je Betrieb mit Grundlage konfigurierbar (Standard: aus).",
    /* server/lib/modul-bereitschaftsdienst.mjs: Stufen (Sachfeld, R1 a) und Dienste je Person und Tag (Personenfeld,
       Verfasser- und Zeitbezug; Berichtigung gibt es nicht, nur Löschung). Opt-out (§ 7 Abs. 2a, Abs. 7 ArbZG): siehe optOutHoechstArbeitszeitStunden / optOutWirksamAm. */
    datenfelder: ["bereitschaftStufen", "bereitschaft"], sachfelder: ["bereitschaftStufen"], personenfelder: ["bereitschaft"],
    ausnahmeUi: true, berichtigungsWerte: Object.freeze({ bereitschaft: () => false }),
    regelIds: ["BEREIT-HOECHST-01", "BEREITSCHAFT-RUHE-01"],
    parameter: {
      hoechstArbeitszeitStunden: { typ: "zahl", standard: 0, min: 0, max: 168, ganzzahl: false, vorlaeufig: true,
        text: "Höchstarbeitszeit je Woche einschließlich Bereitschaft, wird als Hinweis geprüft; 0 = keine Grenze (Vorgabe des Betriebs, R4 offen).",
        /* E-3 (2026-12-03): nur mit Grundlage; ohne Opt-out nie über 48 h je Woche (§ 7 Abs. 8 ArbZG, Durchschnitt).
           Ein individuelles Opt-out nach § 7 Abs. 2a ArbZG (schriftliche Einwilligung je Person, max. 60 h) wird über optOutHoechstArbeitszeitStunden abgebildet. */
        grundlage: { gesetzMax: 48, bezeichnung: "Höchstarbeitszeit je Woche einschließlich Bereitschaft",
          /* W20: angeschlossen — bereitschaftWochenBefunde in der Planprüfung (engine/befunde.mjs), Hinweis, nie Sperre. */
          gesetzText: "höchstens 48 h je Woche (§ 7 Abs. 8 ArbZG; individuelles Opt-out nach § 7 Abs. 2a ArbZG über optOutHoechstArbeitszeitStunden)" } },
      optOutHoechstArbeitszeitStunden: {
        typ: "zahl", standard: 0, min: 0, max: 60, ganzzahl: false, vorlaeufig: true,
        text: "Wöchentliche Höchstarbeitszeit mit Opt-out (§ 7 Abs. 2a ArbZG) ausschließlich für Beschäftigte mit dokumentierter schriftlicher Einwilligung; 0 = kein Opt-out (Vorgabe). Wirkt nur mit Tarifvertrag/Betriebsvereinbarung und unbefristeter bzw. nicht abgelaufener Einwilligung (6 Monate Widerrufsfrist gem. § 7 Abs. 7 ArbZG).",
        grundlage: {
          gesetzMax: 60,
          bezeichnung: "Opt-out-Höchstarbeitszeit je Woche (§ 7 Abs. 2a ArbZG)",
          gesetzText: "höchstens 60 h je Woche bei Tarifvertrag/Betriebsvereinbarung und schriftlicher Einwilligung (§ 7 Abs. 2a, Abs. 7 ArbZG)",
        },
      },
      ausgleichsWochen: { typ: "zahl", standard: 1, min: 1, max: 26, ganzzahl: true, vorlaeufig: true,
        text: "Ausgleichszeitraum in Wochen für den rollierenden Wochendurchschnitt der Höchstarbeitszeit einschließlich Bereitschaft (Hinweis, nie Sperre); 1 = Einzelwoche (Vorgabe). Eine Abweichung größer als 1 braucht eine Grundlage (Tarifvertrag oder Betriebsvereinbarung). Für volle Kalendermonate (z. B. 6 oder 12 Kalendermonate gem. § 7 Abs. 8 ArbZG) „Ausgleichszeitraum in Kalendermonaten“ nutzen — 52 Wochen sind nicht gleich 12 Kalendermonate.",
        grundlage: { bezeichnung: "Ausgleichszeitraum der wöchentlichen Höchstarbeitszeit", einheit: "Wochen" } },
      ausgleichsKalendermonate: {
        typ: "zahl", standard: 0, min: 0, max: 12, ganzzahl: true, vorlaeufig: true,
        text: "Ausgleichszeitraum in vollen Kalendermonaten (1–12; 0 = nicht gesetzt, es gilt der wochengenaue Ausgleichszeitraum). Abweichungen von 0 brauchen eine Grundlage (Tarifvertrag oder Betriebsvereinbarung); § 7 Abs. 8 S. 1 ArbZG: höchstens 12 Kalendermonate, bei Zulassung nach § 7 Abs. 5 ArbZG höchstens 6 Kalendermonate oder 24 Wochen.",
        grundlage: {
          gesetzMax: 12,
          gesetzText: "höchstens 12 Kalendermonate (§ 7 Abs. 8 S. 1 ArbZG; bei Zulassung nach § 7 Abs. 5 ArbZG höchstens 6 Kalendermonate oder 24 Wochen)",
          bezeichnung: "Ausgleichszeitraum in Kalendermonaten",
          einheit: "Kalendermonate",
          rechtsgrundlagen: ["abs5", "abs1", "abs2", "abs3", "abs8"],
        },
      },
      kontoModus: { typ: "auswahl", standard: "aus", werte: ["aus", "arbeitszeit", "faktor"], vorlaeufig: true,
        text: "Wirkung der Bereitschaft auf das Stundenkonto: „aus“ (Vorgabe, nur neben dem Ist angezeigt), „arbeitszeit“ (Bereitschaft voll, Rufbereitschaft nur Inanspruchnahme) oder „faktor“ (Inanspruchnahme voll, übrige Zeit mit Stufenfaktor; ohne Faktor 0). Eine Abweichung von „aus“ braucht eine Grundlage (Tarifvertrag oder Betriebsvereinbarung).",
        grundlage: { bezeichnung: "Anrechnung der Bereitschaft im Stundenkonto" } },
      ruhezeitNachEinsatzStunden: { typ: "zahl", standard: 0, min: 0, max: 24, ganzzahl: false, vorlaeufig: true,
        text: "Ruhezeit nach dem Ende einer Inanspruchnahme bis zum Beginn eines regulären Dienstes (Hinweis, nie Sperre); 0 = keine Prüfung. Gesetzlicher Anhaltspunkt: 11 Stunden (§ 5 Abs. 1 ArbZG) — keine pauschale Tarifannahme, der Betrieb trägt seinen Wert ein." },
    } }),
  modul({ id: "geteilterdienst", merkmal: "geteilterdienst", name: "Geteilte Dienste", pakete: ["klinik", "ambulante_pflege"],
    beschreibung: "Dienste mit zwei Abschnitten: zweiter Abschnitt je Dienstart, Ruhezeit ab Ende des zweiten Abschnitts (Hinweis). Eine Höchstspanne stellt die Leitung als betriebliche Grenze mit Grundlage (Tarifvertrag oder Betriebsvereinbarung) ein.",
    /* server/lib/modul-geteilterdienst.mjs: Feld zweiterAbschnitt der Dienstart (Bestand) — keine neuen Betriebsfelder. */
    regelIds: ["GETEILT-RUHE-01", "GETEILT-SPANNE-01"],
    parameter: {
      hoechstSpanneStunden: { typ: "zahl", standard: 0, min: 0, max: 24, ganzzahl: false, vorlaeufig: true,
        text: "Höchstspanne vom Beginn des ersten bis zum Ende des zweiten Abschnitts; 0 = keine Grenze (Matrix T2 b).",
        /* E-3: nur mit Grundlage; nie über 24 h − 11 h Mindestruhe (§ 5 Abs. 1 ArbZG) = 13 h. */
        grundlage: { gesetzMax: 13, bezeichnung: "Höchstspanne geteilter Dienste",
          gesetzText: "höchstens 13 h: 24 h abzüglich der Mindestruhezeit von 11 h (§ 5 Abs. 1 ArbZG)" } },
    } }),
  modul({ id: "funktionsdienst", merkmal: "funktionsdienst", name: "Funktionsdienste", pakete: ["klinik"],
    beschreibung: "Funktionsbereiche (etwa OP, Anästhesie, Endoskopie) mit eigener Soll-Besetzung. Bei eingetragener Soll-Besetzung zeigt die Prüfung fehlende Besetzung und fehlende Qualifikationen je Bereich als Hinweis an, nie als Sperre.",
    /* server/lib/modul-funktionsdienst.mjs: Bereiche (Sachfeld, F1 a) und Einteilung je Person und Tag (Personenfeld). */
    datenfelder: ["funktionsbereiche", "funktionsPlan"], sachfelder: ["funktionsbereiche"], personenfelder: ["funktionsPlan"],
    ausnahmeUi: true, berichtigungsWerte: Object.freeze({ funktionsPlan: bekannterFunktionsbereich }),
    regelIds: ["FUNKTION-BESETZUNG-01", "FUNKTION-QUAL-01"] }),
  modul({ id: "rotation", merkmal: "rotation", name: "Rotationen", pakete: ["klinik", "komplexe_wechselschicht"],
    beschreibung: "Geplante Wechsel von Personen zwischen Einheiten über Zeiträume (Einsatzrotation).",
    /* server/lib/modul-rotation.mjs: Einsätze und Zugehörigkeitswechsel, Form „Kennung|von“ (X2 a). Personenfeld;
       Berichtigung gibt es nicht (nur Löschung). Ein Dienstplaneintrag ändert die Zugehörigkeit nie (X2). */
    datenfelder: ["rotationen"], personenfelder: ["rotationen"], ausnahmeUi: true,
    berichtigungsWerte: Object.freeze({ rotationen: () => false }),
    regelIds: ["ROTATION-UEBERSCHNEIDUNG-01"] }),
  /* Industrie */
  modul({ id: "anlagen", merkmal: "anlagen", name: "Anlagenbindung", pakete: ["industrie", "logistik"],
    beschreibung: "Anlagen als Einsatzort mit Mindestbesetzung und Laufzeitkalender.",
    /* server/lib/modul-anlagen.mjs: Betriebsmittel der Art „anlage" (Matrix A1 a), Felder
       mindestBesetzung und laufzeit — keine neuen Betriebsfelder. */
    regelIds: ["ANLAGEN-BESETZUNG-01"] }),
  modul({ id: "maschinenqual", merkmal: "maschinenqual", name: "Maschinenqualifikationen", pakete: ["industrie", "logistik"],
    abhaengigVon: ["anlagen"],
    beschreibung: "Qualifikationsmatrix Person × Anlage mit Ablauf und Unterweisung.",
    /* server/lib/modul-maschinenqual.mjs: bestehende Kompetenzen (Matrix M1 a), Feld befaehigtePerson (M3 a). */
    regelIds: ["MASCHQUAL-BESETZUNG-01"] }),
  modul({ id: "kontimodelle", merkmal: "kontimodelle", name: "Kontischichtmodelle mit Stufenversatz", pakete: ["industrie", "logistik", "komplexe_wechselschicht"],
    beschreibung: "Assistent für Schichtgruppen, Versatz und Jahresarbeitszeit im kontinuierlichen Betrieb.",
    /* Rechnung: server/lib/modul-kontimodelle.mjs. Keine Registerregel (Matrix K1 a), keine neuen Daten —
       der Assistent setzt Schichtfolge und Einheiten über die bestehenden Felder (pattern.edit). */
    parameter: {
      sollWochenstunden: { typ: "zahl", standard: 40, min: 1, max: 60, ganzzahl: false, vorlaeufig: true,
        text: "Vertragliche Wochenarbeitszeit, gegen die der Assistent die Jahresarbeitszeit abgleicht." },
      stundenJeFreischicht: { typ: "zahl", standard: 8, min: 1, max: 24, ganzzahl: false, vorlaeufig: true,
        text: "Dauer einer Freischicht für den Ausgleichsvorschlag (Matrix K2 c)." },
    } }),
  /* Ambulante Pflege (BE-12 P0.2, W-BP-AMB) — Paket Zustand 5 (buchbar seit 2026-12-24, NEU-3A & § 6). */
  modul({ id: "tourenplan", merkmal: "tourenplan", name: "Tourenplan (Ambulante Pflege)", pakete: ["ambulante_pflege"],
    abnahme: Object.freeze({ datum: "2026-12-24", nachweis: "W-BP-AMB (BE-12 P0.2): Fachmodul tourenplan inkl. Validierung, Befunde, HTTP-Handler, UI und Stufe-3-Tests; Integration Bundle-S" }),
    beschreibung: "Tourenrahmenplanung für ambulante Pflegedienste ohne Patienten-Klardaten und ohne patientenbezogene Routenoptimierung: Versorgungsgebiete, Zeitfenster, Fahrzeitpuffer, Sollbesetzung und Pflichtqualifikationen.",
    datenfelder: ["touren", "tourenPlan"], personenfelder: ["tourenPlan"], sachfelder: ["touren"], ausnahmeUi: true,
    regelIds: ["TOUREN-BESETZUNG-01", "TOUREN-QUAL-01", "TOUREN-WEGEZEIT-01"],
    berichtigungsWerte: Object.freeze({ tourenPlan: bekannteTourOderAbschnittReg }) }),
  /* Logistik (BE-12 P0.2, W-BP-LOG) — Paket Zustand 5 (buchbar seit 2026-12-24, NEU-3A & § 6). */
  modul({ id: "lagerwellen", merkmal: "lagerwellen", name: "Lager- und Verladewellenplanung", pakete: ["logistik"],
    abnahme: Object.freeze({ datum: "2026-12-24", nachweis: "W-BP-LOG (BE-12 P0.2): Modulvertrag, HTTP-Handler, Crystal-1.5-UI und Vitest-Prüfung; Integration Bundle-S" }),
    beschreibung: "Lagerbereiche mit Rampen-/Tore-Kapazität, Verladewellen mit Sollbesetzung und Nachweisen (z. B. Flurförderzeug, ADR Gefahrgut, Ladungssicherung) sowie nicht-überlappende Welleneinteilungen.",
    datenfelder: ["lagerbereiche", "wellenPlan"], personenfelder: ["wellenPlan"], sachfelder: ["lagerbereiche"], ausnahmeUi: true,
    regelIds: ["LAGER-BESETZUNG-01", "LAGER-QUAL-01", "LAGER-SPITZENLAST-01"],
    berichtigungsWerte: Object.freeze({ wellenPlan: bekannteWelleOderListeReg }) }),
  /* Werk- & Objektschutz (BE-12 P0.2, W-BP-WERK) — Paket Zustand 5 (buchbar seit 2026-12-24, NEU-3A & § 6). */
  modul({ id: "revierkontrolle", merkmal: "revierkontrolle", name: "Revierkontrolle & Werkschutz", pakete: ["werk_objektschutz"],
    mitbestimmung: true, bewachvFrist: true,
    abnahme: Object.freeze({ datum: "2026-12-24", nachweis: "Track C BE-12 P0.2 (W-BP-WERK); pruefungen/modul-revierkontrolle.test.js; Integration Bundle-S" }),
    beschreibung: "Reviere mit Werk-/Tor-Bezeichnung, Pflicht-Kontrollpunkten, Kontrollintervall (15–1440 Min.), Sollbesetzung und Qualifikationen; Einteilung je Person und Tag oder in überschneidungsfreien Kontrollgang-Abschnitten.",
    datenfelder: ["reviere", "revierPlan"], personenfelder: ["revierPlan"], sachfelder: ["reviere"], ausnahmeUi: true,
    regelIds: ["REVIER-BESETZUNG-01", "REVIER-QUAL-01", "REVIER-INTERVALL-01"],
    berichtigungsWerte: Object.freeze({ revierPlan: bekanntesRevierOderAbschnittReg }) }),
  /* Komplexe Wechselschicht (BE-12 P0.2, W-BP-WECHSEL) — Paket Zustand 5 (buchbar seit 2026-12-24, NEU-3A & § 6). */
  modul({ id: "wechselschicht", merkmal: "wechselschicht", name: "Komplexe Wechselschichtmodelle", pakete: ["komplexe_wechselschicht"],
    abnahme: Object.freeze({ datum: "2026-12-24", nachweis: "W-BP-WECHSEL: pruefungen/modul-wechselschicht.test.js; Integration Bundle-S" }),
    beschreibung: "4-, 5-, 6-Schicht- und individuelle Wechselgruppen mit Rotationsprüfung, betrieblicher Nachtblock-Vorgabe, Gruppen-Besetzungshinweis und Wochenendquote.",
    datenfelder: ["wechselgruppen", "wechselPlan"], personenfelder: ["wechselPlan"], sachfelder: ["wechselgruppen"], ausnahmeUi: true,
    regelIds: ["WECHSEL-ROTATION-01", "WECHSEL-GRUPPE-01", "WECHSEL-NACHTBLOCK-01"],
    berichtigungsWerte: Object.freeze({ wechselPlan: bekannteWechselgruppeOderEintragReg }) }),
]);

const hat = (o, k) => !!o && typeof o === "object" && Object.prototype.hasOwnProperty.call(o, k);
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

const BRANCHENMODULE_BY_ID = new Map(BRANCHENMODULE.map((m) => [m.id, m]));

/**
 * Das Modul zu einer Kennung, sonst null.
 * @param {string} id
 * @param {readonly BranchenModul[]} [liste]
 * @returns {BranchenModul | null}
 */
export function modulVon(id, liste = BRANCHENMODULE) {
  if (liste === BRANCHENMODULE) return BRANCHENMODULE_BY_ID.get(id) || null;
  for (const x of liste) if (x.id === id) return x;
  return null;
}

/**
 * Ist das Modul über ein gebuchtes, zum Stichtag nicht gekündigtes Paket verfügbar?
 * Die Pakete sind Vertragsfeld (nur der Betreiber schreibt sie, server/lib/rechte.mjs).
 * @param {any} m Betrieb
 * @param {string} id
 * @param {readonly BranchenModul[]} [liste]
 * @param {string} [stichtag] JJJJ-MM-TT oder JJJJ-MM (Default: paketTag())
 */
export function modulGebucht(m, id, liste = BRANCHENMODULE, stichtag = paketTag()) {
  const mod = modulVon(id, liste);
  if (!mod || !m || !Array.isArray(m.pakete) || !stichtagGueltig(stichtag)) return false;
  const gekuendigte = new Set();
  const pk = m.preisgestaltung && istObjekt(m.preisgestaltung) && istObjekt(m.preisgestaltung.paketKuendigungen)
    ? m.preisgestaltung.paketKuendigungen
    : null;
  if (pk) {
    for (const k of Object.keys(pk)) {
      if (paketGekuendigtZum(m, k, stichtag)) {
        gekuendigte.add(k);
        gekuendigte.add(kanonischesPaket(k));
      }
    }
  }
  return mod.pakete.some((mp) => {
    const kMp = kanonischesPaket(mp);
    return m.pakete.some((bp) => typeof bp === "string"
      && kanonischesPaket(bp) === kMp
      && !gekuendigte.has(bp)
      && !gekuendigte.has(kMp));
  });
}

/**
 * Die gespeicherte Einstellung des Moduls am Betrieb, sonst null.
 * @param {any} m
 * @param {string} id
 * @returns {ModulEinstellung | null}
 */
export function modulEinstellung(m, id) {
  const bm = m && istObjekt(m.einstellungen) && istObjekt(m.einstellungen.branchenmodule) ? m.einstellungen.branchenmodule : null;
  return bm && hat(bm, id) && istObjekt(bm[id]) ? bm[id] : null;
}

/**
 * Wirkt das Modul in diesem Betrieb? Gebucht (nicht gekündigt zum Stichtag),
 * Status wirksam (statusWirksam: nur „vorlaeufig“ oder „freigegeben“), eingeschaltet
 * (Vorgabe: aus) und alle Abhängigkeiten ebenso aktiv.
 * @param {any} m
 * @param {string} id
 * @param {readonly BranchenModul[]} [liste]
 * @param {Set<string>} [_besucht]
 * @param {string} [stichtag] JJJJ-MM-TT oder JJJJ-MM (Default: paketTag())
 * @returns {boolean}
 */
export function modulAktiv(m, id, liste = BRANCHENMODULE, _besucht = new Set(), stichtag = paketTag()) {
  const mod = modulVon(id, liste);
  /* Allowlist (B4): wirken nur „vorlaeufig“ und „freigegeben“ — unbekannter oder unsinniger Status: aus. */
  if (!mod || !statusWirksam(mod.status) || _besucht.has(id) || !stichtagGueltig(stichtag)) return false;
  if (!modulGebucht(m, id, liste, stichtag)) return false;
  const e = modulEinstellung(m, id);
  if (!e || e.an !== true) return false;
  /* G6: Ein mitbestimmungsrelevantes Modul wirkt nur mit gespeicherter Bestätigung
     (Grundlage und Zeitpunkt vom Server) — auch wenn ein Schalter auf anderem Weg
     in den Bestand kam (Wiederherstellen, Einspielen). */
  if (mod.mitbestimmung && !mitbestimmungBestaetigt(e)) return false;
  _besucht.add(id);
  return mod.abhaengigVon.every((a) => modulAktiv(m, a, liste, _besucht, stichtag));
}

/** Ist ein Wert für das Schema gültig? Liefert den Grund, sonst null. */
function wertFehler(schema, w) {
  switch (schema.typ) {
    case "boolean": return typeof w === "boolean" ? null : "erwartet wahr oder falsch";
    case "zahl":
      if (typeof w !== "number" || !Number.isFinite(w)) return "erwartet eine Zahl";
      if (schema.ganzzahl !== false && !Number.isInteger(w)) return "erwartet eine ganze Zahl";
      if (typeof schema.min === "number" && w < schema.min) return `mindestens ${schema.min}`;
      if (typeof schema.max === "number" && w > schema.max) return `höchstens ${schema.max}`;
      return null;
    case "text":
      if (typeof w !== "string") return "erwartet Text";
      return w.length > (schema.maxLaenge || 200) ? `höchstens ${schema.maxLaenge || 200} Zeichen` : null;
    case "auswahl": return Array.isArray(schema.werte) && schema.werte.includes(w) ? null : `erlaubt: ${(schema.werte || []).join(", ")}`;
    default: return "unbekannter Typ";
  }
}

/**
 * Die wirksamen Parameter eines Moduls: Vorgaben der Registry, überschrieben
 * von gültigen gespeicherten Werten. Ungültiges fällt auf die Vorgabe zurück.
 * @param {any} m
 * @param {string} id
 * @param {readonly BranchenModul[]} [liste]
 * @returns {Record<string, any>}
 */
export function modulParameter(m, id, liste = BRANCHENMODULE) {
  const mod = modulVon(id, liste);
  if (!mod) return {};
  const e = modulEinstellung(m, id);
  const gespeichert = e && istObjekt(e.parameter) ? e.parameter : {};
  /** @type {Record<string, any>} */
  const out = {};
  for (const [k, s] of Object.entries(mod.parameter)) out[k] = hat(gespeichert, k) && !wertFehler(s, gespeichert[k]) ? gespeichert[k] : s.standard;
  return out;
}

/* --------------------------------------------------------------------------
   MITBESTIMMUNG (Entscheidung G6)

   Module mit `mitbestimmung: true` (Wachbuch, Objektbericht) lassen sich nur
   mit einer Bestätigung der Leitung einschalten: dass die Voraussetzungen der
   Mitbestimmung geklärt sind, mit der dokumentierten Grundlage (Text oder
   Verweis, etwa Betriebsvereinbarung). Gespeichert wird
   `mitbestimmung: { grundlage, bestaetigtAm, bestaetigtVon }` — Zeit und
   Person setzt der Server. Die Bestätigung ersetzt keine Mitbestimmung.
   -------------------------------------------------------------------------- */
export const MITBESTIMMUNG_HINWEIS = "Diese Bestätigung dokumentiert nur, dass die Leitung die Voraussetzungen der "
  + "Mitbestimmung (§ 87 Abs. 1 Nr. 6 BetrVG) geklärt hat. Sie ersetzt keine Mitbestimmung des Betriebsrats und "
  + "keine Betriebsvereinbarung.";
export const GRUNDLAGE_MAX = 1000;

/* --------------------------------------------------------------------------
   BETRIEBLICHE ARBEITSZEITGRENZEN (E-3, Betreiberentscheidung 2026-12-03)

   Parameter mit `grundlage` im Schema (Höchstspanne geteilter Dienste, Höchstarbeitszeit einschließlich Bereitschaft) sind
   betriebliche Grenzen. Ein Wert ungleich der Vorgabe braucht eine Grundlage in
   `einstellungen.branchenmodule[id].grundlagen[parameter]`:
     { art: "tarifvertrag" | "betriebsvereinbarung", bezeichnung, fundstelle, gueltigVon, gueltigBis? }.
   Ohne Grundlage keine Abweichung vom Standardwert. Zwingendes Gesetz wird nie unterschritten: Der Wert liegt höchstens bei
   `gesetzMax` — der Schreibweg weist mehr ab, und ein Altwert darüber wirkt nicht. Wirksam ist eine Grenze nur im
   Gültigkeitszeitraum ihrer Grundlage. Dargestellt wird sie als „betriebliche Grenze nach <Grundlage>“, nie als gesetzlich.
   Die gesetzlichen Prüfungen (Ruhezeit, Höchstarbeitszeit) bleiben davon unberührt.
   -------------------------------------------------------------------------- */
/** @typedef {{ art: "tarifvertrag" | "betriebsvereinbarung", bezeichnung: string, fundstelle: string, gueltigVon: string, gueltigBis?: string | null, rechtsgrundlage?: "abs5" | "abs1" | "abs2" | "abs3" | "abs8" }} GrenzGrundlage */
export const GRENZE_UNGUELTIG_CODE = "GRENZE_UNGUELTIG";
export const GRENZE_GRUNDLAGE_ARTEN = Object.freeze({ tarifvertrag: "Tarifvertrag", betriebsvereinbarung: "Betriebsvereinbarung" });
export const AUSGLEICHS_RECHTSGRUNDLAGEN = Object.freeze(["abs5", "abs1", "abs2", "abs3", "abs8"]);
const GRENZ_GRUNDLAGE_FELDER = ["art", "bezeichnung", "fundstelle", "gueltigVon", "gueltigBis"];
export const GRENZ_TEXT_MAX = 200;
const tagKurzDe = (t) => `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)}`;
const tagFormOk = (t) => typeof t === "string" && /^\d{4}-\d{2}-\d{2}$/.test(t) && !Number.isNaN(Date.parse(`${t}T00:00:00Z`))
  && new Date(`${t}T00:00:00Z`).toISOString().slice(0, 10) === t;

/** Ermittelt die wirksame gesetzliche Obergrenze unter Berücksichtigung von § 7 Abs. 5 (max. 6) vs. Abs. 1/2/3/8 (max. 12). */
function gesetzMaxFuerGrundlage(gs, grundlage) {
  const basisMax = gs && typeof gs.gesetzMax === "number" ? gs.gesetzMax : undefined;
  if (gs && Array.isArray(gs.rechtsgrundlagen) && grundlage && typeof grundlage === "object") {
    const rg = grundlage.rechtsgrundlage;
    const istAbs5 = rg === "abs5"
      || (!rg && typeof grundlage.fundstelle === "string"
        && /§\s*7\s*Abs\.?\s*5\b/i.test(grundlage.fundstelle)
        && !/Abs\.?\s*(?:[1238])\b/i.test(grundlage.fundstelle));
    if (istAbs5) return basisMax === undefined ? 6 : Math.min(basisMax, 6);
  }
  return basisMax;
}

/** Prüft die Grundlage einer betrieblichen Grenze. Liefert den Grund, sonst null. @param {any} g @param {any} [schemaGrundlage] */
export function pruefeGrenzGrundlage(g, schemaGrundlage = null) {
  if (!istObjekt(g)) return "Grundlage fehlt (Art, Bezeichnung, Fundstelle, gültig ab).";
  const mitRechtsbasis = !!(schemaGrundlage && Array.isArray(schemaGrundlage.rechtsgrundlagen));
  const fremd = Object.keys(g).find((k) => !GRENZ_GRUNDLAGE_FELDER.includes(k) && !(mitRechtsbasis && k === "rechtsgrundlage"));
  if (fremd) return `Grundlage: Feld „${String(fremd).slice(0, 40)}“ ist unbekannt.`;
  if (!hat(GRENZE_GRUNDLAGE_ARTEN, g.art)) return "Grundlage: Art fehlt — Tarifvertrag oder Betriebsvereinbarung.";
  for (const [k, name] of [["bezeichnung", "Bezeichnung"], ["fundstelle", "Fundstelle"]]) {
    if (typeof g[k] !== "string" || !g[k].trim()) return `Grundlage: ${name} fehlt.`;
    if (g[k].length > GRENZ_TEXT_MAX) return `Grundlage: ${name} höchstens ${GRENZ_TEXT_MAX} Zeichen.`;
  }
  if (!tagFormOk(g.gueltigVon)) return "Grundlage: „Gültig ab“ fehlt oder ist kein gültiger Tag (JJJJ-MM-TT).";
  if (!(g.gueltigBis === undefined || g.gueltigBis === null || g.gueltigBis === "")) {
    if (!tagFormOk(g.gueltigBis)) return "Grundlage: „Gültig bis“ ist kein gültiger Tag (JJJJ-MM-TT).";
    if (g.gueltigBis < g.gueltigVon) return "Grundlage: „Gültig bis“ liegt vor „Gültig ab“.";
  }
  if (mitRechtsbasis && g.rechtsgrundlage !== undefined && g.rechtsgrundlage !== null) {
    if (typeof g.rechtsgrundlage !== "string" || !schemaGrundlage.rechtsgrundlagen.includes(g.rechtsgrundlage)) {
      return `Grundlage: Rechtsgrundlage ungültig (erlaubt: ${schemaGrundlage.rechtsgrundlagen.join(", ")}).`;
    }
  }
  return null;
}

/** „betriebliche Grenze nach Tarifvertrag „…“ (Fundstelle)“ — nie „gesetzlich“. @param {any} g */
export function grenzeText(g) {
  const art = g && hat(GRENZE_GRUNDLAGE_ARTEN, g.art) ? GRENZE_GRUNDLAGE_ARTEN[/** @type {"tarifvertrag" | "betriebsvereinbarung"} */ (g.art)] : "Grundlage";
  return `betriebliche Grenze nach ${art} „${String((g && g.bezeichnung) || "").trim()}“ (${String((g && g.fundstelle) || "").trim()})`;
}

/** Gültigkeit als Text: „gültig ab TT.MM.JJJJ[ bis TT.MM.JJJJ]“. @param {any} g */
export function grundlageGueltigText(g) {
  return `gültig ab ${tagKurzDe(g.gueltigVon)}${g.gueltigBis ? ` bis ${tagKurzDe(g.gueltigBis)}` : ""}`;
}

/**
 * Fehler eines Parameters mit Grundlagenpflicht (Wert, Grundlage, Gesetz). Liefert den Grund, sonst null.
 * @param {BranchenModul} mod @param {ParameterSchema} schema @param {any} wert @param {any} grundlage
 */
function grenzeFehler(mod, schema, wert, grundlage) {
  const gs = /** @type {{ gesetzMax: number, gesetzText: string, bezeichnung: string, rechtsgrundlagen?: readonly string[] }} */ (schema.grundlage);
  const wo = `Branchenmodul ${mod.name}, ${gs.bezeichnung}`;
  /* Review W13 (Low): Eine mitgeschickte Grundlage wird immer geprüft, auch beim Vorgabewert — sonst ließe sich
     beliebiger Inhalt speichern. (Ein unveränderter Stand kommt hier nicht an.) */
  if (grundlage !== undefined) { const fg = pruefeGrenzGrundlage(grundlage, gs); if (fg) return `${wo}: ${fg}`; }
  if (wert === undefined || Object.is(wert, schema.standard)) return null;
  const effMax = gesetzMaxFuerGrundlage(gs, grundlage);
  if (typeof effMax === "number" && typeof wert === "number" && wert > effMax) {
    if (effMax === 6 && gs.gesetzMax === 12) {
      return `${wo}: Das gesetzliche Schutzniveau darf nicht unterschritten werden — bei Zulassung nach § 7 Abs. 5 ArbZG höchstens 6 Kalendermonate.`;
    }
    return `${wo}: Das gesetzliche Schutzniveau darf nicht unterschritten werden — ${gs.gesetzText}.`;
  }
  if (grundlage === undefined) return `${wo}: Ohne Grundlage (Tarifvertrag oder Betriebsvereinbarung mit Fundstelle und Gültigkeit) keine Abweichung von der Vorgabe.`;
  const f = pruefeGrenzGrundlage(grundlage, gs);
  return f ? `${wo}: ${f}` : null;
}

/**
 * Stand einer betrieblichen Grenze am Tag: „keine“ (Vorgabe), „wirksam“ (mit Wert und Grundlage), „ohneGrundlage“,
 * „ausserhalb“ (Tag außerhalb der Gültigkeit) oder „ueberGesetz“ (gespeichert über der gesetzlichen Obergrenze).
 * @param {any} m
 * @param {string} id
 * @param {string} k
 * @param {string} tag JJJJ-MM-TT
 * @param {readonly BranchenModul[]} [liste]
 * @returns {{ zustand: "keine" | "wirksam" | "ohneGrundlage" | "ausserhalb" | "ueberGesetz", wert?: number, grundlage?: any, schema?: ParameterSchema }}
 */
export function betrieblicheGrenzeStand(m, id, k, tag, liste = BRANCHENMODULE) {
  const mod = modulVon(id, liste);
  const schema = mod ? mod.parameter[k] : undefined;
  if (!mod || !schema || !schema.grundlage) return { zustand: "keine" };
  const wert = modulParameter(m, id, liste)[k];
  if (Object.is(wert, schema.standard)) return { zustand: "keine" };
  const e = modulEinstellung(m, id);
  const g = e && istObjekt(e.grundlagen) && hat(e.grundlagen, k) ? e.grundlagen[k] : undefined;
  if (typeof wert === "number") {
    if (!(wert > 0)) return { zustand: "keine" };
    const effMax = gesetzMaxFuerGrundlage(schema.grundlage, g);
    if (typeof effMax === "number" && wert > effMax) return { zustand: "ueberGesetz", wert, ...(g ? { grundlage: g } : {}), schema };
  }
  if (pruefeGrenzGrundlage(g, schema.grundlage)) return { zustand: "ohneGrundlage", wert, schema };
  if (!tagFormOk(tag) || tag < g.gueltigVon || (g.gueltigBis && tag > g.gueltigBis)) return { zustand: "ausserhalb", wert, grundlage: g, schema };
  return { zustand: "wirksam", wert, grundlage: g, schema };
}

/** Die wirksame betriebliche Grenze am Tag ({ wert, grundlage }), sonst null. @param {any} m @param {string} id @param {string} k @param {string} tag @param {readonly BranchenModul[]} [liste] */
export function betrieblicheGrenze(m, id, k, tag, liste = BRANCHENMODULE) {
  const s = betrieblicheGrenzeStand(m, id, k, tag, liste);
  return s.zustand === "wirksam" ? { wert: /** @type {number} */ (s.wert), grundlage: s.grundlage } : null;
}

/** Hinweistext, wenn ein eingetragener Wert am Tag nicht wirkt (sonst null): „… — nicht geprüft“. @param {any} stand @param {string} tag */
export function grenzeNichtWirksamText(stand, tag) {
  if (!stand || stand.zustand === "keine" || stand.zustand === "wirksam") return null;
  const einheit = stand.schema && stand.schema.grundlage && stand.schema.grundlage.einheit ? stand.schema.grundlage.einheit : "h";
  const was = typeof stand.wert === "number"
    ? `${stand.schema.grundlage.bezeichnung} ${String(stand.wert).replace(".", ",")} ${einheit}`
    : `${stand.schema.grundlage.bezeichnung} („${String(stand.wert)}“)`;
  if (stand.zustand === "ohneGrundlage") return `${was} ohne gültige Grundlage eingetragen — es gilt keine betriebliche Grenze, nicht geprüft.`;
  if (stand.zustand === "ueberGesetz") return `${was} liegt über der gesetzlichen Obergrenze (${stand.schema.grundlage.gesetzText}) — wirkt nicht, nicht geprüft.`;
  return `${was}: Die ${grenzeText(stand.grundlage)} gilt am ${tagKurzDe(tag)} nicht (${grundlageGueltigText(stand.grundlage)}) — nicht geprüft.`;
}

/**
 * Schreibwege (Anlegen, Voll- und Teilweg, Wiederherstellen, Übernahmen): neue oder geänderte betriebliche Grenzen nur mit
 * Grundlage und nie über dem Gesetz. Ein unverändert gespeicherter Stand blockiert nie (wie bestandRuhezeitFehler).
 * @param {any} altBestand
 * @param {any} neuBestand
 * @param {readonly BranchenModul[]} [liste]
 * @returns {{ grund: string, feld: string } | null}
 */
export function bestandGrenzenFehler(altBestand, neuBestand, liste = BRANCHENMODULE) {
  const alt = new Map((altBestand && Array.isArray(altBestand.mandanten) ? altBestand.mandanten : [])
    .filter(istObjekt).map((m) => [String(m.id), m]));
  const neu = neuBestand && Array.isArray(neuBestand.mandanten) ? neuBestand.mandanten : [];
  const gleichJ = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  for (let i = 0; i < neu.length; i++) {
    const m = neu[i];
    if (!istObjekt(m)) continue;
    const vorher = alt.get(String(m.id));
    for (const mod of liste) {
      for (const [k, schema] of Object.entries(mod.parameter || {})) {
        if (!schema.grundlage) continue;
        const e = modulEinstellung(m, mod.id);
        const ev = vorher ? modulEinstellung(vorher, mod.id) : null;
        const wert = e && istObjekt(e.parameter) ? e.parameter[k] : undefined;
        const g = e && istObjekt(e.grundlagen) ? e.grundlagen[k] : undefined;
        const wertV = ev && istObjekt(ev.parameter) ? ev.parameter[k] : undefined;
        const gV = ev && istObjekt(ev.grundlagen) ? ev.grundlagen[k] : undefined;
        if (vorher && gleichJ(wert, wertV) && gleichJ(g, gV)) continue;   // unverändert: nie blockieren
        const f = grenzeFehler(mod, schema, wert, g);
        if (f) return { grund: f, feld: `mandanten[${i}].einstellungen.branchenmodule.${mod.id}` };
      }
      if (mod.id === "bereitschaftsdienst") {
        const e = modulEinstellung(m, mod.id);
        const ev = vorher ? modulEinstellung(vorher, mod.id) : null;
        const pNeu = e && istObjekt(e.parameter) ? e.parameter : {};
        const pAlt = ev && istObjekt(ev.parameter) ? ev.parameter : {};
        const gleichAusgleich = gleichJ(pNeu.ausgleichsKalendermonate, pAlt.ausgleichsKalendermonate)
          && gleichJ(pNeu.ausgleichsWochen, pAlt.ausgleichsWochen);
        if (!(vorher && gleichAusgleich) && Number(pNeu.ausgleichsKalendermonate) > 0 && Number(pNeu.ausgleichsWochen) > 1) {
          return {
            grund: "Ausgleichszeitraum bitte entweder in Wochen oder in Kalendermonaten festlegen, nicht in beiden gleichzeitig.",
            feld: `mandanten[${i}].einstellungen.branchenmodule.${mod.id}`,
          };
        }
      }
    }
  }
  return null;
}

/** Trägt die gespeicherte Einstellung eine vollständige Bestätigung (vom Server gesetzt)? */
export function mitbestimmungBestaetigt(e) {
  const b = istObjekt(e) && istObjekt(e.mitbestimmung) ? e.mitbestimmung : null;
  return !!b && typeof b.grundlage === "string" && !!b.grundlage.trim() && typeof b.bestaetigtAm === "string" && !!b.bestaetigtAm;
}

/** Form einer übermittelten Bestätigung; Grund oder null. */
function mitbestimmungFehler(mod, b) {
  const form = `Branchenmodul ${mod.name}: Mitbestimmung — erwartet wird { bestaetigt: true, grundlage: "…" }.`;
  if (!istObjekt(b)) return form;
  if (Object.keys(b).some((k) => !["bestaetigt", "grundlage", "bestaetigtAm", "bestaetigtVon"].includes(k))) return form;
  if (hat(b, "bestaetigt") && b.bestaetigt !== true) return form;
  if (typeof b.grundlage !== "string" || !b.grundlage.trim())
    return `Branchenmodul ${mod.name}: Mitbestimmung — die dokumentierte Grundlage fehlt.`;
  if (b.grundlage.length > GRUNDLAGE_MAX) return `Branchenmodul ${mod.name}: Mitbestimmung — Grundlage höchstens ${GRUNDLAGE_MAX} Zeichen.`;
  return null;
}

/**
 * Prüft die Form einer übermittelten Moduleinstellung: { an: boolean,
 * parameter?: {...}, mitbestimmung?: { bestaetigt: true, grundlage } } —
 * `geaendertAm`/`geaendertVon` (und an der Bestätigung `bestaetigtAm`/
 * `bestaetigtVon`) sind erlaubt und werden vom Server überschrieben.
 * Liefert den Grund, sonst null.
 * @param {string} id
 * @param {any} wert
 * @param {readonly BranchenModul[]} [liste]
 * @param {any} [vorher] gespeicherte Einstellung: eine unveränderte betriebliche Grenze (Wert und Grundlage) blockiert nie (E-3)
 * @returns {string | null}
 */
export function pruefeModulEinstellung(id, wert, liste = BRANCHENMODULE, vorher = null) {
  const mod = modulVon(id, liste);
  if (!mod) return `Branchenmodul „${String(id).slice(0, 40)}" ist unbekannt.`;
  const form = `Branchenmodul ${mod.name}: erwartet wird { an: true oder false, parameter: {…} }.`;
  if (!istObjekt(wert) || typeof wert.an !== "boolean") return form;
  if (Object.keys(wert).some((k) => !["an", "parameter", "grundlagen", "mitbestimmung", "geaendertAm", "geaendertVon", "eingeschaltetAm"].includes(k))) return form;
  if (hat(wert, "parameter")) {
    if (!istObjekt(wert.parameter)) return form;
    for (const [k, w] of Object.entries(wert.parameter)) {
      if (!hat(mod.parameter, k)) return `Branchenmodul ${mod.name}: Parameter „${String(k).slice(0, 40)}" ist unbekannt.`;
      const f = wertFehler(mod.parameter[k], w);
      if (f) return `Branchenmodul ${mod.name}, Parameter ${k}: ${f}.`;
    }
  }
  /* E-3: Grundlagen nur zu Parametern mit Grundlagenpflicht; ein abweichender Wert nur mit Grundlage und nie über dem Gesetz. */
  if (hat(wert, "grundlagen")) {
    if (!istObjekt(wert.grundlagen)) return `Branchenmodul ${mod.name}: Grundlagen erwartet als { Parameter: Grundlage }.`;
    for (const k of Object.keys(wert.grundlagen))
      if (!hat(mod.parameter, k) || !mod.parameter[k].grundlage)
        return `Branchenmodul ${mod.name}: Parameter „${String(k).slice(0, 40)}“ ist unbekannt oder braucht keine Grundlage.`;
  }
  for (const [k, schema] of Object.entries(mod.parameter)) {
    if (!schema.grundlage) continue;
    const g = istObjekt(wert.grundlagen) && hat(wert.grundlagen, k) ? wert.grundlagen[k] : undefined;
    const w = istObjekt(wert.parameter) ? wert.parameter[k] : undefined;
    if (istObjekt(vorher) && JSON.stringify(w) === JSON.stringify(istObjekt(vorher.parameter) ? vorher.parameter[k] : undefined)
      && JSON.stringify(g) === JSON.stringify(istObjekt(vorher.grundlagen) ? vorher.grundlagen[k] : undefined)) continue;
    const f = grenzeFehler(mod, schema, w, g);
    if (f) return f;
  }
  if (id === "bereitschaftsdienst" && istObjekt(wert.parameter)) {
    const pAlt = istObjekt(vorher) && istObjekt(vorher.parameter) ? vorher.parameter : {};
    const kmRaw = hat(wert.parameter, "ausgleichsKalendermonate") ? wert.parameter.ausgleichsKalendermonate : pAlt.ausgleichsKalendermonate;
    const awRaw = hat(wert.parameter, "ausgleichsWochen") ? wert.parameter.ausgleichsWochen : pAlt.ausgleichsWochen;
    const gleichAusgleich = JSON.stringify(kmRaw) === JSON.stringify(pAlt.ausgleichsKalendermonate)
      && JSON.stringify(awRaw) === JSON.stringify(pAlt.ausgleichsWochen);
    const km = Number(kmRaw);
    const aw = Number(awRaw);
    if (!(istObjekt(vorher) && gleichAusgleich) && Number.isFinite(km) && km > 0 && Number.isFinite(aw) && aw > 1) {
      return "Ausgleichszeitraum bitte entweder in Wochen oder in Kalendermonaten festlegen, nicht in beiden gleichzeitig.";
    }
  }
  if (hat(wert, "mitbestimmung")) return mitbestimmungFehler(mod, wert.mitbestimmung);
  return null;
}

/* --------------------------------------------------------------------------
   BETRIEBLICHE REGELWERTE (Grundsatz 3, Entscheidung G4)

   `einstellungen.regelwerte[regelId]` hält, was der Betrieb zu einer Regel
   des Branchenkatalogs (REGELN_BRANCHEN) festgelegt hat: Wert, Quelle,
   Fundstelle, Version, Gültigkeit, Prüfstatus und Stufe.

     - Stufe höchstens „achtung" — nie „recht": eine Branchenregel wird nie
       automatisch als Rechtsverstoß eingestuft (G4), und nie eine Sperre (G5).
     - „achtung" nur mit Prüfstatus „geprueft"; „geprueft" nur mit Quelle,
       Fundstelle, Version und Gültigkeitsbeginn (dokumentierte Quellenprüfung).
     - Ungeprüft („vorlaeufig") bleibt jeder Wert ein Hinweis und wird nie als
       geltendes Recht dargestellt; „zurueckgezogen" wirkt nie.
     - Prüfstatus im kanonischen Schema (server/lib/regelstatus.mjs). Gespeicherte
       Altwerte (provisional/verified, Stand vor dem zweiten Opus-Review) bildet
       regelwertMigrieren über den geprüften Adapter ab; gesendet werden nur
       kanonische Werte. „abgelaufen" ergibt sich aus gueltigBis.
     - Schreiben nur mit org.edit; Wann/Wer der Änderung und der Prüfung setzt
       der Server (geaendertAm/-Von, geprueftAm/-Von).
   -------------------------------------------------------------------------- */
export const REGELWERT_STUFEN = Object.freeze(["hinweis", "achtung"]);
export const REGELWERT_PRUEFSTATUS = Object.freeze(["vorlaeufig", "geprueft", "zurueckgezogen"]);
const REGELWERT_FELDER = ["wert", "quelle", "fundstelle", "version", "gueltigAb", "gueltigBis", "pruefstatus", "stufe",
  "geprueftAm", "geprueftVon", "geaendertAm", "geaendertVon"];
const REGELWERT_SERVER = ["geprueftAm", "geprueftVon", "geaendertAm", "geaendertVon"];
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const gueltigerTag = (t) => typeof t === "string" && TAG.test(t) && !Number.isNaN(Date.parse(`${t}T00:00:00Z`))
  && new Date(`${t}T00:00:00Z`).toISOString().slice(0, 10) === t;
const textFeld = (w, max) => w === undefined || w === null || (typeof w === "string" && w.length <= max);
const voll = (w) => typeof w === "string" && !!w.trim();

/**
 * Prüft einen betrieblichen Regelwert. Liefert den Grund, sonst null.
 * @param {string} regelId Kennung im Branchenkatalog
 * @param {any} w
 * @param {readonly any[]} [katalog]
 * @returns {string | null}
 */
export function pruefeRegelwert(regelId, w, katalog = REGELN_BRANCHEN) {
  const id = String(regelId).slice(0, 60);
  if (!katalog.some((r) => r && r.id === regelId)) return `Regelwert: Regel „${id}" ist im Branchenkatalog unbekannt.`;
  const wo = `Regelwert ${id}`;
  if (!istObjekt(w)) return `${wo}: erwartet wird { pruefstatus, stufe, quelle, fundstelle, version, gueltigAb, … }.`;
  const fremd = Object.keys(w).find((k) => !REGELWERT_FELDER.includes(k));
  if (fremd) return `${wo}: Feld „${String(fremd).slice(0, 40)}" ist unbekannt.`;
  if (w.stufe === "recht") return `${wo}: „recht" ist für Branchenregeln nicht zulässig — höchstens „achtung" (keine automatische Einstufung als Rechtsverstoß).`;
  if (!REGELWERT_STUFEN.includes(w.stufe)) return `${wo}: Stufe „hinweis" oder „achtung" erwartet.`;
  if (!REGELWERT_PRUEFSTATUS.includes(w.pruefstatus)) return `${wo}: Prüfstatus „vorlaeufig", „geprueft" oder „zurueckgezogen" erwartet.`;
  if (!(w.wert === undefined || w.wert === null || typeof w.wert === "boolean" || (typeof w.wert === "number" && Number.isFinite(w.wert))
    || (typeof w.wert === "string" && w.wert.length <= 200))) return `${wo}: Wert muss Zahl, Wahrheitswert oder Text (höchstens 200 Zeichen) sein.`;
  if (!textFeld(w.quelle, 200)) return `${wo}: Quelle höchstens 200 Zeichen.`;
  if (!textFeld(w.fundstelle, 200)) return `${wo}: Fundstelle höchstens 200 Zeichen.`;
  if (!textFeld(w.version, 40)) return `${wo}: Version höchstens 40 Zeichen.`;
  for (const k of ["gueltigAb", "gueltigBis"])
    if (!(w[k] === undefined || w[k] === null || gueltigerTag(w[k]))) return `${wo}: ${k} ist kein gültiger Tag (JJJJ-MM-TT).`;
  if (gueltigerTag(w.gueltigAb) && gueltigerTag(w.gueltigBis) && w.gueltigBis < w.gueltigAb) return `${wo}: gültig bis liegt vor gültig ab.`;
  if (w.stufe === "achtung" && w.pruefstatus !== "geprueft")
    return `${wo}: „achtung" nur für geprüfte Werte (Prüfstatus „geprueft", dokumentierte Quellenprüfung).`;
  if (w.pruefstatus === "geprueft") {
    if (!voll(w.quelle)) return `${wo}: geprüft nur mit Quelle.`;
    if (!voll(w.fundstelle)) return `${wo}: geprüft nur mit Fundstelle.`;
    if (!voll(w.version)) return `${wo}: geprüft nur mit Version.`;
    if (!gueltigerTag(w.gueltigAb)) return `${wo}: geprüft nur mit gültig ab.`;
  }
  return null;
}

/**
 * Der wirksame Regelwert des Betriebs zu einer Regel am Tag `tag` — nur
 * formgültig und im Gültigkeitszeitraum, sonst null.
 * @param {any} m
 * @param {string} regelId
 * @param {string} tag JJJJ-MM-TT
 */
export function regelwertFuer(m, regelId, tag) {
  const roh = m && istObjekt(m.einstellungen) && istObjekt(m.einstellungen.regelwerte) && hat(m.einstellungen.regelwerte, regelId)
    ? m.einstellungen.regelwerte[regelId] : null;
  const rw = regelwertMigrieren(roh);
  if (!rw || pruefeRegelwert(regelId, rw)) return null;
  if (gueltigerTag(rw.gueltigAb) && gueltigerTag(tag) && tag < rw.gueltigAb) return null;
  if (gueltigerTag(rw.gueltigBis) && gueltigerTag(tag) && tag > rw.gueltigBis) return null;
  return rw;
}

/**
 * Ein gespeicherter Regelwert im kanonischen Schema: Altwerte „provisional"/„verified"
 * über den Adapter (regelstatus.mjs, Herkunft „wp19-0"); „verified" wird nur dann
 * „geprueft", wenn Quelle, Fundstelle, Fassung, gültig ab und Prüfzeitpunkt vorliegen.
 * Unbekanntes → „vorlaeufig" (fail-closed), eine „achtung" ohne Prüfung → „hinweis".
 * Kanonische Werte bleiben, wie sie sind.
 * @param {any} rw
 */
export function regelwertMigrieren(rw) {
  if (!istObjekt(rw) || REGELWERT_PRUEFSTATUS.includes(rw.pruefstatus)) return rw;
  const s = kanonischerStatus({ ...rw, fassung: rw.version }, { herkunft: "wp19-0" });
  /** @type {Record<string, any>} */
  const aus = { ...rw, pruefstatus: s };
  if (s !== "geprueft" && aus.stufe === "achtung") aus.stufe = "hinweis";
  return aus;
}

/**
 * Ein Befund aus einer Branchenregel mit dem Regelwert des Betriebs: Geprüft
 * und auf „achtung" gesetzt → Stufe „achtung" und die Quelle des Betriebs.
 * Alles andere bleibt, wie die Regel es liefert (höchstens Hinweis). Ein
 * nicht bewertbarer Befund („offen") wird nie aufgewertet.
 * @param {any} m
 * @param {any} befund
 * @param {string} tag
 */
export function regelwertAnwenden(m, befund, tag) {
  if (!befund || befund.offen || befund.art !== "branche") return befund;
  const rw = regelwertFuer(m, befund.regelId, tag);
  if (!rw || rw.stufe !== "achtung" || !regelGeprueft({ ...rw, fassung: rw.version }, { heute: tag })) return befund;
  return { ...befund, stufe: "achtung",
    quelle: `${rw.quelle} ${rw.fundstelle} (Fassung ${rw.version}; vom Betrieb geprüft)`.slice(0, 300) };
}

/* --------------------------------------------------------------------------
   MODULPROTOKOLL

   `einstellungen.modulprotokoll` — wer wann ein Modul geschaltet, eine
   Mitbestimmung bestätigt oder einen Regelwert gesetzt hat. Nur der Server
   schreibt es (aus dem gespeicherten Stand plus neuen Ereignissen); was ein
   Client mitschickt, zählt nicht. Ausschalten und der Ausnahmeweg nach
   Art. 16/17 DSGVO (modulschreibwege.mjs) werden auch an der Grenze noch
   protokolliert — beides geht immer.

   Aufbewahrung (G3, Review-Nachträge): Das Modulprotokoll ist Auditnachweis
   (Mitbestimmungsbestätigungen, Aktivierungen, Art.-16/17-Vorgänge). Gelöscht
   wird daraus nur nach einer GEPRÜFTEN Aufbewahrungsregel (MODULPROTOKOLL_FRIST,
   Regelstatus kanonisch, regelstatus.mjs) — heute „vorlaeufig" (FN-32), also
   löscht der Löschlauf nichts und meldet „Prüfung/Freigabe erforderlich".
   Auch nach geprüfter Regel bleibt je Modul und Regel der letzte
   zustandsbegründende Eintrag (Schalter, Bestätigung, Parameter, Regelwert).
   Eine Frist je Betrieb gibt es nicht (zweiter Opus-Review M1: Planung und
   Leitung hätten das Audit auf einen Monat stellen können). An der Grenze
   werden zuerst fällige Einträge entfernt (nur mit geprüfter Regel); sonst
   bleibt die Grenze eine Sperre — Ausschalten und Art. 16/17 gehen immer.
   -------------------------------------------------------------------------- */
export const MODULPROTOKOLL_GRENZE = 2000;
/** Art des Eintrags „Zuordnung im Bereichsplan durch die Schichtverantwortung“ (WP-19.4, modul-bereichsplan.mjs; seit E1 auch Leitung und
    Planung, erkennbar an `rolle`): trägt Person|Tag
    und Bereich vorher/nachher — nur für Leitung und Planung (Vollsicht), nicht für den Betriebsrat (moduleinstellungenSicht). */
export const BEREICH_PROTOKOLL_ART = "bereich-zuordnung";
/** Vermerk der Archivierung dieser Einträge durch die Leitung (E7, modul-bereichsplan.mjs `bereichsprotokollArchivieren`) — nicht für den Betriebsrat. */
export const BEREICH_ARCHIV_ART = "bereich-zuordnung-archiviert";
/** Lückenvermerk (E1, Review #590 B-2): Das Kontingent von Leitung/Planung ist erschöpft, ihre Änderungen stehen ab `am` ohne Einzelnachweis
    im Protokoll — höchstens einer je Erschöpfungsperiode, dauerhaft, nicht archivierbar, nicht für den Betriebsrat (modul-bereichsplan.mjs). */
export const BEREICH_LUECKE_ART = "bereich-zuordnung-luecke";
/**
 * Das manuelle ENTFERNEN von Einträgen des Bereichsprotokolls (bereich-zuordnung) aus dem Live-Protokoll durch Rollen (Archivierung,
 * POST /api/bereichsprotokoll-archivieren) ist nicht freigegeben (Betreiberentscheidung 2026-11-26, A1–A12; E-2 vom 2026-12-03;
 * Ablauf und Freigaben E8/E10/E11 offen). Eine Quelle der Wahrheit für Server und Oberfläche (modul-bereichsplan.mjs und
 * src/module/bereichsplan-archiv.js reichen sie weiter) — Muster ENTWURFSMODELL_AN/PLANER_AN: nur die Konstante im Code, kein
 * Umgebungsschalter. Ohne `=== true` weist die Archivierung ab (423 `archiv-entfernen-nicht-freigegeben`).
 * Die Konstante sperrt NUR diesen manuellen Weg. Gesetzlich erforderliche, kontrollierte Löschverfahren bleiben unberührt
 * (Betreiberklarstellung zu E-2, 2026-12-03; Speicherbegrenzung): Der Löschlauf nach der geprüften Aufbewahrungsregel entfernt
 * fristfällige Zuordnungseinträge wie andere Modulprotokolleinträge (modulprotokollFaellig, `zweck: "loeschlauf"`).
 */
export const ARCHIV_ENTFERNEN_FREIGEGEBEN = false;
/** Dauerhafte Vermerke des Bereichsprotokolls (A4): nie fristfällig, nie verdrängt. Sie tragen keine Zuordnung (Person, Tag, Bereich),
    nur die Kennung der handelnden Leitung bzw. Rolle in `von`. */
const BEREICH_VERMERK_ARTEN = Object.freeze([BEREICH_ARCHIV_ART, BEREICH_LUECKE_ART]);
/** Bytegrenze der gemeinsamen Einträge (Review #590 B-1), zusätzlich zur Zahl MODULPROTOKOLL_GRENZE: Die Zahl allein begrenzt die Größe
    nicht (Mitbestimmung mit Grundlage bis GRUNDLAGE_MAX Zeichen, 3 Byte je Zeichen ≈ 3 KB je Eintrag → 2000 Einträge ≈ 6 MiB > RUMPF_MAX).
    Summe der eigenen Grenzen: gemeinsam 512 KiB + SV 1 MiB + Leitung/Planung 1 MiB + Lückenvermerke (≤ 500) + Archivvermerke (≤ 500,
    zusammen ≤ 256 KiB; Review W10 L-6) — WP19-MODULPLAN.md 17.1 L6. */
export const MODULPROTOKOLL_BYTES = 512 * 1024;
/** Einträge mit eigenen Grenzen (Zuordnungen, Lücken- und Archivvermerke) zählen nicht zur gemeinsamen Grenze. Die Vermerke sind nach
    A4 dauerhaft und nie fristfällig — in der gemeinsamen Grenze belegten sie sonst mit jeder Archivierung dauerhaft Platz (W10 L-6). */
const eigeneGrenze = (x) => istObjekt(x) && (x.art === BEREICH_PROTOKOLL_ART || x.art === BEREICH_LUECKE_ART || x.art === BEREICH_ARCHIV_ART);
/** Belegte Plätze der gemeinsamen Grenze (MODULPROTOKOLL_GRENZE): ohne Einträge der Art BEREICH_PROTOKOLL_ART — die haben eigene
    Grenzen (BEREICH_GRENZEN in modul-bereichsplan.mjs) und verdrängen oder sperren nie Schalter, Regelwerte oder Vorgaben (Review #578 B-1). */
export const modulprotokollBelegt = (liste) => (Array.isArray(liste) ? liste : []).filter((x) => !eigeneGrenze(x)).length;
/** Belegte Bytes der gemeinsamen Einträge (UTF-8 der JSON-Form, wie protokollBytes). @param {any} liste */
export const modulprotokollBelegtBytes = (liste) => new TextEncoder().encode(JSON.stringify((Array.isArray(liste) ? liste : []).filter((x) => !eigeneGrenze(x)))).length;
/**
 * Hält die gemeinsame Grenze nach dem Anhängen? Sonst der Grund (Zahl oder Bytes), wörtlich für die Absage.
 * @param {any[]} bisher @param {any[]} ereignisse @param {string} weiter was trotzdem geht („Ausschalten“, „Deaktivieren“)
 * @returns {string | null}
 */
export function modulprotokollUeberGrenze(bisher, ereignisse, weiter) {
  if (modulprotokollBelegt(bisher) + ereignisse.length > MODULPROTOKOLL_GRENZE)
    return `Modulprotokoll: Die Grenze von ${MODULPROTOKOLL_GRENZE} Einträgen ist erreicht. ${weiter} geht weiter; `;
  if (modulprotokollBelegtBytes([...bisher, ...ereignisse]) > MODULPROTOKOLL_BYTES)
    return `Modulprotokoll: Die Größengrenze von ${MODULPROTOKOLL_BYTES / 1024} KiB ist erreicht. ${weiter} geht weiter; `;
  return null;
}
/** Aufbewahrungsregel des Modulprotokolls — Entwurfswert, fachlich zu bestätigen (FN-32). Löscht erst mit Prüfstatus „geprueft". */
export const MODULPROTOKOLL_FRIST = Object.freeze({ regelId: "AUFB-MODULPROTOKOLL-01", monate: 24, pruefstatus: "vorlaeufig",
  quelle: "Art. 5 Abs. 1 lit. e und Abs. 2 DSGVO (Speicherbegrenzung, Rechenschaft); § 87 Abs. 1 Nr. 6 BetrVG (Nachweis der Einführung)",
  fundstelle: "Frist fachlich offen (FN-32)", fassung: "Entwurf 2026-11-03", stand: "Entwurfswert, zu bestätigen (FN-32)" });
/** Aufbewahrungsregel der Personenfelder von Branchenmodulen (postenPlan, bereichsPlan …) — Entwurf, ungeprüft. */
export const MODULDATEN_AUFBEWAHRUNG = Object.freeze({ regelId: "AUFB-MODULDATEN-01", monate: 24, pruefstatus: "vorlaeufig",
  quelle: "§ 16 Abs. 2 ArbZG, § 17 Abs. 1 MiLoG (Plandatenfrist, entsprechend); § 21 BewachV (Bewachungsgewerbe) fachlich zu klären",
  fundstelle: "Frist je Modul und Dokumentationsart fachlich offen (FN-32)", fassung: "Entwurf 2026-11-03",
  stand: "Entwurfswert, zu bestätigen (FN-32)" });

/**
 * BewachV-Fristtypen (T-08, L-10, FACH-06). Die Aufbewahrung der Aufzeichnungen im Bewachungsgewerbe
 * knüpft nicht schlicht am Eintragstag an, sondern je Unterlage an ein Ereignis (z. B. Ende eines
 * Folgejahres), an das Vertragsende oder an das Ende der Beschäftigung — welcher Typ für welche Unterlage
 * gilt, ist fachlich/rechtlich offen (WB-3). Hier stehen nur die Typen, keine Fristen. Ohne einen dieser
 * Typen in `AUFB-MODULDATEN-01` (Feld `bewachvFristtyp`) löscht der Lauf Wachbuch-/Objektberichtsfelder
 * nicht, auch nicht bei `pruefstatus: "geprueft"`. Heute ist KEIN Typ berechenbar
 * (BEWACHV_FRISTTYPEN_BERECHENBAR leer, Opus-Review M1): § 21 BewachV knüpft am Schluss des Kalenderjahres
 * an, nicht am Eintragstag — eine Rechnung „Eintragstag minus Monate“ löschte bis zu elf Monate zu früh.
 * Vertrags- und Beschäftigungsende liegen im Bestand nicht je Eintrag vor. Die Berechnung kommt erst nach
 * fachlicher Festlegung des Stichtags (Jahresende + N) und rechtlicher Prüfung; bis dahin bleibt alles liegen.
 */
export const BEWACHV_FRISTTYPEN = Object.freeze(["ereignis", "vertragsende", "beschaeftigungsende"]);
/** Fristtypen, die der Lauf berechnen kann — vorerst keiner (M1): nichts berechenbar, nichts gelöscht. */
export const BEWACHV_FRISTTYPEN_BERECHENBAR = Object.freeze([]);

/**
 * Fristtyp-Zuordnung je Datenfeld (T-08, W21-P): Die Regel AUFB-MODULDATEN-01 kann den Typ je Feld nennen
 * (`bewachvFristtypen: { wachbuch: "ereignis" }`); `bewachvFristtyp` bleibt der Typ für alle übrigen Felder. Nur die Zuordnung
 * (Mechanik): Welcher Typ für welche Unterlage gilt, ist fachlich offen und wird hier nie vorbelegt. Unbekannte Typen und
 * Typen für Felder ohne `bewachvFrist`-Modul gelten als nicht zugeordnet (null).
 * @param {any} regel
 * @param {string} feld
 * @returns {string | null}
 */
export function bewachvFristtypVon(regel, feld) {
  if (!istObjekt(regel)) return null;
  const je = istObjekt(regel.bewachvFristtypen) && hat(regel.bewachvFristtypen, feld) ? regel.bewachvFristtypen[feld] : undefined;
  const typ = je !== undefined ? je : regel.bewachvFristtyp;
  return typeof typ === "string" && BEWACHV_FRISTTYPEN.includes(typ) ? typ : null;
}

/**
 * Prüft die Zuordnung einer Regel (Leerliste = stimmig): nur bekannte Typen, nur Felder von Modulen mit `bewachvFrist`.
 * @param {any} regel
 * @param {readonly BranchenModul[]} [liste]
 * @returns {string[]}
 */
export function pruefeBewachvZuordnung(regel, liste = BRANCHENMODULE) {
  const m = [];
  if (!istObjekt(regel)) return m;
  if (regel.bewachvFristtyp !== undefined && !BEWACHV_FRISTTYPEN.includes(regel.bewachvFristtyp)) m.push(`bewachvFristtyp „${String(regel.bewachvFristtyp).slice(0, 30)}“ ist unbekannt`);
  if (regel.bewachvFristtypen === undefined) return m;
  if (!istObjekt(regel.bewachvFristtypen)) return [...m, "bewachvFristtypen ist keine Zuordnung Feld → Fristtyp"];
  const felder = new Set((liste || []).filter((x) => x && x.bewachvFrist === true).flatMap((x) => x.personenfelder || []));
  for (const [f, t] of Object.entries(regel.bewachvFristtypen)) {
    if (!felder.has(f)) m.push(`Feld „${f.slice(0, 30)}“ gehört keinem Bewachungsmodul`);
    if (!BEWACHV_FRISTTYPEN.includes(t)) m.push(`Fristtyp „${String(t).slice(0, 30)}“ für Feld „${f.slice(0, 30)}“ ist unbekannt`);
  }
  return m;
}

/** Die Frist des Modulprotokolls in Monaten — die Regel, keine Übersteuerung je Betrieb (M1). */
export function modulprotokollMonate(_m, regel = MODULPROTOKOLL_FRIST) {
  void _m;
  const w = regel && Number(regel.monate);
  return Number.isInteger(w) && w >= 1 && w <= 600 ? w : MODULPROTOKOLL_FRIST.monate;
}

/** Schlüssel der Zustände, die ein Eintrag begründet (N1): Schalter, Bestätigung, Parameter je Modul, Regelwert je Regel. */
function zustandsSchluessel(x) {
  if (!istObjekt(x)) return [];
  const mod = String(x.modul);
  switch (x.art) {
    case "eingeschaltet": return x.grundlage ? [`schalter|${mod}`, `bestaetigung|${mod}`] : [`schalter|${mod}`];
    case "ausgeschaltet": return [`schalter|${mod}`];
    case "mitbestimmung": return [`bestaetigung|${mod}`];
    case "parameter": return [`parameter|${mod}`];
    case "regelwert": case "regelwert-entfernt": return [`regel|${String(x.regelId)}`];
    default: return [];
  }
}

/** Stichtag (JJJJ-MM-TT) `monate` Monate vor `heute` (JJJJ-MM-TT oder ISO). */
function stichtagVor(heute, monate) {
  const [j, mo, t] = String(heute).slice(0, 10).split("-").map(Number);
  const gesamt = j * 12 + (mo - 1) - monate;
  const jahr = Math.floor(gesamt / 12), monat = gesamt - jahr * 12 + 1;
  const letzter = new Date(Date.UTC(jahr, monat, 0)).getUTCDate();
  return `${String(jahr).padStart(4, "0")}-${String(monat).padStart(2, "0")}-${String(Math.min(t, letzter)).padStart(2, "0")}`;
}

/**
 * Die Einträge des Modulprotokolls, die nach der Aufbewahrungsregel fällig
 * sind (Zeitpunkt vor dem Stichtag), und die übrigen. Fällig ist nur, was
 * (a) die Regel als „geprueft" trägt (regelstatus.mjs; sonst zurückgehalten),
 * (b) einen lesbaren Zeitpunkt hat und (c) nicht der letzte
 * zustandsbegründende Eintrag seines Moduls bzw. seiner Regel ist (N1), (d) kein Archiv- oder Lückenvermerk des Bereichsprotokolls
 * (A4: dauerhaft) und (e) ein Eintrag bereich-zuordnung nur im Löschlauf (`zweck: "loeschlauf"`, aufbewahrung.mjs): Das ist das
 * kontrollierte, gesetzlich gebotene Löschverfahren (Speicherbegrenzung; Betreiberklarstellung zu E-2, 2026-12-03) — unabhängig von
 * ARCHIV_ENTFERNEN_FREIGEGEBEN, die nur den manuellen Archivweg sperrt. Die Verdrängung an der gemeinsamen Grenze (Vorgabe `zweck`)
 * ist keine gesetzliche Löschung: Zuordnungen haben eigene Grenzen und werden dort nie still entfernt (Review W10 L-3).
 * `bereichsprotokoll` zählt die fälligen Zuordnungseinträge (nur die Zahl, für den Löschbericht).
 * @param {any} m Betrieb (Protokoll)
 * @param {string} heute JJJJ-MM-TT
 * @param {{ regel?: any, zweck?: "verdraengung" | "loeschlauf" }} [o] Aufbewahrungsregel (Vorgabe MODULPROTOKOLL_FRIST); `zweck`
 *   (Vorgabe "verdraengung"): "loeschlauf" nur vom Löschlauf (vorschau/raeumen).
 * @returns {{ faellig: number, rest: any[], zurueckgehalten: number, bereichsprotokoll: number }}
 */
export function modulprotokollFaellig(m, heute, { regel = MODULPROTOKOLL_FRIST, zweck = "verdraengung" } = {}) {
  const liste = m && istObjekt(m.einstellungen) && Array.isArray(m.einstellungen.modulprotokoll) ? m.einstellungen.modulprotokoll : [];
  const stichtag = stichtagVor(heute, modulprotokollMonate(m, regel));
  /** @type {Map<string, number>} */
  const letzte = new Map();
  liste.forEach((x, i) => { for (const k of zustandsSchluessel(x)) letzte.set(k, i); });
  const tragend = new Set(letzte.values());
  const loeschlauf = zweck === "loeschlauf";
  const alt = (x, i) => istObjekt(x) && typeof x.am === "string" && TAG.test(x.am.slice(0, 10)) && x.am.slice(0, 10) < stichtag
    && !tragend.has(i) && !BEREICH_VERMERK_ARTEN.includes(x.art) && (loeschlauf || x.art !== BEREICH_PROTOKOLL_ART);
  const n = liste.filter(alt).length;
  if (!regelGeprueft(regel, { heute: String(heute).slice(0, 10) })) return { faellig: 0, rest: liste, zurueckgehalten: n, bereichsprotokoll: 0 };
  const rest = liste.filter((x, i) => !alt(x, i));
  const bereichsprotokoll = liste.filter((x, i) => alt(x, i) && x.art === BEREICH_PROTOKOLL_ART).length;
  return { faellig: liste.length - rest.length, rest, zurueckgehalten: 0, bereichsprotokoll };
}

/* --------------------------------------------------------------------------
   NEU ANGELEGTE BETRIEBE (Review-Nachtrag, G2/G6)

   Schalter, Bestätigungen, Regelwerte und Protokoll entstehen nur über
   branchenmoduleZusammen (org.edit, Wann/Wer vom Server). Ein Betrieb, der
   als Ganzes hereinkommt — vom Betreiber über PUT neu angelegt, über
   /api/bestand-anlegen (leer, test, demo, eigener Inhalt) —, beginnt ohne:
   Was er mitbringt, wird verworfen, nicht geprüft.
   -------------------------------------------------------------------------- */
/* moduldatenLoeschvermerke: Löschvermerke des Ausnahmewegs (modulschreibwege.mjs) — nur der Server
   schreibt sie; sie überstehen Wiederherstellen (sicherungen.mjs) und Migration. */
/* bereichsArchivAntrag: offener Antrag auf endgültige Entfernung aus dem Änderungsprotokoll (E-2, Vier-Augen, vorbereitet und
   dunkel; modul-bereichsplan.mjs) — nur der Server schreibt ihn, ohne Inhalt. */
export const ARCHIV_ANTRAG_FELD = "bereichsArchivAntrag";
export const MODULEINSTELLUNGEN_FELDER = Object.freeze(["branchenmodule", "regelwerte", "modulprotokoll", "moduldatenLoeschvermerke", ARCHIV_ANTRAG_FELD]);

/** Der Betrieb ohne Moduleinstellungen und ohne Ausnahmeangabe (H1); ohne Bedarf dasselbe Objekt. */
export function moduleinstellungenVerwerfen(m) {
  if (!istObjekt(m)) return m;
  const angabe = hat(m, "moduldatenAusnahme");
  const felder = istObjekt(m.einstellungen) && MODULEINSTELLUNGEN_FELDER.some((f) => hat(m.einstellungen, f));
  /* Ein neu angelegter Betrieb hat keine Moduldaten (Wachbuch, Rotationen, Bereitschaft …): sie entstehen erst über die Schreibwege. */
  const daten = BRANCHENMODULE.flatMap((x) => x.datenfelder).filter((f) => hat(m, f));
  /* WP-19 B1: auch ohne die Daten der fünf älteren Module (zweiter Abschnitt, Anlagen, Maschinenkompetenzen, Bereiche). */
  if (!angabe && !felder && !daten.length) return altmoduldatenVerwerfen(m);
  const aus = felder ? { ...m, einstellungen: ohne(m.einstellungen, MODULEINSTELLUNGEN_FELDER) } : { ...m };
  delete aus.moduldatenAusnahme;
  for (const f of daten) delete aus[f];
  return altmoduldatenVerwerfen(aus);
}

/** Jeder Betrieb eines Bestands ohne Moduleinstellungen; ohne Bedarf dasselbe Objekt. */
export function bestandOhneModuleinstellungen(b) {
  if (!istObjekt(b) || !Array.isArray(b.mandanten)) return b;
  const mandanten = b.mandanten.map(moduleinstellungenVerwerfen);
  return mandanten.every((m, i) => m === b.mandanten[i]) ? b : { ...b, mandanten };
}

/* Vergleich unabhängig von der Reihenfolge der Schlüssel — ein Client darf sie anders senden. Listen zählen in ihrer
   Reihenfolge. Für JSON-Werte total (wie JSON.stringify: undefined-Felder fallen weg); auch genutzt von modul-wege.mjs
   und modul-pflegequal.mjs (AU-3, Review #491). */
const stabil = (x) => (Array.isArray(x) ? x.map(stabil) : istObjekt(x)
  ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, stabil(x[k])])) : x);
/** Inhaltsgleich, unabhängig von der Schlüsselreihenfolge. @param {any} a @param {any} b @returns {boolean} */
export const gleich = (a, b) => JSON.stringify(stabil(a)) === JSON.stringify(stabil(b));
const ohne = (o, felder) => Object.fromEntries(Object.entries(istObjekt(o) ? o : {}).filter(([k]) => !felder.includes(k)));

/**
 * Schreibweg der Moduleinstellungen auf dem Server — Schalter
 * (`einstellungen.branchenmodule`), Regelwerte (`einstellungen.regelwerte`)
 * und Protokoll (`einstellungen.modulprotokoll`), analog zum Geo-Schalter und
 * zur Planfreigabe (server/lib/rechte.mjs).
 *
 *   - Ändern darf nur, wer org.edit hat (Leitung, Kundenrolle). Für alle
 *     anderen bleibt der gespeicherte Stand — auch wenn sie ihn löschen.
 *   - Fehlt ein Feld in der Übermittlung (ein Modul, ein Regelwert, die
 *     Parameter oder die Bestätigung eines Moduls), bleibt der gespeicherte
 *     Stand. Ausschalten heißt { an: false }, Entfernen eines Regelwerts null.
 *   - Unbekanntes Modul, unbekannte Regel oder falsche Form: abgewiesen.
 *   - Einschalten nur, wenn das Modul gebucht und nicht „geplant" ist, bei
 *     Mitbestimmung nur mit Bestätigung (G6); ausschalten geht immer.
 *   - Wann und Wer setzt der Server; das Protokoll baut er selbst.
 *
 * @param {any} altM gespeicherter Betrieb
 * @param {any} neuM übermittelter Betrieb
 * @param {{ person?: any }} sitzung
 * @param {boolean} darfOrgEdit
 * @param {readonly BranchenModul[]} [liste]
 * @returns {{ mandant: any, grund?: undefined, code?: undefined } | { grund: string, mandant?: undefined, code?: string }}
 */
export function branchenmoduleZusammen(altM, neuM, sitzung, darfOrgEdit, liste = BRANCHENMODULE, { protokollRegel = MODULPROTOKOLL_FRIST } = {}) {
  if (!istObjekt(neuM)) return { mandant: neuM };
  const altE = altM && istObjekt(altM.einstellungen) ? altM.einstellungen : {};
  /* Fehlende oder unförmige einstellungen ändern nichts (Lehre WP-23b): Die
     Moduleinstellungen stellt dieser Schreibweg selbst wieder her — nicht erst
     ein vorher laufender anderer (Reihenfolge darf keine Sicherheit tragen). */
  if (!istObjekt(neuM.einstellungen)) {
    const behalten = Object.fromEntries(MODULEINSTELLUNGEN_FELDER.filter((f) => hat(altE, f)).map((f) => [f, altE[f]]));
    return Object.keys(behalten).length ? { mandant: { ...neuM, einstellungen: behalten } } : { mandant: neuM };
  }
  const e = { ...neuM.einstellungen };
  const zurueck = (k) => { if (hat(altE, k)) e[k] = altE[k]; else delete e[k]; };
  const fertig = () => ({ mandant: { ...neuM, einstellungen: e } });
  /* Das Protokoll und die Löschvermerke schreibt nur der Server. */
  zurueck("modulprotokoll");
  zurueck("moduldatenLoeschvermerke");
  zurueck(ARCHIV_ANTRAG_FELD);
  if (!darfOrgEdit) { zurueck("branchenmodule"); zurueck("regelwerte"); return fertig(); }

  const jetzt = new Date().toISOString();
  const wer = sitzung && sitzung.person !== undefined ? sitzung.person : null;
  /** @type {any[]} */
  const ereignisse = [];

  /* --- Schalter, Parameter, Bestätigung --- */
  const alt = istObjekt(altE.branchenmodule) ? altE.branchenmodule : null;
  if (!hat(e, "branchenmodule")) zurueck("branchenmodule");
  else {
    const neu = e.branchenmodule;
    if (!istObjekt(neu)) return { grund: "Branchenmodule: erwartet wird je Modul { an: true oder false }." };
    /** @type {Record<string, ModulEinstellung>} */
    const ergebnis = alt ? { ...alt } : {};
    for (const [id, wert] of Object.entries(neu)) {
      const vorher = alt && hat(alt, id) && istObjekt(alt[id]) ? alt[id] : null;
      /* N3: Unverändert Zurückgeschicktes wird nicht neu geprüft — ändert sich Registry oder
         Vokabular, sperrt ein gespeicherter Stand sonst jedes Speichern der Leitung. */
      if (vorher && gleich(wert, vorher)) continue;
      /* E-3: Geprüft wird, was danach gespeichert ist — fehlende Parameter oder Grundlagen bleiben die gespeicherten. */
      const fehler = pruefeModulEinstellung(id, !istObjekt(wert) ? wert : { ...wert,
        ...(!hat(wert, "parameter") && vorher && istObjekt(vorher.parameter) ? { parameter: vorher.parameter } : {}),
        ...(!hat(wert, "grundlagen") && vorher && istObjekt(vorher.grundlagen) ? { grundlagen: vorher.grundlagen } : {}) }, liste, vorher);
      if (fehler) return { grund: fehler };
      const mod = /** @type {BranchenModul} */ (modulVon(id, liste));
      /* G10: Ausschalten eines nie geschalteten Moduls legt nichts an — sonst
         machte ein bloßes { an: false } die Daten des Moduls nur lesbar. */
      if (!vorher && wert.an === false) continue;
      const warAn = !!vorher && vorher.an === true;
      /* Fehlende Parameter: die gespeicherten bleiben (ausdrücklich {} setzt zurück). */
      const parameter = hat(wert, "parameter") ? wert.parameter : (vorher && istObjekt(vorher.parameter) ? vorher.parameter : {});
      const grundlagen = hat(wert, "grundlagen") ? wert.grundlagen : (vorher && istObjekt(vorher.grundlagen) ? vorher.grundlagen : {});
      const grundlagenVorher = vorher && istObjekt(vorher.grundlagen) ? vorher.grundlagen : {};
      const gesendet = hat(wert, "mitbestimmung") ? wert.mitbestimmung : null;
      const gespeichertB = vorher && istObjekt(vorher.mitbestimmung) ? vorher.mitbestimmung : null;
      if (wert.an === true && !warAn) {
        if (!statusWirksam(mod.status)) return { grund: `Branchenmodul ${mod.name} ist noch nicht verfügbar.` };
        if (!modulGebucht(altM, id, liste)) return { grund: `Branchenmodul ${mod.name}: Das Paket ist nicht gebucht.` };
      }
      let neueBestaetigung = false;
      if (wert.an === true && mod.mitbestimmung) {
        if (!warAn) {
          /* Einschalten: immer eine neue Bestätigung — eine alte (vor dem Ausschalten) zählt nicht. */
          if (!gesendet || gesendet.bestaetigt !== true || (gespeichertB && gesendet.bestaetigtAm && gesendet.bestaetigtAm === gespeichertB.bestaetigtAm))
            return { grund: `Branchenmodul ${mod.name}: Zum Einschalten bestätigt die Leitung, dass die Voraussetzungen der Mitbestimmung geklärt sind, und nennt die Grundlage.` };
          neueBestaetigung = true;
        } else if (gesendet && (!gespeichertB || gesendet.grundlage !== gespeichertB.grundlage)) {
          if (gesendet.bestaetigt !== true)
            return { grund: `Branchenmodul ${mod.name}: Eine neue Grundlage der Mitbestimmung braucht eine neue Bestätigung.` };
          neueBestaetigung = true;
        }
      }
      if (vorher && vorher.an === wert.an && gleich(istObjekt(vorher.parameter) ? vorher.parameter : {}, parameter)
        && gleich(grundlagenVorher, grundlagen) && !neueBestaetigung)
        continue;                                                          // unverändert: Wann und Wer bleiben
      /* L-2 (Audit 24.11.): Parameter und Bestätigung eines Moduls ändern sich nur, wenn das Modul wirken kann (Status der
         Allowlist, Paket gebucht). Ausschalten ohne Parameteränderung bleibt immer möglich. Nicht still verworfen: Grund → 403. */
      if (vorher && (neueBestaetigung || !gleich(istObjekt(vorher.parameter) ? vorher.parameter : {}, parameter) || !gleich(grundlagenVorher, grundlagen))
        && !(statusWirksam(mod.status) && modulGebucht(altM, id, liste)))
        return { grund: `Branchenmodul ${mod.name}: Parameter und Bestätigung sind erst änderbar, wenn das Modul verfügbar und das Paket gebucht ist.` };
      /** @type {ModulEinstellung & { mitbestimmung?: any }} */
      const eintrag = { an: wert.an, geaendertAm: jetzt, geaendertVon: wer };
      /* Erstes echtes Einschalten: vom Server, danach behalten — Grundlage für Nur-Lesen (G3).
         N2: Ein Altstand { an: true } ohne eingeschaltetAm war eingeschaltet — übernommen aus
         geaendertAm (sonst jetzt), damit er nach dem Ausschalten nur lesbar wird (fail-closed). */
      const eingeschaltetAm = (vorher && eingeschaltetSeit(vorher)) || (wert.an === true ? jetzt : null);
      if (eingeschaltetAm) eintrag.eingeschaltetAm = eingeschaltetAm;
      if (Object.keys(parameter).length) eintrag.parameter = { ...parameter };
      if (Object.keys(grundlagen).length) eintrag.grundlagen = { ...grundlagen };
      if (neueBestaetigung) eintrag.mitbestimmung = { grundlage: gesendet.grundlage.trim(), bestaetigtAm: jetzt, bestaetigtVon: wer };
      else if (gespeichertB) eintrag.mitbestimmung = gespeichertB;
      ergebnis[id] = eintrag;
      const grundlage = neueBestaetigung ? { grundlage: eintrag.mitbestimmung.grundlage } : {};
      if (!vorher || vorher.an !== wert.an) {
        if (vorher || wert.an) ereignisse.push({ art: wert.an ? "eingeschaltet" : "ausgeschaltet", modul: id, am: jetzt, von: wer, ...grundlage });
      } else if (neueBestaetigung) ereignisse.push({ art: "mitbestimmung", modul: id, am: jetzt, von: wer, ...grundlage });
      else ereignisse.push({ art: "parameter", modul: id, am: jetzt, von: wer });
    }
    if (Object.keys(ergebnis).length) e.branchenmodule = ergebnis; else zurueck("branchenmodule");
  }

  /* --- Betriebliche Regelwerte --- */
  const altR = istObjekt(altE.regelwerte) ? altE.regelwerte : null;
  if (!hat(e, "regelwerte")) zurueck("regelwerte");
  else {
    const neu = e.regelwerte;
    if (!istObjekt(neu)) return { grund: "Regelwerte: erwartet wird je Regel { pruefstatus, stufe, quelle, … }." };
    const ergebnis = altR ? { ...altR } : {};
    /* Der Betrieb, wie er nach dem Schalter-Teil wäre: gespeicherte Pakete (Vertragsfeld), geprüfte Schalter. */
    const sicht = { ...neuM, pakete: altM ? altM.pakete : undefined, einstellungen: e };
    for (const [id, w] of Object.entries(neu)) {
      const vorher = altR && hat(altR, id) ? altR[id] : null;
      if (w === null) {
        if (vorher) { delete ergebnis[id]; ereignisse.push({ art: "regelwert-entfernt", regelId: id, am: jetzt, von: wer }); }
        continue;
      }
      const inhalt = ohne(w, REGELWERT_SERVER);
      /* N3: unverändert (auch ein Altwert im früheren Vokabular) — nicht neu geprüft, Wann und Wer bleiben. */
      if (vorher && gleich(ohne(vorher, REGELWERT_SERVER), inhalt)) continue;
      const fehler = pruefeRegelwert(id, w);
      if (fehler) return { grund: fehler };
      /* L-2 (Audit 24.11.): Ein neuer oder geänderter Regelwert nur zu einer Regel eines Moduls, das im Betrieb wirkt (gebucht,
         Status der Allowlist, eingeschaltet). Sonst schlüge ein gespeicherter Wert nach einem späteren Statuswechsel sofort
         durch. Entfernen (null) und unverändert Zurückgeschicktes sind oben schon erledigt. Nicht still verworfen: Grund → 403. */
      if (!liste.some((x) => x.regelIds.includes(id) && modulAktiv(sicht, x.id, liste)))
        return { grund: `Regelwert ${String(id).slice(0, 60)}: Das Modul der Regel wirkt in diesem Betrieb nicht (nicht gebucht, aus oder in Vorbereitung) — Werte sind nicht änderbar.`, code: MODUL_WIRKT_NICHT_CODE };
      /** @type {Record<string, any>} */
      const eintrag = { ...inhalt, geaendertAm: jetzt, geaendertVon: wer };
      if (w.pruefstatus === "geprueft") { eintrag.geprueftAm = jetzt; eintrag.geprueftVon = wer; }
      ergebnis[id] = eintrag;
      ereignisse.push({ art: "regelwert", regelId: id, am: jetzt, von: wer, stufe: w.stufe, pruefstatus: w.pruefstatus });
    }
    if (altR || Object.keys(ergebnis).length) e.regelwerte = ergebnis; else delete e.regelwerte;
  }

  /* --- Protokoll: gespeicherter Stand plus neue Ereignisse --- */
  if (ereignisse.length) {
    let bisher = Array.isArray(altE.modulprotokoll) ? altE.modulprotokoll : [];
    /* An der Grenze zuerst die nach der Frist fälligen Einträge entfernen (statt Dauersperre). */
    /* Zahl ODER Bytes (Review #590 B-1); Ausschalten geht immer. */
    if (modulprotokollUeberGrenze(bisher, ereignisse, "Ausschalten")) bisher = modulprotokollFaellig(altM, jetzt.slice(0, 10), { regel: protokollRegel }).rest;
    const ueber = modulprotokollUeberGrenze(bisher, ereignisse, "Ausschalten");
    if (ueber && ereignisse.some((x) => x.art !== "ausgeschaltet"))
      return { grund: ueber
        + "alles andere wieder, sobald ältere Einträge nach einer geprüften Aufbewahrungsregel entfallen dürfen "
        + "(Einträge in der Frist und zustandsbegründende Einträge werden nicht verdrängt; Prüfung/Freigabe der Regel erforderlich, FN-32)." };
    e.modulprotokoll = [...bisher, ...ereignisse];
  }
  return fertig();
}

/** Anheften (WP-I7 Teil 6, anheften.mjs): Art des Eintrags im Modulprotokoll → Text der Zeile im Betriebsprotokoll. */
const ANHEFTEN_PROTOKOLL_TEXT = Object.freeze({ "anheften-gesetzt": "angeheftet", "anheften-geloest": "gelöst", "anheften-aufgehoben": "durch Änderung nicht mehr angeheftet" });
/** Interne Vorgaben (WP-I4, vorgaben.mjs): Art des Eintrags im Modulprotokoll → Text der Zeile im Betriebsprotokoll. */
const VORGABEN_PROTOKOLL_TEXT = Object.freeze({ "vorgabe-angelegt": "angelegt", "vorgabe-aktiviert": "aktiviert", "vorgabe-deaktiviert": "deaktiviert",
  "vorgabe-geaendert": "geändert", "vorgabe-geloescht": "gelöscht (Entwurf)" });

/**
 * Zeilen für das Betriebsprotokoll des Servers zu den neuen Einträgen im
 * Modulprotokoll — nur Modul bzw. Regel und Art. Keine Person, keine
 * Grundlage (Freitext), kein Person|Tag, kein Schutzmerkmal (WP-14b, M1).
 * @param {any} altB gespeicherter Bestand
 * @param {any} neuB zu schreibender Bestand
 * @returns {string[]}
 */
export function modulProtokollZeilen(altB, neuB) {
  const betriebe = (b) => (b && Array.isArray(b.mandanten) ? b.mandanten : []).filter(istObjekt);
  const protokollVon = (m) => (istObjekt(m.einstellungen) && Array.isArray(m.einstellungen.modulprotokoll) ? m.einstellungen.modulprotokoll : []);
  /* Neu ist, was im gespeicherten Protokoll nicht steht — nicht „ab der alten Länge": Seit der Frist
     (MODULPROTOKOLL_FRIST) können vorne Einträge entfallen, während hinten neue dazukommen. */
  const altP = new Map(betriebe(altB).map((m) => [m.id, new Set(protokollVon(m).map((x) => JSON.stringify(x)))]));
  const altPlan = new Map(betriebe(altB).map((m) => [m.id, m.bereichsPlan]));
  /** E1: Zahl der geänderten Zuordnungen im Bereichsplan (nur Zeichenketten zählen als Bereich, wie bereichsprotokollEintrag). */
  const planAenderungen = (a, n) => {
    const wert = (o, k) => (istObjekt(o) && hat(o, k) && typeof o[k] === "string" ? o[k] : null);
    let z = 0;
    for (const k of new Set([...Object.keys(istObjekt(a) ? a : {}), ...Object.keys(istObjekt(n) ? n : {})])) if (wert(a, k) !== wert(n, k)) z++;
    return z;
  };
  const DURCH = Object.freeze({ leitung: "die Leitung", planung: "die Planung", kunde: "die Kundenrolle" });
  const kennung = (x) => String(x || "").replace(/[^A-Za-z0-9-]/g, "").slice(0, 60);
  const feldname = (x) => String(x || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 40);
  const zeilen = [];
  for (const m of betriebe(neuB)) {
    const bekannt = altP.get(m.id) || new Set();
    /* N1: An der Grenze gekürzt (branchenmoduleZusammen) — dass und wie viele, ohne Inhalt. */
    if (altP.has(m.id)) {
      const jetzt = new Set(protokollVon(m).map((x) => JSON.stringify(x)));
      let weg = 0;
      for (const k of bekannt) if (!jetzt.has(k)) weg++;
      if (weg) zeilen.push(`Modulprotokoll: ${weg} ${weg === 1 ? "Eintrag" : "Einträge"} nach Ablauf der Aufbewahrungsfrist entfernt`);
    }
    let zuordnungEintrag = false;
    for (const x of protokollVon(m)) {
      if (!istObjekt(x) || bekannt.has(JSON.stringify(x))) continue;
      if (x.art === BEREICH_PROTOKOLL_ART) zuordnungEintrag = true;
      if (x.art === "regelwert") zeilen.push(`Regelwert ${kennung(x.regelId)}: ${REGELWERT_STUFEN.includes(x.stufe) ? x.stufe : "?"}, ${REGELWERT_PRUEFSTATUS.includes(x.pruefstatus) ? x.pruefstatus : "?"}`);
      else if (x.art === "regelwert-entfernt") zeilen.push(`Regelwert ${kennung(x.regelId)} entfernt`);
      else if (x.art === "eingeschaltet") zeilen.push(`Branchenmodul ${kennung(x.modul)} eingeschaltet${x.grundlage ? " (Mitbestimmung bestätigt)" : ""}`);
      else if (x.art === "ausgeschaltet") zeilen.push(`Branchenmodul ${kennung(x.modul)} ausgeschaltet`);
      else if (x.art === "mitbestimmung") zeilen.push(`Branchenmodul ${kennung(x.modul)}: Mitbestimmung erneut bestätigt`);
      else if (x.art === "parameter") zeilen.push(`Branchenmodul ${kennung(x.modul)}: Parameter geändert`);
      else if (x.modul === "vorgaben" && VORGABEN_PROTOKOLL_TEXT[x.art]) zeilen.push(`Interne Vorgabe ${kennung(x.regelId)} ${VORGABEN_PROTOKOLL_TEXT[x.art]}`);
      else if (x.modul === "anheften" && ANHEFTEN_PROTOKOLL_TEXT[x.art]) {
        /* Nur Zahl und Rolle — kein Person|Tag (WP-I7 Teil 6). */
        const n = Number.isInteger(x.anzahl) && x.anzahl > 0 ? x.anzahl : 0;
        zeilen.push(`Anheften: ${n} ${n === 1 ? "Einteilung" : "Einteilungen"} ${ANHEFTEN_PROTOKOLL_TEXT[x.art]} (${x.von === "planer" ? "die Planung" : hat(DURCH, x.von) ? DURCH[x.von] : "andere Rolle"})`);
      }
      else if (x.art === BEREICH_PROTOKOLL_ART) {
        /* Nur die Zahl — keine Person, kein Tag, kein Bereich (WP-14b, M1). */
        const n = Number.isInteger(x.anzahl) && x.anzahl > 0 ? x.anzahl : 0;
        /* E1: Einträge mit `rolle` stammen aus dem vollen Schreibweg (Leitung, Planung, Kundenrolle). */
        const durch = hat(x, "rolle") ? (hat(DURCH, x.rolle) ? DURCH[x.rolle] : "eine Rolle mit vollem Schreibrecht") : "die Schichtverantwortung";
        zeilen.push(`Branchenmodul bereichsplan: ${n} ${n === 1 ? "Zuordnung" : "Zuordnungen"} durch ${durch} geändert${x.verdichtet === true ? " (zusammengefasst)" : ""}`);
      }
      else if (x.art === BEREICH_LUECKE_ART) zeilen.push(`Branchenmodul bereichsplan: Änderungsprotokoll von Leitung und Planung erschöpft (Lückenvermerk durch ${hat(DURCH, x.rolle) ? DURCH[x.rolle] : "eine Rolle mit vollem Schreibrecht"}) — bitte archivieren${x.hoechstzahl === true ? "; Höchstzahl der Lückenvermerke erreicht" : ""}`);
      else if (x.art === "moduldaten-loeschung" || x.art === "moduldaten-berichtigung") {
        const n = Number.isInteger(x.anzahl) && x.anzahl > 0 ? x.anzahl : 0;
        zeilen.push(`Branchenmodul ${kennung(x.modul)}: Datenschutz-${x.art === "moduldaten-loeschung" ? "Löschung (Art. 17 DSGVO)" : "Berichtigung (Art. 16 DSGVO)"}, `
          + `${n} ${n === 1 ? "Eintrag" : "Einträge"} in ${feldname(x.feld)}`);
      }
    }
    /* E1 „kein Schreiben ohne Spur“: Geändert ohne neuen Eintrag (Kontingent von Leitung/Planung erschöpft, Ausnahmeweg Art. 16/17,
       Löschlauf) — dass und wie viele, ohne Person, Tag oder Bereich; Rolle und Zeit trägt die Zeile des Betriebsprotokolls. */
    if (altPlan.has(m.id) && !zuordnungEintrag) {
      const n = planAenderungen(altPlan.get(m.id), m.bereichsPlan);
      if (n) zeilen.push(`Branchenmodul bereichsplan: ${n} ${n === 1 ? "Zuordnung" : "Zuordnungen"} ohne Eintrag im Änderungsprotokoll geändert`);
    }
  }
  return zeilen.slice(0, 50);
}

/* --------------------------------------------------------------------------
   AUSNAHMEWEG ART. 16/17/18 — Kategorien (Schreibweg: modulschreibwege.mjs,
   Oberfläche: src/module/kern.jsx). Hier, damit Server und Oberfläche
   dieselben Werte lesen (modulschreibwege.mjs ist nur Server).
   -------------------------------------------------------------------------- */
/** Gründe als Kategorie (zweiter Opus-Review M4) — Anzeige; gespeichert wird die Kennung. */
export const AUSNAHME_GRUENDE = Object.freeze({
  art16: "Berichtigung (Art. 16 DSGVO)",
  art17: "Löschung (Art. 17 DSGVO)",
  art18: "Einschränkung der Verarbeitung (Art. 18 DSGVO)",
});
/** Welche Art zu welchem Grund passt: Art. 16 berichtigt, Art. 17 löscht, Art. 18 kann beides auslösen. */
export const AUSNAHME_GRUND_ARTEN = Object.freeze({ art16: Object.freeze(["berichtigung"]), art17: Object.freeze(["loeschung"]),
  art18: Object.freeze(["berichtigung", "loeschung"]) });
/** Aktenzeichen (dritter Opus-Review F5, vierter N-5): entweder eine reine Ziffernfolge oder 2 bis 5 GROSSbuchstaben
    (ohne Umlaute) mit optionalem Bindestrich vorweg; dann Ziffernblöcke, durch einzelne Bindestriche getrennt,
    ohne abschließenden Bindestrich; höchstens 20 Zeichen („DS-2026-014" und „DSGVO-2026-1" ja; „Anna-1",
    „Ute1", „Max-2026", „-1", „1-" nein). Das Muster hält übliche Namensschreibweisen fern, nicht jede Zeichenfolge:
    ein bis zu fünfbuchstabiger Name in Großbuchstaben („MAX-1") oder Kürzel passt formal — ein technisches
    Format ersetzt nicht den Hinweis „keine Namen" (Schulung/Anleitung, Einordnung FN-33). */
export const AKTENZEICHEN_MUSTER = /^(?=.{1,20}$)(?:[A-Z]{2,5}-?)?\d+(?:-\d+)*$/;

/* --------------------------------------------------------------------------
   ZUSTAND, NUR-LESEN, SICHT
   -------------------------------------------------------------------------- */

/**
 * Zustand eines Moduls im Betrieb, für Oberfläche und Prüfungen:
 * "unbekannt" | "in-vorbereitung" (geplant, nicht einschaltbar) |
 * "nicht-gebucht" | "aus" | "mitbestimmung-offen" | "abhaengigkeit-fehlt" | "an".
 * @param {any} m
 * @param {string} id
 * @param {readonly BranchenModul[]} [liste]
 */
export function modulZustand(m, id, liste = BRANCHENMODULE) {
  const mod = modulVon(id, liste);
  if (!mod) return "unbekannt";
  if (!statusWirksam(mod.status)) return "in-vorbereitung";   // geplant, unbekannt, unsinnig (B4)
  if (!modulGebucht(m, id, liste)) return "nicht-gebucht";
  const e = modulEinstellung(m, id);
  if (!e || e.an !== true) return "aus";
  if (mod.mitbestimmung && !mitbestimmungBestaetigt(e)) return "mitbestimmung-offen";
  return modulAktiv(m, id, liste) ? "an" : "abhaengigkeit-fehlt";
}

/**
 * Sind die Daten des Moduls nur noch lesbar (G3)? Ja nach dem Ausschalten
 * (gespeichert { an: false }) und wenn ein eingeschaltetes, nicht mehr
 * geplantes Modul nicht wirkt (Paket abbestellt, Abhängigkeit oder
 * Bestätigung fehlt). Nein, solange nie echt eingeschaltet wurde (kein
 * `eingeschaltetAm` vom Server — G10: ein bloßes { an: false } sperrt
 * nichts), und für geplante Module mit Schalter an (Entwicklungsstand, ohne
 * Wirkung).
 * @param {any} m
 * @param {string} id
 * @param {readonly BranchenModul[]} [liste]
 */
export function modulNurLesen(m, id, liste = BRANCHENMODULE) {
  const mod = modulVon(id, liste);
  const e = modulEinstellung(m, id);
  if (!mod || !e || !eingeschaltetSeit(e) || modulAktiv(m, id, liste)) return false;
  /* Ohne wirksamen Status (geplant, unbekannt, unsinnig — B4) wie „geplant“: Entwicklungsstand ohne Wirkung. */
  return e.an === false || statusWirksam(mod.status);
}

/**
 * Seit wann das Modul (erstmals echt) eingeschaltet war — vom Server gesetzt. Altstand (N2):
 * { an: true } ohne eingeschaltetAm gilt als eingeschaltet (seit geaendertAm, sonst „unbekannt").
 * { an: false } ohne eingeschaltetAm bleibt ohne (G10: ein bloßes Aus sperrt nichts).
 * @param {any} e gespeicherte Einstellung
 * @returns {string | null}
 */
function eingeschaltetSeit(e) {
  if (!istObjekt(e)) return null;
  if (typeof e.eingeschaltetAm === "string" && e.eingeschaltetAm) return e.eingeschaltetAm;
  if (e.an === true) return typeof e.geaendertAm === "string" && e.geaendertAm ? e.geaendertAm : "unbekannt";
  return null;
}

/* Positivkatalog des Modulprotokolls für den Betriebsrat und die Auskunft (M4/A5): kein Grund, kein
   Aktenzeichen, kein Freitext außer der Mitbestimmungsgrundlage (G6/G7, Einordnung FN-33). */
const PROTOKOLL_POSITIV = Object.freeze(["art", "modul", "regelId", "feld", "anzahl", "stufe", "pruefstatus", "grundlage", "am", "von", "version", "felder"]);
/** Das Modulprotokoll ohne Felder außerhalb des Positivkatalogs. */
export function modulprotokollPositiv(liste) {
  return (Array.isArray(liste) ? liste : []).filter(istObjekt)
    .map((x) => Object.fromEntries(PROTOKOLL_POSITIV.filter((k) => hat(x, k)).map((k) => [k, x[k]])));
}

/**
 * Die Moduleinstellungen in der Sicht einer Rolle (server/lib/sicht.mjs).
 * Beschäftigte und Schichtverantwortung: Schalter, Parameter, Zeitpunkte und
 * Regelwerte — ohne Person, Grundlage und Protokoll. Der Betriebsrat
 * zusätzlich die Mitbestimmungsbestätigung samt Protokoll. Alle übrigen
 * Einstellungen bleiben, wie sie sind.
 * @param {any} e einstellungen
 * @param {string} rolle
 */
export function moduleinstellungenSicht(e, rolle, vorgabenBetriebsrat = false) {
  if (!istObjekt(e)) return e;
  const aus = { ...e };
  /* Löschvermerke (gehasht) braucht keine eingeschränkte Rolle; ebenso wenig den offenen Archivantrag der Leitung (E-2). */
  delete aus.moduldatenLoeschvermerke;
  delete aus[ARCHIV_ANTRAG_FELD];
  /* Der Betriebsrat prüft Einführung und Anwendung technischer Einrichtungen (§ 87 Abs. 1 Nr. 6 BetrVG):
     Aktivierungsstand, Bestätigung und Protokoll — das Protokoll nach Positivkatalog (ohne Grund/Aktenzeichen). */
  if (rolle === "betriebsrat") {
    /* Das Protokoll der internen Vorgaben (WP-I4): nur bei offenem Schalter (AUS, Entscheidung 2026-11-25, 1.2), dann ohne Person. */
    /* Zuordnungen im Bereichsplan (WP-19.4): keine Einzelzuordnung und keine Person für den Betriebsrat — der Eintrag entfällt ganz. */
    /* Ebenso der Vermerk ihrer Archivierung durch die Leitung (E7, A12) und der Lückenvermerk (E1, Review #590 B-2). */
    if (hat(e, "modulprotokoll")) aus.modulprotokoll = modulprotokollPositiv(e.modulprotokoll.filter((x) => !istObjekt(x) || (x.art !== BEREICH_PROTOKOLL_ART && x.art !== BEREICH_ARCHIV_ART && x.art !== BEREICH_LUECKE_ART))
      .filter((x) => !istObjekt(x) || x.modul !== "vorgaben" || vorgabenBetriebsrat === true)
      /* Anheften (WP-I7 Teil 6): Planungsvorgänge, nicht für den Betriebsrat (vorläufig, wie die Karte selbst). */
      .filter((x) => !istObjekt(x) || x.modul !== "anheften")
      /* Planvorschlag-Übernahme (WP-I7 Stufe 2): ebenso Planungsvorgänge, vorläufig nicht für den Betriebsrat (Betreiberentscheidung offen). */
      .filter((x) => !istObjekt(x) || x.modul !== "planer")
      .map((x) => (istObjekt(x) && x.modul === "vorgaben" ? ohne(x, ["von"]) : x)));
    return aus;
  }
  delete aus.modulprotokoll;
  if (istObjekt(e.branchenmodule)) aus.branchenmodule = Object.fromEntries(Object.entries(e.branchenmodule).map(([k, x]) => {
    if (!istObjekt(x)) return [k, x];
    const r = ohne(x, ["geaendertVon", "mitbestimmung"]);
    if (istObjekt(x.mitbestimmung) && hat(x.mitbestimmung, "bestaetigtAm")) r.mitbestimmung = { bestaetigtAm: x.mitbestimmung.bestaetigtAm };
    return [k, r];
  }));
  if (istObjekt(e.regelwerte)) aus.regelwerte = Object.fromEntries(Object.entries(e.regelwerte).map(([k, w]) => [k, istObjekt(w) ? ohne(w, ["geprueftVon", "geaendertVon"]) : w]));
  return aus;
}

/**
 * Selbstprüfung der Registry (Vertrag). Leere Liste heißt: stimmig.
 * Regelkennungen werden gegen den Branchenkatalog geprüft, wenn er übergeben wird.
 * @param {readonly BranchenModul[]} [liste]
 * @param {{ regelIds?: string[] }} [o]
 * @returns {string[]}
 */
export function pruefeModulRegistry(liste = BRANCHENMODULE, { regelIds = null } = {}) {
  const m = [];
  const ids = new Set();
  const alle = new Set(liste.map((x) => x && x.id));
  for (const x of liste) {
    const wo = x && x.id ? x.id : "(ohne Kennung)";
    if (!x || typeof x.id !== "string" || !/^[a-z][a-z0-9]*$/.test(x.id)) { m.push(`${wo}: Kennung ungültig`); continue; }
    if (ids.has(x.id)) m.push(`${wo}: Kennung doppelt`);
    ids.add(x.id);
    if (x.merkmal !== x.id) m.push(`${wo}: Merkmal muss der Kennung entsprechen`);
    if (!x.name) m.push(`${wo}: Name fehlt`);
    if (!MODUL_STATUS.includes(x.status)) m.push(`${wo}: Status „${x.status}" unbekannt`);
    if (!Array.isArray(x.pakete) || !x.pakete.length) m.push(`${wo}: kein Paket`);
    if (typeof x.mitbestimmung !== "boolean") m.push(`${wo}: mitbestimmung fehlt`);
    for (const a of x.abhaengigVon || []) if (!alle.has(a) || a === x.id) m.push(`${wo}: Abhängigkeit „${a}" unbekannt`);
    for (const [k, s] of Object.entries(x.parameter || {})) {
      if (!s || !PARAMETER_TYPEN.includes(s.typ)) { m.push(`${wo}: Parameter ${k} hat einen unbekannten Typ`); continue; }
      const f = wertFehler(s, s.standard);
      if (f) m.push(`${wo}: Parameter ${k}: Vorgabe ungültig (${f})`);
    }
    if (!Array.isArray(x.datenfelder)) m.push(`${wo}: datenfelder fehlt`);
    for (const art of ["personenfelder", "sachfelder"])
      for (const f of Array.isArray(x[art]) ? x[art] : []) if (!(x.datenfelder || []).includes(f)) m.push(`${wo}: ${art} „${f}" steht nicht in datenfelder`);
    const bekannt = regelIds || REGELN_BRANCHEN.map((r) => r.id);
    for (const r of x.regelIds || []) if (!bekannt.includes(r)) m.push(`${wo}: Regel ${r} steht nicht im Branchenkatalog`);
  }
  m.push(...pruefeBewachvZuordnung(MODULDATEN_AUFBEWAHRUNG, liste));
  return m;
}

/**
 * Statusvertrag (Grundsatz 1, G8): Ein Modul verlässt „geplant" erst mit der
 * Abnahme seines Pakets (WP-19.13) — die Registry nennt sie dann als
 * `abnahme: { datum, nachweis }` (Nachweisdokument). Der gemeinsame Kern hebt
 * kein Modul an. Leere Liste heißt: stimmig.
 *
 * Datenschutz (G3, Review-Nachtrag): Jedes Datenfeld eines solchen Moduls
 * steht in genau einer der Listen `personenfelder` (Form „personId|Tag",
 * Löschlauf räumt ab, aufbewahrung.mjs) oder `sachfelder` (Datensätze mit
 * `id`, ohne Personenbezug). Für beide Formen greift der Ausnahmeweg nach
 * Art. 16/17 DSGVO (modulschreibwege.mjs), für das Modulprotokoll die Frist
 * (MODULPROTOKOLL_FRIST). Ein Feld ohne Einordnung hält den Status auf
 * „geplant" — der technische Nachweis je Feld steht in
 * pruefungen/modul-kern-nachtrag.test.js (N2d).
 * @param {readonly any[]} [liste]
 * @returns {string[]}
 */
export function pruefeModulStatus(liste = BRANCHENMODULE, { ausnahmeOberflaeche = AUSNAHMEWEG_OBERFLAECHE } = {}) {
  const m = [];
  for (const x of liste) {
    if (!x || x.status === "geplant") continue;
    const a = x.abnahme;
    if (!istObjekt(a) || typeof a.datum !== "string" || !TAG.test(a.datum) || typeof a.nachweis !== "string" || !a.nachweis.trim())
      m.push(`${x.id}: Status „${x.status}" nur mit Abnahme { datum, nachweis } (WP-19.13)`);
    const personen = Array.isArray(x.personenfelder) ? x.personenfelder : [];
    const sachen = Array.isArray(x.sachfelder) ? x.sachfelder : [];
    const daten = Array.isArray(x.datenfelder) ? x.datenfelder : [];
    for (const f of daten) {
      const n = (personen.includes(f) ? 1 : 0) + (sachen.includes(f) ? 1 : 0);
      if (n !== 1) m.push(`${x.id}: Datenfeld „${f}" ist nicht eindeutig als Personen- oder Sachfeld eingeordnet — ohne Löschlauf und Ausnahmeweg kein Statuswechsel (G3)`);
    }
    for (const f of [...personen, ...sachen]) if (!daten.includes(f)) m.push(`${x.id}: „${f}" steht nicht in datenfelder`);
    /* Zweiter Opus-Review: Berichtigung/Löschung müssen bedienbar sein, bevor ein Modul mit Daten „geplant" verlässt. */
    if (daten.length && (x.ausnahmeUi !== true || ausnahmeOberflaeche !== true))
      m.push(`${x.id}: ohne Oberfläche des Ausnahmewegs (Art. 16/17/18, ausnahmeUi) kein Statuswechsel`);
    /* Dritter Opus-Review F6: Berichtigung nur über das Wertschema des Moduls — für jedes Personenfeld eines. */
    for (const f of personen) {
      const s = istObjekt(x.berichtigungsWerte) ? x.berichtigungsWerte[f] : undefined;
      if (typeof s !== "function") m.push(`${x.id}: Personenfeld „${f}" ohne Wertschema für die Berichtigung (berichtigungsWerte) — kein Statuswechsel`);
    }
  }
  return m;
}

/** Gibt es die Kernoberfläche des Ausnahmewegs (src/module/kern.jsx, AusnahmewegKarte)? Prüfung: modul-kern-nachtrag2. */
export const AUSNAHMEWEG_OBERFLAECHE = true;

/* --------------------------------------------------------------------------
   AKTIVIERTE BRANCHENREGELWERKE — Stichtagslesung für Laufzeitmodule (BT-3)

   Rein, synchron, ohne Ablage und ohne Systemuhr: Liest optional übergebene
   oder am Betriebsobjekt angehängte Branchenregelwerk-Snapshots (`betrieblichAktiviert`
   inkl. Teilfreigaben über `aktivierteGruppen`).
     - Abgeschlossene Abrechnungsmonate werden strikt geschützt (keine Rückwirkung).
     - `noch_ungeklaert`, `abgelaufen`, `noch_nicht_gueltig` und `zurueckgezogen`
       werden niemals still aktiv geschaltet.
     - `0` vs. `null` vs. `bewusst_nicht_vereinbart` vs. `nicht_anwendbar` bleiben
       exakt unterscheidbar.
   -------------------------------------------------------------------------- */
export const TARIF_PARAMETER_STATUS_WERTE = Object.freeze([
  "zentral_geprueft",
  "betrieblich_bestaetigt",
  "nicht_anwendbar",
  "noch_ungeklaert",
  "abgelaufen",
  "bewusst_nicht_vereinbart",
]);
export const BR_REGELGRUPPEN_SCHLUESSEL = Object.freeze([
  "zuschlaege",
  "schichtKorridore",
  "pausenUndRuhezeit",
  "bereitschaftsdienstStufen",
  "rufbereitschaft",
  "ausgleich",
  "qualifikationS34a",
  "pflegePersonalbemessungS113c",
]);
const TARIF_STATUS_SET = new Set(TARIF_PARAMETER_STATUS_WERTE);
const TARIF_AUSLAUF_WARN_TAGE = 60;
const TARIF_TAG_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const tarifTagOk = (t) => typeof t === "string" && TARIF_TAG_RE.test(t)
  && !Number.isNaN(Date.parse(`${t}T00:00:00Z`))
  && new Date(`${t}T00:00:00Z`).toISOString().slice(0, 10) === t;
const tarifTageDifferenz = (vonTag, bisTag) => Math.round(
  (Date.parse(`${bisTag}T00:00:00Z`) - Date.parse(`${vonTag}T00:00:00Z`)) / 86400000,
);
const regelwerkEintragAusQuelle = (m, regelwerke) => {
  if (Array.isArray(regelwerke)) return regelwerke;
  if (m && Array.isArray(m.branchenregelwerke)) return m.branchenregelwerke;
  if (m && istObjekt(m.einstellungen) && Array.isArray(m.einstellungen.branchenregelwerkeAktiv)) {
    return m.einstellungen.branchenregelwerkeAktiv;
  }
  return [];
};
const feldMetaStatus = (eintrag, pfad, feld, stichtag) => {
  const meta = eintrag && istObjekt(eintrag.parameterMeta) && hat(eintrag.parameterMeta, pfad) && istObjekt(eintrag.parameterMeta[pfad])
    ? eintrag.parameterMeta[pfad]
    : null;
  const gAb = (meta && tarifTagOk(meta.gueltigAb) ? meta.gueltigAb : null)
    || (istObjekt(feld) && tarifTagOk(feld.gueltigAb) ? feld.gueltigAb : null);
  const gBis = (meta && tarifTagOk(meta.gueltigBis) ? meta.gueltigBis : null)
    || (istObjekt(feld) && tarifTagOk(feld.gueltigBis) ? feld.gueltigBis : null);
  if (istObjekt(feld) && feld.pruefstatus === "zurueckgezogen") {
    return { status: "zurueckgezogen", aktiv: false, gueltigAb: gAb, gueltigBis: gBis, grund: "zurueckgezogen" };
  }
  let rawStatus = null;
  if (meta && typeof meta.parameterStatus === "string" && TARIF_STATUS_SET.has(meta.parameterStatus)) {
    rawStatus = meta.parameterStatus;
  } else if (istObjekt(feld) && typeof feld.parameterStatus === "string" && TARIF_STATUS_SET.has(feld.parameterStatus)) {
    rawStatus = feld.parameterStatus;
  } else if (istObjekt(feld) && feld.quelle === "gesetzlich_arbzg") {
    rawStatus = "zentral_geprueft";
  } else if (!istObjekt(feld) || feld.wert === null || feld.wert === undefined) {
    rawStatus = "noch_ungeklaert";
  } else if (feld.pruefstatus === "geprueft" && typeof feld.fundstelle === "string" && feld.fundstelle.trim()) {
    rawStatus = "betrieblich_bestaetigt";
  } else {
    rawStatus = "noch_ungeklaert";
  }
  if (tarifTagOk(stichtag) && gAb && stichtag < gAb) {
    return { status: rawStatus, aktiv: false, gueltigAb: gAb, gueltigBis: gBis, grund: "noch_nicht_gueltig" };
  }
  if (tarifTagOk(stichtag) && gBis && stichtag > gBis) {
    return { status: "abgelaufen", aktiv: false, gueltigAb: gAb, gueltigBis: gBis, grund: "abgelaufen" };
  }
  if (rawStatus === "noch_ungeklaert" || rawStatus === "abgelaufen") {
    return { status: rawStatus, aktiv: false, gueltigAb: gAb, gueltigBis: gBis, grund: rawStatus };
  }
  if ((rawStatus === "betrieblich_bestaetigt" || rawStatus === "zentral_geprueft")
    && istObjekt(feld) && feld.quelle === "betrieblich_zu_pflegen") {
    const wertLeer = feld.wert === null || feld.wert === undefined
      || (typeof feld.wert === "string" && feld.wert.trim() === "")
      || (typeof feld.wert === "number" && !Number.isFinite(feld.wert));
    if (wertLeer) {
      return { status: rawStatus, aktiv: false, gueltigAb: gAb, gueltigBis: gBis, grund: "wert_fehlt" };
    }
    const hatFundstelle = (typeof feld.fundstelle === "string" && feld.fundstelle.trim().length > 0)
      || (meta && typeof meta.fundstelle === "string" && meta.fundstelle.trim().length > 0);
    if (!hatFundstelle) {
      return { status: rawStatus, aktiv: false, gueltigAb: gAb, gueltigBis: gBis, grund: "fundstelle_fehlt" };
    }
  }
  return { status: rawStatus, aktiv: true, gueltigAb: gAb, gueltigBis: gBis, grund: null };
};
const feldObjektWertBewahren = (eintrag, pfad, feld, meta) => ({
  wert: hat(feld, "wert") ? feld.wert : null,
  einheit: typeof feld.einheit === "string" ? feld.einheit : null,
  quelle: typeof feld.quelle === "string" ? feld.quelle : null,
  fundstelle: typeof feld.fundstelle === "string" ? feld.fundstelle
    : (eintrag && istObjekt(eintrag.parameterMeta) && istObjekt(eintrag.parameterMeta[pfad]) && typeof eintrag.parameterMeta[pfad].fundstelle === "string"
      ? eintrag.parameterMeta[pfad].fundstelle : null),
  parameterStatus: meta.status,
  gueltigAb: meta.gueltigAb,
  gueltigBis: meta.gueltigBis,
  ...(hat(feld, "zeitraumVon") ? { zeitraumVon: feld.zeitraumVon } : {}),
  ...(hat(feld, "zeitraumBis") ? { zeitraumBis: feld.zeitraumBis } : {}),
  ...(hat(feld, "kumulativMitNacht") ? { kumulativMitNacht: feld.kumulativMitNacht } : {}),
  ...(hat(feld, "aktiv") ? { aktiv: feld.aktiv } : {}),
});

/**
 * Schneller Kurzschluss: Liegt mindestens ein betrieblich aktiviertes Regelwerk
 * mit mindestens einer aktivierten Regelgruppe vor?
 * @param {any} m
 * @param {readonly any[] | null} [regelwerke]
 * @returns {boolean}
 */
export function hatAktivierteBranchenregelwerke(m, regelwerke = null) {
  const liste = regelwerkEintragAusQuelle(m, regelwerke);
  for (let i = 0; i < liste.length; i += 1) {
    const e = liste[i];
    if (istObjekt(e) && e.betrieblichAktiviert === true && Array.isArray(e.aktivierteGruppen) && e.aktivierteGruppen.length > 0) {
      return true;
    }
  }
  return false;
}

/**
 * Ermittelt stichtagsgenau alle wirksamen, betrieblich aktivierten Regelgruppen
 * (inkl. Teilfreigaben) — streng ohne ungeklärte/abgelaufene Parameter und ohne
 * Rückwirkung auf abgeschlossene Abrechnungsmonate.
 * @param {any} m
 * @param {string} stichtag JJJJ-MM-TT
 * @param {readonly any[] | null} [regelwerke]
 */
export function ermittleAktiveTarifRegelgruppen(m, stichtag, regelwerke = null) {
  const leer = {
    stichtag: typeof stichtag === "string" ? stichtag : null,
    monatAbgeschlossen: false,
    rueckwirkungBlockiert: false,
    aktiveGruppen: [],
    ausgeschlosseneGruppen: [],
    auslaufHinweise: [],
    zuschlaege: {},
    gruppenDaten: {},
    hinweise: [],
  };
  if (!tarifTagOk(stichtag)) {
    return { ...leer, ok: false, grund: "stichtag_ungueltig" };
  }
  if (m && monatAbgeschlossen(m, stichtag)) {
    return {
      ...leer,
      ok: true,
      monatAbgeschlossen: true,
      rueckwirkungBlockiert: true,
      hinweise: ["Abgeschlossener Abrechnungsmonat: aktivierte Branchenregelwerke wirken nicht rückwirkend."],
    };
  }
  const liste = regelwerkEintragAusQuelle(m, regelwerke);
  const aktiveGruppen = [];
  const ausgeschlosseneGruppen = [];
  const auslaufHinweise = [];
  const zuschlaege = {};
  const gruppenDaten = {};
  const hinweise = [];
  const pruefeAuslauf = (regelwerkId, familie, pfad, gueltigBis) => {
    if (!tarifTagOk(gueltigBis)) return;
    const diff = tarifTageDifferenz(stichtag, gueltigBis);
    if (diff < 0) {
      auslaufHinweise.push({ regelwerkId, familie, pfad, gueltigBis, tageBisAblauf: diff, status: "abgelaufen" });
    } else if (diff <= TARIF_AUSLAUF_WARN_TAGE) {
      auslaufHinweise.push({ regelwerkId, familie, pfad, gueltigBis, tageBisAblauf: diff, status: "laeuft_bald_ab" });
    }
  };

  for (const eintrag of liste) {
    if (!istObjekt(eintrag) || eintrag.betrieblichAktiviert !== true) continue;
    const rw = istObjekt(eintrag.regelwerk) ? eintrag.regelwerk : null;
    if (!rw || typeof eintrag.id !== "string") continue;
    const familie = typeof rw.familie === "string" ? rw.familie : null;
    const gruppen = Array.isArray(eintrag.aktivierteGruppen) ? eintrag.aktivierteGruppen : [];
    if (!gruppen.length) continue;

    const rwAb = tarifTagOk(rw.gueltigAb) ? rw.gueltigAb : (tarifTagOk(rw.gueltigVon) ? rw.gueltigVon : null);
    const rwBis = tarifTagOk(rw.gueltigBis) ? rw.gueltigBis : null;
    if (rwBis) pruefeAuslauf(eintrag.id, familie, "regelwerk", rwBis);
    if (rwAb && stichtag < rwAb) {
      for (const g of gruppen) {
        if (!BR_REGELGRUPPEN_SCHLUESSEL.includes(g)) continue;
        ausgeschlosseneGruppen.push({
          regelwerkId: eintrag.id,
          gruppe: g,
          grund: "noch_nicht_gueltig",
          hinweis: `Regelwerk „${eintrag.id}“ gilt erst ab ${rwAb}; Gruppe „${g}“ ist am ${stichtag} noch nicht aktiv.`,
        });
      }
      continue;
    }
    if (rwBis && stichtag > rwBis) {
      for (const g of gruppen) {
        if (!BR_REGELGRUPPEN_SCHLUESSEL.includes(g)) continue;
        ausgeschlosseneGruppen.push({
          regelwerkId: eintrag.id,
          gruppe: g,
          grund: "abgelaufen",
          hinweis: `Regelwerk „${eintrag.id}“ ist zum ${rwBis} abgelaufen; Gruppe „${g}“ ist am ${stichtag} nicht aktiv.`,
        });
      }
      continue;
    }

    for (const gruppe of gruppen) {
      if (!BR_REGELGRUPPEN_SCHLUESSEL.includes(gruppe)) continue;
      if (gruppe === "pflegePersonalbemessungS113c") {
        const pb = istObjekt(rw.pflegePersonalbemessungS113c) ? rw.pflegePersonalbemessungS113c : null;
        if (!pb || pb.anwendbar === false || pb.versorgungsform === "ambulant") {
          ausgeschlosseneGruppen.push({
            regelwerkId: eintrag.id,
            gruppe,
            grund: "nicht_anwendbar",
            hinweis: `§ 113c SGB XI (PeBeM) ist für „${eintrag.id}“ nicht anwendbar (ambulante Pflege FN-12 bleibt strikt getrennt).`,
          });
          continue;
        }
        if (pb.gueltigBis) pruefeAuslauf(eintrag.id, familie, "pflegePersonalbemessungS113c", pb.gueltigBis);
        if ((tarifTagOk(pb.gueltigVon) && stichtag < pb.gueltigVon) || (tarifTagOk(pb.gueltigBis) && stichtag > pb.gueltigBis)) {
          ausgeschlosseneGruppen.push({
            regelwerkId: eintrag.id,
            gruppe,
            grund: tarifTagOk(pb.gueltigBis) && stichtag > pb.gueltigBis ? "abgelaufen" : "noch_nicht_gueltig",
            hinweis: `§ 113c SGB XI (PeBeM) ist am ${stichtag} außerhalb seines Geltungszeitraums.`,
          });
          continue;
        }
        aktiveGruppen.push({ regelwerkId: eintrag.id, familie, gruppe, felderAnzahl: 1 });
        gruppenDaten[gruppe] = { regelwerkId: eintrag.id, sperrt: false, versorgungsform: pb.versorgungsform || "vollstationaer" };
        continue;
      }

      if (gruppe === "bereitschaftsdienstStufen") {
        const stufen = Array.isArray(rw.bereitschaftsdienstStufen) ? rw.bereitschaftsdienstStufen : [];
        if (!stufen.length) {
          ausgeschlosseneGruppen.push({ regelwerkId: eintrag.id, gruppe, grund: "nicht_anwendbar", hinweis: "Keine Bereitschaftsdienststufen vorhanden." });
          continue;
        }
        const gesperrteFelder = [];
        const aktiveStufen = [];
        for (const s of stufen) {
          if (!istObjekt(s) || typeof s.stufe !== "string") continue;
          const stufeAus = { stufe: s.stufe };
          for (const fk of ["einsatzanteilVonProzent", "einsatzanteilBisProzent", "bewertungsFaktor"]) {
            if (!istObjekt(s[fk])) continue;
            const pfad = `bereitschaftsdienstStufen.${s.stufe}.${fk}`;
            const meta = feldMetaStatus(eintrag, pfad, s[fk], stichtag);
            if (meta.gueltigBis) pruefeAuslauf(eintrag.id, familie, pfad, meta.gueltigBis);
            if (!meta.aktiv) gesperrteFelder.push({ pfad, grund: meta.grund || meta.status });
            else stufeAus[fk] = feldObjektWertBewahren(eintrag, pfad, s[fk], meta);
          }
          aktiveStufen.push(stufeAus);
        }
        if (gesperrteFelder.length > 0) {
          ausgeschlosseneGruppen.push({
            regelwerkId: eintrag.id,
            gruppe,
            grund: gesperrteFelder[0].grund,
            felder: gesperrteFelder,
            hinweis: `Gruppe „${gruppe}“ enthält ungeklärte oder abgelaufene Parameter (${gesperrteFelder.length}) und bleibt am ${stichtag} inaktiv.`,
          });
          continue;
        }
        aktiveGruppen.push({ regelwerkId: eintrag.id, familie, gruppe, felderAnzahl: aktiveStufen.length });
        gruppenDaten[gruppe] = { regelwerkId: eintrag.id, stufen: aktiveStufen };
        continue;
      }

      if (gruppe === "qualifikationS34a") {
        const q = istObjekt(rw.qualifikationS34a) ? rw.qualifikationS34a : null;
        const feld = q && istObjekt(q.pruefungAktivieren) ? q.pruefungAktivieren : null;
        if (!feld) {
          ausgeschlosseneGruppen.push({ regelwerkId: eintrag.id, gruppe, grund: "nicht_anwendbar", hinweis: "Keine § 34a-Konfiguration vorhanden." });
          continue;
        }
        const pfad = "qualifikationS34a.pruefungAktivieren";
        const meta = feldMetaStatus(eintrag, pfad, feld, stichtag);
        if (meta.gueltigBis) pruefeAuslauf(eintrag.id, familie, pfad, meta.gueltigBis);
        if (!meta.aktiv) {
          ausgeschlosseneGruppen.push({
            regelwerkId: eintrag.id,
            gruppe,
            grund: meta.grund || meta.status,
            felder: [{ pfad, grund: meta.grund || meta.status }],
            hinweis: `Gruppe „${gruppe}“ ist am ${stichtag} nicht aktiv (${meta.grund || meta.status}).`,
          });
          continue;
        }
        aktiveGruppen.push({ regelwerkId: eintrag.id, familie, gruppe, felderAnzahl: 1 });
        gruppenDaten[gruppe] = { regelwerkId: eintrag.id, pruefungAktivieren: feldObjektWertBewahren(eintrag, pfad, feld, meta) };
        continue;
      }

      const objektGruppe = istObjekt(rw[gruppe]) ? rw[gruppe] : null;
      if (!objektGruppe) {
        ausgeschlosseneGruppen.push({ regelwerkId: eintrag.id, gruppe, grund: "nicht_anwendbar", hinweis: `Gruppe „${gruppe}“ ist im Regelwerk nicht belegt.` });
        continue;
      }
      const aktiveFelder = {};
      const gesperrteFelder = [];
      for (const [fk, fv] of Object.entries(objektGruppe)) {
        if (!istObjekt(fv) || !hat(fv, "wert") || !hat(fv, "quelle")) continue;
        const pfad = `${gruppe}.${fk}`;
        const meta = feldMetaStatus(eintrag, pfad, fv, stichtag);
        if (meta.gueltigBis) pruefeAuslauf(eintrag.id, familie, pfad, meta.gueltigBis);
        if (!meta.aktiv) {
          gesperrteFelder.push({ pfad, grund: meta.grund || meta.status });
        } else {
          aktiveFelder[fk] = feldObjektWertBewahren(eintrag, pfad, fv, meta);
        }
      }
      if (gesperrteFelder.length > 0) {
        ausgeschlosseneGruppen.push({
          regelwerkId: eintrag.id,
          gruppe,
          grund: gesperrteFelder[0].grund,
          felder: gesperrteFelder,
          hinweis: `Gruppe „${gruppe}“ enthält ungeklärte oder abgelaufene Parameter (${gesperrteFelder.length}) und bleibt am ${stichtag} inaktiv.`,
        });
        continue;
      }
      if (!Object.keys(aktiveFelder).length) {
        ausgeschlosseneGruppen.push({ regelwerkId: eintrag.id, gruppe, grund: "nicht_anwendbar", hinweis: `Gruppe „${gruppe}“ enthält keine aktiven Felder.` });
        continue;
      }
      aktiveGruppen.push({ regelwerkId: eintrag.id, familie, gruppe, felderAnzahl: Object.keys(aktiveFelder).length });
      gruppenDaten[gruppe] = { regelwerkId: eintrag.id, felder: aktiveFelder };
      if (gruppe === "zuschlaege") {
        for (const [zk, zv] of Object.entries(aktiveFelder)) {
          zuschlaege[zk] = { regelwerkId: eintrag.id, ...zv };
        }
      }
    }
  }

  if (auslaufHinweise.length > 0) {
    hinweise.push(`${auslaufHinweise.length} Tarifparameter/Regelwerk(e) laufen innerhalb von ${TARIF_AUSLAUF_WARN_TAGE} Tagen ab oder sind abgelaufen.`);
  }
  if (ausgeschlosseneGruppen.length > 0) {
    hinweise.push(`${ausgeschlosseneGruppen.length} aktivierte Gruppe(n) wurden am ${stichtag} wegen ungeklärter, abgelaufener oder nicht anwendbarer Werte nicht angewendet.`);
  }
  return {
    ok: true,
    stichtag,
    monatAbgeschlossen: false,
    rueckwirkungBlockiert: false,
    aktiveGruppen,
    ausgeschlosseneGruppen,
    auslaufHinweise,
    zuschlaege,
    gruppenDaten,
    hinweise,
  };
}

/**
 * Stichtagsbezogene Sicht auf aktivierte Zuschläge und den Lohnart-1200-Hinweis
 * (Mehrarbeit/Überstunden) — niemals rückwirkend für abgeschlossene Abrechnungsmonate.
 * @param {any} m
 * @param {string} stichtag JJJJ-MM-TT
 * @param {readonly any[] | null} [regelwerke]
 */
export function tarifZuschlaegeUndMehrarbeitFuerStichtag(m, stichtag, regelwerke = null) {
  const tr = ermittleAktiveTarifRegelgruppen(m, stichtag, regelwerke);
  if (tr.rueckwirkungBlockiert || tr.ok === false) {
    return {
      ok: tr.ok !== false,
      stichtag: tr.stichtag,
      rueckwirkungBlockiert: tr.rueckwirkungBlockiert === true,
      zuschlaege: {},
      mehrarbeitLohnart1200: null,
      hinweise: tr.hinweise,
    };
  }
  const mehrarbeitFeld = tr.zuschlaege.mehrarbeit || tr.zuschlaege.ueberstunden || null;
  const mehrarbeitLohnart1200 = {
    lohnartNr: "1200",
    quelle: mehrarbeitFeld ? mehrarbeitFeld.regelwerkId : null,
    tarifFeld: mehrarbeitFeld,
    ueberschreibtLohnartenNicht: true,
    hinweis: "Lohnart 1200 (Mehrarbeit, Kontostand vs. Monatszuwachs) bleibt unverändert vorläufig und wird nicht automatisch durch Branchenregelwerke überschrieben.",
  };
  return {
    ok: true,
    stichtag: tr.stichtag,
    rueckwirkungBlockiert: false,
    zuschlaege: tr.zuschlaege,
    mehrarbeitLohnart1200,
    auslaufHinweise: tr.auslaufHinweise,
    hinweise: tr.hinweise,
  };
}
