import { getStore } from "../lib/ablage.mjs";
import { bremse, kennung, kennungPerson, zuVielAntwort, protokoll } from "../lib/schutz.mjs";
import { bestandLesen, voruebergehend } from "../lib/bestand.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { wirksameRolle, sitzungsRolleBekannt, eigenerMandant } from "../lib/rechte.mjs";
import { rollenSitzungOhneFaktor } from "../lib/betreiber-zweifaktor.mjs";
import { sitzungBeenden, merkmalAus } from "../lib/sitzungen.mjs";
import { einsatzAuswertungAn } from "../lib/schalter.mjs";
import { einsatzUebersicht } from "../lib/einsatz-uebersicht.mjs";

/* ==========================================================================
   EINSATZAUSWERTUNG (N08C-EINSAETZE, Betreiberentscheidung 2026-12-11, C+) — interne zeitabschnittsbezogene Auswertung

     GET /api/einsatzauswertung?person=<Kennung>&monat=JJJJ-MM

   NUR LESEND: Ist-Zeit, Monatsabschluss und Lohnexport bleiben unberührt (Änderungen daran nur nach gesonderter
   Risikoprüfung). Schalter CENTRIC_EINSATZ_AUSWERTUNG (Vorgabe AUS, nur genau `true`); aus = Weg nicht eingehängt.
   Nur die Leitung persönlich (wirksame Rolle), eigener Betrieb aus der Sitzung. Jeder Abruf steht im Protokoll (Kennungen
   und Monat, keine Zeiten).
   ========================================================================== */

const store = () => getStore({ name: "centric", consistency: "strong" });
const antwort = (d, status = 200) => new Response(JSON.stringify(d), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
const gibtEsNicht = () => antwort({ fehler: "Gibt es nicht." }, 404);
const verboten = () => antwort({ fehler: "Keine Berechtigung." }, 403);
const MONAT = /^20\d{2}-(0[1-9]|1[0-2])$/;

export default async function einsatzauswertung(req) {
  const url = new URL(req.url);
  if (url.pathname !== "/api/einsatzauswertung" || !einsatzAuswertungAn()) return gibtEsNicht();
  if (req.method !== "GET") return antwort({ fehler: "Methode nicht erlaubt." }, 405);
  try {
    const s = (await arbeitssitzungLesen(req, { store: store() })).sitzung;
    if (!s) return antwort({ fehler: "Nicht angemeldet." }, 401);
    if (s.rolle === "betreiber" || !sitzungsRolleBekannt(s.rolle)
      || s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true) return verboten();
    if (typeof s.person !== "string" && typeof s.person !== "number") return verboten();

    const gelesen = await bestandLesen(store(), s.bestand);
    const bestand = gelesen && gelesen.bestand;
    const rolle = wirksameRolle(s, bestand);
    if (rollenSitzungOhneFaktor(s, rolle)) {
      await sitzungBeenden(merkmalAus(req));
      return antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
    }
    if (rolle !== "leitung") return verboten();

    const bz = await bremse("einsatzauswertung", kennungPerson(s));
    if (!bz.frei) return zuVielAntwort(bz.wartet);

    const monat = url.searchParams.get("monat") || "";
    if (!MONAT.test(monat)) return antwort({ fehler: "Ungültig.", text: "Bitte Person und Monat (JJJJ-MM) angeben." }, 400);
    const m = eigenerMandant(bestand, s);
    const person = url.searchParams.get("person");
    const p = m && Array.isArray(m.personen) ? m.personen.find((x) => x && String(x.id) === person) : null;
    if (!p) return antwort({ fehler: "Person nicht gefunden." }, 404);

    const uebersicht = einsatzUebersicht(m, p, monat);
    await protokoll("lesen", kennung(req, s), "einsatzauswertung", `Person ${String(p.id).slice(0, 40)}, Monat ${monat}`,
      { rolle, person: s.person, mandantId: m.id });
    return antwort(uebersicht);
  } catch (e) {
    if (voruebergehend(e)) return antwort({ fehler: "Gerade nicht möglich. Bitte gleich noch einmal versuchen." }, 503);
    throw e;
  }
}

export const config = { path: "/api/einsatzauswertung", aktiv: () => einsatzAuswertungAn() };
