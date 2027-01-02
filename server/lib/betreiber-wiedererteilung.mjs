/* ==========================================================================
   WIEDERERTEILUNG EINES BEENDETEN ZUGANGS DURCH DEN BETREIBER (Stabilisierung S1, Betreiberentscheidung 14.12.2026)

   Regeln hinter server/werkzeug/zugang-neu-erteilen.mjs. Kein HTTP-Weg ruft dieses Modul auf.
   Das Werkzeug wendet vorher den Widerrufstand des Zielraums an (zielraumAbgleichen); Entsperren hebt im Buch nur die
   Ruhe auf, nie einen Austritt.

   Betreiberentscheidung 15.12.2026 Nr. 10: Personenstatus, Austritt, Zugangsberechtigung, Widerrufstatus und Neuerteilung sind
   getrennt. Keine Neuerteilung und kein Entsperren hebt einen eingetragenen Austritt auf (Datensatz oder Widerrufbuch), setzt
   einen Status zurück oder macht eine ausgeschiedene Person wieder aktiv. Eine Wiedereinstellung ist eine eigene Handlung des
   Betriebs im Programm (Datensatz berichtigen, Wiedereintritt: Berechtigung, Protokoll); erst danach erteilt das Werkzeug neu.
   Das Werkzeug stellt nicht wieder ein.

   Zwei Fälle der Neuerteilung: ein neuer Zugangscode für eine Leitung, oder die erneute Zuordnung eines bestätigten
   E-Mail-Kontos. Dritter Fall, `entsperren`: Die nach einer bloßen Statussperre ruhenden Zugänge (rueckkehr.mjs) gelten
   wieder; alle Sitzungen und Push-Anmeldungen enden, die Anmeldung ist mit allen Faktoren neu. Offene Einladungen und
   laufende Ersteinrichtungscodes der Person nennt die Vorschau; beim Entsperren werden sie widerrufen.
     - Nie wird Beendetes belebt: kein Code entsperrt, keine Sitzung, kein Token, kein Faktor. Eine Neuerteilung schafft
       Neues mit neuer Einrichtung des zweiten Faktors und beendet vorher, was noch ruht.
     - Der Umfang (Rolle, Einheit, Person, Betrieb) kommt nur aus den Daten: aus dem zuletzt beendeten Zugang der
       Person, bei noch wirksamem Austritt aus ihren ruhenden Zugängen. Ist er nicht belegbar oder widerspricht ihm der
       Personendatensatz, geschieht nichts.
     - Ein Zugang, den nicht die Rückkehr der Person beendet hat (bewusst gesperrt, Grund unbekannt), wird nur mit
       eigener, vermerkter Entscheidung neu erteilt. Ein Konto mit Rolle in einem anderen Raum wird nie zugeordnet.
     - Nach einem Lauf ohne verlässlichen Widerrufstand (ohneStandSeit) wird nichts entsperrt, was aus der Zeit davor
       stammt: Ob es inzwischen widerrufen war, weiß niemand. Dann nur neu.
     - Ein verfristeter, nie benutzter Code der Person wird beim Neuerteilen mitgesperrt: Ein älteres Image kennt die
       Frist nicht.
     - Zustimmung: nur über einen Kontaktweg, der nachweisbar vor der Anfrage bestand (kanaeleErmitteln). Gibt es
       keinen, geschieht nichts. Die Rückfrage selbst ist ein menschlicher Schritt; hier wird sie vermerkt.
     - Vorschau und Ausführung rechnen denselben Plan; ausgeführt wird nur, was noch genau den bestätigten Abdruck hat.
     - Vorgangsbuch unter CENTRIC_ZUSTAND (wird nie zurückgespielt), verkettet; ein abgeschlossenes Aktenzeichen gilt
       nie wieder.
   ========================================================================== */
import { createHash, createHmac, randomBytes } from "node:crypto";
import { open, readFile } from "node:fs/promises";
import path from "node:path";
import { alleKontenStreng, kontoAendern } from "./konten.mjs";
import { findeKonto, neuHash, gleich, erstanmeldefrist, erstanmeldefristVersaeumt } from "./codes.mjs";
import { istWiderrufen, widerrufen, gesperrtesKonto, buchGeprueft } from "./widerrufbuch.mjs";
import { betreiberFaktorFrisch } from "./betreiber-zweifaktor.mjs";
import { bestandLesenStreng, ruheAufheben } from "./bestand.mjs";
import { aktivePerson, geltendePerson } from "./personengueltig.mjs";
import { sitzungenDerPersonenBeenden, zugaengeDerPersonenZurueckziehen } from "./wiedereintritt-zugaenge.mjs";
import { betriebstag } from "./betriebszeit.mjs";
import { accountLesenPerId, accountLesenPerMail, accountAendern, accountFeedsBeiEpocheWiderrufen, mitgliedschaftAnlegen, mitgliedschaftLesen,
  mitgliedSchluessel, mitgliedschaftenDesRaums, mitgliedlaufLesen, raumErlaubt } from "./accounts.mjs";
import { kontoZugangImBuch, kontoFaktorPflichtImBuch, kontoFaktorPflichtVermerken, kontobuchGeprueft, personKennung }
  from "./kontowiderrufbuch.mjs";
import { kontoFaktorStand, kontoFaktorUebergeben } from "./kontofaktor.mjs";
import { faktorEpoche } from "./zweifaktor.mjs";
import { bindungGilt } from "./betriebsfolge.mjs";
import { rueckrufwegLesen, rueckrufwegGeeignet, RUECKRUFWEG_KARENZ_MS } from "./kontowiederherstellung-vertretung.mjs";
import { ERSTEINRICHTUNG_ROLLEN, ersteinrichtungsZugang, ersteinrichtungOffen, ersteinrichtungscodeAnlegen, codeErzeugen }
  from "./zugangscode-ersteinrichtung.mjs";
import { offeneEinladungen, einladungenDerPersonenWiderrufen } from "./einladungen.mjs";
import { ueberallAbmelden } from "./accountanmeldung.mjs";
import { zustandsVerzeichnis } from "./schluesselepoche.mjs";
import { nurRuheAufheben, offeneEinschraenkungen, widerrufstandRaumAnwenden } from "./widerrufstand.mjs";
import { protokoll } from "./schutz.mjs";
import { protokollLesen, PROTOKOLL_DATEI } from "./widerrufprotokoll.mjs";

export const VORGANGSBUCH = "betreiber-wiedererteilungen.jsonl";
/** So lange vor der Anfrage muss ein Kontaktweg bestanden haben. */
export const KANAL_KARENZ_MS = RUECKRUFWEG_KARENZ_MS;
/** So alt darf die vermerkte Zustimmung bei der Ausführung höchstens sein. */
export const ZUSTIMMUNG_TAGE = 14;
/** Aktenzeichen: keine Namen, keine Leerzeichen (wie die Vertragsbezüge der Rückrufwege). */
export const AKTENZEICHEN = /^[A-Za-z0-9._/-]{1,40}$/;
/** Enden mehrere Zugänge innerhalb dieser Spanne, gelten sie als ein Ende. */
const GLEICHES_ENDE_MS = 10 * 60 * 1000;
const PROTOKOLL_WER = "betreiberwerkzeug";
const RUECKKEHR = "Rückkehr der Person";
/** Sperrgrund der mitgesperrten verfristeten Codes; sie belegen den Umfang weiter wie verfristete. */
const VERFRISTET_GESPERRT = "wiedererteilung-verfristet";
/** Sperrgrund der beim Entsperren widerrufenen, noch offenen Ersteinrichtungscodes. */
const BEIM_ENTSPERREN = "wiedererteilung-entsperrt";
/** Von werkzeug/ablage-sicherung.mjs (WIDERRUFSTAND_PROTOKOLL) geschrieben; liegt nicht unter server/. */
const WIDERRUFSTAND_PROTOKOLL = PROTOKOLL_DATEI;

/** Absage an jeden Versuch, einen Austritt durch das Werkzeug aufzuheben (Werkzeug und Plan sagen dasselbe). */
export const AUSTRITT_BLEIBT = "--austritt-aufheben gibt es nicht mehr: Ein eingetragener Austritt wird durch keine Neuerteilung "
  + "aufgehoben, auch kein Status. Eine Wiedereinstellung trägt die Leitung des Betriebs selbst ein (Datensatz berichtigen "
  + "oder Wiedereintritt im Programm, mit Berechtigung und Protokoll); danach erst erteilt das Werkzeug neu. Nichts geschehen.";

export class Abgewiesen extends Error {}
const nein = (text) => { throw new Abgewiesen(text); };
const sha = (t) => createHash("sha256").update(String(t)).digest("hex");
const tagMs = (tag) => (/^\d{4}-\d{2}-\d{2}$/.test(String(tag)) ? Date.parse(`${tag}T00:00:00Z`) : NaN);
/** Eine unlesbare Frist darf Vorschau und Entsperren nicht abbrechen; die Einladung zählt weiter als offen. */
const fristAnzeige = (w) => { const d = new Date(w); return Number.isNaN(d.getTime()) ? "unlesbar" : d.toISOString(); };
const zeit = (w) => { const n = Date.parse(String(w || "")); return Number.isFinite(n) ? n : null; };

/**
 * Betreibernachweis: ein geltender Betreibercode UND ein frischer Code seines zweiten Faktors. Ohne aktiven Faktor
 * gilt nichts — unabhängig vom Pflichtschalter. Dateizugriff allein genügt nicht.
 * @returns {Promise<string>} Kurzkennung des Betreiberzugangs
 */
export async function betreiberNachweis(store, { code, totp }) {
  const absage = "Betreibernachweis abgelehnt. Nichts geschehen.";
  if (typeof code !== "string" || !code.trim() || typeof totp !== "string" || !totp.trim()) return nein(absage);
  const fund = findeKonto(await alleKontenStreng(store), code.trim());
  const e = fund.eintrag;
  if (!e || e.rolle !== "betreiber" || e.gesperrt || e.ersetztDurch
    || (e.laeuftAb && String(e.laeuftAb) < betriebstag())
    || await istWiderrufen(store, [fund.schluessel])) return nein(absage);
  const r = await betreiberFaktorFrisch({ store, k: PROTOKOLL_WER, sitzung: { konto: fund.schluessel }, code: totp.trim() });
  if (r.antwort || r.aktiv !== true) return nein(absage);
  return String(fund.schluessel).slice(-8);
}

async function betriebLesen(store, raum, mandantId) {
  if (!raumErlaubt(raum)) return nein("Dieser Raum ist unbekannt oder ein Demoraum.");
  const g = await bestandLesenStreng(store, raum);
  const liste = g && g.bestand && Array.isArray(g.bestand.mandanten) ? g.bestand.mandanten : null;
  if (!liste) return nein("Zu diesem Raum gibt es keinen Bestand.");
  const stellen = liste.map((m, i) => (m && m.id === mandantId ? i : -1)).filter((i) => i >= 0);
  if (stellen.length !== 1) return nein("In diesem Raum gibt es diesen Betrieb nicht (genau einmal).");
  return { bestand: g.bestand, stand: g.stand, mandant: liste[stellen[0]], betrieb: stellen[0] };
}

/**
 * Vor Vorschau und Ausführung: den Widerrufstand des Zielraums anwenden (schränkt nur ein). Die Ablage kann älter sein
 * als das Buch, und die Raumsperre des Servers gilt in diesem Prozess nicht. Scheitert es, geschieht nichts weiter.
 * Aufrufer: nur unter der Prozesssperre.
 */
export async function zielraumAbgleichen(store, raum, mandantId) {
  await betriebLesen(store, raum, mandantId);
  try { return await widerrufstandRaumAnwenden(store, raum); }
  catch {
    return nein("Der Widerrufstand dieses Raums ließ sich nicht anwenden. Nichts erteilt oder entsperrt. Ursache beheben "
      + "(BETRIEBSHANDBUCH.md §5.2a), dann erneut.");
  }
}

/**
 * Bekannten Kundenkontakt vermerken: nur die Fundstelle in den Vertragsunterlagen, keine Namen und Nummern. Er zählt
 * erst für Anfragen, die KANAL_KARENZ_MS später liegen. Aufrufer: nur unter der Prozesssperre.
 */
export async function kontaktHinterlegen(store, { raum, mandantId, bezug, betreiber }) {
  if (!AKTENZEICHEN.test(String(bezug || ""))) return nein("--bezug fehlt oder hat eine ungültige Form (keine Namen).");
  await betriebLesen(store, raum, mandantId);
  const kontakt = `K-${randomBytes(6).toString("hex")}`;
  await vorgangsbuchSchreiben(zustandsVerzeichnis(), { schritt: "kontakt", kontakt, raum, mandantId, bezug, betreiber });
  return { id: `kontakt:${kontakt}` };
}

/** Einen vermerkten Kontakt zurücknehmen (nimmt nur etwas weg). */
export async function kontaktWiderrufen({ raum, mandantId, kontakt, betreiber }) {
  const id = String(kontakt || "").replace(/^kontakt:/, "");
  const verz = zustandsVerzeichnis();
  if (!(await vorgangsbuchLesen(verz)).some((x) => x.schritt === "kontakt" && x.kontakt === id && x.raum === raum && x.mandantId === mandantId))
    return nein("Diesen Kontakt gibt es für diesen Betrieb nicht.");
  await vorgangsbuchSchreiben(verz, { schritt: "kontakt-widerrufen", kontakt: id, raum, mandantId, betreiber });
}

/* Nach einer Rücksicherung trägt die Ablage die Zeit des Nachziehens; das Widerrufbuch kennt die erste Sperre. Die
   frühere Zeit zählt, sonst gälte ein längst abgelöster Zugang wieder als der zuletzt beendete. */
const fruehestes = (...werte) => {
  const z = werte.map(zeit).filter((w) => w !== null);
  return z.length ? Math.min(...z) : null;
};

/**
 * Zeitpunkt des jüngsten Laufs ohne verlässlichen Widerrufstand (`--ohne-widerrufstand`); `null`: keiner vermerkt.
 * Eine unlesbare Zeile oder Zeit zählt als „eben erst“ (Infinity): Dann gilt jeder vorhandene Zugang als älter. Sie wird
 * nie übergangen; aufgelöst wird sie nur durch einen gültigen Reparaturvermerk (server/lib/widerrufprotokoll.mjs,
 * Werkzeug server/werkzeug/widerrufprotokoll-reparieren.mjs, BETRIEBSHANDBUCH.md §5.2a).
 * @returns {Promise<number|null>}
 */
export async function ohneStandSeit(verz = zustandsVerzeichnis()) {
  return (await protokollLesen(verz)).seit;
}

/** Bestand dieser Zugang schon vor einem solchen Lauf? Der Lauf vermerkt es am Zugang selbst (alleZugaengeRuhen, gilt
    auch ohne Protokoll); sonst zählt das Protokoll, und ohne belegte Anlagezeit: ja. */
export const ausDerZeitDavor = (z, seit) => {
  if (z.ohneStand) return true;
  const angelegt = z.art === "konto" ? z.aktiviert : z.angelegt;
  return seit !== null && !(angelegt !== null && angelegt > seit);
};

/**
 * Alle Zugänge des Betriebs nach Person: geltende (`gilt`) und beendete. Codes einer Ersteinrichtung sind keine Zugänge.
 */
async function zugaengeDesBetriebs(store, raum, mandantId) {
  const aus = [];
  const alle = await alleKontenStreng(store);
  const buch = await buchGeprueft(store);
  for (const [s, e] of Object.entries(alle)) {
    if (!e || typeof e !== "object" || e.bestand !== raum || e.rolle === "betreiber" || e.ersetztDurch) continue;
    if (e.person === null || e.person === undefined || ersteinrichtungsZugang(e)) continue;
    if (e.mandantId && e.mandantId !== mandantId) continue;
    const zu = !!e.gesperrt || await istWiderrufen(store, [s]);
    /* Das Werkzeug trägt erst ins Buch und sperrt dann; bricht es dazwischen ab, steht der Grund nur im Buch. */
    const eigenerGrund = (g) => (g === "wiedererteilung-ersetzt" || g === VERFRISTET_GESPERRT ? g : null);
    const gesperrtDurch = e.gesperrtDurch || (zu ? eigenerGrund(buch.eintraege[s]?.grund) : null);
    /* Verfristet (nie benutzt): endete mit Ablauf der Frist — kein bewusster Einzelakt, also ohne --sperre-uebergehen.
       Das gilt auch, nachdem eine Neuerteilung ihn deshalb mitgesperrt hat. */
    const fristGesperrt = zu && gesperrtDurch === VERFRISTET_GESPERRT;
    const verfristetOffen = !zu && erstanmeldefristVersaeumt(e);
    const verfallen = fristGesperrt || verfristetOffen;
    const abgelaufen = (!!e.laeuftAb && String(e.laeuftAb) < betriebstag()) || verfallen;
    aus.push({ art: "code", person: String(e.person), rolle: String(e.rolle), einheit: e.einheit ?? null, gilt: !zu && !abgelaufen,
      unklarerBetrieb: !e.mandantId, verfallen, verfristetOffen, angelegt: zeit(e.angelegt),
      am: verfallen ? zeit(e.erstanmeldungBis) : zu ? fruehestes(e.gesperrtAm, buch.eintraege[s]?.am) : null,
      durch: fristGesperrt ? null : gesperrtDurch || null,
      rueckkehr: zu && gesperrtDurch === RUECKKEHR, ersetzt: gesperrtDurch === "wiedererteilung-ersetzt",
      schluessel: s, werkzeugOhneFaktor: !!e.wiedererteilt && e.zweiterFaktor !== true,
      ohneStand: !!e.ohneWiderrufstand });
  }
  for (const m of await mitgliedschaftenDesRaums(store, raum, { streng: true })) {
    if (m.mandantId !== mandantId || m.person === null || m.person === undefined) continue;
    const gilt = m.status !== "entzogen"
      && await kontoZugangImBuch(store, m.accountId, { raum, generation: m.generation }) === null;
    aus.push({ art: "konto", person: String(m.person), rolle: String(m.rolle), einheit: m.einheit ?? null, gilt,
      status: m.status, rueckkehr: m.status === "entzogen" && m.entzugsGrund === "rueckkehr", ersetzt: false,
      am: zeit(m.entzogenAm), durch: null, accountId: m.accountId, generation: m.generation ?? null,
      aktiviert: zeit(m.aktiviertAm), ohneStand: !!m.ohneWiderrufstand });
  }
  return aus;
}

/** Das jüngste Ende: alle beendeten Zugänge der Person innerhalb der Spanne. Ohne belegte Zeit: nichts. */
function juengstesEnde(beendet) {
  const datiert = beendet.filter((z) => z.am !== null);
  if (!datiert.length) return [];
  const juengste = Math.max(...datiert.map((z) => z.am));
  return datiert.filter((z) => juengste - z.am <= GLEICHES_ENDE_MS);
}

/**
 * Die Wege, auf denen die Zustimmung einer berechtigten Vertretung des Kunden eingeholt werden darf. Jeder bestand
 * nachweisbar `KANAL_KARENZ_MS` vor der Anfrage:
 *   rueckruf  ein hinterlegter, bestätigter Rückrufweg des Betriebs (nicht die betroffene Person)
 *   kontakt   ein vom Betreiber VORAB vermerkter Kundenkontakt aus den Vertragsunterlagen (auch für Betriebe nur mit
 *             Zugangscodes); die Ausführung verlangt zusätzlich Rückrufdatum und Nachweis
 *   leitung   die bestätigte Adresse einer ANDEREN, geltenden Leitung desselben Betriebs
 *   eigen     die frühere bestätigte Adresse der betroffenen Person — nur, wenn sie laut Daten gilt, Leitung war und
 *             es im Betrieb keine andere Leitung mit geltendem Zugang gibt (Betrieb mit einer Leitung)
 */
async function kanaeleErmitteln(store, { raum, mandantId, personId, bestand, mandant, zugaenge, vorMs, personGilt, rolle, zielAccountId }) {
  const aus = [];
  const alt = (w) => w !== null && w + KANAL_KARENZ_MS <= vorMs;
  const ep = await faktorEpoche();
  for (const { key } of (await store.list({ prefix: "rueckrufweg:" })).blobs) {
    const w = await rueckrufwegLesen(store, key.slice("rueckrufweg:".length));
    if (!w || String(w.person) === personId
      || !rueckrufwegGeeignet(w, { raum, mandantId, vorMs, ausgeschlossen: [], ep })) continue;
    aus.push({ id: `rueckruf:${w.id}`, anzeige: `Telefon-Rückruf, Vertragsunterlagen ${w.bezug}, angerufene Person ${w.person}` });
  }
  /* Vermerkzeit setzt das Buch selbst; ein nach der Anfrage (oder kurz davor) vermerkter Kontakt zählt nie. */
  const buch = await vorgangsbuchLesen();
  const widerrufene = new Set(buch.filter((x) => x.schritt === "kontakt-widerrufen").map((x) => x.kontakt));
  for (const x of buch) {
    if (x.schritt !== "kontakt" || x.raum !== raum || x.mandantId !== mandantId || widerrufene.has(x.kontakt)) continue;
    const seit = zeit(x.zeit);
    if (!alt(seit) || !bindungGilt(bestand, mandantId, seit)) continue;
    aus.push({ id: `kontakt:${x.kontakt}`, anzeige: `Rückruf beim vorab vermerkten Kundenkontakt, Vertragsunterlagen ${x.bezug} `
      + `(vermerkt ${String(x.zeit).slice(0, 10)}); ausfuehren zusätzlich mit --rueckruf-am und --nachweis` });
  }
  const konto = async (accountId) => {
    const k = await accountLesenPerId(store, accountId);
    if (!k || k.status !== "aktiv" || !alt(zeit(k.emailVerifiziertAm)) || !(k.email || k.emailNorm)) return null;
    if (await kontoZugangImBuch(store, accountId) !== null) return null;
    return String(k.email || k.emailNorm);
  };
  const andereLeitung = zugaenge.filter((z) => z.person !== personId && z.rolle === "leitung" && z.gilt
    && aktivePerson(mandant, z.person, betriebstag()));
  for (const z of andereLeitung) {
    if (z.art !== "konto" || z.accountId === zielAccountId || !alt(z.aktiviert)) continue;
    const adresse = await konto(z.accountId);
    if (adresse) aus.push({ id: `leitung:${sha(z.accountId).slice(0, 10)}`, anzeige: `E-Mail einer anderen Leitung: ${adresse}` });
  }
  if (personGilt && rolle === "leitung" && !andereLeitung.length) {
    for (const z of zugaenge) {
      if (z.art !== "konto" || z.person !== personId || z.gilt || z.rolle !== "leitung" || !alt(z.aktiviert)) continue;
      const adresse = await konto(z.accountId);
      if (adresse) aus.push({ id: `eigen:${sha(z.accountId).slice(0, 10)}`,
        anzeige: `frühere bestätigte E-Mail der betroffenen Person (einzige Leitung): ${adresse}` });
    }
  }
  return aus.sort((a, b) => a.id.localeCompare(b.id));
}

/** Hat das Konto in einem anderen Raum eine nicht entzogene Zuordnung? Streng gelesen: Ein Lesefehler wirft. */
async function rolleAnderswo(store, accountId, raum) {
  const { blobs } = await store.list({ prefix: mitgliedSchluessel(accountId, "") });
  for (const b of blobs) {
    if (b.key === mitgliedSchluessel(accountId, raum)) continue;
    const m = await store.get(b.key, { type: "json" });
    if (m && m.status !== "entzogen") return true;
  }
  return false;
}

/**
 * Der Umfang, den die Daten belegen. Ruhende Zugänge (`personGilt` falsch) stammen nur noch aus der Zeit vor einem Lauf ohne
 * Widerrufstand: Sie enden vor jedem Neuen und belegen zuvor den Umfang. Sonst das jüngste Ende.
 */
function belegErmitteln(eigene, personGilt) {
  const gueltig = eigene.filter((z) => z.gilt && !z.werkzeugOhneFaktor);
  if (!gueltig.length) return { ruhend: false, ende: juengstesEnde(eigene.filter((z) => !z.gilt && !z.unklarerBetrieb && !z.ersetzt)) };
  if (personGilt)
    return nein("Die Person hat noch einen geltenden Zugang (Code oder Konto). Es wird nichts zusätzlich erteilt.");
  const ende = gueltig.filter((z) => !z.unklarerBetrieb && (z.art === "code" || z.status === "aktiv"))
    .map((z) => ({ ...z, am: null, durch: null, rueckkehr: true }));
  if (!ende.length)
    return nein("Die ruhenden Zugänge der Person belegen keinen Umfang (ohne Betrieb oder nie angenommen). Nichts wird erteilt.");
  if (new Set(ende.map((z) => `${z.rolle}|${z.einheit ?? ""}`)).size !== 1)
    return nein("Die ruhenden Zugänge der Person widersprechen sich; der Umfang ist nicht eindeutig.");
  return { ruhend: true, ende };
}

/**
 * Steht für die Person ein wirksamer Austritt im Widerrufbuch (nicht aufgehoben, `ab` leer oder vorbei)? Die Ablage kann ihn
 * nicht kennen (ältere Sicherung, anderer Server); das Buch entscheidet. Ein künftiger Austritt zählt nicht. Nicht lesbar:
 * nichts wird erteilt (fail-closed).
 */
async function austrittImBuch(store, raum, mandantId, personId) {
  let zeilen;
  try {
    zeilen = offeneEinschraenkungen(await kontobuchGeprueft(store)).get(personKennung(raum, mandantId, personId)) || [];
  } catch { return nein("Der Widerrufstand der Personen ist nicht lesbar. Nichts erteilt oder entsperrt."); }
  const heute = betriebstag();
  return zeilen.some((e) => e.art === "austritt" && (!e.ab || e.ab < heute));
}

/**
 * Der Plan — liest nur. Wirft `Abgewiesen`, wenn nichts erteilt werden darf.
 * @param {any} store
 * @param {{raum: string, mandantId: string, personId: string, art: "code"|"konto"|"entsperren", email?: string|null,
 *   anfrageAm: string, austrittAufheben?: boolean, sperreUebergehen?: boolean}} w  `austrittAufheben` wird immer abgewiesen
 */
export async function planErmitteln(store,
  { raum, mandantId, personId, art, email = null, anfrageAm, austrittAufheben = false, sperreUebergehen = false }) {
  if (art !== "code" && art !== "konto" && art !== "entsperren") return nein("--art ist code oder konto.");
  if (austrittAufheben) return nein(AUSTRITT_BLEIBT);
  const heute = betriebstag();
  const vorMs = tagMs(anfrageAm);
  if (!Number.isFinite(vorMs) || anfrageAm > heute) return nein("--anfrage-am fehlt, ist kein Datum oder liegt in der Zukunft.");
  const { bestand, mandant, betrieb, stand } = await betriebLesen(store, raum, mandantId);
  const treffer = (Array.isArray(mandant.personen) ? mandant.personen : []).filter((p) => p && String(p.id) === personId);
  if (treffer.length !== 1) return nein("Diese Person steht nicht genau einmal in der Personalliste des Betriebs.");
  const person = treffer[0];
  if (person.anonym) return nein("Diese Person ist anonymisiert.");
  const personGilt = !!geltendePerson(mandant, personId, heute);
  const ruht = !!person.zugangRuht;
  /* Betreiberentscheidung 15.12. Nr. 10: Was das Widerrufbuch als Austritt trägt, gilt, auch wenn die Ablage es nicht (mehr)
     kennt (ältere Sicherung). Weder Neuerteilen noch Entsperren machen daraus wieder eine aktive Person. */
  const buchAustrittAbweisen = async () => {
    if (await austrittImBuch(store, raum, mandantId, personId))
      nein("Diese Person hat einen eingetragenen Austritt (Widerrufbuch, auch ein Entfernen aus dem Betrieb). Er wird durch keine "
        + "Neuerteilung und kein Entsperren aufgehoben. Eine Wiedereinstellung trägt die Leitung des Betriebs selbst ein "
        + "(Wiedereintritt im Programm); danach erst erteilt das Werkzeug neu. Nichts geschehen.");
  };
  if (art === "entsperren") {
    if (email || sperreUebergehen)
      return nein("Entsperren kennt weder --email noch --sperre-uebergehen.");
    if (!ruht) return nein("Der Zugang dieser Person ruht nicht.");
    if (!personGilt)
      return nein("Die Person gilt laut Daten nicht (ausgetreten oder deaktiviert). Erst setzt der Betrieb den Status auf „aktiv“.");
    await buchAustrittAbweisen();
    return entsperrPlan(store, { raum, mandantId, personId, anfrageAm, vorMs, bestand, mandant, betrieb, stand, person });
  }
  if (!personGilt)
    return nein("Die Person gilt laut Daten nicht (ausgetreten, anonymisiert oder deaktiviert). Eine Neuerteilung hebt weder "
      + "einen Austritt noch einen Status auf. Erst nimmt der Betrieb es selbst zurück (Datensatz berichtigen oder "
      + "Wiedereintritt im Programm); das Werkzeug stellt nicht wieder ein.");
  await buchAustrittAbweisen();

  const zugaenge = await zugaengeDesBetriebs(store, raum, mandantId);
  const eigene = zugaenge.filter((z) => z.person === personId);
  /* Ein vom Werkzeug ausgestellter Code ohne eingerichteten Faktor (verlorene Ausgabe, Abbruch) wird ersetzt. */
  const ersetzbar = eigene.filter((z) => z.gilt && z.werkzeugOhneFaktor);
  /* Ruhendes aus der Zeit vor einem Lauf ohne Widerrufstand wird nicht entsperrt (entsperrPlan); es belegt nur noch den
     Umfang und endet vor dem Neuen. */
  const seitOhne = ruht ? await ohneStandSeit() : null;
  const vorOhne = ruht && personGilt && eigene.some((z) => z.gilt && !z.werkzeugOhneFaktor && ausDerZeitDavor(z, seitOhne));
  if (personGilt && ruht && !vorOhne && eigene.some((z) => z.gilt && !z.werkzeugOhneFaktor))
    return nein("Der Zugang dieser Person ruht nach einer Sperre. Er wird nicht neu erteilt, sondern entsperrt "
      + "(entsperren-vorschau), oder die Leitung lädt neu ein.");
  const { ruhend, ende } = belegErmitteln(eigene, !vorOhne);
  if (!ende.length) return nein("Es gibt keinen beendeten Zugang dieser Person, aus dem sich der Umfang belegen lässt.");

  let rolle, einheit = null, ziel = null, beleg;
  /* Die Zugänge, die den Umfang belegen: Ihr Ende darf kein bewusster Einzelakt gewesen sein. */
  let belegt = ende;
  if (art === "code") {
    if (email) return nein("--email gehört nur zu --art konto.");
    beleg = ende.find((z) => z.rolle === "leitung");
    if (!beleg) return nein("Der zuletzt beendete Zugang war keine Leitung. Niedrigere Rollen lädt die Leitung selbst ein.");
    rolle = "leitung";
    einheit = beleg.einheit;
  } else {
    if (!email) return nein("--email fehlt (Adresse des bestätigten Kontos).");
    const konto = await accountLesenPerMail(store, email);
    if (!konto || konto.status !== "aktiv" || !konto.emailVerifiziertAm)
      return nein("Zu dieser Adresse gibt es kein aktives Konto mit bestätigter Adresse.");
    if (await kontoZugangImBuch(store, konto.id) !== null) return nein("Dieses Konto ist laut Widerrufbuch gesperrt.");
    const konten = ende.filter((z) => z.art === "konto");
    const selbes = konten.find((z) => z.accountId === konto.id);
    const rollen = new Set((selbes ? [selbes] : konten).map((z) => `${z.rolle}|${z.einheit ?? ""}`));
    if (rollen.size !== 1) return nein(konten.length
      ? "Die beendeten Konto-Zugänge widersprechen sich; der Umfang ist nicht eindeutig."
      : "Der zuletzt beendete Zugang war kein Konto. Ein Konto wird nur zugeordnet, wo eines zugeordnet war.");
    beleg = selbes || konten[0];
    belegt = selbes ? [selbes] : konten;
    rolle = beleg.rolle;
    einheit = beleg.einheit;
    const da = await mitgliedschaftLesen(store, konto.id, raum);
    if (da && !((da.status === "entzogen" || ruhend) && String(da.person) === personId && da.mandantId === mandantId))
      return nein("Dieses Konto ist in diesem Raum schon einer anderen Person oder einem anderen Betrieb zugeordnet.");
    const lauf = await mitgliedlaufLesen(store, konto.id, raum);
    const generation = lauf && lauf.ok ? lauf.generation : null;
    if (da && (generation === null || await kontoZugangImBuch(store, konto.id, { raum, generation }) !== null))
      return nein("Der Stand ist noch nicht an die Widerrufbücher angeglichen. Server einmal starten und stoppen.");
    let anderswo;
    try { anderswo = await rolleAnderswo(store, konto.id, raum); }
    catch { return nein("Die Zuordnungen dieses Kontos lassen sich nicht vollständig lesen. Nichts wird erteilt."); }
    if (anderswo)
      return nein("Das Konto hat eine Rolle in einem anderen Raum: Die Zuordnung beendete dort seine Sitzungen und änderte "
        + "seinen Faktor. Ein eigenes Konto für diesen Betrieb verwenden.");
    const faktor = (await kontoFaktorStand(store, konto.id)).aktiv || await kontoFaktorPflichtImBuch(store, konto.id);
    const einrichtung = faktor ? "faktor-uebergeben" : ERSTEINRICHTUNG_ROLLEN.includes(rolle) ? "ersteinrichtungscode" : "keiner";
    if (einrichtung === "ersteinrichtungscode" && (person.rolle !== rolle || !personId))
      return nein("Der Personendatensatz trägt nicht die frühere Rolle; der Ersteinrichtungscode wäre nicht möglich.");
    ziel = { accountId: konto.id, email: String(konto.email || email), einrichtung, generation,
      selbesKonto: eigene.some((z) => z.art === "konto" && z.accountId === konto.id) };
  }
  const gesperrt = belegt.filter((z) => !z.rueckkehr && !z.verfallen);
  if (gesperrt.length && !sperreUebergehen)
    return nein("Der zuletzt beendete Zugang wurde nicht erkennbar durch eine Rückkehr der Person beendet"
      + ` (Sperre: ${String(gesperrt[0].durch || "ohne Angabe").replace(/\p{C}/gu, "?")}). Bewusst Gesperrtes wird nicht neu `
      + "erteilt; nach eigener Klärung mit dem Betrieb nur mit --sperre-uebergehen (wird vermerkt).");
  if (person.rolle !== undefined && person.rolle !== null && person.rolle !== rolle)
    return nein(`Der Personendatensatz trägt heute die Rolle „${person.rolle}“, der beendete Zugang „${rolle}“. `
      + "Unklar — nichts wird erteilt.");

  const kanaele = await kanaeleErmitteln(store, { raum, mandantId, personId, bestand, mandant, zugaenge, vorMs, personGilt, rolle,
    zielAccountId: ziel ? ziel.accountId : null });
  const plan = { raum, mandantId, betrieb, personId, art, anfrageAm, stand: String(stand), rolle, einheit, personGilt,
    person: { status: person.status ?? null, austritt: person.austritt ?? null },
    beleg: { art: beleg.art, am: beleg.am === null ? null : new Date(beleg.am).toISOString(), durch: beleg.durch, ruhend },
    sperreUebergangen: gesperrt.length > 0, ruhtBisher: ruht,
    ziel, ersetzteCodes: ersetzbar.map((z) => z.schluessel).sort(),
    verfristeteCodes: eigene.filter((z) => z.verfristetOffen).map((z) => z.schluessel).sort(), ohneWiderrufstand: vorOhne,
    kanaele };
  return { ...plan, abdruck: sha(JSON.stringify(plan)).slice(0, 16),
    anzeige: { betrieb: String(mandant.name || raum), person: [person.vorname, person.name].filter(Boolean).join(" ") } };
}

const kurz = (x) => sha(x).slice(0, 10);
const nachKennung = (a, b) => a.kennung.localeCompare(b.kennung);

/**
 * Was die Person während der Ruhe nicht nutzen kann, nach dem Entsperren aber wieder einlösen könnte: offene Einladungen
 * und noch laufende Ersteinrichtungscodes. Beide stehen nicht unter den Zugängen (zugaengeDesBetriebs).
 */
async function offenesDerPerson(store, raum, mandantId, personId) {
  const einladungen = (await offeneEinladungen(store, { raum, mandantId, personId }))
    .map((x) => ({ kennung: kurz(x.id), rolle: x.rolle, bis: fristAnzeige(x.bis) }));
  const codes = [];
  for (const [s, e] of Object.entries(await alleKontenStreng(store))) {
    if (!e || e.bestand !== raum || String(e.person) !== personId || (e.mandantId && e.mandantId !== mandantId)) continue;
    if (e.gesperrt || !ersteinrichtungOffen(e) || !(Date.parse(e.ersteinrichtung.bis) > Date.now())
      || await istWiderrufen(store, [s])) continue;
    codes.push({ schluessel: s, kennung: kurz(s), rolle: String(e.rolle), bis: String(e.ersteinrichtung.bis) });
  }
  return { einladungen: einladungen.sort(nachKennung), ersteinrichtung: codes.sort(nachKennung) };
}

/**
 * Plan des Entsperrens: welche ruhenden Zugänge wieder gelten. Umfang und Rolle bleiben, wie sie sind; weicht die Rolle
 * des Personendatensatzes ab, geschieht nichts.
 */
async function entsperrPlan(store, { raum, mandantId, personId, anfrageAm, vorMs, bestand, mandant, betrieb, stand, person }) {
  const zugaenge = await zugaengeDesBetriebs(store, raum, mandantId);
  const wieder = zugaenge.filter((z) => z.person === personId && z.gilt && (z.art !== "konto" || z.status === "aktiv"));
  if (!wieder.length)
    return nein("Es gibt keinen ruhenden Zugang dieser Person. Die Leitung lädt neu ein, oder der Betreiber erteilt neu.");
  const seitOhne = await ohneStandSeit();
  if (wieder.some((z) => ausDerZeitDavor(z, seitOhne)))
    return nein("Zugänge dieser Person stammen aus der Zeit vor einem Lauf ohne verlässlichen Widerrufstand "
      + `(${WIDERRUFSTAND_PROTOKOLL}): Ob sie inzwischen widerrufen waren, ist unbekannt. Es wird nicht entsperrt. `
      + "Bei einer Leitung neu erteilen (vorschau), sonst lädt die Leitung neu ein. Nichts geschehen."
      + (seitOhne === Infinity ? " Ursache hier: Das Protokoll enthält eine unlesbare Zeile ohne gültigen Reparaturvermerk; sie wird nicht "
        + "übergangen. Reparatur (nur Betreiber): server/werkzeug/widerrufprotokoll-reparieren.mjs befund, BETRIEBSHANDBUCH.md §5.2a." : ""));
  if (wieder.some((z) => person.rolle !== undefined && person.rolle !== null && person.rolle !== z.rolle))
    return nein("Die Rolle des Personendatensatzes weicht von der eines ruhenden Zugangs ab. Nichts wird entsperrt.");
  const rolle = person.rolle ?? wieder[0].rolle;
  /* Die eigene frühere Adresse zählt wie bei der Neuerteilung: die ruhenden Zugänge sind gerade nicht nutzbar. */
  const kanaele = await kanaeleErmitteln(store, { raum, mandantId, personId, bestand, mandant, vorMs, personGilt: true, rolle,
    zielAccountId: null, zugaenge: zugaenge.map((z) => (z.person === personId ? { ...z, gilt: false } : z)) });
  const offen = await offenesDerPerson(store, raum, mandantId, personId);
  const plan = { raum, mandantId, betrieb, personId, art: "entsperren", anfrageAm, stand: String(stand), rolle,
    einheit: wieder[0].einheit, personGilt: true, sperreUebergangen: false, ruhtBisher: true,
    zugaenge: wieder.map((z) => ({ art: z.art, rolle: z.rolle, einheit: z.einheit,
      kennung: sha(z.art === "konto" ? z.accountId : z.schluessel).slice(0, 10) })).sort((a, b) => a.kennung.localeCompare(b.kennung)),
    konten: wieder.filter((z) => z.art === "konto").map((z) => z.accountId).sort(),
    ziel: null, ersetzteCodes: [], verfristeteCodes: [], ...offen, kanaele };
  return { ...plan, abdruck: sha(JSON.stringify(plan)).slice(0, 16),
    anzeige: { betrieb: String(mandant.name || raum), person: [person.vorname, person.name].filter(Boolean).join(" ") } };
}

/* ------------------------------------------------------------------ Vorgangsbuch ----------------------------------- */

const pfefferGesetzt = () =>
  typeof process.env.CENTRIC_PFEFFER === "string" && process.env.CENTRIC_PFEFFER.trim().length > 0;
const buchSchluessel = () => {
  if (!pfefferGesetzt()) return nein("CENTRIC_PFEFFER fehlt.");
  return createHash("sha256").update(`centric-wiedererteilung-v1:${process.env.CENTRIC_PFEFFER}`).digest();
};
const siegel = (eintrag) => createHmac("sha256", buchSchluessel()).update(JSON.stringify(eintrag)).digest("hex");

/** Das Buch, geprüft. Beschädigt oder verändert: nichts wird erteilt. */
export async function vorgangsbuchLesen(verz = zustandsVerzeichnis()) {
  if (!pfefferGesetzt()) return nein("CENTRIC_PFEFFER fehlt.");
  let roh;
  try { roh = await readFile(path.join(verz, VORGANGSBUCH), "utf8"); }
  catch (e) { if (/** @type {any} */ (e).code === "ENOENT") return []; throw e; }
  const aus = [];
  let vor = "";
  for (const zeile of roh.split("\n")) {
    if (!zeile) continue;
    let x;
    try { x = JSON.parse(zeile); } catch { return nein("Das Vorgangsbuch ist beschädigt. Nichts geschehen."); }
    const { hmac, ...rest } = x;
    if (rest.vor !== vor || !gleich(hmac, siegel(rest))) return nein("Das Vorgangsbuch ist verändert worden. Nichts geschehen.");
    vor = hmac;
    aus.push(x);
  }
  return aus;
}

export async function vorgangsbuchSchreiben(verz, eintrag) {
  const bisher = await vorgangsbuchLesen(verz);
  const rest = { ...eintrag, zeit: new Date().toISOString(), vor: bisher.length ? bisher[bisher.length - 1].hmac : "" };
  const f = await open(path.join(verz, VORGANGSBUCH), "a", 0o600);
  try {
    await f.writeFile(`${JSON.stringify({ ...rest, hmac: siegel(rest) })}\n`);
    await f.sync();
  } finally { await f.close(); }
}

/* ------------------------------------------------------------------ Ausführung ------------------------------------- */

/**
 * Den bestätigten Plan ausführen. Aufrufer: nur unter der Prozesssperre der Ablage.
 * Reihenfolge so, dass ein Abbruch nie mehr öffnet als vorher: erst vermerken, dann alles Alte beenden, dann das Neue,
 * zuletzt den Abschluss. Ein Austritt wird nie aufgehoben (planErmitteln weist jeden ab).
 * @param {any} store
 * @param {{wunsch: Parameters<typeof planErmitteln>[1], bestaetigung: string, kanal: string, zustimmungAm: string,
 *   aktenzeichen: string, betreiber: string, rueckrufAm?: string|null, nachweis?: string|null}} a
 */
export async function wiedererteilen(store, { wunsch, bestaetigung, kanal, zustimmungAm, aktenzeichen, betreiber,
  rueckrufAm = null, nachweis = null }) {
  if (!AKTENZEICHEN.test(String(aktenzeichen || ""))) return nein("--aktenzeichen fehlt oder hat eine ungültige Form.");
  const verz = zustandsVerzeichnis();
  if ((await vorgangsbuchLesen(verz)).some((x) => x.aktenzeichen === aktenzeichen && x.schritt === "fertig"))
    return nein("Zu diesem Aktenzeichen wurde schon erteilt. Nichts Zusätzliches.");
  const plan = await planErmitteln(store, wunsch);
  if (!gleich(plan.abdruck, String(bestaetigung || "")))
    return nein("Der Stand entspricht nicht (mehr) der bestätigten Vorschau. Erneut die Vorschau aufrufen.");
  if (!plan.kanaele.some((k) => k.id === kanal))
    return nein("--kanal ist keiner der in der Vorschau genannten Kontaktwege. Ohne Zustimmung über einen solchen wird nichts erteilt.");
  const heute = betriebstag();
  if (!Number.isFinite(tagMs(zustimmungAm)) || zustimmungAm < plan.anfrageAm || zustimmungAm > heute
    || tagMs(heute) - tagMs(zustimmungAm) > ZUSTIMMUNG_TAGE * 86_400_000)
    return nein(`--zustimmung-am fehlt, liegt vor der Anfrage, in der Zukunft oder ist älter als ${ZUSTIMMUNG_TAGE} Tage.`);
  /* Der vermerkte Kontakt allein belegt nichts: Die Prüfung selbst muss geschehen sein und wird nie unterstellt. */
  const perKontakt = String(kanal).startsWith("kontakt:");
  if (perKontakt && (!Number.isFinite(tagMs(rueckrufAm)) || rueckrufAm < plan.anfrageAm || rueckrufAm > heute
    || !AKTENZEICHEN.test(String(nachweis || ""))))
    return nein("Über einen vermerkten Kontakt nur mit --rueckruf-am (Datum des Rückrufs, nicht vor der Anfrage) und "
      + "--nachweis (Fundstelle des Autorisierungsnachweises). Ohne eindeutige Verifikation wird nichts erteilt.");
  if (!perKontakt && (rueckrufAm || nachweis)) return nein("--rueckruf-am und --nachweis gehören nur zum Kontaktweg kontakt:….");

  const vermerk = { aktenzeichen, abdruck: plan.abdruck, raum: plan.raum, mandantId: plan.mandantId, personId: plan.personId,
    art: plan.art, rolle: plan.rolle, kanal, anfrageAm: plan.anfrageAm, zustimmungAm, betreiber,
    ...(perKontakt ? { rueckrufAm, nachweis } : {}),
    sperreUebergangen: plan.sperreUebergangen, ...(plan.ziel ? { konto: sha(plan.ziel.accountId).slice(0, 10) } : {}) };
  await vorgangsbuchSchreiben(verz, { ...vermerk, schritt: "beginn" });

  if (plan.art === "entsperren") {
    await entsperren(store, plan);
    return abschliessen(store, verz, vermerk, plan, {}, aktenzeichen);
  }
  if (plan.ersetzteCodes.length) {
    await widerrufen(store, plan.ersetzteCodes, "wiedererteilung-ersetzt");
    for (const s of plan.ersetzteCodes) await kontoAendern(store, s, (k) => (k ? gesperrtesKonto(k, "wiedererteilung-ersetzt") : k));
  }
  if (plan.verfristeteCodes.length) {
    await widerrufen(store, plan.verfristeteCodes, VERFRISTET_GESPERRT);
    for (const s of plan.verfristeteCodes) await kontoAendern(store, s, (k) => (k ? gesperrtesKonto(k, VERFRISTET_GESPERRT) : k));
  }

  /* Ruht noch etwas (bloße Statussperre), endet es endgültig, bevor das Neue entsteht: nichts Altes lebt neben ihm. */
  if (plan.ruhtBisher) {
    const wer = [{ mandantId: plan.mandantId, personId: plan.personId }];
    await zugaengeDerPersonenZurueckziehen(store, { raum: plan.raum, personen: wer, durch: RUECKKEHR });
    /* Nur die Ruhe: Ein Austritt im Buch bliebe auch dann, wenn der Plan ihn übersähe. */
    if (!(await nurRuheAufheben(() => ruheAufheben(store, plan.raum, wer, { durch: "betreiber-wiedererteilung" }))).ok)
      return nein("Die Ruhe ließ sich nicht aufheben (Stand geändert). Nichts erteilt.");
  }

  const ergebnis = plan.art === "code"
    ? await codeErteilen(store, plan, aktenzeichen)
    : await kontoZuordnen(store, plan);
  return abschliessen(store, verz, vermerk, plan, ergebnis, aktenzeichen);
}

/** Erst alles Laufende und noch Einlösbare beenden (offene Einladungen und Ersteinrichtungscodes, Sitzungen,
    Kontoanmeldungen, Schlüssel, Feed, Push-Anmeldungen), dann die Ruhe aufheben. */
async function entsperren(store, plan) {
  const wer = [{ mandantId: plan.mandantId, personId: plan.personId }];
  await einladungenDerPersonenWiderrufen(store,
    { raum: plan.raum, mandantId: plan.mandantId, personen: [plan.personId], grund: "entsperrt" });
  const codes = plan.ersteinrichtung.map((x) => x.schluessel);
  if (codes.length) {
    /* Erst ins Buch: Ein Abbruch darf keinen gesperrten Code zurücklassen, den eine ältere Sicherung wieder öffnet. */
    await widerrufen(store, codes, BEIM_ENTSPERREN);
    for (const s of codes) await kontoAendern(store, s, (k) => (k ? gesperrtesKonto(k, BEIM_ENTSPERREN) : k));
  }
  await sitzungenDerPersonenBeenden(store, { raum: plan.raum, personen: wer, feeds: true });
  for (const accountId of plan.konten) {
    const r = /** @type {any} */ (await ueberallAbmelden(accountId));
    if (!r || r.fehler) return nein("Die Sitzungen des Kontos ließen sich nicht beenden. Nichts entsperrt.");
  }
  if (!(await nurRuheAufheben(() => ruheAufheben(store, plan.raum, wer, { durch: "betreiber-wiedererteilung" }))).ok)
    return nein("Die Ruhe ließ sich nicht aufheben (Stand geändert). Nichts entsperrt.");
}

async function abschliessen(store, verz, vermerk, plan, ergebnis, aktenzeichen) {
  await vorgangsbuchSchreiben(verz, { ...vermerk, schritt: "fertig" });
  let protokolliert = true;
  try {
    await protokoll("einrichten", PROTOKOLL_WER, "erfolg",
      (plan.art === "entsperren" ? `Ruhender Zugang entsperrt (${plan.rolle}) · Aktenzeichen ${aktenzeichen}`
        : `Zugang neu erteilt (${plan.art}, ${plan.rolle}) · Aktenzeichen ${aktenzeichen}`)
        + (plan.sperreUebergangen ? " · Sperre übergangen" : ""), { mandantId: plan.mandantId, weg: "werkzeug" });
  } catch { protokolliert = false; }
  return { plan, ...ergebnis, protokolliert };
}

async function codeErteilen(store, plan, aktenzeichen) {
  const { mandant } = await betriebLesen(store, plan.raum, plan.mandantId);
  let code = null, schluessel = null;
  for (let i = 0; i < 5 && !code; i++) {
    const c = codeErzeugen();
    const s = neuHash(c);
    if (!s) return nein("CENTRIC_PFEFFER fehlt.");
    if (!(await alleKontenStreng(store))[s]) { code = c; schluessel = s; }
  }
  if (!code) return nein("Kein freier Code. Erneut versuchen.");
  /* Nur diese Felder: nichts vom alten Zugang (kein Faktorvermerk, keine Sperre, keine Kette). */
  await kontoAendern(store, /** @type {string} */ (schluessel), () => ({
    name: String(mandant.name || plan.raum), bestand: plan.raum, rolle: plan.rolle, person: plan.personId,
    betrieb: plan.betrieb, mandantId: plan.mandantId, ...(plan.einheit ? { einheit: plan.einheit } : {}),
    demo: false, gruppe: null, hinweis: null, angelegt: new Date().toISOString(),
    ...(mandant.laeuftAb ? { laeuftAb: mandant.laeuftAb } : {}),
    faktorPflicht: true, wiedererteilt: { aktenzeichen }, ...erstanmeldefrist(plan.rolle),
  }));
  return { code };
}

async function kontoZuordnen(store, plan) {
  const { accountId, einrichtung } = plan.ziel;
  const abgemeldet = await ueberallAbmelden(accountId);
  if (abgemeldet && /** @type {any} */ (abgemeldet).fehler) return nein("Die Sitzungen des Kontos ließen sich nicht beenden.");
  let faktor = null;
  if (einrichtung === "faktor-uebergeben") {
    /* Erst der neue Faktor, dann die Zuordnung: bei einem Abbruch dazwischen gibt es keinen Zugang. */
    if (!(await kontoFaktorPflichtImBuch(store, accountId))) {
      const v = await kontoFaktorPflichtVermerken(store, accountId);
      if (!v.geschrieben) return nein("Die Faktorpflicht ließ sich nicht ins Konto-Widerrufbuch schreiben.");
    }
    const r = /** @type {any} */ (await kontoFaktorUebergeben(store, accountId, "Konto"));
    if (!r.ok) return nein(`Kein neuer zweiter Faktor (${r.grund}).`);
    faktor = { geheimnis: r.geheimnis, otpauth: r.otpauth, wiederherstellung: r.wiederherstellung };
  }
  const konto = await accountLesenPerId(store, accountId);
  if (!konto) return nein("Das Konto ist nicht mehr lesbar.");
  const felder = { epoche: (Number(konto.epoche) || 1) + 1, ...(einrichtung === "keiner" ? {} : { faktorPflicht: true }) };
  const a = await accountAendern(store, accountId, felder);
  if (!a || !a.ok) return nein("Das Konto ließ sich nicht fortschreiben.");
  await accountFeedsBeiEpocheWiderrufen(store, accountId, "wiedererteilung-konto");
  const m = await mitgliedschaftAnlegen(store, { accountId, raum: plan.raum, betrieb: plan.betrieb, mandantId: plan.mandantId,
    person: plan.personId, rolle: plan.rolle, einheit: plan.einheit, status: "aktiv", eingeladenVon: "betreiber",
    ersetztEntzogene: true });
  if (!m.ok) return nein(`Zuordnung nicht angelegt (${/** @type {any} */ (m).grund}).`);
  if (einrichtung !== "ersteinrichtungscode") return { faktor };
  const { mandant } = await betriebLesen(store, plan.raum, plan.mandantId);
  const ec = await ersteinrichtungscodeAnlegen(store, { raum: plan.raum, mandantId: plan.mandantId, betrieb: plan.betrieb,
    person: plan.personId, name: mandant.name || plan.raum, laeuftAb: mandant.laeuftAb || null, accountId, rolle: plan.rolle });
  if (!ec.ok) return nein(`Zuordnung angelegt, aber kein Ersteinrichtungscode (${ec.grund}): werkzeug/ersteinrichtungscode-neu.mjs.`);
  return { faktor, ersteinrichtung: { code: ec.code, bis: ec.bis } };
}
