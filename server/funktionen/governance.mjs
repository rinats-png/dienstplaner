import { getStore } from "../lib/ablage.mjs";
import { bremse, kennungPerson, zuVielAntwort, protokoll } from "../lib/schutz.mjs";
import { bestandLesen, voruebergehend } from "../lib/bestand.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { sitzungsRaumTor } from "../lib/loeschbuch.mjs";
import { wirksameRolle, sitzungsRolleBekannt, eigenerMandant } from "../lib/rechte.mjs";
import { rollenSitzungOhneFaktor } from "../lib/betreiber-zweifaktor.mjs";
import { sitzungBeenden, merkmalAus } from "../lib/sitzungen.mjs";
import { kiSteuerungLesen } from "../lib/ki-steuerung.mjs";
import { betriebstag } from "../lib/betriebszeit.mjs";
import { kiBuchungAuswerten } from "../lib/intelligence-buchung.mjs";
import { WARNSTUFEN_2027 } from "../lib/intelligence/credits-vorgaben.mjs";
import { governanceBlaetter } from "../lib/intelligence/governance.mjs";
import { geminiBetriebsStatus, geminiKundenCreditStand } from "../lib/intelligence/transport/gemini-status.mjs";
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

function kundenCreditStandAusBuchung(buchung) {
  if (!buchung || !buchung.standEingabe) return null;
  if (buchung.quelle !== "preisgestaltung") {
    return buchung.gesperrt ? null : geminiKundenCreditStand(buchung.standEingabe);
  }
  const creditsGesamt = Number.isInteger(buchung.creditsGesamt) && buchung.creditsGesamt > 0
    ? buchung.creditsGesamt
    : buchung.standEingabe.creditsGesamt;
  if (!Number.isInteger(creditsGesamt) || creditsGesamt <= 0) return null;
  const verbrauchRoh = Number(buchung.standEingabe.verbrauchCredits);
  const creditsVerbraucht = Number.isFinite(verbrauchRoh) && verbrauchRoh >= 0
    ? Math.min(creditsGesamt, Math.round(verbrauchRoh))
    : creditsGesamt;
  const creditsRest = Math.max(0, creditsGesamt - creditsVerbraucht);
  const auslastungProzent = Math.min(100, Math.round((creditsVerbraucht / creditsGesamt) * 100));
  let warnstufe = null;
  for (const schwelle of WARNSTUFEN_2027) {
    if (auslastungProzent >= schwelle) warnstufe = schwelle;
  }
  const gesperrt = buchung.gesperrt === true || creditsRest <= 0;
  const nachbuchungHinweis = gesperrt
    ? "Das monatliche Credit-Kontingent ist ausgeschöpft. Es erfolgt keine automatische kostenpflichtige Nachbuchung."
    : warnstufe === 90
      ? "Mehr als 90 % des monatlichen Credit-Kontingents sind verbraucht. Zusatzpakete können nur aktiv gebucht werden."
      : warnstufe === 75
        ? "Mehr als 75 % des monatlichen Credit-Kontingents sind verbraucht."
        : null;
  return {
    tarifId: buchung.standEingabe.tarifId,
    creditsGesamt,
    creditsVerbraucht,
    creditsRest,
    auslastungProzent,
    warnstufe,
    gesperrt,
    nachbuchungHinweis,
  };
}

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
    const buchung = kiBuchungAuswerten(mandant, betriebstag(new Date()).slice(0, 7));
    const credits = kundenCreditStandAusBuchung(buchung);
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
