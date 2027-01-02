import { randomBytes } from "node:crypto";
import { getStore } from "../lib/ablage.mjs";
import { bremse, kennungPerson, herkunft, herkunftErlaubt, zuVielAntwort, protokoll } from "../lib/schutz.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import { bestandLesenStreng, voruebergehend } from "../lib/bestand.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { wirksameRolle, sitzungsRolleBekannt, eigenerMandant } from "../lib/rechte.mjs";
import { rollenSitzungOhneFaktor } from "../lib/betreiber-zweifaktor.mjs";
import { sitzungBeenden, merkmalAus } from "../lib/sitzungen.mjs";
import { erfassungAn, loeschungenVermerken, raumTor } from "../lib/loeschbuch.mjs";
import { leseFolgeVon } from "../lib/anwendungsfolge.mjs";
import { heuteBerlin } from "../lib/zeiterfassung.mjs";
import { importAn, planmusterAn } from "../lib/schalter.mjs";
import { vertragszugriffLaden } from "../lib/vertragsstatus-ablage.mjs";
import { besitzAus, vorgangHolen } from "../lib/import/vorgaenge.mjs";
import { planhistorieTage } from "../lib/import/planmuster.mjs";
import { zeitraumGueltig } from "../lib/import/schichtuebernahme.mjs";
import { PLANHISTORIE_FREIGEGEBEN, PLANHISTORIE_AUFBEWAHRUNG, PLANHISTORIE_GRENZEN, planhistorieLesen, planhistorieAendern,
  planhistorieSicht, planhistorieOhne, planhistorieMonate, pruefTermin, tageZahl } from "../lib/planhistorie.mjs";

/* ==========================================================================
   HISTORISCHE DIENSTPLÄNE (IMP-7, Betreiberentscheidung 13.12.2026, 1B) — Ablage: lib/planhistorie.mjs

     GET  /api/planhistorie                                   → gespeicherte Pläne (nur lesend)
     POST /api/planhistorie { aktion: "speichern", vorgang, von, bis }   Zeitraum eines Importvorgangs der Art planhistorie
     POST /api/planhistorie { aktion: "loeschen", id?, personId? }

   Nur die WIRKSAME Leitung mit Person; Raum und Betrieb nur aus der Sitzung. Betreiber, Demo, alle anderen Rollen: 403
   (die betroffene Person sieht ihre Tage in der Auskunft nach Art. 15). Speichern nur bei PLANHISTORIE_FREIGEGEBEN und den
   beiden Schaltern der Analyse, sonst 404. Protokoll ohne Namen und Zellinhalte.
   ========================================================================== */

const store = () => getStore({ name: "centric", consistency: "strong" });
const antwort = (d, status = 200) => new Response(JSON.stringify(d), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
const fehler = (status, code, text) => antwort({ fehler: text, code }, status);

export default async function planhistorieBehandeln(req) {
  if (req.method !== "GET" && req.method !== "POST") return new Response(null, { status: 405, headers: { allow: "GET, POST" } });
  if (req.method === "POST" && !herkunftErlaubt(req)) return fehler(403, "HERKUNFT", "Diese Anfrage kommt nicht von der Anwendung.");
  try {
    const lese = await arbeitssitzungLesen(req, { store: store() });
    if (lese.vertragsSperre) {
      return antwort({
        fehler: lese.vertragsSperre.fehler,
        code: lese.vertragsSperre.code,
        ...(lese.vertragsSperre.leseUndExportNur ? { leseUndExportNur: true } : {}),
        ...(lese.vertragsSperre.exportEnde ? { exportEnde: lese.vertragsSperre.exportEnde } : {}),
      }, lese.vertragsSperre.status);
    }
    const s = lese.sitzung;
    if (!s) return fehler(401, "NICHT_ANGEMELDET", "Nicht angemeldet.");
    const verboten = () => fehler(403, "KEINE_BERECHTIGUNG", "Historische Dienstpläne sieht und verwaltet nur die Leitung.");
    if (s.rolle === "betreiber" || !sitzungsRolleBekannt(s.rolle) || s.demo === true || s.nurSicherung === true || s.intelligence === true
      || s.platzhalter === true || s.support === true || (typeof s.person !== "string" && typeof s.person !== "number"))
      return verboten();
    /* S-4: nach einer Wiederherstellung erst die dokumentierten Löschungen anwenden (nur mit CENTRIC_LOESCHBUCH). */
    const tor = await raumTor(store(), s.bestand, leseFolgeVon(s));
    if (tor) return tor;
    const gelesen = await bestandLesenStreng(store(), s.bestand);
    const bestand = gelesen && gelesen.bestand;
    const rolle = wirksameRolle(s, bestand);
    if (rollenSitzungOhneFaktor(s, rolle)) {
      await sitzungBeenden(merkmalAus(req));
      return antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
    }
    if (rolle !== "leitung") return verboten();
    const m = bestand ? eigenerMandant(bestand, { ...s, rolle }) : null;
    if (!m || m.id === undefined || m.id === null) return fehler(404, "NICHT_GEFUNDEN", "Kein Betrieb vorhanden.");

    if (req.method === "GET") {
      const heute = heuteBerlin();
      const zug = await vertragszugriffLaden(store(), {
        raum: s.bestand,
        mandantId: String(m.id),
        rolle,
        zweck: "export",
        quelle: "sitzung",
        heute,
        schalterAn: true,
      });
      if (!zug.erlaubt) {
        return antwort({
          fehler: zug.grund,
          code: zug.code,
          ...(zug.leseUndExportNur ? { leseUndExportNur: true } : {}),
          ...(zug.exportEnde ? { exportEnde: zug.exportEnde } : {}),
        }, zug.status);
      }
      const monate = planhistorieMonate(m);
      const eintraege = planhistorieSicht(await planhistorieLesen(store(), s.bestand, m.id), m.personen).map((e) => ({
        id: e.id, von: e.von, bis: e.bis, angelegtAm: e.angelegtAm, dienste: e.dienste, personen: e.personen,
        pruefTermin: pruefTermin(e.bis, monate), pruefFaellig: pruefTermin(e.bis, monate) <= heute }));
      return antwort({ aufbewahrung: { ...PLANHISTORIE_AUFBEWAHRUNG, monate }, eintraege });
    }

    const b = await bremse("schreiben", kennungPerson(s));
    if (!b.frei) return zuVielAntwort(b.wartet);
    let roh = "";
    try { roh = await req.text(); } catch { return fehler(400, "RUMPF_UNGUELTIG", "Die Anfrage ist ungültig."); }
    if (roh.length > 8192) return fehler(413, "ZU_GROSS", "Die Anfrage ist zu groß.");
    let rumpf = null;
    try { rumpf = JSON.parse(roh || "null"); } catch { return fehler(400, "RUMPF_UNGUELTIG", "Die Anfrage ist ungültig."); }
    if (!rumpf || typeof rumpf !== "object" || Array.isArray(rumpf)) return fehler(400, "RUMPF_UNGUELTIG", "Die Anfrage ist ungültig.");
    if (zuTief(rumpf)) return antwort(zuTiefRumpf(), 400);
    const wer = { weg: "planhistorie", verfahren: req.method, herkunft: herkunft(req), rolle, person: s.person, mandantId: m.id };

    if (rumpf.aktion === "loeschen") {
      const zugL = await vertragszugriffLaden(store(), {
        raum: s.bestand,
        mandantId: String(m.id),
        rolle,
        zweck: "schreiben",
        quelle: "sitzung",
        heute: heuteBerlin(),
        schalterAn: true,
      });
      if (!zugL.erlaubt) return fehler(zugL.status, zugL.code || "VERTRAG_UNLESBAR", zugL.grund);
      const idDa = rumpf.id !== undefined && rumpf.id !== null;
      const personDa = rumpf.personId !== undefined && rumpf.personId !== null;
      if ((idDa && (typeof rumpf.id !== "string" || !rumpf.id)) || (personDa && (typeof rumpf.personId !== "string" || !rumpf.personId)))
        return fehler(400, "RUMPF_UNGUELTIG", "Eintrag oder Person ist ungültig.");
      const id = idDa ? rumpf.id : null;
      const personId = personDa ? rumpf.personId : null;
      if (id === null && personId === null) return fehler(400, "RUMPF_UNGUELTIG", "Bitte einen Eintrag oder eine Person angeben.");
      let entfernt = 0;
      /** @type {Array<{art: string, raum: string, mandantId: string, eintragId: string, personId?: string}>} */
      let buch = [];
      await planhistorieAendern(store(), s.bestand, m.id, (vorher) => {
        const neu = planhistorieOhne(vorher, { id, personId });
        entfernt = tageZahl(vorher) - tageZahl(neu);
        /* Fürs Löschbuch: der ganze Eintrag bzw. die Person je betroffenem Eintrag (auch „in allen Einträgen“). */
        buch = vorher.filter((e) => (id === null || e.id === id) && (personId === null || e.personen.some((p) => String(p.personId) === personId)))
          .map((e) => ({ art: "planhistorie", raum: s.bestand, mandantId: String(m.id), eintragId: e.id, ...(personId === null ? {} : { personId }) }));
        return entfernt ? neu : null;
      });
      if (!entfernt) return fehler(404, "NICHT_GEFUNDEN", "Kein passender Eintrag.");
      if (erfassungAn()) await loeschungenVermerken(store(), buch);
      await protokoll("planhistorie", kennungPerson(s), "geloescht", `${entfernt} Tage${personId === null ? "" : " einer Person"}`, wer);
      return antwort({ ok: true, entfernt });
    }

    if (rumpf.aktion !== "speichern") return fehler(400, "RUMPF_UNGUELTIG", "Die Anfrage ist ungültig.");
    const zugS = await vertragszugriffLaden(store(), {
      raum: s.bestand,
      mandantId: String(m.id),
      rolle,
      zweck: "schreiben",
      quelle: "sitzung",
      heute: heuteBerlin(),
      schalterAn: true,
    });
    if (!zugS.erlaubt) {
      return antwort({
        fehler: zugS.grund,
        code: zugS.code,
        ...(zugS.leseUndExportNur ? { leseUndExportNur: true } : {}),
        ...(zugS.exportEnde ? { exportEnde: zugS.exportEnde } : {}),
      }, zugS.status);
    }
    if (!PLANHISTORIE_FREIGEGEBEN || !importAn() || !planmusterAn()) return fehler(404, "NICHT_GEFUNDEN", "Gibt es nicht.");
    const v = vorgangHolen(rumpf.vorgang, besitzAus({ ...s, rolle }, m.id));
    if (!v || v.art !== "planhistorie" || !v.zeilen) return fehler(404, "NICHT_GEFUNDEN", "Importvorgang nicht gefunden.");
    if (!zeitraumGueltig(rumpf.von, rumpf.bis)) return fehler(422, "ZEITRAUM_UNGUELTIG", "Der Zeitraum ist ungültig.");
    const t = planhistorieTage({ zeilen: v.zeilen, zuordnung: v.zuordnung, mandant: m, heute: heuteBerlin(), von: rumpf.von, bis: rumpf.bis });
    if (!t.ok) return fehler(422, t.code, t.nachricht);
    if (!t.personen.length) return fehler(422, "NICHTS_ZU_SPEICHERN", "In diesem Zeitraum gibt es keine vergangenen Tage zugeordneter Personen.");
    const eintrag = { id: randomBytes(12).toString("hex"), angelegtAm: new Date().toISOString(), dateiHash: v.dateiHash,
      von: rumpf.von, bis: rumpf.bis, dienste: t.dienste, personen: t.personen };
    let absage = null;
    await planhistorieAendern(store(), s.bestand, m.id, (vorher) => {
      if (vorher.some((e) => e.dateiHash === v.dateiHash && e.von === rumpf.von && e.bis === rumpf.bis))
        absage = fehler(409, "BEREITS_GESPEICHERT", "Dieser Zeitraum dieser Datei ist bereits gespeichert.");
      else if (vorher.length >= PLANHISTORIE_GRENZEN.eintraege || tageZahl([...vorher, eintrag]) > PLANHISTORIE_GRENZEN.tage)
        absage = fehler(422, "ABLAGE_VOLL", "Die Ablage für historische Pläne ist voll. Bitte zuerst alte Einträge löschen.");
      return absage ? null : [...vorher, eintrag];
    });
    if (absage) return absage;
    const zaehler = { personen: t.personen.length, tage: tageZahl([eintrag]), ohneZuordnung: t.ohneZuordnung };
    await protokoll("planhistorie", kennungPerson(s), "gespeichert", `${zaehler.personen} Personen · ${zaehler.tage} Tage`, wer);
    return antwort({ ok: true, id: eintrag.id, zaehler }, 201);
  } catch (e) {
    if (voruebergehend(e)) return fehler(503, "VORUEBERGEHEND", "Gerade nicht möglich. Bitte gleich noch einmal.");
    throw e;
  }
}

export const config = { path: "/api/planhistorie", rumpfMax: 4 * 1024, lesegrenze: true };
