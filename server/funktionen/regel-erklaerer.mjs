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
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import { mitTarifHinweis, tarifWegPruefen } from "../lib/tarif-weg.mjs";
import { funktionEintrag, rolleDarf } from "../lib/intelligence/positivliste.mjs";
import { SATZ_MAX, satzUebersetzen } from "../lib/regel-satz.mjs";
import { vorgabenKonflikte } from "../lib/vorgaben-konflikte.mjs";

/* ==========================================================================
   REGEL-ERKLÄRER (54-F16, 54-F17) — rein deterministische HTTP-Route

     POST /api/regel-uebersetzen  { satz: string, id?: string }  (F16)
     POST /api/regel-konflikte    {}                             (F17)

   Streng deterministisch: delegiert ausschließlich an `satzUebersetzen` (F16)
   und `vorgabenKonflikte` (F17) — kein Modell, kein Gateway, kein Netz, kein
   Schreiben in den Bestand. Zugriff nur nach der WIRKSAMEN Rolle gemäß
   `server/lib/intelligence/positivliste.mjs` (F16/F17: leitung, planer),
   nie Demo-, Sicherungs-, Intelligence- oder Platzhalterzugänge, nur bei
   freigegebener Betriebssteuerung (`F16` bzw. `F17`, inkl. Pause und
   Notschalter). Tarifprüfung läuft zentral über `tarif-weg.mjs` (`R16`,
   Standardmodus `protokoll` mit Hinweis-Header, `strikt` liefert 403).
   ========================================================================== */

const PFAD_UEBERSETZEN = "/api/regel-uebersetzen";
const PFAD_KONFLIKTE = "/api/regel-konflikte";
const RUMPF_MAX = 16 * 1024;
const DEFAULT_VORGABEN_ID = "vg-entwurf";
const VORGABEN_ID_MUSTER = /^[a-z0-9][a-z0-9-]{0,29}$/;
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

export default (req) => regelErklaererBehandeln(req);

/** @param {Request} req */
export async function regelErklaererBehandeln(req) {
  const url = new URL(req.url);
  const pfad = url.pathname;
  const funktion = pfad === PFAD_UEBERSETZEN ? "F16" : pfad === PFAD_KONFLIKTE ? "F17" : null;
  if (!funktion) return antwort({ fehler: "Unbekannter Pfad." }, 404);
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
    if (!rolleDarf(funktionEintrag(funktion), rolleWirksam)) return antwort({ fehler: "Keine Berechtigung." }, 403);

    /* Betriebssteuerung (Hauptschalter, Pause, Mitbestimmungsfrage, Notschalter, F16/F17): nicht frei = 404 wie gutachten/erklaerer. */
    const mandant = eigenerMandant(bestand, s);
    const betriebFrei = !!mandant && !kiNotschalterGreift(s.bestand, mandant.id) && kiBetriebsEntscheidung(mandant.einstellungen, funktion) === "OK";
    if (!betriebFrei) return antwort({ fehler: "Gibt es nicht." }, 404);

    /* Zentrale Tarifprüfung über tarif-weg.mjs (`R16`, Default `protokoll` mit Hinweis-Header; `strikt` blockiert mit 403). */
    const tarifErg = await tarifWegPruefen({
      store: store(),
      s: { ...s, rolle: rolleWirksam },
      betrieb: mandant,
      funktionsNr: "R16",
      pfad,
      art: "lesen",
      k: kennungPerson(s),
      wer: { rolle: rolleWirksam, weg: pfad, verfahren: req.method },
    });
    if (!tarifErg.ok) return tarifErg.response;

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
    } else if (funktion === "F16") {
      return antwort({ fehler: "Ungültiges JSON." }, 400);
    }

    if (!rumpf || typeof rumpf !== "object" || Array.isArray(rumpf)) {
      return antwort({ fehler: "Ungültige Eingabedaten." }, 400);
    }
    if (zuTief(rumpf)) return antwort(zuTiefRumpf(), 400);

    if (funktion === "F16") {
      if (Object.keys(rumpf).some((k) => k !== "satz" && k !== "id")) {
        return antwort({ fehler: "Ungültig.", text: "Bitte nur satz und optional id senden." }, 400);
      }
      if (!Object.prototype.hasOwnProperty.call(rumpf, "satz") || typeof rumpf.satz !== "string") {
        return antwort({ fehler: "Ungültig.", text: "Bitte einen Satz als Text senden." }, 400);
      }
      if (rumpf.satz.length > SATZ_MAX) {
        return antwort({ fehler: "Ungültig.", text: `Bitte höchstens ${SATZ_MAX} Zeichen senden.` }, 400);
      }
      const hatId = Object.prototype.hasOwnProperty.call(rumpf, "id") && rumpf.id !== undefined;
      if (hatId && (typeof rumpf.id !== "string" || !VORGABEN_ID_MUSTER.test(rumpf.id))) {
        return antwort({ fehler: "Ungültig.", text: "Bitte eine gültige Kennung senden." }, 400);
      }
      const id = hatId ? rumpf.id : DEFAULT_VORGABEN_ID;
      const ergebnis = satzUebersetzen(rumpf.satz, mandant, id);
      return mitTarifHinweis(antwort({ ok: true, funktion: "F16", ...ergebnis }, 200), tarifErg.erg);
    }

    if (Object.keys(rumpf).length > 0) {
      return antwort({ fehler: "Ungültig.", text: "Bitte keine Felder senden." }, 400);
    }
    const konflikte = vorgabenKonflikte(mandant);
    return mitTarifHinweis(antwort({ ok: true, funktion: "F17", konflikte }, 200), tarifErg.erg);
  } catch (e) {
    if (voruebergehend(e)) return antwort({ fehler: "Gerade nicht verfügbar.", text: "Bitte in einigen Sekunden noch einmal versuchen." }, 503);
    /* Nie der Text der Ausnahme: er könnte Plandaten oder Geheimnisse nennen. */
    await protokoll("fehler", kennungPerson(null), "regel-erklaerer", "Fehler im Regel-Erklärer").catch(() => {});
    return antwort({ fehler: "Serverfehler", text: "Das hat nicht geklappt. Versuch es noch einmal." }, 500);
  }
}

export const config = {
  path: [PFAD_UEBERSETZEN, PFAD_KONFLIKTE],
  rumpfMax: RUMPF_MAX,
  lesegrenze: true,
};
