/* ==========================================================================
   ACCOUNTS UND MITGLIEDSCHAFTEN

   Drei Begriffe, die auseinanderzuhalten sind — und deren Vermischung der
   teuerste Fehler wäre, den dieses Modul machen könnte:

     ACCOUNT        die Identität eines Menschen. Eine E-Mail, ein Passwort,
                    ein Verifizierungsstand. Kennt keinen Betrieb, keine
                    Rolle, keine Schicht.

     MITGLIEDSCHAFT die Berechtigung in genau EINEM betrieblichen Kontext.
                    Sie trägt die Rolle. Ein Account kann mehrere haben.

     PERSON         der fachliche Mitarbeiterdatensatz im Betrieb, mit
                    Qualifikationen, Arbeitszeit und Abwesenheiten. Liegt
                    im Bestand, nicht hier. Die Mitgliedschaft verweist
                    darauf mit einer Kennung, kopiert aber nichts.

   Daraus folgt die Regel, die dieses Modul durchsetzt: **Ein Account hat
   keine Rolle.** Wer „Leitung" ist, ist es in einem Raum — und im nächsten
   ist dieselbe Person Beschäftigte. Gäbe es `account.rolle`, wäre aus einer
   Leitungsrolle in Betrieb A irgendwann ein Recht in Betrieb B; genau das
   ist der Fehler, den die Rechtearchitektur an anderer Stelle schon einmal
   gekostet hat (siehe `wirksameRolle` in rechte.mjs).

   ---------------------------------------------------------------------------
   Was dieses Modul NICHT tut

   Es kennt keinen Endpunkt, keine Anfrage, keine Sitzung und keine Bremse.
   Es legt nichts an, was ein Aufrufer nicht ausdrücklich verlangt, und es
   entscheidet nicht, wer etwas darf — das gehört in die Ebene darüber,
   zusammen mit Bremse, Herkunftsprüfung und Protokoll.

   ---------------------------------------------------------------------------
   Speicherschlüssel

     account:<hash(emailNorm)>        der Datensatz. Quelle der Wahrheit.
     kontoId:<accountId>              Rückweg von der stabilen Kennung.
                                      Nur ein Zeiger, keine Kopie.
     mitglied:<accountId>:<raum>      die Mitgliedschaft. Quelle der Wahrheit.
     raummitglied:<raum>:<accountId>  Rückweg „wer gehört zu diesem Raum".
                                      Nur ein Zeiger, keine Kopie.

   Ein Schlüssel je Objekt, kein Sammelblob — dieselbe Überlegung wie in
   konten.mjs: Die Ablage kennt kein bedingtes Schreiben, also würden zwei
   gleichzeitige Schreibvorgänge auf einen Sammelblob einander überschreiben.

   Die Adresse steht nie im Klartext in einem Schlüssel. Gehasht wird mit
   dem Pfeffer aus der Umgebung (codes.mjs), nicht mit einem nackten
   SHA-256: Ein Verzeichnis voller ungesalzener Adress-Prüfsummen wäre mit
   einer Wortliste in Minuten aufgelöst — Adressen sind kein Geheimnis,
   aber die Liste, wer Kunde ist, ist eine Auskunft.
   ========================================================================== */

import { createHmac, randomBytes } from "node:crypto";
import { mailNormieren, mailBrauchbar, hatSteuerzeichen } from "./adressen.mjs";
import { neuHash, altHash } from "./codes.mjs";
import { pfefferAltFuerLesen } from "./pfeffer-pruefen.mjs";
import { RANG } from "./rollenvergabe.mjs";
import { accountFeedsWiderrufen, herkunftsloseFeedsWiderrufen } from "./feedwiderruf.mjs";
import { schluesselDesKontos, schluesselWiderrufenWenn } from "./sicherungsschluessel.mjs";
import { vorgang } from "./schreibhalt.mjs";
import { kontoSperreVermerken, mitgliedEntzugVermerken, passwortAbloesungVermerken, passwortAbloesungVormerken,
  vormerkVerwerfen } from "./kontowiderrufbuch.mjs";

/** Sicherungsschlüssel eines Kontos endgültig widerrufen (SI-P1). Ein Fehler lässt den Anlass nicht scheitern: Die
    Prüfung beim Gebrauch widerruft ohnehin. Das Ergebnis steht in der Antwort, damit ein Fehler nicht unsichtbar bleibt. */
async function schluesselDesKontosWiderrufen(accountId, grund, raum = null) {
  try {
    const kontoGleich = schluesselDesKontos(accountId);
    return await schluesselWiderrufenWenn((sk) => kontoGleich(sk) && (raum === null || sk.bestand === raum), grund);
  } catch { return { widerrufen: 0, fehler: 1 }; }
}

/* --------------------------------------------------------------------------
   SCHLÜSSEL
   -------------------------------------------------------------------------- */

const ACCOUNT = "account:";
const KONTO_ID = "kontoId:";
const MITGLIED = "mitglied:";
const RAUMMITGLIED = "raummitglied:";
/* Der Generationsanker einer Account-Raum-Beziehung. Eigener Schlüssel,
   nicht Teil der Mitgliedschaft: Er muss sie überleben. Der Doppelpunkt
   gehört dazu — „mitgliedlauf:" und „mitglied:" sind zwei Namensräume, und
   ein Lauf über „mitglied" ohne Doppelpunkt träfe beide. */
const MITGLIEDLAUF = "mitgliedlauf:";

/** Der Schlüssel einer Adresse — mit Pfeffer, wo einer da ist. */
export const accountSchluessel = (email) => {
  const m = mailNormieren(email);
  return ACCOUNT + (neuHash(m) || altHash(m));
};

export const kontoIdSchluessel = (accountId) => KONTO_ID + String(accountId);
export const mitgliedSchluessel = (accountId, raum) =>
  `${MITGLIED}${accountId}:${raum}`;
export const raummitgliedSchluessel = (raum, accountId) =>
  `${RAUMMITGLIED}${raum}:${accountId}`;
export const mitgliedlaufSchluessel = (accountId, raum) =>
  `${MITGLIEDLAUF}${accountId}:${raum}`;

/* --------------------------------------------------------------------------
   EINE REIHE JE SCHLÜSSEL

   Die Ablage kennt kein „anlegen, falls noch nicht vorhanden". Zwei
   gleichzeitige Registrierungen derselben Adresse lesen also beide „kein
   Account" und schreiben beide — der zweite überschreibt den ersten, und
   ein Mensch verliert sein Konto, ohne dass es auffällt.

   Innerhalb eines Prozesses ist JavaScript einfädig, und der Server läuft
   als genau ein Node-Prozess je Container. Eine Reihe je Schlüssel macht
   aus gleichzeitigen Versuchen aufeinanderfolgende: Der Zweite sieht, was
   der Erste angelegt hat, und wird abgewiesen. Dieselbe Antwort und
   dieselbe Grenze wie bei der Bremse (schutz.mjs) und beim Einlösen von
   Token (token.mjs).

   Serialisiert wird nur, was denselben Schlüssel betrifft — zwei
   verschiedene Adressen warten nicht aufeinander.

   Wer eines Tages mehrere Instanzen fährt, braucht dafür bedingtes
   Schreiben in der Ablage. Diese Reihe ist die Untergrenze, nicht das
   Ziel. (Die gleichlautende Hilfe steht auch in token.mjs; beide gehören
   zusammengelegt, sobald eine dritte Stelle sie braucht.)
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

/* --------------------------------------------------------------------------
   WERTE UND ZUSTÄNDE
   -------------------------------------------------------------------------- */

export const ACCOUNT_STATUS = ["eingeladen", "aktiv", "gesperrt"];
export const MITGLIED_STATUS = ["eingeladen", "aktiv", "entzogen"];
/* Die Zwecke, für die ein Account Laufnummern führt — dieselbe Liste wie in
   token.mjs, hier als eigene Konstante, weil dieses Modul die Nummern
   speichert und token.mjs sie nur liest. „einrichten" gehört dazu, seit der
   Nachweis für das erste Passwort ein eigener Vorgang ist: Eine zweite
   Adressbestätigung soll den älteren Nachweis entwerten. */
export const TOKEN_ZWECKE = ["einladung", "verifizierung", "zuruecksetzen", "einrichten"];

/**
 * Welche Rollen eine Mitgliedschaft tragen darf: die Rollen im Betrieb,
 * ohne den Betreiber. Die Liste kommt aus RANG (rollenvergabe.mjs) und
 * wird hier nicht zum zweiten Mal geschrieben — eine eigene Liste würde
 * beim nächsten Rollenumbau auseinanderlaufen.
 */
export const MITGLIED_ROLLEN = Object.keys(RANG).filter((r) => r !== "betreiber");

const jetztISO = () => new Date().toISOString();

/** Eine neue, stabile Kennung. 16 Zufallsbytes, kein Bezug zu Adresse,
    Person, Raum oder Name — sie soll einen Adresswechsel überleben. */
export const neueAccountId = () => `a_${randomBytes(16).toString("base64url")}`;

/* Ein Raumname wie in daten.mjs. Demoräume sind ausgeschlossen: Der
   Demozugang braucht keinen Account und darf keinen bekommen — eine
   Mitgliedschaft in `demo-*` wäre ein persönliches Konto in einem Raum,
   den jede Besucherin ohne Code öffnet. */
const RAUM_FORM = /^[a-z0-9][a-z0-9_-]{2,79}$/i;
const DEMO = /^demo-/i;

/* --------------------------------------------------------------------------
   DER SELBSTBEDIENUNGSWEG

   Zwei Felder am Account, und beide beantworten genau eine Frage:

     testbetriebOffenSeit     Läuft für diesen Menschen gerade ein
                              Neukundenvorgang, aus dem ein Testbetrieb
                              entstehen darf? Gesetzt allein beim
                              Selbsteintritt, verbraucht mit der
                              Provisionierung.

     testbetriebVerbrauchtAm  Hat dieser Account seinen einen kostenlosen
                              Testbetrieb schon gehabt? Einmal gesetzt,
                              bleibt es gesetzt — für immer.

   Warum nicht „hat keine Mitgliedschaft"

   Weil eine Mitgliedschaft verschwindet. Ein Testbetrieb läuft dreißig
   Tage, wird neunzig Tage aufbewahrt und dann gelöscht — mit ihm die
   Mitgliedschaft und ihr Grabstein (raumloeschung.mjs). Der Account sähe
   danach aus wie neu und bekäme alle hundertzwanzig Tage einen weiteren
   kostenlosen Betrieb. Umgekehrt hätte jemand, der zuerst in einen fremden
   Betrieb eingeladen wurde, nie einen eigenen Anspruch. Der Verbrauch
   gehört deshalb an den Account und nicht an das, was aus ihm folgte.

   Warum kein Herkunftsfeld

   „Kam aus einer Einladung" wäre eine Sperre auf Lebenszeit, und das ist
   fachlich falsch: Wer heute als Beschäftigte eingeladen wird, kann morgen
   ihren eigenen Betrieb führen wollen. Was zählt, ist nicht die Herkunft,
   sondern ob der Anspruch verbraucht ist — und ob gerade ein legitimer
   Vorgang läuft.

   Die vier unterscheidbaren Lagen, ganz ohne Mitgliedschaften:

     offen = null,  verbraucht = null   kein Vorgang. Ein historischer oder
                                        eingeladener Account. NICHT
                                        berechtigt.
     offen = Zeit,  verbraucht = null   Neukundenvorgang läuft.
     offen = null,  verbraucht = Zeit   verbraucht. Nie wieder.
     offen = Zeit,  verbraucht = Zeit   darf nicht entstehen; wird wie
                                        verbraucht behandelt. Im Zweifel
                                        kein Betrieb.

   Kein Ablauf am offenen Vorgang: Solange nichts provisioniert ist,
   entstehen keine Kosten, und eine Frist würde nur den aussperren, der
   seine Post erst nächste Woche liest.
   -------------------------------------------------------------------------- */

/** Ein Zeitpunkt oder null — alte Datensätze kennen die Felder nicht. */
const zeitOderNull = (w) => (typeof w === "string" && w ? w : null);

/* Registrierungsdaten: was ein Mensch beim Selbsteintritt über sich und
   seinen Betrieb angibt. Grenzen wie im bestehenden Selbststart (3–80 für
   den Betriebsnamen, starten.mjs); Namen dürfen kürzer sein, denn es gibt
   Menschen mit einem Buchstaben als Vornamen.

   Unicode bleibt erlaubt — eine Namensliste aus A–Z hätte den halben
   Kundenkreis ausgeschlossen. Verboten sind nur Steuer- und
   Zeilenumbruchzeichen: Sie stehen später in einer Mail, in einem Betrieb
   und auf einem Dienstplan, und ein Zeilenumbruch im Betriebsnamen zerlegt
   jede dieser Ausgaben. Gezählt wird in Zeichen, nicht in Bytes. */
const NAME_MAX = 80;
const BETRIEB_MIN = 3;
/* Steuer-, Bidi- und unsichtbare Formatierungszeichen werden zentral in
   adressen.mjs (hatSteuerzeichen) geprüft. */
const laenge = (s) => [...s].length;

/**
 * Prüft und putzt ein Registrierungsprofil. Getrimmt wird hier — anders als
 * beim Passwort, wo ein Leerzeichen zum Geheimnis gehört: Ein Name mit
 * Leerzeichen am Rand ist ein Tippfehler, kein Name.
 *
 * @param {unknown} profil
 * @returns {{ok: boolean, profil?: object, grund?: string}}
 */
export function profilPruefen(profil) {
  if (!profil || typeof profil !== "object") return { ok: false, grund: "profil" };
  const aus = {};
  for (const feld of ["vorname", "nachname", "betriebsname"]) {
    const roh = profil[feld];
    if (typeof roh !== "string") return { ok: false, grund: feld };
    const wert = roh.trim();
    const mindest = feld === "betriebsname" ? BETRIEB_MIN : 1;
    if (laenge(wert) < mindest || laenge(wert) > NAME_MAX) return { ok: false, grund: feld };
    if (hatSteuerzeichen(wert)) return { ok: false, grund: feld };
    aus[feld] = wert;
  }
  return { ok: true, profil: aus };
}

/**
 * Darf aus diesem Account gerade ein kostenloser Testbetrieb entstehen?
 *
 * Reine Funktion über den Datensatz, damit jeder Aufrufer dieselbe Antwort
 * bekommt. Sie entscheidet keine betriebliche Rolle und kennt keinen Raum —
 * nur, ob der Anspruch offen ist.
 *
 * @param {object} konto
 * @returns {{ok: boolean, grund: string}}
 */
export function testbetriebOffen(konto) {
  if (!konto || typeof konto !== "object") return { ok: false, grund: "unbekannt" };
  if (zeitOderNull(konto.testbetriebVerbrauchtAm)) return { ok: false, grund: "verbraucht" };
  if (!zeitOderNull(konto.testbetriebOffenSeit)) return { ok: false, grund: "kein-vorgang" };
  if (konto.status !== "aktiv") return { ok: false, grund: "nicht-aktiv" };
  if (!zeitOderNull(konto.emailVerifiziertAm)) return { ok: false, grund: "unbestaetigt" };
  if (!konto.passwort) return { ok: false, grund: "ohne-passwort" };
  return { ok: true, grund: "offen" };
}

/** Ist das ein Raum, in dem eine Mitgliedschaft bestehen darf? */
export function raumErlaubt(raum) {
  if (typeof raum !== "string" || !RAUM_FORM.test(raum)) return false;
  return !DEMO.test(raum);
}

/** Ein Fehler, der nicht vom Aufrufer kommt, sondern von der Ablage. */
class AblageFehler extends Error {
  constructor(text, ursache) {
    super(text);
    this.name = "AblageFehler";
    this.ursache = ursache;
  }
}

/* --------------------------------------------------------------------------
   ACCOUNT ANLEGEN
   -------------------------------------------------------------------------- */

/**
 * Legt einen Account an. Gibt `{ ok: true, account }` zurück oder
 * `{ ok: false, grund }` — „grund" ist für das Protokoll, nicht für eine
 * Antwort nach außen: Ob eine Adresse belegt ist, darf ein Endpunkt nicht
 * verraten.
 *
 * Ohne Passwort und ohne Bestätigung ist der Account „eingeladen": Er
 * existiert, aber niemand kann sich damit anmelden. Das ist der Zustand,
 * in dem eine Einladung wartet.
 *
 * @param {object} store
 * `profil` sind Registrierungsdaten — Vor- und Nachname und der Name des
 * Betriebs, den jemand anlegen will. Keine Rolle, keine Person, kein Raum;
 * die Adresse steht schon oben und wird hier nicht zweitgeschrieben.
 *
 * `selbstbedienung` öffnet den Neukundenvorgang (testbetriebOffenSeit). Nur
 * der Selbsteintritt setzt das. Eine Einladung legt denselben Account an,
 * ohne ihn zu öffnen: Wer eingeladen wird, bekommt Zugang zu einem
 * bestehenden Betrieb, keinen eigenen.
 *
 * @param {{email?: string, status?: string, passwort?: (string|null),
 *          emailVerifiziertAm?: (string|null), profil?: (object|null),
 *          selbstbedienung?: boolean, einwilligung?: (object|null)}} o
 * @returns {Promise<{ok: true, account: object}|{ok: false, grund: string}>}
 */
export async function accountAnlegen(store, { email, status = "eingeladen",
  passwort = null, emailVerifiziertAm = null, profil = null,
  selbstbedienung = false, einwilligung = null } = {}) {
  const emailNorm = mailNormieren(email);
  if (!mailBrauchbar(emailNorm)) return { ok: false, grund: "adresse" };
  if (!ACCOUNT_STATUS.includes(status)) return { ok: false, grund: "status" };
  if (passwort !== null && (typeof passwort !== "string" || !passwort.startsWith("s1$")))
    return { ok: false, grund: "passwortform" };
  if (profil !== null) {
    const gepruef = profilPruefen(profil);
    if (!gepruef.ok) return { ok: false, grund: gepruef.grund };
    profil = gepruef.profil;
  }

  const schluessel = accountSchluessel(emailNorm);

  return nacheinander(schluessel, async () => {
    /* In der Reihe noch einmal nachsehen: Wer als Zweiter kommt, findet
       jetzt, was der Erste angelegt hat. */
    const vorhanden = await accountLesenPerMail(store, emailNorm);
    if (vorhanden) return { ok: false, grund: "belegt" };

    const nun = jetztISO();
    const account = {
      id: neueAccountId(),
      email: String(email).trim(),          // Anzeigeform, wie eingegeben
      emailNorm,
      emailVerifiziertAm: emailVerifiziertAm || null,
      passwort,
      status,
      tokenNr: { einladung: 0, verifizierung: 0, zuruecksetzen: 0, einrichten: 0 },
      epoche: 1,
      erstellt: nun,
      aktualisiert: nun,
      passwortGeaendert: passwort ? nun : null,
      letzteAnmeldung: null,
      /* Registrierungsdaten und der Anspruch auf einen Testbetrieb. Beide
         gehören zum Menschen, nicht zu einem Betrieb. */
      profil: profil ? { ...profil, erfasstAm: nun } : null,
      testbetriebOffenSeit: selbstbedienung ? nun : null,
      testbetriebVerbrauchtAm: null,
      /* Der Raum, für den eine Provisionierung begonnen wurde. Steht er
         hier, ohne dass der Vorgang abgeschlossen ist, nimmt ein späterer
         Versuch genau diesen Raum wieder auf statt einen zweiten anzulegen
         (provisionierung.mjs). */
      testbetriebRaum: null,
      /* SELBSTSTART-1: Nachweis der Zustimmung zu den Rechtstexten bei der Selbstregistrierung (einwilligung.mjs:
         Stand, Textkennungen, Zeitpunkt). Nur mit selbstbedienung; sonst fehlt das Feld. */
      ...(selbstbedienung && einwilligung ? { einwilligung: {
        stand: String(einwilligung.stand), texte: [...einwilligung.texte].map(String), am: String(einwilligung.am) } } : {}),
    };

    /* Zwei Schreibvorgänge, und die Ablage kennt keine Transaktion. Die
       Reihenfolge ist deshalb eine Entscheidung:

       Erst der Datensatz, dann der Zeiger. Bleibt der Zeiger aus, ist die
       Adresse belegt und der Account über sie auffindbar — ein zweiter
       Anlageversuch wird abgewiesen statt eine zweite Kennung zu erzeugen.
       Der Zeiger lässt sich aus dem Datensatz jederzeit nachbauen.

       Andersherum wäre der Schaden größer: Ein Zeiger ohne Datensatz
       zeigte nach dem nächsten Anlageversuch auf einen Account mit
       anderer Kennung — derselbe Zeiger, ein anderer Mensch.

       Scheitert der Zeiger, wird der Datensatz zurückgenommen und der
       Fehler geworfen. Scheitert auch die Rücknahme, sagt der Fehler
       beides: Stillschweigen wäre hier das Schlimmste. */
    try {
      await store.setJSON(schluessel, account);
    } catch (e) {
      throw new AblageFehler(`Account konnte nicht abgelegt werden: ${e && e.message}`, e);
    }
    try {
      await store.setJSON(kontoIdSchluessel(account.id), { schluessel });
    } catch (e) {
      let zurueck = "zurückgenommen";
      try { await store.delete(schluessel); }
      catch (e2) { zurueck = `NICHT zurückgenommen (${e2 && e2.message})`; }
      throw new AblageFehler(
        `Kennungszeiger konnte nicht abgelegt werden: ${e && e.message} — Account ${zurueck}`, e);
    }
    return { ok: true, account };
  });
}

/* --------------------------------------------------------------------------
   UNBESTÄTIGTE SELBSTREGISTRIERUNGEN LÖSCHEN (W6e, Bedingung 2 aus dem Review W6d)

   Eine Registrierung legt sofort ein Konto mit Name und Betriebsname an —
   auch für eine fremde Adresse, die nie bestätigt wird. Ohne Frist blieben
   diese Angaben für immer liegen (Speicherbegrenzung, Art. 5 Abs. 1 lit. e
   DSGVO) und die Ablage wüchse mit jeder Registrierung. Gelöscht wird nur
   Eindeutiges:

     - selbst registriert (testbetriebOffenSeit), Status „eingeladen",
     - Adresse nicht bestätigt, kein Passwort, kein begonnener oder
       verbrauchter Testbetrieb,
     - keine Mitgliedschaft und auch kein Generationsanker einer früheren
       (mitglied:, mitgliedlauf:),
     - seit UNBESTAETIGT_LOESCHEN_TAGE (Vorgabe 7) nicht angefasst
       (`aktualisiert`; ein erneut angeforderter Link setzt die Frist neu).

   Weg sind danach der Datensatz, sein Kennungszeiger und das Versandbuch
   (regversand:). Seine Token sind dann längst abgelaufen (Bestätigung 24 h)
   und gehen im selben Lauf mit tokenAufraeumen. Die Bremszähler der Adresse
   (gepfefferter Prüfwert) laufen im Fenster ab und räumt sitzungsaufraeumen.
   Ein eingeladenes Konto (ohne testbetriebOffenSeit) fasst dieser Lauf nie an.
   -------------------------------------------------------------------------- */

/** Vorgabe der Frist in Tagen. */
export const UNBESTAETIGT_LOESCHEN_TAGE = 7;

/** Die geltende Frist: ganze Zahl ≥ 1 aus CENTRIC_UNBESTAETIGT_LOESCHEN_TAGE, sonst die Vorgabe. */
export function unbestaetigtLoeschenTage(env = process.env) {
  const roh = String(env.CENTRIC_UNBESTAETIGT_LOESCHEN_TAGE ?? "").trim();
  if (!/^\d+$/.test(roh) || Number(roh) < 1) return UNBESTAETIGT_LOESCHEN_TAGE;
  return Number(roh);
}

const unbestaetigtLoeschbar = (a, grenzeMs) => !!a && typeof a === "object" && typeof a.id === "string"
  && !!a.testbetriebOffenSeit && a.status === "eingeladen" && !a.emailVerifiziertAm && !a.passwort
  && !a.testbetriebRaum && !a.testbetriebVerbrauchtAm
  && Number.isFinite(Date.parse(a.aktualisiert || a.erstellt)) && Date.parse(a.aktualisiert || a.erstellt) <= grenzeMs;

async function hatMitgliedschaftsspur(store, accountId) {
  for (const praefix of [`${MITGLIED}${accountId}:`, `${MITGLIEDLAUF}${accountId}:`]) {
    const { blobs } = await store.list({ prefix: praefix });
    if (blobs.length) return true;
  }
  return false;
}

/**
 * Ein Lauf. Wirft nicht; ein einzelnes Konto, das sich nicht prüfen oder löschen lässt, bleibt liegen (fehler++).
 * @param {object} store
 * @param {{jetzt?: () => number, tage?: number}} [o]
 * @returns {Promise<{geloescht: number, fehler: number}>}
 */
export async function unbestaetigteSelbstregistrierungenLoeschen(store, { jetzt = Date.now,
  tage = unbestaetigtLoeschenTage() } = {}) {
  const grenze = jetzt() - tage * 24 * 60 * 60 * 1000;
  let geloescht = 0, fehler = 0;
  /** @type {string[]} */ const geloeschteIds = [];
  let blobs;
  try { ({ blobs } = await store.list({ prefix: ACCOUNT })); } catch { return { geloescht, fehler: 1 }; }
  for (const b of blobs) {
    try {
      const vorab = await store.get(b.key, { type: "json" });
      if (!unbestaetigtLoeschbar(vorab, grenze)) continue;
      const weg = await nacheinander(b.key, async () => {
        const a = await store.get(b.key, { type: "json" });
        if (!unbestaetigtLoeschbar(a, grenze)) return false;
        if (await hatMitgliedschaftsspur(store, a.id)) return false;
        await store.delete(b.key);
        const zeiger = await store.get(kontoIdSchluessel(a.id), { type: "json" }).catch(() => null);
        if (zeiger && zeiger.schluessel === b.key) await store.delete(kontoIdSchluessel(a.id)).catch(() => {});
        await store.delete(`regversand:${a.id}`).catch(() => {});
        return true;
      });
      if (weg) { geloescht++; geloeschteIds.push(String(vorab.id)); }
    } catch { fehler++; }
  }
  /* S-4 (loeschbuch.mjs): gelöschte Konten ins Löschbuch — eine ältere Sicherung bringt sie nie zurück. */
  if (geloeschteIds.length) {
    const { erfassungAn, loeschungenVermerken } = await import("./loeschbuch.mjs");
    if (erfassungAn()) await loeschungenVermerken(store, geloeschteIds.map((accountId) => ({ art: "konto", accountId })));
  }
  return { geloescht, fehler };
}

/* --------------------------------------------------------------------------
   ACCOUNT LESEN
   -------------------------------------------------------------------------- */

/** Rein lesender `p1:`-Adresshash mit `CENTRIC_PFEFFER_ALT` (OP-13 PR-3). Ohne `CENTRIC_PFEFFER_ALT`: null. */
function altPfefferAccountHash(m) {
  const alt = pfefferAltFuerLesen();
  if (alt === null) return null;
  return "p1:" + createHmac("sha256", alt).update(String(m)).digest("hex");
}

/**
 * Account zu einer Adresse. Erst der geschlüsselte Schlüssel, dann (nur bei explizit gesetztem
 * `CENTRIC_PFEFFER_ALT` im Übergangsmodus) der Alt-Pfeffer, zuletzt der ungeschlüsselte —
 * dasselbe Muster wie bei den Zugangscodes, damit ein nachträglich gesetzter Pfeffer oder ein
 * Übergang keinen Bestand unerreichbar macht.
 * @returns {Promise<object|null>}
 */
export async function accountLesenPerMail(store, email) {
  const m = mailNormieren(email);
  if (!mailBrauchbar(m)) return null;
  const neu = neuHash(m);
  if (neu) {
    const a = await store.get(ACCOUNT + neu, { type: "json" }).catch(() => null);
    if (a) return a;
  }
  const uebergang = altPfefferAccountHash(m);
  if (uebergang) {
    const a = await store.get(ACCOUNT + uebergang, { type: "json" }).catch(() => null);
    if (a) return a;
  }
  const a = await store.get(ACCOUNT + altHash(m), { type: "json" }).catch(() => null);
  return a || null;
}

/** Wie accountLesenPerMail, reicht aber Ablagefehler weiter (damit Anmeldung 503 statt 401 liefert). */
export async function accountLesenPerMailStreng(store, email) {
  const m = mailNormieren(email);
  if (!mailBrauchbar(m)) return null;
  const neu = neuHash(m);
  if (neu) {
    const a = await store.get(ACCOUNT + neu, { type: "json" });
    if (a) return a;
  }
  const uebergang = altPfefferAccountHash(m);
  if (uebergang) {
    const a = await store.get(ACCOUNT + uebergang, { type: "json" });
    if (a) return a;
  }
  const a = await store.get(ACCOUNT + altHash(m), { type: "json" });
  return a || null;
}

/**
 * Account zu einer Kennung — über den Zeiger, nicht über eine Suche:
 * `list()` über alle Accounts wäre bei jedem Zugriff ein Verzeichnislauf.
 *
 * Der gelesene Datensatz muss die angefragte Kennung tragen. Ein
 * überholter Zeiger — etwa aus einem abgebrochenen Anlageversuch — führt
 * damit zu null statt zu einem fremden Account.
 * @returns {Promise<object|null>}
 */
export async function accountLesenPerId(store, accountId) {
  if (!accountId || typeof accountId !== "string") return null;
  const zeiger = await store.get(kontoIdSchluessel(accountId), { type: "json" })
    .catch(() => null);
  if (!zeiger || !zeiger.schluessel) return null;
  const a = await store.get(zeiger.schluessel, { type: "json" }).catch(() => null);
  if (!a || a.id !== accountId) return null;
  return a;
}

/* --------------------------------------------------------------------------
   ACCOUNT ÄNDERN

   Kein Durchreichen beliebiger Felder. Was sich ändern darf, steht hier —
   und `id`, `erstellt`, `email` und `emailNorm` stehen ausdrücklich nicht
   dabei: Eine Adressänderung verschiebt den Speicherschlüssel und ist
   damit ein eigener Vorgang mit eigener Bestätigung. Sie gehört nicht in
   diese Phase und soll hier auch nicht beiläufig möglich sein.
   -------------------------------------------------------------------------- */

const AENDERBAR = new Set(["emailVerifiziertAm", "passwort", "status",
  "tokenNr", "epoche", "passwortGeaendert", "letzteAnmeldung",
  "profil", "testbetriebOffenSeit", "testbetriebVerbrauchtAm", "testbetriebRaum",
  /* OPT-4: Für dieses Konto ist der zweite Faktor Pflicht, wo es Rechte von Leitung, Planung oder Kunde trägt
     (betriebsauswahl.mjs, arbeitssitzung.mjs) — unabhängig vom Schalter CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT. Nur
     setzbar, nie zurücknehmbar (unten). */
  "faktorPflicht"]);

/**
 * Ändert einen Account feldweise. Unbekannte oder geschützte Felder führen
 * zur Absage, nicht zum stillen Überspringen — wer ein falsches Feld
 * schreibt, soll das erfahren.
 *
 * @param {object} store
 * @param {string} accountId
 * @param {object} felder
 * @returns {Promise<{ok: true, account: object}|{ok: false, grund: string}>}
 */
export async function accountAendern(store, accountId, felder) {
  if (!felder || typeof felder !== "object") return { ok: false, grund: "felder" };
  for (const k of Object.keys(felder))
    if (!AENDERBAR.has(k)) return { ok: false, grund: `feld:${k}` };
  if ("status" in felder && !ACCOUNT_STATUS.includes(felder.status))
    return { ok: false, grund: "status" };
  if ("passwort" in felder && felder.passwort !== null
      && (typeof felder.passwort !== "string" || !felder.passwort.startsWith("s1$")))
    return { ok: false, grund: "passwortform" };
  if ("epoche" in felder && (!Number.isInteger(felder.epoche) || felder.epoche < 1))
    return { ok: false, grund: "epoche" };
  /* OPT-4: Die Pflicht des zweiten Faktors am Konto lässt sich nur einschalten. Ein Weg, sie über dieses Ändern
     wieder abzuschalten, wäre eine Ausnahme vom zweiten Faktor ohne jede Prüfung. */
  if ("faktorPflicht" in felder && felder.faktorPflicht !== true)
    return { ok: false, grund: "faktorPflicht" };
  if ("profil" in felder && felder.profil !== null) {
    const g = profilPruefen(felder.profil);
    if (!g.ok) return { ok: false, grund: `profil:${g.grund}` };
  }
  for (const feld of ["testbetriebOffenSeit", "testbetriebVerbrauchtAm",
    "testbetriebRaum"]) {
    if (feld in felder && felder[feld] !== null
        && !(typeof felder[feld] === "string" && felder[feld]))
      return { ok: false, grund: feld };
  }
  if ("tokenNr" in felder) {
    const t = felder.tokenNr;
    if (!t || typeof t !== "object") return { ok: false, grund: "tokenNr" };
    for (const [z, n] of Object.entries(t)) {
      if (!TOKEN_ZWECKE.includes(z)) return { ok: false, grund: `tokenNr:${z}` };
      if (!Number.isInteger(n) || n < 0) return { ok: false, grund: `tokenNr:${z}` };
    }
  }

  const alt = await accountLesenPerId(store, accountId);
  if (!alt) return { ok: false, grund: "unbekannt" };

  /* In der Reihe des Accounts: Zwei gleichzeitige Änderungen desselben
     Accounts würden sonst einander überschreiben. */
  return nacheinander(accountSchluessel(alt.emailNorm), async () => {
    const stand = await accountLesenPerId(store, accountId);
    if (!stand) return { ok: false, grund: "unbekannt" };
    const neu = { ...stand, ...felder, aktualisiert: jetztISO() };
    /* Die Unveränderlichen bleiben, was sie sind — auch wenn jemand sie
       über den Umweg eines gleichnamigen Feldes doch mitgeschickt hätte. */
    neu.id = stand.id;
    neu.erstellt = stand.erstellt;
    neu.email = stand.email;
    neu.emailNorm = stand.emailNorm;
    /* BE-1 (Review W13): zweiphasig wie E7-1 — ein abzulösender Prüfwert wird VOR dem Schreiben der Ablage vorgemerkt
       (kontowiderrufbuch.mjs); scheitert die Ablage, wird die Vormerkung verworfen (niemand ausgesperrt). */
    const passwortAbgeloest = "passwort" in felder && typeof stand.passwort === "string" && stand.passwort.startsWith("s1$")
      && stand.passwort !== neu.passwort;
    const marke = passwortAbgeloest
      ? await passwortAbloesungVormerken(store, stand.id, stand.passwort, typeof neu.passwort === "string" ? neu.passwort : null)
      : null;
    try {
      await store.setJSON(accountSchluessel(stand.emailNorm), neu);
    } catch (e) {
      if (marke) await vormerkVerwerfen(store, marke, 1);
      throw new AblageFehler(`Account konnte nicht geändert werden: ${e && e.message}`, e);
    }
    /* BE-1 Rest (kontowiderrufbuch.mjs): Wird ein vorhandener Prüfwert ABGELÖST (anderer Wert oder null), kommt seine
       HMAC-Kennung ins Konto-Widerrufbuch — ZUERST die Ablage (oben, der neue Wert gilt sofort), DANN das Buch, in der
       Reihe dieses Kontos, damit genau der Wert vermerkt wird, der ersetzt wurde (auch bei gleichzeitigen Änderungen).
       Scheitert das Buch, bleibt die Änderung wirksam: `kontobuch.geschrieben: false` („Widerruf wirksam,
       Widerrufbuch nicht beschrieben“), Nachtrag, /gesund-Warnung, der nächste Eintrag oder Start holt nach. Das erste
       Passwort (vorher keins) trägt nichts ein. Weder Prüfwert noch Kennung gehen in das Ergebnis. */
    if (passwortAbgeloest) {
      const kontobuch = await passwortAbloesungVermerken(store, stand.id, stand.passwort);
      return { ok: true, account: neu, kontobuch, ...(kontobuch.geschrieben ? {} : { widerrufWirksam: true }) };
    }
    return { ok: true, account: neu };
  });
}

/** Personenbindungen eines Kontos über alle Mitgliedschaften (für den Feed-Widerruf). */
async function accountFeedBindungen(store, accountId) {
  return (await mitgliedschaftenDesAccounts(store, accountId))
    .filter((m) => m && m.person !== null && m.person !== undefined && typeof m.mandantId === "string")
    .map((m) => ({ raum: m.raum, mandantId: m.mandantId, personId: String(m.person) }));
}

/** PII-freie strukturierte Warnung, wenn Kalender-Feed-Widerrufe nach einem Sicherheitsanlass teilweise fehlschlagen (PB-41). */
function kalenderFeedWarnung(anlass, ergebnis) {
  if (!ergebnis || !(Number(ergebnis.fehler) > 0)) return;
  console.warn(JSON.stringify({
    ereignis: "kalender_feed_widerruf_fehler",
    anlass,
    widerrufen: Number(ergebnis.widerrufen) || 0,
    fehler: Number(ergebnis.fehler) || 0,
  }));
}

/** PB-41 (E-21): Widerruft nach direkter Epochenerhöhung eigene (und herkunftslose) Kalender-Feeds über alle
 *  Mitgliedschaften des Kontos. Ein Fehler lässt den auslösenden Vorgang nicht scheitern, sondern warnt PII-frei.
 *  @param {any} store @param {string} accountId @param {string} anlass */
export async function accountFeedsBeiEpocheWiderrufen(store, accountId, anlass) {
  const kalenderFeeds = await accountFeedBindungen(store, accountId)
    .then((bindungen) => accountFeedsWiderrufen(store, accountId, bindungen))
    .catch(() => ({ widerrufen: 0, fehler: 1 }));
  kalenderFeedWarnung(anlass, kalenderFeeds);
  return kalenderFeeds;
}

/** Passwort setzen: Prüfwert ablegen, Zeitpunkt vermerken, Sitzungen der
    anderen Geräte durch eine neue Epoche entwerten. */
export async function passwortSetzen(store, accountId, prueftext) {
  const a = await accountLesenPerId(store, accountId);
  if (!a) return { ok: false, grund: "unbekannt" };
  const erg = await accountAendern(store, accountId, {
    passwort: prueftext,
    passwortGeaendert: jetztISO(),
    epoche: (Number(a.epoche) || 1) + 1,
    ...(a.status === "eingeladen" ? { status: "aktiv" } : {}),
  });
  /* SI-P1: Eine ÄNDERUNG des Passworts (es gab schon eins) beendet die Sicherungsschlüssel des Kontos dauerhaft.
     PB-41 (E-21): Außerdem werden die eigenen Kalender-Feeds (und herkunftslose Altfeeds der gebundenen Personen)
     widerrufen; das erste Passwort ändert nichts. Vor der Änderung muss die Warnung erscheinen
     (sicherungsschluessel.mjs, SK_WARNUNG_PASSWORT, schluesselDesKontosZaehlen). */
  if (erg && erg.ok && a.passwort) {
    const sk = await schluesselDesKontosWiderrufen(accountId, "passwort-geaendert");
    const kalenderFeeds = await accountFeedBindungen(store, accountId)
      .then((bindungen) => accountFeedsWiderrufen(store, accountId, bindungen))
      .catch(() => ({ widerrufen: 0, fehler: 1 }));
    kalenderFeedWarnung("passwort-geaendert", kalenderFeeds);
    return { ...erg, sicherungsschluessel: sk, kalenderFeeds };
  }
  return erg;
}

/**
 * Erneuert ausschließlich den gespeicherten Passwort-Prüfwert eines aktiven
 * Kontos (transparentes scrypt-Rehash auf höhere Kennwerte, SI-P14).
 * CAS-geschützt: läuft nur, wenn `stand.passwort` noch exakt `alterPrueftext`
 * ist. `epoche`, `passwortGeaendert`, Sicherungsschlüssel und Kalender-Feeds
 * bleiben bewusst unverändert; der abgelöste Prüfwert wird wie bei jeder
 * Ersetzung im Konto-Widerrufbuch vermerkt (BE-1).
 * @param {object} store
 * @param {string} accountId
 * @param {string} alterPrueftext
 * @param {string} neuerPrueftext
 * @returns {Promise<{ok: true, account: object, kontobuch?: object, widerrufWirksam?: boolean}|{ok: false, grund: string}>}
 */
export async function passwortPruefwertErneuern(store, accountId, alterPrueftext, neuerPrueftext) {
  if (typeof alterPrueftext !== "string" || !alterPrueftext) return { ok: false, grund: "geaendert" };
  if (typeof neuerPrueftext !== "string" || !neuerPrueftext.startsWith("s1$")) return { ok: false, grund: "ungueltig" };
  if (neuerPrueftext === alterPrueftext) return { ok: false, grund: "unveraendert" };
  const alt = await accountLesenPerId(store, accountId);
  if (!alt || alt.status !== "aktiv") return { ok: false, grund: "unbekannt" };
  return nacheinander(accountSchluessel(alt.emailNorm), async () => {
    const stand = await accountLesenPerId(store, accountId);
    if (!stand || stand.status !== "aktiv") return { ok: false, grund: "unbekannt" };
    if (stand.passwort !== alterPrueftext) return { ok: false, grund: "geaendert" };
    const neu = { ...stand, passwort: neuerPrueftext, aktualisiert: jetztISO() };
    const passwortAbgeloest = typeof stand.passwort === "string" && stand.passwort.startsWith("s1$")
      && stand.passwort !== neu.passwort;
    const marke = passwortAbgeloest
      ? await passwortAbloesungVormerken(store, stand.id, stand.passwort, neuerPrueftext)
      : null;
    try {
      await store.setJSON(accountSchluessel(stand.emailNorm), neu);
    } catch (e) {
      if (marke) await vormerkVerwerfen(store, marke, 1);
      throw new AblageFehler(`Passwort-Prüfwert konnte nicht erneuert werden: ${e && e.message}`, e);
    }
    if (passwortAbgeloest) {
      const kontobuch = await passwortAbloesungVermerken(store, stand.id, stand.passwort);
      return { ok: true, account: neu, kontobuch, ...(kontobuch.geschrieben ? {} : { widerrufWirksam: true }) };
    }
    return { ok: true, account: neu };
  });
}

/** Die Adresse ist als erreichbar bestätigt. */
export async function emailBestaetigen(store, accountId) {
  const a = await accountLesenPerId(store, accountId);
  if (!a) return { ok: false, grund: "unbekannt" };
  if (a.emailVerifiziertAm) return { ok: true, account: a };
  return accountAendern(store, accountId, { emailVerifiziertAm: jetztISO() });
}

/** Alle Sitzungen entwerten, ohne das Passwort anzufassen. */
export async function epocheErhoehen(store, accountId) {
  const a = await accountLesenPerId(store, accountId);
  if (!a) return { ok: false, grund: "unbekannt" };
  const erg = await accountAendern(store, accountId, { epoche: (Number(a.epoche) || 1) + 1 });
  /* SI-P1 / PB-41 (E-21): Ein Sicherheitsreset beendet die Sicherungsschlüssel und die eigenen Kalender-Feeds dauerhaft. */
  if (erg && erg.ok) {
    const sk = await schluesselDesKontosWiderrufen(accountId, "sicherheitsreset");
    const kalenderFeeds = await accountFeedsBeiEpocheWiderrufen(store, accountId, "sicherheitsreset");
    return { ...erg, sicherungsschluessel: sk, kalenderFeeds };
  }
  return erg;
}

/**
 * Die nächste Laufnummer eines Token-Zwecks. Sie entwertet alle früheren
 * Token dieses Zwecks (token.mjs) — und nur dieses Zwecks: Eine neue
 * Einladung darf keinen laufenden Rücksetzvorgang abschneiden.
 * @returns {Promise<{ok: boolean, account?: object, nr?: number, grund?: string}>}
 */
export async function tokenNrErhoehen(store, accountId, zweck) {
  if (!TOKEN_ZWECKE.includes(zweck)) return { ok: false, grund: "zweck" };
  const a = await accountLesenPerId(store, accountId);
  if (!a) return { ok: false, grund: "unbekannt" };
  const nr = (Number((a.tokenNr || {})[zweck]) || 0) + 1;
  const e = await accountAendern(store, accountId,
    { tokenNr: { ...(a.tokenNr || {}), [zweck]: nr } });
  return e.ok ? { ...e, nr } : e;
}

/**
 * Vermerkt, dass der kostenlose Testbetrieb dieses Accounts verbraucht ist
 * — und beendet damit denselben Vorgang.
 *
 * Beides in einem Schreibvorgang: Bliebe `testbetriebOffenSeit` stehen,
 * wäre der Anspruch nach außen weiter offen; bliebe der Verbrauch aus,
 * entstünde beim nächsten Versuch ein zweiter kostenloser Betrieb. Der
 * Verbrauch ist endgültig und überlebt Testende, Aufbewahrung und
 * Raumlöschung — er hängt an keinem Raum.
 *
 * `testbetriebRaum` bleibt stehen: Er ist ab hier eine historische
 * Angabe — welcher Raum einmal daraus entstand. Für die Frage, ob noch ein
 * Anspruch besteht, zählt allein der Verbrauch.
 *
 * Aufzurufen erst, wenn eine Provisionierung vollständig gelungen ist.
 */
export const testbetriebVerbrauchen = (store, accountId) =>
  accountAendern(store, accountId,
    { testbetriebVerbrauchtAm: jetztISO(), testbetriebOffenSeit: null });

/**
 * Öffnet einen Neukundenvorgang für einen bestehenden Account — der Weg,
 * über den später auch ein eingeladener Mensch seinen eigenen Betrieb
 * bekommen kann.
 *
 * Ein verbrauchter Anspruch lässt sich damit nicht wiederbeleben: Das ist
 * die eine Regel, die diese Funktion durchsetzt. Wer das erlauben will,
 * braucht einen eigenen, sichtbaren Vorgang — nicht diese Funktion.
 */
export async function testbetriebOeffnen(store, accountId) {
  const a = await accountLesenPerId(store, accountId);
  if (!a) return { ok: false, grund: "unbekannt" };
  if (zeitOderNull(a.testbetriebVerbrauchtAm)) return { ok: false, grund: "verbraucht" };
  if (zeitOderNull(a.testbetriebOffenSeit)) return { ok: true, account: a, unveraendert: true };
  return accountAendern(store, accountId, { testbetriebOffenSeit: jetztISO() });
}

/** Zugang sperren. Der Datensatz bleibt — ein gesperrter Account ist ein
    Beleg, kein leerer Platz.

    Die Sperre trifft die Identität, nicht den Betrieb: Mitgliedschaften,
    Rollen und Personenverweise bleiben unangetastet. Ein gesperrter Mensch
    ist nicht ausgetreten, und eine Dienstplanung, aus der seine Rolle
    verschwindet, wäre hinterher nicht mehr nachvollziehbar. Was eine Sperre
    für laufende Sitzungen bedeutet, entscheidet die Anmeldung, nicht der
    Speicher.

    WP-24 (Review-Auflage A4a): Ein Kalender-Feed aus der Zeit vor WP-24
    trägt keine Herkunft und hinge sonst nur an der Person. Die Sperre
    widerruft darum zusätzlich den herkunftslosen Feed jeder Person, an die
    dieses Konto gebunden ist (Index feedperson:, feedwiderruf.mjs). Ein
    Fehler dabei lässt die Sperre selbst nicht scheitern. */
export async function accountSperren(store, accountId) {
  const erg = await accountAendern(store, accountId, { status: "gesperrt" });
  let sk = null;
  if (erg && erg.ok) {
    /* SI-P1: Die Sperre beendet die Sicherungsschlüssel dieses Kontos dauerhaft; eine spätere Entsperrung belebt sie nicht. */
    sk = await schluesselDesKontosWiderrufen(accountId, "konto-gesperrt");
    let altFeeds = null;
    try {
      altFeeds = await herkunftsloseFeedsWiderrufen(store, await accountFeedBindungen(store, accountId));
    } catch {
      altFeeds = { widerrufen: 0, fehler: 1 };
    }
    kalenderFeedWarnung("konto-gesperrt", altFeeds);
    /* BE-1 (kontowiderrufbuch.mjs): ZUERST die Ablage (oben, wirkt sofort), DANN das Konto-Widerrufbuch, damit die
       Sperre jeden Rücksprung überlebt. Scheitert das Buch, bleibt die Sperre wirksam: `kontobuch.geschrieben: false`
       heißt „Widerruf wirksam, Widerrufbuch nicht beschrieben“ (ein Endpunkt antwortet 503); Nachtrag, /gesund-Warnung
       und der nächste Start holen es nach. */
    const kontobuch = await kontoSperreVermerken(store, accountId);
    return { ...erg, ...(sk ? { sicherungsschluessel: sk } : {}), kontobuch,
      ...(kontobuch.geschrieben ? {} : { widerrufWirksam: true }) };
  }
  return sk ? { ...erg, sicherungsschluessel: sk } : erg;
}

/** Zeitpunkt der letzten Anmeldung. */
export const anmeldungVermerken = (store, accountId) =>
  accountAendern(store, accountId, { letzteAnmeldung: jetztISO() });

/* --------------------------------------------------------------------------
   DIE GENERATION EINER ACCOUNT-RAUM-BEZIEHUNG

   Eine Mitgliedschaft kann entzogen und später neu ausgesprochen werden. Für
   die Berechtigung genügt dafür ihr Status — für den Widerruf von etwas, das
   aus ihr entstanden ist, genügt er nicht: Eine neue Mitgliedschaft mit
   denselben Angaben wäre von der alten nicht zu unterscheiden, und was auf
   die alte ausgestellt war, würde wieder passen.

   Deshalb eine Generation: eine Laufnummer der BEZIEHUNG zwischen einem
   Account und einem Raum.

     mitgliedlauf:<accountId>:<raum>   { accountId, raum, generation }

   Ein eigener Datensatz, mit Absicht. Die Mitgliedschaft selbst kann
   verschwinden (Entzug, gelöschter Grabstein, gelöschter Raum) — der Anker
   bleibt und weiß, wie oft diese Beziehung schon neu begonnen hat.

   ---------------------------------------------------------------------------
   Der Lebenszyklus, genau einmal festgelegt

     erste Mitgliedschaft   Lauf entsteht mit 1, Mitgliedschaft bekommt 1
     eingeladen  ->  aktiv  nichts ändert sich
     Entzug                 Lauf 1 -> 2. Der Grabstein behält 1.
     neue Mitgliedschaft    bekommt 2
     nächster Entzug        Lauf 2 -> 3

   Hochgezählt wird beim ENTZUG, nicht beim Anlegen. Das ist die Entscheidung,
   und sie hat einen Grund: Damit ist unmittelbar nach dem Entzug kein
   Vergleich mit der alten Generation mehr möglich — der Entzug selbst ist der
   Widerrufspunkt, ohne dass irgendwo ein zweiter Vermerk („widerrufen")
   geführt werden müsste. Zählte erst die Neuanlage hoch, klaffte zwischen
   Entzug und Wiederaufnahme ein Fenster, in dem die alte Generation noch die
   aktuelle wäre.

   Was die Generation NICHT ist: keine Rolle, kein Recht, keine Aussage über
   einen Betrieb. Sie beantwortet genau eine Frage — ist das noch dieselbe
   Beziehung, aus der etwas entstanden ist?

   ---------------------------------------------------------------------------
   Reihenfolge und Teilfehler

   Die Ablage kennt keine Transaktion, kein bedingtes Schreiben und kein
   atomares Schreiben über zwei Schlüssel (ablage.mjs). Ein Entzug berührt
   zwei Datensätze, also entscheidet die Reihenfolge, was ein Teilfehler
   anrichtet:

     1. Lauf hochzählen
     2. Status auf „entzogen" setzen

   Scheitert (1), wird (2) nicht ausgeführt: Der Entzug schlägt sichtbar fehl,
   der Zustand bleibt, wie er war, und der Aufrufer versucht es erneut.

   Scheitert (2) nach gelungenem (1), steht eine Mitgliedschaft mit Status
   „aktiv" da, deren Generation nicht mehr der aktuellen entspricht. Sie ist
   damit UNBRAUCHBAR — jede Prüfung, die Generationen vergleicht, weist sie
   ab. Das ist die gewollte Richtung: lieber eine Mitgliedschaft, die
   niemandem mehr etwas öffnet, als eine alte Sitzung, die weiter gilt.

   Die umgekehrte Reihenfolge wäre genau falsch: „entzogen, aber Generation
   nicht erhöht" hieße, dass eine später neu ausgesprochene Mitgliedschaft
   wieder dieselbe Generation trüge.

   ---------------------------------------------------------------------------
   Gleichzeitigkeit

   Jede Änderung an Lauf und Mitgliedschaft läuft in der Reihe des
   Mitgliedschaftsschlüssels (`nacheinander`), also nacheinander je Beziehung.
   Zwei gleichzeitige Entzüge zählen deshalb nicht zweimal: Der zweite sieht
   den Grabstein und tut nichts. Dieselbe Grenze wie überall in dieser
   Anwendung: Die Reihe ist prozesslokal und trägt EINEN schreibenden Prozess.
   Bei mehreren Instanzen könnten zwei Entzüge denselben Lauf lesen und beide
   auf 2 setzen — die Generation ginge dabei nie zurück, und die alte bliebe
   ungültig; verloren wäre nur ein Zählschritt. Verlässlich wird das erst mit
   bedingtem Schreiben in der Ablage.

   ---------------------------------------------------------------------------
   Altbestand

   Mitgliedschaften aus der Zeit vor dieser Änderung tragen keine Generation.
   Sie bekommen hier keine untergeschoben: Wer ohne Generation gelesen wird,
   hat keine, und `generationStimmt` sagt dazu nein. Das ist die sichere
   Richtung. Nachgetragen wird nur ausdrücklich, über
   `mitgliedschaftGenerationNachtragen` — in der Reihe der Beziehung, also
   ohne dass zwei gleichzeitige Aufrufe zwei verschiedene Werte erzeugen
   könnten.
   -------------------------------------------------------------------------- */

/**
 * Die Generation dieser Beziehung, streng gelesen.
 *
 * Alles außer einem einwandfreien Datensatz ist ein Nein: kein Datensatz,
 * einer für eine andere Beziehung, eine unbrauchbare Zahl, ein Lesefehler.
 * Wer daraus eine Berechtigung ableitet, muss bei `ok: false` schließen.
 *
 * @param {object} store
 * @param {string} accountId
 * @param {string} raum
 * @returns {Promise<{ok: true, generation: number}|{ok: false, grund: string}>}
 */
export async function mitgliedlaufLesen(store, accountId, raum) {
  if (!accountId || typeof accountId !== "string") return { ok: false, grund: "accountId" };
  if (typeof raum !== "string" || !raum) return { ok: false, grund: "raum" };
  let satz;
  try { satz = await store.get(mitgliedlaufSchluessel(accountId, raum), { type: "json" }); }
  catch { return { ok: false, grund: "fehler" }; }
  if (!satz) return { ok: false, grund: "fehlt" };
  /* Inhaltsbindung wie bei der Mitgliedschaft: Auf Windows und macOS
     unterscheidet die Dateiablage keine Groß- und Kleinschreibung. */
  if (satz.accountId !== accountId || satz.raum !== raum)
    return { ok: false, grund: "fremd" };
  if (!Number.isInteger(satz.generation) || satz.generation < 1)
    return { ok: false, grund: "kaputt" };
  return { ok: true, generation: satz.generation };
}

/**
 * Trägt diese Mitgliedschaft die aktuelle Generation ihrer Beziehung?
 *
 * Eine reine Funktion, damit jeder Aufrufer dieselbe Antwort bekommt. Ohne
 * Generation am Datensatz: nein. Das ist die Antwort für den Altbestand, und
 * sie ist die sichere.
 *
 * @param {object|null} mitgliedschaft
 * @param {unknown} generation  die aktuelle Generation der Beziehung
 */
export function generationStimmt(mitgliedschaft, generation) {
  const eigen = mitgliedschaft && mitgliedschaft.generation;
  return Number.isInteger(eigen) && eigen >= 1
    && Number.isInteger(generation) && eigen === generation;
}

/* Sorgt dafür, dass ein Lauf existiert, und gibt seine Generation zurück.
   NUR innerhalb der Reihe des Mitgliedschaftsschlüssels aufrufen — sonst
   könnten zwei Aufrufer denselben Wert lesen und schreiben.

   Ein unbrauchbarer Lauf wird nicht überschrieben, sondern führt zum Fehler:
   Ein kaputter Anker ist der einzige Zeuge dafür, wie oft diese Beziehung
   schon begonnen hat. Ihn stillschweigend auf 1 zu setzen wäre ein Rückgang
   der Generation — genau das, was nie passieren darf. */
async function laufSichern(store, accountId, raum) {
  const gelesen = await mitgliedlaufLesen(store, accountId, raum);
  if (gelesen.ok) return gelesen.generation;
  const grund = "grund" in gelesen ? String(gelesen.grund) : "unbekannt";
  if (grund !== "fehlt")
    throw new AblageFehler(`Mitgliedlauf unbrauchbar (${grund})`, null);
  try {
    await store.setJSON(mitgliedlaufSchluessel(accountId, raum),
      { accountId, raum, generation: 1 });
  } catch (e) {
    throw new AblageFehler(`Mitgliedlauf konnte nicht angelegt werden: ${e && e.message}`, e);
  }
  return 1;
}

/* Zählt den Lauf um eins weiter. Dieselbe Bedingung: nur in der Reihe. */
async function laufWeiter(store, accountId, raum) {
  const jetzt = await laufSichern(store, accountId, raum);
  const neu = jetzt + 1;
  try {
    await store.setJSON(mitgliedlaufSchluessel(accountId, raum),
      { accountId, raum, generation: neu });
  } catch (e) {
    throw new AblageFehler(`Mitgliedlauf konnte nicht erhöht werden: ${e && e.message}`, e);
  }
  return neu;
}

/**
 * Trägt einem Altbestand seine Generation nach — ausdrücklich, nicht beim
 * Lesen.
 *
 * Zwei gleichzeitige Aufrufe können keine zwei Werte erzeugen: Der Zweite
 * sieht die Generation des Ersten und ändert nichts. Ein Grabstein bekommt
 * keine: Er öffnet nichts, und ihn auf die aktuelle Generation zu heben würde
 * eine entzogene Beziehung wie eine laufende aussehen lassen.
 *
 * @param {object} store
 * @param {string} accountId
 * @param {string} raum
 * @returns {Promise<{ok: true, mitgliedschaft: object, unveraendert?: boolean}
 *   |{ok: false, grund: string}>}
 */
export async function mitgliedschaftGenerationNachtragen(store, accountId, raum) {
  const schluessel = mitgliedSchluessel(accountId, raum);
  return nacheinander(schluessel, async () => {
    const m = await mitgliedschaftLesen(store, accountId, raum);
    if (!m) return { ok: false, grund: "unbekannt" };
    if (Number.isInteger(m.generation) && m.generation >= 1)
      return { ok: true, mitgliedschaft: m, unveraendert: true };
    if (m.status === "entzogen") return { ok: false, grund: "entzogen" };
    const generation = await laufSichern(store, accountId, raum);
    const neu = { ...m, generation };
    try {
      await store.setJSON(schluessel, neu);
    } catch (e) {
      throw new AblageFehler(
        `Generation konnte nicht nachgetragen werden: ${e && e.message}`, e);
    }
    return { ok: true, mitgliedschaft: neu };
  });
}

/* --------------------------------------------------------------------------
   MITGLIEDSCHAFTEN
   -------------------------------------------------------------------------- */

/**
 * Legt eine Mitgliedschaft an: dieser Account, dieser Raum, diese Rolle.
 *
 * `betrieb` ist der Index in `kern.mandanten[]`, mit dem die
 * Rechteprüfung arbeitet (eigenerMandant in rechte.mjs); `mandantId` ist
 * die Kennung, mit der die Monatsscherben benannt werden (scherben.mjs).
 * Beides wird gespeichert, weil beides gebraucht wird und weil die
 * Rechtearchitektur in dieser Phase ausdrücklich nicht umgebaut wird.
 *
 * Ob der Index im Raum wirklich auf diesen Mandanten zeigt, prüft dieses
 * Modul NICHT — dafür müsste es den Bestand laden und wäre an bestand.mjs
 * und die Ablagestruktur des Raums gekoppelt. Diese Konsistenzprüfung
 * gehört in die Ebene, die eine Einladung ausspricht: Dort liegt der
 * Bestand ohnehin vor, weil die Person daraus gewählt wird.
 *
 * @param {object} store
 * @param {{accountId?: string, raum?: string, betrieb?: number,
 *          mandantId?: string, person?: (string|null), rolle?: string,
 *          einheit?: (string|null), status?: string,
 *          eingeladenVon?: (string|null), ersetztEntzogene?: boolean}} o
 * @returns {Promise<{ok: true, mitgliedschaft: object}|{ok: false, grund: string}>}
 */
export async function mitgliedschaftAnlegen(store, { accountId, raum, betrieb = 0,
  mandantId, person = null, rolle, einheit = null, status = "eingeladen",
  eingeladenVon = null, ersetztEntzogene = false } = {}) {
  if (!accountId || typeof accountId !== "string") return { ok: false, grund: "accountId" };
  if (!raumErlaubt(raum))
    return { ok: false, grund: DEMO.test(String(raum)) ? "demoraum" : "raum" };
  if (!Number.isInteger(betrieb) || betrieb < 0) return { ok: false, grund: "betrieb" };
  if (typeof mandantId !== "string" || !mandantId.trim() || mandantId.length > 80)
    return { ok: false, grund: "mandantId" };
  if (!MITGLIED_ROLLEN.includes(rolle)) return { ok: false, grund: "rolle" };
  if (!MITGLIED_STATUS.includes(status) || status === "entzogen")
    return { ok: false, grund: "status" };
  if (person !== null && (typeof person !== "string" || !person.trim()))
    return { ok: false, grund: "person" };

  const konto = await accountLesenPerId(store, accountId);
  if (!konto) return { ok: false, grund: "unbekannterAccount" };

  const schluessel = mitgliedSchluessel(accountId, raum);

  return nacheinander(schluessel, async () => {
    const vorhanden = await store.get(schluessel, { type: "json" });
    /* Auch eine entzogene Mitgliedschaft steht im Weg: Sie ist der Beleg,
       dass es sie gab. Eine Wiederaufnahme ist ein eigener Vorgang — sie
       soll den Grabstein nicht stillschweigend überschreiben. */
    /* Dieser eigene Vorgang ist nur das Betreiberwerkzeug (betreiber-wiedererteilung.mjs): derselbe Grabstein, dieselbe
       Person im selben Betrieb; der entzogene Stand bleibt als Vorgeschichte im Datensatz. */
    const grabstein = vorhanden && ersetztEntzogene === true && vorhanden.status === "entzogen"
      && vorhanden.accountId === accountId && vorhanden.raum === raum && vorhanden.mandantId === mandantId.trim()
      && vorhanden.person === person ? vorhanden : null;
    if (vorhanden && !grabstein) return { ok: false, grund: "vorhanden" };

    /* Die Generation dieser Beziehung. Beim ersten Mal entsteht der Lauf
       mit 1; nach einem Entzug steht dort schon eine höhere Zahl, und die
       neue Mitgliedschaft bekommt sie. Sie wird NICHT aus den Angaben des
       Aufrufers genommen — dieses Feld gibt es dort nicht. */
    const generation = await laufSichern(store, accountId, raum);

    const nun = jetztISO();
    const mitgliedschaft = {
      accountId, raum, betrieb, mandantId: mandantId.trim(),
      generation,
      person, rolle, einheit,
      status,
      eingeladenVon: eingeladenVon || null,
      eingeladenAm: nun,
      aktiviertAm: status === "aktiv" ? nun : null,
      entzogenAm: null,
      ...(grabstein ? { fruehere: [...(Array.isArray(grabstein.fruehere) ? grabstein.fruehere : []),
        { generation: grabstein.generation, rolle: grabstein.rolle, entzogenAm: grabstein.entzogenAm }] } : {}),
    };

    /* Wie beim Account: erst die Wahrheit, dann der Zeiger. Bleibt der
       Zeiger aus, fehlt der Raumliste ein Eintrag — die Mitgliedschaft
       selbst ist aber vollständig und über Account und Raum auffindbar.
       Umgekehrt zeigte ein Zeiger auf nichts. */
    try {
      await store.setJSON(schluessel, mitgliedschaft);
    } catch (e) {
      throw new AblageFehler(
        `Mitgliedschaft konnte nicht abgelegt werden: ${e && e.message}`, e);
    }
    try {
      await store.setJSON(raummitgliedSchluessel(raum, accountId), { accountId, raum });
    } catch (e) {
      let zurueck = "zurückgenommen";
      try { if (grabstein) await store.setJSON(schluessel, grabstein); else await store.delete(schluessel); }
      catch (e2) { zurueck = `NICHT zurückgenommen (${e2 && e2.message})`; }
      throw new AblageFehler(
        `Raumzeiger konnte nicht abgelegt werden: ${e && e.message} — Mitgliedschaft ${zurueck}`, e);
    }
    return { ok: true, mitgliedschaft };
  });
}

/**
 * Genau diese Mitgliedschaft — oder null.
 *
 * Kein Rückfall auf „die erste", kein „wenn es nur einen Raum gibt, dann
 * eben den". Wer nach Raum Y fragt und nur in Raum X Mitglied ist,
 * bekommt nichts. Jede Bequemlichkeit an dieser Stelle wäre ein Weg von
 * einem Betrieb in einen anderen.
 *
 * Die Prüfung am Ende — der Datensatz muss die gestellte Frage bestätigen —
 * ist nicht nur Vorsicht gegen einen verfälschten Inhalt. Die Dateiablage
 * unterscheidet auf Windows und macOS keine Groß- und Kleinschreibung:
 * `mitglied:a_x:t-RAUM-A` trifft dort denselben Datensatz wie
 * `mitglied:a_x:t-raum-a`. Der Schlüssel allein ist also nicht überall
 * eindeutig; erst der Inhalt bindet die Mitgliedschaft an Account und Raum.
 * @returns {Promise<object|null>}
 */
export async function mitgliedschaftLesen(store, accountId, raum) {
  if (!accountId || typeof accountId !== "string") return null;
  if (typeof raum !== "string" || !raum) return null;
  const m = await store.get(mitgliedSchluessel(accountId, raum), { type: "json" })
    .catch(() => null);
  if (!m) return null;
  /* Der Datensatz muss zu der Frage passen, die gestellt wurde. */
  if (m.accountId !== accountId || m.raum !== raum) return null;
  return m;
}

/**
 * Wie mitgliedschaftLesen, reicht aber Ablage- und JSON-Fehler weiter.
 * Nur ein wirklich fehlender Datensatz (ENOENT) ergibt null.
 * @returns {Promise<object|null>}
 */
export async function mitgliedschaftLesenStreng(store, accountId, raum) {
  if (!accountId || typeof accountId !== "string") return null;
  if (typeof raum !== "string" || !raum) return null;
  const m = await store.get(mitgliedSchluessel(accountId, raum), { type: "json" });
  if (!m) return null;
  /* Der Datensatz muss zu der Frage passen, die gestellt wurde. */
  if (m.accountId !== accountId || m.raum !== raum) return null;
  return m;
}

/**
 * Alle Mitgliedschaften eines Accounts. Diese Liste beantwortet die Frage
 * „welche Arbeitsbereiche habe ich" — und sie darf niemals einem Betrieb
 * gezeigt werden: Dass jemand noch woanders arbeitet, ist seine Sache.
 * @param {object} store
 * @param {string} accountId
 * @param {{nurAktive?: boolean}} [wahl]
 * @returns {Promise<object[]>}
 */
export async function mitgliedschaftenDesAccounts(store, accountId, wahl = {}) {
  const { nurAktive = false } = wahl;
  if (!accountId || typeof accountId !== "string") return [];
  const aus = [];
  try {
    const { blobs } = await store.list({ prefix: `${MITGLIED}${accountId}:` });
    for (const b of blobs) {
      const m = await store.get(b.key, { type: "json" }).catch(() => null);
      if (!m || m.accountId !== accountId) continue;
      if (nurAktive && m.status !== "aktiv") continue;
      aus.push(m);
    }
  } catch { /* keine Mitgliedschaften */ }
  return aus.sort((a, b) => String(a.raum).localeCompare(String(b.raum)));
}

/**
 * Alle Mitgliedschaften eines Raums. Der Raumzeiger ist nur der Wegweiser;
 * gelesen wird jede Mitgliedschaft selbst. Ein Zeiger ohne Mitgliedschaft
 * wird übersprungen — der Index darf keine zweite Wahrheit erzählen.
 * @param {object} store
 * @param {string} raum
 * @param {{nurAktive?: boolean, streng?: boolean}} [wahl]
 * @returns {Promise<object[]>}
 */
export async function mitgliedschaftenDesRaums(store, raum, wahl = {}) {
  /* `streng`: ein Lesefehler der Liste wird weitergereicht statt als „keine Mitgliedschaften" zu gelten
     (Zugangsliste der Leitung: lieber 503 als eine stille Lücke). */
  const { nurAktive = false, streng = false } = wahl;
  if (typeof raum !== "string" || !raum) return [];
  const aus = [];
  try {
    const { blobs } = await store.list({ prefix: `${RAUMMITGLIED}${raum}:` });
    for (const b of blobs) {
      const accountId = b.key.slice(`${RAUMMITGLIED}${raum}:`.length);
      const m = streng
        ? await mitgliedschaftLesenStreng(store, accountId, raum)
        : await mitgliedschaftLesen(store, accountId, raum);
      if (!m) continue;
      if (nurAktive && m.status !== "aktiv") continue;
      aus.push(m);
    }
  } catch (e) { if (streng) throw e; /* sonst: keine Mitgliedschaften */ }
  return aus.sort((a, b) => String(a.accountId).localeCompare(String(b.accountId)));
}

/* --------------------------------------------------------------------------
   ZUSTÄNDE EINER MITGLIEDSCHAFT

   Was hier fehlt, fehlt mit Absicht: eine Funktion, die die Rolle einer
   bestehenden Mitgliedschaft ändert. Eine Rolle wechselt, indem die alte
   Mitgliedschaft entzogen und eine neue ausgesprochen wird — dann steht im
   Protokoll, wer wann welchen Rang hatte. Ein `rolleSetzen()` wäre der
   kürzeste Weg, einen Rang beiläufig zu heben, und der Grabstein, der das
   belegen müsste, entstünde nie.

   Drei Zustände, drei erlaubte Wege — und keine Sprünge daneben. „entzogen"
   ist eine Endstation und bleibt als Grabstein liegen: Das Protokoll soll
   beantworten können, wer wann Zugang hatte, eine Sitzungsprüfung soll den
   Entzug sehen, und eine späte Wiederaufnahme soll ein eigener Vorgang
   sein und kein stilles Überschreiben.
   -------------------------------------------------------------------------- */

const UEBERGAENGE = {
  eingeladen: ["aktiv", "entzogen"],
  aktiv: ["entzogen"],
  entzogen: [],
};

async function statusSetzen(store, accountId, raum, ziel, zusatz,
  { laufWeiterZaehlen = false } = {}) {
  const schluessel = mitgliedSchluessel(accountId, raum);
  return nacheinander(schluessel, async () => {
    const m = await mitgliedschaftLesen(store, accountId, raum);
    if (!m) return { ok: false, grund: "unbekannt" };
    if (m.status === ziel) return { ok: true, mitgliedschaft: m, unveraendert: true };
    if (!(UEBERGAENGE[m.status] || []).includes(ziel))
      return { ok: false, grund: `uebergang:${m.status}->${ziel}` };

    /* Beim Entzug ZUERST die Generation weiterzählen, dann den Status
       schreiben. Scheitert das Zählen, wirft es — dann bleibt der Zustand,
       wie er war, und der Entzug ist sichtbar nicht geschehen. Scheitert
       danach das Schreiben des Status, ist die Mitgliedschaft unbrauchbar
       (ihre Generation passt nicht mehr) und nicht etwa weiter gültig.
       Die Begründung steht ausführlich beim Generationsanker. */
    if (laufWeiterZaehlen) await laufWeiter(store, accountId, raum);

    const neu = { ...m, status: ziel, ...zusatz };
    try {
      await store.setJSON(schluessel, neu);
    } catch (e) {
      throw new AblageFehler(
        `Zustand konnte nicht geschrieben werden: ${e && e.message}`, e);
    }
    return { ok: true, mitgliedschaft: neu };
  });
}

/** Eingeladen → aktiv. Der Zeitpunkt bleibt am Datensatz. */
export const mitgliedschaftAktivieren = (store, accountId, raum) =>
  statusSetzen(store, accountId, raum, "aktiv", { aktiviertAm: jetztISO() });

/** Eingeladen oder aktiv → entzogen. Der Datensatz bleibt. */
export const mitgliedschaftEntziehen = async (store, accountId, raum, { grund = "" } = {}) => {
  /* `entzugsGrund` nur, wo der Entzug kein bewusster Einzelakt war (S1: Rückkehr); sonst fällt ein alter Wert weg. */
  const erg = await statusSetzen(store, accountId, raum, "entzogen", { entzogenAm: jetztISO(), entzugsGrund: grund || undefined },
    { laufWeiterZaehlen: true });
  /* SI-P1: Mit der Mitgliedschaft enden die Sicherungsschlüssel, die dieses Konto für diesen Raum angelegt hat. */
  if (erg && erg.ok) {
    const sk = await schluesselDesKontosWiderrufen(accountId, "ersteller-berechtigung", raum);
    /* BE-1 (kontowiderrufbuch.mjs): Lauf und Status stehen schon in der Ablage (statusSetzen); jetzt die
       Mindestgeneration der Beziehung ins Konto-Widerrufbuch — der Lauf nach dem Entzug, mindestens die Generation des
       Grabsteins + 1. Scheitert das Buch, bleibt der Entzug wirksam (siehe accountSperren). */
    const lauf = await mitgliedlaufLesen(store, accountId, raum).catch(() => ({ ok: false }));
    const grab = Number.isInteger(erg.mitgliedschaft && erg.mitgliedschaft.generation) ? erg.mitgliedschaft.generation + 1 : 2;
    const ausLauf = "generation" in lauf && Number.isInteger(lauf.generation) ? lauf.generation : 0;
    /* Generationen, keine Ränge: der größere der beiden Werte (das Buch senkt ohnehin nie). */
    const kontobuch = await mitgliedEntzugVermerken(store, accountId, raum, ausLauf > grab ? ausLauf : grab);
    return { ...erg, sicherungsschluessel: sk, kontobuch, ...(kontobuch.geschrieben ? {} : { widerrufWirksam: true }) };
  }
  return erg;
};
