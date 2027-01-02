import { getStore } from "../lib/ablage.mjs";
import { bremse, vermerkeZuruecknehmen, eigeneVermerkeZuruecknehmen, kennung, kennungPerson, kennungNachweisPerson, kennungBetrieb, herkunftErlaubt, zuVielAntwort, protokoll } from "../lib/schutz.mjs";
import { einladungNachweisOhneGesamt, zugangZweiteLeitungAn } from "../lib/schalter.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { raumTor, raumGesperrtAntwort, RaumNichtFreiFehler } from "../lib/loeschbuch.mjs";
import { leseFolgeVon } from "../lib/anwendungsfolge.mjs";
import { bestandLesenStreng } from "../lib/bestand.mjs";
import { wirksameRolle, eigenerMandant } from "../lib/rechte.mjs";
import { heuteBerlin } from "../lib/zeiterfassung.mjs";
import { vertragszugriffLaden } from "../lib/vertragsstatus-ablage.mjs";
import { rollenSitzungOhneFaktor } from "../lib/betreiber-zweifaktor.mjs";
import { sitzungBeenden, merkmalAus } from "../lib/sitzungen.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import { einloeseflutVermerken } from "../lib/gesund-zaehler.mjs";
import { einladungAusstellen, einladungEinloesen, einladungenListe, einladungWiderrufen, frischeBestaetigung,
  einladungRechtePruefen, faktorcodeAusstellen, zugangsliste, GRUND_ABGESCHALTET } from "../lib/einladungen.mjs";

/* ==========================================================================
   EINLADUNGEN (WP-18)

     POST /api/einladung             Leitung: Einladung für eine Person des eigenen Betriebs
                                     { personId, rolle?, bestaetigung, zweiteLeitung? } → { id, einladung, bis,
                                       person, rolle, ohneZweiteLeitung? }
                                     zweiteLeitung: { zugangscode, zweifaktor } | { email, passwort, zweifaktor }
                                       — Zustimmung einer weiteren
                                       Leitung, wenn die Person schon einen Zugang mit zweitem Faktor hatte
                                       (lib/einladungen.mjs); fehlt sie: 403 mit zweiteLeitung: "erforderlich"
                                     bestaetigung (B1, höchstens fünf Minuten alt):
                                       { zweifaktor } | { zugangscode } | { passwort } — siehe
                                       lib/einladungen.mjs, frischeBestaetigung; fehlt sie: 403
     POST /api/einladung/liste       Leitung: Einladungen des eigenen Betriebs, nur Metadaten (nie das Token)
                                     → { einladungen: [{ id, person, rolle, ausgestellt, bis, status, am? }],
                                         neuEingeloest }
     POST /api/einladung/zugaenge    Leitung (Entscheidung 12.12.2026 19:00 Nr. 6): Zugangsliste des eigenen Betriebs,
                                     nur lesend → { zugaenge: [{ art: code|konto|einladung, stand: aktiv|gesperrt|
                                       ausstehend, rolle, person: {id, name}|null, seit?, bis?, gesperrtAm?,
                                       selbstGesperrt?, entzogen?, ohneZweiteZustimmung?: { grund } }], gekuerzt }
                                     — ohne Codes, Prüfwerte, Token, Adressen, Faktorangaben, fremde Betriebe
     POST /api/einladung/widerrufen  Leitung: { id } → { ok, widerrufen: true }; danach Einlösen 410
     POST /api/einladung/faktorcode  Leitung (E-16): Ersteinrichtungscode für das KONTO einer Person des eigenen
                                     Betriebs (Leitung, Planung, Kunde), damit sie den zweiten Faktor am Konto
                                     einrichten kann. { personId, bestaetigung } → { code, bis, person, rolle };
                                     dieselbe Rechteprüfung, frische Bestätigung und Bremse wie das Ausstellen
     POST /api/einladung/annehmen    ohne Sitzung: Einladung einlösen
                                     { einladung } → { zugangscode, rolle, name }

   Die Fachlogik steht in lib/einladungen.mjs. Hier: Herkunft, Rumpf,
   Sitzung (einziger Prüfpunkt lib/arbeitssitzung.mjs), zweiter Faktor unter
   Pflicht mit der WIRKSAMEN Rolle (M1), Bremse, Protokoll.
   Genaue Pfade schlagen das Präfix /api/* von daten.mjs (server.mjs, routeFuer).

   Bremsen: Ausstellen zählt vor der Rollenprüfung nur gegen `schreiben` je
   Person (Lastgrenze); erst nach der Rollenprüfung gegen `einladung` (10 je
   10 Minuten je Raum, steigend; ABN-A2, Zahlen wie `zugaenge`). Wer viele Personen auf einmal einlädt — etwa beim
   Start eines Betriebs —, läuft nach zehn Einladungen in die Sperre (N4, R-A2-2):
   Bedienhinweis im Nachweis; für Sammeleinladungen bleibt der Weg über den
   Betreiber (/api/zugaenge, bis zu 20 je Aufruf). Installationsweit zählen nur
   noch FALSCHE Nachweise (`einladung-nachweis`, 40 je 10 Minuten, eigener
   Zähler); die Gesamtgrenze von /api/zugaenge teilen Einladungen nicht mehr (R-A2-1).
   ========================================================================== */

const store = () => getStore({ name: "centric", consistency: "strong" });

const antwort = (d, status = 200) => new Response(JSON.stringify(d), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

const RUMPF_MAX = 4096;

async function rumpfLesen(req) {
  if (Number(req.headers.get("content-length") || 0) > RUMPF_MAX)
    return { antwort: antwort({ fehler: "Anfrage zu groß." }, 413) };
  let text;
  try { text = await req.text(); } catch { text = ""; }
  if (text.length > RUMPF_MAX) return { antwort: antwort({ fehler: "Anfrage zu groß." }, 413) };
  try {
    const daten = JSON.parse(text || "{}");
    if (!daten || typeof daten !== "object" || Array.isArray(daten))
      return { antwort: antwort({ fehler: "Der Rumpf muss ein JSON-Objekt sein." }, 400) };
    /* WP-19.5 Nachtrag (Review #505 A1): Tiefendeckel direkt nach dem Parsen, vor jeder Verwendung. */
    if (zuTief(daten)) return { antwort: antwort(zuTiefRumpf(), 400) };
    return { daten };
  } catch {
    return { antwort: antwort({ fehler: "Der Rumpf ist kein gültiges JSON." }, 400) };
  }
}

/* Ein Lesefehler am Bestand ist kein „gibt es nicht": 503, nichts wird angelegt. */
const nichtLesbar = () => antwort({ fehler: "Der Betrieb lässt sich gerade nicht lesen. Bitte später erneut versuchen." }, 503);

const SITZUNGSWEGE = new Set(["/api/einladung", "/api/einladung/liste", "/api/einladung/widerrufen",
  "/api/einladung/faktorcode", "/api/einladung/zugaenge"]);

/**
 * Sitzung, Bremse, Bestand und M1 für die Wege der Leitung.
 * @returns {Promise<{antwort: Response}|{s: any, k: string, bestand: any, wer: object}>}
 */
export async function leitungSitzung(req, ablage, art, bremsArt, jePerson = false) {
  const lese = await arbeitssitzungLesen(req, { store: ablage });
  if (lese.vertragsSperre) {
    return {
      antwort: antwort({
        fehler: lese.vertragsSperre.fehler,
        code: lese.vertragsSperre.code,
        ...(lese.vertragsSperre.leseUndExportNur ? { leseUndExportNur: true } : {}),
        ...(lese.vertragsSperre.exportEnde ? { exportEnde: lese.vertragsSperre.exportEnde } : {}),
      }, lese.vertragsSperre.status),
    };
  }
  const s = lese.sitzung;
  if (!s) return { antwort: antwort({ fehler: "Nicht angemeldet." }, 401) };
  const k = kennung(req, s);
  /* AU-3 (V-6): Löschbuch wie in daten.mjs (Aus: keine Wirkung). */
  const tor = s.rolle !== "betreiber" ? await raumTor(ablage, s.bestand, leseFolgeVon(s)) : null;
  if (tor) {
    await protokoll("loeschbuch", k, "abgewiesen", "Raum nicht freigegeben (Einladung)");
    return { antwort: tor };
  }
  const b = await bremse(bremsArt, jePerson ? kennungPerson(s) : k);
  if (!b.frei) { await protokoll("einladung", k, "gebremst", b.grund); return { antwort: zuVielAntwort(b.wartet) }; }
  let gelesen;
  try { gelesen = s.rolle === "betreiber" ? null : await bestandLesenStreng(ablage, s.bestand); }
  catch { await protokoll("einladung", k, "fehler", "Bestand nicht lesbar"); return { antwort: nichtLesbar() }; }
  const bestand = gelesen && gelesen.bestand;
  /* M1 (Review WP-18): arbeitssitzungLesen prüft den zweiten Faktor nur gegen die Rolle beim Anlegen. Die Rechte
     hier kommen aus der WIRKSAMEN Rolle — eine als Mitarbeiter ohne Faktor angelegte Sitzung, deren Person danach
     Leitung wurde, trägt unter Pflicht keine Leitungsrechte. Dieselbe Regel wie in daten.mjs und zustellung.mjs:
     Sitzung beenden, 401 „neu-anmelden". */
  const rolleW = s.rolle !== "betreiber" ? wirksameRolle(s, bestand) : "betreiber";
  if (s.rolle !== "betreiber" && rollenSitzungOhneFaktor(s, rolleW)) {
    await sitzungBeenden(merkmalAus(req));
    await protokoll("zweifaktor", k, "abgewiesen", `Pflicht: Sitzung ohne zweiten Faktor beendet (${art})`);
    return { antwort: antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.",
      zweifaktor: "neu-anmelden" }, 401) };
  }
  if (s.rolle !== "betreiber" && s.demo !== true) {
    const mV = bestand ? eigenerMandant(bestand, { ...s, rolle: rolleW }) : null;
    const mandantIdV = mV && mV.id !== undefined && mV.id !== null ? String(mV.id) : (s.mandantId ? String(s.mandantId) : null);
    if (mandantIdV) {
      const zug = await vertragszugriffLaden(ablage, {
        raum: s.bestand,
        mandantId: mandantIdV,
        rolle: rolleW,
        zweck: bremsArt === "lesen" ? "lesen" : "schreiben",
        quelle: "sitzung",
        heute: heuteBerlin(),
        schalterAn: true,
      });
      if (!zug.erlaubt) {
        return {
          antwort: antwort({
            fehler: zug.grund,
            code: zug.code,
            ...(zug.leseUndExportNur ? { leseUndExportNur: true } : {}),
            ...(zug.exportEnde ? { exportEnde: zug.exportEnde } : {}),
          }, zug.status),
        };
      }
    }
  }
  return { s, k, bestand, wer: { rolle: s.rolle, person: s.person, mandantId: s.mandantId } };
}

export default async (req) => {
  const pfad = new URL(req.url).pathname;
  if (req.method !== "POST") return antwort({ fehler: "Nur POST." }, 405);
  if (!herkunftErlaubt(req))
    return antwort({ fehler: "Diese Anfrage kommt nicht von der Anwendung." }, 403);
  const r = await rumpfLesen(req);
  if (r.antwort) return r.antwort;
  const rumpf = r.daten;
  const ablage = store();

  try {
    if (SITZUNGSWEGE.has(pfad)) {
      /* ABN-A2 (docs/acc45/SICHERHEITSBEWERTUNG-ABN-A2-S2.md): Ausstellen zählt VOR der Rollenprüfung nur gegen
         `schreiben` je PERSON (Lastgrenze, keine Gesamtgrenze) — wer ohne Recht hämmert, bremst nur sich selbst. */
      const ausstellen = pfad === "/api/einladung" || pfad === "/api/einladung/faktorcode";
      const bremsArt = pfad === "/api/einladung/liste" || pfad === "/api/einladung/zugaenge" ? "lesen" : "schreiben";
      const l = await leitungSitzung(req, ablage, pfad.slice(5), bremsArt, ausstellen);
      if ("antwort" in l) return l.antwort;
      const { s, k, bestand, wer } = l;

      /* ------------------------- Einladung ausstellen ------------------------ */
      if (ausstellen) {
        /* N-1 (Sicherheitsreview): zuerst die Rechte. Eine Sitzung ohne Rollenvergabe bekommt immer dieselbe Antwort —
           ob Passwort oder Zugangscode stimmen, erfährt sie hier nicht (kein Prüforakel, keine Wartezeit als Signal). */
        const v = einladungRechtePruefen(s, bestand);
        if (!v.ok) {
          await protokoll("einladung", k, "abgewiesen", v.grund, wer);
          return antwort({ fehler: v.fehler }, v.status);
        }
        /* ABN-A2: Die Einladungsbremse zählt erst NACH der Rollenprüfung. Vorher füllten Absagen an Beschäftigte, SV,
           Betriebsrat, Demo und Betreiber den Raumzähler und die Gesamtgrenze. Vor der Rollenprüfung wird kein
           Geheimnis verglichen (N-1).
           R-A2-1 (Bewertung §3.5): eigene Zähler statt `zugaenge`, Zahlen unverändert (schutz.mjs, GRENZEN):
             - `einladung-nachweis` nur bei einem Nachweis: je Raum und installationsweit (40/600 s). Zuerst, damit eine
               volle Gesamtgrenze nicht den Raumzähler des Opfers hochtreibt (wie bisher prüft bremse() die Gesamtgrenze
               vor dem eigenen Zähler).
             - `einladung` je Raum für JEDEN Aufruf (10/600 s, Sperre 1800 s steigend) — der Rateschutz je Raum ist
               derselbe wie vorher, auch die Rückfrage ohne Nachweis zählt weiter mit.
           Gelungene Einladungen, Rückfragen und Aufrufe ohne Nachweis erreichen damit keine installationsweite Grenze
           mehr; die Gesamtgrenze von `zugaenge` (Betreiberwege, Zurückziehen durch den Betreiber) sehen sie nie. */
        const best = rumpf.bestaetigung && typeof rumpf.bestaetigung === "object" ? rumpf.bestaetigung : {};
        /* Streng: Jede nicht leere Zeichenkette gilt als Nachweis und zählt als Versuch (aus PR #277). */
        /* Auch der Zugangscode einer zweiten Leitung wird verglichen und zählt als Versuch. */
        const mitZweit = zugangZweiteLeitungAn() && pfad === "/api/einladung"
          && (typeof rumpf.zweiteLeitung?.zugangscode === "string" || typeof rumpf.zweiteLeitung?.email === "string");
        const mitNachweis = ["zweifaktor", "zugangscode", "passwort"]
          .some((x) => typeof best[x] === "string" && best[x] !== "") || mitZweit;
        let bn = null;
        if (mitNachweis) {
          /* ABN-A2-Folge (R-A2-1R): hinter dem Schalter zählt der Nachweis nur je Raum, nicht installationsweit. */
          bn = await bremse("einladung-nachweis", k, undefined, { nurHerkunft: einladungNachweisOhneGesamt() });
          if (bn.fehler) {
            await eigeneVermerkeZuruecknehmen(bn);
            await protokoll("einladung", k, "fehler", "Nachweisbremse nicht prüfbar");
            return antwort({ fehler: "Die Einladung lässt sich gerade nicht prüfen. Bitte später erneut versuchen." }, 503);
          }
          if (!bn.frei) {
            /* Abgewiesen, also nicht verglichen: auch der Gesamtvermerk dieses Aufrufs zurück (Review #536, R-A2-1R).
               Sonst ließen parallele Anfragen EINER Leitung, die alle an der eigenen Sperre abprallen, ihre
               Gesamtvermerke stehen und füllten die Rategrenze für alle. Raumzähler und Sperre bleiben. */
            await vermerkeZuruecknehmen({ zurueck: bn.vermerke });
            await protokoll("einladung", k, "gebremst", bn.grund);
            return zuVielAntwort(bn.wartet);
          }
          /* ABN-A2-Folge: zusätzlicher fail-closed Rateschutz je Person bzw. Konto (raumübergreifend bei Kontositzung),
             ohne den Raumzähler `einladung-nachweis` aufzuweichen. */
          const bnp = await bremse("einladung-nachweis-person", kennungNachweisPerson(s));
          if (bnp.fehler) {
            await eigeneVermerkeZuruecknehmen(bn);
            await eigeneVermerkeZuruecknehmen(bnp);
            await protokoll("einladung", k, "fehler", "Personenbremse nicht prüfbar");
            return antwort({ fehler: "Die Einladung lässt sich gerade nicht prüfen. Bitte später erneut versuchen." }, 503);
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
          await protokoll("einladung", k, "fehler", "Einladungsbremse nicht prüfbar");
          return antwort({ fehler: "Die Einladung lässt sich gerade nicht prüfen. Bitte später erneut versuchen." }, 503);
        }
        if (!bz.frei) {
          /* Nicht verglichen: kein Rateversuch, also auch kein Vermerk in der Gesamtgrenze. */
          await vermerkeZuruecknehmen(bn);
          await protokoll("einladung", k, "gebremst", bz.grund);
          return zuVielAntwort(bz.wartet);
        }
        /* B1: frische Bestätigung — erst, wenn die Sitzung überhaupt ausstellen dürfte. */
        const f = await frischeBestaetigung(ablage, { sitzung: s, bestaetigung: rumpf.bestaetigung, k });
        /* Stimmt der Nachweis, war es kein Rateversuch: nur den eigenen Gesamtvermerk dieses Aufrufs zurücknehmen. Die
           Raumzähler bleiben (Rateschutz je Raum unverändert); falsche Nachweise bleiben überall gezählt. */
        if (f.ok && !mitZweit) await vermerkeZuruecknehmen(bn);
        if (!f.ok) {
          await protokoll("einladung", k, "abgewiesen", f.grund, wer);
          return antwort({ fehler: f.fehler, ...("bestaetigung" in f ? { bestaetigung: f.bestaetigung } : {}) },
            f.status);
        }
        /* ABN-A2-Folge: zusätzliche fail-closed Ausstellkontingente je Person und je Betrieb (429 + Retry-After),
           ohne die Raumgrenze `einladung` (10/600 s) aufzuweichen. */
        const ba = await bremse("einladung-ausstellen", kennungPerson(s));
        if (ba.fehler) {
          if (mitZweit) await eigeneVermerkeZuruecknehmen(bn);
          await eigeneVermerkeZuruecknehmen(ba);
          await protokoll("einladung", k, "fehler", "Ausstellbremse nicht prüfbar");
          return antwort({ fehler: "Die Einladung lässt sich gerade nicht prüfen. Bitte später erneut versuchen." }, 503);
        }
        if (!ba.frei) {
          if (mitZweit) await vermerkeZuruecknehmen(bn);
          await protokoll("einladung", k, "gebremst", ba.grund);
          return zuVielAntwort(ba.wartet);
        }
        const bb = await bremse("einladung-betrieb", kennungBetrieb(s));
        if (bb.fehler) {
          if (mitZweit) await eigeneVermerkeZuruecknehmen(bn);
          await eigeneVermerkeZuruecknehmen(bb);
          await protokoll("einladung", k, "fehler", "Betriebsbremse nicht prüfbar");
          return antwort({ fehler: "Die Einladung lässt sich gerade nicht prüfen. Bitte später erneut versuchen." }, 503);
        }
        if (!bb.frei) {
          if (mitZweit) await vermerkeZuruecknehmen(bn);
          await protokoll("einladung", k, "gebremst", bb.grund);
          return zuVielAntwort(bb.wartet);
        }
        if (pfad === "/api/einladung/faktorcode") {
          /* E-16: Ersteinrichtungscode für ein Konto. Der Klartext nur in der Antwort (no-store), nie im Protokoll. */
          const fc = await faktorcodeAusstellen(ablage, { sitzung: s, bestand, personId: rumpf.personId });
          if (!fc.ok) {
            await protokoll("einladung", k, "abgewiesen", `faktorcode: ${fc.grund}`, wer);
            return antwort({ fehler: fc.fehler }, fc.status);
          }
          await protokoll("einladung", k, "erfolg", `faktorcode ausgestellt (${fc.rolle})`, wer);
          return antwort({ ok: true, code: fc.code, bis: fc.bis, person: fc.person, rolle: fc.rolle,
            hinweis: "Der Code erscheint genau einmal und gilt 72 Stunden. Die Person richtet damit, mit ihrer Adresse "
              + "und ihrem Passwort, den zweiten Faktor am Konto ein. Persönlich übergeben, nicht per E-Mail." });
        }
        const e = await einladungAusstellen(ablage, { sitzung: s, bestand,
          personId: rumpf.personId, rolle: rumpf.rolle, zweiteLeitung: rumpf.zweiteLeitung, k });
        /* Mit Angaben einer zweiten Leitung erst jetzt: Ein abgewiesener zweiter Nachweis bleibt gezählt. */
        if (mitZweit && (e.ok || e.grund !== "zweite leitung fehlt")) await vermerkeZuruecknehmen(bn);
        if (!e.ok) {
          await protokoll("einladung", k, "abgewiesen", e.grund, wer);
          if (e.status === 429) return zuVielAntwort(Number(/** @type {any} */ (e).wartet) || 60);
          return antwort({ fehler: e.fehler, ...("zweiteLeitung" in e ? { zweiteLeitung: e.zweiteLeitung } : {}),
            ...("klaerung" in e ? { klaerung: e.klaerung } : {}) }, e.status);
        }
        /* Im Protokoll nur die Kennung der Einladung, keine Angaben zur eingeladenen Person. */
        await protokoll("einladung", k, "erfolg",
          `ausgestellt (${e.rolle}) · ${e.id}${e.zweiteLeitung ? " · zweite Leitung" : ""}`
          + `${e.ohneZweiteLeitung ? (e.ohneZweiteLeitungGrund === GRUND_ABGESCHALTET
            ? " · früherer zweiter Faktor, zweite Leitung abgeschaltet" : " · früherer zweiter Faktor, keine weitere Leitung") : ""}`, wer);
        return antwort({ ok: true, id: e.id, einladung: e.einladung, bis: e.bis, ausgestellt: e.ausgestellt,
          person: e.person, rolle: e.rolle,
          ...(e.ohneZweiteLeitung ? { ohneZweiteLeitung: true, ohneZweiteLeitungGrund: e.ohneZweiteLeitungGrund } : {}) });
      }

      /* ------------------------------ Liste ---------------------------------- */
      if (pfad === "/api/einladung/liste") {
        const e = await einladungenListe(ablage, { sitzung: s, bestand });
        if (!e.ok) return antwort({ fehler: e.fehler }, e.status);
        return antwort({ ok: true, einladungen: e.einladungen, neuEingeloest: e.neuEingeloest });
      }

      /* ---------------------------- Zugangsliste ----------------------------- */
      if (pfad === "/api/einladung/zugaenge") {
        const z = await zugangsliste(ablage, { sitzung: s, bestand });
        if (!z.ok) {
          await protokoll("einladung", k, "abgewiesen", z.grund, wer);
          return antwort({ fehler: z.fehler }, z.status);
        }
        return antwort({ ok: true, zugaenge: z.zugaenge, gekuerzt: z.gekuerzt, klaerungen: z.klaerungen });
      }

      /* ---------------------------- Widerrufen ------------------------------- */
      const e = await einladungWiderrufen(ablage, { sitzung: s, bestand, id: rumpf.id });
      if (!e.ok) {
        await protokoll("einladung", k, "abgewiesen", `widerrufen: ${e.grund}`, wer);
        return antwort({ fehler: e.fehler }, e.status);
      }
      await protokoll("einladung", k, "erfolg", `widerrufen · ${String(rumpf.id)}`, wer);
      return antwort({ ok: true, widerrufen: true });
    }

    /* -------------------------- Einladung einlösen -------------------------- */
    if (pfad === "/api/einladung/annehmen") {
      /* Ohne Sitzung erreichbar, also eine Ratefläche: dieselbe harte Bremse wie die Anmeldung — aber eine EIGENE Art
         (ABN-S2-b, schutz.mjs `einladung-annehmen`): eigene Zähler je Herkunft und eine eigene Gesamtgrenze. Eine Flut
         falscher Zugangscodes legt das Einlösen nicht still, und eine Einlöseflut füllt `anmelden` nicht. */
      const k = kennung(req, null);
      const b = await bremse("einladung-annehmen", k);
      /* ABN-S2-b fail-closed: Fällt die Zählerablage (auch sperre:-Lesefehler) aus,
         darf die Einlösegrenze nicht stumm überbrückt oder als langes 429 fehlgedeutet werden. */
      if (b.fehler) {
        await eigeneVermerkeZuruecknehmen(b);
        await protokoll("einladung", k, "fehler", "Einlösebremse nicht prüfbar");
        return antwort({ fehler: "Die Einladung lässt sich gerade nicht prüfen. Bitte später erneut versuchen." }, 503);
      }
      if (!b.frei) {
        await protokoll("einladung", k, "gebremst", `${b.grund}${b.dimension ? ` (${b.dimension})` : ""}`);
        /* ABN-S2-de: Einlöseflut für den Alarm `anmeldebremse` (nur gezählt, nur mit CENTRIC_ALARM_ANMELDEBREMSE geprüft). */
        if (b.dimension === "gesamt") einloeseflutVermerken();
        return zuVielAntwort(b.wartet);
      }
      let e;
      try {
        e = await einladungEinloesen(ablage, { einladung: rumpf.einladung,
          bestandLesen: (raum) => bestandLesenStreng(ablage, raum) });
      } catch (fehler) {
        /* Nur vor dem Verbrauch: Die Einladung gilt noch. */
        if (fehler instanceof RaumNichtFreiFehler) {
          await protokoll("loeschbuch", k, "abgewiesen", "Raum nicht freigegeben (Einlösen)");
          return raumGesperrtAntwort();
        }
        await protokoll("einladung", k, "fehler", "Einlösen nicht möglich (nichts verbraucht)");
        return nichtLesbar();
      }
      if (!e.ok) {
        await protokoll("einladung", k, "abgewiesen", `annehmen: ${e.grund}`);
        return antwort({ fehler: e.fehler }, e.status);
      }
      /* B5: Die Leitung sieht die Einlösung in ihrer Liste (Status, Zeitpunkt, Hinweis „neu eingelöst").
         Ins Protokoll gehen nur Rolle und Kennung der Einladung — keine Person, kein Name, kein Code. */
      /* W190 (F5, Option 1): die gelungene Einlösung zählt nicht als Versuch — nur ihre eigenen Vermerke (Herkunft,
         Gesamt) zurück; Fehlversuche, Sperre und Stufe bleiben (schutz.mjs eigeneVermerkeZuruecknehmen). */
      await eigeneVermerkeZuruecknehmen(b);
      await protokoll("einladung", k, "erfolg", `angenommen (${e.rolle}) · ${e.id}`, { rolle: e.rolle });
      return antwort({ ok: true, zugangscode: e.zugangscode, rolle: e.rolle, name: e.name });
    }

    return antwort({ fehler: "Unbekannter Weg." }, 404);
  } catch {
    return antwort({ fehler: "Interner Fehler." }, 500);
  }
};

export const config = { path: ["/api/einladung", "/api/einladung/liste", "/api/einladung/widerrufen",
  "/api/einladung/faktorcode", "/api/einladung/zugaenge", "/api/einladung/annehmen"], rumpfMax: RUMPF_MAX,
  lesegrenze: true,
};
