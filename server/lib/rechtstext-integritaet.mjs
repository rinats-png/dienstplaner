/* ==========================================================================
   RECHTSTEXT-INTEGRITÄT UND FREIGABEREIFE (P0 Bereich D — § 3 & § 4)

   Verbindet die Laufzeit- und Betreiber-Freigaben
     12. FREIGEGEBENE_UNTERLAGEN (CENTRIC_FREIGEGEBENE_UNTERLAGEN / Snapshot-Key "FREIGEGEBENE_UNTERLAGEN")
     13. FREIGEGEBENER_STAND     (CENTRIC_FREIGEGEBENER_STAND     / Snapshot-Key "FREIGEGEBENER_STAND")
   kryptografisch mit den tatsächlich im ausgelieferten Build vorhandenen,
   platzhalterfreien Rechtstextfassungen.

   Grundsätze (§ 4):
   - Keine erfundenen Freigaben.
   - Keine Platzhalter-Hashes (kein 0000..., kein Wiederholungsmuster).
   - Keine Freischaltung von Texten mit offenen [ZU_KLAEREN]-, [ZU KLÄREN]-,
     [OFFEN:]-, [BEISPIEL-]-, Status:-ENTWURF-, TODO-, XXX- oder Platzhalter-Marken.
   - Jede Abweichung von SHA-256, RECHTSTEXT_STAND oder Platzhalterfreiheit
     weist die Freigabe fail-closed mit klarem Befund ab.
   ========================================================================== */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { RECHTSTEXT_BUILD_MANIFEST } from "./rechtstext-build-manifest.mjs";

const MODUL_ORDNER = path.dirname(fileURLToPath(import.meta.url));
const REPO_WURZEL = path.resolve(MODUL_ORDNER, "..", "..");

/** Kanonische Dokumentreihenfolge wie ALLE_RECHTSTEXTE in src/rechtstexte.jsx. */
export const RECHTSTEXT_REIHENFOLGE = Object.freeze(["impressum", "datenschutz", "agb", "avv", "vvz"]);

/** Kanonische Dateinamen unter rechtliches/. Für avv wird in synthetischen Testquellen auch avv.md erkannt. */
export const RECHTSTEXT_DATEIEN = Object.freeze({
  impressum: "impressum.md",
  datenschutz: "datenschutz.md",
  agb: "agb.md",
  avv: "auftragsverarbeitung.md",
  vvz: "verarbeitungsverzeichnis.md",
});

const HEX64 = /^[0-9a-f]{64}$/;
const HEX8 = /^[0-9a-f]{8}$/;
const STAND_FORM = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;
const NOT_AUS_WERTE = new Set(["aus", "false", "0", "nein", "off"]);

const PLATZHALTER_QUELLE =
  "(?<ZU_KLAEREN>\\[ZU(?:_|\\s+)KL(?:Ä|AE)REN[^\\]]*\\]?)"
  + "|(?<OFFEN>\\[OFFEN:[^\\]]*\\]?)"
  + "|(?<BEISPIEL>\\[BEISPIEL-[^\\]]*\\]?)"
  + "|(?<ENTWURF>Status:\\s*ENTWURF\\b|\\bnicht\\s+vertragsreif\\b)"
  + "|(?<PLATZHALTER>\\[PLATZHALTER[^\\]]*\\]?|\\bPlatzhalter\\b)"
  + "|(?<TODO>\\b(?:TODO|FIXME|TBD)\\b)"
  + "|(?<XXX>\\bXXX+\\b)";

const PLATZHALTER_TEST = new RegExp(PLATZHALTER_QUELLE, "i");

/**
 * Berechnet den 64-stelligen SHA-256-Hexdigest eines UTF-8-Textes.
 * @param {string} inhalt
 * @returns {string}
 */
export function sha256Hex(inhalt) {
  return createHash("sha256").update(String(inhalt), "utf8").digest("hex");
}

/**
 * Erkennt ungültige Hashes sowie triviale Null-/Wiederholungs-Platzhalterhashes
 * (z. B. "0000...", "aaaa...", "deadbeefdeadbeef...").
 * @param {unknown} hash
 * @returns {boolean}
 */
export function istPlatzhalterSha256(hash) {
  if (typeof hash !== "string" || !HEX64.test(hash)) return true;
  return /^([0-9a-f]{1,16})\1+$/.test(hash);
}

/**
 * Prüft, ob ein Umgebungsvariablen- oder Snapshot-Rohwert ein explizites Not-Aus darstellt.
 * @param {unknown} roh
 * @returns {boolean}
 */
export function istFreigabeNotAus(roh) {
  if (roh === false) return true;
  if (typeof roh !== "string") return false;
  return NOT_AUS_WERTE.has(roh.trim().toLowerCase());
}

/**
 * Schneller Bool-Check, ob ein Rechtstext offene Rechtsplatzhalter oder Entwurfsmarken enthält.
 * @param {unknown} inhalt
 * @returns {boolean}
 */
export function hatRechtstextPlatzhalter(inhalt) {
  return PLATZHALTER_TEST.test(String(inhalt ?? ""));
}

/**
 * Findet alle konkreten Platzhalter- und Entwurfsstellen zeilen- und spaltengenau.
 * @param {string} inhalt
 * @returns {{ zeile: number, spalte: number, art: string, marke: string }[]}
 */
export function findeRechtstextPlatzhalter(inhalt) {
  const text = String(inhalt ?? "");
  const zeilen = text.split("\n");
  const aus = [];
  for (let i = 0; i < zeilen.length; i += 1) {
    const re = new RegExp(PLATZHALTER_QUELLE, "gi");
    for (const m of zeilen[i].matchAll(re)) {
      const gruppen = m.groups || {};
      const gefunden = Object.entries(gruppen).find(([, v]) => v !== undefined);
      aus.push({
        zeile: i + 1,
        spalte: (m.index ?? 0) + 1,
        art: gefunden ? gefunden[0] : "UNBEKANNT",
        marke: m[0],
      });
    }
  }
  return aus;
}

/** @type {any} */
let pruefQuelleOverride = null;
/** @type {{ schluessel: string, ergebnis: any } | null} */
let fsReifeCache = null;

/**
 * NUR FÜR PRÜFUNGEN (unter VITEST): injiziert eine temporäre Rechtstext-Quelle
 * (Verzeichnis oder Text-Map), um Positiv- und Mutationsfälle der echten Krypto-Pipeline
 * zu prüfen, ohne rechtliches/*.md im Repository zu verändern.
 * @param {null | {
 *   wurzel?: string,
 *   rechtlichesVerz?: string,
 *   texte?: Record<string, string>,
 *   revision?: string,
 *   erwartetePruefsumme?: string,
 *   erwarteterStand?: string,
 *   angezeigt?: readonly string[],
 *   pflichtEinwilligung?: readonly string[],
 *   pflichtUnterlagen?: readonly string[],
 * }} quelle
 */
export function rechtstextQuelleFuerPruefungen(quelle) {
  if (!process.env.VITEST) throw new Error("rechtstextQuelleFuerPruefungen: nur unter vitest");
  pruefQuelleOverride = quelle ?? null;
  fsReifeCache = null;
}

function parseKonstanteString(quelltext, name) {
  const m = new RegExp(`export\\s+const\\s+${name}\\s*=\\s*"([^"]+)"`).exec(quelltext);
  return m ? m[1] : null;
}

function parseKonstanteListe(quelltext, name) {
  const m = new RegExp(`export\\s+const\\s+${name}\\s*=\\s*(?:Object\\.freeze\\(\\s*)?\\[([^\\]]*)\\]`).exec(quelltext);
  if (!m) return null;
  const werte = [];
  for (const eintrag of m[1].matchAll(/"([^"]+)"|'([^']+)'/g)) {
    werte.push(eintrag[1] ?? eintrag[2]);
  }
  return werte;
}

function dateiStatFingerabdruck(pfad) {
  try {
    const st = statSync(pfad);
    if (!st.isFile()) return `${pfad}:kein-file`;
    return `${pfad}:${st.size}:${st.mtimeMs}`;
  } catch {
    return `${pfad}:fehlt`;
  }
}

function dokumentAnalyse(id, relDatei, inhalt) {
  if (typeof inhalt !== "string") {
    return {
      id,
      datei: relDatei,
      vorhanden: false,
      bytes: 0,
      sha256: null,
      platzhalterFrei: false,
      offeneMarkenAnzahl: 0,
      fundstellen: [],
    };
  }
  const fundstellen = findeRechtstextPlatzhalter(inhalt);
  const bytes = Buffer.byteLength(inhalt, "utf8");
  return {
    id,
    datei: relDatei,
    vorhanden: true,
    bytes,
    sha256: sha256Hex(inhalt),
    platzhalterFrei: bytes > 0 && fundstellen.length === 0,
    offeneMarkenAnzahl: fundstellen.length,
    fundstellen,
  };
}

function baueReifeErgebnis({
  quelleArt,
  revision,
  erwartetePruefsumme,
  erwarteteAngezeigtSha256 = null,
  gebauterStand,
  angezeigt,
  pflichtEinwilligung,
  pflichtUnterlagen,
  dokumente,
  texteRoh,
  pruefeGegenBuildManifest,
  zusatzDriftGruende = [],
}) {
  const driftGruende = [...zusatzDriftGruende];

  const geordnetAngezeigt = RECHTSTEXT_REIHENFOLGE.filter((id) => Array.isArray(angezeigt) && angezeigt.includes(id));
  let angezeigtSha256 = null;
  let berechnetePruefsumme = null;
  if (texteRoh) {
    if (geordnetAngezeigt.length > 0 && geordnetAngezeigt.every((id) => typeof texteRoh[id] === "string")) {
      const h = createHash("sha256");
      for (const id of geordnetAngezeigt) h.update(texteRoh[id], "utf8");
      angezeigtSha256 = h.digest("hex");
      berechnetePruefsumme = angezeigtSha256.slice(0, 8);
    }
  } else if (quelleArt === "build_manifest"
    && typeof erwartetePruefsumme === "string" && HEX8.test(erwartetePruefsumme)
    && typeof erwarteteAngezeigtSha256 === "string" && !istPlatzhalterSha256(erwarteteAngezeigtSha256)
    && erwarteteAngezeigtSha256.startsWith(erwartetePruefsumme)) {
    angezeigtSha256 = erwarteteAngezeigtSha256;
    berechnetePruefsumme = erwartetePruefsumme;
  }

  const sollStandAusSumme = typeof revision === "string" && revision && typeof berechnetePruefsumme === "string"
    ? `${revision}-${berechnetePruefsumme}`
    : null;
  const pruefsummeStimmt = Boolean(
    typeof erwartetePruefsumme === "string"
    && HEX8.test(erwartetePruefsumme)
    && berechnetePruefsumme === erwartetePruefsumme
    && typeof gebauterStand === "string"
    && STAND_FORM.test(gebauterStand)
    && !gebauterStand.startsWith("DEMO-")
    && gebauterStand === sollStandAusSumme,
  );

  if (pruefeGegenBuildManifest) {
    const mf = RECHTSTEXT_BUILD_MANIFEST;
    if (!mf || typeof mf !== "object") {
      driftGruende.push("RECHTSTEXT_BUILD_MANIFEST fehlt oder ist ungültig");
    } else {
      if (mf.revision !== revision) driftGruende.push(`Revision weicht vom Build-Manifest ab (${revision} vs. ${mf.revision})`);
      if (mf.pruefsummeAngezeigt !== erwartetePruefsumme) {
        driftGruende.push(`RECHTSTEXT_PRUEFSUMME weicht vom Build-Manifest ab (${erwartetePruefsumme} vs. ${mf.pruefsummeAngezeigt})`);
      }
      if (typeof mf.angezeigtSha256 !== "string" || istPlatzhalterSha256(mf.angezeigtSha256)
        || (angezeigtSha256 !== null && mf.angezeigtSha256 !== angezeigtSha256)) {
        driftGruende.push("angezeigtSha256 weicht vom Build-Manifest ab");
      }
      if (mf.rechtstextStand !== gebauterStand) {
        driftGruende.push(`RECHTSTEXT_STAND weicht vom Build-Manifest ab (${gebauterStand} vs. ${mf.rechtstextStand})`);
      }
      if (JSON.stringify(geordnetAngezeigt) !== JSON.stringify(mf.angezeigt)) {
        driftGruende.push("RECHTSTEXTE_ANGEZEIGT weicht vom Build-Manifest ab");
      }
      if (JSON.stringify(pflichtEinwilligung) !== JSON.stringify(mf.pflichtEinwilligung)) {
        driftGruende.push("RECHTSTEXTE_PFLICHT weicht vom Build-Manifest ab");
      }
      for (const id of RECHTSTEXT_REIHENFOLGE) {
        const istDok = dokumente[id];
        const sollDok = mf.dokumente?.[id];
        if (!sollDok || typeof sollDok.sha256 !== "string" || istPlatzhalterSha256(sollDok.sha256)) {
          driftGruende.push(`Build-Manifest enthält keinen gültigen SHA-256 für ${id}`);
        } else if (!istDok?.vorhanden || istDok.sha256 !== sollDok.sha256) {
          driftGruende.push(`SHA-256 von ${id} (${istDok?.datei || id}) weicht vom Build-Manifest ab`);
        } else if (istDok.offeneMarkenAnzahl !== sollDok.offeneMarkenAnzahl) {
          driftGruende.push(`Platzhalteranzahl von ${id} weicht vom Build-Manifest ab`);
        }
      }
    }
  } else if (quelleArt === "build_manifest") {
    if (typeof angezeigtSha256 !== "string" || istPlatzhalterSha256(angezeigtSha256)) {
      driftGruende.push("Build-Manifest enthält keinen gültigen angezeigtSha256");
    }
    for (const id of RECHTSTEXT_REIHENFOLGE) {
      const istDok = dokumente[id];
      if (!istDok?.vorhanden || typeof istDok.sha256 !== "string" || istPlatzhalterSha256(istDok.sha256)) {
        driftGruende.push(`Build-Manifest für ${id} fehlt oder trägt ungültigen SHA-256`);
      }
    }
  }

  const manifestDrift = driftGruende.length > 0;
  const offeneStellenGesamt = [];
  for (const id of RECHTSTEXT_REIHENFOLGE) {
    const dok = dokumente[id];
    if (!dok || !Array.isArray(dok.fundstellen)) continue;
    for (const f of dok.fundstellen) {
      offeneStellenGesamt.push({
        dokumentId: id,
        datei: dok.datei,
        zeile: f.zeile,
        spalte: f.spalte,
        art: f.art,
        marke: f.marke,
      });
    }
  }

  const nichtAngezeigtePflichttexte = (Array.isArray(pflichtEinwilligung) ? pflichtEinwilligung : [])
    .filter((id) => !geordnetAngezeigt.includes(id));

  const standBlockierendeGruende = [];
  for (const id of nichtAngezeigtePflichttexte) {
    standBlockierendeGruende.push("Pflichttext nicht angezeigt: " + id);
  }
  for (const id of geordnetAngezeigt) {
    if (id === "vvz" || !dokumente[id]?.platzhalterFrei || (texteRoh && !texteRoh[id]?.trim())) {
      standBlockierendeGruende.push("Anzeige nicht veröffentlichungsfähig: " + id);
    }
  }
  if (manifestDrift) standBlockierendeGruende.push(...driftGruende);
  if (!pruefsummeStimmt) {
    standBlockierendeGruende.push(
      `Prüfsumme/Stand der eingebauten Rechtstexte ist nicht konsistent (erwartet ${gebauterStand || "?"}, berechnet ${sollStandAusSumme || "?"})`,
    );
  }
  if (typeof angezeigtSha256 !== "string" || istPlatzhalterSha256(angezeigtSha256)) {
    standBlockierendeGruende.push("Vollständiger SHA-256 der angezeigten Rechtstexte fehlt oder ist ungültig");
  }
  if (!Array.isArray(pflichtEinwilligung) || pflichtEinwilligung.length === 0) {
    standBlockierendeGruende.push("Pflichttextliste für Einwilligung ist leer");
  } else {
    for (const id of pflichtEinwilligung) {
      const dok = dokumente[id];
      if (!dok || !dok.vorhanden || dok.bytes <= 0) {
        standBlockierendeGruende.push(`Pflichttext ${id} fehlt oder ist leer`);
      } else if (!dok.platzhalterFrei) {
        standBlockierendeGruende.push(
          `Pflichttext ${id} (${dok.datei}) enthält noch ${dok.offeneMarkenAnzahl} offene Platzhalter-/Entwurfsmarke(n)`,
        );
      }
    }
  }

  const unterlagenBlockierendeGruende = [];
  for (const id of pflichtUnterlagen ?? []) {
    if (!geordnetAngezeigt.includes(id)) unterlagenBlockierendeGruende.push("Unterlage nicht angezeigt: " + id);
  }
  if (!pruefsummeStimmt || geordnetAngezeigt.includes("vvz")) {
    unterlagenBlockierendeGruende.push("Die öffentliche Fassung ist nicht eindeutig.");
  }
  if (manifestDrift) unterlagenBlockierendeGruende.push(...driftGruende);
  if (!Array.isArray(pflichtUnterlagen) || pflichtUnterlagen.length === 0) {
    unterlagenBlockierendeGruende.push("Pflichtdokumentliste für Vertragsunterlagen ist leer");
  } else {
    for (const id of pflichtUnterlagen) {
      const dok = dokumente[id];
      if (!dok || !dok.vorhanden || dok.bytes <= 0) {
        unterlagenBlockierendeGruende.push(`Vertragsunterlage ${id} fehlt oder ist leer`);
      } else if (istPlatzhalterSha256(dok.sha256)) {
        unterlagenBlockierendeGruende.push(`Vertragsunterlage ${id} trägt keinen gültigen SHA-256-Hash`);
      } else if (!dok.platzhalterFrei) {
        unterlagenBlockierendeGruende.push(
          `Vertragsunterlage ${id} (${dok.datei}) enthält noch ${dok.offeneMarkenAnzahl} offene Platzhalter-/Entwurfsmarke(n)`,
        );
      }
    }
  }

  return {
    quelleArt,
    manifestDrift,
    driftGruende,
    gebauterStand: typeof gebauterStand === "string" ? gebauterStand : null,
    revision: typeof revision === "string" ? revision : null,
    erwartetePruefsumme: typeof erwartetePruefsumme === "string" ? erwartetePruefsumme : null,
    berechnetePruefsumme,
    angezeigtSha256,
    pruefsummeStimmt,
    angezeigt: geordnetAngezeigt,
    pflichtEinwilligung: Array.isArray(pflichtEinwilligung) ? [...pflichtEinwilligung] : [],
    pflichtUnterlagen: Array.isArray(pflichtUnterlagen) ? [...pflichtUnterlagen] : [],
    nichtAngezeigtePflichttexte,
    dokumente,
    offeneStellenGesamt,
    standFreigabeReif: standBlockierendeGruende.length === 0,
    standBlockierendeGruende,
    unterlagenFreigabeReif: unterlagenBlockierendeGruende.length === 0,
    unterlagenBlockierendeGruende,
  };
}

function ausSynthetischerPruefQuelle(quelle) {
  const zusatzDriftGruende = [];
  const rechtlichesVerz = quelle.rechtlichesVerz
    ? path.resolve(quelle.rechtlichesVerz)
    : (quelle.wurzel ? path.resolve(quelle.wurzel, "rechtliches") : null);

  /** @type {Record<string, string>} */
  const texteRoh = {};
  /** @type {Record<string, any>} */
  const dokumente = {};

  for (const id of RECHTSTEXT_REIHENFOLGE) {
    let inhalt = undefined;
    let relDatei = `rechtliches/${RECHTSTEXT_DATEIEN[id]}`;
    if (quelle.texte && Object.hasOwn(quelle.texte, id)) {
      inhalt = quelle.texte[id];
    } else if (rechtlichesVerz) {
      const hauptPfad = path.join(rechtlichesVerz, RECHTSTEXT_DATEIEN[id]);
      const altAvvPfad = id === "avv" ? path.join(rechtlichesVerz, "avv.md") : null;
      const hatHaupt = existsSync(hauptPfad);
      const hatAlt = altAvvPfad ? existsSync(altAvvPfad) : false;
      if (hatHaupt && hatAlt) {
        const t1 = readFileSync(hauptPfad, "utf8");
        const t2 = readFileSync(/** @type {string} */ (altAvvPfad), "utf8");
        if (t1 !== t2) zusatzDriftGruende.push("Mehrdeutige AVV-Quelle: auftragsverarbeitung.md und avv.md weichen voneinander ab");
        inhalt = t1;
      } else if (hatHaupt) {
        inhalt = readFileSync(hauptPfad, "utf8");
      } else if (hatAlt) {
        inhalt = readFileSync(/** @type {string} */ (altAvvPfad), "utf8");
        relDatei = "rechtliches/avv.md";
      }
    }
    if (typeof inhalt === "string") texteRoh[id] = inhalt;
    dokumente[id] = dokumentAnalyse(id, relDatei, inhalt);
  }

  const revision = typeof quelle.revision === "string" ? quelle.revision : RECHTSTEXT_BUILD_MANIFEST.revision;
  const angezeigt = Array.isArray(quelle.angezeigt) ? [...quelle.angezeigt] : [...RECHTSTEXT_BUILD_MANIFEST.angezeigt];
  const pflichtEinwilligung = Array.isArray(quelle.pflichtEinwilligung)
    ? [...quelle.pflichtEinwilligung]
    : [...RECHTSTEXT_BUILD_MANIFEST.pflichtEinwilligung];
  const pflichtUnterlagen = Array.isArray(quelle.pflichtUnterlagen)
    ? [...quelle.pflichtUnterlagen]
    : [...RECHTSTEXT_BUILD_MANIFEST.pflichtUnterlagen];

  const geordnetAngezeigt = RECHTSTEXT_REIHENFOLGE.filter((id) => angezeigt.includes(id));
  let autoSumme = RECHTSTEXT_BUILD_MANIFEST.pruefsummeAngezeigt;
  if (geordnetAngezeigt.length > 0 && geordnetAngezeigt.every((id) => typeof texteRoh[id] === "string")) {
    const h = createHash("sha256");
    for (const id of geordnetAngezeigt) h.update(texteRoh[id], "utf8");
    autoSumme = h.digest("hex").slice(0, 8);
  }
  const erwartetePruefsumme = typeof quelle.erwartetePruefsumme === "string" ? quelle.erwartetePruefsumme : autoSumme;
  const gebauterStand = typeof quelle.erwarteterStand === "string"
    ? quelle.erwarteterStand
    : `${revision}-${erwartetePruefsumme}`;

  return baueReifeErgebnis({
    quelleArt: "pruef_quelle",
    revision,
    erwartetePruefsumme,
    gebauterStand,
    angezeigt,
    pflichtEinwilligung,
    pflichtUnterlagen,
    dokumente,
    texteRoh,
    pruefeGegenBuildManifest: false,
    zusatzDriftGruende,
  });
}

/**
 * Prüft für Betreiberkonsole, Laufzeit-Freigaben und Diagnose die tatsächlichen
 * SHA-256-Prüfsummen, den gebauten RECHTSTEXT_STAND sowie alle konkreten offenen
 * Rechtsplatzhalter-/Entwurfsstellen in rechtliches/*.md.
 *
 * @param {{ rechtstextQuelle?: any }} [opt]
 */
export function pruefeRechtstextFreigabeReife(opt = {}) {
  if (opt && opt.rechtstextQuelle !== undefined && opt.rechtstextQuelle !== null) {
    if (!process.env.VITEST) throw new Error("rechtstextQuelle: nur unter vitest");
    return ausSynthetischerPruefQuelle(opt.rechtstextQuelle);
  }
  if (pruefQuelleOverride !== null) {
    if (!process.env.VITEST) {
      pruefQuelleOverride = null;
    } else {
      return ausSynthetischerPruefQuelle(pruefQuelleOverride);
    }
  }

  const rechtlichesOrdner = path.join(REPO_WURZEL, "rechtliches");
  if (existsSync(rechtlichesOrdner)) {
    const standDatei = path.join(REPO_WURZEL, "src", "lib", "rechtstext-stand.js");
    const anzeigeDatei = path.join(REPO_WURZEL, "src", "rechtstexte-anzeige.js");
    const pfade = [
      path.join(REPO_WURZEL,"src","lib","rechtstext-ausgabe.json"),
      ...RECHTSTEXT_REIHENFOLGE.map((id) => path.join(rechtlichesOrdner, RECHTSTEXT_DATEIEN[id])),
      path.join(rechtlichesOrdner, "avv.md"),
      standDatei,
      anzeigeDatei,
    ];
    const schluessel = pfade.map(dateiStatFingerabdruck).join("|");
    if (fsReifeCache && fsReifeCache.schluessel === schluessel) return fsReifeCache.ergebnis;

    const zusatzDriftGruende = [];
    /** @type {Record<string, string>} */
    const texteRoh = {};
    /** @type {Record<string, any>} */
    const dokumente = {};

    for (const id of RECHTSTEXT_REIHENFOLGE) {
      const relDatei = `rechtliches/${RECHTSTEXT_DATEIEN[id]}`;
      const vollPfad = path.join(rechtlichesOrdner, RECHTSTEXT_DATEIEN[id]);
      let inhalt = undefined;
      if (existsSync(vollPfad)) {
        try { inhalt = readFileSync(vollPfad, "utf8"); } catch { inhalt = undefined; }
      }
      if (id === "avv") {
        const avvAliasPfad = path.join(rechtlichesOrdner, "avv.md");
        if (existsSync(avvAliasPfad)) {
          try {
            const aliasInhalt = readFileSync(avvAliasPfad, "utf8");
            if (inhalt === undefined) inhalt = aliasInhalt;
            else if (inhalt !== aliasInhalt) {
              zusatzDriftGruende.push("rechtliches/auftragsverarbeitung.md und rechtliches/avv.md weichen voneinander ab");
            }
          } catch { /* Lesefehler führt unten zu fehlend/Drift */ }
        }
      }
      if (typeof inhalt === "string") texteRoh[id] = inhalt;
      dokumente[id] = dokumentAnalyse(id, relDatei, inhalt);
    }

    let revision = RECHTSTEXT_BUILD_MANIFEST.revision;
    let erwartetePruefsumme = RECHTSTEXT_BUILD_MANIFEST.pruefsummeAngezeigt;
    let gebauterStand = RECHTSTEXT_BUILD_MANIFEST.rechtstextStand;
    let pflichtEinwilligung = [...RECHTSTEXT_BUILD_MANIFEST.pflichtEinwilligung];
    if (existsSync(standDatei)) {
      try {
        const standQuelltext = readFileSync(standDatei, "utf8");
        const rev = parseKonstanteString(standQuelltext, "RECHTSTEXT_REVISION");
        const sum = parseKonstanteString(standQuelltext, "RECHTSTEXT_PRUEFSUMME");
        const pflicht = parseKonstanteListe(standQuelltext, "RECHTSTEXTE_PFLICHT");
        const explStand = parseKonstanteString(standQuelltext, "RECHTSTEXT_STAND");
        if (rev) revision = rev;
        if (sum) erwartetePruefsumme = sum;
        gebauterStand = explStand || (rev && sum ? `${rev}-${sum}` : "");
        if (pflicht) pflichtEinwilligung = pflicht;
      } catch {
        zusatzDriftGruende.push("src/lib/rechtstext-stand.js konnte nicht gelesen werden");
      }
    }

    let angezeigt = [...RECHTSTEXT_BUILD_MANIFEST.angezeigt];
    if (!existsSync(anzeigeDatei) || !existsSync(standDatei)) zusatzDriftGruende.push("Rechtstextquelle fehlt");
    if (angezeigt.includes("agb") || RECHTSTEXT_BUILD_MANIFEST.angezeigt.includes("avv")) {
      try {
        const ausgabe = JSON.parse(readFileSync(path.join(REPO_WURZEL,"src","lib","rechtstext-ausgabe.json"),"utf8"));
        if (ausgabe.stand !== gebauterStand || ausgabe.agb !== texteRoh.agb || ausgabe.avv !== texteRoh.avv || angezeigt.some(id => ausgabe.dateien[id]?.sha256 !== dokumente[id]?.sha256)) {
          zusatzDriftGruende.push("Öffentliche Ausgabe weicht von den Unterlagen ab");
        }
      } catch { zusatzDriftGruende.push("Öffentliche Ausgabe fehlt"); }
    }
    if (existsSync(anzeigeDatei)) {
      try {
        const anzeigeQuelltext = readFileSync(anzeigeDatei, "utf8");
        const anz = parseKonstanteListe(anzeigeQuelltext, "RECHTSTEXTE_ANGEZEIGT");
        if (anz) angezeigt = anz;
        else zusatzDriftGruende.push("Anzeigeliste fehlt");
      } catch {
        zusatzDriftGruende.push("src/rechtstexte-anzeige.js konnte nicht gelesen werden");
      }
    }

    const ergebnis = baueReifeErgebnis({
      quelleArt: "dateisystem",
      revision,
      erwartetePruefsumme,
      gebauterStand,
      angezeigt,
      pflichtEinwilligung,
      pflichtUnterlagen: [...RECHTSTEXT_BUILD_MANIFEST.pflichtUnterlagen],
      dokumente,
      texteRoh,
      pruefeGegenBuildManifest: true,
      zusatzDriftGruende,
    });
    fsReifeCache = { schluessel, ergebnis };
    return ergebnis;
  }

  /* Schlanker Produktionscontainer (/app): nutzt das im Build/CI verifizierte Manifest. */
  const mf = RECHTSTEXT_BUILD_MANIFEST;
  /** @type {Record<string, any>} */
  const dokumente = {};
  for (const id of RECHTSTEXT_REIHENFOLGE) {
    const d = mf?.dokumente?.[id];
    dokumente[id] = d
      ? {
          id,
          datei: d.datei,
          vorhanden: typeof d.sha256 === "string" && d.bytes > 0,
          bytes: d.bytes,
          sha256: d.sha256,
          platzhalterFrei: d.platzhalterFrei === true && Array.isArray(d.fundstellen) && d.fundstellen.length === 0,
          offeneMarkenAnzahl: Array.isArray(d.fundstellen) ? d.fundstellen.length : Number(d.offeneMarkenAnzahl || 0),
          fundstellen: Array.isArray(d.fundstellen) ? d.fundstellen.map((f) => ({ ...f })) : [],
        }
      : dokumentAnalyse(id, `rechtliches/${RECHTSTEXT_DATEIEN[id]}`, undefined);
  }
  return baueReifeErgebnis({
    quelleArt: "build_manifest",
    revision: mf?.revision,
    erwartetePruefsumme: mf?.pruefsummeAngezeigt,
    erwarteteAngezeigtSha256: mf?.angezeigtSha256 ?? null,
    gebauterStand: mf?.rechtstextStand,
    angezeigt: mf?.angezeigt || [],
    pflichtEinwilligung: mf?.pflichtEinwilligung || [],
    pflichtUnterlagen: mf?.pflichtUnterlagen || [],
    dokumente,
    texteRoh: null,
    pruefeGegenBuildManifest: false,
  });
}
