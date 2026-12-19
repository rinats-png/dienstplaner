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
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { bestandLesen, voruebergehend } from "../lib/bestand.mjs";
import { sitzungsRaumTor } from "../lib/loeschbuch.mjs";
import { wirksameRolle, sitzungsRolleBekannt, eigenerMandant } from "../lib/rechte.mjs";
import { rollenSitzungOhneFaktor } from "../lib/betreiber-zweifaktor.mjs";
import { sitzungBeenden, merkmalAus } from "../lib/sitzungen.mjs";
import { bremse, herkunftErlaubt, kennungPerson, zuVielAntwort, protokoll } from "../lib/schutz.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import { qaBetreiberRaum, qaRaumMandanten } from "../lib/qa-raum.mjs";
import {
  PREISVERSION_1219,
  datumGueltig,
  preisversion,
  tarifWechselVorschau,
  automatischeHochstufungZumFolgemonat,
  rueckgangUnterGrenze,
} from "../lib/preise.mjs";

export const TARIFWECHSEL_ZUSTAND_KEY = "tarifwechsel:zustand";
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
const heutigerTag = () => new Date().toISOString().slice(0, 10);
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
    const ergebnis = await fn(z);
    if (JSON.stringify(z) !== vorher) {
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

function kennzahlenPruefen(kz) {
  if (!kz || typeof kz !== "object" || Array.isArray(kz)) {
    return { ok: false, fehler: "Kennzahlen fehlen (aktiveMitarbeiter, standorte)." };
  }
  const ma = Number(kz.aktiveMitarbeiter);
  const st = Number(kz.standorte);
  if (!Number.isFinite(ma) || ma < 0 || !Number.isFinite(st) || st < 0) {
    return { ok: false, fehler: "Kennzahlen müssen nicht-negative Zahlen sein." };
  }
  return {
    ok: true,
    kennzahlen: {
      aktiveMitarbeiter: Math.round(ma),
      standorte: Math.round(st),
      ...(kz.planer !== undefined && Number.isFinite(Number(kz.planer)) ? { planer: Math.max(0, Math.round(Number(kz.planer))) } : {}),
    },
  };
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
      rueckgangHinweis: null,
      klaerungOffen: false,
      historie: [],
    };
  }
  return { key, eintrag: z.mandanten[key] };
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

/**
 * Haupt-Handler für `/api/tarifwechsel` und Unterrouten.
 * @param {Request} req
 * @param {{ store?: any, protokollFn?: typeof protokoll, sitzungLesenFn?: typeof arbeitssitzungLesen, bestandLesenFn?: typeof bestandLesen }} [deps]
 */
export async function tarifwechselBehandeln(req, deps = {}) {
  const url = new URL(req.url);
  const pfad = url.pathname;
  if (!PFADE.has(pfad)) return antwort({ fehler: "Unbekannter Pfad." }, 404);
  if (!herkunftErlaubt(req)) return antwort({ fehler: "Diese Anfrage kommt nicht von der Anwendung." }, 403);

  const store = deps.store || defaultStore();
  const auditFn = typeof deps.protokollFn === "function" ? deps.protokollFn : protokoll;
  const sitzungFn = typeof deps.sitzungLesenFn === "function" ? deps.sitzungLesenFn : arbeitssitzungLesen;
  const bestandFn = typeof deps.bestandLesenFn === "function" ? deps.bestandLesenFn : bestandLesen;

  try {
    const s = (await sitzungFn(req, { store })).sitzung;
    if (!s) return antwort({ fehler: "Nicht angemeldet." }, 401);
    if (s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true) {
      return antwort({ fehler: "Keine Berechtigung." }, 403);
    }
    if (s.rolle !== "betreiber" && !sitzungsRolleBekannt(s.rolle)) {
      return antwort({ fehler: "Keine Berechtigung." }, 403);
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
      const qMandant = url.searchParams.get("mandantId") || undefined;
      const qBestand = url.searchParams.get("bestand") || undefined;
      const ziel = await zielMandantAufloesen(s, bestandDaten, qMandant, qBestand, qaRaum, qaMandanten);
      if (!ziel.ok) return antwort({ fehler: ziel.fehler }, ziel.status);

      const z = await zustandLesen(store);
      const eintraege = s.rolle === "betreiber" && !qMandant && !qBestand && !qaRaum
        ? Object.values(z.mandanten)
        : sichtbareEintraege(z, s, ziel);
      const geplant = eintraege.filter((e) => e.vorgemerkt).map((e) => ({
        mandantId: e.mandantId,
        bestand: e.bestand,
        ...e.vorgemerkt,
      }));
      const rueckgangHinweise = eintraege.filter((e) => e.rueckgangHinweis).map((e) => ({
        mandantId: e.mandantId,
        bestand: e.bestand,
        ...e.rueckgangHinweis,
      }));
      const audit = s.rolle === "betreiber"
        ? z.audit.filter((a) => (!qMandant || a.mandantId === qMandant) && (!qaRaum || a.bestand === qaRaum) && (!qBestand || a.bestand === qBestand))
        : z.audit.filter((a) => a.bestand === ziel.bestand && a.mandantId === ziel.mandantId);
      return antwort({ ok: true, eintraege, geplant, rueckgangHinweise, audit });
    }

    if (req.method !== "POST") return antwort({ fehler: "Methode nicht erlaubt." }, 405);
    const bz = await bremse("schreiben", kennungPerson(s));
    if (!bz.frei) return zuVielAntwort(bz.wartet);
    const parsed = await rumpfLesen(req);
    if ("koerper" in parsed) return antwort(parsed.koerper, parsed.status);
    if ("fehler" in parsed) return antwort({ fehler: parsed.fehler }, parsed.status);
    const body = parsed.daten;

    const ziel = await zielMandantAufloesen(s, bestandDaten, body.mandantId, body.bestand, qaRaum, qaMandanten);
    if (!ziel.ok) return antwort({ fehler: ziel.fehler }, ziel.status);

    const stPr = stichtagPruefen(body.stichtag);
    if (!stPr.ok) return antwort({ fehler: stPr.fehler }, 422);
    const stichtag = stPr.stichtag;

    /* POST /api/tarifwechsel/vorschau */
    if (pfad === "/api/tarifwechsel/vorschau") {
      if (!ziel.mandantId && !body.tarif) {
        return antwort({ fehler: "mandantId oder tarif fehlt." }, 422);
      }
      const kzPr = kennzahlenPruefen(body.kennzahlen);
      if (!kzPr.ok) return antwort({ fehler: kzPr.fehler }, 422);

      const z = await zustandLesen(store);
      const schreibBestand = ziel.bestand || "default";
      const gespeichert = ziel.mandantId ? z.mandanten[mandantKey(schreibBestand, ziel.mandantId)] : null;
      const versionId = typeof body.preisversion === "string"
        ? body.preisversion
        : (gespeichert && gespeichert.preisversion) || (ziel.mandant && ziel.mandant.preisversion) || PREISVERSION_1219;
      let v;
      try { v = preisversion(versionId); } catch (e) { return antwort({ fehler: e.message }, 422); }
      const tarifId = typeof body.tarif === "string"
        ? body.tarif
        : (gespeichert && gespeichert.tarif) || (ziel.mandant && ziel.mandant.tarif) || "basis";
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
      return antwort({ ok: true, stichtag, vorschau, hochstufung, rueckgang });
    }

    /* POST /api/tarifwechsel/vormerken */
    if (pfad === "/api/tarifwechsel/vormerken") {
      if (!ziel.mandantId) return antwort({ fehler: "mandantId fehlt." }, 422);
      const kzPr = kennzahlenPruefen(body.kennzahlen);
      if (!kzPr.ok) return antwort({ fehler: kzPr.fehler }, 422);

      const ergebnis = await zustandAendern(store, (z) => {
        const defaultVersion = typeof body.preisversion === "string"
          ? body.preisversion
          : (ziel.mandant && ziel.mandant.preisversion) || PREISVERSION_1219;
        const defaultTarif = typeof body.tarif === "string"
          ? body.tarif
          : (ziel.mandant && ziel.mandant.tarif) || "basis";
        const schreibBestand = ziel.bestand || "default";
        const { eintrag } = eintragSicher(z, schreibBestand, ziel.mandantId, defaultTarif, defaultVersion);

        if (typeof body.preisversion === "string" && !eintrag.historie.length) {
          eintrag.preisversion = body.preisversion;
        }
        if (typeof body.tarif === "string" && !eintrag.historie.length) {
          eintrag.tarif = body.tarif;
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

        eintrag.kennzahlen = kzPr.kennzahlen;
        if (rueckgang.unterGrenze) {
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
            rueckgangHinweis: eintrag.rueckgangHinweis,
            hochstufung,
            auditGrund: `rueckgang:${eintrag.tarif}->${rueckgang.empfohlenerTarif}`,
          };
        }

        eintrag.rueckgangHinweis = null;

        if (!hochstufung.hochstufung) {
          return {
            ok: true,
            status: "im_rahmen",
            idempotent: false,
            vorgemerkt: eintrag.vorgemerkt,
            hochstufung,
            auditGrund: null,
          };
        }

        /* Idempotenz: identische Vormerkung nicht doppelt schreiben oder auditieren. */
        if (
          eintrag.vorgemerkt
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
            auditGrund: null,
          };
        }

        eintrag.vorgemerkt = {
          id: neueId(),
          vonTarif: eintrag.tarif,
          zielTarif: hochstufung.zielTarif,
          grund: hochstufung.grund,
          wirksamAb: hochstufung.wirksamAb,
          monatlichePreisdifferenz: hochstufung.monatlichePreisdifferenz,
          istGrosskunde: hochstufung.istGrosskunde,
          automatischWirksam: hochstufung.automatischWirksam,
          klaerungErforderlich: hochstufung.klaerungErforderlich,
          vorgemerktAm: stichtag,
          version: eintrag.preisversion,
          kennzahlen: kzPr.kennzahlen,
          hinweis: hochstufung.hinweis,
        };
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
      if (!ziel.mandantId) return antwort({ fehler: "mandantId fehlt." }, 422);
      const grundText = sauberText(body.grund || "manuell vor Stichtag zurückgenommen");

      const ergebnis = await zustandAendern(store, (z) => {
        const schreibBestand = ziel.bestand || "default";
        const eintrag = z.mandanten[mandantKey(schreibBestand, ziel.mandantId)];
        if (!eintrag || !eintrag.vorgemerkt) {
          return { fehler: "Keine vorgemerkte Änderung vorhanden.", status: 404 };
        }
        if (stichtag >= eintrag.vorgemerkt.wirksamAb) {
          return {
            fehler: `Der Stichtag ${eintrag.vorgemerkt.wirksamAb} ist bereits erreicht; eine Rücknahme ist nicht mehr möglich.`,
            status: 409,
          };
        }
        const vorher = eintrag.vorgemerkt;
        eintrag.vorgemerkt = null;
        eintrag.historie.push({
          ereignis: "zurueckgenommen",
          vonTarif: vorher.vonTarif,
          zielTarif: vorher.zielTarif,
          wirksamAb: vorher.wirksamAb,
          zurueckgenommenAm: stichtag,
          grund: grundText,
          rolle,
        });
        if (eintrag.historie.length > HISTORIE_MAX) {
          eintrag.historie.splice(0, eintrag.historie.length - HISTORIE_MAX);
        }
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
      const ergebnis = await zustandAendern(store, (z) => {
        const angewendet = [];
        const klaerungErforderlich = [];
        const unveraendert = [];
        const kandidaten = s.rolle === "betreiber" && !ziel.mandantId && !qaRaum
          ? Object.values(z.mandanten)
          : sichtbareEintraege(z, s, ziel);

        for (const eintrag of kandidaten) {
          const vm = eintrag.vorgemerkt;
          if (!vm || stichtag < vm.wirksamAb) {
            unveraendert.push({ mandantId: eintrag.mandantId, bestand: eintrag.bestand, tarif: eintrag.tarif });
            continue;
          }
          if (vm.istGrosskunde || !vm.automatischWirksam) {
            if (!eintrag.klaerungOffen) {
              eintrag.klaerungOffen = true;
              auditEintragen(z, {
                zeit: stichtag,
                ereignis: "klaerung_faellig",
                mandantId: eintrag.mandantId,
                bestand: eintrag.bestand,
                vonTarif: eintrag.tarif,
                zuTarif: vm.zielTarif,
                wirksamAb: vm.wirksamAb,
                grund: vm.grund,
                rolle,
              });
            }
            klaerungErforderlich.push({
              mandantId: eintrag.mandantId,
              bestand: eintrag.bestand,
              tarif: eintrag.tarif,
              zielTarif: vm.zielTarif,
              wirksamAb: vm.wirksamAb,
              grund: vm.grund,
            });
            continue;
          }

          /* Sicherheitsriegel: niemals automatische Rückstufung anwenden. */
          if (vm.grund === "rueckgang") {
            unveraendert.push({ mandantId: eintrag.mandantId, bestand: eintrag.bestand, tarif: eintrag.tarif });
            continue;
          }

          const vonTarif = eintrag.tarif;
          eintrag.tarif = vm.zielTarif;
          eintrag.klaerungOffen = false;
          eintrag.vorgemerkt = null;
          const abschluss = {
            ereignis: "angewendet",
            vonTarif,
            zuTarif: vm.zielTarif,
            wirksamAb: vm.wirksamAb,
            angewendetAm: stichtag,
            grund: vm.grund,
            version: vm.version,
          };
          eintrag.historie.push(abschluss);
          if (eintrag.historie.length > HISTORIE_MAX) {
            eintrag.historie.splice(0, eintrag.historie.length - HISTORIE_MAX);
          }
          auditEintragen(z, {
            zeit: stichtag,
            ereignis: "angewendet",
            mandantId: eintrag.mandantId,
            bestand: eintrag.bestand,
            vonTarif,
            zuTarif: vm.zielTarif,
            wirksamAb: vm.wirksamAb,
            grund: vm.grund,
            rolle,
          });
          angewendet.push({ mandantId: eintrag.mandantId, bestand: eintrag.bestand, ...abschluss });
        }

        return { ok: true, stichtag, angewendet, klaerungErforderlich, unveraendert };
      });

      if (ergebnis.angewendet.length || ergebnis.klaerungErforderlich.length) {
        await auditFn(
          "schreiben",
          kennungPerson(s),
          "tarifwechsel-stichtag",
          sauberText(`angewendet=${ergebnis.angewendet.length},klaerung=${ergebnis.klaerungErforderlich.length}`),
        ).catch(() => {});
      }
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
