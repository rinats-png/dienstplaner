import { getStore } from "../lib/ablage.mjs";
import { bremse, kennungPerson, zuVielAntwort, protokoll } from "../lib/schutz.mjs";
import { bestandLesen, voruebergehend } from "../lib/bestand.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { sitzungsRaumTor } from "../lib/loeschbuch.mjs";
import { wirksameRolle, sitzungsRolleBekannt, eigenerMandant } from "../lib/rechte.mjs";
import { rollenSitzungOhneFaktor } from "../lib/betreiber-zweifaktor.mjs";
import { sitzungBeenden, merkmalAus } from "../lib/sitzungen.mjs";
import { kiSteuerungLesen } from "../lib/ki-steuerung.mjs";
import { governanceBlaetter } from "../lib/intelligence/governance.mjs";
import { geminiBetriebsStatus, geminiKundenCreditStand } from "../lib/intelligence/transport/gemini-server.mjs";
import { RANGFOLGE } from "../lib/engine/planer.mjs";

/* ==========================================================================
   INTELLIGENCE — ERKLÄR- UND ÄNDERUNGSBLATT (WP-I36)

     GET /api/governance   { stand, erklaerblatt, aenderungsblatt }

   Die Konstante GOVERNANCE_AN (seit 17.12.2026 an; aus = 404 vor jeder Prüfung, `config.aktiv`) sperrt die ganze Route für alle
   drei Rollen (Leitung, Planung, Betriebsrat), nicht nur die Einsicht des Betriebsrats (Betreiberfreigabe zur Aktivierung vom
   17.12.2026). Nur Leitung, Planung und Betriebsrat nach der WIRKSAMEN Rolle (wie die
   Transparenzansicht); Raum und Betrieb stammen nur aus der Sitzung. Nur Angaben über die Systeme und ihre Einstellungen,
   keine Personen-, Plan- oder Leistungsdaten. Kein Modell, kein Netz, kein Schreiben.
   ========================================================================== */

/** Harte Konstante, nicht über die Umgebung schaltbar. AN seit 17.12.2026 (Betreiberfreigabe zur Aktivierung vom 17.12.2026;
    nur Angaben über die Systeme und ihre Einstellungen, kein Modell, kein Netz, kein Schreiben). Nur Prüfungen übergeben `an`. */
export const GOVERNANCE_AN = true;

const store = () => getStore({ name: "centric", consistency: "strong" });
const antwort = (d, status = 200) => new Response(JSON.stringify(d), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

export default (req) => governanceBehandeln(req);

/** @param {Request} req @param {boolean} [an] nur für Prüfungen (Vorgabe GOVERNANCE_AN) */
export async function governanceBehandeln(req, an = GOVERNANCE_AN) {
  if (new URL(req.url).pathname !== "/api/governance") return antwort({ fehler: "Unbekannter Pfad." }, 404);
  if (req.method !== "GET") return antwort({ fehler: "Methode nicht erlaubt." }, 405);
  if (an !== true) return antwort({ fehler: "Gibt es nicht." }, 404);

  try {
    const s = (await arbeitssitzungLesen(req, { store: store() })).sitzung;
    if (!s) return antwort({ fehler: "Nicht angemeldet." }, 401);
    /* BE-E7b: Löschbuch-Freigabe des Raums, bevor der Raum gelesen wird (Schalter aus: kein Lesen, null). */
    const tor = await sitzungsRaumTor(store(), s);
    if (tor) return tor;
    if (s.rolle === "betreiber" || !sitzungsRolleBekannt(s.rolle) || s.demo === true || s.nurSicherung === true
      || s.intelligence === true || s.platzhalter === true) return antwort({ fehler: "Keine Berechtigung." }, 403);

    const gelesen = await bestandLesen(store(), s.bestand);
    const bestand = gelesen && gelesen.bestand;
    const rolle = wirksameRolle(s, bestand);
    if (rollenSitzungOhneFaktor(s, rolle)) {
      await sitzungBeenden(merkmalAus(req));
      return antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
    }
    const mandant = eigenerMandant(bestand, s);
    const blaetter = mandant ? governanceBlaetter(kiSteuerungLesen(mandant.einstellungen), rolle, RANGFOLGE) : null;
    if (!blaetter) return antwort({ fehler: "Keine Berechtigung." }, 403);

    const bz = await bremse("governance", kennungPerson(s));
    if (!bz.frei) return zuVielAntwort(bz.wartet);
    const kiAnbieterBereit = geminiBetriebsStatus(process.env).bereit;
    const buchung = mandant && mandant.intelligenceBuchung && typeof mandant.intelligenceBuchung === "object"
      ? mandant.intelligenceBuchung
      : null;
    const credits = buchung
      ? geminiKundenCreditStand({
        tarifId: buchung.tarif,
        zusatzpakete: Number.isInteger(buchung.zusatzpakete) ? buchung.zusatzpakete : 0,
        verbrauchCredits: Number.isFinite(buchung.verbrauchCredits) ? buchung.verbrauchCredits : 0,
      })
      : null;
    return antwort({ ...blaetter, kiAnbieterBereit, ...(credits ? { credits } : {}) });
  } catch (e) {
    if (voruebergehend(e)) return antwort({ fehler: "Gerade nicht verfügbar.", text: "Bitte in einigen Sekunden noch einmal versuchen." }, 503);
    await protokoll("fehler", kennungPerson(null), "governance", "Fehler im Erklär- und Änderungsblatt").catch(() => {});
    return antwort({ fehler: "Serverfehler", text: "Das hat nicht geklappt. Versuch es noch einmal." }, 500);
  }
}

export const config = {
  path: ["/api/governance"],
  aktiv: () => GOVERNANCE_AN === true,
  lesegrenze: true,
};
