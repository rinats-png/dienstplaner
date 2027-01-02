/* ==========================================================================
   TOKEN — ein Recht, genau einmal, mit Frist

   Vier Vorgänge brauchen dasselbe: einen Schlüssel, der genau einmal etwas
   erlaubt und danach wertlos ist.

     einladung       ein Zugang zu einem Betrieb entsteht        7 Tage
     verifizierung   eine Adresse wird als erreichbar bestätigt  24 Stunden
     zuruecksetzen   ein Passwort wird neu gesetzt               30 Minuten
     einrichten      das erste Passwort wird gesetzt             15 Minuten

   Der vierte kam später dazu und ist der kürzeste. Er entsteht nicht durch
   eine Mail, sondern als Antwort auf eine gerade eingelöste
   Adressbestätigung: Wer den Link aus der Mail hatte, bekommt damit den
   Nachweis, dass er sein erstes Passwort setzen darf. Ohne ihn wäre die
   Passwortsetzung auf eine Kontokennung angewiesen — und eine Kennung ist
   in dieser Architektur ausdrücklich keine Berechtigung.

   Fünfzehn Minuten, weil der Nachweis nur die Spanne zwischen zwei
   Formularen überbrücken muss. Wer länger braucht, fordert einen neuen
   Bestätigungslink an — das kostet nichts und ist derselbe Weg wie vorher.

   Drei Dateien dafür wären drei Kopien derselben Sorgfalt. Deshalb eine
   Mechanik mit einem Zweck als Parameter — und der Zweck ist Teil der
   Prüfung, nicht nur eine Beschriftung.

   ---------------------------------------------------------------------------
   Die vier Eigenschaften, ohne die ein Link eine offene Tür wäre

   Gehasht abgelegt — im Speicher liegt nur die Prüfsumme. Wer den
   Datenbestand liest, kann daraus keinen einzigen Link bauen; dieselbe
   Überlegung wie bei den Zugangscodes.

   Einmalig — beim Einlösen wird der Eintrag gelöscht, BEVOR über ihn
   geurteilt wird. Ein zweiter Klick findet nichts mehr vor.

   Das allein genügt aber nicht, und diese Prüfung hat es gezeigt: Acht
   gleichzeitige Einlösungen lasen alle denselben Eintrag, bevor die erste
   ihn löschte — und alle acht kamen durch. Die Dateiablage kennt kein
   bedingtes Schreiben, also lässt sich der Wettlauf nicht über einen
   Vergleich beim Schreiben entscheiden. Was hilft, ist dieselbe Antwort
   wie bei der Bremse in schutz.mjs: Innerhalb eines Prozesses ist
   JavaScript einfädig, und der Server läuft als genau ein Node-Prozess je
   Container. Eine prozesslokale Reihe je Schlüssel macht aus acht
   gleichzeitigen Versuchen acht aufeinanderfolgende — der erste findet den
   Eintrag, die übrigen finden nichts mehr.

   Wer eines Tages mehrere Instanzen fährt, braucht dafür bedingtes
   Schreiben in der Ablage. Diese Reihe ist die Untergrenze, nicht das
   Ziel — und sie ist genau die Grenze, die auch die Bremse hat.

   Befristet — die Frist gehört zum Eintrag und wird serverseitig
   gesetzt. Kein Aufrufer von außen kann sie verlängern; `FRISTEN` ist die
   einzige Quelle.

   Mit Laufnummer je Zweck — jeder Vorgang zählt seine Ausstellungen. Ein
   Token trägt die Nummer, unter der es entstand, und gilt nur, solange
   sie stimmt. Wer neu einlädt, entwertet damit jeden früheren
   Einladungslink, auch wenn dessen Frist noch liefe.

   Getrennt je Zweck, und das ist der Unterschied zum Entwurf vom August:
   Dort zählte eine gemeinsame Nummer am Konto. Eine neue Einladung
   entwertete damit einen laufenden Passwort-Reset — zwei Vorgänge, die
   nichts miteinander zu tun haben, hingen an einem Zähler. Hier hat jeder
   Zweck seinen eigenen.

   ---------------------------------------------------------------------------
   Der Aktivierungscode

   Wo kein Link ankommt — ein Telefon ohne Postfach, eine Adresse, die
   erst eingerichtet wird —, gibt es denselben Vorgang zum Abtippen:

     XXXX-XXXX-XXXX

   Zwei Eigenschaften machen ihn tragbar. Er ist an die normalisierte
   Adresse gebunden: Der Prüfwert entsteht aus Adresse UND Code, ein
   gefundener Code allein trifft also nichts. Und er gehört zur selben
   Einladung wie der Link — wer einen der beiden Wege geht, verbraucht
   beide.

   Zwölf Zeichen aus einem 25er-Alphabet sind rund 56 Bit. Das trägt gegen
   Raten nur zusammen mit einer harten Bremse am Endpunkt; die gehört
   dorthin und nicht hierher. Diese Datei stellt die Mechanik, nicht den
   Schutz vor Massenversuchen.
   ========================================================================== */

import { createHash, randomBytes } from "node:crypto";
import { mailNormieren } from "./adressen.mjs";
import { vorgang } from "./schreibhalt.mjs";

const PRAEFIX = "token:";
const CODE_PRAEFIX = "tokencode:";

const hash = (s) => createHash("sha256").update(String(s)).digest("hex");

/** Die Zwecke. Was hier nicht steht, gibt es nicht. */
export const ZWECKE = ["einladung", "verifizierung", "zuruecksetzen", "einrichten"];

/**
 * Die Fristen in Minuten — die einzige Quelle. Bewusst keine Angabe von
 * außen: Eine Frist, die der Aufrufer setzt, ist irgendwann eine Frist,
 * die der Angreifer setzt.
 */
export const FRISTEN = {
  einladung: 7 * 24 * 60,      // 7 × 24 Stunden
  verifizierung: 24 * 60,      // 24 Stunden
  zuruecksetzen: 30,           // 30 Minuten
  einrichten: 15,              // 15 Minuten
};

/* Verwechslungsarm: ohne 0/O, 1/I/L, 2/Z, 5/S, 8/B. Dasselbe Alphabet wie
   bei den Zugangscodes — wer einen Code am Telefon vorliest, soll nicht
   raten müssen, ob „Null" oder „O" gemeint ist. */
const CODE_ALPHABET = "ACDEFGHJKMNPQRTUVWXY34679";
const CODE_BLOCK = 4;
const CODE_BLOECKE = 3;

/** Die Form eines Aktivierungscodes: drei Blöcke aus vier Zeichen. */
export const CODE_FORM = new RegExp(
  `^[${CODE_ALPHABET}]{${CODE_BLOCK}}(?:-[${CODE_ALPHABET}]{${CODE_BLOCK}}){${CODE_BLOECKE - 1}}$`);

/** Ein Code in Vergleichsform: Großbuchstaben, Trennstriche egal. */
export const codeNormieren = (code) =>
  String(code ?? "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");

/**
 * Der Prüfwert eines Codes. Adresse und Code gehen zusammen hinein — ein
 * Code ohne die passende Adresse trifft damit nichts, auch wenn er richtig
 * geraten wäre.
 */
const codeSchluessel = (email, code) =>
  CODE_PRAEFIX + hash(`${mailNormieren(email)}:${codeNormieren(code)}`);

/** Ein neuer Aktivierungscode — die einzige Stelle, an der er im Klartext entsteht. */
function codeErzeugen() {
  const bloecke = [];
  for (let b = 0; b < CODE_BLOECKE; b++) {
    /* Verwerfendes Ziehen statt Modulo: 256 % 25 ≠ 0, ein Modulo würde die
       ersten Zeichen des Alphabets leicht bevorzugen. Bei einem Geheimnis
       zählt auch eine kleine Schieflage. */
    let block = "";
    while (block.length < CODE_BLOCK) {
      for (const byte of randomBytes(CODE_BLOCK * 2)) {
        if (byte >= 250) continue;                 // 250 = 10 × 25
        block += CODE_ALPHABET[byte % CODE_ALPHABET.length];
        if (block.length === CODE_BLOCK) break;
      }
    }
    bloecke.push(block);
  }
  return bloecke.join("-");
}

/* --------------------------------------------------------------------------
   LAUFNUMMERN JE ZWECK

   Der Träger ist ein Objekt `{ einladung: 3, zuruecksetzen: 1 }`. Es lebt
   dort, wo der Vorgang hingehört — später am Konto, in den Prüfungen in
   einem einfachen Objekt. Diese Datei rechnet damit, sie speichert es
   nicht: Wer die Nummer hochzählt, schreibt sie selbst fort, in demselben
   Vorgang, in dem er das Konto ohnehin anfasst.
   -------------------------------------------------------------------------- */

/** Die aktuelle Laufnummer eines Zwecks. Fehlt sie, ist sie 0. */
export function laufnummer(nummern, zweck) {
  const n = nummern && Number(nummern[zweck]);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/**
 * Die nächste Laufnummer eines Zwecks — als neues Objekt, damit kein
 * Aufrufer versehentlich einen fremden Zähler mitverändert.
 * @returns {{nummern: object, nr: number}}
 */
export function naechsteLaufnummer(nummern, zweck) {
  const nr = laufnummer(nummern, zweck) + 1;
  return { nummern: { ...(nummern || {}), [zweck]: nr }, nr };
}

/* --------------------------------------------------------------------------
   EINE REIHE JE SCHLÜSSEL

   Zwei Einlösungen desselben Vorgangs dürfen sich nicht überlappen. Ohne
   bedingtes Schreiben in der Ablage bleibt nur, sie im Prozess
   hintereinander zu stellen: Wer als Zweiter kommt, wartet auf den Ersten
   und liest danach ins Leere.

   Die Karte hält nur die laufenden Vorgänge; jeder räumt sich selbst weg.
   -------------------------------------------------------------------------- */
const reihe = new Map();

/* Schreib-Halt (schreibhalt.mjs, WP-28c): gehalten wird vor dem Eintritt in die Reihe; wer darin steht, läuft durch. */
function nacheinander(schluessel, arbeit) {
  return vorgang(() => nacheinanderInReihe(schluessel, arbeit));
}

function nacheinanderInReihe(schluessel, arbeit) {
  const davor = reihe.get(schluessel) || Promise.resolve();
  const lauf = davor.then(arbeit, arbeit);
  /* Auch ein Fehlschlag darf die Reihe nicht abreißen lassen. */
  const warten = lauf.then(() => {}, () => {});
  reihe.set(schluessel, warten);
  warten.then(() => { if (reihe.get(schluessel) === warten) reihe.delete(schluessel); });
  return lauf;
}

/* --------------------------------------------------------------------------
   AUSSTELLEN UND EINLÖSEN
   -------------------------------------------------------------------------- */

/**
 * Stellt ein Token aus. Gibt das Token zurück — die einzige Stelle, an der
 * es im Klartext existiert.
 *
 * `zweck` und `nr` sind fachlich Pflicht; fehlt der Zweck, wirft die
 * Funktion. Im Typ stehen sie als wahlfrei, weil der Aufruf ohne Argument
 * syntaktisch möglich ist — geprüft wird zur Laufzeit.
 *
 * @param {object} store  Ablage (getStore)
 * @param {{zweck?: string, nr?: number, inhalt?: object, mitCode?: boolean,
 *          email?: (string|null), jetzt?: () => number}} [o]
 * @returns {Promise<{token: string, code: (string|null), bis: number, schluessel: string}>}
 */
export async function tokenAusstellen(store, { zweck, nr, inhalt = {}, mitCode = false,
  email = null, jetzt = Date.now } = {}) {
  if (!ZWECKE.includes(zweck)) throw new Error(`Token: unbekannter Zweck „${zweck}"`);
  const minuten = FRISTEN[zweck];
  const token = randomBytes(32).toString("base64url");
  const bis = jetzt() + minuten * 60 * 1000;
  const schluessel = PRAEFIX + hash(token);

  let code = null;
  let codeS = null;
  if (mitCode) {
    if (!mailNormieren(email)) throw new Error("Token: ein Code braucht eine Adresse");
    code = codeErzeugen();
    codeS = codeSchluessel(email, code);
  }

  const eintrag = {
    zweck, nr: Number(nr) || 0, bis,
    angelegt: new Date(jetzt()).toISOString(),
    ...inhalt,
    /* Der Zeiger auf den Codeeintrag, damit das Einlösen des Links auch
       den Code entwertet. Kein Code darin, nur sein Ablageort. */
    ...(codeS ? { codeSchluessel: codeS } : {}),
  };
  await store.setJSON(schluessel, eintrag);
  if (codeS) await store.setJSON(codeS, { tokenSchluessel: schluessel, zweck, bis });

  return { token, code, bis, schluessel };
}

/* --------------------------------------------------------------------------
   NACHWEISBAR ENTWERTET (WP-18, Review-Auflage M2)

   Bis November 2026 schluckte `verbrauchen` einen Löschfehler: Das Token
   galt als verbraucht, blieb aber in der Ablage liegen — und ließ sich mit
   dem nächsten Versuch ein zweites Mal einlösen. Jetzt gilt: Eingelöst ist
   nur, was nachweisbar aus dem Umlauf ist. Scheitert das Löschen,
     - gibt es kein Ergebnis (`grund: "nicht-entwertet"`, der Aufrufer
       antwortet 503),
     - und das Token bleibt gesperrt: ein Sperrvermerk in der Ablage
       (`tokensperre:<Prüfsumme>`, gilt bis zur Frist des Tokens) und
       zusätzlich im Speicher dieses Prozesses, falls auch der Vermerk nicht
       geschrieben werden kann. Jeder weitere Versuch findet die Sperre.
   Die Grenze: Verweigert die Platte Löschen UND Schreiben, hält nur die
   prozesslokale Sperre — bis zum Neustart. Für Einladungen gibt es
   zusätzlich den Zustandsvermerk mit exklusivem Anlegen (einladungen.mjs),
   der VOR dem Löschen steht und deshalb auch dann hält.
   -------------------------------------------------------------------------- */
const SPERRE_PRAEFIX = "tokensperre:";
const gesperrt = new Set();
const sperrSchluessel = (schluessel) => SPERRE_PRAEFIX + String(schluessel).slice(PRAEFIX.length);

/** Ist dieser Tokenschlüssel gesperrt (prozesslokal oder per Vermerk)? Ein Lesefehler am Vermerk wirft. */
async function istGesperrt(store, schluessel) {
  if (gesperrt.has(schluessel)) return true;
  return !!(await store.get(sperrSchluessel(schluessel), { type: "json" }));
}

/**
 * Nimmt einen Eintrag endgültig aus dem Umlauf — den Token und, falls
 * vorhanden, den zugehörigen Code. Gelöscht wird, bevor geurteilt wird.
 * @returns {Promise<boolean>} true nur, wenn der Token nachweisbar gelöscht ist
 */
async function verbrauchen(store, schluessel, eintrag) {
  let ok = true;
  /* Unter Windows scheitert das Löschen einer Datei, die ein anderer Leser gerade offen hat, vorübergehend
     (EPERM/EBUSY/EACCES) — wie das Umbenennen in ablage.mjs. Drei kurze Wiederholungen (zusammen rund 30 ms),
     dann gilt es als gescheitert. */
  for (let versuch = 0; ; versuch++) {
    try { await store.delete(schluessel); break; }
    catch {
      if (versuch >= 3) { ok = false; break; }
      await new Promise((r) => setTimeout(r, 5 * (versuch + 1)));
    }
  }
  if (!ok) {
    gesperrt.add(schluessel);
    await store.setJSON(sperrSchluessel(schluessel), { bis: Number(eintrag && eintrag.bis) || 0 }).catch(() => {});
  }
  if (eintrag && eintrag.codeSchluessel)
    await store.delete(eintrag.codeSchluessel).catch(() => {});   // der Zeiger allein öffnet nichts (Token gesperrt)
  return ok;
}

/**
 * Löst ein Token ein: prüft Zweck, Frist und Laufnummer, verbraucht den
 * Vorgang und gibt den Eintrag zurück.
 *
 * Wer `null` bekommt, erfährt nicht, warum — abgelaufen, entwertet,
 * falscher Zweck und nie gewesen sehen von außen gleich aus. Wer den
 * Grund fürs Protokoll braucht, findet ihn in `grund`.
 *
 * @param {object} store
 * @param {unknown} token
 * @param {{zweck?: string, nummern?: (object|null), jetzt?: () => number}} [o]
 *   `nummern`: Laufnummern des Kontos; ohne Angabe wird nicht geprüft
 * @returns {Promise<{eintrag: object|null, grund: string|null}>}
 */
export async function tokenEinloesen(store, token, { zweck, nummern = null,
  jetzt = Date.now } = {}) {
  if (!token || typeof token !== "string" || token.length < 20)
    return { eintrag: null, grund: "form" };
  const schluessel = PRAEFIX + hash(token);
  return nacheinander(schluessel, async () => {
    try {
      const eintrag = await store.get(schluessel, { type: "json" });
      if (!eintrag) return { eintrag: null, grund: "unbekannt" };
      if (await istGesperrt(store, schluessel)) return { eintrag: null, grund: "gesperrt" };
      /* Erst verbrauchen, dann urteilen: Auch ein abgelaufenes oder
         zweckfremdes Token ist nach dem ersten Versuch weg. Sonst ließe
         sich an einem liegengebliebenen Link ausprobieren, welcher Zweck
         er einmal hatte. Nicht nachweisbar weg: kein Ergebnis (M2). */
      if (!(await verbrauchen(store, schluessel, eintrag))) return { eintrag: null, grund: "nicht-entwertet" };
      if (!(Number.isFinite(eintrag.bis) && eintrag.bis >= jetzt())) return { eintrag: null, grund: "abgelaufen" };
      if (zweck && eintrag.zweck !== zweck) return { eintrag: null, grund: "zweck" };
      if (nummern && laufnummer(nummern, eintrag.zweck) !== (Number(eintrag.nr) || 0))
        return { eintrag: null, grund: "entwertet" };
      return { eintrag, grund: null };
    } catch { return { eintrag: null, grund: "fehler" }; }
  });
}

/**
 * Sieht einen Vorgang an, ohne ihn zu verbrauchen.
 *
 * ACHTUNG, und das ist der ganze Sinn dieses Absatzes: Ein Blick ist KEINE
 * Berechtigung. Diese Funktion beantwortet nur die Frage „zu wem gehört
 * dieser Schlüssel, wenn er gerade gültig ist" — damit ein Aufrufer den
 * Kontext kennt, den er für eine Prüfung braucht. Wer auf ihr Ergebnis hin
 * etwas erlaubt, hat die Einmaligkeit ausgehebelt: Zwischen Blick und
 * Handlung kann derselbe Schlüssel beliebig oft angesehen werden.
 *
 * Erlaubt wird ausschließlich nach `tokenEinloesen`. Der Blick dient dem
 * einen Fall, in dem das nicht reicht: Die Passwortregel braucht die Adresse
 * des Kontos, und ein Tippfehler im Passwort darf keinen Link verbrennen
 * (registrierung.mjs). Geprüft wird hier dasselbe wie beim Einlösen — Frist,
 * Zweck, Laufnummer —, nur ohne zu löschen.
 *
 * @param {object} store
 * @param {unknown} token
 * @param {{zweck?: string, nummern?: (object|null), jetzt?: () => number}} [o]
 * @returns {Promise<{eintrag: object|null, grund: string|null}>}
 */
export async function tokenAnsehen(store, token, { zweck, nummern = null,
  jetzt = Date.now } = {}) {
  if (!token || typeof token !== "string" || token.length < 20)
    return { eintrag: null, grund: "form" };
  try {
    const eintrag = await store.get(PRAEFIX + hash(token), { type: "json" });
    if (!eintrag) return { eintrag: null, grund: "unbekannt" };
    if (await istGesperrt(store, PRAEFIX + hash(token))) return { eintrag: null, grund: "gesperrt" };
    if (!(Number.isFinite(eintrag.bis) && eintrag.bis >= jetzt())) return { eintrag: null, grund: "abgelaufen" };
    if (zweck && eintrag.zweck !== zweck) return { eintrag: null, grund: "zweck" };
    if (nummern && laufnummer(nummern, eintrag.zweck) !== (Number(eintrag.nr) || 0))
      return { eintrag: null, grund: "entwertet" };
    return { eintrag, grund: null };
  } catch { return { eintrag: null, grund: "fehler" }; }
}

/**
 * Löst einen Aktivierungscode ein — derselbe Vorgang, anderer Weg hinein.
 * Adresse und Code müssen zusammenpassen; danach gelten dieselben
 * Prüfungen wie beim Link, und beide Wege sind verbraucht.
 *
 * @param {object} store
 * @param {unknown} email
 * @param {unknown} code
 * @param {{zweck?: string, nummern?: (object|null), jetzt?: () => number}} [o]
 * @returns {Promise<{eintrag: object|null, grund: string|null}>}
 */
export async function codeEinloesen(store, email, code, { zweck, nummern = null,
  jetzt = Date.now } = {}) {
  const norm = codeNormieren(code);
  if (!mailNormieren(email) || norm.length !== CODE_BLOCK * CODE_BLOECKE)
    return { eintrag: null, grund: "form" };
  const codeS = codeSchluessel(email, code);
  /* Dieselbe Reihe wie beim Link — und über denselben Schlüssel, damit
     Link und Code sich nicht gegenseitig überholen können. */
  return nacheinander(codeS, async () => {
    try {
      const zeiger = await store.get(codeS, { type: "json" });
      if (!zeiger || !zeiger.tokenSchluessel) {
        /* Ein Fehlversuch hat nichts weggeräumt — es gibt nichts. Der
           Aufrufer bremst; hier gibt es nichts zu tun. */
        return { eintrag: null, grund: "unbekannt" };
      }
      /* Der Code ist verbraucht, sobald er richtig war — auch wenn der
         Vorgang selbst abgelaufen ist. */
      await store.delete(codeS).catch(() => {});
      /* Und nun in die Reihe des Vorgangs selbst: Sonst könnten Link und
         Code in getrennten Reihen laufen und sich überholen — beide
         Wege gehören zu einer Einladung, also auch zu einer Reihe.
         Kein Verklemmen: Der Linkweg wartet nie auf einen Codeschlüssel. */
      return nacheinander(zeiger.tokenSchluessel, async () => {
        const eintrag = await store.get(zeiger.tokenSchluessel, { type: "json" });
        if (!eintrag) return { eintrag: null, grund: "unbekannt" };
        if (await istGesperrt(store, zeiger.tokenSchluessel)) return { eintrag: null, grund: "gesperrt" };
        /* N-3 (Review WP-18): den Eintrag übergeben — sonst stünde der Sperrvermerk mit `bis: 0`, und
           tokenAufraeumen räumte ihn weg, während das Token selbst noch gilt. */
        if (!(await verbrauchen(store, zeiger.tokenSchluessel, eintrag)))
          return { eintrag: null, grund: "nicht-entwertet" };
        if (!(Number.isFinite(eintrag.bis) && eintrag.bis >= jetzt())) return { eintrag: null, grund: "abgelaufen" };
        if (zweck && eintrag.zweck !== zweck) return { eintrag: null, grund: "zweck" };
        if (nummern && laufnummer(nummern, eintrag.zweck) !== (Number(eintrag.nr) || 0))
          return { eintrag: null, grund: "entwertet" };
        return { eintrag, grund: null };
      });
    } catch { return { eintrag: null, grund: "fehler" }; }
  });
}

/**
 * Räumt abgelaufene Vorgänge weg. Beiläufig aufzurufen, nicht nötig für
 * die Sicherheit: Ein abgelaufener Eintrag lässt niemanden herein.
 * @returns {Promise<number>} wie viele entfernt wurden
 */
export async function tokenAufraeumen(store, { jetzt = Date.now } = {}) {
  let weg = 0;
  for (const praefix of [PRAEFIX, CODE_PRAEFIX, SPERRE_PRAEFIX]) {
    try {
      const { blobs } = await store.list({ prefix: praefix });
      for (const b of blobs) {
        const e = await store.get(b.key, { type: "json" }).catch(() => null);
        if (e && Number(e.bis) < jetzt()) { await store.delete(b.key).catch(() => {}); weg++; }
      }
    } catch { /* Aufräumen darf nie eine Anfrage scheitern lassen */ }
  }
  return weg;
}
