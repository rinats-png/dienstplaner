import { getStore } from "../lib/ablage.mjs";
import { bremse, kennung, kennungPerson, herkunftErlaubt, zuVielAntwort, protokoll } from "../lib/schutz.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import { bestandLesen, bestandLesenStreng, bestandSchreiben, voruebergehend } from "../lib/bestand.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { sitzungsRaumTor } from "../lib/loeschbuch.mjs";
import { wirksameRolle, sitzungsRolleBekannt, eigenerMandant } from "../lib/rechte.mjs";
import { rollenSitzungOhneFaktor } from "../lib/betreiber-zweifaktor.mjs";
import { sitzungBeenden, merkmalAus } from "../lib/sitzungen.mjs";
import { unterRaumsperre } from "../lib/raumsperre.mjs";
import { betriebstag } from "../lib/betriebszeit.mjs";
import { entwurfVerbergenFuer, entwurfstagPruefer, laufenderTag } from "../lib/planfreigabe.mjs";
import { qualGueltig } from "../lib/fachpruefung.mjs";
import { BRANCHENMODULE, MITBESTIMMUNG_HINWEIS } from "../lib/branchenmodule.mjs";
import {
  REVIERKONTROLLE_ID,
  REVIERKONTROLLE_MODUL_VERTRAG,
  BEWACHV_FRIST_HINWEIS,
  revierkontrolleAktiv,
  revierkontrolleZusammen,
  revierkontrolleBefunde,
} from "../lib/modul-revierkontrolle.mjs";

/* ==========================================================================
   REVIERKONTROLLE — HTTP-Handler (Track C, BE-12 P0.2)

     GET  /api/revierkontrolle[?tag=JJJJ-MM-TT]
     POST /api/revierkontrolle   { reviere?, revierPlan?, tag? }

   Schutzregeln (fail-closed):
     - Session, zweiter Faktor, Löschbuch-Tor, Herkunftsprüfung (POST).
     - Mandant kommt ausschließlich aus der Sitzung; weicht ?mandant / ?mandantId
       davon ab, antwortet die Route mit 404 (kein Mandantenorakel).
     - `modulAktiv`-Gate inkl. Mitbestimmungsgrundlage (§ 87 Abs. 1 Nr. 6 BetrVG):
       inaktiv oder ohne bestätigte Mitbestimmung → 404 („Gibt es nicht.“).
     - Rollen:
         GET:  leitung, planer, subplaner (ohne fremde Plandaten), mitarbeiter (nur eigene Einträge).
         POST: leitung (reviere + revierPlan), planer (nur revierPlan).
         Nie:  betreiber, betriebsrat, kunde, demo, unbekannte Rollen → 403.
     - Strenge Feld-Allowlist auf POST (unbekannte Felder → 422).
     - Keine PII, keine Dateipfade, keine Stacktraces in Fehlerantworten.
   ========================================================================== */

const PFAD = "/api/revierkontrolle";
const RUMPF_MAX = 64 * 1024;
const TAG_MUSTER = /^\d{4}-\d{2}-\d{2}$/;
const ERLAUBTE_POST_FELDER = Object.freeze(["reviere", "revierPlan", "tag"]);
const LESE_ROLLEN = Object.freeze(["leitung", "planer", "subplaner", "mitarbeiter"]);
const SCHREIB_ROLLEN = Object.freeze(["leitung", "planer"]);
const VOLL_ROLLEN = Object.freeze(["leitung", "planer"]);
const FREMD = (s) => s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true;

/** Registry mit Fallback auf REVIERKONTROLLE_MODUL_VERTRAG, bis Bundle-S BRANCHENMODULE verdrahtet. */
const REVIERKONTROLLE_REGISTRY_FALLBACK = Object.freeze([...BRANCHENMODULE, REVIERKONTROLLE_MODUL_VERTRAG]);
const aktiveRegistry = () => (BRANCHENMODULE.some((x) => x && x.id === REVIERKONTROLLE_ID)
  ? BRANCHENMODULE
  : REVIERKONTROLLE_REGISTRY_FALLBACK);

const store = () => getStore({ name: "centric", consistency: "strong" });
const hat = (o, k) => !!o && typeof o === "object" && Object.prototype.hasOwnProperty.call(o, k);
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

const antwort = (d, status = 200, extraKopf = {}) => new Response(JSON.stringify(d), {
  status,
  headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    ...extraKopf,
  },
});

const gibtEsNicht = () => antwort({ fehler: "Gibt es nicht." }, 404);
const verboten = () => antwort({ fehler: "Keine Berechtigung." }, 403);

const echterTag = (s) => {
  if (typeof s !== "string" || !TAG_MUSTER.test(s)) return false;
  const t = new Date(`${s}T12:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === s;
};

/**
 * Filtert den Revierplan auf die Sicht der jeweiligen Rolle (Datenminimierung).
 * @param {any} plan
 * @param {string} rolle
 * @param {string} personId
 * @param {any} [mandant]
 * @param {string} [heute]
 */
function planNachRolle(plan, rolle, personId, mandant = null, heute = laufenderTag()) {
  if (!istObjekt(plan)) return {};
  if (VOLL_ROLLEN.includes(rolle)) return plan;
  if (rolle === "mitarbeiter" && personId) {
    const praefix = `${personId}|`;
    const verbergen = mandant ? entwurfVerbergenFuer(mandant, rolle) : false;
    const regel = verbergen ? entwurfstagPruefer(mandant, heute) : null;
    return Object.fromEntries(Object.entries(plan).filter(([k]) => {
      if (!k.startsWith(praefix)) return false;
      if (!regel) return true;
      return !regel.istEntwurf(k.slice(praefix.length));
    }));
  }
  return {};
}

export default (req) => revierkontrolleBehandeln(req);

/** @param {Request} req @param {{ module?: readonly any[] }} [opt] */
export async function revierkontrolleBehandeln(req, opt = {}) {
  const url = new URL(req.url);
  if (url.pathname !== PFAD) return gibtEsNicht();
  if (req.method !== "GET" && req.method !== "POST") {
    return antwort({ fehler: "Methode nicht erlaubt." }, 405, { allow: "GET, POST" });
  }
  if (req.method === "POST" && !herkunftErlaubt(req)) return verboten();

  const module = Array.isArray(opt.module) ? opt.module : aktiveRegistry();

  try {
    const s = (await arbeitssitzungLesen(req, { store: store() })).sitzung;
    if (!s) return antwort({ fehler: "Nicht angemeldet." }, 401);

    const tor = await sitzungsRaumTor(store(), s);
    if (tor) return tor;

    if (s.rolle === "betreiber" || !sitzungsRolleBekannt(s.rolle) || FREMD(s)) return verboten();
    if (typeof s.person !== "string" && typeof s.person !== "number") return verboten();

    const gelesen = await bestandLesen(store(), s.bestand);
    const bestand = gelesen && gelesen.bestand;
    const rolleWirksam = wirksameRolle(s, bestand);

    if (rollenSitzungOhneFaktor(s, rolleWirksam)) {
      await sitzungBeenden(merkmalAus(req));
      return antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
    }

    const erlaubteRollen = req.method === "POST" ? SCHREIB_ROLLEN : LESE_ROLLEN;
    if (!erlaubteRollen.includes(rolleWirksam)) return verboten();

    const m = eigenerMandant(bestand, s);
    if (!m) return gibtEsNicht();

    const queryMandant = url.searchParams.get("mandantId") || url.searchParams.get("mandant");
    if (queryMandant !== null && queryMandant !== String(m.id)) return gibtEsNicht();

    if (!revierkontrolleAktiv(m, module)) return gibtEsNicht();

    const bz = await bremse(req.method === "POST" ? "schreiben" : "lesen", kennungPerson(s));
    if (!bz.frei) return zuVielAntwort(bz.wartet);

    const spur = { rolle: rolleWirksam, person: s.person, mandantId: m.id };
    const kReq = kennung(req, s);

    if (req.method === "GET") {
      const tagParam = url.searchParams.get("tag");
      const tag = tagParam !== null ? tagParam : betriebstag(new Date());
      if (!echterTag(tag)) return antwort({ fehler: "Bitte einen gültigen Tag (JJJJ-MM-TT) angeben." }, 422);

      const reviere = VOLL_ROLLEN.includes(rolleWirksam)
        ? (Array.isArray(m.reviere) ? m.reviere : [])
        : [];
      const revierPlan = planNachRolle(m.revierPlan, rolleWirksam, String(s.person), m, betriebstag(new Date()));
      const befunde = VOLL_ROLLEN.includes(rolleWirksam)
        ? revierkontrolleBefunde(m, tag, { module, qualGueltig })
        : [];

      await protokoll("lesen", kReq, "revierkontrolle", `Abruf Revierkontrolle (${reviere.length} Reviere)`, spur);
      return antwort({
        ok: true,
        tag,
        reviere,
        revierPlan,
        befunde,
        hinweise: {
          mitbestimmung: MITBESTIMMUNG_HINWEIS,
          bewachvFrist: BEWACHV_FRIST_HINWEIS,
        },
      });
    }

    /* POST /api/revierkontrolle */
    const laenge = Number(req.headers.get("content-length") || 0);
    if (Number.isFinite(laenge) && laenge > RUMPF_MAX) return antwort({ fehler: "Anfrage zu groß." }, 413);
    const roh = await req.text();
    if (Buffer.byteLength(roh, "utf8") > RUMPF_MAX) return antwort({ fehler: "Anfrage zu groß." }, 413);

    /** @type {any} */
    let rumpf = null;
    try {
      rumpf = JSON.parse(roh);
    } catch {
      return antwort({ fehler: "Ungültige Eingabedaten." }, 422);
    }
    if (!istObjekt(rumpf)) return antwort({ fehler: "Ungültige Eingabedaten." }, 422);
    if (zuTief(rumpf)) return antwort(zuTiefRumpf(), 422);

    const fremd = Object.keys(rumpf).filter((k) => !ERLAUBTE_POST_FELDER.includes(k));
    if (fremd.length > 0) return antwort({ fehler: "Unbekannte Felder in der Anfrage." }, 422);

    if (!hat(rumpf, "reviere") && !hat(rumpf, "revierPlan")) {
      return antwort({ fehler: "Bitte reviere oder revierPlan angeben." }, 422);
    }

    const tag = rumpf.tag !== undefined ? rumpf.tag : betriebstag(new Date());
    if (!echterTag(tag)) return antwort({ fehler: "Bitte einen gültigen Tag (JJJJ-MM-TT) angeben." }, 422);

    return await unterRaumsperre(s.bestand, async () => {
      const mitW = await bestandLesenStreng(store(), s.bestand);
      if (!mitW) return gibtEsNicht();

      const rolleFrisch = wirksameRolle(s, mitW.bestand);
      if (rollenSitzungOhneFaktor(s, rolleFrisch)) {
        await sitzungBeenden(merkmalAus(req));
        return antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
      }
      if (!SCHREIB_ROLLEN.includes(rolleFrisch)) return verboten();

      const mFrisch = eigenerMandant(mitW.bestand, s);
      if (!mFrisch) return gibtEsNicht();
      if (!revierkontrolleAktiv(mFrisch, module)) return gibtEsNicht();

      const neuM = {
        ...mFrisch,
        ...(hat(rumpf, "reviere") ? { reviere: rumpf.reviere } : {}),
        ...(hat(rumpf, "revierPlan") ? { revierPlan: rumpf.revierPlan } : {}),
      };

      const erg = revierkontrolleZusammen(
        mFrisch,
        neuM,
        {
          rolle: rolleFrisch,
          darfOrgEdit: rolleFrisch === "leitung",
          umfang: "voll",
          demo: s.demo === true,
        },
        { module, waisen: true },
      );

      if (erg.grund) {
        const status = erg.code === "BERECHTIGUNG" ? 403
          : erg.code === "MODUL_WIRKT_NICHT" || erg.code === "MITBESTIMMUNG_FEHLT" ? 404
          : 422;
        await protokoll("schreiben", kReq, "abgewiesen", `Revierkontrolle: ${erg.code}`, { rolle: rolleFrisch, person: s.person, mandantId: mFrisch.id });
        return antwort({ fehler: status === 404 ? "Gibt es nicht." : erg.grund }, status);
      }

      const geschrieben = await bestandSchreiben(
        store(),
        s.bestand,
        {
          ...mitW.bestand,
          mandanten: mitW.bestand.mandanten.map((x) => (x === mFrisch ? erg.mandant : x)),
        },
        { erwarteterStand: mitW.stand, durch: "Revierkontrolle" },
      );

      if (!geschrieben.ok) {
        await protokoll("schreiben", kReq, "konflikt", "Revierkontrolle", { rolle: rolleFrisch, person: s.person, mandantId: mFrisch.id });
        return antwort({ fehler: "Gerade wurde gleichzeitig gespeichert. Bitte noch einmal versuchen." }, 409);
      }

      const befunde = revierkontrolleBefunde(erg.mandant, tag, { module, qualGueltig });
      await protokoll("schreiben", kReq, "revierkontrolle", "Revierkontrolle aktualisiert", { rolle: rolleFrisch, person: s.person, mandantId: mFrisch.id });
      return antwort({
        ok: true,
        tag,
        reviere: Array.isArray(erg.mandant.reviere) ? erg.mandant.reviere : [],
        revierPlan: istObjekt(erg.mandant.revierPlan) ? erg.mandant.revierPlan : {},
        befunde,
        etag: geschrieben.stand || null,
      });
    });
  } catch (e) {
    if (voruebergehend(e)) {
      return antwort({ fehler: "Gerade nicht verfügbar. Bitte gleich noch einmal versuchen." }, 503);
    }
    await protokoll("fehler", kennungPerson(null), "revierkontrolle", "Fehler in der Revierkontrolle").catch(() => {});
    return antwort({ fehler: "Das hat nicht geklappt. Bitte noch einmal versuchen." }, 500);
  }
}

export const config = {
  path: "/api/revierkontrolle",
  aktiv: () => true,
  lesegrenze: true,
};
