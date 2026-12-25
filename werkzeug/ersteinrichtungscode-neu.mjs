#!/usr/bin/env node
/* ==========================================================================
   NEUER ERSTEINRICHTUNGSCODE FÜR EIN KONTO — Betreiberweg ohne Netz (W5)

   Wann: Ein Konto ist aktive Leitung eines Betriebs, hat noch KEINEN aktiven
   zweiten Faktor und keinen brauchbaren Ersteinrichtungscode — weil er
   verloren ging (er erscheint nur einmal) oder weil der Betrieb angelegt
   wurde, bevor CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT=1 galt. Unter der Pflicht
   öffnet die Betriebsauswahl ihn für die Leitung sonst nicht.

   Warum kein Weg in der Anwendung: Vor der Einrichtung des Faktors weist sich
   das Konto nur mit Adresse und Passwort aus; auch eine frische Kontositzung
   entsteht allein aus dem Passwort. Ein neuer Code über das Netz hieße also:
   Wer das Passwort kennt, richtet den Faktor vor dem Inhaber ein und sperrt
   ihn aus — genau das schließt OPT-1-F, Option A (Befund 1) aus. Einen
   E-Mail-Weg gibt es bewusst nicht. Deshalb prüft der Betreiber die Person
   außerhalb der Anwendung (BETRIEBSHANDBUCH, Abschnitt Konto-Faktor) und
   stellt den Code hier aus.

   Was geschieht (nichts davon ohne --ja):
     - Konto per Adresse; ein aktiver Faktor → Abbruch (dafür gibt es neue
       Wiederherstellungscodes in der Anwendung und den Verlustweg WR-3);
     - genau eine aktive Leitungs-Mitgliedschaft, sonst --raum <kennung>;
     - jeder noch offene frühere Ersteinrichtungscode dieses Kontos kommt ins
       Widerrufbuch und gilt nicht mehr (es soll nie zwei geben);
     - neuer Code über lib/zugangscode-ersteinrichtung.mjs
       (ersteinrichtungscodeAnlegen: an Konto, Person und Betrieb gebunden,
       72 Stunden, fünf Fehlversuche). Er erscheint hier genau einmal, wird
       nirgends im Klartext gespeichert und nicht verschickt.

   Aufruf (Server vorher stoppen — die Ablage gehört nur einem Prozess):

     docker compose -f deploy/compose.yml stop centric-dp-web
     CENTRIC_DATEN=/pfad/zu/data \
       node --env-file=/opt/apps/centric-dienstplanung/.env \
       werkzeug/ersteinrichtungscode-neu.mjs --email adresse@example.org [--raum t-…] --ja

   Der Pfeffer kommt aus der .env, nie aus der Befehlszeile (Shell-History,
   Prozessliste); der Pfad davor gilt vorrangig.
     docker compose -f deploy/compose.yml start centric-dp-web

   Ausgang: 0 = Code ausgestellt, 1 = Fehler/abgelehnt.
   ========================================================================== */

import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const imp = (p) => import(pathToFileURL(path.join(WURZEL, p)).href);

/** Der Wert hinter einem Schalter (`--email x`), sonst null. */
function wert(argv, name) {
  const i = argv.indexOf(name);
  return i >= 0 && i + 1 < argv.length && !String(argv[i + 1]).startsWith("--") ? String(argv[i + 1]) : null;
}

/**
 * Das Werkzeug als Funktion (für die Prüfung). Die Ausgabe steht im Ergebnis.
 * @param {string[]} argv
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {Promise<{ok: boolean, text: string}>}
 */
export async function ausfuehren(argv, env = process.env) {
  const nein = (text) => ({ ok: false, text: `FEHLER: ${text}\n` });
  if (!argv.includes("--ja")) return nein("Zur Sicherheit ist --ja nötig. Lies den Kopf dieser Datei.");
  const email = wert(argv, "--email");
  if (!email) return nein("--email fehlt (Adresse des Kontos).");
  const raumWahl = wert(argv, "--raum");
  const daten = env.CENTRIC_DATEN;
  if (!daten) return nein("CENTRIC_DATEN fehlt (Pfad des Datenordners).");
  if (!env.CENTRIC_PFEFFER) return nein("CENTRIC_PFEFFER fehlt — ohne ihn gibt es keinen Ersteinrichtungscode.");

  const { ablageBelegen } = await imp("server/lib/prozesssperre.mjs");
  const sperre = await ablageBelegen(daten, { puls: false, wartenMs: 0 });
  if (!sperre.ok) return nein(`${sperre.grund} Den Server zuerst stoppen.`);
  try {
    const { getStore } = await imp("server/lib/ablage.mjs");
    const { accountLesenPerMail, mitgliedschaftenDesAccounts } = await imp("server/lib/accounts.mjs");
    const { kontoFaktorAktiv } = await imp("server/lib/kontofaktor.mjs");
    const { kontoFaktorPflichtImBuch } = await imp("server/lib/kontowiderrufbuch.mjs");
    const { alleKontenStreng } = await imp("server/lib/konten.mjs");
    const { bestandLesenStreng } = await imp("server/lib/bestand.mjs");
    const { aktivePerson, geltendePerson } = await imp("server/lib/personengueltig.mjs");
    const { betriebstag } = await imp("server/lib/betriebszeit.mjs");
    const { widerrufen, istWiderrufen } = await imp("server/lib/widerrufbuch.mjs");
    const ZE = await imp("server/lib/zugangscode-ersteinrichtung.mjs");
    const store = getStore({ name: "centric", consistency: "strong" });
    /* Review W13 L-1: Pfeffer gegen die vorhandenen Faktor-Kapseln prüfen, bevor irgendetwas geschrieben wird. */
    const { pfefferGegenpruefen, NICHT_PRUEFBAR } = await imp("server/lib/pfeffer-pruefen.mjs");
    const pp = await pfefferGegenpruefen(store, env.CENTRIC_PFEFFER);
    if (!pp.ok) return nein(pp.text);

    const konto = await accountLesenPerMail(store, email);
    if (!konto || typeof konto.id !== "string") return nein("Zu dieser Adresse gibt es kein Konto. Nichts ausgestellt.");
    if (await kontoFaktorAktiv(store, konto.id))
      return nein("Der zweite Faktor dieses Kontos ist schon eingerichtet. Kein neuer Ersteinrichtungscode — "
        + "neue Wiederherstellungscodes gibt es in der Anwendung, bei Verlust gilt der Verlustweg.");
    try {
      if (await kontoFaktorPflichtImBuch(store, konto.id))
        return nein("Für dieses Konto war bereits ein zweiter Faktor eingerichtet (Konto-Widerrufbuch, BE-2 A1). "
          + "Kein Ersteinrichtungscode — bitte werkzeug/kontofaktor-uebergeben.mjs nutzen. Nichts geändert.");
    } catch { return nein("Konto-Widerrufbuch nicht prüfbar (BEREITSTELLUNG.md §5.4). Nichts geändert."); }

    const leitung = (await mitgliedschaftenDesAccounts(store, konto.id, { nurAktive: true }))
      .filter((m) => m && m.rolle === "leitung" && (!raumWahl || m.raum === raumWahl));
    if (!leitung.length) return nein("Das Konto hat keine aktive Leitungs-Mitgliedschaft"
      + `${raumWahl ? ` im Raum ${raumWahl}` : ""}. Nichts ausgestellt.`);
    if (leitung.length > 1)
      return nein(`Mehrere Leitungs-Mitgliedschaften (${leitung.map((m) => m.raum).join(", ")}). Bitte --raum angeben.`);
    if (konto.status !== "aktiv") return nein("Das Konto ist nicht aktiv (gesperrt oder gelöscht). Nichts ausgestellt.");
    const m = leitung[0];

    const gelesen = await bestandLesenStreng(store, m.raum);
    const mandant = gelesen && gelesen.bestand && Array.isArray(gelesen.bestand.mandanten)
      ? gelesen.bestand.mandanten[m.betrieb] : null;
    if (!mandant || mandant.id !== m.mandantId) return nein(`Betrieb im Raum ${m.raum} nicht lesbar. Nichts ausgestellt.`);
    const personId = String(m.person || "");
    const person = Array.isArray(mandant.personen) ? mandant.personen.find((x) => x && String(x.id) === personId) : null;
    if (!person) return nein(`Die verknüpfte Person steht im Betrieb im Raum ${m.raum} nicht mehr. Nichts ausgestellt.`);
    if (person.rolle !== "leitung")
      return nein(`Die Mitgliedschaftsrolle („leitung“) weicht von der Personalrolle („${String(person.rolle || "leer").slice(0, 32)}“) ab. `
        + "Bitte erst die Rolle angleichen (Mitgliedschaft neu aussprechen). Nichts ausgestellt.");
    const heute = betriebstag();
    if (!geltendePerson(mandant, personId, heute) || !aktivePerson(mandant, personId, heute)
      || (person.status !== undefined && person.status !== "aktiv"))
      return nein("Die Person ist im Betrieb nicht aktiv oder ihr Zugang ruht. Nichts ausgestellt.");

    /* Frühere, noch offene Codes dieses Kontos: ins Widerrufbuch und in der Ablage verbrauchen, bevor der neue entsteht. */
    const alle = await alleKontenStreng(store);
    const alt = [];
    const altRaeume = new Set();
    for (const [s, e] of Object.entries(alle)) {
      if (e && e.accountId === konto.id && ZE.ersteinrichtungOffen(e) && !(await istWiderrufen(store, [s]))) {
        alt.push(s);
        if (typeof e.bestand === "string" && e.bestand) altRaeume.add(e.bestand);
      }
    }
    if (alt.length) {
      await widerrufen(store, alt, "ersteinrichtung-ersetzt");
      for (const r of altRaeume) await ZE.ersteinrichtungscodesDesKontosWiderrufen(store, { accountId: konto.id, raum: r });
    }

    const ec = await ZE.ersteinrichtungscodeAnlegen(store, {
      raum: m.raum, mandantId: m.mandantId, betrieb: m.betrieb, person: String(m.person || ""),
      name: mandant.name || m.raum, laeuftAb: mandant.laeuftAb || null, accountId: konto.id,
    });
    if (!ec.ok || !ec.code) return nein(`Kein Code: ${ec.grund || "abgelehnt"}.`);
    return { ok: true, text: [
      `Neuer Ersteinrichtungscode für das Konto (Raum ${m.raum}).`,
      alt.length ? `${alt.length} früherer Code gilt nicht mehr.` : "Es gab keinen offenen früheren Code.",
      ...(pp.pruefbar ? [] : [NICHT_PRUEFBAR]),
      "",
      "Ersteinrichtungscode (erscheint nur hier, einmal; nicht per E-Mail schicken):",
      `  ${ec.code}`,
      `  gültig bis ${ec.bis}`,
      "",
      "Die Leitung richtet damit nach der Anmeldung mit Adresse und Passwort den zweiten Faktor ein",
      "(„Zweiten Faktor einrichten“). Danach gilt nur die Anmeldung mit Passwort und Code aus der App.",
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
