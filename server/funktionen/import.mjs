/* ==========================================================================
   IMPORT — /api/import (IMP-3)

   Vier Schritte, je eine Unterroute (alle POST, alle mit Sitzung):

     /api/import/upload      Datei annehmen (Rumpf = Datei, application/octet-stream),
                             Parser aus IMP-2 aufrufen, Ergebnis als Vorgang halten.
     /api/import/analyse     Spalten, Zuordnung, Dubletten, Konflikte.
     /api/import/vorschau    Entscheidungen je Datensatz → Plan: betroffene
                             Datensätze, neue Einheiten, Zeitraum; Bestätigungscode.
     /api/import/uebernahme  Nur mit dem Bestätigungscode der letzten Vorschau.
                             Ganz oder gar nicht (lib/import/uebernahme.mjs).
     /api/import/verwerfen   Vorgang sofort löschen.

   Registrierung: Die Pfade stehen unten in `config.path` — server.mjs lädt
   jede Datei aus server/funktionen/ selbst (genaue Pfade vor dem Präfix
   „/api/*" von daten.mjs). `config.rumpfMaxJeWeg` hebt die Rumpfgrenze nur für
   /api/import/upload auf 10 MB (Dateigrenze aus IMPORT-VERTRAG.md §3); analyse, vorschau, uebernahme und
   verwerfen (JSON) bleiben bei 2 MB. server.mjs liest den Rumpf vor jeder Anmeldeprüfung — die Grenze
   je Weg begrenzt also, was ein Unangemeldeter pro Anfrage in den Speicher laden kann.

   Rollen: Import nur mit staff.edit UND vollem Schreibumfang (Leitung, Planung);
   Betreiber und die alte Rückfallrolle „kunde" nie (Review-Auflage). Neue Einheiten/Standorte/Qualifikationen zusätzlich nur mit org.edit (Leitung).
   Schichtverantwortung, Beschäftigte, Betriebsrat, Betreiber: 403.
   Der Betrieb kommt ausschließlich aus der Sitzung (eigenerMandant); ein
   Vorgang eines anderen Betriebs, Raums oder einer anderen Person ist „nicht
   gefunden" (404), ohne weitere Auskunft.

   Datenschutz: Die Datei wird nur im Speicher gelesen und nach dem Parsen
   verworfen; gespeichert wird nur ihr Hashwert (Wiederholschutz). Keine Zeile
   des Protokolls enthält Dateiname, Zellinhalt, Name oder E-Mail — nur
   Zahlen, Codes und die Person-Id der handelnden Person. Fehlermeldungen
   nennen Felder, keine Werte, und nie einen Stacktrace.
   ========================================================================== */

import { createHash } from "node:crypto";
import { getStore } from "../lib/ablage.mjs";
import { importAn, planmusterAn } from "../lib/schalter.mjs";
import { bremse, kennung, herkunft, herkunftErlaubt, zuVielAntwort, protokoll } from "../lib/schutz.mjs";
import { bestandLesenStreng, voruebergehend } from "../lib/bestand.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { sitzungsRaumTor, loeschbuchAn } from "../lib/loeschbuch.mjs";
import { rollenSitzungOhneFaktor } from "../lib/betreiber-zweifaktor.mjs";
import { eigenerMandant, wirksameRolle, darf } from "../lib/rechte.mjs";
/* W5: eine Regel mit der Oberfläche (Knopf „Importieren“) — deckungsgleich mit Matrix und Schreibumfang (import-recht-w5.test.js). */
import { importRolleErlaubt, schichtImportRolleErlaubt } from "../lib/import-recht.mjs";
import { heuteBerlin } from "../lib/zeiterfassung.mjs";
import { parseDatei, STANDARD_GRENZEN } from "../lib/import/parser.mjs";
import { analysieren, planen, datumAnzeige, FUNKTION_VORGABE, vorgabeWochenstunden } from "../lib/import/personen.mjs";
import { besitzAus, vorgangAnlegen, vorgangFuellen, vorgangHolen, vorgangEntfernen, alsUebernommen, FRISTEN,
  parserPlatzBelegen, _pruefhaken as _importPruefhaken } from "../lib/import/vorgaenge.mjs";
import { uebernehmen, erledigteAufraeumen } from "../lib/import/uebernahme.mjs";
import { schichtVorschauMitSpeicher, blaetterErkennen, zeilenGekuerzt, HINWEIS_ZEITRAUM, HINWEIS_GEPRUEFT } from "../lib/import/schichtvorschau.mjs";
import { planhistorieAnalysieren, HINWEIS_PLANMUSTER } from "../lib/import/planmuster.mjs";
import { schichtPruefungImFaden } from "../lib/import/schichtpruefung-faden.mjs";
import { altplanVollAnalyse, schichtPlanen, schichtUebernehmen, schichtOptimierenVorschlag, betriebHash, zeitraumGueltig } from "../lib/import/schichtuebernahme.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import { leseAnteil, LESEN_BELEGT } from "../lib/lesegrenze.mjs";
import { merkmalAus, sitzungBeenden } from "../lib/sitzungen.mjs";

const laden = () => getStore({ name: "centric", consistency: "strong" });
const ARTEN = ["personal", "schichtzyklus"];
/** IMP-7: die Art `planhistorie` (nur Analyse) gibt es nur bei eingeschaltetem CENTRIC_IMPORT_PLANMUSTER. */
const artenAktiv = () => (planmusterAn() ? [...ARTEN, "planhistorie"] : ARTEN);
const AKTIONEN_IMPORT = ["analysieren", "entwurfUebernehmen", "optimieren"];
const JSON_MAX = 2 * 1024 * 1024;
/** Nur Anzeige: Stammt die Datei aus dem Datumssystem 1904, hat der Parser die Werte bereits umgerechnet. */
const datumHinweis = (v) => v.datumssystemQuelle === "1904" ? { datumHinweis: "Datei im System 1904, Werte umgerechnet" } : {};

const antwort = (daten, status = 200) => new Response(JSON.stringify(daten), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
const fehlerAntwort = (status, code, fehler, mehr = {}) => antwort({ fehler, code, ...mehr }, status);
const NICHT_GEFUNDEN = () => fehlerAntwort(404, "NICHT_GEFUNDEN", "Importvorgang nicht gefunden.");
/** Antwort auf einen Fehlschlag der arbeitszeitrechtlichen Prüfung im Faden (schichtpruefung-faden.mjs). Kein Teilergebnis. */
const PRUEF_FEHLER = {
  PRUEFUNG_ZEITLIMIT: [422, "Die arbeitszeitrechtliche Prüfung hat zu lange gedauert. Bitte den Prüfzeitraum verkürzen oder die Datei teilen. Es wurde nichts übernommen."],
  PRUEFUNG_SPEICHERLIMIT: [422, "Die arbeitszeitrechtliche Prüfung braucht zu viel Speicher. Bitte den Prüfzeitraum verkürzen oder die Datei teilen. Es wurde nichts übernommen."],
  PRUEFUNG_SPEICHER_UNWIRKSAM: [503, "Die arbeitszeitrechtliche Prüfung ist gerade nicht verfügbar. Es wurde nichts übernommen."],
  PRUEFUNG_FEHLGESCHLAGEN: [500, "Die arbeitszeitrechtliche Prüfung ist fehlgeschlagen. Es wurde nichts übernommen."],
};
const parserBelegt = (fehler) => new Response(JSON.stringify({ fehler, code: "ZU_VIEL_GLEICHZEITIG" }), { status: 503,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "retry-after": "5", "x-content-type-options": "nosniff" } });

/** Kennzeichen von jsonLesen: Rumpf gültig, aber zu tief verschachtelt (Antwort 400 mit zuTiefRumpf). */
const ZU_TIEF = Symbol("zu tief");

async function jsonLesen(req) {
  if (Number(req.headers.get("content-length") || 0) > JSON_MAX) return null;
  let t;
  try { t = await req.text(); } catch { return null; }
  if (t.length > JSON_MAX) return null;
  let d;
  try { d = JSON.parse(t || "{}"); } catch { return null; }
  if (!d || typeof d !== "object" || Array.isArray(d)) return null;
  /* WP-19.5 Nachtrag (Review #505 A1): vor eingabeHash (JSON.stringify der Zuordnung) und jeder anderen Verwendung. */
  return zuTief(d) ? ZU_TIEF : d;
}

/** Nur eigene Schlüssel mit erlaubten Werten übernehmen (keine Prototyp-Spielereien, keine Fremdwerte). */
function auswahlBereinigt(roh, erlaubt) {
  const aus = Object.create(null);
  if (!roh || typeof roh !== "object" || Array.isArray(roh)) return aus;
  for (const k of Object.keys(roh)) if (/^[1-9][0-9]{0,5}$/.test(k) && erlaubt(roh[k])) aus[k] = roh[k];
  return aus;
}

/** Sammelwahl nur für dieselbe Person mit unverändertem Namen und exakter Nummer.
 * Hinweise, Klärfälle und doppelte Ziele bleiben ausdrücklich in der Einzelprüfung. */
function eindeutigePersonalTreffer(mandant, datensaetze) {
  const personen = new Map();
  for (const p of Array.isArray(mandant.personen) ? mandant.personen : []) {
    if (p?.id == null) continue;
    const id = String(p.id);
    personen.set(id, personen.has(id) ? null : p);
  }
  const ziele = new Set();
  const mehrfach = new Set();
  for (const d of datensaetze) {
    if (d.dublette?.art !== "personalnummer") continue;
    const id = d.dublette.personId;
    if (ziele.has(id)) mehrfach.add(id);
    ziele.add(id);
  }
  const treffer = new Map();
  for (const d of datensaetze) {
    if (d.dublette?.art !== "personalnummer" || mehrfach.has(d.dublette.personId) || d.nummerKonflikt
      || d.hinweise.length || d.fehler.length || d.konflikte.length || !d.erlaubt.includes("aktualisieren")) continue;
    const p = personen.get(d.dublette.personId);
    if (p && ["personalnummer", "vorname", "nachname"].every((feld) =>
      d.werte[feld] && String(p[feld] ?? "").trim().normalize("NFC") === d.werte[feld].normalize("NFC"))) {
      treffer.set(d.datensatz, d.dublette.personId);
    }
  }
  return treffer;
}

function vorschauAus(plan, analyse, mandant) {
  const nach = new Map(analyse.datensaetze.map((d) => [d.datensatz, d]));
  return {
    neu: plan.neu.map((n) => ({ datensatz: n.datensatz, nachname: n.werte.nachname, vorname: n.werte.vorname,
      personalnummer: n.werte.personalnummer || null, einheit: n.werte.einheit, eintritt: n.werte.eintritt,
      /* Freigabe Betreiber: die Vorschau zeigt genau das Datum, das gespeichert wird (bereits umgerechnet); leer → „nicht angegeben". */
      eintrittAnzeige: datumAnzeige(n.werte.eintritt),
      /* ANW-T03-3: Funktion und Stunden, wie sie gespeichert werden; „Vorgabe“ = in der Datei nicht angegeben. */
      funktion: n.werte.funktion || FUNKTION_VORGABE, funktionVorgabe: !n.werte.funktion,
      wochenstunden: n.werte.wochenstunden ?? vorgabeWochenstunden(mandant), wochenstundenVorgabe: n.werte.wochenstunden === null || n.werte.wochenstunden === undefined,
      neueEinheit: !n.einheitId, qualifikationen: (nach.get(n.datensatz) || {}).qualifikationenAnzeige || [], hinweise: (nach.get(n.datensatz) || {}).hinweise || [] })),
    aktualisieren: plan.aktualisieren.map((a) => ({ datensatz: a.datensatz, personId: a.personId, aenderungen: a.aenderungen })),
    uebersprungen: plan.uebersprungen, offen: plan.offen,
    neueEinheiten: plan.neueEinheiten, neueStandorte: plan.neueStandorte, neueQualifikationen: plan.neueQualifikationen || [],
    zeitraum: plan.zeitraum, zyklen: plan.zyklen,
  };
}

const ERSTES_BLATT = (blaetter) => Math.max(0, blaetter.findIndex((b) => Array.isArray(b.zeilen) && b.zeilen.length > 0));

/* Schalter CENTRIC_IMPORT_AKTIV (server/lib/schalter.mjs), Vorgabe aus: Dann gibt es den Weg nicht (404) — vor
   Methode, Herkunft, Sitzung und Rumpf. server.mjs prüft denselben Schalter (`config.aktiv`) schon vor dem Einlesen. */
const AUS = () => antwort({ fehler: "Gibt es nicht." }, 404);

/* Lesezugriffe begrenzen (lib/lesegrenze.mjs): Der Anteil gilt bis zur fertigen Antwort. */
export default async (req) => {
  const anteil = leseAnteil(laden());
  try { return await behandeln(req, anteil); }
  finally { anteil.frei(); }
};

async function behandeln(req, anteil) {
  if (!importAn()) return AUS();
  const url = new URL(req.url);
  const schritt = url.pathname.replace(/^\/api\/import\//, "");
  if (req.method !== "POST") return new Response(null, { status: 405, headers: { allow: "POST" } });
  if (!herkunftErlaubt(req)) return fehlerAntwort(403, "HERKUNFT", "Diese Anfrage kommt nicht von der Anwendung.");
  const store = laden();
  let k = kennung(req, null);
  let wer = { weg: `import/${schritt}`, verfahren: req.method, herkunft: herkunft(req) };
  try {
    /* -------------------- Sitzung, Rolle, eigener Betrieb -------------------- */
    let gelesen;
    const lesen = async (sx) => {
      await anteil.belegen(sx.bestand, { schreibend: schritt === "uebernahme", sitzung: createHash("sha256").update(merkmalAus(req) || "").digest("hex").slice(0, 32),
        betrieb: `${sx.bestand}|${String(sx.mandantId ?? sx.betrieb ?? "")}` });
      return (gelesen = await bestandLesenStreng(store, sx.bestand));
    };
    const lese = await arbeitssitzungLesen(req, { store, bestandLader: lesen });
    if (!lese.sitzung) return fehlerAntwort(401, "NICHT_ANGEMELDET", "Nicht angemeldet.");
    /* BE-E7b: Löschbuch-Freigabe des Raums vor dem Lesen und vor jedem Schreiben der Übernahme (Schalter aus: null). */
    const tor = await sitzungsRaumTor(store, lese.sitzung);
    if (tor) return tor;
    const s0 = lese.sitzung;
    /* Opus-Review A3: Hat das Tor geprüft (Schalter an, Raum der Sitzung), gilt nicht der Bestand, den der Lader VOR dem Tor gelesen hat:
       Wendete ein anderer Aufruf dazwischen Löschungen an, wäre er veraltet. Neu lesen (die Lesegrenze ist schon belegt). */
    if (gelesen !== undefined && s0.rolle !== "betreiber" && loeschbuchAn()) gelesen = await bestandLesenStreng(store, s0.bestand);
    if (gelesen === undefined) await lesen(s0);
    const bestand = gelesen && gelesen.bestand;
    const s = s0.rolle === "betreiber" || s0.person === null || s0.person === undefined ? s0 : { ...s0, rolle: wirksameRolle(s0, bestand) };
    k = kennung(req, s);
    const eigener = bestand && s.rolle !== "betreiber" ? eigenerMandant(bestand, s) : null;
    wer = { ...wer, rolle: s.rolle, person: s.person ?? null, mandantId: eigener ? eigener.id : null };
    /* AU-2 (Audit 15.12.2026): Unter CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT trägt eine Sitzung ohne bestandenen zweiten Faktor keine
       Rechte einer Rolle mit Faktor — auch nicht, wenn die Person erst nach der Anmeldung dazu wurde (wie daten.mjs, einladung.mjs,
       zustellung.mjs): Sitzung beenden, 401 „neu-anmelden“. Geprüft gegen die wirksame Rolle, vor der Rechteprüfung des Imports. */
    if (s.rolle !== "betreiber" && rollenSitzungOhneFaktor(s0, s.rolle)) {
      await sitzungBeenden(merkmalAus(req));
      await protokoll("zweifaktor", k, "abgewiesen", "Pflicht: Sitzung ohne zweiten Faktor beendet (Import)", wer);
      return fehlerAntwort(401, "ZWEITER_FAKTOR", "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", { zweifaktor: "neu-anmelden" });
    }
    /* Auflage (IMP-3-Review): Betreiber und die alte Rückfallrolle „kunde" (Zugang ohne Person/Rolle) importieren nie —
       Personaldaten gehören dem Betrieb und werden nur von Leitung und Planung übernommen. Auch ein Leitungs- oder
       Planungszugang OHNE Person (Altbetrieb) darf das: kein Rechtegewinn, derselbe Zugang schreibt Personal ohnehin über
       PUT /api/bestand (AU-3, V-1; pruefungen/au3-rollen-matrix.test.js). */
    if (s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true) {
      await protokoll("import", k, "abgewiesen", "Sonderzugang ohne Importrecht", wer);
      return fehlerAntwort(403, "KEINE_BERECHTIGUNG", "Den Import dürfen nur Leitung und Planung verwenden.");
    }
    if (!importRolleErlaubt(s.rolle)) {
      await protokoll("import", k, "abgewiesen", "Rolle ohne Importrecht", wer);
      return fehlerAntwort(403, "KEINE_BERECHTIGUNG", "Den Import dürfen nur Leitung und Planung verwenden.");
    }
    if (!eigener || eigener.id === undefined || eigener.id === null) return NICHT_GEFUNDEN();
    const besitz = besitzAus(s, eigener.id);
    const orgEdit = darf(s.rolle, "org.edit");
    const heute = heuteBerlin();

    /* ------------------------------- Upload -------------------------------- */
    if (schritt === "upload") {
      const art = url.searchParams.get("art") || "personal";
      if (!artenAktiv().includes(art)) return fehlerAntwort(400, "ART_UNBEKANNT", "Diese Importart gibt es nicht.");
      const typ = String(req.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
      if (typ !== "application/octet-stream")
        return fehlerAntwort(415, "FORMAT_DER_ANFRAGE", "Die Datei muss als application/octet-stream gesendet werden.");
      if (Number(req.headers.get("content-length") || 0) > STANDARD_GRENZEN.dateiBytes)
        return fehlerAntwort(413, "DATEI_ZU_GROSS", "Die Datei ist zu groß (erlaubt sind höchstens 10 MB).");
      const b = await bremse("schreiben", k);
      if (!b.frei) return zuVielAntwort(b.wartet);
      /* Auflage 3 (IMP-3-Review): Die Vorgangsgrenze (3 je Raum, 20 gesamt) gilt VOR dem Lesen des Rumpfs und
         dem Parsen, nicht danach. Der Platz wird jetzt belegt und bei jedem Fehlschlag wieder freigegeben. */
      const platz = vorgangAnlegen(besitz, { art, dateiHash: null, format: null, blaetter: null,
        zeilen: null, zuordnung: null, analyse: null, plan: null });
      if (!platz.ok)
        return fehlerAntwort(429, platz.code, "Gerade laufen zu viele Importe. Bitte einen offenen Import abschließen oder später erneut versuchen.");
      const vorgangPlatz = platz.vorgang;
      /* Delta-Review 4a: höchstens ein Parser je Raum (vorgaenge.mjs), zusätzlich zur prozessweiten Grenze. Geprüft vor
         dem Lesen des Rumpfs; ein überzähliger Upload desselben Raums wird sofort mit 503 abgewiesen. */
      const raumPlatz = parserPlatzBelegen(besitz.raum);
      if (!raumPlatz) {
        vorgangEntfernen(vorgangPlatz.id);
        await protokoll("import", k, "abgewiesen", "Datei: Parser des Raums belegt", wer);
        return parserBelegt("Für diesen Betrieb wird gerade schon eine Datei gelesen. Bitte in einigen Sekunden noch einmal versuchen.");
      }
      /* Ab hier braucht der Upload den Bestand nicht mehr: Der Parser rechnet im eigenen Faden, der Anteil wird frei. */
      anteil.frei();
      let erg, dateiHash;
      try {
        if (_importPruefhaken.vorParser) await _importPruefhaken.vorParser({ raum: besitz.raum });
        let buffer = new Uint8Array(await req.arrayBuffer());
        let name = "";
        try { name = decodeURIComponent(String(req.headers.get("x-dateiname") || "")).slice(0, 255); } catch { name = ""; }
        /* Grenzen: immer die Standardgrenzen des Vertrags (10 MB / 100 MB / 20.000 Zeilen / 200 Spalten / 20 Blätter),
           nie Werte aus der Anfrage. Gleichzeitige Parser-Worker sind global begrenzt (parser.mjs). */
        erg = await parseDatei({ buffer, name });
        dateiHash = createHash("sha256").update(buffer).digest("hex");
        buffer = null;   // Die Datei wird nicht über die Verarbeitung hinaus gehalten.
        name = "";
      } catch (e) { vorgangEntfernen(vorgangPlatz.id); throw e; } finally { raumPlatz(); }
      if (!erg.ok) {
        vorgangEntfernen(vorgangPlatz.id);
        if (erg.code === "ZU_VIEL_GLEICHZEITIG") {
          await protokoll("import", k, "abgewiesen", "Datei: Parser ausgelastet", wer);
          return parserBelegt(erg.nachricht);
        }
        await protokoll("import", k, "abgewiesen", `Datei: ${erg.code}`, wer);
        return fehlerAntwort(erg.code === "DATEI_ZU_GROSS" ? 413 : 422, erg.code, erg.nachricht);
      }
      /* Datum nur über den Parser: IMP-2 liefert die Werte bereits im System 1900. `datumssystemQuelle` (nur bei 1904)
         dient allein der Anzeige; umgerechnet wird hier nichts. */
      const angelegt = { vorgang: vorgangFuellen(vorgangPlatz, { dateiHash, format: erg.format, blaetter: erg.blaetter,
        datumssystemQuelle: erg.datumssystemQuelle === "1904" ? "1904" : null }) };
      void erledigteAufraeumen(store, besitz.raum);
      const zeilen = erg.blaetter.reduce((a, bl) => a + Math.max(0, bl.zeilen.length - 1), 0);
      await protokoll("import", k, "hochgeladen", `Format ${erg.format} · ${erg.blaetter.length} Blätter · ${zeilen} Datenzeilen`, wer);
      return antwort({ vorgang: angelegt.vorgang.id, art, format: erg.format,
        blaetter: erg.blaetter.map((bl, i) => ({ index: i, name: bl.name, datenzeilen: Math.max(0, bl.zeilen.length - 1),
          spalten: bl.zeilen.length ? bl.zeilen[0].length : 0 })),
        vorgabeBlatt: ERSTES_BLATT(erg.blaetter),
        hinweise: (erg.hinweise || []).map((h) => ({ code: h.code, nachricht: h.nachricht, blatt: h.blatt, anzahl: h.anzahl })),
        gueltigBis: new Date(Date.now() + FRISTEN.hoechstMs).toISOString(), inaktivMinuten: FRISTEN.inaktivMs / 60000 }, 201);
    }

    const rumpf = await jsonLesen(req);
    if (rumpf === ZU_TIEF) return antwort({ ...zuTiefRumpf(), code: "RUMPF_ZU_TIEF" }, 400);
    if (!rumpf) return fehlerAntwort(400, "RUMPF_UNGUELTIG", "Die Anfrage ist ungültig.");
    const aktion = rumpf.aktion === undefined || rumpf.aktion === null ? null : rumpf.aktion;
    if (aktion !== null && (typeof aktion !== "string" || !AKTIONEN_IMPORT.includes(aktion)))
      return fehlerAntwort(400, "RUMPF_UNGUELTIG", "Unbekannte Aktion.");
    const planRevision = rumpf.planRevision === undefined || rumpf.planRevision === null ? null : rumpf.planRevision;
    if (planRevision !== null && (typeof planRevision !== "string" || !planRevision.trim()))
      return fehlerAntwort(400, "RUMPF_UNGUELTIG", "Ungültige Planrevision.");
    const v = vorgangHolen(rumpf.vorgang, besitz);
    if (!v) return NICHT_GEFUNDEN();

    /* ------------------------------ Verwerfen ------------------------------ */
    if (schritt === "verwerfen") {
      vorgangEntfernen(v.id);
      await protokoll("import", k, "verworfen", "Vorgang verworfen", wer);
      return antwort({ ok: true });
    }

    if (v.zustand === "uebernommen")
      return fehlerAntwort(409, "BEREITS_UEBERNOMMEN", "Dieser Import wurde bereits übernommen.", { ergebnis: v.ergebnis });
    /* Nach verlorener Antwort hat die bereits abgeschlossene Übernahme Vorrang vor ihrer eigenen Revisionsänderung. */
    if (planRevision !== null && (schritt === "vorschau" || schritt === "uebernahme")
      && (!gelesen || gelesen.stand === null || gelesen.stand === undefined || String(planRevision) !== String(gelesen.stand))) {
      return fehlerAntwort(409, "VORSCHAU_VERALTET", "Der Planstand hat sich seit dem letzten Lesen geändert. Bitte die Vorschau neu erstellen. Es wurde nichts geändert.");
    }
    /* Delta-Review 3a: Solange die Übernahme läuft, ändert keine Analyse oder Vorschau (zweiter Tab, Doppelklick)
       den Vorgang — sonst könnte unter der bestätigten Vorschau ein anderer Plan geschrieben werden. */
    if (v.laeuft && (schritt === "analyse" || schritt === "vorschau"))
      return fehlerAntwort(409, "UEBERNAHME_LAEUFT", "Für diesen Import läuft gerade die Übernahme. Bitte deren Ergebnis abwarten.");

    /* ------------------------------- Analyse ------------------------------- */
    if (schritt === "analyse") {
      if (aktion !== null && aktion !== "analysieren")
        return fehlerAntwort(400, "RUMPF_UNGUELTIG", "Diese Aktion ist in der Analyse nicht zulässig.");
      const blatt = rumpf.blatt === undefined ? ERSTES_BLATT(v.blaetter) : rumpf.blatt;
      if (!Number.isInteger(blatt) || blatt < 0 || blatt >= v.blaetter.length) return fehlerAntwort(422, "BLATT_UNGUELTIG", "Dieses Tabellenblatt gibt es nicht.");
      const zeilen = v.blaetter[blatt].zeilen;
      if (v.art === "planhistorie") {
        /* IMP-7: nur Analyse wiederkehrender Muster (lesend; planmuster.mjs). Nichts wird gespeichert oder übernommen. */
        if (!planmusterAn()) return NICHT_GEFUNDEN();
        const br = await bremse("schreiben", k);
        if (!br.frei) return zuVielAntwort(br.wartet);
        const pm = planhistorieAnalysieren({ zeilen, zuordnung: rumpf.zuordnung, mandant: eigener, heute });
        if (!pm.ok) return fehlerAntwort(422, pm.code, pm.nachricht);
        v.zeilen = zeilen; v.zuordnung = pm.zuordnung; v.analyse = { art: v.art }; v.plan = null;
        if (pm.ergebnis) await protokoll("import", k, "analysiert", `Planhistorie: ${pm.ergebnis.zaehler.personen} Personen · ${pm.ergebnis.zaehler.mitMuster} mit Muster · ${pm.ergebnis.zaehler.tageAusgewertet} Tage`, wer);
        return antwort({ art: v.art, unterstuetzt: true, nurAnalyse: true, hinweis: HINWEIS_PLANMUSTER, blatt, spalten: pm.spalten,
          zuordnung: pm.zuordnung, fehlendePflicht: pm.fehlendePflicht, ...(pm.ergebnis || {}) });
      }
      if (v.art === "schichtzyklus") {
        /* IMP-6: Schichtmodelle, nur Analyse und Vorschau (lesend, nichts wird geschrieben; schichtvorschau.mjs). Modelltabelle:
           das gewählte Blatt, sonst das erste Blatt mit Modellspalten; Zuordnungstabelle: `zuordnungBlatt` (null = keine), sonst
           automatisch. Keine Begrenzung auf einen Zyklus je Betrieb. */
        const br = await bremse("schreiben", k);   // Rechenweg: gleiche Bremse wie Upload und Übernahme
        if (!br.frei) return zuVielAntwort(br.wartet);
        const erkannt = blaetterErkennen(v.blaetter);
        const mBlatt = rumpf.blatt !== undefined ? blatt : erkannt.modell !== null ? erkannt.modell : blatt;
        let zBlatt = rumpf.zuordnungBlatt === undefined ? (erkannt.zuordnung === mBlatt ? null : erkannt.zuordnung) : rumpf.zuordnungBlatt;
        if (zBlatt !== null && (!Number.isInteger(zBlatt) || zBlatt < 0 || zBlatt >= v.blaetter.length || zBlatt === mBlatt))
          return fehlerAntwort(422, "BLATT_UNGUELTIG", "Dieses Tabellenblatt gibt es nicht.");
        const mZeilen = v.blaetter[mBlatt].zeilen;
        const zZeilen = zBlatt === null ? null : v.blaetter[zBlatt].zeilen;
        const sv = schichtVorschauMitSpeicher({ raum: besitz.raum, vorgang: v.id }, { mandant: eigener, modellZeilen: mZeilen, zuordnungZeilen: zZeilen, zuordnung: rumpf.zuordnung, heute });
        if (!sv.ok) return fehlerAntwort(422, sv.code, sv.nachricht);
        v.zeilen = mZeilen; v.zuordnungZeilen = zZeilen; v.zuordnung = rumpf.zuordnung === undefined ? undefined : rumpf.zuordnung;
        v.analyse = { art: v.art }; v.plan = null; v.pruefung = null;
        /* Review #690 B1: Generation der Analyse. Jede Analyse (auch mit gleichem Modellblatt, aber anderer Spaltenzuordnung oder
           Zuordnungstabelle) zählt hoch; Prüfergebnis und Plan gelten nur für genau die Generation, mit der sie gerechnet wurden. */
        v.analyseNr = (v.analyseNr || 0) + 1;
        const { ok: _ok, ...ergebnis } = sv;
        return antwort({ art: v.art, unterstuetzt: true, nurVorschau: true, hinweis: HINWEIS_ZEITRAUM, blatt: mBlatt,
          zuordnungBlatt: zBlatt, planRevision: gelesen && gelesen.stand, ...ergebnis });
      }
      const a = analysieren({ mandant: eigener, zeilen, zuordnung: rumpf.zuordnung, heute });
      if (!a.ok) return fehlerAntwort(422, a.code, a.nachricht);
      const treffer = eindeutigePersonalTreffer(eigener, a.datensaetze);
      const analyseNr = (v.analyse?.nr || 0) + 1;
      v.zeilen = zeilen; v.zuordnung = a.zuordnung; v.plan = null;
      v.analyse = { art: v.art, nr: analyseNr, revision: gelesen?.stand, treffer };
      return antwort({ art: v.art, blatt, analyseNr, spalten: a.spalten, zuordnung: a.zuordnung, fehlendePflicht: a.fehlendePflicht,
        datensaetze: a.datensaetze.map((d) => ({ datensatz: d.datensatz, werte: d.werte, fehler: d.fehler, hinweise: d.hinweise,
          konflikte: d.konflikte, dublette: d.dublette, ...(treffer.has(d.datensatz) ? { eindeutig: true } : {}), erlaubt: d.erlaubt, vorgabe: d.vorgabe, qualifikationen: d.qualifikationenAnzeige })),
        zaehler: a.zaehler, planRevision: gelesen && gelesen.stand, ...datumHinweis(v) });
    }

    /* ------------------------------- Vorschau ------------------------------ */
    if (schritt === "vorschau") {
      if (aktion === "entwurfUebernehmen")
        return fehlerAntwort(400, "RUMPF_UNGUELTIG", "Diese Aktion gehört zur Übernahme.");
      if (!v.analyse) return fehlerAntwort(409, "ANALYSE_FEHLT", "Bitte zuerst die Analyse ausführen.");
      if (v.art === "planhistorie") {
        /* IMP-7: ausgewählter Zeitraum (von, bis) für die Auswertung; nie bereit, nie eine Bestätigung. */
        if (!planmusterAn()) return NICHT_GEFUNDEN();
        const br = await bremse("schreiben", k);
        if (!br.frei) return zuVielAntwort(br.wartet);
        const mitZeitraum = rumpf.von !== undefined || rumpf.bis !== undefined;
        if (mitZeitraum && !zeitraumGueltig(rumpf.von, rumpf.bis))
          return fehlerAntwort(422, "ZEITRAUM_UNGUELTIG", "Der Zeitraum ist ungültig (von und bis als JJJJ-MM-TT, von nicht nach bis).");
        const pm = planhistorieAnalysieren({ zeilen: v.zeilen, zuordnung: v.zuordnung, mandant: eigener, heute,
          ...(mitZeitraum ? { von: rumpf.von, bis: rumpf.bis } : {}) });
        if (!pm.ok) return fehlerAntwort(422, pm.code, pm.nachricht);
        if (pm.fehlendePflicht.length)
          return fehlerAntwort(422, "PFLICHTSPALTE_FEHLT", "Nicht alle Pflichtspalten sind zugeordnet.", { fehlendePflicht: pm.fehlendePflicht });
        v.plan = null;
        return antwort({ art: v.art, unterstuetzt: true, nurAnalyse: true, bereit: false, hinweis: HINWEIS_PLANMUSTER,
          zeitraum: mitZeitraum ? { von: rumpf.von, bis: rumpf.bis } : null, ...pm.ergebnis });
      }
      if (v.art === "schichtzyklus") {
        const br = await bremse("schreiben", k);
        if (!br.frei) return zuVielAntwort(br.wartet);
        const sv = schichtVorschauMitSpeicher({ raum: besitz.raum, vorgang: v.id }, { mandant: eigener, modellZeilen: v.zeilen, zuordnungZeilen: v.zuordnungZeilen || null, zuordnung: v.zuordnung, heute });
        if (!sv.ok) return fehlerAntwort(422, sv.code, sv.nachricht);
        const { ok: _ok, ...ergebnis } = sv;
        /* Ohne Prüfzeitraum: nur die Strukturvorschau (wie bisher), nie bereit, keine Bestätigung. */
        if (rumpf.von === undefined && rumpf.bis === undefined) {
          v.plan = null;
          return antwort({ art: v.art, unterstuetzt: true, nurVorschau: true, vorschau: { ...ergebnis, zeitraum: null }, bereit: false,
            hinweis: HINWEIS_ZEITRAUM });
        }
        /* A2: Mit Zeitraum: arbeitszeitrechtliche Prüfung (im Faden), Plan und Bestätigung. Schichtmodelle schreibt, wer sie
           auch über PUT /api/bestand pflegen dürfte (org.edit oder pattern.edit, dazu staff.edit; rechte.mjs). */
        if (!schichtImportRolleErlaubt(s.rolle)) {
          await protokoll("import", k, "abgewiesen", "Schichtmodelle ohne org.edit/pattern.edit", wer);
          return fehlerAntwort(403, "KEINE_BERECHTIGUNG", "Schichtmodelle übernehmen nur Leitung und Planung.");
        }
        v.plan = null;
        if (!zeitraumGueltig(rumpf.von, rumpf.bis))
          return fehlerAntwort(422, "ZEITRAUM_UNGUELTIG", "Der Prüfzeitraum ist ungültig (von und bis als JJJJ-MM-TT, von nicht nach bis).");
        if (ergebnis.fehlendePflicht.length)
          return fehlerAntwort(422, "PFLICHTSPALTE_FEHLT", "Nicht alle Pflichtspalten sind zugeordnet.", { fehlendePflicht: ergebnis.fehlendePflicht });
        const mandantHash = betriebHash(eigener);
        const analyseNr = v.analyseNr;
        const schluessel = JSON.stringify([mandantHash, rumpf.von, rumpf.bis, analyseNr, v.zuordnung === undefined ? null : v.zuordnung]);
        let pr = v.pruefung && v.pruefung.schluessel === schluessel ? v.pruefung.ergebnis : null;
        if (!pr) {
          const zeilenVorher = v.zeilen;
          /* Gelesen ist; die Prüfung im Faden (bis zum Zeitlimit) soll andere Abrufe nicht aufhalten. */
          anteil.frei();
          const f = await schichtPruefungImFaden({ mandant: eigener, modellZeilen: zeilenGekuerzt(v.zeilen),
            zuordnungZeilen: zeilenGekuerzt(v.zuordnungZeilen || null), modellSpalten: v.zuordnung, von: rumpf.von, bis: rumpf.bis });
          if (!f.ok) {
            await protokoll("import", k, "abgewiesen", `Schichtprüfung: ${f.code}`, wer);
            if (f.code === "ZU_VIEL_GLEICHZEITIG") return parserBelegt("Gerade läuft eine andere Prüfung. Bitte in einigen Sekunden noch einmal versuchen.");
            const bekannt = PRUEF_FEHLER[f.code];
            const [st, text] = bekannt || PRUEF_FEHLER.PRUEFUNG_FEHLGESCHLAGEN;
            return fehlerAntwort(st, bekannt ? f.code : "PRUEFUNG_FEHLGESCHLAGEN", text);
          }
          /* Während der Prüfung wurde der Vorgang neu analysiert, übernommen oder verworfen: dieses Ergebnis gilt nicht mehr. */
          if (v.analyseNr !== analyseNr || v.zeilen !== zeilenVorher || v.laeuft || v.zustand !== "offen" || !vorgangHolen(v.id, besitz))
            return fehlerAntwort(409, "VORSCHAU_VERALTET", "Der Import wurde inzwischen geändert. Bitte die Vorschau erneut erstellen. Es wurde nichts geändert.");
          pr = f.ergebnis;
          if (!pr.ok) return fehlerAntwort(422, pr.code, pr.nachricht, pr.grenze ? { grenze: pr.grenze, wert: pr.wert, hoechstens: pr.hoechstens } : {});
          v.pruefung = { schluessel, ergebnis: pr };
        }
        const p = schichtPlanen({ mandant: eigener, pruefung: pr, von: rumpf.von, bis: rumpf.bis, heute, mandantHash,
          modellWahl: rumpf.modelle, zuordnungWahl: rumpf.entscheidungen });
        if (!p.ok) return fehlerAntwort(p.status, p.code, p.nachricht, { ...(p.datensaetze ? { datensaetze: p.datensaetze } : {}),
          ...(p.modelle ? { modelle: p.modelle } : {}), ...(p.grund ? { grund: p.grund } : {}) });
        const analyseKlassen = altplanVollAnalyse({ mandant: eigener, pruefung: pr, von: rumpf.von, bis: rumpf.bis });
        let optimierung = null;
        if (aktion === "optimieren") {
          const opt = schichtOptimierenVorschlag({ mandant: eigener, pruefung: pr, plan: p.plan, von: rumpf.von, bis: rumpf.bis, heute, monat: rumpf.monat });
          if (!opt.ok) return fehlerAntwort(opt.status, opt.code, opt.nachricht);
          optimierung = opt.optimierung;
        }
        v.plan = { art: "schichtzyklus", hash: p.hash, plan: p.plan, mandantHash, zaehler: p.zaehler, nurBestaetigt: true };
        return antwort({ art: v.art, unterstuetzt: true, nurVorschau: false, hinweis: HINWEIS_GEPRUEFT,
          planRevision: gelesen && gelesen.stand,
          vorschau: { ...ergebnis, zeitraum: { von: rumpf.von, bis: rumpf.bis },
            pruefung: { zaehler: { befunde: pr.zaehler.befunde, schichten: pr.zaehler.schichten, pruefTage: pr.zaehler.pruefTage },
              hinweise: pr.hinweise, modelle: p.anzeige.modelle, zuordnungen: p.anzeige.zuordnungen } },
          analyseKlassen,
          ...(optimierung ? { optimierung } : {}),
          zaehler: p.zaehler, bereit: p.bereit, bestaetigung: p.hash });
      }
      const a = analysieren({ mandant: eigener, zeilen: v.zeilen, zuordnung: v.zuordnung, heute });
      if (!a.ok) return fehlerAntwort(422, a.code, a.nachricht);
      if (a.fehlendePflicht.length)
        return fehlerAntwort(422, "PFLICHTSPALTE_FEHLT", "Nicht alle Pflichtspalten sind zugeordnet.", { fehlendePflicht: a.fehlendePflicht });
      const entscheidungen = auswahlBereinigt(rumpf.entscheidungen, (x) => typeof x === "string");
      const bestaetigungen = auswahlBereinigt(rumpf.bestaetigungen, (x) => x === true);
      if (rumpf.analyseNr !== undefined && (rumpf.analyseNr !== v.analyse.nr || !planRevision || planRevision !== v.analyse.revision)) {
        return fehlerAntwort(409, "VORSCHAU_VERALTET", "Die Zuordnung hat sich geändert. Bitte die Datei erneut prüfen.");
      }
      if (rumpf.sammelZeilen !== undefined) {
        const treffer = eindeutigePersonalTreffer(eigener, a.datensaetze);
        if (!planRevision || !v.analyse.treffer || rumpf.analyseNr !== v.analyse.nr || !Array.isArray(rumpf.sammelZeilen)
          || !rumpf.sammelZeilen.length || rumpf.sammelZeilen.length > treffer.size
          || rumpf.sammelZeilen.some((nr) => !treffer.has(nr) || treffer.get(nr) !== v.analyse.treffer.get(nr)
            || entscheidungen[nr] !== "aktualisieren")) {
          return fehlerAntwort(409, "VORSCHAU_VERALTET", "Die Sammelauswahl ist nicht mehr eindeutig. Bitte die Datei erneut prüfen.");
        }
        for (const nr of rumpf.sammelZeilen) bestaetigungen[nr] = true;
      }
      const einheitenAnlegen = rumpf.einheitenAnlegen === true;
      const p = planen({ mandant: eigener, analyse: a, entscheidungen, bestaetigungen, einheitenAnlegen, orgEdit });
      if (!p.ok) {
        if (p.code === "ORG_EDIT_FEHLT") await protokoll("import", k, "abgewiesen", "Einheiten, Standorte oder Qualifikationen anlegen ohne org.edit", wer);
        return fehlerAntwort(p.status, p.code, p.nachricht, p.datensaetze ? { datensaetze: p.datensaetze } : {});
      }
      v.entscheidungen = entscheidungen; v.bestaetigungen = bestaetigungen; v.einheitenAnlegen = einheitenAnlegen;
      v.plan = { hash: p.hash, zaehler: p.zaehler, revision: planRevision };
      return antwort({ art: v.art, vorschau: vorschauAus(p.plan, a, eigener), zaehler: p.zaehler,
        planRevision: gelesen && gelesen.stand,
        bereit: p.zaehler.neu + p.zaehler.aktualisiert > 0, bestaetigung: p.hash, ...datumHinweis(v) });
    }

    /* ------------------------------ Übernahme ------------------------------ */
    if (schritt === "uebernahme") {
      if (aktion !== null && aktion !== "entwurfUebernehmen")
        return fehlerAntwort(400, "RUMPF_UNGUELTIG", "Diese Aktion ist bei der Übernahme nicht zulässig.");
      if (v.art === "planhistorie") {
        if (!planmusterAn()) return NICHT_GEFUNDEN();
        return fehlerAntwort(422, "NUR_ANALYSE", "Historische Dienstpläne werden nur analysiert. Es wird nichts übernommen.");
      }
      if (v.art === "schichtzyklus") return await schichtUebernahme();
      if (aktion === "entwurfUebernehmen")
        return fehlerAntwort(400, "RUMPF_UNGUELTIG", "Die Entwurfsübernahme gilt nur für Schichtmodelle.");
      if (!v.plan) return fehlerAntwort(409, "VORSCHAU_FEHLT", "Bitte zuerst die Vorschau erstellen und prüfen.");
      if (typeof rumpf.bestaetigung !== "string" || !rumpf.bestaetigung)
        return fehlerAntwort(409, "BESTAETIGUNG_UNGUELTIG", "Die Übernahme braucht die Bestätigung der aktuellen Vorschau.");
      if (v.laeuft) return fehlerAntwort(409, "LAEUFT_BEREITS", "Diese Übernahme läuft bereits.");
      /* Delta-Review 3a: Eine Bestätigung einer älteren Vorschau (etwa aus einem zweiten Tab überholt) ist veraltet. */
      if (rumpf.bestaetigung !== v.plan.hash || (v.plan.revision && v.plan.revision !== planRevision))
        return fehlerAntwort(409, "VORSCHAU_VERALTET", "Die Bestätigung gehört nicht zur aktuellen Vorschau. Bitte die Vorschau erneut prüfen. Es wurde nichts geändert.");
      /* Delta-Review 3a: Die Marke „läuft" wird VOR dem ersten await gesetzt (keine Lücke für einen Doppelklick), und
         die Übernahme arbeitet mit einer Momentaufnahme der Entscheidungen und der Bestätigung aus DIESER Anfrage —
         nicht mit dem, was der Vorgang später enthält. */
      v.laeuft = true;
      const momentaufnahme = { zeilen: v.zeilen, zuordnung: v.zuordnung, dateiHash: v.dateiHash,
        entscheidungen: Object.assign(Object.create(null), v.entscheidungen),
        bestaetigungen: Object.assign(Object.create(null), v.bestaetigungen), einheitenAnlegen: v.einheitenAnlegen === true };
      let r;
      try {
        const b = await bremse("schreiben", k);
        if (!b.frei) return zuVielAntwort(b.wartet);
        r = await uebernehmen({ store, sitzung: s, vorgang: v, bestaetigung: rumpf.bestaetigung, momentaufnahme, heute, orgEdit,
          planRevision, protokolliere: (ausgang, zusatz) => protokoll("import", k, ausgang, `Übernahme: ${zusatz}`, wer) });
      } finally { v.laeuft = false; }
      if (!r.ok) {
        await protokoll("import", k, "abgewiesen", `Übernahme: ${r.code}`, wer);
        return fehlerAntwort(r.status, r.code, r.nachricht, r.frueher ? { frueher: r.frueher } : {});
      }
      alsUebernommen(v, { zaehler: r.zaehler, zeit: r.zeit });
      const z = r.zaehler;
      await protokoll("import", k, "erfolg", `neu ${z.neu} · aktualisiert ${z.aktualisiert} · übersprungen ${z.uebersprungen}`
        + ` · Einheiten neu ${z.neueEinheiten} · Standorte neu ${z.neueStandorte}`
        + (z.planFristNichtUebernommen ? ` · wegen Plandatenfrist nicht übernommen ${z.planFristNichtUebernommen}` : ""), wer);
      return antwort({ ok: true, zaehler: z, etag: r.stand });
    }

    return fehlerAntwort(404, "NICHT_GEFUNDEN", "Nicht gefunden.");

    /* --------------------- Übernahme Schichtmodelle (A2) --------------------- */
    async function schichtUebernahme() {
      if (!schichtImportRolleErlaubt(s.rolle)) {
        await protokoll("import", k, "abgewiesen", "Schichtmodelle ohne org.edit/pattern.edit", wer);
        return fehlerAntwort(403, "KEINE_BERECHTIGUNG", "Schichtmodelle übernehmen nur Leitung und Planung.");
      }
      if (!v.plan || v.plan.art !== "schichtzyklus")
        return fehlerAntwort(409, "VORSCHAU_FEHLT", "Bitte zuerst die Vorschau mit Prüfzeitraum erstellen und prüfen. Es wurde nichts geändert.");
      if (typeof rumpf.bestaetigung !== "string" || !rumpf.bestaetigung)
        return fehlerAntwort(409, "BESTAETIGUNG_UNGUELTIG", "Die Übernahme braucht die Bestätigung der aktuellen Vorschau.");
      if (v.laeuft) return fehlerAntwort(409, "LAEUFT_BEREITS", "Diese Übernahme läuft bereits.");
      if (rumpf.bestaetigung !== v.plan.hash)
        return fehlerAntwort(409, "VORSCHAU_VERALTET", "Die Bestätigung gehört nicht zur aktuellen Vorschau. Bitte die Vorschau erneut prüfen. Es wurde nichts geändert.");
      if (aktion === "entwurfUebernehmen" && rumpf.nurBestaetigt === false)
        return fehlerAntwort(422, "ENTSCHEIDUNG_UNZULAESSIG", "Es dürfen nur bestätigte Zuordnungen als Entwurf übernommen werden.");
      v.laeuft = true;
      const momentaufnahme = { plan: v.plan.plan, hash: v.plan.hash, mandantHash: v.plan.mandantHash, zaehler: v.plan.zaehler,
        dateiHash: v.dateiHash, nurBestaetigt: v.plan.nurBestaetigt !== false };
      let r;
      try {
        const b = await bremse("schreiben", k);
        if (!b.frei) return zuVielAntwort(b.wartet);
        r = await schichtUebernehmen({ store, sitzung: s, vorgang: v, bestaetigung: rumpf.bestaetigung, momentaufnahme,
          planRevision, nurBestaetigt: aktion === "entwurfUebernehmen",
          protokolliere: (ausgang, zusatz) => protokoll("import", k, ausgang, `Übernahme Schichtmodelle: ${zusatz}`, wer) });
      } finally { v.laeuft = false; }
      if (!r.ok) {
        await protokoll("import", k, "abgewiesen", `Übernahme Schichtmodelle: ${r.code}`, wer);
        return fehlerAntwort(r.status, r.code, r.nachricht, { ...(r.frueher ? { frueher: r.frueher } : {}), ...(r.grund ? { grund: r.grund } : {}) });
      }
      alsUebernommen(v, { zaehler: r.zaehler, zeit: r.zeit });
      for (const z of r.protokollZeilen || []) await protokoll("schreiben", k, "schichtmodell", z, wer);
      const z = r.zaehler;
      await protokoll("import", k, "erfolg", `Schichtmodelle neu ${z.modelleNeu} · vorhanden ${z.modelleVorhanden} · Zuordnungen neu ${z.zuordnungenNeu}`
        + ` · Personen ${z.personen} · übersprungen ${z.zuordnungenUebersprungen} · zu klären ${z.zuordnungenKlaeren}`
        + (z.planFristNichtUebernommen ? ` · wegen Plandatenfrist nicht übernommen ${z.planFristNichtUebernommen}` : ""), wer);
      return antwort({ ok: true, zaehler: z, etag: r.stand, planStatus: "entwurf", entwurf: true, veroeffentlicht: false });
    }
  } catch (e) {
    if (voruebergehend(e)) {
      const r = fehlerAntwort(503, "VORUEBERGEHEND", "Gerade nicht verfügbar. Bitte in einigen Sekunden noch einmal versuchen.");
      if (e.code === LESEN_BELEGT) r.headers.set("retry-after", String(e.wartet || 3));
      return r;
    }
    /* Kein Stacktrace, kein Text der Ausnahme nach außen und ins Protokoll — er könnte Werte tragen. */
    await protokoll("fehler", k, "import", "unerwarteter Fehler", wer).catch(() => {});
    return fehlerAntwort(500, "INTERNER_FEHLER", "Beim Import ist ein Fehler aufgetreten. Es wurde nichts übernommen.");
  }
}

export const config = {
  path: ["/api/import/upload", "/api/import/analyse", "/api/import/vorschau", "/api/import/uebernahme", "/api/import/verwerfen"],
  aktiv: importAn,   // server.mjs: aus → 404 vor dem Einlesen des Rumpfs
  rumpfMax: 10 * 1024 * 1024,   // Obergrenze der Datei (nur upload)
  /* Ohne bekannte Sitzung liest server.mjs keinen größeren Rumpf ein (401). */
  ohneSitzungMax: 64 * 1024,
  rumpfMaxJeWeg: {
    "/api/import/upload": 10 * 1024 * 1024,
    "/api/import/analyse": 2 * 1024 * 1024,
    "/api/import/vorschau": 2 * 1024 * 1024,
    "/api/import/uebernahme": 2 * 1024 * 1024,
    "/api/import/verwerfen": 2 * 1024 * 1024,
  },
};
