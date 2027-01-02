import { getStore } from "../lib/ablage.mjs";
import { bremse, kennung, kennungPerson, herkunftErlaubt, zuVielAntwort, protokoll } from "../lib/schutz.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import { bestandLesen, bestandLesenStreng, voruebergehend } from "../lib/bestand.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { sitzungsRaumTor } from "../lib/loeschbuch.mjs";
import { darf, wirksameRolle, sitzungsRolleBekannt, eigenerMandant } from "../lib/rechte.mjs";
import { rollenSitzungOhneFaktor, rollenFaktorFrisch } from "../lib/betreiber-zweifaktor.mjs";
import { kontoFaktorFrisch } from "../lib/einladungen.mjs";
import { monatAbgeschlossen } from "../lib/monatsabschluss-stand.mjs";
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
  QUELLE_BETRIEBLICH,
  QUELLE_GESETZ,
  REGELREGISTER_WIRKSAM_STANDARD,
  Z5_BRANCHENPAKET_PROFILE,
  berechneRegelwerkPruefsumme,
  bereinigeBranchenregelwerkFuerBetriebsrat,
  bereinigeBranchenregelwerkVorlaeufig,
  branchenregelwerkeSchluessel,
  enthaeltPersonenmerkmal,
  erkenneRegelwerkKonflikte,
  erklaereRegelwerkKonflikte,
  exportiereBranchenregelwerk,
  importiereBranchenregelwerk,
  pruefePlanMitBranchenregelwerk,
  pruefeVersionsKette,
  regelwerkFreigabeBereitschaft,
  regelwerkGeltungAmStichtag,
  validiereBranchenregelwerk,
  waehleRegelwerkFuerStichtag,
} from "../lib/branchenregelwerke.mjs";
import * as brLib from "../lib/branchenregelwerke.mjs";
import { regelregisterWirksam, regelregisterFreigabeStatus } from "../lib/regelregister.mjs";
import { registerLesen } from "../lib/regelregister-ablage.mjs";
import { PEBEM_STANDARD_VERSIONEN, PEBEM_VERSORGUNGSFORMEN } from "../lib/modul-pebem.mjs";
import { PEBEM_BUNDESANHALTSWERTE_S113C, branchenTarifdatenReferenz, tarifdatenKatalogReferenz } from "../lib/tarifdaten/index.mjs";
import * as tdLib from "../lib/tarifdaten/index.mjs";

/* ==========================================================================
   HTTP-ENDPUNKT: BRANCHENREGELWERKE (BDSW & AVR Diakonie)

     GET  /api/branchenregelwerke[?mandantId=...]
          Lesen für leitung, planer und betriebsrat (eigener Betrieb).
     POST /api/branchenregelwerke
          { aktion: "pruefen" | "speichern" | "importieren" | "exportieren" | "loeschen"
                  | "parameter_aktualisieren" | "aktivieren" | "deaktivieren", ... }
          Ausschließlich Leitung (org.edit), kein Demo-Schreiben.
          `aktivieren` und `deaktivieren` erfordern zusätzlich einen frischen
          6-stelligen TOTP-Code passend zur Leitungssitzung (Konto- oder Zugangscode-2FA).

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
const UHRZEIT_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const TOTP_RE = /^\d{6}$/;
const SKRIPT_RE = /<\s*script\b|javascript\s*:|vbscript\s*:|\bon[a-z]+\s*=/i;
const MAX_HISTORIE_EINTRAEGE = 500;
const AUSLAUF_WARN_TAGE = 60;
const FALLBACK_PARAMETER_STATUS = Object.freeze([
  "zentral_geprueft",
  "betrieblich_bestaetigt",
  "nicht_anwendbar",
  "noch_ungeklaert",
  "abgelaufen",
  "bewusst_nicht_vereinbart",
]);
const BESTAETIGTE_PARAMETER_STATUS = new Set([
  "zentral_geprueft",
  "betrieblich_bestaetigt",
]);
const OHNE_WERT_ERLAUBT_STATUS = new Set([
  "bewusst_nicht_vereinbart",
  "nicht_anwendbar",
  "noch_ungeklaert",
  "abgelaufen",
]);
const REGELGRUPPEN_SCHLUESSEL = Object.freeze([
  "zuschlaege",
  "schichtKorridore",
  "pausenUndRuhezeit",
  "bereitschaftsdienstStufen",
  "rufbereitschaft",
  "ausgleich",
  "qualifikationS34a",
  "pflegePersonalbemessungS113c",
]);
const REGELGRUPPEN_SET = new Set(REGELGRUPPEN_SCHLUESSEL);
const OBJEKT_REGELGRUPPEN = new Set([
  "zuschlaege",
  "schichtKorridore",
  "pausenUndRuhezeit",
  "rufbereitschaft",
  "ausgleich",
]);
const BEREITSCHAFTS_FELDER = new Set([
  "einsatzanteilVonProzent",
  "einsatzanteilBisProzent",
  "bewertungsFaktor",
]);
const VERBOTENE_PFAD_SEGMENTE = new Set(["__proto__", "constructor", "prototype"]);
const PARAM_ZUSATZ_KEYS = new Set(["parameterStatus", "grundlage", "begruendung"]);
const MONAT_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const hatSteuerzeichen = (s) => {
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    if (c <= 0x08 || c === 0x0B || c === 0x0C || (c >= 0x0E && c <= 0x1F) || c === 0x7F) return true;
  }
  return false;
};
const tagGueltig = (t) => {
  if (typeof t !== "string" || !TAG_RE.test(t)) return false;
  const d = new Date(`${t}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === t;
};
const tageDifferenz = (vonTag, bisTag) => Math.round(
  (Date.parse(`${bisTag}T00:00:00Z`) - Date.parse(`${vonTag}T00:00:00Z`)) / 86400000,
);
const tiefKlonen = (x) => JSON.parse(JSON.stringify(x));
const autorIdAus = (durchId) => {
  const durchText = (typeof durchId === "string" || (typeof durchId === "number" && Number.isFinite(durchId)))
    ? String(durchId).trim()
    : "";
  return /^[A-Za-z0-9._:-]{1,64}$/.test(durchText) ? durchText : null;
};

function erlaubteParameterStatus() {
  const ext = brLib.TARIF_PARAMETER_STATUS;
  if (Array.isArray(ext) && ext.length > 0 && ext.every((v) => typeof v === "string")) {
    return ext;
  }
  if (istObjekt(ext)) {
    const vals = Object.values(ext).filter((v) => typeof v === "string");
    if (vals.length >= 6) return vals;
  }
  return FALLBACK_PARAMETER_STATUS;
}

function pruefeTextFeld(wert, { name, min = 0, max = 240, pflicht = false } = {}) {
  if (wert === undefined || wert === null) {
    if (pflicht) return { ok: false, fehler: `${name} ist erforderlich.` };
    return { ok: true, wert: null };
  }
  if (typeof wert !== "string") return { ok: false, fehler: `${name} muss Text sein.` };
  if (hatSteuerzeichen(wert)) return { ok: false, fehler: `${name} enthält unzulässige Steuerzeichen.` };
  if (SKRIPT_RE.test(wert)) return { ok: false, fehler: `${name} enthält unzulässigen Skript- oder Ereignisinhalt.` };
  const trimmed = wert.trim();
  if (!trimmed) {
    if (pflicht) return { ok: false, fehler: `${name} darf nicht leer sein.` };
    return { ok: true, wert: null };
  }
  if (trimmed.length < min) return { ok: false, fehler: `${name} muss mindestens ${min} Zeichen lang sein.` };
  if (trimmed.length > max) return { ok: false, fehler: `${name} darf höchstens ${max} Zeichen lang sein.` };
  if (enthaeltPersonenmerkmal(trimmed)) return { ok: false, fehler: `${name} darf kein Personenmerkmal nennen.` };
  return { ok: true, wert: trimmed };
}

function pruefeErwartetePruefsumme(rumpf, aktuell) {
  const erwartet = rumpf.erwartetePruefsumme;
  if (typeof erwartet !== "string" || !HEX64_RE.test(erwartet)) {
    return { ok: false, status: 422, code: "PRUEFSUMME_FEHLT", fehler: "erwartetePruefsumme fehlt oder hat ein ungültiges Format (64 Hex-Zeichen erwartet)." };
  }
  if (erwartet !== aktuell.pruefsumme) {
    return { ok: false, status: 409, code: "PRUEFSUMME_ABWEICHUNG", fehler: "Der Regelwerksstand hat sich zwischenzeitlich geändert. Bitte neu laden und prüfen." };
  }
  return { ok: true };
}

async function pruefeFrischeLeitungs2fa(s, k, rumpf) {
  if (s.zweifaktor !== true) {
    return {
      ok: false,
      status: 403,
      code: "ZWEIFAKTOR_PFLICHT",
      fehler: "Für diese Aktion ist eine Anmeldung mit zweitem Faktor und ein frischer 6-stelliger Code aus der App erforderlich.",
      zweifaktor: "neu-anmelden",
    };
  }
  const rohCode = rumpf.zweifaktor !== undefined
    ? rumpf.zweifaktor
    : (rumpf.totpCode !== undefined ? rumpf.totpCode : rumpf.code);
  if (typeof rohCode !== "string") {
    return {
      ok: false,
      status: 403,
      code: "ZWEIFAKTOR_ERFORDERLICH",
      fehler: "Bitte den aktuellen 6-stelligen Code aus der App eingeben (kein Wiederherstellungscode).",
      zweifaktor: "erforderlich",
    };
  }
  const normCode = rohCode.replace(/\s/g, "");
  if (!TOTP_RE.test(normCode)) {
    return {
      ok: false,
      status: 403,
      code: "ZWEIFAKTOR_ERFORDERLICH",
      fehler: "Bitte den aktuellen 6-stelligen Code aus der App eingeben (kein Wiederherstellungscode).",
      zweifaktor: "erforderlich",
    };
  }
  const ausKonto = !!(s && s.herkunft && typeof s.herkunft === "object" && s.herkunft.accountId);
  const erg = ausKonto
    ? await kontoFaktorFrisch({ store: store(), k, sitzung: s, code: normCode })
    : await rollenFaktorFrisch({ store: store(), k, sitzung: s, code: normCode });
  if (erg.ok === true) return { ok: true, art: ausKonto ? "konto-totp" : "zugangscode-totp" };
  return {
    ok: false,
    status: erg.status,
    code: erg.status === 429 ? "ZU_VIELE_VERSUCHE" : (erg.status === 503 ? "ZWEIFAKTOR_NICHT_PRUEFBAR" : "ZWEIFAKTOR_UNGUELTIG"),
    fehler: erg.fehler,
    wartet: erg.wartet,
    zweifaktor: erg.status === 403 ? "falsch" : undefined,
  };
}

function loeseParameterPfad(regelwerk, pfad) {
  if (typeof pfad !== "string") return { ok: false, status: 422, code: "PFAD_UNGUELTIG", fehler: "Parameterpfad fehlt." };
  const sauber = pfad.trim();
  if (!sauber || sauber.length > 160 || hatSteuerzeichen(sauber)) {
    return { ok: false, status: 422, code: "PFAD_UNGUELTIG", fehler: "Ungültiger Parameterpfad." };
  }
  const teile = sauber.split(".");
  if (teile.length < 2 || teile.length > 3 || teile.some((t) => !t || VERBOTENE_PFAD_SEGMENTE.has(t))) {
    return { ok: false, status: 422, code: "PFAD_UNGUELTIG", fehler: "Ungültiger Parameterpfad." };
  }
  const gruppe = teile[0];
  if (!REGELGRUPPEN_SET.has(gruppe)) {
    return { ok: false, status: 422, code: "PFAD_UNGUELTIG", fehler: `Unbekannte Regelgruppe „${gruppe}“.` };
  }
  if (OBJEKT_REGELGRUPPEN.has(gruppe)) {
    if (teile.length !== 2) return { ok: false, status: 422, code: "PFAD_UNGUELTIG", fehler: "Erwartetes Pfadformat: <gruppe>.<feld>." };
    const zielGruppe = regelwerk[gruppe];
    if (!istObjekt(zielGruppe) || !hat(zielGruppe, teile[1]) || !istObjekt(zielGruppe[teile[1]])) {
      return { ok: false, status: 404, code: "PFAD_NICHT_GEFUNDEN", fehler: "Parameterfeld wurde im Regelwerk nicht gefunden." };
    }
    const feld = zielGruppe[teile[1]];
    if (!hat(feld, "wert") || !hat(feld, "quelle")) {
      return { ok: false, status: 422, code: "PFAD_UNGUELTIG", fehler: "Zielobjekt ist kein bearbeitbares Parameterfeld." };
    }
    return { ok: true, pfad: sauber, gruppe, feld, parent: zielGruppe, schluessel: teile[1] };
  }
  if (gruppe === "bereitschaftsdienstStufen") {
    if (teile.length !== 3 || !BEREITSCHAFTS_FELDER.has(teile[2])) {
      return { ok: false, status: 422, code: "PFAD_UNGUELTIG", fehler: "Erwartetes Pfadformat: bereitschaftsdienstStufen.<stufe>.<feld>." };
    }
    const stufen = Array.isArray(regelwerk.bereitschaftsdienstStufen) ? regelwerk.bereitschaftsdienstStufen : [];
    const stufeObj = stufen.find((s) => istObjekt(s) && s.stufe === teile[1]);
    if (!stufeObj || !istObjekt(stufeObj[teile[2]])) {
      return { ok: false, status: 404, code: "PFAD_NICHT_GEFUNDEN", fehler: "Bereitschaftsdienst-Parameterfeld nicht gefunden." };
    }
    const feld = stufeObj[teile[2]];
    if (!hat(feld, "wert") || !hat(feld, "quelle")) {
      return { ok: false, status: 422, code: "PFAD_UNGUELTIG", fehler: "Zielobjekt ist kein bearbeitbares Parameterfeld." };
    }
    return { ok: true, pfad: sauber, gruppe, feld, parent: stufeObj, schluessel: teile[2] };
  }
  if (gruppe === "qualifikationS34a") {
    if (teile.length !== 2 || teile[1] !== "pruefungAktivieren") {
      return { ok: false, status: 422, code: "PFAD_UNGUELTIG", fehler: "Für qualifikationS34a ist nur qualifikationS34a.pruefungAktivieren bearbeitbar." };
    }
    const q = regelwerk.qualifikationS34a;
    if (!istObjekt(q) || !istObjekt(q.pruefungAktivieren)) {
      return { ok: false, status: 404, code: "PFAD_NICHT_GEFUNDEN", fehler: "Parameterfeld qualifikationS34a.pruefungAktivieren nicht gefunden." };
    }
    const feld = q.pruefungAktivieren;
    return { ok: true, pfad: sauber, gruppe, feld, parent: q, schluessel: "pruefungAktivieren" };
  }
  return { ok: false, status: 422, code: "PFAD_UNGUELTIG", fehler: `Für die Gruppe „${gruppe}“ ist parameter_aktualisieren nicht vorgesehen.` };
}

function ermittleFeldStatusDefensiv(eintrag, pfad, feld, stichtag) {
  const meta = eintrag && istObjekt(eintrag.parameterMeta) && hat(eintrag.parameterMeta, pfad) && istObjekt(eintrag.parameterMeta[pfad])
    ? eintrag.parameterMeta[pfad]
    : null;
  const statusSet = new Set(erlaubteParameterStatus());
  const gueltigAb = (meta && tagGueltig(meta.gueltigAb) ? meta.gueltigAb : null)
    || (istObjekt(feld) && tagGueltig(feld.gueltigAb) ? feld.gueltigAb : null);
  const gueltigBis = (meta && tagGueltig(meta.gueltigBis) ? meta.gueltigBis : null)
    || (istObjekt(feld) && tagGueltig(feld.gueltigBis) ? feld.gueltigBis : null);
  if (istObjekt(feld) && feld.pruefstatus === "zurueckgezogen") {
    return { status: "zurueckgezogen", bereit: false, gueltigAb, gueltigBis, grund: "zurueckgezogen" };
  }
  let rawStatus = null;
  if (meta && typeof meta.parameterStatus === "string" && statusSet.has(meta.parameterStatus)) {
    rawStatus = meta.parameterStatus;
  } else if (istObjekt(feld) && typeof feld.parameterStatus === "string" && statusSet.has(feld.parameterStatus)) {
    rawStatus = feld.parameterStatus;
  } else if (typeof brLib.ermittleParameterStatus === "function" && istObjekt(feld)) {
    try {
      const ext = brLib.ermittleParameterStatus(feld, { stichtag });
      const extStatus = typeof ext === "string" ? ext : (istObjekt(ext) && typeof ext.status === "string" ? ext.status : null);
      if (extStatus && statusSet.has(extStatus)) rawStatus = extStatus;
    } catch { /* Fallback unten */ }
  }
  if (!rawStatus) {
    if (istObjekt(feld) && feld.quelle === QUELLE_GESETZ) rawStatus = "zentral_geprueft";
    else if (!istObjekt(feld) || feld.wert === null || feld.wert === undefined) rawStatus = "noch_ungeklaert";
    else if (feld.pruefstatus === "geprueft" && typeof feld.fundstelle === "string" && feld.fundstelle.trim()) rawStatus = "betrieblich_bestaetigt";
    else rawStatus = "noch_ungeklaert";
  }
  if (tagGueltig(stichtag) && gueltigAb && stichtag < gueltigAb) {
    return { status: rawStatus, bereit: false, gueltigAb, gueltigBis, grund: "noch_nicht_gueltig" };
  }
  if (tagGueltig(stichtag) && gueltigBis && stichtag > gueltigBis) {
    return { status: "abgelaufen", bereit: false, gueltigAb, gueltigBis, grund: "abgelaufen" };
  }
  if (rawStatus === "noch_ungeklaert" || rawStatus === "abgelaufen") {
    return { status: rawStatus, bereit: false, gueltigAb, gueltigBis, grund: rawStatus };
  }
  if (BESTAETIGTE_PARAMETER_STATUS.has(rawStatus) && istObjekt(feld) && feld.quelle === QUELLE_BETRIEBLICH) {
    const hatFundstelle = (typeof feld.fundstelle === "string" && feld.fundstelle.trim().length > 0)
      || (meta && typeof meta.fundstelle === "string" && meta.fundstelle.trim().length > 0);
    if (feld.wert === null || feld.wert === undefined) {
      return { status: rawStatus, bereit: false, gueltigAb, gueltigBis, grund: "wert_fehlt" };
    }
    if (!hatFundstelle) {
      return { status: rawStatus, bereit: false, gueltigAb, gueltigBis, grund: "fundstelle_fehlt" };
    }
  }
  return { status: rawStatus, bereit: true, gueltigAb, gueltigBis, grund: null };
}

function sammleAuslaufHinweise(eintraege, stichtag) {
  const refTag = tagGueltig(stichtag) ? stichtag : new Date().toISOString().slice(0, 10);
  const ergebnis = [];
  const gesehen = new Set();
  const pruefe = (regelwerkId, familie, pfad, gueltigBis) => {
    if (!tagGueltig(gueltigBis)) return;
    const key = `${regelwerkId}|${pfad}|${gueltigBis}`;
    if (gesehen.has(key)) return;
    const diff = tageDifferenz(refTag, gueltigBis);
    if (diff > AUSLAUF_WARN_TAGE) return;
    gesehen.add(key);
    ergebnis.push({
      regelwerkId,
      familie,
      pfad,
      gueltigBis,
      tageBisAblauf: diff,
      status: diff < 0 ? "abgelaufen" : "laeuft_bald_ab",
    });
  };
  for (const eintrag of Array.isArray(eintraege) ? eintraege : []) {
    if (!istObjekt(eintrag) || !istObjekt(eintrag.regelwerk)) continue;
    const rw = eintrag.regelwerk;
    const id = typeof eintrag.id === "string" ? eintrag.id : (typeof rw.id === "string" ? rw.id : null);
    const familie = typeof rw.familie === "string" ? rw.familie : null;
    if (!id) continue;
    if (tagGueltig(rw.gueltigBis)) pruefe(id, familie, "regelwerk", rw.gueltigBis);
    for (const gruppe of OBJEKT_REGELGRUPPEN) {
      if (!istObjekt(rw[gruppe])) continue;
      for (const [k, f] of Object.entries(rw[gruppe])) {
        if (!istObjekt(f) || !hat(f, "wert") || !hat(f, "quelle")) continue;
        const pfad = `${gruppe}.${k}`;
        const meta = istObjekt(eintrag.parameterMeta) && istObjekt(eintrag.parameterMeta[pfad]) ? eintrag.parameterMeta[pfad] : null;
        pruefe(id, familie, pfad, (meta && meta.gueltigBis) || f.gueltigBis);
      }
    }
    if (Array.isArray(rw.bereitschaftsdienstStufen)) {
      for (const s of rw.bereitschaftsdienstStufen) {
        if (!istObjekt(s) || typeof s.stufe !== "string") continue;
        for (const fk of BEREITSCHAFTS_FELDER) {
          if (!istObjekt(s[fk])) continue;
          const pfad = `bereitschaftsdienstStufen.${s.stufe}.${fk}`;
          const meta = istObjekt(eintrag.parameterMeta) && istObjekt(eintrag.parameterMeta[pfad]) ? eintrag.parameterMeta[pfad] : null;
          pruefe(id, familie, pfad, (meta && meta.gueltigBis) || s[fk].gueltigBis);
        }
      }
    }
    if (istObjekt(rw.qualifikationS34a) && istObjekt(rw.qualifikationS34a.pruefungAktivieren)) {
      const pfad = "qualifikationS34a.pruefungAktivieren";
      const meta = istObjekt(eintrag.parameterMeta) && istObjekt(eintrag.parameterMeta[pfad]) ? eintrag.parameterMeta[pfad] : null;
      pruefe(id, familie, pfad, (meta && meta.gueltigBis) || rw.qualifikationS34a.pruefungAktivieren.gueltigBis);
    }
    if (istObjekt(rw.pflegePersonalbemessungS113c) && tagGueltig(rw.pflegePersonalbemessungS113c.gueltigBis)) {
      pruefe(id, familie, "pflegePersonalbemessungS113c", rw.pflegePersonalbemessungS113c.gueltigBis);
    }
  }
  ergebnis.sort((a, b) => a.gueltigBis.localeCompare(b.gueltigBis) || a.regelwerkId.localeCompare(b.regelwerkId) || a.pfad.localeCompare(b.pfad));
  return ergebnis;
}

function berechneGruppenBereitschaft(eintrag, { rrWirksam, ankerVorhanden, stichtag }) {
  const rw = istObjekt(eintrag && eintrag.regelwerk) ? eintrag.regelwerk : null;
  if (!rw) {
    return {
      gruppenStatus: {},
      aktivierbareGruppen: [],
      gesperrteGruppen: [],
      teilfreigabeMoeglich: false,
      auslaufHinweise: [],
      betrieblichAktiviert: false,
      aktivierteGruppen: [],
      freigabeBereitschaft: null,
    };
  }
  const fb = regelwerkFreigabeBereitschaft(rw, {
    regelregisterWirksam: rrWirksam,
    ankerVorhanden,
    stichtag,
  });
  const refTag = tagGueltig(stichtag) ? stichtag : new Date().toISOString().slice(0, 10);
  const geltung = regelwerkGeltungAmStichtag(rw, refTag);
  const gruppenStatus = {};
  const aktivierbareGruppen = [];
  const gesperrteGruppen = [];

  for (const gruppe of REGELGRUPPEN_SCHLUESSEL) {
    const extGruppe = istObjekt(fb.gruppenStatus) && istObjekt(fb.gruppenStatus[gruppe]) ? fb.gruppenStatus[gruppe] : null;
    if (gruppe === "pflegePersonalbemessungS113c") {
      const pb = istObjekt(rw.pflegePersonalbemessungS113c) ? rw.pflegePersonalbemessungS113c : null;
      if (!pb || pb.anwendbar === false || pb.versorgungsform === "ambulant") {
        gruppenStatus[gruppe] = { bereit: false, status: "nicht_anwendbar", felderGesamt: 0, offeneFelder: [], blockierer: [] };
        continue;
      }
      const zeitraumOk = !(tagGueltig(pb.gueltigVon) && refTag < pb.gueltigVon) && !(tagGueltig(pb.gueltigBis) && refTag > pb.gueltigBis);
      const hatAnhaltswerte = istObjekt(pb.anhaltswerte) && Object.keys(pb.anhaltswerte).length > 0;
      const hatZiel = typeof pb.fachkraftAnteilZiel === "number" && Number.isFinite(pb.fachkraftAnteilZiel);
      const hatWert = hatAnhaltswerte && hatZiel;
      const offenePbFelder = [
        ...(hatAnhaltswerte ? [] : ["pflegePersonalbemessungS113c.anhaltswerte"]),
        ...(hatZiel ? [] : ["pflegePersonalbemessungS113c.fachkraftAnteilZiel"]),
      ];
      const blockierer = [];
      if (!geltung.gueltig) blockierer.push(`Regelwerk am ${refTag} nicht gültig (${geltung.status}).`);
      if (!zeitraumOk) blockierer.push("§ 113c SGB XI (PeBeM) liegt außerhalb des Geltungszeitraums.");
      if (!hatWert) blockierer.push("§ 113c-Landeswerte bzw. Fachkraft-Zielanteil sind noch offen.");
      const bereit = blockierer.length === 0;
      gruppenStatus[gruppe] = { bereit, status: bereit ? "bereit" : "gesperrt", felderGesamt: 2, offeneFelder: offenePbFelder, blockierer };
      if (bereit) aktivierbareGruppen.push(gruppe);
      else gesperrteGruppen.push({ gruppe, blockierer });
      continue;
    }

    const felder = [];
    if (gruppe === "bereitschaftsdienstStufen") {
      const stufen = Array.isArray(rw.bereitschaftsdienstStufen) ? rw.bereitschaftsdienstStufen : [];
      for (const s of stufen) {
        if (!istObjekt(s) || typeof s.stufe !== "string") continue;
        for (const fk of BEREITSCHAFTS_FELDER) {
          if (istObjekt(s[fk]) && hat(s[fk], "wert") && hat(s[fk], "quelle")) {
            felder.push({ pfad: `bereitschaftsdienstStufen.${s.stufe}.${fk}`, feld: s[fk] });
          }
        }
      }
    } else if (gruppe === "qualifikationS34a") {
      if (istObjekt(rw.qualifikationS34a) && istObjekt(rw.qualifikationS34a.pruefungAktivieren)) {
        felder.push({ pfad: "qualifikationS34a.pruefungAktivieren", feld: rw.qualifikationS34a.pruefungAktivieren });
      }
    } else if (istObjekt(rw[gruppe])) {
      for (const [fk, fv] of Object.entries(rw[gruppe])) {
        if (istObjekt(fv) && hat(fv, "wert") && hat(fv, "quelle")) {
          felder.push({ pfad: `${gruppe}.${fk}`, feld: fv });
        }
      }
    }

    if (!felder.length) {
      gruppenStatus[gruppe] = extGruppe || { bereit: false, status: "nicht_anwendbar", felderGesamt: 0, offeneFelder: [], blockierer: [] };
      continue;
    }

    const offeneFelder = [];
    const blockierer = [];
    if (!geltung.gueltig) blockierer.push(`Regelwerk am ${refTag} nicht gültig (${geltung.status}).`);
    for (const { pfad, feld } of felder) {
      const st = ermittleFeldStatusDefensiv(eintrag, pfad, feld, refTag);
      if (!st.bereit) {
        offeneFelder.push({ pfad, status: st.status, grund: st.grund });
      }
    }
    if (offeneFelder.length > 0) {
      blockierer.push(`${offeneFelder.length} Parameterfeld(er) in „${gruppe}“ sind noch ungeklärt, abgelaufen oder unvollständig.`);
    }
    const bereit = blockierer.length === 0;
    gruppenStatus[gruppe] = {
      ...(extGruppe || {}),
      bereit,
      status: bereit ? "bereit" : "gesperrt",
      felderGesamt: felder.length,
      offeneFelder,
      blockierer,
    };
    if (bereit) aktivierbareGruppen.push(gruppe);
    else gesperrteGruppen.push({ gruppe, blockierer });
  }

  const auslaufHinweise = Array.isArray(fb.auslaufHinweise) && fb.auslaufHinweise.length > 0
    ? fb.auslaufHinweise
    : sammleAuslaufHinweise([eintrag], refTag);
  const teilfreigabeMoeglich = aktivierbareGruppen.length > 0 && gesperrteGruppen.length > 0;
  return {
    nichtAnwendbarAnzahl: fb.nichtAnwendbarAnzahl ?? 0,
    bewusstNichtVereinbartAnzahl: fb.bewusstNichtVereinbartAnzahl ?? 0,
    abgelaufeneAnzahl: fb.abgelaufeneAnzahl ?? 0,
    wirksameGruppen: Array.isArray(fb.wirksameGruppen) ? fb.wirksameGruppen : [],
    gruppenStatus,
    aktivierbareGruppen,
    gesperrteGruppen,
    teilfreigabeMoeglich,
    auslaufHinweise,
    betrieblichAktiviert: eintrag.betrieblichAktiviert === true,
    aktivierteGruppen: Array.isArray(eintrag.aktivierteGruppen) ? eintrag.aktivierteGruppen : [],
    freigabeBereitschaft: fb,
  };
}

function baueQuellenKlassifikation(tarifdatenKatalog) {
  if (typeof tdLib.tarifquellenZusammenfassung2027 === "function") {
    try {
      return tdLib.tarifquellenZusammenfassung2027();
    } catch {
      return null;
    }
  }
  if (tarifdatenKatalog && istObjekt(tarifdatenKatalog.quellenKlassifikation)) {
    return tarifdatenKatalog.quellenKlassifikation;
  }
  if (tarifdatenKatalog && istObjekt(tarifdatenKatalog.quellenKlassifikationSummary)) {
    return tarifdatenKatalog.quellenKlassifikationSummary;
  }
  return null;
}

function eintragMitErhaltenerHistorie(bisherEintrag, neuEintrag, aktion, jetztIso, durchRolle, durchId) {
  if (!bisherEintrag || !Array.isArray(bisherEintrag.aenderungsHistorie) || bisherEintrag.aenderungsHistorie.length === 0) {
    return neuEintrag;
  }
  const autorId = autorIdAus(durchId);
  const bisherHist = bisherEintrag.aenderungsHistorie;
  const neuHist = [
    ...bisherHist,
    {
      nr: bisherHist.length + 1,
      aktion,
      zeitpunkt: jetztIso,
      durchRolle,
      ...(autorId ? { durchId: autorId } : {}),
      vorherPruefsumme: typeof bisherEintrag.pruefsumme === "string" ? bisherEintrag.pruefsumme : null,
      nachherPruefsumme: neuEintrag.pruefsumme,
      hinweis: "Regelwerk neu gespeichert; etwaige betriebliche Aktivierung wurde zurückgesetzt und erfordert erneute Freigabe.",
    },
  ];
  return {
    ...neuEintrag,
    betrieblichAktiviert: false,
    aktivierteGruppen: [],
    aenderungsHistorie: neuHist,
  };
}

function bereinigeEintragFuerGet(rohEintrag, rolle, status) {
  if (rolle === "betriebsrat") {
    const aufbereitet = bereinigeBranchenregelwerkFuerBetriebsrat(rohEintrag);
    if (!aufbereitet) return null;
    const aktMonat = typeof rohEintrag.aktiviertAm === "string" && MONAT_RE.test(rohEintrag.aktiviertAm.slice(0, 7))
      ? rohEintrag.aktiviertAm.slice(0, 7)
      : null;
    const deaktMonat = typeof rohEintrag.deaktiviertAm === "string" && MONAT_RE.test(rohEintrag.deaktiviertAm.slice(0, 7))
      ? rohEintrag.deaktiviertAm.slice(0, 7)
      : null;
    const gruppen = Array.isArray(rohEintrag.aktivierteGruppen)
      ? rohEintrag.aktivierteGruppen.filter((g) => typeof g === "string" && REGELGRUPPEN_SET.has(g))
      : [];
    return {
      ...aufbereitet,
      betrieblichAktiviert: rohEintrag.betrieblichAktiviert === true,
      aktivierteGruppen: gruppen,
      ...(aktMonat ? { aktiviertAm: aktMonat } : {}),
      ...(deaktMonat ? { deaktiviertAm: deaktMonat } : {}),
      integritaetOk: status.ok,
      integritaetCode: status.code,
      integritaetWarnung: status.warnung,
    };
  }
  return {
    ...rohEintrag,
    integritaetOk: status.ok,
    integritaetCode: status.code,
    integritaetWarnung: status.warnung,
  };
}

function validiereParameterRegelwerk(kandidat, pfad) {
  const erstVal = validiereBranchenregelwerk(kandidat);
  if (erstVal.ok) return { val: erstVal, regelwerk: kandidat, zusatzInFeldGespeichert: true };
  const nurZusatzUnbekannt = erstVal.fehler.length > 0 && erstVal.fehler.every((f) => (
    typeof f === "string"
    && f.includes("Unbekannter Schlüssel")
    && [...PARAM_ZUSATZ_KEYS].some((k) => f.includes(`„${k}“`))
  ));
  if (!nurZusatzUnbekannt) {
    return { val: erstVal, regelwerk: kandidat, zusatzInFeldGespeichert: true };
  }
  const bereinigt = tiefKlonen(kandidat);
  const ziel = loeseParameterPfad(bereinigt, pfad);
  if (ziel.ok) {
    for (const k of PARAM_ZUSATZ_KEYS) delete ziel.feld[k];
  }
  const zweitVal = validiereBranchenregelwerk(bereinigt);
  return { val: zweitVal, regelwerk: bereinigt, zusatzInFeldGespeichert: false };
}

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
      const rohBereitListe = [];
      for (const rohEintrag of rohListe) {
        const status = pruefeEintragIntegritaet(rohEintrag);
        const aufbereitet = bereinigeEintragFuerGet(rohEintrag, rolle, status);
        if (!aufbereitet) {
          if (!status.ok) {
            integritaetsWarnungen.push({ id: null, code: status.code, warnung: status.warnung });
          }
          continue;
        }
        liste.push(aufbereitet);
        rohBereitListe.push(rohEintrag);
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
      const versionsFilter = { ...filter, ...(landParam !== null ? { bundesland: landParam } : {}) };
      const versionsKette = pruefeVersionsKette(liste, { stichtag: stichtagParam, ...versionsFilter });
      const versionsAuswahl = stichtagParam ? waehleRegelwerkFuerStichtag(liste, stichtagParam, versionsFilter) : null;
      const rrStatus = regelregisterFreigabeStatus();
      const rrWirksam = rrStatus.regelregisterWirksam;
      const ankerVorhanden = await regelregisterAnkerVorhanden();
      const effektiverStichtag = stichtagParam || new Date().toISOString().slice(0, 10);
      const gruppenBereitschaft = {};
      for (const eintrag of rohBereitListe) {
        if (!istObjekt(eintrag) || typeof eintrag.id !== "string") continue;
        gruppenBereitschaft[eintrag.id] = berechneGruppenBereitschaft(eintrag, {
          rrWirksam,
          ankerVorhanden,
          stichtag: effektiverStichtag,
        });
      }
      const auslaufHinweise = sammleAuslaufHinweise(rohBereitListe, effektiverStichtag);
      const tarifdatenKatalog = tarifdatenKatalogReferenz({ stichtag: stichtagParam });
      const quellenKlassifikation = baueQuellenKlassifikation(tarifdatenKatalog);
      await protokoll("lesen", kennung(req, s), "branchenregelwerke", `Liste: ${liste.length}`, { rolle, person: s.person, mandantId: mandant.id }).catch(() => {});
      return antwort({
        ok: true,
        schemaVersion: BRANCHENREGELWERK_SCHEMA_VERSION,
        arbzgGrenzen: ARBZG_HARTE_GRENZEN,
        vorlagen: BRANCHENREGELWERK_VORLAGEN,
        branchenPakete: AKTIVE_Z5_BRANCHENPAKETE,
        paketProfile: Z5_BRANCHENPAKET_PROFILE,
        regelwerke: liste,
        gruppenBereitschaft,
        auslaufHinweise,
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
        tarifdatenKatalog,
        quellenKlassifikation,
        tarifdatenReferenz,
        regelregisterStatus: {
          wirksam: rrWirksam,
          CENTRIC_REGELREGISTER_WIRKSAM: rrWirksam,
          ankerVorhanden,
          standardSpiegel: REGELREGISTER_WIRKSAM_STANDARD,
          paritaetOk: rrWirksam === REGELREGISTER_WIRKSAM_STANDARD,
          freigabeSperre: rrStatus.notAusRegelregister ? "notaus" : (rrWirksam ? null : "compile_time_lock"),
          notAusRegelregister: rrStatus.notAusRegelregister,
          quelleRegelregister: rrStatus.quelleRegelregister,
        },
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
        const eintragFinal = idx >= 0
          ? eintragMitErhaltenerHistorie(bisher[idx], eintrag, "speichern", jetztIso, rolleFrisch, s.person)
          : eintrag;
        const neu = idx >= 0 ? bisher.map((e, i) => (i === idx ? eintragFinal : e)) : [...bisher, eintragFinal];
        const versionsKette = pruefeVersionsKette(neu, { stichtag: stichtagOpt });
        const versionsAuswahl = stichtagOpt ? waehleRegelwerkFuerStichtag(neu, stichtagOpt) : null;
        const ankerVorhanden = await regelregisterAnkerVorhanden();
        await store().setJSON(key, { v: 1, mandantId: mandant.id, regelwerke: neu });
        await protokoll("schreiben", kennung(req, s), "branchenregelwerke", `speichern · ${bereinigt.id} · ${bereinigt.familie}`, spur).catch(() => {});
        return antwort({
          ok: true,
          eintrag: eintragFinal,
          regelwerk: eintragFinal.regelwerk,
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
        const eintragFinal = idx >= 0
          ? eintragMitErhaltenerHistorie(bisher[idx], eintrag, "importieren", jetztIso, rolleFrisch, s.person)
          : eintrag;
        const neu = idx >= 0 ? bisher.map((e, i) => (i === idx ? eintragFinal : e)) : [...bisher, eintragFinal];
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
          eintrag: eintragFinal,
          regelwerk: eintragFinal.regelwerk,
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

      if (aktion === "parameter_aktualisieren") {
        if (rumpf.stichtag !== undefined && rumpf.stichtag !== null && !tagGueltig(rumpf.stichtag)) {
          return antwort({ ok: false, code: "STICHTAG_UNGUELTIG", fehler: "Stichtag muss ein gültiges Datum (JJJJ-MM-TT) sein." }, 422);
        }
        const stichtagEff = typeof rumpf.stichtag === "string" ? rumpf.stichtag : jetztIso.slice(0, 10);
        const id = typeof rumpf.id === "string" ? rumpf.id.trim() : "";
        if (!id) return antwort({ ok: false, code: "ID_FEHLT", fehler: "Regelwerkskennung fehlt." }, 422);
        const idx = bisher.findIndex((e) => e && e.id === id);
        if (idx < 0) return nichtGefunden();
        const aktuell = bisher[idx];
        const integ = pruefeEintragIntegritaet(aktuell);
        if (!integ.ok) {
          return antwort({ ok: false, code: "INTEGRITAET_VERLETZT", fehler: integ.warnung || "Gespeichertes Regelwerk ist beschädigt." }, 409);
        }
        const psPruef = pruefeErwartetePruefsumme(rumpf, aktuell);
        if (!psPruef.ok) {
          await protokoll("schreiben", kennung(req, s), "abgewiesen", `Branchenregelwerk parameter_aktualisieren: ${psPruef.code}`, spur).catch(() => {});
          return antwort({ ok: false, code: psPruef.code, fehler: psPruef.fehler }, psPruef.status);
        }
        const statusListe = erlaubteParameterStatus();
        const rawParamStatus = rumpf.parameterStatus !== undefined ? rumpf.parameterStatus : rumpf.zustand;
        const parameterStatus = typeof rawParamStatus === "string" ? rawParamStatus.trim() : "";
        if (!statusListe.includes(parameterStatus)) {
          return antwort({
            ok: false,
            code: "PARAMETER_STATUS_UNGUELTIG",
            fehler: `parameterStatus ungültig (erlaubt: ${statusListe.join(", ")}).`,
          }, 422);
        }
        const istBestaetigt = BESTAETIGTE_PARAMETER_STATUS.has(parameterStatus);
        const begrPr = pruefeTextFeld(rumpf.begruendung, { name: "begruendung", min: 3, max: 500, pflicht: true });
        if (!begrPr.ok) return antwort({ ok: false, code: "BEGRUENDUNG_FEHLT", fehler: begrPr.fehler }, 422);
        const rawGrundlage = rumpf.grundlage !== undefined ? rumpf.grundlage : rumpf.tarifgrundlage;
        const grundlPr = pruefeTextFeld(rawGrundlage, { name: "grundlage", min: 3, max: 240, pflicht: istBestaetigt });
        if (!grundlPr.ok) return antwort({ ok: false, code: "GRUNDLAGE_FEHLT", fehler: grundlPr.fehler }, 422);
        const fundPr = pruefeTextFeld(rumpf.fundstelle, { name: "fundstelle", min: 3, max: 240, pflicht: istBestaetigt });
        if (!fundPr.ok) return antwort({ ok: false, code: "FUNDSTELLE_FEHLT", fehler: fundPr.fehler }, 422);
        if (rumpf.gueltigAb !== undefined && rumpf.gueltigAb !== null && !tagGueltig(rumpf.gueltigAb)) {
          return antwort({ ok: false, code: "ZEITRAUM_UNGUELTIG", fehler: "gueltigAb muss ein gültiges Datum (JJJJ-MM-TT) oder null sein." }, 422);
        }
        if (rumpf.gueltigBis !== undefined && rumpf.gueltigBis !== null && !tagGueltig(rumpf.gueltigBis)) {
          return antwort({ ok: false, code: "ZEITRAUM_UNGUELTIG", fehler: "gueltigBis muss ein gültiges Datum (JJJJ-MM-TT) oder null sein." }, 422);
        }

        const kandidatRw = tiefKlonen(aktuell.regelwerk);
        const ziel = loeseParameterPfad(kandidatRw, rumpf.pfad);
        if (!ziel.ok) return antwort({ ok: false, code: ziel.code, fehler: ziel.fehler }, ziel.status);
        const feld = ziel.feld;
        if (feld.quelle === QUELLE_GESETZ || feld.abschwaechbar === false) {
          return antwort({ ok: false, code: "GESETZLICHES_FELD_GESPERRT", fehler: "Gesetzliche ArbZG-Felder dürfen nicht betrieblich verändert werden." }, 422);
        }
        if (parameterStatus === "zentral_geprueft") {
          return antwort({ ok: false, code: "ZENTRAL_GEPRUEFT_GESPERRT", fehler: "Der Status „zentral_geprueft“ darf nicht kundenseitig auf nicht-gesetzlichen Feldern gesetzt werden; bitte „betrieblich_bestaetigt“ verwenden." }, 422);
        }

        const vorherWert = hat(feld, "wert") ? feld.wert : null;
        const vorherMeta = istObjekt(aktuell.parameterMeta) && istObjekt(aktuell.parameterMeta[ziel.pfad])
          ? aktuell.parameterMeta[ziel.pfad]
          : null;
        const vorherStatus = ermittleFeldStatusDefensiv(aktuell, ziel.pfad, feld, stichtagEff).status;
        /* Strenge Bewahrung von 0 vs. null vs. bewusst_nicht_vereinbart vs. nicht_anwendbar */
        const neuerWert = hat(rumpf, "wert") ? rumpf.wert : vorherWert;
        if (neuerWert === null || neuerWert === undefined) {
          if (!OHNE_WERT_ERLAUBT_STATUS.has(parameterStatus)) {
            return antwort({ ok: false, code: "WERT_ERFORDERLICH", fehler: `Für parameterStatus „${parameterStatus}“ ist ein expliziter Wert erforderlich (0 ist zulässig, null nicht).` }, 422);
          }
          feld.wert = null;
        } else if (feld.einheit === "uhrzeit") {
          if (typeof neuerWert !== "string" || !UHRZEIT_RE.test(neuerWert)) {
            return antwort({ ok: false, code: "WERT_UNGUELTIG", fehler: "Erwartet wird eine Uhrzeit im Format HH:MM oder null." }, 422);
          }
          feld.wert = neuerWert;
        } else if (feld.einheit === "boolean") {
          if (typeof neuerWert !== "boolean") {
            return antwort({ ok: false, code: "WERT_UNGUELTIG", fehler: "Erwartet wird ein Wahrheitswert (true/false) oder null." }, 422);
          }
          feld.wert = neuerWert;
        } else if (typeof neuerWert === "number" && Number.isFinite(neuerWert)) {
          feld.wert = neuerWert;
        } else {
          return antwort({ ok: false, code: "WERT_UNGUELTIG", fehler: "Erwartet wird eine endliche Zahl (auch 0 ist zulässig) oder null." }, 422);
        }

        const neuesGueltigAb = hat(rumpf, "gueltigAb") ? (rumpf.gueltigAb ?? null) : (feld.gueltigAb ?? (vorherMeta ? vorherMeta.gueltigAb : null));
        const neuesGueltigBis = hat(rumpf, "gueltigBis") ? (rumpf.gueltigBis ?? null) : (feld.gueltigBis ?? (vorherMeta ? vorherMeta.gueltigBis : null));
        if (neuesGueltigAb && neuesGueltigBis && neuesGueltigBis < neuesGueltigAb) {
          return antwort({ ok: false, code: "ZEITRAUM_UNGUELTIG", fehler: "gueltigBis darf nicht vor gueltigAb liegen." }, 422);
        }

        feld.gueltigAb = neuesGueltigAb;
        feld.gueltigBis = neuesGueltigBis;
        if (fundPr.wert !== null) feld.fundstelle = fundPr.wert;
        else if (hat(rumpf, "fundstelle")) feld.fundstelle = null;
        feld.pruefstatus = istBestaetigt && feld.wert !== null ? "geprueft" : "vorlaeufig";
        if (hat(feld, "aktiv")) {
          if (OHNE_WERT_ERLAUBT_STATUS.has(parameterStatus) || feld.wert === null) {
            feld.aktiv = false;
          } else if (typeof rumpf.aktiv === "boolean") {
            feld.aktiv = rumpf.aktiv;
          } else {
            feld.aktiv = true;
          }
        }
        feld.parameterStatus = parameterStatus;
        feld.grundlage = grundlPr.wert;
        feld.begruendung = begrPr.wert;

        const valErg = validiereParameterRegelwerk(kandidatRw, ziel.pfad);
        if (!valErg.val.ok) {
          const code = valErg.val.arbzgVerstoesse.length > 0 ? "ARBZG_VERLETZUNG" : "SCHEMA_UNGUELTIG";
          await protokoll("schreiben", kennung(req, s), "abgewiesen", `Branchenregelwerk parameter_aktualisieren: ${code}`, spur).catch(() => {});
          return antwort({ ok: false, code, fehler: valErg.val.fehler[0], validierung: valErg.val }, 422);
        }

        const bisherHistorie = Array.isArray(aktuell.aenderungsHistorie) ? aktuell.aenderungsHistorie : [];
        if (bisherHistorie.length >= MAX_HISTORIE_EINTRAEGE) {
          return antwort({ ok: false, code: "HISTORIE_VOLL", fehler: `Die Änderungshistorie hat die Grenze von ${MAX_HISTORIE_EINTRAEGE} Einträgen erreicht.` }, 409);
        }

        const autorId = autorIdAus(s.person);
        const gespeichertesRw = bereinigeBranchenregelwerkVorlaeufig(valErg.regelwerk, { bewahreBetriebsStatus: true });
        const neuePruefsumme = berechneRegelwerkPruefsumme(gespeichertesRw);
        const bisherMeta = istObjekt(aktuell.parameterMeta) ? { ...aktuell.parameterMeta } : {};
        bisherMeta[ziel.pfad] = {
          parameterStatus,
          wert: feld.wert,
          begruendung: begrPr.wert,
          grundlage: grundlPr.wert,
          fundstelle: feld.fundstelle ?? null,
          gueltigAb: neuesGueltigAb,
          gueltigBis: neuesGueltigBis,
          geaendertAm: jetztIso,
          geaendertDurchRolle: rolleFrisch,
          ...(autorId ? { geaendertDurchId: autorId } : {}),
        };

        /* Fail-closed: Ändert sich ein Parameter einer aktivierten Gruppe, wird diese Gruppe
           deaktiviert und muss bewusst mit frischer 2FA erneut aktiviert werden. */
        let aktivierteGruppen = Array.isArray(aktuell.aktivierteGruppen) ? [...aktuell.aktivierteGruppen] : [];
        let betrieblichAktiviert = aktuell.betrieblichAktiviert === true;
        let deaktivierteGruppeDurchAenderung = null;
        if (betrieblichAktiviert && aktivierteGruppen.includes(ziel.gruppe)) {
          aktivierteGruppen = aktivierteGruppen.filter((g) => g !== ziel.gruppe);
          deaktivierteGruppeDurchAenderung = ziel.gruppe;
          if (aktivierteGruppen.length === 0) betrieblichAktiviert = false;
        }

        const auditEintrag = {
          nr: bisherHistorie.length + 1,
          aktion: "parameter_aktualisieren",
          zeitpunkt: jetztIso,
          durchRolle: rolleFrisch,
          ...(autorId ? { durchId: autorId } : {}),
          vorherPruefsumme: aktuell.pruefsumme,
          nachherPruefsumme: neuePruefsumme,
          pfad: ziel.pfad,
          gruppe: ziel.gruppe,
          vorherWert,
          nachherWert: feld.wert,
          vorherStatus,
          nachherStatus: parameterStatus,
          begruendung: begrPr.wert,
          grundlage: grundlPr.wert,
          fundstelle: feld.fundstelle ?? null,
          gueltigAb: neuesGueltigAb,
          gueltigBis: neuesGueltigBis,
          ...(deaktivierteGruppeDurchAenderung ? { deaktivierteGruppeDurchAenderung } : {}),
        };

        const aktualisiert = {
          ...aktuell,
          pruefsumme: neuePruefsumme,
          gespeichertAm: jetztIso,
          geaendertDurchRolle: rolleFrisch,
          ...(autorId ? { geaendertDurchId: autorId } : {}),
          betrieblichAktiviert,
          aktivierteGruppen,
          parameterMeta: bisherMeta,
          aenderungsHistorie: [...bisherHistorie, auditEintrag],
          regelwerk: gespeichertesRw,
        };
        const neu = bisher.map((e, i) => (i === idx ? aktualisiert : e));
        await store().setJSON(key, { v: 1, mandantId: mandant.id, regelwerke: neu });
        await protokoll("schreiben", kennung(req, s), "branchenregelwerke", `parameter_aktualisieren · ${id} · ${ziel.pfad} · ${parameterStatus}`, spur).catch(() => {});
        const ankerVorhanden = await regelregisterAnkerVorhanden();
        const rrWirksam = regelregisterWirksam();
        const gb = berechneGruppenBereitschaft(aktualisiert, { rrWirksam, ankerVorhanden, stichtag: stichtagEff });
        return antwort({
          ok: true,
          id,
          pfad: ziel.pfad,
          gruppe: ziel.gruppe,
          parameterStatus,
          wert: feld.wert,
          vorherPruefsumme: aktuell.pruefsumme,
          pruefsumme: neuePruefsumme,
          eintrag: aktualisiert,
          regelwerk: aktualisiert.regelwerk,
          validierung: valErg.val,
          gruppenBereitschaft: gb,
          auslaufHinweise: gb.auslaufHinweise,
          freigabeBereitschaft: gb.freigabeBereitschaft,
          deaktivierteGruppeDurchAenderung,
          abgeschlosseneMonateUnveraendert: true,
        }, 200);
      }

      if (aktion === "aktivieren") {
        if (rumpf.stichtag !== undefined && rumpf.stichtag !== null && !tagGueltig(rumpf.stichtag)) {
          return antwort({ ok: false, code: "STICHTAG_UNGUELTIG", fehler: "Stichtag muss ein gültiges Datum (JJJJ-MM-TT) sein." }, 422);
        }
        const stichtagEff = typeof rumpf.stichtag === "string" ? rumpf.stichtag : jetztIso.slice(0, 10);
        if (monatAbgeschlossen(mandant, stichtagEff)) {
          return antwort({ ok: false, code: "MONAT_ABGESCHLOSSEN", fehler: "Abgeschlossene Abrechnungsmonate dürfen nicht rückwirkend aktiviert werden." }, 409);
        }
        const id = typeof rumpf.id === "string" ? rumpf.id.trim() : "";
        if (!id) return antwort({ ok: false, code: "ID_FEHLT", fehler: "Regelwerkskennung fehlt." }, 422);
        const idx = bisher.findIndex((e) => e && e.id === id);
        if (idx < 0) return nichtGefunden();
        const aktuell = bisher[idx];
        const integ = pruefeEintragIntegritaet(aktuell);
        if (!integ.ok) {
          return antwort({ ok: false, code: "INTEGRITAET_VERLETZT", fehler: integ.warnung || "Gespeichertes Regelwerk ist beschädigt." }, 409);
        }
        const psPruef = pruefeErwartetePruefsumme(rumpf, aktuell);
        if (!psPruef.ok) {
          await protokoll("schreiben", kennung(req, s), "abgewiesen", `Branchenregelwerk aktivieren: ${psPruef.code}`, spur).catch(() => {});
          return antwort({ ok: false, code: psPruef.code, fehler: psPruef.fehler }, psPruef.status);
        }
        if (rumpf.anwendbarkeitBestaetigt !== true) {
          return antwort({ ok: false, code: "ANWENDBARKEIT_NICHT_BESTAETIGT", fehler: "Bitte die betriebliche Anwendbarkeit ausdrücklich bestätigen (anwendbarkeitBestaetigt: true)." }, 422);
        }
        const mitbPr = pruefeTextFeld(rumpf.mitbestimmungsgrundlage, { name: "mitbestimmungsgrundlage", min: 3, max: 500, pflicht: true });
        if (!mitbPr.ok) return antwort({ ok: false, code: "MITBESTIMMUNGSGRUNDLAGE_FEHLT", fehler: mitbPr.fehler }, 422);
        const begrOpt = pruefeTextFeld(rumpf.begruendung, { name: "begruendung", min: 0, max: 500, pflicht: false });
        if (!begrOpt.ok) return antwort({ ok: false, code: "BEGRUENDUNG_UNGUELTIG", fehler: begrOpt.fehler }, 422);
        const tarifGrundlPr = pruefeTextFeld(rumpf.tarifgrundlage, { name: "tarifgrundlage", min: 0, max: 120, pflicht: false });
        if (!tarifGrundlPr.ok) return antwort({ ok: false, code: "GRUNDLAGE_UNGUELTIG", fehler: tarifGrundlPr.fehler }, 422);
        const tarifHinweisPr = pruefeTextFeld(rumpf.tarifgrundlageHinweis, { name: "tarifgrundlageHinweis", min: 0, max: 240, pflicht: false });
        if (!tarifHinweisPr.ok) return antwort({ ok: false, code: "GRUNDLAGE_UNGUELTIG", fehler: tarifHinweisPr.fehler }, 422);

        let gewuenschteGruppen = null;
        if (rumpf.aktivierteGruppen !== undefined && rumpf.aktivierteGruppen !== null) {
          if (!Array.isArray(rumpf.aktivierteGruppen) || rumpf.aktivierteGruppen.length === 0) {
            return antwort({ ok: false, code: "GRUPPEN_UNGUELTIG", fehler: "aktivierteGruppen muss eine nicht-leere Liste von Regelgruppen sein." }, 422);
          }
          const gesehen = new Set();
          gewuenschteGruppen = [];
          for (const g of rumpf.aktivierteGruppen) {
            if (typeof g !== "string" || !REGELGRUPPEN_SET.has(g)) {
              return antwort({ ok: false, code: "GRUPPEN_UNGUELTIG", fehler: `Unbekannte Regelgruppe „${String(g).slice(0, 60)}“.` }, 422);
            }
            if (!gesehen.has(g)) {
              gesehen.add(g);
              gewuenschteGruppen.push(g);
            }
          }
        }

        const val = validiereBranchenregelwerk(aktuell.regelwerk);
        if (!val.ok) {
          const code = val.arbzgVerstoesse.length > 0 ? "ARBZG_VERLETZUNG" : "SCHEMA_UNGUELTIG";
          return antwort({ ok: false, code, fehler: val.fehler[0], validierung: val }, 422);
        }

        const rrStatus = regelregisterFreigabeStatus();
        const rrWirksam = rrStatus.regelregisterWirksam;
        const ankerVorhanden = await regelregisterAnkerVorhanden();
        if (rrStatus.notAusRegelregister || !rrWirksam) {
          return antwort({
            ok: false,
            code: "REGELREGISTER_NICHT_WIRKSAM",
            fehler: rrStatus.notAusRegelregister
              ? "Der Not-Aus für das Regelregister ist aktiv — eine betriebliche Aktivierung ist derzeit gesperrt."
              : "Das Regelregister-Gate (CENTRIC_REGELREGISTER_WIRKSAM) ist derzeit nicht freigegeben.",
            regelregisterStatus: { wirksam: rrWirksam, CENTRIC_REGELREGISTER_WIRKSAM: rrWirksam, ankerVorhanden, notAusRegelregister: rrStatus.notAusRegelregister },
          }, 409);
        }
        if (!ankerVorhanden) {
          return antwort({
            ok: false,
            code: "ANKER_FEHLT",
            fehler: "Der unabhängige Hash-Anker des Regelregisters ist noch nicht eingerichtet.",
          }, 409);
        }

        const gb = berechneGruppenBereitschaft(aktuell, { rrWirksam, ankerVorhanden, stichtag: stichtagEff });
        const zielGruppen = gewuenschteGruppen || gb.aktivierbareGruppen;
        if (!zielGruppen.length) {
          return antwort({
            ok: false,
            code: "KEINE_GRUPPE_AKTIVIERBAR",
            fehler: "Keine Regelgruppe ist am gewählten Stichtag bereit zur Aktivierung.",
            gruppenBereitschaft: gb,
          }, 409);
        }
        const nichtBereit = zielGruppen.filter((g) => !gb.aktivierbareGruppen.includes(g));
        if (nichtBereit.length > 0) {
          return antwort({
            ok: false,
            code: "GRUPPEN_NICHT_BEREIT",
            fehler: `Ausgewählte Regelgruppe(n) sind nicht bereit zur Aktivierung: ${nichtBereit.join(", ")}.`,
            nichtBereiteGruppen: nichtBereit,
            aktivierbareGruppen: gb.aktivierbareGruppen,
            gesperrteGruppen: gb.gesperrteGruppen,
            gruppenBereitschaft: gb,
          }, 409);
        }

        const bisherHistorie = Array.isArray(aktuell.aenderungsHistorie) ? aktuell.aenderungsHistorie : [];
        if (bisherHistorie.length >= MAX_HISTORIE_EINTRAEGE) {
          return antwort({ ok: false, code: "HISTORIE_VOLL", fehler: `Die Änderungshistorie hat die Grenze von ${MAX_HISTORIE_EINTRAEGE} Einträgen erreicht.` }, 409);
        }

        /* Frische 2FA erst nach erfolgreicher Vorprüfung, damit kein TOTP-Code unnötig verbraucht wird. */
        const zweiFaktor = await pruefeFrischeLeitungs2fa(s, kennung(req, s), rumpf);
        if (!zweiFaktor.ok) {
          if (zweiFaktor.status === 429) return zuVielAntwort(zweiFaktor.wartet);
          await protokoll("zweifaktor", kennung(req, s), "abgewiesen", `Branchenregelwerk aktivieren: ${zweiFaktor.code}`, spur).catch(() => {});
          return antwort({
            ok: false,
            code: zweiFaktor.code,
            fehler: zweiFaktor.fehler,
            ...(zweiFaktor.zweifaktor ? { zweifaktor: zweiFaktor.zweifaktor } : {}),
          }, zweiFaktor.status);
        }

        const autorId = autorIdAus(s.person);
        const auditEintrag = {
          nr: bisherHistorie.length + 1,
          aktion: "aktivieren",
          zeitpunkt: jetztIso,
          durchRolle: rolleFrisch,
          ...(autorId ? { durchId: autorId } : {}),
          vorherPruefsumme: aktuell.pruefsumme,
          nachherPruefsumme: aktuell.pruefsumme,
          aktivierteGruppen: zielGruppen,
          mitbestimmungsgrundlage: mitbPr.wert,
          anwendbarkeitBestaetigt: true,
          begruendung: begrOpt.wert,
          ...(tarifGrundlPr.wert ? { tarifgrundlage: tarifGrundlPr.wert } : {}),
          ...(tarifHinweisPr.wert ? { tarifgrundlageHinweis: tarifHinweisPr.wert } : {}),
          stichtag: stichtagEff,
          zweifaktorArt: zweiFaktor.art,
        };
        const aktualisiert = {
          ...aktuell,
          betrieblichAktiviert: true,
          aktiviertAm: jetztIso,
          aktiviertDurchRolle: rolleFrisch,
          ...(autorId ? { aktiviertDurchId: autorId } : {}),
          aktivierteGruppen: zielGruppen,
          aktivierungsStichtag: stichtagEff,
          mitbestimmungsgrundlage: mitbPr.wert,
          anwendbarkeitBestaetigt: true,
          ...(tarifGrundlPr.wert ? { tarifgrundlage: tarifGrundlPr.wert } : {}),
          ...(tarifHinweisPr.wert ? { tarifgrundlageHinweis: tarifHinweisPr.wert } : {}),
          deaktiviertAm: null,
          aenderungsHistorie: [...bisherHistorie, auditEintrag],
        };
        const neu = bisher.map((e, i) => (i === idx ? aktualisiert : e));
        await store().setJSON(key, { v: 1, mandantId: mandant.id, regelwerke: neu });
        await protokoll("schreiben", kennung(req, s), "branchenregelwerke", `aktivieren · ${id} · gruppen=${zielGruppen.join(",")}`, spur).catch(() => {});
        const gbNachher = berechneGruppenBereitschaft(aktualisiert, { rrWirksam, ankerVorhanden, stichtag: stichtagEff });
        return antwort({
          ok: true,
          id,
          betrieblichAktiviert: true,
          aktivierteGruppen: zielGruppen,
          aktiviertAm: jetztIso,
          stichtag: stichtagEff,
          mitbestimmungsgrundlage: mitbPr.wert,
          pruefsumme: aktuell.pruefsumme,
          eintrag: aktualisiert,
          gruppenBereitschaft: gbNachher,
          auslaufHinweise: gbNachher.auslaufHinweise,
          freigabeBereitschaft: gbNachher.freigabeBereitschaft,
          abgeschlosseneMonateUnveraendert: true,
        }, 200);
      }

      if (aktion === "deaktivieren") {
        if (rumpf.stichtag !== undefined && rumpf.stichtag !== null && !tagGueltig(rumpf.stichtag)) {
          return antwort({ ok: false, code: "STICHTAG_UNGUELTIG", fehler: "Stichtag muss ein gültiges Datum (JJJJ-MM-TT) sein." }, 422);
        }
        const stichtagEff = typeof rumpf.stichtag === "string" ? rumpf.stichtag : jetztIso.slice(0, 10);
        if (monatAbgeschlossen(mandant, stichtagEff)) {
          return antwort({ ok: false, code: "MONAT_ABGESCHLOSSEN", fehler: "Abgeschlossene Abrechnungsmonate dürfen nicht rückwirkend geändert werden." }, 409);
        }
        const id = typeof rumpf.id === "string" ? rumpf.id.trim() : "";
        if (!id) return antwort({ ok: false, code: "ID_FEHLT", fehler: "Regelwerkskennung fehlt." }, 422);
        const idx = bisher.findIndex((e) => e && e.id === id);
        if (idx < 0) return nichtGefunden();
        const aktuell = bisher[idx];
        const integ = pruefeEintragIntegritaet(aktuell);
        if (!integ.ok) {
          return antwort({ ok: false, code: "INTEGRITAET_VERLETZT", fehler: integ.warnung || "Gespeichertes Regelwerk ist beschädigt." }, 409);
        }
        const psPruef = pruefeErwartetePruefsumme(rumpf, aktuell);
        if (!psPruef.ok) {
          await protokoll("schreiben", kennung(req, s), "abgewiesen", `Branchenregelwerk deaktivieren: ${psPruef.code}`, spur).catch(() => {});
          return antwort({ ok: false, code: psPruef.code, fehler: psPruef.fehler }, psPruef.status);
        }
        const begrPr = pruefeTextFeld(rumpf.begruendung, { name: "begruendung", min: 3, max: 500, pflicht: true });
        if (!begrPr.ok) return antwort({ ok: false, code: "BEGRUENDUNG_FEHLT", fehler: begrPr.fehler }, 422);

        const vorherAktivierteGruppen = Array.isArray(aktuell.aktivierteGruppen) ? [...aktuell.aktivierteGruppen] : [];
        let deaktivierteGruppen = vorherAktivierteGruppen;
        let verbleibendeGruppen = [];
        if (rumpf.deaktivierteGruppen !== undefined && rumpf.deaktivierteGruppen !== null) {
          if (!Array.isArray(rumpf.deaktivierteGruppen) || rumpf.deaktivierteGruppen.length === 0) {
            return antwort({ ok: false, code: "GRUPPEN_UNGUELTIG", fehler: "deaktivierteGruppen muss eine nicht-leere Liste von Regelgruppen sein." }, 422);
          }
          const gesehen = new Set();
          deaktivierteGruppen = [];
          for (const g of rumpf.deaktivierteGruppen) {
            if (typeof g !== "string" || !REGELGRUPPEN_SET.has(g)) {
              return antwort({ ok: false, code: "GRUPPEN_UNGUELTIG", fehler: `Unbekannte Regelgruppe „${String(g).slice(0, 60)}“.` }, 422);
            }
            if (!gesehen.has(g)) {
              gesehen.add(g);
              deaktivierteGruppen.push(g);
            }
          }
          const wegSet = new Set(deaktivierteGruppen);
          verbleibendeGruppen = vorherAktivierteGruppen.filter((g) => !wegSet.has(g));
        }

        const bisherHistorie = Array.isArray(aktuell.aenderungsHistorie) ? aktuell.aenderungsHistorie : [];
        if (bisherHistorie.length >= MAX_HISTORIE_EINTRAEGE) {
          return antwort({ ok: false, code: "HISTORIE_VOLL", fehler: `Die Änderungshistorie hat die Grenze von ${MAX_HISTORIE_EINTRAEGE} Einträgen erreicht.` }, 409);
        }

        const zweiFaktor = await pruefeFrischeLeitungs2fa(s, kennung(req, s), rumpf);
        if (!zweiFaktor.ok) {
          if (zweiFaktor.status === 429) return zuVielAntwort(zweiFaktor.wartet);
          await protokoll("zweifaktor", kennung(req, s), "abgewiesen", `Branchenregelwerk deaktivieren: ${zweiFaktor.code}`, spur).catch(() => {});
          return antwort({
            ok: false,
            code: zweiFaktor.code,
            fehler: zweiFaktor.fehler,
            ...(zweiFaktor.zweifaktor ? { zweifaktor: zweiFaktor.zweifaktor } : {}),
          }, zweiFaktor.status);
        }

        const autorId = autorIdAus(s.person);
        const bleibtAktiv = verbleibendeGruppen.length > 0 && aktuell.betrieblichAktiviert === true;
        const auditEintrag = {
          nr: bisherHistorie.length + 1,
          aktion: "deaktivieren",
          zeitpunkt: jetztIso,
          durchRolle: rolleFrisch,
          ...(autorId ? { durchId: autorId } : {}),
          vorherPruefsumme: aktuell.pruefsumme,
          nachherPruefsumme: aktuell.pruefsumme,
          vorherAktivierteGruppen,
          deaktivierteGruppen,
          verbleibendeGruppen,
          begruendung: begrPr.wert,
          stichtag: stichtagEff,
          zweifaktorArt: zweiFaktor.art,
        };
        const aktualisiert = {
          ...aktuell,
          betrieblichAktiviert: bleibtAktiv,
          aktivierteGruppen: verbleibendeGruppen,
          deaktiviertAm: jetztIso,
          deaktiviertDurchRolle: rolleFrisch,
          ...(autorId ? { deaktiviertDurchId: autorId } : {}),
          deaktivierungsGrund: begrPr.wert,
          aenderungsHistorie: [...bisherHistorie, auditEintrag],
        };
        const neu = bisher.map((e, i) => (i === idx ? aktualisiert : e));
        await store().setJSON(key, { v: 1, mandantId: mandant.id, regelwerke: neu });
        await protokoll("schreiben", kennung(req, s), "branchenregelwerke", `deaktivieren · ${id} · gruppen=${deaktivierteGruppen.join(",")}`, spur).catch(() => {});
        const ankerVorhanden = await regelregisterAnkerVorhanden();
        const gbNachher = berechneGruppenBereitschaft(aktualisiert, { rrWirksam: regelregisterWirksam(), ankerVorhanden, stichtag: stichtagEff });
        return antwort({
          ok: true,
          id,
          betrieblichAktiviert: bleibtAktiv,
          aktivierteGruppen: verbleibendeGruppen,
          deaktivierteGruppen,
          deaktiviertAm: jetztIso,
          stichtag: stichtagEff,
          pruefsumme: aktuell.pruefsumme,
          eintrag: aktualisiert,
          gruppenBereitschaft: gbNachher,
          auslaufHinweise: gbNachher.auslaufHinweise,
          abgeschlosseneMonateUnveraendert: true,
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
