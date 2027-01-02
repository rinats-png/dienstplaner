/* ==========================================================================
   TARIFWECHSEL-SERVER (W64)

   Auto-geladenes Routenmodul (keine Änderung an server/server.mjs nötig):
     GET  /api/tarifwechsel/status
     POST /api/tarifwechsel/vorschau
     POST /api/tarifwechsel/vormerken
     POST /api/tarifwechsel/zuruecknehmen
     POST /api/tarifwechsel/stichtag-pruefen

   Sicherheit & Bestandsschutz:
   - Persistenz unter eigenem Mutex-serialisiertem Schlüssel `tarifwechsel:zustand`.
   - Historische Rechnungen und Verträge unter `2026-12-11` bleiben unberührt.
   - Keine stille automatische Rückstufung (nur Hinweis).
   - Strikter Rollen- & Mandantenschutz:
       * Ohne Sitzung -> 401
       * Demo / nurSicherung / intelligence / platzhalter / unbekannte Rolle -> 403
       * planer / subplaner / mitarbeiter / betriebsrat -> 403
       * leitung / kunde -> nur eigener Mandant (fremder Mandant -> 403)
       * betreiber -> alle Mandanten
   - Audit über bestehendes `protokoll("schreiben", ...)` ohne PII/Geheimnisse.
   - Zeit (`stichtag`) injizierbar für Vorschau-/Testaufrufe ohne Änderung der Serveruhr.
   ========================================================================== */
import { randomBytes } from "node:crypto";
import { getStore } from "../lib/ablage.mjs";
import { betriebstag } from "../lib/betriebszeit.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { bestandLesenStreng, bestandSchreiben, unterRaumsperre, voruebergehend } from "../lib/bestand.mjs";
import { sitzungsRaumTor } from "../lib/loeschbuch.mjs";
import { wirksameRolle, sitzungsRolleBekannt, eigenerMandant } from "../lib/rechte.mjs";
import { betreiberPflicht, betreiberFaktorFrisch, rollenSitzungOhneFaktor } from "../lib/betreiber-zweifaktor.mjs";
import { tarifwechselAn } from "../lib/schalter.mjs";
import { sitzungBeenden, merkmalAus } from "../lib/sitzungen.mjs";
import { bremse, herkunftErlaubt, kennungPerson, zuVielAntwort, protokoll } from "../lib/schutz.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import { qaBetreiberRaum, qaRaumMandanten } from "../lib/qa-raum.mjs";
import { personAktivAm } from "../lib/planer-zaehlung.mjs";
import {
  PREISVERSION_1219,
  istVersionAb2027,
  TARIF_RANG_VOLL,
  TARIFWECHSEL_CODE,
  datumGueltig,
  preisversion,
  preisversionBekannt,
  preisversionFuer,
  preisversionImMonat,
  tarifImMonat,
  tarifVon,
  tarifWechselVorschau,
  automatischeHochstufungZumFolgemonat,
  rueckgangUnterGrenze,
  jahresUpgradeDifferenzTaggenau,
} from "../lib/preise.mjs";
import { laufzeitAm } from "../lib/vertragslaufzeit.mjs";
import { pilotImZeitraum } from "../lib/paketstand.mjs";
import { monatsRechnung } from "../lib/selbstbuchung.mjs";
import {
  effektiverPreisAufloesen,
  kundenOverrideLesen,
  preisCacheAusStoreLaden,
  preisverwaltungSerialisiert,
} from "../lib/preisverwaltung.mjs";
import {
  wachstumsschutzAnzeige,
  wachstumsschutzBewerten,
  wachstumsschutzSchluessel,
  wachstumsschutzTarifwechselVermerken,
  wachstumsschutzZustandPruefen,
} from "../lib/wachstumsschutz.mjs";
import { auditDetailsBereinigen } from "../lib/zahlungsadapter.mjs";
import { zustandErstellen } from "../lib/abrechnung/korrektur-mahnwesen.mjs";
import { ABRECHNUNG_ZUSTAND_KEY, ABRECHNUNG_ZUSTAND_SPERRE, abrechnungZustandValidieren } from "../lib/bank/bank-abgleich.mjs";

export const TARIFWECHSEL_ZUSTAND_KEY = "tarifwechsel:zustand";
export const TARIFWECHSEL_STATUS = Object.freeze({
  GEPLANT: "geplant",
  LAUFEND: "laufend",
  VOLLZOGEN: "vollzogen",
  VERWORFEN: "verworfen",
});
export const TARIFWECHSEL_UEBERGAENGE = Object.freeze({
  [TARIFWECHSEL_STATUS.GEPLANT]: Object.freeze([TARIFWECHSEL_STATUS.LAUFEND, TARIFWECHSEL_STATUS.VERWORFEN]),
  [TARIFWECHSEL_STATUS.LAUFEND]: Object.freeze([
    TARIFWECHSEL_STATUS.VOLLZOGEN,
    TARIFWECHSEL_STATUS.GEPLANT,
    TARIFWECHSEL_STATUS.VERWORFEN,
  ]),
  [TARIFWECHSEL_STATUS.VOLLZOGEN]: Object.freeze([]),
  [TARIFWECHSEL_STATUS.VERWORFEN]: Object.freeze([]),
});
export function tarifwechselUebergangErlaubt(von, zu) {
  const liste = Object.hasOwn(TARIFWECHSEL_UEBERGAENGE, von) ? TARIFWECHSEL_UEBERGAENGE[von] : null;
  return Array.isArray(liste) && liste.includes(zu);
}
const RUMPF_MAX = 8192;
const AUDIT_MAX = 200;
const HISTORIE_MAX = 100;
const ERLAUBTE_KUNDENROLLEN = new Set(["leitung", "kunde"]);
const NUR_KENNUNG = /^[A-Za-z0-9_.:-]{1,120}$/;
const PFADE = new Set([
  "/api/tarifwechsel/status",
  "/api/tarifwechsel/vorschau",
  "/api/tarifwechsel/vormerken",
  "/api/tarifwechsel/zuruecknehmen",
  "/api/tarifwechsel/stichtag-pruefen",
]);

const antwort = (d, status = 200) => new Response(JSON.stringify(d), {
  status,
  headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  },
});
const VERBOTENE_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);
function hatVerbotenenSchluessel(wert) {
  if (!wert || typeof wert !== "object") return false;
  const stapel = [wert];
  while (stapel.length) {
    const x = stapel.pop();
    if (Array.isArray(x)) {
      for (const k of x) if (k && typeof k === "object") stapel.push(k);
    } else {
      for (const k of Object.keys(x)) {
        if (VERBOTENE_SCHLUESSEL.has(k)) return true;
        const v = x[k];
        if (v && typeof v === "object") stapel.push(v);
      }
    }
  }
  return false;
}

const defaultStore = () => getStore({ name: "centric", consistency: "strong" });
const heutigerTag = () => betriebstag();
const neueId = () => randomBytes(8).toString("hex");
const mandantKey = (bestand, mandantId) => `${String(bestand || "")}::${String(mandantId || "")}`;
const sauberText = (x, max = 120) => [...String(x || "")]
  .filter((c) => c.charCodeAt(0) >= 32 && c.charCodeAt(0) !== 127 && c !== "<" && c !== ">")
  .join("")
  .trim()
  .slice(0, max);

const zustandLeer = () => ({ mandanten: {}, audit: [] });
const zustandNormal = (roh) => {
  if (!roh || typeof roh !== "object" || Array.isArray(roh)) return zustandLeer();
  const mandanten = roh.mandanten && typeof roh.mandanten === "object" && !Array.isArray(roh.mandanten)
    ? { ...roh.mandanten }
    : {};
  const audit = Array.isArray(roh.audit) ? [...roh.audit] : [];
  return { mandanten, audit };
};

/* Mutex-serialisierte Lesen -> Ändern -> Schreiben-Kette für `tarifwechsel:zustand`. */
let kette = Promise.resolve();
function zustandAendern(store, fn) {
  const lauf = kette.then(async () => {
    const z = zustandNormal(await store.get(TARIFWECHSEL_ZUSTAND_KEY, { type: "json" }));
    const vorher = JSON.stringify(z);
    let walDirty = false;
    const walSchreiben = async () => {
      if (store && typeof store.setJSON === "function") {
        walDirty = true;
        await store.setJSON(TARIFWECHSEL_ZUSTAND_KEY, z);
      }
    };
    const ergebnis = await fn(z, { walSchreiben });
    if (walDirty || JSON.stringify(z) !== vorher) {
      await store.setJSON(TARIFWECHSEL_ZUSTAND_KEY, z);
    }
    return ergebnis;
  });
  kette = lauf.then(() => {}, () => {});
  return lauf;
}

const zustandLesen = async (store) => zustandNormal(await store.get(TARIFWECHSEL_ZUSTAND_KEY, { type: "json" }));

async function rumpfLesen(req) {
  const cl = Number(req.headers.get("content-length"));
  if (Number.isFinite(cl) && cl > RUMPF_MAX) return { fehler: "Anfrage zu groß.", status: 413 };
  const text = await req.text();
  if (Buffer.byteLength(text, "utf8") > RUMPF_MAX) return { fehler: "Anfrage zu groß.", status: 413 };
  if (!text.trim()) return { daten: {} };
  let daten;
  try {
    daten = JSON.parse(text);
  } catch {
    return { fehler: "Ungültiges JSON.", status: 422 };
  }
  if (zuTief(daten)) return { koerper: zuTiefRumpf(), status: 400 };
  if (!daten || typeof daten !== "object" || Array.isArray(daten)) {
    return { fehler: "JSON-Objekt erwartet.", status: 422 };
  }
  if (hatVerbotenenSchluessel(daten)) return { fehler: "Unzulässiger Schlüssel.", status: 400 };
  return { daten };
}

function stichtagPruefen(wert) {
  if (wert === undefined || wert === null || wert === "") return { ok: true, stichtag: heutigerTag() };
  if (typeof wert !== "string" || !datumGueltig(wert)) {
    return { ok: false, fehler: "Ungültiger Stichtag (JJJJ-MM-TT erwartet)." };
  }
  return { ok: true, stichtag: wert };
}

/** @param {any} kz @returns {{ ok: false, fehler: string } | { ok: true, kennzahlen: { aktiveMitarbeiter: number, standorte: number, standortPersonen?: number[], planer?: number, zuordnungsHinweis?: string }, zuordnungsHinweis?: string }} */
function kennzahlenPruefen(kz) {
  if (!kz || typeof kz !== "object" || Array.isArray(kz)) {
    return { ok: false, fehler: "Kennzahlen fehlen (aktiveMitarbeiter, standorte oder standortPersonen)." };
  }

  let standortPersonen = null;
  if (kz.standortPersonen !== undefined) {
    if (!Array.isArray(kz.standortPersonen)) {
      return { ok: false, fehler: "standortPersonen muss ein Array nicht-negativer Ganzzahlen sein." };
    }
    standortPersonen = [];
    for (const wert of kz.standortPersonen) {
      if (typeof wert !== "number" || !Number.isSafeInteger(wert) || wert < 0) {
        return { ok: false, fehler: "standortPersonen darf nur nicht-negative Ganzzahlen enthalten." };
      }
      standortPersonen.push(wert);
    }
  }

  const hatMa = kz.aktiveMitarbeiter !== undefined && kz.aktiveMitarbeiter !== null;
  const hatSt = kz.standorte !== undefined && kz.standorte !== null;
  let maAngegeben = null;
  let stAngegeben = null;
  if (hatMa) {
    const ma = Number(kz.aktiveMitarbeiter);
    if (!Number.isFinite(ma) || ma < 0) {
      return { ok: false, fehler: "Kennzahlen müssen nicht-negative Zahlen sein." };
    }
    maAngegeben = Math.round(ma);
  }
  if (hatSt) {
    const st = Number(kz.standorte);
    if (!Number.isFinite(st) || st < 0) {
      return { ok: false, fehler: "Kennzahlen müssen nicht-negative Zahlen sein." };
    }
    stAngegeben = Math.round(st);
  }

  if (!standortPersonen && (maAngegeben === null || stAngegeben === null)) {
    return { ok: false, fehler: "Kennzahlen fehlen (aktiveMitarbeiter, standorte oder standortPersonen)." };
  }

  const hinweise = [];
  let aktiveMitarbeiter;
  let standorte;
  if (standortPersonen) {
    const summeMA = standortPersonen.reduce((a, n) => a + n, 0);
    const anzahlSt = standortPersonen.length;
    if (maAngegeben !== null && maAngegeben !== summeMA) {
      hinweise.push(`Summe standortPersonen (${summeMA}) weicht von aktiveMitarbeiter (${maAngegeben}) ab.`);
    }
    if (stAngegeben !== null && stAngegeben !== anzahlSt) {
      hinweise.push(`Anzahl standortPersonen (${anzahlSt}) weicht von standorte (${stAngegeben}) ab.`);
    }
    aktiveMitarbeiter = maAngegeben === null ? summeMA : Math.max(summeMA, maAngegeben);
    standorte = stAngegeben === null ? anzahlSt : Math.max(anzahlSt, stAngegeben);
  } else {
    aktiveMitarbeiter = maAngegeben;
    standorte = stAngegeben;
    if (standorte >= 2 && aktiveMitarbeiter > 100) {
      hinweise.push("Standortverteilung (standortPersonen) fehlt bei mehreren Standorten; Pro-Standort-Grenze kann nicht eindeutig geprüft werden.");
    }
  }

  const zuordnungsHinweis = hinweise.length ? hinweise.join(" ") : null;
  const kennzahlen = {
    aktiveMitarbeiter,
    standorte,
    ...(standortPersonen ? { standortPersonen } : {}),
    ...(kz.planer !== undefined && Number.isFinite(Number(kz.planer)) ? { planer: Math.max(0, Math.round(Number(kz.planer))) } : {}),
    ...(zuordnungsHinweis ? { zuordnungsHinweis } : {}),
  };

  return {
    ok: true,
    kennzahlen,
    ...(zuordnungsHinweis ? { zuordnungsHinweis } : {}),
  };
}

function einheitAmTag(person, datum) {
  const liste = (Array.isArray(person && person.zugehoerigkeit) ? person.zugehoerigkeit : [])
    .filter((z) => z && (!z.ab || z.ab <= datum))
    .sort((a, b) => String(a.ab || "").localeCompare(String(b.ab || "")));
  return liste.length ? liste[liste.length - 1].einheitId : null;
}

function kennzahlenAusMandant(mandant, stichtag) {
  const standorte = Array.isArray(mandant.standorte) && mandant.standorte.length
    ? mandant.standorte.filter((st) => st && typeof st === "object")
    : [{ id: "s1", name: mandant.name || "Standort" }];
  const einheiten = Array.isArray(mandant.einheiten) ? mandant.einheiten.filter((e) => e && typeof e === "object") : [];
  const personen = Array.isArray(mandant.personen) ? mandant.personen : [];
  const aktiv = personen.filter((p) => personAktivAm(p, stichtag));
  const standortIdByEinheit = new Map();
  for (const e of einheiten) {
    if (e.id) standortIdByEinheit.set(e.id, e.standortId || standorte[0].id);
  }
  const zaehler = new Map(standorte.map((st) => [st.id, 0]));
  let nichtZugeordnet = 0;
  for (const p of aktiv) {
    const eid = einheitAmTag(p, stichtag);
    const sid = eid ? standortIdByEinheit.get(eid) : null;
    if (sid && zaehler.has(sid)) {
      zaehler.set(sid, zaehler.get(sid) + 1);
    } else {
      nichtZugeordnet++;
    }
  }
  const standortPersonen = standorte.length === 1 && nichtZugeordnet > 0
    ? [aktiv.length]
    : standorte.map((st) => zaehler.get(st.id) || 0);
  const aus = {
    aktiveMitarbeiter: aktiv.length,
    standorte: standorte.length,
    standortPersonen,
  };
  if (standorte.length >= 2 && nichtZugeordnet > 0) {
    aus.zuordnungsHinweis = `${nichtZugeordnet} aktive Mitarbeitende ohne eindeutige Standortzuordnung.`;
  }
  return aus;
}

function historieEintragen(eintrag, satz) {
  eintrag.historie.push(satz);
  if (eintrag.historie.length > HISTORIE_MAX) {
    eintrag.historie.splice(0, eintrag.historie.length - HISTORIE_MAX);
  }
}

function eintragSicher(z, bestand, mandantId, defaultTarif = "basis", defaultVersion = PREISVERSION_1219) {
  const key = mandantKey(bestand, mandantId);
  if (!z.mandanten[key]) {
    z.mandanten[key] = {
      mandantId,
      bestand,
      tarif: defaultTarif,
      preisversion: defaultVersion,
      vorgemerkt: null,
      wechselStatus: null,
      letzterWechsel: null,
      ausgefuehrteWechsel: [],
      rueckgangHinweis: null,
      klaerungOffen: false,
      historie: [],
    };
  }
  return { key, eintrag: z.mandanten[key] };
}

function ausfuehrungsIdVon(vm) {
  if (vm && typeof vm.ausfuehrungsId === "string" && vm.ausfuehrungsId) return vm.ausfuehrungsId;
  if (vm && typeof vm.id === "string" && vm.id) return `vm-${vm.id}`;
  return neueId();
}

function ausgefuehrtenWechselMerken(eintrag, satz) {
  if (!Array.isArray(eintrag.ausgefuehrteWechsel)) eintrag.ausgefuehrteWechsel = [];
  if (!eintrag.ausgefuehrteWechsel.some((x) => x && x.ausfuehrungsId === satz.ausfuehrungsId)) {
    eintrag.ausgefuehrteWechsel.push(satz);
    if (eintrag.ausgefuehrteWechsel.length > HISTORIE_MAX) {
      eintrag.ausgefuehrteWechsel.splice(0, eintrag.ausgefuehrteWechsel.length - HISTORIE_MAX);
    }
  }
}

function wechselBereitsVollzogen(eintrag, vm, ausfuehrungsId) {
  if (vm && (vm.status === TARIFWECHSEL_STATUS.VOLLZOGEN || (typeof vm.vollzogenAm === "string" && vm.vollzogenAm))) {
    return true;
  }
  if (
    eintrag.letzterWechsel
    && eintrag.letzterWechsel.status === TARIFWECHSEL_STATUS.VOLLZOGEN
    && eintrag.letzterWechsel.ausfuehrungsId === ausfuehrungsId
  ) {
    return true;
  }
  if (Array.isArray(eintrag.ausgefuehrteWechsel) && eintrag.ausgefuehrteWechsel.some((x) => x && x.ausfuehrungsId === ausfuehrungsId)) {
    return true;
  }
  return Array.isArray(eintrag.historie)
    && eintrag.historie.some((h) => h && h.ereignis === "angewendet" && h.ausfuehrungsId === ausfuehrungsId);
}

async function wachstumsschutzLesenSicher(store, raum, mandantId) {
  if (!store || typeof store.get !== "function" || !raum || !mandantId) {
    return { ok: false, grund: "nicht_verfuegbar" };
  }
  let key;
  try {
    key = wachstumsschutzSchluessel(raum, mandantId);
  } catch {
    return { ok: false, grund: "ungueltiger_schluessel" };
  }
  try {
    const doc = await store.get(key, { type: "json" });
    const pr = wachstumsschutzZustandPruefen(doc);
    if (!pr.ok) return { ok: false, grund: "beschaedigt", key };
    return { ok: true, key, doc: doc || null };
  } catch {
    return { ok: false, grund: "nicht_lesbar", key };
  }
}

function wachstumsschutzBewertungKompakt(wsDoc, { versionId, tarifId, aktiveMitarbeiter, stichtag }) {
  if (!datumGueltig(stichtag)) return null;
  if (typeof aktiveMitarbeiter !== "number" || !Number.isFinite(aktiveMitarbeiter) || aktiveMitarbeiter < 0) return null;
  const effVer = typeof versionId === "string" && preisversionBekannt(versionId) ? versionId : PREISVERSION_1219;
  const v = preisversion(effVer);
  const effTarif = typeof tarifId === "string" && v.tarife.some((t) => t.id === tarifId) ? tarifId : "basis";
  try {
    const bewertung = wachstumsschutzBewerten(wsDoc || null, {
      versionId: effVer,
      tarifId: effTarif,
      aktiveMitarbeiter,
      stichtag,
      override: wsDoc && wsDoc.override ? wsDoc.override : null,
    });
    return {
      status: bewertung.status,
      verbrauchtTage: bewertung.verbrauchtTage,
      restTage: bewertung.restTage,
      schutzTage: bewertung.schutzTage,
      regulaerMax: bewertung.regulaerMax,
      toleranzMax: bewertung.toleranzMax,
      toleranzProzent: bewertung.toleranzProzent,
      sofortKlaerung: bewertung.sofortKlaerung,
      hinweisArt: bewertung.hinweisArt,
      letzterTarifWechselAm: bewertung.zustand ? bewertung.zustand.letzterTarifWechselAm : null,
      anzeige: wachstumsschutzAnzeige(bewertung),
    };
  } catch {
    return null;
  }
}

/**
 * Aktualisiert `letzterTarifWechselAm` im Wachstumsschutz-Datensatz.
 * Lock-Reihenfolge identisch zu `preisverwaltung.mjs`: erst `preisverwaltungSerialisiert`,
 * dann `unterRaumsperre(raum, ...)`. Niemals innerhalb eines bestehenden `unterRaumsperre` aufrufen!
 */
async function wachstumsschutzWechselSpeichern(store, { raum, mandantId, datum, tarif, aktualisiertAm }) {
  if (!store || typeof store.get !== "function" || typeof store.setJSON !== "function") {
    return { ok: false, aktualisiert: false, grund: "store_nicht_verfuegbar" };
  }
  let key;
  try {
    key = wachstumsschutzSchluessel(raum, mandantId);
  } catch {
    return { ok: false, aktualisiert: false, grund: "ungueltiger_schluessel" };
  }
  try {
    return await preisverwaltungSerialisiert(() => unterRaumsperre(raum, async () => {
      const aktuellRoh = await store.get(key, { type: "json" });
      const vermerkt = wachstumsschutzTarifwechselVermerken(aktuellRoh, {
        datum,
        tarif,
        aktualisiertAm,
      });
      if (!vermerkt.ok) {
        return {
          ok: false,
          aktualisiert: false,
          grund: "grund" in vermerkt ? vermerkt.grund : "Wachstumsschutz-Zustand ungültig.",
        };
      }
      if (vermerkt.geaendert) {
        await store.setJSON(key, vermerkt.zustand);
      }
      return {
        ok: true,
        aktualisiert: vermerkt.geaendert,
        letzterTarifWechselAm: vermerkt.zustand.letzterTarifWechselAm,
      };
    }));
  } catch {
    return { ok: false, aktualisiert: false, grund: "speicherfehler" };
  }
}

/**
/**
 * C-03 / S3-02: Übergibt Tarifwechsel-Metadaten (vollzogen oder im aktiven
 * Zustimmungs-Pfad `POST /api/tarifwechsel` dokumentiert) idempotent an
 * `abrechnung:buchhaltung:zustand` (ausschließlich `ereignisIds`, `audit`,
 * `historie` — KEINE vorzeitigen Rechnungen, KEINE Zahlungsauslösung).
 * Hinweis: Der Zustimmungs-Endpunkt `POST /api/tarifwechsel` liegt in
 * `server/funktionen/daten.mjs` und kann diesen Export nach `bestandSchreiben`
 * direkt mit `aktion: "tarifwechsel_zustimmung"` aufrufen.
 * Lock-Reihenfolge: immer außerhalb von `zustandAendern` und `unterRaumsperre(raum, ...)`
 * aufrufen; fail-closed bei beschädigtem Buchhaltungszustand.
 *
 * @param {any} store
 * @param {{
 *   ausfuehrungsId: string,
 *   mandantId: string,
 *   raum?: string|null,
 *   vonTarif?: string|null,
 *   zuTarif?: string|null,
 *   wirksamAb?: string|null,
 *   vollzogenAm?: string|null,
 *   versionId?: string|null,
 *   grund?: string|null,
 *   wiederhergestellt?: boolean,
 *   aktion?: "tarifwechsel_vollzogen"|"tarifwechsel_zustimmung",
 *   zustimmungRef?: string|null,
 *   upgradeDifferenz?: Record<string, any>|null,
 * }} upd
 */
export async function tarifwechselBuchhaltungMetadatenSpeichern(store, upd) {
  if (!store || typeof store.get !== "function" || typeof store.setJSON !== "function") {
    return { ok: false, aktualisiert: false, grund: "store_nicht_verfuegbar" };
  }
  if (!upd || !upd.ausfuehrungsId || !upd.mandantId) {
    return { ok: false, aktualisiert: false, grund: "metadaten_unvollstaendig" };
  }
  const aktion = upd.aktion === "tarifwechsel_zustimmung"
    ? "tarifwechsel_zustimmung"
    : "tarifwechsel_vollzogen";
  const suffix = aktion === "tarifwechsel_zustimmung" ? "zustimmung" : "vollzogen";
  try {
    return await unterRaumsperre(ABRECHNUNG_ZUSTAND_SPERRE, async () => {
      const roh = await store.get(ABRECHNUNG_ZUSTAND_KEY, { type: "json" });
      const valid = abrechnungZustandValidieren(roh);
      if (!valid.ok) {
        return {
          ok: false,
          aktualisiert: false,
          grund: valid.code || "STORE_BESCHAEDIGT",
        };
      }
      const ereignisId = `tarifwechsel:${String(upd.ausfuehrungsId)}:${suffix}`;
      if (valid.zustand.ereignisIds.includes(ereignisId)) {
        return { ok: true, aktualisiert: false, idempotent: true, ereignisId };
      }
      const bereinigt = auditDetailsBereinigen({
        datum: upd.vollzogenAm,
        ereignisId,
        aktion,
        mandantId: upd.mandantId,
        raum: upd.raum || null,
        ausfuehrungsId: upd.ausfuehrungsId,
        vonTarif: upd.vonTarif,
        zuTarif: upd.zuTarif,
        wirksamAb: upd.wirksamAb,
        preisversion: upd.versionId || null,
        grund: upd.grund || null,
        ...(aktion === "tarifwechsel_zustimmung" && upd.zustimmungRef ? { zustimmungRef: String(upd.zustimmungRef).slice(0, 120) } : {}),
        ...(upd.upgradeDifferenz && typeof upd.upgradeDifferenz === "object"
          ? {
            upgradeDifferenz: upd.upgradeDifferenz,
            offeneRechnungsposition: {
              art: "tarif_upgrade_differenz",
              betragCent: upd.upgradeDifferenz.differenzCent,
              restTage: upd.upgradeDifferenz.restTage,
              gesamtTagePeriode: upd.upgradeDifferenz.gesamtTagePeriode,
              wechselAm: upd.upgradeDifferenz.wechselAm,
              zeitraumVon: upd.upgradeDifferenz.zeitraumVon,
              zeitraumBis: upd.upgradeDifferenz.zeitraumBis,
              status: "vorgemerkt_nicht_abgerechnet",
            },
          }
          : {}),
        wiederhergestellt: upd.wiederhergestellt === true,
        rechnungErzeugt: false,
        zahlungAusgeloest: false,
      });
      const altHistorie = Array.isArray(valid.zustand.historie) ? valid.zustand.historie : [];
      const neuZustand = zustandErstellen({
        ...valid.zustand,
        ereignisIds: [...valid.zustand.ereignisIds, ereignisId],
        audit: [
          ...valid.zustand.audit,
          { id: `wr06-aud-${valid.zustand.audit.length + 1}`, zeit: bereinigt.datum, ...bereinigt },
        ],
        historie: [
          ...altHistorie,
          { id: `wr06-his-${altHistorie.length + 1}`, ...bereinigt },
        ],
      });
      await store.setJSON(ABRECHNUNG_ZUSTAND_KEY, neuZustand);
      return { ok: true, aktualisiert: true, idempotent: false, ereignisId };
    });
  } catch {
    return { ok: false, aktualisiert: false, grund: "speicherfehler" };
  }
}

async function mandantImBestandLesen(store, bestandFn, raum, mandantId) {
  if (!raum || !mandantId || typeof bestandFn !== "function") return null;
  try {
    const gelesen = await bestandFn(store, raum);
    const b = gelesen && gelesen.bestand;
    if (b && Array.isArray(b.mandanten)) {
      return b.mandanten.find((m) => m && m.id === mandantId) || null;
    }
  } catch { /* fail-closed */ }
  return null;
}

function auditEintragen(z, eintrag) {
  z.audit.push({
    id: neueId(),
    zeit: eintrag.zeit,
    ereignis: eintrag.ereignis,
    mandantId: eintrag.mandantId,
    bestand: eintrag.bestand,
    vonTarif: eintrag.vonTarif ?? null,
    zuTarif: eintrag.zuTarif ?? null,
    wirksamAb: eintrag.wirksamAb ?? null,
    grund: eintrag.grund ?? null,
    rolle: eintrag.rolle,
  });
  if (z.audit.length > AUDIT_MAX) z.audit.splice(0, z.audit.length - AUDIT_MAX);
}

/** @returns {Promise<{ ok: false, status: number, fehler: string } | { ok: true, bestand: string|null, mandantId: string|null, mandant: any }>} */
async function zielMandantAufloesen(s, bestandDaten, requestedMandantId, requestedBestand, qaRaum = null, qaMandanten = null) {
  if (requestedMandantId !== undefined && requestedMandantId !== null && requestedMandantId !== "") {
    if (typeof requestedMandantId !== "string" || !NUR_KENNUNG.test(requestedMandantId)) {
      return { ok: false, status: 422, fehler: "Ungültige mandantId." };
    }
  }
  if (requestedBestand !== undefined && requestedBestand !== null && requestedBestand !== "") {
    if (typeof requestedBestand !== "string" || !NUR_KENNUNG.test(requestedBestand)) {
      return { ok: false, status: 422, fehler: "Ungültiger Bestand." };
    }
  }

  if (s.rolle === "betreiber") {
    if (qaRaum) {
      if (requestedBestand && requestedBestand !== qaRaum) {
        return { ok: false, status: 403, fehler: "Dieser Betreiberzugang ist auf seinen eigenen Datenraum begrenzt." };
      }
      if (requestedMandantId && qaMandanten && !qaMandanten.has(requestedMandantId)) {
        return { ok: false, status: 403, fehler: "Kein Zugriff auf einen fremden Mandanten." };
      }
      return { ok: true, bestand: qaRaum, mandantId: requestedMandantId || null, mandant: null };
    }
    const b = requestedBestand || s.bestand || null;
    const mId = requestedMandantId || null;
    return { ok: true, bestand: b, mandantId: mId, mandant: null };
  }

  const eigen = eigenerMandant(bestandDaten, s);
  const eigeneId = eigen ? eigen.id : (s.mandantId || null);
  const eigenerBestand = s.bestand || "default";
  if (!eigeneId) return { ok: false, status: 403, fehler: "Kein zugeordneter Mandant." };

  if (requestedMandantId && requestedMandantId !== eigeneId) {
    return { ok: false, status: 403, fehler: "Kein Zugriff auf einen fremden Mandanten." };
  }
  if (requestedBestand && requestedBestand !== eigenerBestand) {
    return { ok: false, status: 403, fehler: "Kein Zugriff auf einen fremden Mandanten." };
  }
  return { ok: true, bestand: eigenerBestand, mandantId: eigeneId, mandant: eigen };
}

function sichtbareEintraege(z, s, ziel) {
  const alle = Object.values(z.mandanten);
  if (s.rolle === "betreiber") {
    return alle.filter((e) => {
      if (ziel.mandantId && e.mandantId !== ziel.mandantId) return false;
      if (ziel.bestand && e.bestand !== ziel.bestand) return false;
      return true;
    });
  }
  return alle.filter((e) => e.bestand === ziel.bestand && e.mandantId === ziel.mandantId);
}

const MONAT_ISO = /^\d{4}-(0[1-9]|1[0-2])$/;
const verlaufEintragLesbar = (e) => !!e && typeof e === "object" && !Array.isArray(e)
  && typeof e.ab === "string" && MONAT_ISO.test(e.ab)
  && typeof e.von_tarif === "string" && typeof e.zu_tarif === "string"
  && typeof e.datum === "string" && datumGueltig(e.datum)
  && typeof e.von === "string" && typeof e.zustimmung === "string";

const eigenerWegAntwort = () => antwort({
  fehler: "Mit aktivem CENTRIC_TARIFWECHSEL_ZUSTIMMUNG geht ein Tarifwechsel nur über POST /api/tarifwechsel mit dokumentierter Zustimmung und frischem zweiten Faktor.",
  code: TARIFWECHSEL_CODE.EIGENER_WEG,
}, 422);

/**
 * Führt die idempotente Stichtagsprüfung über `tarifwechsel:zustand` aus.
 * Gemeinsamer Kern für `POST /api/tarifwechsel/stichtag-pruefen` und den
 * periodischen Server-Takt (`server/lib/tarif-rabatt-takt.mjs`).
 *
 * Schutzregeln:
 * - Respektiert `CENTRIC_TARIFWECHSEL_ZUSTIMMUNG` (`tarifwechselAn()`): bei aktivem
 *   Schalter werden keine Änderungen vorgenommen (fail-closed).
 * - Nicht lesbare Räume oder Schreibkonflikte lassen den jeweiligen Eintrag
 *   unverändert (`grund: "bestand_unlesbar" | "bestand_konflikt" | "tarifverlauf_unlesbar"`).
 * - Keine stille automatische Rückstufung und keine automatische Großkunden-Hochstufung.
 *
 * @param {any} [store]
 * @param {{
 *   stichtag?: string,
 *   systemLauf?: boolean,
 *   sitzung?: any,
 *   rolle?: string,
 *   ziel?: { bestand: string|null, mandantId: string|null }|null,
 *   qaRaum?: string|null,
 *   auditFn?: typeof protokoll,
 *   bestandLesenFn?: typeof bestandLesenStreng,
 *   bestandSchreibenFn?: typeof bestandSchreiben,
 * }} [deps]
 */
export async function tarifwechselStichtagPruefen(store = defaultStore(), deps = {}) {
  const stPr = stichtagPruefen(deps.stichtag);
  if (!stPr.ok) return { ok: false, status: 422, fehler: stPr.fehler };
  const stichtag = stPr.stichtag;

  if (tarifwechselAn()) {
    return {
      ok: true,
      uebersprungen: true,
      grund: "tarifwechsel_zustimmung_aktiv",
      stichtag,
      angewendet: [],
      klaerungErforderlich: [],
      verworfen: [],
      unveraendert: [],
    };
  }

  const systemLauf = deps.systemLauf === true || !deps.sitzung;
  const s = systemLauf ? null : deps.sitzung;
  const rolle = systemLauf ? "system" : (deps.rolle || (s && s.rolle) || "betreiber");
  const qaRaum = systemLauf ? null : (deps.qaRaum || null);
  const ziel = systemLauf ? { bestand: null, mandantId: null } : (deps.ziel || { bestand: null, mandantId: null });
  const auditFn = typeof deps.auditFn === "function" ? deps.auditFn : protokoll;
  const strengBestandFn = typeof deps.bestandLesenFn === "function" ? deps.bestandLesenFn : bestandLesenStreng;
  const schreibenBestandFn = typeof deps.bestandSchreibenFn === "function"
    ? deps.bestandSchreibenFn
    : (typeof deps.bestandLesenFn === "function" ? null : bestandSchreiben);
  const akteurName = systemLauf ? "System-Takt" : (sauberText((s && s.name) || "Betreiber", 200) || "Betreiber");
  const zweiterFaktor = systemLauf ? false : Boolean(s && s.zweifaktor === true);
  const auditKennung = systemLauf ? "system:takt" : kennungPerson(s);

  const cacheErg = await preisCacheAusStoreLaden(store);
  if (cacheErg && cacheErg.ok === false) {
    return {
      ok: false,
      status: 503,
      fehler: "preisverwaltung_nicht_verfuegbar",
      angewendet: [],
      klaerungErforderlich: [],
      verworfen: [],
      unveraendert: [],
    };
  }

  const wsUpdates = [];
  const buchhaltungUpdates = [];
  const ergebnis = await zustandAendern(store, async (z, { walSchreiben }) => {
    const angewendet = [];
    const klaerungErforderlich = [];
    const verworfen = [];
    const unveraendert = [];
    const raumCache = new Map();
    const kandidaten = (systemLauf || (s.rolle === "betreiber" && !ziel.mandantId && !qaRaum))
      ? Object.values(z.mandanten)
      : sichtbareEintraege(z, s, ziel);

    for (const eintrag of kandidaten) {
      const vm = eintrag.vorgemerkt;
      if (!vm) {
        unveraendert.push({ mandantId: eintrag.mandantId, bestand: eintrag.bestand, tarif: eintrag.tarif });
        continue;
      }

      const ausfuehrungsId = ausfuehrungsIdVon(vm);
      const vmStatus = typeof vm.status === "string" && vm.status ? vm.status : TARIFWECHSEL_STATUS.GEPLANT;

      /* Strenge Idempotenzsperre: bereits vollzogene oder verworfene Wechsel niemals doppelt ausführen. */
      if (wechselBereitsVollzogen(eintrag, vm, ausfuehrungsId)) {
        eintrag.vorgemerkt = null;
        eintrag.wechselStatus = TARIFWECHSEL_STATUS.VOLLZOGEN;
        unveraendert.push({
          mandantId: eintrag.mandantId,
          bestand: eintrag.bestand,
          tarif: eintrag.tarif,
          grund: "bereits_vollzogen",
          ausfuehrungsId,
        });
        continue;
      }
      if (vmStatus === TARIFWECHSEL_STATUS.VERWORFEN) {
        eintrag.vorgemerkt = null;
        eintrag.wechselStatus = TARIFWECHSEL_STATUS.VERWORFEN;
        unveraendert.push({
          mandantId: eintrag.mandantId,
          bestand: eintrag.bestand,
          tarif: eintrag.tarif,
          grund: "bereits_verworfen",
          ausfuehrungsId,
        });
        continue;
      }
      if (stichtag < vm.wirksamAb) {
        unveraendert.push({ mandantId: eintrag.mandantId, bestand: eintrag.bestand, tarif: eintrag.tarif });
        continue;
      }

      const verarbeiteEintrag = async () => {
        /* Maßgeblichen aktuellen Mandanten & vereinbarte Preisversion unter Lock neu lesen. */
        let raumStand = null;
        let mandantObj = null;
        if (typeof eintrag.bestand === "string" && eintrag.bestand) {
          if (!raumCache.has(eintrag.bestand)) {
            try {
              const gelesen = await strengBestandFn(store, eintrag.bestand);
              raumCache.set(eintrag.bestand, gelesen && gelesen.bestand ? gelesen : null);
            } catch {
              raumCache.set(eintrag.bestand, { __lesefehler: true });
            }
          }
          const gecacht = raumCache.get(eintrag.bestand);
          if (gecacht && gecacht.__lesefehler) {
            unveraendert.push({ mandantId: eintrag.mandantId, bestand: eintrag.bestand, tarif: eintrag.tarif, grund: "bestand_unlesbar" });
            return;
          }
          raumStand = gecacht;
          const b = raumStand && raumStand.bestand;
          if (b && Array.isArray(b.mandanten)) {
            mandantObj = b.mandanten.find((m) => m && m.id === eintrag.mandantId) || null;
          }
        }

        const monat = stichtag.slice(0, 7);
        const rohVersion = mandantObj
          ? preisversionImMonat(mandantObj, monat)
          : (eintrag.preisversion || vm.version || PREISVERSION_1219);
        const versionId = typeof rohVersion === "string" && preisversionBekannt(rohVersion)
          ? rohVersion
          : (typeof eintrag.preisversion === "string" && preisversionBekannt(eintrag.preisversion) ? eintrag.preisversion : PREISVERSION_1219);
        const rohVerlauf = mandantObj ? mandantObj.tarifVerlauf : undefined;

        /* Absturz-Wiederherstellung: wurde `ausfuehrungsId` bereits in `tarifVerlauf` geschrieben, ohne Doppelbuchung abschließen. */
        const bereitsInVerlauf = Array.isArray(rohVerlauf)
          ? rohVerlauf.find((tv) => tv && typeof tv === "object" && tv.ausfuehrungsId === ausfuehrungsId)
          : null;
        if (bereitsInVerlauf && vmStatus === TARIFWECHSEL_STATUS.LAUFEND) {
          const vonTarifW = typeof bereitsInVerlauf.von_tarif === "string" ? bereitsInVerlauf.von_tarif : eintrag.tarif;
          const zuTarifW = typeof bereitsInVerlauf.zu_tarif === "string" ? bereitsInVerlauf.zu_tarif : vm.zielTarif;
          const effWechselW = typeof bereitsInVerlauf.abDatum === "string" && datumGueltig(bereitsInVerlauf.abDatum)
            ? bereitsInVerlauf.abDatum
            : (bereitsInVerlauf.sofort === true ? stichtag : vm.wirksamAb);
          const diffW = vm.upgradeDifferenz
            || upgradeDifferenzFuerMandant(
              mandantObj || { tarif: vonTarifW, preisversion: versionId },
              versionId,
              { hochstufung: true, istGrosskunde: false, aktuellerTarif: vonTarifW, zielTarif: zuTarifW },
              effWechselW,
            );
          const abschlussW = {
            ereignis: "angewendet",
            status: TARIFWECHSEL_STATUS.VOLLZOGEN,
            ausfuehrungsId,
            vonTarif: vonTarifW,
            zuTarif: zuTarifW,
            wirksamAb: vm.wirksamAb,
            angewendetAm: stichtag,
            vollzogenAm: stichtag,
            grund: vm.grund,
            version: versionId,
            ...(diffW ? { upgradeDifferenz: diffW } : {}),
            wiederhergestellt: true,
          };
          eintrag.tarif = zuTarifW;
          eintrag.klaerungOffen = false;
          eintrag.vorgemerkt = null;
          eintrag.wechselStatus = TARIFWECHSEL_STATUS.VOLLZOGEN;
          eintrag.letzterWechsel = { ...abschlussW };
          ausgefuehrtenWechselMerken(eintrag, {
            ausfuehrungsId,
            vollzogenAm: stichtag,
            vonTarif: vonTarifW,
            zuTarif: zuTarifW,
            wirksamAb: vm.wirksamAb,
          });
          historieEintragen(eintrag, abschlussW);
          auditEintragen(z, {
            zeit: stichtag,
            ereignis: "angewendet",
            mandantId: eintrag.mandantId,
            bestand: eintrag.bestand,
            vonTarif: vonTarifW,
            zuTarif: zuTarifW,
            wirksamAb: vm.wirksamAb,
            grund: vm.grund,
            rolle,
          });
          if (eintrag.bestand && eintrag.mandantId) {
            wsUpdates.push({
              index: angewendet.length,
              raum: eintrag.bestand,
              mandantId: eintrag.mandantId,
              datum: stichtag,
              tarif: zuTarifW,
              aktualisiertAm: stichtag,
            });
          }
          buchhaltungUpdates.push({
            index: angewendet.length,
            raum: eintrag.bestand || null,
            mandantId: eintrag.mandantId,
            ausfuehrungsId,
            vonTarif: vonTarifW,
            zuTarif: zuTarifW,
            wirksamAb: vm.wirksamAb,
            vollzogenAm: stichtag,
            versionId,
            grund: vm.grund,
            ...(diffW ? { upgradeDifferenz: diffW } : {}),
            wiederhergestellt: true,
          });
          angewendet.push({ mandantId: eintrag.mandantId, bestand: eintrag.bestand, ...abschlussW });
          return;
        }

        const aktuellerMandantTarif = mandantObj ? tarifImMonat(mandantObj, monat) : null;
        const effAktuellerTarif = mandantObj && Array.isArray(rohVerlauf) && rohVerlauf.length > 0 && typeof aktuellerMandantTarif === "string" && aktuellerMandantTarif
          ? aktuellerMandantTarif
          : eintrag.tarif;

        let aktuelleKennzahlen = null;
        if (mandantObj && Array.isArray(mandantObj.personen) && mandantObj.personen.length > 0) {
          aktuelleKennzahlen = kennzahlenAusMandant(mandantObj, stichtag);
        } else if (eintrag.kennzahlen && typeof eintrag.kennzahlen === "object") {
          const pr = kennzahlenPruefen(eintrag.kennzahlen);
          aktuelleKennzahlen = pr.ok ? pr.kennzahlen : null;
        } else if (vm.kennzahlen && typeof vm.kennzahlen === "object") {
          const pr = kennzahlenPruefen(vm.kennzahlen);
          aktuelleKennzahlen = pr.ok ? pr.kennzahlen : null;
        }

        const wsLese = await wachstumsschutzLesenSicher(store, eintrag.bestand, eintrag.mandantId);
        const wsBewertung = aktuelleKennzahlen
          ? wachstumsschutzBewertungKompakt(wsLese.ok ? wsLese.doc : null, {
            versionId,
            tarifId: effAktuellerTarif,
            aktiveMitarbeiter: aktuelleKennzahlen.aktiveMitarbeiter,
            stichtag,
          })
          : null;

        const aktuell = aktuelleKennzahlen
          ? automatischeHochstufungZumFolgemonat(
            { tarif: effAktuellerTarif, preisversion: versionId },
            aktuelleKennzahlen,
            stichtag,
            { versionId },
          )
          : null;
        const rangListe = TARIF_RANG_VOLL.filter((id) => id !== "individual" && !!tarifVon(preisversion(versionId), id));
        const aktuellerRang = rangListe.indexOf(effAktuellerTarif);
        const zielRang = aktuell && !aktuell.istGrosskunde ? rangListe.indexOf(aktuell.zielTarif) : -1;
        const nochBegruendet = !!aktuell
          && aktuell.hochstufung
          && (aktuell.istGrosskunde || (aktuellerRang >= 0 && zielRang > aktuellerRang));

        if (!nochBegruendet) {
          if (!tarifwechselUebergangErlaubt(vmStatus, TARIFWECHSEL_STATUS.VERWORFEN)) {
            unveraendert.push({ mandantId: eintrag.mandantId, bestand: eintrag.bestand, tarif: eintrag.tarif, grund: "ungueltiger_statusuebergang" });
            return;
          }
          eintrag.vorgemerkt = null;
          eintrag.klaerungOffen = false;
          eintrag.wechselStatus = TARIFWECHSEL_STATUS.VERWORFEN;
          const verwerfung = {
            ereignis: "am_stichtag_verworfen",
            status: TARIFWECHSEL_STATUS.VERWORFEN,
            ausfuehrungsId,
            vonTarif: effAktuellerTarif,
            zielTarif: vm.zielTarif,
            wirksamAb: vm.wirksamAb,
            verworfenAm: stichtag,
            grund: "nicht_mehr_begruendet",
            version: versionId,
            ...(aktuelleKennzahlen ? { kennzahlen: aktuelleKennzahlen } : {}),
          };
          eintrag.letzterWechsel = { ...verwerfung };
          historieEintragen(eintrag, verwerfung);
          auditEintragen(z, {
            zeit: stichtag,
            ereignis: "am_stichtag_verworfen",
            mandantId: eintrag.mandantId,
            bestand: eintrag.bestand,
            vonTarif: effAktuellerTarif,
            zuTarif: vm.zielTarif,
            wirksamAb: vm.wirksamAb,
            grund: "nicht_mehr_begruendet",
            rolle,
          });
          verworfen.push({ mandantId: eintrag.mandantId, bestand: eintrag.bestand, ...verwerfung });
          return;
        }

        if (istVersionAb2027(versionId, preisversion(versionId)) || aktuell.istGrosskunde || !aktuell.automatischWirksam) {
          if (!eintrag.klaerungOffen) {
            eintrag.klaerungOffen = true;
            auditEintragen(z, {
              zeit: stichtag,
              ereignis: "klaerung_faellig",
              mandantId: eintrag.mandantId,
              bestand: eintrag.bestand,
              vonTarif: effAktuellerTarif,
              zuTarif: aktuell.zielTarif,
              wirksamAb: vm.wirksamAb,
              grund: aktuell.grund,
              rolle,
            });
          }
          klaerungErforderlich.push({
            mandantId: eintrag.mandantId,
            bestand: eintrag.bestand,
            tarif: effAktuellerTarif,
            zielTarif: aktuell.zielTarif,
            wirksamAb: vm.wirksamAb,
            grund: aktuell.grund,
            ausfuehrungsId,
            status: vmStatus,
            ...(wsBewertung ? { wachstumsschutz: wsBewertung } : {}),
          });
          return;
        }

        /* Sicherheitsriegel: niemals automatische Rückstufung anwenden. */
        if (vm.grund === "rueckgang") {
          unveraendert.push({ mandantId: eintrag.mandantId, bestand: eintrag.bestand, tarif: eintrag.tarif });
          return;
        }

        if (vmStatus !== TARIFWECHSEL_STATUS.LAUFEND && !tarifwechselUebergangErlaubt(vmStatus, TARIFWECHSEL_STATUS.LAUFEND)) {
          unveraendert.push({ mandantId: eintrag.mandantId, bestand: eintrag.bestand, tarif: eintrag.tarif, grund: "ungueltiger_statusuebergang" });
          return;
        }

        const vonTarif = effAktuellerTarif;
        const hatBestandSchreiben = !!(schreibenBestandFn && mandantObj && raumStand && raumStand.bestand && Array.isArray(raumStand.bestand.mandanten));
        if (hatBestandSchreiben) {
          if (rohVerlauf !== undefined && !(Array.isArray(rohVerlauf) && rohVerlauf.every(verlaufEintragLesbar))) {
            unveraendert.push({ mandantId: eintrag.mandantId, bestand: eintrag.bestand, tarif: eintrag.tarif, grund: "tarifverlauf_unlesbar" });
            return;
          }
        }

        /* Zustandsübergang `geplant` → `laufend` (mit `ausfuehrungsId` vor externem Schreibvorgang persistieren). */
        const vorherStatus = vm.status;
        const vorherGestartetAm = vm.gestartetAm;
        vm.status = TARIFWECHSEL_STATUS.LAUFEND;
        vm.ausfuehrungsId = ausfuehrungsId;
        vm.gestartetAm = vm.gestartetAm || stichtag;
        eintrag.wechselStatus = TARIFWECHSEL_STATUS.LAUFEND;
        if (hatBestandSchreiben) {
          await walSchreiben();
        }

        const zurueckZuGeplant = () => {
          vm.status = vorherStatus || TARIFWECHSEL_STATUS.GEPLANT;
          if (vorherGestartetAm) vm.gestartetAm = vorherGestartetAm;
          else delete vm.gestartetAm;
          eintrag.wechselStatus = vm.status;
        };

        /* Maßgeblichen Mandantenbestand synchron fortschreiben (fail-closed, ohne Rückwirkung auf Vormonate/Rechnungen). */
        if (hatBestandSchreiben) {
          if (aktuellerMandantTarif !== aktuell.zielTarif) {
            const verlaufEintrag = {
              ab: vm.wirksamAb.slice(0, 7),
              von_tarif: typeof aktuellerMandantTarif === "string" && aktuellerMandantTarif ? aktuellerMandantTarif : vonTarif,
              zu_tarif: aktuell.zielTarif,
              datum: stichtag,
              von: akteurName,
              zustimmung: sauberText(`Automatische Hochstufung (${aktuell.grund})`, 120),
              preisversion: versionId,
              zweiterFaktor,
              ausfuehrungsId,
            };
            const neuerBestand = {
              ...raumStand.bestand,
              mandanten: raumStand.bestand.mandanten.map((m) => (m === mandantObj
                ? { ...m, tarif: aktuell.zielTarif, tarifVerlauf: [...(Array.isArray(rohVerlauf) ? rohVerlauf : []), verlaufEintrag] }
                : m)),
            };
            let schrErg;
            try {
              schrErg = await schreibenBestandFn(store, eintrag.bestand, neuerBestand, {
                erwarteterStand: raumStand.stand ?? null,
                durch: "Tarifwechsel-Stichtag",
              });
            } catch {
              /* Unklarer Ausgang nach Schreibversuch: `laufend` belassen, damit nächster Lauf per `ausfuehrungsId` sicher auflöst. */
              unveraendert.push({
                mandantId: eintrag.mandantId,
                bestand: eintrag.bestand,
                tarif: eintrag.tarif,
                grund: "bestand_schreibfehler",
                ausfuehrungsId,
              });
              return;
            }
            if (!schrErg || schrErg.ok === false) {
              zurueckZuGeplant();
              unveraendert.push({ mandantId: eintrag.mandantId, bestand: eintrag.bestand, tarif: eintrag.tarif, grund: "bestand_konflikt" });
              return;
            }
            raumCache.set(eintrag.bestand, {
              ...raumStand,
              bestand: neuerBestand,
              stand: schrErg.stand !== undefined ? schrErg.stand : raumStand.stand,
            });
          }
        }

        if (!tarifwechselUebergangErlaubt(TARIFWECHSEL_STATUS.LAUFEND, TARIFWECHSEL_STATUS.VOLLZOGEN)) {
          zurueckZuGeplant();
          unveraendert.push({ mandantId: eintrag.mandantId, bestand: eintrag.bestand, tarif: eintrag.tarif, grund: "ungueltiger_statusuebergang" });
          return;
        }

        eintrag.tarif = aktuell.zielTarif;
        eintrag.klaerungOffen = false;
        eintrag.vorgemerkt = null;
        eintrag.wechselStatus = TARIFWECHSEL_STATUS.VOLLZOGEN;
        if (aktuelleKennzahlen) eintrag.kennzahlen = aktuelleKennzahlen;
        const effWechselDatum = vm.sofort === true ? stichtag : vm.wirksamAb;
        const diffAnw = vm.upgradeDifferenz
          || upgradeDifferenzFuerMandant(
            mandantObj || { tarif: vonTarif, preisversion: versionId },
            versionId,
            { ...aktuell, aktuellerTarif: vonTarif },
            effWechselDatum,
          );
        const abschluss = {
          ereignis: "angewendet",
          status: TARIFWECHSEL_STATUS.VOLLZOGEN,
          ausfuehrungsId,
          vonTarif,
          zuTarif: aktuell.zielTarif,
          wirksamAb: vm.wirksamAb,
          angewendetAm: stichtag,
          vollzogenAm: stichtag,
          grund: aktuell.grund,
          version: versionId,
          ...(diffAnw ? { upgradeDifferenz: diffAnw } : {}),
          ...(wsBewertung ? { wachstumsschutz: wsBewertung } : {}),
        };
        eintrag.letzterWechsel = { ...abschluss };
        ausgefuehrtenWechselMerken(eintrag, {
          ausfuehrungsId,
          vollzogenAm: stichtag,
          vonTarif,
          zuTarif: aktuell.zielTarif,
          wirksamAb: vm.wirksamAb,
        });
        historieEintragen(eintrag, abschluss);
        auditEintragen(z, {
          zeit: stichtag,
          ereignis: "angewendet",
          mandantId: eintrag.mandantId,
          bestand: eintrag.bestand,
          vonTarif,
          zuTarif: aktuell.zielTarif,
          wirksamAb: vm.wirksamAb,
          grund: aktuell.grund,
          rolle,
        });
        if (eintrag.bestand && eintrag.mandantId) {
          wsUpdates.push({
            index: angewendet.length,
            raum: eintrag.bestand,
            mandantId: eintrag.mandantId,
            datum: stichtag,
            tarif: aktuell.zielTarif,
            aktualisiertAm: stichtag,
          });
        }
        buchhaltungUpdates.push({
          index: angewendet.length,
          raum: eintrag.bestand || null,
          mandantId: eintrag.mandantId,
          ausfuehrungsId,
          vonTarif,
          zuTarif: aktuell.zielTarif,
          wirksamAb: vm.wirksamAb,
          vollzogenAm: stichtag,
          versionId,
          grund: aktuell.grund,
          ...(diffAnw ? { upgradeDifferenz: diffAnw } : {}),
          wiederhergestellt: false,
        });
        angewendet.push({ mandantId: eintrag.mandantId, bestand: eintrag.bestand, ...abschluss });
      };

      if (schreibenBestandFn === bestandSchreiben && typeof eintrag.bestand === "string" && eintrag.bestand) {
        await unterRaumsperre(eintrag.bestand, verarbeiteEintrag);
      } else {
        await verarbeiteEintrag();
      }
    }

    return { ok: true, stichtag, angewendet, klaerungErforderlich, verworfen, unveraendert };
  });

  /* Nach Freigabe von `unterRaumsperre`: `letzterTarifWechselAm` im Wachstumsschutz nachführen. */
  for (const upd of wsUpdates) {
    const wsErg = await wachstumsschutzWechselSpeichern(store, upd);
    const satz = ergebnis.angewendet[upd.index];
    if (satz) {
      satz.wachstumsschutzAktualisiert = wsErg.ok === true;
      if (wsErg.ok && wsErg.letzterTarifWechselAm) {
        satz.letzterTarifWechselAm = wsErg.letzterTarifWechselAm;
      }
    }
  }

  /* C-03: Tarifwechsel-Metadaten (ohne Rechnung/Zahlung) idempotent an `abrechnung:buchhaltung:zustand` übergeben. */
  for (const upd of buchhaltungUpdates) {
    const bhErg = await tarifwechselBuchhaltungMetadatenSpeichern(store, upd);
    const satz = ergebnis.angewendet[upd.index];
    if (satz) {
      satz.buchhaltungMetadatenSync = bhErg.ok === true;
      if ("ereignisId" in bhErg && bhErg.ereignisId) {
        satz.buchhaltungEreignisId = bhErg.ereignisId;
      }
    }
  }

  if (ergebnis.angewendet.length || ergebnis.klaerungErforderlich.length || ergebnis.verworfen.length) {
    await auditFn(
      "schreiben",
      auditKennung,
      "tarifwechsel-stichtag",
      sauberText(`angewendet=${ergebnis.angewendet.length},klaerung=${ergebnis.klaerungErforderlich.length},verworfen=${ergebnis.verworfen.length}`),
    ).catch(() => {});
  }
  return ergebnis;
}

function upgradeDifferenzFuerMandant(mandantObj, versionId, hochstufung, wechselAm) {
  if (!hochstufung || !hochstufung.hochstufung || hochstufung.istGrosskunde || !hochstufung.zielTarif) return null;
  const jObj = mandantObj && mandantObj.preisgestaltung && typeof mandantObj.preisgestaltung === "object"
    && mandantObj.preisgestaltung.jahresvorauszahlung && typeof mandantObj.preisgestaltung.jahresvorauszahlung === "object"
    ? mandantObj.preisgestaltung.jahresvorauszahlung
    : null;
  const jahresAb = jObj ? jObj.ab : null;
  if (typeof jahresAb !== "string" || !datumGueltig(jahresAb)) return null;
  const effWechselAm = typeof wechselAm === "string" && datumGueltig(wechselAm) ? wechselAm : null;
  if (!effWechselAm) return null;
  const vertragsbeginn = typeof (mandantObj && mandantObj.vertragsbeginn) === "string" && datumGueltig(mandantObj.vertragsbeginn)
    ? mandantObj.vertragsbeginn
    : jahresAb;
  const abschnitt = laufzeitAm({ vertragsbeginn, jahresAb }, effWechselAm);
  if (!abschnitt || abschnitt.art !== "jahr") return null;
  const v = preisversion(versionId);
  const altTarifId = hochstufung.aktuellerTarif || (mandantObj && mandantObj.tarif);
  const altTarif = tarifVon(v, altTarifId);
  const neuTarif = tarifVon(v, hochstufung.zielTarif);
  if (!altTarif || !neuTarif || typeof altTarif.grund !== "number" || typeof neuTarif.grund !== "number") return null;
  let altMonatsNetto = altTarif.grund;
  let neuMonatsNetto = neuTarif.grund;
  if (mandantObj && typeof mandantObj === "object") {
    try {
      const monat = effWechselAm.slice(0, 7);
      const altBasisObj = { ...mandantObj, tarif: altTarifId, tarifVerlauf: [], preisversion: versionId };
      const neuBasisObj = { ...mandantObj, tarif: hochstufung.zielTarif, tarifVerlauf: [], preisversion: versionId };
      const altRech = monatsRechnung(altBasisObj, monat, effWechselAm);
      const neuRech = monatsRechnung(neuBasisObj, monat, effWechselAm);
      if (
        altRech && "zwischensumme" in altRech && Number.isFinite(altRech.zwischensumme)
        && neuRech && "zwischensumme" in neuRech && Number.isFinite(neuRech.zwischensumme)
      ) {
        const altFest = "festbetrag" in altRech ? Number(altRech.festbetrag) || 0 : 0;
        const neuFest = "festbetrag" in neuRech ? Number(neuRech.festbetrag) || 0 : 0;
        altMonatsNetto = Math.max(0, Math.round((altRech.zwischensumme - altFest) * 100) / 100);
        neuMonatsNetto = Math.max(0, Math.round((neuRech.zwischensumme - neuFest) * 100) / 100);
      }
    } catch { /* Fallback auf Grundtarif bei unvollständigem Minimalobjekt */ }
  }
  if (neuMonatsNetto < altMonatsNetto) return null;
  const jahrProzent = v.rabatte && typeof v.rabatte.jahresvorauszahlungProzent === "number"
    ? v.rabatte.jahresvorauszahlungProzent
    : null;
  if (jahrProzent === null) return null;
  const pilotProzent = pilotImZeitraum(mandantObj, effWechselAm)
    && v.rabatte && v.rabatte.pilot && typeof v.rabatte.pilot.prozent === "number"
    ? v.rabatte.pilot.prozent
    : 0;
  const effRabattProzent = Math.max(jahrProzent, pilotProzent);
  const vorauszahlungCent = typeof jObj.vorauszahlungCent === "number" && Number.isSafeInteger(jObj.vorauszahlungCent) && jObj.vorauszahlungCent >= 0
    ? jObj.vorauszahlungCent
    : undefined;
  const bereitsBasis = typeof jObj.bereitsAbgerechnetCent === "number" && Number.isSafeInteger(jObj.bereitsAbgerechnetCent) && jObj.bereitsAbgerechnetCent >= 0
    ? jObj.bereitsAbgerechnetCent
    : 0;
  const vorgemerktBasis = typeof jObj.vorgemerkteDifferenzCent === "number" && Number.isSafeInteger(jObj.vorgemerkteDifferenzCent) && jObj.vorgemerkteDifferenzCent >= 0
    ? jObj.vorgemerkteDifferenzCent
    : 0;
  return jahresUpgradeDifferenzTaggenau({
    altMonatsNetto,
    neuMonatsNetto,
    zeitraumVon: abschnitt.von,
    zeitraumBis: abschnitt.bis,
    wechselAm: effWechselAm,
    rabattProzent: effRabattProzent,
    ...(vorauszahlungCent !== undefined ? { vorauszahlungCent } : {}),
    bereitsAbgerechnetCent: bereitsBasis + vorgemerktBasis,
  });
}

/**
 * Haupt-Handler für `/api/tarifwechsel` und Unterrouten.
 * @param {Request} req
 * @param {{ store?: any, protokollFn?: typeof protokoll, sitzungLesenFn?: typeof arbeitssitzungLesen, bestandLesenFn?: typeof bestandLesenStreng, bestandSchreibenFn?: typeof bestandSchreiben, betreiberFaktorFrischFn?: typeof betreiberFaktorFrisch, bremseFn?: typeof bremse }} [deps]
 */
export async function tarifwechselBehandeln(req, deps = {}) {
  let url;
  try {
    url = new URL(req.url);
  } catch {
    return antwort({ fehler: "Ungültige Anfrageadresse." }, 400);
  }
  const pfad = url.pathname;
  if (!PFADE.has(pfad)) return antwort({ fehler: "Unbekannter Pfad." }, 404);
  if (!herkunftErlaubt(req)) return antwort({ fehler: "Diese Anfrage kommt nicht von der Anwendung." }, 403);

  const store = deps.store || defaultStore();
  const auditFn = typeof deps.protokollFn === "function" ? deps.protokollFn : protokoll;
  const sitzungFn = typeof deps.sitzungLesenFn === "function" ? deps.sitzungLesenFn : arbeitssitzungLesen;
  const bestandFn = typeof deps.bestandLesenFn === "function" ? deps.bestandLesenFn : bestandLesenStreng;
  const bremseFn = typeof deps.bremseFn === "function" ? deps.bremseFn : bremse;
  const betreiberSchreibFaktorPruefen = async (sitzung, code, aktionHinweis) => {
    if (sitzung.rolle !== "betreiber") return null;
    const faktorFn = typeof deps.betreiberFaktorFrischFn === "function" ? deps.betreiberFaktorFrischFn : betreiberFaktorFrisch;
    const faktor = await faktorFn({ store, k: kennungPerson(sitzung), sitzung, code });
    if (faktor && faktor.antwort) return faktor.antwort;
    if (betreiberPflicht() && (!faktor || faktor.aktiv !== true)) {
      return antwort({
        fehler: `${aktionHinweis} braucht einen eingerichteten zweiten Faktor und einen frischen Code aus der App.`,
        zweifaktor: "einrichten",
      }, 403);
    }
    return null;
  };

  try {
    const s = (await sitzungFn(req, { store })).sitzung;
    if (!s) return antwort({ fehler: "Nicht angemeldet." }, 401);
    if (s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true) {
      return antwort({ fehler: "Keine Berechtigung." }, 403);
    }
    if (s.rolle !== "betreiber" && !sitzungsRolleBekannt(s.rolle)) {
      return antwort({ fehler: "Keine Berechtigung." }, 403);
    }

    if (s.rolle === "betreiber" && betreiberPflicht() && s.zweifaktor !== true) {
      await sitzungBeenden(merkmalAus(req));
      return antwort({ fehler: "Für Betreiber ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
    }

    let bestandDaten = null;
    let rolle = s.rolle;
    const qaRaum = qaBetreiberRaum(s);
    const qaMandanten = qaRaum ? await qaRaumMandanten(store, qaRaum) : null;
    if (s.rolle !== "betreiber") {
      const tor = await sitzungsRaumTor(store, s);
      if (tor) return tor;
      const gelesen = await bestandFn(store, s.bestand);
      bestandDaten = gelesen && gelesen.bestand;
      rolle = wirksameRolle(s, bestandDaten);
      if (rollenSitzungOhneFaktor(s, rolle)) {
        await sitzungBeenden(merkmalAus(req));
        return antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
      }
      if (!ERLAUBTE_KUNDENROLLEN.has(rolle)) {
        return antwort({ fehler: "Keine Berechtigung." }, 403);
      }
    }

    /* GET /api/tarifwechsel/status */
    if (pfad === "/api/tarifwechsel/status") {
      if (req.method !== "GET") return antwort({ fehler: "Methode nicht erlaubt." }, 405);
      const bzLesen = await bremseFn("lesen", kennungPerson(s));
      if (!bzLesen.frei) return zuVielAntwort(bzLesen.wartet);
      const qMandant = url.searchParams.get("mandantId") || undefined;
      const qBestand = url.searchParams.get("bestand") || undefined;
      const qStPr = stichtagPruefen(url.searchParams.get("stichtag"));
      if (!qStPr.ok) return antwort({ fehler: qStPr.fehler }, 422);
      const statusStichtag = qStPr.stichtag;
      const statusMonat = statusStichtag.slice(0, 7);
      const ziel = await zielMandantAufloesen(s, bestandDaten, qMandant, qBestand, qaRaum, qaMandanten);
      if ("fehler" in ziel) return antwort({ fehler: ziel.fehler }, ziel.status);

      const einzelMandant = ziel.mandant
        || (s.rolle === "betreiber" && ziel.bestand && ziel.mandantId
          ? await mandantImBestandLesen(store, bestandFn, ziel.bestand, ziel.mandantId)
          : null);

      const z = await zustandLesen(store);
      const rohEintraege = s.rolle === "betreiber" && !qMandant && !qBestand && !qaRaum
        ? Object.values(z.mandanten)
        : sichtbareEintraege(z, s, ziel);
      const eintraege = [];
      for (const e of rohEintraege) {
        const mObj = einzelMandant && einzelMandant.id === e.mandantId ? einzelMandant : null;
        const rohVer = mObj ? preisversionImMonat(mObj, statusMonat) : (e.preisversion || PREISVERSION_1219);
        const effVer = typeof rohVer === "string" && preisversionBekannt(rohVer) ? rohVer : (e.preisversion || PREISVERSION_1219);
        const rohTarif = mObj ? tarifImMonat(mObj, statusMonat) : e.tarif;
        const effTarif = typeof rohTarif === "string" && rohTarif ? rohTarif : e.tarif;
        const wsLese = await wachstumsschutzLesenSicher(store, e.bestand, e.mandantId);
        let wsInfo = null;
        if (wsLese.ok) {
          const ma = e.kennzahlen && typeof e.kennzahlen.aktiveMitarbeiter === "number"
            ? e.kennzahlen.aktiveMitarbeiter
            : (mObj && Array.isArray(mObj.personen) ? kennzahlenAusMandant(mObj, statusStichtag).aktiveMitarbeiter : null);
          if (ma !== null) {
            wsInfo = wachstumsschutzBewertungKompakt(wsLese.doc, {
              versionId: effVer,
              tarifId: effTarif,
              aktiveMitarbeiter: ma,
              stichtag: statusStichtag,
            });
          } else if (wsLese.doc) {
            wsInfo = {
              status: null,
              letzterTarifWechselAm: wsLese.doc.letzterTarifWechselAm || null,
            };
          }
        }
        eintraege.push({
          ...e,
          preisversionAktuell: effVer,
          tarifAktuell: effTarif,
          wechselStatus: e.vorgemerkt
            ? (e.vorgemerkt.status || TARIFWECHSEL_STATUS.GEPLANT)
            : (e.wechselStatus || null),
          ...(wsInfo ? { wachstumsschutz: wsInfo } : {}),
        });
      }
      const geplant = eintraege.filter((e) => e.vorgemerkt).map((e) => ({
        mandantId: e.mandantId,
        bestand: e.bestand,
        ...e.vorgemerkt,
        status: e.vorgemerkt.status || TARIFWECHSEL_STATUS.GEPLANT,
      }));
      const rueckgangHinweise = eintraege.filter((e) => e.rueckgangHinweis).map((e) => ({
        mandantId: e.mandantId,
        bestand: e.bestand,
        ...e.rueckgangHinweis,
      }));
      const audit = s.rolle === "betreiber"
        ? z.audit.filter((a) => (!qMandant || a.mandantId === qMandant) && (!qaRaum || a.bestand === qaRaum) && (!qBestand || a.bestand === qBestand))
        : z.audit.filter((a) => a.bestand === ziel.bestand && a.mandantId === ziel.mandantId);
      return antwort({ ok: true, stichtag: statusStichtag, eintraege, geplant, rueckgangHinweise, audit });
    }

    if (req.method !== "POST") return antwort({ fehler: "Methode nicht erlaubt." }, 405);
    const bz = await bremseFn("schreiben", kennungPerson(s));
    if (!bz.frei) return zuVielAntwort(bz.wartet);
    const parsed = await rumpfLesen(req);
    if ("koerper" in parsed) return antwort(parsed.koerper, parsed.status);
    if ("fehler" in parsed) return antwort({ fehler: parsed.fehler }, parsed.status);
    const body = parsed.daten;

    const ziel = await zielMandantAufloesen(s, bestandDaten, body.mandantId, body.bestand, qaRaum, qaMandanten);
    if ("fehler" in ziel) return antwort({ fehler: ziel.fehler }, ziel.status);

    const stPr = stichtagPruefen(body.stichtag);
    if (!stPr.ok) return antwort({ fehler: stPr.fehler }, 422);
    const stichtag = stPr.stichtag;

    /* POST /api/tarifwechsel/vorschau */
    if (pfad === "/api/tarifwechsel/vorschau") {
      if (!ziel.mandantId && !body.tarif) {
        return antwort({ fehler: "mandantId oder tarif fehlt." }, 422);
      }
      const kzPr = kennzahlenPruefen(body.kennzahlen);
      if ("fehler" in kzPr) return antwort({ fehler: kzPr.fehler }, 422);

      const z = await zustandLesen(store);
      const schreibBestand = ziel.bestand || "default";
      const gespeichert = ziel.mandantId ? z.mandanten[mandantKey(schreibBestand, ziel.mandantId)] : null;
      const cacheErg = await preisCacheAusStoreLaden(store);
      if (cacheErg && cacheErg.ok === false) {
        return antwort({ fehler: "Preisverwaltung gerade nicht verfügbar." }, 503);
      }
      const monat = stichtag.slice(0, 7);
      const mandantObj = ziel.mandant
        || (s.rolle === "betreiber" && ziel.mandantId
          ? await mandantImBestandLesen(store, bestandFn, schreibBestand, ziel.mandantId)
          : null);
      const hatVerlauf = !!(mandantObj && Array.isArray(mandantObj.tarifVerlauf) && mandantObj.tarifVerlauf.length > 0);
      const hatVersionZustimmung = !!(mandantObj && Array.isArray(mandantObj.preisversionZustimmungen) && mandantObj.preisversionZustimmungen.length > 0);
      const versionId = typeof body.preisversion === "string"
        ? body.preisversion
        : (hatVersionZustimmung && mandantObj
          ? preisversionImMonat(mandantObj, monat)
          : ((gespeichert && gespeichert.preisversion)
            || (mandantObj ? preisversionImMonat(mandantObj, monat) : preisversionFuer(null))));
      let v;
      try { v = preisversion(versionId); } catch (e) { return antwort({ fehler: e.message }, 422); }
      const monatTarif = mandantObj ? tarifImMonat(mandantObj, monat) : null;
      const tarifId = typeof body.tarif === "string"
        ? body.tarif
        : (hatVerlauf && typeof monatTarif === "string" && monatTarif
          ? monatTarif
          : ((gespeichert && gespeichert.tarif)
            || (typeof monatTarif === "string" && monatTarif ? monatTarif : null)
            || (mandantObj && mandantObj.tarif)
            || "basis"));
      if (!v.tarife.some((t) => t.id === tarifId)) return antwort({ fehler: `Unbekannter Tarif: ${tarifId}` }, 422);

      const opt = {
        versionId,
        stichtag,
        ...(body.proMaxMitarbeiter !== undefined ? { proMaxMitarbeiter: body.proMaxMitarbeiter } : {}),
      };
      const mandant = { tarif: tarifId, preisversion: versionId };
      const vorschau = tarifWechselVorschau(mandant, kzPr.kennzahlen, opt);
      const hochstufung = automatischeHochstufungZumFolgemonat(mandant, kzPr.kennzahlen, stichtag, opt);
      const rueckgang = rueckgangUnterGrenze(mandant, kzPr.kennzahlen, stichtag, opt);
      const upgradeDifferenz = hochstufung && hochstufung.wirksamAb
        ? upgradeDifferenzFuerMandant(
          mandantObj || mandant,
          versionId,
          hochstufung,
          hochstufung.wirksamAb,
        )
        : null;
      const wsLese = ziel.mandantId
        ? await wachstumsschutzLesenSicher(store, schreibBestand, ziel.mandantId)
        : { ok: false, grund: "kein_mandant" };
      const wachstumsschutz = wsLese.ok
        ? wachstumsschutzBewertungKompakt(wsLese.doc, {
          versionId,
          tarifId,
          aktiveMitarbeiter: kzPr.kennzahlen.aktiveMitarbeiter,
          stichtag,
        })
        : null;
      let kundenOverride = null;
      if (ziel.mandantId) {
        try {
          const ovRes = await kundenOverrideLesen(store, {
            raum: schreibBestand,
            mandantId: ziel.mandantId,
            sitzung: s.rolle === "betreiber" ? s : { ...s, rolle, mandantId: ziel.mandantId },
          });
          if (ovRes.ok && ovRes.vertrag && ovRes.vertrag.aktuell) kundenOverride = ovRes.vertrag.aktuell;
        } catch { /* fail-closed */ }
      }
      const effektiverPreis = effektiverPreisAufloesen({
        versionId,
        kundenOverride,
        eingabe: {
          tarif: tarifId,
          planer: kzPr.kennzahlen.planer || 0,
          standorte: kzPr.kennzahlen.standorte || 0,
          aktiveMitarbeiter: kzPr.kennzahlen.aktiveMitarbeiter,
          stichtag,
        },
      });
      return antwort({
        ok: true,
        stichtag,
        preisversion: versionId,
        tarif: tarifId,
        vorschau,
        hochstufung,
        ...(upgradeDifferenz ? { upgradeDifferenz } : {}),
        rueckgang,
        ...(wachstumsschutz ? { wachstumsschutz } : {}),
        effektiverPreis: {
          quelle: effektiverPreis.quelle,
          gesamt: effektiverPreis.gesamt,
          unveraenderlich: effektiverPreis.unveraenderlich,
          ...("festpreisAngewendet" in effektiverPreis && effektiverPreis.festpreisAngewendet ? { festpreisAngewendet: true } : {}),
          ...("overrideIgnoriert" in effektiverPreis && effektiverPreis.overrideIgnoriert ? { overrideIgnoriert: true } : {}),
        },
        ...(kzPr.zuordnungsHinweis ? { zuordnungsHinweis: kzPr.zuordnungsHinweis } : {}),
      });
    }

    /* POST /api/tarifwechsel/vormerken */
    if (pfad === "/api/tarifwechsel/vormerken") {
      if (tarifwechselAn()) return eigenerWegAntwort();
      if (!ziel.mandantId) return antwort({ fehler: "mandantId fehlt." }, 422);
      const kzPr = kennzahlenPruefen(body.kennzahlen);
      if ("fehler" in kzPr) return antwort({ fehler: kzPr.fehler }, 422);

      const cacheErg = await preisCacheAusStoreLaden(store);
      if (cacheErg && cacheErg.ok === false) {
        return antwort({ fehler: "Preisverwaltung gerade nicht verfügbar." }, 503);
      }
      const faktorFehler = await betreiberSchreibFaktorPruefen(s, body.zweifaktor, "Die Tarifwechsel-Vormerkung");
      if (faktorFehler) return faktorFehler;
      const monat = stichtag.slice(0, 7);
      const schreibBestand = ziel.bestand || "default";
      const mandantObj = ziel.mandant
        || (s.rolle === "betreiber"
          ? await mandantImBestandLesen(store, bestandFn, schreibBestand, ziel.mandantId)
          : null);
      const wsLese = await wachstumsschutzLesenSicher(store, schreibBestand, ziel.mandantId);
      const ergebnis = await zustandAendern(store, (z) => {
        const monatVersion = mandantObj ? preisversionImMonat(mandantObj, monat) : preisversionFuer({});
        const monatTarif = mandantObj ? tarifImMonat(mandantObj, monat) : null;
        const hatVerlauf = !!(mandantObj && Array.isArray(mandantObj.tarifVerlauf) && mandantObj.tarifVerlauf.length > 0);
        const hatVersionZustimmung = !!(mandantObj && Array.isArray(mandantObj.preisversionZustimmungen) && mandantObj.preisversionZustimmungen.length > 0);
        const defaultVersion = typeof body.preisversion === "string"
          ? body.preisversion
          : monatVersion;
        const defaultTarif = typeof body.tarif === "string"
          ? body.tarif
          : ((typeof monatTarif === "string" && monatTarif) || (mandantObj && mandantObj.tarif) || "basis");
        const { eintrag } = eintragSicher(z, schreibBestand, ziel.mandantId, defaultTarif, defaultVersion);

        if (typeof body.preisversion === "string" && !eintrag.historie.length) {
          eintrag.preisversion = body.preisversion;
        } else if (!body.preisversion && hatVersionZustimmung && preisversionBekannt(monatVersion)) {
          eintrag.preisversion = monatVersion;
        }
        if (typeof body.tarif === "string" && !eintrag.historie.length) {
          eintrag.tarif = body.tarif;
        } else if (!body.tarif && hatVerlauf && typeof monatTarif === "string" && monatTarif) {
          eintrag.tarif = monatTarif;
        }
        let v;
        try { v = preisversion(eintrag.preisversion); } catch (e) { return { fehler: e.message, status: 422 }; }
        if (!v.tarife.some((t) => t.id === eintrag.tarif)) {
          return { fehler: `Unbekannter Tarif: ${eintrag.tarif}`, status: 422 };
        }

        const opt = {
          versionId: eintrag.preisversion,
          ...(body.proMaxMitarbeiter !== undefined ? { proMaxMitarbeiter: body.proMaxMitarbeiter } : {}),
        };
        const mandant = { tarif: eintrag.tarif, preisversion: eintrag.preisversion };
        const hochstufung = automatischeHochstufungZumFolgemonat(mandant, kzPr.kennzahlen, stichtag, opt);
        const rueckgang = rueckgangUnterGrenze(mandant, kzPr.kennzahlen, stichtag, opt);
        const wachstumsschutz = wsLese.ok
          ? wachstumsschutzBewertungKompakt(wsLese.doc, {
            versionId: eintrag.preisversion,
            tarifId: eintrag.tarif,
            aktiveMitarbeiter: kzPr.kennzahlen.aktiveMitarbeiter,
            stichtag,
          })
          : null;

        if (eintrag.vorgemerkt && eintrag.vorgemerkt.status === TARIFWECHSEL_STATUS.LAUFEND) {
          return {
            ok: true,
            status: TARIFWECHSEL_STATUS.LAUFEND,
            idempotent: true,
            vorgemerkt: eintrag.vorgemerkt,
            hochstufung,
            ...(wachstumsschutz ? { wachstumsschutz } : {}),
            ...(kzPr.zuordnungsHinweis ? { zuordnungsHinweis: kzPr.zuordnungsHinweis } : {}),
            auditGrund: null,
          };
        }

        const verwerfeVorStichtag = () => {
          if (!eintrag.vorgemerkt || stichtag >= eintrag.vorgemerkt.wirksamAb) return null;
          const vmAktuellStatus = eintrag.vorgemerkt.status || TARIFWECHSEL_STATUS.GEPLANT;
          if (!tarifwechselUebergangErlaubt(vmAktuellStatus, TARIFWECHSEL_STATUS.VERWORFEN)) return null;
          const vorher = eintrag.vorgemerkt;
          const vorherAusfId = ausfuehrungsIdVon(vorher);
          eintrag.vorgemerkt = null;
          eintrag.klaerungOffen = false;
          eintrag.wechselStatus = TARIFWECHSEL_STATUS.VERWORFEN;
          const satz = {
            ereignis: "automatisch_verworfen",
            status: TARIFWECHSEL_STATUS.VERWORFEN,
            ausfuehrungsId: vorherAusfId,
            vonTarif: vorher.vonTarif,
            zielTarif: vorher.zielTarif,
            wirksamAb: vorher.wirksamAb,
            verworfenAm: stichtag,
            grund: "unter_grenze_vor_stichtag",
            rolle,
          };
          eintrag.letzterWechsel = { ...satz };
          historieEintragen(eintrag, satz);
          auditEintragen(z, {
            zeit: stichtag,
            ereignis: "automatisch_verworfen",
            mandantId: ziel.mandantId,
            bestand: schreibBestand,
            vonTarif: vorher.vonTarif,
            zuTarif: vorher.zielTarif,
            wirksamAb: vorher.wirksamAb,
            grund: "unter_grenze_vor_stichtag",
            rolle,
          });
          return vorher;
        };

        eintrag.kennzahlen = kzPr.kennzahlen;
        if (rueckgang.unterGrenze) {
          const verworfen = verwerfeVorStichtag();
          eintrag.rueckgangHinweis = {
            aktuellerTarif: rueckgang.aktuellerTarif,
            empfohlenerTarif: rueckgang.empfohlenerTarif,
            wirksamAb: rueckgang.wirksamAb,
            monatlichePreisdifferenz: rueckgang.monatlichePreisdifferenz,
            erkanntAm: stichtag,
            hinweis: rueckgang.hinweis,
          };
          auditEintragen(z, {
            zeit: stichtag,
            ereignis: "rueckgang_hinweis",
            mandantId: ziel.mandantId,
            bestand: schreibBestand,
            vonTarif: eintrag.tarif,
            zuTarif: rueckgang.empfohlenerTarif,
            wirksamAb: rueckgang.wirksamAb,
            grund: "rueckgang",
            rolle,
          });
          return {
            ok: true,
            status: "rueckgang_hinweis",
            idempotent: false,
            vorgemerkt: eintrag.vorgemerkt,
            ...(verworfen ? { verworfen } : {}),
            rueckgangHinweis: eintrag.rueckgangHinweis,
            hochstufung,
            ...(wachstumsschutz ? { wachstumsschutz } : {}),
            ...(kzPr.zuordnungsHinweis ? { zuordnungsHinweis: kzPr.zuordnungsHinweis } : {}),
            auditGrund: `rueckgang:${eintrag.tarif}->${rueckgang.empfohlenerTarif}`,
          };
        }

        eintrag.rueckgangHinweis = null;

        if (!hochstufung.hochstufung) {
          const verworfen = verwerfeVorStichtag();
          return {
            ok: true,
            status: "im_rahmen",
            idempotent: false,
            vorgemerkt: eintrag.vorgemerkt,
            ...(verworfen ? { verworfen } : {}),
            hochstufung,
            ...(wachstumsschutz ? { wachstumsschutz } : {}),
            ...(kzPr.zuordnungsHinweis ? { zuordnungsHinweis: kzPr.zuordnungsHinweis } : {}),
            auditGrund: verworfen
              ? `automatisch_verworfen:${verworfen.vonTarif}->${verworfen.zielTarif}:${verworfen.wirksamAb}`
              : null,
          };
        }

        /* Idempotenz: identische Vormerkung nicht doppelt schreiben oder auditieren. */
        if (
          eintrag.vorgemerkt
          && (eintrag.vorgemerkt.status || TARIFWECHSEL_STATUS.GEPLANT) === TARIFWECHSEL_STATUS.GEPLANT
          && eintrag.vorgemerkt.zielTarif === hochstufung.zielTarif
          && eintrag.vorgemerkt.wirksamAb === hochstufung.wirksamAb
          && eintrag.vorgemerkt.grund === hochstufung.grund
        ) {
          return {
            ok: true,
            status: "bereits_vorgemerkt",
            idempotent: true,
            vorgemerkt: eintrag.vorgemerkt,
            hochstufung,
            ...(wachstumsschutz ? { wachstumsschutz } : {}),
            ...(kzPr.zuordnungsHinweis ? { zuordnungsHinweis: kzPr.zuordnungsHinweis } : {}),
            auditGrund: null,
          };
        }

        const upgradeDifferenz = hochstufung && hochstufung.wirksamAb
          ? upgradeDifferenzFuerMandant(
            { ...(mandantObj || {}), tarif: eintrag.tarif, preisversion: eintrag.preisversion },
            eintrag.preisversion,
            hochstufung,
            hochstufung.wirksamAb,
          )
          : null;
        eintrag.vorgemerkt = {
          id: neueId(),
          ausfuehrungsId: neueId(),
          status: TARIFWECHSEL_STATUS.GEPLANT,
          vonTarif: eintrag.tarif,
          zielTarif: hochstufung.zielTarif,
          grund: hochstufung.grund,
          wirksamAb: hochstufung.wirksamAb,
          monatlichePreisdifferenz: hochstufung.monatlichePreisdifferenz,
          ...(upgradeDifferenz ? { upgradeDifferenz } : {}),
          istGrosskunde: hochstufung.istGrosskunde,
          automatischWirksam: hochstufung.automatischWirksam,
          klaerungErforderlich: hochstufung.klaerungErforderlich,
          vorgemerktAm: stichtag,
          version: eintrag.preisversion,
          kennzahlen: kzPr.kennzahlen,
          hinweis: hochstufung.hinweis,
        };
        eintrag.wechselStatus = TARIFWECHSEL_STATUS.GEPLANT;
        const ereignis = hochstufung.istGrosskunde ? "grosskundengrenze_vorgemerkt" : "vorgemerkt";
        auditEintragen(z, {
          zeit: stichtag,
          ereignis,
          mandantId: ziel.mandantId,
          bestand: schreibBestand,
          vonTarif: eintrag.tarif,
          zuTarif: hochstufung.zielTarif,
          wirksamAb: hochstufung.wirksamAb,
          grund: hochstufung.grund,
          rolle,
        });
        return {
          ok: true,
          status: ereignis,
          idempotent: false,
          vorgemerkt: eintrag.vorgemerkt,
          hochstufung,
          ...(wachstumsschutz ? { wachstumsschutz } : {}),
          ...(kzPr.zuordnungsHinweis ? { zuordnungsHinweis: kzPr.zuordnungsHinweis } : {}),
          auditGrund: `${ereignis}:${eintrag.tarif}->${hochstufung.zielTarif}:${hochstufung.wirksamAb}`,
        };
      });

      if ("fehler" in ergebnis) return antwort({ fehler: ergebnis.fehler }, ergebnis.status);
      if (ergebnis.auditGrund) {
        await auditFn("schreiben", kennungPerson(s), "tarifwechsel-vormerken", sauberText(ergebnis.auditGrund)).catch(() => {});
      }
      const { auditGrund: _weg, ...rest } = ergebnis; // eslint-disable-line no-unused-vars
      return antwort(rest);
    }

    /* POST /api/tarifwechsel/zuruecknehmen */
    if (pfad === "/api/tarifwechsel/zuruecknehmen") {
      if (tarifwechselAn()) return eigenerWegAntwort();
      if (!ziel.mandantId) return antwort({ fehler: "mandantId fehlt." }, 422);
      const faktorFehler = await betreiberSchreibFaktorPruefen(s, body.zweifaktor, "Die Rücknahme der Vormerkung");
      if (faktorFehler) return faktorFehler;
      const grundText = sauberText(body.grund || "manuell vor Stichtag zurückgenommen");

      const ergebnis = await zustandAendern(store, (z) => {
        const schreibBestand = ziel.bestand || "default";
        const eintrag = z.mandanten[mandantKey(schreibBestand, ziel.mandantId)];
        if (!eintrag || !eintrag.vorgemerkt) {
          return { fehler: "Keine vorgemerkte Änderung vorhanden.", status: 404 };
        }
        const vmStatus = eintrag.vorgemerkt.status || TARIFWECHSEL_STATUS.GEPLANT;
        if (vmStatus === TARIFWECHSEL_STATUS.LAUFEND || vmStatus === TARIFWECHSEL_STATUS.VOLLZOGEN || eintrag.vorgemerkt.vollzogenAm) {
          return {
            fehler: "Der Tarifwechsel wird bereits ausgeführt bzw. ist bereits vollzogen; eine Rücknahme ist nicht mehr möglich.",
            status: 409,
          };
        }
        if (stichtag >= eintrag.vorgemerkt.wirksamAb) {
          return {
            fehler: `Der Stichtag ${eintrag.vorgemerkt.wirksamAb} ist bereits erreicht; eine Rücknahme ist nicht mehr möglich.`,
            status: 409,
          };
        }
        const vorher = eintrag.vorgemerkt;
        const vorherAusfId = ausfuehrungsIdVon(vorher);
        eintrag.vorgemerkt = null;
        eintrag.wechselStatus = TARIFWECHSEL_STATUS.VERWORFEN;
        const satz = {
          ereignis: "zurueckgenommen",
          status: TARIFWECHSEL_STATUS.VERWORFEN,
          ausfuehrungsId: vorherAusfId,
          vonTarif: vorher.vonTarif,
          zielTarif: vorher.zielTarif,
          wirksamAb: vorher.wirksamAb,
          zurueckgenommenAm: stichtag,
          verworfenAm: stichtag,
          grund: grundText,
          rolle,
        };
        eintrag.letzterWechsel = { ...satz };
        historieEintragen(eintrag, satz);
        auditEintragen(z, {
          zeit: stichtag,
          ereignis: "zurueckgenommen",
          mandantId: ziel.mandantId,
          bestand: eintrag.bestand,
          vonTarif: vorher.vonTarif,
          zuTarif: vorher.zielTarif,
          wirksamAb: vorher.wirksamAb,
          grund: grundText,
          rolle,
        });
        return {
          ok: true,
          status: "zurueckgenommen",
          zurueckgenommen: vorher,
          auditGrund: `zurueckgenommen:${vorher.vonTarif}->${vorher.zielTarif}`,
        };
      });

      if ("fehler" in ergebnis) return antwort({ fehler: ergebnis.fehler }, ergebnis.status);
      await auditFn("schreiben", kennungPerson(s), "tarifwechsel-zuruecknehmen", sauberText(ergebnis.auditGrund)).catch(() => {});
      const { auditGrund: _weg, ...rest } = ergebnis; // eslint-disable-line no-unused-vars
      return antwort(rest);
    }

    /* POST /api/tarifwechsel/stichtag-pruefen */
    if (pfad === "/api/tarifwechsel/stichtag-pruefen") {
      if (tarifwechselAn()) return eigenerWegAntwort();
      if (s.rolle !== "betreiber") {
        return antwort({ fehler: "Die Stichtagsprüfung führt nur der Betreiber aus." }, 403);
      }
      if (betreiberPflicht()) {
        const faktorFehler = await betreiberSchreibFaktorPruefen(s, body.zweifaktor, "Die Stichtagsprüfung");
        if (faktorFehler) return faktorFehler;
      }
      const ergebnis = await tarifwechselStichtagPruefen(store, {
        stichtag,
        sitzung: s,
        rolle,
        ziel,
        qaRaum,
        auditFn,
        bestandLesenFn: deps.bestandLesenFn,
        bestandSchreibenFn: deps.bestandSchreibenFn,
      });
      if (ergebnis.uebersprungen) return eigenerWegAntwort();
      if (ergebnis.ok === false) return antwort({ fehler: ergebnis.fehler }, ergebnis.status || 422);
      return antwort(ergebnis);
    }

    return antwort({ fehler: "Unbekannter Pfad." }, 404);
  } catch (e) {
    if (voruebergehend(e)) {
      return antwort({ fehler: "Gerade nicht verfügbar.", text: "Bitte in einigen Sekunden noch einmal versuchen." }, 503);
    }
    await auditFn("fehler", kennungPerson(null), "tarifwechsel", "Fehler im Tarifwechsel-Endpunkt").catch(() => {});
    return antwort({ fehler: "Serverfehler", text: "Das hat nicht geklappt. Versuch es noch einmal." }, 500);
  }
}

export default (req) => tarifwechselBehandeln(req);

export const config = {
  path: [
    "/api/tarifwechsel/status",
    "/api/tarifwechsel/vorschau",
    "/api/tarifwechsel/vormerken",
    "/api/tarifwechsel/zuruecknehmen",
    "/api/tarifwechsel/stichtag-pruefen",
  ],
  rumpfMax: RUMPF_MAX,
  lesegrenze: true,
};
