import { getStore } from "../lib/ablage.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { sitzungsRaumTor } from "../lib/loeschbuch.mjs";
import { bremse, vermerkeZuruecknehmen, eigeneVermerkeZuruecknehmen, kennungNachweisPerson, herkunftErlaubt, zuVielAntwort, protokoll } from "../lib/schutz.mjs";
import { einladungNachweisOhneGesamt, einladungStapelAn } from "../lib/schalter.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import { einladungRechtePruefen, frischeBestaetigung } from "../lib/einladungen.mjs";
import { kandidaten, stapelStarten, stapelStand, stapelSteuern, STAPEL_MAX } from "../lib/einladung-stapel.mjs";
import { leitungSitzung } from "./einladung.mjs";
import { heuteBerlin } from "../lib/zeiterfassung.mjs";
import { vertragszugriffLaden } from "../lib/vertragsstatus-ablage.mjs";

/* ==========================================================================
   STAPELEINLADUNG (Schalter CENTRIC_EINLADUNG_STAPEL; Vorgabe aus, dann gibt es den Weg nicht)

     POST /api/einladung/stapel   Leitung (Rollenvergabe, wie Einladungen): { aktion, … }
       vorschau     → { personen: [{ id, name, rolle, stand }], vorschau }   nur lesend; stand: einladbar | hat-zugang |
                      offene-einladung | keine-adresse | adresse-unbestaetigt
       start        { personIds?: [..] | alle: true, ausgenommen?: [..], ersetzen?: bool, bestaetigung }
                    → { ok, id }; die frische Bestätigung wie beim Ausstellen (B1), einmal für den ganzen Stapel
       status       → { stapel: null | { id, status, gesamt, bearbeitet, zaehler, restSekunden, posten, … } }
       wiederholen  Fehler zurück in die Warteschlange (nur Personen mit Fehler; Erledigte nie)
       abbrechen    nicht Begonnene werden nicht mehr bearbeitet
       fortsetzen   einen angehaltenen Stapel unter der Berechtigung der fortsetzenden Person weiterführen

   Die Arbeit selbst macht der Takt im Server (lib/einladung-stapel.mjs, stapelLauf). Hier: Herkunft, Rumpf, Sitzung
   (arbeitssitzungLesen über leitungSitzung in einladung.mjs), zweiter Faktor unter Pflicht mit der WIRKSAMEN Rolle, Bremse
   und Protokoll. Der Start zählt wie EINE Einzeleinladung gegen `einladung` (und mit Nachweis gegen `einladung-nachweis`);
   die Schlange danach hält die Grenze ein, ohne sie auszulösen. Betrieb und Raum kommen aus der Sitzung, nie aus dem Rumpf.
   ========================================================================== */

const RUMPF_MAX = 24 * 1024;
const store = () => getStore({ name: "centric", consistency: "strong" });
const antwort = (d, status = 200) => new Response(JSON.stringify(d), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

async function rumpfLesen(req) {
  if (Number(req.headers.get("content-length") || 0) > RUMPF_MAX) return { antwort: antwort({ fehler: "Anfrage zu groß." }, 413) };
  let text;
  try { text = await req.text(); } catch {
    return { antwort: antwort({ fehler: "Die Anfrage konnte nicht vollständig gelesen werden." }, 400) };
  }
  if (Buffer.byteLength(text, "utf8") > RUMPF_MAX) return { antwort: antwort({ fehler: "Anfrage zu groß." }, 413) };
  try {
    const daten = JSON.parse(text || "{}");
    if (!daten || typeof daten !== "object" || Array.isArray(daten)) return { antwort: antwort({ fehler: "Der Rumpf muss ein JSON-Objekt sein." }, 400) };
    if (zuTief(daten)) return { antwort: antwort(zuTiefRumpf(), 400) };
    return { daten };
  } catch { return { antwort: antwort({ fehler: "Der Rumpf ist kein gültiges JSON." }, 400) }; }
}

const LESEN = new Set(["vorschau", "status"]);
const STEUERN = new Set(["wiederholen", "abbrechen", "fortsetzen"]);

export default async (req) => {
  if (req.method !== "POST") return antwort({ fehler: "Nur POST." }, 405);
  if (!herkunftErlaubt(req)) return antwort({ fehler: "Diese Anfrage kommt nicht von der Anwendung." }, 403);
  const ablage = store();

  try {
    /* Authentifizierung vor Rumpflesen und Aktionsprüfung (fail-closed: unauthentifiziert immer 401 statt 400). */
    const vorabLese = await arbeitssitzungLesen(req, { store: ablage });
    if (vorabLese.vertragsSperre) {
      return antwort({
        fehler: vorabLese.vertragsSperre.fehler,
        code: vorabLese.vertragsSperre.code,
        ...(vorabLese.vertragsSperre.leseUndExportNur ? { leseUndExportNur: true } : {}),
        ...(vorabLese.vertragsSperre.exportEnde ? { exportEnde: vorabLese.vertragsSperre.exportEnde } : {}),
      }, vorabLese.vertragsSperre.status);
    }
    const vorab = vorabLese.sitzung;
    if (!vorab) return antwort({ fehler: "Nicht angemeldet." }, 401);
    const tor = await sitzungsRaumTor(ablage, vorab);
    if (tor) return tor;
    if (vorab.rolle !== "betreiber" && vorab.demo !== true && vorab.mandantId) {
      const zugV = await vertragszugriffLaden(ablage, {
        raum: vorab.bestand,
        mandantId: String(vorab.mandantId),
        rolle: vorab.rolle,
        zweck: "schreiben",
        quelle: "sitzung",
        heute: heuteBerlin(),
        schalterAn: true,
      });
      if (!zugV.erlaubt) {
        return antwort({
          fehler: zugV.grund,
          code: zugV.code,
          ...(zugV.leseUndExportNur ? { leseUndExportNur: true } : {}),
          ...(zugV.exportEnde ? { exportEnde: zugV.exportEnde } : {}),
        }, zugV.status);
      }
    }
    const r = await rumpfLesen(req);
    if (r.antwort) return r.antwort;
    const rumpf = r.daten;
    const aktion = typeof rumpf.aktion === "string" ? rumpf.aktion : "";
    if (!LESEN.has(aktion) && !STEUERN.has(aktion) && aktion !== "start") return antwort({ fehler: "Unbekannte Aktion." }, 400);

    /* Lastgrenze je Person (wie Einzeleinladung): Lesen zählt gegen `lesen`, alles andere gegen `schreiben`. */
    const l = await leitungSitzung(req, ablage, "einladung/stapel", LESEN.has(aktion) ? "lesen" : "schreiben", !LESEN.has(aktion));
    if ("antwort" in l) return l.antwort;
    const { s, k, bestand, wer } = l;

    /* N-1: zuerst die Rechte. Wer keine Rollenvergabe hat, bekommt immer dieselbe Antwort. */
    const v = einladungRechtePruefen(s, bestand);
    if (!v.ok) {
      await protokoll("einladung", k, "abgewiesen", `stapel: ${v.grund}`, wer);
      return antwort({ fehler: v.fehler }, v.status);
    }

    if (aktion === "vorschau") {
      const d = await kandidaten(ablage, { sitzung: s, bestand });
      if (!d.ok) return antwort({ fehler: d.fehler }, d.status);
      return antwort({ ok: true, personen: d.personen, vorschau: d.vorschau, auswahlStand: d.auswahlStand, hoechstens: STAPEL_MAX });
    }
    if (aktion === "status") {
      const d = await stapelStand(ablage, { sitzung: s, bestand });
      if (!d.ok) return antwort({ fehler: d.fehler }, d.status);
      return antwort({ ok: true, stapel: d.stapel });
    }
    if (STEUERN.has(aktion)) {
      const d = await stapelSteuern(ablage, { aktion, stapelId: rumpf.stapelId, sitzung: s, bestand, k });
      if (!d.ok) { await protokoll("einladung", k, "abgewiesen", `stapel ${aktion}: ${d.grund}`, wer); return antwort({ fehler: d.fehler }, d.status); }
      return antwort({ ok: true, geaendert: d.geaendert });
    }

    /* ------------------------------ start ------------------------------ */
    /* Dieselbe Reihenfolge wie beim Ausstellen (einladung.mjs): Nachweisbremse, Raumbremse, frische Bestätigung. */
    const best = rumpf.bestaetigung && typeof rumpf.bestaetigung === "object" ? rumpf.bestaetigung : {};
    const mitNachweis = ["zweifaktor", "zugangscode", "passwort"].some((x) => typeof best[x] === "string" && best[x] !== "");
    let bn = null;
    if (mitNachweis) {
      bn = await bremse("einladung-nachweis", k, undefined, { nurHerkunft: einladungNachweisOhneGesamt() });
      if (bn.fehler) {
        await eigeneVermerkeZuruecknehmen(bn);
        await protokoll("einladung", k, "fehler", "stapel: Nachweisbremse nicht prüfbar");
        return antwort({ fehler: "Der Stapel lässt sich gerade nicht prüfen. Bitte später erneut versuchen." }, 503);
      }
      if (!bn.frei) {
        await vermerkeZuruecknehmen({ zurueck: bn.vermerke });
        await protokoll("einladung", k, "gebremst", bn.grund);
        return zuVielAntwort(bn.wartet);
      }
      const bnp = await bremse("einladung-nachweis-person", kennungNachweisPerson(s));
      if (bnp.fehler) {
        await eigeneVermerkeZuruecknehmen(bn);
        await eigeneVermerkeZuruecknehmen(bnp);
        await protokoll("einladung", k, "fehler", "stapel: Personenbremse nicht prüfbar");
        return antwort({ fehler: "Der Stapel lässt sich gerade nicht prüfen. Bitte später erneut versuchen." }, 503);
      }
      if (!bnp.frei) {
        await vermerkeZuruecknehmen(bn);
        await protokoll("einladung", k, "gebremst", bnp.grund);
        return zuVielAntwort(bnp.wartet);
      }
    }
    const bz = await bremse("einladung", k);
    if (bz.fehler) {
      await eigeneVermerkeZuruecknehmen(bn);
      await eigeneVermerkeZuruecknehmen(bz);
      await protokoll("einladung", k, "fehler", "stapel: Einladungsbremse nicht prüfbar");
      return antwort({ fehler: "Der Stapel lässt sich gerade nicht prüfen. Bitte später erneut versuchen." }, 503);
    }
    if (!bz.frei) {
      await vermerkeZuruecknehmen(bn);
      await protokoll("einladung", k, "gebremst", bz.grund);
      return zuVielAntwort(bz.wartet);
    }
    const f = await frischeBestaetigung(ablage, { sitzung: s, bestaetigung: rumpf.bestaetigung, k });
    if (f.ok) await vermerkeZuruecknehmen(bn);
    if (!f.ok) {
      await protokoll("einladung", k, "abgewiesen", `stapel: ${f.grund}`, wer);
      return antwort({ fehler: f.fehler, ...("bestaetigung" in f ? { bestaetigung: f.bestaetigung } : {}) }, f.status);
    }
    const d = await stapelStarten(ablage, { sitzung: s, bestand, personIds: rumpf.personIds, alle: rumpf.alle,
      auswahlStand: rumpf.auswahlStand, ausgenommen: rumpf.ausgenommen, ersetzen: rumpf.ersetzen, k });
    if (!d.ok) { await protokoll("einladung", k, "abgewiesen", `stapel start: ${d.grund}`, wer); return antwort({ fehler: d.fehler }, d.status); }
    return antwort({ ok: true, id: d.id });
  } catch {
    return antwort({ fehler: "Interner Fehler." }, 500);
  }
};

export const config = { path: "/api/einladung/stapel", rumpfMax: RUMPF_MAX, aktiv: () => einladungStapelAn(), lesegrenze: true };
