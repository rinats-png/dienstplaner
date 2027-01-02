#!/usr/bin/env node
/* ==========================================================================
   KONTOFAKTOR OFFLINE ÜBERGEBEN — Entscheidung (4), Option A (Koordination 2026-12-03)

   Wann: Eine Person hat für ihr KONTO Gerät UND Wiederherstellungscodes
   verloren (oder der Faktor fehlt nach einem Rücksprung und ist durch den
   gesperrten Platzhalter ersetzt, BE-2 A1). Den Verlustweg WR-3 gibt es nur
   für Zugangscodes.

   Warum nicht „zurücksetzen und neuer Ersteinrichtungscode“: Nach BE-2 A1
   ist ein einmal aktiver Kontofaktor Pflicht (Konto-Widerrufbuch, monoton);
   ein nicht aktiver Faktor wird beim Start durch einen gesperrten Platzhalter
   ersetzt, und eine Neueinrichtung mit Passwort ist ausgeschlossen. Dieses
   Werkzeug lässt das Buch unberührt und schreibt stattdessen einen NEUEN
   AKTIVEN Faktor, markiert „übergeben“:
     - neues Geheimnis, neue Einrichtungsgeneration, zehn neue
       Wiederherstellungscodes; der alte Faktor, seine Codes und Nachweise
       gelten nicht mehr;
     - alle Sitzungen des Kontos enden (vorher und nachher), die Epoche des
       Kontos steigt;
     - Geheimnis und Codes erscheinen GENAU EINMAL hier auf dem Terminal —
       nicht in einer Datei, nicht im Protokoll —, für die persönliche
       Übergabe nach der Identitätsprüfung (BETRIEBSHANDBUCH, Konto-Faktor;
       INCIDENT-RUNBOOK);
     - solange „übergeben“: keine Sitzung, kein WR-2, nur der Gerätewechsel
       (Passwort + Code). Mit dem Wechsel entsteht ein Geheimnis, das nur die
       Person kennt; die Markierung fällt weg.
   Eine Protokollzeile (anmelden-konto, „Konto-Faktor · offline übergeben“)
   ohne Geheimnis, Code oder Adresse.

   Aufruf (Server vorher stoppen — die Ablage gehört nur einem Prozess). Den
   Pfeffer nie in die Befehlszeile schreiben (Shell-History, Prozessliste):
   er kommt aus der .env des Betriebs; die Pfade davor gelten vorrangig.

     docker compose -f deploy/compose.yml stop centric-dp-web
     CENTRIC_DATEN=/pfad/zu/data CENTRIC_ZUSTAND=/pfad/zu/zustand \
       node --env-file=/opt/apps/centric-dienstplanung/.env \
       werkzeug/kontofaktor-uebergeben.mjs --email adresse@example.org --ja
     docker compose -f deploy/compose.yml start centric-dp-web

   (Node ≥ 20.6; die .env nie mit `source` laden. Vor dem ersten Schreiben
   prüft das Werkzeug den Pfeffer gegen die vorhandenen Faktoren — passt er
   nicht: „Pfeffer passt nicht zum Betrieb“, nichts geschrieben.)

   Ausgang: 0 = übergeben, 1 = Fehler/abgelehnt (nichts geändert, außer die
   Meldung sagt es).
   ========================================================================== */

import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const imp = (p) => import(pathToFileURL(path.join(WURZEL, p)).href);

function wert(argv, name) {
  const i = argv.indexOf(name);
  return i >= 0 && i + 1 < argv.length && !String(argv[i + 1]).startsWith("--") ? String(argv[i + 1]) : null;
}
const vierer = (s) => String(s || "").replace(/(.{4})/g, "$1 ").trim();

/**
 * Das Werkzeug als Funktion (für die Prüfung). Die Ausgabe steht im Ergebnis, sonst nirgends.
 * @param {string[]} argv @param {NodeJS.ProcessEnv} [env]
 * @param {{protokoll?: Function}} [o] nur für die Prüfung: Ersatz für die Protokollzeile (L-7)
 * @returns {Promise<{ok: boolean, text: string}>}
 */
export async function ausfuehren(argv, env = process.env, o = {}) {
  const nein = (text) => ({ ok: false, text: `FEHLER: ${text}\n` });
  if (!argv.includes("--ja")) return nein("Zur Sicherheit ist --ja nötig. Lies den Kopf dieser Datei.");
  const email = wert(argv, "--email");
  if (!email) return nein("--email fehlt (Adresse des Kontos).");
  const daten = env.CENTRIC_DATEN;
  if (!daten) return nein("CENTRIC_DATEN fehlt (Pfad des Datenordners).");
  if (!env.CENTRIC_PFEFFER) return nein("CENTRIC_PFEFFER fehlt — ohne ihn gibt es keinen Faktor.");

  const { ablageBelegen } = await imp("server/lib/prozesssperre.mjs");
  const sperre = await ablageBelegen(daten, { puls: false, wartenMs: 0 });
  if (!sperre.ok) return nein(`${sperre.grund} Den Server zuerst stoppen.`);
  try {
    const { getStore } = await imp("server/lib/ablage.mjs");
    const { accountLesenPerMail, accountLesenPerId, accountAendern, accountFeedsBeiEpocheWiderrufen } = await imp("server/lib/accounts.mjs");
    const { kontoFaktorStand, kontoFaktorUebergeben } = await imp("server/lib/kontofaktor.mjs");
    const { kontoFaktorPflichtImBuch, kontoFaktorPflichtVermerken } = await imp("server/lib/kontowiderrufbuch.mjs");
    const { ueberallAbmelden } = await imp("server/lib/accountanmeldung.mjs");
    const protokoll = typeof o.protokoll === "function" ? o.protokoll : (await imp("server/lib/schutz.mjs")).protokoll;
    const store = getStore({ name: "centric", consistency: "strong" });
    /* Review W13 L-1: Pfeffer gegen die vorhandenen Faktor-Kapseln prüfen, bevor irgendetwas geschrieben wird. */
    const { pfefferGegenpruefen, NICHT_PRUEFBAR } = await imp("server/lib/pfeffer-pruefen.mjs");
    const pp = await pfefferGegenpruefen(store, env.CENTRIC_PFEFFER);
    if (!pp.ok) return nein(pp.text);

    const konto = await accountLesenPerMail(store, email);
    if (!konto || typeof konto.id !== "string") return nein("Zu dieser Adresse gibt es kein Konto. Nichts geändert.");
    if (konto.status !== "aktiv") return nein("Das Konto ist nicht aktiv (gesperrt oder gelöscht). Nichts geändert.");
    const stand = await kontoFaktorStand(store, konto.id);
    let pflicht = false;
    try { pflicht = await kontoFaktorPflichtImBuch(store, konto.id); }
    catch { return nein("Konto-Widerrufbuch nicht prüfbar (BEREITSTELLUNG.md §5.4). Nichts geändert."); }
    if (!stand.aktiv && !pflicht)
      return nein("Für dieses Konto ist kein zweiter Faktor eingerichtet. Dafür gilt der Ersteinrichtungscode "
        + "(Organisationsleitung bzw. werkzeug/ersteinrichtungscode-neu.mjs), nicht dieses Werkzeug. Nichts geändert.");
    /* Review W14 L-6: Den gesperrten Platzhalter (BE-2 A1) gibt es nur für einen Faktor, der laut Buch Pflicht ist.
       Ohne diesen Eintrag ist der Zustand widersprüchlich — erst klären (BEREITSTELLUNG.md §5.4), nicht überschreiben. */
    if (stand.ruecksprungSperre && !pflicht)
      return nein("Gesperrter Platzhalter ohne Faktorpflicht im Konto-Widerrufbuch — Zustand widersprüchlich, erst "
        + "klären (BEREITSTELLUNG.md §5.4). Nichts geändert.");
    /* L-6: Ein aktiver Faktor ohne Pflicht im Buch (Nachtrag offen): die Pflicht VOR dem Schreiben nachtragen, damit
       der übergebene Faktor nach einem Rücksprung nicht wegfallen kann. Gelingt das nicht, wird nichts geändert. */
    let nachgetragen = false;
    if (!pflicht) {
      const v = await kontoFaktorPflichtVermerken(store, konto.id).catch(() => ({ geschrieben: false }));
      if (!v.geschrieben)
        return nein("Die Faktorpflicht ließ sich nicht ins Konto-Widerrufbuch schreiben (als Nachtrag vorgemerkt). "
          + "Nichts am Faktor geändert.");
      nachgetragen = true;
    }

    /* Review W13 I-1: Ein Abbruch ab hier nennt den schon geschriebenen Pflichtnachtrag (er bleibt, monoton). */
    const zuvor = nachgetragen ? " Die Faktorpflicht ist im Konto-Widerrufbuch bereits nachgetragen (bleibt bestehen)." : "";
    const vorher = await ueberallAbmelden(konto.id).catch(() => ({ beendet: 0, fehler: 1 }));
    if (vorher.fehler) return nein(`Die Sitzungen des Kontos ließen sich nicht beenden. Nichts am Faktor geändert.${zuvor}`);
    const r = await kontoFaktorUebergeben(store, konto.id, "Konto");
    if (!r.ok) return nein(`Kein neuer Faktor: ${"grund" in r ? r.grund : "abgelehnt"}. Sitzungen sind beendet, sonst nichts geändert.${zuvor}`);
    const k = await accountLesenPerId(store, konto.id);
    const epoche = k ? await accountAendern(store, konto.id, { epoche: (Number(k.epoche) || 1) + 1 }) : null;
    const kalenderFeeds = epoche && epoche.ok
      ? await accountFeedsBeiEpocheWiderrufen(store, konto.id, "kontofaktor-uebergeben").catch(() => {
        console.warn(JSON.stringify({
          ereignis: "kalender_feed_widerruf_fehler",
          anlass: "kontofaktor-uebergeben",
          widerrufen: 0,
          fehler: 1,
        }));
        return { widerrufen: 0, fehler: 1 };
      })
      : null;
    const danach = await ueberallAbmelden(konto.id).catch(() => ({ beendet: 0, fehler: 1 }));
    const kennung = createHash("sha256").update(`kontofaktor-uebergabe:${konto.id}`).digest("hex").slice(0, 16);
    /* Review W14 L-7: Der Faktor ist schon geschrieben — scheitert die Protokollzeile, darf das Geheimnis nicht
       verloren gehen (sonst wäre das Konto ohne Weg). Nur warnen; die Ursache bleibt außerhalb der Ausgabe. */
    let protokolliert = true;
    try {
      await protokoll("anmelden-konto", kennung, "erfolg",
        `Konto-Faktor · offline übergeben (Werkzeug) · ${vorher.beendet + danach.beendet} Sitzungen beendet`);
    } catch { protokolliert = false; }
    const { geheimnis, otpauth, wiederherstellung } = /** @type {any} */ (r);
    return { ok: true, text: [
      "Neuer zweiter Faktor für das Konto geschrieben (aktiv, „übergeben“).",
      ...(nachgetragen ? ["Faktorpflicht im Konto-Widerrufbuch nachgetragen (sie fehlte)."] : []),
      ...(pp.pruefbar ? [] : [NICHT_PRUEFBAR]),
      ...(protokolliert ? [] : ["WARNUNG: Protokollzeile nicht geschrieben — Vorgang außerhalb der Anwendung festhalten "
        + "(Datum, Prüfweg, Prüfender); der Faktor gilt trotzdem."]),
      `Sitzungen beendet: ${vorher.beendet + danach.beendet}${epoche && epoche.ok ? "" : " — WARNUNG: Epoche nicht erhöht"}`
        + `${kalenderFeeds && kalenderFeeds.fehler > 0 ? " — WARNUNG: Kalender-Feeds nicht vollständig widerrufen" : ""}`
        + `${danach.fehler ? " — WARNUNG: nicht alle Sitzungen beendet" : ""}`,
      "",
      "!!! Geheimnis und Wiederherstellungscodes erscheinen NUR HIER, EINMAL. Nicht kopieren, nicht speichern,",
      "!!! nicht mailen. Nur persönlich an die geprüfte Person übergeben (BETRIEBSHANDBUCH, Konto-Faktor).",
      "",
      "Geheimnis für die Authenticator-App:",
      `  ${geheimnis}`,
      `  (lesbar: ${vierer(geheimnis)})`,
      `  ${otpauth}`,
      "",
      "Wiederherstellungscodes:",
      ...wiederherstellung.map((c) => `  ${c}`),
      "",
      "Danach: Server starten. Die Person meldet sich an und muss SOFORT das Gerät wechseln (die Anmeldeseite",
      "führt dahin); bis dahin gibt es keine Sitzung. Mit dem Wechsel gelten Geheimnis und Codes von hier nicht mehr.",
      "",
    ].join("\n") };
  } finally { await sperre.freigeben(); }
}

const direkt = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (direkt) {
  ausfuehren(process.argv.slice(2)).then((r) => {
    (r.ok ? process.stdout : process.stderr).write(r.text);
    process.exit(r.ok ? 0 : 1);
  }).catch((e) => { process.stderr.write(`FEHLER: ${String((e && e.message) || e)}\n`); process.exit(1); });
}
