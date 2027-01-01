import { getStore } from "../lib/ablage.mjs";
import { bremse, kennung, kennungPerson, herkunftErlaubt, zuVielAntwort, protokoll } from "../lib/schutz.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import { bestandLesen, bestandLesenStreng, voruebergehend } from "../lib/bestand.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { sitzungsRaumTor } from "../lib/loeschbuch.mjs";
import { darf, wirksameRolle, sitzungsRolleBekannt, eigenerMandant } from "../lib/rechte.mjs";
import { rollenSitzungOhneFaktor } from "../lib/betreiber-zweifaktor.mjs";
import { sitzungBeenden, merkmalAus } from "../lib/sitzungen.mjs";
import { unterRaumsperre } from "../lib/raumsperre.mjs";
import {
  AKTIVE_Z5_BRANCHENPAKETE,
  ARBZG_HARTE_GRENZEN,
  BRANCHENREGELWERK_SCHEMA_VERSION,
  BRANCHENREGELWERK_VORLAGEN,
  FAMILIEN,
  MAX_IMPORT_BYTES,
  MAX_REGELWERKE_JE_MANDANT,
  REGELREGISTER_WIRKSAM_STANDARD,
  Z5_BRANCHENPAKET_PROFILE,
  berechneRegelwerkPruefsumme,
  bereinigeBranchenregelwerkFuerBetriebsrat,
  bereinigeBranchenregelwerkVorlaeufig,
  branchenregelwerkeSchluessel,
  erkenneRegelwerkKonflikte,
  erklaereRegelwerkKonflikte,
  exportiereBranchenregelwerk,
  importiereBranchenregelwerk,
  pruefePlanMitBranchenregelwerk,
  pruefeVersionsKette,
  regelwerkFreigabeBereitschaft,
  validiereBranchenregelwerk,
  waehleRegelwerkFuerStichtag,
} from "../lib/branchenregelwerke.mjs";
import { regelregisterWirksam, regelregisterFreigabeStatus } from "../lib/regelregister.mjs";
import { registerLesen } from "../lib/regelregister-ablage.mjs";
import { PEBEM_STANDARD_VERSIONEN, PEBEM_VERSORGUNGSFORMEN } from "../lib/modul-pebem.mjs";
import { PEBEM_BUNDESANHALTSWERTE_S113C, branchenTarifdatenReferenz, tarifdatenKatalogReferenz } from "../lib/tarifdaten/index.mjs";

/* ==========================================================================
   HTTP-ENDPUNKT: BRANCHENREGELWERKE (BDSW & AVR Diakonie)

     GET  /api/branchenregelwerke[?mandantId=...]
          Lesen für leitung, planer und betriebsrat (eigener Betrieb).
     POST /api/branchenregelwerke
          { aktion: "pruefen" | "speichern" | "importieren" | "exportieren" | "loeschen", ... }
          Ausschließlich Leitung (org.edit), kein Demo-Schreiben.

   Schutz:
     - Arbeitssitzung + sitzungsRaumTor + 2FA-Pflichtcheck (fail-closed)
     - Herkunftsprüfung (CSRF) auf POST
     - Rate-Limit (`bremse("lesen"|"schreiben")`)
     - Strenge Mandantenisolation (eigenerMandant; fremde mandantId -> 404)
     - Persistenz getrennt je Betrieb (`branchenregelwerke:<raum>:<Hash>`)
   ========================================================================== */

const PFAD = "/api/branchenregelwerke";
const RUMPF_MAX = MAX_IMPORT_BYTES + 16 * 1024;
const LESE_ROLLEN = new Set(["leitung", "planer", "betriebsrat"]);
const FREMD = (s) => s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true;
const hat = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const PEBEM_STANDARD = PEBEM_STANDARD_VERSIONEN[0];
const PEBEM_UEBERSICHT = Object.freeze({
  rechtsgrundlage: "§ 113c SGB XI (PeBeM)",
  versorgungsformGeltung: "vollstationaer",
  abgrenzungFn12Code: "FN-12",
  schreibbar: false,
  sperrt: false,
  pruefstatus: PEBEM_STANDARD ? PEBEM_STANDARD.pruefstatus : "vorlaeufig",
  versorgungsformen: PEBEM_VERSORGUNGSFORMEN,
  standardVersionen: PEBEM_STANDARD_VERSIONEN,
  bundesanhaltswerte: PEBEM_BUNDESANHALTSWERTE_S113C,
  hinweis: "Nur lesende Übersicht — gilt ausschließlich für vollstationäre Pflegeeinrichtungen (ambulante Pflege FN-12 strikt getrennt). Bundesrechtliche § 113c-VZÄ-Obergrenzen (alle 15 gesetzlichen Obergrenzen vollständig hinterlegt) sind KEINE Mindestpersonalausstattung und KEINE bundeseinheitliche Mindest-Fachkraftquote; landesrechtliche Mindestausstattungen, Fachkraft-Zielanteile und Landesrahmenverträge bleiben extern zu prüfen (null/vorläufig).",
});

const store = () => getStore({ name: "centric", consistency: "strong" });

const antwort = (daten, status = 200, extraKopf = {}) => new Response(JSON.stringify(daten), {
  status,
  headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    ...extraKopf,
  },
});

const verboten = (text = "Keine Berechtigung.") => antwort({ ok: false, fehler: text }, 403);
const nichtGefunden = () => antwort({ ok: false, fehler: "Gibt es nicht." }, 404);
const TAG_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const HEX64_RE = /^[0-9a-f]{64}$/;
const tagGueltig = (t) => {
  if (typeof t !== "string" || !TAG_RE.test(t)) return false;
  const d = new Date(`${t}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === t;
};

function pruefeEintragIntegritaet(eintrag) {
  if (!eintrag || typeof eintrag !== "object" || !eintrag.regelwerk || typeof eintrag.regelwerk !== "object" || Array.isArray(eintrag.regelwerk)) {
    return { ok: false, code: "REGELWERK_FEHLT", warnung: "Gespeichertes Regelwerk fehlt oder ist beschädigt." };
  }
  const gespeichert = eintrag.pruefsumme;
  if (typeof gespeichert !== "string" || !HEX64_RE.test(gespeichert)) {
    return { ok: false, code: "PRUEFSUMME_FEHLT", warnung: "Gespeicherte Prüfsumme fehlt oder hat ein ungültiges Format." };
  }
  let berechnet;
  try {
    berechnet = berechneRegelwerkPruefsumme(eintrag.regelwerk);
  } catch {
    return { ok: false, code: "PRUEFSUMME_FEHLGESCHLAGEN", warnung: "Prüfsumme konnte nicht berechnet werden (Inhalt beschädigt)." };
  }
  if (gespeichert !== berechnet) {
    return { ok: false, code: "PRUEFSUMME_ABWEICHUNG", warnung: "Gespeicherte Prüfsumme stimmt nicht mit dem Regelwerksinhalt überein (mögliche Manipulation oder Beschädigung)." };
  }
  return { ok: true, code: "OK", warnung: null };
}

async function regelregisterAnkerVorhanden() {
  try {
    const gelesen = await registerLesen(store(), { mitAnker: true });
    return gelesen.ok === true && gelesen.verankert === true;
  } catch {
    return false;
  }
}

function eintragBereinigen(regelwerk, pruefsumme, gespeichertAm, durchRolle, durchId = null) {
  const gueltigAb = typeof regelwerk.gueltigAb === "string"
    ? regelwerk.gueltigAb
    : (typeof regelwerk.gueltigVon === "string" ? regelwerk.gueltigVon : null);
  const gueltigBis = typeof regelwerk.gueltigBis === "string" ? regelwerk.gueltigBis : null;
  const durchText = (typeof durchId === "string" || (typeof durchId === "number" && Number.isFinite(durchId)))
    ? String(durchId).trim()
    : "";
  const autorId = /^[A-Za-z0-9._:-]{1,64}$/.test(durchText) ? durchText : null;
  return {
    id: regelwerk.id,
    familie: regelwerk.familie,
    name: regelwerk.name,
    version: typeof regelwerk.version === "string" ? regelwerk.version : null,
    gueltigAb,
    gueltigBis,
    pruefstatus: "vorlaeufig",
    pruefsumme,
    gespeichertAm,
    geaendertDurchRolle: durchRolle,
    ...(autorId ? { geaendertDurchId: autorId } : {}),
    regelwerk: { ...regelwerk, pruefstatus: "vorlaeufig", grundgeruest: true },
  };
}

export default async function branchenregelwerke(req) {
  const url = new URL(req.url);
  if (url.pathname !== PFAD) return nichtGefunden();
  if (req.method !== "GET" && req.method !== "POST") {
    return antwort({ ok: false, fehler: "Methode nicht erlaubt." }, 405, { allow: "GET, POST" });
  }
  if (req.method === "POST" && !herkunftErlaubt(req)) {
    return antwort({ ok: false, code: "HERKUNFT_ABGEWIESEN", fehler: "Anfrage stammt nicht von der Anwendung." }, 403);
  }

  try {
    const s = (await arbeitssitzungLesen(req, { store: store() })).sitzung;
    if (!s) return antwort({ ok: false, fehler: "Nicht angemeldet." }, 401);
    const tor = await sitzungsRaumTor(store(), s);
    if (tor) return tor;
    if (s.rolle === "betreiber" || !sitzungsRolleBekannt(s.rolle) || FREMD(s)) {
      return verboten();
    }
    if (req.method === "POST" && s.demo === true) {
      return verboten("Im Demobetrieb ist das Ändern von Branchenregelwerken gesperrt.");
    }

    const bz = await bremse(req.method === "POST" ? "schreiben" : "lesen", kennungPerson(s));
    if (!bz.frei) return zuVielAntwort(bz.wartet);

    if (req.method === "GET") {
      const gelesen = await bestandLesen(store(), s.bestand);
      const bestand = gelesen && gelesen.bestand;
      const rolle = wirksameRolle(s, bestand);
      if (rollenSitzungOhneFaktor(s, rolle)) {
        await sitzungBeenden(merkmalAus(req));
        return antwort({ ok: false, fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
      }
      if (!LESE_ROLLEN.has(rolle)) return verboten();
      const mandant = eigenerMandant(bestand, s);
      if (!mandant) return nichtGefunden();
      for (const param of ["mandantId", "stichtag", "familie", "branche", "land", "region", "paket"]) {
        if (url.searchParams.getAll(param).length > 1) {
          return antwort({ ok: false, code: "PARAMETER_DOPPELT", fehler: `Parameter „${param}“ darf nur einmal übergeben werden.` }, 422);
        }
      }
      const queryMandant = url.searchParams.get("mandantId");
      if (queryMandant !== null && String(queryMandant) !== String(mandant.id)) {
        return nichtGefunden();
      }
      const stichtagParam = url.searchParams.get("stichtag");
      if (stichtagParam !== null && !tagGueltig(stichtagParam)) {
        return antwort({ ok: false, code: "STICHTAG_UNGUELTIG", fehler: "Stichtag muss ein gültiges Datum (JJJJ-MM-TT) sein." }, 422);
      }
      const familieRoh = url.searchParams.get("familie");
      const familieParam = familieRoh !== null ? familieRoh.trim().toLowerCase() : null;
      if (familieParam !== null && !FAMILIEN.includes(familieParam)) {
        return antwort({ ok: false, code: "FAMILIE_UNGUELTIG", fehler: `Unbekannte Regelwerksfamilie (erlaubt: ${FAMILIEN.join(", ")}).` }, 422);
      }
      const brancheRoh = url.searchParams.get("branche");
      const brancheParam = brancheRoh !== null ? brancheRoh.trim().toLowerCase() : null;
      if (brancheParam !== null && !/^[a-z0-9][a-z0-9_.-]{0,63}$/.test(brancheParam)) {
        return antwort({ ok: false, code: "BRANCHE_UNGUELTIG", fehler: "Ungültiger Branchenfilter." }, 422);
      }
      const paketRoh = url.searchParams.get("paket");
      const paketParam = paketRoh !== null ? paketRoh.trim().toLowerCase() : null;
      if (paketParam !== null && !Object.prototype.hasOwnProperty.call(Z5_BRANCHENPAKET_PROFILE, paketParam)) {
        return antwort({ ok: false, code: "PAKET_UNGUELTIG", fehler: `Unbekanntes Branchenpaket (erlaubt: ${AKTIVE_Z5_BRANCHENPAKETE.join(", ")}).` }, 422);
      }
      const landRoh = url.searchParams.get("land");
      const landParam = landRoh !== null ? landRoh.trim().toUpperCase() : null;
      if (landParam !== null && !/^[A-Z]{2}$/.test(landParam)) {
        return antwort({ ok: false, code: "LAND_UNGUELTIG", fehler: "Bundesland-Filter muss ein zweistelliger Code (z. B. NW, BY) sein." }, 422);
      }
      const regionRoh = url.searchParams.get("region");
      const regionParam = regionRoh !== null ? regionRoh.trim().toLowerCase() : null;
      if (regionParam !== null && !/^[a-z0-9][a-z0-9_.-]{0,63}$/.test(regionParam)) {
        return antwort({ ok: false, code: "REGION_UNGUELTIG", fehler: "Ungültiger Regionsfilter." }, 422);
      }
      if ((landParam !== null || regionParam !== null) && paketParam === null) {
        return antwort({ ok: false, code: "PAKET_FEHLT", fehler: "Für „land“ oder „region“ muss auch ein gültiges Branchenpaket („paket“) angegeben werden." }, 422);
      }
      const tarifdatenReferenz = paketParam !== null
        ? branchenTarifdatenReferenz(paketParam, { stichtag: stichtagParam, land: landParam, region: regionParam })
        : null;
      if (paketParam !== null && !tarifdatenReferenz) {
        return antwort({ ok: false, code: "TARIFDATEN_FILTER_UNGUELTIG", fehler: "Ungültige Kombination aus Branchenpaket, Land, Region oder Stichtag." }, 422);
      }
      const filter = {
        ...(familieParam ? { familie: familieParam } : {}),
        ...(brancheParam ? { branche: brancheParam } : {}),
      };
      const key = branchenregelwerkeSchluessel(s.bestand, mandant.id);
      const abl = await store().get(key, { type: "json" });
      const rohListe = abl && Array.isArray(abl.regelwerke) ? abl.regelwerke : [];
      const integritaetsWarnungen = [];
      const liste = [];
      for (const rohEintrag of rohListe) {
        const status = pruefeEintragIntegritaet(rohEintrag);
        const aufbereitet = rolle === "betriebsrat"
          ? bereinigeBranchenregelwerkFuerBetriebsrat(rohEintrag)
          : rohEintrag;
        if (!aufbereitet) {
          if (!status.ok) {
            integritaetsWarnungen.push({ id: null, code: status.code, warnung: status.warnung });
          }
          continue;
        }
        liste.push({
          ...aufbereitet,
          integritaetOk: status.ok,
          integritaetCode: status.code,
          integritaetWarnung: status.warnung,
        });
        if (!status.ok) {
          integritaetsWarnungen.push({
            id: typeof aufbereitet.id === "string" ? aufbereitet.id : null,
            code: status.code,
            warnung: status.warnung,
          });
        }
      }
      const integritaet = {
        ok: integritaetsWarnungen.length === 0,
        fehlerAnzahl: integritaetsWarnungen.length,
        warnungen: integritaetsWarnungen,
      };
      const versionsKette = pruefeVersionsKette(liste, { stichtag: stichtagParam, ...filter });
      const versionsAuswahl = stichtagParam ? waehleRegelwerkFuerStichtag(liste, stichtagParam, filter) : null;
      await protokoll("lesen", kennung(req, s), "branchenregelwerke", `Liste: ${liste.length}`, { rolle, person: s.person, mandantId: mandant.id }).catch(() => {});
      return antwort({
        ok: true,
        schemaVersion: BRANCHENREGELWERK_SCHEMA_VERSION,
        arbzgGrenzen: ARBZG_HARTE_GRENZEN,
        vorlagen: BRANCHENREGELWERK_VORLAGEN,
        branchenPakete: AKTIVE_Z5_BRANCHENPAKETE,
        paketProfile: Z5_BRANCHENPAKET_PROFILE,
        regelwerke: liste,
        integritaet,
        stichtag: stichtagParam,
        filter: {
          familie: familieParam,
          branche: brancheParam,
          ...(paketParam !== null ? { paket: paketParam } : {}),
          ...(landParam !== null ? { land: landParam } : {}),
          ...(regionParam !== null ? { region: regionParam } : {}),
        },
        versionsKette,
        versionsAuswahl,
        pebem: PEBEM_UEBERSICHT,
        tarifdatenKatalog: tarifdatenKatalogReferenz({ stichtag: stichtagParam }),
        tarifdatenReferenz,
        regelregisterStatus: (() => {
          const rrStatus = regelregisterFreigabeStatus();
          const rrWirksam = rrStatus.regelregisterWirksam;
          return {
            wirksam: rrWirksam,
            standardSpiegel: REGELREGISTER_WIRKSAM_STANDARD,
            paritaetOk: rrWirksam === REGELREGISTER_WIRKSAM_STANDARD,
            freigabeSperre: rrWirksam ? null : "compile_time_lock",
            notAusRegelregister: rrStatus.notAusRegelregister,
            quelleRegelregister: rrStatus.quelleRegelregister,
          };
        })(),
        darfSchreiben: rolle === "leitung" && darf(rolle, "org.edit") && s.demo !== true,
      }, 200);
    }

    /* POST: Größe, JSON und Tiefe vor Raumsperre prüfen */
    const cl = Number(req.headers.get("content-length") || 0);
    if (Number.isFinite(cl) && cl > RUMPF_MAX) {
      return antwort({ ok: false, code: "ZU_GROSS", fehler: "Anfrage überschreitet die erlaubte Größe." }, 413);
    }
    const roh = await req.text();
    if (Buffer.byteLength(roh, "utf8") > RUMPF_MAX) {
      return antwort({ ok: false, code: "ZU_GROSS", fehler: "Anfrage überschreitet die erlaubte Größe." }, 413);
    }
    let rumpf;
    try {
      rumpf = JSON.parse(roh || "{}");
    } catch {
      return antwort({ ok: false, code: "UNGUELTIGES_JSON", fehler: "Ungültiges JSON." }, 400);
    }
    if (!rumpf || typeof rumpf !== "object" || Array.isArray(rumpf)) {
      return antwort({ ok: false, code: "UNGUELTIGES_JSON", fehler: "JSON-Objekt erwartet." }, 400);
    }
    if (zuTief(rumpf)) return antwort(zuTiefRumpf(), 400);
    if (hat(rumpf, "raum") || hat(rumpf, "bestand")) return nichtGefunden();

    return await unterRaumsperre(s.bestand, async () => {
      const frisch = await bestandLesenStreng(store(), s.bestand);
      const bestandFrisch = frisch && frisch.bestand;
      const rolleFrisch = wirksameRolle(s, bestandFrisch);
      if (rollenSitzungOhneFaktor(s, rolleFrisch)) {
        await sitzungBeenden(merkmalAus(req));
        return antwort({ ok: false, fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
      }
      if (rolleFrisch !== "leitung" || !darf(rolleFrisch, "org.edit")) {
        return verboten("Nur die Leitung darf Branchenregelwerke speichern, importieren oder prüfen.");
      }
      const mandant = eigenerMandant(bestandFrisch, s);
      if (!mandant) return nichtGefunden();
      if (hat(rumpf, "mandantId") && String(rumpf.mandantId) !== String(mandant.id)) {
        return nichtGefunden();
      }

      const key = branchenregelwerkeSchluessel(s.bestand, mandant.id);
      const abl = await store().get(key, { type: "json" });
      const bisher = abl && Array.isArray(abl.regelwerke) ? abl.regelwerke : [];
      const spur = { rolle: rolleFrisch, person: s.person, mandantId: mandant.id };
      const aktion = String(rumpf.aktion || "");
      const jetztIso = new Date().toISOString();

      if (aktion === "pruefen") {
        const kontextObj = rumpf.kontext && typeof rumpf.kontext === "object" && !Array.isArray(rumpf.kontext)
          ? rumpf.kontext
          : null;
        if (rumpf.stichtag !== undefined && rumpf.stichtag !== null && !tagGueltig(rumpf.stichtag)) {
          return antwort({ ok: false, code: "STICHTAG_UNGUELTIG", fehler: "Stichtag muss ein gültiges Datum (JJJJ-MM-TT) sein." }, 422);
        }
        if (kontextObj && kontextObj.stichtag !== undefined && kontextObj.stichtag !== null && !tagGueltig(kontextObj.stichtag)) {
          return antwort({ ok: false, code: "STICHTAG_UNGUELTIG", fehler: "Stichtag muss ein gültiges Datum (JJJJ-MM-TT) sein." }, 422);
        }
        if (kontextObj && kontextObj.heute !== undefined && kontextObj.heute !== null && !tagGueltig(kontextObj.heute)) {
          return antwort({ ok: false, code: "STICHTAG_UNGUELTIG", fehler: "Stichtag muss ein gültiges Datum (JJJJ-MM-TT) sein." }, 422);
        }
        const stichtagRoh = typeof rumpf.stichtag === "string"
          ? rumpf.stichtag
          : (kontextObj && typeof kontextObj.stichtag === "string" ? kontextObj.stichtag : null);
        const val = validiereBranchenregelwerk(rumpf.regelwerk);
        const konflikte = erkenneRegelwerkKonflikte(rumpf.regelwerk, mandant, { stichtag: stichtagRoh });
        const konfliktErklaerung = erklaereRegelwerkKonflikte(rumpf.regelwerk, mandant, { stichtag: stichtagRoh });
        const planpruefung = rumpf.kontext && typeof rumpf.kontext === "object" && !Array.isArray(rumpf.kontext)
          ? pruefePlanMitBranchenregelwerk(rumpf.regelwerk, { ...rumpf.kontext, mandant, ...(stichtagRoh && !rumpf.kontext.stichtag ? { stichtag: stichtagRoh } : {}) })
          : null;
        const planVerletzt = Boolean(planpruefung && (planpruefung.status === "verletzt" || planpruefung.ok === false));
        const status = val.arbzgVerstoesse.length > 0 || !val.ok || planVerletzt ? 422 : 200;
        const code = val.arbzgVerstoesse.length > 0
          ? "ARBZG_VERLETZUNG"
          : (!val.ok ? "SCHEMA_UNGUELTIG" : (planVerletzt ? "PLAN_VERLETZT" : "OK"));
        const ankerVorhanden = await regelregisterAnkerVorhanden();
        return antwort({
          ok: val.ok && !planVerletzt,
          code,
          validierung: val,
          konflikte,
          konfliktErklaerung,
          offenePflegefelder: val.offenePflegefelder,
          freigabeBereitschaft: regelwerkFreigabeBereitschaft(rumpf.regelwerk, {
            regelregisterWirksam: regelregisterWirksam(),
            ankerVorhanden,
            stichtag: stichtagRoh,
          }),
          planpruefung,
        }, status);
      }

      if (aktion === "exportieren") {
        const ziel = typeof rumpf.id === "string"
          ? bisher.find((e) => e && e.id === rumpf.id)?.regelwerk
          : rumpf.regelwerk;
        if (!ziel) return nichtGefunden();
        const exp = exportiereBranchenregelwerk(ziel, { exportiertAm: jetztIso });
        if (!exp.ok) return antwort({ ok: false, code: exp.code, fehler: exp.fehler[0] || "Export fehlgeschlagen.", fehlerListe: exp.fehler }, 422);
        return antwort({ ok: true, json: exp.json, pruefsumme: exp.pruefsumme }, 200);
      }

      if (aktion === "speichern") {
        if (rumpf.stichtag !== undefined && rumpf.stichtag !== null && !tagGueltig(rumpf.stichtag)) {
          return antwort({ ok: false, code: "STICHTAG_UNGUELTIG", fehler: "Stichtag muss ein gültiges Datum (JJJJ-MM-TT) sein." }, 422);
        }
        const stichtagOpt = typeof rumpf.stichtag === "string" ? rumpf.stichtag : null;
        const val = validiereBranchenregelwerk(rumpf.regelwerk);
        if (!val.ok) {
          const code = val.arbzgVerstoesse.length > 0 ? "ARBZG_VERLETZUNG" : "SCHEMA_UNGUELTIG";
          await protokoll("schreiben", kennung(req, s), "abgewiesen", `Branchenregelwerk: ${code}`, spur).catch(() => {});
          return antwort({ ok: false, code, fehler: val.fehler[0], validierung: val, konflikte: erkenneRegelwerkKonflikte(rumpf.regelwerk, mandant, { stichtag: stichtagOpt }) }, 422);
        }
        const bereinigt = bereinigeBranchenregelwerkVorlaeufig(rumpf.regelwerk);
        const pruefsumme = berechneRegelwerkPruefsumme(bereinigt);
        const eintrag = eintragBereinigen(bereinigt, pruefsumme, jetztIso, rolleFrisch, s.person);
        const idx = bisher.findIndex((e) => e && e.id === bereinigt.id);
        if (idx < 0 && bisher.length >= MAX_REGELWERKE_JE_MANDANT) {
          return antwort({ ok: false, code: "LIMIT", fehler: `Höchstens ${MAX_REGELWERKE_JE_MANDANT} Regelwerke je Betrieb.` }, 422);
        }
        const neu = idx >= 0 ? bisher.map((e, i) => (i === idx ? eintrag : e)) : [...bisher, eintrag];
        const versionsKette = pruefeVersionsKette(neu, { stichtag: stichtagOpt });
        const versionsAuswahl = stichtagOpt ? waehleRegelwerkFuerStichtag(neu, stichtagOpt) : null;
        const ankerVorhanden = await regelregisterAnkerVorhanden();
        await store().setJSON(key, { v: 1, mandantId: mandant.id, regelwerke: neu });
        await protokoll("schreiben", kennung(req, s), "branchenregelwerke", `speichern · ${bereinigt.id} · ${bereinigt.familie}`, spur).catch(() => {});
        return antwort({
          ok: true,
          eintrag,
          regelwerk: eintrag.regelwerk,
          pruefsumme,
          validierung: val,
          konflikte: erkenneRegelwerkKonflikte(bereinigt, mandant, { stichtag: stichtagOpt }),
          konfliktErklaerung: erklaereRegelwerkKonflikte(bereinigt, mandant, { stichtag: stichtagOpt }),
          offenePflegefelder: val.offenePflegefelder,
          freigabeBereitschaft: regelwerkFreigabeBereitschaft(bereinigt, {
            regelregisterWirksam: regelregisterWirksam(),
            ankerVorhanden,
            stichtag: stichtagOpt,
          }),
          versionsKette,
          versionsAuswahl,
          ueberlappungen: versionsKette.ueberlappungen,
        }, 200);
      }

      if (aktion === "importieren") {
        if (rumpf.stichtag !== undefined && rumpf.stichtag !== null && !tagGueltig(rumpf.stichtag)) {
          return antwort({ ok: false, code: "STICHTAG_UNGUELTIG", fehler: "Stichtag muss ein gültiges Datum (JJJJ-MM-TT) sein." }, 422);
        }
        const stichtagOpt = typeof rumpf.stichtag === "string" ? rumpf.stichtag : null;
        const imp = importiereBranchenregelwerk(rumpf.paket);
        if (!imp.ok) {
          await protokoll("schreiben", kennung(req, s), "abgewiesen", `Branchenregelwerk-Import: ${imp.code}`, spur).catch(() => {});
          return antwort({ ok: false, code: imp.code, fehler: imp.fehler[0] || "Import fehlgeschlagen.", fehlerListe: imp.fehler }, 422);
        }
        const eintrag = eintragBereinigen(imp.regelwerk, imp.pruefsumme, jetztIso, rolleFrisch, s.person);
        const konflikte = erkenneRegelwerkKonflikte(imp.regelwerk, mandant, { stichtag: stichtagOpt });
        const idx = bisher.findIndex((e) => e && e.id === imp.regelwerk.id);
        const neu = idx >= 0 ? bisher.map((e, i) => (i === idx ? eintrag : e)) : [...bisher, eintrag];
        const versionsKette = pruefeVersionsKette(neu, { stichtag: stichtagOpt });
        const versionsAuswahl = stichtagOpt ? waehleRegelwerkFuerStichtag(neu, stichtagOpt) : null;
        const vorschau = rumpf.uebernehmen === false;
        if (!vorschau) {
          if (idx < 0 && bisher.length >= MAX_REGELWERKE_JE_MANDANT) {
            return antwort({ ok: false, code: "LIMIT", fehler: `Höchstens ${MAX_REGELWERKE_JE_MANDANT} Regelwerke je Betrieb.` }, 422);
          }
          await store().setJSON(key, { v: 1, mandantId: mandant.id, regelwerke: neu });
          await protokoll("schreiben", kennung(req, s), "branchenregelwerke", `importieren · ${imp.regelwerk.id} · ${imp.regelwerk.familie}`, spur).catch(() => {});
        }
        const ankerVorhanden = await regelregisterAnkerVorhanden();
        return antwort({
          ok: true,
          vorschau,
          ueberschreibtBestehendes: idx >= 0,
          eintrag,
          regelwerk: eintrag.regelwerk,
          pruefsumme: imp.pruefsumme,
          validierung: imp.validierung,
          konflikte,
          konfliktErklaerung: erklaereRegelwerkKonflikte(imp.regelwerk, mandant, { stichtag: stichtagOpt }),
          offenePflegefelder: imp.validierung.offenePflegefelder,
          freigabeBereitschaft: regelwerkFreigabeBereitschaft(imp.regelwerk, {
            regelregisterWirksam: regelregisterWirksam(),
            ankerVorhanden,
            stichtag: stichtagOpt,
          }),
          versionsKette,
          versionsAuswahl,
          ueberlappungen: versionsKette.ueberlappungen,
        }, 200);
      }

      if (aktion === "loeschen") {
        if (rumpf.stichtag !== undefined && rumpf.stichtag !== null && !tagGueltig(rumpf.stichtag)) {
          return antwort({ ok: false, code: "STICHTAG_UNGUELTIG", fehler: "Stichtag muss ein gültiges Datum (JJJJ-MM-TT) sein." }, 422);
        }
        const stichtagOpt = typeof rumpf.stichtag === "string" ? rumpf.stichtag : null;
        const id = typeof rumpf.id === "string" ? rumpf.id.trim() : "";
        if (!id) return antwort({ ok: false, code: "ID_FEHLT", fehler: "Regelwerkskennung fehlt." }, 422);
        const neu = bisher.filter((e) => e && e.id !== id);
        if (neu.length === bisher.length) return nichtGefunden();
        const versionsKette = pruefeVersionsKette(neu, { stichtag: stichtagOpt });
        const versionsAuswahl = stichtagOpt ? waehleRegelwerkFuerStichtag(neu, stichtagOpt) : null;
        await store().setJSON(key, { v: 1, mandantId: mandant.id, regelwerke: neu });
        await protokoll("schreiben", kennung(req, s), "branchenregelwerke", `loeschen · ${id}`, spur).catch(() => {});
        return antwort({
          ok: true,
          geloescht: id,
          versionsKette,
          versionsAuswahl,
          ueberlappungen: versionsKette.ueberlappungen,
        }, 200);
      }

      return antwort({ ok: false, code: "AKTION_UNGUELTIG", fehler: "Unbekannte Aktion." }, 422);
    });
  } catch (e) {
    if (voruebergehend(e)) {
      return antwort({ ok: false, fehler: "Gerade nicht verfügbar. Bitte gleich noch einmal versuchen." }, 503);
    }
    await protokoll("fehler", kennungPerson(null), "branchenregelwerke", "Fehler im Branchenregelwerke-Endpunkt").catch(() => {});
    return antwort({ ok: false, fehler: "Serverfehler." }, 500);
  }
}

export const config = {
  path: "/api/branchenregelwerke",
  rumpfMax: RUMPF_MAX,
  lesegrenze: true,
};
