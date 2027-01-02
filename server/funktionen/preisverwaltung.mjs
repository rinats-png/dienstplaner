/* ==========================================================================
   PREISVERWALTUNG-API — 7-Zustände-Workflow, Overrides, Wachstumsschutz &
   vertrauliche Individual-Staffeln (§ 11, § 22, § 24–§ 27)

   Auto-geladenes Routenmodul:
     GET  /api/preisverwaltung/uebersicht
     POST /api/preisverwaltung/versionen
     POST /api/preisverwaltung/versionen/status
     POST /api/preisverwaltung/versionen/auswirkung
     POST /api/preisverwaltung/versionen/veroeffentlichen
     GET  /api/preisverwaltung/overrides
     POST /api/preisverwaltung/overrides
     GET  /api/preisverwaltung/staffeln
     POST /api/preisverwaltung/staffeln
     GET  /api/preisverwaltung/wachstumsschutz
     POST /api/preisverwaltung/wachstumsschutz/override

   Sicherheit (Muster server/funktionen/daten.mjs:6723-6812):
   - Unauthentifiziert -> 401
   - Demo / nurSicherung / intelligence / platzhalter -> 403
   - Schreibwege & vertrauliche Lesewege -> nur Betreiber
   - Veröffentlichung, Override-Speicherung, Wachstumsschutz-Override &
     Individual-Staffeln-Speicherung -> frisch(s) + betreiberFaktorFrisch
     (ohne eingerichteten 2FA fail-closed 403; jeder TOTP-Code einmalig).
   - Alle 6 Rechts-/Kommerzsperren bleiben geschlossen (buchungAktiv: false).
   ========================================================================== */
import { createHash } from "node:crypto";
import { getStore } from "../lib/ablage.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { bestandLesenStreng, bestandKernLesenStreng, unterRaumsperre } from "../lib/bestand.mjs";
import { betreiberPflicht, betreiberFaktorFrisch, rollenSitzungOhneFaktor } from "../lib/betreiber-zweifaktor.mjs";
import { sitzungBeenden, merkmalAus } from "../lib/sitzungen.mjs";
import { fremdeKlaerraeume, KLAERRAEUME_MAX } from "../lib/klaerraeume.mjs";
import { qaBetreiberRaum, qaRaumMandanten } from "../lib/qa-raum.mjs";
import { wirksameRolle, sitzungsRolleBekannt, eigenerMandant } from "../lib/rechte.mjs";
import { sitzungsRaumTor } from "../lib/loeschbuch.mjs";
import { bremse, kennung, kennungPerson, herkunftErlaubt, zuVielAntwort, protokoll } from "../lib/schutz.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import { heuteBerlin } from "../lib/zeiterfassung.mjs";
import {
  AKTUELLE_PREISVERSION,
  PREISVERSIONEN,
  PREISVERSION_2027,
  datumGueltig,
  neukundenStatusBestimmen,
  preisversion,
  preisversionBekannt,
  preisversionImMonat,
  tarifImMonat,
} from "../lib/preise.mjs";
import { mitarbeiterZaehlen } from "../lib/mitarbeiter-zaehlung.mjs";
import {
  WACHSTUMSSCHUTZ_STANDARD,
  WACHSTUMSSCHUTZ_VERBOTE,
  wachstumsschutzBewerten,
  wachstumsschutzAnzeige,
  wachstumsschutzOverridePruefen,
} from "../lib/wachstumsschutz.mjs";
import {
  individualStaffelnLaden,
  individualStaffelnSpeichern,
  individualStaffelEmpfehlen,
} from "../lib/individual-staffeln.mjs";
import {
  PREISVERWALTUNG_VERSIONEN_KEY,
  PREISVERWALTUNG_AKTIV_KEY,
  PREISVERWALTUNG_HISTORIE_KEY,
  PREISVERSION_ZUSTAENDE,
  PREISVERSION_UEBERGAENGE,
  KUNDEN_OVERRIDE_FELDER,
  overrideDarfSicherheitUmgehen,
  preisversionEntwurfErstellen,
  preisversionEntwurfAktualisieren,
  preisversionStatusSetzen,
  preisversionVeroeffentlichen,
  preisverwaltungEntwuerfeLesen,
  preisverwaltungHistoriePruefen,
  preisCacheAusStoreLaden,
  kundenOverrideSpeichern,
  kundenOverrideLesen,
  mandantNeukundeSetzen,
  auswirkungsUebersicht,
  oeffentlichenSnapshotLesen,
  preisverwaltungVertragKey,
  preisverwaltungSerialisiert,
} from "../lib/preisverwaltung.mjs";

const FRISCH_MS = 20 * 60 * 1000;
const RUMPF_MAX_BYTES = 128 * 1024;
const LOESCHMARKE = "loeschung:";
const SCHLUESSEL_TEIL = /^[A-Za-z0-9_.-]{1,120}$/;
const PROTOTYP_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);

const PFADE = new Set([
  "/api/preisverwaltung/snapshot",
  "/api/preisverwaltung/uebersicht",
  "/api/preisverwaltung/versionen",
  "/api/preisverwaltung/versionen/status",
  "/api/preisverwaltung/versionen/auswirkung",
  "/api/preisverwaltung/versionen/veroeffentlichen",
  "/api/preisverwaltung/overrides",
  "/api/preisverwaltung/staffeln",
  "/api/preisverwaltung/wachstumsschutz",
  "/api/preisverwaltung/wachstumsschutz/override",
]);

const wachstumsschutzKey = (raum, mandantId) => {
  if (!SCHLUESSEL_TEIL.test(String(raum || "")) || !SCHLUESSEL_TEIL.test(String(mandantId || ""))
    || String(raum).includes("..") || String(mandantId).includes("..")) {
    throw new Error("Ungültiger Raum oder mandantId.");
  }
  return `preisverwaltung:wachstumsschutz:${raum}:${mandantId}`;
};

const antwort = (daten, status = 200) => new Response(JSON.stringify(daten), {
  status,
  headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  },
});

const fehler = (status, code, text) => antwort({ fehler: text, code }, status);
const methodenFehler = (erlaubt) => new Response(null, {
  status: 405,
  headers: {
    allow: erlaubt,
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  },
});
const frisch = (s) => !!(s && s.seit && Date.now() - s.seit < FRISCH_MS);
const neuAnmelden = () => antwort(
  { fehler: "Bitte neu anmelden.", code: "SITZUNG_NICHT_FRISCH", neuAnmelden: true },
  401,
);

function hatVerbotenenSchluessel(wert) {
  if (!wert || typeof wert !== "object") return false;
  const stapel = [wert];
  while (stapel.length) {
    const x = stapel.pop();
    if (Array.isArray(x)) {
      for (const el of x) if (el && typeof el === "object") stapel.push(el);
    } else {
      for (const k of Object.keys(x)) {
        if (PROTOTYP_SCHLUESSEL.has(k)) return true;
        const v = x[k];
        if (v && typeof v === "object") stapel.push(v);
      }
    }
  }
  return false;
}

const sauberTeil = (v, fallback = "") => {
  if (v === undefined || v === null || v === "") return fallback;
  const s = String(v).trim();
  if (!SCHLUESSEL_TEIL.test(s) || s.includes("..") || s === ".") return null;
  return s;
};

const sauberText = (v, max = 500) => {
  if (typeof v !== "string") return null;
  const t = v.trim();
  if (t.length > max) return null;
  if ([...t].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127 || c === "<" || c === ">")) return null;
  return t;
};

const storeDefault = () => getStore({ name: "centric", consistency: "strong" });

async function rumpfLesen(req) {
  const cl = Number(req.headers.get("content-length"));
  if (Number.isFinite(cl) && cl > RUMPF_MAX_BYTES) {
    return { fehlerAntwort: fehler(413, "ZU_GROSS", "Die Anfrage ist zu groß.") };
  }
  const roh = await req.text().catch(() => null);
  if (roh === null) return { fehlerAntwort: fehler(400, "RUMPF_UNGUELTIG", "Die Anfrage konnte nicht gelesen werden.") };
  if (Buffer.byteLength(roh, "utf8") > RUMPF_MAX_BYTES) {
    return { fehlerAntwort: fehler(413, "ZU_GROSS", "Die Anfrage ist zu groß.") };
  }
  let r;
  try {
    r = JSON.parse(roh);
  } catch {
    return { fehlerAntwort: fehler(400, "RUMPF_UNGUELTIG", "Ungültiges JSON-Objekt.") };
  }
  if (zuTief(r)) return { fehlerAntwort: antwort(zuTiefRumpf(), 400) };
  if (!r || typeof r !== "object" || Array.isArray(r)) {
    return { fehlerAntwort: fehler(400, "RUMPF_UNGUELTIG", "JSON-Objekt erwartet.") };
  }
  if (hatVerbotenenSchluessel(r)) {
    return { fehlerAntwort: fehler(400, "SCHLUESSEL_VERBOTEN", "Unzulässiger Objektschlüssel.") };
  }
  return { daten: r };
}

async function mandantenZusammenfassungLesen(store, eigenRaum, qaRaum, qaMandanten, stichtag) {
  const liste = [];
  const nichtPruefbar = [];
  const raeume = [{ raum: eigenRaum, fremd: false }];
  if (!qaRaum) {
    try {
      const fremde = await fremdeKlaerraeume(store, eigenRaum);
      for (const r of fremde.slice(0, KLAERRAEUME_MAX)) {
        raeume.push({ raum: r.raum, fremd: true });
      }
      if (fremde.length > KLAERRAEUME_MAX) {
        nichtPruefbar.push({ grund: `Weitere ${fremde.length - KLAERRAEUME_MAX} Räume nicht geprüft.` });
      }
    } catch {
      nichtPruefbar.push({ grund: "Liste fremder Räume derzeit nicht lesbar." });
    }
  }
  for (const r of raeume) {
    try {
      if (r.fremd && (await store.get(`${LOESCHMARKE}${r.raum}`, { type: "json" })) != null) continue;
      const gelesen = r.fremd
        ? await bestandKernLesenStreng(store, r.raum)
        : await bestandLesenStreng(store, r.raum);
      const mandanten = gelesen && gelesen.bestand && Array.isArray(gelesen.bestand.mandanten)
        ? gelesen.bestand.mandanten
        : [];
      for (const m of mandanten) {
        if (!m || typeof m !== "object" || typeof m.id !== "string") continue;
        if (qaMandanten && !qaMandanten.has(m.id)) continue;
        let overrideDoc = null;
        try {
          overrideDoc = await store.get(preisverwaltungVertragKey(r.raum, m.id), { type: "json" });
        } catch {
          nichtPruefbar.push({ raum: r.raum, mandantId: m.id, grund: "Override-Datensatz derzeit nicht lesbar." });
        }
        const nk = neukundenStatusBestimmen(m, stichtag);
        liste.push({
          raum: r.raum,
          id: m.id,
          name: typeof m.name === "string" && m.name.trim() ? m.name.trim() : m.id,
          tarif: typeof m.tarif === "string" ? m.tarif : "basis",
          preisversion: typeof m.preisversion === "string" ? m.preisversion : AKTUELLE_PREISVERSION,
          istNeukunde: nk.istNeukunde,
          neukundenStatus: nk,
          sondervertrag: Boolean((m.preisgestaltung && m.preisgestaltung.sonderpreis) || (overrideDoc && overrideDoc.aktuell)),
          override: Boolean(overrideDoc && overrideDoc.aktuell),
          mandant: m,
        });
      }
    } catch {
      nichtPruefbar.push({
        ...(r.fremd ? { raum: r.raum } : { eigen: true }),
        grund: "Raum derzeit nicht lesbar.",
      });
    }
  }
  return { mandanten: liste, nichtPruefbar };
}

function faktorErzwingenCheck(s, s0, req, k) {
  if (s.rolle !== "betreiber" || s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true) {
    return { fehlerAntwort: fehler(403, "KEINE_BERECHTIGUNG", "Nur für den Betreiber.") };
  }
  if (betreiberPflicht() && s0.zweifaktor !== true) {
    return { beenden: true, fehlerAntwort: antwort({ fehler: "Für Betreiber ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401) };
  }
  return null;
}

async function frischerFaktor({ store, k, sitzung, code, faktorPruefFn }) {
  const pruefer = typeof faktorPruefFn === "function" ? faktorPruefFn : betreiberFaktorFrisch;
  const faktor = await pruefer({ store, k, sitzung, code });
  if (faktor && faktor.antwort) return { antwort: faktor.antwort };
  if (!faktor || faktor.aktiv !== true) {
    return {
      antwort: antwort({
        fehler: "Diese Aktion erfordert einen eingerichteten zweiten Faktor und einen frischen Code aus der App.",
        zweifaktor: "einrichten",
      }, 403),
    };
  }
  return { ok: true };
}

function betreiberAkteurHash(sitzung) {
  if (sitzung && typeof sitzung.konto === "string" && sitzung.konto) {
    return `konto:${createHash("sha256").update(sitzung.konto).digest("hex").slice(0, 12)}`;
  }
  return "betreiber";
}

const PAKET_NICHT_BUCHBAR_HINWEIS = "Technisch verfügbar, Preis noch nicht freigegeben — nicht buchbar.";

function paketOhneBuchung(p) {
  if (!p || typeof p !== "object" || Array.isArray(p)) return p;
  if (p.stufe === "buchbar" || p.stufe === "freigegeben" || p.alsPreis === true) {
    return {
      ...p,
      stufe: "technisch verfügbar",
      alsPreis: false,
      hinweis: typeof p.hinweis === "string" && p.hinweis.trim()
        ? p.hinweis
        : PAKET_NICHT_BUCHBAR_HINWEIS,
    };
  }
  return p;
}

export function snapshotPaketeOhneBuchung(snapshot) {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) return snapshot;
  const pakete = snapshot.pakete;
  if (Array.isArray(pakete)) {
    return { ...snapshot, pakete: pakete.map(paketOhneBuchung) };
  }
  if (pakete && typeof pakete === "object" && Array.isArray(pakete.liste)) {
    return { ...snapshot, pakete: { ...pakete, liste: pakete.liste.map(paketOhneBuchung) } };
  }
  return snapshot;
}

export async function preisverwaltungBehandeln(req, deps = {}) {
  let url;
  try {
    url = new URL(req.url);
  } catch {
    return fehler(400, "UNGUELTIGE_URL", "Anfrageadresse ist ungültig.");
  }
  const pfad = url.pathname.replace(/\/+$/, "");
  const methode = (req.method || "GET").toUpperCase();

  if (!PFADE.has(pfad)) return fehler(404, "NICHT_GEFUNDEN", "Gibt es nicht.");

  /* ---------- 0. Öffentlicher Read-Only-Snapshot (§ 27 / L-P1-03, keine Authentifizierung, 0 Leaks) ----------
     Bewusst `cache-control: no-store`, damit Veröffentlichungen und Rollbacks sofort ohne veralteten Cache sichtbar sind. */
  if (pfad === "/api/preisverwaltung/snapshot") {
    if (methode !== "GET") return methodenFehler("GET");
    const bremseFn = typeof deps.bremseFn === "function" ? deps.bremseFn : bremse;
    const b = await bremseFn("bestandlesen", kennung(req, null), null, { nurHerkunft: true });
    if (!b.frei) return zuVielAntwort(b.wartet);
    try {
      const store = deps.store || storeDefault();
      const snapshotErg = await oeffentlichenSnapshotLesen(store);
      const snapshot = snapshotPaketeOhneBuchung({ ...snapshotErg.snapshot, buchungAktiv: false });
      return antwort({
        ok: true,
        quelle: snapshotErg.quelle,
        buchungAktiv: false,
        snapshot,
      });
    } catch {
      return fehler(503, "SNAPSHOT_NICHT_VERFUEGBAR", "Öffentlicher Preis-Snapshot derzeit nicht verfügbar.");
    }
  }

  if (methode !== "GET" && methode !== "POST" && !(pfad === "/api/preisverwaltung/versionen" && methode === "PUT")) {
    return methodenFehler(pfad === "/api/preisverwaltung/versionen" ? "POST, PUT" : "GET, POST");
  }
  if (methode !== "GET" && !herkunftErlaubt(req)) {
    return fehler(403, "HERKUNFT", "Diese Anfrage kommt nicht von der Anwendung.");
  }

  try {
    const store = deps.store || storeDefault();
    const sitzungLesenFn = typeof deps.sitzungLesenFn === "function" ? deps.sitzungLesenFn : arbeitssitzungLesen;
    const faktorPruefFn = typeof deps.betreiberFaktorFrischFn === "function" ? deps.betreiberFaktorFrischFn : null;
    const auditFn = typeof deps.protokollFn === "function" ? deps.protokollFn : protokoll;
    const bremseFn = typeof deps.bremseFn === "function" ? deps.bremseFn : bremse;
    const sitzungErg = await sitzungLesenFn(req, { store });
    const s = sitzungErg && sitzungErg.sitzung;
    if (!s) return fehler(401, "NICHT_ANGEMELDET", "Nicht angemeldet.");
    if (s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true) {
      return fehler(403, "KEINE_BERECHTIGUNG", "Keine Berechtigung.");
    }
    const k = kennungPerson(s);
    const heute = typeof deps.heute === "string" && datumGueltig(deps.heute) ? deps.heute : heuteBerlin();
    const jetzt = typeof deps.jetzt === "string" && deps.jetzt ? deps.jetzt : new Date().toISOString();
    const qaRaum = qaBetreiberRaum(s);
    const qaMandanten = qaRaum ? await qaRaumMandanten(store, qaRaum) : null;

    const istBetreiber = s.rolle === "betreiber";
    const nurBetreiberWege = new Set([
      "/api/preisverwaltung/uebersicht",
      "/api/preisverwaltung/versionen",
      "/api/preisverwaltung/versionen/status",
      "/api/preisverwaltung/versionen/auswirkung",
      "/api/preisverwaltung/versionen/veroeffentlichen",
      "/api/preisverwaltung/staffeln",
      "/api/preisverwaltung/wachstumsschutz/override",
    ]);

    if (nurBetreiberWege.has(pfad) || (pfad === "/api/preisverwaltung/overrides" && methode === "POST")) {
      const check = faktorErzwingenCheck(s, s, req, k);
      if (check) {
        if (check.beenden) await sitzungBeenden(merkmalAus(req));
        return check.fehlerAntwort;
      }
    } else {
      if (istBetreiber) {
        const check = faktorErzwingenCheck(s, s, req, k);
        if (check) {
          if (check.beenden) await sitzungBeenden(merkmalAus(req));
          return check.fehlerAntwort;
        }
      } else {
        if (!sitzungsRolleBekannt(s.rolle)) return fehler(403, "KEINE_BERECHTIGUNG", "Keine Berechtigung.");
        const tor = await sitzungsRaumTor(store, s);
        if (tor) return tor;
        let gelesen;
        try {
          gelesen = await bestandLesenStreng(store, s.bestand);
        } catch {
          return fehler(503, "BESTAND_NICHT_LESBAR", "Mandantenbestand derzeit nicht lesbar.");
        }
        const bestand = gelesen && gelesen.bestand;
        const rolle = wirksameRolle(s, bestand);
        if (rollenSitzungOhneFaktor(s, rolle)) {
          await sitzungBeenden(merkmalAus(req));
          return antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
        }
        if (rolle !== "leitung" && rolle !== "kunde") {
          return fehler(403, "KEINE_BERECHTIGUNG", "Nur für Leitung oder Betreiber.");
        }
        s.__rolleEff = rolle;
        s.__eigenMandant = eigenerMandant(bestand, s);
      }
    }

    const b = await bremseFn(methode === "GET" ? "lesen" : "schreiben", k);
    if (!b.frei) return zuVielAntwort(b.wartet);

    /* ---------- 1. Übersicht (alle 13 Bereiche / 7 Zustände / Historie) ---------- */
    if (pfad === "/api/preisverwaltung/uebersicht") {
      if (methode !== "GET") return methodenFehler("GET");
      await preisCacheAusStoreLaden(store);
      const versionenMap = qaRaum ? {} : ((await store.get(PREISVERWALTUNG_VERSIONEN_KEY, { type: "json" })) || {});
      const aktivInfo = (await store.get(PREISVERWALTUNG_AKTIV_KEY, { type: "json" })) || { versionId: AKTUELLE_PREISVERSION, geplant: [] };
      const entwuerfeErg = qaRaum
        ? { ok: true, entwuerfe: [] }
        : await preisverwaltungEntwuerfeLesen(store, { sitzung: s });
      if (!entwuerfeErg.ok) {
        return fehler(entwuerfeErg.status || 503, entwuerfeErg.code || "ENTWUERFE_NICHT_LESBAR", entwuerfeErg.fehler || "Entwürfe konnten nicht geladen werden.");
      }
      const snapshotErg = await oeffentlichenSnapshotLesen(store);
      const historieRoh = (await store.get(PREISVERWALTUNG_HISTORIE_KEY, { type: "json" })) || [];
      const historieCheck = preisverwaltungHistoriePruefen(historieRoh);
      const historieSichtbar = Array.isArray(historieRoh)
        ? (qaRaum
          ? historieRoh.filter((h) => h && typeof h === "object"
            && h.raum === qaRaum
            && (!h.mandantId || (qaMandanten && qaMandanten.has(h.mandantId))))
          : historieRoh)
        : [];
      const { mandanten, nichtPruefbar } = await mandantenZusammenfassungLesen(store, s.bestand, qaRaum, qaMandanten, heute);
      const basisKataloge = {
        [AKTUELLE_PREISVERSION]: preisversion(AKTUELLE_PREISVERSION),
        [PREISVERSION_2027]: preisversion(PREISVERSION_2027),
      };

      return antwort({
        ok: true,
        heute,
        aktiveCodeVersion: AKTUELLE_PREISVERSION,
        zielVersion2027: PREISVERSION_2027,
        aktivInfo,
        zustaende: PREISVERSION_ZUSTAENDE,
        uebergaenge: PREISVERSION_UEBERGAENGE,
        overrideFelder: KUNDEN_OVERRIDE_FELDER,
        overrideDarfSicherheitUmgehen,
        basisKataloge,
        versionen: Object.values(versionenMap),
        entwuerfe: entwuerfeErg.entwuerfe,
        snapshot: snapshotErg,
        historie: historieSichtbar.slice(-100).reverse(),
        historieOk: historieCheck.ok,
        mandantenAnzahl: mandanten.length,
        mandanten: mandanten.map(({ mandant: _weg, ...rest }) => rest),
        nichtPruefbar,
        wachstumsschutzStandard: WACHSTUMSSCHUTZ_STANDARD,
        wachstumsschutzVerbote: WACHSTUMSSCHUTZ_VERBOTE,
        buchungAktiv: false,
        rechtssperren: {
          selbstbuchung: false,
          zahlungsabwicklung: false,
          mailVersand: false,
          autoAktivierung: false,
          prioritySupportAktiv: false,
          externeKiBudget: null,
        },
      });
    }

    /* ---------- 2. Neue Preisversion als Entwurf anlegen (POST) oder Entwurf bearbeiten (PUT) ---------- */
    if (pfad === "/api/preisverwaltung/versionen") {
      if (methode !== "POST" && methode !== "PUT") return methodenFehler("POST, PUT");
      if (qaRaum) return fehler(403, "QA_RAUM_VERWEIGERT", "Globale Preisversionen sind für raumgebundene QA-Betreibersitzungen gesperrt.");
      if (!frisch(s)) return neuAnmelden();
      const { daten, fehlerAntwort } = await rumpfLesen(req);
      if (fehlerAntwort) return fehlerAntwort;

      if (methode === "PUT") {
        const versionId = sauberTeil(daten.versionId ?? daten.id, "");
        if (!versionId) return fehler(422, "ID_UNGUELTIG", "Ungültige Versions-ID.");
        const aenderungsgrund = daten.aenderungsgrund !== undefined ? sauberText(daten.aenderungsgrund, 500) : undefined;
        if (aenderungsgrund === null) return fehler(422, "GRUND_UNGUELTIG", "Änderungsgrund enthält unzulässige Zeichen.");
        const erg = await preisverwaltungSerialisiert(() => preisversionEntwurfAktualisieren(store, {
          versionId,
          daten: daten.daten,
          gueltigAb: daten.gueltigAb,
          gueltigBis: daten.gueltigBis,
          aenderungsgrund,
          sitzung: s,
          jetzt,
        }));
        if (!erg.ok) return fehler(erg.status || 422, erg.code || "ENTWURF_FEHLER", erg.fehler);
        await auditFn("schreiben", k, "ok", `preisversion-entwurf-edit:${versionId.slice(0, 40)}`, { rolle: "betreiber", weg: pfad });
        return antwort({ ok: true, version: erg.version });
      }

      const versionId = sauberTeil(daten.id, "");
      if (!versionId) return fehler(422, "ID_UNGUELTIG", "Ungültige Versions-ID.");
      const aenderungsgrund = sauberText(daten.aenderungsgrund, 500);
      if (!aenderungsgrund) return fehler(422, "GRUND_FEHLT", "Änderungsgrund ist Pflicht (ohne Steuerzeichen oder spitze Klammern).");
      const basisId = typeof daten.basisVersion === "string" && Object.hasOwn(PREISVERSIONEN, daten.basisVersion)
        ? daten.basisVersion
        : AKTUELLE_PREISVERSION;
      let versionDaten;
      if (daten.daten !== undefined) {
        if (!daten.daten || typeof daten.daten !== "object" || Array.isArray(daten.daten)
          || !Array.isArray(daten.daten.tarife) || daten.daten.tarife.length === 0
          || !daten.daten.pakete || typeof daten.daten.pakete !== "object" || Array.isArray(daten.daten.pakete)) {
          return fehler(422, "DATEN_UNGUELTIG", "Preisdaten benötigen mindestens nicht-leere tarife[] und pakete{}.");
        }
        versionDaten = daten.daten;
      } else {
        versionDaten = JSON.parse(JSON.stringify(preisversion(basisId)));
      }
      const vorherigeVersion = typeof daten.vorherigeVersion === "string" ? sauberTeil(daten.vorherigeVersion, "") : AKTUELLE_PREISVERSION;
      if (!vorherigeVersion) return fehler(422, "VERSION_UNGUELTIG", "Ungültige vorherigeVersion.");

      const erg = await preisverwaltungSerialisiert(() => preisversionEntwurfErstellen(store, {
        id: versionId,
        daten: versionDaten,
        gueltigAb: daten.gueltigAb,
        gueltigBis: daten.gueltigBis ?? null,
        aenderungsgrund,
        vorherigeVersion,
        sitzung: s,
        jetzt,
      }));
      if (!erg.ok) return fehler(erg.status || 422, erg.code || "ENTWURF_FEHLER", erg.fehler);
      await auditFn("schreiben", k, "ok", `preisversion-entwurf:${versionId.slice(0, 40)}`, { rolle: "betreiber", weg: pfad });
      return antwort({ ok: true, version: erg.version }, 201);
    }

    /* ---------- 3. Statuswechsel (nicht-veröffentlichend) ---------- */
    if (pfad === "/api/preisverwaltung/versionen/status") {
      if (methode !== "POST") return methodenFehler("POST");
      if (qaRaum) return fehler(403, "QA_RAUM_VERWEIGERT", "Globale Preisversionen sind für raumgebundene QA-Betreibersitzungen gesperrt.");
      if (!frisch(s)) return neuAnmelden();
      const { daten, fehlerAntwort } = await rumpfLesen(req);
      if (fehlerAntwort) return fehlerAntwort;

      const versionId = sauberTeil(daten.versionId, "");
      if (!versionId) return fehler(422, "VERSION_FEHLT", "Ungültige versionId.");
      const grund = sauberText(daten.grund ?? "", 500);
      if (grund === null) return fehler(422, "GRUND_UNGUELTIG", "Grund enthält unzulässige Zeichen.");

      const erg = await preisverwaltungSerialisiert(() => preisversionStatusSetzen(store, {
        versionId,
        zielStatus: daten.zielStatus,
        sitzung: s,
        jetzt,
        grund,
      }));
      if (!erg.ok) return fehler(erg.status || 422, erg.code || "STATUS_FEHLER", erg.fehler);
      await auditFn("schreiben", k, "ok", `preisversion-status:${String(daten.zielStatus).slice(0, 24)}`, { rolle: "betreiber", weg: pfad });
      return antwort({ ok: true, version: erg.version });
    }

    /* ---------- 4. Auswirkungsübersicht (vor Veröffentlichung Pflicht) ---------- */
    if (pfad === "/api/preisverwaltung/versionen/auswirkung") {
      if (methode !== "POST") return methodenFehler("POST");
      const { daten, fehlerAntwort } = await rumpfLesen(req);
      if (fehlerAntwort) return fehlerAntwort;
      const hatVersionId = daten.versionId !== undefined && daten.versionId !== null && String(daten.versionId).trim() !== "";
      const versionId = hatVersionId ? sauberTeil(daten.versionId, "") : AKTUELLE_PREISVERSION;
      if (!versionId) return fehler(422, "VERSION_UNGUELTIG", "Ungültige versionId.");
      const { mandanten, nichtPruefbar } = await mandantenZusammenfassungLesen(store, s.bestand, qaRaum, qaMandanten, heute);
      try {
        const uebersicht = await auswirkungsUebersicht(store, versionId, { mandanten, stichtag: heute });
        return antwort({ ok: true, auswirkung: uebersicht, nichtPruefbar });
      } catch (e) {
        if (e instanceof Error && e.message.startsWith("Unbekannte Preisversion:")) {
          return fehler(404, "VERSION_NICHT_GEFUNDEN", "Unbekannte Preisversion.");
        }
        return fehler(503, "AUSWIRKUNG_NICHT_VERFUEGBAR", "Auswirkungsübersicht derzeit nicht verfügbar.");
      }
    }

    /* ---------- 5. Veröffentlichung (geplant / aktiv) — frisch(s) + 2FA ---------- */
    if (pfad === "/api/preisverwaltung/versionen/veroeffentlichen") {
      if (methode !== "POST") return methodenFehler("POST");
      if (qaRaum) return fehler(403, "QA_RAUM_VERWEIGERT", "Globale Preisversionen sind für raumgebundene QA-Betreibersitzungen gesperrt.");
      if (!frisch(s)) return neuAnmelden();
      const { daten, fehlerAntwort } = await rumpfLesen(req);
      if (fehlerAntwort) return fehlerAntwort;
      const versionId = sauberTeil(daten.versionId, "");
      if (!versionId) {
        return fehler(422, "VERSION_FEHLT", "versionId ist erforderlich.");
      }
      if (daten.gueltigAb !== undefined && !datumGueltig(daten.gueltigAb)) {
        return fehler(422, "DATUM_UNGUELTIG", "gueltigAb muss JJJJ-MM-TT sein.");
      }
      const fCheck = await frischerFaktor({
        store,
        k,
        sitzung: s,
        code: daten.zweifaktor,
        faktorPruefFn,
      });
      if (fCheck.antwort) return fCheck.antwort;

      const erg = await preisverwaltungSerialisiert(() => preisversionVeroeffentlichen(store, {
        versionId,
        sitzung: s,
        zweifaktorCode: daten.zweifaktor,
        k,
        jetzt,
        gueltigAb: daten.gueltigAb,
        /* Bereits oben genau einmal geprüft & verbraucht! */
        faktorPruefFn: async () => ({ aktiv: true }),
      }));
      if (!erg.ok) return fehler(erg.status || 422, erg.code || "PUBLISH_FEHLER", erg.fehler || "Veröffentlichung fehlgeschlagen.");
      await auditFn("schreiben", k, "ok", `preisversion-publish:${erg.status}:${versionId.slice(0, 40)}`, { rolle: "betreiber", weg: pfad });
      return antwort({ ok: true, status: erg.status, gueltigAb: erg.gueltigAb, version: erg.version, ...(erg.snapshot ? { snapshot: erg.snapshot } : {}) });
    }

    /* ---------- 6. Kundenspezifische Overrides (§ 25) ---------- */
    if (pfad === "/api/preisverwaltung/overrides") {
      if (methode === "GET") {
        if (!istBetreiber && !s.__eigenMandant) {
          return fehler(403, "KEIN_MANDANT", "Kein zugeordneter Mandant.");
        }
        const raum = sauberTeil(url.searchParams.get("raum"), s.bestand);
        const mandantId = sauberTeil(url.searchParams.get("mandantId"), istBetreiber ? "" : s.__eigenMandant.id);
        if (!raum || !mandantId) return fehler(422, "ANGABE_UNGUELTIG", "raum und mandantId sind erforderlich.");
        if (qaRaum && (raum !== qaRaum || (qaMandanten && !qaMandanten.has(mandantId)))) {
          return fehler(403, "RAUM_GESPERRT", "Kein Zugriff auf einen fremden Mandanten.");
        }
        const erg = await kundenOverrideLesen(store, {
          raum,
          mandantId,
          sitzung: istBetreiber
            ? { ...s, rolle: "betreiber" }
            : { ...s, rolle: s.__rolleEff, mandantId: s.__eigenMandant.id },
        });
        if (!erg.ok) return fehler(erg.status || 403, erg.code || "FORBIDDEN", erg.fehler);
        return antwort({ ok: true, raum, mandantId, vertrag: erg.vertrag, overrideDarfSicherheitUmgehen });
      }

      if (!frisch(s)) return neuAnmelden();
      const { daten, fehlerAntwort } = await rumpfLesen(req);
      if (fehlerAntwort) return fehlerAntwort;
      const raum = sauberTeil(daten.raum, s.bestand);
      const mandantId = sauberTeil(daten.mandantId, "");
      if (!raum || !mandantId) return fehler(422, "ANGABE_UNGUELTIG", "raum und mandantId sind erforderlich.");
      if (qaRaum && (raum !== qaRaum || (qaMandanten && !qaMandanten.has(mandantId)))) {
        return fehler(403, "RAUM_GESPERRT", "Kein Zugriff auf einen fremden Mandanten.");
      }
      if (!daten.override || typeof daten.override !== "object" || Array.isArray(daten.override)) {
        return fehler(422, "OVERRIDE_FEHLT", "override-Objekt ist erforderlich.");
      }
      const begr = sauberText(daten.override.begruendung ?? daten.begruendung, 500);
      if (!begr) return fehler(422, "BEGRUENDUNG_PFLICHT", "Eine Begründung (ohne Steuerzeichen oder spitze Klammern) ist Pflicht.");

      const fCheck = await frischerFaktor({
        store,
        k,
        sitzung: s,
        code: daten.zweifaktor,
        faktorPruefFn,
      });
      if (fCheck.antwort) return fCheck.antwort;

      const erg = await preisverwaltungSerialisiert(() => unterRaumsperre(raum, () => kundenOverrideSpeichern(store, {
        raum,
        mandantId,
        override: { ...daten.override, begruendung: begr },
        sitzung: s,
        jetzt,
        zweifaktorCode: daten.zweifaktor,
        k,
        faktorPruefFn: async () => ({ aktiv: true }),
      })));
      if (!erg.ok) return fehler(erg.status || 422, erg.code || "OVERRIDE_FEHLER", erg.fehler || "Override fehlgeschlagen.");
      await auditFn("schreiben", k, "ok", "kunden-override", { rolle: "betreiber", weg: pfad, mandantId });
      return antwort({ ok: true, vertrag: erg.vertrag });
    }

    /* ---------- 7. Vertrauliche Individual-Staffeln (strikt Betreiber-only, § 22) ---------- */
    if (pfad === "/api/preisverwaltung/staffeln") {
      if (qaRaum) return fehler(403, "QA_RAUM_VERWEIGERT", "Globale Individual-Staffeln sind für raumgebundene QA-Betreibersitzungen gesperrt.");
      if (methode === "GET") {
        const erg = await individualStaffelnLaden({ store, sitzung: s });
        if (!erg.ok) return fehler(erg.status || 403, erg.code || "FORBIDDEN", erg.fehler);
        const maRoh = url.searchParams.get("aktiveMitarbeiter");
        const ma = maRoh !== null && maRoh !== "" ? Number(maRoh) : null;
        const empfehlung = ma !== null && Number.isFinite(ma) && ma >= 0
          ? individualStaffelEmpfehlen(erg.staffeln, ma)
          : null;
        return antwort({ ...erg, empfehlung });
      }
      if (!frisch(s)) return neuAnmelden();
      const { daten, fehlerAntwort } = await rumpfLesen(req);
      if (fehlerAntwort) return fehlerAntwort;
      const fCheck = await frischerFaktor({
        store,
        k,
        sitzung: s,
        code: daten.zweifaktor,
        faktorPruefFn,
      });
      if (fCheck.antwort) return fCheck.antwort;
      const erg = await preisverwaltungSerialisiert(() => individualStaffelnSpeichern({
        store,
        staffeln: daten.staffeln,
        sitzung: s,
        zweifaktorCode: daten.zweifaktor,
        k,
        jetzt,
        faktorPruefFn: async () => ({ aktiv: true }),
      }));
      if (!erg.ok) return fehler(erg.status || 422, erg.code || "STAFFELN_FEHLER", erg.fehler || "Speichern fehlgeschlagen.");
      await auditFn("schreiben", k, "ok", "individual-staffeln", { rolle: "betreiber", weg: pfad });
      return antwort({ ok: true, anzahlBaender: erg.anzahlBaender, aktualisiertAm: erg.aktualisiertAm });
    }

    /* ---------- 8. Wachstumsschutz (Kunde: nur eigener Mandant; Betreiber: alle + Override) ---------- */
    if (pfad === "/api/preisverwaltung/wachstumsschutz") {
      if (methode !== "GET") return methodenFehler("GET");
      await preisCacheAusStoreLaden(store);
      const zustandPruefen = (doc) => {
        if (doc === null || doc === undefined) return { ok: true };
        if (typeof doc !== "object" || Array.isArray(doc)) {
          return { ok: false, grund: "Wachstumsschutz-Datensatz ist beschädigt (fail-closed)." };
        }
        if (doc.historie !== undefined && !Array.isArray(doc.historie)) {
          return { ok: false, grund: "Wachstumsschutz-Historie ist beschädigt (fail-closed)." };
        }
        if (doc.ueberschreitungsTage !== undefined && !Array.isArray(doc.ueberschreitungsTage)) {
          return { ok: false, grund: "Wachstumsschutz-Tage sind beschädigt (fail-closed)." };
        }
        if (doc.ausgeloesteHinweise !== undefined && !Array.isArray(doc.ausgeloesteHinweise)) {
          return { ok: false, grund: "Wachstumsschutz-Hinweise sind beschädigt (fail-closed)." };
        }
        return { ok: true };
      };
      const zustandGeaendert = (doc, neuZustand) => {
        if (!neuZustand) return false;
        const altTage = Array.isArray(doc?.ueberschreitungsTage) ? doc.ueberschreitungsTage : [];
        const altHinweise = Array.isArray(doc?.ausgeloesteHinweise) ? doc.ausgeloesteHinweise : [];
        return JSON.stringify(altTage) !== JSON.stringify(neuZustand.ueberschreitungsTage || [])
          || JSON.stringify(altHinweise) !== JSON.stringify(neuZustand.ausgeloesteHinweise || []);
      };
      const bewerteMandant = (doc, effVer, evalTarif, mz, istNeukunde) => wachstumsschutzBewerten(doc || null, {
        versionId: effVer,
        tarifId: evalTarif,
        aktiveMitarbeiter: mz.aktiveGesamt,
        stichtag: heute,
        override: doc && doc.override ? doc.override : null,
        istNeukunde: istNeukunde === true,
        antiUmgehungFlags: mz.antiUmgehungFlags || [],
      });
      const evaluierenUndPersistieren = async (raum, mandantId, effVer, evalTarif, mz, zustandDocVor, istNeukunde) => {
        const vorCheck = zustandPruefen(zustandDocVor);
        if (!vorCheck.ok) return { ok: false, status: 500, code: "HISTORIE_BESCHAEDIGT", grund: vorCheck.grund };
        const bewertungVor = bewerteMandant(zustandDocVor, effVer, evalTarif, mz, istNeukunde);
        if (!store || typeof store.setJSON !== "function" || !zustandGeaendert(zustandDocVor, bewertungVor.zustand)) {
          return { ok: true, bewertung: bewertungVor, doc: zustandDocVor || null, geschrieben: false };
        }
        const key = wachstumsschutzKey(raum, mandantId);
        return preisverwaltungSerialisiert(() => unterRaumsperre(raum, async () => {
          const aktuellRoh = await store.get(key, { type: "json" });
          const aktCheck = zustandPruefen(aktuellRoh);
          if (!aktCheck.ok) return { ok: false, status: 500, code: "HISTORIE_BESCHAEDIGT", grund: aktCheck.grund };
          const frisch = bewerteMandant(aktuellRoh, effVer, evalTarif, mz, istNeukunde);
          if (!zustandGeaendert(aktuellRoh, frisch.zustand)) {
            return { ok: true, bewertung: frisch, doc: aktuellRoh || null, geschrieben: false };
          }
          const basis = aktuellRoh && typeof aktuellRoh === "object" ? aktuellRoh : {};
          const neu = {
            ...basis,
            tarif: frisch.zustand.tarif,
            ueberschreitungsTage: frisch.zustand.ueberschreitungsTage,
            ausgeloesteHinweise: frisch.zustand.ausgeloesteHinweise,
            letzterTarifWechselAm: frisch.zustand.letzterTarifWechselAm ?? basis.letzterTarifWechselAm ?? null,
            aktualisiertAm: jetzt,
          };
          await store.setJSON(key, neu);
          return { ok: true, bewertung: frisch, doc: neu, geschrieben: true };
        }));
      };
      if (!istBetreiber) {
        const eigen = s.__eigenMandant;
        if (!eigen) return fehler(403, "KEIN_MANDANT", "Kein zugeordneter Mandant.");
        const qRaum = url.searchParams.get("raum");
        const qMandant = url.searchParams.get("mandantId");
        if ((qRaum && qRaum !== s.bestand) || (qMandant && qMandant !== eigen.id)) {
          return fehler(403, "FORBIDDEN", "Kein Zugriff auf fremde Wachstumsschutzdaten.");
        }
        let zustandDoc;
        try {
          zustandDoc = await store.get(wachstumsschutzKey(s.bestand, eigen.id), { type: "json" });
        } catch {
          return fehler(503, "WACHSTUMSSCHUTZ_NICHT_LESBAR", "Wachstumsschutzdaten derzeit nicht lesbar.");
        }
        const monat = heute.slice(0, 7);
        const mz = Array.isArray(eigen.personen) ? mitarbeiterZaehlen(eigen, heute) : { aktiveGesamt: 0 };
        const rohVer = preisversionImMonat(eigen, monat);
        const effVer = typeof rohVer === "string" && preisversionBekannt(rohVer)
          ? rohVer
          : AKTUELLE_PREISVERSION;
        const rohTarif = tarifImMonat(eigen, monat);
        const evalTarif = typeof rohTarif === "string" && preisversion(effVer).tarife.some((t) => t.id === rohTarif)
          ? rohTarif
          : "basis";
        const nkEigen = neukundenStatusBestimmen(eigen, heute);
        let erg;
        try {
          erg = await evaluierenUndPersistieren(s.bestand, eigen.id, effVer, evalTarif, mz, zustandDoc, nkEigen.istNeukunde);
        } catch {
          return fehler(503, "WACHSTUMSSCHUTZ_NICHT_GESPEICHERT", "Wachstumsschutzdaten konnten nicht fortgeschrieben werden.");
        }
        if (!erg.ok) return fehler(erg.status || 500, erg.code || "HISTORIE_BESCHAEDIGT", erg.grund);
        return antwort({
          ok: true,
          heute,
          verbote: WACHSTUMSSCHUTZ_VERBOTE,
          eintraege: [{
            raum: s.bestand,
            mandantId: eigen.id,
            name: eigen.name || eigen.id,
            tarif: evalTarif,
            preisversion: effVer,
            bewertung: erg.bewertung,
            anzeige: wachstumsschutzAnzeige(erg.bewertung),
            override: erg.doc && erg.doc.override ? erg.doc.override : null,
          }],
        });
      }

      const { mandanten, nichtPruefbar } = await mandantenZusammenfassungLesen(store, s.bestand, qaRaum, qaMandanten, heute);
      const eintraege = [];
      for (const m of mandanten) {
        let zustandDoc;
        try {
          zustandDoc = await store.get(wachstumsschutzKey(m.raum, m.id), { type: "json" });
        } catch {
          nichtPruefbar.push({ raum: m.raum, mandantId: m.id, grund: "Wachstumsschutzdaten derzeit nicht lesbar." });
          continue;
        }
        const monat = heute.slice(0, 7);
        const mz = Array.isArray(m.mandant.personen) ? mitarbeiterZaehlen(m.mandant, heute) : { aktiveGesamt: 0 };
        const rohVer = preisversionImMonat(m.mandant, monat);
        const effVer = typeof rohVer === "string" && preisversionBekannt(rohVer) ? rohVer : AKTUELLE_PREISVERSION;
        const rohTarif = tarifImMonat(m.mandant, monat);
        const evalTarif = typeof rohTarif === "string" && preisversion(effVer).tarife.some((t) => t.id === rohTarif)
          ? rohTarif
          : "basis";
        const nk = m.neukundenStatus || neukundenStatusBestimmen(m.mandant, heute);
        let erg;
        try {
          erg = await evaluierenUndPersistieren(m.raum, m.id, effVer, evalTarif, mz, zustandDoc, nk.istNeukunde);
        } catch {
          nichtPruefbar.push({ raum: m.raum, mandantId: m.id, grund: "Wachstumsschutzdaten konnten nicht fortgeschrieben werden." });
          continue;
        }
        if (!erg.ok) {
          nichtPruefbar.push({ raum: m.raum, mandantId: m.id, grund: erg.grund });
          continue;
        }
        eintraege.push({
          raum: m.raum,
          mandantId: m.id,
          name: m.name,
          tarif: evalTarif,
          preisversion: effVer,
          istNeukunde: nk.istNeukunde,
          neukundenStatus: nk,
          bewertung: erg.bewertung,
          anzeige: wachstumsschutzAnzeige(erg.bewertung),
          override: erg.doc && erg.doc.override ? erg.doc.override : null,
          begruendung: erg.doc && typeof erg.doc.begruendung === "string" ? erg.doc.begruendung : "",
        });
      }
      return antwort({ ok: true, heute, standard: WACHSTUMSSCHUTZ_STANDARD, verbote: WACHSTUMSSCHUTZ_VERBOTE, eintraege, nichtPruefbar });
    }

    if (pfad === "/api/preisverwaltung/wachstumsschutz/override") {
      if (methode !== "POST") return methodenFehler("POST");
      if (!frisch(s)) return neuAnmelden();
      const { daten, fehlerAntwort } = await rumpfLesen(req);
      if (fehlerAntwort) return fehlerAntwort;
      const raum = sauberTeil(daten.raum, s.bestand);
      const mandantId = sauberTeil(daten.mandantId, "");
      if (!raum || !mandantId) return fehler(422, "ANGABE_UNGUELTIG", "raum und mandantId sind erforderlich.");
      if (qaRaum && (raum !== qaRaum || (qaMandanten && !qaMandanten.has(mandantId)))) {
        return fehler(403, "RAUM_GESPERRT", "Kein Zugriff auf einen fremden Mandanten.");
      }
      const begr = sauberText(daten.begruendung, 500);
      if (!begr) return fehler(422, "BEGRUENDUNG_PFLICHT", "Begründung ist Pflicht.");
      const hatOverride = daten.override !== undefined;
      const hatNeukunde = daten.istNeukunde !== undefined;
      if (hatNeukunde && typeof daten.istNeukunde !== "boolean") {
        return fehler(422, "NEUKUNDE_UNGUELTIG", "istNeukunde muss ein Wahrheitswert (boolean) sein.");
      }
      if (!hatOverride && !hatNeukunde) {
        return fehler(422, "OVERRIDE_UNGUELTIG", "override oder istNeukunde ist erforderlich.");
      }
      const ovPr = hatOverride ? wachstumsschutzOverridePruefen(daten.override) : null;
      if (ovPr && !ovPr.ok) return fehler(422, "OVERRIDE_UNGUELTIG", ovPr.grund);

      const fCheck = await frischerFaktor({
        store,
        k,
        sitzung: s,
        code: daten.zweifaktor,
        faktorPruefFn,
      });
      if (fCheck.antwort) return fCheck.antwort;

      const akteur = betreiberAkteurHash(s);
      return await preisverwaltungSerialisiert(() => unterRaumsperre(raum, async () => {
        const wsKey = hatOverride && ovPr ? wachstumsschutzKey(raum, mandantId) : null;
        let bisherRoh = null;
        let bisher = {};
        if (wsKey) {
          bisherRoh = await store.get(wsKey, { type: "json" });
          if (bisherRoh !== null && bisherRoh !== undefined
            && (typeof bisherRoh !== "object" || Array.isArray(bisherRoh)
              || (bisherRoh.historie !== undefined && !Array.isArray(bisherRoh.historie)))) {
            return fehler(500, "HISTORIE_BESCHAEDIGT", "Wachstumsschutz-Historie ist beschädigt (fail-closed).");
          }
          bisher = bisherRoh || {};
        }
        if (hatNeukunde) {
          const vorpruefung = await bestandLesenStreng(store, raum);
          if (!vorpruefung || !vorpruefung.bestand || !Array.isArray(vorpruefung.bestand.mandanten)) {
            return fehler(404, "RAUM_NICHT_GEFUNDEN", "Mandantenraum nicht gefunden.");
          }
          if (!vorpruefung.bestand.mandanten.some((m) => m && typeof m === "object" && m.id === mandantId)) {
            return fehler(404, "MANDANT_NICHT_GEFUNDEN", "Mandant nicht gefunden.");
          }
        }
        let overrideGespeichert = null;
        let wsGeschrieben = false;
        const overrideZurueckrollen = async () => {
          if (!wsGeschrieben) return true;
          try {
            if (bisherRoh === null || bisherRoh === undefined) await store.delete(wsKey);
            else await store.setJSON(wsKey, bisherRoh);
            return true;
          } catch {
            await auditFn("schreiben", k, "fehler", "wachstumsschutz-override-rollback-fehler",
              { rolle: "betreiber", weg: pfad, mandantId }).catch(() => {});
            return false;
          }
        };
        if (wsKey && ovPr) {
          const bisherHistorie = Array.isArray(bisher.historie) ? bisher.historie : [];
          const neu = {
            ...bisher,
            override: ovPr.override,
            begruendung: begr,
            aktualisiertAm: jetzt,
            aktualisiertVon: akteur,
            historie: [
              ...bisherHistorie,
              { zeit: jetzt, akteur, begruendung: begr, override: ovPr.override },
            ].slice(-100),
          };
          try {
            await store.setJSON(wsKey, neu);
            wsGeschrieben = true;
          } catch {
            return fehler(503, "WACHSTUMSSCHUTZ_NICHT_GESPEICHERT", "Wachstumsschutz-Override konnte nicht gespeichert werden.");
          }
          overrideGespeichert = neu.override;
        }
        let neukundeRes = null;
        if (hatNeukunde) {
          try {
            neukundeRes = await mandantNeukundeSetzen(store, {
              raum,
              mandantId,
              istNeukunde: daten.istNeukunde,
              begruendung: begr,
              sitzung: s,
              jetzt,
              stichtag: heute,
              zweifaktorCode: daten.zweifaktor,
              k,
              /* Bereits oben genau einmal geprüft & verbraucht! */
              faktorPruefFn: async () => ({ aktiv: true }),
            });
          } catch (err) {
            const rbOk = await overrideZurueckrollen();
            if (!rbOk) {
              return fehler(
                500,
                "ROLLBACK_FEHLGESCHLAGEN",
                "istNeukunde konnte nicht gespeichert werden und der Wachstumsschutz-Override konnte nicht zurückgerollt werden.",
              );
            }
            throw err;
          }
          if (!neukundeRes.ok) {
            const rbOk = await overrideZurueckrollen();
            if (!rbOk) {
              return fehler(
                500,
                "ROLLBACK_FEHLGESCHLAGEN",
                "istNeukunde konnte nicht gespeichert werden und der Wachstumsschutz-Override konnte nicht zurückgerollt werden.",
              );
            }
            return fehler(neukundeRes.status || 422, neukundeRes.code || "NEUKUNDE_FEHLER", neukundeRes.fehler);
          }
        }
        await auditFn("schreiben", k, "ok", hatNeukunde && !hatOverride ? "mandant-neukunde" : "wachstumsschutz-override",
          { rolle: "betreiber", weg: pfad, mandantId });
        return antwort({
          ok: true,
          raum,
          mandantId,
          ...(overrideGespeichert !== null ? { override: overrideGespeichert } : {}),
          ...(neukundeRes ? { istNeukunde: neukundeRes.istNeukunde, neukundenStatus: neukundeRes.neukundenStatus } : {}),
          begruendung: begr,
          aktualisiertAm: jetzt,
        });
      }));
    }

    return fehler(404, "NICHT_GEFUNDEN", "Gibt es nicht.");
  } catch {
    return fehler(500, "SERVERFEHLER", "Anfrage konnte nicht verarbeitet werden.");
  }
}

export default (req) => preisverwaltungBehandeln(req);

export const config = {
  path: [
    "/api/preisverwaltung/snapshot",
    "/api/preisverwaltung/uebersicht",
    "/api/preisverwaltung/versionen",
    "/api/preisverwaltung/versionen/status",
    "/api/preisverwaltung/versionen/auswirkung",
    "/api/preisverwaltung/versionen/veroeffentlichen",
    "/api/preisverwaltung/overrides",
    "/api/preisverwaltung/staffeln",
    "/api/preisverwaltung/wachstumsschutz",
    "/api/preisverwaltung/wachstumsschutz/override",
  ],
  rumpfMax: RUMPF_MAX_BYTES,
  lesegrenze: true,
};
