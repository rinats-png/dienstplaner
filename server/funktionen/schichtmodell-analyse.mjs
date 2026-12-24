import { getStore } from "../lib/ablage.mjs";
import { bremse, kennungPerson, herkunftErlaubt, zuVielAntwort, protokoll } from "../lib/schutz.mjs";
import { bestandLesen, voruebergehend } from "../lib/bestand.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { sitzungsRaumTor } from "../lib/loeschbuch.mjs";
import { wirksameRolle, sitzungsRolleBekannt, eigenerMandant } from "../lib/rechte.mjs";
import { rollenSitzungOhneFaktor } from "../lib/betreiber-zweifaktor.mjs";
import { sitzungBeenden, merkmalAus } from "../lib/sitzungen.mjs";
import { kiBetriebsEntscheidung } from "../lib/ki-steuerung.mjs";
import { kiNotschalterGreift } from "../lib/schalter.mjs";
import { betriebstag, kalendertagEcht, zeitpunktAusWanduhr } from "../lib/betriebszeit.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import { TARIF_FEHLERCODES } from "../lib/tarifzugriff.mjs";
import { F8_ROLLEN, f8ImTarif, schichtmodellAnalyseFuer } from "../lib/schichtmodell-analyse.mjs";

/* ==========================================================================
   SCHICHTMODELL-ANALYSE (54-F8) — rein deterministische HTTP-Route

     POST /api/schichtmodell-analyse   { stichtag?: "JJJJ-MM-TT" }

   Streng deterministisch: delegiert ausschließlich an `schichtmodellAnalyseFuer`
   (kein Modell, kein Gateway, kein Netz, kein Schreiben). Zugriff nur für
   `F8_ROLLEN` (derzeit ausschließlich Leitung) nach der WIRKSAMEN Rolle,
   nie Demo-, Sicherungs-, Intelligence- oder Platzhalterzugänge, nur bei
   freigegebener Betriebssteuerung (`F8`, inkl. Pause und Notschalter) und nur
   im Tarif >= Enterprise (geprüft am heutigen Betriebstag und am Zielstichtag).
   ========================================================================== */

const PFAD = "/api/schichtmodell-analyse";
const RUMPF_MAX = 1024;
const F8_ROLLEN_SET = new Set(F8_ROLLEN);
const FREMD = (s) => s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true;

const store = () => getStore({ name: "centric", consistency: "strong" });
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

const tarifAbweisung = () => antwort({
  ok: false,
  code: TARIF_FEHLERCODES.NICHT_ENTHALTEN,
  fehler: "Diese Funktion ist im aktuellen Tarif nicht enthalten.",
}, 403);

export default (req) => schichtmodellAnalyseBehandeln(req);

/** @param {Request} req */
export async function schichtmodellAnalyseBehandeln(req) {
  const url = new URL(req.url);
  if (url.pathname !== PFAD) return antwort({ fehler: "Unbekannter Pfad." }, 404);
  if (req.method !== "POST") return antwort({ fehler: "Methode nicht erlaubt." }, 405, { allow: "POST" });
  if (!herkunftErlaubt(req)) return antwort({ fehler: "Diese Anfrage kommt nicht von der Anwendung." }, 403);

  try {
    const s = (await arbeitssitzungLesen(req, { store: store() })).sitzung;
    if (!s) return antwort({ fehler: "Nicht angemeldet." }, 401);
    /* BE-E7b: Löschbuch-Freigabe des Raums, bevor der Raum gelesen wird (Schalter aus: kein Lesen, null). */
    const tor = await sitzungsRaumTor(store(), s);
    if (tor) return tor;
    if (s.rolle === "betreiber" || !sitzungsRolleBekannt(s.rolle) || FREMD(s)) return antwort({ fehler: "Keine Berechtigung." }, 403);
    if (typeof s.person !== "string" && typeof s.person !== "number") return antwort({ fehler: "Keine Berechtigung." }, 403);

    const gelesen = await bestandLesen(store(), s.bestand);
    const bestand = gelesen && gelesen.bestand;
    const rolleWirksam = wirksameRolle(s, bestand);
    if (rollenSitzungOhneFaktor(s, rolleWirksam)) {
      await sitzungBeenden(merkmalAus(req));
      return antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
    }
    if (!F8_ROLLEN_SET.has(rolleWirksam)) return antwort({ fehler: "Keine Berechtigung." }, 403);

    /* Betriebssteuerung (Hauptschalter, Pause, Mitbestimmungsfrage, Notschalter, F8): nicht frei = 404 wie gutachten/erklaerer. */
    const mandant = eigenerMandant(bestand, s);
    const betriebFrei = !!mandant && !kiNotschalterGreift(s.bestand, mandant.id) && kiBetriebsEntscheidung(mandant.einstellungen, "F8") === "OK";
    if (!betriebFrei) return antwort({ fehler: "Gibt es nicht." }, 404);

    /* Nutzt die bestehende Grenze „gutachten“ (20/min je Person) ohne Eingriff in server/lib/schutz.mjs. */
    const bz = await bremse("gutachten", kennungPerson(s));
    if (!bz.frei) return zuVielAntwort(bz.wartet);

    const laenge = Number(req.headers.get("content-length") || 0);
    if (Number.isFinite(laenge) && laenge > RUMPF_MAX) return antwort({ fehler: "Anfrage zu groß." }, 413);
    const roh = await req.text();
    if (Buffer.byteLength(roh, "utf8") > RUMPF_MAX) return antwort({ fehler: "Anfrage zu groß." }, 413);
    /** @type {any} */
    let rumpf = {};
    if (roh.trim().length > 0) {
      try {
        rumpf = JSON.parse(roh);
      } catch {
        return antwort({ fehler: "Ungültiges JSON." }, 400);
      }
    }
    if (!rumpf || typeof rumpf !== "object" || Array.isArray(rumpf)) {
      return antwort({ fehler: "Ungültige Eingabedaten." }, 400);
    }
    if (zuTief(rumpf)) return antwort(zuTiefRumpf(), 400);
    if (Object.keys(rumpf).some((k) => k !== "stichtag")) {
      return antwort({ fehler: "Ungültig.", text: "Bitte höchstens einen Stichtag (JJJJ-MM-TT) senden." }, 400);
    }
    const hatStichtag = Object.prototype.hasOwnProperty.call(rumpf, "stichtag") && rumpf.stichtag !== undefined;
    if (hatStichtag && (typeof rumpf.stichtag !== "string" || !kalendertagEcht(rumpf.stichtag))) {
      return antwort({ fehler: "Ungültig.", text: "Bitte einen gültigen Stichtag (JJJJ-MM-TT) senden." }, 400);
    }

    /* Tarifprüfung auch gegen den heutigen Betriebstag: verhindert Umgehung nach einem Downgrade über einen historischen Stichtag. */
    const heute = new Date();
    if (hatStichtag) {
      const jahr = Number(rumpf.stichtag.slice(0, 4));
      const heuteJahr = heute.getUTCFullYear();
      if (!Number.isInteger(jahr) || jahr < heuteJahr - 5 || jahr > heuteJahr + 5) {
        return antwort({ fehler: "Ungültig.", text: "Bitte einen Stichtag innerhalb von ±5 Jahren senden." }, 400);
      }
    }
    if (!f8ImTarif(mandant, betriebstag(heute))) return tarifAbweisung();

    const jetzt = hatStichtag ? new Date(zeitpunktAusWanduhr(rumpf.stichtag, 12 * 60)) : heute;
    if (!Number.isFinite(jetzt.getTime())) {
      return antwort({ fehler: "Ungültig.", text: "Bitte einen gültigen Stichtag (JJJJ-MM-TT) senden." }, 400);
    }
    const sitzung = { ...s, rolle: rolleWirksam, person: String(s.person) };
    const ergebnis = schichtmodellAnalyseFuer({ m: mandant, sitzung, jetzt });
    if (!ergebnis || ergebnis.ok !== true) {
      const grund = ergebnis && ergebnis.grund;
      if (grund === "keine-berechtigung") return antwort({ fehler: "Keine Berechtigung." }, 403);
      if (grund === "tarif") return tarifAbweisung();
      if (grund === "kein-zyklus") {
        return antwort({ fehler: "Es ist keine prüfbare Schichtfolge hinterlegt.", code: "KEIN_ZYKLUS" }, 422);
      }
      return antwort({ fehler: "Die Schichtmodell-Analyse konnte nicht berechnet werden." }, 400);
    }
    return antwort(ergebnis, 200);
  } catch (e) {
    if (voruebergehend(e)) return antwort({ fehler: "Gerade nicht verfügbar.", text: "Bitte in einigen Sekunden noch einmal versuchen." }, 503);
    /* Nie der Text der Ausnahme: er könnte Plandaten oder Geheimnisse nennen. */
    await protokoll("fehler", kennungPerson(null), "schichtmodellanalyse", "Fehler in der Schichtmodell-Analyse").catch(() => {});
    return antwort({ fehler: "Serverfehler", text: "Das hat nicht geklappt. Versuch es noch einmal." }, 500);
  }
}

export const config = {
  path: PFAD,
  rumpfMax: RUMPF_MAX,
  lesegrenze: true,
};
