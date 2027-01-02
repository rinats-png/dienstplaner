import { smtpStatus } from "../lib/post-smtp.mjs";
import { resendAbsenderGueltig } from "../lib/post.mjs";
import { getStore } from "../lib/ablage.mjs";
import { bremse, eigeneVermerkeZuruecknehmen, kennung, kennungPerson, herkunftErlaubt, zuVielAntwort, protokoll } from "../lib/schutz.mjs";
import { bestandLesen, voruebergehend } from "../lib/bestand.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { raumTor } from "../lib/loeschbuch.mjs";
import { leseFolgeVon } from "../lib/anwendungsfolge.mjs";
import { eigenerMandant, wirksameRolle, imEigenenBereich, sitzungsRolleBekannt } from "../lib/rechte.mjs";
import { zustellen, pushAnmelden, pushAbmelden, geraetAusRumpf, zustellStatusEigene } from "../lib/versand.mjs";
import { pushEndpunktErlaubt } from "../lib/pushziel.mjs";
import { istTestOderDemoraum } from "../lib/testraum.mjs";
import { mailbestaetigungModus, bestaetigungStand, bestaetigungAnfordern, bestaetigen, bestaetigungsQuote } from "../lib/mailbestaetigung.mjs";
import { demoSitzung, rollenSitzungOhneFaktor } from "../lib/betreiber-zweifaktor.mjs";
import { sitzungBeenden, merkmalAus } from "../lib/sitzungen.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import { pushBetriebBeobachten, TEXT_ANMELDUNG_GESPERRT } from "../lib/push-betrieb.mjs";
import { vertragsdatenAn } from "../lib/schalter.mjs";
import { heuteBerlin } from "../lib/zeiterfassung.mjs";
import { vertragszugriffLaden } from "../lib/vertragsstatus-ablage.mjs";
import { qaBetreiberRaum } from "../lib/qa-raum.mjs";
import {
  VERTRAGS_BENACHRICHTIGUNG_VERSAND_AKTIV,
  VERTRAGS_LOESCHLAUF_AKTIV,
  vertragsBenachrichtigungenLesen,
} from "../lib/vertrags-benachrichtigung.mjs";

/* ==========================================================================
   ZUSTELLUNG
   Nimmt Mitteilungen aus der Anwendung entgegen und stellt sie zu.

   E-Mail läuft zentral über den konfigurierten Server-Mailweg (SMTP bei
   CENTRIC_MAIL_WEG=smtp, sonst Resend bei gesetztem RESEND_API_KEY und
   gültigem CENTRIC_ABSENDER). Ohne eingerichteten Mailweg arbeitet der
   Versand im Trockenlauf und meldet `trocken: true`.

   Push läuft über Web Push nach RFC 8030 — kein Fremddienst, keine Kosten,
   funktioniert auf Android und seit iOS 16.4 auch auf dem iPhone, sofern die
   Anwendung auf dem Startbildschirm liegt.
   ========================================================================== */

const store = () => getStore({ name: "centric", consistency: "strong" });

const antwort = (d, status = 200) => new Response(JSON.stringify(d), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });


/* --------------------------------------------------------------------------
   WER DARF ZUSTELLUNG ANSTOSSEN (Commit 4)

   Bis Oktober 2026 nahm „senden" Aufträge mit freiem Betreff, Text und
   Push-Titel von jeder Sitzung — auch Betriebsrat und Betreiber — an jede
   personId des Raums, Push sogar über Betriebsgrenzen hinweg, und meldete
   je Auftrag zurück, ob es Adresse oder Anmeldung gab.

   Jetzt kommen nur Kennungen gespeicherter Mitteilungen herein. Empfänger,
   Adresse, Anmeldung, Titel und Text stehen im gespeicherten Betrieb
   (lib/versand.mjs). Anstoßen darf, wer den Vorgang auslösen durfte:
   - Planung und Leitung: jede Mitteilung des eigenen Betriebs;
   - Schichtverantwortung: an Personen ihres Bereichs, an sich selbst und
     Mitteilungen aus eigenen Vorgängen (Notruf, Tauschmeldung);
   - Beschäftigte: nur Mitteilungen aus eigenen Vorgängen — die stellt der
     Server ohnehin schon beim Speichern zu;
   - Betriebsrat, Betreiber, Zugänge ohne Person: nichts.
   -------------------------------------------------------------------------- */
const VOLL = ["planer", "leitung", "kunde"];
const NUR_KENNUNG = /^[A-Za-z0-9_.:-]{1,120}$/;

function anstossRegel(rolle, m, ich) {
  const ausEigenemVorgang = (n) => n.quelle && typeof n.quelle === "object" && String(n.quelle.von) === String(ich);
  if (VOLL.includes(rolle)) return () => true;
  if (rolle === "subplaner")
    return (n, p) => ausEigenemVorgang(n) || String(p.id) === String(ich) || imEigenenBereich(m, ich, p.id);
  if (rolle === "mitarbeiter") return (n) => ausEigenemVorgang(n);
  return null;
}

const gesetztEnv = (name) => !!(process.env[name] || "").trim();

export default async (req) => {
  const url = new URL(req.url);
  const pfad = url.pathname.replace(/^\/(zustellung)\/?/, "");

  /* Zustandsändernde Anfragen nur von der eigenen Seite (siehe schutz.mjs). */
  if (!herkunftErlaubt(req))
    return antwort({ fehler: "Diese Anfrage kommt nicht von der Anwendung." }, 403);

  try {
    /* Die Sitzung kommt aus dem einen Prüfpunkt (lib/arbeitssitzung.mjs). */
    const lese = await arbeitssitzungLesen(req, { store: store() });
    if (lese.vertragsSperre) {
      return antwort({
        fehler: lese.vertragsSperre.fehler,
        code: lese.vertragsSperre.code,
        ...(lese.vertragsSperre.leseUndExportNur ? { leseUndExportNur: true } : {}),
        ...(lese.vertragsSperre.exportEnde ? { exportEnde: lese.vertragsSperre.exportEnde } : {}),
      }, lese.vertragsSperre.status);
    }
    if (lese.grund === "zweifaktor-pflicht")
      return antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.",
        zweifaktor: "neu-anmelden" }, 401);
    const s = lese.sitzung;
    if (!s) return antwort({ fehler: "Nicht angemeldet." }, 401);
    /* Unbekannte Rolle oder Sonderzugang: nichts zustellen, kein Gerät anmelden — nur das
       Abmelden des eigenen Geräts bleibt (Commit D1e / W12b). Ohne diese Prüfung
       galt über wirksameRolle die Rolle der gebundenen Person. */
    if ((!sitzungsRolleBekannt(s.rolle) || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true)
      && !(pfad === "abmelden" && req.method === "POST"))
      return antwort({ fehler: "Keine Berechtigung." }, 403);
    /* AU-3 (V-6): Löschbuch wie in daten.mjs (Aus: keine Wirkung); Abmelden des eigenen Geräts bleibt immer möglich. */
    const tor = s.rolle !== "betreiber" && !(pfad === "abmelden" && req.method === "POST") ? await raumTor(store(), s.bestand, leseFolgeVon(s)) : null;
    if (tor) {
      await protokoll("loeschbuch", kennung(req, s), "abgewiesen", "Raum nicht freigegeben (Zustellung)");
      return tor;
    }
    if (s.rolle !== "betreiber" && s.demo !== true && !(pfad === "abmelden" && req.method === "POST") && s.mandantId) {
      const zugZ = await vertragszugriffLaden(store(), {
        raum: s.bestand,
        mandantId: String(s.mandantId),
        rolle: s.rolle,
        zweck: req.method === "GET" ? "lesen" : "schreiben",
        quelle: "sitzung",
        heute: heuteBerlin(),
        schalterAn: true,
      });
      if (!zugZ.erlaubt) {
        return antwort({
          fehler: zugZ.grund,
          code: zugZ.code,
          ...(zugZ.leseUndExportNur ? { leseUndExportNur: true } : {}),
          ...(zugZ.exportEnde ? { exportEnde: zugZ.exportEnde } : {}),
        }, zugZ.status);
      }
    }

    /* Öffentlicher Schlüssel für die Push-Anmeldung im Browser. Nachtrag
       Opus-Review (B7): nur mit Sitzung und bekannter Rolle — wie jeder
       Pfad unter /zustellung/ (RECHTEMATRIX). Die Oberfläche fragt ihn nur
       beim Einschalten der Gerätemitteilungen ab (src/speicher.js), also
       angemeldet. Ob Mail eingerichtet ist, bleibt ein Ja/Nein.
       Befund W1-L2 (2026-12-03): ebenso, ob die Mailbestätigung angeboten wird. Ausgeschaltet antwortet ihr Weg
       weiter 404 (Schalterklasse unverändert); die Oberfläche fragt ihn nur bei „ja“ — sonst stünde in jeder
       Sitzung ein Konsolenfehler, den kein Skript unterdrücken kann. */
    if (pfad === "schluessel" && req.method === "GET") {
      const smtp = smtpStatus();
      const vapid = gesetztEnv("VAPID_PUBLIC") && gesetztEnv("VAPID_PRIVATE")
        ? process.env.VAPID_PUBLIC.trim() : null;
      const mail = smtp === "konfiguriert"
        || (smtp === "aus" && gesetztEnv("RESEND_API_KEY") && resendAbsenderGueltig(process.env.CENTRIC_ABSENDER));
      return antwort({ vapid,
        /* PUSH-1: Die Oberfläche bietet „Mitteilungen auf diesem Gerät“ nicht an, solange Anmeldungen gesperrt sind. */
        pushAnmeldung: !pushBetriebBeobachten().anmeldungGesperrt,
        mail,
        mailbestaetigung: mailbestaetigungModus() !== "aus" && s.demo !== true
          && s.person !== null && s.person !== undefined && s.person !== "" });
    }

    /* --------------------------- Zustellen ---------------------------- */
    if (pfad === "senden" && req.method === "POST") {
      /* Ohne Bremse könnte jemand mit gültiger Sitzung tausende E-Mails
         auslösen — auf deine Kosten und mit deiner Absenderadresse. */
      const kz = kennung(req, s);
      const bz = await bremse("zustellen", kz);
      if (!bz.frei) return zuVielAntwort(bz.wartet);
      const rumpf = await req.json().catch(() => null);
      if (zuTief(rumpf)) return antwort(zuTiefRumpf(), 400);   /* WP-19.5 Nachtrag (Review #505 A1): Tiefendeckel vor jeder Verwendung des Rumpfs. */
      const ids = rumpf && rumpf.nachrichten;
      if (!Array.isArray(ids) || !ids.length) return antwort({ fehler: "Keine Mitteilungen." }, 400);
      if (ids.length > 200) return antwort({ fehler: "Zu viele auf einmal." }, 400);
      if (ids.some((x) => typeof x !== "string" || !NUR_KENNUNG.test(x)))
        return antwort({ fehler: "Nur Kennungen gespeicherter Mitteilungen." }, 400);

      const gelesen = await bestandLesen(store(), s.bestand);    // nicht lesbar → 503, nie „keine Person"
      const bestand = gelesen && gelesen.bestand;
      const m = bestand && s.person !== null && s.person !== undefined ? eigenerMandant(bestand, s) : null;
      const rolleWirksam = wirksameRolle(s, bestand);
      /* SI-P4, Delta-Review Auflage 1: arbeitssitzungLesen prüft nur die Rolle beim Anlegen. Die Rechte hier kommen
         aber aus der wirksamen Rolle — eine als Mitarbeiter ohne Faktor angelegte Sitzung, deren Person danach Leitung
         oder Planung wurde, trägt unter Pflicht keine Rechte dieser Rolle. Dieselbe Regel wie in daten.mjs: Sitzung
         beenden, 401 „neu-anmelden“. Ausnahmen (Pflicht aus, Demoraum, Sicherungsschlüssel, Betreiber) stecken in
         rollenSitzungOhneFaktor. */
      if (rollenSitzungOhneFaktor(s, rolleWirksam)) {
        await sitzungBeenden(merkmalAus(req));
        await protokoll("zweifaktor", kz, "abgewiesen", "Pflicht: Sitzung ohne zweiten Faktor beendet (Zustellung)");
        return antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.",
          zweifaktor: "neu-anmelden" }, 401);
      }
      if (s.demo === true && m && !istTestOderDemoraum(s.bestand, m))
        return antwort({ fehler: "Im Demozugang wird nichts zugestellt." }, 403);
      const da = m && Array.isArray(m.personen) && m.personen.some((p) => p && String(p.id) === String(s.person));
      const regel = m && da ? anstossRegel(rolleWirksam, m, s.person) : null;
      if (!regel) return antwort({ fehler: "Über diesen Zugang wird nichts zugestellt." }, 403);

      const r = await zustellen(store(), { raum: s.bestand, bestand, m, ids, erlaubt: regel });
      const ergebnis = [...new Set(ids)].map((id) => ({ id, stand: r.get(id) || "erledigt" }));
      await protokoll("zustellen", kz, "erfolg", `${ids.length} angestoßen`);
      return antwort({ ergebnis });
    }

    /* ---------------------- Push-Anmeldung merken ---------------------- */
    /* Die Person kommt aus der Sitzung, nicht aus dem Anfragerumpf. Vorher
       konnte jede angemeldete Person die Push-Anmeldung einer beliebigen
       Kollegin überschreiben — deren Mitteilungen wären danach auf dem
       fremden Gerät gelandet. */
    /* Seit Commit 4 trägt der Schlüssel auch den Betrieb:
       push:<raum>:<mandantId>:<person>. Vorher konnte eine Person mit
       derselben Kennung in einem anderen Betrieb des Raums die Anmeldung
       überschreiben, und Mitteilungen aus Betrieb A landeten auf ihrem Gerät. */
    if ((pfad === "anmelden" || pfad === "abmelden") && req.method === "POST") {
      /* PUSH-1: Neue Anmeldungen (auch Erneuerungen) sind gesperrt, solange der Betreiber es serverseitig verlangt
         (eingeschränkter Betrieb oder Sicherheitsabschaltung). Abmelden bleibt immer möglich. Die Sperre gilt vor
         jeder Prüfung des Rumpfs und schreibt nichts; die Antwort nennt weder Zustand noch Konfiguration (Status 423, kein 5xx). */
      if (pfad === "anmelden" && pushBetriebBeobachten().anmeldungGesperrt)
        /* 423 (gesperrt), bewusst kein 5xx: Server.mjs zählt jede 5xx-Antwort für die Fehlerwarnung und den Betreiberalarm
           (CENTRIC_GESUND_5XX_WARNUNG); eine gewollte Sperre darf in einer Störung keine echten 5xx verdecken. */
        return antwort({ fehler: "Anmeldung gerade nicht möglich.", text: TEXT_ANMELDUNG_GESPERRT, grund: "push-anmeldung-gesperrt" }, 423);
      if (s.person === null || s.person === undefined || s.person === "")
        return pfad === "abmelden" ? antwort({ ok: true })
          : antwort({ fehler: "Dieser Zugang ist keiner Person zugeordnet." }, 400);
      const gelesen = await bestandLesen(store(), s.bestand);    // nicht lesbar → 503, nie „keine Person"
      const bestand = gelesen && gelesen.bestand;
      const m = bestand ? eigenerMandant(bestand, s) : null;
      if (pfad === "anmelden" && rollenSitzungOhneFaktor(s, wirksameRolle(s, bestand))) {
        await sitzungBeenden(merkmalAus(req));
        await protokoll("zweifaktor", kennung(req, s), "abgewiesen", "Pflicht: Sitzung ohne zweiten Faktor beendet (Push-Anmeldung)");
        return antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.",
          zweifaktor: "neu-anmelden" }, 401);
      }
      const da = m && Array.isArray(m.personen) && m.personen.some((p) => p && String(p.id) === String(s.person));
      if (pfad === "abmelden") {
        /* E-9: nur die Anmeldung dieses Geräts (Rumpf `{geraet: {endpoint}}`,
           `{geraet: null}` = dieses Gerät hat keine); ohne Angabe wie bisher. */
        const rumpfAb = await req.json().catch(() => null);
        if (zuTief(rumpfAb)) return antwort(zuTiefRumpf(), 400);   /* WP-19.5 Nachtrag (Review #505 A1): Tiefendeckel vor jeder Verwendung des Rumpfs. */
        const geraet = geraetAusRumpf(rumpfAb);
        if (da) await pushAbmelden(store(), s.bestand, bestand, m.id, s.person, geraet);
        return antwort({ ok: true });
      }
      const rumpfAn = await req.json().catch(() => ({}));
      if (zuTief(rumpfAn)) return antwort(zuTiefRumpf(), 400);   /* WP-19.5 Nachtrag (Review #505 A1): Tiefendeckel vor jeder Verwendung des Rumpfs. */
      /* Nur ein JSON-Objekt trägt eine Anmeldung; null, Zahl oder Liste ergeben unten 400. */
      const { anmeldung } = rumpfAn && typeof rumpfAn === "object" && !Array.isArray(rumpfAn) ? rumpfAn : {};
      /* WP-30: Der Endpunkt, an den der Server später sendet, kommt vom Gerät —
         nur https-Adressen der Push-Dienste (lib/pushziel.mjs, SI-01), Schlüssel in
         Form und Größe begrenzt. Sonst wäre das ein Weg für Anfragen des
         Servers an beliebige Ziele. */
      const k = anmeldung && typeof anmeldung.keys === "object" && anmeldung.keys && !Array.isArray(anmeldung.keys) ? anmeldung.keys : {};
      const schluesselOk = (v, max) => v === undefined || (typeof v === "string" && v.length >= 1 && v.length <= max && /^[A-Za-z0-9_=-]+$/.test(v));
      if (!anmeldung || !pushEndpunktErlaubt(anmeldung.endpoint)
        || !schluesselOk(k.p256dh, 128) || !schluesselOk(k.auth, 64)
        || (anmeldung.expirationTime !== undefined && anmeldung.expirationTime !== null
          && (!Number.isFinite(anmeldung.expirationTime) || anmeldung.expirationTime <= Date.now()))
        || JSON.stringify(anmeldung).length > 4000)
        return antwort({ fehler: "Ungültig." }, 400);
      if (!da) return antwort({ fehler: "Dieser Zugang ist keiner Person zugeordnet." }, 400);
      const bza = await bremse("zustellen", kennung(req, s));
      if (!bza.frei) return zuVielAntwort(bza.wartet);
      const gespeichert = await pushAnmelden(store(), s.bestand, bestand, m.id, s.person,
        { endpoint: anmeldung.endpoint, expirationTime: anmeldung.expirationTime ?? null,
          keys: { ...(k.p256dh !== undefined ? { p256dh: k.p256dh } : {}), ...(k.auth !== undefined ? { auth: k.auth } : {}) } });
      if (!gespeichert) return antwort({ fehler: "Zu viele Geräte im Betrieb angemeldet." }, 409);
      return antwort({ ok: true });
    }

    /* ------------- E-9: Bestätigung der eigenen E-Mail-Adresse -------------
       Schalter CENTRIC_MAILBESTAETIGUNG (Vorgabe aus: 404). Nur die Person der
       Sitzung, nur ihre gespeicherte Adresse; die Anfrage trägt weder Adresse
       noch Text. Der Code steht nie in einer Antwort (lib/mailbestaetigung.mjs). */
    if (pfad === "mailbestaetigung" || pfad === "mailbestaetigung/anfordern" || pfad === "mailbestaetigung/bestaetigen") {
      const modus = mailbestaetigungModus();
      const lesen = pfad === "mailbestaetigung";
      if (modus === "aus" || req.method !== (lesen ? "GET" : "POST")) return antwort({ fehler: "Unbekannter Pfad." }, 404);
      /* Demo-Sitzungen in Demoräumen (s.demo === true && demo-*) sind oft keiner Person zugeordnet und versenden
         ohnehin keine Bestätigungsmails (testraum). Lesen gibt neutralen Stand 200 zurück; POST-Wege und alle
         echten Konten bleiben unverändert streng geprüft. */
      if (lesen && demoSitzung(s))
        return antwort({ modus, adresse: false, bestaetigt: false, ausstehend: false, demo: true });
      if (s.person === null || s.person === undefined || s.person === "")
        return antwort({ fehler: "Dieser Zugang ist keiner Person zugeordnet." }, 400);
      if (s.demo === true) {
        if (pfad === "mailbestaetigung/anfordern")
          return antwort({ fehler: "Aus diesem Test- oder Demobetrieb gehen keine E-Mails hinaus.", grund: "testraum" }, 409);
        return antwort({ fehler: "Im Demozugang ist die E-Mail-Bestätigung nicht verfügbar.", grund: "demo" }, 403);
      }
      const gelesen = await bestandLesen(store(), s.bestand);
      const bestand = gelesen && gelesen.bestand;
      const rolleWirksam = wirksameRolle(s, bestand);
      if (rollenSitzungOhneFaktor(s, rolleWirksam)) {
        await sitzungBeenden(merkmalAus(req));
        await protokoll("zweifaktor", kennung(req, s), "abgewiesen", "Pflicht: Sitzung ohne zweiten Faktor beendet (Mailbestätigung)");
        return antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.",
          zweifaktor: "neu-anmelden" }, 401);
      }
      const m = bestand ? eigenerMandant(bestand, s) : null;
      const p = m && Array.isArray(m.personen) ? m.personen.find((x) => x && String(x.id) === String(s.person)) : null;
      if (!p) return antwort({ fehler: "Dieser Zugang ist keiner Person zugeordnet." }, 400);
      if (lesen) {
        /* Review-Auflage M3: Leitung und Planung sehen zusätzlich die Quote des Betriebs (nur Zähler). */
        const quote = VOLL.includes(rolleWirksam) ? { quote: await bestaetigungsQuote(store(), { raum: s.bestand, m }) } : {};
        return antwort({ modus, ...(await bestaetigungStand(store(), { raum: s.bestand, m, p })), ...quote });
      }
      const kz = kennung(req, s);
      if (pfad === "mailbestaetigung/anfordern") {
        /* Die Bremse zählt je PERSON (kennungPerson), nicht je Raum: Sonst hätten fünf Anforderungen irgendeiner Person des Betriebs in einer
           Stunde allen übrigen die Sperre von einer Stunde gebracht, und eine Bestätigungsrunde im Betrieb scheiterte an der sechsten Person.
           Tagesgrenzen je Person, Adresse und Betrieb (lib/mailbestaetigung.mjs) bleiben unverändert. */
        const bz = await bremse("mailbestaetigung", kennungPerson(s));
        if (bz.fehler) {
          await eigeneVermerkeZuruecknehmen(bz);
          await protokoll("zustellen", kz, "fehler", "Bremse nicht prüfbar");
          return antwort({ fehler: "Die Anfrageprüfung ist gerade nicht verfügbar. Bitte später erneut versuchen." }, 503);
        }
        if (!bz.frei) return zuVielAntwort(bz.wartet);
        const r = await bestaetigungAnfordern(store(), { raum: s.bestand, m, p });
        await protokoll("zustellen", kz, r.ok ? "mailbestaetigung-angefordert" : "mailbestaetigung-abgewiesen", r.ok ? null : r.grund);
        if (r.ok) return antwort({ ok: true });
        const absage = {
          keineAdresse: [400, "Es ist keine E-Mail-Adresse hinterlegt."],
          bestaetigt: [409, "Diese Adresse ist schon bestätigt."],
          nichtEingerichtet: [503, "Die Bestätigung ist auf diesem Server nicht eingerichtet."],
          testraum: [409, "Aus diesem Test- oder Demobetrieb gehen keine E-Mails hinaus."],
          warten: [429, "Bitte eine Minute warten, bevor ein neuer Code angefordert wird."],
          kontingent: [429, "Für heute wurden genug Codes angefordert. Bitte morgen erneut versuchen."],
          versand: [503, "Die E-Mail konnte gerade nicht verschickt werden. Bitte später erneut versuchen."],
        }[r.grund] || [400, "Das hat nicht geklappt."];
        return antwort({ fehler: absage[1], grund: r.grund }, absage[0]);
      }
      const bz = await bremse("mailbestaetigen", kennungPerson(s));   // je Person, nicht je Raum (siehe oben)
      if (bz.fehler) {
        await eigeneVermerkeZuruecknehmen(bz);
        await protokoll("zustellen", kz, "fehler", "Bremse nicht prüfbar");
        return antwort({ fehler: "Die Anfrageprüfung ist gerade nicht verfügbar. Bitte später erneut versuchen." }, 503);
      }
      if (!bz.frei) return zuVielAntwort(bz.wartet);
      const rumpf = await req.json().catch(() => null);
      if (zuTief(rumpf)) return antwort(zuTiefRumpf(), 400);   /* WP-19.5 Nachtrag (Review #505 A1): Tiefendeckel vor jeder Verwendung des Rumpfs. */
      const code = rumpf && typeof rumpf.code === "string" && rumpf.code.length <= 40 ? rumpf.code : "";
      const r = await bestaetigen(store(), { raum: s.bestand, m, p, code });
      await protokoll("zustellen", kz, r.ok ? "mailbestaetigung-bestaetigt" : "mailbestaetigung-ungueltig", null);
      return r.ok ? antwort({ ok: true }) : antwort({ fehler: "Der Code ist ungültig oder abgelaufen." }, 400);
    }

    /* ------------------- Zustellstatus der eigenen Person -------------------
       WP-30: Je eigener Mitteilung und Kanal: zugestellt, zurückgestellt,
       fehlgeschlagen, übersprungen — ohne Inhalt und ohne Adresse. Nur die
       Person selbst; wer keiner Person zugeordnet ist, bekommt nichts. */
    if (pfad === "status" && req.method === "GET") {
      if (s.person === null || s.person === undefined || s.person === "")
        return antwort({ fehler: "Dieser Zugang ist keiner Person zugeordnet." }, 400);
      const gelesen = await bestandLesen(store(), s.bestand);
      const bestand = gelesen && gelesen.bestand;
      if (rollenSitzungOhneFaktor(s, wirksameRolle(s, bestand))) {
        await sitzungBeenden(merkmalAus(req));
        await protokoll("zweifaktor", kennung(req, s), "abgewiesen", "Pflicht: Sitzung ohne zweiten Faktor beendet (Zustellstatus)");
        return antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.",
          zweifaktor: "neu-anmelden" }, 401);
      }
      const m = bestand ? eigenerMandant(bestand, s) : null;
      if (!m) return antwort({ fehler: "Kein Betrieb vorhanden." }, 404);
      return antwort({ stand: await zustellStatusEigene(store(), s.bestand, m, s.person) });
    }

    /* ------ BE-18/19: Lesestatus der geplanten Vertragsbenachrichtigungen ------
       Rein lesend (kein Versand, kein Löschlauf). Nur mit CENTRIC_VERTRAGSDATEN
       und nur für einen Betreiber mit zweitem Faktor (ohne Demo). */
    if (pfad === "vertragsbenachrichtigungen") {
      if (!vertragsdatenAn()) return antwort({ fehler: "Nicht gefunden." }, 404);
      if (req.method !== "GET") return antwort({ fehler: "Nur GET." }, 405);
      if (s.rolle !== "betreiber" || s.demo === true || s.zweifaktor !== true) {
        return antwort({ fehler: "Nur der Betreiber mit zweitem Faktor sieht diesen Status." }, 403);
      }
      const raumVB = url.searchParams.get("raum");
      const mandantVB = url.searchParams.get("mandantId");
      const qaRaumVB = qaBetreiberRaum(s);
      if (!raumVB || !mandantVB || !/^[A-Za-z0-9._-]{1,120}$/.test(raumVB) || !/^[A-Za-z0-9._-]{1,120}$/.test(mandantVB)) {
        return antwort({ fehler: "Angaben: raum und mandantId (Kennungen)." }, 400);
      }
      if (qaRaumVB && raumVB !== qaRaumVB) {
        return antwort({ fehler: "Dieser Betreiberzugang ist auf seinen eigenen Datenraum begrenzt.", code: "QA_RAUM_VERWEIGERT" }, 403);
      }
      const standVB = await vertragsBenachrichtigungenLesen(store(), raumVB, mandantVB);
      return antwort({
        versandAktiv: VERTRAGS_BENACHRICHTIGUNG_VERSAND_AKTIV,
        loeschlaufAktiv: VERTRAGS_LOESCHLAUF_AKTIV,
        raum: raumVB,
        mandantId: mandantVB,
        eintraege: standVB.eintraege,
        unzustellbar: standVB.betreiberMeldungen,
      });
    }

    return antwort({ fehler: "Unbekannter Pfad." }, 404);
  } catch (e) {
    /* Gerade nicht lesbar oder gerade gesperrt (bestand.mjs, voruebergehend):
       503 statt „Serverfehler" — und nie als „gibt es nicht" gewertet. */
    if (voruebergehend(e)) return antwort({ fehler: "Gerade nicht verfügbar.",
      text: "Bitte in einigen Sekunden noch einmal versuchen.", code: e.code }, 503);
    /* Dieselbe Zurückhaltung wie in daten.mjs: Nach außen nur, dass es
       schiefging. Die Einzelheiten stehen im Protokoll. */
    await protokoll("fehler", kennung(req, null), "zustellung",
      String(e && e.message || e).slice(0, 200));
    return antwort({ fehler: "Serverfehler",
      text: "Das hat nicht geklappt. Versuch es noch einmal." }, 500);
  }
};

export const config = { path: ["/zustellung/*"], lesegrenze: (pfad) => !/\/(schluessel|abmelden)$/.test(pfad) };
