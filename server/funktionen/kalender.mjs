import { getStore } from "../lib/ablage.mjs";
import { createHash, randomBytes } from "node:crypto";
import { DIENSTART_BEGINN, DIENSTART_ENDE } from "../lib/gestalt.mjs";
import { bremse, kennung, kennungPerson, herkunftErlaubt, zuVielAntwort, protokoll } from "../lib/schutz.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { bestandLesen, bestandLesenStreng, voruebergehend, platzFuerGanzenStand, KORREKTUR_SPEICHER } from "../lib/bestand.mjs";
import { eigenerMandant, wirksameRolle, sitzungsRolleBekannt, rolleBekannt } from "../lib/rechte.mjs";
import { heuteBerlin } from "../lib/zeiterfassung.mjs";
import { aktivePerson } from "../lib/personengueltig.mjs";
import { feedTermine } from "../lib/kalenderfeed.mjs";
import { wirkungsRaumMerken } from "../lib/wirkungsraum.mjs";
import { feedHerkunftAus, feedHerkunftGilt } from "../lib/feedherkunft.mjs";
import { widerrufstandZuFuer } from "../lib/widerrufstand-tor.mjs";
import { raumBedienbar, raumTor } from "../lib/loeschbuch.mjs";
import { leseFolgeVon } from "../lib/anwendungsfolge.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import { kalenderUmstellungAn, kalenderUmstellungStichtag, KALENDER_UMSTELLUNG_FRUEHESTENS, vertragsdatenAn } from "../lib/schalter.mjs";
import { vertragszugriffLaden } from "../lib/vertragsstatus-ablage.mjs";
import { istAltfeed, altlinkImSperrbuch, altlinkEntfernen } from "../lib/kalender-altlinks.mjs";
import { leseAnteil, LESEN_BELEGT } from "../lib/lesegrenze.mjs";
import { merkmalAus, sitzungBeenden } from "../lib/sitzungen.mjs";
import { rollenSitzungOhneFaktor } from "../lib/betreiber-zweifaktor.mjs";

/* ==========================================================================
   KALENDER-FEED

   Der Dienstplan landet dort, wo die Leute ohnehin hinschauen: im eigenen
   Kalender auf dem Telefon. Einmal abonniert, aktualisiert er sich von
   selbst — auch wenn sich der Plan ändert.

   Zwei Entscheidungen, die den Unterschied machen:

   Der Feed hängt an einem eigenen Geheimnis, nicht an der Anmeldung. Sonst
   müsste der Kalender die Sitzung erneuern, was er nicht kann. Das Geheimnis
   lässt sich einzeln zurückziehen, ohne den Zugang zu ändern.

   Der Feed zeigt nur die eigenen Dienste. Kein Kollege, keine Besetzung,
   keine Abwesenheitsgründe — ein abonnierter Kalender ist am Ende eine
   Datei auf einem fremden Gerät.

   WP-24: Der Feed ist live. Die Termine rechnet der Server bei jedem Abruf
   aus dem aktuellen Bestand (lib/kalenderfeed.mjs), nicht mehr das Gerät beim
   Einrichten. Ein geänderter Plan erreicht den Kalender mit dem nächsten
   Abruf; ein Gerät kann dem Feed keinen Inhalt mehr unterschieben. Der Feed
   trägt seine Herkunft (Konto und Mitgliedschaft oder Zugangscode, lib/
   feedherkunft.mjs): Sperre oder Entzug widerrufen ihn beim nächsten Abruf.
   ========================================================================== */

const store = () => getStore({ name: "centric", consistency: "strong" });

/* --------------------------------------------------------------------------
   WESSEN KALENDER — immer die eigene Person (Commit 3)

   Bis Oktober 2026 nahm „einrichten" die Person aus dem Rumpf, „alt"
   löschte jeden Feed, dessen Geheimnis man kannte, und „daten"/„loeschen"
   prüften nur den Raum: Mit dem Geheimnis einer Person aus einem anderen
   Betrieb ließ sich deren Feed überschreiben oder abschalten. Und weil
   Beschäftigte ihr Geheimnis nicht speichern konnten, blieb nach dem
   Neuladen jeder alte Feed gültig — ein weitergegebener Verweis ließ sich
   nicht mehr zurückziehen.

   Jetzt bestimmt die Sitzung die Person: Raum, Betrieb (mandantId) und
   Personenkennung. Eine personId im Rumpf zählt nicht. Je Person zeigt
   ein Index auf das eine aktive Geheimnis — nur als Hash:
     feedperson:<raum>:<mandantId>:<personId>  →  { hash, seit }
   Der Feed-Eintrag trägt dieselbe Bindung. Werte im Bestand (kalenderGeheim
   an der Person) entscheiden nie über Berechtigungen; sie sind nur, was die
   Oberfläche anzeigt.
   -------------------------------------------------------------------------- */
const NUR_EIGENE = "Den Kalender gibt es nur für die eigene Person.";
const indexSchluessel = (b) => `feedperson:${b.raum}:${b.mandantId}:${b.personId}`;

/** Die Bindung der Sitzung: Raum, eigener Betrieb, eigene Person — oder null. */
async function eigeneBindung(s, lesen) {
  if (!s || s.person === null || s.person === undefined || s.rolle === "betreiber") return null;
  /* Kein .catch: „nicht lesbar" ist nicht „nicht deine Person" (→ 503). */
  const gelesen = await lesen(s);
  const bestand = gelesen && gelesen.bestand;
  const m = bestand ? eigenerMandant(bestand, s) : null;
  if (!m || !Array.isArray(m.personen) || !m.personen.some((p) => p && String(p.id) === String(s.person))) return null;
  /* Ein alter Feed ohne Betriebskennung gehört nur dann sicher dieser
     Person, wenn ihre Kennung im Raum in keinem anderen Betrieb vorkommt. */
  const eindeutig = (bestand.mandanten || []).filter((x) => x && Array.isArray(x.personen)
    && x.personen.some((p) => p && String(p.id) === String(s.person))).length === 1;
  return { raum: s.bestand, mandantId: m.id, personId: String(s.person), eindeutig };
}

/** Gehört dieser Feed-Eintrag sicher der eigenen Person? */
function gehoertMir(eintrag, b) {
  if (!eintrag || eintrag.bestand !== b.raum || String(eintrag.personId) !== b.personId) return false;
  if (eintrag.mandantId) return eintrag.mandantId === b.mandantId;
  return b.eindeutig;                                   // Altfeed: nur bei eindeutiger Zuordnung
}

/* --------------------------------------------------------------------------
   GILT DER FEED NOCH? — bei jedem Abruf (Commit D1f)

   Das Geheimnis ist ein Bearer-Zugang ohne Sitzung. Es allein reicht nicht:
   Die Berechtigung dahinter muss jetzt noch bestehen. Bis D1f lieferte der
   Feed weiter, wenn die Person ausgetreten, gesperrt, anonymisiert oder
   aus dem Betrieb entfernt war — auch nach Löschen des Betriebs.

   Geprüft wird gegen den gespeicherten Kern (dort stehen die Personen):
   Raum vorhanden, Betrieb mit der Kennung des Feeds vorhanden, Person in
   genau diesem Betrieb, nicht anonymisiert, nicht gesperrt (status außer
   „aktiv" gilt als deaktiviert), nicht ausgetreten (Austrittstag zählt noch
   wie in imDienst), Rolle bekannt (BEKANNTE_ROLLEN aus rechte.mjs; ohne
   Angabe „mitarbeiter" wie in der Oberfläche; „betreiber" und „kunde" sind
   keine Rollen von Personen).

   Fehlt die Berechtigung, wird der Feed endgültig widerrufen (Commit D1g):
   feed:, feeddaten: und der genau zugehörige feedperson:-Index werden
   gelöscht. Kehrt die Person später zurück, gilt der alte Verweis nicht
   wieder — sie richtet einen neuen Feed ein. Ein weitergegebener Bearer-Link
   lebt damit nicht über einen Autoritätsentzug hinaus.

   Widerrufen wird nur bei eindeutigem fachlichem Befund. Ein Lesefehler der
   Ablage (nicht erreichbar, beschädigter Umschlag) ist keiner: Er wirft,
   endet im allgemeinen Fehlerzweig (500, protokolliert) und lässt den Feed
   unangetastet.

   Seit WP-24 zusätzlich: Konto, Mitgliedschaft und Generation bzw. der
   Zugangscode, aus dem der Feed eingerichtet wurde (lib/feedherkunft.mjs).
   Feeds aus der Zeit davor tragen keine Herkunft; sie widerruft die Sperre
   des Kontos oder Codes über den Index der Person (lib/feedwiderruf.mjs).
   -------------------------------------------------------------------------- */
async function feedBetrieb(raum) {
  /* Der vollständige Bestand in einem Durchgang (WP-24: auch für die Termine).
     Kein .catch: Ein Lesefehler wirft (500, bei einem unlesbaren Teil 503) und
     widerruft nichts; nur „den Raum gibt es nicht mehr“ ergibt null. */
  return (await bestandLesenStreng(store(), raum)) || null;
}

export function feedPersonGilt(bestand, eintrag, heute = heuteBerlin()) {
  /* `bestand` ist der Bestand selbst (nicht die Hülle von bestandLesen). */
  if (!bestand || !Array.isArray(bestand.mandanten) || !eintrag || !eintrag.mandantId) return false;
  const m = bestand.mandanten.filter((x) => x && x.id === eintrag.mandantId);
  if (m.length !== 1 || !Array.isArray(m[0].personen)) return false;
  /* Die Regel „gilt die Person im Betrieb noch" steht in lib/personengueltig.mjs (SI-P2): Feed und Sitzung fragen dieselbe. */
  const person = aktivePerson(m[0], eintrag.personId, heute);
  if (!person) return false;
  const rolle = person.rolle ?? "mitarbeiter";
  return typeof rolle === "string" && rolleBekannt(rolle) && rolle !== "betreiber" && rolle !== "kunde";
}

/** Ein Löschen mit Fehlerprotokoll (ohne Geheimnis im Text).
 * @returns {Promise<boolean>} */
async function loeschProtokolliert(schluessel, ort, k = null) {
  try {
    await store().delete(schluessel);
    return true;
  } catch (e) {
    await protokoll("fehler", k, ort, String(e && e.message || e).slice(0, 200)).catch(() => {});
    return false;
  }
}

/** Einen Feed endgültig widerrufen: feed:, feeddaten: und nur der
    feedperson:-Index, der genau auf diesen Hash zeigt (Altfeed ohne
    Betriebskennung, Commit D1f; fehlende Berechtigung, Commit D1g). */
async function feedEndgueltigWiderrufen(h, eintrag, k = null) {
  await feedWiderrufen(h, k);
  if (!eintrag || typeof eintrag.bestand !== "string" || !eintrag.bestand) return;
  let blobs = [];
  try {
    ({ blobs } = await store().list({ prefix: `feedperson:${eintrag.bestand}:` }));
  } catch (e) {
    await protokoll("fehler", k, "kalender/widerruf-liste", String(e && e.message || e).slice(0, 200)).catch(() => {});
    return;
  }
  for (const x of blobs || []) {
    let idx = null;
    try { idx = await store().get(x.key, { type: "json" }); }
    catch (e) { await protokoll("fehler", k, "kalender/widerruf-index", String(e && e.message || e).slice(0, 200)).catch(() => {}); continue; }
    if (idx && idx.hash === h) await loeschProtokolliert(x.key, "kalender/widerruf-index-loeschen", k);
  }
}

/** @returns {Promise<boolean>} */
async function feedWiderrufen(h, k = null) {
  const feedWeg = await loeschProtokolliert(`feed:${h}`, "kalender/widerruf-feed", k);
  const datenWeg = await loeschProtokolliert(`feeddaten:${h}`, "kalender/widerruf-feeddaten", k);
  return feedWeg && datenWeg;
}

/** Alle sicher eigenen Feeds außer `behalten` widerrufen — aktiver Index,
    mitgeschicktes Geheimnis, Altfeeds aus der Zeit vor dem Index.
    Hinweis: Unindizierte Altfeeds vor Commit 3 liegen unter `feed:<hash>`
    ohne Raumpraefix; daher bleibt der Abgleich über `feed:` mit strengem
    `gehoertMir(eintrag, b)` bis zu einer Schlüsselmigration nötig.
 * @returns {Promise<{weg: number, fehler: number}>} */
async function eigeneFeedsWiderrufen(b, behalten = null, zusaetzlich = null, k = null) {
  const ziele = new Set();
  let fehler = 0;
  try {
    const index = await store().get(indexSchluessel(b), { type: "json" });
    if (index && index.hash) ziele.add(index.hash);
  } catch (e) {
    fehler++;
    await protokoll("fehler", k, "kalender/eigen-index", String(e && e.message || e).slice(0, 200)).catch(() => {});
  }
  if (zusaetzlich) ziele.add(zusaetzlich);
  let altBlobs = [];
  try {
    ({ blobs: altBlobs } = await store().list({ prefix: "feed:" }));
  } catch (e) {
    fehler++;
    await protokoll("fehler", k, "kalender/eigen-liste", String(e && e.message || e).slice(0, 200)).catch(() => {});
  }
  for (const x of altBlobs || []) ziele.add(x.key.slice(5));
  let weg = 0;
  for (const h of ziele) {
    if (!h || h === behalten) continue;
    let eintrag = null;
    try { eintrag = await store().get(`feed:${h}`, { type: "json" }); }
    catch (e) {
      fehler++;
      await protokoll("fehler", k, "kalender/eigen-lesen", String(e && e.message || e).slice(0, 200)).catch(() => {});
      continue;
    }
    if (!gehoertMir(eintrag, b)) continue;               // fremd oder mehrdeutig: unangetastet
    if (await feedWiderrufen(h, k)) weg++;
    else fehler++;
  }
  return { weg, fehler };
}
const hash = (s) => createHash("sha256").update(String(s)).digest("hex");

/* --------------------------------------------------------------------------
   UMSTELLUNG DER ALTFEEDS (W80 F6 [S]; Betreiberentscheidung 04.12.2026 15:00, F6) — dunkel hinter
   CENTRIC_KALENDER_UMSTELLUNG (schalter.mjs); Ist-Stand und Ablauf: docs/acc45/W80-F6-KALENDER-UMSTELLUNG.md

   Altfeed = Eintrag ohne Herkunft (vor WP-24, feedherkunft.mjs). Ab dem Stichtag seines Betriebs (je Betrieb über
   CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE, nie vor KALENDER_UMSTELLUNG_FRUEHESTENS = 2026-12-25, NEU-3B; ohne Eintrag
   kein Stichtag, Altfeeds liefern weiter) antwortet ein Altfeed wie ein unbekanntes Geheimnis (404) — gelöscht wird
   nichts, damit nichts rückwirkend verloren geht. Wechselweg: „Neu erzeugen“ (POST /kalender/einrichten) legt einen Feed MIT Herkunft an
   und widerruft alle eigenen älteren sofort (eigeneFeedsWiderrufen). GET /kalender/umstellung nennt der eigenen
   Person Stichtag und Zahl ihrer Altlinks, der Leitung dazu nur die Zahl im eigenen Betrieb — nie ein Geheimnis,
   einen Hash oder eine Person.
   -------------------------------------------------------------------------- */
/* Altfeed-Erkennung und Bereinigung (W87 F16): server/lib/kalender-altlinks.mjs. */
/** Ist dieser Altfeed ab heute gesperrt? Nur mit Schalter und gültigem Stichtag seines Betriebs. */
function altfeedGesperrt(eintrag, heute) {
  if (!istAltfeed(eintrag)) return false;
  const tag = kalenderUmstellungStichtag(eintrag.bestand, eintrag.mandantId);
  return tag !== null && heute >= tag;
}
async function umstellungsStand(s, b) {
  const heute = heuteBerlin();
  const stichtag = kalenderUmstellungStichtag(b.raum, b.mandantId);
  /* Nacharbeit (2): keine Vollabfrage über alle Feeds. Seit Commit 3 trägt jeder Feed mit Betriebskennung einen Index je
     Person (feedperson:<raum>:<betrieb>:<person> → Hash); Feeds ohne Betriebskennung werden beim Abruf ohnehin widerrufen.
     Gelesen wird also nur der Index des eigenen Raums und Betriebs. Ein unlesbarer Eintrag wird übersprungen und gezählt. */
  let unlesbar = 0;
  const lies = async (k) => { try { return await store().get(k, { type: "json" }); } catch { unlesbar++; return null; } };
  const istLeitung = s.rolle === "leitung";
  const praefix = istLeitung ? `feedperson:${b.raum}:${b.mandantId}:` : indexSchluessel(b);
  const { blobs } = istLeitung ? await store().list({ prefix: praefix }) : { blobs: [{ key: praefix }] };
  let eigeneAltLinks = 0, betriebAltLinks = 0, neuerLink = false;
  for (const x of blobs || []) {
    const idx = await lies(x.key);
    if (!idx || typeof idx.hash !== "string" || !idx.hash) continue;
    const e = await lies(`feed:${idx.hash}`);
    if (!e || e.bestand !== b.raum || e.mandantId !== b.mandantId) continue;
    const eigen = x.key === indexSchluessel(b) && gehoertMir(e, b);
    if (istAltfeed(e)) { betriebAltLinks++; if (eigen) eigeneAltLinks++; }
    else if (eigen) neuerLink = true;
  }
  return { stichtag, fruehestens: KALENDER_UMSTELLUNG_FRUEHESTENS, gesperrt: stichtag !== null && heute >= stichtag,
    eigeneAltLinks, neuerLink, unlesbar, ...(istLeitung ? { betriebAltLinks } : {}) };
}

const antwort = (d, status = 200) => new Response(JSON.stringify(d),
  { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
/* Feed unbekannt, widerrufen oder gesperrt: wie jede andere Antwort ohne Plan nicht zwischenspeichern. */
const nichtGefunden = () => new Response("Nicht gefunden", { status: 404, headers: { "cache-control": "no-store" } });

/* Der Rumpf: kaputtes JSON ist ein Fehler des Aufrufers (400), kein
   Serverfehler. Achthundert Termine passen bequem in ein Megabyte. */
const RUMPF_MAX = 1024 * 1024;

async function rumpfLesen(req) {
  if (Number(req.headers.get("content-length") || 0) > RUMPF_MAX)
    return { antwort: antwort({ fehler: "Anfrage zu groß." }, 413) };
  let text;
  try { text = await req.text(); } catch {
    return { antwort: antwort({ fehler: "Die Anfrage konnte nicht vollständig gelesen werden." }, 400) };
  }
  if (Buffer.byteLength(text, "utf8") > RUMPF_MAX) return { antwort: antwort({ fehler: "Anfrage zu groß." }, 413) };
  try {
    const daten = JSON.parse(text || "{}");
    if (!daten || typeof daten !== "object" || Array.isArray(daten))
      return { antwort: antwort({ fehler: "Der Rumpf muss ein JSON-Objekt sein." }, 400) };
    /* WP-19.5 Nachtrag (Review #505 A1): Tiefendeckel direkt nach dem Parsen, vor jeder Verwendung. */
    if (zuTief(daten)) return { antwort: antwort(zuTiefRumpf(), 400) };
    return { daten };
  } catch {
    return { antwort: antwort({ fehler: "Der Rumpf ist kein gültiges JSON." }, 400) };
  }
}

/* ---------------------------- Termine prüfen ------------------------------

   Bisher speicherte /kalender/daten jede Liste, die ein Array war. Ein
   Termin ohne Uhrzeit oder mit kaputtem Datum fiel erst beim Abruf des
   Feeds auf — als 500, den der Kalender des Beschäftigten stumm schluckte.
   Und was in eine ICS-Zeile wandert (Kennung, Datum, Uhrzeit), ging
   ungeprüft hinein: Ein Zeilenumbruch darin hätte eigene Zeilen in den
   Feed geschrieben.

   Geprüft wird genau die Form, die die Anwendung baut (kalenderTermine in
   App.jsx): ein ganztägiger Termin mit datum und bis, oder ein Dienst mit
   datum/von und endDatum/bisZeit; endDatum ist derselbe Tag oder bei
   Nachtdiensten der nächste. „24:00" ist als Dienstende erlaubt. */

const DATUM = /^\d{4}-\d{2}-\d{2}$/;
const ZEIT = /^([01]\d|2[0-3]):[0-5]\d$/;
const KENNUNG = /^[A-Za-z0-9_.:-]{1,120}$/;
const TEXT_MAX = 200;
const ICS_STATUS = new Set(["CONFIRMED", "TENTATIVE", "CANCELLED"]);
const sequenzGueltig = (v) => v === undefined || (Number.isInteger(v) && v >= 0 && v <= 2147483647);
const statusGueltig = (v) => v === undefined || (typeof v === "string" && ICS_STATUS.has(v));

/* Rundreise über Date: „2026-02-30" wird zum 2. März und fällt durch;
   „2026-13-01" ist gar kein Datum (getTime NaN) und darf nicht werfen. */
const datumGueltig = (s) => {
  if (typeof s !== "string" || !DATUM.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};
const naechsterTag = (s) => {
  const d = new Date(`${s}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};
const textGueltig = (s, pflicht) => (s === undefined || s === null || s === "")
  ? !pflicht : typeof s === "string" && s.length <= TEXT_MAX;

/** Warum ein Termin nicht passt (Feldname) — oder null. */
export function terminFehler(t) {
  if (!t || typeof t !== "object" || Array.isArray(t)) return "termin";
  if (typeof t.id !== "string" || !KENNUNG.test(t.id)) return "id";
  if (!datumGueltig(t.datum)) return "datum";
  if (!textGueltig(t.titel, true)) return "titel";
  if (!textGueltig(t.text, false)) return "text";
  if (!textGueltig(t.ort, false)) return "ort";
  if (!sequenzGueltig(t.sequence)) return "sequence";
  if (!statusGueltig(t.status)) return "status";
  if (t.ganztags === true) {
    if (!datumGueltig(t.bis) || t.bis <= t.datum) return "bis";
    return null;
  }
  if (t.ganztags !== undefined && t.ganztags !== false) return "ganztags";
  if (typeof t.von !== "string" || !ZEIT.test(t.von)) return "von";
  if (!datumGueltig(t.endDatum) || (t.endDatum !== t.datum && t.endDatum !== naechsterTag(t.datum)))
    return "endDatum";
  if (typeof t.bisZeit !== "string" || !(ZEIT.test(t.bisZeit) || t.bisZeit === "24:00")) return "bisZeit";
  if (t.endDatum === t.datum && t.bisZeit <= t.von) return "bisZeit";
  return null;
}


/* ------------------------------ ICS bauen -------------------------------- */

const zeile = (s) => {
  /* RFC 5545 verlangt Zeilen unter 75 Oktett. Fortsetzungen beginnen mit
     einem Leerzeichen — sonst verweigern manche Kalender die Datei. */
  const b = Buffer.from(s, "utf8");
  if (b.length <= 73) return s;
  const teile = [];
  let rest = s;
  while (Buffer.from(rest, "utf8").length > 73) {
    let n = 73;
    while (Buffer.from(rest.slice(0, n), "utf8").length > 73) n--;
    if (/[\uD800-\uDBFF]/.test(rest[n - 1])) n--;   // nie zwischen die Hälften eines Ersatzpaars (Emoji) falten
    teile.push(rest.slice(0, n));
    rest = rest.slice(n);
  }
  teile.push(rest);
  return teile[0] + teile.slice(1).map((t) => `\r\n ${t}`).join("");
};

/* Auch ein einzelnes \r ist für manche Kalender ein Zeilenende — es wird
   wie \n zu einem maskierten Umbruch, statt eine neue Zeile zu beginnen. */
/* Übrige Steuerzeichen (C0 außer Tabulator, CR, LF, dazu DEL) sind in TEXT-Werten nach RFC 5545 nicht erlaubt:
   zuerst entfernt, damit etwa \r\u0000\n sauber zu einem einzigen maskierten Umbruch wird. */
// eslint-disable-next-line no-control-regex
const STEUERZEICHEN = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const esc = (s) => String(s || "")
  .replace(STEUERZEICHEN, "")
  .replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,")
  .replace(/\r\n|\r|\n|\u0085|\u2028|\u2029/g, "\\n");

const stempel = (d) => d.toISOString().replace(/[-:]/g, "").split(".")[0] + "Z";

const istForm = (wert, muster) => typeof wert === "string" && muster.test(wert);
/** Kennung, Tag(e), optionale SEQUENCE/STATUS und, bei Diensten mit Uhrzeit, Beginn und Ende in der erwarteten Form? */
const terminFormGueltig = (t) => !!t && istForm(t.id, KENNUNG) && sequenzGueltig(t.sequence) && statusGueltig(t.status) && (t.ganztags
  ? datumGueltig(t.datum) && datumGueltig(t.bis)
  : datumGueltig(t.datum) && datumGueltig(t.endDatum) && istForm(t.von, DIENSTART_BEGINN) && istForm(t.bisZeit, DIENSTART_ENDE));

/** Ortszeit als schwebender Wert — der Kalender rechnet mit der Zonenangabe. */
const lokal = (datum, zeit) => `${datum.replace(/-/g, "")}T${zeit.replace(":", "")}00`;

/**
 * @param {string} betrieb Name des Betriebs
 * @param {object[]} termine
 * @param {Date} stempelZeit DTSTAMP: der Stand des Bestands, nie die Uhrzeit des Abrufs —
 *   derselbe Bestand ergibt byte-gleiche Dateien (kein Scheinänderungen im Kalender, prüfbar).
 */
export function baueICS(betrieb, termine, stempelZeit) {
  const z = ["BEGIN:VCALENDAR", "VERSION:2.0",
    "PRODID:-//CENTRIC//Dienstplanung//DE", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    zeile(`X-WR-CALNAME:Dienstplan ${esc(betrieb)}`),
    "X-WR-TIMEZONE:Europe/Berlin",
    /* Ohne diese Angabe fragen manche Kalender nur einmal am Tag nach. */
    "X-PUBLISHED-TTL:PT2H", "REFRESH-INTERVAL;VALUE=DURATION:PT2H",
    /* Die Zeitzone muss mitgeliefert werden, sonst verschieben sich
       Nachtdienste bei der Zeitumstellung. */
    "BEGIN:VTIMEZONE", "TZID:Europe/Berlin",
    "BEGIN:DAYLIGHT", "TZOFFSETFROM:+0100", "TZOFFSETTO:+0200", "TZNAME:CEST",
    "DTSTART:19700329T020000", "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU", "END:DAYLIGHT",
    "BEGIN:STANDARD", "TZOFFSETFROM:+0200", "TZOFFSETTO:+0100", "TZNAME:CET",
    "DTSTART:19701025T030000", "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU", "END:STANDARD",
    "END:VTIMEZONE"];

  const jetzt = stempel(stempelZeit);
  for (const t of termine) {
    /* Nur wohlgeformte Tage und Uhrzeiten gelangen in DTSTART/DTEND; ein Termin mit anderer Angabe wird ausgelassen. */
    if (!terminFormGueltig(t)) continue;
    z.push("BEGIN:VEVENT");
    z.push(zeile(`UID:${t.id}@centric-dienstplanung`));
    z.push(`DTSTAMP:${jetzt}`);
    if (t.ganztags) {
      z.push(`DTSTART;VALUE=DATE:${t.datum.replace(/-/g, "")}`);
      z.push(`DTEND;VALUE=DATE:${t.bis.replace(/-/g, "")}`);
    } else {
      z.push(`DTSTART;TZID=Europe/Berlin:${lokal(t.datum, t.von)}`);
      /* „24:00" kennt ICS nicht (Stunden 0–23): Mitternacht des Folgetags. */
      z.push(`DTEND;TZID=Europe/Berlin:${t.bisZeit === "24:00"
        ? lokal(naechsterTag(t.endDatum), "00:00") : lokal(t.endDatum, t.bisZeit)}`);
    }
    z.push(zeile(`SUMMARY:${esc(t.titel)}`));
    if (t.text) z.push(zeile(`DESCRIPTION:${esc(t.text)}`));
    if (t.ort) z.push(zeile(`LOCATION:${esc(t.ort)}`));
    const seq = Number.isInteger(t.sequence) && t.sequence >= 0 ? t.sequence : 0;
    const status = typeof t.status === "string" && ICS_STATUS.has(t.status) ? t.status : "CONFIRMED";
    z.push(`SEQUENCE:${seq}`);
    z.push(`STATUS:${status}`);
    z.push(status === "CANCELLED" ? "TRANSP:TRANSPARENT" : "TRANSP:OPAQUE");
    z.push("END:VEVENT");
  }
  z.push("END:VCALENDAR");
  return z.join("\r\n") + "\r\n";
}

/* Lesezugriffe begrenzen (lib/lesegrenze.mjs): Der Anteil gilt bis zur fertigen Antwort. */
export default async (req) => {
  const anteil = leseAnteil(store());
  try { return await behandeln(req, anteil); }
  finally { anteil.frei(); }
};

async function behandeln(req, anteil) {
  const url = new URL(req.url);
  const pfad = url.pathname.replace(/^\/(kalender)\/?/, "");

  /* Zustandsändernde Anfragen nur von der eigenen Seite (siehe schutz.mjs). */
  if (!herkunftErlaubt(req))
    return antwort({ fehler: "Diese Anfrage kommt nicht von der Anwendung." }, 403);

  try {
    /* ------------------- Feed abrufen (ohne Anmeldung) ---------------- */
    /* Der Kalender kann sich nicht anmelden. Statt einer Sitzung trägt der
       Verweis ein langes Geheimnis — wer ihn hat, sieht diesen einen Plan. */
    if (pfad.startsWith("feed/")) {
      const geheim = pfad.slice(5).replace(/\.ics$/, "");
      if (!geheim || geheim.length < 20) return nichtGefunden();

      /* Zuerst je Herkunft (WP-47b, Frage 11), bevor ein Zähler je Geheimnis entsteht. */
      const bh = await bremse("feed-herkunft", kennung(req, null));
      if (!bh.frei) return zuVielAntwort(bh.wartet);
      const b = await bremse("feed", `f:${hash(geheim).slice(0, 16)}`);
      if (!b.frei) return zuVielAntwort(b.wartet);

      const eintrag = await store().get(`feed:${hash(geheim)}`, { type: "json" });
      if (!eintrag) return nichtGefunden();
      /* Widerrufstand für diesen Raum nicht angewandt (widerrufstand-tor.mjs): vor jedem Zweig, der den Feed widerruft. */
      if (widerrufstandZuFuer(eintrag.bestand))
        return new Response("Vorübergehend nicht verfügbar", { status: 503, headers: { "retry-after": "60", "cache-control": "no-store" } });
      /* AU-3 (V-6): Löschbuch wie in daten.mjs (Aus: keine Wirkung) — vor dem Lesen des Bestands und vor jedem Widerruf;
         die Freigabe wendet ausstehende Löschungen an, danach prüft der Feed die Person am frischen Bestand. */
      if (!(await raumBedienbar(store(), eintrag.bestand)))
        return new Response("Vorübergehend nicht verfügbar", { status: 503, headers: { "retry-after": "300", "cache-control": "no-store" } });

      /* Commit D1f: Gilt die Berechtigung noch? Sonst dieselbe Antwort wie
         bei einem unbekannten Geheimnis. Ein Altfeed ohne Betriebskennung
         wird dabei widerrufen — keine Zuordnung zu einem Betrieb geraten. */
      if (!eintrag.mandantId) {
        await feedEndgueltigWiderrufen(hash(geheim), eintrag);
        return nichtGefunden();
      }
      /* W87 F16: Ein bereinigter Altlink steht im Sperrbuch (Widerrufbuch, CENTRIC_ZUSTAND). Kommt sein Eintrag mit einer
         Rücksicherung zurück, gilt er nicht und wird wieder entfernt — unabhängig vom Schalter. Buch nicht prüfbar: 503. */
      if (istAltfeed(eintrag)) {
        let gesperrt;
        try { gesperrt = await altlinkImSperrbuch(store(), hash(geheim), eintrag.bestand); }
        catch { return new Response("Vorübergehend nicht verfügbar", { status: 503, headers: { "retry-after": "60", "cache-control": "no-store" } }); }
        if (gesperrt) {
          await altlinkEntfernen(store(), hash(geheim), eintrag).catch(() => {});
          return nichtGefunden();
        }
      }
      /* W80 F6: Altfeed ab dem Stichtag seines Betriebs — dieselbe Antwort wie ein unbekanntes Geheimnis, nichts gelöscht. */
      if (altfeedGesperrt(eintrag, heuteBerlin())) return nichtGefunden();
      /* § 12: Personenbezogener Kalender-Feed endet nach dem Vertragsende — ohne Widerruf/Löschung bei Fristende oder Lesefehler. */
      const vertragsZugriffFeed = await vertragszugriffLaden(store(), {
        raum: eintrag.bestand,
        mandantId: String(eintrag.mandantId),
        rolle: "mitarbeiter",
        zweck: "feed",
        quelle: "feed",
        heute: heuteBerlin(),
        schalterAn: vertragsdatenAn(),
      });
      if (!vertragsZugriffFeed.erlaubt) {
        if (vertragsZugriffFeed.status >= 500) {
          return new Response("Vorübergehend nicht verfügbar", { status: 503, headers: { "retry-after": "60", "cache-control": "no-store" } });
        }
        return nichtGefunden();
      }
      /* Commit D1g: Fehlt die Berechtigung, ist der Verweis endgültig
         verbraucht — auch wenn die Person später zurückkehrt. Ein Lesefehler
         wirft vorher (feedBetrieb) und widerruft nichts. */
      /* Kalenderprogramme fragen von selbst: nachrangig hinter der Oberfläche, begrenzt je Feed und Raum; bei Auslastung
         503 (unten) — vorher wird weder widerrufen noch ausgeliefert, das Programm behält seinen Stand. */
      await anteil.belegen(eintrag.bestand, { nachrangig: true, sitzung: `feed:${hash(geheim).slice(0, 32)}`,
        betrieb: `feed:${eintrag.bestand}` });
      /* Der Feed liest den ganzen Bestand. Passt er nicht in den Heap (dauerhaft, keine Wartezeit), antwortet der Server vorher mit 503 —
         nichts wird gelesen, widerrufen oder ausgeliefert, das Kalenderprogramm behält seinen Stand. */
      try { await platzFuerGanzenStand(store(), eintrag.bestand); }
      catch (e) {
        if (!e || e.code !== KORREKTUR_SPEICHER) throw e;
        return new Response("Zu groß für den Speicher", { status: 503, headers: { "cache-control": "no-store" } });
      }
      const gelesen = await feedBetrieb(eintrag.bestand);
      const bestand = gelesen && gelesen.bestand;
      if (!feedPersonGilt(bestand, eintrag)) {
        await feedEndgueltigWiderrufen(hash(geheim), eintrag);
        return nichtGefunden();
      }
      /* WP-24: Gilt die Berechtigung hinter der Person noch — Konto, Mitgliedschaft,
         Zugangscode? Ein Lesefehler wirft vorher und widerruft nichts. */
      if (!(await feedHerkunftGilt(store(), eintrag)).gilt) {
        await feedEndgueltigWiderrufen(hash(geheim), eintrag);
        return nichtGefunden();
      }

      /* W71 (Opus zur Raumbindung): Der Feed hat keine Sitzung; die Planwirkung rechnet im Raum seines Eintrags,
         erst nach allen Prüfungen — sonst zeigte der Feed bei freigegebener Planwirkung andere Dienste als die Oberfläche. */
      wirkungsRaumMerken(eintrag.bestand);
      /* WP-24: live aus dem aktuellen Bestand — nur die eigenen Dienste dieser Person. */
      const m = bestand.mandanten.find((x) => x && x.id === eintrag.mandantId);
      const termine = feedTermine(m, eintrag.personId, heuteBerlin()).filter((t) => !terminFehler(t));
      /* DTSTAMP: Stand des Bestands, sonst Einrichtung des Feeds — nie die Uhr des Abrufs. */
      const stand = [gelesen.zeit, eintrag.seit].map((z) => new Date(z)).find((d) => !Number.isNaN(d.getTime())) || new Date(0);
      const ics = baueICS(String(m.name || ""), termine, stand);
      return new Response(ics, { status: 200, headers: {
        "content-type": "text/calendar; charset=utf-8",
        "content-disposition": `inline; filename="dienstplan.ics"`,
        "x-content-type-options": "nosniff",
        /* Kurz zwischenspeichern: Kalender fragen oft, der Plan ändert sich selten. */
        /* private: Der Verweis trägt ein Geheimnis, und der Inhalt ist ein
           persönlicher Dienstplan — ein gemeinsamer Zwischenspeicher hat
           damit nichts zu tun. */
        "cache-control": "private, max-age=1800",
      } });
    }

    /* ---------------- Ab hier nur mit gültiger Sitzung ---------------- */
    /* Die Sitzung kommt aus dem einen Prüfpunkt (lib/arbeitssitzung.mjs): Merkmal,
       Frist, Untätigkeit und — bei einer Sitzung aus einem Konto — der Anker.
       Eine eigene Fassung des Lesens gab es hier bis Phase A.1; sie kannte
       weder die Untätigkeit noch hat sie je verlängert. */
    /* Sitzungsprüfung und Bindung brauchen den Bestand des Raums: ein Anteil, einmal gelesen. */
    let gelesenS;
    const lesen = async (sx) => {
      await anteil.belegen(sx.bestand, { schreibend: req.method === "POST", sitzung: hash(merkmalAus(req) || "").slice(0, 32),
        betrieb: `${sx.bestand}|${String(sx.mandantId ?? sx.betrieb ?? "")}` });
      /* Die Sitzungsprüfung liest den ganzen Bestand: Passt er nicht in den Heap, wird vorher abgesagt (503, nichts gelesen). */
      if (gelesenS === undefined) await platzFuerGanzenStand(store(), sx.bestand);
      if (gelesenS === undefined) gelesenS = await bestandLesen(store(), sx.bestand);
      return gelesenS;
    };
    const s = (await arbeitssitzungLesen(req, { store: store(), bestandLader: lesen })).sitzung;
    if (!s) return antwort({ fehler: "Nicht angemeldet." }, 401);
    /* Unbekannte Rolle oder Sonderzugang: kein Zugriff, auch nicht auf den eigenen Kalender (Commit D1e / W12b). */
    if (!sitzungsRolleBekannt(s.rolle) || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true)
      return antwort({ fehler: "Keine Berechtigung." }, 403);
    /* AU-3 (V-6): Löschbuch wie in daten.mjs (Aus: keine Wirkung). */
    const tor = s.rolle !== "betreiber" ? await raumTor(store(), s.bestand, leseFolgeVon(s)) : null;
    if (tor) {
      await protokoll("loeschbuch", kennung(req, s), "abgewiesen", "Raum nicht freigegeben (Kalender)");
      return tor;
    }

    /* Alle Wege ab hier: nur für die eigene Person. */
    const brauchtFaktorPruefung = (pfad === "umstellung" && req.method === "GET" && kalenderUmstellungAn())
      || ((pfad === "einrichten" || pfad === "daten") && req.method === "POST");
    if (brauchtFaktorPruefung) {
      const bestandPruef = (await lesen(s))?.bestand;
      if (rollenSitzungOhneFaktor(s, wirksameRolle(s, bestandPruef))) {
        await sitzungBeenden(merkmalAus(req));
        await protokoll("zweifaktor", kennung(req, s), "abgewiesen", "Pflicht: Sitzung ohne zweiten Faktor beendet (Kalender)");
        return antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.",
          zweifaktor: "neu-anmelden" }, 401);
      }
    }
    /* W80 F6: Stand der Umstellung — nur mit Schalter; aus: wie ein unbekannter Pfad. */
    if (pfad === "umstellung" && req.method === "GET" && kalenderUmstellungAn()) {
      /* Nacharbeit (2): gebremst je Person (Art „lesen“), vor jedem Lesen der Ablage. */
      const bl = await bremse("lesen", kennungPerson(s));
      if (!bl.frei) return zuVielAntwort(bl.wartet);
      const bu = await eigeneBindung(s, lesen);
      if (!bu) return antwort({ fehler: NUR_EIGENE }, 403);
      /* AU-1/R-6: Die Zahl im Betrieb sieht, wer nach der Personalliste Leitung ist — nicht, wer einen Leitungscode trägt. */
      const rolleUmst = wirksameRolle(s, (await lesen(s))?.bestand);
      const zugUmst = await vertragszugriffLaden(store(), {
        raum: bu.raum,
        mandantId: String(bu.mandantId),
        rolle: rolleUmst,
        zweck: "lesen",
        quelle: "sitzung",
        heute: heuteBerlin(),
        demo: s.demo === true,
        schalterAn: vertragsdatenAn(),
      });
      if (!zugUmst.erlaubt) return antwort({ fehler: zugUmst.grund, code: zugUmst.code }, zugUmst.status);
      return antwort(await umstellungsStand({ ...s, rolle: rolleUmst }, bu));
    }

    const schreibPfad = pfad === "einrichten" || pfad === "daten" || pfad === "loeschen";
    if (schreibPfad && req.method === "POST") {
      const bs = await bremse("schreiben", kennungPerson(s));
      if (!bs.frei) return zuVielAntwort(bs.wartet);
    }
    const b = schreibPfad ? await eigeneBindung(s, lesen) : null;
    if (schreibPfad && req.method === "POST" && !b)
      return antwort({ fehler: NUR_EIGENE }, 403);
    if ((pfad === "einrichten" || pfad === "daten") && req.method === "POST" && b) {
      const zugKal = await vertragszugriffLaden(store(), {
        raum: b.raum,
        mandantId: String(b.mandantId),
        rolle: s.rolle,
        zweck: "schreiben",
        quelle: "sitzung",
        heute: heuteBerlin(),
        demo: s.demo === true,
        schalterAn: vertragsdatenAn(),
      });
      if (!zugKal.erlaubt) {
        return antwort({
          fehler: zugKal.grund,
          code: zugKal.code,
          ...(zugKal.leseUndExportNur ? { leseUndExportNur: true } : {}),
          ...(zugKal.exportEnde ? { exportEnde: zugKal.exportEnde } : {}),
        }, zugKal.status);
      }
    }

    /* Feed einrichten oder erneuern — immer für die eigene Person; eine
       personId im Rumpf wird nicht gelesen. Reihenfolge ohne Transaktion:
       erst den neuen Feed anlegen, dann den Index umstellen, erst dann die
       alten widerrufen. Bricht es dazwischen ab, funktioniert der alte Feed
       weiter, und der nächste Lauf räumt den liegengebliebenen weg — nie
       steht die Person ohne Feed da, weil der alte zu früh gelöscht wurde. */
    if (pfad === "einrichten" && req.method === "POST") {
      const r = await rumpfLesen(req);
      if (r.antwort) return r.antwort;
      const { alt } = r.daten;
      /* Die Herkunft aus der einrichtenden Sitzung (WP-24): Sperre oder Entzug widerrufen den Feed.
         Lässt sie sich nicht ableiten (weder Konto noch Zugangscode), entsteht kein Feed — er hinge
         sonst nur an der Person und überlebte jede Sperre (fail-closed, Review-Befund 7). */
      const herkunft = feedHerkunftAus(s);
      if (!herkunft) return antwort({ fehler: "Für diese Anmeldung lässt sich kein Kalender einrichten.",
        text: "Bitte neu anmelden und den Kalender dann einrichten." }, 403);
      const geheim = randomBytes(24).toString("base64url");
      const neu = hash(geheim);
      const seit = new Date().toISOString();
      await store().setJSON(`feed:${neu}`, { bestand: b.raum, mandantId: b.mandantId, personId: b.personId, seit, herkunft });
      await store().setJSON(indexSchluessel(b), { hash: neu, seit });
      /* „alt" nur, wenn es nachweislich der eigenen Person gehört (gehoertMir). */
      const widerruf = await eigeneFeedsWiderrufen(b, neu, typeof alt === "string" && alt ? hash(alt) : null, kennung(req, s));
      if (widerruf.fehler > 0) {
        return antwort({ ok: false, fehler: "Der Widerruf konnte nicht gespeichert werden.",
          text: "Der bisherige Kalender-Verweis könnte weiter gültig sein. Bitte versuche es gleich noch einmal." }, 503);
      }
      return antwort({ ok: true, geheim,
        verweis: `${url.origin}/kalender/feed/${geheim}.ics` });
    }

    /* Termine hinterlegen — die Anwendung rechnet, der Server speichert nur */
    if (pfad === "daten" && req.method === "POST") {
      const r = await rumpfLesen(req);
      if (r.antwort) return r.antwort;
      const { geheim, name, betrieb, termine } = r.daten;
      if (typeof geheim !== "string" || !geheim || !Array.isArray(termine))
        return antwort({ fehler: "Unvollständig." }, 400);
      /* Nur der eigene Feed — fremd und unbekannt antworten gleich. */
      const eintrag = await store().get(`feed:${hash(geheim)}`, { type: "json" });
      if (!gehoertMir(eintrag, b))
        return antwort({ fehler: "Unbekannter Verweis." }, 404);
      if (termine.length > 800) return antwort({ fehler: "Zu viele Termine." }, 400);
      if (!textGueltig(name, false) || !textGueltig(betrieb, false))
        return antwort({ fehler: "Name oder Betrieb ungültig." }, 400);
      for (let i = 0; i < termine.length; i++) {
        const feld = terminFehler(termine[i]);
        if (feld) return antwort({ fehler: "Ungültiger Termin.", termin: i, feld }, 400);
      }
      /* WP-24: Der Feed rechnet live aus dem Bestand; was das Gerät schickt, wird geprüft
         (alte Oberflächen rufen das noch auf), aber nicht mehr gespeichert und nie ausgeliefert. */
      return antwort({ ok: true, termine: termine.length, live: true });
    }

    /* Feed abschalten */
    if (pfad === "loeschen" && req.method === "POST") {
      const r = await rumpfLesen(req);
      if (r.antwort) return r.antwort;
      /* Den eigenen Kalender abschalten: den aktiven Feed, ein mitgeschicktes
         eigenes Geheimnis und eigene Altfeeds. Ein fremdes oder unbekanntes
         Geheimnis bleibt ohne Wirkung — die Antwort ist immer dieselbe. */
      const { geheim } = r.daten;
      const k = kennung(req, s);
      const res = await eigeneFeedsWiderrufen(b, null, typeof geheim === "string" && geheim ? hash(geheim) : null, k);
      const indexWeg = await loeschProtokolliert(indexSchluessel(b), "kalender/loeschen-index", k);
      if (res.fehler > 0 || !indexWeg) {
        return antwort({ ok: false, fehler: "Der Widerruf konnte nicht gespeichert werden.",
          text: "Der Kalender-Verweis könnte weiter gültig sein. Bitte versuche es gleich noch einmal." }, 503);
      }
      return antwort({ ok: true });
    }

    return antwort({ fehler: "Unbekannter Pfad." }, 404);
  } catch (e) {
    /* Gerade nicht lesbar oder gerade gesperrt (bestand.mjs, voruebergehend):
       503 statt „Serverfehler" — und nie als „gibt es nicht" gewertet. */
    /* Zu groß für den Speicher ist dauerhaft: keine Wartezeit. */
    if (e && e.zuGross) return antwort({ fehler: "Dieser Betrieb ist für diese Aktion zu groß für den Speicher.",
      text: "Ein neuer Versuch hilft voraussichtlich nicht; bitte den Betreiber verständigen.", code: KORREKTUR_SPEICHER }, 503);
    if (voruebergehend(e)) {
      const r = antwort({ fehler: "Gerade nicht verfügbar.",
        text: "Bitte in einigen Sekunden noch einmal versuchen.", code: e.code }, 503);
      /* Ausgelastet: Ein Kalenderprogramm soll erst später wiederkommen (60–119 s, gestreut), die Oberfläche bald. */
      if (e.code === LESEN_BELEGT)
        r.headers.set("retry-after", String(pfad.startsWith("feed/") ? 60 + Math.floor(Math.random() * 60) : e.wartet || 3));
      return r;
    }
    /* Nach außen nur, dass es schiefging; die Ursache ins Protokoll wie in
       daten.mjs. Bisher verschwand sie spurlos. Der Pfad des Feeds trägt das
       Geheimnis — protokolliert wird nur „feed". */
    const ort = pfad.startsWith("feed/") ? "kalender/feed" : `kalender/${pfad.slice(0, 40)}`;
    await protokoll("fehler", kennung(req, null), ort, String(e && e.message || e).slice(0, 200));
    return antwort({ fehler: "Serverfehler",
      text: "Das hat nicht geklappt. Versuch es noch einmal." }, 500);
  }
}

export const config = { path: ["/kalender/*"], rumpfMax: RUMPF_MAX };
