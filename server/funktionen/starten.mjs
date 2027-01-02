import { getStore } from "../lib/ablage.mjs";
import { randomInt } from "node:crypto";
import { bremse, eigeneVermerkeZuruecknehmen, kennung, herkunftErlaubt, zuVielAntwort, protokoll } from "../lib/schutz.mjs";
import { hatSteuerzeichen } from "../lib/adressen.mjs";
import { ablageSchluessel, erstanmeldefrist } from "../lib/codes.mjs";
import { kontoSchreiben } from "../lib/konten.mjs";
import { testbetriebAnlegen, selbststartVermerken, selbststartPersonen, selbststartTagReservieren, pilotStartNachPruefung } from "../lib/provisionierung.mjs";
import { unternehmensdatenBereinigen } from "../lib/dublettenpruefung.mjs";
import { einwilligungPruefen, freigegebenerStand, EINWILLIGUNG_HINWEISE } from "../lib/einwilligung.mjs";
import { aktivePreisversionId, PREISVERSION_CODE } from "../lib/preise.mjs";
import { preisCacheAusStoreLaden } from "../lib/preisverwaltung.mjs";
import { TESTTAGE } from "../lib/aufraeumen.mjs";
import { erstleitungMarkeSchluessel } from "../lib/erstleitung.mjs";
import { ersteinrichtungAbschliessen } from "../lib/widerrufbuch.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import { raumLoeschen } from "../lib/raumloeschung.mjs";
import { kiRaumBereinigen } from "../lib/intelligence/gateway/loeschlauf.mjs";
import { pilotBudgetEinmaligInitialisieren } from "../lib/intelligence/monitoring/pilot-budget.mjs";
import { unterRaumsperre } from "../lib/raumsperre.mjs";
import { sitzungsSpeicher } from "../lib/sitzungen.mjs";
import { selbststartPersonengebundenAn } from "../lib/schalter.mjs";
import { selbststartBuchtPaket } from "../lib/paketstand.mjs";

/* ==========================================================================
   SELBST STARTEN

   Ein Interessent legt sich einen Testbetrieb an, ohne dass jemand mitwirken
   muss. Das ist der einzige Weg, wie CENTRIC verkauft werden kann, während
   der Betreiber im Schichtdienst ist.

   Drei Vorkehrungen, ohne die das nicht verantwortbar wäre:

   Streng gebremst — drei Betriebe je Stunde und Herkunft. Ohne das legt
   jemand über Nacht zehntausend Räume an und die Kosten laufen mit.

   Befristet — ein selbst angelegter Betrieb läuft nach 30 Tagen ab. Wer
   bleiben will, meldet sich; wer nur geschaut hat, kostet nichts dauerhaft.

   Gekennzeichnet — der Betreiber sieht in seiner Konsole, wer sich selbst
   angelegt hat und wie weit derjenige gekommen ist. Das ist die Liste, die
   man abends durchgeht.
   ========================================================================== */

const store = () => getStore({ name: "centric", consistency: "strong" });

const RUMPF_MAX = 16 * 1024;

const antwort = (d, status = 200) => new Response(JSON.stringify(d), {
  status,
  headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  },
});

/* TESTTAGE (30) und die anschließende Aufbewahrung (90 Tage) stehen in
   lib/aufraeumen.mjs — dort, wo nach Ablauf gelöscht wird. */

/* Raumkennung, leerer Betrieb und die dreißig Tage liegen in
   lib/provisionierung.mjs — dieselbe Erstellung nutzt der Accountweg. Was
   hier bleibt, ist das, was nur dieser Endpunkt hat: Bremse,
   Herkunftsprüfung, Eingabeprüfung, Zugangscodes, Nachfassliste,
   Protokoll und die Antwortform. */

/* --------------------------------------------------------------------------
   SCHALTER: ÖFFENTLICHER SELBSTSTART — Vorgabe AUS

   Dieser Weg legt ohne Anmeldung einen Betrieb samt Zugangscodes an. Solange
   CENTRIC nicht öffentlich angeboten wird (interner Pilot, synthetische
   Daten), darf das niemand von außen auslösen. Die Absage kommt nach der
   Pfad- und Methodenprüfung, aber VOR der Bremse, dem Rumpf, dem Protokoll
   und der Anlage: kein Zählerstand, kein Raum, kein Konto, keine Datei.

   An ist der Schalter nur bei genau `CENTRIC_SELBSTSTART=true`. „1", „yes",
   „TRUE" und alles andere bleiben aus. Er ist unabhängig vom Schalter der
   Selbstregistrierung (`CENTRIC_PUBLIC_REGISTRATION`, /api/registrierung*).

   Gelesen wird bei jeder Anfrage, nicht beim Laden.
   -------------------------------------------------------------------------- */
export const selbststartAn = () => process.env.CENTRIC_SELBSTSTART === "true";

/* SELBSTSTART-1 (Option B): Offen ist der Selbststart nur, wenn der Schalter an ist UND ein Rechtstextstand
   freigegeben ist (FREIGEGEBENER_STAND in lib/einwilligung.mjs). Ohne Stand antwortet jeder Weg wie bei „aus“ —
   dieselbe Absage, keine Auskunft über den Grund. Gelesen wird bei jeder Anfrage. */
export const selbststartOffen = () => selbststartAn() && freigegebenerStand() !== null;   /* der Demo-Stand (Demo-Registrierung) öffnet diesen alten Weg nicht */

/* B3-3: Was die Antwort sagt, wenn nur der Leitungscode entsteht. */
const EINLADEN_HINWEIS =
  "Weitere Personen lädt die Organisationsleitung nach der Anmeldung persönlich ein.";

const NICHT_FREIGESCHALTET =
  "Der Selbststart ist derzeit nicht freigeschaltet. Zugang nur mit Zugangscode.";

export default async (req) => {
  const url = new URL(req.url);
  const pfad = url.pathname.replace(/^\/(starten)\/?/, "");

  /* Zustandsändernde Anfragen nur von der eigenen Seite (siehe schutz.mjs);
     Origin: null (z. B. Sandbox-iframe) wird auf schreibenden Methoden abgewiesen. */
  if (!herkunftErlaubt(req)
    || (req.method !== "GET" && req.method !== "HEAD" && req.method !== "OPTIONS" && req.headers.get("origin") === "null"))
    return antwort({ fehler: "Diese Anfrage kommt nicht von der Anwendung." }, 403);

  try {
    /* W74 [S] (Z14/B3-3): Die Oberfläche fragt VOR dem Anlegen, ob nur die Leitung entsteht. Nur lesend: kein Rumpf,
       keine Bremse, keine Datei. Bei ausgeschaltetem Selbststart dieselbe Absage wie beim Anlegen, ohne Auskunft über
       den zweiten Schalter. */
    if (pfad === "modus") {
      if (req.method !== "GET") return antwort({ fehler: "Nur GET." }, 405);
      if (!selbststartOffen()) return antwort({ ok: false, fehler: NICHT_FREIGESCHALTET }, 403);
      return antwort({
        personengebunden: selbststartPersonengebundenAn(),
        rechtstextStand: freigegebenerStand(),
        ...(selbststartBuchtPaket() ? { buchtPaket: true } : {}),
      });
    }
    if (pfad !== "" && pfad !== "neu") return antwort({ fehler: "Unbekannter Pfad." }, 404);
    if (req.method !== "POST") return antwort({ fehler: "Nur POST." }, 405);

    /* Schalter: vor Bremse, Rumpf, Protokoll und Anlage (siehe oben). */
    if (!selbststartOffen())
      return antwort({ ok: false, fehler: NICHT_FREIGESCHALTET }, 403);

    const k = kennung(req, null);
    const b = await bremse("starten", k);
    if (b.fehler) {
      await eigeneVermerkeZuruecknehmen(b);
      await protokoll("starten", k, "fehler", "Bremse nicht prüfbar");
      return antwort({ fehler: "Das hat nicht geklappt. Versuch es noch einmal." }, 503);
    }
    if (!b.frei) {
      await protokoll("starten", k, "gebremst", b.grund);
      return zuVielAntwort(b.wartet);
    }

    /* Befund W1-1 (2026-12-03): Ein leerer oder kaputter Rumpf ist ein Fehler des Aufrufers (400), kein Serverfehler.
       Gelesen wird erst nach Herkunft, Schalter und Bremse — ein kaputter oder zu großer Rumpf zählt weiter in der Bremse.
       Leer gilt wie {} (wie rumpfLesen in einladung.mjs): Dann fehlt der Name, und die Namensprüfung unten antwortet. */
    if (Number(req.headers.get("content-length") || 0) > RUMPF_MAX)
      return antwort({ fehler: "Anfrage zu groß." }, 413);
    let text;
    try { text = await req.text(); } catch { text = ""; }
    if (Buffer.byteLength(text, "utf8") > RUMPF_MAX)
      return antwort({ fehler: "Anfrage zu groß." }, 413);
    let rumpf;
    try { rumpf = JSON.parse(text.trim() === "" ? "{}" : text); }
    catch { return antwort({ fehler: "Der Rumpf ist kein gültiges JSON." }, 400); }
    if (!rumpf || typeof rumpf !== "object" || Array.isArray(rumpf))
      return antwort({ fehler: "Der Rumpf muss ein JSON-Objekt sein." }, 400);
    if (zuTief(rumpf)) return antwort(zuTiefRumpf(), 400);   /* WP-19.5 Nachtrag (Review #505 A1): Tiefendeckel vor jeder Verwendung des Rumpfs. */
    const { name, branche, email, rollen, land } = rumpf;
    /* W59 (Entscheidung 04.12.2026 11:00 Nr. 2): ein Selbststart beginnt immer unter der aktuell freigegebenen Preisversion;
       wer ausdrücklich eine andere verlangt, bekommt eine klare Absage statt stillschweigend einer anderen Version. */
    if (Object.hasOwn(rumpf, "preisversion")) {
      await preisCacheAusStoreLaden(store());
      const aktivPv = aktivePreisversionId();
      if (rumpf.preisversion !== aktivPv)
        return antwort({ fehler: `Neue Buchungen nur unter der aktuell freigegebenen Preisversion ${aktivPv}.`,
          code: PREISVERSION_CODE }, 422);
    }
    /* W28 / P30-W08: Nur echte Zeichenketten; keine Steuer-, Bidi- oder unsichtbaren Zeichen in Name und E-Mail. */
    if (typeof name !== "string" || name.trim().length < 3 || hatSteuerzeichen(name))
      return antwort({ fehler: "Bitte einen Betriebsnamen mit mindestens drei Zeichen." }, 400);
    if (name.length > 80)
      return antwort({ fehler: "Der Name ist zu lang." }, 400);
    let emailWert = email;
    if (email !== undefined && email !== null && email !== "") {
      if (typeof email !== "string" || hatSteuerzeichen(email))
        return antwort({ fehler: "Das sieht nicht nach einer E-Mail-Adresse aus." }, 400);
      const em = email.trim();
      if (!em || em.length > 254 || /\s/.test(em) || !em.includes("@"))
        return antwort({ fehler: "Das sieht nicht nach einer E-Mail-Adresse aus." }, 400);
      emailWert = em;
    }
    const metaPruef = unternehmensdatenBereinigen(rumpf);
    if (!metaPruef.ok) return antwort({ fehler: metaPruef.fehler }, 400);

    /* SELBSTSTART-1: Die Zustimmung zu den freigegebenen Rechtstexten kommt nach der Prüfung der Angaben, vor der Tagesgrenze
       und vor jeder Anlage — ohne sie entsteht nichts, auch kein Zähler der Tagesgrenze. */
    const ew = einwilligungPruefen(rumpf.einwilligung, { nurFreigegeben: true });
    if (!ew.ok) {
      await protokoll("starten", k, "abgewiesen", `Einwilligung: ${ew.grund}`);
      if (ew.grund === "geschlossen") return antwort({ ok: false, fehler: NICHT_FREIGESCHALTET }, 403);
      return antwort({ fehler: EINWILLIGUNG_HINWEISE[ew.grund], code: `einwilligung-${ew.grund}` }, ew.grund === "stand" ? 409 : 400);
    }

    const erlaubteBranchen = ["sicherheit", "pflege", "klinik", "industrie", "ambulante_pflege", "logistik", "werk_objektschutz", "komplexe_wechselschicht", "sonstige"];
    const br = erlaubteBranchen.includes(branche) ? branche : "sonstige";
    /* Das Bundesland entscheidet über die Feiertage — falsch geraten ist
       schlechter als nachgefragt, deshalb Hessen als Vorgabe und änderbar. */
    const LAENDER = ["BW", "BY", "BE", "BB", "HB", "HH", "HE", "MV", "NI",
      "NW", "RP", "SL", "SN", "ST", "SH", "TH"];
    const bl = LAENDER.includes(land) ? land : "HE";

    /* SELBSTSTART-1: Tagesgrenze insgesamt (lib/provisionierung.mjs), erst nach allen Eingabeprüfungen, vor der Anlage. */
    const tag = await selbststartTagReservieren(store());
    if (!tag.ok) {
      await protokoll("starten", k, "gebremst", tag.grund);
      if (tag.grund === "tagesgrenze")
        return antwort({ fehler: "Heute können keine weiteren Betriebe angelegt werden. Bitte versuch es morgen noch einmal.",
          code: "tagesgrenze" }, 429);
      return antwort({ fehler: "Das hat nicht geklappt. Versuch es noch einmal." }, 503);
    }

    /* Welche Zugänge? Leitung und Planung immer, weitere auf Wunsch (ohne Doppelungen). */
    const erlaubteRollen = ["subplaner", "mitarbeiter", "betriebsrat"];
    const zusatz = Array.isArray(rollen)
      ? [...new Set(rollen.filter((r) => erlaubteRollen.includes(r)))].slice(0, 3) : [];
    /* B3-3 (KENNUNG-E-5, Option A): Mit CENTRIC_SELBSTSTART_PERSONENGEBUNDEN entsteht nur der Leitungscode; die
       Leitung lädt alle weiteren Personen persönlich ein (WP-18). Gelesen je Anfrage (lib/schalter.mjs). */
    const personengebunden = selbststartPersonengebundenAn();
    const alle = personengebunden ? ["leitung"] : ["leitung", "planer", ...zusatz];

    /* Den Betrieb anlegen, bevor die Zugänge entstehen.

       Vorher fehlte dieser Schritt, und die Anwendung erzeugte beim ersten
       Öffnen ihre Beispieldaten — der Interessent landete in einem
       erfundenen Wachdienst statt im eigenen Haus. Name und Branche waren
       damit verloren.

       Kennung, leerer Betrieb, Kollisionsprüfung und die dreißig Tage
       kommen aus dem gemeinsamen Kern.

       Befund W1-L1 (Live-Prüfung 2026-12-03): Je Zugang entsteht eine Person
       mit fester Rollenbezeichnung, im selben Schreibvorgang wie der Betrieb
       (provisionierung.mjs, selbststartPersonen). Vorher blieb der Betrieb
       leer, nur der Leitungscode war ein Erstanmeldecode, und die übrigen
       Codes öffneten in der Oberfläche nichts. Kein Code legt mehr bei der
       Anmeldung eine Person an (E-D1 bleibt gewahrt): Alle Personen schreibt
       der Server hier, bevor es einen Code gibt. */
    const erstellt = await testbetriebAnlegen(store(), {
      name, branche: br, email: emailWert, land: bl, durch: "Selbststart",
      personenBauen: (m) => selbststartPersonen(m.einheiten[0].id, alle),
    });
    if (!erstellt.ok)
      return antwort({ fehler: "Bitte noch einmal versuchen." }, 409);
    const { raum, laeuftAb, angelegt, mandantId, personen } = erstellt;

    /* W6 (Review W1-L1, Punkt 2): Ab hier steht der Raum. Scheitert danach etwas (Marke, ein Code, die Nachfassliste),
       wird GENAU DIESER, eben angelegte Raum wieder entfernt — raumLoeschen unter seiner Raumsperre, samt schon
       geschriebener Codes und Marken. Die Kennung kommt aus testbetriebAnlegen (Zufallsanhang, Kollisionsprüfung), nie
       aus dem Rumpf; ein fremder Raum ist damit nicht erreichbar. Gelingt das Entfernen nicht, bleibt der Raum mit
       seinem Ablauf in 30 Tagen für den Aufräumlauf stehen (Protokoll ohne Codes). Die Antwort trägt nie Codes. */
    try {
    if (personen.length !== alle.length) throw new Error("Selbststart: Personen unvollständig");

    /* E-D2 (erstleitung.mjs): Die Erstanmeldung dieses Betriebs ist mit der Leitungsperson festgelegt — eine eigene,
       einmal anlegbare Marke außerhalb des Bestands, dann das Widerrufbuch. Ohne Marke ist der Betrieb durch seine
       Personen eingerichtet; die Marke hält das auch dann fest, wenn die Personen später fehlen. Scheitert die Marke,
       entstehen keine Codes (500). Scheitert nur das Buch: Nachtrag offen, eingesammelt beim nächsten Mal. */
    /* W6 (Review W1-L1, Punkt 1): Die Marke ist nur einmal anlegbar — false heißt, es gibt sie schon. Dann ist die
       Erstanmeldung dieses Betriebs nicht die unsere: keine Codes. */
    if (!(await store().setJSONWennNeu(erstleitungMarkeSchluessel(raum, mandantId),
      { personId: personen[0].id, am: angelegt })))
      throw new Error("Selbststart: Marke der Erstanmeldung schon vorhanden");
    try { await ersteinrichtungAbschliessen(store(), raum, mandantId, personen[0].id); } catch { /* Nachtrag offen */ }

    /* Zugänge erzeugen */
    const alphabet = "ACDEFGHJKLMNPQRTUVWXY34679";
    const block = () => Array.from({ length: 4 }, () => alphabet[randomInt(alphabet.length)]).join("");
    const zugaenge = [];
    for (const [i, rolle] of alle.entries()) {
      const code = `${block()}-${block()}-${block()}`;
      /* Befund W1-L1: jeder Code an seine eigene Person (gleiche Position wie in `alle`), im eigenen Betrieb. Kein
         Erstanmeldevermerk mehr — der Leitungscode ist ein gewöhnlicher, personengebundener Code. */
      await kontoSchreiben(store(), ablageSchluessel(code), {
        name: String(name).trim(), bestand: raum, rolle,
        person: personen[i].id, betrieb: 0, mandantId, demo: false, gruppe: null, hinweis: null,
        selbstAngelegt: true, laeuftAb,
        angelegt, ...erstanmeldefrist(rolle),
      });
      zugaenge.push({ rolle, code });
    }

    /* Vermerk für die Betreiberkonsole — ohne Zugangscodes. */
    /* Dieselbe Form wie der Testbetrieb über ein Konto (lib/provisionierung.mjs, selbststartVermerken). */
    await selbststartVermerken(store(), { raum, name, branche: br, email: emailWert, zugaenge: alle.length, angelegt, laeuftAb, herkunft: k,
      einwilligung: ew.nachweis });

    let pilotBudgetFehler = null;
    try {
      const ps = await pilotStartNachPruefung(store(), {
        raum,
        mandantId,
        name: String(name).trim(),
        email: emailWert || null,
        unternehmensdaten: metaPruef.daten,
        demo: false,
        einrichtungAbgeschlossen: true,
        durch: "Selbststart",
        pilotBudgetInit: pilotBudgetEinmaligInitialisieren,
      });
      if (ps && ps.status === "pruefung_offen") {
        await protokoll("starten", k, "abgewiesen", `BE-25 Pilotpruefung offen (${ps.grund || "verdacht"})`, { weg: raum }).catch(() => {});
      } else if (ps && ps.ok !== true) {
        const grundPs = String(ps.grund || "fehler");
        if (grundPs.startsWith("pilotbudget-init:")) pilotBudgetFehler = grundPs;
        await protokoll("starten", k, "fehler", `BE-22 Pilotstart nicht ausgefuehrt (${grundPs})`, { weg: raum }).catch(() => {});
      }
    } catch {
      pilotBudgetFehler = "pilotbudget-init:fehler";
      await protokoll("starten", k, "fehler", "BE-22 Pilotstart nach Pruefung fehlgeschlagen", { weg: raum }).catch(() => {});
    }

    await protokoll("starten", k, pilotBudgetFehler ? "fehler" : "erfolg", `${br} · ${alle.length} Zugänge`);

    return antwort({
      ok: !pilotBudgetFehler,
      raum,
      zugaenge,
      branche: br,
      laeuftAb,
      testtage: TESTTAGE,
      ...(pilotBudgetFehler ? { pilotBudgetInitialisiert: false, pilotBudgetFehler, fehler: "Pilotbudget konnte nicht initialisiert werden." } : {}),
      ...(personengebunden ? { einladen: true, hinweis: EINLADEN_HINWEIS } : {}),
    }, pilotBudgetFehler ? 503 : 200);
    } catch (e) {
      let rueck = "Raum entfernt";
      try {
        const weg = await unterRaumsperre(raum, () => raumLoeschen(store(), sitzungsSpeicher(), raum, {
          kiBereinigen: (r) => kiRaumBereinigen(getStore({ name: "centric-ki-lauf", consistency: "strong" }), r),
        }));
        if (!weg.vollstaendig) rueck = `Raum nicht vollständig entfernt (${weg.fehler.length}), Ablauf ${laeuftAb}`;
      } catch { rueck = `Raum nicht entfernt, Ablauf ${laeuftAb}`; }
      await protokoll("starten", k, "fehler",
        `Abbruch nach Anlage: ${String((e && e.message) || e).slice(0, 80)} · ${rueck}`, { weg: raum }).catch(() => {});
      return antwort({ fehler: "Das hat nicht geklappt. Versuch es noch einmal." }, 500);
    }
  } catch {
    return antwort({ fehler: "Das hat nicht geklappt. Versuch es noch einmal." }, 500);
  }
};

export const config = { path: ["/starten", "/starten/*"], rumpfMax: RUMPF_MAX };
