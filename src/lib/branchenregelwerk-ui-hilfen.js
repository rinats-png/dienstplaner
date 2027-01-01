/* ==========================================================================
   BRANCHENREGELWERK — UI-Hilfen (rein, ohne React/DOM, PB-35)

   Reine Hilfsfunktionen für Editoren und Prüfansichten (Tarifvorlagen und
   Regelbaukasten-Einträge):
     - vollstaendigkeitZusammenfassen: Fortschritt & offene Punkte (fail-closed)
     - konflikteGruppieren: deterministische Konfliktgruppierung nach Art/Schwere
     - fehlendeFelderWarnungen: Warnungen für fehlende/offene Felder (wert: null)
     - sichereSchemaVorschau: begrenzte, bereinigte, JSON-sichere Vorschau

   Grundsätze:
     - Keine React-, DOM- oder Node-Abhängigkeit.
     - Keine Mutation von Eingaben.
     - Keine erfundenen Tarif- oder Rechtswerte: `wert: null` (und `faktor: null`)
       bleibt strikt `null` und wird als unbestimmt gekennzeichnet.
     - Offen ist nie vollständig: bleibt auch nur ein Punkt offen, liegt
       `prozent` höchstens bei 99 und `vollstaendig` ist `false`.
   ========================================================================== */
import { UNBESTIMMT_WERT_LABEL, GELTUNG_FELDER, tarifvorlageOffenePunkte } from "../../server/lib/tarifvorlagen.mjs";
import { REGELARTEN_ALLE } from "../../server/lib/regelbaukasten-erweitert.mjs";
import { kanonischerStatus } from "../../server/lib/regelstatus.mjs";
import {
  AKTIVE_Z5_BRANCHENPAKETE,
  ARBZG_HARTE_GRENZEN,
  BRANCHENREGELWERK_SCHEMA,
  QUELLE_BETRIEBLICH,
  berechneRegelwerkPruefsumme,
  bereinigeBranchenregelwerkVorlaeufig,
  felderOhneFundstelleAuflisten,
  istRegelwerkGrundgeruest,
  offenePflegefelderZaehlen,
  validiereBranchenregelwerk,
} from "../../server/lib/branchenregelwerke.mjs";

const PFLICHT_EINSTELLUNGEN = Object.freeze([
  "wochenstunden", "urlaubsanspruch", "ruhezeit", "maxTagesstunden", "ausgleichWochen", "nachtVon", "nachtBis",
]);
const PAUSEN_FELDER = Object.freeze(["ab6h", "ab9h"]);
const GEFAEHRLICHE_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);
const SENSIBLE_SCHLUESSEL = /(?:password|passwort|secret|apikey|api_key|authorization|cookie|credential)/i;
const SENSIBLE_TOKEN = /(?:^|[_-])token(?:$|[_-])|Token$/;
const ISO_TAG = /^\d{4}-\d{2}-\d{2}$/;
const SCHWERE_RANG = Object.freeze({ recht: 0, achtung: 1, hinweis: 2, offen: 3 });

const GRUPPEN_TITEL = Object.freeze({
  recht: "Recht & Untergrenzen",
  grenze: "Mengen- und Zeitgrenzen",
  muster: "Folgen & Blockregeln",
  freiklasse: "Freiklasse & Zuordnung",
  geltung: "Geltungsbereich",
  sonstige: "Sonstige Widersprüche",
});

const istObjekt = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const voll = (s) => typeof s === "string" && s.trim().length > 0;
const strengZahl = (x) => typeof x === "number" && Number.isFinite(x);
const strengGanzzahl = (x) => typeof x === "number" && Number.isInteger(x);
const istTag = (s) => typeof s === "string" && ISO_TAG.test(s)
  && !Number.isNaN(Date.parse(`${s}T00:00:00Z`))
  && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

const istBranchenregelwerk = (x) => istObjekt(x) && (
  x.schema === BRANCHENREGELWERK_SCHEMA
  || (
    !Object.prototype.hasOwnProperty.call(x, "einstellungenVorlage")
    && !Object.prototype.hasOwnProperty.call(x, "zuschlagssaetze")
    && !Object.prototype.hasOwnProperty.call(x, "bereitschaftsVorlage")
    && !Object.prototype.hasOwnProperty.call(x, "pausenVorlage")
    && (
      Object.prototype.hasOwnProperty.call(x, "schichtKorridore")
      || Object.prototype.hasOwnProperty.call(x, "pausenUndRuhezeit")
      || Object.prototype.hasOwnProperty.call(x, "zuschlaege")
    )
  )
);

const istTarifvorlage = (x) => istObjekt(x) && !istBranchenregelwerk(x) && (
  Object.prototype.hasOwnProperty.call(x, "einstellungenVorlage")
  || Object.prototype.hasOwnProperty.call(x, "zuschlagssaetze")
  || Object.prototype.hasOwnProperty.call(x, "bereitschaftsVorlage")
  || Object.prototype.hasOwnProperty.call(x, "pausenVorlage")
  || Object.prototype.hasOwnProperty.call(x, "familie")
);

const regelartVon = (x) => {
  if (!istObjekt(x)) return null;
  if (typeof x.typ === "string" && REGELARTEN_ALLE.includes(x.typ)) return x.typ;
  if (typeof x.regelart === "string" && REGELARTEN_ALLE.includes(x.regelart)) return x.regelart;
  return null;
};

const normiereSchwere = (roh) => {
  if (typeof roh !== "string") return "offen";
  const k = roh.trim().toLowerCase();
  if (k === "recht" || k === "fehler" || k === "kritisch" || k === "hoch") return "recht";
  if (k === "achtung" || k === "warnung" || k === "mittel") return "achtung";
  if (k === "hinweis" || k === "info" || k === "niedrig") return "hinweis";
  if (k === "offen") return "offen";
  return "offen";
};

const schwereRang = (s) => (Object.prototype.hasOwnProperty.call(SCHWERE_RANG, s) ? SCHWERE_RANG[s] : SCHWERE_RANG.offen);

const clampGanzzahl = (wert, standard, min, max) => {
  if (!strengGanzzahl(wert)) return standard;
  return Math.min(max, Math.max(min, wert));
};

const wertAnzeige = (w) => {
  if (w === null || w === undefined) return UNBESTIMMT_WERT_LABEL;
  if (typeof w === "number") return Number.isFinite(w) ? String(w) : UNBESTIMMT_WERT_LABEL;
  if (typeof w === "boolean") return w ? "ja" : "nein";
  if (typeof w === "string") return w.trim() === "" ? UNBESTIMMT_WERT_LABEL : w;
  return "[Objekt]";
};

/**
 * Zählt die nachverfolgten Slots einer Tarifvorlage passend zu tarifvorlageOffenePunkte().
 * Erfindet keine Werte — fehlende Blöcke zählen nur ihre Pflicht-Slots.
 */
function zaehleVorlagenSlots(vorlage) {
  let slots = 0;
  const geltungPflicht = vorlage.familie === "bdsw" ? ["bundesland", "tarifgebiet"]
    : (vorlage.familie === "avr-diakonie" ? ["regionalverband", "anlage"] : []);
  if (!istObjekt(vorlage.geltung)) slots += Math.max(1, geltungPflicht.length);
  else slots += geltungPflicht.length || GELTUNG_FELDER.filter((k) => Object.prototype.hasOwnProperty.call(vorlage.geltung, k)).length;

  slots += PFLICHT_EINSTELLUNGEN.length;
  slots += PAUSEN_FELDER.length;
  slots += Array.isArray(vorlage.zuschlagssaetze) ? vorlage.zuschlagssaetze.length : 1;
  slots += Array.isArray(vorlage.bereitschaftsVorlage) ? vorlage.bereitschaftsVorlage.length : 1;
  if (istObjekt(vorlage.einstellungsProvenienz)) slots += Object.keys(vorlage.einstellungsProvenienz).length;
  for (const bereich of ["entgeltrunde", "arbeitszeitOeffnung"]) {
    if (istObjekt(vorlage[bereich])) slots += 1;
  }
  slots += 1; // Freigabe der Vorlage
  return slots;
}

function zaehleBranchenregelwerkSlots(rw) {
  let slots = 0;
  const zaehleGruppe = (g) => {
    if (!istObjekt(g)) return;
    for (const f of Object.values(g)) {
      if (istObjekt(f) && "wert" in f && f.quelle === QUELLE_BETRIEBLICH) slots += 1;
    }
  };
  zaehleGruppe(rw.zuschlaege);
  zaehleGruppe(rw.schichtKorridore);
  zaehleGruppe(rw.pausenUndRuhezeit);
  zaehleGruppe(rw.rufbereitschaft);
  zaehleGruppe(rw.ausgleich);
  if (Array.isArray(rw.bereitschaftsdienstStufen)) {
    for (const s of rw.bereitschaftsdienstStufen) zaehleGruppe(s);
  }
  if (istObjekt(rw.qualifikationS34a) && istObjekt(rw.qualifikationS34a.pruefungAktivieren)) {
    if (rw.qualifikationS34a.pruefungAktivieren.quelle === QUELLE_BETRIEBLICH) slots += 1;
  }
  const pb = rw.pflegePersonalbemessungS113c;
  if (istObjekt(pb) && pb.anwendbar !== false && pb.versorgungsform !== "ambulant") {
    slots += 2; // anhaltswerte + fachkraftAnteilZiel
  }
  slots += 1; // Freigabe
  return slots;
}

function offeneAktivierungenBranchenregelwerk(rw) {
  const fehler = [];
  const pruefeGruppe = (bereich, gruppe) => {
    if (!istObjekt(gruppe)) return;
    for (const [k, f] of Object.entries(gruppe)) {
      if (!istObjekt(f) || f.wert !== null) continue;
      if (f.aktiv === true || f.pruefstatus === "geprueft") {
        fehler.push({
          bereich,
          schluessel: k,
          feld: `${bereich}.${k}`,
          hinweis: `Pflichtparameter fehlt: „${bereich}.${k}“ steht auf offenem Wert (${UNBESTIMMT_WERT_LABEL}) und darf ohne hinterlegten Betriebsparameter weder aktiviert noch als geprüft geführt werden.`,
        });
      }
    }
  };
  pruefeGruppe("zuschlaege", rw.zuschlaege);
  pruefeGruppe("schichtKorridore", rw.schichtKorridore);
  pruefeGruppe("pausenUndRuhezeit", rw.pausenUndRuhezeit);
  pruefeGruppe("rufbereitschaft", rw.rufbereitschaft);
  pruefeGruppe("ausgleich", rw.ausgleich);
  if (Array.isArray(rw.bereitschaftsdienstStufen)) {
    for (const s of rw.bereitschaftsdienstStufen) {
      if (istObjekt(s)) pruefeGruppe(`bereitschaftsdienstStufen.${String(s.stufe || "?")}`, s);
    }
  }
  if (istObjekt(rw.qualifikationS34a) && istObjekt(rw.qualifikationS34a.pruefungAktivieren)) {
    pruefeGruppe("qualifikationS34a", { pruefungAktivieren: rw.qualifikationS34a.pruefungAktivieren });
  }
  return fehler;
}

/**
 * Zusammenfassung der Vollständigkeit einer Tarifvorlage oder eines Branchenregelwerks (fail-closed, rein).
 * @param {any} vorlage
 * @param {{ heute?: string }} [optionen]
 */
export function vollstaendigkeitZusammenfassen(vorlage, optionen = {}) {
  const opt = istObjekt(optionen) ? optionen : {};
  if (istBranchenregelwerk(vorlage)) {
    const val = validiereBranchenregelwerk(vorlage);
    if (!val.ok) {
      return {
        status: "ungueltig",
        vollstaendig: false,
        bereitZurFreigabe: false,
        prozent: 0,
        gesamt: 0,
        erledigt: 0,
        offen: val.fehler.length,
        werteOffen: val.offenePflegefelder.anzahl,
        belegeOffen: 0,
        freigabenOffen: 0,
        ungueltig: Math.max(1, val.fehler.length),
        bereiche: [],
        hinweis: val.fehler[0] || "Branchenregelwerk ist ungültig.",
      };
    }
    const offeneFelder = offenePflegefelderZaehlen(vorlage).felder;
    const ohneFundstelle = felderOhneFundstelleAuflisten(vorlage);
    const freigabeOffen = vorlage.pruefstatus !== "geprueft" || istRegelwerkGrundgeruest(vorlage);
    const bereichMap = new Map();
    const merke = (bRoh, art) => {
      const b = voll(bRoh) ? bRoh : "sonstige";
      const akt = bereichMap.get(b) || { bereich: b, offen: 0, wertOffen: 0, belegOffen: 0, freigabeOffen: 0 };
      akt.offen += 1;
      if (art === "wert") akt.wertOffen += 1;
      else if (art === "beleg") akt.belegOffen += 1;
      else if (art === "freigabe") akt.freigabeOffen += 1;
      bereichMap.set(b, akt);
    };
    for (const f of offeneFelder) merke(String(f.pfad || "").split(".")[0], "wert");
    for (const pfad of ohneFundstelle) merke(String(pfad).split(".")[0], "beleg");
    const werteOffen = offeneFelder.length;
    const belegeOffen = ohneFundstelle.length;
    const freigabenOffen = freigabeOffen ? 1 : 0;
    if (freigabenOffen > 0) merke("freigabe", "freigabe");
    const offen = werteOffen + belegeOffen + freigabenOffen;
    const gesamt = Math.max(zaehleBranchenregelwerkSlots(vorlage), offen);
    const erledigt = Math.max(0, gesamt - offen);
    const rohProzent = gesamt > 0 ? Math.floor((erledigt / gesamt) * 100) : 0;
    const prozent = offen === 0 && gesamt > 0 ? 100 : Math.min(99, rohProzent);
    const vollstaendig = offen === 0 && gesamt > 0;
    const bereitZurFreigabe = !vollstaendig && werteOffen === 0 && belegeOffen === 0;
    const status = vollstaendig ? "vollstaendig" : (bereitZurFreigabe ? "bereit_zur_freigabe" : "unvollstaendig");
    const hinweis = vollstaendig
      ? "Alle Werte, Belege und Freigaben liegen vor."
      : (bereitZurFreigabe
        ? "Alle Werte und Belege sind eingetragen; die Freigabe steht noch aus."
        : `${offen} Punkt(e) offen (${werteOffen} Wert(e), ${belegeOffen} Beleg(e), ${freigabenOffen} Freigabe(n)).`);
    return {
      status,
      vollstaendig,
      bereitZurFreigabe,
      prozent,
      gesamt,
      erledigt,
      offen,
      werteOffen,
      belegeOffen,
      freigabenOffen,
      ungueltig: 0,
      bereiche: [...bereichMap.values()].sort((a, b) => a.bereich.localeCompare(b.bereich)),
      hinweis,
    };
  }
  const punkte = tarifvorlageOffenePunkte(vorlage, { heute: opt.heute });
  const ungueltig = punkte.filter((p) => p.grund === "vorlage_ungueltig").length;
  if (ungueltig > 0 || !istObjekt(vorlage)) {
    return {
      status: "ungueltig",
      vollstaendig: false,
      bereitZurFreigabe: false,
      prozent: 0,
      gesamt: 0,
      erledigt: 0,
      offen: punkte.length,
      werteOffen: 0,
      belegeOffen: 0,
      freigabenOffen: 0,
      ungueltig: Math.max(1, ungueltig),
      bereiche: [],
      hinweis: "Vorlage fehlt oder ist ungültig.",
    };
  }

  let werteOffen = 0;
  let belegeOffen = 0;
  let freigabenOffen = 0;
  const bereichMap = new Map();

  for (const p of punkte) {
    if (p.grund === "wert_offen") werteOffen += 1;
    else if (p.grund === "beleg_offen") belegeOffen += 1;
    else if (p.grund === "freigabe_offen") freigabenOffen += 1;

    const b = voll(p.bereich) ? p.bereich : "sonstige";
    const akt = bereichMap.get(b) || { bereich: b, offen: 0, wertOffen: 0, belegOffen: 0, freigabeOffen: 0 };
    akt.offen += 1;
    if (p.grund === "wert_offen") akt.wertOffen += 1;
    else if (p.grund === "beleg_offen") akt.belegOffen += 1;
    else if (p.grund === "freigabe_offen") akt.freigabeOffen += 1;
    bereichMap.set(b, akt);
  }

  const offen = punkte.length;
  const gezaehlt = zaehleVorlagenSlots(vorlage);
  const gesamt = Math.max(gezaehlt, offen);
  const erledigt = Math.max(0, gesamt - offen);
  const rohProzent = gesamt > 0 ? Math.floor((erledigt / gesamt) * 100) : 0;
  const prozent = offen === 0 && gesamt > 0 ? 100 : Math.min(99, rohProzent);
  const vollstaendig = offen === 0 && gesamt > 0;
  const bereitZurFreigabe = !vollstaendig && werteOffen === 0 && belegeOffen === 0;
  const status = vollstaendig
    ? "vollstaendig"
    : (bereitZurFreigabe ? "bereit_zur_freigabe" : "unvollstaendig");

  const bereiche = [...bereichMap.values()].sort((a, b) => a.bereich.localeCompare(b.bereich));
  const hinweis = vollstaendig
    ? "Alle Werte, Belege und Freigaben liegen vor."
    : (bereitZurFreigabe
      ? "Alle Werte und Belege sind eingetragen; die Freigabe steht noch aus."
      : `${offen} Punkt(e) offen (${werteOffen} Wert(e), ${belegeOffen} Beleg(e), ${freigabenOffen} Freigabe(n)).`);

  return {
    status,
    vollstaendig,
    bereitZurFreigabe,
    prozent,
    gesamt,
    erledigt,
    offen,
    werteOffen,
    belegeOffen,
    freigabenOffen,
    ungueltig: 0,
    bereiche,
    hinweis,
  };
}

function konfliktkategorieVon(k) {
  const direkt = k.kategorie || k.gruppe || k.bereich || k.art;
  if (voll(direkt)) {
    return direkt.trim().toLowerCase();
  }
  const ursache = voll(k.ursache || k.text) ? String(k.ursache || k.text).toLowerCase() : "";
  if (/arbzg|ruhezeit|pause|untergrenze|recht/.test(ursache)) return "recht";
  if (/freiklasse/.test(ursache)) return "freiklasse";
  if (/blockregel|verbotenfolge|hoechstensfolge|montagfrei|folge/.test(ursache)) return "muster";
  if (/mindestens|höchstens|hoechstens|zeitraum|zaehlregel|grenze/.test(ursache)) return "grenze";
  if (/geltung|bundesland|tarifgebiet|regionalverband|anlage/.test(ursache)) return "geltung";
  return "sonstige";
}

function gruppentitel(schluessel) {
  if (Object.prototype.hasOwnProperty.call(GRUPPEN_TITEL, schluessel)) return GRUPPEN_TITEL[schluessel];
  return schluessel.charAt(0).toUpperCase() + schluessel.slice(1);
}

/**
 * Gruppiert Konflikte deterministisch nach Kategorie und Schweregrad.
 * Verliert keine unbekannten Einträge und verändert Eingaben nicht.
 * @param {any} konflikte
 */
export function konflikteGruppieren(konflikte) {
  if (konflikte === null || konflikte === undefined) {
    return { gesamt: 0, kritisch: 0, gruppen: [], ungueltig: 0 };
  }
  if (!Array.isArray(konflikte)) {
    return { gesamt: 0, kritisch: 0, gruppen: [], ungueltig: 1 };
  }

  const map = new Map();
  let gesamt = 0;
  let kritisch = 0;
  let ungueltig = 0;

  for (const k of konflikte) {
    if (!istObjekt(k)) {
      ungueltig += 1;
      continue;
    }
    const rohIds = Array.isArray(k.ids) ? k.ids : (Array.isArray(k.regelIds) ? k.regelIds : []);
    const regelIds = [...new Set(rohIds.filter((id) => typeof id === "string" && id.trim()).map((id) => id.trim()))].sort();
    const gruppe = konfliktkategorieVon(k);
    const schwere = k.schwere !== undefined || k.stufe !== undefined
      ? normiereSchwere(k.schwere !== undefined ? k.schwere : k.stufe)
      : (gruppe === "recht" ? "recht" : "achtung");
    const ursache = voll(k.ursache) ? k.ursache.trim() : (voll(k.text) ? k.text.trim() : "Konflikt ohne Beschreibung.");
    const nachgebend = voll(k.nachgebend) ? k.nachgebend.trim() : null;
    const hatWert = Object.prototype.hasOwnProperty.call(k, "wert");
    const wert = hatWert ? (k.wert === null || strengZahl(k.wert) || typeof k.wert === "string" ? k.wert : null) : null;

    const eintrag = {
      schluessel: `${gruppe}:${regelIds.join("+") || "ohne-id"}:${ursache}`,
      gruppe,
      schwere,
      regelIds,
      ursache,
      nachgebend,
      wert,
      ...(Array.isArray(k.ebenen) ? { ebenen: k.ebenen.filter((e) => typeof e === "string" && e.trim()) } : {}),
      ...(voll(k.vorrang) ? { vorrang: k.vorrang.trim() } : {}),
      ...(voll(k.rechtsgrundlage) ? { rechtsgrundlage: k.rechtsgrundlage.trim() } : {}),
      ...(voll(k.erklaerung) ? { erklaerung: k.erklaerung.trim() } : {}),
    };
    const gruppenEintrag = map.get(gruppe) || {
      schluessel: gruppe,
      bezeichnung: gruppentitel(gruppe),
      schwereRang: schwereRang(schwere),
      anzahl: 0,
      eintraege: [],
    };
    gruppenEintrag.schwereRang = Math.min(gruppenEintrag.schwereRang, schwereRang(schwere));
    gruppenEintrag.anzahl += 1;
    gruppenEintrag.eintraege.push(eintrag);
    map.set(gruppe, gruppenEintrag);

    gesamt += 1;
    if (schwere === "recht") kritisch += 1;
  }

  const gruppen = [...map.values()]
    .map((g) => ({
      ...g,
      eintraege: [...g.eintraege].sort((a, b) => (
        schwereRang(a.schwere) - schwereRang(b.schwere)
        || a.regelIds.join(",").localeCompare(b.regelIds.join(","))
        || a.ursache.localeCompare(b.ursache)
      )),
    }))
    .sort((a, b) => a.schwereRang - b.schwereRang || a.schluessel.localeCompare(b.schluessel));

  return { gesamt, kritisch, gruppen, ungueltig };
}

function addWarnung(liste, { code, bereich, schluessel, feld, schwere, hinweis, wert = undefined }) {
  liste.push(wert === undefined
    ? { code, bereich, schluessel, feld, schwere, hinweis }
    : { code, bereich, schluessel, feld, schwere, hinweis, wert });
}

function regelWarnungen(regel, typ) {
  const warnungen = [];
  if (!voll(regel.id)) {
    addWarnung(warnungen, {
      code: "FELD_FEHLT", bereich: "metadaten", schluessel: "id", feld: "id",
      schwere: "recht", hinweis: "Regelkennung (id) fehlt.",
    });
  }
  if (!voll(regel.bezeichnung) && !voll(regel.name)) {
    addWarnung(warnungen, {
      code: "FELD_FEHLT", bereich: "metadaten", schluessel: "bezeichnung", feld: "bezeichnung",
      schwere: "achtung", hinweis: "Bezeichnung fehlt.",
    });
  }

  const status = regel.pruefstatus;
  if (status === "verified" || status === "geprueft") {
    for (const [key, ok, label] of [
      ["quelle", voll(regel.quelle), "Quelle"],
      ["fundstelle", voll(regel.fundstelle), "Fundstelle"],
      ["gueltigAb", istTag(regel.gueltigAb), "Gültig-ab-Datum"],
      ["geprueftAm", istTag(regel.geprueftAm), "Prüfdatum"],
    ]) {
      if (!ok) {
        addWarnung(warnungen, {
          code: "BELEG_FEHLT", bereich: "provenienz", schluessel: key, feld: key,
          schwere: "achtung", hinweis: `${label} fehlt bei geprüftem Status.`,
        });
      }
    }
  }

  if (!istObjekt(regel.parameter)) {
    addWarnung(warnungen, {
      code: "FELD_FEHLT", bereich: "parameter", schluessel: "parameter", feld: "parameter",
      schwere: "recht", hinweis: "Parameter-Objekt fehlt oder ist ungültig.",
    });
    return warnungen;
  }

  const p = regel.parameter;
  if (Object.prototype.hasOwnProperty.call(p, "wert") && p.wert === null) {
    addWarnung(warnungen, {
      code: "WERT_OFFEN", bereich: "parameter", schluessel: "wert", feld: "parameter.wert",
      schwere: "achtung", hinweis: `Parameterwert ist offen (${UNBESTIMMT_WERT_LABEL}).`, wert: null,
    });
  }

  const pflichtText = (feld) => {
    if (!voll(p[feld])) {
      addWarnung(warnungen, {
        code: "FELD_FEHLT", bereich: "parameter", schluessel: feld, feld: `parameter.${feld}`,
        schwere: "achtung", hinweis: `Parameter „${feld}“ fehlt oder ist leer.`,
      });
    }
  };
  const pflichtKlassen = (feld) => {
    if (!Array.isArray(p[feld]) || !p[feld].length || p[feld].some((k) => !voll(k))) {
      addWarnung(warnungen, {
        code: "FELD_FEHLT", bereich: "parameter", schluessel: feld, feld: `parameter.${feld}`,
        schwere: "achtung", hinweis: `Parameter „${feld}“ braucht mindestens eine gültige Klasse.`,
      });
    }
  };

  switch (typ) {
    case "zaehlregel":
      if (!istObjekt(p.fenster)) {
        addWarnung(warnungen, {
          code: "FELD_FEHLT", bereich: "parameter", schluessel: "fenster", feld: "parameter.fenster",
          schwere: "achtung", hinweis: "Zeitraum (fenster) fehlt.",
        });
      }
      if (!["hoechstens", "mindestens"].includes(p.richtung)) {
        addWarnung(warnungen, {
          code: "FELD_FEHLT", bereich: "parameter", schluessel: "richtung", feld: "parameter.richtung",
          schwere: "achtung", hinweis: "Richtung muss „hoechstens“ oder „mindestens“ sein.",
        });
      }
      if (!strengZahl(p.grenze)) {
        addWarnung(warnungen, {
          code: p.grenze === null ? "WERT_OFFEN" : "FELD_FEHLT", bereich: "parameter", schluessel: "grenze", feld: "parameter.grenze",
          schwere: "achtung",
          hinweis: p.grenze === null ? `Grenze ist offen (${UNBESTIMMT_WERT_LABEL}).` : "Grenzwerte müssen eine Zahl sein.",
          wert: p.grenze === null ? null : undefined,
        });
      }
      break;
    case "grenzregel": {
      const hatMax = strengZahl(p.hoechstens);
      const hatMin = strengZahl(p.mindestens);
      if (!hatMax && !hatMin) {
        if (voll(p.grenzeAus)) {
          addWarnung(warnungen, {
            code: "WERT_OFFEN", bereich: "parameter", schluessel: "grenzeAus", feld: `parameter.${p.grenzeAus}`,
            schwere: "hinweis", hinweis: `Grenze stammt aus Betriebsvorgabe (${p.grenzeAus}) — ${UNBESTIMMT_WERT_LABEL}.`, wert: null,
          });
        } else {
          addWarnung(warnungen, {
            code: "WERT_OFFEN", bereich: "parameter", schluessel: "grenze", feld: "parameter.hoechstens/mindestens",
            schwere: "achtung", hinweis: `Keine Grenze eingetragen (${UNBESTIMMT_WERT_LABEL}).`, wert: null,
          });
        }
      }
      break;
    }
    case "besetzungsregel":
      if (!Array.isArray(p.anforderungen) || !p.anforderungen.length) {
        addWarnung(warnungen, {
          code: "FELD_FEHLT", bereich: "parameter", schluessel: "anforderungen", feld: "parameter.anforderungen",
          schwere: "achtung", hinweis: "Mindestens eine Besetzungsanforderung ist nötig.",
        });
      } else {
        p.anforderungen.forEach((a, i) => {
          const sk = `anforderungen[${i}]`;
          if (!istObjekt(a) || !voll(a.art)) {
            addWarnung(warnungen, {
              code: "FELD_FEHLT", bereich: "parameter", schluessel: sk, feld: `parameter.${sk}`,
              schwere: "achtung", hinweis: `Anforderung #${i + 1}: Art fehlt.`,
            });
            return;
          }
          if (a.art === "anzahl" && !strengZahl(a.min)) {
            addWarnung(warnungen, {
              code: "WERT_OFFEN", bereich: "parameter", schluessel: `${sk}.min`, feld: `parameter.${sk}.min`,
              schwere: "achtung", hinweis: `Anforderung #${i + 1}: Mindestanzahl fehlt (${UNBESTIMMT_WERT_LABEL}).`, wert: null,
            });
          } else if (a.art === "anzahlMit") {
            if (!voll(a.merkmal)) addWarnung(warnungen, { code: "FELD_FEHLT", bereich: "parameter", schluessel: `${sk}.merkmal`, feld: `parameter.${sk}.merkmal`, schwere: "achtung", hinweis: `Anforderung #${i + 1}: Merkmal fehlt.` });
            if (!strengZahl(a.min)) addWarnung(warnungen, { code: "WERT_OFFEN", bereich: "parameter", schluessel: `${sk}.min`, feld: `parameter.${sk}.min`, schwere: "achtung", hinweis: `Anforderung #${i + 1}: Mindestanzahl fehlt (${UNBESTIMMT_WERT_LABEL}).`, wert: null });
          } else if (a.art === "quoteMit") {
            if (!voll(a.merkmal)) addWarnung(warnungen, { code: "FELD_FEHLT", bereich: "parameter", schluessel: `${sk}.merkmal`, feld: `parameter.${sk}.merkmal`, schwere: "achtung", hinweis: `Anforderung #${i + 1}: Merkmal fehlt.` });
            if (!strengZahl(a.min) && !strengZahl(a.max)) addWarnung(warnungen, { code: "WERT_OFFEN", bereich: "parameter", schluessel: `${sk}.quote`, feld: `parameter.${sk}.min/max`, schwere: "achtung", hinweis: `Anforderung #${i + 1}: Quote (min/max) fehlt (${UNBESTIMMT_WERT_LABEL}).`, wert: null });
          } else if (a.art === "verhaeltnis") {
            if (!voll(a.zaehler)) addWarnung(warnungen, { code: "FELD_FEHLT", bereich: "parameter", schluessel: `${sk}.zaehler`, feld: `parameter.${sk}.zaehler`, schwere: "achtung", hinweis: `Anforderung #${i + 1}: Zähler fehlt.` });
            if (!voll(a.nenner)) addWarnung(warnungen, { code: "FELD_FEHLT", bereich: "parameter", schluessel: `${sk}.nenner`, feld: `parameter.${sk}.nenner`, schwere: "achtung", hinweis: `Anforderung #${i + 1}: Nenner fehlt.` });
            if (!strengZahl(a.min)) addWarnung(warnungen, { code: "WERT_OFFEN", bereich: "parameter", schluessel: `${sk}.min`, feld: `parameter.${sk}.min`, schwere: "achtung", hinweis: `Anforderung #${i + 1}: Verhältniswert fehlt (${UNBESTIMMT_WERT_LABEL}).`, wert: null });
          }
        });
      }
      break;
    case "paarregel":
      pflichtText("wenn");
      pflichtText("dann");
      if (p.min !== undefined && (!strengZahl(p.min) || p.min < 1)) {
        addWarnung(warnungen, {
          code: p.min === null ? "WERT_OFFEN" : "FELD_FEHLT", bereich: "parameter", schluessel: "min", feld: "parameter.min",
          schwere: "achtung", hinweis: `Mindestanzahl für „dann“ ist ungültig oder offen (${UNBESTIMMT_WERT_LABEL}).`, wert: null,
        });
      }
      break;
    case "musterregel":
      if (p.art === "verbotenFolge") {
        pflichtKlassen("von");
        pflichtKlassen("dann");
        if (p.abstandTage !== undefined && (!strengGanzzahl(p.abstandTage) || p.abstandTage < 1)) {
          addWarnung(warnungen, {
            code: p.abstandTage === null ? "WERT_OFFEN" : "FELD_FEHLT", bereich: "parameter", schluessel: "abstandTage", feld: "parameter.abstandTage",
            schwere: "achtung", hinweis: "abstandTage muss eine ganze Zahl >= 1 sein.", wert: null,
          });
        }
      } else if (p.art === "hoechstensFolge") {
        pflichtKlassen("klassen");
        if (!strengGanzzahl(p.max) || p.max < 1) {
          addWarnung(warnungen, {
            code: p.max === null ? "WERT_OFFEN" : "FELD_FEHLT", bereich: "parameter", schluessel: "max", feld: "parameter.max",
            schwere: "achtung", hinweis: `Höchstfolge (max) ist offen oder ungültig (${UNBESTIMMT_WERT_LABEL}).`, wert: null,
          });
        }
        if (p.danachFrei !== undefined && (!strengGanzzahl(p.danachFrei) || p.danachFrei < 0)) {
          addWarnung(warnungen, {
            code: p.danachFrei === null ? "WERT_OFFEN" : "FELD_FEHLT", bereich: "parameter", schluessel: "danachFrei", feld: "parameter.danachFrei",
            schwere: "achtung", hinweis: "danachFrei muss eine ganze Zahl >= 0 sein.", wert: null,
          });
        }
      } else if (p.art === "montagFrei") {
        pflichtKlassen("klassen");
        const frei = voll(p.frei) ? p.frei.trim().toLowerCase() : "frei";
        if (Array.isArray(p.klassen) && p.klassen.some((k) => typeof k === "string" && k.trim().toLowerCase() === frei)) {
          addWarnung(warnungen, {
            code: "WERT_UNGUELTIG", bereich: "parameter", schluessel: "klassen", feld: "parameter.klassen",
            schwere: "achtung", hinweis: "„Montag frei“ darf keine Freiklasse als Auslöser enthalten.",
          });
        }
      } else {
        addWarnung(warnungen, {
          code: "FELD_FEHLT", bereich: "parameter", schluessel: "art", feld: "parameter.art",
          schwere: "achtung", hinweis: "Musterart (verbotenFolge, hoechstensFolge, montagFrei) fehlt.",
        });
      }
      break;
    case "blockregel":
      if (!Array.isArray(p.wochentage) || p.wochentage.length < 2
        || p.wochentage.some((w) => !strengGanzzahl(w) || w < 0 || w > 6)
        || new Set(p.wochentage).size !== p.wochentage.length) {
        addWarnung(warnungen, {
          code: "FELD_FEHLT", bereich: "parameter", schluessel: "wochentage", feld: "parameter.wochentage",
          schwere: "achtung", hinweis: "wochentage braucht mindestens zwei eindeutige Werte zwischen 0 und 6.",
        });
      }
      if (p.gruppen !== undefined && p.gruppen !== null) {
        if (!istObjekt(p.gruppen) || Object.keys(p.gruppen).some((k) => !voll(p.gruppen[k]))) {
          addWarnung(warnungen, {
            code: "WERT_UNGUELTIG", bereich: "parameter", schluessel: "gruppen", feld: "parameter.gruppen",
            schwere: "achtung", hinweis: "gruppen muss ein Objekt mit nicht-leeren Gruppenbezeichnungen sein.",
          });
        }
      }
      break;
    case "verteilungsregel":
      pflichtText("groesse");
      if (!strengZahl(p.maxAbweichung) || p.maxAbweichung < 0) {
        addWarnung(warnungen, {
          code: p.maxAbweichung === null ? "WERT_OFFEN" : "FELD_FEHLT", bereich: "parameter", schluessel: "maxAbweichung", feld: "parameter.maxAbweichung",
          schwere: "achtung",
          hinweis: `Maximale Abweichung ist offen oder ungültig (${UNBESTIMMT_WERT_LABEL}) — wird nie als 0 angenommen.`,
          wert: null,
        });
      }
      break;
    case "wunschregel": {
      if (!["frei", "dienstart", "keineDienstart"].includes(p.wunsch)) {
        addWarnung(warnungen, {
          code: "FELD_FEHLT", bereich: "parameter", schluessel: "wunsch", feld: "parameter.wunsch",
          schwere: "achtung", hinweis: "Wunschart (frei, dienstart, keineDienstart) fehlt.",
        });
      } else if (p.wunsch !== "frei") {
        pflichtKlassen("klassen");
      }
      if (p.prioritaet !== undefined && (!strengGanzzahl(p.prioritaet) || p.prioritaet < 1 || p.prioritaet > 5)) {
        addWarnung(warnungen, {
          code: p.prioritaet === null ? "WERT_OFFEN" : "WERT_UNGUELTIG", bereich: "parameter", schluessel: "prioritaet", feld: "parameter.prioritaet",
          schwere: "hinweis", hinweis: "Priorität muss eine ganze Zahl von 1 bis 5 sein.", wert: null,
        });
      }
      const wt = p.wochentage;
      const daten = p.daten;
      const wtUngueltig = wt !== undefined && wt !== null && (!Array.isArray(wt) || wt.some((w) => !strengGanzzahl(w) || w < 0 || w > 6));
      const datenUngueltig = daten !== undefined && daten !== null && (!Array.isArray(daten) || daten.some((d) => !istTag(d)));
      if (wtUngueltig) {
        addWarnung(warnungen, {
          code: "WERT_UNGUELTIG", bereich: "parameter", schluessel: "wochentage", feld: "parameter.wochentage",
          schwere: "achtung", hinweis: "wochentage enthält ungültige Einträge (erwartet 0 bis 6).",
        });
      }
      if (datenUngueltig) {
        addWarnung(warnungen, {
          code: "WERT_UNGUELTIG", bereich: "parameter", schluessel: "daten", feld: "parameter.daten",
          schwere: "achtung", hinweis: "daten enthält ungültige ISO-Tage.",
        });
      }
      const hatWt = Array.isArray(wt) && wt.length > 0 && !wtUngueltig;
      const hatDaten = Array.isArray(daten) && daten.length > 0 && !datenUngueltig;
      if (!hatWt && !hatDaten) {
        addWarnung(warnungen, {
          code: "FELD_FEHLT", bereich: "parameter", schluessel: "wochentage/daten", feld: "parameter.wochentage/daten",
          schwere: "achtung", hinweis: "Mindestens wochentage oder daten muss gesetzt sein.",
        });
      }
      break;
    }
    default:
      break;
  }

  return warnungen;
}

/**
 * Liefert Warnungen zu fehlenden oder offenen Feldern einer Tarifvorlage oder Regel.
 * Setzt niemals Standard- oder Schätzwerte ein.
 * @param {any} eintrag
 * @param {{ heute?: string }} [optionen]
 */
export function fehlendeFelderWarnungen(eintrag, optionen = {}) {
  const opt = istObjekt(optionen) ? optionen : {};
  const warnungen = [];

  if (!istObjekt(eintrag)) {
    addWarnung(warnungen, {
      code: "EINTRAG_UNGUELTIG", bereich: "eintrag", schluessel: "eintrag", feld: "eintrag",
      schwere: "recht", hinweis: "Eintrag fehlt oder ist ungültig.", wert: null,
    });
    return warnungen;
  }

  if (istBranchenregelwerk(eintrag)) {
    for (const err of offeneAktivierungenBranchenregelwerk(eintrag)) {
      addWarnung(warnungen, {
        code: "AKTIV_OHNE_WERT",
        bereich: err.bereich,
        schluessel: err.schluessel,
        feld: err.feld,
        schwere: "recht",
        hinweis: err.hinweis,
        wert: null,
      });
    }
    const aktivOhneWertFelder = new Set(warnungen.map((w) => w.feld));
    for (const f of offenePflegefelderZaehlen(eintrag).felder) {
      if (aktivOhneWertFelder.has(f.pfad)) continue;
      const teile = String(f.pfad || "").split(".");
      const bereich = teile[0] || "regelwerk";
      const schluessel = teile.slice(1).join(".") || f.schluessel || "wert";
      addWarnung(warnungen, {
        code: "WERT_OFFEN",
        bereich,
        schluessel,
        feld: f.pfad,
        schwere: "achtung",
        hinweis: `Betrieblicher oder tariflicher Parameter „${f.pfad}“ ist offen (${UNBESTIMMT_WERT_LABEL}) — vor Anwendung im Betrieb festlegen.`,
        wert: null,
      });
    }
    for (const pfad of felderOhneFundstelleAuflisten(eintrag)) {
      const teile = String(pfad).split(".");
      const bereich = teile[0] || "regelwerk";
      const schluessel = teile.slice(1).join(".") || pfad;
      addWarnung(warnungen, {
        code: "BELEG_FEHLT",
        bereich,
        schluessel,
        feld: pfad,
        schwere: "hinweis",
        hinweis: `Fundstelle oder Stand-Datum für „${pfad}“ fehlt (Tarifvertrag, Dienst- oder Betriebsvereinbarung dokumentieren).`,
      });
    }
    if (eintrag.pruefstatus !== "geprueft" || istRegelwerkGrundgeruest(eintrag)) {
      addWarnung(warnungen, {
        code: "FREIGABE_OFFEN",
        bereich: "freigabe",
        schluessel: "pruefstatus",
        feld: "pruefstatus",
        schwere: "hinweis",
        hinweis: "Branchenregelwerk ist als vorläufiges Grundgerüst eingestuft (Freigabe offen).",
      });
    }
  } else if (istTarifvorlage(eintrag)) {
    const punkte = tarifvorlageOffenePunkte(eintrag, { heute: opt.heute });
    for (const p of punkte) {
      const code = p.grund === "wert_offen" ? "WERT_OFFEN"
        : (p.grund === "beleg_offen" ? "BELEG_FEHLT"
          : (p.grund === "freigabe_offen" ? "FREIGABE_OFFEN" : "EINTRAG_UNGUELTIG"));
      const schwere = p.grund === "vorlage_ungueltig" ? "recht"
        : (p.grund === "wert_offen" ? "achtung" : "hinweis");
      const hinweis = p.grund === "wert_offen" ? `${p.text} (${UNBESTIMMT_WERT_LABEL})` : p.text;
      addWarnung(warnungen, {
        code,
        bereich: p.bereich,
        schluessel: p.schluessel,
        feld: `${p.bereich}.${p.schluessel}`,
        schwere,
        hinweis,
        wert: p.grund === "wert_offen" ? null : undefined,
      });
    }
  } else {
    const typ = regelartVon(eintrag);
    if (!typ) {
      addWarnung(warnungen, {
        code: "FELD_FEHLT", bereich: "metadaten", schluessel: "typ", feld: "typ",
        schwere: "recht", hinweis: "Regelart fehlt oder ist unbekannt.", wert: null,
      });
    } else {
      warnungen.push(...regelWarnungen(eintrag, typ));
    }
  }

  return warnungen.sort((a, b) => (
    schwereRang(a.schwere) - schwereRang(b.schwere)
    || a.bereich.localeCompare(b.bereich)
    || a.schluessel.localeCompare(b.schluessel)
  ));
}

function schluesselSensibel(k) {
  return SENSIBLE_SCHLUESSEL.test(k) || SENSIBLE_TOKEN.test(k);
}

/**
 * Erstellt eine begrenzte, bereinigte, JSON-sichere Schema-Vorschau ohne DOM/React.
 * Entfernt gefährliche/sensible Schlüssel, markiert offene `null`-Werte ehrlich
 * und erfindet niemals fehlende Werte.
 * @param {any} eintrag
 * @param {{ heute?: string, maxTiefe?: number, maxSchluessel?: number, maxEintraege?: number, maxTextLaenge?: number }} [optionen]
 */
export function sichereSchemaVorschau(eintrag, optionen = {}) {
  const opt = istObjekt(optionen) ? optionen : {};
  const maxTiefe = clampGanzzahl(opt.maxTiefe, 5, 1, 8);
  const maxSchluessel = clampGanzzahl(opt.maxSchluessel, 40, 1, 100);
  const maxEintraege = clampGanzzahl(opt.maxEintraege, 25, 1, 100);
  const maxTextLaenge = clampGanzzahl(opt.maxTextLaenge, 200, 20, 1000);

  if (!istObjekt(eintrag)) {
    return {
      ok: false,
      art: "unbekannt",
      id: null,
      bezeichnung: null,
      pruefstatus: "vorlaeufig",
      offeneWerteAnzahl: 0,
      gekuerzt: false,
      hinweise: ["Eintrag fehlt oder ist kein Objekt."],
      felder: [],
      vorschau: null,
    };
  }

  const art = istBranchenregelwerk(eintrag)
    ? "branchenregelwerk"
    : (istTarifvorlage(eintrag) ? "tarifvorlage" : (regelartVon(eintrag) ? "regel" : "unbekannt"));
  const herkunft = art === "tarifvorlage" || art === "branchenregelwerk" ? "kanonisch" : "regelregister";
  const pruefstatus = kanonischerStatus(eintrag, { herkunft, heute: opt.heute });
  const hinweise = new Set();
  const felder = [];
  const aktiv = new WeakSet();
  let offeneWerteAnzahl = 0;
  let gekuerzt = false;

  const bereinige = (wert, pfad, tiefe) => {
    if (wert === null) {
      if (pfad.endsWith(".wert") || pfad === "wert" || pfad.endsWith(".faktor") || pfad === "faktor") {
        offeneWerteAnzahl += 1;
        felder.push({ pfad, wert: null, anzeige: UNBESTIMMT_WERT_LABEL, offen: true });
      } else if (tiefe <= 2 && pfad) {
        felder.push({ pfad, wert: null, anzeige: UNBESTIMMT_WERT_LABEL, offen: true });
      }
      return null;
    }
    if (wert === undefined) return undefined;
    const t = typeof wert;
    if (t === "boolean") return wert;
    if (t === "bigint") {
      hinweise.add("Große Ganzzahl als Text dargestellt.");
      return String(wert);
    }
    if (t === "number") {
      if (!Number.isFinite(wert)) {
        hinweise.add("Nicht-endliche Zahl wurde als null dargestellt.");
        return null;
      }
      return wert;
    }
    if (t === "string") {
      if (wert.length > maxTextLaenge) {
        gekuerzt = true;
        hinweise.add("Text wurde für die Vorschau gekürzt.");
        return `${wert.slice(0, maxTextLaenge)}…`;
      }
      return wert;
    }
    if (t === "function" || t === "symbol") {
      hinweise.add("Nicht-serialisierbare Werte wurden ausgelassen.");
      return undefined;
    }
    if (wert instanceof Date) {
      return Number.isNaN(wert.getTime()) ? null : wert.toISOString();
    }
    if (aktiv.has(wert)) {
      gekuerzt = true;
      hinweise.add("Zirkulärer Verweis wurde unterbunden.");
      return "[Zirkulaerer Verweis]";
    }
    if (tiefe >= maxTiefe) {
      gekuerzt = true;
      hinweise.add("Maximale Vorschautiefe erreicht.");
      return "[Tiefe begrenzt]";
    }

    aktiv.add(wert);
    try {
      if (Array.isArray(wert)) {
        const grenze = Math.min(wert.length, maxEintraege);
        if (wert.length > maxEintraege) {
          gekuerzt = true;
          hinweise.add("Liste wurde für die Vorschau gekürzt.");
        }
        const out = [];
        for (let i = 0; i < grenze; i += 1) {
          const item = bereinige(wert[i], `${pfad}[${i}]`, tiefe + 1);
          out.push(item === undefined ? null : item);
        }
        return out;
      }

      const alleSchluessel = Object.keys(wert).sort();
      const out = Object.create(null);
      let anzahl = 0;
      for (const k of alleSchluessel) {
        if (GEFAEHRLICHE_SCHLUESSEL.has(k)) {
          hinweise.add("Gefährlicher Schlüssel wurde entfernt.");
          continue;
        }
        if (anzahl >= maxSchluessel) {
          gekuerzt = true;
          hinweise.add("Objektschlüssel wurden für die Vorschau gekürzt.");
          break;
        }
        const unterPfad = pfad ? `${pfad}.${k}` : k;
        if (schluesselSensibel(k)) {
          hinweise.add("Sensibles Feld wurde ausgeblendet.");
          out[k] = "[entfernt]";
          anzahl += 1;
          continue;
        }
        const b = bereinige(wert[k], unterPfad, tiefe + 1);
        if (b !== undefined) {
          out[k] = b;
          if (tiefe <= 1 && (k === "id" || k === "bezeichnung" || k === "name" || k === "version" || k === "typ" || k === "regelart" || k === "pruefstatus")) {
            felder.push({ pfad: unterPfad, wert: b, anzeige: wertAnzeige(b), offen: false });
          }
          anzahl += 1;
        }
      }
      return JSON.parse(JSON.stringify(out));
    } finally {
      aktiv.delete(wert);
    }
  };

  const vorschau = bereinige(eintrag, "", 0);
  felder.sort((a, b) => a.pfad.localeCompare(b.pfad));

  return {
    ok: true,
    art,
    id: voll(eintrag.id) ? eintrag.id.trim() : null,
    bezeichnung: voll(eintrag.bezeichnung) ? eintrag.bezeichnung.trim() : (voll(eintrag.name) ? eintrag.name.trim() : null),
    pruefstatus,
    offeneWerteAnzahl,
    gekuerzt,
    hinweise: [...hinweise].sort(),
    felder,
    vorschau,
  };
}

const UHRZEIT_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export const EBENEN_LABEL = Object.freeze({
  gesetzlich: "Gesetz",
  tariflich: "Tarif",
  betrieblich: "Betrieb",
});

export const VORRANG_LABEL = Object.freeze({
  gesetzlich: "Vorrang: Gesetz (ArbZG)",
  strengere_regel: "Vorrang: strengere Regel",
  bestand_geschuetzt: "Bestandsschutz (kein automatisches Überschreiben)",
  pruefung_erforderlich: "Klärung erforderlich",
});

const PAKET_ALIAS = Object.freeze({
  pflegeeinrichtungen: "pflege",
  krankenhaus: "klinik",
  produktion: "industrie",
});

/** Ermittelt das passende aktive Z5-Branchenpaket eines Mandanten (ohne Mutation). */
export function mandantBranchenpaket(mandant) {
  if (!mandant || typeof mandant !== "object") return null;
  const norm = (x) => {
    if (typeof x !== "string") return "";
    const k = x.trim().toLowerCase();
    return Object.prototype.hasOwnProperty.call(PAKET_ALIAS, k) ? PAKET_ALIAS[k] : k;
  };
  if (Array.isArray(mandant.pakete)) {
    for (const p of mandant.pakete) {
      const np = norm(p);
      if (AKTIVE_Z5_BRANCHENPAKETE.includes(np)) return np;
    }
  }
  const nb = norm(mandant.branche);
  return AKTIVE_Z5_BRANCHENPAKETE.includes(nb) ? nb : null;
}

/** Liefert die zulässigen numerischen Grenzen (inkl. ArbZG-Schranken) für ein Editor-Feld. */
export function feldGrenzen(gruppe, schluessel, feld) {
  if (gruppe === "zuschlaege") {
    const max = feld?.einheit === "eur_je_stunde" ? 1000 : feld?.einheit === "faktor" ? 10 : 500;
    return { min: 0, max };
  }
  if (gruppe === "pausenUndRuhezeit") {
    if (schluessel === "betrieblicheRuhezeitStunden") return { min: ARBZG_HARTE_GRENZEN.ruhezeitMinStunden, max: 48, arbzg: "Mindestruhezeit nach § 5 Abs. 1 ArbZG" };
    if (schluessel === "betrieblichePauseAb6hMinuten") return { min: ARBZG_HARTE_GRENZEN.pauseAb6hMinMinuten, max: 240, arbzg: "Mindestpause ab 6 Std. nach § 4 Satz 1 ArbZG" };
    if (schluessel === "betrieblichePauseAb9hMinuten") return { min: ARBZG_HARTE_GRENZEN.pauseAb9hMinMinuten, max: 240, arbzg: "Mindestpause ab 9 Std. nach § 4 Satz 1 ArbZG" };
    return { min: 0, max: 240 };
  }
  if (gruppe === "schichtKorridore") {
    if (schluessel === "betrieblichMaxSchichtStunden") return { min: 0.25, max: ARBZG_HARTE_GRENZEN.maxWerktagMitAusgleichStunden, arbzg: "Höchstarbeitszeit nach § 3 Satz 2 ArbZG" };
    if (schluessel === "minSchichtStunden") return { min: 0.25, max: ARBZG_HARTE_GRENZEN.maxWerktagMitAusgleichStunden, arbzg: "Höchstarbeitszeit nach § 3 Satz 2 ArbZG" };
    if (schluessel === "gesetzlichAusgleichWochenMax") return { min: 1, max: 104, ganzzahl: true };
    if (schluessel === "maxNachtschichtenFolge") return { min: 1, max: 31, ganzzahl: true };
    if (schluessel === "wochenstunden" || schluessel === "optOutMaxWochenstunden") return { min: 1, max: 60 };
    return { min: 0, max: 104 };
  }
  if (gruppe === "rufbereitschaft") {
    if (schluessel === "ruhezeitNachEinsatzStunden") return { min: ARBZG_HARTE_GRENZEN.ruhezeitMinStunden, max: 48, arbzg: "Mindestruhezeit nach § 5 Abs. 1 ArbZG" };
    if (schluessel === "inanspruchnahmeMindestMinuten") return { min: 0, max: 480 };
    return { min: 0, max: 5 };
  }
  if (gruppe === "bereitschaftsdienstStufen") {
    if (schluessel === "bewertungsFaktor") return { min: 0, max: 1 };
    return { min: 0, max: 100 };
  }
  if (gruppe === "ausgleich") {
    if (schluessel === "ersatzruhetagSonntagTage") {
      return { min: 1, max: ARBZG_HARTE_GRENZEN.ersatzruhetagSonntagTage, ganzzahl: true, arbzg: "Ersatzruhetag für Sonntagsarbeit nach § 11 Abs. 3 ArbZG" };
    }
    if (schluessel === "ersatzruhetagFeiertagWochen") {
      return { min: 1, max: ARBZG_HARTE_GRENZEN.ersatzruhetagFeiertagWochen, ganzzahl: true, arbzg: "Ersatzruhetag für Feiertagsarbeit nach § 11 Abs. 3 ArbZG" };
    }
    if (schluessel === "mindestSonntageFreiImJahr") {
      return { min: ARBZG_HARTE_GRENZEN.mindestSonntageFreiImJahr, max: 366, ganzzahl: true, arbzg: "Mindestzahl beschäftigungsfreier Sonntage im Jahr nach § 11 Abs. 1 ArbZG" };
    }
    return { min: 0, max: feld?.einheit === "faktor" ? 10 : 366 };
  }
  return { min: 0, max: 10000 };
}

/** Validiert ein einzelnes Editor-Regelfeld gegen Typ, Bereich und ArbZG-Unter-/Obergrenzen. */
export function feldFehlerText(feld, gruppe, schluessel, rohWert = undefined) {
  if (!feld || typeof feld !== "object") return "";
  if (feld.hart === true) return "";
  const hatRoh = rohWert !== undefined;
  const text = hatRoh ? String(rohWert).trim() : null;
  if (feld.wert === null) {
    if (feld.aktiv === true) return "Ein Zuschlag ohne eingetragenen Wert darf nicht aktiv sein.";
    if (feld.quelle === QUELLE_BETRIEBLICH && feld.pruefstatus === "geprueft") {
      return "Ein offenes Feld ohne Wert darf nicht als geprüft gelten.";
    }
    return "";
  }
  if (feld.einheit === "uhrzeit") {
    if (typeof feld.wert !== "string" || !UHRZEIT_RE.test(feld.wert)) {
      return "Bitte eine gültige Uhrzeit im Format HH:MM eingeben (z. B. 22:00).";
    }
    return "";
  }
  if (feld.einheit === "boolean") {
    return typeof feld.wert === "boolean" ? "" : "Bitte „Ja“, „Nein“ oder „noch zu pflegen“ wählen.";
  }
  if (typeof feld.wert !== "number" || !Number.isFinite(feld.wert)) {
    return text ? `„${text}“ ist keine gültige Zahl.` : "Bitte eine gültige Zahl eingeben oder leer lassen.";
  }
  const { min, max, arbzg, ganzzahl } = feldGrenzen(gruppe, schluessel, feld);
  if (feld.wert < min) {
    return arbzg
      ? `Unterschreitet die gesetzliche Untergrenze (${min}) — ${arbzg}.`
      : `Der Wert muss mindestens ${min} sein.`;
  }
  if (feld.wert > max) {
    return arbzg
      ? `Überschreitet die gesetzliche Obergrenze (${max}) — ${arbzg}.`
      : `Der Wert darf höchstens ${max} sein.`;
  }
  if (ganzzahl && !Number.isInteger(feld.wert)) {
    return `Bitte eine ganze Zahl zwischen ${min} und ${max} eingeben.`;
  }
  return "";
}

/**
 * Klont ein Branchenregelwerk in eine neue, vorläufige Nachfolgefassung (z. B. 2026 → 2027)
 * mit kollisionsfreier neuer `id`, Vorgängerbezug und fail-closed zurückgesetztem Prüfstatus.
 * @param {any} aktuell
 * @param {readonly any[]} [vorhandene]
 * @param {string | null} [stichtag]
 */
export function erstelleNachfolgefassung(aktuell, vorhandene = [], stichtag = null) {
  if (!istObjekt(aktuell)) return null;
  const tagPlusEins = (t) => {
    if (!istTag(t)) return null;
    return new Date(Date.parse(`${t}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
  };
  let gueltigAb;
  let folgeJahr;
  if (istTag(aktuell.gueltigBis)) {
    gueltigAb = tagPlusEins(aktuell.gueltigBis);
    folgeJahr = Number(gueltigAb.slice(0, 4));
  } else {
    const basisDatum = istTag(aktuell.gueltigAb)
      ? aktuell.gueltigAb
      : (istTag(aktuell.gueltigVon) ? aktuell.gueltigVon : (istTag(stichtag) ? stichtag : "2026-01-01"));
    folgeJahr = Number(basisDatum.slice(0, 4)) + 1;
    gueltigAb = `${folgeJahr}-01-01`;
  }
  const gueltigBis = `${folgeJahr}-12-31`;

  const belegt = new Set();
  if (voll(aktuell.id)) belegt.add(aktuell.id);
  for (const e of Array.isArray(vorhandene) ? vorhandene : []) {
    if (!istObjekt(e)) continue;
    if (voll(e.id)) belegt.add(e.id);
    if (istObjekt(e.regelwerk) && voll(e.regelwerk.id)) belegt.add(e.regelwerk.id);
  }

  const rohBasis = String(aktuell.id || "regelwerk")
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-20\d{2}$/, "") || "regelwerk";
  const stamm = `${rohBasis.slice(0, 52)}-${folgeJahr}`;
  let neueId = stamm.slice(0, 63);
  let z = 2;
  while (belegt.has(neueId)) {
    const suffix = `-${z}`;
    neueId = `${stamm.slice(0, 63 - suffix.length)}${suffix}`;
    z += 1;
  }

  const altName = String(aktuell.name || "Branchenregelwerk").trim();
  const neuerName = /\b20\d{2}\b/.test(altName)
    ? altName.replace(/\b20\d{2}\b(?=(?!.*\b20\d{2}\b))/, String(folgeJahr)).slice(0, 120)
    : `${altName} ${folgeJahr}`.slice(0, 120);

  const klon = bereinigeBranchenregelwerkVorlaeufig(aktuell);
  klon.id = neueId;
  klon.name = neuerName;
  klon.vorgaengerId = voll(aktuell.id) ? aktuell.id : null;
  klon.vorgaengerVersion = voll(aktuell.version) ? aktuell.version : null;
  klon.version = `${folgeJahr}-entwurf-1`;
  klon.gueltigAb = gueltigAb;
  if ("gueltigVon" in klon) delete klon.gueltigVon;
  klon.gueltigBis = gueltigBis;
  klon.pruefstatus = "vorlaeufig";
  klon.grundgeruest = true;
  return klon;
}

/**
 * Liefert das anzuzeigende `Gültig ab`-Datum inklusive Alt-Alias `gueltigVon`.
 * @param {any} regelwerk
 */
export function regelwerkGueltigAbAnzeige(regelwerk) {
  if (!istObjekt(regelwerk)) return "";
  if (typeof regelwerk.gueltigAb === "string" && regelwerk.gueltigAb) return regelwerk.gueltigAb;
  if (typeof regelwerk.gueltigVon === "string" && regelwerk.gueltigVon) return regelwerk.gueltigVon;
  return "";
}

/**
 * Aktualisiert `gueltigAb` und entfernt den Alt-Alias `gueltigVon`, damit
 * beim Bearbeiten kein Widerspruch zwischen `gueltigAb` und `gueltigVon` entsteht.
 * @param {any} regelwerk
 * @param {string | null | undefined} neuerWert
 */
export function setzeGueltigAbNormalisiert(regelwerk, neuerWert) {
  const wert = typeof neuerWert === "string" && neuerWert.trim() !== "" ? neuerWert.trim() : null;
  const basis = istObjekt(regelwerk) ? { ...regelwerk } : {};
  basis.gueltigAb = wert;
  if ("gueltigVon" in basis) delete basis.gueltigVon;
  basis.pruefstatus = "vorlaeufig";
  basis.grundgeruest = true;
  return basis;
}

/**
 * Formuliert die explizite Bestätigung nach einer Importvorschau (`uebernehmen: false` bzw. lokal).
 * @param {{ regelwerk: any, ueberschreibt?: boolean, ungespeichert?: boolean, offeneAnzahl?: number | null, konfliktAnzahl?: number, ueberlappungsAnzahl?: number, istLokal?: boolean }} opt
 */
export function importBestaetigungsText(opt) {
  const rw = istObjekt(opt?.regelwerk) ? opt.regelwerk : {};
  const titel = voll(rw.name) ? `${rw.name} (${rw.id || "ohne ID"})` : String(rw.id || "Regelwerk");
  const teile = [
    opt?.istLokal
      ? `Importvorschau „${titel}“ lokal in den Editor übernehmen (noch nicht gespeichert, Prüfstatus: vorläufig)?`
      : `Importvorschau „${titel}“ übernehmen und speichern (Prüfstatus: vorläufig)?`,
  ];
  if (opt?.ueberschreibt) {
    teile.push(`Achtung: Das bereits gespeicherte Regelwerk „${rw.id}“ wird dabei überschrieben.`);
  }
  if (opt?.ungespeichert) {
    teile.push("Ungespeicherte Änderungen im Editor werden verworfen.");
  }
  const meta = [];
  if (typeof opt?.offeneAnzahl === "number") meta.push(`${opt.offeneAnzahl} offene Pflegefelder`);
  if (opt?.konfliktAnzahl) meta.push(`${opt.konfliktAnzahl} Konflikt(e)`);
  if (opt?.ueberlappungsAnzahl) meta.push(`${opt.ueberlappungsAnzahl} Überlappung(en)`);
  if (meta.length) teile.push(`Vorschau-Befunde: ${meta.join(", ")}.`);
  return teile.join(" ");
}

/**
 * Normalisiert Server-Diagnosen (`validierung`, `arbzgVerstoesse`, `konfliktErklaerung`,
 * `planpruefung`, `ueberlappungen`, `fehlerListe`) für die Anzeige im Editor.
 * @param {any} daten
 * @param {{ aktion?: string, ok?: boolean }} [opt]
 */
export function extrahiereServerDiagnose(daten, opt = {}) {
  const d = istObjekt(daten) ? daten : {};
  const val = istObjekt(d.validierung) ? d.validierung : null;
  const valFehler = Array.isArray(val?.fehler) ? val.fehler.filter((x) => typeof x === "string" && x.trim()) : [];
  const arbzgVerstoesse = Array.isArray(val?.arbzgVerstoesse) ? val.arbzgVerstoesse.filter((x) => typeof x === "string" && x.trim()) : [];
  const fehlerListe = Array.isArray(d.fehlerListe) ? d.fehlerListe.filter((x) => typeof x === "string" && x.trim()) : [];
  const konflikte = Array.isArray(d.konflikte) ? d.konflikte : [];
  const konfliktErklaerung = istObjekt(d.konfliktErklaerung) ? d.konfliktErklaerung : null;
  const planpruefung = istObjekt(d.planpruefung) ? d.planpruefung : null;
  const ueberlappungen = Array.isArray(d.ueberlappungen)
    ? d.ueberlappungen
    : (Array.isArray(d.versionsKette?.ueberlappungen) ? d.versionsKette.ueberlappungen : []);
  const offeneAnzahl = typeof d.offenePflegefelder?.anzahl === "number"
    ? d.offenePflegefelder.anzahl
    : (typeof val?.offenePflegefelder?.anzahl === "number" ? val.offenePflegefelder.anzahl : null);
  const rohBereitschaft = istObjekt(d.freigabeBereitschaft) ? d.freigabeBereitschaft : null;
  const freigabeBereitschaft = rohBereitschaft
    ? {
      bereitZurAktivierung: rohBereitschaft.bereitZurAktivierung === true,
      regelregisterWirksam: rohBereitschaft.regelregisterWirksam === true,
      compileTimeSperre: rohBereitschaft.compileTimeSperre === true,
      offeneFelderAnzahl: Number.isFinite(rohBereitschaft.offeneFelderAnzahl) ? rohBereitschaft.offeneFelderAnzahl : null,
      felderOhneFundstelle: Array.isArray(rohBereitschaft.felderOhneFundstelle)
        ? rohBereitschaft.felderOhneFundstelle.filter((x) => typeof x === "string" && x.trim())
        : [],
      blockierer: Array.isArray(rohBereitschaft.blockierer)
        ? rohBereitschaft.blockierer.filter((x) => typeof x === "string" && x.trim())
        : [],
    }
    : null;
  const hatInhalt = Boolean(
    valFehler.length
    || arbzgVerstoesse.length
    || fehlerListe.length
    || (Array.isArray(konfliktErklaerung?.konflikte) && konfliktErklaerung.konflikte.length)
    || konflikte.length
    || planpruefung
    || ueberlappungen.length
    || freigabeBereitschaft
    || (opt?.aktion === "pruefen")
    || (opt?.ok === false),
  );
  if (!hatInhalt) return null;
  return {
    aktion: typeof opt?.aktion === "string" ? opt.aktion : null,
    ok: opt?.ok !== false && d.ok !== false,
    code: typeof d.code === "string" ? d.code : null,
    fehler: typeof d.fehler === "string" && d.fehler.trim() ? d.fehler.trim() : null,
    fehlerListe,
    validierungFehler: valFehler,
    arbzgVerstoesse,
    konfliktErklaerung,
    konflikte,
    planpruefung,
    ueberlappungen,
    offeneAnzahl,
    freigabeBereitschaft,
  };
}

/**
 * Prüft Integritätswarnungen gespeicherter Regelwerke aus Server-Flags und
 * optionalem lokalen SHA-256-Prüfsummenabgleich.
 * @param {readonly any[]} eintraege
 * @param {any} [serverDaten]
 * @returns {string[]}
 */
export function pruefeGespeicherteIntegritaet(eintraege, serverDaten = null) {
  const warnungen = [];
  const d = istObjekt(serverDaten) ? serverDaten : {};
  const integritaetObj = istObjekt(d.integritaet) ? d.integritaet : null;
  const rohWarnungen = Array.isArray(integritaetObj?.warnungen)
    ? integritaetObj.warnungen
    : (Array.isArray(d.integritaetsWarnungen)
      ? d.integritaetsWarnungen
      : (Array.isArray(d.integritaetsfehler) ? d.integritaetsfehler : []));
  for (const w of rohWarnungen) {
    if (typeof w === "string" && w.trim()) warnungen.push(w.trim());
    else if (istObjekt(w) && typeof w.warnung === "string" && w.warnung.trim()) warnungen.push(w.warnung.trim());
    else if (istObjekt(w) && typeof w.text === "string" && w.text.trim()) warnungen.push(w.text.trim());
    else if (istObjekt(w) && typeof w.fehler === "string" && w.fehler.trim()) warnungen.push(w.fehler.trim());
  }
  if ((integritaetObj?.ok === false || d.integritaetOk === false) && warnungen.length === 0) {
    warnungen.push("Der Server meldet eine Abweichung bei der Prüfsummenprüfung gespeicherter Regelwerke.");
  }
  for (const e of Array.isArray(eintraege) ? eintraege : []) {
    if (!istObjekt(e)) continue;
    const label = voll(e.name) ? `${e.name} (${e.id || "ohne ID"})` : String(e.id || "Regelwerk");
    if (e.integritaetOk === false || e.pruefsummeOk === false || e.pruefsummeGueltig === false) {
      const detail = typeof e.integritaetWarnung === "string" && e.integritaetWarnung.trim()
        ? e.integritaetWarnung.trim()
        : "Gespeicherter Inhalt weicht von der hinterlegten Prüfsumme ab.";
      warnungen.push(`Prüfsummenwarnung für „${label}“: ${detail}`);
      continue;
    }
    if (typeof e.pruefsumme === "string" && e.pruefsumme.length > 0 && istObjekt(e.regelwerk)) {
      try {
        const berechnet = berechneRegelwerkPruefsumme(e.regelwerk);
        if (berechnet !== e.pruefsumme) {
          warnungen.push(`Prüfsummenabweichung für „${label}“: Gespeicherter Inhalt passt nicht zur Prüfsumme.`);
        }
      } catch {
        warnungen.push(`Prüfsumme für „${label}“ konnte nicht geprüft werden.`);
      }
    }
  }
  return [...new Set(warnungen)];
}
