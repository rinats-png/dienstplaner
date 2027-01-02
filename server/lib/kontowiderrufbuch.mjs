/* ==========================================================================
   KONTO-WIDERRUFBUCH — Kontosperren und entzogene Mitgliedschaften überleben
   jeden Rücksprung (BE-1, Betreiberentscheidung 2026-11-14, Option A;
   docs/acc45/ENTSCHEIDUNG-BE1-BE3.md §1, docs/acc45/ABNAHME-V4-BE1-KONTO-WIDERRUFBUCH.md)

   Kontostatus (`account:*`.status), Mitgliedschaft (`mitglied:<a>:<raum>`) und
   ihr Generationsanker (`mitgliedlauf:<a>:<raum>`) liegen in der gesicherten
   Ablage (Klasse A). Eine ältere Sicherung brachte sie GEMEINSAM zurück: eine
   gesperrte Identität wieder „aktiv“, eine entzogene Mitgliedschaft wieder
   „aktiv“ mit passender Generation. Deshalb liegt die Autorität — wie beim
   Widerrufbuch der Zugangscodes (E-M6, widerrufbuch.mjs) — AUSSERHALB der
   Ablage, als EIGENE Datei mit eigenem Siegelkontext (ein neuer Abschnitt im
   Buch der Codes bräche dessen Siegel für ältere Fassungen, BE-Vorlage §1.4):

     K  <CENTRIC_ZUSTAND>/konto-widerrufe.json
          { fassung, id, ids,
            konten:     { <Kennung eines Kontos>: { am, grund } },
            mitglieder: { <Kennung Konto×Raum>:  { am, grund, generation } },
            wiederherstellungen: [{ zeit, sicherungErstellt }], siegel }
        Kennungen sind HMAC-Werte (aus CENTRIC_PFEFFER abgeleiteter Schlüssel)
        über die Kontokennung bzw. Kontokennung und Raum — kein Name, keine
        Adresse, keine Raumbezeichnung, kein Prüfwert im Zustandsverzeichnis.
        `generation` ist die MINDESTGENERATION der Beziehung: der Stand des
        Laufs nach dem letzten Entzug. Eine Mitgliedschaft mit kleinerer
        Generation gilt nie wieder.
        Das Siegel ist ein HMAC über die GESAMTE kanonische Datei (alle
        Abschnitte, Schlüssel sortiert, ohne `siegel`). Künftige Abschnitte
        (BE-2: Faktoren, Feeds) bleiben dadurch gesiegelt, und eine Fassung,
        die sie nicht kennt, prüft und erhält sie trotzdem (Erweiterbarkeit
        ohne Siegelbruch); fremde Abschnitte müssen die Gestalt
        { <Kennung>: { … } } haben, sonst gilt die Datei als beschädigt.
     A  centric/kontowiderrufbuch:anker   { id }   (in der Ablage, mitgesichert)
        Fehlt K, obwohl A da ist, ist der Zustand unbekannt (fail-closed).
     N  centric/kontowiderrufbuch:nachtrag (in der Ablage)
        Nur wenn K beim Widerruf nicht geschrieben werden konnte: die Kennungen,
        die noch ins Buch müssen. Global, nicht je Raum — überlebt also auch
        eine Raumlöschung (die die Mitgliedschaft samt Lauf entfernt).

   Semantik (Vereinigung, nur Einschränkungen): Ein Eintrag fügt nur hinzu.
   Mindestgenerationen steigen nur (Maximum), Kontosperren werden nie entfernt.
   Zwei Bücher derselben Umgebung lassen sich deshalb gefahrlos vereinigen
   (`kontobuchVereinen`, Grundlage für BE-3 „widerrufbuch-vereinen“): mehr
   Einträge heißen nie mehr Zugang. Es gibt bewusst KEINEN Weg, einen Eintrag
   zurückzunehmen — ein entsperrtes Konto oder eine Wiederaufnahme ist ein
   eigener, sichtbarer Vorgang (heute gibt es keinen Entsperrweg; eine neue
   Mitgliedschaft nach dem Entzug trägt die neue Generation und gilt).

   Reihenfolge eines Widerrufs (wie E-M6): ZUERST die Ablage (Status bzw. Lauf
   und Status; die Sperre wirkt sofort), DANN K. Scheitert K, bleibt der
   Widerruf wirksam; der Aufrufer bekommt `kontobuch: { geschrieben: false }`
   („Widerruf wirksam, Widerrufbuch nicht beschrieben“ — ein Endpunkt
   antwortet darauf mit 503), N wird angelegt, /gesund warnt, und der nächste
   Widerruf, jeder Serverstart und jede Wiederherstellung mit dem Werkzeug
   tragen nach (einsammeln: Status „gesperrt“, Lauf, Grabstein und N).

   Durchsetzung nach einem Rücksprung:
     Normalisieren (Serverstart, Werkzeug `wiederherstellen --zustand`): Jedes
       Konto aus K wird in der Ablage „gesperrt“; jeder Lauf unter der
       Mindestgeneration wird angehoben; jede Mitgliedschaft unter der
       Mindestgeneration wird „entzogen“. Nur Felder, die jede Fassung kennt —
       auch ein älteres Bild belebt danach nichts.
     Prüfen (Anmeldung, Betriebsauswahl, Arbeits- und Kontositzung,
       Sicherungsschlüssel, Kalenderfeed aus dem Konto): K wird zusätzlich
       gefragt. Ist K nicht prüfbar (fehlt bei vorhandenem A, beschädigt,
       fremd, falsches Siegel): fail-closed — kein Konto-Zugang (503); die
       Zugangscodes hängen NICHT an K (getrennte Bücher).
   Mandantentrennung: Eine entzogene Mitgliedschaft betrifft genau diese
   Beziehung Konto×Raum; eine Kontosperre die Identität (wie accountSperren).
   Kein Eintrag wirkt auf ein anderes Konto oder einen anderen Raum.

   BE-2 Stufe A1 (Betreiberentscheidung 2026-11-14; docs/acc45/ABNAHME-V4-BE2-A1-ZWEITER-FAKTOR.md):
   zwei weitere Abschnitte im SELBEN Buch (gleiches Siegel, gleiche Mechanik,
   eine Fassung ohne sie erhält sie als „künftige Abschnitte“):
     faktorpflicht: { <Kennung „faktor|Konto“>: { am, grund } }
        Ein Konto, dessen zweiter Faktor einmal AKTIV war. Monoton: einmal
        Pflicht, immer Pflicht. Kein Geheimnis, kein Fingerabdruck des
        Geheimnisses, nur die HMAC-Kennung des Kontos.
     whverbraucht:  { <Kennung „whcode|Konto|Einrichtung|Satz|Selektor“>: { am, grund } }
        Ein eingelöster Wiederherstellungscode — gekennzeichnet über seine
        Stelle (Einrichtungsgeneration des Faktors, Satzgeneration, Selektor;
        zweifaktor.mjs), nie über den Code oder seinen Prüfteil.
   Beide sind aus der Ablage einsammelbar (aktiver Faktor, Eintrag mit
   `verbraucht`), Reihenfolge wie oben: ZUERST die Ablage, DANN das Buch,
   bei Fehlschlag Nachtrag N. Durchsetzung: Prüfen (accountanmeldung.mjs:
   Pflicht im Buch, Faktor in der Ablage nicht aktiv → keine Anmeldung, keine
   Neueinrichtung mit dem Passwort; kontofaktor.mjs: Code im Buch → nicht
   eingelöst) und Normalisieren (Serverstart, Werkzeug): ein fehlender
   Pflicht-Faktor wird in der Ablage durch einen GESPERRTEN Platzhalter
   ersetzt (aktiv, ohne Geheimnis — jede Fassung mit Konto-Faktor verlangt
   dann einen Faktor, den es nicht gibt; nie wird ein Geheimnis
   zurückgelegt); ein verbrauchter Code wird in der Ablage als verbraucht
   vermerkt. Stufen A2/A3 (abgelöste Geheimnisse, Feeds) sind weitere
   Abschnitte derselben Gestalt.

   BE-1 Rest „Passwörter“ (Szenario 1a, docs/acc45/ENTSCHEIDUNG-BE1-BE3.md §1.3
   Option A; docs/acc45/ABNAHME-V4-BE1-KONTO-WIDERRUFBUCH.md §8): ein weiterer
   Abschnitt im SELBEN Buch, gleiche Gestalt wie faktorpflicht:
     passwoerter: { <Kennung „passwort|Konto|abgelöster Prüfwert“>: { am, grund } }
        Ein ABGELÖSTER Passwort-Prüfwert (scrypt mit eigenem Salz,
        passwoerter.mjs). Im Buch steht nie das Passwort und nie der Prüfwert,
        nur eine HMAC-Kennung über Konto und Prüfwert (Schlüssel aus dem
        Pfeffer, nicht umkehrbar, ohne Pfeffer nicht nachrechenbar). Ein
        Eintrag entsteht nur bei einer ÄNDERUNG (es gab einen Prüfwert, und
        er war ein anderer) — das erste Passwort trägt nichts ein.
   NICHT einsammelbar: Nach der Änderung kennt die Ablage den alten Prüfwert
   nicht mehr. Reihenfolge deshalb wie oben (ZUERST die Ablage: der neue
   Prüfwert gilt sofort, DANN das Buch); scheitert das Buch, steht die
   Kennung im Nachtrag N (Ablage) und im Speicher, /gesund warnt, der nächste
   Eintrag oder Start trägt nach. Durchsetzung: Prüfen (accountanmeldung.mjs
   nach dem richtigen Passwort, einladungen.mjs bei der Passwortbestätigung:
   Prüfwert im Buch → dieselbe Absage wie ein falsches Passwort; Buch nicht
   prüfbar → wirft, fail-closed) und Normalisieren (Serverstart, Werkzeug):
   ein Konto, dessen Prüfwert im Buch steht, bekommt in der Ablage
   `passwort: null` — ein Feld, das jede Fassung kennt (ohne Prüfwert keine
   Anmeldung, auch nicht im Altbild); die betroffene Person setzt ihr
   Passwort neu. Es wird nie ein Eintrag entfernt: auch nicht, wenn das Konto
   fehlt (eine ältere Sicherung kann es samt altem Prüfwert zurückbringen).

   E7-1 (Betreiberentscheidung 2026-12-03), Abschnitt `abgeloest`: abgelöste
   oder widerrufene zweite Faktoren (Gerätewechsel, Abschalten, Ersatz nach
   einem Verlustfall, Übergabe) und abgelöste Sätze von
   Wiederherstellungscodes — für Konto-Faktoren UND Faktoren der Zugangscodes.
   Kennung: HMAC über die Stelle (Faktor-id, zufällige
   Einrichtungsgeneration, Satz), nie über ein Geheimnis. Schreiben und Prüfen
   in zweifaktor.mjs (Ablösebuch). Auch verbrauchte EINRICHTUNGEN (ausstehende
   Einrichtung, auch nach einem Verlustfall, und offene Gerätewechsel; Teil:
   Prüfsumme des Chiffrats, Review W13 e): einmal bestätigt, aus einer
   Sicherung nie noch einmal abschließbar.
   Zweiphasig (Review W13 a), weil der abgelöste Faktor nicht einsammelbar
   ist (die Ablage kennt ihn danach nicht mehr): VOR dem Schreiben der Ablage
   eine Vormerkung (Abschnitt `vorgemerkt`: alter Teil, Teile des neuen
   Zustands, Zeit), DANACH die Bestätigung in `abgeloest`. Eine Vormerkung gilt
   als Ablösung, sobald die Ablage den neuen Zustand zeigt (dann nachgetragen)
   oder VORMERK_FRIST_MS verstrichen ist. Scheitert das Schreiben der Ablage,
   wird sie verworfen (Abschnitt `verworfen`, nur anhängen) — niemand wird
   ausgesperrt. Scheitert die Bestätigung, Nachtrag wie oben.
   Rücksprung des ZUSTANDS (Review W13 b): widerrufbuchsicherung.mjs vergleicht
   beim Start und in /gesund mit der letzten Buchsicherung; fehlt etwas, ist
   das Ablösebuch nicht prüfbar (zustandRuecksprungSetzen), bis
   `widerrufbuch-vereinen` die Kopie zurückgeführt hat.
   Prüfen: Buch nicht prüfbar → kein Faktor gilt (fail-closed, 503). Damit ist
   K bei CENTRIC_ABLOESEBUCH=true ein EINZELNER AUSFALLPUNKT für JEDE Anmeldung
   mit zweitem Faktor (Zugangscodes, Konten, Betreiber, Verwalter) — siehe
   BETRIEBSHANDBUCH.md, Abschnitt Ablösebuch. Ausgeschaltet wird nur
   geschrieben, nicht geprüft.
   ========================================================================== */

import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdir, open, readFile, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { widerrufstandTorZu, widerrufstandZuFuer, widerrufstandRaeumeZahl, TOR_GRUND, widerrufstandRuecksprung,
  widerrufstandBuchGeschrieben } from "./widerrufstand-tor.mjs";

export const KONTOBUCH_DATEI = "konto-widerrufe.json";
export const KONTOBUCH_ANKER = "kontowiderrufbuch:anker";
export const KONTOBUCH_NACHTRAG = "kontowiderrufbuch:nachtrag";
/** Präfixe der Ablage (accounts.mjs) — hier wiederholt, weil accounts.mjs dieses Modul lädt. */
export const ACCOUNT_PRAEFIX = "account:";
export const MITGLIED_PRAEFIX = "mitglied:";
export const MITGLIEDLAUF_PRAEFIX = "mitgliedlauf:";
/** BE-2 A1: Abschnitte im Buch. */
export const FAKTORPFLICHT = "faktorpflicht";
export const WHVERBRAUCHT = "whverbraucht";
/** BE-1 Rest: abgelöste Passwort-Prüfwerte (nur HMAC-Kennungen). */
export const PASSWOERTER = "passwoerter";
/** Abschnitte gleicher Gestalt { <Kennung>: { am, grund } }: nur hinzufügen, im Nachtrag mitgeführt. */
/** E7-1: abgelöste oder widerrufene zweite Faktoren und Sätze von Wiederherstellungscodes (zweifaktor.mjs). */
export const ABGELOEST = "abgeloest";
const ABSCHNITTE = [FAKTORPFLICHT, WHVERBRAUCHT, PASSWOERTER, ABGELOEST];
/** BE-2 A1: Ablageschlüssel des Faktors (zweifaktor.mjs) — hier wiederholt wie die Präfixe oben (kontofaktor.mjs lädt dieses Modul). */
export const FAKTOR_PRAEFIX = "zweifaktor:";
/** Wie kontofaktor.mjs `kontoFaktorId` (Gleichheit belegt die Prüfung be2-a1). @param {string} accountId */
export const kontoFaktorSchluessel = (accountId) =>
  `${FAKTOR_PRAEFIX}${createHash("sha256").update(`konto-account:${String(accountId)}`).digest("hex")}`;
/** Der gesperrte Platzhalter für einen Pflicht-Faktor, der in der Ablage fehlt: aktiv, ohne Geheimnis, ohne Codes. */
export const sperrFaktor = (am) => ({ stand: "aktiv", ruecksprungSperre: true, geheimnis: null, letzterSchritt: -1,
  wiederherstellung: null, aktiviert: am, generation: "ruecksprung-sperre" });
/** Der Text für einen Aufrufer, dessen Widerruf wirkt, dessen Bucheintrag aber scheiterte (wie E-M6). */
export const KONTOBUCH_NICHT_BESCHRIEBEN = "Widerruf wirksam, Widerrufbuch nicht beschrieben.";
const FASSUNG = 1;
const ID_FORM = /^[0-9a-f]{32}$/;
const HEX64 = /^[0-9a-f]{64}$/;
const BEKANNT = new Set(["fassung", "id", "ids", "konten", "mitglieder", "wiederherstellungen", "siegel"]);
const zufall = () => randomBytes(16).toString("hex");
const istMap = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const ganz = (n) => Number.isInteger(n) && n >= 1;

export class KontoWiderrufbuchFehler extends Error {
  /** @param {string} m */
  constructor(m) {
    super(m);
    /* Wie WiderrufbuchFehler (E-M6): ein Zustand, der nichts erlaubt — vorübergehend (→ 503), kein 401. */
    this.code = "BESTAND_UNLESBAR";
    this.kontobuch = true;
  }
}

const pfefferJetzt = (p) => (p === undefined ? process.env.CENTRIC_PFEFFER || "" : p);
/** Siegelschlüssel und Kennungsschlüssel: aus dem Pfeffer abgeleitet, getrennte Kontexte, nie der Pfeffer selbst. */
const siegelSchluessel = (pfeffer) => createHash("sha256").update(`centric-kontowiderrufe-v1:${pfefferJetzt(pfeffer)}`).digest();
const kennungsSchluessel = (pfeffer) => createHash("sha256").update(`centric-kontowiderrufe-kennung-v1:${pfefferJetzt(pfeffer)}`).digest();

/** Die Kennung eines Kontos im Buch. @param {string} accountId @param {string} [pfeffer] */
export const kontoKennung = (accountId, pfeffer) =>
  createHmac("sha256", kennungsSchluessel(pfeffer)).update(`konto|${String(accountId)}`).digest("hex");
/** Die Kennung der Beziehung Konto×Raum im Buch. @param {string} accountId @param {string} raum @param {string} [pfeffer] */
export const mitgliedKennung = (accountId, raum, pfeffer) =>
  createHmac("sha256", kennungsSchluessel(pfeffer)).update(`mitglied|${String(accountId)}|${String(raum)}`).digest("hex");
/** BE-2 A1: Kennung „Faktor dieses Kontos ist Pflicht“. @param {string} accountId @param {string} [pfeffer] */
export const faktorPflichtKennung = (accountId, pfeffer) =>
  createHmac("sha256", kennungsSchluessel(pfeffer)).update(`faktor|${String(accountId)}`).digest("hex");
/**
 * BE-2 A1: Kennung eines Wiederherstellungscodes über seine Stelle — nie über den Code.
 * @param {string} accountId @param {{bindung: string, generation: number, sel: string}} k @param {string} [pfeffer]
 */
export const whCodeKennung = (accountId, { bindung, generation, sel }, pfeffer) =>
  createHmac("sha256", kennungsSchluessel(pfeffer))
    .update(`whcode|${String(accountId)}|${String(bindung)}|${String(generation)}|${String(sel)}`).digest("hex");
/**
 * BE-1 Rest: Kennung eines abgelösten Passwort-Prüfwerts — HMAC über Konto und Prüfwert, nie der Prüfwert selbst.
 * @param {string} accountId @param {string} pruefwert @param {string} [pfeffer]
 */
export const passwortKennung = (accountId, pruefwert, pfeffer) =>
  createHmac("sha256", kennungsSchluessel(pfeffer)).update(`passwort|${String(accountId)}|${String(pruefwert)}`).digest("hex");
/**
 * E7-1: Kennung eines abgelösten Faktors oder Codesatzes — HMAC über seine Stelle (Faktor-id, Einrichtungsgeneration,
 * Satz), nie über ein Geheimnis oder einen Code. Den Teil bildet zweifaktor.mjs (abloeseTeile).
 * @param {string} teil @param {string} [pfeffer]
 */
export const abloeseKennung = (teil, pfeffer) =>
  createHmac("sha256", kennungsSchluessel(pfeffer)).update(`abgeloest|${String(teil)}`).digest("hex");
/** S1: Kennung einer Person für Ruhe und Austritt (widerrufstand.mjs), nie Name oder Personalnummer im Klartext. */
export const personKennung = (raum, mandantId, personId, pfeffer) => createHmac("sha256", kennungsSchluessel(pfeffer))
  .update(`person|${String(raum)}\u0000${String(mandantId)}\u0000${String(personId)}`).digest("hex");
/** Trägt das Konto einen Prüfwert im heutigen Format (wie accountanmeldung.mjs)? */
const hatPruefwert = (a) => istMap(a) && typeof a.passwort === "string" && a.passwort.startsWith("s1$");

/** Kanonische Form: Schlüssel rekursiv sortiert, ohne `siegel`. */
function kanonisch(o) {
  const ordnen = (v) => {
    if (Array.isArray(v)) return v.map(ordnen);
    if (istMap(v)) { const a = {}; for (const k of Object.keys(v).sort()) a[k] = ordnen(v[k]); return a; }
    return v;
  };
  const rest = { ...o };
  delete rest.siegel;
  return JSON.stringify(ordnen(rest));
}

/** @param {any} b @param {string} [pfeffer] */
export function kontobuchSiegel(b, pfeffer) {
  return createHmac("sha256", siegelSchluessel(pfeffer)).update(kanonisch(b)).digest("hex");
}

/** Gestalt und Siegel prüfen. Wirft bei jedem Befund. */
export function kontobuchPruefen(o, pfeffer) {
  const kaputt = (w) => new KontoWiderrufbuchFehler(`Konto-Widerrufbuch ${KONTOBUCH_DATEI} ${w} — kein Konto-Zugang gilt, bis das geklärt ist (BEREITSTELLUNG.md §5.4).`);
  if (!istMap(o) || o.fassung !== FASSUNG || !ID_FORM.test(o.id) || !Array.isArray(o.ids)
    || !o.ids.every((i) => ID_FORM.test(i)) || !o.ids.includes(o.id)
    || !istMap(o.konten) || !istMap(o.mitglieder) || !Array.isArray(o.wiederherstellungen)
    || typeof o.siegel !== "string" || !HEX64.test(o.siegel))
    throw kaputt("ist beschädigt");
  for (const [k, v] of Object.entries(o.konten)) if (!HEX64.test(k) || !istMap(v)) throw kaputt("ist beschädigt");
  for (const [k, v] of Object.entries(o.mitglieder))
    if (!HEX64.test(k) || !istMap(v) || !ganz(v.generation)) throw kaputt("ist beschädigt");
  for (const w of o.wiederherstellungen) if (!istMap(w)) throw kaputt("ist beschädigt");
  /* Künftige Abschnitte (BE-2): nur in der Gestalt { <Kennung>: { … } }; gesiegelt sind sie ohnehin. */
  for (const k of Object.keys(o)) {
    if (BEKANNT.has(k)) continue;
    if (!/^[a-z][a-z0-9]{1,31}$/.test(k) || !istMap(o[k])) throw kaputt("ist beschädigt");
    for (const [h, v] of Object.entries(o[k])) if (!HEX64.test(h) || !istMap(v)) throw kaputt("ist beschädigt");
  }
  const soll = Buffer.from(kontobuchSiegel(o, pfeffer), "hex");
  if (!timingSafeEqual(soll, Buffer.from(o.siegel, "hex"))) throw kaputt("trägt ein falsches Siegel (verändert oder anderer Pfeffer)");
  return o;
}

/** K lesen. null: Datei fehlt. Unlesbar, beschädigt, falsches Siegel: wirft. @param {string} verz @param {{pfeffer?: string}} [o] */
export async function kontobuchLesen(verz, { pfeffer } = {}) {
  let roh;
  try { roh = await readFile(path.join(verz, KONTOBUCH_DATEI), "utf8"); }
  catch (e) {
    if (/** @type {any} */ (e).code === "ENOENT") return null;
    throw new KontoWiderrufbuchFehler(`Konto-Widerrufbuch nicht lesbar (${/** @type {any} */ (e).code || e}).`);
  }
  let o = null;
  try { o = JSON.parse(roh); } catch { /* unten */ }
  return kontobuchPruefen(o, pfeffer);
}

/** Ein neues, leeres Buch (noch nicht geschrieben). */
export function kontobuchNeu() {
  const id = zufall();
  return { fassung: FASSUNG, id, ids: [id], konten: {}, mitglieder: {}, wiederherstellungen: [], siegel: "" };
}

/** K atomar schreiben (Zwischendatei, fsync, Umbenennen, Verzeichnis-fsync), Dateirechte 0600.
    @param {string} verz @param {any} b @param {{pfeffer?: string}} [o] */
export async function kontobuchSchreiben(verz, b, { pfeffer } = {}) {
  const fertig = { ...b, siegel: "" };
  fertig.siegel = kontobuchSiegel(fertig, pfeffer);
  try {
    await mkdir(verz, { recursive: true, mode: 0o700 });
    const ziel = path.join(verz, KONTOBUCH_DATEI);
    const tmp = `${ziel}.${process.pid}.${zufall()}.tmp`;
    const fh = await open(tmp, "wx", 0o600);
    try { await fh.writeFile(JSON.stringify(fertig)); await fh.sync(); } finally { await fh.close(); }
    try { await rename(tmp, ziel); } catch (e) { await rm(tmp, { force: true }); throw e; }
    try { const dh = await open(verz, "r"); try { await dh.sync(); } finally { await dh.close(); } } catch { /* Windows */ }
  } catch (e) {
    throw new KontoWiderrufbuchFehler(`Konto-Widerrufbuch nicht schreibbar (${/** @type {any} */ (e).code || e}).`);
  }
  return fertig;
}

/* ---------------------------------------------------------------------------
   Reine Bausteine: eintragen (nur hinzufügen), einsammeln, vereinen, normalisieren
   --------------------------------------------------------------------------- */

/** Konten (Kennungen) als gesperrt eintragen. Zahl der neuen Einträge. */
export function kontenEintragen(b, kennungen, grund, am = new Date().toISOString()) {
  let neu = 0;
  for (const h of kennungen) {
    if (typeof h !== "string" || !HEX64.test(h))
      throw new KontoWiderrufbuchFehler("Eine Kontokennung hat eine unbekannte Form und lässt sich nicht widerrufen.");
    if (Object.hasOwn(b.konten, h)) continue;
    b.konten[h] = { am, grund: String(grund).slice(0, 40) };
    neu++;
  }
  return neu;
}

/** Mindestgenerationen eintragen oder anheben (nie senken). Zahl der Änderungen. */
export function mitgliederEintragen(b, liste, grund, am = new Date().toISOString()) {
  let neu = 0;
  for (const { kennung, generation } of liste) {
    if (typeof kennung !== "string" || !HEX64.test(kennung) || !ganz(generation))
      throw new KontoWiderrufbuchFehler("Eine Mitgliedschaft hat eine unbekannte Form und lässt sich nicht widerrufen.");
    const da = b.mitglieder[kennung];
    if (da && da.generation >= generation) continue;
    b.mitglieder[kennung] = da ? { ...da, generation } : { am, grund: String(grund).slice(0, 40), generation };
    neu++;
  }
  return neu;
}

/**
 * BE-2 A1: Kennungen in einen Abschnitt (faktorpflicht, whverbraucht) eintragen — nur hinzufügen. Zahl der neuen.
 * @param {any} b @param {string} abschnitt @param {Iterable<string>} kennungen @param {string} grund @param {string} [am]
 */
export function abschnittEintragen(b, abschnitt, kennungen, grund, am = new Date().toISOString(), intern = false) {
  if (!ABSCHNITTE.includes(abschnitt) && !(intern && abschnitt === "verworfen"))
    throw new KontoWiderrufbuchFehler("Unbekannter Abschnitt des Konto-Widerrufbuchs.");
  let neu = 0;
  for (const h of kennungen) {
    if (typeof h !== "string" || !HEX64.test(h))
      throw new KontoWiderrufbuchFehler("Eine Kennung hat eine unbekannte Form und lässt sich nicht eintragen.");
    if (!istMap(b[abschnitt])) b[abschnitt] = {};
    if (Object.hasOwn(b[abschnitt], h)) continue;
    b[abschnitt][h] = { am, grund: String(grund).slice(0, 40) };
    neu++;
  }
  return neu;
}

/** Steht die Kennung im Abschnitt? @param {any} b @param {string} abschnitt @param {string} h */
const imAbschnitt = (b, abschnitt, h) => istMap(b[abschnitt]) && Object.hasOwn(b[abschnitt], h);

/** Fassung 2 der Wiederherstellungscodes (zweifaktor.mjs) mit Einträgen. */
const whFassung2 = (w) => istMap(w) && w.v === 2 && Number.isInteger(w.generation) && Array.isArray(w.eintraege);

/**
 * @typedef {{ konten: Array<{schluessel: string, wert: any}>, mitglieder: Array<{schluessel: string, wert: any}>,
 *   laeufe: Array<{schluessel: string, wert: any}>, faktoren?: Array<{schluessel: string, wert: any, accountId: string}>,
 *   nachtrag?: any }} KontoStand
 *   Was die Ablage über Konten, Mitgliedschaften, Läufe und (BE-2 A1) die Faktoren der Konten weiß.
 */

/** Die eintragbaren Teile eines Nachtrags N; alles andere: keine. */
export function nachtragTeile(n) {
  const konten = istMap(n) && istMap(n.konten) ? Object.keys(n.konten).filter((h) => HEX64.test(h)) : [];
  const mitglieder = istMap(n) && istMap(n.mitglieder)
    ? Object.entries(n.mitglieder).filter(([h, v]) => HEX64.test(h) && istMap(v) && ganz(v.generation))
      .map(([kennung, v]) => ({ kennung, generation: v.generation })) : [];
  const schluessel = (a) => (istMap(n) && istMap(n[a]) ? Object.keys(n[a]).filter((h) => HEX64.test(h)) : []);
  return { konten, mitglieder, ...Object.fromEntries(ABSCHNITTE.map((a) => [a, schluessel(a)])) };
}

/**
 * BE-2 A1: Was die Faktoren der Ablage selbst kennen — aktiver Faktor (auch ein gesperrter Platzhalter) → Pflicht;
 * Wiederherstellungscode mit `verbraucht` → verbraucht.
 * @param {KontoStand} stand @param {string} [pfeffer]
 */
function faktorenEinsammeln(stand, pfeffer) {
  const pflicht = [], verbraucht = [];
  for (const { wert: e, accountId } of stand.faktoren || []) {
    if (!istMap(e) || typeof accountId !== "string" || !accountId) continue;
    if (e.stand === "aktiv") pflicht.push(faktorPflichtKennung(accountId, pfeffer));
    const w = e.wiederherstellung;
    if (!whFassung2(w)) continue;
    for (const x of w.eintraege)
      if (istMap(x) && x.verbraucht && typeof x.sel === "string")
        verbraucht.push(whCodeKennung(accountId, { bindung: String(e.generation ?? ""), generation: w.generation, sel: x.sel }, pfeffer));
  }
  return { pflicht, verbraucht };
}

/**
 * Was die Ablage selbst als gesperrt bzw. entzogen kennt, ins Buch übernehmen:
 *   Konto mit Status „gesperrt“                → konten
 *   Lauf mit Generation ≥ 2 (es gab einen Entzug) → Mindestgeneration = Lauf
 *   Grabstein (Mitgliedschaft „entzogen“, Generation g) → Mindestgeneration ≥ g + 1
 *   Nachtrag N                                  → wie eingetragen
 * Die Mindestgeneration aus dem Lauf entwertet nie eine gültige Mitgliedschaft (die trägt genau den Lauf).
 * @param {any} b @param {KontoStand} stand @param {{pfeffer?: string}} [o]  Zahl der Änderungen
 */
export function kontobuchEinsammeln(b, stand, { pfeffer } = {}) {
  const gesperrt = [];
  for (const { wert: a } of stand.konten || [])
    if (istMap(a) && typeof a.id === "string" && a.id && a.status === "gesperrt") gesperrt.push(kontoKennung(a.id, pfeffer));
  const mind = [];
  for (const { wert: l } of stand.laeufe || [])
    if (istMap(l) && typeof l.accountId === "string" && l.accountId && typeof l.raum === "string" && l.raum
      && ganz(l.generation) && l.generation >= 2)
      mind.push({ kennung: mitgliedKennung(l.accountId, l.raum, pfeffer), generation: l.generation });
  for (const { wert: m } of stand.mitglieder || [])
    if (istMap(m) && m.status === "entzogen" && typeof m.accountId === "string" && m.accountId
      && typeof m.raum === "string" && m.raum)
      mind.push({ kennung: mitgliedKennung(m.accountId, m.raum, pfeffer), generation: (ganz(m.generation) ? m.generation : 1) + 1 });
  const n = nachtragTeile(stand.nachtrag);
  const f = faktorenEinsammeln(stand, pfeffer);
  return kontenEintragen(b, [...gesperrt, ...n.konten], "aus-ablage") + mitgliederEintragen(b, [...mind, ...n.mitglieder], "aus-ablage")
    + abschnittEintragen(b, FAKTORPFLICHT, [...f.pflicht, ...n[FAKTORPFLICHT]], "aus-ablage")
    + abschnittEintragen(b, WHVERBRAUCHT, [...f.verbraucht, ...n[WHVERBRAUCHT]], "aus-ablage")
    /* BE-1 Rest: abgelöste Prüfwerte kennt die Ablage nicht mehr — nur der Nachtrag trägt sie. */
    + abschnittEintragen(b, PASSWOERTER, n[PASSWOERTER], "aus-nachtrag");
}

/**
 * Vereinigung zweier Bücher DERSELBEN Umgebung (beide geprüft): `quelle` in `ziel` — nur hinzufügen, Mindest-
 * generationen als Maximum, früheste Zeit bleibt. Künftige Abschnitte: Einträge, die fehlen, kommen hinzu. Grundlage
 * für BE-3 (`widerrufbuch-vereinen`); entfernt nie etwas. Zahl der Änderungen.
 */
export function kontobuchVereinen(ziel, quelle) {
  let neu = 0;
  for (const [h, v] of Object.entries(quelle.konten)) if (!Object.hasOwn(ziel.konten, h)) { ziel.konten[h] = { ...v }; neu++; }
  for (const [h, v] of Object.entries(quelle.mitglieder)) {
    const da = ziel.mitglieder[h];
    if (!da) { ziel.mitglieder[h] = { ...v }; neu++; }
    else if (v.generation > da.generation) { ziel.mitglieder[h] = { ...da, generation: v.generation }; neu++; }
  }
  for (const k of Object.keys(quelle)) {
    if (BEKANNT.has(k) || !istMap(quelle[k])) continue;
    if (!istMap(ziel[k])) ziel[k] = {};
    for (const [h, v] of Object.entries(quelle[k])) if (!Object.hasOwn(ziel[k], h)) { ziel[k][h] = v; neu++; }
  }
  for (const id of quelle.ids) if (!ziel.ids.includes(id)) ziel.ids.push(id);
  return neu;
}

/**
 * Was in der Ablage nach dem Buch nachzuziehen ist (nur Felder, die jede Fassung kennt):
 *   konten:     Konto steht im Buch, ist aber nicht „gesperrt“             → status: "gesperrt"
 *   laeufe:     Lauf unter der Mindestgeneration (oder fehlt neben einer Mitgliedschaft) → generation: Mindestwert
 *   mitglieder: Mitgliedschaft unter der Mindestgeneration und nicht „entzogen“ → status: "entzogen"
 * @param {any} b @param {KontoStand} stand @param {{pfeffer?: string, am?: string}} [o]
 *   passwort:   (BE-1 Rest) Prüfwert des Kontos steht im Buch als abgelöst → passwort: null, epoche + 1
 * `gesperrt` und `passwoerter` zählen die Konten je Grund (ein Konto kann beides sein und steht einmal in `konten`).
 * @returns {{konten: Array<{schluessel: string, wert: any}>, laeufe: Array<{schluessel: string, wert: any}>,
 *   mitglieder: Array<{schluessel: string, wert: any}>, faktoren: Array<{schluessel: string, wert: any}>,
 *   gesperrt: number, passwoerter: number, passwortKonten: string[]}}
 */
export function kontobuchNormalisieren(b, stand, { pfeffer, am = new Date().toISOString() } = {}) {
  const konten = [];
  /** @type {string[]} */
  const passwortKonten = [];
  let gesperrt = 0, passwoerter = 0;
  for (const { schluessel, wert: a } of stand.konten || []) {
    if (!istMap(a) || typeof a.id !== "string") continue;
    const sperren = Object.hasOwn(b.konten, kontoKennung(a.id, pfeffer)) && a.status !== "gesperrt";
    /* BE-1 Rest: Prüfwert im Buch als abgelöst → `passwort: null` (jede Fassung kennt das: keine Anmeldung). */
    const abgeloest = hatPruefwert(a) && imAbschnitt(b, PASSWOERTER, passwortKennung(a.id, a.passwort, pfeffer));
    if (!sperren && !abgeloest) continue;
    gesperrt += sperren ? 1 : 0;
    passwoerter += abgeloest ? 1 : 0;
    if (abgeloest && !passwortKonten.includes(a.id)) passwortKonten.push(a.id);
    /* Review MITTEL-1: zusammen mit `passwort: null` die Kontoepoche erhöhen. Ein VM-/Verzeichnis-Image bringt Epoche
       UND Kontositzungen zurück; eine Sitzung, die mit dem abgelösten Passwort entstand, passte sonst wieder. */
    konten.push({ schluessel, wert: { ...a, ...(sperren ? { status: "gesperrt" } : {}),
      ...(abgeloest ? { passwort: null, epoche: (Number(a.epoche) || 1) + 1 } : {}), aktualisiert: am } });
  }
  const mindestens = (accountId, raum) => {
    const e = b.mitglieder[mitgliedKennung(accountId, raum, pfeffer)];
    return e ? e.generation : 0;
  };
  const laeufe = [];
  const laufDa = new Set();
  for (const { schluessel, wert: l } of stand.laeufe || []) {
    if (!istMap(l) || typeof l.accountId !== "string" || typeof l.raum !== "string") continue;
    laufDa.add(`${l.accountId}\u0000${l.raum}`);
    const g = mindestens(l.accountId, l.raum);
    if (g && !(ganz(l.generation) && l.generation >= g))
      laeufe.push({ schluessel, wert: { accountId: l.accountId, raum: l.raum, generation: g } });
  }
  const mitglieder = [];
  for (const { schluessel, wert: m } of stand.mitglieder || []) {
    if (!istMap(m) || typeof m.accountId !== "string" || typeof m.raum !== "string") continue;
    const g = mindestens(m.accountId, m.raum);
    if (!g) continue;
    if (!laufDa.has(`${m.accountId}\u0000${m.raum}`)) {
      laufDa.add(`${m.accountId}\u0000${m.raum}`);
      laeufe.push({ schluessel: `${MITGLIEDLAUF_PRAEFIX}${m.accountId}:${m.raum}`, wert: { accountId: m.accountId, raum: m.raum, generation: g } });
    }
    if (m.status !== "entzogen" && !(ganz(m.generation) && m.generation >= g))
      mitglieder.push({ schluessel, wert: { ...m, status: "entzogen", entzogenAm: m.entzogenAm || am } });
  }
  return { konten, laeufe, mitglieder, faktoren: faktorenNormalisieren(b, stand, { pfeffer, am }), gesperrt, passwoerter, passwortKonten };
}

/**
 * BE-2 A1: Faktoren der Ablage nach dem Buch nachziehen.
 *   Pflicht im Buch, Faktor fehlt oder ist nicht aktiv → gesperrter Platzhalter (sperrFaktor): kein Geheimnis wird
 *     zurückgelegt; jede Fassung mit Konto-Faktor verlangt einen Faktor, den es nicht gibt (fail-closed, altbildfest).
 *   Wiederherstellungscode im Buch verbraucht, in der Ablage nicht → als verbraucht vermerkt (Zähler mit).
 * Nur Konten, die die Ablage kennt; nichts an einem Konto ohne Eintrag im Buch.
 * @param {any} b @param {KontoStand} stand @param {{pfeffer?: string, am?: string}} [o]
 * @returns {Array<{schluessel: string, wert: any}>}
 */
export function faktorenNormalisieren(b, stand, { pfeffer, am = new Date().toISOString() } = {}) {
  const aus = [];
  const faktorVon = new Map((stand.faktoren || []).map((f) => [f.accountId, f.wert]));
  const gesehen = new Set();
  for (const { wert: a } of stand.konten || []) {
    if (!istMap(a) || typeof a.id !== "string" || !a.id || gesehen.has(a.id)) continue;
    gesehen.add(a.id);
    const schluessel = kontoFaktorSchluessel(a.id);
    const e = faktorVon.get(a.id);
    const aktiv = istMap(e) && e.stand === "aktiv";
    if (imAbschnitt(b, FAKTORPFLICHT, faktorPflichtKennung(a.id, pfeffer)) && !aktiv) {
      aus.push({ schluessel, wert: sperrFaktor(am) });
      continue;
    }
    if (!aktiv || !whFassung2(e.wiederherstellung)) continue;
    const w = e.wiederherstellung;
    let n = 0;
    const eintraege = w.eintraege.map((x) => {
      if (!istMap(x) || x.verbraucht || typeof x.sel !== "string") return x;
      const h = whCodeKennung(a.id, { bindung: String(e.generation ?? ""), generation: w.generation, sel: x.sel }, pfeffer);
      if (!imAbschnitt(b, WHVERBRAUCHT, h)) return x;
      n++;
      return { ...x, verbraucht: am };
    });
    if (n) aus.push({ schluessel, wert: { ...e, wiederherstellung: { ...w, eintraege,
      verbrauchtZahl: (Number.isInteger(w.verbrauchtZahl) ? w.verbrauchtZahl : 0) + n } } });
  }
  return aus;
}

/* ---------------------------------------------------------------------------
   Im Server: eine Reihe je Prozess, Zwischenspeicher nach Dateistand, Lage für /gesund
   --------------------------------------------------------------------------- */

/** @type {Promise<any>} */
let reihe = Promise.resolve();
/** @template T @param {() => Promise<T>} fn @returns {Promise<T>} */
function nacheinander(fn) {
  const r = reihe.then(fn, fn);
  reihe = r.catch(() => {});
  return r;
}

const lage = { unklar: false, nachtrag: false };
/** BL-K1-15: Konto-Widerrufbuch ließ sich zuletzt nicht prüfen, kein Konto-Zugang gilt (nur Zustand, für /gesund?detail=1 „zugangssperre“). */
export const kontoWiderrufbuchUnklar = () => lage.unklar;
/** Für /gesund (Prüfung „kontowiderrufbuch“). Nur Zustände, keine Kennungen. @returns {{stufe: "ok"|"warnung", text?: string}} */
export function kontoWiderrufbuchLage() {
  /* P0: Nach einem Rücksprung hebt ein Neustart nichts auf (Review B7). Stufe bewusst „warnung“, nicht „kritisch“: /gesund 503
     löste in der Auslieferungskontrolle einen Abbild-Rückweg aus. */
  if (widerrufstandRuecksprung()) return { stufe: "warnung", text: `${TOR_GRUND}: nur der Betreiberzugang gilt. Ein Neustart hebt `
    + "die Sperre NICHT auf — Server stoppen, widerrufbuch-vereinen, widerrufstand-freigeben (BETRIEBSHANDBUCH.md §5.2a)" };
  if (widerrufstandTorZu()) return { stufe: "warnung", text: `${TOR_GRUND}: nur der Betreiberzugang gilt, beheben und neu starten (BETRIEBSHANDBUCH.md §5.2a)` };
  const raeume = widerrufstandRaeumeZahl();
  if (raeume) return { stufe: "warnung", text: `${TOR_GRUND}: ${raeume} Raum/Räume gesperrt, beheben und neu starten (BETRIEBSHANDBUCH.md §5.2a)` };
  if (lage.unklar) return { stufe: "warnung", text: "Konto-Widerrufbuch nicht prüfbar: kein Konto-Zugang gilt (BEREITSTELLUNG.md §5.4)" };
  if (lage.nachtrag) return { stufe: "warnung", text: "Widerruf wirksam, Konto-Widerrufbuch nicht beschrieben (Nachtrag offen)" };
  if (verwurfImSpeicher.size) return { stufe: "warnung", text: "Verwurf einer Vormerkung nicht im Konto-Widerrufbuch (Nachtrag offen, A1)" };
  return { stufe: "ok" };
}
/** @template T @param {Promise<T>} p @param {{schreibt?: boolean}} [o] @returns {Promise<T>} */
async function vermerken(p, { schreibt = false } = {}) {
  try {
    const r = await p;
    lage.unklar = false;
    if (schreibt) lage.nachtrag = false;
    return r;
  } catch (e) {
    if (schreibt) lage.nachtrag = true; else lage.unklar = true;
    throw e;
  }
}

/** Nachtrag im Speicher (falls schon das Schreiben von N scheiterte). */
const imSpeicher = { konten: new Set(), mitglieder: /** @type {Map<string, number>} */ (new Map()),
  [FAKTORPFLICHT]: new Set(), [WHVERBRAUCHT]: new Set(), [PASSWOERTER]: new Set(), [ABGELOEST]: new Set() };

let zwischen = /** @type {{marke: string, buch: any}|null} */ (null);

async function verzeichnis() {
  const { zustandsVerzeichnis } = await import("./schluesselepoche.mjs");
  try { return zustandsVerzeichnis(); }
  catch (e) { throw new KontoWiderrufbuchFehler(/** @type {Error} */ (e).message); }
}

async function markeVon() {
  const verz = await verzeichnis();
  try {
    const st = await stat(path.join(verz, KONTOBUCH_DATEI));
    return `${verz}|${st.size}|${st.mtimeMs}|${st.ino}`;
  } catch { return null; }
}

async function ankerLesen(store) {
  try {
    const a = await store.get(KONTOBUCH_ANKER, { type: "json" });
    if (a === null || a === undefined) return null;
    if (!istMap(a) || !ID_FORM.test(a.id)) throw new Error("Anker beschädigt");
    return a;
  } catch (e) { throw new KontoWiderrufbuchFehler(`Anker des Konto-Widerrufbuchs nicht lesbar (${/** @type {any} */ (e).message || e}).`); }
}

/** Konten, Mitgliedschaften, Läufe und Nachtrag der Ablage — streng (ein Lesefehler wirft, nie „leer“). */
async function ablageStand(store) {
  try {
    /** @type {(praefix: string) => Promise<Array<{schluessel: string, wert: any}>>} */
    const alle = async (praefix) => {
      const aus = [];
      for (const b of (await store.list({ prefix: praefix })).blobs) {
        const wert = await store.get(b.key, { type: "json" });
        if (wert !== null && wert !== undefined) aus.push({ schluessel: b.key, wert });
      }
      return aus;
    };
    const n = await store.get(KONTOBUCH_NACHTRAG, { type: "json" });
    const speicher = { konten: Object.fromEntries([...imSpeicher.konten].map((h) => [h, {}])),
      mitglieder: Object.fromEntries([...imSpeicher.mitglieder].map(([h, g]) => [h, { generation: g }])) };
    const t = nachtragTeile(n);
    const nachtrag = { konten: { ...speicher.konten, ...Object.fromEntries(t.konten.map((h) => [h, {}])) },
      mitglieder: { ...speicher.mitglieder } };
    for (const m of t.mitglieder)
      if (!nachtrag.mitglieder[m.kennung] || nachtrag.mitglieder[m.kennung].generation < m.generation)
        nachtrag.mitglieder[m.kennung] = { generation: m.generation };
    for (const a of ABSCHNITTE)
      nachtrag[a] = Object.fromEntries([...imSpeicher[a], ...t[a]].map((h) => [h, {}]));
    const konten = await alle(ACCOUNT_PRAEFIX);
    /* BE-2 A1: der Faktor jedes Kontos (streng wie oben: ein Lesefehler wirft). */
    const faktoren = [];
    for (const { wert: a } of konten) {
      if (!istMap(a) || typeof a.id !== "string" || !a.id) continue;
      const schluessel = kontoFaktorSchluessel(a.id);
      const wert = await store.get(schluessel, { type: "json" });
      if (wert !== null && wert !== undefined) faktoren.push({ schluessel, wert, accountId: a.id });
    }
    return { konten, mitglieder: await alle(MITGLIED_PRAEFIX), laeufe: await alle(MITGLIEDLAUF_PRAEFIX), faktoren,
      nachtrag, nachtragDa: n !== null && n !== undefined };
  } catch (e) { throw new KontoWiderrufbuchFehler(`Konten nicht lesbar (${/** @type {any} */ (e).message || e}).`); }
}

/** Stand feststellen (in der Reihe). Beim allerersten Mal: anlegen, aus der Ablage eingesammelt. */
async function standJetzt(store) {
  const verz = await verzeichnis();
  const buch = await kontobuchLesen(verz);
  const anker = await ankerLesen(store);
  if (buch) {
    if (anker && !buch.ids.includes(anker.id))
      throw new KontoWiderrufbuchFehler("Konto-Widerrufbuch gehört nicht zu dieser Ablage (Kennung des Ankers unbekannt).");
    if (!anker) await store.setJSON(KONTOBUCH_ANKER, { id: buch.id });
    return buch;
  }
  if (anker) throw new KontoWiderrufbuchFehler("Konto-Widerrufbuch fehlt, obwohl die Ablage eines kennt.");
  const neu = kontobuchNeu();
  kontobuchEinsammeln(neu, await ablageStand(store));
  const geschrieben = await kontobuchSchreiben(verz, neu);
  widerrufstandBuchGeschrieben();
  await store.setJSON(KONTOBUCH_ANKER, { id: geschrieben.id });
  return geschrieben;
}

/** Das geprüfte Buch (mit Zwischenspeicher). Wirft KontoWiderrufbuchFehler. @param {any} store */
export async function kontobuchGeprueft(store) {
  const m = await markeVon();
  if (m && zwischen && zwischen.marke === m) return zwischen.buch;
  return vermerken(nacheinander(async () => {
    const buch = await standJetzt(store);
    const marke = await markeVon();
    zwischen = marke ? { marke, buch } : null;
    return buch;
  }));
}

/**
 * Sperrt das Buch diesen Zugang? `null`: nein. Sonst der Grund („konto-widerrufen“, „mitglied-widerrufen“). Mit `raum`
 * zusätzlich die Mitgliedschaft (Generation, die sie trägt). Wirft, wenn das Buch nicht prüfbar ist (fail-closed:
 * der Aufrufer gewährt nichts) oder der Widerrufstand für `raum` nicht angewandt ist; ohne `raum` wirft es, sobald
 * irgendein Raum gesperrt ist. `ohneRaum`: nur für Kontowege, die keinen Raum öffnen (Anmeldung, Passwort,
 * Registrierung).
 * @param {any} store @param {string} accountId @param {{raum?: string, generation?: unknown, ohneRaum?: boolean}} [o]
 */
export async function kontoZugangImBuch(store, accountId, { raum, generation, ohneRaum = false } = {}) {
  const b = await kontobuchLesbar(store, Date.now(), ohneRaum ? widerrufstandTorZu() : widerrufstandZuFuer(raum));
  if (Object.hasOwn(b.konten, kontoKennung(accountId))) return "konto-widerrufen";
  if (typeof raum === "string" && raum) {
    const e = b.mitglieder[mitgliedKennung(accountId, raum)];
    if (e && !(ganz(generation) && /** @type {number} */ (generation) >= e.generation)) return "mitglied-widerrufen";
  }
  return null;
}

async function nachtragAbraeumen(store, a) {
  imSpeicher.konten.clear();
  imSpeicher.mitglieder.clear();
  for (const x of ABSCHNITTE) imSpeicher[x].clear();
  if (a.nachtragDa) { try { await store.delete(KONTOBUCH_NACHTRAG); } catch { /* bleibt: wird erneut eingesammelt */ } }
}

/** Buch fortschreiben: frischer Stand, einsammeln (holt frühere Fehlschläge nach), ändern, schreiben. In der Reihe. */
function fortschreiben(store, aendern) {
  return vermerken(nacheinander(async () => {
    const verz = await verzeichnis();
    const b = structuredClone(await standJetzt(store));
    const a = await ablageStand(store);
    const n = kontobuchEinsammeln(b, a);
    const geaendert = aendern(b);
    if (n || geaendert) {
      const geschrieben = await kontobuchSchreiben(verz, b);
      widerrufstandBuchGeschrieben();
      const marke = await markeVon();
      zwischen = marke ? { marke, buch: geschrieben } : null;
    }
    await nachtragAbraeumen(store, a);
  }), { schreibt: true });
}

/**
 * S1 (widerrufstand.mjs): eigene Abschnitte der Gestalt { <Kennung>: { … } } fortschreiben. `aendern` darf nur
 * hinzufügen und meldet, ob es etwas geändert hat.
 * @param {any} store @param {(b: any) => boolean} aendern
 */
export const kontobuchFortschreiben = (store, aendern) => fortschreiben(store, aendern);

/**
 * Nachtrag festhalten (Bucheintrag scheiterte): im Speicher und in der Ablage (N). Wirft nie; scheitert auch N, hält
 * der Speicher den Nachtrag bis zum nächsten gelungenen Schreiben des Buchs, und /gesund warnt.
 */
async function nachtragAufnehmen(store, { konten = [], mitglieder = [], abschnitte = {} }) {
  for (const h of konten) imSpeicher.konten.add(h);
  for (const m of mitglieder) imSpeicher.mitglieder.set(m.kennung, Math.max(imSpeicher.mitglieder.get(m.kennung) || 0, m.generation));
  for (const a of ABSCHNITTE) for (const h of abschnitte[a] || []) imSpeicher[a].add(h);
  lage.nachtrag = true;
  try {
    await nacheinander(async () => {
      const alt = await store.get(KONTOBUCH_NACHTRAG, { type: "json" });
      const t = nachtragTeile(alt);
      const am = new Date().toISOString();
      /** @type {{konten: Record<string, any>, mitglieder: Record<string, any>, [k: string]: Record<string, any>}} */
      const neu = { konten: Object.fromEntries(t.konten.map((h) => [h, { am }])),
        mitglieder: Object.fromEntries(t.mitglieder.map((m) => [m.kennung, { am, generation: m.generation }])) };
      for (const a of ABSCHNITTE) {
        const alle = [...t[a], ...(abschnitte[a] || [])];
        if (alle.length) neu[a] = Object.fromEntries(alle.map((h) => [h, { am }]));
      }
      for (const h of konten) if (!neu.konten[h]) neu.konten[h] = { am };
      for (const m of mitglieder)
        if (!neu.mitglieder[m.kennung] || neu.mitglieder[m.kennung].generation < m.generation)
          neu.mitglieder[m.kennung] = { am, generation: m.generation };
      await store.setJSON(KONTOBUCH_NACHTRAG, neu);
    });
  } catch { /* der Speicher hält ihn */ }
}

/**
 * Nach `accountSperren` (die Ablage ist schon gesperrt): die Sperre ins Buch. Wirft nie.
 * @param {any} store @param {string} accountId
 * @returns {Promise<{geschrieben: boolean}>}  false: „Widerruf wirksam, Widerrufbuch nicht beschrieben“ (→ 503)
 */
export async function kontoSperreVermerken(store, accountId) {
  const h = kontoKennung(accountId);
  try {
    await fortschreiben(store, (b) => kontenEintragen(b, [h], "konto-gesperrt") > 0);
    return { geschrieben: true };
  } catch {
    await nachtragAufnehmen(store, { konten: [h] });
    return { geschrieben: false };
  }
}

/**
 * Nach `mitgliedschaftEntziehen` (Lauf und Status in der Ablage schon geschrieben): die Mindestgeneration ins Buch.
 * Wirft nie. @param {any} store @param {string} accountId @param {string} raum @param {number} generation
 * @returns {Promise<{geschrieben: boolean}>}
 */
export async function mitgliedEntzugVermerken(store, accountId, raum, generation) {
  return mitgliederEntzugVermerken(store, [{ accountId, raum, generation }]);
}

/* Viele Beziehungen in EINEM Schreiben. Wirft nie. */
async function mitgliederEntzugVermerken(store, liste) {
  const eintraege = liste.map(({ accountId, raum, generation }) =>
    ({ kennung: mitgliedKennung(accountId, raum), generation: ganz(generation) ? generation : 2 }));
  try {
    await fortschreiben(store, (b) => mitgliederEintragen(b, eintraege, "mitglied-entzogen") > 0);
    return { geschrieben: true };
  } catch {
    await nachtragAufnehmen(store, { mitglieder: eintraege });
    return { geschrieben: false };
  }
}

/**
 * Vor dem Löschen der Mitgliedschaften eines Raums (raumloeschung.mjs): je Beziehung die Mindestgeneration ins Buch,
 * sonst gälte sie nach dem Zurückspielen einer älteren Sicherung wieder. Der Lauf bleibt beim Löschen stehen und wird
 * vorher auf dieses Minimum gehoben (erst Ablage, dann Buch), damit eine spätere Mitgliedschaft unter demselben
 * Raumnamen gilt. Wirft bei unlesbarem oder unbrauchbarem Lauf; ein Fehler des Buchs kommt als `geschrieben: false`.
 * @param {any} store @param {string} raum @param {string[]} accountIds
 * @returns {Promise<{geschrieben: boolean}>}
 */
export async function raumMitgliedschaftenVermerken(store, raum, accountIds) {
  const liste = [];
  for (const accountId of accountIds) {
    const m = await store.get(`${MITGLIED_PRAEFIX}${accountId}:${raum}`, { type: "json" });
    const schluessel = `${MITGLIEDLAUF_PRAEFIX}${accountId}:${raum}`;
    const l = await store.get(schluessel, { type: "json" });
    if (l && !(l.accountId === accountId && l.raum === raum && ganz(l.generation)))
      throw new KontoWiderrufbuchFehler("Mitgliedlauf unbrauchbar.");
    const lauf = l ? l.generation : 1;
    const eigen = m && ganz(m.generation) ? m.generation : lauf;
    const generation = Math.max(m && m.status === "entzogen" ? lauf : lauf + 1, eigen + 1);
    if (!l || l.generation < generation) await store.setJSON(schluessel, { accountId, raum, generation });
    liste.push({ accountId, raum, generation });
  }
  return mitgliederEntzugVermerken(store, liste);
}

/**
 * BE-2 A1: Ist der zweite Faktor dieses Kontos laut Buch Pflicht (war er einmal aktiv)? Wirft, wenn das Buch nicht
 * prüfbar ist (fail-closed: der Aufrufer gewährt nichts).
 * @param {any} store @param {string} accountId
 */
export async function kontoFaktorPflichtImBuch(store, accountId) {
  return imAbschnitt(await kontobuchLesbar(store), FAKTORPFLICHT, faktorPflichtKennung(accountId));
}

/**
 * BE-2 A1: Steht dieser Wiederherstellungscode (über seine Stelle) im Buch als verbraucht? Wirft, wenn das Buch nicht
 * prüfbar ist. @param {any} store @param {string} accountId @param {{bindung: string, generation: number, sel: string}} k
 */
export async function whCodeImBuch(store, accountId, k) {
  return imAbschnitt(await kontobuchLesbar(store), WHVERBRAUCHT, whCodeKennung(accountId, k));
}

/**
 * BE-2 A1: Nach der Aktivierung des Konto-Faktors (die Ablage ist schon geschrieben): „Faktor ist Pflicht“ ins Buch.
 * Wirft nie. @param {any} store @param {string} accountId @returns {Promise<{geschrieben: boolean}>}
 */
export async function kontoFaktorPflichtVermerken(store, accountId) {
  const h = faktorPflichtKennung(accountId);
  try {
    await fortschreiben(store, (b) => abschnittEintragen(b, FAKTORPFLICHT, [h], "faktor-aktiv") > 0);
    return { geschrieben: true };
  } catch {
    await nachtragAufnehmen(store, { abschnitte: { [FAKTORPFLICHT]: [h] } });
    return { geschrieben: false };
  }
}

/**
 * BE-2 A1: Nach dem Einlösen eines Wiederherstellungscodes (der Verbrauch steht schon in der Ablage): seine Stelle ins
 * Buch. Wirft nie. @param {any} store @param {string} accountId @param {{bindung: string, generation: number, sel: string}} k
 * @returns {Promise<{geschrieben: boolean}>}
 */
export async function whCodeVerbrauchVermerken(store, accountId, k) {
  const h = whCodeKennung(accountId, k);
  try {
    await fortschreiben(store, (b) => abschnittEintragen(b, WHVERBRAUCHT, [h], "wh-eingeloest") > 0);
    return { geschrieben: true };
  } catch {
    await nachtragAufnehmen(store, { abschnitte: { [WHVERBRAUCHT]: [h] } });
    return { geschrieben: false };
  }
}

/**
 * BE-1 Rest: Steht dieser Prüfwert des Kontos im Buch als abgelöst? Wirft, wenn das Buch nicht prüfbar ist
 * (fail-closed: der Aufrufer gewährt nichts). Nur nach einem richtigen Passwort fragen (keine Auskunft an Unbekannte).
 * @param {any} store @param {string} accountId @param {string} pruefwert
 */
export async function passwortAbgeloestImBuch(store, accountId, pruefwert, { ms = Date.now() } = {}) {
  const b = await kontobuchLesbar(store, ms);
  const h = passwortKennung(accountId, pruefwert);
  if (imAbschnitt(b, PASSWOERTER, h)) return true;
  /* BE-1 (Review W13): vorgemerkt und Frist verstrichen → abgelöst (Absturz zwischen Ablage und Buch). */
  return (await vormerkeOffen(store, b, PASSWOERTER)).some((v) => v.teil === h && ms - Date.parse(v.am) > VORMERK_FRIST_MS);
}

/**
 * BE-1 Rest: Nach einer Passwortänderung (der neue Prüfwert steht schon in der Ablage): den ABGELÖSTEN Prüfwert als
 * Kennung ins Buch. Wirft nie. Scheitert das Buch: Nachtrag (Ablage und Speicher), `geschrieben: false`
 * („Widerruf wirksam, Widerrufbuch nicht beschrieben“), /gesund warnt, der nächste Eintrag oder Start trägt nach.
 * @param {any} store @param {string} accountId @param {string} alterPruefwert
 * @returns {Promise<{geschrieben: boolean}>}
 */
export async function passwortAbloesungVermerken(store, accountId, alterPruefwert) {
  const h = passwortKennung(accountId, alterPruefwert);
  try {
    await fortschreiben(store, (b) => abschnittEintragen(b, PASSWOERTER, [h], "passwort-abgeloest") > 0);
    return { geschrieben: true };
  } catch {
    await nachtragAufnehmen(store, { abschnitte: { [PASSWOERTER]: [h] } });
    return { geschrieben: false };
  }
}

/** W13 (b): Befund der letzten Prüfung gegen die Buchsicherung (widerrufbuchsicherung.mjs, Start, /gesund, lazy). */
/** @type {{fehlend: number, fehler: (string|null), ms: number}|null} */
let zustandBefund = null;
/** Wie lange ein Befund gilt, bevor die Prüfung des Ablösebuchs ihn neu erhebt. */
export const ZUSTAND_BEFUND_MS = 5 * 60 * 1000;
/** @param {number} n @param {{fehler?: string|null, ms?: number}} [o] */
export function zustandRuecksprungSetzen(n, { fehler = null, ms = Date.now() } = {}) {
  zustandBefund = { fehlend: Number(n) > 0 ? Number(n) : 0, fehler: fehler || null, ms };
}
/** Ist ein Rücksprung des Zustands erkannt und noch nicht vereinigt? */
export const zustandRuecksprungErkannt = () => !!zustandBefund && zustandBefund.fehlend > 0;
/** Prüfung des Ablösebuchs eingeschaltet (nur genau `true`, wie zweifaktor.mjs)? */
const abloesebuchAn = (env = process.env) => env.CENTRIC_ABLOESEBUCH === "true";

/**
 * W13 (b), B1, B2: Darf das Ablösebuch als prüfbar gelten? Rücksprung erkannt → nein (immer). Mit
 * CENTRIC_ABLOESEBUCH=true zusätzlich: ohne CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS (Rücksprungprüfung wäre stumm aus),
 * ohne Kopie der letzten Buchsicherung oder mit nicht prüfbarer Kopie → nein (503, nie stilles Durchlassen).
 * Der Befund wird höchstens ZUSTAND_BEFUND_MS alt verwendet, sonst neu erhoben.
 * @param {number} ms
 */
async function zustandPruefbar(ms) {
  if (zustandRuecksprungErkannt()) throw new KontoWiderrufbuchFehler("Rücksprung des Zustands erkannt (widerrufbuch-vereinen).");
  if (!abloesebuchAn()) return;
  if (!(process.env.CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS || "").trim())
    throw new KontoWiderrufbuchFehler("CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS fehlt — Rücksprung des Zustands nicht prüfbar.");
  if (!zustandBefund || ms - zustandBefund.ms > ZUSTAND_BEFUND_MS || ms < zustandBefund.ms) {
    const { zustandRuecksprungPruefen } = await import("./widerrufbuchsicherung.mjs");
    await zustandRuecksprungPruefen();
  }
  if (zustandRuecksprungErkannt()) throw new KontoWiderrufbuchFehler("Rücksprung des Zustands erkannt (widerrufbuch-vereinen).");
  if (zustandBefund && zustandBefund.fehler) throw new KontoWiderrufbuchFehler(`Buchsicherung nicht prüfbar (${zustandBefund.fehler}).`);
}

/**
 * E7-1: Steht einer dieser Teile (Faktor oder Codesatz, zweifaktor.mjs) im Buch als abgelöst? Wirft, wenn das Buch
 * nicht prüfbar ist (fehlt, beschädigt, gehört nicht zur Ablage, Rücksprung des Zustands) — fail-closed.
 * @param {any} store @param {string[]} teile @param {{ms?: number}} [o]
 */
/**
 * W13 L-2: Jeder Leser des K-Buchs (Zugang, Faktorpflicht, Wiederherstellungscodes, Passwörter) prüft — wie das
 * Ablösebuch — erst den Zustand gegen die letzte Buchsicherung. Dunkel: nur mit CENTRIC_ABLOESEBUCH=true (die
 * Rücksprungprüfung ist Teil dieser Stufe); aus: wie bisher nur das Buch selbst.
 * @param {any} store @param {number} [ms]
 */
async function kontobuchLesbar(store, ms = Date.now(), zu = widerrufstandTorZu()) {
  if (zu) throw new KontoWiderrufbuchFehler(`${TOR_GRUND}.`);
  if (abloesebuchAn()) await zustandPruefbar(ms);
  return kontobuchGeprueft(store);
}

export async function abgeloestImBuch(store, teile, { ms = Date.now() } = {}) {
  await zustandPruefbar(ms);
  const b = await kontobuchGeprueft(store);
  const h = teile.map((t) => abloeseKennung(t));
  if (h.some((x) => imAbschnitt(b, ABGELOEST, x))) return true;
  /* W13 (a): vorgemerkt, nicht verworfen und die Frist verstrichen → abgelöst (Absturz zwischen Ablage und Buch). */
  const vm = await vormerkeOffen(store, b, ABGELOEST);
  if (vm.some((v) => h.includes(v.teil) && ms - Date.parse(v.am) > VORMERK_FRIST_MS)) return true;
  /* Zeigt die Ablage den NEUEN Faktor einer Vormerkung, gilt der alte als abgelöst — nachgetragen (ohne Wirkung auf
     diese Prüfung: geprüft wird gerade der neue). */
  const bestaetigt = vm.filter((v) => v.neu.some((x) => h.includes(x))).map((v) => v.teil);
  if (bestaetigt.length)
    fortschreiben(store, (bb) => abschnittEintragen(bb, ABGELOEST, bestaetigt, "vormerk-bestaetigt") > 0).catch(() => {});
  return false;
}

/* --------------------------------------------------------------------------
   W13 (a): zweiphasig — VOR dem Schreiben der Ablage vormerken, danach bestätigen (abloesungVermerken,
   passwortAbloesungVermerken). Eine Vormerkung trägt ihren Abschnitt (`abschnitt`, Vorgabe abgeloest), die Kennung des
   alten Teils (`teil`), die des neuen Zustands (`neu`, leer, wenn es keinen gibt) und den Zeitpunkt. Sie gilt als
   Ablösung, sobald die Ablage den neuen Zustand zeigt oder VORMERK_FRIST_MS verstrichen ist. Scheitert das Schreiben
   der Ablage, wird sie verworfen (eigener Abschnitt, nur anhängen — eine Vereinigung mit einer Sicherung belebt sie
   also nicht): Niemand wird ausgesperrt, weil die Ablage nicht schreibbar war. A1: Scheitert auch das Verwerfen (Platte
   voll), halten der Speicher und ein Nachtrag in der Ablage (KONTOBUCH_VERWURF) den Verwurf, bis er im Buch steht.
   -------------------------------------------------------------------------- */
export const VORGEMERKT = "vorgemerkt";
export const VERWORFEN = "verworfen";
export const KONTOBUCH_VERWURF = "kontowiderrufbuch:verwurf";
/** Länger als jedes Schreiben der Ablage unter der Sperre eines Faktors, kurz gegen ein Zurückspielen. */
export const VORMERK_FRIST_MS = 10 * 60 * 1000;
/** A1: Verwürfe, die noch nicht im Buch stehen. @type {Set<string>} */
const verwurfImSpeicher = new Set();

/** Verwürfe außerhalb des Buchs (Speicher und Nachtrag in der Ablage). Ein Lesefehler zählt nur den Speicher. */
async function verwurfNachtrag(store) {
  const aus = new Set(verwurfImSpeicher);
  try {
    const n = await store.get(KONTOBUCH_VERWURF, { type: "json" });
    if (Array.isArray(n)) for (const k of n) if (HEX64.test(String(k))) aus.add(String(k));
  } catch { /* der Speicher hält sie */ }
  return aus;
}

/**
 * Offene (nicht verworfene) Vormerkungen eines Abschnitts.
 * @returns {Promise<Array<{teil: string, neu: string[], am: string}>>}
 */
async function vormerkeOffen(store, b, abschnitt) {
  const v = istMap(b[VORGEMERKT]) ? b[VORGEMERKT] : {};
  if (!Object.keys(v).length) return [];
  const weg = istMap(b[VERWORFEN]) ? b[VERWORFEN] : {};
  const nachtrag = await verwurfNachtrag(store);
  if (nachtrag.size) verwurfNachholen(store).catch(() => {});
  return Object.entries(v).filter(([k, e]) => !Object.hasOwn(weg, k) && !nachtrag.has(k) && istMap(e)
    && (e.abschnitt || ABGELOEST) === abschnitt && HEX64.test(String(e.teil)) && Number.isFinite(Date.parse(String(e.am))))
    .map(([, e]) => ({ teil: e.teil, neu: Array.isArray(e.neu) ? e.neu.filter((x) => HEX64.test(String(x))) : [], am: e.am }));
}

const vormerkSchluessel = (marke, i) => (i ? createHash("sha256").update(`${marke}|${i}`).digest("hex") : marke);

/** Vormerken fertiger Kennungen in einem Abschnitt. Wirft nie; Marke oder null. */
async function kennungenVormerken(store, abschnitt, alt, neu, grund) {
  if (!alt.length) return null;
  const marke = randomBytes(32).toString("hex");
  const am = new Date().toISOString();
  try {
    await fortschreiben(store, (b) => {
      if (!istMap(b[VORGEMERKT])) b[VORGEMERKT] = {};
      alt.forEach((h, i) => {
        b[VORGEMERKT][vormerkSchluessel(marke, i)] = { am, grund: String(grund).slice(0, 40), teil: h, neu: [...neu],
          ...(abschnitt === ABGELOEST ? {} : { abschnitt }) };
      });
      return true;
    });
    return marke;
  } catch { return null; }
}

/**
 * Vormerken (unter der Sperre des Faktors, VOR dem Schreiben der Ablage). Wirft nie. Scheitert das Buch, gilt die
 * Bestätigung danach wie bisher (mit Nachtrag); die Marke ist dann null.
 * @param {any} store @param {string[]} teile @param {string[]} neu  Teile des neuen Zustands @param {string} grund
 * @returns {Promise<string|null>} Marke für vormerkVerwerfen
 */
export function abloesungVormerken(store, teile, neu, grund) {
  return kennungenVormerken(store, ABGELOEST, teile.map((t) => abloeseKennung(t)), neu.map((x) => abloeseKennung(x)), grund);
}

/**
 * BE-1 (Review W13): Passwortwechsel zweiphasig — der alte Prüfwert wird VOR dem Schreiben der Ablage vorgemerkt.
 * @param {any} store @param {string} accountId @param {string} alterPruefwert @param {string|null} neuerPruefwert
 * @returns {Promise<string|null>}
 */
export function passwortAbloesungVormerken(store, accountId, alterPruefwert, neuerPruefwert) {
  return kennungenVormerken(store, PASSWOERTER, [passwortKennung(accountId, alterPruefwert)],
    typeof neuerPruefwert === "string" && neuerPruefwert ? [passwortKennung(accountId, neuerPruefwert)] : [], "passwort-abgeloest");
}

/** Die Ablage wurde NICHT geschrieben: Vormerkung verwerfen. Wirft nie (A1: scheitert es, Speicher und Nachtrag). */
export async function vormerkVerwerfen(store, marke, zahl) {
  if (!marke) return;
  const keys = Array.from({ length: Math.max(1, zahl) }, (_, i) => vormerkSchluessel(marke, i));
  try { await fortschreiben(store, (b) => abschnittEintragen(b, VERWORFEN, keys, "ablage-gescheitert", undefined, true) > 0); }
  catch {
    for (const k of keys) verwurfImSpeicher.add(k);
    lage.nachtrag = true;
    try {
      const alt = await store.get(KONTOBUCH_VERWURF, { type: "json" }).catch(() => null);
      await store.setJSON(KONTOBUCH_VERWURF, [...new Set([...(Array.isArray(alt) ? alt : []), ...keys])]);
    } catch { /* der Speicher hält ihn */ }
  }
}

/** A1: offene Verwürfe ins Buch nachholen (bei jeder Prüfung mit Vormerkungen). */
async function verwurfNachholen(store) {
  const offen = [...(await verwurfNachtrag(store))];
  if (!offen.length) return;
  await fortschreiben(store, (b) => abschnittEintragen(b, VERWORFEN, offen, "ablage-gescheitert", undefined, true) > 0);
  for (const k of offen) verwurfImSpeicher.delete(k);
  await store.delete(KONTOBUCH_VERWURF).catch(() => {});
}

/**
 * E7-1: Nach dem Ablösen oder Widerrufen (die Ablage ist schon geschrieben): die Teile ins Buch. Wirft nie; scheitert
 * das Buch, hält der Nachtrag (Ablage und Speicher) sie fest und /gesund warnt.
 * @param {any} store @param {string[]} teile @param {string} grund
 * @returns {Promise<{geschrieben: boolean}>}
 */
export async function abloesungVermerken(store, teile, grund) {
  const h = teile.map((t) => abloeseKennung(t));
  try {
    await fortschreiben(store, (b) => abschnittEintragen(b, ABGELOEST, h, grund) > 0);
    return { geschrieben: true };
  } catch {
    await nachtragAufnehmen(store, { abschnitte: { [ABGELOEST]: h } });
    return { geschrieben: false };
  }
}

/**
 * Beim Serverstart: Stand feststellen, aus der Ablage einsammeln, das Buch in die Ablage nachziehen (Konten sperren,
 * Läufe anheben, Mitgliedschaften entziehen; BE-2 A1: fehlende Pflicht-Faktoren gesperrt, verbrauchte Codes vermerkt).
 * Wirft KontoWiderrufbuchFehler — dann gilt kein Konto-Zugang.
 * @param {any} store
 */
export async function kontobuchStart(store) {
  return vermerken(nacheinander(async () => {
    const verz = await verzeichnis();
    const b = structuredClone(await standJetzt(store));
    const a = await ablageStand(store);
    const eingesammelt = kontobuchEinsammeln(b, a);
    const geschrieben = eingesammelt ? await kontobuchSchreiben(verz, b) : b;
    widerrufstandBuchGeschrieben();
    const marke = await markeVon();
    zwischen = marke ? { marke, buch: geschrieben } : null;
    await nachtragAbraeumen(store, a);
    const n = kontobuchNormalisieren(geschrieben, a);
    /* Reihenfolge wie beim Entzug (accounts.mjs, statusSetzen): erst der Lauf, dann der Status.
       PB-41 (E-21): Jede Passwortentfernung mit Epochenerhöhung widerruft auch die Kalender-Feeds des Kontos
       (dynamischer Import vermeidet statischen Importzyklus mit accounts.mjs). */
    const passwortSet = new Set(n.passwortKonten);
    /** @type {string[]} */
    const passwortZurueckgesetzt = [];
    try {
      for (const x of n.konten) {
        await store.setJSON(x.schluessel, x.wert);
        if (passwortSet.has(x.wert.id) && !passwortZurueckgesetzt.includes(x.wert.id)) passwortZurueckgesetzt.push(x.wert.id);
      }
    } finally {
      if (passwortZurueckgesetzt.length) {
        try {
          const { accountFeedsBeiEpocheWiderrufen } = await import("./accounts.mjs");
          for (const accountId of passwortZurueckgesetzt) {
            await accountFeedsBeiEpocheWiderrufen(store, accountId, "kontobuch-passwort-abgeloest");
          }
        } catch {
          console.warn(JSON.stringify({
            ereignis: "kalender_feed_widerruf_fehler",
            anlass: "kontobuch-passwort-abgeloest",
            widerrufen: 0,
            fehler: passwortZurueckgesetzt.length,
          }));
        }
      }
    }
    for (const x of n.laeufe) await store.setJSON(x.schluessel, x.wert);
    for (const x of n.mitglieder) await store.setJSON(x.schluessel, x.wert);
    /* BE-2 A1: Faktoren (Platzhalter bzw. verbrauchte Codes) — kein Geheimnis wird zurückgelegt. */
    for (const x of n.faktoren) await store.setJSON(x.schluessel, x.wert);
    return { eingesammelt, konten: Object.keys(geschrieben.konten).length, mitglieder: Object.keys(geschrieben.mitglieder).length,
      nachgezogen: n.gesperrt + n.mitglieder.length, laeufe: n.laeufe.length, ...faktorZahlen(geschrieben, n.faktoren),
      ...passwortZahlen(geschrieben, n) };
  }), { schreibt: true });
}

/** BE-2 A1: Zahlen für Meldungen (Serverstart, Werkzeug) — nur Anzahlen, keine Kennungen. */
export function faktorZahlen(b, nachgezogen) {
  return { faktorpflicht: istMap(b[FAKTORPFLICHT]) ? Object.keys(b[FAKTORPFLICHT]).length : 0,
    whverbraucht: istMap(b[WHVERBRAUCHT]) ? Object.keys(b[WHVERBRAUCHT]).length : 0,
    faktorGesperrt: nachgezogen.filter((x) => x.wert && x.wert.ruecksprungSperre === true).length,
    whNachgezogen: nachgezogen.filter((x) => !(x.wert && x.wert.ruecksprungSperre === true)).length };
}

/** BE-1 Rest: Zahlen für Meldungen — nur Anzahlen, keine Kennungen. @param {any} b @param {{passwoerter: number}} n */
export function passwortZahlen(b, n) {
  return { passwoerterImBuch: istMap(b[PASSWOERTER]) ? Object.keys(b[PASSWOERTER]).length : 0,
    passwoerterZurueckgesetzt: n.passwoerter };
}

/** Nur für Prüfungen: Zwischenspeicher und Lage leeren. */
export function kontowiderrufbuchVergessen() {
  zwischen = null; lage.unklar = false; lage.nachtrag = false; imSpeicher.konten.clear(); imSpeicher.mitglieder.clear();
  for (const x of ABSCHNITTE) imSpeicher[x].clear();
  verwurfImSpeicher.clear();
}
