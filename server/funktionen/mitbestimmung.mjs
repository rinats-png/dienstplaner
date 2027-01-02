import { getStore } from "../lib/ablage.mjs";
import { randomUUID } from "node:crypto";
import { bremse, kennung, kennungPerson, herkunftErlaubt, zuVielAntwort, protokoll } from "../lib/schutz.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import { bestandLesenStreng, voruebergehend } from "../lib/bestand.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { sitzungsRaumTor } from "../lib/loeschbuch.mjs";
import { wirksameRolle, sitzungsRolleBekannt, eigenerMandant } from "../lib/rechte.mjs";
import { rollenSitzungOhneFaktor } from "../lib/betreiber-zweifaktor.mjs";
import { sitzungBeenden, merkmalAus } from "../lib/sitzungen.mjs";
import { unterRaumsperre } from "../lib/raumsperre.mjs";
import { brGeltung } from "../lib/sicht.mjs";
import { betriebstag } from "../lib/betriebszeit.mjs";
import { mitbestimmungWorkflowSchalterAn } from "../lib/schalter.mjs";
import { mitbestimmungSchluessel, akteurAusSitzung, vorgaengeSichtbar, mitbestimmungAktion } from "../lib/mitbestimmung-weg.mjs";

/* ==========================================================================
   MITBESTIMMUNGS-WORKFLOW (PB-29, M22 W8, § 9 D-04) — formales Vorlage-, Zustimmungs- und Wirksamkeitsverfahren

     GET  /api/mitbestimmung                       die für diese Rolle sichtbaren Vorgänge des eigenen Betriebs
     POST /api/mitbestimmung  { aktion: "anlegen" | "uebergang" | "auflage", … }   (lib/mitbestimmung-weg.mjs)

   Schalter CENTRIC_MITBESTIMMUNG_WORKFLOW (Vorgabe AUS, nur genau `true`); aus = Weg nicht eingehängt (404, bevor ein Rumpf gelesen wird).
   Rechte: Leitung legt an, legt vor und dokumentiert Auflagenerfüllung; die Vertretung (Betriebsrat) stimmt zu, lehnt ab, widerruft
   und bestätigt die Wirksamkeit. Keine Zustimmung durch Fristablauf. Der Weg ist nicht tarifgebunden (gesetzliches Recht der Vertretung).
   Ablage: eigener Schlüssel je Betrieb (`mitbestimmung:<raum>:<Hash>`), unter der Raumsperre geschrieben; Raumlöschung räumt ihn mit auf.
   ========================================================================== */

const store = () => getStore({ name: "centric", consistency: "strong" });
const antwort = (d, status = 200) => new Response(JSON.stringify(d), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
const gibtEsNicht = () => antwort({ fehler: "Gibt es nicht." }, 404);
const verboten = () => antwort({ fehler: "Keine Berechtigung." }, 403);
const RUMPF_MAX = 16000;
const LESEN = new Set(["leitung", "planer", "betriebsrat"]);

export default async function mitbestimmung(req) {
  const url = new URL(req.url);
  if (url.pathname !== "/api/mitbestimmung" || !mitbestimmungWorkflowSchalterAn()) return gibtEsNicht();
  if (req.method !== "GET" && req.method !== "POST") return antwort({ fehler: "Methode nicht erlaubt." }, 405);
  if (req.method === "POST" && !herkunftErlaubt(req)) return verboten();
  try {
    const s = (await arbeitssitzungLesen(req, { store: store() })).sitzung;
    if (!s) return antwort({ fehler: "Nicht angemeldet." }, 401);
    const tor = await sitzungsRaumTor(store(), s);
    if (tor) return tor;
    if (s.rolle === "betreiber" || !sitzungsRolleBekannt(s.rolle)
      || s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true) return verboten();

    const bz = await bremse("mitbestimmung", kennungPerson(s));
    if (!bz.frei) return zuVielAntwort(bz.wartet);

    let rumpf = null;
    if (req.method === "POST") {
      const roh = await req.text();
      try { rumpf = Buffer.byteLength(roh, "utf8") <= RUMPF_MAX ? JSON.parse(roh) : null; } catch { /* ungültig */ }
      if (!rumpf || typeof rumpf !== "object" || Array.isArray(rumpf)) return antwort({ fehler: "Ungültig." }, 400);
      if (zuTief(rumpf)) return antwort(zuTiefRumpf(), 400);
    }

    /* Unter der Raumsperre: Rolle und Betrieb frisch aus dem Bestand, Vorgänge lesen und schreiben ohne Zwischenstand. */
    return await unterRaumsperre(s.bestand, async () => {
      const gelesen = await bestandLesenStreng(store(), s.bestand);
      const frisch = gelesen && gelesen.bestand;
      const rolle = wirksameRolle(s, frisch);
      if (rollenSitzungOhneFaktor(s, rolle)) {
        await sitzungBeenden(merkmalAus(req));
        return antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
      }
      if (!LESEN.has(rolle)) return verboten();
      const m = eigenerMandant(frisch, s);
      if (!m) return verboten();
      const jetzt = new Date();
      const einheit = rolle === "betriebsrat" ? brGeltung(m, s).einheit : null;
      const akteur = akteurAusSitzung({ rolle, person: s.person, einheit });
      const schluessel = mitbestimmungSchluessel(s.bestand, m.id);
      const alt = await store().get(schluessel, { type: "json" });
      const spur = { rolle, person: s.person, mandantId: m.id };
      if (alt !== null && alt !== undefined && (typeof alt !== "object" || Array.isArray(alt) || !Array.isArray(alt.vorgaenge)
        || (alt.mandantId !== undefined && String(alt.mandantId) !== String(m.id)))) {
        await protokoll("fehler", kennung(req, s), "mitbestimmung", "Ablage beschädigt", spur).catch(() => {});
        return antwort({ fehler: "Gerade nicht möglich. Bitte gleich noch einmal versuchen.", code: "ABLAGE_BESCHAEDIGT" }, 503);
      }
      const liste = alt ? alt.vorgaenge : [];
      const version = alt && typeof alt.version === "number" && Number.isInteger(alt.version) && alt.version >= 0 ? alt.version : 0;

      if (req.method === "GET") {
        await protokoll("lesen", kennung(req, s), "mitbestimmung", `Liste, ${liste.length} Vorgänge`, spur);
        const res = antwort({ version, vorgaenge: vorgaengeSichtbar(liste, akteur, betriebstag(jetzt)) });
        res.headers.set("etag", `"mb-${version}"`);
        return res;
      }
      if (rumpf.erwarteteVersion !== undefined && rumpf.erwarteteVersion !== version) {
        await protokoll("schreiben", kennung(req, s), "abgewiesen", "Mitbestimmung: VERSION_KONFLIKT", spur);
        return antwort({ fehler: "Der Stand wurde zwischenzeitlich geändert. Bitte neu laden.", text: "Der Stand wurde zwischenzeitlich geändert. Bitte neu laden.", code: "VERSION_KONFLIKT", version }, 409);
      }
      const r = mitbestimmungAktion(liste, rumpf, { akteur, jetzt, id: `mb-${randomUUID()}` });
      if (!r.ok) {
        await protokoll("schreiben", kennung(req, s), "abgewiesen", `Mitbestimmung: ${r.code}`, spur);
        return antwort({ fehler: r.fehler, text: r.fehler, code: r.code }, r.status);
      }
      const neuVersion = version + 1;
      await store().setJSON(schluessel, { v: 1, version: neuVersion, mandantId: m.id, vorgaenge: r.liste });
      await protokoll("schreiben", kennung(req, s), "mitbestimmung",
        `${rumpf.aktion} · ${String(r.vorgang.id).slice(0, 40)} · ${r.vorgang.status}`, spur);
      const res = antwort({ ok: true, version: neuVersion, vorgang: r.vorgang });
      res.headers.set("etag", `"mb-${neuVersion}"`);
      return res;
    });
  } catch (e) {
    if (voruebergehend(e)) return antwort({ fehler: "Gerade nicht möglich. Bitte gleich noch einmal versuchen." }, 503);
    throw e;
  }
}

export const config = { path: "/api/mitbestimmung", aktiv: () => mitbestimmungWorkflowSchalterAn(), lesegrenze: true, rumpfMax: RUMPF_MAX };
