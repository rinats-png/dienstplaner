import { rechtstextStand, freigegebenerStand, demoStandAktiv } from "../lib/einwilligung.mjs";
import { schichtmodellWirkungAn, schichtmodellWirkungAb, schichtmodellWirkungAbRoh, SCHICHTMODELL_WIRKUNG_FRUEHESTENS,
  schichtmodellWirkungBetriebStichtag } from "../lib/schalter.mjs";
import { smtpStatus } from "../lib/post-smtp.mjs";
import { mailwegKonfiguriert, resendAbsenderGueltig, istResendSandboxAbsender } from "../lib/post.mjs";
import { getStore } from "../lib/ablage.mjs";
import { randomInt } from "node:crypto";
import { istProduktion } from "../lib/umgebung.mjs";
import { mailbestaetigungWarnung } from "../lib/mailbestaetigung.mjs";
import { rollenPflicht, rollenPflichtUnerwartet } from "../lib/betreiber-zweifaktor.mjs";
import { bremse, entlasten, kennung, herkunftErlaubt, zuVielAntwort,
  protokoll, GRENZEN, xffOhneVertrauen } from "../lib/schutz.mjs";
import { ablageSchluessel, erstanmeldefrist } from "../lib/codes.mjs";
import { kontoSchreiben, kontoAendern, alleKonten, raumUebersicht } from "../lib/konten.mjs";
import { bestandLesen, raumBelegt } from "../lib/bestand.mjs";
import { leseAnteil, LESEN_BELEGT } from "../lib/lesegrenze.mjs";
import { neueRaumKennung, expliziteKennungFehler } from "../lib/raumkennung.mjs";
import { wirkungsbeginnUebersicht, wirkungsVorpruefungBetrieb, wirkungsfreigabeWarnungen } from "../lib/schichtmodell-sperre.mjs";
import { kalenderUmstellungWarnungen } from "../lib/schalter.mjs";
import { MARKE, datenrettungFreigeben, DATENRETTUNG_GRUND, DATENRETTUNG_WIRKUNG } from "../lib/sicherungen.mjs";
import { betriebstag } from "../lib/betriebszeit.mjs";
import { ROLLEN_VERGEBBAR, rolleVergebbar } from "../lib/rechte.mjs";
import { betriebFuerNeuenCode, bindungsVorschau } from "../lib/erstbefuellung.mjs";
import { aktivePerson } from "../lib/personengueltig.mjs";
import { heuteBerlin } from "../lib/zeiterfassung.mjs";
import { raumLage, ersteinrichtungVermerken, neueZugaengeErlaubt, KUNDENRAUM_TEXT } from "../lib/kundenraumschutz.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import { erstleitungAusstellen, erstleitungVermerk, erstleitungEingerichtet, erstleitungRegimeVermerken }
  from "../lib/erstleitung.mjs";
import { verwalterPruefen, verwalterAnlegen, verwalterListe, verwalterSperren, verwalterAktiv, verwalterAblaufLage,
  verwalterZweifaktorIrgendwo, VerwalterBuchFehler }
  from "../lib/verwalter.mjs";
import { z10Sicherungsnachweis } from "../lib/widerrufbuchsicherung.mjs";
import { abloesebuchWirksam, zweifaktorStand, zweifaktorBeginnen, zweifaktorBestaetigen, zweifaktorPruefen,
  zweifaktorAbschalten, nachweisAusstellen, zweifaktorMoeglich, wiederherstellungNeu } from "../lib/zweifaktor.mjs";

/* ==========================================================================
   EINRICHTUNG
   Legt Zugänge an. Geschützt durch ein Verwaltungskennwort, das als
   Umgebungsvariable hinterlegt wird — nie im Quelltext.

   Aufruf einmalig nach dem ersten Deployment:
     curl -X POST https://<site>/einrichten \
       -H "content-type: application/json" \
       -d '{"verwaltung":"<CENTRIC_ADMIN>","name":"Nordwacht","bestand":"neu"}'
   ========================================================================== */

/* S-8 Nachtrag: in der Spur nur die Kennung des Verwalters (v:<8 Hex> oder „ursprung“), kein Name. */
const verwalterKennung = (/** @type {any} */ wer) => (wer && wer.kennung ? `v:${wer.kennung}` : "v:unbekannt");
/* W21: Eingegebene Verwalterkennung nur als Hex-Kennung (mind. 8 Zeichen) ins Protokoll — kein Klarname/Freitext. */
const protokollVerwalterKennung = (/** @type {unknown} */ roh) => {
  const s = typeof roh === "string" ? roh.trim() : "";
  return /^[0-9a-f]{8,64}$/i.test(s) ? `v:${s.slice(0, 8).toLowerCase()}` : "v:ungueltig";
};
const store = () => getStore({ name: "centric", consistency: "strong" });
const antwort = (d, status = 200) => new Response(JSON.stringify(d, null, 2),
  { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

export default async (req) => {
  const url = new URL(req.url);
  const pfad = url.pathname.replace(/^\/einrichten\/?/, "");
  if (!["", "verwalter", "umgebung", "uebersicht", "wirkungsbeginn", "wirkungsvorpruefung", "bindung", "zweifaktor", "datenrettung"].includes(pfad))
    return antwort({ fehler: "Unbekannter Pfad." }, 404);
  if (pfad === "" && req.method !== "POST") return antwort({ fehler: "Nur POST." }, 405);

  /* Zustandsändernde Anfragen nur von der eigenen Seite (siehe schutz.mjs). */
  if (!herkunftErlaubt(req))
    return antwort({ fehler: "Diese Anfrage kommt nicht von der Anwendung." }, 403);

  /* Fünf Versuche in zehn Minuten, danach eine Stunde Sperre. Wer das
     Verwaltungskennwort raten will, braucht mit dieser Bremse länger als
     ein Menschenleben. */
  const k = kennung(req, null);
  const b = await bremse("einrichten", k);
  if (!b.frei) { await protokoll("einrichten", k, "gebremst", b.grund);
    return zuVielAntwort(b.wartet); }

  const s0 = store();

  let body;
  try { body = req.method === "GET" ? {} : await req.json(); } catch { body = {}; }
  /* Nur ein JSON-Objekt ist ein Rumpf; alles andere (null, Zahl, Liste, Text) zählt wie ein leerer —
     dann fehlt der Schlüssel, und die Prüfung unten antwortet. */
  if (!body || typeof body !== "object" || Array.isArray(body)) body = {};
  /* WP-19.5 Nachtrag (Review #505 A1): Tiefendeckel vor jeder Verwendung des Rumpfs. */
  if (zuTief(body)) return antwort(zuTiefRumpf(), 400);

  /* Der Schlüssel darf im Rumpf stehen (wie bisher) oder im Kopf. GET kennt
     keinen Rumpf — ohne den Kopf ließe sich die Liste gar nicht abrufen. */
  const kopfSchluessel = (req.headers.get("authorization") || "").startsWith("Bearer ")
    ? req.headers.get("authorization").slice(7) : null;
  const verwaltung = body.verwaltung || kopfSchluessel;

  /* Wer ist das? Entweder ein benanntes Verwalterkonto oder der
     Ursprungsschlüssel aus der Umgebung. Beides wird zeitkonstant
     verglichen — vorher brach !== beim ersten abweichenden Zeichen ab. */
  const wer = await verwalterPruefen(s0, verwaltung);
  if (!wer) {
    await new Promise((r) => setTimeout(r, 400));
    await protokoll("einrichten", k, "abgewiesen", pfad || "zugang");
    /* Ohne jeden Schlüssel steht die Anwendung noch vor der Einrichtung —
       das ist ein anderer Fall als ein falscher Schlüssel und verdient
       einen anderen Satz. */
    if (!process.env.CENTRIC_ADMIN && (await verwalterAktiv(s0)) === 0)
      return antwort({ fehler: "Es gibt noch keinen Verwalterzugang. "
        + "CENTRIC_ADMIN in den Umgebungsvariablen setzen und damit das erste "
        + "benannte Konto anlegen." }, 500);
    return antwort({ fehler: "Verwaltungsschlüssel stimmt nicht." }, 401);
  }
  await entlasten("einrichten", k);

  /* W20-03 / W21-05: Lesezugriffe erst nach erfolgreicher Prüfung/Entlastung begrenzen (lib/lesegrenze.mjs). */
  const anteil = leseAnteil(s0);
  try {
    return await einrichtenNachAnmeldung(req, url, pfad, k, s0, body, wer, anteil);
  } catch (e) {
    if (e && /** @type {any} */ (e).code === LESEN_BELEGT)
      return new Response(JSON.stringify({ fehler: "Lesezugriffe gerade ausgelastet.",
        text: "Bitte in einigen Sekunden noch einmal versuchen.", code: LESEN_BELEGT }, null, 2),
      { status: 503, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store",
        "retry-after": String(/** @type {any} */ (e).wartet || 3) } });
    throw e;
  } finally { anteil.frei(); }
};

async function einrichtenNachAnmeldung(req, url, pfad, k, s0, body, wer, anteil) {
  const { name, bestand: bestandAngabe, rolle, person, betrieb, hinweis, demo, gruppe } = body || {};
  const bestandGeschuetzt = async (raum) => {
    await anteil.belegen(raum, { sitzung: verwalterKennung(wer), betrieb: raum });
    return bestandLesen(s0, raum);
  };

  /* ---------------------------- Zweiter Faktor (WP-32) ---------------
     Ist für diesen Schlüssel ein zweiter Faktor eingerichtet, gilt er für
     JEDEN Aufruf von /einrichten — Lesen eingeschlossen. Mitzuschicken ist
     ein Code der App (Rumpf `zweifaktor` oder Kopf `x-centric-zweifaktor`),
     ein Wiederherstellungscode oder ein Nachweis
     (Kopf `x-centric-zweifaktor-nachweis`, siehe zweifaktor.mjs).
     Abschalten und das Holen eines Nachweises verlangen einen frischen
     Code, nie einen Nachweis.

     Ebenso Anlegen und Sperren von Verwalterschlüsseln (WP-32 M1): Wer
     einen Nachweis abgreift, soll sich damit keinen eigenen Dauerzugang
     anlegen können.

     Pflicht für Schlüssel OHNE zweiten Faktor — sie kommen nur noch an
     /einrichten/zweifaktor heran, zum Einrichten:
       - sobald irgendein nutzbarer Verwalterschlüssel einen aktiven
         zweiten Faktor hat (automatisch; sonst wäre ein neu angelegter
         Schlüssel der Weg um ihn herum), oder
       - mit CENTRIC_ZWEIFAKTOR_PFLICHT=1 von Anfang an. */
  const zfCode = (body && body.zweifaktor) || req.headers.get("x-centric-zweifaktor") || null;
  const zfNachweis = req.headers.get("x-centric-zweifaktor-nachweis") || null;
  const zfAktion = pfad === "zweifaktor" && req.method === "POST" ? String(body.aktion || "") : "";
  const zfAbschalten = pfad === "zweifaktor" && req.method === "DELETE";
  /* WP-32d (Review 1): In der Auslieferung ist der zweite Faktor auch für Verwalterschlüssel Pflicht — sonst legte
     der Schlüssel allein einen Betreibercode an und richtete dessen Faktor selbst ein. */
  const zfPflichtUmgebung = istProduktion() || (process.env.CENTRIC_ZWEIFAKTOR_PFLICHT || "").trim() === "1";
  const zfVerwalterAenderung = (pfad === "verwalter" && (req.method === "POST" || req.method === "DELETE"))
    || pfad === "datenrettung";                                             // W78 P6 (5): nur mit frischem Code, nie mit Nachweis
  const zfKennungen = [`v:${wer.zweifaktorId.slice(0, 16)}`, k];
  /** Bremse für Code-Versuche: je Schlüssel und je Herkunft, fail-closed. */
  const zfBremse = async () => {
    for (const kk of zfKennungen) {
      const bz = await bremse("zweifaktor", kk);
      if (!bz.frei) { await protokoll("zweifaktor", k, "gebremst", bz.grund);
        return zuVielAntwort(bz.wartet); }
      if (bz.fehler && GRENZEN.zweifaktor.failClosed)
        return antwort({ fehler: "Der zweite Faktor lässt sich gerade nicht prüfen. "
          + "Bitte später erneut versuchen." }, 503);
    }
    return null;
  };
  const zfEntlasten = async () => { for (const kk of zfKennungen) await entlasten("zweifaktor", kk); };

  let zfStand;
  try { zfStand = await zweifaktorStand(s0, wer.zweifaktorId); }
  catch {
    return antwort({ fehler: "Der zweite Faktor lässt sich gerade nicht prüfen. "
      + "Bitte später erneut versuchen." }, 503);
  }
  const zfPflicht = zfPflichtUmgebung || zfStand.aktiv || await verwalterZweifaktorIrgendwo(s0);
  /* WR-2: Die Neugenerierung der Wiederherstellungscodes prüft ihren frischen Code aus der App selbst — zusammen mit
     dem Erzeugen und Ersetzen unter EINER Sperre (zweifaktor.mjs, wiederherstellungNeu). Die allgemeine Prüfung unten
     liefe vorher und verbrauchte den Zeitschritt. Ein Wiederherstellungscode oder Nachweis gilt dort nie. */
  const zfNeu = zfAktion === "wiederherstellung-neu";
  if (zfStand.aktiv && !zfNeu) {
    const nurCode = zfAbschalten || zfAktion === "nachweis" || zfVerwalterAenderung;
    if (!zfCode && (nurCode || !zfNachweis)) {
      await protokoll("zweifaktor", k, "abgewiesen", `fehlt · ${verwalterKennung(wer)}`);
      return antwort({ fehler: nurCode
        ? "Dafür ist ein frischer Code aus der App nötig."
        : "Für diesen Schlüssel ist ein zweiter Faktor eingerichtet. Bitte den Code aus der App mitschicken.",
      zweifaktor: "erforderlich" }, 401);
    }
    if (zfCode) { const gebremst = await zfBremse(); if (gebremst) return gebremst; }
    const p = await zweifaktorPruefen(s0, wer.zweifaktorId,
      { code: zfCode || undefined, nachweis: zfNachweis || undefined, nachweisErlaubt: !nurCode });
    if (!p.ok) {
      /* W13 Low: Ablösebuch nicht prüfbar („buch“) oder Pfeffer fehlt („pfeffer“): nicht „falsch“, sondern 503 —
         nichts ist entschieden, und der Faktor des Verwalters ist nicht schuld. */
      if (p.grund === "buch" || p.grund === "pfeffer") {
        await protokoll("zweifaktor", k, "fehler", `nicht prüfbar (${p.grund}) · ${verwalterKennung(wer)}`);
        return antwort({ fehler: "Der zweite Faktor lässt sich gerade nicht prüfen. Bitte später erneut versuchen." }, 503);
      }
      await new Promise((r) => setTimeout(r, 400));
      await protokoll("zweifaktor", k, "abgewiesen", `${p.grund} · ${verwalterKennung(wer)}`);
      return antwort({ fehler: p.grund === "wiederholt"
        ? "Dieser Code wurde schon verwendet. Bitte den nächsten abwarten."
        : "Der zweite Faktor stimmt nicht.", zweifaktor: "falsch" }, 401);
    }
    if (zfCode) await zfEntlasten();
    if (p.art === "wiederherstellung")
      await protokoll("zweifaktor", k, "erfolg", `Wiederherstellungscode verbraucht · ${verwalterKennung(wer)}`);
  } else if (zfPflicht && pfad !== "zweifaktor") {
    await protokoll("zweifaktor", k, "abgewiesen", `Pflicht, nicht eingerichtet · ${verwalterKennung(wer)}`);
    return antwort({ fehler: "Ein zweiter Faktor ist Pflicht und für diesen Schlüssel noch nicht "
      + "eingerichtet. Zuerst unter /einrichten/zweifaktor einrichten.", zweifaktor: "einrichten" }, 403);
  }

  if (pfad === "zweifaktor") {
    const id = wer.zweifaktorId;
    if (req.method === "GET") {
      /* Neu gelesen: Ein eben verbrauchter Wiederherstellungscode zählt mit. */
      const st = await zweifaktorStand(s0, id);
      return antwort({ aktiv: st.aktiv, ausstehend: st.ausstehend,
        wiederherstellungUebrig: st.wiederherstellungUebrig, pflicht: zfPflicht,
        moeglich: zweifaktorMoeglich(), ich: wer.name });
    }

    if (req.method === "DELETE") {
      if (!zfStand.aktiv) return antwort({ fehler: "Es ist kein zweiter Faktor eingerichtet." }, 409);
      try { await zweifaktorAbschalten(s0, id); }
      catch {
        return antwort({ fehler: "Abschalten gerade nicht möglich — die Ablage antwortet nicht. "
          + "Der zweite Faktor bleibt eingerichtet." }, 503);
      }
      await protokoll("zweifaktor", k, "erfolg", `abgeschaltet · ${verwalterKennung(wer)}`);
      return antwort({ ok: true, aktiv: false });
    }

    if (req.method !== "POST") return antwort({ fehler: "Nur GET, POST oder DELETE." }, 405);

    if (zfAktion === "beginnen") {
      if (zfStand.aktiv) return antwort({ fehler: "Der zweite Faktor ist schon eingerichtet. "
        + "Zum Neueinrichten erst abschalten." }, 409);
      const erg = await zweifaktorBeginnen(s0, id, wer.name);
      if (erg.fehler === "pfeffer") return antwort({ fehler: "CENTRIC_PFEFFER fehlt. Ohne ihn lässt "
        + "sich das Geheimnis nicht verschlüsselt ablegen." }, 503);
      if (erg.fehler) return antwort({ fehler: "Der zweite Faktor ist schon eingerichtet." }, 409);
      await protokoll("zweifaktor", k, "erfolg", `Einrichtung begonnen · ${verwalterKennung(wer)}`);
      return antwort({ ok: true, geheimnis: erg.geheimnis, otpauth: erg.otpauth,
        hinweis: "Geheimnis und Adresse erscheinen genau einmal. In der App erfassen und "
          + "mit dem ersten Code bestätigen (aktion: bestaetigen)." });
    }

    if (zfAktion === "bestaetigen") {
      if (zfStand.aktiv) return antwort({ fehler: "Der zweite Faktor ist schon eingerichtet." }, 409);
      if (!zfStand.ausstehend) return antwort({ fehler: "Es ist keine Einrichtung begonnen." }, 409);
      if (!zfCode) return antwort({ fehler: "Bitte den ersten Code aus der App angeben." }, 400);
      const gebremst = await zfBremse(); if (gebremst) return gebremst;
      const erg = await zweifaktorBestaetigen(s0, id, zfCode);
      if (erg.fehler === "pfeffer") return antwort({ fehler: "Das Geheimnis lässt sich nicht "
        + "entschlüsseln (CENTRIC_PFEFFER fehlt oder wurde geändert). Neu beginnen." }, 503);
      if (erg.fehler === "epoche" || erg.fehler === "buch") return antwort({ fehler: "Der zweite Faktor lässt sich gerade nicht prüfen. "
        + "Bitte später erneut versuchen." }, 503);
      if (erg.fehler) {
        await new Promise((r) => setTimeout(r, 400));
        await protokoll("zweifaktor", k, "abgewiesen", `Bestätigung · ${verwalterKennung(wer)}`);
        return antwort({ fehler: "Der Code stimmt nicht.", zweifaktor: "falsch" }, 401);
      }
      await zfEntlasten();
      await protokoll("zweifaktor", k, "erfolg", `eingerichtet · ${verwalterKennung(wer)}`);
      return antwort({ ok: true, aktiv: true, wiederherstellung: erg.wiederherstellung,
        hinweis: "Die Wiederherstellungscodes erscheinen genau einmal. Jeder gilt einmal. "
          + "Gespeichert ist nur ihre Prüfsumme." });
    }

    if (zfAktion === "nachweis") {
      if (!zfStand.aktiv) return antwort({ fehler: "Es ist kein zweiter Faktor eingerichtet." }, 409);
      return antwort({ ok: true, ...(await nachweisAusstellen(s0, id)),
        hinweis: "Im Kopf x-centric-zweifaktor-nachweis mitschicken. Gilt 15 Minuten, nur für "
          + "diesen Schlüssel, nicht zum Abschalten." });
    }
    if (zfNeu) {
      /* WR-2: Verwalterschlüssel (oben geprüft, erster Faktor) UND frischer Code aus der App. */
      if (!zfStand.aktiv) return antwort({ fehler: "Es ist kein zweiter Faktor eingerichtet." }, 409);
      const neuCode = typeof zfCode === "string" ? zfCode.replace(/\s/g, "") : "";
      if (!neuCode) return antwort({ fehler: "Dafür ist ein frischer Code aus der App nötig.",
        zweifaktor: "erforderlich" }, 401);
      const gebremst = await zfBremse(); if (gebremst) return gebremst;
      if (!/^\d{6}$/.test(neuCode)) {
        await new Promise((r) => setTimeout(r, 400));
        await protokoll("zweifaktor", k, "abgewiesen", "Neugenerierung ohne Code aus der App");
        return antwort({ fehler: "Neue Wiederherstellungscodes gibt es nur mit dem aktuellen Code aus der App, "
          + "nicht mit einem Wiederherstellungscode.", zweifaktor: "falsch" }, 401);
      }
      let r;
      try { r = await wiederherstellungNeu(s0, id, neuCode); }
      catch {
        return antwort({ fehler: "Der zweite Faktor lässt sich gerade nicht prüfen. "
          + "Bitte später erneut versuchen." }, 503);
      }
      if (!r.ok && (r.fehler === "pfeffer" || r.fehler === "epoche" || r.fehler === "buch"))   // W13 Low: Ablösebuch nicht prüfbar
        return antwort({ fehler: "Der zweite Faktor lässt sich gerade nicht prüfen. "
          + "Bitte später erneut versuchen." }, 503);
      if (!r.ok) {
        await new Promise((res) => setTimeout(res, 400));
        await protokoll("zweifaktor", k, "abgewiesen", `Neugenerierung · ${r.fehler}`);
        return antwort({ fehler: r.fehler === "wiederholt"
          ? "Dieser Code wurde schon verwendet. Bitte den nächsten abwarten."
          : "Der zweite Faktor stimmt nicht.", zweifaktor: "falsch" }, 401);
      }
      await zfEntlasten();
      await protokoll("zweifaktor", k, "erfolg", "Wiederherstellungscodes neu erzeugt");
      return antwort({ ok: true, wiederherstellung: r.wiederherstellung,
        hinweis: "Neue Wiederherstellungscodes. Sie erscheinen genau einmal; jeder gilt einmal. Alle bisherigen "
          + "Wiederherstellungscodes gelten nicht mehr." });
    }
    return antwort({ fehler: "Unbekannte Aktion. Erlaubt: beginnen, bestaetigen, nachweis, "
      + "wiederherstellung-neu." }, 400);
  }

  /* Beschäftigte und Schichtverantwortung schreiben nur, was zu ihrer
     Person gehört — ein Code dieser Rollen ohne Person kann deshalb nichts
     und sieht in der Oberfläche eine Rollenauswahl statt eines Menschen.
     Solche Codes entstehen gar nicht erst.

     Diese Prüfung steht bewusst hinter dem Verwaltungsschlüssel und hinter
     dem Entlasten: Wer sich ausgewiesen hat und dann einen fachlichen
     Fehler macht, soll dafür nicht in die Bremse gegen das Erraten des
     Schlüssels laufen. */
  /* Nur Rollen, die es gibt (Commit D1d). Bis hierher nahm diese Stelle
     jede Bezeichnung an; eine Sitzung mit erfundener Rolle fiel beim Lesen
     auf den Rohbestand des eigenen Betriebs durch. Seit 2026-11-07 gibt es
     auch keine Vorgabe „kunde" mehr: Ohne ausdrückliche Rolle entsteht kein
     Zugang, und „kunde" selbst wird nicht mehr vergeben. Eine Demo ist
     `demo: true` mit einer echten Rolle (z. B. „leitung"). */
  if (req.method === "POST" && !pfad && !rolleVergebbar(rolle))
    return antwort({ fehler: rolle === undefined || rolle === null || rolle === ""
      ? "Eine Rolle ist nötig."
      : (rolle === "kunde" ? "Die Rolle „kunde“ wird nicht mehr vergeben." : "Diese Rolle gibt es nicht."),
      text: `Erlaubt sind: ${ROLLEN_VERGEBBAR.join(", ")}. Ein Demozugang ist demo: true mit einer dieser Rollen.` }, 400);

  if (req.method === "POST" && !pfad && (rolle === "mitarbeiter" || rolle === "subplaner")
      && (person === null || person === undefined || person === ""))
    return antwort({ fehler: `Ein Zugang der Rolle „${rolle}" braucht eine Person. `
      + "Bitte die Kennung der Person aus dem Betrieb angeben." }, 400);

  /* ---------------------------- Verwalterkonten ----------------------
     Ein Geheimnis für alle lässt sich weder entziehen noch zuordnen.
     Benannte Konten lösen beides: eigener Schlüssel je Person, einzeln
     widerrufbar, mit Namen im Protokoll.                              */
  if (pfad === "verwalter") {
    if (req.method === "GET")
      return antwort({ verwalter: await verwalterListe(s0), ich: wer.name });

    if (req.method === "POST") {
      if (!body.neuerName || String(body.neuerName).trim().length < 2)
        return antwort({ fehler: "Bitte einen Namen angeben." }, 400);
      const erg = await verwalterAnlegen(s0, {
        name: body.neuerName, email: body.email, tage: body.tage, durch: wer.name });
      await protokoll("verwalter", k, "angelegt", `v:${erg.kennung} durch ${verwalterKennung(wer)}`);
      return antwort({ ok: true, ...erg, name: String(body.neuerName).trim(),
        hinweis: "Dieser Schlüssel erscheint genau einmal. Gespeichert ist nur seine "
          + "Prüfsumme." });
    }

    if (req.method === "DELETE") {
      if (!body.kennung) return antwort({ fehler: "Keine Kennung angegeben." }, 400);
      const zielKennung = typeof body.kennung === "string" ? body.kennung.trim().toLowerCase() : "";
      const zielKennungGueltig = /^[0-9a-f]{8,64}$/.test(zielKennung);
      if (wer.art === "konto" && zielKennungGueltig && wer.zweifaktorId.startsWith(zielKennung))
        return antwort({ fehler: "Der eigene Zugang lässt sich nicht sperren. "
          + "Sonst steht am Ende niemand mehr bereit." }, 400);
      let n = 0;
      if (zielKennungGueltig) {
        try { n = await verwalterSperren(s0, zielKennung); }
        catch (e) {
          if (!(e instanceof VerwalterBuchFehler)) throw e;
          /* E-M6: Die Sperre wirkt (Ablage), nur das Widerrufbuch fehlt — laut melden, nie still. */
          await protokoll("verwalter", k, "fehler",
            `Widerruf wirksam, Widerrufbuch nicht beschrieben: ${protokollVerwalterKennung(body.kennung)} durch ${verwalterKennung(wer)}`);
          return antwort({ fehler: "Widerruf wirksam, Widerrufbuch nicht beschrieben.", widerrufWirksam: true, gesperrt: e.gesperrt,
            text: "Der Schlüssel ist gesperrt. Dass er nach dem Zurückspielen einer älteren Sicherung gesperrt bleibt, holt der "
              + "nächste Serverstart nach (BEREITSTELLUNG.md §5.4)." }, 503);
        }
      }
      await protokoll("verwalter", k, "gesperrt", `${protokollVerwalterKennung(body.kennung)} durch ${verwalterKennung(wer)}`);
      return antwort({ ok: true, gesperrt: n });
    }
    return antwort({ fehler: "Nur GET, POST oder DELETE." }, 405);
  }

  /* ---------------------------- Umgebungsbericht ---------------------
     Ob eine Umgebungsvariable im Container angekommen ist, war von außen
     nicht feststellbar — die .env liegt mit Rechten 600 auf dem Server,
     und wer sie setzt, kann anschließend nur raten, ob der Container sie
     gelesen hat. Das hat schon einmal dazu geführt, dass eine Anwendung
     ohne Pfeffer lief, ohne dass es jemandem auffiel.

     Deshalb hier: ja oder nein, nie der Wert. Der Bericht steht hinter
     derselben Prüfung wie das Anlegen von Zugängen; wer ihn lesen darf,
     dürfte die Werte ohnehin setzen.                                   */
  if (pfad === "umgebung") {
    if (req.method !== "GET") return antwort({ fehler: "Nur GET." }, 405);

    const gesetzt = (n) => !!(process.env[n] || "").trim();
    const absender = (process.env.CENTRIC_ABSENDER || "").trim();
    /* Resends Sandbox-Adresse stellt ausschließlich an den Kontoinhaber
       zu. Sie ist gesetzt und funktioniert — nur eben nicht für Kunden. */
    const sandbox = istResendSandboxAbsender(absender);

    const warnungen = [];
    if (!gesetzt("CENTRIC_PFEFFER"))
      warnungen.push("CENTRIC_PFEFFER fehlt. Zugangscodes liegen als ungesalzenes "
        + "SHA-256 im Speicher. Jetzt setzen — nach dem ersten Code geht es nicht "
        + "mehr folgenlos.");
    if (gesetzt("CENTRIC_ADMIN"))
      warnungen.push("CENTRIC_ADMIN ist noch gesetzt. Nach dem Anlegen des ersten "
        + "benannten Verwalterkontos gehört der Ursprungsschlüssel gelöscht.");
    const mbWarnung = mailbestaetigungWarnung();   // E-9, Review-Auflage M2
    if (mbWarnung) warnungen.push(mbWarnung);
    const smtp = smtpStatus();
    if (smtp === "fehlerhaft")
      warnungen.push("Der SMTP-Weg ist gewählt, aber fehlerhaft eingerichtet (docs/MAIL-SMTP-IONOS.md). Es geht keine E-Mail hinaus.");
    else if (!gesetzt("RESEND_API_KEY") && smtp !== "konfiguriert")
      warnungen.push("RESEND_API_KEY fehlt. Es geht keine E-Mail hinaus.");
    else if (smtp === "aus" && sandbox)
      warnungen.push("CENTRIC_ABSENDER steht auf der Sandbox-Adresse von Resend. "
        + "Nachrichten erreichen nur den Kontoinhaber, alle übrigen verschwinden "
        + "ohne Fehlermeldung.");
    else if (smtp === "aus" && !resendAbsenderGueltig(absender))
      warnungen.push("CENTRIC_ABSENDER ist leer, ungültig oder eine Platzhalteradresse. "
        + "Es geht keine gültige E-Mail hinaus.");
    if (gesetzt("VAPID_PUBLIC") !== gesetzt("VAPID_PRIVATE"))
      warnungen.push("Vom VAPID-Paar ist nur eine Hälfte gesetzt. So lässt sich "
        + "keine Push-Mitteilung versenden.");
    /* B-XFF-1: ohne Vertrauensliste teilen sich hinter Caddy alle Nutzer eine Herkunft. */
    if (!gesetzt("CENTRIC_VERTRAUTE_PROXYS") && xffOhneVertrauen() > 0)
      warnungen.push("CENTRIC_VERTRAUTE_PROXYS fehlt, aber Anfragen kommen mit X-Forwarded-For "
        + "(also über einen Proxy). Alle Nutzer zählen unter der Adresse des Proxys — die Bremse "
        + "je Herkunft träfe alle gemeinsam. Netz des Caddy-Containers eintragen.");

    /* Betriebsbereitschaft der mailabhängigen öffentlichen Wege (Betreiberentscheidung 2026-12-02): „an“ heißt nicht „betriebsbereit“.
       Registrierung und Kontowiederherstellung gelten erst mit funktionierendem Mailweg als bereit (SMTP konfiguriert, oder Resend-Schlüssel
       mit eigener, nicht-Sandbox-Absenderadresse). Nie ein Wert, nur ja/nein. */
    const mailweg = mailwegKonfiguriert();
    const schalterAn = { registrierung: process.env.CENTRIC_PUBLIC_REGISTRATION === "true",
      kontowiederherstellung: (process.env.CENTRIC_KONTOWIEDERHERSTELLUNG || "").trim() === "1" };
    /* Z10 (W27, Low-1): dieselbe Prüfung wie der Weg (kontowiederherstellung-zugang.mjs): Schalter UND wirksames
       Ablösebuch (gebunden, jetzt prüfbar). Nur lesend — kein Fall, kein Bucheintrag. */
    const abloesebuchAn = process.env.CENTRIC_ABLOESEBUCH === "true";
    let z10Buch = "aus";
    if (schalterAn.kontowiederherstellung && abloesebuchAn) {
      try { z10Buch = await abloesebuchWirksam(s0); } catch { z10Buch = "buch"; }
    }
    /* W51: dieselbe Nachweisprüfung wie der Weg (geprüfte Widerrufbuch-Sicherung, fail-closed). */
    let z10Nachweis = { ok: false, grund: "aus" };
    if (schalterAn.kontowiederherstellung && abloesebuchAn && z10Buch === "ok") {
      try { z10Nachweis = await z10Sicherungsnachweis(); } catch { z10Nachweis = { ok: false, grund: "status-fehlt" }; }
    }
    const betriebsbereit = {
      mailweg,
      registrierung: { schalterAn: schalterAn.registrierung, betriebsbereit: schalterAn.registrierung && mailweg && rechtstextStand() !== null },
      /* Z10 (W27): ohne wirksames Ablösebuch (CENTRIC_ABLOESEBUCH=true) bleibt der Verlustweg geschlossen (fail-closed). */
      kontowiederherstellung: { schalterAn: schalterAn.kontowiederherstellung,
        betriebsbereit: schalterAn.kontowiederherstellung && mailweg && abloesebuchAn && z10Buch === "ok" && z10Nachweis.ok },
    };
    if (schalterAn.registrierung && !mailweg)
      warnungen.push("Die öffentliche Registrierung ist eingeschaltet, aber der Mailweg funktioniert nicht (SMTP oder RESEND_API_KEY mit eigener Absenderadresse fehlt): nicht betriebsbereit.");
    /* SELBSTSTART-1 / E8 Option 8A: Registrierung kennt den vorläufigen Demo-Stand (CENTRIC_DEMO_REGISTRIERUNG);
       /starten öffnet ausschließlich mit freigegebenem Rechtstextstand (FREIGEGEBENER_STAND). Getrennt prüfen,
       damit ein aktiver Demo-Stand einen weiter geschlossenen Selbststart nicht verdeckt. */
    if (schalterAn.registrierung && rechtstextStand() === null)
      warnungen.push("Die öffentliche Registrierung ist eingeschaltet, aber kein Rechtstextstand ist freigegeben (FREIGEGEBENER_STAND, server/lib/einwilligung.mjs) und kein Demo-Stand aktiv: die Registrierung bleibt geschlossen.");
    else if (schalterAn.registrierung && demoStandAktiv())
      warnungen.push("Die öffentliche Registrierung läuft im vorläufigen Demo-Stand (CENTRIC_DEMO_REGISTRIERUNG=true, keine Rechtsfreigabe; FREIGEGEBENER_STAND bleibt null).");
    if (process.env.CENTRIC_SELBSTSTART === "true" && freigegebenerStand() === null)
      warnungen.push("Der Selbststart (/starten) ist eingeschaltet, aber kein Rechtstextstand ist freigegeben (FREIGEGEBENER_STAND, server/lib/einwilligung.mjs): /starten bleibt geschlossen (CENTRIC_DEMO_REGISTRIERUNG öffnet diesen Weg nicht).");
    if (schalterAn.kontowiederherstellung && !mailweg)
      warnungen.push("Die Kontowiederherstellung ist eingeschaltet, aber der Mailweg funktioniert nicht: nicht betriebsbereit.");
    if (schalterAn.kontowiederherstellung && !abloesebuchAn)
      warnungen.push("Die Kontowiederherstellung ist eingeschaltet, aber CENTRIC_ABLOESEBUCH=true fehlt: der Verlustweg bleibt geschlossen.");
    else if (schalterAn.kontowiederherstellung && z10Buch === "aus")
      warnungen.push("Die Kontowiederherstellung ist eingeschaltet, aber das Ablösebuch ist nicht gebunden (NODE_ENV nicht production?): "
        + "der Verlustweg bleibt geschlossen (403).");
    else if (schalterAn.kontowiederherstellung && z10Buch === "buch")
      warnungen.push("Die Kontowiederherstellung ist eingeschaltet, aber das Ablösebuch ist nicht prüfbar (Buch, Siegel, Rücksprung oder "
        + "CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS): der Verlustweg antwortet 503.");
    else if (schalterAn.kontowiederherstellung && !z10Nachweis.ok)
      warnungen.push(`Die Kontowiederherstellung ist eingeschaltet, aber die Widerrufbuch-Sicherung nicht nachgewiesen (${
        "grund" in z10Nachweis ? z10Nachweis.grund : "?"}): der Verlustweg antwortet 503 (docs/acc45/S6-WIDERRUFBUCH-BETREIBERSCHRITTE.md).`);
    /* P2-27 (Variante B): Planwirkung nur mit gültigem Stichtag — sonst wirkt der Schalter nicht (fail-closed). */
    if (schichtmodellWirkungAn() && schichtmodellWirkungAb() === null)
      warnungen.push(schichtmodellWirkungAbRoh() === null
        ? "CENTRIC_SCHICHTMODELL_WIRKUNG ist gesetzt, aber CENTRIC_SCHICHTMODELL_WIRKUNG_AB fehlt oder ist kein Kalendertag (JJJJ-MM-TT): die Planwirkung ist AUS."
        /* E-9 (2026-12-03): nur der Erste eines Monats, frühestens SCHICHTMODELL_WIRKUNG_FRUEHESTENS. */
        : `CENTRIC_SCHICHTMODELL_WIRKUNG_AB muss der Erste eines Monats sein, frühestens ${SCHICHTMODELL_WIRKUNG_FRUEHESTENS} (Betreiberentscheidung E-9): die Planwirkung ist AUS.`);
    /* W71 P6 (1): Planwirkung an, aber kein Betrieb freigegeben bzw. ungültige Einträge der Freigabeliste. */
    warnungen.push(...wirkungsfreigabeWarnungen());
    /* W80 F6 Nacharbeit (1): Stichtage der Kalender-Umstellung — ungültig, zu früh, widersprüchlich, Schalter ohne Stichtag. */
    warnungen.push(...kalenderUmstellungWarnungen());
    /* W55: Ablauf des Verwalterzugangs (längster aktiver Schlüssel); ab 21 Tagen vorher ein Hinweis — nie ein Fehler. */
    const verwalterablauf = verwalterAblaufLage(await verwalterListe(s0));
    if (verwalterablauf.hinweis) warnungen.push(verwalterablauf.hinweis);
    /* SI-P4, Review-Auflage N4: Der Schalter kennt nur „1“. Ein anderer Wert schaltet die Pflicht NICHT ein. */
    if (rollenPflichtUnerwartet())
      warnungen.push("CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT hat einen unerwarteten Wert. Nur „1“ schaltet die Pflicht "
        + "zum zweiten Faktor für Leitung, Planung und Kunde ein — so ist sie AUS.");

    return antwort({
      gepr: new Date().toISOString(),
      umgebung: {
        pfeffer: gesetzt("CENTRIC_PFEFFER"),
        ursprungsschluessel: gesetzt("CENTRIC_ADMIN"),
        mailversand: mailweg,
        smtp, /* nur „konfiguriert“, „fehlerhaft“ oder „aus“ — nie ein Wert */
        absender: absender || null,
        absenderIstSandbox: sandbox,
        pushOeffentlich: gesetzt("VAPID_PUBLIC"),
        pushPrivat: gesetzt("VAPID_PRIVATE"),
        bremseAtomar: gesetzt("REDIS_REST_URL") && gesetzt("REDIS_REST_TOKEN"),
        vertrauteProxys: gesetzt("CENTRIC_VERTRAUTE_PROXYS"),
        zweifaktorPflicht: istProduktion() || (process.env.CENTRIC_ZWEIFAKTOR_PFLICHT || "").trim() === "1",
        rollenZweifaktorPflicht: rollenPflicht(),
      },
      verwalterkonten: await verwalterAktiv(s0),
      verwalterablauf: { stufe: verwalterablauf.stufe, aktiv: verwalterablauf.aktiv, laeuftAb: verwalterablauf.laeuftAb,
        tageBisAblauf: verwalterablauf.tageBisAblauf, schluessel: verwalterablauf.schluessel },
      betriebsbereit,
      warnungen,
      /* Ein leeres `warnungen` ist die einzige Aussage, die zählt. */
      inOrdnung: warnungen.length === 0,
    });
  }

  /* ---------------------------- Übersicht eines Raums ----------------
     Was gibt es schon? Bis hierher konnte das niemand fragen: /einrichten
     legte nur an, und die einzige Liste war die öffentliche Demoliste.
     Das Bereitstellungsskript lief deshalb zweimal blind durch und legte
     jeden Zugang doppelt an.

     Hier stehen die Zugänge eines Raums und die Selbststarts — ohne Codes
     und ohne Prüfsummen. Die gekürzte Kennung genügt zum Sperren.        */
  /* M-6 (E-9): Wirkungsbeginn der Schichtmodelle je Betrieb eines Raums — festgeschrieben, offen (noch nicht beobachtet,
     mit Vorschau bei Wirkung) oder ungültig (gesperrt). Nur lesend: /einrichten beobachtet nicht und schreibt nichts fest. */
  if (pfad === "wirkungsbeginn") {
    if (req.method !== "GET") return antwort({ fehler: "Nur GET." }, 405);
    const raum = url.searchParams.get("bestand") || "";
    if (!/^[a-z0-9][a-z0-9_-]{2,79}$/i.test(raum))
      return antwort({ fehler: "Kein gültiger Raumname." }, 400);
    const gelesenW = await bestandGeschuetzt(raum);
    if (!gelesenW || !gelesenW.bestand) return antwort({ fehler: "Raum nicht gefunden." }, 404);
    /* W71 P6 (1)/(2): mit dem Raum — Freigabe je Betrieb, Vorschau und Vorprüfung nur für freigegebene, offene Betriebe. */
    return antwort({ bestand: raum, schalter: schichtmodellWirkungAn(), stichtag: schichtmodellWirkungAb(),
      warnungen: wirkungsfreigabeWarnungen(), betriebe: wirkungsbeginnUebersicht(gelesenW.bestand, { raum }) });
  }
  /* W71 P6 (2) [S]: Vorprüfung je Betrieb vor dem Eintrag in CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE — nur lesend (kein
     Festschreiben, keine Beobachtung), nur Zahlen und Monate. ?bestand=<raum>&betrieb=<kennung>[&ab=JJJJ-MM-01] */
  if (pfad === "wirkungsvorpruefung") {
    if (req.method !== "GET") return antwort({ fehler: "Nur GET." }, 405);
    const raum = url.searchParams.get("bestand") || "";
    if (!/^[a-z0-9][a-z0-9_-]{2,79}$/i.test(raum))
      return antwort({ fehler: "Kein gültiger Raumname." }, 400);
    const betriebId = url.searchParams.get("betrieb") || "";
    const ab = url.searchParams.get("ab");
    const gelesenV = await bestandGeschuetzt(raum);
    if (!gelesenV || !gelesenV.bestand) return antwort({ fehler: "Raum nicht gefunden." }, 404);
    const m = (Array.isArray(gelesenV.bestand.mandanten) ? gelesenV.bestand.mandanten : [])
      .find((/** @type {any} */ x) => x && typeof x === "object" && String(x.id) === betriebId);
    if (!m) return antwort({ fehler: "Betrieb nicht gefunden." }, 404);
    return antwort({ bestand: raum, betrieb: betriebId, freigabe: schichtmodellWirkungBetriebStichtag(raum, m.id),
      vorpruefung: wirkungsVorpruefungBetrieb(m, { ab: ab || null, heute: betriebstag(new Date()) }) });
  }
  /* W78 P6 (5) [S]: Ausnahmeweg Datenrettung — gibt EINE Wiederherstellung frei, die die Schichtmodelle wie in der Sicherung
     zurückspielt (sonst Variante B). Nur mit eingerichtetem zweiten Faktor und frischem Code (oben, zfVerwalterAenderung);
     ohne eingerichteten Faktor nie, auch wenn er (noch) keine Pflicht ist. Grund Pflicht; in der Spur nur Raum, Betrieb, Marke,
     Verwalterkennung und die Länge des Grunds (der Grund selbst steht im Betriebsprotokoll der Wiederherstellung). */
  if (pfad === "datenrettung") {
    if (req.method !== "POST") return antwort({ fehler: "Nur POST." }, 405);
    if (!zfStand.aktiv) {
      await protokoll("einrichten", k, "abgewiesen", `Datenrettung: ohne zweiten Faktor · ${verwalterKennung(wer)}`);
      return antwort({ fehler: "Die Freigabe einer Datenrettung verlangt einen eingerichteten zweiten Faktor.", code: "ZWEIFAKTOR_NOETIG" }, 403);
    }
    const raumD = String(body.bestand || "");
    const betriebD = String(body.betrieb || "");
    const markeD = String(body.marke || "");
    const grundD = typeof body.grund === "string" ? body.grund.trim() : "";
    if (!/^[a-z0-9][a-z0-9_-]{2,79}$/i.test(raumD)) return antwort({ fehler: "Kein gültiger Raumname." }, 400);
    if (!MARKE.test(markeD)) return antwort({ fehler: "Keine gültige Marke." }, 400);
    if (grundD.length < DATENRETTUNG_GRUND.min || grundD.length > DATENRETTUNG_GRUND.max)
      return antwort({ fehler: `Der Grund ist Pflicht (${DATENRETTUNG_GRUND.min} bis ${DATENRETTUNG_GRUND.max} Zeichen).` }, 400);
    const gelesenD = await bestandGeschuetzt(raumD);
    const mD = gelesenD && gelesenD.bestand && Array.isArray(gelesenD.bestand.mandanten)
      ? gelesenD.bestand.mandanten.find((/** @type {any} */ x) => x && typeof x === "object" && String(x.id) === betriebD) : null;
    if (!mD) return antwort({ fehler: "Betrieb nicht gefunden." }, 404);
    if (!(await s0.get(`sicherung:${raumD}:${markeD}`, { type: "json" }).catch(() => null)))
      return antwort({ fehler: "Diese Sicherung gibt es nicht." }, 404);
    const { bis } = await datenrettungFreigeben(s0, { raum: raumD, betrieb: betriebD, marke: markeD, grund: grundD, durch: verwalterKennung(wer) });
    await protokoll("einrichten", k, "erfolg",
      `Datenrettung freigegeben: ${raumD}/${betriebD} Marke ${markeD} bis ${bis} · ${DATENRETTUNG_WIRKUNG} · Grund ${grundD.length} Zeichen`
      + ` · ${verwalterKennung(wer)}`);
    return antwort({ ok: true, bestand: raumD, betrieb: betriebD, marke: markeD, bis, wirkung: DATENRETTUNG_WIRKUNG });
  }
  if (pfad === "uebersicht") {
    if (req.method !== "GET") return antwort({ fehler: "Nur GET." }, 405);
    const raum = url.searchParams.get("bestand") || "";
    if (!/^[a-z0-9][a-z0-9_-]{2,79}$/i.test(raum))
      return antwort({ fehler: "Kein gültiger Raumname." }, 400);
    return antwort({ ...(await raumUebersicht(s0, raum)), ich: wer.name });
  }

  /* ------------------- Alte Codes an ihren Betrieb binden -------------
     Codes von vor Oktober 2026 zeigen nur über ihre Position auf den
     Betrieb. In einem Raum mit genau einem Betrieb ergänzt die Anmeldung
     die Kennung von selbst. In Räumen mit mehreren Betrieben — dem
     Demoraum — wird nicht geraten: GET zeigt, worauf jeder Code heute
     zeigt (Trockenlauf). POST bindet nur, was ein Mensch geprüft und
     ausdrücklich bestätigt hat, und nur, wenn die Position noch auf
     genau diesen Betrieb zeigt. */
  if (pfad === "bindung") {
    const raumB = req.method === "GET" ? (url.searchParams.get("bestand") || "") : String(body.bestand || "");
    if (!/^[a-z0-9][a-z0-9_-]{2,79}$/i.test(raumB))
      return antwort({ fehler: "Kein gültiger Raumname." }, 400);
    const gelesenB = await bestandGeschuetzt(raumB);
    const bestandB = gelesenB && gelesenB.bestand;
    if (!bestandB) return antwort({ fehler: "Raum ist noch nicht eingerichtet." }, 409);
    const konten = await alleKonten(s0);
    const eigene = Object.entries(konten).filter(([, kk]) => kk && kk.bestand === raumB && kk.rolle !== "betreiber");
    const zugaenge = eigene.map(([h, kk]) => ({ ...kk, kennung: h.slice(-8) }));
    if (req.method === "GET")
      return antwort({ bestand: raumB, trockenlauf: true,
        betriebe: (bestandB.mandanten || []).map((m, i) => ({ stelle: i, id: m.id, name: m.name || null })),
        zugaenge: bindungsVorschau(bestandB, zugaenge) });
    if (req.method !== "POST") return antwort({ fehler: "Nur GET oder POST." }, 405);
    const zuordnung = Array.isArray(body.zuordnung) ? body.zuordnung : [];
    if (!zuordnung.length) return antwort({ fehler: "Keine Zuordnung angegeben." }, 400);
    const ergebnis = [];
    for (const z of zuordnung) {
      const treffer = eigene.filter(([h]) => h.slice(-8) === String(z && z.kennung));
      if (treffer.length !== 1) { ergebnis.push({ kennung: z && z.kennung, gebunden: false, grund: "nicht eindeutig" }); continue; }
      const [h, kk] = treffer[0];
      if (kk.mandantId) { ergebnis.push({ kennung: z.kennung, gebunden: false, grund: "schon gebunden" }); continue; }
      const i = Number(kk.betrieb ?? 0);
      const m = Number.isInteger(i) ? (bestandB.mandanten || [])[i] : null;
      /* W225: Zeigt die Position auf einen anderen Betrieb als den genannten (Demoraum: Zugänge vertauscht), bindet nur
         eine ausdrückliche Bestätigung `abweichend: true` — dann an die genannte Kennung UND ihre Stelle. Die Kennung
         muss im Raum genau einmal vorkommen. Nichts wird geraten: Ohne die Bestätigung bleibt es bei der Absage. */
      /* Die genannte Kennung muss im Raum genau einmal vorkommen — auch ohne Umbindung (doppelte Kennung: nichts). */
      const stellen = typeof z.mandantId === "string" && z.mandantId
        ? (bestandB.mandanten || []).map((x, j) => (x && x.id === z.mandantId ? j : -1)).filter((j) => j >= 0) : [];
      if (stellen.length !== 1) {
        ergebnis.push({ kennung: z.kennung, gebunden: false, grund: "Kennung im Raum nicht eindeutig" });
        continue;
      }
      let ziel = m && stellen[0] === i ? { index: i, m } : null;
      if (!ziel && z.abweichend === true) {
        /* W225-Auflage 2: Eine Umbindung ist fachlich ein neuer Zugang zu diesem Betrieb. Dieselben Schranken wie beim
           Anlegen (Kundenraumschutz, SI-P6) und: Rolle vergebbar, eine genannte Person im Zielbetrieb aktiv und mit
           derselben Rolle. Nicht prüfbar: nichts. */
        const zm = bestandB.mandanten[stellen[0]];
        let lage = null;
        try { lage = await raumLage(s0, raumB); } catch { lage = null; }
        let grundU = null;
        if (!lage) grundU = "Raum nicht prüfbar";
        else if (!neueZugaengeErlaubt(lage, kk.demo === true)) grundU = "Kundenraum: neue Zugänge gesperrt";
        else if (!rolleVergebbar(kk.rolle)) grundU = "Rolle nicht vergebbar";
        else if (kk.person !== null && kk.person !== undefined && kk.person !== "") {
          const p = aktivePerson(zm, kk.person, heuteBerlin());
          if (!p) grundU = "Person im Zielbetrieb nicht aktiv";
          else if ((p.rolle ?? "mitarbeiter") !== kk.rolle) grundU = "Rolle der Person im Zielbetrieb weicht ab";
        }
        if (grundU) {
          ergebnis.push({ kennung: z.kennung, gebunden: false, grund: grundU });
          continue;
        }
        ziel = { index: stellen[0], m: zm };
      }
      if (!ziel) {
        ergebnis.push({ kennung: z.kennung, gebunden: false, grund: "Position zeigt nicht auf diesen Betrieb" });
        continue;
      }
      const zielM = ziel.m, zielI = ziel.index, umgebunden = zielI !== i;
      /* Merge-sicher am frischen Stand (konten.mjs, kontoAendern): eine gleichzeitige Sperre bleibt. */
      await kontoAendern(s0, h, (f) => { const b = f || kk;
        return { ...b, mandantId: zielM.id, betrieb: zielI, gebunden: new Date().toISOString(), gebundenDurch: wer.name,
          ...(umgebunden ? { umgebundenVon: i } : {}) }; });
      ergebnis.push({ kennung: z.kennung, gebunden: true, mandantId: zielM.id, ...(umgebunden ? { betrieb: zielI, umgebundenVon: i } : {}) });
      /* Alte und neue Stelle ins Protokoll — nur Kennungen, keine Namen. */
      if (umgebunden) await protokoll("einrichten", k, "erfolg",
        `Umbindung ${raumB} · Zugang …${String(z.kennung).slice(-8)} · Stelle ${i} → ${zielI} (${zielM.id}) durch ${verwalterKennung(wer)}`);
    }
    await protokoll("einrichten", k, "erfolg",
      `Bindung ${raumB}: ${ergebnis.filter((x) => x.gebunden).length} von ${ergebnis.length} durch ${verwalterKennung(wer)}`);
    return antwort({ bestand: raumB, ergebnis });
  }

  if (!name || !bestandAngabe) return antwort({ fehler: "name und bestand sind nötig." }, 400);
  /* S-7 (Betreiberentscheidung 03.12.): „neu“ vergibt eine zufällige technische Kennung (r-…) für einen neuen Raum.
     Eine ausdrücklich übergebene Kennung für einen Raum, den es noch nicht gibt, prüft expliziteKennungFehler
     (Review W14: nie „t-“; außerhalb von development/test ohne Namensteil). Nur der Betreibercode kann einen
     neuen Raum benennen; Kundenrollen verlangen unten einen eingerichteten Raum. Bestehende Räume behalten ihre
     Kennung. */
  const bestand = bestandAngabe === "neu" ? neueRaumKennung("r", name) : bestandAngabe;
  if (typeof bestand !== "string" || !/^[a-z0-9][a-z0-9_-]{2,79}$/i.test(bestand))
    return antwort({ fehler: "Kein gültiger Raumname." }, 400);
  if (rolle === "betreiber" && bestandAngabe !== "neu") {
    let vorhanden;
    try { vorhanden = await raumBelegt(s0, bestand); }
    catch { return antwort({ fehler: "Der Raum lässt sich gerade nicht prüfen. Bitte später erneut versuchen." }, 503); }
    const kf = vorhanden ? null : expliziteKennungFehler(bestand, [name]);
    if (kf) {
      await protokoll("einrichten", k, "abgewiesen", "Kennung abgewiesen (S-7)");
      return antwort({ fehler: kf }, 400);
    }
  }

  /* Codes für Kundenrollen nur für einen eingerichteten Raum, gebunden an
     Position und Kennung des Betriebs. Bis Oktober 2026 entstand hier auch
     ein Code für einen Raum, den es noch nicht gab — und der erste Client
     befüllte ihn. Den leeren Raum richtet jetzt der Betreiber ein
     (/api/bestand-anlegen); sein eigener Code darf deshalb vorher entstehen. */
  let bindungE = { betrieb: betrieb ?? 0, mandantId: null };
  let lageE = null;
  let mandantE = null;
  if (rolle !== "betreiber") {
    const gelesenE = await bestandGeschuetzt(bestand);
    const b2 = betriebFuerNeuenCode(gelesenE && gelesenE.bestand, betrieb);
    if (b2.grund) {
      const mandantenE = gelesenE && gelesenE.bestand && Array.isArray(gelesenE.bestand.mandanten)
        ? gelesenE.bestand.mandanten : [];
      const b2Idx = betrieb === undefined || betrieb === null ? 0 : Number(betrieb);
      const b2Code = !mandantenE.length ? "raum-nicht-eingerichtet"
        : (!Number.isInteger(b2Idx) || b2Idx < 0 || b2Idx >= mandantenE.length ? "betrieb-stelle-ungueltig"
          : "betrieb-kennung-nicht-eindeutig");
      await protokoll("einrichten", k, "abgewiesen", mandantenE.length ? `${bestand}: ${b2Code}` : b2Code);
      return antwort({ fehler: b2.grund }, 409);
    }
    bindungE = b2;
    mandantE = gelesenE.bestand.mandanten[b2.betrieb];

    /* Personengebundene Codes prüfen analog `bindung` (abweichend): existiert, aktiv und passende Rolle im Zielbetrieb. */
    if (person !== null && person !== undefined && person !== "") {
      const p = aktivePerson(mandantE, person, heuteBerlin());
      if (!p) {
        await protokoll("einrichten", k, "abgewiesen", `${bestand}: Person im Betrieb nicht aktiv (${rolle})`);
        return antwort({ fehler: "Die angegebene Person ist in diesem Betrieb nicht aktiv." }, 409);
      }
      if ((p.rolle ?? "mitarbeiter") !== rolle) {
        await protokoll("einrichten", k, "abgewiesen", `${bestand}: Rolle der Person weicht ab (${rolle})`);
        return antwort({ fehler: "Die Rolle der angegebenen Person weicht von der gewählten Rolle ab." }, 409);
      }
    }

    /* SI-P6, Betreiberentscheidung G.2: Auch hier legt niemand ohne nachweisbare Kundenzustimmung neue Zugänge für
       einen BESTEHENDEN Kundenraum an — für jede Rolle, Demozugang eingeschlossen, gleich ob eine Leitung fehlt.
       Der Verwalterschlüssel (mit zweitem Faktor) ersetzt keine Zustimmung. Erlaubt: die Ersteinrichtung eines neuen
       Betriebs (lib/kundenraumschutz.mjs); in einem Raum, der nur Demozugänge hat, nur weitere Demozugänge.
       Betreibercodes sind kein Kundenzugang und bleiben außerhalb. Lässt sich der Raum nicht lesen: nichts. */
    try { lageE = await raumLage(s0, bestand); }
    catch {
      await protokoll("einrichten", k, "fehler", `${bestand}: Raum nicht prüfbar (Kundenraumschutz)`);
      return antwort({ fehler: "Der Raum lässt sich gerade nicht prüfen. Bitte später erneut versuchen." }, 503);
    }
    if (!neueZugaengeErlaubt(lageE, !!demo)) {
      await protokoll("einrichten", k, "abgewiesen",
        `${bestand}: Kundenraum, neue Zugänge gesperrt (${lageE.art}${lageE.grund ? ` · ${lageE.grund}` : ""}) · ${rolle}${demo ? " demo" : ""}`);
      return antwort({ fehler: KUNDENRAUM_TEXT, grund: "kundenraum_gesperrt" }, 409);
    }
  } else {
    /* SI-P6, Review-Befund B1 (hoch): Auch ein Betreibercode ist kein Freibrief. Gebunden an einen BESTEHENDEN Kundenraum
       liest und schreibt er dessen Bestand (Personenkennungen, Rollen, Adressen). Der Betreiber legt ihn deshalb nur für einen
       neuen Raum, einen Raum im Fenster der Ersteinrichtung oder einen reinen Demoraum an (sein eigener Raum zählt als „neu“,
       weil Betreibercodes kein Kundenzugang sind). Kein Vermerk der Ersteinrichtung, keine Fensteröffnung. Nicht prüfbar: nichts. */
    let lageB;
    try { lageB = await raumLage(s0, bestand); }
    catch {
      await protokoll("einrichten", k, "fehler", `${bestand}: Raum nicht prüfbar (Kundenraumschutz, Betreibercode)`);
      return antwort({ fehler: "Der Raum lässt sich gerade nicht prüfen. Bitte später erneut versuchen." }, 503);
    }
    if (!["neu", "fenster", "demo"].includes(lageB.art)) {
      await protokoll("einrichten", k, "abgewiesen",
        `${bestand}: Kundenraum, Betreibercode gesperrt (${lageB.art}${lageB.grund ? ` · ${lageB.grund}` : ""})`);
      return antwort({ fehler: KUNDENRAUM_TEXT, grund: "kundenraum_gesperrt" }, 409);
    }
  }

  /* Ein Demozugang je Betrieb und Rolle. Die Startseite zeigt jeden
     aktiven Demozugang als eigene Karte; zwei gleiche wären zwei Karten
     mit demselben Namen. Das ist nie gewollt — wer denselben Betrieb aus
     einem zweiten Blickwinkel zeigen will, nimmt eine andere Rolle. Ein
     gesperrter Eintrag zählt nicht: Nach dem Zurückziehen darf neu
     angelegt werden. */
  if (demo) {
    const konten = await alleKonten(s0);
    const gleicheRolle = rolle;
    const gleicherBetrieb = Number.isInteger(Number(bindungE.betrieb)) ? Number(bindungE.betrieb) : (bindungE.betrieb ?? 0);
    const vorhanden = Object.values(konten).find((k) => k && k.demo && !k.gesperrt
      && k.bestand === bestand && Number(k.betrieb ?? 0) === gleicherBetrieb
      && k.rolle === gleicheRolle);
    if (vorhanden) {
      await protokoll("einrichten", k, "abgewiesen", `Demozugang doppelt · ${bestand}`);
      return antwort({ fehler: "Für diesen Betrieb und diese Rolle gibt es bereits einen "
        + "aktiven Demozugang. Erst zurückziehen, dann neu anlegen.",
        vorhanden: { id: vorhanden.id || null, name: vorhanden.name || null,
          rolle: gleicheRolle, betrieb: gleicherBetrieb, gruppe: vorhanden.gruppe || null,
          angelegt: vorhanden.angelegt || null } }, 409);
    }
  }

  // Zugangscode in gut vorlesbarer Form: drei Blöcke à vier Zeichen, keine verwechselbaren Zeichen
  const alphabet = "ACDEFGHJKLMNPQRTUVWXY34679";
  const block = () => Array.from({ length: 4 }, () => alphabet[randomInt(alphabet.length)]).join("");
  const code = `${block()}-${block()}-${block()}`;

  const s = s0;
  /* A-3 (lib/erstleitung.mjs): Leitungscode ohne Person, kein Demozugang, Betrieb ohne Personen, Fenster der
     Ersteinrichtung — ein Erstanmeldecode. Nur er legt bei der ersten Anmeldung die Leitungsperson an. */
  const erstE = rolle !== "betreiber" && erstleitungAusstellen({ rolle, person, demo: !!demo, mandant: mandantE, lage: lageE,
    /* E-D2: nur, wenn die Erstanmeldung des Betriebs nicht schon festgelegt ist (Marke) und er keine Personen hat. */
    eingerichtet: rolle === "leitung" ? await erstleitungEingerichtet(s0, bestand, mandantE) : true });
  const konto = { name, bestand,
    rolle,                         // betreiber | leitung | planer | subplaner | mitarbeiter | betriebsrat
    person: person ?? null,        // Index der Person innerhalb des Betriebs
    betrieb: bindungE.betrieb,     // Index des Betriebs im Bestand
    mandantId: bindungE.mandantId, // und seine Kennung — beides muss zusammenpassen
    hinweis: hinweis || null,
    /* Als Demozugang gekennzeichnete Konten erscheinen auf der Anmeldeseite
       und lassen sich ohne Code öffnen. Alle übrigen bleiben geschützt. */
    demo: !!demo, gruppe: gruppe || null,
    /* Kennung aus dem Code selbst statt aus der Anzahl — die Anzahl war
       unter Nebenläufigkeit nicht eindeutig. */
    id: demo ? `d${ablageSchluessel(code).slice(-8)}` : null,
    angelegt: new Date().toISOString(), ...(demo ? {} : erstanmeldefrist(rolle)),
    ...(erstE ? { erstleitung: erstleitungVermerk(bindungE.mandantId) } : {}) };
  /* Erster Vorgang der Ersteinrichtung: das Fenster vermerken, BEVOR ein Code entsteht (SI-P6). */
  if (lageE && lageE.art === "neu") {
    try { await ersteinrichtungVermerken(s, bestand); }
    catch {
      await protokoll("einrichten", k, "fehler", `${bestand}: Ersteinrichtung nicht vermerkbar`);
      return antwort({ fehler: "Der Raum lässt sich gerade nicht einrichten. Bitte später erneut versuchen." }, 503);
    }
  }
  /* Delta-Review e8b9b93d, Punkt 1 (lib/erstleitung.mjs, Regime-Marke): Mit dem Erstanmeldecode gilt für den Betrieb
     das strenge Regime — VOR dem Code. Ohne Marke kein Code. */
  if (erstE) {
    try { await erstleitungRegimeVermerken(s, bestand, bindungE.mandantId, { durch: "Erstanmeldecode" }); }
    catch {
      await protokoll("einrichten", k, "fehler", `${bestand}: Erstanmeldung nicht vermerkbar`);
      return antwort({ fehler: "Der Raum lässt sich gerade nicht einrichten. Bitte später erneut versuchen." }, 503);
    }
  }
  await kontoSchreiben(s, ablageSchluessel(code), konto);

  /* Wer es war, steht jetzt im Protokoll — nicht mehr nur ein Hashwert
     der Netzadresse. */
  await protokoll("einrichten", k, "erfolg",
    `${rolle} · ${bestand} · durch ${verwalterKennung(wer)}`);
  return antwort({ ok: true, zugangscode: code, name, bestand,
    hinweis: "Diesen Code sicher weitergeben. Er wird nur als Prüfsumme gespeichert "
      + "und lässt sich nicht wiederherstellen." });
}

export const config = { path: ["/einrichten", "/einrichten/*"] };
