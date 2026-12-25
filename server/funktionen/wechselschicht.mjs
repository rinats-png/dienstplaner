import { getStore } from "../lib/ablage.mjs";
import { bremse, kennung, kennungPerson, herkunftErlaubt, zuVielAntwort, protokoll } from "../lib/schutz.mjs";
import { bestandLesen, bestandLesenStreng, bestandSchreiben, voruebergehend } from "../lib/bestand.mjs";
import { unterRaumsperre } from "../lib/raumsperre.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { sitzungsRaumTor } from "../lib/loeschbuch.mjs";
import { darf, wirksameRolle, sitzungsRolleBekannt, eigenerMandant, imEigenenBereich } from "../lib/rechte.mjs";
import { rollenSitzungOhneFaktor } from "../lib/betreiber-zweifaktor.mjs";
import { sitzungBeenden, merkmalAus } from "../lib/sitzungen.mjs";
import { BRANCHENMODULE } from "../lib/branchenmodule.mjs";
import { betriebstag } from "../lib/betriebszeit.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import {
  WECHSELSCHICHT_GRENZEN,
  WECHSELSCHICHT_STANDARD_PERIODE,
  echterWechselschichtTag,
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
const FREMD = (s) => s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true;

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
      const tagParam = url.searchParams.get("tag");
      const tag = tagParam === null || tagParam === "" ? betriebstag(new Date()) : tagParam;
      if (!echterWechselschichtTag(tag)) {
        return antwort({ fehler: "Ungültiger Stichtag (JJJJ-MM-TT).", code: "TAG_UNGUELTIG" }, 422);
      }
      const pErg = parsePeriode(url.searchParams.get("periodeTage"));
      if (!pErg.ok) return antwort({ fehler: pErg.fehler, code: "PERIODE_UNGUELTIG" }, 422);
      const istBr = rolleWirksam === "betriebsrat";
      const istSv = rolleWirksam === "subplaner";
      const wechselgruppen = istBr
        ? []
        : (Array.isArray(mandant.wechselgruppen) ? mandant.wechselgruppen : []);
      const wechselPlanRoh = mandant.wechselPlan && typeof mandant.wechselPlan === "object" && !Array.isArray(mandant.wechselPlan)
        ? mandant.wechselPlan
        : {};
      const wechselPlan = istBr
        ? {}
        : istSv
          ? Object.fromEntries(Object.entries(wechselPlanRoh).filter(([k]) => {
            const sep = k.lastIndexOf("|");
            if (sep < 1) return false;
            const pid = k.slice(0, sep);
            return String(pid) === String(s.person) || imEigenenBereich(mandant, s.person, pid);
          }))
          : wechselPlanRoh;
      const befunde = wechselschichtBefunde(mandant, tag, { periodeTage: pErg.wert, module });
      return antwort({
        ok: true,
        modul: "wechselschicht",
        stand: gelesen.stand,
        tag,
        periodeTage: pErg.wert,
        wechselgruppen,
        wechselPlan,
        zuordnungenAnzahl: istSv ? Object.keys(wechselPlan).length : Object.keys(wechselPlanRoh).length,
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
