import { getStore } from "../lib/ablage.mjs";
import { bremse, kennung, kennungPerson, herkunftErlaubt, zuVielAntwort, protokoll } from "../lib/schutz.mjs";
import { bestandLesen, bestandLesenStreng, bestandSchreiben, voruebergehend } from "../lib/bestand.mjs";
import { unterRaumsperre } from "../lib/raumsperre.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { sitzungsRaumTor } from "../lib/loeschbuch.mjs";
import { darf, wirksameRolle, sitzungsRolleBekannt, eigenerMandant, eigeneEinheit } from "../lib/rechte.mjs";
import { BR_MINDESTGRUPPE, SICHTFENSTER, schichtKontext, umfangVon, umfangImZeitraum } from "../lib/sicht.mjs";
import { kleingruppeK } from "../lib/kleingruppe.mjs";
import { betriebMitEinsatz } from "../lib/einsatz-ueberlagerung.mjs";
import { addDays } from "../lib/regelwerk.mjs";
import { rollenSitzungOhneFaktor } from "../lib/betreiber-zweifaktor.mjs";
import { sitzungBeenden, merkmalAus } from "../lib/sitzungen.mjs";
import { BRANCHENMODULE } from "../lib/branchenmodule.mjs";
import { betriebstag } from "../lib/betriebszeit.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import {
  WECHSELSCHICHT_GRENZEN,
  WECHSELSCHICHT_STANDARD_PERIODE,
  echterWechselschichtTag,
  wechselPlanEintrag,
  wechselschichtAktiv,
  wechselschichtZusammen,
  wechselschichtBefunde,
} from "../lib/modul-wechselschicht.mjs";

/* ==========================================================================
   HTTP-HANDLER: WECHSELSCHICHT (W-BP-WECHSEL, BE-12 P0.2)

     GET  /api/wechselschicht[?tag=JJJJ-MM-TT&periodeTage=28]
     POST /api/wechselschicht  { wechselgruppen?, wechselPlan?, tag?, periodeTage?, erwarteterStand? }

   Schutz:
     - Sitzung + sitzungsRaumTor + 2FA-Prüfung (fail-closed 401/503)
     - Wirksame Rolle (GET: leitung, planer, subplaner, betriebsrat;
       POST: ausschließlich leitung, planer; nie demo/fremd/betreiber/kunde/mitarbeiter)
     - Mandantenbindung aus Sitzung (fremde mandantId → 404)
     - wechselschichtAktiv fail-closed → 404
     - CSRF/Origin-Prüfung auf POST → 403
     - Strenge Feld- und Fachprüfung → 422
     - Keine PII, Stacktraces oder Dateipfade in Fehlerantworten
   ========================================================================== */

const PFAD = "/api/wechselschicht";
const RUMPF_MAX = 256 * 1024;
const LESE_ROLLEN = new Set(["leitung", "planer", "subplaner", "betriebsrat"]);
const SCHREIB_ROLLEN = new Set(["leitung", "planer"]);
const ERLAUBTE_POST_FELDER = new Set(["wechselgruppen", "wechselPlan", "tag", "periodeTage", "erwarteterStand"]);
const FREMD = (s) => s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true;

const store = () => getStore({ name: "centric", consistency: "strong" });
const hat = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/** @param {any} d @param {number} [status] @param {Record<string, string>} [extraKopf] */
const antwort = (d, status = 200, extraKopf = {}) => new Response(JSON.stringify(d), {
  status,
  headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    ...extraKopf,
  },
});

const parsePeriode = (roh) => {
  if (roh === null || roh === undefined || roh === "") return { ok: true, wert: WECHSELSCHICHT_STANDARD_PERIODE };
  const n = typeof roh === "number" ? roh : Number(roh);
  if (!Number.isInteger(n) || n < WECHSELSCHICHT_GRENZEN.periodeTageMin || n > WECHSELSCHICHT_GRENZEN.periodeTageMax) {
    return { ok: false, fehler: `Periode muss eine ganze Zahl zwischen ${WECHSELSCHICHT_GRENZEN.periodeTageMin} und ${WECHSELSCHICHT_GRENZEN.periodeTageMax} Tagen sein.` };
  }
  return { ok: true, wert: n };
};

const parseErwarteterStand = (roh) => {
  if (roh === undefined || roh === null) return { ok: true, wert: null };
  if (typeof roh === "number") {
    return Number.isInteger(roh) && roh >= 0 ? { ok: true, wert: String(roh) } : { ok: false, wert: null };
  }
  if (typeof roh === "string" && /^(?:\d+|alt)$/.test(roh)) {
    return { ok: true, wert: roh };
  }
  return { ok: false, wert: null };
};

const BR_GRUPPE_ID = "__br_grp__";
const BR_GRUPPE_NAME = "__BR_GRUPPE__";

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

const personInaktivAm = (p, d) => {
  if (!p) return false;
  if (typeof p.eintritt === "string" && p.eintritt && d < p.eintritt) return true;
  if (typeof p.austritt === "string" && p.austritt && d > p.austritt) return true;
  return p.status === "gesperrt" || p.status === "archiviert" || p.status === "inaktiv";
};

/**
 * Filtert `wechselPlan` für `subplaner` tagesgenau über `umfangImZeitraum`, `SICHTFENSTER`
 * und `betriebMitEinsatz` (analog `SCHICHT.wechselPlan` in `server/lib/sicht.mjs`, WP-43).
 */
function wechselPlanFuerSubplaner(mandant, sitzung, wechselPlanRoh, heute) {
  const mEinsatz = betriebMitEinsatz(mandant);
  const personenListe = (Array.isArray(mEinsatz && mEinsatz.personen) ? mEinsatz.personen : []).filter(istObjekt);
  const ich = personenListe.find((p) => String(p.id) === String(sitzung.person));
  const basisCtx = schichtKontext(mEinsatz, sitzung, eigeneEinheit(mEinsatz, ich), heute, SICHTFENSTER);
  const svCtx = {
    ...basisCtx,
    betrieb: mEinsatz,
    umfang: new Map(personenListe.map((p) => [String(p.id), umfangVon(p, basisCtx)])),
    personen: new Map(personenListe.map((p) => [String(p.id), p])),
  };
  /** @type {Record<string, any>} */
  const out = {};
  for (const [k, v] of Object.entries(wechselPlanRoh)) {
    const sep = k.indexOf("|");
    if (sep < 1 || k.lastIndexOf("|") !== sep) continue;
    const pid = k.slice(0, sep);
    const d = k.slice(sep + 1);
    if (!echterWechselschichtTag(d)) continue;
    const u = umfangImZeitraum(svCtx, pid, d, d);
    if (u === "eigen" || u === "bereich") out[k] = v;
  }
  return out;
}

/**
 * Kleingruppengeschützter Zählwert (`k >= 5`, `BR_MINDESTGRUPPE` / `kleingruppeK`) für `betriebsrat`:
 * unterhalb von `mindest` Einträgen ODER unterhalb von `mindest` unterschiedlichen aktiven Personen → `null`.
 */
function zuordnungenAnzahlFuerBr(mandant, wechselPlanRoh, mindest) {
  const eintraege = Object.entries(wechselPlanRoh);
  if (eintraege.length < mindest) return null;
  const personenMap = new Map(
    (Array.isArray(mandant && mandant.personen) ? mandant.personen : [])
      .filter(istObjekt)
      .map((p) => [String(p.id), p]),
  );
  const personenImPlan = new Set();
  for (const [k, v] of eintraege) {
    const sep = k.lastIndexOf("|");
    if (sep < 1) continue;
    const pid = k.slice(0, sep);
    const d = k.slice(sep + 1);
    if (!echterWechselschichtTag(d) || !wechselPlanEintrag(v)) continue;
    const p = personenMap.get(pid);
    if (personenMap.size && !p) continue;
    if (personInaktivAm(p, d)) continue;
    personenImPlan.add(pid);
  }
  return personenImPlan.size >= mindest ? eintraege.length : null;
}

/**
 * Erzeugt datensparsame Befunde für `betriebsrat`:
 *   - niemals Sachfeld-Gruppennamen oder Gruppen-IDs im Ausgabetext,
 *   - Gruppen-Unterdeckung (`WECHSEL-GRUPPE-01`) nur, wenn sowohl `ist >= mindest`
 *     als auch `soll - ist >= mindest` (keine `< k=5` Ist- oder Unterdeckungszahlen),
 *   - Wochenendverteilung (`WECHSEL-GRUPPE-01`) nur bei `>= mindest` Personen in der Periode.
 */
function wechselschichtBefundeFuerBr(mandant, tag, { periodeTage, module, mindest }) {
  const gruppen = Array.isArray(mandant && mandant.wechselgruppen) ? mandant.wechselgruppen.filter(istObjekt) : [];
  if (!gruppen.length) return [];
  const plan = istObjekt(mandant && mandant.wechselPlan) ? mandant.wechselPlan : {};
  const personenMap = new Map(
    (Array.isArray(mandant && mandant.personen) ? mandant.personen : [])
      .filter(istObjekt)
      .map((p) => [String(p.id), p]),
  );
  const periodeEnde = addDays(tag, periodeTage - 1);

  /** @type {Map<string, Set<string>>} */
  const besetztAmTag = new Map();
  /** @type {Map<string, Set<string>>} */
  const personenInPeriode = new Map();
  /** @type {Map<string, Array<[string, { gruppe: string, phase: number }]>>} */
  const eintraegeJeGruppe = new Map();

  for (const [k, v] of Object.entries(plan)) {
    const sep = k.lastIndexOf("|");
    if (sep < 1) continue;
    const pid = k.slice(0, sep);
    const d = k.slice(sep + 1);
    if (!echterWechselschichtTag(d)) continue;
    const e = wechselPlanEintrag(v);
    if (!e) continue;
    const p = personenMap.get(pid);
    if (personenMap.size && !p) continue;
    if (personInaktivAm(p, d)) continue;

    if (d === tag) {
      let s = besetztAmTag.get(e.gruppe);
      if (!s) { s = new Set(); besetztAmTag.set(e.gruppe, s); }
      s.add(pid);
    }
    if (d >= tag && d <= periodeEnde) {
      let sp = personenInPeriode.get(e.gruppe);
      if (!sp) { sp = new Set(); personenInPeriode.set(e.gruppe, sp); }
      sp.add(pid);
    }
    let liste = eintraegeJeGruppe.get(e.gruppe);
    if (!liste) { liste = []; eintraegeJeGruppe.set(e.gruppe, liste); }
    liste.push([k, { gruppe: BR_GRUPPE_ID, phase: e.phase }]);
  }

  const befunde = [];
  for (const g of gruppen) {
    const istAmTag = (besetztAmTag.get(g.id) || new Set()).size;
    const persPeriode = (personenInPeriode.get(g.id) || new Set()).size;
    const soll = Number.isInteger(g.sollGruppenstaerke) ? g.sollGruppenstaerke : 0;
    const unterdeckung = Math.max(0, soll - istAmTag);
    const unterdeckungErlaubt = istAmTag >= mindest && unterdeckung >= mindest;
    const wochenendeErlaubt = persPeriode >= mindest;

    const anonGruppe = {
      ...g,
      id: BR_GRUPPE_ID,
      name: BR_GRUPPE_NAME,
      ...(wochenendeErlaubt ? {} : { zielWochenendquote: null }),
    };
    const anonMandant = {
      ...mandant,
      wechselgruppen: [anonGruppe],
      wechselPlan: Object.fromEntries(eintraegeJeGruppe.get(g.id) || []),
    };
    const roh = wechselschichtBefunde(anonMandant, tag, { periodeTage, module });
    for (const b of roh) {
      if (!unterdeckungErlaubt && b.regelId === "WECHSEL-GRUPPE-01" && typeof b.text === "string" && b.text.includes("(Unterdeckung)")) {
        continue;
      }
      const text = String(b.text || "")
        .replaceAll(`Wechselgruppe ${BR_GRUPPE_NAME} am `, "Wechselgruppe am ")
        .replaceAll(`Wechselgruppe ${BR_GRUPPE_NAME}:`, "Wechselgruppe:");
      befunde.push({ ...b, text });
    }
  }
  return befunde;
}

export default (req) => wechselschichtBehandeln(req);

/**
 * @param {Request} req
 * @param {{ module?: readonly any[] }} [opt]
 */
export async function wechselschichtBehandeln(req, opt = {}) {
  const url = new URL(req.url);
  if (url.pathname !== PFAD) return antwort({ fehler: "Unbekannter Pfad." }, 404);
  if (req.method !== "GET" && req.method !== "POST") {
    return antwort({ fehler: "Methode nicht erlaubt." }, 405, { allow: "GET, POST" });
  }
  if (req.method === "POST" && !herkunftErlaubt(req)) {
    return antwort({ fehler: "Diese Anfrage kommt nicht von der Anwendung." }, 403);
  }

  const module = opt.module === undefined ? BRANCHENMODULE : opt.module;

  try {
    const s = (await arbeitssitzungLesen(req, { store: store() })).sitzung;
    if (!s) return antwort({ fehler: "Nicht angemeldet." }, 401);
    const tor = await sitzungsRaumTor(store(), s);
    if (tor) return tor;
    if (s.rolle === "betreiber" || !sitzungsRolleBekannt(s.rolle) || FREMD(s)) {
      return antwort({ fehler: "Keine Berechtigung." }, 403);
    }
    if (typeof s.person !== "string" && typeof s.person !== "number") {
      return antwort({ fehler: "Keine Berechtigung." }, 403);
    }

    const gelesen = await bestandLesen(store(), s.bestand);
    const bestand = gelesen && gelesen.bestand;
    const rolleWirksam = wirksameRolle(s, bestand);
    if (rollenSitzungOhneFaktor(s, rolleWirksam)) {
      await sitzungBeenden(merkmalAus(req));
      return antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
    }

    if (req.method === "GET") {
      if (!LESE_ROLLEN.has(rolleWirksam)) return antwort({ fehler: "Keine Berechtigung." }, 403);
    } else {
      if (!SCHREIB_ROLLEN.has(rolleWirksam)) return antwort({ fehler: "Keine Berechtigung." }, 403);
    }

    const mandant = eigenerMandant(bestand, s);
    if (!mandant) return antwort({ fehler: "Gibt es nicht." }, 404);

    const queryMandant = url.searchParams.get("mandantId");
    if (queryMandant !== null && String(queryMandant) !== String(mandant.id)) {
      return antwort({ fehler: "Gibt es nicht." }, 404);
    }

    if (!wechselschichtAktiv(mandant, module)) {
      return antwort({ fehler: "Gibt es nicht." }, 404);
    }

    const bz = await bremse(req.method === "POST" ? "schreiben" : "lesen", kennungPerson(s));
    if (!bz.frei) return zuVielAntwort(bz.wartet);

    if (req.method === "GET") {
      const heute = typeof opt.heute === "string" && echterWechselschichtTag(opt.heute)
        ? opt.heute
        : betriebstag(new Date());
      const tagParam = url.searchParams.get("tag");
      const tag = tagParam === null || tagParam === "" ? heute : tagParam;
      if (!echterWechselschichtTag(tag)) {
        return antwort({ fehler: "Ungültiger Stichtag (JJJJ-MM-TT).", code: "TAG_UNGUELTIG" }, 422);
      }
      const pErg = parsePeriode(url.searchParams.get("periodeTage"));
      if (!pErg.ok) return antwort({ fehler: pErg.fehler, code: "PERIODE_UNGUELTIG" }, 422);
      const istBr = rolleWirksam === "betriebsrat";
      const istSv = rolleWirksam === "subplaner";
      const mindest = Math.max(BR_MINDESTGRUPPE, kleingruppeK(mandant));
      const wechselgruppen = istBr || istSv
        ? []
        : (Array.isArray(mandant.wechselgruppen) ? mandant.wechselgruppen : []);
      const wechselPlanRoh = mandant.wechselPlan && typeof mandant.wechselPlan === "object" && !Array.isArray(mandant.wechselPlan)
        ? mandant.wechselPlan
        : {};
      const wechselPlan = istBr
        ? {}
        : istSv
          ? wechselPlanFuerSubplaner(mandant, s, wechselPlanRoh, heute)
          : wechselPlanRoh;
      const zuordnungenAnzahl = istBr
        ? zuordnungenAnzahlFuerBr(mandant, wechselPlanRoh, mindest)
        : istSv
          ? Object.keys(wechselPlan).length
          : Object.keys(wechselPlanRoh).length;
      const befunde = istSv
        ? []
        : istBr
          ? wechselschichtBefundeFuerBr(mandant, tag, { periodeTage: pErg.wert, module, mindest })
          : wechselschichtBefunde(mandant, tag, { periodeTage: pErg.wert, module });
      return antwort({
        ok: true,
        modul: "wechselschicht",
        stand: gelesen.stand,
        tag,
        periodeTage: pErg.wert,
        wechselgruppen,
        wechselPlan,
        zuordnungenAnzahl,
        befunde,
        schreibrecht: SCHREIB_ROLLEN.has(rolleWirksam),
      }, 200);
    }

    /* POST: validieren, unter Raumsperre frisch lesen und schreiben. */
    const laenge = Number(req.headers.get("content-length") || 0);
    if (Number.isFinite(laenge) && laenge > RUMPF_MAX) return antwort({ fehler: "Anfrage zu groß." }, 413);
    const roh = await req.text();
    if (Buffer.byteLength(roh, "utf8") > RUMPF_MAX) return antwort({ fehler: "Anfrage zu groß." }, 413);

    /** @type {any} */
    let rumpf;
    try {
      rumpf = JSON.parse(roh);
    } catch {
      return antwort({ fehler: "Ungültiges JSON." }, 400);
    }
    if (!rumpf || typeof rumpf !== "object" || Array.isArray(rumpf)) {
      return antwort({ fehler: "Ungültige Eingabedaten." }, 400);
    }
    if (zuTief(rumpf)) return antwort(zuTiefRumpf(), 400);

    if (hat(rumpf, "mandantId") || hat(rumpf, "raum") || hat(rumpf, "bestand")) {
      return antwort({ fehler: "Gibt es nicht." }, 404);
    }
    if (Object.keys(rumpf).some((k) => !ERLAUBTE_POST_FELDER.has(k))) {
      return antwort({ fehler: "Unbekanntes Feld in der Anfrage.", code: "UNBEKANNTES_FELD" }, 422);
    }
    if (!hat(rumpf, "wechselgruppen") && !hat(rumpf, "wechselPlan")) {
      return antwort({ fehler: "Es fehlen wechselgruppen oder wechselPlan.", code: "LEERE_AENDERUNG" }, 422);
    }
    const tag = hat(rumpf, "tag") && rumpf.tag !== undefined && rumpf.tag !== null
      ? rumpf.tag
      : betriebstag(new Date());
    if (typeof tag !== "string" || !echterWechselschichtTag(tag)) {
      return antwort({ fehler: "Ungültiger Stichtag (JJJJ-MM-TT).", code: "TAG_UNGUELTIG" }, 422);
    }
    const pErg = parsePeriode(hat(rumpf, "periodeTage") ? rumpf.periodeTage : undefined);
    if (!pErg.ok) return antwort({ fehler: pErg.fehler, code: "PERIODE_UNGUELTIG" }, 422);
    const standErg = parseErwarteterStand(hat(rumpf, "erwarteterStand") ? rumpf.erwarteterStand : undefined);
    if (!standErg.ok) {
      return antwort({ fehler: "Ungültiger Erwartungsstand.", code: "STAND_UNGUELTIG" }, 422);
    }

    return await unterRaumsperre(s.bestand, async () => {
      const frisch = await bestandLesenStreng(store(), s.bestand);
      const bestandFrisch = frisch && frisch.bestand;
      const rolleFrisch = wirksameRolle(s, bestandFrisch);
      if (rollenSitzungOhneFaktor(s, rolleFrisch)) {
        await sitzungBeenden(merkmalAus(req));
        return antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
      }
      if (!SCHREIB_ROLLEN.has(rolleFrisch)) return antwort({ fehler: "Keine Berechtigung." }, 403);
      const mFrisch = eigenerMandant(bestandFrisch, s);
      if (!mFrisch) return antwort({ fehler: "Gibt es nicht." }, 404);
      if (!wechselschichtAktiv(mFrisch, module)) return antwort({ fehler: "Gibt es nicht." }, 404);
      if (standErg.wert !== null && String(frisch.stand) !== standErg.wert) {
        return antwort({ fehler: "Speicherkonflikt. Bitte neu laden.", code: "KONFLIKT" }, 409);
      }

      const mIdx = Array.isArray(bestandFrisch.mandanten)
        ? bestandFrisch.mandanten.findIndex((x) => x && x.id === mFrisch.id)
        : -1;
      if (mIdx < 0) return antwort({ fehler: "Gibt es nicht." }, 404);

      const neuM = {
        ...mFrisch,
        ...(hat(rumpf, "wechselgruppen") ? { wechselgruppen: rumpf.wechselgruppen } : {}),
        ...(hat(rumpf, "wechselPlan") ? { wechselPlan: rumpf.wechselPlan } : {}),
      };

      const erg = wechselschichtZusammen(
        mFrisch,
        neuM,
        {
          rolle: rolleFrisch,
          darfOrgEdit: darf(rolleFrisch, "org.edit"),
          darfPlanEditAll: darf(rolleFrisch, "org.edit") || darf(rolleFrisch, "plan.edit.all"),
          demo: s.demo === true,
        },
        { waisen: true, bekannt: true, module, pruefeModul: true },
      );
      if (!erg.ok) {
        return antwort({ fehler: erg.grund, code: erg.code }, erg.status || 422);
      }

      const mandantenNeu = bestandFrisch.mandanten.slice();
      mandantenNeu[mIdx] = neuM;
      const bestandNeu = { ...bestandFrisch, mandanten: mandantenNeu };
      const schreibOpt = {
        durch: rolleFrisch,
        ...(frisch.stand !== undefined && frisch.stand !== null && frisch.stand !== ""
          ? { erwarteterStand: frisch.stand }
          : {}),
      };
      const gespeichert = await bestandSchreiben(store(), s.bestand, bestandNeu, schreibOpt);
      if (!gespeichert || !gespeichert.ok) {
        return antwort({ fehler: "Speicherkonflikt. Bitte neu laden.", code: "KONFLIKT" }, 409);
      }

      const wechselgruppen = Array.isArray(neuM.wechselgruppen) ? neuM.wechselgruppen : [];
      const wechselPlan = neuM.wechselPlan && typeof neuM.wechselPlan === "object" && !Array.isArray(neuM.wechselPlan)
        ? neuM.wechselPlan
        : {};
      await protokoll(
        "schreiben",
        kennung(req, s),
        "wechselschicht",
        `Gruppen: ${wechselgruppen.length}, Zuordnungen: ${Object.keys(wechselPlan).length}`,
        { rolle: rolleFrisch, person: s.person, mandantId: mFrisch.id },
      ).catch(() => {});

      const befunde = wechselschichtBefunde(neuM, tag, { periodeTage: pErg.wert, module });
      return antwort({
        ok: true,
        modul: "wechselschicht",
        stand: gespeichert.stand,
        tag,
        periodeTage: pErg.wert,
        wechselgruppen,
        wechselPlan,
        zuordnungenAnzahl: Object.keys(wechselPlan).length,
        befunde,
        schreibrecht: true,
      }, 200);
    });
  } catch (e) {
    if (voruebergehend(e)) {
      return antwort({ fehler: "Gerade nicht verfügbar.", text: "Bitte in einigen Sekunden noch einmal versuchen." }, 503);
    }
    await protokoll("fehler", kennungPerson(null), "wechselschicht", "Fehler im Wechselschicht-Endpunkt").catch(() => {});
    return antwort({ fehler: "Serverfehler." }, 500);
  }
}

export const config = {
  path: "/api/wechselschicht",
  rumpfMax: RUMPF_MAX,
  lesegrenze: true,
};
