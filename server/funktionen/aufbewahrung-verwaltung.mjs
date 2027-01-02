/* ==========================================================================
   AUFBEWAHRUNGS-SELBSTVERWALTUNG (MANDANT) & S-9-ERSTFREIGABE-VORLAGE (BETREIBER)

   Routen:
     GET  /api/aufbewahrung-verwaltung
          Ausschließlich Mandanten-Leitung mit `org.edit` (kein Demo, Support,
          Platzhalter, Intelligence, Sicherungsschlüssel oder Betreiber ohne
          Mandant; 401 ohne Sitzung, sonst 403). Liefert den Klartext-Katalog
          aller bearbeitbaren und festen Aufbewahrungsklassen, aktive Werte,
          Standardwerte, gesetzliche Unter-/Obergrenzen, Start-Ereignisse,
          aktive Löschsperren, fällige Wiedervorlagen, Änderungshistorie,
          abgeschlossene Löschzähler und Nicht-Lösch-Garantien.

     POST /api/aufbewahrung-verwaltung
          Erfordert `herkunftErlaubt(req)`, `application/json`, `zweifaktor === true`
          und frische Sitzung (< 20 Min.).
          - `aktion: "vorschau"`: rein lesend, KEIN 2FA-Code verbraucht, NULL
            Schreibzugriffe; liefert konkrete Auswirkungsvorschau bei Verkürzung.
          - `aktion: "fristen_setzen" | "standard_zuruecksetzen" | "sperre_anlegen" | "sperre_aufheben"`:
            zusätzlich frischer 6-stelliger 2FA-Code (`berichtigungFaktorFrisch`),
            Schreiben unter `unterRaumsperre`, keine automatische Massenlöschung,
            Audit ohne PII oder Geheimnisse.

     GET  /api/betreiber/s9-erstfreigabe-vorlage
          Ausschließlich regulärer Betreiber mit `zweifaktor === true` und
          frischer Sitzung (< 20 Min.); kein QA-Raum, Demo, Support, Platzhalter,
          Intelligence oder Sicherungsschlüssel. Liefert die konsolidierte
          lesende §11-Erstfreigabe-Vorlage inkl. Backup-Staffel Variante 1,
          Acronis-OP-10-Faktenstand, offenen Nachweisen Q4/Q5, Regelklassen-
          Summen und Live-Schalterständen — ohne Kundendokumente oder PII.

   Wird automatisch von `funktionenLaden()` in `server.mjs` geladen.
   ========================================================================== */

import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { getStore } from "../lib/ablage.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { bestandLesenStreng, bestandSchreiben, unterRaumsperre } from "../lib/bestand.mjs";
import { sitzungsRaumTor } from "../lib/loeschbuch.mjs";
import { berichtigungFaktorFrisch } from "../lib/modul-berichtigung-faktor.mjs";
import { darf, eigenerMandant, sitzungsRolleBekannt, wirksameRolle } from "../lib/rechte.mjs";
import { bremse, herkunftErlaubt, kennungPerson, protokoll, zuVielAntwort } from "../lib/schutz.mjs";
import { sitzungBeenden, merkmalAus } from "../lib/sitzungen.mjs";
import { qaBetreiberRaum } from "../lib/qa-raum.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import { betriebstag } from "../lib/betriebszeit.mjs";
import { datenschutzModus, erweiterteFristen, vorschau as loeschVorschau } from "../lib/aufbewahrung.mjs";
import { loeschwirkungFreigegeben, regelregisterWirksam } from "../lib/regelregister.mjs";
import {
  BETRIEB_FRIST_KLASSEN,
  NICHT_LOESCHGRUENDE,
  validiereBetriebsFristen,
  fristenAufStandard,
  fristenAenderungVorschau,
  fristenHistorieAnhaengen,
} from "../lib/betrieb-fristen.mjs";
import {
  sperreAnlegen,
  sperreAufheben,
  sperrenAktivFuerKlasse,
  sperrenWiedervorlageFaellig,
} from "../lib/loeschsperren.mjs";
import { LOESCHREGELN, datenklassenUebersicht, gesperrteArten } from "../lib/loeschregeln.mjs";
import { SICHERUNGS_STAFFEL_VARIANTE_1, ACRONIS_IONOS_OP10 } from "../lib/sicherungs-staffel.mjs";
import { erstelleErstfreigabeVorlage } from "../lib/s9-erstfreigabe-vorlage.mjs";

const FRISCH_MS = 20 * 60 * 1000;
const MAX_RUMPF_BYTES = 32768;
const VERBOTENE_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);
const TAG_MUSTER = /^\d{4}-\d{2}-\d{2}$/;
const ID_MUSTER = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/;
const SPERR_ID_MUSTER = /^[A-Za-z0-9._:-]{1,80}$/;

const ERLAUBTE_AKTIONEN = new Set([
  "vorschau",
  "fristen_setzen",
  "standard_zuruecksetzen",
  "sperre_anlegen",
  "sperre_aufheben",
]);

const SPERRE_UMFANG_ZUORDNUNG = Object.freeze({
  betrieb: "betrieb",
  mandant: "betrieb",
  datenklasse: "datenklasse",
  klasse: "datenklasse",
  person: "person",
  vorgang: "vorgang",
});

/** Normiert und validiert Eingaben für `sperre_anlegen` (inkl. UI-Aliase `mandant`/`klasse`). */
export function sperreEingabePruefen(d) {
  if (!istObjekt(d)) return { ok: false, code: "EINGABE_UNGUELTIG", fehler: "Ungültige Eingabe für Löschsperre." };
  if (!istText(d.grund, 5, 400)) {
    return { ok: false, code: "GRUND_FEHLT", fehler: "Bitte einen Sperrgrund (5 bis 400 Zeichen) angeben." };
  }
  if (!istText(d.umfang, 2, 120)) {
    return { ok: false, code: "UMFANG_FEHLT", fehler: "Bitte den Umfang der Löschsperre angeben." };
  }
  const umfang = SPERRE_UMFANG_ZUORDNUNG[d.umfang.trim()];
  if (!umfang) {
    return { ok: false, code: "UMFANG_UNGUELTIG", fehler: "Unbekannter Umfang der Löschsperre." };
  }
  let klassen;
  if ((umfang === "betrieb" || umfang === "person" || umfang === "vorgang")
      && (d.klassen === undefined || d.klassen === null || (Array.isArray(d.klassen) && d.klassen.length === 0))) {
    klassen = [];
  } else if (!Array.isArray(d.klassen) || d.klassen.length === 0 || d.klassen.length > 50 || d.klassen.some((k) => !istText(k, 1, 80))) {
    return { ok: false, code: "KLASSEN_FEHLEN", fehler: "Bitte mindestens eine betroffene Datenklasse wählen." };
  } else {
    klassen = d.klassen.map((k) => k.trim());
  }
  let bezugsIds = [];
  if (d.bezugsIds !== undefined && d.bezugsIds !== null) {
    if (!Array.isArray(d.bezugsIds) || d.bezugsIds.length > 50) {
      return { ok: false, code: "BEZUGS_IDS_UNGUELTIG", fehler: "Bezugskennungen müssen als Liste (max. 50 Einträge) angegeben werden." };
    }
    const gesehen = new Set();
    for (const raw of d.bezugsIds) {
      if (typeof raw !== "string" || hatSteuerzeichen(raw) || raw.includes("@")) {
        return { ok: false, code: "BEZUGS_IDS_UNGUELTIG", fehler: "Ungültige Vorgangs- oder Personenkennung (erlaubt: Buchstaben, Ziffern, . _ : -, max. 80 Zeichen, ohne „@“)." };
      }
      const sauber = raw.trim();
      if (!SPERR_ID_MUSTER.test(sauber) || VERBOTENE_SCHLUESSEL.has(sauber)) {
        return { ok: false, code: "BEZUGS_IDS_UNGUELTIG", fehler: "Ungültige Vorgangs- oder Personenkennung (erlaubt: Buchstaben, Ziffern, . _ : -, max. 80 Zeichen, ohne „@“)." };
      }
      if (!gesehen.has(sauber)) {
        gesehen.add(sauber);
        bezugsIds.push(sauber);
      }
    }
  }
  if ((umfang === "person" || umfang === "vorgang") && bezugsIds.length === 0) {
    return { ok: false, code: "BEZUGS_IDS_FEHLEN", fehler: "Bitte mindestens eine betroffene Vorgangs- oder Personenkennung angeben." };
  }
  if (!istText(d.verantwortlicheRolle, 2, 120)) {
    return { ok: false, code: "ROLLE_FEHLT", fehler: "Bitte die verantwortliche Rolle für die Löschsperre angeben." };
  }
  if (d.gueltigAb !== undefined && d.gueltigAb !== null && d.gueltigAb !== "" && !istTag(d.gueltigAb)) {
    return { ok: false, code: "DATUM_UNGUELTIG", fehler: "Gültig-ab muss ein gültiges Datum (JJJJ-MM-TT) sein." };
  }
  if (d.gueltigBis !== undefined && d.gueltigBis !== null && d.gueltigBis !== "" && !istTag(d.gueltigBis)) {
    return { ok: false, code: "DATUM_UNGUELTIG", fehler: "Gültig-bis muss ein gültiges Datum (JJJJ-MM-TT) sein." };
  }
  if (!istTag(d.wiedervorlageAm)) {
    return { ok: false, code: "WIEDERVORLAGE_FEHLT", fehler: "Bitte ein gültiges Wiedervorlagedatum (JJJJ-MM-TT) angeben." };
  }
  return {
    ok: true,
    grund: d.grund.trim(),
    umfang,
    klassen,
    bezugsIds,
    verantwortlicheRolle: d.verantwortlicheRolle.trim(),
    gueltigAb: d.gueltigAb || null,
    gueltigBis: d.gueltigBis || null,
    wiedervorlageAm: d.wiedervorlageAm,
  };
}

const ERLAUBTE_FELDER_JE_AKTION = Object.freeze({
  vorschau: new Set(["aktion", "fristen", "zielAktion"]),
  fristen_setzen: new Set(["aktion", "fristen", "rechtsgrundlage", "bestaetigt", "code", "zweifaktor", "vorschauToken"]),
  standard_zuruecksetzen: new Set(["aktion", "rechtsgrundlage", "bestaetigt", "code", "zweifaktor", "vorschauToken"]),
  sperre_anlegen: new Set([
    "aktion",
    "grund",
    "umfang",
    "klassen",
    "bezugsIds",
    "verantwortlicheRolle",
    "gueltigAb",
    "gueltigBis",
    "wiedervorlageAm",
    "code",
    "zweifaktor",
  ]),
  sperre_aufheben: new Set(["aktion", "sperreId", "aufhebungsgrund", "code", "zweifaktor"]),
});

const VORSCHAU_TOKEN_MUSTER = /^[0-9a-f]{64}$/;
const VORSCHAU_ZIEL_AKTIONEN = new Set(["fristen_setzen", "standard_zuruecksetzen"]);
const AUFBEWAHRUNG_META_OHNE_HASH = new Set(["fristenHistorie", "historie", "loeschsperren"]);

function stabilJson(x) {
  if (x === undefined || x === null || typeof x !== "object") return JSON.stringify(x ?? null);
  if (Array.isArray(x)) return `[${x.map(stabilJson).join(",")}]`;
  return `{${Object.keys(x).filter((k) => x[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stabilJson(x[k])}`).join(",")}}`;
}

function tokenGleich(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || !VORSCHAU_TOKEN_MUSTER.test(a) || !VORSCHAU_TOKEN_MUSTER.test(b)) {
    return false;
  }
  return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
}

function sperrenStandFuerHash(mandant) {
  if (!istObjekt(mandant)) return { ungueltig: true };
  if (Object.hasOwn(mandant, "loeschsperren") && mandant.loeschsperren !== undefined && !Array.isArray(mandant.loeschsperren)) {
    return { ungueltig: true, quelle: "mandant" };
  }
  if (mandant.aufbewahrung !== undefined && mandant.aufbewahrung !== null && !istObjekt(mandant.aufbewahrung)) {
    return { ungueltig: true, quelle: "aufbewahrung" };
  }
  if (istObjekt(mandant.aufbewahrung) && Object.hasOwn(mandant.aufbewahrung, "loeschsperren")
      && mandant.aufbewahrung.loeschsperren !== undefined && !Array.isArray(mandant.aufbewahrung.loeschsperren)) {
    return { ungueltig: true, quelle: "aufbewahrung.loeschsperren" };
  }
  return leseSperren(mandant);
}

function zusaetzlicheRohAufb(rohAufb) {
  /** @type {Record<string, any>} */
  const aus = {};
  for (const k of Object.keys(rohAufb)) {
    if (!Object.hasOwn(BETRIEB_FRIST_KLASSEN, k) && !AUFBEWAHRUNG_META_OHNE_HASH.has(k)) {
      aus[k] = rohAufb[k];
    }
  }
  return aus;
}

function istVerkuerzungOderAbsenkung(vorherEffektiv, rohAufb, zielFristen, auswirkung) {
  if (auswirkung && Array.isArray(auswirkung.verkuerzungen) && auswirkung.verkuerzungen.length > 0) return true;
  for (const [k, def] of Object.entries(/** @type {Record<string, any>} */ (BETRIEB_FRIST_KLASSEN))) {
    if (def.typ === "boolean_fix") continue;
    const altRoh = Object.hasOwn(rohAufb, k) ? rohAufb[k] : vorherEffektiv[k];
    const altZahl = typeof altRoh === "number" && Number.isFinite(altRoh)
      ? altRoh
      : (typeof altRoh === "string" && /^\d+$/.test(altRoh) ? Number(altRoh) : null);
    if (typeof altZahl === "number" && zielFristen[k] === null) return true;
  }
  return false;
}

function berechneVorschauToken({ zielAktion, auth, heuteTag, mandant, zielFristen, auswirkung }) {
  const rohAufb = istObjekt(mandant.aufbewahrung) ? mandant.aufbewahrung : {};
  const aktuelleEffektiv = erweiterteFristen(mandant);
  /** @type {Record<string, string>} */
  const einheiten = {};
  /** @type {Record<string, any>} */
  const rohKlassen = {};
  for (const [k, def] of Object.entries(/** @type {Record<string, any>} */ (BETRIEB_FRIST_KLASSEN))) {
    einheiten[k] = def.einheit;
    if (Object.hasOwn(rohAufb, k)) rohKlassen[k] = rohAufb[k];
  }
  const nutzlast = {
    fassung: "s9-vorschau-v1",
    zielAktion,
    raum: auth.raum,
    mandantId: auth.mandantId,
    leiterPersonId: auth.sitzung && auth.sitzung.person !== undefined ? auth.sitzung.person : null,
    leiterKennung: auth.k,
    leiterRolle: auth.rolle,
    stichtag: heuteTag,
    einheiten,
    vorherFristen: {
      roh: rohKlassen,
      effektiv: aktuelleEffektiv,
      zusaetzlich: zusaetzlicheRohAufb(rohAufb),
    },
    nachherFristen: zielFristen,
    sperren: sperrenStandFuerHash(mandant),
    auswirkung,
  };
  return createHash("sha256").update(stabilJson(nutzlast)).digest("hex");
}

const SICHERE_KOPFZEILEN = Object.freeze({
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
});

const antwort = (daten, status = 200, zusatzKopf = {}) => new Response(JSON.stringify(daten), {
  status,
  headers: {
    "content-type": "application/json; charset=utf-8",
    ...SICHERE_KOPFZEILEN,
    ...zusatzKopf,
  },
});

const fehlerAntwort = (status, code, fehler, extra = {}) =>
  antwort({ ok: false, code, fehler, ...extra }, status);

const istObjekt = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const hatSteuerzeichen = (s) => [...s].some((c) => {
  const n = c.charCodeAt(0);
  return n < 32 || n === 127;
});
const istText = (v, min, max) => typeof v === "string" && !hatSteuerzeichen(v) && v.trim().length >= min && v.trim().length <= max;
const istTag = (t) => {
  if (typeof t !== "string" || !TAG_MUSTER.test(t)) return false;
  const ms = Date.parse(`${t}T00:00:00Z`);
  return !Number.isNaN(ms) && new Date(ms).toISOString().slice(0, 10) === t;
};
const sitzungFrisch = (s, jetztMs = Date.now()) => {
  const seit = Number(s && s.seit);
  return Number.isFinite(seit) && seit > 0 && jetztMs - seit >= -60_000 && jetztMs - seit < FRISCH_MS;
};
const istSonderZugang = (s) =>
  s.demo === true
  || s.nurSicherung === true
  || s.intelligence === true
  || s.platzhalter === true
  || s.support === true;

function hatVerbotenenSchluessel(wert) {
  if (!wert || typeof wert !== "object") return false;
  const gesehen = new WeakSet();
  const stapel = [wert];
  while (stapel.length) {
    const cur = stapel.pop();
    if (!cur || typeof cur !== "object" || gesehen.has(cur)) continue;
    gesehen.add(cur);
    if (Array.isArray(cur)) {
      for (const el of cur) if (el && typeof el === "object") stapel.push(el);
    } else {
      for (const k of Object.keys(cur)) {
        if (VERBOTENE_SCHLUESSEL.has(k)) return true;
        if (cur[k] && typeof cur[k] === "object") stapel.push(cur[k]);
      }
    }
  }
  return false;
}

async function jsonLesen(req) {
  const ct = String(req.headers.get("content-type") || "").toLowerCase();
  if (!ct.includes("application/json")) {
    return { fehler: fehlerAntwort(415, "MEDIENTYP", "Erwartet application/json.") };
  }
  const cl = Number(req.headers.get("content-length") || 0);
  if (cl > MAX_RUMPF_BYTES) {
    return { fehler: fehlerAntwort(413, "ZU_GROSS", "Anfrage überschreitet die erlaubte Größe.") };
  }
  let text;
  try {
    text = await req.text();
  } catch {
    return { fehler: fehlerAntwort(400, "RUMPF_FEHLER", "Anfragerumpf konnte nicht gelesen werden.") };
  }
  if (Buffer.byteLength(text, "utf8") > MAX_RUMPF_BYTES) {
    return { fehler: fehlerAntwort(413, "ZU_GROSS", "Anfrage überschreitet die erlaubte Größe.") };
  }
  let roh;
  try {
    roh = JSON.parse(text || "{}");
  } catch {
    return { fehler: fehlerAntwort(400, "UNGUELTIGES_JSON", "Anfragerumpf ist kein gültiges JSON.") };
  }
  if (!istObjekt(roh)) {
    return { fehler: fehlerAntwort(400, "UNGUELTIGES_JSON", "JSON-Objekt erwartet.") };
  }
  const proto = Object.getPrototypeOf(roh);
  if ((proto !== Object.prototype && proto !== null) || hatVerbotenenSchluessel(roh)) {
    return { fehler: fehlerAntwort(400, "SCHLUESSEL_VERBOTEN", "Unzulässiger Objektschlüssel.") };
  }
  if (zuTief(roh)) return { fehler: antwort(zuTiefRumpf(), 400) };
  return { daten: roh };
}

function klassenListeNormalisieren(roh) {
  if (Array.isArray(roh)) return roh.filter((e) => istObjekt(e));
  if (istObjekt(roh)) {
    return Object.entries(roh)
      .filter(([, v]) => istObjekt(v))
      .map(([key, v]) => ({ schluessel: v.schluessel || v.id || key, ...v }));
  }
  return [];
}

function leseHistorie(mandant) {
  if (Array.isArray(mandant.aufbewahrungHistorie)) return mandant.aufbewahrungHistorie;
  if (Array.isArray(mandant.fristenHistorie)) return mandant.fristenHistorie;
  if (istObjekt(mandant.aufbewahrung) && Array.isArray(mandant.aufbewahrung.fristenHistorie)) {
    return mandant.aufbewahrung.fristenHistorie;
  }
  if (istObjekt(mandant.aufbewahrung) && Array.isArray(mandant.aufbewahrung.historie)) {
    return mandant.aufbewahrung.historie;
  }
  return [];
}

function leseSperren(mandant) {
  const teile = [];
  if (Array.isArray(mandant.loeschsperren)) teile.push(...mandant.loeschsperren);
  if (istObjekt(mandant.aufbewahrung) && Array.isArray(mandant.aufbewahrung.loeschsperren)) {
    teile.push(...mandant.aufbewahrung.loeschsperren);
  }
  const gesehen = new Set();
  const raus = [];
  for (const s of teile) {
    if (!istObjekt(s)) { raus.push(s); continue; }
    const key = s.id !== undefined ? `${String(s.mandantId ?? "")}|${String(s.id)}|${String(s.status ?? "")}` : null;
    if (key !== null && gesehen.has(key)) continue;
    if (key !== null) gesehen.add(key);
    raus.push(s);
  }
  return raus;
}

function sperrenListeUngueltig(mandant) {
  if (Object.hasOwn(mandant, "loeschsperren") && mandant.loeschsperren !== undefined && !Array.isArray(mandant.loeschsperren)) return true;
  if (istObjekt(mandant.aufbewahrung)
    && Object.hasOwn(mandant.aufbewahrung, "loeschsperren")
    && mandant.aufbewahrung.loeschsperren !== undefined
    && !Array.isArray(mandant.aufbewahrung.loeschsperren)) {
    return true;
  }
  return false;
}

function zaehleAbgeschlosseneLoeschungen(mandant, aufb, rohAufb = {}) {
  const prot = Array.isArray(mandant.protokoll) ? mandant.protokoll : [];
  const eintraege = prot.filter((e) => e && typeof e.text === "string" && e.text.startsWith("Löschlauf"));
  const manuell = eintraege.length;
  const zuletzt = aufb && typeof aufb.zuletztGeraeumt === "string" ? aufb.zuletztGeraeumt : null;
  const zuletztGesperrt = rohAufb && Array.isArray(rohAufb.zuletztGesperrt)
    ? rohAufb.zuletztGesperrt.slice(0, 20)
    : (aufb && Array.isArray(aufb.zuletztGesperrt) ? aufb.zuletztGesperrt.slice(0, 20) : []);
  const gesamtObj = istObjekt(mandant.loeschzaehler) ? mandant.loeschzaehler : null;
  return {
    zuletztGeraeumt: zuletzt,
    laeufeGezaehlt: manuell,
    zuletztGesperrt,
    kategorien: gesamtObj
      ? {
        plandaten: Number(gesamtObj.plandaten) || 0,
        stammdaten: Number(gesamtObj.stammdaten) || 0,
        gruende: Number(gesamtObj.gruende) || 0,
        uebergaben: Number(gesamtObj.uebergaben) || 0,
        sonstige: Number(gesamtObj.sonstige) || 0,
      }
      : {
        plandaten: 0,
        stammdaten: 0,
        gruende: 0,
        uebergaben: 0,
        sonstige: 0,
      },
  };
}

function mandantUebersichtBauen(mandant, heuteTag) {
  const aufb = erweiterteFristen(mandant);
  const rohAufb = istObjekt(mandant.aufbewahrung) ? mandant.aufbewahrung : {};
  const aktiveFristen = { ...aufb };
  const sperren = leseSperren(mandant);
  const sperrenUngueltig = sperrenListeUngueltig(mandant);
  const mandantIdStr = mandant && mandant.id !== undefined ? String(mandant.id) : null;
  const historie = leseHistorie(mandant);
  const klassenBasis = klassenListeNormalisieren(BETRIEB_FRIST_KLASSEN);
  const regelSperren = gesperrteArten(LOESCHREGELN, heuteTag);
  const v = loeschVorschau(mandant, heuteTag, { gesperrt: regelSperren });
  const faelligeWiedervorlagen = sperrenWiedervorlageFaellig(sperren, heuteTag, mandantIdStr);
  const faelligeIds = new Set(
    (Array.isArray(faelligeWiedervorlagen) ? faelligeWiedervorlagen : [])
      .map((e) => (e && e.id !== undefined ? String(e.id) : ""))
      .filter(Boolean),
  );

  const klassen = klassenBasis.map((k) => {
    const schluessel = String(k.schluessel || k.id || k.feld || "");
    const feld = k.feld || schluessel;
    const standardWert = k.standardMonate ?? k.standard ?? null;
    const minWert = k.minMonate ?? k.min ?? null;
    const maxWert = k.maxMonate ?? k.max ?? null;
    const einheit = k.einheit || "monate";
    const aktivWert = Object.prototype.hasOwnProperty.call(rohAufb, feld) && rohAufb[feld] !== undefined
      ? rohAufb[feld]
      : (Object.prototype.hasOwn(aktiveFristen, feld) ? aktiveFristen[feld] : standardWert);
    const wertZahl = typeof aktivWert === "number" && Number.isFinite(aktivWert)
      ? aktivWert
      : (typeof aktivWert === "string" && /^\d+$/.test(aktivWert) ? Number(aktivWert) : null);
    const standardZahl = typeof standardWert === "number" ? standardWert : null;
    const minZahl = typeof minWert === "number" ? minWert : null;
    const maxZahl = typeof maxWert === "number" ? maxWert : null;
    const aktiveSperren = schluessel
      ? sperrenAktivFuerKlasse(sperren, schluessel, heuteTag, { mandantId: mandantIdStr })
      : [];
    const sperrenListe = Array.isArray(aktiveSperren) ? aktiveSperren : [];
    const istTage = einheit === "tage";
    const istMonate = einheit === "monate";
    return {
      schluessel,
      feld,
      label: k.label || k.name || k.titel || schluessel,
      beschreibung: k.beschreibung || k.hinweis || "",
      gruppe: k.gruppe || "betrieb",
      einheit,
      editierbar: k.editierbar === true,
      festeRegel: k.editierbar !== true,
      wert: wertZahl,
      standard: standardZahl,
      min: minZahl,
      max: maxZahl,
      wertMonate: istMonate ? wertZahl : null,
      standardMonate: istMonate ? standardZahl : null,
      minMonate: istMonate ? minZahl : null,
      maxMonate: istMonate ? maxZahl : null,
      ...(istTage ? {
        wertTage: wertZahl,
        standardTage: standardZahl,
        minTage: minZahl,
        maxTage: maxZahl,
      } : {}),
      startEreignis: k.startEreignis || k.fristbeginn || "",
      rechtsgrundlage: k.rechtsgrundlage || k.gesetzlich || null,
      loeschregel: k.loeschregel || k.regelId || null,
      naechsteBereinigung: k.naechsteBereinigung || null,
      gesperrt: sperrenListe.length > 0,
      aktiveSperrenAnzahl: sperrenListe.length,
    };
  });

  const bereinigteSperren = sperren
    .filter((sp) => istObjekt(sp) && (mandantIdStr === null || String(sp.mandantId) === mandantIdStr))
    .map((sp) => ({
      id: String(sp.id || ""),
      status: sp.status || (sp.aufgehobenAm ? "aufgehoben" : "aktiv"),
      grund: typeof sp.grund === "string" ? sp.grund : "",
      umfang: typeof sp.umfang === "string" ? sp.umfang : "klasse",
      klassen: Array.isArray(sp.klassen) ? sp.klassen.map(String) : (Array.isArray(sp.datenklassen) ? sp.datenklassen.map(String) : []),
      bezugsIds: Array.isArray(sp.bezugsIds) ? sp.bezugsIds.map(String) : [],
      verantwortlicheRolle: typeof sp.verantwortlicheRolle === "string" ? sp.verantwortlicheRolle : (typeof sp.verantwortlich === "string" ? sp.verantwortlich : "leitung"),
      angelegtAm: typeof sp.angelegtAm === "string" ? sp.angelegtAm : (typeof sp.erstelltAm === "string" ? sp.erstelltAm : null),
      gueltigAb: typeof sp.gueltigAb === "string" ? sp.gueltigAb : null,
      gueltigBis: typeof sp.gueltigBis === "string" ? sp.gueltigBis : null,
      wiedervorlageAm: typeof sp.wiedervorlageAm === "string" ? sp.wiedervorlageAm : null,
      wiedervorlageFaellig: sp.id ? faelligeIds.has(String(sp.id)) : false,
      aufgehobenAm: typeof sp.aufgehobenAm === "string" ? sp.aufgehobenAm : null,
      aufhebungsgrund: typeof sp.aufhebungsgrund === "string" ? sp.aufhebungsgrund : null,
    }));

  const bereinigteHistorie = historie
    .filter((h) => istObjekt(h))
    .map((h, i) => ({
      id: String(h.id || `hist-${i + 1}`),
      version: Number.isFinite(Number(h.version)) ? Number(h.version) : i + 1,
      zeitpunkt: typeof h.zeitpunkt === "string"
        ? h.zeitpunkt
        : (typeof h.zeitIso === "string" ? h.zeitIso : (typeof h.am === "string" ? h.am : null)),
      aktion: typeof h.aktion === "string" ? h.aktion : "fristen_setzen",
      rolle: typeof h.rolle === "string" ? h.rolle : "leitung",
      rechtsgrundlage: typeof h.rechtsgrundlage === "string"
        ? h.rechtsgrundlage
        : (typeof h.grundlage === "string" ? h.grundlage : ""),
      bestaetigt: h.bestaetigt === true,
      aenderungen: Array.isArray(h.aenderungen)
        ? h.aenderungen.filter((a) => istObjekt(a) && typeof a.klasse === "string").map((a) => {
          const def = Object.hasOwn(BETRIEB_FRIST_KLASSEN, a.klasse)
            ? /** @type {Record<string, any>} */ (BETRIEB_FRIST_KLASSEN)[a.klasse]
            : null;
          return {
            klasse: a.klasse,
            einheit: typeof a.einheit === "string" ? a.einheit : (def ? def.einheit : "monate"),
            vorher: a.vorher ?? null,
            nachher: a.nachher ?? null,
          };
        })
        : [],
      vorher: istObjekt(h.vorher) ? h.vorher : null,
      nachher: istObjekt(h.nachher) ? h.nachher : null,
      auswirkung: istObjekt(h.auswirkung) ? h.auswirkung : null,
    }))
    .slice(-100)
    .reverse();

  return {
    ok: true,
    stichtag: heuteTag,
    klassen,
    aktiveFristen,
    loeschsperren: bereinigteSperren,
    ...(sperrenUngueltig ? { loeschsperrenUngueltig: true } : {}),
    faelligeWiedervorlagen: Array.isArray(faelligeWiedervorlagen) ? faelligeWiedervorlagen.length : 0,
    historie: bereinigteHistorie,
    abgeschlosseneLoeschungen: zaehleAbgeschlosseneLoeschungen(mandant, aufb, rohAufb),
    nichtLoeschgruende: Array.isArray(NICHT_LOESCHGRUENDE) ? NICHT_LOESCHGRUENDE : Object.values(NICHT_LOESCHGRUENDE || {}),
    loeschvorschauSummen: {
      gesamtFaellig: Number(v.gesamt) || 0,
      personen: Array.isArray(v.personen) ? v.personen.length : 0,
      plandaten: (Number(v.planSumme) || 0) + (Number(v.aenderungen) || 0) + (Number(v.planNachtraege) || 0),
      gruende: (Number(v.gruende) || 0) + (Number(v.standort) || 0) + (Number(v.krankmeldungen) || 0) + (Number(v.abgewiesen) || 0),
      lohnunterlagenZurueckgehalten: Number(v.lohnunterlagenZurueckgehalten) || 0,
      uebergabenZurueckgehalten: Number(v.uebergabenZurueckgehalten) || 0,
    },
    schalter: {
      datenschutzModus: datenschutzModus(),
      loeschwirkungFreigegeben: loeschwirkungFreigegeben(),
      regelregisterWirksam: regelregisterWirksam(),
    },
  };
}

function aktualisiereMandantImBestand(bestand, mandantId, neuerMandant) {
  return {
    ...bestand,
    mandanten: bestand.mandanten.map((m) => (m && String(m.id) === String(mandantId) ? neuerMandant : m)),
  };
}

function ergebnisAusSperre(erg) {
  if (Array.isArray(erg)) return { liste: erg, eintrag: erg[erg.length - 1] || null };
  if (istObjekt(erg) && Array.isArray(erg.liste)) return { liste: erg.liste, eintrag: erg.sperre || erg.eintrag || null };
  if (istObjekt(erg) && Array.isArray(erg.sperren)) return { liste: erg.sperren, eintrag: erg.sperre || erg.eintrag || null };
  if (istObjekt(erg) && Array.isArray(erg.loeschsperren)) return { liste: erg.loeschsperren, eintrag: erg.sperre || erg.eintrag || null };
  return { liste: null, eintrag: null };
}

function ergebnisAusFristen(erg) {
  if (istObjekt(erg) && istObjekt(erg.werte)) return erg.werte;
  if (istObjekt(erg) && istObjekt(erg.fristen)) return erg.fristen;
  return istObjekt(erg) ? erg : null;
}

function fristValidierungPruefen(ergebnis) {
  if (ergebnis && ergebnis.ok === false) {
    return {
      ok: false,
      fehler: Array.isArray(ergebnis.fehler)
        ? ergebnis.fehler
        : [ergebnis.grund || ergebnis.meldung || "Die angegebenen Fristen liegen außerhalb der zulässigen Grenzen."],
    };
  }
  return { ok: true, fristen: ergebnisAusFristen(ergebnis) };
}

async function leitungAuthPruefen(req, store, { postPflicht = false, jetztMs = Date.now() } = {}) {
  const gelesen = await arbeitssitzungLesen(req, { store });
  const s = gelesen && gelesen.sitzung;
  if (!s) return { fehler: fehlerAntwort(401, "NICHT_ANGEMELDET", "Bitte zuerst anmelden.") };
  if (istSonderZugang(s) || s.rolle === "betreiber" || !sitzungsRolleBekannt(s.rolle)) {
    return { fehler: fehlerAntwort(403, "KEINE_BERECHTIGUNG", "Nur die Mandanten-Leitung darf Aufbewahrungsfristen verwalten.") };
  }
  const tor = await sitzungsRaumTor(store, s);
  if (tor) return { fehler: tor };

  let b;
  try {
    b = await bestandLesenStreng(store, s.bestand);
  } catch {
    return { fehler: fehlerAntwort(503, "BESTAND_UNLESBAR", "Mandantendaten derzeit nicht prüfbar.") };
  }
  const mandant = b && b.bestand ? eigenerMandant(b.bestand, s) : null;
  if (!mandant) return { fehler: fehlerAntwort(403, "KEIN_MANDANT", "Kein gültiger Mandant in dieser Sitzung.") };

  const rolle = wirksameRolle(s, b.bestand);
  if (rolle !== "leitung" || !darf(rolle, "org.edit")) {
    return { fehler: fehlerAntwort(403, "NUR_LEITUNG", "Diese Verwaltung steht ausschließlich der Leitung (org.edit) offen.") };
  }
  if (postPflicht) {
    if (s.zweifaktor !== true) {
      return {
        fehler: fehlerAntwort(
          403,
          "ZWEIFAKTOR_PFLICHT",
          "Für Änderungen oder Vorschauen ist eine Anmeldung mit zweitem Faktor erforderlich.",
          { zweifaktor: "neu-anmelden" },
        ),
      };
    }
    if (!sitzungFrisch(s, jetztMs)) {
      return {
        fehler: fehlerAntwort(
          401,
          "SITZUNG_NICHT_FRISCH",
          "Diese Aktion erfordert eine frische Anmeldung (< 20 Minuten). Bitte neu anmelden.",
          { neuAnmelden: true },
        ),
      };
    }
  }
  return {
    sitzung: s,
    k: kennungPerson(s),
    raum: String(s.bestand),
    mandantId: String(mandant.id),
    rolle,
    gelesen: b,
    mandant,
  };
}

async function betreiberAuthPruefen(req, store, jetztMs = Date.now()) {
  const s = (await arbeitssitzungLesen(req, { store })).sitzung;
  if (!s) return { fehler: fehlerAntwort(401, "NICHT_ANGEMELDET", "Nicht angemeldet.") };
  if (s.rolle !== "betreiber") return { fehler: fehlerAntwort(403, "NUR_BETREIBER", "Nur für den Betreiber.") };
  if (istSonderZugang(s)) return { fehler: fehlerAntwort(403, "KEINE_BERECHTIGUNG", "Keine Berechtigung.") };
  if (qaBetreiberRaum(s)) {
    return {
      fehler: fehlerAntwort(
        403,
        "QA_RAUM_VERWEIGERT",
        "Die S-9-Erstfreigabe-Vorlage ist für raumgebundene QA-Betreibersitzungen gesperrt.",
      ),
    };
  }
  if (s.zweifaktor !== true) {
    try {
      await sitzungBeenden(merkmalAus(req));
    } catch {
      return { fehler: fehlerAntwort(503, "SITZUNG_FEHLER", "Sitzung konnte nicht beendet werden. Bitte erneut anmelden.") };
    }
    return {
      fehler: fehlerAntwort(
        401,
        "ZWEIFAKTOR_PFLICHT",
        "Für Betreiber ist ein zweiter Faktor Pflicht. Bitte neu anmelden.",
        { zweifaktor: "neu-anmelden" },
      ),
    };
  }
  if (!sitzungFrisch(s, jetztMs)) {
    return {
      fehler: fehlerAntwort(
        401,
        "SITZUNG_NICHT_FRISCH",
        "Diese Ansicht erfordert eine frische Betreiber-Anmeldung (< 20 Minuten).",
        { neuAnmelden: true },
      ),
    };
  }
  return { sitzung: s, k: kennungPerson(s) };
}

/**
 * Kern-Handler (exportiert für deterministische Prüfungen mit injizierten Abhängigkeiten).
 * @param {Request} req
 * @param {{ store?: any, faktorPruefFn?: Function, jetztMs?: number }} [optionen]
 */
export async function aufbewahrungVerwaltungBehandeln(req, optionen = {}) {
  let url;
  try {
    url = new URL(req.url);
  } catch {
    return fehlerAntwort(400, "UNGUELTIGE_URL", "Anfrageadresse ist ungültig.");
  }
  const pfad = url.pathname;
  const istVerwaltung = pfad === "/api/aufbewahrung-verwaltung";
  const istBetreiberVorlage = pfad === "/api/betreiber/s9-erstfreigabe-vorlage";
  if (!istVerwaltung && !istBetreiberVorlage) {
    return fehlerAntwort(404, "NICHT_GEFUNDEN", "Gibt es nicht.");
  }

  const store = optionen.store || getStore({ name: "centric", consistency: "strong" });
  const jetztMs = Number.isFinite(optionen.jetztMs) ? optionen.jetztMs : Date.now();
  const heuteTag = betriebstag(new Date(jetztMs));

  /* ---------- Route 2: GET /api/betreiber/s9-erstfreigabe-vorlage ---------- */
  if (istBetreiberVorlage) {
    if (req.method !== "GET") {
      return antwort({ ok: false, code: "METHODE", fehler: "Nur GET erlaubt." }, 405, { allow: "GET" });
    }
    const auth = await betreiberAuthPruefen(req, store, jetztMs);
    if (auth.fehler) return auth.fehler;
    const bz = await bremse("lesen", auth.k);
    if (!bz.frei) return zuVielAntwort(bz.wartet);

    try {
      const schalter = {
        CENTRIC_DATENSCHUTZLAUF: datenschutzModus(),
        CENTRIC_LOESCHWIRKUNG_FREIGABE: loeschwirkungFreigegeben(),
        CENTRIC_REGELREGISTER_WIRKSAM: regelregisterWirksam(),
      };
      const klassenUebersicht = datenklassenUebersicht(LOESCHREGELN, heuteTag);
      const laufErgebnis = await store.get("datenschutzlauf:letzter", { type: "json" }).catch(() => null);
      const s9Hinweis = laufErgebnis && istObjekt(laufErgebnis.s9ErstfreigabeHinweis)
        ? laufErgebnis.s9ErstfreigabeHinweis
        : null;
      const sicherungenMeta = laufErgebnis ? {
        gesamt: s9Hinweis && Number.isFinite(s9Hinweis.sicherungenGesamt) ? s9Hinweis.sicherungenGesamt : 0,
        faellig: laufErgebnis.sicherungenFaellig,
        geloescht: laufErgebnis.sicherungenGeloescht,
        zurueckgehalten: laufErgebnis.sicherungenZurueckgehalten,
        ohneAlter: laufErgebnis.sicherungenOhneAlter,
        aelterAls30Tage: s9Hinweis ? s9Hinweis.sicherungenAelterAls30Tage : 0,
        aelterAls90Tage: s9Hinweis ? s9Hinweis.sicherungenAelterAls90Tage : laufErgebnis.sicherungenAelterHoechstalter,
        behaltenTrotzAlter: laufErgebnis.sicherungenAelterHoechstalterBehalten,
        letzteVerwendbareGesichert: s9Hinweis && typeof s9Hinweis.letzteVerwendbareGesichert === "boolean"
          ? s9Hinweis.letzteVerwendbareGesichert
          : null,
        alterWarnung: laufErgebnis.sicherungenAlterWarnung === true || Boolean(s9Hinweis && s9Hinweis.alterWarnung === true),
      } : null;
      const loeschsperrenMeta = laufErgebnis && Number.isFinite(laufErgebnis.loeschsperrenAktiv)
        ? { anzahlAktiv: laufErgebnis.loeschsperrenAktiv }
        : (laufErgebnis ? {
          anzahlAktiv: Array.isArray(laufErgebnis.zurueckgehalten) ? laufErgebnis.zurueckgehalten.length : 0,
        } : null);
      const staffelStatus = {
        staffel: SICHERUNGS_STAFFEL_VARIANTE_1,
        ...(laufErgebnis && istObjekt(laufErgebnis.sicherungsplanAuswahl)
          ? { auswahl: laufErgebnis.sicherungsplanAuswahl }
          : {}),
      };
      const vorlage = erstelleErstfreigabeVorlage({
        laufErgebnis: istObjekt(laufErgebnis) ? laufErgebnis : null,
        sicherungen: sicherungenMeta,
        loeschsperren: loeschsperrenMeta,
        staffelStatus,
        acronisNachweisStatus: ACRONIS_IONOS_OP10,
        jetztIso: new Date(jetztMs).toISOString(),
      });
      await protokoll("lesen", auth.k, "ok", "s9:erstfreigabe-vorlage").catch(() => {});
      return antwort({
        ok: true,
        stichtag: heuteTag,
        keineKundendaten: true,
        vorlage,
        sicherungsStaffel: SICHERUNGS_STAFFEL_VARIANTE_1,
        acronisModell: ACRONIS_IONOS_OP10,
        offeneNachweise: ["Q4", "Q5"],
        datenklassenUebersicht: klassenUebersicht,
        schalter,
      });
    } catch {
      return fehlerAntwort(503, "VORLAGE_FEHLER", "Die §11-Erstfreigabe-Vorlage konnte derzeit nicht erstellt werden.");
    }
  }

  /* ---------- Route 1: GET /api/aufbewahrung-verwaltung ---------- */
  if (req.method === "GET") {
    const auth = await leitungAuthPruefen(req, store, { postPflicht: false, jetztMs });
    if (auth.fehler) return auth.fehler;
    const bz = await bremse("lesen", auth.k);
    if (!bz.frei) return zuVielAntwort(bz.wartet);

    try {
      return antwort(mandantUebersichtBauen(auth.mandant, heuteTag));
    } catch {
      return fehlerAntwort(503, "AUFBEWAHRUNG_FEHLER", "Aufbewahrungsdaten derzeit nicht verfügbar.");
    }
  }

  /* ---------- Route 1: POST /api/aufbewahrung-verwaltung ---------- */
  if (req.method !== "POST") {
    return antwort({ ok: false, code: "METHODE", fehler: "Nur GET oder POST erlaubt." }, 405, { allow: "GET, POST" });
  }
  if (!herkunftErlaubt(req)) {
    return fehlerAntwort(403, "HERKUNFT_ABGEWIESEN", "Diese Anfrage kommt nicht von der Anwendung.");
  }

  const auth = await leitungAuthPruefen(req, store, { postPflicht: true, jetztMs });
  if (auth.fehler) return auth.fehler;

  const parsed = await jsonLesen(req);
  if (parsed.fehler) return parsed.fehler;
  const d = parsed.daten;

  const aktion = typeof d.aktion === "string" ? d.aktion.trim() : "";
  if (!ERLAUBTE_AKTIONEN.has(aktion)) {
    return fehlerAntwort(400, "AKTION_UNGUELTIG", "Unbekannte Aktion.");
  }
  const erlaubteFelder = ERLAUBTE_FELDER_JE_AKTION[aktion];
  if (Object.getOwnPropertyNames(d).some((feld) => !erlaubteFelder.has(feld))) {
    return fehlerAntwort(400, "FELD_UNZULAESSIG", "Unzulässiges Feld im Anfragekörper.");
  }

  /* Rein lesende Vorschau: kein 2FA-Code verbraucht, keine Schreibsperre, null Änderungen. */
  if (aktion === "vorschau") {
    const bz = await bremse("lesen", auth.k);
    if (!bz.frei) return zuVielAntwort(bz.wartet);
    const zielAktion = d.zielAktion === undefined ? "fristen_setzen" : String(d.zielAktion).trim();
    if (!VORSCHAU_ZIEL_AKTIONEN.has(zielAktion)) {
      return fehlerAntwort(400, "AKTION_UNGUELTIG", "Unbekannte Zielaktion für die Vorschau.");
    }
    const aktuelle = erweiterteFristen(auth.mandant);
    const rohAufb = istObjekt(auth.mandant.aufbewahrung) ? auth.mandant.aufbewahrung : {};
    let zielFristen;
    if (zielAktion === "standard_zuruecksetzen") {
      if (d.fristen !== undefined) {
        return fehlerAntwort(400, "FELD_UNZULAESSIG", "Bei Standardrücksetzung dürfen keine Einzelfristen angegeben werden.");
      }
      const std = fristenAufStandard("alle");
      zielFristen = ergebnisAusFristen(std) || std;
    } else {
      if (!istObjekt(d.fristen)) {
        return fehlerAntwort(400, "FRISTEN_FEHLEN", "Bitte die zu prüfenden Fristwerte als Objekt angeben.");
      }
      // Bei Teiländerungen auch die individuellen Block-3/4-Werte behalten.
      // Fehlende Felder validiert der Bestand gegen die echten Rohwerte.
      const val = fristValidierungPruefen(validiereBetriebsFristen(d.fristen, { mandant: auth.mandant }));
      if (!val.ok) {
        return fehlerAntwort(422, "FRIST_UNGUELTIG", val.fehler[0], { fehlerListe: val.fehler });
      }
      zielFristen = val.fristen || { ...aktuelle, ...d.fristen };
    }
    const vorschauErg = fristenAenderungVorschau(auth.mandant, zielFristen, heuteTag);
    if (!vorschauErg || vorschauErg.ok === false) {
      const msg = vorschauErg && Array.isArray(vorschauErg.fehler) ? vorschauErg.fehler[0] : "Die Auswirkungsvorschau konnte nicht erstellt werden.";
      return fehlerAntwort(422, "FRIST_UNGUELTIG", msg, { fehlerListe: vorschauErg && vorschauErg.fehler ? vorschauErg.fehler : [msg] });
    }
    const hatVerkuerzung = istVerkuerzungOderAbsenkung(aktuelle, rohAufb, zielFristen, vorschauErg);
    const vorschauToken = berechneVorschauToken({
      zielAktion,
      auth,
      heuteTag,
      mandant: auth.mandant,
      zielFristen,
      auswirkung: vorschauErg,
    });
    return antwort({
      ok: true,
      aktion: "vorschau",
      zielAktion,
      nurLesend: true,
      stichtag: heuteTag,
      aktuelleFristen: aktuelle,
      vorgeschlageneFristen: zielFristen,
      hatVerkuerzung,
      vorschauToken,
      vorschau: vorschauErg,
    });
  }

  /* Ungültiges Vorschau-Token früh abweisen, bevor ein 2FA-Code verbraucht wird. */
  if ((aktion === "fristen_setzen" || aktion === "standard_zuruecksetzen")
    && d.vorschauToken !== undefined
    && (typeof d.vorschauToken !== "string" || !VORSCHAU_TOKEN_MUSTER.test(d.vorschauToken))) {
    return fehlerAntwort(400, "VORSCHAU_TOKEN_UNGUELTIG", "Die übermittelte Vorschau-Kennung ist ungültig. Bitte eine neue Vorschau erstellen.");
  }

  /* Ab hier: wirksame Änderungen — frischer 2FA-Code Pflicht. */
  const bz = await bremse("schreiben", auth.k);
  if (!bz.frei) return zuVielAntwort(bz.wartet);

  const pruefer = typeof optionen.faktorPruefFn === "function" ? optionen.faktorPruefFn : berichtigungFaktorFrisch;
  const fCheck = await pruefer({
    store,
    k: auth.k,
    sitzung: auth.sitzung,
    code: d.zweifaktor ?? d.code,
  });
  if (!fCheck || fCheck.ok !== true) {
    await protokoll("zweifaktor", auth.k, "abgewiesen", `aufbewahrung:${aktion}`).catch(() => {});
    return fehlerAntwort(
      (fCheck && fCheck.status) || 403,
      "ZWEIFAKTOR_UNGUELTIG",
      (fCheck && fCheck.fehler) || "Bitte einen aktuellen 6-stelligen 2FA-Code aus der App eingeben.",
      { ...(fCheck && fCheck.zweifaktor ? { zweifaktor: fCheck.zweifaktor } : {}) },
    );
  }

  const jetztIso = new Date(jetztMs).toISOString();

  if (aktion === "fristen_setzen" || aktion === "standard_zuruecksetzen") {
    if (!istText(d.rechtsgrundlage, 5, 500)) {
      return fehlerAntwort(422, "RECHTSGRUNDLAGE_FEHLT", "Bitte eine nachvollziehbare Rechtsgrundlage (5 bis 500 Zeichen) angeben.");
    }
    if (d.bestaetigt !== true) {
      return fehlerAntwort(422, "BESTAETIGUNG_FEHLT", "Bitte die Bestätigung für die Friständerung ausdrücklich aktivieren.");
    }
    if (aktion === "fristen_setzen" && !istObjekt(d.fristen)) {
      return fehlerAntwort(400, "FRISTEN_FEHLEN", "Bitte die neuen Fristwerte angeben.");
    }

    const ergebnis = await unterRaumsperre(auth.raum, async () => {
      const frischGelesen = await bestandLesenStreng(store, auth.raum);
      const mandant = frischGelesen && frischGelesen.bestand ? eigenerMandant(frischGelesen.bestand, auth.sitzung) : null;
      if (!mandant) return { fehler: fehlerAntwort(403, "KEIN_MANDANT", "Mandant nicht mehr verfügbar.") };
      const rolle = wirksameRolle(auth.sitzung, frischGelesen.bestand);
      if (rolle !== "leitung" || !darf(rolle, "org.edit")) {
        return { fehler: fehlerAntwort(403, "NUR_LEITUNG", "Berechtigung (org.edit) liegt nicht mehr vor.") };
      }

      const aktuelle = erweiterteFristen(mandant);
      const rohAufb = istObjekt(mandant.aufbewahrung) ? mandant.aufbewahrung : {};
      let zielFristen;
      if (aktion === "standard_zuruecksetzen") {
        const std = fristenAufStandard("alle");
        zielFristen = ergebnisAusFristen(std) || std;
      } else {
        const val = fristValidierungPruefen(validiereBetriebsFristen(d.fristen, { mandant }));
        if (!val.ok) {
          return { fehler: fehlerAntwort(422, "FRIST_UNGUELTIG", val.fehler[0], { fehlerListe: val.fehler }) };
        }
        zielFristen = val.fristen || { ...aktuelle, ...d.fristen };
      }

      const auswirkung = fristenAenderungVorschau(mandant, zielFristen, heuteTag);
      if (!auswirkung || auswirkung.ok === false) {
        const msg = auswirkung && Array.isArray(auswirkung.fehler) ? auswirkung.fehler[0] : "Die Auswirkung konnte nicht berechnet werden.";
        return { fehler: fehlerAntwort(422, "FRIST_UNGUELTIG", msg, { fehlerListe: auswirkung && auswirkung.fehler ? auswirkung.fehler : [msg] }) };
      }

      /* Schluss zwischen Vorschau und Speicherung: Bei jeder Verkürzung (einschl. Rücknahme
         einer gesetzten Frist auf null) und jeder Standardrücksetzung muss das angezeigte
         Vorschau-Token exakt zum frischen Stand unter der Raumsperre passen. */
      const mussVorschauPruefen = aktion === "standard_zuruecksetzen"
        || istVerkuerzungOderAbsenkung(aktuelle, rohAufb, zielFristen, auswirkung);
      if (mussVorschauPruefen || d.vorschauToken !== undefined) {
        if (typeof d.vorschauToken !== "string" || !VORSCHAU_TOKEN_MUSTER.test(d.vorschauToken)) {
          return {
            fehler: fehlerAntwort(
              409,
              "VORSCHAU_ERFORDERLICH",
              "Für Verkürzungen oder das Zurücksetzen auf Standardwerte ist zuerst eine aktuelle Auswirkungsvorschau erforderlich.",
            ),
          };
        }
        const erwartetesToken = berechneVorschauToken({
          zielAktion: aktion,
          auth,
          heuteTag,
          mandant,
          zielFristen,
          auswirkung,
        });
        if (!tokenGleich(d.vorschauToken, erwartetesToken)) {
          return {
            fehler: fehlerAntwort(
              409,
              "VORSCHAU_VERALTET",
              "Betrieb, Berechtigung, Fristen, Einheiten, Sperren oder Auswirkungen haben sich seit der Vorschau geändert. Bitte eine aktuelle Vorschau erstellen.",
            ),
          };
        }
      }

      const histErg = fristenHistorieAnhaengen(mandant, {
        vorher: aktuelle,
        nachher: zielFristen,
        durch: "leitung",
        rolle: "leitung",
        grundlage: d.rechtsgrundlage.trim(),
        bestaetigt: true,
        zeitIso: jetztIso,
      });
      if (istObjekt(histErg) && histErg.ok === false) {
        return { fehler: fehlerAntwort(422, "HISTORIE_FEHLER", (Array.isArray(histErg.fehler) ? histErg.fehler[0] : histErg.fehler) || "Änderungshistorie ungültig.") };
      }
      const neuHistorie = istObjekt(histErg) && histErg.mandant && istObjekt(histErg.mandant.aufbewahrung) && Array.isArray(histErg.mandant.aufbewahrung.fristenHistorie)
        ? histErg.mandant.aufbewahrung.fristenHistorie
        : [...leseHistorie(mandant), ...(istObjekt(histErg) && histErg.eintrag ? [histErg.eintrag] : [])];

      /* Bewahrt Protokoll-/Sperr-Metadaten; löst KEINE automatische Massenlöschung aus. */
      const neuAufbewahrung = {
        ...rohAufb,
        ...zielFristen,
        fristenHistorie: neuHistorie,
        ...(rohAufb.zuletztGeraeumt ? { zuletztGeraeumt: rohAufb.zuletztGeraeumt } : {}),
        ...(Array.isArray(rohAufb.zuletztGesperrt) ? { zuletztGesperrt: rohAufb.zuletztGesperrt } : {}),
      };

      const neuMandant = {
        ...mandant,
        aufbewahrung: neuAufbewahrung,
        aufbewahrungHistorie: neuHistorie,
      };

      const schreibErg = await bestandSchreiben(
        store,
        auth.raum,
        aktualisiereMandantImBestand(frischGelesen.bestand, auth.mandantId, neuMandant),
        { erwarteterStand: frischGelesen.stand, durch: "aufbewahrung-verwaltung" },
      );
      if (!schreibErg || schreibErg.ok === false) {
        return { fehler: fehlerAntwort(409, "KONFLIKT", "Die Daten wurden zwischenzeitlich geändert. Bitte neu laden und erneut prüfen.") };
      }
      return { mandant: neuMandant, auswirkung };
    });

    if (ergebnis.fehler) return ergebnis.fehler;
    await protokoll("schreiben", auth.k, "ok", `aufbewahrung:${aktion}`).catch(() => {});
    return antwort({
      ...mandantUebersichtBauen(ergebnis.mandant, heuteTag),
      aktion,
      auswirkung: ergebnis.auswirkung,
      keineMassenloeschung: true,
    });
  }

  if (aktion === "sperre_anlegen") {
    const gepr = sperreEingabePruefen(d);
    if (!gepr.ok) return fehlerAntwort(422, gepr.code, gepr.fehler);

    const ergebnis = await unterRaumsperre(auth.raum, async () => {
      const frischGelesen = await bestandLesenStreng(store, auth.raum);
      const mandant = frischGelesen && frischGelesen.bestand ? eigenerMandant(frischGelesen.bestand, auth.sitzung) : null;
      if (!mandant) return { fehler: fehlerAntwort(403, "KEIN_MANDANT", "Mandant nicht mehr verfügbar.") };
      const rolle = wirksameRolle(auth.sitzung, frischGelesen.bestand);
      if (rolle !== "leitung" || !darf(rolle, "org.edit")) {
        return { fehler: fehlerAntwort(403, "NUR_LEITUNG", "Berechtigung (org.edit) liegt nicht mehr vor.") };
      }

      const sperrErg = sperreAnlegen(leseSperren(mandant), {
        id: `sp-${heuteTag.replace(/-/g, "")}-${randomUUID().slice(0, 8)}`,
        mandantId: auth.mandantId,
        grund: gepr.grund,
        umfang: gepr.umfang,
        datenklassen: gepr.klassen,
        bezugsIds: gepr.bezugsIds,
        verantwortlich: gepr.verantwortlicheRolle,
        gueltigAb: gepr.gueltigAb || heuteTag,
        gueltigBis: gepr.gueltigBis || null,
        wiedervorlageAm: gepr.wiedervorlageAm,
        art: "weisung",
      }, { heuteIso: heuteTag, mandantId: auth.mandantId });
      if (istObjekt(sperrErg) && sperrErg.ok === false) {
        const msg = Array.isArray(sperrErg.fehler) ? sperrErg.fehler[0] : (sperrErg.fehler || sperrErg.grund);
        return { fehler: fehlerAntwort(422, "SPERRE_UNGUELTIG", msg || "Löschsperre konnte nicht angelegt werden.") };
      }
      const { liste } = ergebnisAusSperre(sperrErg);
      if (!liste) {
        return { fehler: fehlerAntwort(503, "SPERRE_FEHLER", "Löschsperre konnte nicht verarbeitet werden.") };
      }

      const neuMandant = {
        ...mandant,
        loeschsperren: liste,
        ...(istObjekt(mandant.aufbewahrung) && Array.isArray(mandant.aufbewahrung.loeschsperren)
          ? { aufbewahrung: { ...mandant.aufbewahrung, loeschsperren: liste } }
          : {}),
      };
      const schreibErg = await bestandSchreiben(
        store,
        auth.raum,
        aktualisiereMandantImBestand(frischGelesen.bestand, auth.mandantId, neuMandant),
        { erwarteterStand: frischGelesen.stand, durch: "aufbewahrung-verwaltung" },
      );
      if (!schreibErg || schreibErg.ok === false) {
        return { fehler: fehlerAntwort(409, "KONFLIKT", "Die Daten wurden zwischenzeitlich geändert. Bitte neu laden.") };
      }
      return { mandant: neuMandant };
    });

    if (ergebnis.fehler) return ergebnis.fehler;
    await protokoll("schreiben", auth.k, "ok", "aufbewahrung:sperre_anlegen").catch(() => {});
    return antwort({ ...mandantUebersichtBauen(ergebnis.mandant, heuteTag), aktion }, 201);
  }

  /* aktion === "sperre_aufheben" */
  const sperreId = typeof d.sperreId === "string" ? d.sperreId.trim() : "";
  if (!ID_MUSTER.test(sperreId)) {
    return fehlerAntwort(422, "SPERRE_ID_UNGUELTIG", "Bitte eine gültige Kennung der Löschsperre angeben.");
  }
  if (!istText(d.aufhebungsgrund, 5, 400)) {
    return fehlerAntwort(422, "AUFHEBUNGSGRUND_FEHLT", "Bitte einen Grund für die Aufhebung (5 bis 400 Zeichen) angeben.");
  }

  const ergebnis = await unterRaumsperre(auth.raum, async () => {
    const frischGelesen = await bestandLesenStreng(store, auth.raum);
    const mandant = frischGelesen && frischGelesen.bestand ? eigenerMandant(frischGelesen.bestand, auth.sitzung) : null;
    if (!mandant) return { fehler: fehlerAntwort(403, "KEIN_MANDANT", "Mandant nicht mehr verfügbar.") };
    const rolle = wirksameRolle(auth.sitzung, frischGelesen.bestand);
    if (rolle !== "leitung" || !darf(rolle, "org.edit")) {
      return { fehler: fehlerAntwort(403, "NUR_LEITUNG", "Berechtigung (org.edit) liegt nicht mehr vor.") };
    }

    const sperrErg = sperreAufheben(leseSperren(mandant), sperreId, {
      am: heuteTag,
      aufhebungsgrund: d.aufhebungsgrund.trim(),
      aufgehobenVon: "leitung",
    }, { heuteIso: heuteTag, mandantId: auth.mandantId });
    if (istObjekt(sperrErg) && sperrErg.ok === false) {
      const msg = Array.isArray(sperrErg.fehler) ? sperrErg.fehler[0] : (sperrErg.fehler || sperrErg.grund);
      return {
        fehler: fehlerAntwort(
          sperrErg.status || 422,
          sperrErg.code || "SPERRE_AUFHEBEN_FEHLER",
          msg || "Löschsperre konnte nicht aufgehoben werden.",
        ),
      };
    }
    const { liste } = ergebnisAusSperre(sperrErg);
    if (!liste) {
      return { fehler: fehlerAntwort(404, "SPERRE_NICHT_GEFUNDEN", "Löschsperre wurde nicht gefunden.") };
    }

    const neuMandant = {
      ...mandant,
      loeschsperren: liste,
      ...(istObjekt(mandant.aufbewahrung) && Array.isArray(mandant.aufbewahrung.loeschsperren)
        ? { aufbewahrung: { ...mandant.aufbewahrung, loeschsperren: liste } }
        : {}),
    };
    const schreibErg = await bestandSchreiben(
      store,
      auth.raum,
      aktualisiereMandantImBestand(frischGelesen.bestand, auth.mandantId, neuMandant),
      { erwarteterStand: frischGelesen.stand, durch: "aufbewahrung-verwaltung" },
    );
    if (!schreibErg || schreibErg.ok === false) {
      return { fehler: fehlerAntwort(409, "KONFLIKT", "Die Daten wurden zwischenzeitlich geändert. Bitte neu laden.") };
    }
    return { mandant: neuMandant };
  });

  if (ergebnis.fehler) return ergebnis.fehler;
  await protokoll("schreiben", auth.k, "ok", "aufbewahrung:sperre_aufheben").catch(() => {});
  return antwort({ ...mandantUebersichtBauen(ergebnis.mandant, heuteTag), aktion });
}

export default async (req) => aufbewahrungVerwaltungBehandeln(req);

export const config = {
  path: ["/api/aufbewahrung-verwaltung", "/api/betreiber/s9-erstfreigabe-vorlage"],
  rumpfMax: 32768,
  lesegrenze: true,
};
