/* ==========================================================================
   ENTWURFSMODELL — AKTIVIERUNG JE BETRIEB MIT MITBESTIMMUNGSNACHWEIS
   (W8 Abgleich A-4; docs/acc45/ENTSCHEIDUNG-ABSCHLUSS-2026-12-03.md §4; Koordinator 2026-12-03)

   - ENTWURFSMODELL_AN bleibt der globale Notaus: ohne ihn antworten beide Wege entwurfsmodell-aus, ohne zu lesen, und
     daten.mjs leitet sie gar nicht hierher.
   - Mitbestimmungsnachweis (POST /api/mitbestimmungsnachweis), einheitlich je Betrieb, als strukturierter Datensatz:
     Art der Vertretung (Betriebsrat, Personalrat, MAV oder keine), die Vereinbarungen (Art, Bezeichnung, Datum,
     Gegenstand, Fundstelle) bzw. ohne Vertretung eine Begründung, dazu die Kenntnisnahme des Hinweises. Wer erfasst hat
     und wann, setzt der Server. Keine bloße Checkbox; der Nachweis ersetzt keine Rechtsgrundlage. Jeder neue Nachweis ist
     ein neuer Stand; der Verlauf wird nie überschrieben.
   - Aktivierung (POST /api/entwurfsmodell-aktivierung { aktion: "aktivieren", nachweisStand, rechtsgrundlage }): nur mit
     gültigem Nachweis im genannten Stand (gebunden an das, was die Leitung gesehen hat) und einer eigens dokumentierten
     Rechtsgrundlage. Setzt einstellungen.entwurfsmodell { aktiv: true, am, von, nachweisStand, rechtsgrundlage, verlauf }.
   - Rückweg ({ aktion: "zuruecknehmen" }): binnen RUECKWEG_TAGE nach der Aktivierung und nur, solange kein Monat eine
     Version > 1 hat. `aktiv: false`; Verlauf, Versionen und Entwürfe bleiben (nichts wird überschrieben oder gelöscht).
   - Beide Wege: nur die Leitung (org.edit und plan.publish) mit aktiver Person und zweitem Faktor in der Sitzung
     (`zweifaktor: true`); die Route verlangt zusätzlich eine frische Sitzung vor der Bremse. Nie Demo, Sicherung,
     Intelligence. Spur ohne Inhalte.
   - Review W10 (L-28, I-i/I-j, I-k): Jeder Aktivierungseintrag trägt die Rechtsgrundlage. Kein Verlauf wird gekürzt.
     Der Nachweisverlauf hält je Stand nur stand, am, von, vertretung und den Hash der Vereinbarungen
     (vereinbarungenHash); die volle Fassung steht nur im aktuellen Stand. Das Datum muss ein echter Kalendertag sein.
   - Beide Felder sind Serverfelder: Über PUT /api/bestand kommen sie aus dem gespeicherten Stand (rechte.mjs
     entwurfsmodellAusGespeichert), aus einer Sicherung ebenso (sicherungen.mjs).
   ========================================================================== */
import { ENTWURFSMODELL_AN } from "./entwurfsmodell.mjs";
import { einsatzAuswertungAn } from "./schalter.mjs";
import { darf, darfPlanFreigeben } from "./rechte.mjs";
import { eigenerBetrieb } from "./plan-veroeffentlichen.mjs";
import { aktivePerson } from "./plan-entwurf.mjs";
import { bestandLesenStreng, bestandSchreiben, unterRaumsperre } from "./bestand.mjs";
import { pruefeGestalt } from "./gestalt.mjs";
import { betriebstag } from "./betriebszeit.mjs";
import { createHash } from "node:crypto";

export const NACHWEIS_FELD = "mitbestimmungsnachweis";
export const EINSATZ_AUSWERTUNG_FELD = "einsatzAuswertung";
export const EINSATZ_AUSWERTUNG_NICHT_AKTIVIERT = "EINSATZAUSWERTUNG_NICHT_AKTIVIERT";
export const VERTRETUNGEN = Object.freeze(["betriebsrat", "personalrat", "mav", "keine"]);
export const VEREINBARUNG_ARTEN = Object.freeze(["betriebsvereinbarung", "dienstvereinbarung", "regelungsabrede", "sonstige"]);
export const RUECKWEG_TAGE = 14;
export const NACHWEIS_HINWEIS = "Dieser Nachweis dokumentiert, welche Arbeitnehmervertretung besteht und welche Vereinbarungen "
  + "die Dienstplanung regeln. Er ersetzt keine Rechtsgrundlage, keine Beteiligung der Vertretung und keine Vereinbarung.";
const STATUS = Object.freeze({ "keine-berechtigung": 403, "zweiter-faktor-noetig": 403, "entwurfsmodell-aus": 409, "einsatzauswertung-aus": 409, "betrieb-unbekannt": 404,
  "nachweis-ungueltig": 422, "anfrage-ungueltig": 400, "nachweis-fehlt": 409, "nachweis-geaendert": 409, "schon-aktiv": 409,
  "nicht-aktiv": 409, "rueckweg-zu": 409, "konflikt": 409, "bestand-grenze": 422, "schreiben-unklar": 500,
  "dokumentation-fehlt": 422, "erklaerung-fehlt": 422 });

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const nein = (code) => ({ status: STATUS[code] || 409, daten: { ok: false, code } });
const text = (x, min, max) => typeof x === "string" && x.trim().length >= min && x.length <= max;
const nurFelder = (o, erlaubt) => Object.keys(o).every((k) => erlaubt.includes(k));

/* I-k: ein echter Kalendertag (kein 30. Februar). */
const kalendertag = (x) => {
  if (typeof x !== "string" || !TAG.test(x)) return false;
  const d = new Date(`${x}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === x;
};

/** Hash der Vereinbarungen für den Verlauf (I-i/I-j): sha256 über die Felder in fester Reihenfolge. */
export function vereinbarungenHash(liste) {
  const fest = (Array.isArray(liste) ? liste : []).map((v) => ({ art: v.art, bezeichnung: v.bezeichnung, abgeschlossenAm: v.abgeschlossenAm,
    gegenstand: v.gegenstand, fundstelle: v.fundstelle }));
  return createHash("sha256").update(JSON.stringify(fest)).digest("hex");
}

/** Form eines übermittelten Nachweises: Grund oder null (rein). */
export function nachweisFehler(r, heute) {
  if (!istObjekt(r) || !nurFelder(r, ["vertretung", "vereinbarungen", "keineVertretungGrund", "hinweisGelesen"]))
    return "Erwartet: { vertretung, vereinbarungen, keineVertretungGrund?, hinweisGelesen }.";
  if (r.hinweisGelesen !== true) return "Der Hinweis zum Nachweis muss gelesen sein.";
  if (!VERTRETUNGEN.includes(r.vertretung)) return "Unbekannte Art der Vertretung.";
  if (!Array.isArray(r.vereinbarungen) || r.vereinbarungen.length > 20) return "Vereinbarungen: Liste mit höchstens 20 Einträgen.";
  if (r.vertretung === "keine") {
    if (r.vereinbarungen.length) return "Ohne Vertretung keine Vereinbarung.";
    if (!text(r.keineVertretungGrund, 10, 500)) return "Ohne Vertretung: Begründung (10 bis 500 Zeichen).";
    return null;
  }
  if (r.keineVertretungGrund !== undefined) return "Begründung nur ohne Vertretung.";
  if (!r.vereinbarungen.length) return "Mit Vertretung: mindestens eine Vereinbarung.";
  for (const v of r.vereinbarungen) {
    if (!istObjekt(v) || !nurFelder(v, ["art", "bezeichnung", "abgeschlossenAm", "gegenstand", "fundstelle"])) return "Vereinbarung: unerwartete Felder.";
    if (!VEREINBARUNG_ARTEN.includes(v.art)) return "Vereinbarung: unbekannte Art.";
    if (!text(v.bezeichnung, 3, 200)) return "Vereinbarung: Bezeichnung (3 bis 200 Zeichen).";
    if (!kalendertag(v.abgeschlossenAm) || v.abgeschlossenAm > heute) return "Vereinbarung: Datum (nicht in der Zukunft).";
    if (!text(v.gegenstand, 3, 500)) return "Vereinbarung: Gegenstand (3 bis 500 Zeichen).";
    if (!text(v.fundstelle, 3, 300)) return "Vereinbarung: Fundstelle (3 bis 300 Zeichen).";
  }
  return null;
}

/** Der gespeicherte Nachweis, wenn vollständig (vom Server gesetzt), sonst null. */
export function gespeicherterNachweis(m) {
  const n = istObjekt(m) && istObjekt(m.einstellungen) ? m.einstellungen[NACHWEIS_FELD] : null;
  return istObjekt(n) && Number.isInteger(n.stand) && n.stand >= 1 && typeof n.am === "string" && typeof n.von === "string"
    && VERTRETUNGEN.includes(n.vertretung) ? n : null;
}

/** Sitzung prüfen: Grundcode oder null. */
export function sitzungFehler(s) {
  if (!istObjekt(s) || s.nurSicherung === true || s.demo === true || s.intelligence === true || s.platzhalter === true || typeof s.rolle !== "string"
    || typeof s.person !== "string" || !s.person || !darf(s.rolle, "org.edit") || !darfPlanFreigeben(s.rolle)) return "keine-berechtigung";
  if (s.zweifaktor !== true) return "zweiter-faktor-noetig";
  return null;
}

/* Lesen, Betrieb und Person, ändern, prüfen, schreiben — unter der Raumsperre. */
async function schreibenMit({ store, sitzung, heute, ab, durch }, aendern) {
  const raum = String(sitzung.bestand);
  return await unterRaumsperre(raum, async () => {
    const mit = await bestandLesenStreng(store, sitzung.bestand);
    const m = eigenerBetrieb(mit, sitzung);
    if (!istObjekt(m)) return ab(nein("betrieb-unbekannt"));
    if (!aktivePerson(m, sitzung.person, heute)) return ab(nein("keine-berechtigung"));
    const e = aendern(m);
    if (e.absage) return ab(e.absage);
    const neu = { ...mit.bestand, mandanten: mit.bestand.mandanten.map((x) => (x === m ? e.mandant : x)) };
    if (!pruefeGestalt(neu, { vorher: mit.bestand }).ok) return ab(nein("bestand-grenze"));
    try {
      const erg = await bestandSchreiben(store, raum, neu, { erwarteterStand: mit.stand, durch });
      if (!erg.ok) return ab(nein("konflikt"));
    } catch {
      return ab(nein("schreiben-unklar"));
    }
    return { status: 200, ausgang: "erfolg", spur: `${durch} · erfolg`, daten: { ok: true, ...e.daten } };
  });
}

/**
 * POST /api/mitbestimmungsnachweis.
 * @param {{ store: any, sitzung: any, rumpf: any, jetzt: Date }} a @param {any} [an] Schalter — nur für Prüfungen
 */
export async function nachweisAktion({ store, sitzung, rumpf, jetzt }, an = ENTWURFSMODELL_AN) {
  const durch = "Mitbestimmungsnachweis";
  const ab = (e) => ({ ...e, ausgang: "abgewiesen", spur: `${durch} · ${e.daten.code}` });
  if (an !== true) return ab(nein("entwurfsmodell-aus"));
  const sf = sitzungFehler(sitzung);
  if (sf) return ab(nein(sf));
  if (!(jetzt instanceof Date) || !Number.isFinite(jetzt.getTime())) return ab(nein("anfrage-ungueltig"));
  const heute = betriebstag(jetzt);
  if (nachweisFehler(rumpf, heute)) return { ...ab(nein("nachweis-ungueltig")), daten: { ok: false, code: "nachweis-ungueltig", text: nachweisFehler(rumpf, heute) } };
  const am = jetzt.toISOString();
  return schreibenMit({ store, sitzung, heute, ab, durch }, (m) => {
    const alt = gespeicherterNachweis(m);
    const stand = alt ? alt.stand + 1 : 1;
    const eintrag = { stand, vertretung: rumpf.vertretung, vereinbarungen: rumpf.vereinbarungen.map((v) => ({ ...v })),
      ...(rumpf.vertretung === "keine" ? { keineVertretungGrund: rumpf.keineVertretungGrund } : {}), am, von: String(sitzung.person) };
    const verlauf = [...(alt && Array.isArray(alt.verlauf) ? alt.verlauf : []),
      { stand, am, von: eintrag.von, vertretung: eintrag.vertretung, vereinbarungenHash: vereinbarungenHash(eintrag.vereinbarungen) }];
    const einstellungen = { ...(istObjekt(m.einstellungen) ? m.einstellungen : {}), [NACHWEIS_FELD]: { ...eintrag, verlauf } };
    return { mandant: { ...m, einstellungen }, daten: { stand } };
  });
}

/**
 * POST /api/entwurfsmodell-aktivierung.
 * @param {{ store: any, sitzung: any, rumpf: any, jetzt: Date }} a @param {any} [an] Schalter — nur für Prüfungen
 */
export async function aktivierungAktion({ store, sitzung, rumpf, jetzt }, an = ENTWURFSMODELL_AN) {
  const durch = "Entwurfsmodell Aktivierung";
  const ab = (e) => ({ ...e, ausgang: "abgewiesen", spur: `${durch} · ${e.daten.code}` });
  if (an !== true) return ab(nein("entwurfsmodell-aus"));
  const sf = sitzungFehler(sitzung);
  if (sf) return ab(nein(sf));
  const aktivieren = istObjekt(rumpf) && rumpf.aktion === "aktivieren" && nurFelder(rumpf, ["aktion", "nachweisStand", "rechtsgrundlage"])
    && Number.isInteger(rumpf.nachweisStand) && text(rumpf.rechtsgrundlage, 10, 1000);
  const zuruecknehmen = istObjekt(rumpf) && rumpf.aktion === "zuruecknehmen" && nurFelder(rumpf, ["aktion"]);
  if (!aktivieren && !zuruecknehmen) return ab(nein("anfrage-ungueltig"));
  if (!(jetzt instanceof Date) || !Number.isFinite(jetzt.getTime())) return ab(nein("anfrage-ungueltig"));
  const heute = betriebstag(jetzt);
  const am = jetzt.toISOString();
  const von = String(sitzung.person);
  return schreibenMit({ store, sitzung, heute, ab, durch }, (m) => {
    const ein = istObjekt(m.einstellungen) ? m.einstellungen : {};
    const e = istObjekt(ein.entwurfsmodell) ? ein.entwurfsmodell : {};
    const verlauf = Array.isArray(e.verlauf) ? e.verlauf : [];
    if (aktivieren) {
      if (e.aktiv === true) return { absage: nein("schon-aktiv") };
      const n = gespeicherterNachweis(m);
      if (!n) return { absage: nein("nachweis-fehlt") };
      if (n.stand !== rumpf.nachweisStand) return { absage: nein("nachweis-geaendert") };
      const neu = { ...e, aktiv: true, am, von, nachweisStand: n.stand, rechtsgrundlage: rumpf.rechtsgrundlage,
        verlauf: [...verlauf, { aktion: "aktiviert", am, von, nachweisStand: n.stand, rechtsgrundlage: rumpf.rechtsgrundlage }] };
      return { mandant: { ...m, einstellungen: { ...ein, entwurfsmodell: neu } }, daten: { aktiv: true } };
    }
    if (e.aktiv !== true) return { absage: nein("nicht-aktiv") };
    const seit = Date.parse(typeof e.am === "string" ? e.am : "");
    const versionen = istObjekt(m.veroeffentlichung) ? Object.values(m.veroeffentlichung) : [];
    if (!Number.isFinite(seit) || seit > jetzt.getTime() || jetzt.getTime() - seit > RUECKWEG_TAGE * 86400000
      || versionen.some((v) => istObjekt(v) && !(Number.isInteger(v.version) && v.version === 1))) return { absage: nein("rueckweg-zu") };
    /* Nichts überschrieben: die Angaben der Aktivierung bleiben, dazu der Verlaufseintrag. */
    const neu = { ...e, aktiv: false, verlauf: [...verlauf, { aktion: "zurueckgenommen", am, von }] };
    return { mandant: { ...m, einstellungen: { ...ein, entwurfsmodell: neu } }, daten: { aktiv: false } };
  });
}

/**
 * Ist die Einsatzauswertung (20.03 & 22.02, inkl. Nachweise verlängerter Einsätze)
 * für Betrieb `m` per PB-37-analogem 2-Schritt-Opt-in freigegeben? Fail-closed:
 * verlangt globalen Schalter, aktiv === true, gültigen Mitbestimmungsnachweis im
 * exakt referenzierten Stand, konsistenten Vertretungsmodus und dokumentierte Grundlage.
 * @param {any} m Betrieb (Mandant) @param {any} [an] globaler Schalter
 */
export function einsatzAuswertungFreigegeben(m, an = einsatzAuswertungAn()) {
  if (an !== true || !istObjekt(m) || !istObjekt(m.einstellungen)) return false;
  const e = m.einstellungen[EINSATZ_AUSWERTUNG_FELD];
  if (!istObjekt(e) || e.aktiv !== true) return false;
  if (!Number.isInteger(e.nachweisStand) || e.nachweisStand < 1) return false;
  if (!text(e.rechtsgrundlage, 10, 1000)) return false;
  const n = gespeicherterNachweis(m);
  if (!n || n.stand !== e.nachweisStand) return false;
  if (n.vertretung === "keine") {
    return e.vertretungsModus === "ohne_vertretung"
      && e.ohneVertretungBestaetigt === true
      && text(n.keineVertretungGrund, 10, 500);
  }
  return e.vertretungsModus === "mit_vertretung"
    && text(e.dokumentationRef, 3, 300)
    && Array.isArray(n.vereinbarungen)
    && n.vereinbarungen.length >= 1
    && n.vereinbarungen.every((v) => istObjekt(v) && text(v.fundstelle, 3, 300));
}

/**
 * POST /api/einsatzauswertung-aktivierung (PB-37-Analog für 20.03 & 22.02).
 * Nutzt denselben Mitbestimmungsnachweis (`einstellungen.mitbestimmungsnachweis`),
 * unterstützt `mit_vertretung` (Dokumentationsreferenz Pflicht) und `ohne_vertretung`
 * (ausdrückliche Erklärung Pflicht). Deaktivierung ist jederzeit ohne Fristsperre möglich.
 * @param {{ store: any, sitzung: any, rumpf: any, jetzt: Date }} a @param {any} [an] Schalter — nur für Prüfungen
 */
export async function einsatzAuswertungAktivierungAktion({ store, sitzung, rumpf, jetzt }, an = einsatzAuswertungAn()) {
  const durch = "Einsatzauswertung Aktivierung";
  const ab = (e) => ({ ...e, ausgang: "abgewiesen", spur: `${durch} · ${e.daten.code}` });
  if (an !== true) return ab(nein("einsatzauswertung-aus"));
  if (istObjekt(sitzung) && sitzung.support === true) return ab(nein("keine-berechtigung"));
  const sf = sitzungFehler(sitzung);
  if (sf) return ab(nein(sf));
  const aktivieren = istObjekt(rumpf) && rumpf.aktion === "aktivieren"
    && nurFelder(rumpf, ["aktion", "nachweisStand", "rechtsgrundlage", "dokumentationRef", "ohneVertretungBestaetigt"])
    && Number.isInteger(rumpf.nachweisStand) && rumpf.nachweisStand >= 1
    && text(rumpf.rechtsgrundlage, 10, 1000);
  const grundOk = !istObjekt(rumpf) || rumpf.grund === undefined || (typeof rumpf.grund === "string" && rumpf.grund.length <= 500);
  const deaktivieren = istObjekt(rumpf) && rumpf.aktion === "deaktivieren" && nurFelder(rumpf, ["aktion", "grund"]) && grundOk;
  if (!aktivieren && !deaktivieren) return ab(nein("anfrage-ungueltig"));
  if (!(jetzt instanceof Date) || !Number.isFinite(jetzt.getTime())) return ab(nein("anfrage-ungueltig"));
  const heute = betriebstag(jetzt);
  const am = jetzt.toISOString();
  const von = String(sitzung.person);
  return schreibenMit({ store, sitzung, heute, ab, durch }, (m) => {
    const ein = istObjekt(m.einstellungen) ? m.einstellungen : {};
    const e = istObjekt(ein[EINSATZ_AUSWERTUNG_FELD]) ? ein[EINSATZ_AUSWERTUNG_FELD] : {};
    const verlauf = Array.isArray(e.verlauf) ? e.verlauf : [];
    if (aktivieren) {
      const n = gespeicherterNachweis(m);
      if (!n) return { absage: nein("nachweis-fehlt") };
      if (n.stand !== rumpf.nachweisStand) return { absage: nein("nachweis-geaendert") };
      if (e.aktiv === true && einsatzAuswertungFreigegeben(m, true)) return { absage: nein("schon-aktiv") };
      const rechtsgrundlage = rumpf.rechtsgrundlage.trim();
      if (n.vertretung === "keine") {
        if (!text(n.keineVertretungGrund, 10, 500)) return { absage: nein("nachweis-ungueltig") };
        if (rumpf.dokumentationRef !== undefined) return { absage: nein("anfrage-ungueltig") };
        if (rumpf.ohneVertretungBestaetigt !== true) return { absage: nein("erklaerung-fehlt") };
        const eintrag = { aktion: "aktiviert", am, von, nachweisStand: n.stand, vertretungsModus: "ohne_vertretung",
          ohneVertretungBestaetigt: true, rechtsgrundlage };
        const neu = { aktiv: true, am, von, nachweisStand: n.stand, vertretungsModus: "ohne_vertretung",
          ohneVertretungBestaetigt: true, rechtsgrundlage, verlauf: [...verlauf, eintrag] };
        return { mandant: { ...m, einstellungen: { ...ein, [EINSATZ_AUSWERTUNG_FELD]: neu } },
          daten: { aktiv: true, vertretungsModus: "ohne_vertretung", nachweisStand: n.stand } };
      }
      if (!Array.isArray(n.vereinbarungen) || !n.vereinbarungen.length
        || !n.vereinbarungen.every((v) => istObjekt(v) && text(v.fundstelle, 3, 300))) return { absage: nein("nachweis-ungueltig") };
      if (rumpf.ohneVertretungBestaetigt !== undefined) return { absage: nein("anfrage-ungueltig") };
      if (!text(rumpf.dokumentationRef, 3, 300)) return { absage: nein("dokumentation-fehlt") };
      const dokumentationRef = rumpf.dokumentationRef.trim();
      const eintrag = { aktion: "aktiviert", am, von, nachweisStand: n.stand, vertretungsModus: "mit_vertretung",
        dokumentationRef, rechtsgrundlage };
      const neu = { aktiv: true, am, von, nachweisStand: n.stand, vertretungsModus: "mit_vertretung",
        dokumentationRef, rechtsgrundlage, verlauf: [...verlauf, eintrag] };
      return { mandant: { ...m, einstellungen: { ...ein, [EINSATZ_AUSWERTUNG_FELD]: neu } },
        daten: { aktiv: true, vertretungsModus: "mit_vertretung", nachweisStand: n.stand } };
    }
    if (e.aktiv !== true) return { absage: nein("nicht-aktiv") };
    const grund = typeof rumpf.grund === "string" ? rumpf.grund.trim() : "";
    const neu = { ...e, aktiv: false, verlauf: [...verlauf, { aktion: "deaktiviert", am, von, ...(grund ? { grund } : {}) }] };
    return { mandant: { ...m, einstellungen: { ...ein, [EINSATZ_AUSWERTUNG_FELD]: neu } }, daten: { aktiv: false } };
  });
}
