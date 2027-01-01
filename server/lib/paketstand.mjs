/* ==========================================================================
   PAKETSTAND — was ein Branchenpaket heute tatsächlich nutzbar macht (G9)

   Entscheidung G9 (WP19-PRODUKTENTSCHEIDUNGEN): Was nicht nutzbar ist, wird
   weder als verfügbare Leistung beworben noch verkauft. Ein Paket verkauft
   Merkmale. Ein Merkmal ist nutzbar, wenn

     - es zu keinem Branchenmodul der Registry gehört (bestehende Funktion,
       G10: bleibt unverändert), oder
     - sein Modul die Registry verlassen hat: Status „vorlaeufig" oder
       „freigegeben" UND eine Abnahme { datum, nachweis } laut Statusvertrag
       `pruefeModulStatus` (WP-19.13).

   Ein Paket ohne ein einziges nutzbares Merkmal wird weder
   berechnet noch neu zugebucht, noch zur Buchung angeboten. Ein bereits
   gebuchtes Paket bleibt im Bestand unverändert (nichts wird gelöscht).

   Rein, ohne Ablage. Die Merkmalslisten der Pakete stehen hier und nur hier;
   src/stufen.js liest sie von hier (keine zweite Liste, die driftet).
   ========================================================================== */
import { BRANCHENMODULE, pruefeModulStatus } from "./branchenmodule.mjs";
import { betriebstag } from "./betriebszeit.mjs";
import { istFreigegeben, freigabeMeta, freigabeAktiviertAm } from "./betreiber-freigaben.mjs";

export const PAKET_MERKMALE = Object.freeze({
  kern: Object.freeze(["plan", "antraege", "zeiten", "konten", "qualifikationen", "export", "sperreGesetz"]),
  /* Nr. 13 (04.12.2026): ohne „sperreEigen“ (eigene Vorgaben warnen in jeder Stufe, E-19/E-21) und „geofence“ (die
     Standortprüfung beim Stempeln hat jeder Betrieb, sie ist nicht an ein Paket gebunden). Jedes Merkmal eines
     Branchenpakets ist ein Registry-Modul des Pakets oder im Code an das Paket gebunden (paket-beschreibung-umfang.test.js). */
  sicherheit: Object.freeze(["posten", "wachbuch", "objektbericht"]),
  pflege: Object.freeze(["fachkraftquote", "uebergabe", "bereichsplan", "pflegequal"]),
  /* W54 (P-4, bestätigt 04.12.2026 09:00 Nr. 4): Klinik enthält Pflege — alle Merkmale des Pflegepakets gehören auch zur
     Klinik (dieselben Module, keine zweite Implementierung; pruefungen/w54-klinik-pflege.test.js). */
  klinik: Object.freeze(["bereitschaftsdienst", "geteilterdienst", "funktionsdienst", "rotation", "uebergabe", "fachkraftquote",
    "bereichsplan", "pflegequal"]),
  industrie: Object.freeze(["anlagen", "maschinenqual", "kontimodelle"]),
  /* BE-12 P0.2 + NEU-3A/§ 6 (2026-12-24): 4 neue aktive Branchenpakete — Zustand 5 gemäß
     Betreiberbeschluss 24.12.2026 (keine dauerhafte Pilot-Beschränkung; SELBSTBUCHUNG_FREIGEGEBEN=false,
     buchung_aktiv=false & 13 zurückgestellte Z1-Pakete bleiben unverändert geschlossen). */
  ambulante_pflege: Object.freeze(["tourenplan", "fachkraftquote", "uebergabe", "pflegequal", "geteilterdienst"]),
  logistik: Object.freeze(["lagerwellen", "anlagen", "maschinenqual", "kontimodelle"]),
  werk_objektschutz: Object.freeze(["revierkontrolle", "posten", "wachbuch", "objektbericht"]),
  komplexe_wechselschicht: Object.freeze(["wechselschicht", "kontimodelle", "bereitschaftsdienst", "rotation"]),
});

/** Namen der Merkmale, die kein Branchenmodul sind (Anzeige; Modul-Merkmale heißen wie ihr Modul in der Registry). */
export const MERKMAL_NAMEN = Object.freeze({
  plan: "Dienstplanung", antraege: "Anträge", zeiten: "Zeiterfassung", konten: "Stundenkonten", qualifikationen: "Qualifikationen",
  export: "Export", sperreGesetz: "Gesetzliche Vorgaben", sperreEigen: "Eigene Vorgaben", geofence: "Standortprüfung beim Stempeln",
  fachkraftquote: "Fachkraftquote je Dienst", uebergabe: "Übergabeprotokoll",
});

/** Lesbarer Name eines Merkmals: Modulname aus der Registry, sonst MERKMAL_NAMEN, sonst die Kennung (nichts erfunden). */
export function merkmalName(merkmal, liste = BRANCHENMODULE) {
  const mod = liste.find((x) => x && x.merkmal === merkmal);
  if (mod) return mod.name;
  return typeof merkmal === "string" && Object.hasOwn(MERKMAL_NAMEN, merkmal) ? MERKMAL_NAMEN[merkmal] : String(merkmal);
}

/**
 * Zustandstext eines Pakets unter Zustand 5 in der Betreiberansicht (src/ansichten/pakete.jsx). Ohne Pilot nicht buchbar;
 * im Pilot zubuchbar („freigeschaltet, nicht berechnet“, paketZubuchenErlaubt) — gebucht heißt dann „Im Pilot gebucht“.
 * Berechnet wird unter Zustand 5 nie.
 * @param {number} zustand @param {{ an?: boolean, pilot?: boolean }} [o]
 */
export function paketZustandText(zustand, { an = false, pilot = false } = {}) {
  const stand = `Zustand ${zustand}: ${PAKET_ZUSTAENDE[zustand] || "unbekannt"}`;
  /* E-6 E6-2: ab Zustand 3 ist das Paket technisch fertig — nicht „in Vorbereitung“; der Preis ist nicht festgelegt. */
  const kopf = zustand >= 3 ? `${stand}. ${PREIS_NICHT_FESTGELEGT}.` : `In Vorbereitung – ${stand}.`;
  if (pilot && an) return `Im Pilot gebucht – ${kopf} Wird nicht berechnet.`;
  if (pilot) return `${kopf} Im Pilot zubuchbar, wird nicht berechnet.`;
  return `${kopf} Nicht buchbar, wird nicht berechnet.`;
}

/** Preisangabe unter Zustand 5 (E-6: fehlende Preise blockieren nicht, sie stehen sichtbar als nicht festgelegt). */
export const PREIS_NICHT_FESTGELEGT = "Preis nicht festgelegt";

/** Kanonische Alias-Auflösung für 2027-Paketnamen (nur für bereits freigegebene Pakete; die 4 neuen BE-12-Pakete stehen seit 2026-12-24 auf Z5). */
const PAKET_ALIASE = Object.freeze({
  pflegeeinrichtungen: "pflege",
  krankenhaus: "klinik",
});
export const istPaketAlias = (paketId) => typeof paketId === "string" && Object.hasOwn(PAKET_ALIASE, paketId);
export const kanonischesPaket = (paketId) => (istPaketAlias(paketId)
  ? PAKET_ALIASE[paketId]
  : paketId);

/** Ist das ein bekanntes Paket? Nur eigene Schlüssel (Review N1: kein „constructor“, „toString“, „__proto__“). */
export const paketBekannt = (paketId) => typeof paketId === "string" && Object.hasOwn(PAKET_MERKMALE, kanonischesPaket(paketId));
const merkmaleVon = (paketId) => (paketBekannt(paketId) ? PAKET_MERKMALE[kanonischesPaket(paketId)] : []);

/** Ist das Registry-Modul abgenommen (nicht „geplant", Abnahmenachweis stimmig)? */
const modulNutzbar = (x) => x.status !== "geplant" && pruefeModulStatus([x]).length === 0;

/** Ist ein Merkmal heute nutzbar? Merkmale außerhalb der Registry: ja (G10). */
export function merkmalNutzbar(merkmal, liste = BRANCHENMODULE) {
  const ms = liste.filter((x) => x.merkmal === merkmal);
  return ms.length === 0 || ms.some(modulNutzbar);
}

/** Die Merkmale eines Pakets, die noch nicht nutzbar sind. */
export function merkmaleInVorbereitung(paketId, liste = BRANCHENMODULE) {
  return merkmaleVon(paketId).filter((m) => !merkmalNutzbar(m, liste));
}

/** Hat das Paket mindestens ein nutzbares Merkmal? Die Kernplattform immer. */
export function paketNutzbar(paketId, liste = BRANCHENMODULE) {
  if (paketId === "kern") return true;
  const mm = merkmaleVon(paketId);
  return mm.some((m) => merkmalNutzbar(m, liste));
}

/**
 * Selbststart bucht ohne ausdrückliche Betreiberfreigabe NIE ein Paket still zu (Betreiberentscheidung G9, Review F1):
 * Standard ohne Freigabe bleibt `false`. Dynamisch ausgewertet über `server/lib/betreiber-freigaben.mjs`
 * (`CENTRIC_SELBSTSTART_BUCHT_PAKET=true` oder verifizierter Snapshot `SELBSTSTART_BUCHT_PAKET`); globaler/einzelner
 * Not-Aus schließt sofort.
 */
export const SELBSTSTART_BUCHT_PAKET_ENV = "CENTRIC_SELBSTSTART_BUCHT_PAKET";
export const SELBSTSTART_BUCHT_PAKET_SNAPSHOT_KEY = "SELBSTSTART_BUCHT_PAKET";
const NOT_AUS_WERTE = new Set(["false", "aus", "0", "nein", "off"]);
const istNotAusWert = (roh) => roh === false || (typeof roh === "string" && NOT_AUS_WERTE.has(roh.trim().toLowerCase()));
const standardEnv = () => (typeof process !== "undefined" && process && process.env ? process.env : undefined);
const istVitest = () => Boolean(typeof process !== "undefined" && process && process.env && process.env.VITEST);
let selbststartBuchtWirksam = false;

export function selbststartBuchtPaket(env = standardEnv()) {
  const meta = freigabeMeta(SELBSTSTART_BUCHT_PAKET_SNAPSHOT_KEY);
  if (meta?.notAus === true || meta?.quelle === "notaus") return false;
  const stdEnv = standardEnv();
  if (env && typeof env === "object" && env.CENTRIC_BETREIBER_FREIGABEN_NOTAUS === "true") return false;
  const roh = env && typeof env === "object" && Object.hasOwn(env, SELBSTSTART_BUCHT_PAKET_ENV)
    ? env[SELBSTSTART_BUCHT_PAKET_ENV]
    : undefined;
  if (roh !== undefined && istNotAusWert(roh)) return false;

  if (env === stdEnv) {
    if (meta?.quelle === "snapshot") return istFreigegeben(SELBSTSTART_BUCHT_PAKET_SNAPSHOT_KEY) === true;
    if (meta?.quelle === "env") {
      return roh === "true" && istFreigegeben(SELBSTSTART_BUCHT_PAKET_SNAPSHOT_KEY) === true;
    }
    return istVitest() && selbststartBuchtWirksam === true;
  }
  if (meta?.quelle === "snapshot") return istFreigegeben(SELBSTSTART_BUCHT_PAKET_SNAPSHOT_KEY) === true;
  if (roh !== undefined) return roh === "true";
  return istVitest() && selbststartBuchtWirksam === true;
}

/** Initialer Auswertungs-Snapshot beim Modulladen; Laufzeitpfade werten selbststartBuchtPaket() dynamisch aus. */
export const SELBSTSTART_BUCHT_PAKET = selbststartBuchtPaket();
export const selbststartBuchtPaketAktiviertAm = () => freigabeAktiviertAm(SELBSTSTART_BUCHT_PAKET_SNAPSHOT_KEY);

/** NUR FÜR PRÜFUNGEN: wirft außerhalb von vitest. */
export function selbststartBuchtPaketFuerPruefungen(wert) {
  if (!istVitest()) throw new Error("selbststartBuchtPaketFuerPruefungen: nur unter vitest");
  selbststartBuchtWirksam = wert === true;
}

/**
 * Das Paket, das ein Selbststart für die Branche NEU zubucht — oder null. Ohne Freigabe immer null
 * (`selbststartBuchtPaket() === false`); bei aktivierter Freigabe ausschließlich für nutzbare Zustand-5-Pakete
 * (`paketBuchbar`). Die 13 zurückgestellten Z1-Pakete bleiben strikt ausgeschlossen. Bestehende Buchungen fasst das nicht an.
 */
export function paketFuerNeubuchung(paketId, liste = BRANCHENMODULE, freigaben = PAKET_FREIGABEN,
  bucht = selbststartBuchtPaket()) {
  return bucht === true && Boolean(paketId) && paketBuchbar(paketId, liste, freigaben) ? paketId : null;
}

/* ==========================================================================
   PAKETZUSTÄNDE (Betreiberentscheidung G9, 2026-11-03)

   Fünf getrennte Zustände je Paket; nur Zustand 5 darf als verfügbar
   beworben, gewählt, gebucht und regulär berechnet werden. Die Zielpreise
   bleiben (PAKETE[].aufpreis), sie gelten erst ab Zustand 5.

     1 geplant                    mindestens ein Modul des Pakets ist „geplant"
     2 technisch implementiert    kein Modul „geplant", aber der Statusvertrag
                                  (pruefeModulStatus, Abnahme WP-19.13) fehlt
     3 technisch fertig, im       alle Module mit gültigem Abnahmenachweis
       Testbetrieb freischalt-    (Statusvertrag; ABNAHME_LIVE ist Betreiber-
       bar – fachliche Abnahme    entscheidung plus technische Prüfung, keine
       offen                      fachliche Abnahme — E-6, 2026-12-03)
     4 für Kunden freigegeben     + Betreiberfreigabe stufe „kunden"
     5 buchbar und abrechenbar    + Betreiberfreigabe stufe „buchbar"

   Der Zustand wird nur hier aus Registry und Betreiberfreigabe abgeleitet.
   Kein Client und keine Rolle eines Betriebs (Beschäftigte, Leitung,
   Planung) schickt oder setzt ihn: Er steht im Code (PAKET_FREIGABEN, mit
   Datum, Person und Nachweis je Eintrag, geprüft durch Test und Review) und
   läuft nicht über die Daten eines Betriebs. Aktive Freigaben in PAKET_FREIGABEN:
   alle 8 aktiven Branchenpakete auf Zustand 5 (buchbar).
   ========================================================================== */
export const PAKET_ZUSTAENDE = Object.freeze({
  1: "geplant", 2: "technisch implementiert", 3: "technisch fertig, im Testbetrieb freischaltbar – fachliche Abnahme offen",
  4: "für Kunden freigegeben", 5: "buchbar und abrechenbar",
});

/**
 * Betreiberfreigaben je Paket: { [paketId]: { stufe: "kunden"|"buchbar", datum, von, nachweis } }.
 * Alle 8 aktiven Branchenpakete auf Zustand 5: industrie, pflege, sicherheit, klinik (seit 2026-12-19)
 * sowie ambulante_pflege, logistik, werk_objektschutz, komplexe_wechselschicht (NEU-3A & § 6, 2026-12-24).
 * @type {Readonly<Record<string, Readonly<{ stufe: "kunden"|"buchbar", datum: string, von: string, nachweis: string }>>>}
 */
export const PAKET_FREIGABEN = Object.freeze({
  industrie: Object.freeze({
    stufe: "buchbar",
    datum: "2026-12-19",
    von: "Betreiber (Beschluss 2026-12-19)",
    nachweis: "Betreiberentscheidung 19.12.2026 01:01 CET (B-05 Zustand 5, Preise 2026-12-11) + W21-I/W22-E2E Desktop+Mobil",
  }),
  pflege: Object.freeze({
    stufe: "buchbar",
    datum: "2026-12-19",
    von: "Betreiber (Beschluss 2026-12-19)",
    nachweis: "Betreiberentscheidung 19.12.2026 01:01 CET (B-05 Zustand 5, Preise 2026-12-11) + W21-P2/W22-E2E Desktop+Mobil",
  }),
  sicherheit: Object.freeze({
    stufe: "buchbar",
    datum: "2026-12-19",
    von: "Betreiber (Beschluss 2026-12-19)",
    nachweis: "Betreiberentscheidung 19.12.2026 01:01 & 04:19 CET (B-05 Zustand 5, Preise 2026-12-11) + W22–W32 Technik & E2E Desktop+Mobil",
  }),
  klinik: Object.freeze({
    stufe: "buchbar",
    datum: "2026-12-19",
    von: "Betreiber (Beschluss 2026-12-19)",
    nachweis: "Betreiberentscheidung 19.12.2026 01:01 & 04:19 CET (B-05 Zustand 5, Preise 2026-12-11) + W22–W32 Technik & E2E Desktop+Mobil",
  }),
  ambulante_pflege: Object.freeze({
    stufe: "buchbar",
    datum: "2026-12-24",
    von: "Betreiber (Beschluss 2026-12-24 NEU-3A & § 6)",
    nachweis: "Betreiberentscheidung 24.12.2026 NEU-3A/§6 + App #98 Bundle-W Vollabnahme & Preisarchitektur 2027",
  }),
  logistik: Object.freeze({
    stufe: "buchbar",
    datum: "2026-12-24",
    von: "Betreiber (Beschluss 2026-12-24 NEU-3A & § 6)",
    nachweis: "Betreiberentscheidung 24.12.2026 NEU-3A/§6 + App #98 Bundle-W Vollabnahme & Preisarchitektur 2027",
  }),
  werk_objektschutz: Object.freeze({
    stufe: "buchbar",
    datum: "2026-12-24",
    von: "Betreiber (Beschluss 2026-12-24 NEU-3A & § 6)",
    nachweis: "Betreiberentscheidung 24.12.2026 NEU-3A/§6 + App #98 Bundle-W Vollabnahme & Preisarchitektur 2027",
  }),
  komplexe_wechselschicht: Object.freeze({
    stufe: "buchbar",
    datum: "2026-12-24",
    von: "Betreiber (Beschluss 2026-12-24 NEU-3A & § 6)",
    nachweis: "Betreiberentscheidung 24.12.2026 NEU-3A/§6 + App #98 Bundle-W Vollabnahme & Preisarchitektur 2027",
  }),
});

/* --------------------------------------------------------------------------
   DATUM UND TEXT (Review M4, N2, N4)

   Ein Tag ist ein echter Kalendertag JJJJ-MM-TT (Jahr 2000–2999): „2026-99-99“,
   „0000-01-01“, „9999-99-99“ und „2026-02-30“ zählen nicht. paketTag() ist der
   Kalendertag in Europe/Berlin — dasselbe Format für den Server (Servertag neuer
   Einträge), paketlogik.js und die Paketstellen in App.jsx. Freitexte (von, grund,
   notiz, nachweis) sind höchstens TEXT_GRENZE Zeichen lang.
   ------------------------------------------------------------------------ */
const TAGFORM = /^\d{4}-\d{2}-\d{2}$/;
const MONATFORM = /^\d{4}-(0[1-9]|1[0-2])$/;
export const TEXT_GRENZE = 500;

/** Ist das ein echter Kalendertag JJJJ-MM-TT (Jahr 2000–2999)? */
export function tagGueltig(s) {
  if (typeof s !== "string" || !TAGFORM.test(s)) return false;
  const [j, m, t] = s.split("-").map(Number);
  if (j < 2000 || j > 2999 || m < 1 || m > 12 || t < 1) return false;
  return t <= new Date(Date.UTC(j, m, 0)).getUTCDate();
}

/** Ist das ein gültiger Kalendermonat JJJJ-MM (Jahr 2000–2999)? */
const monatGueltig = (s) => typeof s === "string" && MONATFORM.test(s) && tagGueltig(`${s}-01`);

/** Der heutige Kalendertag in Europe/Berlin (Servertag) — zentrale Zeitbasis betriebszeit.mjs (WP-ZEIT). */
export const paketTag = (jetzt = new Date()) => betriebstag(jetzt);

/** Pflichttext: nicht leer, höchstens TEXT_GRENZE Zeichen. */
const text = (x) => typeof x === "string" && x.trim() !== "" && x.length <= TEXT_GRENZE;
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const schlicht = (x) => istObjekt(x) && (Object.getPrototypeOf(x) === Object.prototype || Object.getPrototypeOf(x) === null);

const freigabeGueltig = (f) => istObjekt(f) && (f.stufe === "kunden" || f.stufe === "buchbar")
  && tagGueltig(f.datum) && text(f.von) && text(f.nachweis);

/** Der Zustand 1–5 eines Pakets. Die Kernplattform ist immer 5. */
export function paketZustand(paketId, liste = BRANCHENMODULE, freigaben = PAKET_FREIGABEN) {
  const id = kanonischesPaket(paketId);
  if (id === "kern") return 5;
  if (!paketBekannt(id)) return 1;
  const mods = liste.filter((x) => Array.isArray(x.pakete) && x.pakete.some((p) => kanonischesPaket(p) === id));
  if (!mods.length || mods.some((x) => x.status === "geplant")) return 1;
  if (mods.some((x) => pruefeModulStatus([x]).length > 0)) return 2;
  let f;
  if (freigaben && typeof freigaben === "object") {
    if (Object.hasOwn(freigaben, id)) f = freigaben[id];
    else {
      const aliasKey = Object.keys(PAKET_ALIASE).find((a) => PAKET_ALIASE[a] === id && Object.hasOwn(freigaben, a));
      if (aliasKey) f = freigaben[aliasKey];
    }
  }
  if (!freigabeGueltig(f)) return 3;
  return f.stufe === "buchbar" ? 5 : 4;
}

/** Nur Zustand 5: wählbar, buchbar, beworben, berechnet. */
export const paketBuchbar = (paketId, liste = BRANCHENMODULE, freigaben = PAKET_FREIGABEN) =>
  paketZustand(paketId, liste, freigaben) === 5;

/** Meldungen zu Betreiberfreigaben: unbekanntes Paket, Form, Freigabe über dem Registry-Zustand. */
export function pruefePaketFreigaben(freigaben = PAKET_FREIGABEN, liste = BRANCHENMODULE) {
  const m = [];
  for (const [id, f] of Object.entries(freigaben || {})) {
    if (!Object.hasOwn(PAKET_MERKMALE, id) || id === "kern") { m.push(`${id}: unbekanntes Paket`); continue; }
    if (!freigabeGueltig(f)) { m.push(`${id}: Freigabe nur mit stufe, datum, von, nachweis`); continue; }
    if (paketZustand(id, liste, {}) < 3) m.push(`${id}: Freigabe über dem Registry-Zustand (Module nicht abgenommen)`);
  }
  return m;
}

/**
 * Ist der Betrieb im Pilot? Der Betreiber setzt ihn bewusst und je Betrieb:
 * preisgestaltung.pilot = { seit, von, grund } — der Grund ist Pflicht. Kein Standard- und kein
 * Migrationspfad setzt ihn; ein Pilot ohne Grund zählt nicht.
 *
 * Review M5: Ein beendeter Pilot bleibt als Zeitraum in preisgestaltung.pilotHistorie
 * [{ seit, bis, von, grund }]. Für die Abrechnung zählt, ob ein Pilotzeitraum den
 * Rechnungsmonat berührt (pilotImZeitraum), nicht der heutige Stand.
 */
const pilotEintragGueltig = (p) => istObjekt(p) && tagGueltig(p.seit) && text(p.von) && text(p.grund);
const historieGueltig = (h) => pilotEintragGueltig(h) && tagGueltig(h.bis) && h.seit <= h.bis;
const pilotHistorie = (pg) => (istObjekt(pg) && Array.isArray(pg.pilotHistorie) ? pg.pilotHistorie.filter(historieGueltig) : []);

export const pilotAktiv = (m) => pilotEintragGueltig(m && m.preisgestaltung && m.preisgestaltung.pilot);

/** Zulässige Pilot-Onboarding-Modi (§ 18): führender Betrieb vs. Parallelbetrieb zum Altverfahren. */
export const PILOT_MODI = Object.freeze(["fuehrend", "parallelbetrieb"]);

/** Ist der Wert ein zulässiger Pilot-Onboarding-Modus? */
export const pilotModusGueltig = (v) => v === "fuehrend" || v === "parallelbetrieb";

/** Der gültige Pilot-Onboarding-Modus eines aktiven Pilots, sonst null. */
export const pilotModusVon = (m) => {
  const pg = m && m.preisgestaltung;
  return pilotAktiv(m) && istObjekt(pg) && pilotModusGueltig(pg.pilotModus) ? pg.pilotModus : null;
};

/**
 * Validierung für `preisgestaltung.pilotModus` im Betreiber-PUT (fail-closed bei ungültigem Wert).
 * @returns {string|null} Fehlermeldung oder null
 */
export function pilotModusFehler(m, alt) {
  const pg = istObjekt(m) && istObjekt(m.preisgestaltung) ? m.preisgestaltung : null;
  if (!pg || !Object.hasOwn(pg, "pilotModus") || pg.pilotModus === undefined || pg.pilotModus === null) return null;
  const apg = istObjekt(alt) && istObjekt(alt.preisgestaltung) ? alt.preisgestaltung : {};
  if (Object.hasOwn(apg, "pilotModus") && apg.pilotModus === pg.pilotModus) return null;
  if (!pilotModusGueltig(pg.pilotModus)) {
    return "Pilotmodus: Erlaubt sind nur „fuehrend“ oder „parallelbetrieb“.";
  }
  if (!pilotAktiv(m)) {
    return "Pilotmodus: Kann nur bei aktivem Pilotbetrieb gesetzt werden.";
  }
  return null;
}

/** Erster Tag des Folgemonats zu einem Tag JJJJ-MM-TT. */
export function folgemonatsanfang(tag) {
  const [j, m] = String(tag).slice(0, 7).split("-").map(Number);
  return m === 12 ? `${j + 1}-01-01` : `${j}-${String(m + 1).padStart(2, "0")}-01`;
}

/**
 * Berührt ein Pilotzeitraum den Rechnungszeitraum [stichtag, Ende seines Monats]? Laufender Pilot:
 * { seit, bis offen }; Historie: { seit, bis } (bis = Tag des Endes, eingeschlossen). Ohne gültigen
 * Stichtag zählt nur der laufende Pilot.
 */
export function pilotImZeitraum(m, stichtag) {
  const pg = m && m.preisgestaltung;
  if (!tagGueltig(stichtag)) return pilotAktiv(m);
  const ende = folgemonatsanfang(stichtag);
  const zeitraeume = [...pilotHistorie(pg), ...(pilotAktiv(m) ? [{ seit: pg.pilot.seit, bis: null }] : [])];
  return zeitraeume.some((z) => z.seit < ende && (z.bis === null || z.bis >= stichtag));
}

/**
 * Serverregel für preisgestaltung.pilot / pilotHistorie im Betreiber-PUT (Review M4/M5):
 *   - ein NEUER Pilot beginnt am Servertag (seit = heute), Grund und Betreiberkennung vom Client;
 *   - ein laufender Pilot bleibt, wie er gespeichert ist (nicht zurückdatierbar);
 *   - endet er, schreibt der Server { …, bis: heute } in die Historie;
 *   - die Historie ist nur anhängbar: der gespeicherte Stand gilt, Mitgeschicktes nicht.
 * Übrige Felder der Preisgestaltung bleiben, wie der Client sie schickt.
 */
export function pilotNachServerregel(neuPg0, altPg, heute = paketTag()) {
  /* Review N-B: null, Liste, Text, Zahl sind kein Preisgestaltungsobjekt — wie {} behandeln: ein laufender
     Pilot endet mit Servertag, die Historie geht nie verloren. */
  const neuPg = istObjekt(neuPg0) ? neuPg0 : {};
  const altP = pilotEintragGueltig(altPg && altPg.pilot) ? altPg.pilot : null;
  const neuP = pilotEintragGueltig(neuPg.pilot) ? neuPg.pilot : null;
  const hist = pilotHistorie(altPg).map((h) => ({ seit: h.seit, bis: h.bis, von: h.von, grund: h.grund }));
  const aus = { ...neuPg };
  delete aus.pilot;
  delete aus.pilotHistorie;
  delete aus.pilotModus;
  if (altP && neuP) aus.pilot = { seit: altP.seit, von: altP.von, grund: altP.grund };
  else if (neuP) aus.pilot = { seit: heute, von: neuP.von.trim(), grund: neuP.grund.trim() };
  else if (altP) hist.push({ seit: altP.seit, bis: altP.seit <= heute ? heute : altP.seit, von: altP.von, grund: altP.grund });
  if (aus.pilot && pilotModusGueltig(neuPg.pilotModus)) aus.pilotModus = neuPg.pilotModus;
  if (hist.length) aus.pilotHistorie = hist;
  return aus;
}

/* --------------------------------------------------------------------------
   ABRECHNUNGSGRUND (Betreiberentscheidung 2026-11-03, Punkt 5; Review M1–M4)

   Ein Paket wird nur berechnet, wenn Zustand 5 UND ein Abrechnungsgrund vorliegt:
     (a) ausdrückliche Zustimmung des Kunden: m.paketZustimmungen[] mit
         { paket, datum, preis, intervall, von } — Paket, Preis, wiederkehrende Kosten
         (Intervall) und Bestätiger stehen im Eintrag; oder
     (b) vom Betreiber dokumentierte vertragliche Grundlage JE PAKET MIT PREIS:
         m.paketGrundlage[] mit { paket, datum, preis, intervall, von, notiz }. Eine pauschale
         Grundlage für alle Pakete zählt nicht (Review M2). Ob sie rechtlich wirkt, prüft der
         Betreiber/Jurist (rechtliches/agb.md, § 4 Abs. 4 — hier nicht geändert).
   Ein Grund zählt nur, wenn sein Preis dem AKTUELLEN Aufpreis entspricht (M3) und sein Datum VOR
   dem Stichtag (Beginn des berechneten Zeitraums) liegt: keine rückwirkende Berechnung.
   Abschalten entzieht den Grund des Pakets (M1): Wer wieder zubucht, braucht einen neuen.
   Ohne Grund: nicht berechnet, Hinweis „Zustimmung erforderlich“. Beide Felder sind
   Vertragsfelder (nur der Betreiber schreibt; der Server prüft Form, gebuchtes Paket und setzt
   das Datum neuer Einträge selbst: Servertag, M4).
   ------------------------------------------------------------------------ */
export const ZUSTIMMUNG_INTERVALL = "monatlich";

const grundBasis = (x, paketId) => istObjekt(x)
  && typeof x.paket === "string" && paketBekannt(x.paket) && x.paket !== "kern"
  && paketBekannt(paketId) && paketId !== "kern"
  && kanonischesPaket(x.paket) === kanonischesPaket(paketId)
  && tagGueltig(x.datum) && typeof x.preis === "number" && Number.isFinite(x.preis) && x.preis > 0
  && x.intervall === ZUSTIMMUNG_INTERVALL && text(x.von);

/** Ist dieser Zustimmungseintrag vollständig und für das Paket? */
export const zustimmungGueltig = (z, paketId) => grundBasis(z, paketId);

/** Ist dieser Grundlageneintrag (je Paket, mit Preis) vollständig und für das Paket? */
export const grundlageGueltig = (g, paketId) => grundBasis(g, paketId) && text(g.notiz);

const liste_ = (x) => (Array.isArray(x) ? x : []);

/* --------------------------------------------------------------------------
   VORGEMERKTE PAKETKÜNDIGUNGEN (W26-CANCEL — Monatsende-Kündigung)

   Gespeichert in m.preisgestaltung.paketKuendigungen = {
     [paketId]: { bis: "JJJJ-MM", zum: "JJJJ-MM", von: "Name", datum: "JJJJ-MM-TT" }
   }.
   Kein neues Top-Level-Mandantenfeld (sicht.mjs bleibt unverändert).
   - Im laufenden Monat (monat <= bis) bleibt das Paket in m.pakete aktiv und abrechenbar.
   - Ab `zum` (monat >= zum) wird es nicht mehr berechnet.
   -------------------------------------------------------------------------- */
const KUENDIGUNG_FELDER = new Set(["bis", "zum", "von", "datum"]);

/** Ist ein Eintrag in preisgestaltung.paketKuendigungen formgültig (ohne Prototyp-Schlüssel)? */
export const paketKuendigungEintragGueltig = (e) => schlicht(e)
  && Object.keys(e).every((k) => KUENDIGUNG_FELDER.has(k))
  && monatGueltig(e.bis) && monatGueltig(e.zum) && e.zum > e.bis
  && text(e.von) && tagGueltig(e.datum) && e.datum.slice(0, 7) <= e.bis;

const kuendigungGleich = (a, b) => schlicht(a) && schlicht(b)
  && Object.keys(a).length === Object.keys(b).length
  && ["bis", "zum", "von", "datum"].every((k) => a[k] === b[k]);

/** Die gültige vorgemerkte Kündigung eines Pakets oder null (inkl. bidirektionaler Alias-Auflösung). */
export function paketKuendigung(m, paketId) {
  if (!paketBekannt(paketId) || paketId === "kern") return null;
  const pk = m && istObjekt(m.preisgestaltung) ? m.preisgestaltung.paketKuendigungen : null;
  if (!schlicht(pk)) return null;
  if (Object.hasOwn(pk, paketId) && paketKuendigungEintragGueltig(pk[paketId])) return pk[paketId];
  const kanon = kanonischesPaket(paketId);
  const aliasKey = Object.keys(pk).find((k) => paketBekannt(k) && k !== "kern"
    && kanonischesPaket(k) === kanon && paketKuendigungEintragGueltig(pk[k]));
  return aliasKey ? pk[aliasKey] : null;
}

/** Ist das Paket zum Stichtag (JJJJ-MM-TT oder JJJJ-MM) bereits gekündigt (monat >= zum)? */
export function paketGekuendigtZum(m, paketId, stichtag) {
  const e = paketKuendigung(m, paketId);
  if (!e || typeof stichtag !== "string") return false;
  const monat = stichtag.slice(0, 7);
  if (!monatGueltig(monat)) return false;
  return monat >= e.zum;
}

/**
 * Validierung für `preisgestaltung.paketKuendigungen` im direkten Betreiber-PUT und bei bestand-anlegen.
 * Unveränderte gespeicherte Einträge bleiben unberührt; neue oder geänderte dürfen nicht rückwirkend enden.
 * @returns {string|null} Fehlermeldung oder null
 */
export function paketKuendigungenFehler(m, alt, heute) {
  const pg = istObjekt(m) && istObjekt(m.preisgestaltung) ? m.preisgestaltung : null;
  if (!pg || !Object.hasOwn(pg, "paketKuendigungen") || pg.paketKuendigungen === undefined || pg.paketKuendigungen === null) return null;
  const pk = pg.paketKuendigungen;
  if (!schlicht(pk)) return "Paketkündigungen: Die Angabe muss ein Objekt je Paket sein.";
  const apg = istObjekt(alt) && istObjekt(alt.preisgestaltung) && schlicht(alt.preisgestaltung.paketKuendigungen)
    ? alt.preisgestaltung.paketKuendigungen : {};
  const laufend = typeof heute === "string" && tagGueltig(heute) ? heute.slice(0, 7) : null;
  for (const id of Object.keys(pk)) {
    if (!paketBekannt(id) || id === "kern") return "Paketkündigungen: Unbekannte Paketkennung.";
    const e = pk[id];
    if (!paketKuendigungEintragGueltig(e))
      return "Paketkündigungen: Jeder Eintrag braucht bis, zum (JJJJ-MM, zum > bis), von und datum (JJJJ-MM-TT, nicht nach bis).";
    if (Object.hasOwn(apg, id) && kuendigungGleich(apg[id], e)) continue;
    if (laufend && e.bis < laufend)
      return "Paketkündigungen: Eine neue oder geänderte Kündigung darf nicht rückwirkend vor dem laufenden Monat enden.";
  }
  return null;
}

/**
 * Serverregel für `preisgestaltung.paketKuendigungen`: nur bekannte gebuchte Pakete, keine Prototyp-Schlüssel,
 * unveränderte gespeicherte Einträge behalten ihr Datum, neue bekommen den Servertag (nie rückwirkend vor laufendem Monat).
 * Ein leeres Objekt wird entfernt.
 */
export function paketKuendigungenNachServerregel(neuPg0, altPg, pakete, heute = paketTag()) {
  if (!istObjekt(neuPg0)) return neuPg0;
  const aus = { ...neuPg0 };
  if (!Object.hasOwn(aus, "paketKuendigungen")) return aus;
  const roh = aus.paketKuendigungen;
  delete aus.paketKuendigungen;
  if (!schlicht(roh)) return aus;
  const altK = istObjekt(altPg) && schlicht(altPg.paketKuendigungen) ? altPg.paketKuendigungen : {};
  const laufend = typeof heute === "string" && tagGueltig(heute) ? heute.slice(0, 7) : null;
  const gebucht = Array.isArray(pakete) ? pakete : [];
  const gebuchtKanon = new Set(gebucht.filter((p) => typeof p === "string").map((p) => kanonischesPaket(p)));
  const bereinigt = {};
  for (const id of Object.keys(roh)) {
    if (!paketBekannt(id) || id === "kern" || !gebuchtKanon.has(kanonischesPaket(id))) continue;
    const e = roh[id];
    if (!paketKuendigungEintragGueltig(e)) continue;
    if (Object.hasOwn(altK, id) && kuendigungGleich(altK[id], e)) {
      const a = altK[id];
      bereinigt[id] = { bis: a.bis, zum: a.zum, von: a.von, datum: a.datum };
    } else if (!laufend || e.bis >= laufend) {
      bereinigt[id] = { bis: e.bis, zum: e.zum, von: e.von.trim(), datum: heute };
    }
  }
  if (Object.keys(bereinigt).length) aus.paketKuendigungen = bereinigt;
  return aus;
}

/**
 * Warum darf dieses Paket berechnet werden — "zustimmung", "vertrag" oder null? Nur ein Grund zum
 * aktuellen Preis (`preis` = Aufpreis des Pakets heute), dessen Datum VOR dem Stichtag liegt, zählt.
 * Ab dem Kündigungsmonat (`monat >= zum`) gibt es keinen Abrechnungsgrund mehr.
 */
export function abrechnungsGrund(m, paketId, stichtag, preis) {
  if (typeof preis !== "number" || !Number.isFinite(preis) || preis <= 0) return null;
  if (paketGekuendigtZum(m, paketId, stichtag)) return null;
  const zaehlt = (x) => x.preis === preis && typeof stichtag === "string" && x.datum < stichtag;
  if (liste_(m && m.paketZustimmungen).some((x) => zustimmungGueltig(x, paketId) && zaehlt(x))) return "zustimmung";
  if (liste_(m && m.paketGrundlage).some((x) => grundlageGueltig(x, paketId) && zaehlt(x))) return "vertrag";
  return null;
}

const ZUSTIMMUNG_FELDER = ["paket", "datum", "preis", "intervall", "von"];
const GRUNDLAGE_FELDER = [...ZUSTIMMUNG_FELDER, "notiz"];

/**
 * Serverregel für Grundeinträge: nur formgültige, höchstens einer je Paket (der erste), nur für
 * gebuchte Pakete (`pakete`, wenn angegeben) und nur die bekannten Felder. Mit `heute`: ein Eintrag,
 * der nicht unverändert gespeichert war (`alt`), bekommt den Servertag als Datum.
 * @param {{ alt?: any, pakete?: any, heute?: string }} [optionen]
 */
function eintraegeBereinigen(liste, gueltig, felder, optionen = {}) {
  const { alt, pakete, heute } = optionen;
  const gesehen = new Set();
  const gespeichert = liste_(alt);
  const paketeKanon = Array.isArray(pakete)
    ? new Set(pakete.filter((p) => typeof p === "string").map((p) => kanonischesPaket(p)))
    : null;
  /* Review N-A: „unverändert“ heißt gleicher Inhalt OHNE das Datum — das Datum des Clients zählt nie. */
  const inhalt = felder.filter((k) => k !== "datum");
  const gleich = (a, b) => istObjekt(a) && inhalt.every((k) => (k === "paket"
    ? typeof a.paket === "string" && typeof b.paket === "string" && kanonischesPaket(a.paket) === kanonischesPaket(b.paket)
    : a[k] === b[k]));
  return liste_(liste).filter((x) => {
    if (!istObjekt(x) || !gueltig(x, x.paket)) return false;
    const kPaket = kanonischesPaket(x.paket);
    if (gesehen.has(kPaket)) return false;
    if (paketeKanon && !paketeKanon.has(kPaket)) return false;
    gesehen.add(kPaket); return true;
  }).map((x) => {
    const e = Object.fromEntries(felder.map((k) => [k, x[k]]));
    if (!heute) return e;
    /* Treffer: der GESPEICHERTE Eintrag samt Datum (nicht nach vorn, nicht zurück datierbar). */
    const treffer = gespeichert.find((a) => gleich(a, e));
    return treffer ? { ...e, datum: treffer.datum } : { ...e, datum: heute };
  });
}

/** Serverregel Zustimmungen (siehe eintraegeBereinigen). */
export const zustimmungenBereinigen = (liste, optionen) =>
  eintraegeBereinigen(liste, zustimmungGueltig, ZUSTIMMUNG_FELDER, optionen);
/** Serverregel Grundlagen je Paket (siehe eintraegeBereinigen); eine pauschale Grundlage fällt weg. */
export const grundlageBereinigen = (liste, optionen) =>
  eintraegeBereinigen(liste, grundlageGueltig, GRUNDLAGE_FELDER, optionen);

/** Anzeige: „In Vorbereitung (Zustand)“ bzw. Pilot mit nutzbaren und nicht nutzbaren Funktionen. */
export function paketAnzeige(paketId, { pilot = false, zustimmungFehlt = false, liste = BRANCHENMODULE,
  freigaben = PAKET_FREIGABEN } = {}) {
  const z = paketZustand(paketId, liste, freigaben);
  if (z === 5 && !pilot) return zustimmungFehlt ? "Zustimmung erforderlich – nicht berechnet." : "";
  const offen = merkmaleInVorbereitung(paketId, liste);
  if (pilot && paketBekannt(paketId)) {
    const nutzbar = merkmaleVon(paketId).filter((x) => !offen.includes(x)).map((x) => merkmalName(x, liste));
    const namen = offen.map((x) => merkmalName(x, liste));
    /* E-6 E6-2: „eingeschränkter Umfang“ nur, wenn wirklich etwas in Vorbereitung ist. */
    return `Pilot – freigeschaltet, nicht berechnet${offen.length ? " (eingeschränkter Umfang)" : ""}: nutzbar: ${nutzbar.join(", ") || "nichts"}; in Vorbereitung: ${namen.join(", ") || "nichts"}.`;
  }
  if (z >= 3) return `Zustand ${z}: ${PAKET_ZUSTAENDE[z]}. ${PREIS_NICHT_FESTGELEGT}. Berechnung ausgesetzt, bis das Paket freigegeben ist.`;
  return `In Vorbereitung (Zustand ${z}: ${PAKET_ZUSTAENDE[z]}). Berechnung ausgesetzt, bis das Paket freigegeben ist.`;
}

/**
 * Darf der Betreiber dieses Paket zubuchen? Zustand 5 immer; darunter nur in einem Betrieb mit
 * aktivem Pilot („freigeschaltet, nicht berechnet", Review F1). Die Kernplattform und unbekannte
 * Pakete nie. Abschalten ist keine Frage dieser Funktion: es geht immer.
 */
export const paketZubuchenErlaubt = (paketId, pilot, liste = BRANCHENMODULE, freigaben = PAKET_FREIGABEN) =>
  paketBekannt(paketId) && paketId !== "kern"
  && (paketBuchbar(paketId, liste, freigaben) || !!pilot);

/**
 * Serverregel für den Betreiber-PUT: Die neue Paketliste darf nur Pakete ENTHALTEN, die schon
 * gespeichert waren oder die zubuchbar sind (Zustand 5 oder Pilot). Entfernen ist immer erlaubt.
 * Alles andere fällt auf den gespeicherten Stand zurück. Gibt immer ein Array zurück.
 */
export function paketeNachServerregel(alt, neu, pilot, liste = BRANCHENMODULE, freigaben = PAKET_FREIGABEN) {
  const a = Array.isArray(alt) ? alt : [];
  if (!Array.isArray(neu)) return a;
  return neu.filter((id) => a.includes(id) || paketZubuchenErlaubt(id, pilot, liste, freigaben));
}

/**
 * Die eine Serverregel für die Paketfelder eines Betriebs (Betreiber-PUT in rechte.mjs und
 * /api/bestand-anlegen mit eigenem Inhalt). `altM` ist der gespeicherte Betrieb (null: neu).
 * Reihenfolge: Pilot (Servertag, Historie nur anhängbar) → Pakete (unter Zustand 5 nur mit Pilot)
 * → Zustimmungen und Grundlagen (formgültig, nur für gebuchte Pakete, neue mit Servertag).
 * Abschalten eines Pakets entzieht damit auch seinen Abrechnungsgrund (Review M1).
 */
export function paketfelderGeprueft(m0, altM, heute = paketTag()) {
  if (!istObjekt(m0)) return m0;
  const alt = istObjekt(altM) ? altM : {};
  let m = m0;
  if (Object.hasOwn(m, "preisgestaltung"))
    m = { ...m, preisgestaltung: pilotNachServerregel(m.preisgestaltung, alt.preisgestaltung, heute) };
  if (Object.hasOwn(m, "pakete"))
    m = { ...m, pakete: paketeNachServerregel(altM ? altM.pakete : [], m.pakete, pilotAktiv(m)) };
  const pakete = liste_(m.pakete);
  if (Object.hasOwn(m, "preisgestaltung") && istObjekt(m.preisgestaltung) && Object.hasOwn(m.preisgestaltung, "paketKuendigungen"))
    m = { ...m, preisgestaltung: paketKuendigungenNachServerregel(m.preisgestaltung, alt.preisgestaltung, pakete, heute) };
  /* Review R1: „unverändert“ gilt nur für gespeicherte Einträge zu Paketen, die schon gebucht waren. */
  const altPaketeKanon = new Set(liste_(alt.pakete).filter((p) => typeof p === "string").map((p) => kanonischesPaket(p)));
  const altGebucht = (l) => liste_(l).filter((e) => istObjekt(e) && typeof e.paket === "string" && altPaketeKanon.has(kanonischesPaket(e.paket)));
  if (Object.hasOwn(m, "paketZustimmungen"))
    m = { ...m, paketZustimmungen: zustimmungenBereinigen(m.paketZustimmungen, { alt: altGebucht(alt.paketZustimmungen), pakete, heute }) };
  if (Object.hasOwn(m, "paketGrundlage")) {
    const { paketGrundlage, ...rest } = m;
    const g = grundlageBereinigen(paketGrundlage, { alt: altGebucht(alt.paketGrundlage), pakete, heute });
    m = g.length ? { ...rest, paketGrundlage: g } : rest;
  }
  return m;
}

/* --------------------------------------------------------------------------
   VERTRAGSSTAND, PROTOKOLL, KUNDENSICHT (Nachtrag 3, Review N-A, N-E, N-F)
   ------------------------------------------------------------------------ */

/**
 * Die Vertragsfelder der Pakete je Betrieb, wie der Server sie gespeichert hat. Die Antwort auf den
 * Betreiber-PUT trägt sie, damit die Konsole den Serverstand (Servertag, Pilot, Historie) übernimmt.
 */
export const vertragsstandVon = (bestand) => liste_(bestand && bestand.mandanten).filter(istObjekt).map((m) => ({
  id: m.id, pakete: liste_(m.pakete), paketZustimmungen: liste_(m.paketZustimmungen), paketGrundlage: liste_(m.paketGrundlage),
  preisgestaltung: m.preisgestaltung === undefined ? {} : m.preisgestaltung }));

/**
 * Was sich an Paketen, Zustimmungen, Grundlagen und Pilot je Betrieb geändert hat — als Protokollzeilen
 * ohne Freitexte (kein Grund, keine Notiz, keine Namen). `alt` darf null sein (neuer Raum).
 */
export function paketAenderungen(alt, neu) {
  const vorher = new Map(liste_(alt && alt.mandanten).filter(istObjekt).map((m) => [m.id, m]));
  const zeilen = [];
  const pk = (x) => liste_(x && x.pakete).filter((p) => typeof p === "string");
  const laeuft = (x) => pilotAktiv({ preisgestaltung: x && x.preisgestaltung });
  for (const m of liste_(neu && neu.mandanten).filter(istObjekt)) {
    const a = vorher.get(m.id) || {};
    for (const p of pk(m)) if (!pk(a).includes(p)) zeilen.push(`${m.id}: Paket ${p} zugebucht`);
    for (const p of pk(a)) if (!pk(m).includes(p)) zeilen.push(`${m.id}: Paket ${p} abgeschaltet`);
    for (const [feld, wort] of [["paketZustimmungen", "Zustimmung"], ["paketGrundlage", "Grundlage"]]) {
      const eintraege = (x) => liste_(x && x[feld]).filter(istObjekt);
      const schluessel = (e) => `${e.paket}|${e.datum}|${e.preis}`;
      const vor = eintraege(a);
      for (const e of eintraege(m)) if (!vor.some((v) => schluessel(v) === schluessel(e)))
        zeilen.push(`${m.id}: ${wort} zu ${e.paket} festgehalten (${e.preis} € ${e.intervall})`);
      for (const v of vor) if (!eintraege(m).some((e) => e.paket === v.paket)) zeilen.push(`${m.id}: ${wort} zu ${v.paket} entfernt`);
    }
    if (laeuft(m) && !laeuft(a)) zeilen.push(`${m.id}: Pilot gesetzt`);
    if (!laeuft(m) && laeuft(a)) zeilen.push(`${m.id}: Pilot beendet`);
    const pmNeu = pilotModusVon(m);
    const pmAlt = pilotModusVon(a);
    if (pmNeu !== pmAlt) zeilen.push(pmNeu ? `${m.id}: Pilotmodus auf ${pmNeu} gesetzt` : `${m.id}: Pilotmodus entfernt`);
  }
  return zeilen;
}

/**
 * Die Preisgestaltung in der Sicht von Leitung und Kundenrolle (Review N-F): vom Pilot nur Beginn und
 * Ende. Grund und Betreiberkennung sind Betreiberwissen; neutrale Platzhalter halten den Pilot für die
 * Kostenanzeige gültig (pilotAktiv/pilotImZeitraum). Ohne Pilot unverändert.
 */
export function preisgestaltungFuerKunde(pg) {
  if (!istObjekt(pg)) return pg;
  const aus = { ...pg };
  const rest = { von: "Betreiber", grund: "Pilotbetrieb" };
  if (istObjekt(aus.pilot)) aus.pilot = { seit: aus.pilot.seit, ...rest };
  if (Array.isArray(aus.pilotHistorie))
    aus.pilotHistorie = aus.pilotHistorie.filter(istObjekt).map((h) => ({ seit: h.seit, bis: h.bis, ...rest }));
  if (Object.hasOwn(aus, "pilotModus") && (!pilotAktiv({ preisgestaltung: aus }) || !pilotModusGueltig(aus.pilotModus))) {
    delete aus.pilotModus;
  }
  return aus;
}

/**
 * Review N-D: entfernt aus allen Betrieben eines Bestands Zustimmungen, Grundlagen, Pilot und
 * Pilot-Historie (Vorlage „demo“: Beispielpakete ja, Abrechnungsgrund und Pilot nein). Der Rest bleibt.
 */
export function betriebeOhneAbrechnungsgrund(bestand) {
  if (!istObjekt(bestand) || !Array.isArray(bestand.mandanten)) return bestand;
  return { ...bestand, mandanten: bestand.mandanten.map((m) => {
    if (!istObjekt(m)) return m;
    const { paketZustimmungen, paketGrundlage, ...rest } = m; // eslint-disable-line no-unused-vars
    if (istObjekt(rest.preisgestaltung)) {
      const { pilot, pilotHistorie, ...ohne } = rest.preisgestaltung; // eslint-disable-line no-unused-vars
      rest.preisgestaltung = ohne;
    }
    return rest;
  }) };
}
