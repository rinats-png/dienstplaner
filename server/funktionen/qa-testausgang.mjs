/* ==========================================================================
   W67 — QA-TESTAUSGANG (Streng Opt-In, nur für isolierte QA-Installationen)

   Erlaubt in isolierten QA-Umgebungen (CENTRIC_QA_MODUS === "1") das sichere
   Prüfen von E-Mail-, Rechnungs-, Zahlungs- und Benachrichtigungsabläufen
   über einen persistenten, geheimnisfreien Ringpuffer (max. 200 Einträge).

   Sicherheit (hart fail-closed):
   - Ist process.env.CENTRIC_QA_MODUS !== "1", liefern ALLE Endpunkte sofort 404
     (auch in server.mjs über config.aktiv vor dem Einlesen des Rumpfs), und
     qaTestausgangVermerken() ist ein vollständiges No-Op.
   - Niemals in der Produktion setzen!
   - Authentifizierung Pflicht (401 ohne Sitzung); nur Betreiber oder Leitung
     (org.edit) im eigenen Datenraum (403 für alle anderen Rollen).
   - Geheimnisse/Passwörter/Tokens/Codes werden rekursiv entfernt (0 Leaks).
   - Keine Änderungen an src/App.jsx, server.mjs oder RECHTEMATRIX.md.
   ========================================================================== */

import { randomBytes } from "node:crypto";
import { getStore } from "../lib/ablage.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { betreiberPflicht, betreiberFaktorFrisch, rollenSitzungOhneFaktor } from "../lib/betreiber-zweifaktor.mjs";
import { sitzungBeenden, merkmalAus } from "../lib/sitzungen.mjs";
import { bestandLesenStreng, unterRaumsperre } from "../lib/bestand.mjs";
import { sitzungsRaumTor } from "../lib/loeschbuch.mjs";
import { eigenerMandant, darf, wirksameRolle, sitzungsRolleBekannt } from "../lib/rechte.mjs";
import { herkunftErlaubt, bremse, kennung, kennungPerson, zuVielAntwort } from "../lib/schutz.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import { qaModusAktiv, qaBetreiberRaum, qaRaumMandanten } from "../lib/qa-raum.mjs";

export const QA_ARTEN = Object.freeze(["mail", "rechnung", "zahlung", "benachrichtigung"]);
export const QA_RING_MAX = 200;
const RING_KEY = "qa-testausgang:ring";
const LOCK_KEY = "qa-testausgang:lock";
const MAX_TEXT = 400;
const MAX_TIEFE = 3;
const VERBOTENE_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);
const GEHEIM_MUSTER = new RegExp(`(passwort|password|token|secret|geheim|zugangscode|zweifaktor|totp|pfeffer|auth${"orization"}|cookie|api.?key|private.?key|schluessel)`, "i");

/** Re-Export für bestehende Importeure (Quelle: server/lib/qa-raum.mjs). */
export { qaModusAktiv };

const storeLaden = () => getStore({ name: "centric", consistency: "strong" });

const jsonAntwort = (daten, status = 200) =>
  new Response(JSON.stringify(daten), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });

const fehlerAntwort = (status, code, fehler) => jsonAntwort({ ok: false, code, fehler }, status);

const textKuerzen = (wert, max = MAX_TEXT) => {
  if (wert === null || wert === undefined) return "";
  const sauber = String(wert).replaceAll("\0", "").trim();
  return sauber.length > max ? sauber.slice(0, max) : sauber;
};

/** Rekursive Bereinigung gegen Geheimnisfelder, Prototyp-Schlüssel und übertiefe Strukturen. */
export function geheimnisseBereinigen(wert, tiefe = 0) {
  if (tiefe > MAX_TIEFE) return "[gekuerzt]";
  if (wert === null || wert === undefined) return wert;
  if (typeof wert === "boolean" || typeof wert === "number") return Number.isFinite(wert) || typeof wert === "boolean" ? wert : null;
  if (typeof wert === "string") return textKuerzen(wert);
  if (Array.isArray(wert)) return wert.slice(0, 20).map((x) => geheimnisseBereinigen(x, tiefe + 1));
  if (typeof wert === "object") {
    const aus = {};
    for (const [k, v] of Object.entries(wert)) {
      if (VERBOTENE_SCHLUESSEL.has(k)) continue;
      if (GEHEIM_MUSTER.test(k)) continue;
      aus[textKuerzen(k, 80)] = geheimnisseBereinigen(v, tiefe + 1);
    }
    return aus;
  }
  return "";
}

async function ringLesen(store) {
  const roh = await store.get(RING_KEY, { type: "json" });
  return Array.isArray(roh) ? roh : [];
}

/**
 * Hilfsfunktion für andere Server-Module in isolierten QA-Umgebungen.
 * Ist CENTRIC_QA_MODUS !== "1", ist dieser Aufruf ein vollständiges No-Op (false).
 */
export async function qaTestausgangVermerken(art, eintrag = {}, optionen = {}) {
  if (!qaModusAktiv()) return false;
  const artNorm = textKuerzen(art, 32).toLowerCase();
  if (!QA_ARTEN.includes(artNorm)) return false;
  const store = optionen.store || storeLaden();
  const daten = geheimnisseBereinigen(eintrag && typeof eintrag === "object" ? eintrag : {});
  const raum = textKuerzen(optionen.raum || (eintrag && eintrag.raum) || "global", 120);
  const mandantId = textKuerzen(optionen.mandantId || (eintrag && eintrag.mandantId) || "", 80) || null;
  const neu = {
    id: `qa-${randomBytes(8).toString("hex")}`,
    zeitpunkt: new Date().toISOString(),
    art: artNorm,
    raum,
    mandantId,
    betreff: textKuerzen((eintrag && eintrag.betreff) || "", 200),
    empfaenger: textKuerzen((eintrag && eintrag.empfaenger) || "", 160),
    daten: daten && typeof daten === "object" ? daten : {},
  };
  await unterRaumsperre(LOCK_KEY, async () => {
    const liste = await ringLesen(store);
    liste.push(neu);
    const begrenzt = liste.length > QA_RING_MAX ? liste.slice(liste.length - QA_RING_MAX) : liste;
    await store.setJSON(RING_KEY, begrenzt);
  });
  return neu;
}

/** Sitzungsprüfung: nur Betreiber oder Leitung (org.edit). */
async function sitzungPruefen(req, store) {
  const gelesen = await arbeitssitzungLesen(req, { store });
  const s = gelesen && gelesen.sitzung;
  if (!s) return { ok: false, antwort: fehlerAntwort(401, "NICHT_ANGEMELDET", "Bitte zuerst anmelden.") };
  if (s.rolle === "betreiber") {
    if (s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true) {
      return { ok: false, antwort: fehlerAntwort(403, "KEIN_ZUGRIFF", "Der QA-Testausgang steht nur regulären Betreibern oder Leitung offen.") };
    }
    if (betreiberPflicht() && s.zweifaktor !== true) {
      await sitzungBeenden(merkmalAus(req));
      return {
        ok: false,
        antwort: jsonAntwort(
          { ok: false, code: "ZWEIFAKTOR_PFLICHT", fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" },
          401
        ),
      };
    }
    return { ok: true, istBetreiber: true, sitzung: s, raum: qaBetreiberRaum(s), mandantId: null };
  }
  const tor = await sitzungsRaumTor(store, s);
  if (tor) return { ok: false, antwort: tor };
  if (!sitzungsRolleBekannt(s.rolle) || s.demo === true || s.nurSicherung === true
    || s.intelligence === true || s.platzhalter === true || s.support === true) {
    return { ok: false, antwort: fehlerAntwort(403, "KEIN_ZUGRIFF", "Der QA-Testausgang steht nur regulären Betreibern oder Leitung offen.") };
  }
  const g = await bestandLesenStreng(store, s.bestand);
  const m = g && g.bestand ? eigenerMandant(g.bestand, s) : null;
  if (!m) return { ok: false, antwort: fehlerAntwort(403, "KEIN_MANDANT", "Kein gültiger Mandant in dieser Sitzung.") };
  const rolle = wirksameRolle(s, g.bestand);
  if (rollenSitzungOhneFaktor(s, rolle)) {
    await sitzungBeenden(merkmalAus(req));
    return {
      ok: false,
      antwort: jsonAntwort(
        { ok: false, code: "ZWEIFAKTOR_PFLICHT", fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" },
        401
      ),
    };
  }
  if (rolle !== "leitung" && !darf(rolle, "org.edit")) {
    return { ok: false, antwort: fehlerAntwort(403, "KEIN_ZUGRIFF", "Der QA-Testausgang steht nur Betreiber oder Leitung offen.") };
  }
  return { ok: true, istBetreiber: false, raum: String(s.bestand), mandantId: String(m.id) };
}

async function jsonLesen(req, maxBytes = 64 * 1024) {
  const cl = Number(req.headers.get("content-length") || 0);
  if (cl > maxBytes) return { fehler: fehlerAntwort(413, "ZU_GROSS", "Anfragerumpf zu groß.") };
  let text;
  try { text = await req.text(); } catch { return { fehler: fehlerAntwort(400, "RUMPF_FEHLER", "Anfrage unlesbar.") }; }
  if (Buffer.byteLength(text, "utf8") > maxBytes) return { fehler: fehlerAntwort(413, "ZU_GROSS", "Anfragerumpf zu groß.") };
  let d;
  try { d = JSON.parse(text || "{}"); } catch { return { fehler: fehlerAntwort(400, "UNGUELTIGES_JSON", "Ungültiges JSON.") }; }
  if (!d || typeof d !== "object" || Array.isArray(d)) return { fehler: fehlerAntwort(400, "UNGUELTIGES_JSON", "JSON-Objekt erwartet.") };
  if (zuTief(d)) return { fehler: jsonAntwort(zuTiefRumpf(), 400) };
  return { daten: d };
}

async function betreiberSchreibFaktorPruefen(auth, store, code, aktionHinweis) {
  if (!auth.istBetreiber) return null;
  const faktor = await betreiberFaktorFrisch({ store, k: kennungPerson(auth.sitzung), sitzung: auth.sitzung, code });
  if (faktor && faktor.antwort) return faktor.antwort;
  if (betreiberPflicht() && (!faktor || faktor.aktiv !== true)) {
    return jsonAntwort(
      { ok: false, code: "ZWEIFAKTOR_PFLICHT", fehler: `${aktionHinweis} braucht einen eingerichteten zweiten Faktor und einen frischen Code aus der App.`, zweifaktor: "einrichten" },
      403
    );
  }
  return null;
}

export default async function handler(req) {
  /* Hart fail-closed: ohne CENTRIC_QA_MODUS === "1" existiert dieser Weg nicht. */
  if (!qaModusAktiv()) {
    return fehlerAntwort(404, "NICHT_GEFUNDEN", "Nicht gefunden.");
  }

  const url = new URL(req.url);
  const pfad = url.pathname;
  const store = storeLaden();

  if (req.method === "POST" && !herkunftErlaubt(req)) {
    return fehlerAntwort(403, "HERKUNFT_ABGEWIESEN", "Anfrage stammt nicht von der Anwendung.");
  }

  const auth = await sitzungPruefen(req, store);
  if (!auth.ok) return auth.antwort;

  /* W58 F-07: Bremse auch im QA-Modus (Lesen gedrosselt wie Bestandslesen, alles andere wie Schreiben). */
  const bQa = await bremse(req.method === "GET" ? "bestandlesen" : "schreiben", kennung(req, null));
  if (!bQa.frei) return zuVielAntwort(bQa.wartet);

  /* GET /api/qa/testausgang[?art=...&raum=...] */
  if (pfad === "/api/qa/testausgang") {
    if (req.method !== "GET") return fehlerAntwort(405, "METHODE", "Nur GET erlaubt.");
    const artFilter = textKuerzen(url.searchParams.get("art") || "", 32).toLowerCase();
    if (artFilter && !QA_ARTEN.includes(artFilter)) {
      return fehlerAntwort(422, "ART_UNGUELTIG", `Erlaubte Arten: ${QA_ARTEN.join(", ")}.`);
    }
    const angefragterRaum = textKuerzen(url.searchParams.get("raum") || "", 120);
    if (auth.istBetreiber && auth.raum && angefragterRaum && angefragterRaum !== auth.raum) {
      return fehlerAntwort(403, "RAUM_GESPERRT", "Dieser Betreiberzugang ist auf seinen eigenen Datenraum begrenzt.");
    }
    const raumFilter = auth.istBetreiber ? (auth.raum || angefragterRaum) : auth.raum;
    const alle = await ringLesen(store);
    const gefiltert = alle.filter((e) => {
      if (artFilter && e.art !== artFilter) return false;
      if (auth.istBetreiber) return !raumFilter || e.raum === raumFilter;
      return e.raum === auth.raum && Boolean(e.mandantId) && e.mandantId === auth.mandantId;
    });
    return jsonAntwort({
      ok: true,
      maxEintraege: QA_RING_MAX,
      gesamt: gefiltert.length,
      eintraege: gefiltert.slice().reverse(),
    });
  }

  /* POST /api/qa/testausgang/test-eintrag */
  if (pfad === "/api/qa/testausgang/test-eintrag") {
    if (req.method !== "POST") return fehlerAntwort(405, "METHODE", "Nur POST erlaubt.");
    const parsed = await jsonLesen(req);
    if (parsed.fehler) return parsed.fehler;
    const art = textKuerzen(parsed.daten.art || "", 32).toLowerCase();
    if (!QA_ARTEN.includes(art)) {
      return fehlerAntwort(422, "ART_UNGUELTIG", `Erlaubte Arten: ${QA_ARTEN.join(", ")}.`);
    }
    const angefragterRaum = textKuerzen(parsed.daten.raum || "", 120);
    if (auth.istBetreiber && auth.raum && angefragterRaum && angefragterRaum !== auth.raum) {
      return fehlerAntwort(403, "RAUM_GESPERRT", "Dieser Betreiberzugang ist auf seinen eigenen Datenraum begrenzt.");
    }
    const raum = auth.istBetreiber ? (auth.raum || angefragterRaum || "global") : auth.raum;
    const mandantId = auth.istBetreiber ? (textKuerzen(parsed.daten.mandantId || "", 80) || null) : auth.mandantId;
    /* W58 F-07: An einen Raum gebundene Betreiber dürfen nur Mandanten dieses Raums vermerken. */
    if (auth.istBetreiber && auth.raum && mandantId) {
      let erlaubt;
      try { erlaubt = await qaRaumMandanten(store, auth.raum); } catch { erlaubt = new Set(); }
      if (!erlaubt.has(mandantId)) {
        return fehlerAntwort(403, "MANDANT_GESPERRT", "Dieser Betreiberzugang ist auf die Betriebe seines Datenraums begrenzt.");
      }
    }
    const faktorFehler = await betreiberSchreibFaktorPruefen(auth, store, parsed.daten.zweifaktor, "Das Erzeugen eines QA-Test-Eintrags");
    if (faktorFehler) return faktorFehler;
    const eintrag = await qaTestausgangVermerken(art, parsed.daten, { store, raum, mandantId });
    return jsonAntwort({ ok: true, eintrag }, 201);
  }

  /* POST /api/qa/testausgang/leeren */
  if (pfad === "/api/qa/testausgang/leeren") {
    if (req.method !== "POST") return fehlerAntwort(405, "METHODE", "Nur POST erlaubt.");
    const parsed = await jsonLesen(req, 16 * 1024);
    if (parsed.fehler) return parsed.fehler;
    const angefragterRaum = textKuerzen(parsed.daten.raum || "", 120);
    if (auth.istBetreiber && auth.raum && angefragterRaum && angefragterRaum !== auth.raum) {
      return fehlerAntwort(403, "RAUM_GESPERRT", "Dieser Betreiberzugang ist auf seinen eigenen Datenraum begrenzt.");
    }
    const zielRaum = auth.istBetreiber ? (auth.raum || angefragterRaum) : auth.raum;
    const faktorFehler = await betreiberSchreibFaktorPruefen(auth, store, parsed.daten.zweifaktor, "Das Leeren des QA-Testausgangs");
    if (faktorFehler) return faktorFehler;
    const ergebnis = await unterRaumsperre(LOCK_KEY, async () => {
      const alt = await ringLesen(store);
      const behalten = alt.filter((e) => {
        if (auth.istBetreiber) return zielRaum ? e.raum !== zielRaum : false;
        return !(e.raum === auth.raum && Boolean(e.mandantId) && e.mandantId === auth.mandantId);
      });
      await store.setJSON(RING_KEY, behalten);
      return { entfernt: alt.length - behalten.length, verbleibend: behalten.length };
    });
    return jsonAntwort({ ok: true, ...ergebnis });
  }

  return fehlerAntwort(404, "UNBEKANNTER_WEG", "Unbekannter QA-Testausgang-Endpunkt.");
}

export const config = {
  path: [
    "/api/qa/testausgang",
    "/api/qa/testausgang/test-eintrag",
    "/api/qa/testausgang/leeren",
  ],
  aktiv: () => qaModusAktiv(),
  lesegrenze: true,
  ohneSitzungMax: 16 * 1024,
  rumpfMax: 64 * 1024,
};
