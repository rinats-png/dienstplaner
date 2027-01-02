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
import { einsatzAuswertungAn } from "../lib/schalter.mjs";
import { einsatzAuswertungFreigegeben, EINSATZ_AUSWERTUNG_NICHT_AKTIVIERT } from "../lib/entwurfsmodell-aktivierung.mjs";
import { mitTarifHinweis, tarifWegPruefen } from "../lib/tarif-weg.mjs";
import { einsatzUebersicht } from "../lib/einsatz-uebersicht.mjs";
import { unterRaumsperre } from "../lib/raumsperre.mjs";
import { verknuepfteImBetrieb } from "../lib/personenverknuepfung.mjs";
import { selbeIdentitaet } from "../lib/lohnfreigabe-vergabe.mjs";
import { aktivePerson } from "../lib/personengueltig.mjs";
import { betriebstag } from "../lib/betriebszeit.mjs";
import { nachweiseFaellig } from "../lib/einsatz-nachweis-ablage.mjs";
import { nachweisSchluessel, nachweisErfassen, nachweisEntscheiden, entscheidungsweg, leitungen, heuteDieselbe, nachweisBefunde } from "../lib/einsatz-nachweis.mjs";

/* ==========================================================================
   EINSATZAUSWERTUNG (N08C-EINSAETZE, Betreiberentscheidung 2026-12-11, C+) — interne zeitabschnittsbezogene Auswertung

     GET /api/einsatzauswertung?person=<Kennung>&monat=JJJJ-MM

     GET  /api/einsatzauswertung?nachweise=1     Nachweise (Leitung: alle des Betriebs; sonst nur die eigenen)
     POST /api/einsatzauswertung                 { aktion: "erfassen" | "entscheiden", … } (lib/einsatz-nachweis.mjs)

   Ist-Zeit, Monatsabschluss und Lohnexport bleiben in jedem Weg unberührt (Änderungen daran nur nach gesonderter
   Risikoprüfung). Schalter CENTRIC_EINSATZ_AUSWERTUNG (Vorgabe AUS, nur genau `true`); aus = Weg nicht eingehängt.
   Die Auswertung nur für die Leitung persönlich (wirksame Rolle), eigener Betrieb aus der Sitzung. Jeder Abruf steht im Protokoll (Kennungen
   und Monat, keine Zeiten).
   ========================================================================== */

const store = () => getStore({ name: "centric", consistency: "strong" });
const antwort = (d, status = 200) => new Response(JSON.stringify(d), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
const gibtEsNicht = () => antwort({ fehler: "Gibt es nicht." }, 404);
const verboten = () => antwort({ fehler: "Keine Berechtigung." }, 403);
const nichtAktiviert = () => antwort({ ok: false, code: EINSATZ_AUSWERTUNG_NICHT_AKTIVIERT,
  fehler: "Die Einsatzauswertung ist für diesen Betrieb nicht freigeschaltet. Bitte zuerst den Mitbestimmungsnachweis erfassen und die Freischaltung mit zweitem Faktor aktivieren." }, 403);
const RUMPF_MAX = 4000;

const personOk = (x) => (typeof x === "string" && x.trim().length > 0) || (typeof x === "number" && Number.isFinite(x));
const ablageFehler = () => antwort({ fehler: "Gerade nicht möglich. Bitte gleich noch einmal versuchen.", code: "ABLAGE_BESCHAEDIGT" }, 503);

/* Lesen, Erfassen, Entscheiden der Nachweise. Unter der Raumsperre: Monatsabschluss und Leitungsliste können sich
   zwischen Prüfung und Ablegen nicht ändern. */
async function nachweise(req, s, rumpf) {
  const wer = String(s.person);
  return unterRaumsperre(s.bestand, async () => {
    const gelesen = await bestandLesenStreng(store(), s.bestand);
    const frisch = gelesen && gelesen.bestand;
    const rolleFrisch = wirksameRolle(s, frisch);
    if (rollenSitzungOhneFaktor(s, rolleFrisch)) {
      await sitzungBeenden(merkmalAus(req));
      return antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
    }
    if (rolleFrisch === "betreiber" || rolleFrisch === "betriebsrat" || !sitzungsRolleBekannt(rolleFrisch)) return verboten();
    const m = eigenerMandant(frisch, s);
    const jetzt = new Date();
    if (!m || !aktivePerson(m, wer, betriebstag(jetzt))) return verboten();
    const spur = { rolle: rolleFrisch, person: s.person, mandantId: m.id };
    if (!einsatzAuswertungFreigegeben(m)) {
      await protokoll(rumpf ? "schreiben" : "lesen", kennung(req, s), "abgewiesen", "Einsatzauswertung: nicht freigeschaltet", spur).catch(() => {});
      return nichtAktiviert();
    }
    const tarifNW = await tarifWegPruefen({
      store: store(),
      s: { ...s, rolle: rolleFrisch },
      betrieb: m,
      funktionsNr: "S11",
      stichtag: betriebstag(jetzt),
      pfad: "/api/einsatzauswertung",
      art: rumpf ? "schreiben" : "lesen",
      k: kennung(req, s),
      wer: { rolle: rolleFrisch, weg: "/api/einsatzauswertung", verfahren: req.method },
    });
    if (!tarifNW.ok) return tarifNW.response;
    const leitung = rolleFrisch === "leitung";
    const schluessel = nachweisSchluessel(s.bestand, m.id);
    let alt;
    try {
      alt = await store().get(schluessel, { type: "json" });
    } catch {
      await protokoll("fehler", kennung(req, s), "einsatznachweis", "Ablage unlesbar", spur).catch(() => {});
      return ablageFehler();
    }
    if (alt !== null && alt !== undefined && (typeof alt !== "object" || Array.isArray(alt) || !Array.isArray(alt.eintraege)
      || (alt.mandantId !== undefined && String(alt.mandantId) !== String(m.id))
      || alt.eintraege.some((e) => !e || typeof e !== "object" || Array.isArray(e)))) {
      await protokoll("fehler", kennung(req, s), "einsatznachweis", "Ablage beschädigt", spur).catch(() => {});
      return ablageFehler();
    }
    let liste = alt ? alt.eintraege : [];

    /* Zwei Zugänge derselben Person zählen als eine (Personalnummer, auch eine frühere). */
    const leiter = leitungen(m, betriebstag(jetzt));
    const ids = new Set([wer, ...leiter, ...liste.flatMap((e) => [e.personId, e.erfasstVon]).filter((x) => x !== undefined && x !== null)]);
    const gruppe = new Map([[wer, await verknuepfteImBetrieb(store(), s.bestand, m, wer)]]);
    for (const id of ids) {
      const k = String(id);
      if (!gruppe.has(k)) gruppe.set(k, await verknuepfteImBetrieb(store(), s.bestand, m, id));
    }
    const gleich = (a, b) => selbeIdentitaet(m, a, b) || !!gruppe.get(String(a))?.has(String(b)) || !!gruppe.get(String(b))?.has(String(a));
    const sicht = (e) => ({ ...e, befunde: nachweisBefunde(m, e), weg: leitung && e.status === "erfasst" ? entscheidungsweg(e, wer, leiter, gleich, heuteDieselbe(m)) : null });

    if (!rumpf) {
      const eigene = leitung ? liste : liste.filter((e) => e.personId === wer);
      await protokoll("lesen", kennung(req, s), "einsatznachweis", `Liste, ${eigene.length} Einträge`, spur);
      /* Für die Löschlauf-Vorschau der Leitung: was davon heute fällig ist. */
      const f = leitung ? await nachweiseFaellig(store(), s.bestand, m, betriebstag(jetzt)) : null;
      return mitTarifHinweis(antwort({ nachweise: eigene.map(sicht), ...(f && (f.entfernt || f.geleert) ? { faellig: f } : {}) }), tarifNW.erg);
    }
    const r = rumpf.aktion === "erfassen" ? nachweisErfassen(liste, m, { wer, leitung, rumpf, jetzt, id: randomUUID() })
      : rumpf.aktion === "entscheiden" && leitung ? nachweisEntscheiden(liste, m, { wer, rumpf, jetzt, gleich })
      : { ok: false, status: rumpf.aktion === "entscheiden" ? 403 : 422, code: "AKTION", fehler: "Das ist hier nicht möglich." };
    if (!r.ok) {
      await protokoll("schreiben", kennung(req, s), "abgewiesen", `Einsatznachweis: ${r.code}`, spur);
      return antwort({ fehler: r.fehler, text: r.fehler, code: r.code }, r.status);
    }
    liste = r.liste;
    await store().setJSON(schluessel, { v: 1, mandantId: m.id, eintraege: liste });
    const was = r.eintrag.status + (r.eintrag.selbstbestaetigt ? " (Selbstbestätigung)" : "")
      + (nachweisBefunde(m, r.eintrag).some((b) => b.art === "schwerwiegend") ? " · schwerwiegender Befund" : "");
    await protokoll("schreiben", kennung(req, s), "einsatznachweis", `${was} · Person ${String(r.eintrag.personId).slice(0, 40)}`, spur);
    return mitTarifHinweis(antwort({ ok: true, nachweis: sicht(r.eintrag) }), tarifNW.erg);
  });
}

const MONAT = /^20\d{2}-(0[1-9]|1[0-2])$/;

export default async function einsatzauswertung(req) {
  const url = new URL(req.url);
  if (url.pathname !== "/api/einsatzauswertung" || !einsatzAuswertungAn()) return gibtEsNicht();
  if (req.method !== "GET" && req.method !== "POST") return antwort({ fehler: "Methode nicht erlaubt." }, 405);
  if (req.method === "POST" && !herkunftErlaubt(req)) return verboten();
  try {
    const s = (await arbeitssitzungLesen(req, { store: store() })).sitzung;
    if (!s) return antwort({ fehler: "Nicht angemeldet." }, 401);
    /* BE-E7b: Löschbuch-Freigabe des Raums, bevor der Raum gelesen wird (Schalter aus: kein Lesen, null). */
    const tor = await sitzungsRaumTor(store(), s);
    if (tor) return tor;
    if (s.rolle === "betreiber" || !sitzungsRolleBekannt(s.rolle)
      || s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true) return verboten();
    if (!personOk(s.person)) return verboten();

    const gelesen = await bestandLesenStreng(store(), s.bestand);
    const bestand = gelesen && gelesen.bestand;
    const rolle = wirksameRolle(s, bestand);
    if (rollenSitzungOhneFaktor(s, rolle)) {
      await sitzungBeenden(merkmalAus(req));
      return antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
    }
    const nachweisWeg = req.method === "POST" || url.searchParams.get("nachweise") === "1";
    if (rolle !== "leitung" && !(nachweisWeg && rolle !== "betreiber" && rolle !== "betriebsrat" && sitzungsRolleBekannt(rolle))) return verboten();

    const bz = await bremse("einsatzauswertung", kennungPerson(s));
    if (bz.fehler) return antwort({ fehler: "Gerade nicht möglich. Bitte gleich noch einmal versuchen." }, 503);
    if (!bz.frei) return zuVielAntwort(bz.wartet);

    if (req.method === "POST") {
      const roh = await req.text();
      let rumpf = null;
      try { rumpf = Buffer.byteLength(roh, "utf8") <= RUMPF_MAX ? JSON.parse(roh) : null; } catch { /* ungültig */ }
      if (!rumpf || typeof rumpf !== "object" || Array.isArray(rumpf)) return antwort({ fehler: "Ungültig." }, 400);
      if (zuTief(rumpf)) return antwort(zuTiefRumpf(), 400);
      return await nachweise(req, s, rumpf);
    }
    if (nachweisWeg) return await nachweise(req, s, null);

    const monat = url.searchParams.get("monat") || "";
    const person = url.searchParams.get("person");
    if (!MONAT.test(monat) || !person || !person.trim()) {
      return antwort({ fehler: "Ungültig.", text: "Bitte Person und Monat (JJJJ-MM) angeben." }, 400);
    }
    const m = eigenerMandant(bestand, s);
    const jetzt = new Date();
    if (!m || !aktivePerson(m, String(s.person), betriebstag(jetzt))) return verboten();
    if (!einsatzAuswertungFreigegeben(m)) {
      await protokoll("lesen", kennung(req, s), "abgewiesen", "Einsatzauswertung: nicht freigeschaltet",
        { rolle, person: s.person, mandantId: m.id }).catch(() => {});
      return nichtAktiviert();
    }
    const p = Array.isArray(m.personen) ? m.personen.find((x) => x && String(x.id) === person) : null;
    if (!p) return antwort({ fehler: "Person nicht gefunden." }, 404);
    const tarifEA = await tarifWegPruefen({
      store: store(),
      s: { ...s, rolle },
      betrieb: m,
      funktionsNr: "S11",
      stichtag: betriebstag(jetzt),
      pfad: "/api/einsatzauswertung",
      art: "lesen",
      k: kennung(req, s),
      wer: { rolle, weg: "/api/einsatzauswertung", verfahren: req.method },
    });
    if (!tarifEA.ok) return tarifEA.response;

    const uebersicht = einsatzUebersicht(m, p, monat);
    await protokoll("lesen", kennung(req, s), "einsatzauswertung", `Person ${String(p.id).slice(0, 40)}, Monat ${monat}`,
      { rolle, person: s.person, mandantId: m.id });
    return mitTarifHinweis(antwort(uebersicht), tarifEA.erg);
  } catch (e) {
    if (voruebergehend(e)) return antwort({ fehler: "Gerade nicht möglich. Bitte gleich noch einmal versuchen." }, 503);
    throw e;
  }
}

export const config = { path: "/api/einsatzauswertung", aktiv: () => einsatzAuswertungAn(), lesegrenze: true, rumpfMax: RUMPF_MAX };
