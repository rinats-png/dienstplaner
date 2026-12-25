/* ==========================================================================
   INTELLIGENCE F7B — UPLOAD- UND QUARANTÄNE-DIENST (WP-I27, dunkel: Vorgabe AUS, nicht verdrahtet)

   Der Dienst nimmt ein Dokument (PDF/PNG/JPEG) entgegen, hält es in Quarantäne und gibt es erst nach Schadsoftware-Prüfung
   UND ausdrücklicher Freigabe durch eine berechtigte Person weiter. Er liest keine Umgebung, kein Dateisystem, kein Netz, ruft
   weder ein Gateway noch einen Anbieter: die Auswertung des Inhalts (Schwärzung, Texterkennung, Modell) folgt NACH Betreiber-
   entscheidung (DSFA E-26, Anbieter/AVV E-25) in einem eigenen Schritt und ist hier nicht enthalten. Alles kommt von außen
   (speicher, scanner, schalter, uhr, audit) — eine Verdrahtung in server.mjs gibt es nicht.

   REGELN (jede ist durch einen Test belegt, der bei Abschwächung rot wird)
   U1  Schalter: nur `schalter() === true` öffnet den Dienst; sonst UPLOAD_AUS vor jeder Prüfung und jedem Zugriff.
   U2  Sitzung/Rolle serverseitig: nur leitung und planer (eigene Sitzung, kein Demo, keine Sicherungssitzung, kein Betreiber,
       kein Betriebsrat, keine Beschäftigten); sonst UPLOAD_ROLLE.
   U3  Mandantentrennung: Bestand und Betrieb stammen nur aus der Sitzung und sind Teil des Speicherschlüssels; ein fremdes oder
       unbekanntes Objekt ist von außen nicht zu unterscheiden (UPLOAD_NICHT_GEFUNDEN).
   U4  Grenzen: Typ nach Dateianfang, Größe, aktiver PDF-Inhalt (grenzen.mjs); Anzahl offener Dateien je Person, Dateien und Bytes je
       Betrieb. Der Dateiname wird nie gespeichert.
   U5  Zustandsautomat (quarantaene/zustand.mjs): neu → geprueft nur durch Scan "sauber" (fail-closed, scan.mjs); geprueft → freigegeben
       nur durch Freigabe; jede Rückkehr und jeder Sprung wird abgewiesen (UPLOAD_ZUSTAND).
   U6  Bindung an den Inhalt: der Scan hält den SHA-256 fest; bei Freigabe und Herausgabe muss der gespeicherte Inhalt dazu passen,
       sonst wird verworfen (inhalt_veraendert).
   U7  Löschen technisch erzwungen: Befall, nicht prüfbar (nach scanVersucheMax), Abbruch, Übernahme und Fristablauf löschen die Bytes
       sofort; nach Fristablauf liefert kein Weg mehr den Inhalt, auch wenn die Aufräumung noch nicht lief. Fristen höchstens 7 Tage.
   U8  Pflichtprotokoll ohne Personenbezug (Weißliste): Hochladen und Freigabe laufen nur, wenn ihr Ereignis aufgezeichnet wurde.
       Im Ereignis stehen Art, Rolle, Betrieb (12 Hex), Objektkennung, Zustand, Typ, Größe, Anlass — nie Name, Person, Inhalt.
   U9  Gleichzeitige Aufrufe zum selben Objekt laufen nacheinander (kein doppelter Übergang).
   ========================================================================== */
import { createHash, randomBytes } from "node:crypto";
import { dateiPruefen, UPLOAD_GRENZEN } from "./grenzen.mjs";
import { scanAusfuehrenMitBefund, scannerKonfiguriert, SCAN_CODES, sha256 } from "./scan.mjs";
import { bildMetadatenBereinigen } from "./metadaten.mjs";
import { schwaerzungsBoxenPruefen } from "./schwaerzung.mjs";
import { uebergangErlaubt, HAELT_INHALT } from "../quarantaene/zustand.mjs";
import { schluesselFuer, praefixFuer } from "../quarantaene/speicher.mjs";

export const UPLOAD_ROLLEN = Object.freeze(["leitung", "planer"]);
export const UPLOAD_CODES = Object.freeze(["UPLOAD_AUS", "UPLOAD_ROLLE", "UPLOAD_EINGABE", "UPLOAD_GROESSE", "UPLOAD_TYP", "UPLOAD_AKTIV",
  "UPLOAD_SEITEN", "UPLOAD_METADATEN", "SCANNER_NICHT_KONFIGURIERT", "SCHWAERZUNG_NICHT_KONFIGURIERT",
  "UPLOAD_LIMIT", "UPLOAD_NICHT_GEFUNDEN", "UPLOAD_ZUSTAND", "UPLOAD_AUDIT", "UPLOAD_INTERN"]);
export const AUDIT_ARTEN_F7B = Object.freeze(["f7b.hochgeladen", "f7b.geprueft", "f7b.freigegeben", "f7b.verworfen", "f7b.abgelehnt"]);

export class UploadFehler extends Error {
  /** @param {string} code */
  constructor(code) {
    super("Upload nicht möglich.");
    this.name = "UploadFehler";
    this.code = UPLOAD_CODES.includes(code) ? code : "UPLOAD_INTERN";
  }
}

const hex = (w) => createHash("sha256").update(JSON.stringify(w)).digest("hex");
const ID_MUSTER = /^[A-Za-z0-9_-]{16,64}$/;

/** Weißliste des Protokolls: nur diese Felder mit diesen Werten verlassen den Dienst. */
const AUDIT_FELDER = {
  art: (v) => AUDIT_ARTEN_F7B.includes(v),
  rolle: (v) => typeof v === "string" && /^[a-z]{3,20}$/.test(v),
  betrieb: (v) => typeof v === "string" && /^[0-9a-f]{12}$/.test(v),
  objekt: (v) => typeof v === "string" && ID_MUSTER.test(v),
  zustand: (v) => ["neu", "geprueft", "freigegeben", "verworfen"].includes(v),
  typ: (v) => ["pdf", "png", "jpeg", "csv", "xlsx"].includes(v),
  groesse: (v) => Number.isInteger(v) && v >= 0 && v <= UPLOAD_GRENZEN.bytesMax,
  anlass: (v) => typeof v === "string" && /^[a-z_]{1,32}$/.test(v),
  code: (v) => UPLOAD_CODES.includes(v),
};
const PFLICHT_ARTEN = new Set(["f7b.hochgeladen", "f7b.freigegeben"]);

/**
 * @param {{
 *   schalter?: () => unknown,            // nur true öffnet; Vorgabe: zu
 *   speicher: { lesen: Function, schreiben: Function, loeschen: Function, schluessel: Function },
 *   scanner?: { pruefe: Function } | null,   // fehlt: nichts wird je "geprueft" (fail-closed)
 *   schwaerzer?: { schwaerzen: Function } | null, // fehlt: nicht-leere Schwärzungsboxen werden fail-closed abgewiesen
 *   erlaubeLokalTabellen?: boolean,          // Vorgabe: false (CSV/XLSX nur im lokalen 0-€-Modus über tabellenPruefer)
 *   tabellenPruefer?: Function | null,       // injizierter Prüfer für CSV/XLSX bei erlaubeLokalTabellen === true
 *   audit?: (ereignis: Readonly<Record<string, unknown>>) => unknown,   // Senke; wirft sie bei Pflichtereignissen, geschieht nichts
 *   jetzt?: () => number, zufallId?: () => string,
 *   fristen?: { offenMs?: number, freigegebenMs?: number },
 *   grenzen?: Partial<typeof UPLOAD_GRENZEN>,
 * }} o
 */
export function erzeugeUploadDienst(o) {
  if (!o || !o.speicher || ["lesen", "schreiben", "loeschen", "schluessel"].some((f) => typeof o.speicher[f] !== "function")) throw new UploadFehler("UPLOAD_INTERN");
  const speicher = o.speicher;
  const scanner = o.scanner || null;
  const schwaerzer = o.schwaerzer || null;
  const erlaubeLokalTabellen = o.erlaubeLokalTabellen === true;
  const tabellenPruefer = typeof o.tabellenPruefer === "function" ? o.tabellenPruefer : null;
  const audit = typeof o.audit === "function" ? o.audit : () => {};
  const jetzt = o.jetzt || (() => Date.now());
  const zufallId = o.zufallId || (() => randomBytes(18).toString("base64url"));
  const g = Object.freeze({ ...UPLOAD_GRENZEN, ...(o.grenzen || {}) });
  if (!Number.isInteger(g.bytesMax) || g.bytesMax < 1 || !Number.isInteger(g.seitenMax) || g.seitenMax < 1) {
    throw new UploadFehler("UPLOAD_INTERN");
  }
  const schwaerzerKonfiguriert = (s) => !!s && typeof s.schwaerzen === "function";
  const frist = (v, vorgabe) => {
    const w = v === undefined ? vorgabe : v;
    if (!Number.isInteger(w) || w < 1 || w > UPLOAD_GRENZEN.fristMaxMs) throw new UploadFehler("UPLOAD_INTERN");   // U7: nie länger als 7 Tage
    return w;
  };
  const fristOffen = frist(o.fristen && o.fristen.offenMs, g.fristOffenVorgabeMs);
  const fristFreigegeben = frist(o.fristen && o.fristen.freigegebenMs, g.fristFreigegebenVorgabeMs);

  /** U9: je Objekt nacheinander */
  const ketten = new Map();
  async function nacheinander(schluessel, fn) {
    const vorher = ketten.get(schluessel) || Promise.resolve();
    const lauf = vorher.then(fn, fn);
    const ende = lauf.catch(() => {});
    ketten.set(schluessel, ende);
    ende.then(() => { if (ketten.get(schluessel) === ende) ketten.delete(schluessel); });
    return lauf;
  }

  function sitzungPruefen(s) {
    if (o.schalter === undefined || typeof o.schalter !== "function") throw new UploadFehler("UPLOAD_AUS");
    let an = false;
    try { an = o.schalter() === true; } catch { an = false; }
    if (!an) throw new UploadFehler("UPLOAD_AUS");
    if (!s || typeof s !== "object" || typeof s.bestand !== "string" || !s.bestand || typeof s.person !== "string" || !s.person
      || typeof s.rolle !== "string" || s.demo === true || s.nurSicherung === true || s.platzhalter === true || s.intelligence === true
      || !UPLOAD_ROLLEN.includes(s.rolle)) throw new UploadFehler("UPLOAD_ROLLE");
    const mandant = hex([s.bestand, String(s.betrieb ?? "")]).slice(0, 24);
    return { mandant, person: hex([s.bestand, String(s.betrieb ?? ""), s.person]).slice(0, 24), rolle: s.rolle, betrieb12: mandant.slice(0, 12) };
  }

  async function protokollieren(k, art, objekt, extra = {}) {
    const roh = { art, rolle: k.rolle, betrieb: k.betrieb12, objekt, ...extra };
    const ereignis = {};
    for (const [feld, pruefe] of Object.entries(AUDIT_FELDER)) if (Object.hasOwn(roh, feld) && pruefe(roh[feld])) ereignis[feld] = roh[feld];
    if (PFLICHT_ARTEN.has(art)) {
      if (!ereignis.art || !ereignis.objekt || !ereignis.betrieb || !ereignis.rolle) throw new UploadFehler("UPLOAD_AUDIT");
      try { await audit(Object.freeze(ereignis)); } catch { throw new UploadFehler("UPLOAD_AUDIT"); }
    } else {
      try { await audit(Object.freeze(ereignis)); } catch { /* ein Ausfall der Senke hält Löschen und Abweisen nie auf */ }
    }
  }

  const abgelaufen = (r) => !!r && HAELT_INHALT.includes(r.zustand) && jetzt() >= r.ablauf;

  /** Objekt des eigenen Betriebs oder UPLOAD_NICHT_GEFUNDEN (U3). */
  async function holen(k, id) {
    if (typeof id !== "string" || !ID_MUSTER.test(id)) throw new UploadFehler("UPLOAD_NICHT_GEFUNDEN");
    const r = await speicher.lesen(schluesselFuer(k.mandant, id));
    if (!r || r.mandant !== k.mandant || r.id !== id) throw new UploadFehler("UPLOAD_NICHT_GEFUNDEN");
    return r;
  }

  /** Löscht die Bytes sofort und setzt verworfen (U7). Der Eintrag ohne Inhalt bleibt als Nachweis bis zur Aufräumung. */
  async function verwerfenIntern(k, r, anlass) {
    if (r.zustand === "verworfen") return r;
    if (!uebergangErlaubt(r.zustand, "verworfen", anlass)) throw new UploadFehler("UPLOAD_ZUSTAND");
    const neu = { ...r, zustand: "verworfen", grund: anlass, bytes: null, ende: jetzt() };
    await speicher.schreiben(schluesselFuer(k.mandant, r.id), neu);
    await protokollieren(k, "f7b.verworfen", r.id, { zustand: "verworfen", typ: r.kurz, groesse: r.groesse, anlass });
    return neu;
  }

  /** Abgelaufenes Objekt: löschen und wie unbekannt behandeln. */
  async function fristPruefen(k, r) {
    if (!abgelaufen(r)) return r;
    await verwerfenIntern(k, r, "frist");
    throw new UploadFehler("UPLOAD_NICHT_GEFUNDEN");
  }

  const ansicht = (r) => Object.freeze({ id: r.id, zustand: r.zustand, typ: r.kurz, groesse: r.groesse, grund: r.grund ?? null,
    ablauf: r.zustand === "verworfen" ? null : r.ablauf });

  /** Zustand lesen ohne Inhalt. */
  async function lesen(sitzung, id) {
    const k = sitzungPruefen(sitzung);
    const r = await nacheinander(`${k.mandant}:${id}`, async () => fristPruefen(k, await holen(k, id)));
    return ansicht(r);
  }

  async function hochladen(sitzung, datei) {
    const k = sitzungPruefen(sitzung);
    /* Form und Schnappschuss vor allen asynchronen Zugriffen (Schutz gegen TOCTOU-Mutation am Aufrufer-Puffer). */
    if (!datei || typeof datei !== "object" || Array.isArray(datei)
      || Object.keys(datei).some((key) => key !== "mime" && key !== "bytes")
      || typeof datei.mime !== "string" || !(datei.bytes instanceof Uint8Array)) {
      await protokollieren(k, "f7b.abgelehnt", zufallId(), { code: "UPLOAD_EINGABE" });
      throw new UploadFehler("UPLOAD_EINGABE");
    }
    if (datei.bytes.length < 1 || datei.bytes.length > g.bytesMax) {
      await protokollieren(k, "f7b.abgelehnt", zufallId(), { code: "UPLOAD_GROESSE" });
      throw new UploadFehler("UPLOAD_GROESSE");
    }
    const bytes = Buffer.from(datei.bytes);
    const istTabelle = datei.mime === "text/csv"
      || datei.mime === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    const p = istTabelle && erlaubeLokalTabellen && tabellenPruefer
      ? tabellenPruefer({ mime: datei.mime, bytes }, g)
      : dateiPruefen({ mime: datei.mime, bytes }, g);
    if (!p || !p.ok) {
      const code = p && typeof p.code === "string" ? p.code : "UPLOAD_TYP";
      await protokollieren(k, "f7b.abgelehnt", zufallId(), { code });
      throw new UploadFehler(code);
    }
    /* Grenzen je Person und Betrieb — abgelaufene Objekte zählen nicht mit (zuvor aufräumen). */
    await aufraeumenFuer(k);
    const eigene = [];
    for (const s of await speicher.schluessel(praefixFuer(k.mandant))) { const r = await speicher.lesen(s); if (r && HAELT_INHALT.includes(r.zustand)) eigene.push(r); }
    const offenPerson = eigene.filter((r) => r.person === k.person && (r.zustand === "neu" || r.zustand === "geprueft")).length;
    const bytesSumme = eigene.reduce((a, r) => a + r.groesse, 0);
    if (offenPerson >= g.offenJePerson || eigene.length >= g.dateienJeBetrieb || bytesSumme + p.groesse > g.bytesJeBetrieb) {
      await protokollieren(k, "f7b.abgelehnt", zufallId(), { code: "UPLOAD_LIMIT" });
      throw new UploadFehler("UPLOAD_LIMIT");
    }
    const id = zufallId();
    if (!ID_MUSTER.test(id)) throw new UploadFehler("UPLOAD_INTERN");
    const jetztMs = jetzt();
    const r = { id, mandant: k.mandant, person: k.person, zustand: "neu", mime: p.mime, kurz: p.kurz, groesse: p.groesse, hash: sha256(bytes),
      angelegt: jetztMs, ablauf: jetztMs + fristOffen, scanVersuche: 0, grund: null, bytes };
    await protokollieren(k, "f7b.hochgeladen", id, { zustand: "neu", typ: p.kurz, groesse: p.groesse });   // U8: ohne Protokoll nichts gespeichert
    await speicher.schreiben(schluesselFuer(k.mandant, id), r);
    return ansicht(r);
  }

  /** Schadsoftware-Prüfung: neu → geprueft nur bei "sauber" (U5); Befall löscht sofort; ein Ausfall lässt das Objekt in `neu`. */
  async function pruefen(sitzung, id) {
    const k = sitzungPruefen(sitzung);
    return nacheinander(`${k.mandant}:${id}`, async () => {
      let r = await fristPruefen(k, await holen(k, id));
      if (r.zustand !== "neu") throw new UploadFehler("UPLOAD_ZUSTAND");
      if (!r.bytes || sha256(r.bytes) !== r.hash) return ansicht(await verwerfenIntern(k, r, "inhalt_veraendert"));
      const befund = await scanAusfuehrenMitBefund(scanner, r.bytes, { fristMs: g.scanFristMs });
      if (befund.urteil === "befall") return ansicht(await verwerfenIntern(k, r, "scan_befall"));
      if (befund.urteil !== "sauber") {
        if (befund.code === SCAN_CODES.NICHT_KONFIGURIERT) {
          await protokollieren(k, "f7b.abgelehnt", id, { zustand: r.zustand, typ: r.kurz, groesse: r.groesse, anlass: "scanner_fehlt", code: "SCANNER_NICHT_KONFIGURIERT" });
        }
        r = { ...r, scanVersuche: r.scanVersuche + 1 };
        if (r.scanVersuche >= g.scanVersucheMax) return ansicht(await verwerfenIntern(k, r, "scan_unmoeglich"));
        await speicher.schreiben(schluesselFuer(k.mandant, id), r);
        return ansicht(r);                                  // bleibt in `neu`: kein Weiterkommen ohne "sauber"
      }
      if (!uebergangErlaubt("neu", "geprueft", "scan_sauber")) throw new UploadFehler("UPLOAD_ZUSTAND");
      const neu = { ...r, zustand: "geprueft" };
      await speicher.schreiben(schluesselFuer(k.mandant, id), neu);
      await protokollieren(k, "f7b.geprueft", id, { zustand: "geprueft", typ: r.kurz, groesse: r.groesse, anlass: "scan_sauber" });
      return ansicht(neu);
    });
  }

  /** Freigabe durch eine berechtigte Person: geprueft → freigegeben (U5/U6/U8). */
  async function freigeben(sitzung, id) {
    const k = sitzungPruefen(sitzung);
    return nacheinander(`${k.mandant}:${id}`, async () => {
      const r = await fristPruefen(k, await holen(k, id));
      if (!uebergangErlaubt(r.zustand, "freigegeben", "freigabe")) throw new UploadFehler("UPLOAD_ZUSTAND");
      if (!r.bytes || sha256(r.bytes) !== r.hash) { await verwerfenIntern(k, r, "inhalt_veraendert"); throw new UploadFehler("UPLOAD_ZUSTAND"); }
      await protokollieren(k, "f7b.freigegeben", id, { zustand: "freigegeben", typ: r.kurz, groesse: r.groesse, anlass: "freigabe" });
      const neu = { ...r, zustand: "freigegeben", ablauf: Math.min(r.ablauf, jetzt() + fristFreigegeben) };
      await speicher.schreiben(schluesselFuer(k.mandant, id), neu);
      return ansicht(neu);
    });
  }

  /** Abbruch durch die Person: sofort gelöscht (Spezifikation F7B). */
  async function verwerfen(sitzung, id) {
    const k = sitzungPruefen(sitzung);
    return nacheinander(`${k.mandant}:${id}`, async () => ansicht(await verwerfenIntern(k, await holen(k, id), "abbruch")));
  }

  /** Nach bestätigter Übernahme des Auswertungsergebnisses: Original sofort löschen (E-16). */
  async function uebernommen(sitzung, id) {
    const k = sitzungPruefen(sitzung);
    return nacheinander(`${k.mandant}:${id}`, async () => {
      const r = await holen(k, id);
      if (r.zustand !== "freigegeben") throw new UploadFehler("UPLOAD_ZUSTAND");
      return ansicht(await verwerfenIntern(k, r, "uebernommen"));
    });
  }

  /**
   * Hand-off an die spätere Auswertung: nur ein freigegebenes, unverändertes, nicht abgelaufenes Objekt des eigenen Betriebs gibt
   * seine Bytes her. Die Auswertung selbst (Schwärzung, Anbieter) ist nicht Teil dieses Dienstes.
   */
  async function freigegebenenInhalt(sitzung, id) {
    const k = sitzungPruefen(sitzung);
    return nacheinander(`${k.mandant}:${id}`, async () => {
      const r = await fristPruefen(k, await holen(k, id));
      if (r.zustand !== "freigegeben") throw new UploadFehler("UPLOAD_ZUSTAND");
      if (!r.bytes || sha256(r.bytes) !== r.hash) { await verwerfenIntern(k, r, "inhalt_veraendert"); throw new UploadFehler("UPLOAD_ZUSTAND"); }
      return Object.freeze({ id, mime: r.mime, bytes: Buffer.from(r.bytes) });
    });
  }

  /**
   * Fail-closed Aufbereitung für die spätere Bild-Auswertung (Reihenfolge: Boxen prüfen → optional schwärzen → Metadaten bereinigen).
   * - PDF wird fail-closed abgewiesen (`UPLOAD_TYP`), da hier kein PDF-Metadaten-Entferner vorliegt.
   * - Nicht-leere Schwärzungsboxen ohne konfigurierten `schwaerzer`-Port werden fail-closed abgewiesen (`SCHWAERZUNG_NICHT_KONFIGURIERT`),
   *   damit nie ungeschwärzte Pixel als aufbereitet zurückgegeben werden.
   */
  async function bereinigtenInhalt(sitzung, id, { schwaerzungsBoxen = [] } = {}) {
    const k = sitzungPruefen(sitzung);
    return nacheinander(`${k.mandant}:${id}`, async () => {
      const r = await fristPruefen(k, await holen(k, id));
      if (r.zustand !== "freigegeben") throw new UploadFehler("UPLOAD_ZUSTAND");
      if (!r.bytes || sha256(r.bytes) !== r.hash) { await verwerfenIntern(k, r, "inhalt_veraendert"); throw new UploadFehler("UPLOAD_ZUSTAND"); }
      if (r.mime !== "image/jpeg" && r.mime !== "image/png") throw new UploadFehler("UPLOAD_TYP");
      const boxPruefung = schwaerzungsBoxenPruefen(schwaerzungsBoxen);
      if (!boxPruefung.ok) throw new UploadFehler("UPLOAD_EINGABE");
      let arbeitsBytes = Buffer.from(r.bytes);
      if (boxPruefung.anzahl > 0) {
        if (!schwaerzerKonfiguriert(schwaerzer)) throw new UploadFehler("SCHWAERZUNG_NICHT_KONFIGURIERT");
        let geschwaerzt;
        try { geschwaerzt = await schwaerzer.schwaerzen(Buffer.from(arbeitsBytes), boxPruefung.boxen); }
        catch { throw new UploadFehler("UPLOAD_METADATEN"); }
        if (!(geschwaerzt instanceof Uint8Array) || geschwaerzt.length < 1 || geschwaerzt.length > g.bytesMax) {
          throw new UploadFehler("UPLOAD_METADATEN");
        }
        arbeitsBytes = Buffer.from(geschwaerzt);
      }
      const bereinigt = bildMetadatenBereinigen(arbeitsBytes);
      if (!bereinigt.ok || bereinigt.format !== r.kurz) throw new UploadFehler("UPLOAD_METADATEN");
      const ausgabe = Buffer.from(bereinigt.bytes);
      return Object.freeze({
        id,
        mime: r.mime,
        bytes: ausgabe,
        sha256: sha256(ausgabe),
        entfernt: bereinigt.entfernt,
        entferntBytes: bereinigt.entferntBytes,
        schwaerzung: Object.freeze({
          anzahl: boxPruefung.anzahl,
          gesamtFlaeche: boxPruefung.gesamtFlaeche,
          angewandt: boxPruefung.anzahl > 0,
        }),
      });
    });
  }

  /** Betriebsstatus ohne Mandanten-, Datei- oder Geheimnisdaten (fail-closed). */
  function status() {
    let schalterAn = false;
    if (typeof o.schalter === "function") {
      try { schalterAn = o.schalter() === true; } catch { schalterAn = false; }
    }
    const hatScanner = scannerKonfiguriert(scanner);
    const hatSchwaerzer = schwaerzerKonfiguriert(schwaerzer);
    return Object.freeze({
      schalterAn,
      scannerKonfiguriert: hatScanner,
      scannerStatus: hatScanner ? "konfiguriert" : "SCANNER_NICHT_KONFIGURIERT",
      schwaerzerKonfiguriert: hatSchwaerzer,
      schwaerzerStatus: hatSchwaerzer ? "konfiguriert" : "SCHWAERZUNG_NICHT_KONFIGURIERT",
    });
  }

  /**
   * Authentifizierte Statusabfrage (Bundle-Q P3): prüft Rolle und Mandantensitzung, wirft bei
   * deaktiviertem Schalter aber nicht `UPLOAD_AUS`, damit UI/API den fail-closed Zustand lesen können.
   */
  function statusFuerSitzung(sitzung) {
    if (!sitzung || typeof sitzung !== "object" || typeof sitzung.bestand !== "string" || !sitzung.bestand
      || typeof sitzung.person !== "string" || !sitzung.person || typeof sitzung.rolle !== "string"
      || sitzung.demo === true || sitzung.nurSicherung === true || sitzung.platzhalter === true
      || sitzung.intelligence === true || !UPLOAD_ROLLEN.includes(sitzung.rolle)) {
      throw new UploadFehler("UPLOAD_ROLLE");
    }
    return status();
  }

  /** Löschzeitgeber: alles Abgelaufene des Betriebs löschen; verworfene Einträge nach der Frist ganz entfernen. */
  async function aufraeumenFuer(k) {
    let n = 0;
    for (const s of await speicher.schluessel(praefixFuer(k.mandant))) {
      const r = await speicher.lesen(s);
      if (!r) continue;
      if (abgelaufen(r)) { await verwerfenIntern(k, r, "frist"); n += 1; }
      else if (r.zustand === "verworfen" && jetzt() - (r.ende || 0) > g.fristMaxMs) await speicher.loeschen(s);
    }
    return n;
  }
  async function aufraeumen(sitzung) { const k = sitzungPruefen(sitzung); return aufraeumenFuer(k); }

  return Object.freeze({ hochladen, pruefen, freigeben, verwerfen, uebernommen, lesen, freigegebenenInhalt, bereinigtenInhalt, aufraeumen, status, statusFuerSitzung });
}
