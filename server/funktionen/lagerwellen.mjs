/* ==========================================================================
   LAGERWELLEN — HTTP-Handler (`GET /api/lagerwellen`, `POST /api/lagerwellen`)

   Sicherheit & Fail-Closed:
     - Ohne gültige Sitzung → 401.
     - Demo-/Sicherungs-/Intelligence-/Platzhalter-Zugänge oder unbekannte
       Rolle → 403.
     - Zweifaktor-Pflicht für privilegierte Rollen (`rollenSitzungOhneFaktor`).
     - Mandant ausschließlich aus der Sitzung; fremde `mandantId` → 404.
     - `lagerwellenAktiv`-Gate fail-closed → 404 (kein Hinweis auf Modulstand).
     - `POST`: `lagerbereiche` erfordert `org.edit` (`leitung`/`kunde`),
       `wellenPlan` erfordert `org.edit` oder `plan.edit.all` (`planer`).
     - Strenge Feld-Allowlist, Prototyp-Schutz, Waisenschutz → 422.
     - Keine PII, keine Dateipfade, keine Stacktraces in Fehlerantworten.
   ========================================================================== */
import { getStore } from "../lib/ablage.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { bestandLesenStreng, bestandSchreiben, unterRaumsperre, voruebergehend } from "../lib/bestand.mjs";
import { sitzungsRaumTor } from "../lib/loeschbuch.mjs";
import { wirksameRolle, sitzungsRolleBekannt, eigenerMandant, darf } from "../lib/rechte.mjs";
import { rollenSitzungOhneFaktor } from "../lib/betreiber-zweifaktor.mjs";
import { sitzungBeenden, merkmalAus } from "../lib/sitzungen.mjs";
import { bremse, kennungPerson, herkunftErlaubt, zuVielAntwort, protokoll } from "../lib/schutz.mjs";
import { betriebstag, kalendertagEcht } from "../lib/betriebszeit.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import { qualGueltig } from "../lib/fachpruefung.mjs";
import { lagerwellenAktiv, lagerwellenLage, lagerwellenZusammen } from "../lib/modul-lagerwellen.mjs";

const PFAD = "/api/lagerwellen";
const RUMPF_MAX = 65_536;
const LESE_ROLLEN = new Set(["leitung", "planer", "betriebsrat", "kunde"]);
const ERLAUBTE_TOP_FELDER = new Set(["mandantId", "tag", "lagerbereiche", "wellenPlan"]);
const VERBOTENE_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);
const FREMD = (s) => s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true;

const tagEintraegeVon = (plan, tag) => {
  /** @type {Record<string, any>} */
  const out = {};
  if (!plan || typeof plan !== "object" || Array.isArray(plan)) return out;
  const suffix = `|${tag}`;
  for (const [k, v] of Object.entries(plan)) {
    if (k.endsWith(suffix)) out[k] = v;
  }
  return out;
};

const antwort = (daten, status = 200, extraKopf = {}) => new Response(JSON.stringify(daten), {
  status,
  headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    ...extraKopf,
  },
});

const hatVerboteneSchluessel = (wert) => {
  if (!wert || typeof wert !== "object") return false;
  const stapel = [wert];
  while (stapel.length) {
    const cur = stapel.pop();
    if (!cur || typeof cur !== "object") continue;
    const keys = Object.keys(cur);
    for (let i = 0; i < keys.length; i += 1) {
      const k = keys[i];
      if (VERBOTENE_SCHLUESSEL.has(k)) return true;
      const v = cur[k];
      if (v && typeof v === "object") stapel.push(v);
    }
  }
  return false;
};

async function leseJson(req) {
  let text;
  try {
    text = await req.text();
  } catch {
    return { status: 400, koerper: { fehler: "Anfrage konnte nicht gelesen werden." } };
  }
  if (Buffer.byteLength(text, "utf8") > RUMPF_MAX) {
    return { status: 413, koerper: { fehler: "Anfrage zu groß." } };
  }
  let daten;
  try {
    daten = text ? JSON.parse(text) : {};
  } catch {
    return { status: 400, koerper: { fehler: "Ungültiges JSON." } };
  }
  if (!daten || typeof daten !== "object" || Array.isArray(daten)) {
    return { status: 422, koerper: { fehler: "Ungültige Eingabedaten." } };
  }
  if (hatVerboteneSchluessel(daten)) {
    return { status: 422, koerper: { fehler: "Unzulässige Felder.", code: "UNBEKANNTES_FELD" } };
  }
  if (zuTief(daten)) return { status: 400, koerper: zuTiefRumpf() };
  return { status: 200, daten };
}

export default (req) => lagerwellenBehandeln(req);

/**
 * Kernhandler für `GET /api/lagerwellen` und `POST /api/lagerwellen`.
 * @param {Request} req
 * @param {{ store?: any, sitzungLesenFn?: Function, bestandLesenFn?: Function, bestandSchreibenFn?: Function, protokollFn?: Function, bremseFn?: Function, heute?: string, module?: readonly any[] }} [deps]
 */
export async function lagerwellenBehandeln(req, deps = {}) {
  const url = new URL(req.url);
  if (url.pathname !== PFAD) return antwort({ fehler: "Nicht gefunden." }, 404);
  if (req.method !== "GET" && req.method !== "POST") {
    return antwort({ fehler: "Methode nicht erlaubt." }, 405, { allow: "GET, POST" });
  }
  if (req.method === "POST" && !herkunftErlaubt(req)) {
    return antwort({ fehler: "Diese Anfrage kommt nicht von der Anwendung." }, 403);
  }

  try {
    const store = deps.store || getStore({ name: "centric", consistency: "strong" });
    const sitzungFn = typeof deps.sitzungLesenFn === "function" ? deps.sitzungLesenFn : arbeitssitzungLesen;
    const lesenFn = typeof deps.bestandLesenFn === "function" ? deps.bestandLesenFn : bestandLesenStreng;
    const schreibenFn = typeof deps.bestandSchreibenFn === "function" ? deps.bestandSchreibenFn : bestandSchreiben;
    const auditFn = typeof deps.protokollFn === "function" ? deps.protokollFn : protokoll;
    const bremseFn = typeof deps.bremseFn === "function" ? deps.bremseFn : bremse;
    const heute = typeof deps.heute === "string" && kalendertagEcht(deps.heute) ? deps.heute : betriebstag(new Date());

    const rohS = await sitzungFn(req, { store });
    const s = rohS && typeof rohS === "object" && "sitzung" in rohS ? rohS.sitzung : rohS;
    if (!s) return antwort({ fehler: "Nicht angemeldet." }, 401);
    if (s.rolle === "betreiber" || !sitzungsRolleBekannt(s.rolle) || FREMD(s)) {
      return antwort({ fehler: "Keine Berechtigung." }, 403);
    }

    const raum = s.bestand || s.raum;
    if (raum) {
      const tor = await sitzungsRaumTor(store, s);
      if (tor) return tor;
    }

    const gelesen = await lesenFn(store, raum);
    const bestand = gelesen && typeof gelesen === "object" && "bestand" in gelesen ? gelesen.bestand : gelesen;
    const rolleWirksam = wirksameRolle(s, bestand);
    if (rollenSitzungOhneFaktor(s, rolleWirksam)) {
      await sitzungBeenden(merkmalAus(req));
      return antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
    }
    if (!LESE_ROLLEN.has(rolleWirksam)) return antwort({ fehler: "Keine Berechtigung." }, 403);

    const mandant = eigenerMandant(bestand, s);
    if (!mandant) return antwort({ fehler: "Nicht gefunden." }, 404);

    if (req.method === "GET") {
      const bz = await bremseFn("lesen", kennungPerson(s));
      if (bz && bz.frei === false) return zuVielAntwort(bz.wartet);
      const fremdMandant = url.searchParams.get("mandantId");
      if (fremdMandant !== null && fremdMandant !== "" && fremdMandant !== mandant.id) {
        return antwort({ fehler: "Nicht gefunden." }, 404);
      }
      if (!lagerwellenAktiv(mandant, deps.module, heute)) {
        return antwort({ fehler: "Nicht gefunden." }, 404);
      }
      const tagParam = url.searchParams.get("tag");
      const tag = tagParam === null || tagParam === "" ? heute : tagParam;
      if (!kalendertagEcht(tag)) {
        return antwort({ fehler: "Ungültiger Tag (JJJJ-MM-TT).", code: "DATUM_UNGUELTIG" }, 422);
      }
      const istBetriebsrat = rolleWirksam === "betriebsrat";
      const darfBereiche = darf(rolleWirksam, "org.edit");
      const darfPlan = darfBereiche || darf(rolleWirksam, "plan.edit.all");
      const lage = lagerwellenLage(mandant, tag, { heute, module: deps.module, qualGueltig });
      return antwort({
        ok: true,
        modul: "lagerwellen",
        status: "vorlaeufig",
        tag,
        darfBereiche,
        darfPlan,
        lagerbereiche: istBetriebsrat ? [] : (Array.isArray(mandant.lagerbereiche) ? mandant.lagerbereiche : []),
        ...(darfPlan ? { wellenPlan: tagEintraegeVon(mandant.wellenPlan, tag) } : {}),
        lage,
        befunde: lage.befunde,
      });
    }

    /* --- POST /api/lagerwellen --- */
    const orgEdit = darf(rolleWirksam, "org.edit");
    const planEdit = orgEdit || darf(rolleWirksam, "plan.edit.all");
    if (!orgEdit && !planEdit) {
      return antwort({ fehler: "Keine Berechtigung." }, 403);
    }

    const bz = await bremseFn("schreiben", kennungPerson(s));
    if (bz && bz.frei === false) return zuVielAntwort(bz.wartet);

    const eingabe = await leseJson(req);
    if (eingabe.status !== 200) return antwort(eingabe.koerper, eingabe.status);
    const body = eingabe.daten;

    for (const k of Object.keys(body)) {
      if (!ERLAUBTE_TOP_FELDER.has(k)) {
        return antwort({ fehler: "Unbekanntes Feld in der Anfrage.", code: "UNBEKANNTES_FELD" }, 422);
      }
    }
    if (body.mandantId !== undefined && (typeof body.mandantId !== "string" || body.mandantId !== mandant.id)) {
      return antwort({ fehler: "Nicht gefunden." }, 404);
    }
    const tag = body.tag === undefined || body.tag === null || body.tag === "" ? heute : body.tag;
    if (typeof tag !== "string" || !kalendertagEcht(tag)) {
      return antwort({ fehler: "Ungültiger Tag (JJJJ-MM-TT).", code: "DATUM_UNGUELTIG" }, 422);
    }

    const sperrKey = raum || `mandant:${mandant.id}`;
    return await unterRaumsperre(sperrKey, async () => {
      const rohG = await lesenFn(store, raum);
      const bestandG = rohG && typeof rohG === "object" && "bestand" in rohG ? rohG.bestand : rohG;
      const standG = rohG && typeof rohG === "object" && "stand" in rohG ? rohG.stand : undefined;
      const rolleG = wirksameRolle(s, bestandG);
      if (rollenSitzungOhneFaktor(s, rolleG)) {
        await sitzungBeenden(merkmalAus(req));
        return antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
      }
      const orgEditG = darf(rolleG, "org.edit");
      const planEditG = orgEditG || darf(rolleG, "plan.edit.all");
      if (!orgEditG && !planEditG) return antwort({ fehler: "Keine Berechtigung." }, 403);

      const mG = eigenerMandant(bestandG, s);
      if (!mG || (body.mandantId !== undefined && body.mandantId !== mG.id)) {
        return antwort({ fehler: "Nicht gefunden." }, 404);
      }
      if (!lagerwellenAktiv(mG, deps.module, heute)) {
        return antwort({ fehler: "Nicht gefunden." }, 404);
      }

      /** @type {Record<string, any>} */
      const delta = {};
      if (Object.prototype.hasOwnProperty.call(body, "lagerbereiche")) delta.lagerbereiche = body.lagerbereiche;
      if (Object.prototype.hasOwnProperty.call(body, "wellenPlan")) delta.wellenPlan = body.wellenPlan;

      const erg = lagerwellenZusammen(
        mG,
        delta,
        { orgEdit: orgEditG, planEdit: planEditG },
        { waisen: true, heute, pruefeModul: true, module: deps.module },
      );
      if (erg.grund) {
        const status = erg.code === "BERECHTIGUNG_FEHLT" ? 403 : erg.code === "MODUL_INAKTIV" ? 404 : 422;
        return antwort({ ok: false, fehler: erg.grund, code: erg.code }, status);
      }

      const neuerBestand = structuredClone(bestandG);
      const ziel = neuerBestand.mandanten.find((x) => x && x.id === mG.id);
      if (!ziel) return antwort({ fehler: "Nicht gefunden." }, 404);
      if (Object.prototype.hasOwnProperty.call(delta, "lagerbereiche")) ziel.lagerbereiche = erg.mandant.lagerbereiche;
      if (Object.prototype.hasOwnProperty.call(delta, "wellenPlan")) ziel.wellenPlan = erg.mandant.wellenPlan;

      const schreibOpt = standG !== undefined && standG !== null && standG !== "" ? { erwarteterStand: standG } : {};
      const schreibErg = await schreibenFn(store, raum, neuerBestand, schreibOpt);
      if (schreibErg && schreibErg.ok === false) {
        return antwort({ fehler: "Gleichzeitige Änderung erkannt. Bitte neu laden.", code: schreibErg.grund || "konflikt" }, 409);
      }

      const bereicheAnzahl = Array.isArray(ziel.lagerbereiche) ? ziel.lagerbereiche.length : 0;
      const planAnzahl = ziel.wellenPlan && typeof ziel.wellenPlan === "object" ? Object.keys(ziel.wellenPlan).length : 0;
      await auditFn("schreiben", kennungPerson(s), "lagerwellen", `bereiche=${bereicheAnzahl},plan=${planAnzahl}`).catch(() => {});

      const lage = lagerwellenLage(ziel, tag, { heute, module: deps.module, qualGueltig });
      return antwort({
        ok: true,
        modul: "lagerwellen",
        status: "vorlaeufig",
        tag,
        darfBereiche: orgEditG,
        darfPlan: planEditG,
        lagerbereiche: Array.isArray(ziel.lagerbereiche) ? ziel.lagerbereiche : [],
        wellenPlan: tagEintraegeVon(ziel.wellenPlan, tag),
        lage,
        befunde: lage.befunde,
      });
    });
  } catch (e) {
    if (voruebergehend(e)) {
      return antwort({ fehler: "Gerade nicht verfügbar. Bitte in einigen Sekunden erneut versuchen." }, 503);
    }
    await protokoll("fehler", kennungPerson(null), "lagerwellen", "Fehler im Modul Lagerwellen").catch(() => {});
    return antwort({ fehler: "Serverfehler." }, 500);
  }
}

export const config = {
  path: ["/api/lagerwellen"],
  rumpfMax: RUMPF_MAX,
  lesegrenze: true,
};
