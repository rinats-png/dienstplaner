/* ==========================================================================
   EINLADUNGEN — die Leitung lädt eine Person ein (WP-18)

   Bis hierher entstanden Zugangscodes nur beim Betreiber (/api/zugaenge,
   mit frischer Anmeldung und zweitem Faktor). Die Leitung konnte niemanden
   aus ihrem eigenen Betrieb hereinholen, ohne den Betreiber zu bemühen —
   und der Betreiber sah dabei jeden Code im Klartext.

   Der Weg hier hat zwei Schritte, und das ist Absicht:

     1. Die Leitung stellt für EINE Person aus IHREM Betrieb eine Einladung
        aus. Sie bekommt nur die Einladung zu sehen, keinen Zugangscode.
     2. Wer die Einladung hat, löst sie genau einmal ein und bekommt dabei
        den persönlichen Zugangscode der Person. Er erscheint genau einmal.

   Die Einladung ist ein INHABERSCHLÜSSEL (Review-Auflage M3): Wer sie hat,
   bekommt den Code — das kann die eingeladene Person sein, aber ebenso die
   Leitung selbst, die die Einladung ja gesehen hat, oder jeder, an den sie
   unterwegs gerät. Die frühere Aussage „auch die Leitung kennt den Code
   nicht" war falsch. Richtig ist: Der Code steht nirgends im Klartext, die
   Leitung bekommt ihn nicht ausgehändigt, und JEDE Einlösung wird der
   Leitung angezeigt (Einladungsliste, Status „eingelöst" mit Zeitpunkt,
   Hinweis „neu eingelöst"). Hat die Person selbst nichts eingelöst, sperrt
   die Leitung den Zugang und lädt neu ein. Ein zweites Merkmal beim
   Einlösen (Geburtsdatum, Personalnummer) wurde geprüft und verworfen
   (docs/acc45/WP-18-NACHWEIS.md, B5): Es wäre der Leitung ebenso bekannt,
   ist leicht zu raten und würde Daten aus der Personalakte für einen
   fremden Zweck verwenden.

   „Ein Code = eine Person" heißt hier dreierlei:
     - der Code ist an genau eine Person gebunden (konto.person),
     - eine Person bekommt über diesen Weg keinen zweiten aktiven Code
       (wer schon einen hat, muss erst gesperrt werden),
     - eine Einladung gilt einmal und nur, solange sie die jüngste für diese
       Person ist (eine neue Einladung widerruft die ältere).

   Die Rolle kommt aus der Personalliste, nicht aus der Anfrage. Das ist
   dieselbe Wahrheit, die nach der Anmeldung gilt (rechte.mjs, wirksameRolle):
   Eine Einladung mit einer anderen Rolle als der eingetragenen würde nach
   der Anmeldung ohnehin auf die eingetragene zurückfallen — sie wird
   deshalb gar nicht erst ausgestellt.

   Fail-closed: Jeder Zweifel (Bestand oder Konten nicht lesbar, Betrieb
   verschoben, Person nicht mehr aktiv, Rolle geändert) ist ein Nein. Eine
   verbrauchte Einladung bleibt verbraucht, auch wenn danach etwas nicht
   passte — die Leitung lädt dann neu ein.

   ---------------------------------------------------------------------------
   Einmaligkeit über Prozesse und Instanzen (B3)

   Jede Einladung hat einen Zustandsvermerk `einladungsstatus:<id>`, der
   genau EINMAL angelegt werden kann — mit `setJSONWennNeu` (ablage.mjs:
   Zwischendatei, dann link(); link scheitert mit EEXIST, wenn es das Ziel
   schon gibt). Einlösen, Widerrufen und Ersetzen konkurrieren um diesen
   einen Vermerk; genau einer gewinnt, auch wenn zwei Prozesse auf
   derselben Ablage gleichzeitig zugreifen. Erst danach wird das Token
   gelöscht. Der Vermerk ist damit der Nachweis, dass die Einladung aus dem
   Umlauf ist — er steht, bevor irgendetwas angelegt wird.

   Die Grenze, ehrlich: Das gilt für Prozesse, die DIESELBE Ablage auf
   EINEM Dateisystem sehen (ein Rechner, ein Volume; auch zwei Container
   auf demselben Volume). link() ist dort atomar. Auf einem verteilten
   Speicher (NFS ohne verlässliches link, Objektspeicher, mehrere Volumes)
   trägt es nicht; dort braucht es einen Zustandsautomaten mit bedingtem
   Schreiben im Speicher selbst (Anlegen-wenn-fehlt bzw. Vergleich der
   Fassung). Die Laufnummer und die Prüfung „schon ein Zugang" laufen
   zusätzlich unter der prozesslokalen Raumsperre; gegen einen zweiten
   Prozess auf derselben Ablage steht beim Start die Prozesssperre
   (prozesssperre.mjs) — der Betrieb fährt heute genau einen Prozess.

   Die Frist (7 Tage) kommt aus token.mjs (Zweck „einladung").
   Account-Einladungen teilen den Zweck; Zugangseinladungen tragen
   `art: "zugang"`, damit sich die eine nicht als die andere einlösen lässt.
   ========================================================================== */

import { createHash, randomBytes } from "node:crypto";
import { tokenAusstellen, tokenAnsehen, tokenEinloesen } from "./token.mjs";
import { kontoLesenStreng, kontoSchreiben, alleKontenStreng } from "./konten.mjs";
import { ablageSchluessel, altHash, neuHash, gleich } from "./codes.mjs";
import { darfVergeben } from "./rollenvergabe.mjs";
import { kiBrPauseAktiv } from "./ki-steuerung.mjs";
import { darf, eigenerMandant, wirksameRolle, sitzungsRolleBekannt } from "./rechte.mjs";
import { aktivePerson, geltendePerson } from "./personengueltig.mjs";
import { heuteBerlin } from "./zeiterfassung.mjs";
import { betriebFuerNeuenCode, stelleDerKennung, codeBindung } from "./erstbefuellung.mjs";
import { bindungEntwertet } from "./betriebsfolge.mjs";
import { unterRaumsperre } from "./raumsperre.mjs";
import { bestandLesenStreng, ruheAufheben } from "./bestand.mjs";
import { rollenPflicht, rollenFaktorFrisch, rollenFaktorEingerichtet, rollenZweifaktorId } from "./betreiber-zweifaktor.mjs";
import { zweifaktorStand } from "./zweifaktor.mjs";
import { zugangZweiteLeitungAn } from "./schalter.mjs";
import { accountLesenPerId } from "./accounts.mjs";
import { passwortPruefen } from "./passwoerter.mjs";
import { passwortAbgeloestImBuch, kontobuchGeprueft, personKennung } from "./kontowiderrufbuch.mjs";
import { nurRuheAufheben, offeneEinschraenkungen } from "./widerrufstand.mjs";
import { kontoFaktorAktiv, kontoFaktorPruefen, kontoFaktorId } from "./kontofaktor.mjs";
import { bremse, notbremse, entlasten, notentlasten, protokoll, GRENZEN } from "./schutz.mjs";
import { mitgliedschaftenDesRaums, mitgliedlaufLesen, generationStimmt, accountSchluessel } from "./accounts.mjs";
import { kontoZugangImBuch } from "./kontowiderrufbuch.mjs";
import { widerrufstandZuFuer } from "./widerrufstand-tor.mjs";
import { raumBedienbar, RaumNichtFreiFehler } from "./loeschbuch.mjs";
import { kontoZugangPruefen } from "./accountanmeldung.mjs";
import { mailNormieren, mailBrauchbar } from "./adressen.mjs";
import { kontofaktorBenachrichtigen } from "./kontofaktor-benachrichtigung.mjs";
import { klaerungStand, klaerungenDesBetriebs, getrenntVon, zugaengeDerPerson } from "./identitaetsklaerung.mjs";
import { verknuepfungenMerken, verknuepfte, verknuepfteImBetrieb, personalnummerWirksam } from "./personenverknuepfung.mjs";
import { ERSTEINRICHTUNG_ROLLEN, ersteinrichtungscodeAnlegen, ersteinrichtungscodesDesKontosWiderrufen }
  from "./zugangscode-ersteinrichtung.mjs";

const ART = "zugang";
const NR_PRAEFIX = "einladungsnr:";
const META_PRAEFIX = "einladung:";
const STATUS_PRAEFIX = "einladungsstatus:";
const BLICK_PRAEFIX = "einladungsblick:";

/** Wie lange eine abgelaufene oder erledigte Einladung noch in der Liste steht. */
const LISTE_NACHLAUF_MS = 30 * 24 * 60 * 60 * 1000;
/** Die frische Bestätigung beim Ausstellen darf höchstens so alt sein (B1). */
export const FRISCH_MS = 5 * 60 * 1000;

/** @typedef {{ok: false, status: number, fehler: string, grund: string, bestaetigung?: string, id?: string}} Nein */

/**
 * Ergebnis ohne Erfolg: Status und Text für die Antwort, Grund fürs Protokoll.
 * @param {number} status @param {string} fehler @param {string} grund
 * @returns {Nein}
 */
const nein = (status, fehler, grund) => ({ ok: /** @type {false} */ (false), status, fehler, grund });

/* Für alles, was danach nicht mehr eingelöst werden kann, dieselbe Antwort:
   unbekannt, abgelaufen, schon benutzt, widerrufen und entwertet sehen von außen gleich aus. */
export const EINLADUNG_UNGUELTIG = "Diese Einladung ist ungültig, abgelaufen oder wurde schon verwendet. "
  + "Bitte die Organisationsleitung um eine neue.";

/* N1: Nach dem Verbrauch hilft kein „später erneut versuchen" — die Einladung ist weg. */
export const NEU_EINLADEN = "Der Zugang ließ sich gerade nicht anlegen. Die Einladung ist damit verbraucht — "
  + "bitte neu einladen lassen.";

const NICHT_LESBAR = "Die Zugänge lassen sich gerade nicht lesen. Bitte später erneut versuchen.";

const h = (...teile) => createHash("sha256").update(JSON.stringify(teile.map(String))).digest("hex");
const nrSchluessel = (raum, mandantId, person) => NR_PRAEFIX + h(raum, mandantId, person);
const betriebKuerzel = (raum, mandantId) => h(raum, mandantId).slice(0, 24);
const metaPraefix = (raum, mandantId) => `${META_PRAEFIX}${betriebKuerzel(raum, mandantId)}:`;
const metaSchluessel = (raum, mandantId, id) => metaPraefix(raum, mandantId) + id;
const statusSchluessel = (id) => STATUS_PRAEFIX + id;
/** V21 (raumloeschung.mjs): die Nebenschlüssel eines Listeneintrags — Zustandsvermerk, Laufnummer, Blickmarke des Betriebs.
    @param {{id: string, raum: string, mandantId: string, person: string}} meta */
export const einladungsSchluessel = (meta) => [statusSchluessel(meta.id), nrSchluessel(meta.raum, meta.mandantId, meta.person),
  BLICK_PRAEFIX + betriebKuerzel(meta.raum, meta.mandantId)];
const ID_FORM = /^[A-Za-z0-9_-]{16,48}$/;

async function nrLesen(store, schluessel) {
  const d = await store.get(schluessel, { type: "json" });
  return d && Number.isInteger(d.einladung) ? d.einladung : 0;
}

/* Dasselbe Alphabet und dieselbe Form wie die Codes aus /api/zugaenge.
   N3: verwerfendes Ziehen statt Modulo (wie token.mjs, codeErzeugen) — 256 % 26 ≠ 0. */
const ALPHABET = "ACDEFGHJKLMNPQRTUVWXY34679";
const GRENZE = 256 - (256 % ALPHABET.length);        // 234 = 9 × 26
function block() {
  let aus = "";
  while (aus.length < 4) {
    for (const b of randomBytes(8)) {
      if (b >= GRENZE) continue;
      aus += ALPHABET[b % ALPHABET.length];
      if (aus.length === 4) break;
    }
  }
  return aus;
}
const neuerCode = () => `${block()}-${block()}-${block()}`;
/** Nur für Prüfungen: die Codeerzeugung. */
export const _neuerCode = neuerCode;

const personName = (p) => [p.vorname, p.nachname].filter(Boolean).join(" ").trim() || String(p.id);

/** Gehört dieser Kontoeintrag zu genau dieser Person in genau diesem Betrieb? */
function kontoDerPerson(k, raum, bestand, mandantId, person) {
  if (!k || k.bestand !== raum || k.rolle === "betreiber" || k.demo === true) return false;
  if (k.person === null || k.person === undefined || String(k.person) !== String(person)) return false;
  /* W243: dieselbe Regel wie die Anmeldung — ein Code, der nicht mehr bindet (Altcode ohne eindeutige Zuordnung,
     Betrieb entfernt), ist kein nutzbarer Zugang und zählt für keinen Betrieb. */
  const b = codeBindung(bestand, k);
  return b.ok && b.mandantId === mandantId;
}

/** Hat die Person schon einen nutzbaren Zugang? Ein Lesefehler wird weitergereicht (fail-closed, M2). */
export async function aktiverZugangVorhanden(store, { raum, bestand, mandantId, person }) {
  const konten = await alleKontenStreng(store);
  return Object.values(konten).some((k) => kontoDerPerson(k, raum, bestand, mandantId, person) && !k.gesperrt);
}

/**
 * Welche dieser Personen haben schon einen nutzbaren Zugang (Zugangscode, nicht gesperrt)? Ein Lesen aller Konten;
 * ein Lesefehler wird weitergereicht (fail-closed). Für die Vorauswahl der Stapeleinladung; maßgeblich bleibt die
 * Prüfung in einladungAusstellen.
 * @returns {Promise<Set<string>>}
 */
export async function personenMitZugang(store, { raum, bestand, mandantId, personen }) {
  const gemeint = new Set(personen.map(String));
  const aus = new Set();
  for (const k of Object.values(await alleKontenStreng(store))) {
    if (!k || k.gesperrt || k.person === null || k.person === undefined || !gemeint.has(String(k.person))) continue;
    if (kontoDerPerson(k, raum, bestand, mandantId, k.person)) aus.add(String(k.person));
  }
  return aus;
}

/* --------------------------------------------------------------------------
   ZWEITE LEITUNG BEIM NEUEN ZUGANG (I.10; Betreiberentscheidung 12.12.2026: verbindlich; Schalter
   CENTRIC_ZUGANG_ZWEITE_LEITUNG, Vorgabe AN, nur `aus` schaltet ab)

   Hatte eine Person schon einen Zugang mit zweitem Faktor, ersetzt eine neue Einladung auch diesen Faktor. Dann braucht
   sie den Zugangscode und einen frischen Code aus der App einer WEITEREN Leitung des Betriebs (nicht die ausstellende,
   nicht die Zielperson). „Weitere Leitung" heißt: laut Personalliste Leitung (die Person zählt, nicht die Rolle am
   Zugang) mit einem Zugang mit zweitem Faktor, der nicht gesperrt ist ODER zu einer aktiven Person gehört. Ausnahme:
   Ein von der Leitung SELBST gesperrter Zugang (`selbstGesperrt`, lib/eigensperre.mjs) zählt nicht — niemand sonst kann
   diesen Vermerk setzen, und ohne ihn bliebe die übrige Leitung bei jeder solchen Einladung stecken. Zustimmen
   kann nur, wer beides ist: aktiv und nicht gesperrt. Gibt es keine weitere Leitung (Betrieb mit nur einer Leitung),
   bleibt der bisherige Weg — Antwort und Protokoll sagen es. Gemerkt wird nichts: Die Zustimmung gilt genau für diesen
   einen Aufruf, der Code aus der App nur einmal und nur in seinem Zeitfenster. Lesefehler bei Konten und Faktoren werden
   weitergereicht (fail-closed). Alle anderen Wege der Leitung (Sperren, Planen, Verwalten) brauchen keine Zustimmung.
   -------------------------------------------------------------------------- */

/** Alle Zugänge (auch gesperrte) mit eingerichtetem zweitem Faktor: Schlüssel → Konto. */
async function zugaengeMitFaktor(store, konten, passt) {
  const aus = new Map();
  for (const [schl, k] of Object.entries(konten)) {
    if (!passt(k)) continue;
    if (k.zweiterFaktor === true || (await zweifaktorStand(store, rollenZweifaktorId(schl))).aktiv) aus.set(schl, k);
  }
  return aus;
}

/* E-MAIL-KONTO ALS ZWEITE LEITUNG (Betreiberentscheidung 12.12.2026, Nachtrag): Es zählt die eigenständige Person,
   nicht die Zugangsart. Ein Konto zählt nur, wenn es heute zustimmen KÖNNTE — dieselben Voraussetzungen wie ein Code:
   aktives, bestätigtes Konto mit Passwort, schon einmal angemeldet (`letzteAnmeldung`), eingerichteter zweiter Faktor,
   aktive Mitgliedschaft in genau diesem Betrieb mit stimmender Generation, nicht im Konto-Widerrufbuch, Person laut
   Personalliste aktive Leitung (und nicht die handelnde oder eingeladene Person, auch nicht unter gleicher
   Personalnummer). Ein nie benutztes oder faktorloses Konto zählt nicht. Ein ENTZOGENES oder GESPERRTES Konto einer
   weiterhin aktiven Leitungsperson hält die Bedingung fest wie ein gesperrter Code (`haltend`), wenn es vorher hätte
   zählen können (bestätigt, angemeldet, Faktor eingerichtet) — sonst wäre Entziehen der Umweg um die Zustimmung.
   Zustimmen kann es nicht. Ausgenommen wie beim Code: eine selbst vorgenommene Sperre bzw. ein eigener Austritt
   (`selbstGesperrt`/`selbstEntzogen`) und eine als ausgeschieden geführte Person.
   Die Zustimmung verlangt Adresse und Passwort (dieselbe Prüfung wie die Anmeldung, kontoZugangPruefen) unter der
   Anmeldebremse `anmelden-konto` samt Notbremse, dazu einen frischen Code aus der App (kontoFaktorFrisch, Bremse
   `zweifaktor`, nur TOTP). Lesefehler werfen (fail-closed). */

/**
 * Konten weiterer Leitungen: `zustimmbar` (accountId → Mitgliedschaft) können zustimmen; `haltend` sind entzogene oder
 * gesperrte Konten aktiver Leitungspersonen, die die Bedingung nur festhalten. Wirft bei Lesefehler.
 */
async function kontoLeitungen(store, { raum, m, eigenesKonto, passt }) {
  const aus = new Map(), haltend = new Set();
  for (const mi of await mitgliedschaftenDesRaums(store, raum, { nurAktive: false })) {
    if (!mi || mi.mandantId !== m.id || (mi.status !== "aktiv" && mi.status !== "entzogen")) continue;
    const id = String(mi.accountId || "");
    const person = mi.person === null || mi.person === undefined ? "" : String(mi.person);
    if (!id || id === eigenesKonto || !person || !passt(person)) continue;
    const a = await accountLesenPerId(store, id);
    if (!a || !a.emailVerifiziertAm || !a.letzteAnmeldung) continue;
    const zu = mi.status === "entzogen" || a.status === "gesperrt";
    if (zu) {
      if (mi.selbstEntzogen !== true && a.selbstGesperrt !== true && await kontoFaktorAktiv(store, id)) haltend.add(id);
      continue;
    }
    if (a.status !== "aktiv" || !a.passwort) continue;
    const lauf = await mitgliedlaufLesen(store, id, raum);
    if (!lauf.ok) throw new Error("Einladung: Mitgliedslauf nicht lesbar");
    if (!generationStimmt(mi, "generation" in lauf ? lauf.generation : null)) continue;
    if (await kontoZugangImBuch(store, id, { raum, generation: mi.generation })) continue;
    if (!(await kontoFaktorAktiv(store, id))) continue;
    aus.set(id, mi);
  }
  return { zustimmbar: aus, haltend };
}

/** Zustimmung mit Adresse, Passwort und Code aus der App. @returns {Promise<{ok: boolean, gebremst?: number, person?: string}>} */
async function kontoZustimmung(store, { z, k, kontoleitungen }) {
  const norm = mailNormieren(z.email);
  const ziel = mailBrauchbar(norm) ? accountSchluessel(norm) : null;
  const b = await bremse("anmelden-konto", k, ziel);
  if (!b.frei) return { ok: false, gebremst: b.wartet || 60 };
  const n = notbremse("anmelden-konto", k);
  if (!n.frei) return { ok: false, gebremst: n.wartet || 60 };
  const erst = await kontoZugangPruefen(store, { email: z.email, passwort: z.passwort });
  if (!erst.ok || !("konto" in erst) || !kontoleitungen.has(String(erst.konto.id))) {
    await new Promise((r) => setTimeout(r, 400));
    return { ok: false };
  }
  /* Nur ein Code aus der App (sechs Ziffern), kein Wiederherstellungscode — wie beim Code-Zugang. */
  const app = typeof z.zweifaktor === "string" ? z.zweifaktor.replace(/\s/g, "") : "";
  if (!/^\d{6}$/.test(app)) return { ok: false };
  const f = await kontoFaktorFrisch({ store, k, sitzung: { herkunft: { accountId: String(erst.konto.id) } }, code: app });
  if (f.ok !== true && f.status === 503) throw new Error("Einladung: zweiter Faktor nicht prüfbar");
  if (f.ok !== true && f.status === 429) return { ok: false, gebremst: Number(/** @type {any} */ (f).wartet) || 60 };
  if (f.ok !== true) return { ok: false };
  await entlasten("anmelden-konto", k, b);
  notentlasten("anmelden-konto", k);
  return { ok: true, person: String(kontoleitungen.get(String(erst.konto.id))?.person ?? "") };
}

/**
 * `hatte`: Die Person hatte schon einen Zugang mit zweitem Faktor. `noetig`: Dann gibt es auch eine weitere Leitung
 * (Code-Zugang oder E-Mail-Konto).
 * @returns {Promise<{hatte: boolean, noetig: boolean, erfuellt?: boolean, ohnePerson?: boolean, gebremst?: number,
 *   klaerung?: {eigene?: string, offen: Array<{name: string, grund: string}>}, zweiteUngeklaert?: boolean, verknuepft?: string[],
 *   niemand?: boolean}>}
 */
async function zweiteLeitungPruefen(store, { sitzung: s, bestand, m, ziel, zweite, k, jetzt }) {
  const konten = await alleKontenStreng(store);
  const satz = (id) => (Array.isArray(m.personen) ? m.personen : []).find((x) => x && String(x.id) === id);
  /* Dieselbe Personalnummer ist dieselbe Person, auch unter zweiter Kennung. */
  /* Platzhalter (leer, nur Nullen/Striche) sind keine Nummer (personalnummerWirksam). */
  const nummer = (id) => personalnummerWirksam(satz(id));
  const zielNummer = nummer(ziel.person);
  /* Variante A: Die Verknüpfung über die Nummer ist serverseitig festgehalten (personenverknuepfung.mjs) — eine später
     geänderte oder entfernte Nummer, ein neu gespeicherter oder importierter Eintrag hebt sie nicht auf. Zuerst den
     heutigen Stand festhalten (Räume, die seit der Auslieferung nicht geschrieben wurden), dann die Verknüpften lesen. */
  await verknuepfungenMerken(store, ziel.raum, bestand);
  const zielIds = await verknuepfte(store, ziel.raum, m.id, [ziel.person, ...(zielNummer
    ? (m.personen || []).filter((x) => x && nummer(String(x.id)) === zielNummer).map((x) => String(x.id)) : [])]);
  /* Vom Betreiber festgestellt verschiedene Personen (identitaetsklaerung.mjs, Trennung): nur genau dieses Paar. */
  for (const x of await getrenntVon(store, { raum: ziel.raum, bestand, m, person: String(ziel.person), kandidaten: zielIds, konten }))
    zielIds.delete(x);
  let hatte = (await zugaengeMitFaktor(store, konten,
    (x) => [...zielIds].some((id) => kontoDerPerson(x, ziel.raum, bestand, m.id, id)))).size > 0;
  if (!hatte) {
    for (const mi of await mitgliedschaftenDesRaums(store, ziel.raum, { nurAktive: false })) {
      if (!mi || mi.mandantId !== m.id || !zielIds.has(String(mi.person || ""))) continue;
      if (await kontoFaktorAktiv(store, String(mi.accountId))) { hatte = true; break; }
    }
  }
  if (!hatte) return { hatte: false, noetig: false };

  const eigene = s.person === null || s.person === undefined || s.person === "" ? null : String(s.person);
  const tag = heuteBerlin(new Date(jetzt()));
  /* Festgehalten oder heute über die Nummer mit der handelnden Person verknüpfte Einträge zählen ebenso wenig als weitere
     Leitung — außer der Betreiber hat das Paar ausdrücklich getrennt. Gleiche Nummer mit der eingeladenen Person: zielIds. */
  const eigeneIds = eigene ? await verknuepfteImBetrieb(store, ziel.raum, m, eigene) : new Set();
  if (eigene) for (const x of await getrenntVon(store, { raum: ziel.raum, bestand, m, person: eigene, kandidaten: eigeneIds, konten }))
    eigeneIds.delete(x);
  const weitere = (person) => !zielIds.has(person) && person !== eigene && !eigeneIds.has(person)
    && satz(person)?.rolle === "leitung";
  const leitungen = await zugaengeMitFaktor(store, konten, (x) => !!x
    && x.person !== null && x.person !== undefined && weitere(String(x.person))
    && (!x.gesperrt || (x.selbstGesperrt !== true && !!aktivePerson(m, x.person, tag)))
    && kontoDerPerson(x, ziel.raum, bestand, m.id, x.person));
  const eigenesKonto = String(s.herkunft?.accountId || "");
  const kl = await kontoLeitungen(store, { raum: ziel.raum, m, eigenesKonto,
    passt: (person) => weitere(person) && !!aktivePerson(m, person, tag) });
  const kontoleitungen = kl.zustimmbar;
  /* Andere aktive Leitungseinträge mit Zugang, die NUR über eine Personalnummer (festgehalten oder heute) mit der handelnden
     oder der eingeladenen Person verknüpft sind: Sie können nicht zustimmen, halten die Pflicht aber aufrecht und führen nie
     zur Einpersonenausnahme — sonst könnte eine Leitung die andere per Nummernänderung „mit sich verknüpfen“ und danach
     ohne Zustimmung einladen. Auswege: Trennung durch den Betreiber; ein echter Doppeleintrag als ausgeschieden geführt. */
  const verknuepftHaltend = [];
  for (const id of new Set([...eigeneIds, ...zielIds])) {
    if (id === eigene || id === String(ziel.person) || satz(id)?.rolle !== "leitung" || !aktivePerson(m, id, tag)) continue;
    if ((await zugaengeDerPerson(store, { raum: ziel.raum, bestand, m, person: id, konten })).size)
      verknuepftHaltend.push(personName(satz(id) || { id }));
  }
  if (!leitungen.size && !kontoleitungen.size && !kl.haltend.size && !verknuepftHaltend.length) return { hatte: true, noetig: false };

  const nicht = { hatte: true, noetig: true, erfuellt: false };
  /* Ohne eigene Person lässt sich nicht zeigen, dass die zweite Leitung jemand anderes ist. */
  if (!eigene) return { ...nicht, ohnePerson: true };

  /* Variante A (Entscheidung 12.12.2026 19:00 Nr. 6, Nachtrag): Zählen kann die Zustimmung nur zwischen Personen, deren
     Identität der Betreiber bestätigt hat (identitaetsklaerung.mjs) — die auslösende UND die zustimmende. Die Pflicht
     (`noetig`) bleibt davon unberührt. Ist schon vorher klar, dass es nicht gehen kann, sagt die Antwort im Klartext,
     was fehlt — bevor jemand Code oder Passwort eingibt. */
  const stand = new Map();
  const geklaert = async (person) => {
    if (!stand.has(person)) stand.set(person, await klaerungStand(store, { raum: ziel.raum, bestand, m, person, konten }));
    return stand.get(person);
  };
  const eigenStand = await geklaert(eigene);
  const kandidaten = new Set([...[...leitungen.values()].filter((x) => !x.gesperrt && aktivePerson(m, x.person, tag))
    .map((x) => String(x.person)), ...[...kontoleitungen.values()].map((mi) => String(mi.person))]);
  /* Kann niemand zustimmen außer verknüpften Einträgen: Klartext mit den Auswegen. */
  if (!kandidaten.size && verknuepftHaltend.length)
    return { ...nicht, verknuepft: verknuepftHaltend };
  if (!kandidaten.size) return { ...nicht, niemand: true };
  const offen = [];
  let einer = false;
  for (const person of kandidaten) {
    const st = await geklaert(person);
    if (st.stand === "geklaert") einer = true;
    else offen.push({ name: personName(satz(person) || { id: person }), grund: st.grund });
  }
  /* Ohne jede Leitung, die heute zustimmen könnte (die Pflicht halten nur gesperrte Zugänge), bleibt die bisherige Antwort. */
  if (eigenStand.stand !== "geklaert" || (kandidaten.size > 0 && !einer))
    return { ...nicht, klaerung: { ...(eigenStand.stand !== "geklaert" ? { eigene: eigenStand.grund } : {}),
      offen: einer ? [] : offen } };
  const zweiteGeklaert = async (person) => !!person && (await geklaert(person)).stand === "geklaert";

  const z = zweite && typeof zweite === "object" ? /** @type {any} */ (zweite) : {};
  if (typeof z.email === "string" && z.email.trim()) {
    const e = await kontoZustimmung(store, { z, k, kontoleitungen });
    if (e.gebremst) return { ...nicht, gebremst: e.gebremst };
    if (e.ok && !(await zweiteGeklaert(e.person))) return { ...nicht, zweiteUngeklaert: true };
    return { ...nicht, erfuellt: e.ok };
  }
  const code = typeof z.zugangscode === "string" ? z.zugangscode.trim() : "";
  if (!code) return nicht;
  const schl = [ablageSchluessel(code), altHash(code)].find((h) => leitungen.has(h));
  if (!schl || schl === s.konto || leitungen.get(schl).gesperrt
    || !aktivePerson(m, leitungen.get(schl).person, tag)) return nicht;
  /* Nur ein Code aus der App (sechs Ziffern), kein Wiederherstellungscode — wie kontoFaktorFrisch. */
  const app = typeof z.zweifaktor === "string" ? z.zweifaktor.replace(/\s/g, "") : "";
  if (!/^\d{6}$/.test(app)) return nicht;
  const f = await rollenFaktorFrisch({ store, k, sitzung: { konto: schl }, code: app });
  if (f.ok !== true && f.status === 503) throw new Error("Einladung: zweiter Faktor nicht prüfbar");
  /* Erst nach bestandener Prüfung verraten, dass gerade diese Person ungeklärt ist (sonst ein Orakel für Codes). */
  if (f.ok === true && !(await zweiteGeklaert(String(leitungen.get(schl).person)))) return { ...nicht, zweiteUngeklaert: true };
  return { hatte: true, noetig: true, erfuellt: f.ok === true };
}

/** Der Grund am Vorgang, wenn die zweite Zustimmung entfällt (Einpersonenbetrieb, genehmigte Ausnahme). */
export const GRUND_KEINE_WEITERE = "Keine weitere Leitung mit zweitem Faktor (Code oder E-Mail-Konto), die zustimmen könnte.";
/** Der Grund, wenn der Betreiber die zweite Leitung abgeschaltet hat (CENTRIC_ZUGANG_ZWEITE_LEITUNG=aus). */
export const GRUND_ABGESCHALTET = "Vom Betreiber abgeschaltet (CENTRIC_ZUGANG_ZWEITE_LEITUNG=aus).";

/* Die Absage, wenn die Zustimmung fehlt. Bei falschen Angaben immer derselbe Satz — er verrät nicht, was nicht stimmt. */
const ZWEITE_ANFANG = "Diese Person hatte schon einen Zugang mit zweitem Faktor. ";
const ZWEITE_FEHLT = `${ZWEITE_ANFANG}Für einen neuen muss eine weitere Leitung mit ihrem Zugangscode oder ihrem `
  + "E-Mail-Konto (Adresse und Passwort) und einem frischen Code aus der App zustimmen.";
const ZWEITE_FALSCH = "Die Zustimmung der weiteren Leitung wurde nicht angenommen. Bitte Zugangscode bzw. Adresse und "
  + "Passwort und den nächsten Code aus ihrer App eingeben (jeder Code gilt nur einmal). Zustimmen kann nur eine aktive Leitung mit nicht gesperrtem "
  + "Zugang, nicht du selbst und nicht die eingeladene Person.";
/* S1: Niemand kann zustimmen (die Pflicht halten nur gesperrte oder nicht nutzbare Zugänge) — dann nicht nach einer
   Zustimmung fragen, die es nicht geben kann. Die Bedingung selbst bleibt. */
const ZWEITE_NIEMAND = `${ZWEITE_ANFANG}Für einen neuen muss eine weitere Leitung zustimmen, und zurzeit kann das keine `
  + "(Zugang gesperrt oder nicht nutzbar, oder Person nicht aktiv). Ist eine Leitung ausgeschieden, sperre ihren Zugang und "
  + "führe sie als ausgeschieden. Sonst wende dich an den Betreiber.";
const ZWEITE_OHNE_PERSON = `${ZWEITE_ANFANG}Dafür muss eine weitere Leitung zustimmen. Dein Anmeldezugang ist keiner `
  + "Person zugeordnet: Bitte mit deinem persönlichen Leitungszugang anmelden und erneut einladen.";

/* Variante A: Klartext, welche Klärung fehlt (Namen nur aus dem eigenen Betrieb, die die Leitung ohnehin sieht). */
const KLAERUNG_ANFANG = `${ZWEITE_ANFANG}Für einen neuen muss eine weitere Leitung zustimmen — und das zählt nur zwischen `
  + "Leitungspersonen, deren Identität der Betreiber bestätigt hat. Personalnummern klären das nicht. ";
const KLAERUNG_ENDE = "Bitte den Betreiber um die Identitätsklärung (Betreiberkonsole, Ansicht „Selbststarts“); danach erneut einladen.";
/** @param {{eigene?: string, offen: Array<{name: string, grund: string}>}} k */
export function klaerungText(k) {
  const teile = [];
  if (k.eigene) teile.push(`Deine eigene Identität: ${k.eigene}`);
  if (k.offen && k.offen.length)
    teile.push(`Keine weitere Leitung ist geklärt — offen: ${k.offen.map((x) => `${x.name} (${x.grund.replace(/\.$/, "")})`).join(", ")}.`);
  return KLAERUNG_ANFANG + teile.join(" ") + " " + KLAERUNG_ENDE;
}
/** Variante A: Die einzige weitere Leitung ist nur über eine Personalnummer verknüpft. @param {string[]} namen */
export function verknuepftText(namen) {
  return `${ZWEITE_ANFANG}Für einen neuen muss eine weitere Leitung zustimmen. ${namen.join(", ")} `
    + `${namen.length > 1 ? "sind" : "ist"} über eine Personalnummer (heute oder früher) mit dir oder der eingeladenen Person `
    + "verknüpft und zählt deshalb nicht als weitere Person — die Pflicht bleibt trotzdem bestehen. Auswege: Der Betreiber "
    + "stellt nach Prüfung fest, dass es verschiedene Personen sind; ist es ein doppelter Eintrag derselben Person, den "
    + "Eintrag als ausgeschieden führen oder entfernen. Eine Änderung der Personalnummer hebt die Verknüpfung nicht auf.";
}
const ZWEITE_UNGEKLAERT = "Die Zustimmung kam von einer Leitung, deren Identität der Betreiber (noch) nicht bestätigt hat — "
  + "sie zählt deshalb nicht. Bitte eine geklärte Leitung zustimmen lassen oder den Betreiber um die Klärung bitten.";

/* --------------------------------------------------------------------------
   PRÜFEN, OB EINE SITZUNG FÜR DIESEN BETRIEB EINLADEN DARF
   -------------------------------------------------------------------------- */

/**
 * Die gemeinsame Vorprüfung für Ausstellen, Liste und Widerruf.
 * @returns {{ok: true, m: any, vergeber: string}|{ok: false, status: number, fehler: string, grund: string}}
 */
function leitungPruefen(s, bestand) {
  if (!s || s.nurSicherung) return nein(401, "Nicht angemeldet.", "keine Sitzung");
  if (s.support === true || s.intelligence === true || s.platzhalter === true)
    return nein(403, "Keine Berechtigung für Einladungen.", "sonderzugang");
  if (s.demo === true) return nein(403, "Im Demozugang lassen sich keine Einladungen verwalten.", "demo");
  if (s.rolle === "betreiber" || !sitzungsRolleBekannt(s.rolle))
    return nein(403, "Einladungen verwaltet die Organisationsleitung.", "rolle der sitzung");
  if (!bestand || !Array.isArray(bestand.mandanten) || !bestand.mandanten.length)
    return nein(409, "Der Betrieb ist noch nicht eingerichtet.", "kein bestand");
  /* Der eigene Betrieb muss eindeutig der sein, an den die Sitzung gebunden ist. Eine Sitzung ohne
     Betriebskennung (alter Code in einem Raum mit mehreren Betrieben) verwaltet nichts. */
  const m = eigenerMandant(bestand, s);
  if (!s.mandantId || !m || m.id !== s.mandantId)
    return nein(403, "Dieser Zugang ist keinem Betrieb eindeutig zugeordnet.", "betrieb nicht eindeutig");
  const vergeber = wirksameRolle(s, bestand);
  if (!darf(vergeber, "roles.assign"))
    return nein(403, "Einladungen verwaltet die Organisationsleitung.", `keine rollenvergabe (${vergeber})`);
  return { ok: true, m, vergeber };
}

/**
 * N-1 (Sicherheitsreview): die Rechteprüfung für den Endpunkt — VOR der frischen Bestätigung. Sonst erführe eine
 * Sitzung ohne Rollenvergabe an der Antwort, ob ihr Passwort bzw. Zugangscode stimmt.
 * @returns {{ok: true, m: any, vergeber: string}|{ok: false, status: number, fehler: string, grund: string}}
 */
export const einladungRechtePruefen = (s, bestand) => leitungPruefen(s, bestand);

/* --------------------------------------------------------------------------
   FRISCHE BESTÄTIGUNG BEIM AUSSTELLEN (B1)

   Ein abgegriffenes Sitzungsmerkmal soll keine Einladungen — also neue
   Zugänge — prägen können. Verlangt wird eine Bestätigung, die höchstens
   FRISCH_MS (fünf Minuten) zurückliegt, über den Anmeldeweg, den es schon
   gibt; ein neues Anmeldeverfahren entsteht hier nicht:

     Pflicht für den zweiten Faktor (CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT=1):
       - ein aktueller Code aus der App im Rumpf (`bestaetigung.zweifaktor`,
         einmalig, ±30 s), oder
       - eine Anmeldung MIT bestandenem zweitem Faktor, die höchstens fünf
         Minuten alt ist.
     Ohne Pflicht:
       - Zugang MIT eingerichtetem zweitem Faktor (D-N2): wie unter Pflicht —
         Code aus der App oder Anmeldung mit Faktor ≤ fünf Minuten; der
         Zugangscode allein genügt nicht;
       - Sitzung aus einem Zugangscode: der eigene Zugangscode im Rumpf
         (`bestaetigung.zugangscode`, muss genau der Code dieser Sitzung
         sein), ein Code aus der App (falls eingerichtet), oder eine
         Anmeldung, die höchstens fünf Minuten alt ist;
       - Sitzung aus einem Konto (E-Mail und Passwort): das Passwort
         (`bestaetigung.passwort`). Eine junge Arbeitssitzung zählt hier
         nicht — sie entsteht bei der Betriebsauswahl, nicht bei der
         Passworteingabe.
   Fehlt die Bestätigung oder stimmt sie nicht: 403. Ablage nicht lesbar: 503.
   -------------------------------------------------------------------------- */

const ohneBestaetigung = (art) => ({
  ...nein(403, art === "zweifaktor"
    ? "Bitte zur Bestätigung den aktuellen Code aus der App eingeben (höchstens fünf Minuten alt)."
    : "Bitte zur Bestätigung die eigene Anmeldung wiederholen: Zugangscode bzw. Passwort eingeben.",
  `frische bestaetigung fehlt (${art})`),
  bestaetigung: art,
});

/**
 * @param {object} store  Ablage „centric"
 * @param {{sitzung: any, bestaetigung?: any, k?: string, jetzt?: () => number, env?: Record<string, string|undefined>}} o
 * @returns {Promise<{ok: true, art: string}|{ok: false, status: number, fehler: string, grund: string, bestaetigung?: string}>}
 */
export async function frischeBestaetigung(store, { sitzung: s, bestaetigung, k = "", jetzt = Date.now,
  env = process.env }) {
  const b = bestaetigung && typeof bestaetigung === "object" && !Array.isArray(bestaetigung) ? bestaetigung : {};
  const ausKonto = !!(s && s.herkunft && typeof s.herkunft === "object");
  const seit = Number(s && s.seit);
  const jung = !ausKonto && Number.isFinite(seit) && seit > 0 && jetzt() - seit <= FRISCH_MS && jetzt() - seit >= -60_000;
  const pflicht = rollenPflicht(env);

  /* E-16: Eine Arbeitssitzung aus einem KONTO bestätigt mit dem Faktor des Kontos (kontofaktor.mjs). Bis E-16 suchte
     rollenFaktorFrisch nur den Faktor eines Zugangscodes — eine Kontoleitung konnte unter Pflicht nie frisch
     bestätigen (keine Einladung, kein Ersteinrichtungscode für ihr Team). Nur ein Code aus der App (sechs Ziffern),
     kein Wiederherstellungscode: Er ist für die Anmeldung da, nicht für das Prägen neuer Zugänge. */
  if (ausKonto && typeof b.zweifaktor === "string" && b.zweifaktor.trim()) {
    const f = await kontoFaktorFrisch({ store, k, sitzung: s, code: b.zweifaktor });
    if (f.ok === true) return { ok: true, art: "zweifaktor" };
    return { ...nein(f.status, f.fehler, f.grund), bestaetigung: "zweifaktor" };
  }
  if (typeof b.zweifaktor === "string" && b.zweifaktor.trim()) {
    const f = await rollenFaktorFrisch({ store, k, sitzung: s, code: b.zweifaktor });
    if (f.ok === true) return { ok: true, art: "zweifaktor" };
    return { ...nein(f.status, f.fehler, f.grund), bestaetigung: "zweifaktor" };
  }
  if (pflicht) {
    if (jung && s.zweifaktor === true) return { ok: true, art: "anmeldung-mit-faktor" };
    return ohneBestaetigung("zweifaktor");
  }
  if (ausKonto) {
    /* E-16 (wie D-N2 für Zugangscodes): Hat das Konto einen aktiven Faktor, genügt das Passwort allein nicht. */
    let kontoMitFaktor;
    try { kontoMitFaktor = await kontoFaktorAktiv(store, String(s.herkunft.accountId || "")); }
    catch { return nein(503, "Der zweite Faktor lässt sich gerade nicht prüfen. Bitte später erneut versuchen.", "faktor nicht lesbar"); }
    if (kontoMitFaktor) return ohneBestaetigung("zweifaktor");
    if (typeof b.passwort !== "string" || !b.passwort) return ohneBestaetigung("passwort");
    let konto;
    try { konto = await accountLesenPerId(store, String(s.herkunft.accountId || "")); }
    catch { return nein(503, "Die Anmeldung lässt sich gerade nicht prüfen. Bitte später erneut versuchen.", "konto nicht lesbar"); }
    let stimmt = !!konto && konto.status === "aktiv" && await passwortPruefen(b.passwort, konto.passwort);
    /* BE-1 Rest (kontowiderrufbuch.mjs): ein abgelöster Prüfwert (zurückgespielte Ablage) gilt auch hier nicht — nach
       außen wie ein falsches Passwort; Buch nicht prüfbar → 503 (fail-closed). */
    if (stimmt) {
      try { if (await passwortAbgeloestImBuch(store, konto.id, konto.passwort)) stimmt = false; }
      catch { return nein(503, "Die Anmeldung lässt sich gerade nicht prüfen. Bitte später erneut versuchen.", "konto-widerrufbuch nicht prüfbar"); }
    }
    if (!stimmt) {
      await new Promise((r) => setTimeout(r, 400));
      return { ...nein(403, "Das Passwort stimmt nicht.", "passwort falsch"), bestaetigung: "passwort" };
    }
    return { ok: true, art: "passwort" };
  }
  /* D-N2 (Sicherheitsreview N-2): Ist für diesen Zugang ein zweiter Faktor eingerichtet, wird er auch ohne Pflicht
     verlangt — wie unter Pflicht: ein Code aus der App (oben) oder eine Anmeldung MIT Faktor, höchstens fünf Minuten
     alt. Der Zugangscode allein genügt dann nicht: Wer einen Faktor eingerichtet hat, soll nicht mit dem ersten Faktor
     allein neue Zugänge prägen können. */
  let mitFaktor;
  try { mitFaktor = await rollenFaktorEingerichtet({ store, sitzung: s }); }
  catch { return nein(503, "Der zweite Faktor lässt sich gerade nicht prüfen. Bitte später erneut versuchen.", "faktor nicht lesbar"); }
  if (mitFaktor) {
    if (jung && s.zweifaktor === true) return { ok: true, art: "anmeldung-mit-faktor" };
    return ohneBestaetigung("zweifaktor");
  }
  if (typeof b.zugangscode === "string" && b.zugangscode) {
    const konto = String((s && s.konto) || "");
    const kandidaten = [neuHash(b.zugangscode), altHash(b.zugangscode)].filter(Boolean);
    const stimmt = !!konto && kandidaten.some((x) => gleich(x, konto));
    if (!stimmt) {
      await new Promise((r) => setTimeout(r, 400));
      return { ...nein(403, "Der Zugangscode stimmt nicht mit dieser Anmeldung überein.", "zugangscode falsch"),
        bestaetigung: "zugangscode" };
    }
    return { ok: true, art: "zugangscode" };
  }
  if (jung) return { ok: true, art: "anmeldung" };
  return ohneBestaetigung("zugangscode");
}

/**
 * E-16: frischer Code aus der App des KONTOS einer Arbeitssitzung (nur TOTP, je Faktor und Herkunft gebremst wie die
 * Anmeldung). Fail-closed: Lesefehler 503, kein Faktor 403.
 * @returns {Promise<{ok: true}|{ok: false, status: number, fehler: string, grund: string, wartet?: number}>}
 */
export async function kontoFaktorFrisch({ store, k, sitzung: s, code }) {
  const nichtPruefbarT = "Der zweite Faktor lässt sich gerade nicht prüfen. Bitte später erneut versuchen.";
  const accountId = String((s && s.herkunft && s.herkunft.accountId) || "");
  let aktiv;
  try { aktiv = await kontoFaktorAktiv(store, accountId); } catch { return nein(503, nichtPruefbarT, "faktor nicht lesbar"); }
  if (!aktiv) return nein(403, "Für dieses Konto ist kein zweiter Faktor eingerichtet. Bitte zuerst einrichten.", "kein faktor");
  const c = typeof code === "string" ? code.replace(/\s/g, "") : "";
  if (!/^\d{6}$/.test(c))
    return nein(403, "Bitte den aktuellen Code aus der App eingeben (kein Wiederherstellungscode).", "faktor nur totp");
  const kk = [`kf:${kontoFaktorId(accountId).slice(0, 16)}`, k];
  for (const x of kk) {
    const b = await bremse("zweifaktor", x);
    if (!b.frei) return { ...nein(429, "Zu viele Versuche. Bitte später erneut versuchen.", "gebremst"), wartet: b.wartet };
    if (b.fehler && GRENZEN.zweifaktor.failClosed) return nein(503, nichtPruefbarT, "bremse nicht lesbar");
  }
  let p;
  try { p = await kontoFaktorPruefen(store, accountId, c); } catch { return nein(503, nichtPruefbarT, "faktor nicht lesbar"); }
  if (!p.ok) {
    if (p.grund === "pfeffer" || p.grund === "buch") return nein(503, nichtPruefbarT, `faktor ${p.grund}`);
    await new Promise((r) => setTimeout(r, 400));
    await protokoll("zweifaktor", k, "abgewiesen", `Konto · frischer Code · ${p.grund}`);
    return nein(403, p.grund === "wiederholt" ? "Dieser Code wurde schon verwendet. Bitte den nächsten abwarten."
      : "Der zweite Faktor stimmt nicht.", `faktor ${p.grund}`);
  }
  for (const x of kk) await entlasten("zweifaktor", x);
  return { ok: true };
}

/* --------------------------------------------------------------------------
   ERSTEINRICHTUNGSCODE FÜR EIN KONTO DES EIGENEN BETRIEBS (E-16)

   Unter CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT=1 öffnet die Betriebsauswahl ein
   Konto mit Leitungs-, Planungs- oder Kundenrolle nur mit bestandenem Faktor;
   eingerichtet wird er am Konto nur mit einem kontogebundenen
   Ersteinrichtungscode (OPT-1-F, Option A: kein E-Mail-Weg, kein Passwort
   allein). Bis E-16 gab es ihn nur für die Leitung eines über das Konto
   angelegten Betriebs — Planung und Kunde blieben dauerhaft ausgesperrt.

   Hier stellt die Leitung (Rollenvergabe, frische Bestätigung B1 — unter
   Pflicht ein Code aus der eigenen App) für eine aktive Person des eigenen
   Betriebs, deren Rolle sie vergeben darf, einen Code für GENAU das Konto aus,
   das dort aktive Mitgliedschaft dieser Person in dieser Rolle trägt:
     - kein Konto: 404; mehrere Konten derselben Person: 409 (nicht raten);
     - Faktor am Konto schon aktiv: 409 (Gerätewechsel geht am Konto selbst,
       mit Passwort und aktuellem Code; Verlust über WR-3 bis WR-9);
     - ältere offene Codes desselben Kontos werden vorher widerrufen.
   Der Code allein ergibt nie eine Sitzung und nie einen Faktor: Eingerichtet
   wird mit Adresse, Passwort und Code (kontoFaktorAktion), 72 Stunden, fünf
   Fehlversuche. Der Klartext steht nur in der Antwort, nie im Protokoll.
   -------------------------------------------------------------------------- */

/**
 * @param {object} store
 * @param {{sitzung: any, bestand: any, personId: unknown, jetzt?: () => number}} o
 * @returns {Promise<{ok: true, code: string, bis: string, person: {id: string, name: string}, rolle: string}
 *   |{ok: false, status: number, fehler: string, grund: string}>}
 */
export async function faktorcodeAusstellen(store, { sitzung: s, bestand, personId, jetzt = Date.now }) {
  const v = leitungPruefen(s, bestand);
  if (!v.ok) return /** @type {Nein} */ (v);
  const { m, vergeber } = v;
  if (typeof personId !== "string" || !personId || personId.length > 80)
    return nein(400, "Keine Person angegeben.", "person fehlt");
  const p = aktivePerson(m, personId, heuteBerlin(new Date(jetzt())));
  if (!p) return nein(404, "Diese Person gibt es in deinem Betrieb nicht (oder sie ist nicht aktiv).", "person unbekannt");
  if (!ERSTEINRICHTUNG_ROLLEN.includes(p.rolle))
    return nein(409, "Für diese Rolle ist kein zweiter Faktor vorgesehen.", `rolle ohne faktor (${p.rolle})`);
  /* Review W10 M-7: kein Code für sich selbst. Ohne Pflicht genügte dafür das Passwort einer Kontositzung — wer es
     stiehlt, bände sein eigenes Gerät an das Konto und sperrte den Inhaber dauerhaft aus. Den Code der Leitung stellt
     der Betreiber aus (werkzeug/ersteinrichtungscode-neu.mjs). Für andere: nur Rollen unterhalb der eigenen. */
  if (s.person !== null && s.person !== undefined && String(p.id) === String(s.person))
    return nein(403, "Den eigenen Code stellt der Betreiber aus, nicht die Anwendung.", "selbst");
  const urteil = darfVergeben(vergeber, p.rolle, null);
  if (!urteil.ok) return nein(403, urteil.grund, `rolle nicht vergebbar (${p.rolle})`);
  const raum = String(s.bestand);
  const betrieb = bestand.mandanten.findIndex((x) => x && x.id === m.id);
  let mitglieder;
  try { mitglieder = await mitgliedschaftenDesRaums(store, raum, { nurAktive: true }); }
  catch { return nein(503, NICHT_LESBAR, "mitgliedschaften nicht lesbar"); }
  const passend = mitglieder.filter((x) => x && x.mandantId === m.id && String(x.person || "") === String(p.id)
    && x.rolle === p.rolle);
  if (!passend.length && mitglieder.some((x) => x && x.mandantId === m.id && String(x.person || "") === String(p.id)))
    return nein(409, "Die Rolle des Kontos weicht von der Rolle in der Personalliste ab. Bitte die Mitgliedschaft mit der "
      + "richtigen Rolle neu aussprechen lassen (Betreiber); erst dann lässt sich der Faktor einrichten.", "rolle weicht ab");
  if (!passend.length)
    return nein(404, "Diese Person hat kein Konto mit dieser Rolle in deinem Betrieb. Zugang mit Zugangscode: bitte einladen.",
      "kein konto");
  if (passend.length > 1)
    return nein(409, "Für diese Person gibt es mehrere Konten. Bitte den Betreiber fragen.", "mehrere konten");
  const accountId = String(passend[0].accountId);
  /* Review W10 L-14: Prüfen, Widerrufen und Ausstellen je Konto nacheinander — zwei gleichzeitige Aufrufe ergeben
     genau einen gültigen Code (der spätere widerruft den früheren). */
  const r = await jeKonto(accountId, async () => {
    let aktiv;
    try { aktiv = await kontoFaktorAktiv(store, accountId); } catch { return nein(503, NICHT_LESBAR, "faktor nicht lesbar"); }
    if (aktiv)
      return nein(409, "Am Konto ist der zweite Faktor schon eingerichtet. Ein neues Gerät richtet die Person am Konto selbst ein "
        + "(Passwort und aktueller Code); bei Verlust gilt das Wiederherstellungsverfahren.", "faktor aktiv");
    try { await ersteinrichtungscodesDesKontosWiderrufen(store, { accountId, raum }); }
    catch { return nein(503, NICHT_LESBAR, "alte codes nicht widerrufbar"); }
    let ec;
    try {
      ec = await ersteinrichtungscodeAnlegen(store, { raum, mandantId: m.id, betrieb, person: String(p.id),
        name: personName(p), accountId, rolle: p.rolle, jetzt });
    } catch { ec = { ok: false, grund: "ablage" }; }
    if (!ec.ok || !ec.code || !ec.bis) return nein(503, "Der Code ließ sich gerade nicht ausstellen. Bitte später erneut versuchen.",
      `anlegen: ${ec.grund || "?"}`);
    return { ok: /** @type {true} */ (true), code: ec.code, bis: ec.bis };
  });
  if (!r.ok) return r;
  /* M-7: Der Inhaber erfährt es an seiner bestätigten Adresse — ohne Code, ohne Link. */
  kontofaktorBenachrichtigen(store, accountId, "code");
  return { ok: true, code: r.code, bis: r.bis, person: { id: String(p.id), name: personName(p) }, rolle: p.rolle };
}

/* L-14: Eine Reihe je Konto (ein Serverprozess, Prozesssperre in server.mjs). */
const kontoReihen = new Map();
function jeKonto(accountId, arbeit) {
  const vorher = kontoReihen.get(accountId) || Promise.resolve();
  const lauf = vorher.catch(() => {}).then(arbeit);
  const ende = lauf.catch(() => {});
  kontoReihen.set(accountId, ende);
  ende.then(() => { if (kontoReihen.get(accountId) === ende) kontoReihen.delete(accountId); });
  return lauf;
}

/* --------------------------------------------------------------------------
   AUSSTELLEN
   -------------------------------------------------------------------------- */

/**
 * Prüft, ob die Sitzung für diese Person eine Einladung ausstellen darf, und stellt sie aus.
 * Die frische Bestätigung (B1) prüft der Endpunkt vorher (frischeBestaetigung).
 *
 * @param {object} store  Ablage „centric"
 * @param {{sitzung: any, bestand: any, personId: unknown, rolle?: unknown, zweiteLeitung?: unknown, k?: string,
 *   jetzt?: () => number}} o
 * @returns {Promise<{ok: true, id: string, einladung: string, bis: number, ausgestellt: string,
 *   person: {id: string, name: string}, rolle: string, zweiteLeitung: boolean, ohneZweiteLeitung: boolean}
 *   | {ok: false, status: number, fehler: string, grund: string, zweiteLeitung?: string, klaerung?: any}>}
 */
export async function einladungAusstellen(store, { sitzung: s, bestand, personId, rolle, zweiteLeitung, k = "",
  jetzt = Date.now }) {
  const v = leitungPruefen(s, bestand);
  if (!v.ok) return /** @type {Nein} */ (v);
  const { m, vergeber } = v;

  if (typeof personId !== "string" || !personId || personId.length > 80)
    return nein(400, "Keine Person angegeben.", "person fehlt");
  /* Gesucht wird nur im eigenen Betrieb: Eine Person aus einem fremden Betrieb ist hier „gibt es nicht". Ruht ihr
     Zugang nach einer Sperre (S1), ist die neue Einladung der ausdrückliche Weg zurück. */
  const p = geltendePerson(m, personId, heuteBerlin(new Date(jetzt())));
  if (!p) return nein(404, "Diese Person gibt es in deinem Betrieb nicht (oder sie ist nicht aktiv).", "person unbekannt");

  if (rolle !== undefined && rolle !== null && rolle !== p.rolle)
    return nein(409, "Die Rolle passt nicht zur Personalliste. Bitte erst die Rolle der Person ändern.", "rolle weicht ab");
  const urteil = darfVergeben(vergeber, p.rolle, null);
  if (!urteil.ok) return nein(403, urteil.grund, `rolle nicht vergebbar (${p.rolle})`);
  /* WP-I16: Bei aktiver Pause der Intelligence-Funktionen entsteht kein neuer Betriebsrat-Zugang (wie betriebsratKontenSperre). */
  if (p.rolle === "betriebsrat" && kiBrPauseAktiv(m.einstellungen && typeof m.einstellungen === "object" ? m.einstellungen : null))
    return nein(403, PAUSE_BETRIEBSRAT, "betriebsrat bei pause");

  const ziel = { raum: s.bestand, betrieb: Number(s.betrieb ?? 0), mandantId: m.id, person: String(p.id) };
  /* N2: Laufnummer, Prüfung „schon ein Zugang" und das Ersetzen älterer Einladungen unter derselben Sperre wie
     das Einlösen — zwei gleichzeitige Ausstellungen lesen nicht beide dieselbe Nummer. */
  return unterRaumsperre(`@einladung:${ziel.raum}`, async () => {
    /* S1: Ob der Zugang noch ruht, sagt der Stand unter dieser Sperre (eine Einladung davor kann ihn schon ersetzt
       haben, dann darf dieser Aufruf den neuen Zugang nicht beenden). */
    let ruht = false;
    if (p.zugangRuht) {
      try {
        const frisch = await bestandLesenStreng(store, ziel.raum);
        const fm = frisch && frisch.bestand && (frisch.bestand.mandanten || []).find((x) => x && x.id === ziel.mandantId);
        ruht = !!geltendePerson(fm, ziel.person, heuteBerlin(new Date(jetzt())))?.zugangRuht;
      } catch { return nein(503, NICHT_LESBAR, "bestand nicht lesbar"); }
    }
    /* Betreiberentscheidung 15.12.2026 Nr. 10: Ein im Widerrufbuch eingetragener (wirksamer) Austritt wird durch keine neue
       Einladung aufgehoben, auch wenn die Ablage ihn nicht (mehr) trägt (ältere Sicherung). Nicht lesbar: keine Einladung. */
    try {
      const heute = heuteBerlin(new Date(jetzt()));
      const zeilen = offeneEinschraenkungen(await kontobuchGeprueft(store)).get(personKennung(ziel.raum, ziel.mandantId, ziel.person)) || [];
      if (zeilen.some((e) => e.art === "austritt" && (!e.ab || e.ab < heute)))
        return nein(409, "Für diese Person ist ein Austritt eingetragen. Eine neue Einladung hebt ihn nicht auf. "
          + "Erst trägt die Leitung die Wiedereinstellung selbst ein (Wiedereintritt).", "austritt im widerrufbuch");
    } catch { return nein(503, NICHT_LESBAR, "widerrufbuch nicht lesbar"); }
    try {
      /* Ein ruhender Zugang zählt nicht — er endet unten endgültig, bevor die neue Einladung entsteht. */
      if (!ruht && await aktiverZugangVorhanden(store, { ...ziel, bestand }))
        return nein(409, "Diese Person hat schon einen Zugang. Ein Code gehört genau einer Person — "
          + "für einen neuen bitte den alten zuerst sperren.", "zugang vorhanden");
    } catch { return nein(503, NICHT_LESBAR, "konten nicht lesbar"); }

    let bestaetigtZweit = false, ohneZweite = false, grundZweit = GRUND_KEINE_WEITERE;
    if (zugangZweiteLeitungAn()) {
      let z;
      try { z = await zweiteLeitungPruefen(store, { sitzung: s, bestand, m, ziel, zweite: zweiteLeitung, k, jetzt }); }
      catch { return nein(503, NICHT_LESBAR, "zweite leitung nicht prüfbar"); }
      if (z.gebremst) return { ...nein(429, "Zu viele Versuche. Bitte später erneut versuchen.", "zweite leitung gebremst"),
        wartet: z.gebremst };
      if (z.noetig && !z.erfuellt && z.verknuepft)
        return { ...nein(403, verknuepftText(z.verknuepft), "zweite leitung: nur verknuepfte eintraege"),
          zweiteLeitung: "verknuepft" };
      if (z.noetig && !z.erfuellt && z.klaerung)
        return { ...nein(403, klaerungText(z.klaerung), "zweite leitung: identitaet ungeklaert"),
          zweiteLeitung: "klaerung", klaerung: z.klaerung };
      if (z.noetig && !z.erfuellt && z.zweiteUngeklaert)
        return { ...nein(403, ZWEITE_UNGEKLAERT, "zweite leitung: zustimmende identitaet ungeklaert"),
          zweiteLeitung: "klaerung" };
      if (z.noetig && !z.erfuellt) {
        const zl = /** @type {any} */ (zweiteLeitung);
        const angegeben = typeof zl?.zugangscode === "string" || typeof zl?.email === "string";
        return { ...nein(403, z.ohnePerson ? ZWEITE_OHNE_PERSON : z.niemand ? ZWEITE_NIEMAND : angegeben ? ZWEITE_FALSCH : ZWEITE_FEHLT,
          "zweite leitung fehlt"), ...(z.ohnePerson ? {} : { zweiteLeitung: "erforderlich" }) };
      }
      bestaetigtZweit = z.noetig;
      ohneZweite = z.hatte && !z.noetig;
    } else {
      /* Schalter `aus` (Betreiber): Hatte die Person schon einen Faktor, steht der Entfall ebenso am Vorgang.
         Nicht lesbar: lieber vermerkt als verschwiegen (der Schalter selbst sperrt nichts). */
      let hatte = true;
      try { hatte = (await zweiteLeitungPruefen(store, { sitzung: s, bestand, m, ziel, zweite: undefined, k, jetzt })).hatte; }
      catch { hatte = true; }
      if (hatte) { ohneZweite = true; grundZweit = GRUND_ABGESCHALTET; }
    }

    /* Entscheidung 12.12.2026 (Nachtrag): Der Entfall der zweiten Zustimmung steht am Vorgang selbst — an der
       Einladung (Liste) und am Zugang, der aus ihr entsteht (konto.einladung) —, nicht nur im Protokoll. Gesetzt nur
       hier am Server; der Rumpf kann ihn nicht setzen. */
    const vermerkZweit = bestaetigtZweit ? { zweiteLeitung: { stand: "bestaetigt" } }
      : ohneZweite ? { zweiteLeitung: { stand: "entfallen", grund: grundZweit } } : {};
    const am = new Date(jetzt()).toISOString();
    if (ruht) {
      /* S1 (rueckkehr.mjs): Erst enden alle alten Zugänge dieser Person endgültig, dann endet die Ruhe. Scheitert ein
         Schritt, entsteht keine Einladung; die alten Zugänge sind dann beendet oder ruhen weiter. */
      try {
        const { zugaengeDerPersonenZurueckziehen, NEUE_EINLADUNG } = await import("./wiedereintritt-zugaenge.mjs");
        const wer = [{ mandantId: ziel.mandantId, personId: ziel.person }];
        await zugaengeDerPersonenZurueckziehen(store, { raum: ziel.raum, personen: wer, durch: NEUE_EINLADUNG });
        const frei = await nurRuheAufheben(() => ruheAufheben(store, ziel.raum, wer, { durch: NEUE_EINLADUNG }));
        if (!frei.ok) return nein(409, "Der Betrieb hat sich geändert. Bitte neu laden und erneut einladen.", "ruhe: stand geändert");
      } catch { return nein(503, NICHT_LESBAR, "ruhender zugang nicht beendet"); }
      await protokoll("zugang", k, "erfolg", "Ruhender Zugang durch neue Einladung ersetzt: alte Zugänge beendet",
        { rolle: s.rolle, person: s.person ?? null, mandantId: ziel.mandantId });
    }
    try {
      /* Ältere offene Einladungen dieser Person werden widerrufen (Grund „ersetzt"). Zusätzlich entwertet die
         neue Laufnummer jede ältere — auch eine, die in der Liste fehlt. */
      for (const alt of await metaListe(store, ziel.raum, ziel.mandantId)) {
        if (String(alt.person) !== ziel.person) continue;
        if (await store.setJSONWennNeu(statusSchluessel(alt.id), { status: "widerrufen", grund: "ersetzt", am }))
          if (alt.tokenSchluessel) await store.delete(alt.tokenSchluessel).catch(() => {});
      }
      const nrS = nrSchluessel(ziel.raum, ziel.mandantId, ziel.person);
      const nr = (await nrLesen(store, nrS)) + 1;
      await store.setJSON(nrS, { einladung: nr });

      const id = randomBytes(12).toString("base64url");
      const { token, bis, schluessel } = await tokenAusstellen(store, { zweck: "einladung", nr, jetzt,
        inhalt: { art: ART, einladungId: id, bestand: ziel.raum, betrieb: ziel.betrieb, mandantId: ziel.mandantId,
          person: ziel.person, rolle: p.rolle, von: s.person ?? null, ...vermerkZweit } });
      /* Die Metadaten für die Liste — ohne Token, ohne Namen (der kommt beim Anzeigen aus dem Bestand). */
      await store.setJSON(metaSchluessel(ziel.raum, ziel.mandantId, id), { id, raum: ziel.raum,
        mandantId: ziel.mandantId, betrieb: ziel.betrieb, person: ziel.person, rolle: p.rolle,
        von: s.person ?? null, ausgestellt: am, bis, nr, tokenSchluessel: schluessel, ...vermerkZweit });
      return { ok: true, id, einladung: token, bis, ausgestellt: am,
        person: { id: ziel.person, name: personName(p) }, rolle: p.rolle, zweiteLeitung: bestaetigtZweit,
        ohneZweiteLeitung: ohneZweite, ...(ohneZweite ? { ohneZweiteLeitungGrund: grundZweit } : {}) };
    } catch { return nein(503, NICHT_LESBAR, "ablage beim ausstellen"); }
  });
}

/** Wessen Einladung ist noch offen (das, was der Widerruf unten beenden würde)? Nur lesend. @returns {Promise<string[]>} */
export async function personenMitOffenerEinladung(store, { raum, mandantId, personen }) {
  const gemeint = new Set(personen.map(String));
  const aus = [];
  for (const alt of await metaListe(store, raum, mandantId))
    if (gemeint.has(String(alt.person)) && !(await store.get(statusSchluessel(alt.id), { type: "json" }))) aus.push(String(alt.person));
  return aus;
}

/** Die noch einlösbaren Einladungen einer Person (ohne Vermerk, Frist läuft). Nur lesend, für das Betreiberwerkzeug.
    @returns {Promise<{id: string, rolle: string, bis: number}[]>} */
export async function offeneEinladungen(store, { raum, mandantId, personId, jetzt = Date.now }) {
  const aus = [];
  for (const d of await metaListe(store, raum, mandantId)) {
    if (String(d.person) !== String(personId)) continue;
    const vermerk = await store.get(statusSchluessel(d.id), { type: "json" });
    if (statusVon(d, vermerk, jetzt()) === "offen") aus.push({ id: d.id, rolle: String(d.rolle), bis: Number(d.bis) });
  }
  return aus;
}

/** Wiedereintritt und Rückkehr: offene Einladungen der Personen von früher enden. @returns {Promise<string[]>} die Kennung je beendeter Einladung */
export async function einladungenDerPersonenWiderrufen(store,
  { raum, mandantId, personen, jetzt = Date.now, grund = "wiedereintritt", nur = null }) {
  const am = new Date(jetzt()).toISOString();
  const gemeint = new Set(personen.map(String));
  const beendet = [];
  for (const alt of await metaListe(store, raum, mandantId)) {
    if (!gemeint.has(String(alt.person)) || (nur !== null && alt.id !== nur)) continue;
    if (await store.setJSONWennNeu(statusSchluessel(alt.id), { status: "widerrufen", grund, am })) beendet.push(String(alt.person));
    if (alt.tokenSchluessel) await store.delete(alt.tokenSchluessel);
  }
  return beendet;
}

/* --------------------------------------------------------------------------
   LISTE UND WIDERRUF (B2)
   -------------------------------------------------------------------------- */

const PAUSE_BETRIEBSRAT = "Solange die Intelligence-Funktionen pausiert sind, entsteht kein neuer Betriebsrat-Zugang. Die Leitung hebt zuerst die Pause auf und lädt dann neu ein.";

/** Nur die zwei bekannten Stände, nichts sonst aus der Ablage weiterreichen. */
export function zweitStand(v) {
  if (!v || typeof v !== "object") return null;
  if (v.stand === "bestaetigt") return { stand: "bestaetigt" };
  if (v.stand === "entfallen") return { stand: "entfallen", grund: typeof v.grund === "string" ? v.grund : GRUND_KEINE_WEITERE };
  return null;
}

/** Alle Metadaten eines Betriebs. Wirft bei einem Lesefehler. */
async function metaListe(store, raum, mandantId) {
  const { blobs } = await store.list({ prefix: metaPraefix(raum, mandantId) });
  const aus = [];
  for (const b of blobs) {
    const d = await store.get(b.key, { type: "json" });
    if (d && d.raum === raum && d.mandantId === mandantId && typeof d.id === "string") aus.push(d);
  }
  return aus;
}

/**
 * Der Status einer Einladung aus Vermerk, Frist und — M-1 — dem Konto, das sie angelegt hat.
 * `kontoDa`: Es gibt einen Zugang mit dieser Einladungskennung. Dann ist sie eingelöst, auch wenn der Vermerk
 * „fertig" nicht mehr geschrieben werden konnte (fertig: false) oder ein Fehler nach dem Anlegen „verbraucht" vermerkt hat.
 */
function statusVon(meta, vermerk, nun, kontoDa = false) {
  if (vermerk && vermerk.status === "widerrufen") return "widerrufen";
  if (vermerk && vermerk.status === "eingeloest" && vermerk.fertig === true) return "eingeloest";
  if (vermerk && kontoDa) return "eingeloest";
  if (vermerk) return "verbraucht";          // eingelöst, aber kein Zugang entstanden (Fehler, Rolle geändert …)
  return Number(meta.bis) < nun ? "abgelaufen" : "offen";
}

/** M-1: Die Einladungskennungen, aus denen in diesem Betrieb ein Zugang entstanden ist. Wirft bei einem Lesefehler. */
async function eingeloesteKennungen(store, raum, mandantId) {
  const konten = await alleKontenStreng(store);
  const ids = new Set();
  for (const k of Object.values(konten)) {
    if (!k || k.bestand !== raum || k.mandantId !== mandantId) continue;
    if (k.einladung && typeof k.einladung.id === "string") ids.add(k.einladung.id);
  }
  return ids;
}

/**
 * Die Einladungen des eigenen Betriebs — nur Metadaten, nie das Token (B2).
 * `neuEingeloest`: Einlösungen seit dem letzten Blick einer Leitung dieses Betriebs (B5, Benachrichtigung).
 *
 * @returns {Promise<{ok: true, einladungen: Array<object>, neuEingeloest: number}
 *   | {ok: false, status: number, fehler: string, grund: string}>}
 */
export async function einladungenListe(store, { sitzung: s, bestand, jetzt = Date.now }) {
  const v = leitungPruefen(s, bestand);
  if (!v.ok) return /** @type {Nein} */ (v);
  const { m } = v;
  const nun = jetzt();
  const blickS = BLICK_PRAEFIX + betriebKuerzel(s.bestand, m.id);
  let liste, blick;
  try {
    liste = await metaListe(store, s.bestand, m.id);
    const b = await store.get(blickS, { type: "json" });
    blick = b && Number.isFinite(Number(b.am)) ? Number(b.am) : 0;
  } catch { return nein(503, NICHT_LESBAR, "liste nicht lesbar"); }
  const personen = Array.isArray(m.personen) ? m.personen : [];
  const aus = [];
  let neu = 0;
  /* M-1: Die Konten werden nur gelesen, wenn ein Vermerk nicht „fertig" ist — und dann höchstens einmal. Ein
     Lesefehler ist 503, kein „verbraucht" (fail-closed wie überall hier). */
  let kennungen = null;
  for (const e of liste) {
    let vermerk;
    try { vermerk = await store.get(statusSchluessel(e.id), { type: "json" }); }
    catch { return nein(503, NICHT_LESBAR, "status nicht lesbar"); }
    let kontoDa = false;
    if (vermerk && vermerk.status !== "widerrufen" && !(vermerk.status === "eingeloest" && vermerk.fertig === true)) {
      if (!kennungen) {
        try { kennungen = await eingeloesteKennungen(store, s.bestand, m.id); }
        catch { return nein(503, NICHT_LESBAR, "konten nicht lesbar"); }
      }
      kontoDa = kennungen.has(e.id);
    }
    const status = statusVon(e, vermerk, nun, kontoDa);
    const ende = Math.max(Number(e.bis) || 0, vermerk && vermerk.am ? Date.parse(vermerk.am) || 0 : 0);
    if (status !== "offen" && ende + LISTE_NACHLAUF_MS < nun) {
      /* Nachlauf vorbei: Metadaten weg. Der Vermerk bleibt — er hält das Token gesperrt, auch wenn es noch liegt. */
      await store.delete(metaSchluessel(s.bestand, m.id, e.id)).catch(() => {});
      continue;
    }
    const p = personen.find((x) => x && String(x.id) === String(e.person));
    const istNeu = status === "eingeloest" && vermerk && (Date.parse(vermerk.am) || 0) > blick;
    if (istNeu) neu += 1;
    aus.push({ id: e.id, person: { id: String(e.person), name: p ? personName(p) : String(e.person) },
      rolle: e.rolle, ausgestellt: e.ausgestellt, bis: e.bis, status,
      ...(vermerk && vermerk.am ? { am: vermerk.am } : {}),
      ...(vermerk && vermerk.grund === "ersetzt" ? { ersetzt: true } : {}),
      ...(zweitStand(e.zweiteLeitung) ? { zweiteLeitung: zweitStand(e.zweiteLeitung) } : {}),
      ...(istNeu ? { neu: true } : {}) });
  }
  aus.sort((a, b) => String(b.ausgestellt).localeCompare(String(a.ausgestellt)));
  /* Der Blick zählt als gesehen. Scheitert das Schreiben, erscheint der Hinweis beim nächsten Mal noch einmal. */
  await store.setJSON(blickS, { am: nun }).catch(() => {});
  return { ok: true, einladungen: aus.slice(0, 200), neuEingeloest: neu };
}

/* --------------------------------------------------------------------------
   ZUGANGSLISTE DER LEITUNG (Betreiberentscheidung 12.12.2026 19:00 Nr. 6)

   Eine eigene, nur lesende Liste für die Leitung (dieselbe Rechteprüfung wie Einladungen: `roles.assign`, nicht
   Demo, nicht Betreiber, Sitzung an genau einen Betrieb gebunden): alle Zugänge GENAU DIESES Betriebs —
   Zugangscodes, E-Mail-Konten (Mitgliedschaften) und offene Einladungen — mit Art, Stand (aktiv, gesperrt,
   ausstehend), Rolle und Person, dazu der Vermerk „ohne zweite Zustimmung" mit Grund, wo er am Vorgang steht.
   Nie in der Antwort: Code, Prüfwert oder Ablageschlüssel, Token, Adresse, Passwort- oder Faktorangaben,
   Mitgliedschaften und Codes anderer Betriebe (auch nicht desselben Raums). Ein Lesefehler ist 503, keine Lücke.
   Keine Schreibwirkung (anders als die Einladungsliste: kein „gesehen", kein Aufräumen).
   -------------------------------------------------------------------------- */

/** Höchstzahl der Einträge je Antwort. */
const ZUGANGSLISTE_MAX = 500;

const vermerkOhneZweite = (v) => {
  const z = zweitStand(v);
  return z && z.stand === "entfallen" ? { ohneZweiteZustimmung: { grund: z.grund } } : {};
};

/**
 * @returns {Promise<{ok: true, zugaenge: Array<any>, gekuerzt: boolean, klaerungen: Array<object>}
 *   | {ok: false, status: number, fehler: string, grund: string}>}
 */
export async function zugangsliste(store, { sitzung: s, bestand, jetzt = Date.now }) {
  const v = leitungPruefen(s, bestand);
  if (!v.ok) return /** @type {Nein} */ (v);
  const { m } = v;
  const raum = s.bestand;
  const nun = jetzt();
  const personen = Array.isArray(m.personen) ? m.personen : [];
  const person = (id) => {
    if (id === null || id === undefined || id === "") return null;
    const p = personen.find((x) => x && String(x.id) === String(id));
    return { id: String(id), name: p ? personName(p) : "Nicht mehr in der Personalliste" };
  };
  /* S1: Ein nicht gesperrter Zugang einer Person, die heute nicht gilt, öffnet nichts und kommt mit ihr nicht zurück. */
  const ruht = (id) => (id === null || id === undefined || id === "" || aktivePerson(m, id, heuteBerlin(new Date(nun)))
    ? {} : { ohneWirkung: true });
  /** @type {any[]} */
  const aus = [];

  /* 1. Zugangscodes: gebunden an diesen Raum UND diesen Betrieb (dieselbe Bindung wie die Anmeldung). */
  let konten;
  try { konten = await alleKontenStreng(store); }
  catch { return nein(503, NICHT_LESBAR, "zugangsliste: konten nicht lesbar"); }
  for (const k of Object.values(konten)) {
    if (!k || typeof k !== "object" || k.bestand !== raum || k.rolle === "betreiber" || k.demo === true) continue;
    /* Ein umgeschlüsseltes Glied ist derselbe Zugang wie sein Nachfolger — nur einmal zeigen. */
    if (typeof k.ersetztDurch === "string" && k.ersetztDurch) continue;
    const b = codeBindung(bestand, k);
    if (!b.ok || b.mandantId !== m.id) continue;
    aus.push({ art: "code", stand: k.gesperrt ? "gesperrt" : "aktiv", rolle: String(k.rolle || ""),
      person: person(k.person), ...(k.gesperrt ? {} : ruht(k.person)),
      ...(typeof k.angelegt === "string" ? { seit: k.angelegt } : {}),
      ...(k.gesperrt && typeof k.gesperrtAm === "string" ? { gesperrtAm: k.gesperrtAm } : {}),
      ...(k.gesperrt && k.selbstGesperrt === true ? { selbstGesperrt: true } : {}),
      ...vermerkOhneZweite(k.einladung && k.einladung.zweiteLeitung) });
  }

  /* 2. E-Mail-Konten: nur Mitgliedschaften dieses Betriebs. Entzogen zählt als gesperrt. */
  let mitglieder;
  try { mitglieder = await mitgliedschaftenDesRaums(store, raum, { streng: true }); }
  catch { return nein(503, NICHT_LESBAR, "zugangsliste: mitgliedschaften nicht lesbar"); }
  for (const mi of mitglieder) {
    if (!mi || mi.mandantId !== m.id || mi.raum !== raum) continue;
    const a = await accountLesenPerId(store, String(mi.accountId || ""));
    const stand = mi.status === "entzogen" || (a && a.status === "gesperrt") ? "gesperrt"
      : mi.status === "eingeladen" || !a || a.status !== "aktiv" ? "ausstehend" : "aktiv";
    aus.push({ art: "konto", stand, rolle: String(mi.rolle || ""), person: person(mi.person), ...(stand === "gesperrt" ? {} : ruht(mi.person)),
      ...(typeof (mi.aktiviertAm || mi.eingeladenAm) === "string" ? { seit: mi.aktiviertAm || mi.eingeladenAm } : {}),
      ...(mi.status === "entzogen" ? { entzogen: true, ...(typeof mi.entzogenAm === "string" ? { gesperrtAm: mi.entzogenAm } : {}) } : {}),
      ...(stand === "gesperrt" && (mi.selbstEntzogen === true || (a && a.selbstGesperrt === true)) ? { selbstGesperrt: true } : {}) });
  }

  /* 3. Offene Einladungen (noch nicht eingelöst, nicht abgelaufen, nicht widerrufen). */
  let liste;
  try { liste = await metaListe(store, raum, m.id); }
  catch { return nein(503, NICHT_LESBAR, "zugangsliste: einladungen nicht lesbar"); }
  for (const e of liste) {
    let vermerk;
    try { vermerk = await store.get(statusSchluessel(e.id), { type: "json" }); }
    catch { return nein(503, NICHT_LESBAR, "zugangsliste: status nicht lesbar"); }
    if (statusVon(e, vermerk, nun) !== "offen") continue;
    aus.push({ art: "einladung", stand: "ausstehend", rolle: String(e.rolle || ""), person: person(e.person), ...ruht(e.person),
      ...(typeof e.ausgestellt === "string" ? { seit: e.ausgestellt } : {}),
      ...(Number.isFinite(Number(e.bis)) ? { bis: Number(e.bis) } : {}),
      ...vermerkOhneZweite(e.zweiteLeitung) });
  }

  /* 4. Identitätsklärung (Variante A): je aktive Leitungsperson mit Zugang der Stand — geklärt (Art, Datum) oder offen
     mit Grund. Nur lesend; setzen kann sie allein der Betreiber. */
  let klaerungen;
  try { klaerungen = await klaerungenDesBetriebs(store, { raum, bestand, m, jetzt }); }
  catch { return nein(503, NICHT_LESBAR, "zugangsliste: klaerungen nicht lesbar"); }
  const jeP = new Map(klaerungen.map((x) => [x.person, x.stand === "geklaert"
    ? { stand: "geklaert", art: x.art, am: x.am } : { stand: "offen", grund: x.grund }]));
  for (const z of aus) if (z.person && jeP.has(z.person.id)) z.identitaet = jeP.get(z.person.id);

  const RANG_STAND = { aktiv: 0, ausstehend: 1, gesperrt: 2 };
  aus.sort((a, b) => (RANG_STAND[a.stand] - RANG_STAND[b.stand])
    || String(a.person?.name ?? "").localeCompare(String(b.person?.name ?? ""), "de")
    || String(a.art).localeCompare(String(b.art)));
  return { ok: true, zugaenge: aus.slice(0, ZUGANGSLISTE_MAX), gekuerzt: aus.length > ZUGANGSLISTE_MAX,
    klaerungen: klaerungen.map((x) => ({ person: { id: x.person, name: x.name }, stand: x.stand,
      ...(x.stand === "geklaert" ? { art: x.art, am: x.am } : { grund: x.grund }) })) };
}

/**
 * Widerruft eine offene Einladung des eigenen Betriebs. Danach ist sie dauerhaft gesperrt: Der Vermerk
 * „widerrufen" steht, bevor das Token gelöscht wird, und ein Einlösen findet ihn (410).
 *
 * @returns {Promise<{ok: true, status: "widerrufen"}|{ok: false, status: number, fehler: string, grund: string}>}
 */
export async function einladungWiderrufen(store, { sitzung: s, bestand, id, jetzt = Date.now }) {
  const v = leitungPruefen(s, bestand);
  if (!v.ok) return /** @type {Nein} */ (v);
  if (typeof id !== "string" || !ID_FORM.test(id)) return nein(400, "Keine Einladung angegeben.", "id fehlt");
  /* Der Schlüssel enthält Raum und Betrieb: Eine Einladung eines fremden Betriebs ist hier „gibt es nicht". */
  return unterRaumsperre(`@einladung:${s.bestand}`, async () => {
    let meta;
    try { meta = await store.get(metaSchluessel(s.bestand, v.m.id, id), { type: "json" }); }
    catch { return nein(503, NICHT_LESBAR, "meta nicht lesbar"); }
    if (!meta || meta.mandantId !== v.m.id || meta.raum !== s.bestand)
      return nein(404, "Diese Einladung gibt es in deinem Betrieb nicht.", "unbekannt");
    const am = new Date(jetzt()).toISOString();
    let gewonnen;
    try { gewonnen = await store.setJSONWennNeu(statusSchluessel(id), { status: "widerrufen", am, von: s.person ?? null }); }
    catch { return nein(503, NICHT_LESBAR, "vermerk nicht schreibbar"); }
    if (!gewonnen) {
      const vermerk = await store.get(statusSchluessel(id), { type: "json" }).catch(() => null);
      if (vermerk && vermerk.status === "widerrufen") return { ok: true, status: "widerrufen" };
      return nein(409, "Diese Einladung wurde schon eingelöst. Den Zugang bitte über „Zugang sperren\" beenden.",
        "schon eingelöst");
    }
    if (meta.tokenSchluessel) await store.delete(meta.tokenSchluessel).catch(() => {});   // der Vermerk sperrt ohnehin
    return { ok: true, status: "widerrufen" };
  });
}

/* --------------------------------------------------------------------------
   EINLÖSEN
   -------------------------------------------------------------------------- */

/**
 * Löst eine Einladung ein und legt den persönlichen Zugangscode an.
 *
 * Reihenfolge: ansehen (ohne zu verbrauchen) → Zustandsvermerk exklusiv anlegen (der eine Gewinner, auch über
 * Prozesse) → Token löschen (nachweisbar, sonst 503) → fachlich prüfen → Zugang anlegen → Vermerk „fertig".
 * Wirft nur, solange noch nichts verbraucht ist (→ 503 „später erneut versuchen"); jeder Fehler danach ist ein
 * 503 „bitte neu einladen lassen" (N1).
 *
 * @param {object} store
 * @param {{einladung: unknown, bestandLesen: (raum: string) => Promise<any>, jetzt?: () => number}} o
 *   `bestandLesen` liest streng (wirft bei einem Lesefehler).
 * @returns {Promise<{ok: true, id: string, zugangscode: string, rolle: string, name: string, person: string}
 *   | {ok: false, status: number, fehler: string, grund: string, id?: string}>}
 */
export async function einladungEinloesen(store, { einladung, bestandLesen, jetzt = Date.now }) {
  const token = typeof einladung === "string" ? einladung.trim() : "";
  if (token.length < 20 || token.length > 200)
    return nein(400, "Bitte die Einladung vollständig eingeben.", "form");
  const blick = await tokenAnsehen(store, token, { zweck: "einladung", jetzt });
  if (blick.grund === "fehler") throw new Error("Einladung: Ablage nicht lesbar");
  const e0 = blick.eintrag;
  if (!e0) return nein(410, EINLADUNG_UNGUELTIG, blick.grund || "unbekannt");
  if (e0.art !== ART) return nein(410, EINLADUNG_UNGUELTIG, "andere art");
  /* Widerrufstand für diesen Raum nicht angewandt: vor dem Verbrauch abbrechen (→ 503), die Einladung gilt weiter. */
  if (widerrufstandZuFuer(e0.bestand)) throw new Error("Einladung: Widerrufstand nicht angewandt");
  /* AU-3 (V-6): Löschbuch (CENTRIC_LOESCHBUCH) wie in daten.mjs — ein gelöschter oder nicht freigegebener Raum löst keine
     Einladung ein, auch keine, die ein zurückgespieltes Bild mitbrachte. Vor dem Verbrauch (→ 503, die Einladung gilt
     weiter); die Freigabe wendet ausstehende Löschungen an, BEVOR der Bestand unten gelesen wird. Aus: keine Wirkung. */
  if (!(await raumBedienbar(store, e0.bestand))) throw new RaumNichtFreiFehler();
  const id = typeof e0.einladungId === "string" && ID_FORM.test(e0.einladungId)
    ? e0.einladungId : `t${h(token).slice(0, 31)}`;          // Einladungen aus der Zeit vor der Liste

  /* Der eine Gewinner (B3): exklusiv angelegt, auch gegen einen zweiten Prozess. Wer verliert — zweites Einlösen,
     widerrufen, ersetzt —, bekommt dieselbe Antwort wie für ein unbekanntes Token. */
  const am = new Date(jetzt()).toISOString();
  const gewonnen = await store.setJSONWennNeu(statusSchluessel(id), { status: "eingeloest", am, fertig: false });
  if (!gewonnen) return nein(410, EINLADUNG_UNGUELTIG, "schon vermerkt");

  /* Ab hier ist die Einladung verbraucht: Der Vermerk steht und sperrt sie dauerhaft.
     M-1 (Sicherheitsreview): Das Schreiben des Abschlussvermerks wird einmal wiederholt. Scheitert auch das, bleibt der
     Vermerk auf „eingeloest, fertig: false" stehen — die Einladung bleibt gesperrt, und die Liste leitet „eingelöst"
     aus dem Konto mit dieser Einladungskennung ab (einladungenListe). Der Einlösende bekommt seinen Code trotzdem: Der
     Zugang ist angelegt, ein 503 an dieser Stelle hinterließe einen Zugang, den niemand kennt. */
  const abschluss = async (r) => {
    const vermerk = r.ok ? { status: "eingeloest", am, fertig: true }
      : { status: "verbraucht", am, grund: String(r.grund || "fehler").slice(0, 60) };
    for (let versuch = 0; versuch < 2; versuch += 1) {
      try { await store.setJSON(statusSchluessel(id), vermerk); break; }
      catch { /* einmal wiederholen; danach gilt der Vermerk aus dem Anlegen */ }
    }
    return { ...r, id };
  };
  try {
    const r = await tokenEinloesen(store, token, { zweck: "einladung", jetzt });
    if (r.grund === "nicht-entwertet" || r.grund === "fehler") return abschluss(nein(503, NEU_EINLADEN, `token ${r.grund}`));
    const e = r.eintrag;
    if (!e) return abschluss(nein(410, EINLADUNG_UNGUELTIG, r.grund || "unbekannt"));

    return await unterRaumsperre(`@einladung:${e.bestand}`, async () => {
      if ((await nrLesen(store, nrSchluessel(e.bestand, e.mandantId, e.person))) !== e.nr)
        return abschluss(nein(410, EINLADUNG_UNGUELTIG, "entwertet"));

      const gelesen = await bestandLesen(e.bestand);
      /* W225 (Betreibervorgabe 07.12.): die JETZIGE Stelle der Kennung (Löschen/Umsortieren davor); wurde der Betrieb
         nach der Einladung entfernt, gilt sie nicht mehr — auch wenn er wieder eingefügt ist (betriebsfolge.mjs). */
      const stelleE = gelesen && gelesen.bestand ? stelleDerKennung(gelesen.bestand, e.mandantId) : null;
      const bindung = betriebFuerNeuenCode(gelesen && gelesen.bestand, stelleE ?? e.betrieb);
      if (bindung.grund || bindung.mandantId !== e.mandantId
        || bindungEntwertet(gelesen.bestand, e.mandantId, e.angelegt))
        return abschluss(nein(409, "Der Betrieb dieser Einladung hat sich geändert. Bitte neu einladen lassen.", "betrieb verschoben"));
      const m = gelesen.bestand.mandanten[bindung.betrieb];
      const p = aktivePerson(m, e.person, heuteBerlin(new Date(jetzt())));
      if (!p) return abschluss(nein(409, "Diese Person ist im Betrieb nicht mehr aktiv.", "person weg"));
      if (p.rolle !== e.rolle)
        return abschluss(nein(409, "Die Rolle hat sich seit der Einladung geändert. Bitte neu einladen lassen.", "rolle geändert"));
      /* WP-I16: auch das Einlösen einer früher ausgestellten Einladung legt bei aktiver Pause keinen Betriebsrat-Zugang an. */
      if (e.rolle === "betriebsrat" && kiBrPauseAktiv(m.einstellungen && typeof m.einstellungen === "object" ? m.einstellungen : null))
        return abschluss(nein(403, PAUSE_BETRIEBSRAT, "betriebsrat bei pause"));

      const ziel = { raum: e.bestand, betrieb: bindung.betrieb, mandantId: bindung.mandantId, person: e.person };
      if (await aktiverZugangVorhanden(store, { ...ziel, bestand: gelesen.bestand }))
        return abschluss(nein(409, "Für diese Person gibt es schon einen Zugang.", "zugang vorhanden"));

      /* M2: Die Kollisionsprüfung liest streng — ein Lesefehler ist kein „frei". */
      let code = null;
      for (let i = 0; i < 5 && !code; i += 1) {
        const c = neuerCode();
        if (!(await kontoLesenStreng(store, ablageSchluessel(c)))) code = c;
      }
      if (!code) return abschluss(nein(503, NEU_EINLADEN, "kein freier code"));

      await kontoSchreiben(store, ablageSchluessel(code), {
        name: m.name || e.bestand, bestand: e.bestand, rolle: e.rolle, person: e.person,
        betrieb: bindung.betrieb, mandantId: bindung.mandantId,
        demo: false, gruppe: null, hinweis: null, angelegt: am,
        einladung: { von: e.von ?? null, am, id, ...(zweitStand(e.zweiteLeitung) ? { zweiteLeitung: zweitStand(e.zweiteLeitung) } : {}) } });
      const fertig = await abschluss({ ok: true });
      return { ...fertig, zugangscode: code, rolle: e.rolle, name: m.name || e.bestand, person: e.person };
    });
  } catch {
    /* N1: Nach dem Verbrauch hilft kein „später erneut versuchen". */
    return abschluss(nein(503, NEU_EINLADEN, "fehler nach verbrauch"));
  }
}
