/* ==========================================================================
   PROVISIONIERUNG — ein Testbetrieb entsteht

   Zwei Wege führen hierher, und sie teilen genau das, was wirklich
   gemeinsam ist: die Raumkennung, der leere Betrieb, die dreißig Tage, das
   Schreiben des Bestands.

     Legacy (/starten)   ein Interessent legt einen Betrieb an und bekommt
                         Zugangscodes im Klartext zurück. Kein Account,
                         keine Person, keine Mitgliedschaft.

     Account             ein vollständig registrierter Mensch bekommt seinen
                         einen kostenlosen Testbetrieb: mit echter
                         Leitungsperson, mit Mitgliedschaft, ohne
                         Zugangscode.

   Was NICHT gemeinsam ist, bleibt getrennt: Zugangscodes, HTTP-Antworten,
   Bremse, Herkunftsprüfung, der Vermerk in der Nachfassliste und das
   Protokoll gehören dem Legacy-Weg; die Mitgliedschaft gehört dem
   Accountweg. Eine Funktion, die beides täte, wäre die Stelle, an der
   später aus Versehen ein Zugangscode für einen Account entsteht.

   Ausnahme mit Absicht (OPT-1): Auf ausdrücklichen Wunsch des Aufrufers
   (`ersteinrichtung: true`) entsteht ein Ersteinrichtungscode für die
   Leitungsperson — befristet, nur zum Einrichten des zweiten Faktors, eigenes
   Modul (zugangscode-ersteinrichtung.mjs). Ohne den Wunsch bleibt es beim
   Account ohne Zugangscode.

   ---------------------------------------------------------------------------
   Die Transaktionsgrenze

   Die Ablage kennt keine Transaktion. Zum Accountvorgang gehören logisch
   fünf Dinge: Raum, Leitungsperson, Mitgliedschaft, Raumindex und der
   Vermerk, dass der kostenlose Test verbraucht ist. Zwei davon entstehen
   in einem Zug — die Person wird in den Betrieb geschrieben, bevor er
   überhaupt abgelegt wird, also gibt es keinen Zwischenzustand mit Raum
   ohne Person.

   Der Verbrauch ist der letzte Schritt. Vorher ist der Anspruch offen, und
   ein abgebrochener Vorgang darf ihn nicht kosten.

   Scheitert etwas nach der Raumanlage, wird der Raum über den zentralen
   Löschpfad (raumloeschung.mjs) entfernt — nicht über eine eigene Liste
   von Schlüsseln, die beim nächsten neuen Schlüsselnamen unvollständig
   wäre. Der Account bleibt dabei immer: Er war vorher da, und eine
   gescheiterte Provisionierung ist kein Grund, einen Menschen zu löschen.

   ---------------------------------------------------------------------------
   Der Fall, der ohne Vermerk nicht lösbar wäre

   Raum, Person und Mitgliedschaft stehen, der Verbrauch scheitert, und das
   Rollback scheitert auch. Ohne weitere Angabe sähe der nächste Versuch
   einen Account mit offenem Anspruch und legte einen zweiten Raum an.

   Deshalb wird der geplante Raumname VOR der Anlage im Account vermerkt
   (`testbetriebRaum`). Damit ist der nächste Versuch entscheidbar, ohne zu
   raten:

     Vermerk steht, Raum existiert, alles vollständig
       → Vorgang zu Ende bringen: Verbrauch nachziehen, Erfolg melden.
     Vermerk steht, Raum existiert, etwas fehlt
       → aufräumen und Fehler melden; der Anspruch bleibt offen.
     Vermerk steht, Raum existiert nicht
       → Vermerk abräumen und neu beginnen.

   Das ist eine Angabe über genau diesen Vorgang, keine Ableitung aus
   irgendeiner Mitgliedschaft. Eine fremde Mitgliedschaft in einem fremden
   Betrieb beweist nichts und wird hier nie gelesen.
   ========================================================================== */

import { selbststartJeTag } from "./selbststart-grenze.mjs";
import { randomBytes } from "node:crypto";
import { neueRaumKennung } from "./raumkennung.mjs";
import { baueLeerenBetrieb } from "./leerbetrieb.mjs";
import { betriebstag } from "./betriebszeit.mjs";
import { bestandSchreiben, bestandLesen, bestandLesenStreng, bestandKernLesenStreng, raumBelegt, voruebergehend } from "./bestand.mjs";
import { raumLoeschen } from "./raumloeschung.mjs";
import { unterRaumsperre, SELBSTSTARTS_SPERRE } from "./raumsperre.mjs";
import { TESTTAGE } from "./aufraeumen.mjs";
import { PILOT_FREITAGE } from "./testbetrieb.mjs";
import {
  dublettenPruefen,
  kandidatenAusKern,
  merkmaleLaden,
  merkmaleSpeichern,
  fallSpeichern,
  neueFallId,
  pilotHistorieAusMandant,
} from "./dublettenpruefung.mjs";
import {
  accountLesenPerId, accountAendern, testbetriebOffen, testbetriebVerbrauchen,
  profilPruefen, mitgliedschaftAnlegen, mitgliedschaftLesen,
  raummitgliedSchluessel, accountSchluessel,
} from "./accounts.mjs";
import { mailNormieren, mailBrauchbar } from "./adressen.mjs";
import { vorgang } from "./schreibhalt.mjs";
import { ersteinrichtungscodeAnlegen } from "./zugangscode-ersteinrichtung.mjs";
import { erstleitungRegimeVermerken } from "./erstleitung.mjs";
import { istDemoStand } from "./einwilligung.mjs";
import { BRANCHEN } from "./branchen.mjs";
import { pilotAktiv, pilotNachServerregel } from "./paketstand.mjs";
import { AKTUELLE_PREISVERSION, datumGueltig, pilotVertragsbeginn, pilotrabattZulaessig, preisversion } from "./preise.mjs";
import { pilotNummernDoppeltGlobal } from "./intelligence-buchung.mjs";
import { pilotBudgetEinmaligInitialisieren } from "./intelligence/monitoring/pilot-budget.mjs";

const TAG_MS = 86400000;

/** Der Absagegrund eines Ergebnisses — oder eine leere Zeichenkette. Die
    Speicherfunktionen liefern `{ ok: true, … }` oder `{ ok: false, grund }`;
    dieser Griff kommt an den Grund, ohne jede Abfrage zu verzweigen. */
const grundVon = (e) => (e && "grund" in e ? String(e.grund) : "");

/* --------------------------------------------------------------------------
   RAUMKENNUNG

   S-7 (Betreiberentscheidung 03.12.): Die Kennung eines neuen Selbststart-Raums ist zufällig und enthält keinen Teil
   des Betriebsnamens (raumkennung.mjs). Bis dahin stand ein lesbarer Anteil aus dem Namen darin; bestehende Räume
   behalten ihre Kennung. Die Vorsilbe „t-“ bleibt, weil testraum.mjs und kundenraumschutz.mjs Selbststart-Räume an
   ihr erkennen. Der Betreiber erkennt den Raum an dem Namen, den die Konsole neben der Kennung zeigt.
   -------------------------------------------------------------------------- */

/** Die Kennung eines neuen Selbststart-Raums; `name` wird nur gemieden, nie verwendet. */
export function raumKennung(name) {
  return neueRaumKennung("t", name);
}

/** Eine Personenkennung nach dem Muster der Anwendung — aber aus dem
    Zufallsgenerator des Betriebssystems statt aus Math.random. */
export const neuePersonId = () => `p_${randomBytes(5).toString("hex").slice(0, 7)}`;

/** Betrieblicher Kalendertag (Europe/Berlin), nicht der UTC-Tag (WP-ZEIT C/E-Rest). */
const heute = () => betriebstag();

/* --------------------------------------------------------------------------
   DER GEMEINSAME KERN
   -------------------------------------------------------------------------- */

/**
 * Legt einen Testbetrieb an: Raumkennung bilden, Kollision prüfen, leeren
 * Betrieb bauen, Bestand schreiben.
 *
 * `personen` wird in den Betrieb geschrieben, bevor er abgelegt wird — ein
 * Schreibvorgang, kein Zwischenzustand. Der Legacy-Weg übergibt nichts und
 * bekommt damit `personen: []` wie bisher.
 *
 * `personenBauen` bekommt den fertigen Betrieb und liefert die Personen —
 * so kennt die Leitungsperson die Kennung der Einheit, der sie zugeordnet
 * wird, und trotzdem bleibt es ein Schreibvorgang.
 *
 * `raum` kann vorgegeben werden, wenn der Aufrufer die Kennung schon kennt
 * (der Accountweg vermerkt sie, bevor er schreibt). Ohne Angabe wird sie
 * aus dem Namen gebildet.
 *
 * @param {object} store
 * @param {{name?: unknown, branche?: string, email?: unknown, land?: string,
 *          raum?: string, personenBauen?: ((m: object) => object[])|null,
 *          durch?: string, jetzt?: () => number}} o
 * @returns {Promise<{ok: boolean, grund?: string, raum?: string,
 *   mandantId?: string, betrieb?: number, laeuftAb?: string, angelegt?: string,
 *   personen?: object[]}>}
 */
export async function testbetriebAnlegen(store, { name, branche, email, land,
  raum = null, personenBauen = null, durch = "Selbststart", jetzt = Date.now } = {}) {
  const kennung = raum || raumKennung(name);
  const start = new Date(jetzt());
  const laeuftAb = new Date(start.getTime() + TESTTAGE * TAG_MS);

  const leer = baueLeerenBetrieb({
    name: /** @type {string} */ (name), branche,
    email: /** @type {string} */ (email), land,
    raum: kennung, laeuftAb: laeuftAb.toISOString(), selbstAngelegt: true,
    tarif: "basis",
  });
  /* ANW-T01-1: Das Stundenkonto eines neuen Betriebs beginnt mit der Anlage — kein Soll für die Zeit davor
     (stundenkonto-beginn.mjs). Verschieben kann es die Leitung (rechte.mjs kontobeginnZusammen). Hier und nicht in
     leerbetrieb.mjs, dessen Ausgabe für Bestandsvergleiche byte-genau gepinnt ist. */
  leer.mandanten[0].einstellungen = { ...leer.mandanten[0].einstellungen, kontobeginn: betriebstag(start) };
  const personen = personenBauen ? personenBauen(leer.mandanten[0]) : null;
  if (personen && personen.length) leer.mandanten[0].personen = personen;

  /* Bei 16 Zufallszeichen (raumkennung.mjs) praktisch ausgeschlossen, aber geprüft wird
     trotzdem — und ein belegter Raum wird niemals überschrieben. Prüfung
     und Anlegen unter einer Sperre (raumsperre.mjs): Zwei gleichzeitige
     Anlagen desselben Raums sahen sonst beide einen freien Raum, und die
     zweite überschrieb die erste — beide meldeten Erfolg. */
  const angelegt = await unterRaumsperre(kennung, async () => {
    if (await raumBelegt(store, kennung)) return false;
    /* Delta-Review e8b9b93d, Punkt 1 (erstleitung.mjs, Regime-Marke): ein neuer Betrieb — streng ab der Anlage, vor
       dem Bestand geschrieben. Scheitert sie, entsteht kein Betrieb. */
    await erstleitungRegimeVermerken(store, kennung, leer.mandanten[0].id, { durch });
    await bestandSchreiben(store, kennung, leer, { durch });
    return true;
  });
  if (!angelegt) return { ok: false, grund: "belegt" };

  return { ok: true, raum: kennung,
    mandantId: leer.mandanten[0].id,
    /* Der Index, mit dem die Rechteprüfung arbeitet: Ein neuer Betrieb ist
       der erste und einzige in seinem Raum. */
    betrieb: 0,
    laeuftAb: laeuftAb.toISOString(),
    angelegt: start.toISOString(),
    personen: personen || [] };
}

/**
 * Die Leitungsperson eines neu angelegten Betriebs.
 *
 * Das Feldset folgt der Hauptperson, die die Anwendung beim Anlegen eines
 * Betriebs selbst schreibt — nicht einem Minimalobjekt, das nur eine
 * Prüfung besteht. Entscheidend ist `rolle: "leitung"`: `wirksameRolle()`
 * in rechte.mjs liest die Rolle aus der PERSON, und eine Person ohne
 * gültige Rolle fällt auf die Rolle der Sitzung zurück.
 *
 * Die E-Mail bleibt leer. Sie ist die Identität des Accounts; eine Kopie in
 * der Personalliste wäre eine zweite Wahrheit, die niemand nachpflegt.
 *
 * @param {{vorname?: unknown, nachname?: unknown}} profil
 * @param {string} einheitId
 */
export function leitungsperson(profil, einheitId) {
  const tag = heute();
  return {
    id: neuePersonId(),
    vorname: String(profil.vorname),
    nachname: String(profil.nachname),
    funktion: "Organisationsleitung",
    email: "",
    zugehoerigkeit: [{ ab: tag, einheitId }],
    eintritt: tag,
    austritt: null,
    wochenstunden: 40,
    urlaubsanspruch: 30,
    urlaubsuebertrag: 0,
    stundenuebertrag: 0,
    qualifikationen: [],
    qualNachweise: [],
    teilzeit: null,
    springer: false,
    einschraenkungen: {},
    verfuegbarkeit: { aktiv: false, raster: Array(21).fill(true) },
    nachweise: [],
    kontrastmodus: false,
    notiz: "",
    einarbeitung: null,
    benachrichtigung: { push: false, briefing: true, briefingZeit: "06:30" },
    einfuehrung: { erledigt: false, schritt: 0 },
    rolle: "leitung",
    rolleSeit: tag,
    bereich: "ALLE",
    status: "aktiv",
    imSchichtdienst: false,
  };
}

/* --------------------------------------------------------------------------
   PERSONEN HINTER DEN SELBSTSTART-CODES (Befund W1-L1, Live-Prüfung 2026-12-03)

   Der öffentliche Selbststart (funktionen/starten.mjs) gibt Codes für Leitung,
   Planung und auf Wunsch Schichtverantwortung, Beschäftigte, Betriebsrat aus.
   Bis 2026-12 trug nur der Leitungscode eine Person (als Erstanmeldecode,
   erstleitung.mjs); die übrigen öffneten in der Oberfläche nichts („Ihr Zugang
   ist keiner Person zugeordnet“). Jetzt entsteht je Code eine Person — im
   selben Schreibvorgang wie der Betrieb, wie die Leitungsperson des
   Accountwegs oben.

   Datenschutz: keine erfundenen Klarnamen. Nachname ist eine feste
   Bezeichnung der Rolle („… (bitte umbenennen)“), Vorname und E-Mail bleiben
   leer; die Kontaktadresse des Betriebs wird nie übernommen. Die Leitung
   benennt die Personen unter „Personal“ um oder ersetzt sie. Platzhalter
   stehen nicht im Schichtdienst, damit kein Plan sie verplant — außer den
   Beschäftigten (Telefonansicht, siehe unten).
   -------------------------------------------------------------------------- */

/** Feste Bezeichnung je Rolle — der Leitung ohne Zusatz, wie die Erstanmeldung (erstleitung.mjs, BEZEICHNUNG). */
export const SELBSTSTART_BEZEICHNUNG = Object.freeze({
  leitung: "Organisationsleitung",
  planer: "Planung (bitte umbenennen)",
  subplaner: "Schichtverantwortung (bitte umbenennen)",
  mitarbeiter: "Beschäftigte (bitte umbenennen)",
  betriebsrat: "Betriebsrat (bitte umbenennen)",
});

/**
 * Je Rolle eine Person für den neuen Betrieb, in der Reihenfolge der Rollen. Unbekannte Rollen: keine Person.
 * Bereich: Leitung, Planung und Betriebsrat „ALLE“ (wie die Oberfläche sie vergibt), Schichtverantwortung und
 * Beschäftigte die einzige Einheit (rechte.mjs, eigeneEinheit: „ALLE“ zählt dort nicht als Bereich).
 * @param {string} einheitId
 * @param {string[]} rollen
 */
export function selbststartPersonen(einheitId, rollen) {
  const vergeben = new Set();
  return rollen.filter((r) => Object.prototype.hasOwnProperty.call(SELBSTSTART_BEZEICHNUNG, r)).map((rolle) => {
    /* Ohne `einfuehrung`: wie die Person der bisherigen Erstanmeldung (erstleitung.mjs, erstleitungPerson) — die
       Oberfläche öffnet sonst bei jeder Rolle den Einführungsassistenten der Leitung über der Anwendung. */
    const p = leitungsperson({ vorname: "", nachname: SELBSTSTART_BEZEICHNUNG[rolle] }, einheitId);
    delete p.einfuehrung;
    /* Doppelte Kennungen sind bei 28 Bit Zufall unwahrscheinlich — ausgeschlossen werden sie trotzdem. */
    while (vergeben.has(p.id)) p.id = neuePersonId();
    vergeben.add(p.id);
    const funktion = rolle === "leitung" ? p.funktion : SELBSTSTART_BEZEICHNUNG[rolle];
    const bereich = rolle === "subplaner" || rolle === "mitarbeiter" ? einheitId : "ALLE";
    /* Befund W1-L3 (Live-Prüfung 2026-12-03): Beschäftigte im Schichtdienst — nur so öffnet die Oberfläche ihnen die
       Telefonansicht mit Reitern (App.jsx, nurMitarbeiter); wer sie anlegt, will genau diese Sicht ausprobieren. */
    return { ...p, funktion, rolle, bereich, imSchichtdienst: rolle === "mitarbeiter" };
  });
}

/* --------------------------------------------------------------------------
   EINE REIHE JE ACCOUNT

   Achte Aufrufe für denselben Menschen dürfen nicht acht Betriebe ergeben.
   Dieselbe prozesslokale Reihe wie in accounts.mjs und token.mjs — und
   dieselbe Grenze: Sie trägt einen schreibenden Prozess, nicht mehrere.
   -------------------------------------------------------------------------- */
const reihe = new Map();

/* Schreib-Halt (schreibhalt.mjs, WP-28c): gehalten wird vor dem Eintritt in die Reihe; wer darin steht, läuft durch. */
function nacheinander(schluessel, arbeit) {
  return vorgang(() => nacheinanderInReihe(schluessel, arbeit));
}

function nacheinanderInReihe(schluessel, arbeit) {
  const davor = reihe.get(schluessel) || Promise.resolve();
  const lauf = davor.then(arbeit, arbeit);
  const warten = lauf.then(() => {}, () => {});
  reihe.set(schluessel, warten);
  warten.then(() => { if (reihe.get(schluessel) === warten) reihe.delete(schluessel); });
  return lauf;
}

const textVon = (e) => String((e && e.message) || e || "unbekannt").slice(0, 200);

/**
 * Räumt einen begonnenen Vorgang ab: Raum weg, Vermerk weg.
 *
 * Gelöscht wird über den zentralen Löschpfad — er kennt alle Schlüsselarten
 * eines Raums, einschließlich Mitgliedschaft und Raumindex. Eine eigene
 * Liste wäre beim nächsten neuen Schlüsselnamen unvollständig.
 *
 * Der Account selbst wird nicht angefasst: kein Passwort, kein
 * Verifizierungsstand, kein Status, keine Kennung.
 *
 * Exportiert nur für die Prüfungen (pruefungen/loeschsperre.test.js).
 *
 * @returns {Promise<{ok: boolean, grund?: string}>}
 */
export async function zurueckrollen(store, sitzungen, accountId, raum, opt = undefined) {
  let fehler = null;
  try {
    const kiOpt = opt && typeof opt.kiBereinigen === "function" ? { kiBereinigen: opt.kiBereinigen } : undefined;
    /* Unter der Sperre des Raums — wie jede Löschung (raumsperre.mjs). */
    const e = await unterRaumsperre(raum, () => raumLoeschen(store, sitzungen, raum, kiOpt));
    if (!e.vollstaendig) {
      fehler = e.fehler.map((f) => `${f.schluessel}: ${f.grund}`).join("; ").slice(0, 300);
    }
  } catch (e) { fehler = textVon(e); }
  /* Der Vermerk geht nur weg, wenn der Raum wirklich weg ist. Bleibt er
     stehen, soll der nächste Versuch den Vorgang wiederfinden statt einen
     zweiten Raum anzulegen. */
  if (!fehler) {
    try { await accountAendern(store, accountId, { testbetriebRaum: null }); }
    catch (e) { fehler = `Vermerk blieb stehen: ${textVon(e)}`; }
  }
  return fehler ? { ok: false, grund: fehler } : { ok: true };
}

/** Höchstzahl der Einträge in der Nachfassliste (die neuesten bleiben). */
export const SELBSTSTARTS_MAX = 500;

/**
 * Vermerk in der Betreiber-Nachfassliste `selbststarts` — für den öffentlichen
 * Selbststart (funktionen/starten.mjs) und den Testbetrieb über ein Konto
 * (funktionen/anmeldung.mjs), mit genau denselben Feldern. Keine Zugangscodes,
 * keine Kontokennung, kein Name einer Person; `email` nur, wenn der
 * Selbststart sie ausdrücklich angegeben hat (sonst null), `herkunft` ist die
 * gehashte Kennung der Herkunft (schutz.mjs, kennung).
 * @param {any} store  Ablage „centric"
 * @param {{raum: string, name: unknown, branche: string, email?: unknown, zugaenge: number,
 *   angelegt: string, laeuftAb: string, herkunft: string, einwilligung?: {stand: string, texte: string[], am: string}|null, demo?: boolean}} e
 */
export async function selbststartVermerken(store, { raum, name, branche, email = null, zugaenge, angelegt, laeuftAb, herkunft, einwilligung = null, demo = false }) {
  await unterRaumsperre(SELBSTSTARTS_SPERRE, async () => {
    const liste = (await store.get("selbststarts", { type: "json" })) || [];
    liste.unshift({
      raum, name: String(name).trim(), branche,
      email: email ? String(email).trim() : null,
      zugaenge, angelegt,
      laeuftAb, herkunft,
      /* Nachweis der Zustimmung zu den Rechtstexten (einwilligung.mjs): Stand, Textkennungen, Zeitpunkt — kein Personenbezug. */
      ...(einwilligung ? { einwilligung } : {}),
      /* B1 (18.12.2026): ein Betrieb der Demo-Registrierung ist als solcher gekennzeichnet (Betreiberliste). */
      ...(demo ? { demo: true } : {}),
    });
    await store.setJSON("selbststarts", liste.slice(0, SELBSTSTARTS_MAX));
  });
}

/* --------------------------------------------------------------------------
   W6e (Bedingung 3 aus dem Review W6d): EIN ANSPRUCH JE POSTFACH, UND EINE TAGESGRENZE

   Der Anspruch hing am Konto, das Konto an der Adresse — und „max+1@…",
   „max+2@…" sind für den Mailanbieter dasselbe Postfach, für CENTRIC drei
   Konten mit drei Testbetrieben. Deshalb zählt der Anspruch je
   Anspruchsadresse: kleingeschrieben, ohne +tag; bei gmail.com und
   googlemail.com zusätzlich ohne Punkte im lokalen Teil (Google stellt
   „m.a.x@gmail.com" an „max@gmail.com" zu, dokumentiert; ohne diese Regel
   ergäbe eine Gmail-Adresse Hunderte Varianten). Bei anderen Anbietern
   bleiben Punkte: Dort sind „m.a.x" und „max" verschiedene Menschen, und
   eine Zusammenlegung nähme dem zweiten seinen Anspruch.

   Vermerkt wird `testanspruch:<gepfefferter Prüfwert>` mit der Kontokennung —
   nie die Adresse. Dasselbe Konto darf einen abgebrochenen Vorgang erneut
   versuchen; ein anderes Konto derselben Anspruchsadresse nicht.

   Dazu eine Tagesobergrenze (UTC) für Konto-Testbetriebe insgesamt:
   KONTO_TESTBETRIEBE_JE_TAG, änderbar über CENTRIC_KONTO_TESTBETRIEBE_JE_TAG.
   Catch-all-Domänen liefern beliebig viele echte Postfächer; die Grenze
   deckelt, was daraus an Räumen entsteht. Fail-closed: Ist der Zähler nicht
   lesbar oder nicht schreibbar, entsteht kein Betrieb.
   -------------------------------------------------------------------------- */

/** Vorgabe: Konto-Testbetriebe je Tag (UTC), insgesamt. */
export const KONTO_TESTBETRIEBE_JE_TAG = 50;

/** Die geltende Tagesgrenze. Nur ganze Zahlen ≥ 0; alles andere gilt als Vorgabe. */
export function kontoTestbetriebeJeTag(env = process.env) {
  const roh = env.CENTRIC_KONTO_TESTBETRIEBE_JE_TAG;
  if (roh === undefined || roh === "" || !/^\d+$/.test(String(roh).trim())) return KONTO_TESTBETRIEBE_JE_TAG;
  return Number(String(roh).trim());
}

/* --------------------------------------------------------------------------
   SELBSTSTART-1 (Option B): TAGESGRENZE FÜR DEN ÖFFENTLICHEN SELBSTSTART

   POST /starten bremst je Herkunft (3 je Stunde) und insgesamt (60 je Stunde). Ein verteilter, langsamer Ansturm
   bliebe darunter und legte über Tage beliebig viele Räume an. Deshalb eine Tagesobergrenze (UTC) insgesamt, wie bei
   den Konto-Testbetrieben: SELBSTSTART_JE_TAG. Der Wert 50 ist ein Platzhalter bis zur Betreiberentscheidung
   (SELBSTSTART-R3); er steht im Code, nicht in der Umgebung (kein neuer Umgebungsname vor der Freigabe, deploy/ bleibt
   unberührt) und ändert sich mit der Entscheidung per Commit. Fail-closed: Ist der Zähler
   nicht lesbar oder nicht schreibbar, entsteht kein Betrieb. Gezählt wird, bevor angelegt wird; ein später
   scheiternder Versuch gibt den Platz nicht zurück (so kann man die Grenze nicht durch Fehlversuche umgehen).
   -------------------------------------------------------------------------- */
/** Schlüssel des Tageszählers des Selbststarts für einen UTC-Tag (JJJJ-MM-TT). */
export const selbststartTagSchluessel = (tag) => `selbststart-tag:${tag}`;

/**
 * Einen Platz der Tagesgrenze belegen.
 * @param {any} store
 * @param {{jetzt?: () => number}} [o]
 * @returns {Promise<{ok: true}|{ok: false, grund: "tagesgrenze"|"tagesgrenze-nicht-pruefbar"}>}
 */
export async function selbststartTagReservieren(store, { jetzt = Date.now } = {}) {
  return nacheinander("selbststart-tag", async () => {
    const ts = selbststartTagSchluessel(new Date(jetzt()).toISOString().slice(0, 10));
    let z;
    try { z = await store.get(ts, { type: "json" }); } catch { return { ok: false, grund: "tagesgrenze-nicht-pruefbar" }; }
    /* Fail-closed (C1): Fehlt der Zähler ganz (null/undefined), beginnt der Tag bei 0. Ist er da, aber unlesbar oder falsch
       typisiert (kein Objekt mit nichtnegativer ganzer Zahl n), ist die Grenze nicht prüfbar: kein Betrieb, der Zähler bleibt. */
    if (z !== null && z !== undefined && !(typeof z === "object" && Number.isSafeInteger(z.n) && z.n >= 0))
      return { ok: false, grund: "tagesgrenze-nicht-pruefbar" };
    const n = z ? z.n : 0;
    if (n >= selbststartJeTag()) return { ok: false, grund: "tagesgrenze" };
    try { await store.setJSON(ts, { n: n + 1 }); } catch { return { ok: false, grund: "tagesgrenze-nicht-pruefbar" }; }
    return { ok: true };
  });
}

const GMAIL = new Set(["gmail.com", "googlemail.com"]);

/**
 * Die Adresse, an der der Testbetrieb-Anspruch hängt; null bei unbrauchbarer Adresse.
 * @param {unknown} email
 * @returns {string|null}
 */
export function anspruchsAdresse(email) {
  const m = mailNormieren(email);
  if (!mailBrauchbar(m)) return null;
  let [lokal, domain] = m.split("@");
  const plus = lokal.indexOf("+");
  if (plus > 0) lokal = lokal.slice(0, plus);
  if (GMAIL.has(domain)) { domain = "gmail.com"; lokal = lokal.replace(/\./g, "") || lokal; }
  return `${lokal}@${domain}`;
}

const anspruchSchluessel = (adresse) => `testanspruch:${accountSchluessel(adresse).slice("account:".length)}`;
/** Schlüssel des Tageszählers der Konto-Testbetriebe für einen UTC-Tag (JJJJ-MM-TT); auch für die Überwachung. */
export const testbetriebeTagSchluessel = (tag) => `testbetriebe-tag:${tag}`;
const tagSchluessel = (ms) => testbetriebeTagSchluessel(new Date(ms).toISOString().slice(0, 10));

/* W205 (A-8 „Missbrauchsschutz Testbetriebe minimiert 12 Monate“): Der Vermerk hält nur Kontokennung und Zeit. Nach
   TESTANSPRUCH_MONATE geht er im Datenschutzlauf (datenschutzlauf.mjs) — an der Regel `testanspruch` der Löschtafel
   (loeschregeln.mjs, S-8), heute VORLÄUFIG: gezählt und zurückgehalten, gelöscht erst nach Bestätigung durch den
   Betreiber und nur im Modus „an“. Ein Vermerk ohne lesbare Zeit bleibt (fail-closed). Danach kann dieselbe
   Adresse wieder einen Testbetrieb bekommen — der alte Raum ist dann längst gelöscht (30 + 90 Tage, aufraeumen.mjs). */
export const TESTANSPRUCH_MONATE = 12;

/**
 * Abgelaufene Anspruchsvermerke zählen (Vorschau, zurückgehalten) oder löschen. Wirft nie; Fehler stehen im Vermerk.
 * @param {any} store @param {{jetzt: Date, loeschen: boolean, zurueckhalten?: boolean, vermerk: any, abbruch?: () => boolean}} o
 * @returns {Promise<boolean>} true, wenn kooperativ abgebrochen wurde
 */
export async function testansprueche(store, { jetzt, loeschen, zurueckhalten = false, vermerk, abbruch = () => false }) {
  if (abbruch()) return true;
  const grenze = new Date(jetzt.getTime());
  grenze.setUTCMonth(grenze.getUTCMonth() - TESTANSPRUCH_MONATE);
  const fehler = (e) => vermerk.fehler.push({ raum: null, grund: `testanspruch: ${String((e && e.message) || e).slice(0, 160)}` });
  let schluessel;
  try { schluessel = (await store.list({ prefix: "testanspruch:" })).blobs.map((/** @type {any} */ b) => b.key); }
  catch (e) { fehler(e); return false; }
  const abgelaufen = (v) => {
    const t = v && typeof v.zeit === "string" ? Date.parse(v.zeit) : NaN;
    return Number.isFinite(t) && t < grenze.getTime();
  };
  for (const k of schluessel) {
    if (abbruch()) return true;
    try {
      if (!abgelaufen(await store.get(k, { type: "json" }))) continue;
      vermerk.testanspruchFaellig += 1;
      if (!loeschen) { if (zurueckhalten) vermerk.testanspruchZurueckgehalten += 1; continue; }
      /* Unter derselben Folge wie die Reservierung: erneut lesen, erst dann löschen. */
      let abgebrochen = false;
      const weg = await nacheinander(k, async () => {
        if (abbruch()) { abgebrochen = true; return false; }
        if (!abgelaufen(await store.get(k, { type: "json" }))) return false;
        await store.delete(k);
        return true;
      });
      if (abgebrochen) return true;
      if (weg) vermerk.testanspruchGeloescht += 1;
    } catch (e) { fehler(e); }
  }
  return false;
}

/**
 * Anspruch je Anspruchsadresse prüfen und die Tagesgrenze zählen — beides, bevor irgendetwas angelegt wird.
 * @returns {Promise<{ok: true}|{ok: false, grund: string}>}
 */
async function anspruchReservieren(store, konto, jetzt) {
  const adresse = anspruchsAdresse(konto.emailNorm || konto.email);
  if (!adresse) return { ok: false, grund: "kein-vorgang" };
  const schl = anspruchSchluessel(adresse);
  return nacheinander(schl, async () => {
    let vermerk;
    try { vermerk = await store.get(schl, { type: "json" }); } catch { return { ok: false, grund: "anspruch-nicht-pruefbar" }; }
    if (vermerk && vermerk.accountId !== konto.id) return { ok: false, grund: "verbraucht" };
    if (vermerk) return { ok: true };
    const tag = await nacheinander("testbetriebe-tag", async () => {
      const ts = tagSchluessel(jetzt());
      let z;
      try { z = await store.get(ts, { type: "json" }); } catch { return { ok: false, grund: "tagesgrenze-nicht-pruefbar" }; }
      /* Fail-closed wie selbststartTagReservieren: Ein beschädigter Zähler setzt nie still auf 0 zurück. */
      if (z !== null && z !== undefined && !(typeof z === "object" && !Array.isArray(z) && Number.isSafeInteger(z.n) && z.n >= 0))
        return { ok: false, grund: "tagesgrenze-nicht-pruefbar" };
      const n = z ? z.n : 0;
      if (n >= kontoTestbetriebeJeTag()) return { ok: false, grund: "tagesgrenze" };
      try { await store.setJSON(ts, { n: n + 1 }); } catch { return { ok: false, grund: "tagesgrenze-nicht-pruefbar" }; }
      return { ok: true };
    });
    if (!tag.ok) return tag;
    try { await store.setJSON(schl, { accountId: konto.id, zeit: new Date(jetzt()).toISOString() }); }
    catch { return { ok: false, grund: "anspruch-nicht-pruefbar" }; }
    return { ok: true };
  });
}

/**
 * Verknüpft eine erfolgreiche Unternehmensregistrierung einschließlich Einrichtung genau einmal nach
 * Dublettenklärung mit `preisgestaltung.pilot.seit` (ID 63, BE-22..25, BE-29).
 *
 * - Startet bestehende oder bereits abgeschlossene Piloten NIEMALS neu (idempotent).
 * - Prüft eine optionale Pilotnummer (1–10) fail-closed und raumübergreifend gegen Dubletten.
 * - Keine Zahlungsdatenpflicht, keine automatische Umwandlung, keine doppelte Rabattierung.
 *
 * @param {any} store
 * @param {{
 *   raum: string, mandantId: string, seit: string, von: string, grund: string,
 *   dubletteGeklaert: boolean, einrichtungAbgeschlossen: boolean,
 *   pilotNummer?: number|null, pilotTage?: number|null, versionId?: string, durch?: string
 * }} opt
 */
export async function pilotStartVerknuepfen(store, opt) {
  const {
    raum, mandantId, seit, von, grund,
    dubletteGeklaert, einrichtungAbgeschlossen,
    pilotNummer = null, pilotTage = undefined, versionId = AKTUELLE_PREISVERSION, durch = "Pilotstart",
  } = opt && typeof opt === "object" ? opt : {};
  const textOk = (w, max) => typeof w === "string" && w.trim().length >= 1 && w.trim().length <= max
    && ![...w].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127);
  if (typeof raum !== "string" || !raum.trim() || typeof mandantId !== "string" || !mandantId.trim()) {
    return { ok: false, grund: "betrieb" };
  }
  if (raum.startsWith("demo-")) return { ok: false, grund: "demo-kein-pilot" };
  if (dubletteGeklaert !== true) return { ok: false, grund: "dublette-ungeklaert" };
  if (einrichtungAbgeschlossen !== true) return { ok: false, grund: "einrichtung-offen" };
  if (!datumGueltig(seit)) return { ok: false, grund: "datum" };
  if (!textOk(von, 120) || !textOk(grund, 200)) return { ok: false, grund: "angaben" };
  const mitPilotTage = pilotTage !== undefined && pilotTage !== null;
  if (mitPilotTage && (!Number.isInteger(pilotTage) || pilotTage < 1 || pilotTage > 365)) {
    return { ok: false, grund: "pilot-tage-ungueltig" };
  }
  const effPilotTage = mitPilotTage ? pilotTage : PILOT_FREITAGE;
  const berechneVertragsbeginn = (startTag, tage) => {
    const standard = pilotVertragsbeginn(versionId, startTag);
    if (!standard || tage === PILOT_FREITAGE) return standard;
    const d = new Date(`${startTag}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + tage);
    return d.toISOString().slice(0, 10);
  };
  let vObj;
  try { vObj = preisversion(versionId); } catch { return { ok: false, grund: "preisversion" }; }
  const mitNummer = pilotNummer !== null && pilotNummer !== undefined;
  if (mitNummer && !pilotrabattZulaessig(pilotNummer, vObj)) {
    return { ok: false, grund: "pilotnummer-ungueltig" };
  }

  let pilotBudgetInitDaten = null;
  const ausfuehren = () => unterRaumsperre(raum, async () => {
    const gelesen = await bestandLesenStreng(store, raum);
    if (!gelesen || !gelesen.bestand || !Array.isArray(gelesen.bestand.mandanten)) {
      return { ok: false, grund: "bestand-nicht-lesbar" };
    }
    const idx = gelesen.bestand.mandanten.findIndex((x) => x && String(x.id) === String(mandantId));
    if (idx < 0) return { ok: false, grund: "mandant-fehlt" };
    const m = gelesen.bestand.mandanten[idx];
    if (m.demo === true) return { ok: false, grund: "demo-kein-pilot" };
    const pgAlt = m.preisgestaltung && typeof m.preisgestaltung === "object" && !Array.isArray(m.preisgestaltung)
      ? m.preisgestaltung : {};
    const histAlt = Array.isArray(pgAlt.pilotHistorie)
      ? pgAlt.pilotHistorie.filter((h) => h && typeof h === "object" && datumGueltig(h.seit))
      : [];
    if (pilotAktiv(m) || histAlt.length > 0) {
      const bestehendSeit = pilotAktiv(m) ? pgAlt.pilot.seit : [...histAlt].sort((a, b) => a.seit.localeCompare(b.seit)).at(-1).seit;
      const bestehendTage = pilotAktiv(m) && Number.isInteger(pgAlt.pilot.pilotTage)
        ? pgAlt.pilot.pilotTage : PILOT_FREITAGE;
      return {
        ok: true,
        bereitsGestartet: true,
        seit: bestehendSeit,
        pilotTage: bestehendTage,
        vertragsbeginn: berechneVertragsbeginn(bestehendSeit, bestehendTage),
        pilotNummer: pgAlt.pilotrabatt && Number.isInteger(pgAlt.pilotrabatt.nummer) ? pgAlt.pilotrabatt.nummer : null,
        zahlungsdatenPflicht: false,
        automatischeUmwandlung: false,
        doppelteRabattierung: false,
      };
    }
    if (mitNummer) {
      const raeume = [{ raum, mandanten: gelesen.bestand.mandanten }];
      try {
        const eintraege = await store.list({ prefix: "kern:" });
        for (const b of eintraege.blobs) {
          const raumP = b.key.slice("kern:".length);
          if (raumP === raum) continue;
          const gP = await bestandKernLesenStreng(store, raumP);
          if (!gP || !gP.bestand || !Array.isArray(gP.bestand.mandanten)) {
            return { ok: false, grund: "pilotnummern-nicht-pruefbar" };
          }
          raeume.push({ raum: raumP, mandanten: gP.bestand.mandanten });
        }
      } catch {
        return { ok: false, grund: "pilotnummern-nicht-pruefbar" };
      }
      const nummerBereitsVergeben = raeume.some((r) => r.mandanten.some((mm) => {
        if (r.raum === raum && mm && String(mm.id) === String(mandantId)) return false;
        const p = mm && typeof mm === "object" && mm.preisgestaltung && typeof mm.preisgestaltung === "object"
          ? mm.preisgestaltung.pilotrabatt : null;
        return Boolean(p && typeof p === "object" && Number.isInteger(p.nummer) && p.nummer === pilotNummer);
      }));
      if (nummerBereitsVergeben || pilotNummernDoppeltGlobal(raeume) !== null) {
        return { ok: false, grund: "pilotnummer-doppelt" };
      }
    }
    const vb = berechneVertragsbeginn(seit, effPilotTage);
    const pgMitPilot = pilotNachServerregel({
      ...pgAlt,
      pilot: { seit, von: von.trim(), grund: grund.trim() },
    }, pgAlt, seit);
    if (effPilotTage !== PILOT_FREITAGE && pgMitPilot.pilot && typeof pgMitPilot.pilot === "object") {
      pgMitPilot.pilot = { ...pgMitPilot.pilot, pilotTage: effPilotTage };
    }
    /* Bestehenden Pilotrabatt niemals überschreiben; keine Zahlungsdaten, keine automatische Umwandlung. */
    if (mitNummer && vb && !pgMitPilot.pilotrabatt) {
      pgMitPilot.pilotrabatt = { nummer: pilotNummer, seit: vb };
    }
    const neuMandanten = [...gelesen.bestand.mandanten];
    neuMandanten[idx] = { ...m, preisgestaltung: pgMitPilot };
    const neuBestand = { ...gelesen.bestand, mandanten: neuMandanten };
    await bestandSchreiben(store, raum, neuBestand, { durch });
    const endeDatum = new Date(`${seit}T00:00:00Z`);
    endeDatum.setUTCDate(endeDatum.getUTCDate() + Math.max(0, effPilotTage - 1));
    pilotBudgetInitDaten = {
      raum,
      mandantId: String(mandantId),
      unternehmensName: typeof m.name === "string" ? m.name : "",
      pilotEnde: endeDatum.toISOString().slice(0, 10),
    };
    return {
      ok: true,
      bereitsGestartet: false,
      seit,
      pilotTage: effPilotTage,
      vertragsbeginn: vb,
      pilotNummer: pgMitPilot.pilotrabatt && Number.isInteger(pgMitPilot.pilotrabatt.nummer) ? pgMitPilot.pilotrabatt.nummer : null,
      zahlungsdatenPflicht: false,
      automatischeUmwandlung: false,
      doppelteRabattierung: false,
    };
  });

  const ergebnis = await (mitNummer ? unterRaumsperre("@pilotnummern", ausfuehren) : ausfuehren());
  if (ergebnis && ergebnis.ok === true && ergebnis.bereitsGestartet === false && pilotBudgetInitDaten) {
    try {
      await pilotBudgetEinmaligInitialisieren(store, {
        raum: pilotBudgetInitDaten.raum,
        mandantId: pilotBudgetInitDaten.mandantId,
        unternehmensName: pilotBudgetInitDaten.unternehmensName,
        pilotNummer: ergebnis.pilotNummer,
        pilotBeginn: ergebnis.seit,
        pilotEnde: pilotBudgetInitDaten.pilotEnde,
        preisversion: versionId,
        vertragsfassung: null,
        kategorie: "pilot",
        demo: false,
        durch: von.trim(),
      });
    } catch {
      /* Nicht-fataler Schutz: Pilotstart bleibt erhalten; Budget-Initialisierung ist idempotent nachholbar. */
    }
  }
  return ergebnis;
}

/**
 * Führt nach Einrichtung die mehrattributige Dublettenprüfung (BE-25) durch und
 * startet den kostenlosen 60-Tage-Pilot (BE-22) nur bei geklärter Lage.
 *
 * - Demo-Räume erhalten niemals einen Piloten (`demo-kein-pilot`).
 * - Reine Namensgleichheit sperrt niemals (`dubletteGeklaert: true`).
 * - Bei glaubhaftem Treffer oder unlesbarer Ablage: fail-closed Prüffall
 *   (`status: "pruefung_offen"`, `dubletteGeklaert: false`, `autoAblehnung: false`).
 *
 * @param {any} store
 * @param {{
 *   raum: string, mandantId: string, unternehmensdaten?: Record<string, any>|null,
 *   name?: string, email?: string|null, demo?: boolean,
 *   einrichtungAbgeschlossen: boolean, von?: string, grund?: string,
 *   jetzt?: () => number, pilotNummer?: number|null, versionId?: string, durch?: string
 * }} opt
 */
export async function pilotStartNachPruefung(store, opt = {}) {
  const {
    raum,
    mandantId,
    unternehmensdaten = null,
    name = "",
    email = null,
    demo = false,
    einrichtungAbgeschlossen = false,
    von = "Pilotstart-Automatik",
    grund = "BE-22 Pilotstart nach Dublettenpruefung",
    jetzt = Date.now,
    pilotNummer = null,
    versionId = AKTUELLE_PREISVERSION,
    durch = "Pilotstart",
  } = opt && typeof opt === "object" ? opt : {};

  if (demo === true || (typeof raum === "string" && raum.startsWith("demo-"))) {
    return { ok: false, gestartet: false, dubletteGeklaert: false, grund: "demo-kein-pilot" };
  }
  if (einrichtungAbgeschlossen !== true) {
    return { ok: false, gestartet: false, dubletteGeklaert: false, grund: "einrichtung-offen" };
  }
  if (typeof raum !== "string" || !raum.trim() || typeof mandantId !== "string" || !mandantId.trim()) {
    return { ok: false, gestartet: false, dubletteGeklaert: false, grund: "betrieb" };
  }

  const jetztMs = typeof jetzt === "function" ? jetzt() : Number(jetzt) || Date.now();
  const seit = betriebstag(new Date(jetztMs));

  const offenFall = async (grundText, merkmalKlassen = [], kandidaten = []) => {
    const fallId = neueFallId();
    try {
      await fallSpeichern(store, {
        fallId,
        raum,
        mandantId,
        merkmalKlassen,
        kandidaten,
        grund: grundText,
        jetzt: () => jetztMs,
      });
    } catch { /* Fail-closed Rückgabe auch bei nicht schreibbarer Ablage */ }
    return {
      ok: true,
      gestartet: false,
      dubletteGeklaert: false,
      autoAblehnung: false,
      status: "pruefung_offen",
      grund: grundText,
      fallId,
    };
  };

  let eigenerMandant = null;
  try {
    const eigenGelesen = await bestandLesenStreng(store, raum);
    if (!eigenGelesen || !eigenGelesen.bestand || !Array.isArray(eigenGelesen.bestand.mandanten)) {
      return await offenFall("pruefung-nicht-pruefbar");
    }
    eigenerMandant = eigenGelesen.bestand.mandanten.find((x) => x && String(x.id) === String(mandantId)) || null;
  } catch {
    return await offenFall("pruefung-nicht-pruefbar");
  }
  if (!eigenerMandant) {
    return { ok: false, gestartet: false, dubletteGeklaert: false, grund: "mandant-fehlt" };
  }
  if (eigenerMandant.demo === true) {
    return { ok: false, gestartet: false, dubletteGeklaert: false, grund: "demo-kein-pilot" };
  }

  const eigenPilot = pilotHistorieAusMandant(eigenerMandant);
  if (eigenPilot.status !== "keiner") {
    const idemp = await pilotStartVerknuepfen(store, {
      raum, mandantId, seit, von, grund,
      dubletteGeklaert: true, einrichtungAbgeschlossen: true, pilotNummer, versionId, durch,
    });
    if (!idemp.ok) return { ok: false, gestartet: false, dubletteGeklaert: true, grund: idemp.grund };
    return { ...idemp, gestartet: false, dubletteGeklaert: true, autoAblehnung: false };
  }

  const meta = unternehmensdaten && typeof unternehmensdaten === "object" && !Array.isArray(unternehmensdaten)
    ? unternehmensdaten : {};
  const antrag = {
    raum,
    mandantId,
    name: name || eigenerMandant.name || "",
    email: email || eigenerMandant.kontakt || "",
    anschrift: meta.anschrift || eigenerMandant.anschrift || "",
    rechtsform: meta.rechtsform || "",
    ustId: meta.ustId || "",
    wirtschaftsIdNr: meta.wirtschaftsIdNr || meta.wirtschaftsId || "",
    steuernummer: meta.steuernummer || "",
    handelsregister: meta.handelsregister || "",
  };

  let ergebnis;
  try {
    const kernListe = await store.list({ prefix: "kern:" });
    const kernKandidaten = [];
    for (const b of kernListe.blobs || []) {
      const raumP = b.key.slice("kern:".length);
      const gP = await bestandKernLesenStreng(store, raumP);
      if (!gP || !gP.bestand || !Array.isArray(gP.bestand.mandanten)) {
        return await offenFall("pruefung-nicht-pruefbar");
      }
      kernKandidaten.push(...kandidatenAusKern(raumP, gP.bestand));
    }
    const merkmalKandidaten = await merkmaleLaden(store);
    const prKern = dublettenPruefen(antrag, kernKandidaten);
    const prHash = merkmalKandidaten.length
      ? dublettenPruefen(antrag, merkmalKandidaten)
      : { verdacht: false, stufe: "keiner", treffer: [] };

    const zusammen = new Map();
    for (const t of [...prKern.treffer, ...prHash.treffer]) {
      const key = `${t.raum || ""}:${t.mandantId || ""}`;
      const alt = zusammen.get(key);
      if (!alt) {
        zusammen.set(key, { ...t, merkmalKlassen: [...t.merkmalKlassen] });
      } else {
        const klassen = [...new Set([...alt.merkmalKlassen, ...t.merkmalKlassen])];
        const stufe = alt.stufe === "pruefen" || t.stufe === "pruefen" ? "pruefen" : "hinweis";
        const pilotHistorie = alt.pilotHistorie && alt.pilotHistorie.status !== "keiner"
          ? alt.pilotHistorie : t.pilotHistorie;
        zusammen.set(key, { ...alt, merkmalKlassen: klassen, stark: alt.stark || t.stark, stufe, pilotHistorie });
      }
    }
    const treffer = [...zusammen.values()];
    const verdacht = treffer.some((t) => t.stufe === "pruefen");
    const hinweis = !verdacht && treffer.some((t) => t.stufe === "hinweis");
    ergebnis = {
      verdacht,
      stufe: verdacht ? "pruefen" : (hinweis ? "hinweis" : "keiner"),
      treffer,
    };
  } catch {
    return await offenFall("pruefung-nicht-pruefbar");
  }

  if (ergebnis.verdacht) {
    const klassen = [...new Set(ergebnis.treffer.filter((t) => t.stufe === "pruefen").flatMap((t) => t.merkmalKlassen))];
    return await offenFall("verdacht", klassen, ergebnis.treffer.filter((t) => t.stufe === "pruefen"));
  }

  try {
    await merkmaleSpeichern(store, {
      raum,
      mandantId,
      antrag,
      pilotStatus: "aktiv",
      pilotSeit: seit,
      pilotBis: null,
      jetzt: () => jetztMs,
    });
  } catch {
    return await offenFall("pruefung-nicht-pruefbar");
  }

  const ps = await pilotStartVerknuepfen(store, {
    raum,
    mandantId,
    seit,
    von,
    grund,
    dubletteGeklaert: true,
    einrichtungAbgeschlossen: true,
    pilotNummer,
    versionId,
    durch,
  });
  if (!ps.ok) {
    return { ok: false, gestartet: false, dubletteGeklaert: true, autoAblehnung: false, grund: ps.grund };
  }
  return {
    ...ps,
    gestartet: ps.bereitsGestartet !== true,
    dubletteGeklaert: true,
    stufe: ergebnis.stufe,
    autoAblehnung: false,
  };
}

/**
 * Gibt dem Account seinen einen kostenlosen Testbetrieb.
 *
 * Kein HTTP, keine Bremse, keine Sitzung: Die Ebene darüber muss bremsen
 * (je Herkunft und je Account) und nachweisen, dass der Aufruf wirklich von
 * diesem Menschen kommt. Ohne beides darf dieser Vorgang nicht öffentlich
 * erreichbar sein.
 *
 * `ersteinrichtung: true` (OPT-1): zusätzlich ein Ersteinrichtungscode für
 * die Leitungsperson; das Ergebnis trägt dann `ersteinrichtung: {code, bis}`.
 * Der Aufrufer zeigt den Code genau einmal an und verschickt ihn nicht.
 *
 * @param {object} store      Ablage „centric"
 * @param {object} sitzungen  Ablage „centric-sitzungen" — nur für ein Rollback
 * `branche` (B1, Demo-Registrierung): die gewählte Branche; nur eine bekannte Kennung gilt, sonst „sonstige“ wie bisher.
 * Das Ergebnis trägt `demo: true`, wenn die Zustimmung des Kontos den Demo-Stand betraf (einwilligung.mjs).
 *
 * @param {{accountId?: unknown, jetzt?: () => number, ersteinrichtung?: boolean, branche?: unknown, kiBereinigen?: (raum: string) => Promise<any>, pilotStart?: { von: string, grund: string, dubletteGeklaert: boolean, pilotNummer?: number|null, versionId?: string }|null}} [o]
 * @returns {Promise<{ok: boolean, grund?: string, raum?: string,
 *   mitgliedschaft?: object, person?: string, wiederaufgenommen?: boolean,
 *   rollback?: string, ersteinrichtung?: {code: string, bis: string}, demo?: boolean, branche?: string, pilotStart?: any}>}
 */
export async function testbetriebFuerAccountAnlegen(store, sitzungen,
  { accountId, jetzt = Date.now, ersteinrichtung = false, branche = undefined, kiBereinigen = undefined, pilotStart = null } = {}) {
  if (!accountId || typeof accountId !== "string") return { ok: false, grund: "konto" };

  /* Vor der Reihe: Wer offensichtlich nicht berechtigt ist, wartet nicht
     erst auf andere. Innerhalb der Reihe wird erneut geprüft — dazwischen
     kann sich alles geändert haben. */
  const vorab = await accountLesenPerId(store, accountId);
  if (!vorab) return { ok: false, grund: "konto" };
  const erlaubt = testbetriebOffen(vorab);
  if (!erlaubt.ok) return { ok: false, grund: erlaubt.grund };

  return nacheinander(`prov:${accountId}`, async () => {
    const konto = await accountLesenPerId(store, accountId);
    if (!konto) return { ok: false, grund: "konto" };
    const nochOffen = testbetriebOffen(konto);
    if (!nochOffen.ok) return { ok: false, grund: nochOffen.grund };

    /* Das Profil ist die Quelle für Betriebsname und Leitungsperson. Die
       Prüfung ist dieselbe wie bei der Registrierung — keine zweite. */
    const gepruef = profilPruefen(konto.profil);
    if (!gepruef.ok) return { ok: false, grund: `profil:${gepruef.grund}` };
    const profil = gepruef.profil;
    const wahl = typeof branche === "string" && BRANCHEN.some((b) => b.id === branche) ? branche : "sonstige";
    const demo = !!(konto.einwilligung && istDemoStand(konto.einwilligung.stand));
    if (pilotStart !== null && pilotStart !== undefined) {
      if (!pilotStart || typeof pilotStart !== "object" || Array.isArray(pilotStart)) {
        return { ok: false, grund: "pilot-angaben" };
      }
      if (demo) return { ok: false, grund: "demo-kein-pilot" };
      if (pilotStart.dubletteGeklaert !== true) return { ok: false, grund: "dublette-ungeklaert" };
    }

    /* Ein begonnener Vorgang? Dann diesen zu Ende bringen, nicht einen
       zweiten anfangen. */
    if (konto.testbetriebRaum) {
      const wieder = await wiederaufnehmen(store, sitzungen, konto, { ersteinrichtung, jetzt, kiBereinigen, pilotStart });
      if (wieder) return wieder;
    }

    /* W6e: ein Anspruch je Anspruchsadresse und die Tagesgrenze — vor allem anderen, was schreibt. */
    const reserviert = await anspruchReservieren(store, konto, jetzt);
    if (!reserviert.ok) return reserviert;

    /* Die Kennung entsteht hier, damit sie vermerkt werden kann, bevor
       irgendetwas geschrieben ist. */
    const raum = raumKennung(profil.betriebsname);
    if (await raumBelegt(store, raum)) return { ok: false, grund: "belegt" };

    /* Der Vermerk der Absicht. Ab jetzt ist jeder Abbruch auflösbar. */
    const vermerkt = await accountAendern(store, konto.id, { testbetriebRaum: raum })
      .catch((e) => ({ ok: false, grund: textVon(e) }));
    if (!vermerkt.ok) return { ok: false, grund: `vermerk: ${grundVon(vermerkt)}` };

    /* Raum, Betrieb und Leitungsperson in einem Schreibvorgang. Branche und
       Bundesland kennt eine Registrierung nicht — der Betrieb startet mit
       denselben Vorgaben, die der Legacy-Weg bei fehlenden Angaben nimmt
       („sonstige", Hessen), und die Leitung ändert beides selbst. */
    let erstellt;
    try {
      erstellt = await testbetriebAnlegen(store, {
        name: profil.betriebsname, branche: wahl, email: null, land: null,
        raum, durch: "Selbstregistrierung", jetzt,
        personenBauen: (m) => [leitungsperson(profil, m.einheiten[0].id)],
      });
    } catch (e) {
      erstellt = { ok: false, grund: `bestand: ${textVon(e)}` };
    }
    if (!erstellt.ok) {
      /* Der Bestand kann halb geschrieben sein — abräumen und den Vermerk
         nur dann lösen, wenn wirklich nichts mehr steht. */
      const weg = await zurueckrollen(store, sitzungen, konto.id, raum, { kiBereinigen });
      return { ok: false, grund: erstellt.grund || "bestand",
        ...(weg.ok ? {} : { rollback: weg.grund }) };
    }

    const person = erstellt.personen[0];

    /* Die Mitgliedschaft — über accounts.mjs, nicht über eine zweite
       Implementierung. Sie legt auch den Raumindex an. */
    const mit = await mitgliedschaftAnlegen(store, {
      accountId: konto.id,
      raum,
      betrieb: erstellt.betrieb,
      mandantId: erstellt.mandantId,
      person: person.id,
      rolle: "leitung",
      einheit: null,
      status: "aktiv",
    }).catch((e) => ({ ok: false, grund: textVon(e) }));

    if (!mit.ok) {
      const weg = await zurueckrollen(store, sitzungen, konto.id, raum, { kiBereinigen });
      return { ok: false, grund: `mitgliedschaft: ${grundVon(mit)}`,
        ...(weg.ok ? {} : { rollback: weg.grund }) };
    }

    /* Beide Seiten müssen stehen, bevor der Anspruch verfällt. Gelesen wird
       nach, statt auf das Ergebnis zu vertrauen: Der Index ist ein zweiter
       Schreibvorgang. */
    const nachgelesen = await mitgliedschaftLesen(store, konto.id, raum);
    const index = await store.get(raummitgliedSchluessel(raum, konto.id), { type: "json" })
      .catch(() => null);
    if (!nachgelesen || !index) {
      const weg = await zurueckrollen(store, sitzungen, konto.id, raum, { kiBereinigen });
      return { ok: false, grund: "mitgliedschaft-unvollstaendig",
        ...(weg.ok ? {} : { rollback: weg.grund }) };
    }

    /* OPT-1 (auf Wunsch des Aufrufers): ein Ersteinrichtungscode für die
       Leitungsperson — einmal im Klartext im Ergebnis, befristet, nur für die
       Einrichtung des zweiten Faktors (zugangscode-ersteinrichtung.mjs). Er
       gehört zum Vorgang: Scheitert er, wird alles zurückgenommen und der
       Anspruch bleibt offen. Verschickt wird hier nichts. */
    let ersteinrichtungCode = null;
    if (ersteinrichtung === true) {
      /** @type {{ok: boolean, grund?: string, code?: string, bis?: string}} */
      const ec = await ersteinrichtungscodeAnlegen(store, {
        raum, mandantId: erstellt.mandantId, betrieb: erstellt.betrieb, person: person.id,
        name: profil.betriebsname, laeuftAb: erstellt.laeuftAb, jetzt,
        /* OPT-1-F: an genau dieses Konto gebunden — der Code richtet nur dessen Faktor ein. */
        accountId: konto.id,
      }).catch((e) => ({ ok: false, grund: textVon(e) }));
      if (!ec.ok || !ec.code) {
        const weg = await zurueckrollen(store, sitzungen, konto.id, raum, { kiBereinigen });
        return { ok: false, grund: `ersteinrichtung: ${grundVon(ec)}`,
          ...(weg.ok ? {} : { rollback: weg.grund }) };
      }
      ersteinrichtungCode = { code: ec.code, bis: ec.bis };
    }

    /* Der letzte Schritt: Der kostenlose Testbetrieb ist verbraucht. Erst
       jetzt — vorher wäre ein abgebrochener Vorgang ein verlorener
       Anspruch. */
    const verbraucht = await testbetriebVerbrauchen(store, konto.id)
      .catch((e) => ({ ok: false, grund: textVon(e) }));
    if (!verbraucht.ok) {
      /* Raum, Person und Mitgliedschaft stehen, der Verbrauch nicht. Alles
         zurück: Dann bleibt der Anspruch offen und ein späterer Versuch
         beginnt sauber. Bleibt der Raum stehen, sagt das Ergebnis es — und
         der Vermerk bleibt, damit der nächste Versuch ihn wiederfindet und
         nicht einen zweiten Raum anlegt. */
      const weg = await zurueckrollen(store, sitzungen, konto.id, raum, { kiBereinigen });
      return { ok: false, grund: `verbrauch: ${grundVon(verbraucht)}`,
        ...(weg.ok ? {} : { rollback: weg.grund }) };
    }

    let pilotStartErgebnis = null;
    if (pilotStart) {
      pilotStartErgebnis = await pilotStartVerknuepfen(store, {
        raum,
        mandantId: erstellt.mandantId,
        seit: betriebstag(new Date(jetzt())),
        von: pilotStart.von,
        grund: pilotStart.grund,
        dubletteGeklaert: pilotStart.dubletteGeklaert,
        einrichtungAbgeschlossen: true,
        pilotNummer: pilotStart.pilotNummer ?? null,
        versionId: pilotStart.versionId || AKTUELLE_PREISVERSION,
        durch: "Selbstregistrierung",
      });
      if (!pilotStartErgebnis || pilotStartErgebnis.ok !== true) {
        return { ok: false, grund: `pilotStart:${grundVon(pilotStartErgebnis) || "fehler"}`, raum,
          mitgliedschaft: nachgelesen, person: person.id,
          mandantId: erstellt.mandantId, betrieb: erstellt.betrieb,
          laeuftAb: erstellt.laeuftAb, branche: wahl,
          ...(demo ? { demo: true } : {}),
          ...(ersteinrichtungCode ? { ersteinrichtung: ersteinrichtungCode } : {}),
          pilotStart: pilotStartErgebnis };
      }
    }

    return { ok: true, raum, mitgliedschaft: nachgelesen, person: person.id,
      mandantId: erstellt.mandantId, betrieb: erstellt.betrieb,
      laeuftAb: erstellt.laeuftAb, branche: wahl,
      ...(demo ? { demo: true } : {}),
      ...(ersteinrichtungCode ? { ersteinrichtung: ersteinrichtungCode } : {}),
      ...(pilotStartErgebnis ? { pilotStart: pilotStartErgebnis } : {}) };
  });
}

/**
 * Bringt einen begonnenen Vorgang zu Ende — oder räumt ihn ab.
 * @returns {Promise<object|null>} ein Ergebnis, oder null für „neu beginnen"
 */
async function wiederaufnehmen(store, sitzungen, konto, { ersteinrichtung = false, jetzt = Date.now, kiBereinigen = undefined, pilotStart = null } = {}) {
  const raum = konto.testbetriebRaum;
  /* Nur ein Raum, den es wirklich nicht gibt, wird abgeräumt. Ein
     vorübergehender Lesefehler hätte sonst den Vermerk gelöscht und einen
     zweiten Testbetrieb angelegt (bestand.mjs, voruebergehend). */
  const gelesen = await bestandLesen(store, raum).catch((e) => { if (voruebergehend(e)) throw e; return null; });
  if (!gelesen) {
    /* Der Raum ist nicht (mehr) da: Der Vermerk ist eine Absicht, die nie
       Wirklichkeit wurde. Abräumen und neu beginnen. */
    await accountAendern(store, konto.id, { testbetriebRaum: null });
    return null;
  }
  const m = await mitgliedschaftLesen(store, konto.id, raum);
  const index = await store.get(raummitgliedSchluessel(raum, konto.id), { type: "json" })
    .catch(() => null);
  const mandant = m ? gelesen.bestand.mandanten[m.betrieb] : null;
  const mandantPasst = !!(m && mandant && mandant.id === m.mandantId);
  const person = mandantPasst && m.person
    ? mandant.personen?.some((p) => p && String(p.id) === String(m.person))
    : false;

  if (m && index && mandantPasst && person) {
    const laeuftAb = typeof mandant.laeuftAb === "string" && Number.isFinite(Date.parse(mandant.laeuftAb))
      ? mandant.laeuftAb : undefined;
    const branche = typeof mandant.branche === "string" && BRANCHEN.some((b) => b.id === mandant.branche)
      ? mandant.branche : undefined;
    /* OPT-1-F (Review #166, Blocker 3): Verlangt der Aufrufer die Ersteinrichtung, liefert auch ein
       wiederaufgenommener Vorgang den an dieses Konto gebundenen Code — sonst bliebe die Leitung unter Pflicht
       ausgesperrt. Er entsteht vor dem Verbrauch des Anspruchs; scheitert er, bleibt alles, wie es war. */
    let ersteinrichtungCode = null;
    if (ersteinrichtung === true) {
      /** @type {{ok: boolean, grund?: string, code?: string, bis?: string}} */
      const ec = await ersteinrichtungscodeAnlegen(store, {
        raum, mandantId: String(m.mandantId), betrieb: m.betrieb, person: String(m.person),
        name: mandant.name || raum, ...(laeuftAb ? { laeuftAb } : {}), jetzt, accountId: konto.id,
      }).catch((e) => ({ ok: false, grund: textVon(e) }));
      if (!ec.ok || !ec.code) return { ok: false, grund: `ersteinrichtung: ${grundVon(ec)}` };
      ersteinrichtungCode = { code: ec.code, bis: ec.bis };
    }
    /* Alles da, nur der Verbrauch fehlt: nachziehen. */
    const verbraucht = await testbetriebVerbrauchen(store, konto.id);
    if (!verbraucht.ok) return { ok: false, grund: `verbrauch: ${grundVon(verbraucht)}` };
    let pilotStartErgebnis = null;
    if (pilotStart) {
      pilotStartErgebnis = await pilotStartVerknuepfen(store, {
        raum,
        mandantId: String(m.mandantId),
        seit: betriebstag(new Date(jetzt())),
        von: pilotStart.von,
        grund: pilotStart.grund,
        dubletteGeklaert: pilotStart.dubletteGeklaert,
        einrichtungAbgeschlossen: true,
        pilotNummer: pilotStart.pilotNummer ?? null,
        versionId: pilotStart.versionId || AKTUELLE_PREISVERSION,
        durch: "Selbstregistrierung",
      });
      if (!pilotStartErgebnis || pilotStartErgebnis.ok !== true) {
        return { ok: false, grund: `pilotStart:${grundVon(pilotStartErgebnis) || "fehler"}`, raum,
          mitgliedschaft: m, person: m.person, wiederaufgenommen: true,
          ...(laeuftAb ? { laeuftAb } : {}),
          ...(branche ? { branche } : {}),
          ...(ersteinrichtungCode ? { ersteinrichtung: ersteinrichtungCode } : {}),
          pilotStart: pilotStartErgebnis };
      }
    }
    return { ok: true, raum, mitgliedschaft: m, person: m.person, wiederaufgenommen: true,
      ...(laeuftAb ? { laeuftAb } : {}),
      ...(branche ? { branche } : {}),
      ...(ersteinrichtungCode ? { ersteinrichtung: ersteinrichtungCode } : {}),
      ...(pilotStartErgebnis ? { pilotStart: pilotStartErgebnis } : {}) };
  }

  /* Etwas fehlt: Der Raum wird abgeräumt, der Anspruch bleibt offen. */
  const weg = await zurueckrollen(store, sitzungen, konto.id, raum, { kiBereinigen });
  return { ok: false, grund: "vorgang-unvollstaendig",
    ...(weg.ok ? {} : { rollback: weg.grund }) };
}
