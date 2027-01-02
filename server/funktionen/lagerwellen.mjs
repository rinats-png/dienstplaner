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
import { BR_MINDESTGRUPPE } from "../lib/sicht.mjs";
import { kleingruppeK } from "../lib/kleingruppe.mjs";
import { alsEinteilungsBefund } from "../lib/branchenkatalog.mjs";
import { LAGERWELLEN_GRENZEN, LAGERWELLEN_REGELN, lagerwellenAktiv, lagerwellenLage, lagerwellenZusammen } from "../lib/modul-lagerwellen.mjs";

const PFAD = "/api/lagerwellen";
const RUMPF_MAX = 65_536;
const LESE_ROLLEN = new Set(["leitung", "planer", "betriebsrat", "kunde"]);
const ERLAUBTE_TOP_FELDER = new Set(["mandantId", "tag", "lagerbereiche", "wellenPlan"]);
const VERBOTENE_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);
const FREMD = (s) => s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true;
const BR_BEREICH_NAME = "__BR_BEREICH__";
const BR_WELLE_NAME = "__BR_WELLE__";
const REGEL_BESETZUNG = LAGERWELLEN_REGELN.find((r) => r.id === "LAGER-BESETZUNG-01");

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/**
 * Erkennt `nurStatus`-Nachweise (`ART9_FELDER.nurStatusNachweise`, insbesondere § 20 IfSG Masernschutz / `msg`)
 * fail-closed über den Qualifikationskatalog des Betriebs sowie über bekannte §-20-IfSG-Kennungen.
 */
function baueNurStatusPruefer(mandant) {
  const katalog = new Map();
  const liste = Array.isArray(mandant && mandant.qualifikationen) ? mandant.qualifikationen : [];
  for (const q of liste) {
    if (istObjekt(q) && typeof q.id === "string") katalog.set(q.id, q);
  }
  return (qid) => {
    if (typeof qid !== "string") return false;
    const q = katalog.get(qid);
    if (q) {
      if (q.nurStatus) return true;
      if (typeof q.kurz === "string" && q.kurz.trim().toUpperCase() === "MSG") return true;
      if (/masern|§\s*20\b.*ifsg/i.test(`${q.name || ""} ${q.grundlage || ""}`)) return true;
      return false;
    }
    return qid.trim().toLowerCase() === "msg" || /masern|ifsg/i.test(qid);
  };
}

/**
 * Baut für `betriebsrat` eine datensparsame, Art.-9-bereinigte und `k >= 5`-geschützte Tageslage:
 *   - `bereiche: []` (keine Bereichs-/Wellennamen, keine Rampenzahlen, keine Sachfeld-Struktur),
 *   - alle `nurStatus`-Nachweise (§ 20 IfSG / `msg`) werden vorab vollständig entfernt,
 *   - Zählwerte und Befunde erscheinen ausschließlich ab `mindest` (`>= BR_MINDESTGRUPPE = 5` bzw. `kleingruppeK`).
 */
function lagerwellenLageFuerBr(mandant, tag, { heute, module }) {
  const mindest = Math.max(BR_MINDESTGRUPPE, kleingruppeK(mandant));
  const istNurStatus = baueNurStatusPruefer(mandant);
  const rohBereiche = Array.isArray(mandant && mandant.lagerbereiche) ? mandant.lagerbereiche.filter(istObjekt) : [];
  const rohPlan = istObjekt(mandant && mandant.wellenPlan) ? mandant.wellenPlan : {};

  /** @type {Map<string, { bId: string, wId: string }>} */
  const wellenIndex = new Map();
  const anonBereiche = rohBereiche.map((b, bi) => {
    const bId = `__br_b_${bi}`;
    const bNachweise = (Array.isArray(b.nachweise) ? b.nachweise : []).filter((q) => typeof q === "string" && !istNurStatus(q));
    const wellen = (Array.isArray(b.wellen) ? b.wellen.filter(istObjekt) : []).map((w, wi) => {
      const wId = `__br_w_${wi}`;
      if (typeof b.id === "string" && typeof w.id === "string") {
        wellenIndex.set(`${b.id}|${w.id}`, { bId, wId });
      }
      const wQuals = (Array.isArray(w.qualifikationen) ? w.qualifikationen : []).filter((q) => typeof q === "string" && !istNurStatus(q));
      return {
        ...w,
        id: wId,
        name: BR_WELLE_NAME,
        qualifikationen: wQuals,
      };
    });
    return {
      ...b,
      id: bId,
      name: BR_BEREICH_NAME,
      rampen: LAGERWELLEN_GRENZEN.rampenMax,
      nachweise: bNachweise,
      wellen,
    };
  });

  const suffix = `|${tag}`;
  const personenAmTag = new Set();
  /** @type {Record<string, any>} */
  const anonPlan = {};
  for (const [k, raw] of Object.entries(rohPlan)) {
    if (!k.endsWith(suffix)) continue;
    const pid = k.slice(0, -suffix.length);
    if (!pid) continue;
    personenAmTag.add(pid);
    const items = Array.isArray(raw) ? raw : (istObjekt(raw) ? [raw] : []);
    const gemappt = items.map((e) => {
      if (!istObjekt(e) || typeof e.bereich !== "string" || typeof e.welle !== "string") return e;
      const ziel = wellenIndex.get(`${e.bereich}|${e.welle}`);
      return ziel ? { bereich: ziel.bId, welle: ziel.wId } : { bereich: "__br_unbekannt__", welle: "__br_unbekannt__" };
    });
    anonPlan[k] = Array.isArray(raw) ? gemappt : gemappt[0];
  }

  const anonPersonen = (Array.isArray(mandant && mandant.personen) ? mandant.personen : [])
    .filter(istObjekt)
    .map((p) => ({
      ...p,
      ...(Array.isArray(p.qualifikationen)
        ? {
          qualifikationen: p.qualifikationen.filter((q) => {
            const qid = typeof q === "string" ? q : (istObjekt(q) ? (q.id || q.qualId) : null);
            return !istNurStatus(qid);
          }),
        }
        : {}),
      ...(Array.isArray(p.qualNachweise)
        ? { qualNachweise: p.qualNachweise.filter((n) => !istObjekt(n) || !istNurStatus(n.qualId)) }
        : {}),
    }));

  const anonMandant = {
    ...mandant,
    qualifikationen: (Array.isArray(mandant && mandant.qualifikationen) ? mandant.qualifikationen : [])
      .filter((q) => istObjekt(q) && !istNurStatus(q.id)),
    lagerbereiche: anonBereiche,
    wellenPlan: anonPlan,
    personen: anonPersonen,
  };

  const gesamtRoh = lagerwellenLage(anonMandant, tag, { heute, module, qualGueltig });
  const doppelbuchungen = gesamtRoh.doppelbuchungen >= mindest && personenAmTag.size >= mindest
    ? gesamtRoh.doppelbuchungen
    : null;
  const unbekannteWellen = gesamtRoh.unbekannteWellen >= mindest && personenAmTag.size >= mindest
    ? gesamtRoh.unbekannteWellen
    : null;

  /** @type {any[]} */
  const befunde = [];
  if (unbekannteWellen !== null) {
    for (const b of gesamtRoh.befunde) {
      if (b.zustand === "offen" && typeof b.text === "string" && b.text.includes("unbekannte Wellenzuordnung")) {
        befunde.push(b);
      }
    }
  }
  if (doppelbuchungen !== null && REGEL_BESETZUNG) {
    const fb = alsEinteilungsBefund(REGEL_BESETZUNG, {
      zustand: "verletzt",
      text: `Zeitliche Doppelbuchungen am ${tag}: ${doppelbuchungen} Überschneidungen`,
    });
    if (fb) befunde.push({ ...fb, ebene: "betrieb", sperrt: false });
  }

  for (let bi = 0; bi < anonBereiche.length; bi += 1) {
    const ab = anonBereiche[bi];
    for (let wi = 0; wi < ab.wellen.length; wi += 1) {
      const aw = ab.wellen[wi];
      /** @type {Record<string, any>} */
      const wPlan = {};
      for (const [k, raw] of Object.entries(anonPlan)) {
        const items = Array.isArray(raw) ? raw : (istObjekt(raw) ? [raw] : []);
        const treffer = items.filter((e) => istObjekt(e) && e.bereich === ab.id && e.welle === aw.id);
        if (treffer.length) wPlan[k] = treffer[0];
      }

      /* 1. Besetzung & Spitzenlast der einzelnen Welle ohne Nachweise */
      const basisLage = lagerwellenLage(
        {
          ...anonMandant,
          lagerbereiche: [{ ...ab, nachweise: [], wellen: [{ ...aw, qualifikationen: [] }] }],
          wellenPlan: wPlan,
        },
        tag,
        { heute, module, qualGueltig },
      );
      const wl = basisLage.bereiche[0] && basisLage.bereiche[0].wellen[0];
      if (!wl) continue;
      if (wl.istAnzahl >= mindest && wl.fehlt >= mindest) {
        for (const b of basisLage.befunde) {
          const text = String(b.text || "")
            .replaceAll(`${BR_BEREICH_NAME} / ${BR_WELLE_NAME}`, "Verladewelle")
            .replaceAll(BR_BEREICH_NAME, "Lagerbereich");
          befunde.push({ ...b, text });
        }
      }

      /* 2. Nicht-Art.-9-Nachweise einzeln prüfen (nur möglich ab istAnzahl >= 2 * mindest wegen Komplementärunterdrückung) */
      if (wl.istAnzahl >= mindest * 2) {
        const erforderlich = [...new Set([...ab.nachweise, ...aw.qualifikationen])];
        for (const qid of erforderlich) {
          const qLage = lagerwellenLage(
            {
              ...anonMandant,
              lagerbereiche: [{ ...ab, nachweise: [], wellen: [{ ...aw, soll: 1, spitzenlast: false, qualifikationen: [qid] }] }],
              wellenPlan: wPlan,
            },
            tag,
            { heute, module, qualGueltig },
          );
          const qw = qLage.bereiche[0] && qLage.bereiche[0].wellen[0];
          if (!qw) continue;
          const fehlendOk = qw.qualFehlt > 0 && qw.qualFehlt >= mindest && (qw.istAnzahl - qw.qualFehlt) >= mindest;
          const offenOk = qw.qualFehlt === 0 && qw.qualUnbekannt > 0 && qw.qualUnbekannt >= mindest && (qw.istAnzahl - qw.qualUnbekannt) >= mindest;
          if (!fehlendOk && !offenOk) continue;
          for (const b of qLage.befunde) {
            if (b.regelId !== "LAGER-QUAL-01") continue;
            const text = String(b.text || "")
              .replaceAll(`${BR_BEREICH_NAME} / ${BR_WELLE_NAME}`, "Verladewelle")
              .replaceAll(BR_BEREICH_NAME, "Lagerbereich");
            befunde.push({ ...b, text });
          }
        }
      }
    }
  }

  return {
    tag,
    bereiche: [],
    doppelbuchungen,
    unbekannteWellen,
    befunde,
  };
}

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
      const lage = istBetriebsrat
        ? lagerwellenLageFuerBr(mandant, tag, { heute, module: deps.module })
        : lagerwellenLage(mandant, tag, { heute, module: deps.module, qualGueltig });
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
