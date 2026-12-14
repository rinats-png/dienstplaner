#!/usr/bin/env node
/* ==========================================================================
   BEENDETEN ZUGANG NEU ERTEILEN — Betreiberwerkzeug ohne Netz (Stabilisierung S1)

   Anleitung: docs/BETRIEBSHANDBUCH.md, „Beendeten Zugang neu erteilen“. Regeln: server/lib/betreiber-wiedererteilung.mjs.

   Liegt unter server/, damit es im Produktionsbild steht. Nur bei gestopptem Server (Prozesssperre), Aufruf im Bild:

     docker compose run --rm --no-deps centric-dp-web node server/werkzeug/zugang-neu-erteilen.mjs vorschau \
       --raum t-… --betrieb … --person … --art code|konto [--email …] --anfrage-am JJJJ-MM-TT [--austritt-aufheben]
       [--sperre-uebergehen]
     … ausfuehren (dieselben Angaben) --kanal … --zustimmung-am JJJJ-MM-TT --aktenzeichen … --bestaetigung …

   Betreibercode und Code aus der App werden abgefragt (nicht angezeigt), nie als Argument angenommen. Neue Codes und
   Geheimnisse erscheinen einmal auf dem Terminal; ohne Terminal wird nicht ausgeführt.

   Ausgang: 0 = erledigt, 1 = abgelehnt oder Fehler.
   ========================================================================== */

import path from "node:path";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { pathToFileURL } from "node:url";
import { ablageBelegen } from "../lib/prozesssperre.mjs";
import { getStore } from "../lib/ablage.mjs";
import { betreiberNachweis, planErmitteln, wiedererteilen, Abgewiesen } from "../lib/betreiber-wiedererteilung.mjs";

const WERTE = { "--raum": "raum", "--betrieb": "mandantId", "--person": "personId", "--art": "art", "--email": "email",
  "--anfrage-am": "anfrageAm", "--kanal": "kanal", "--zustimmung-am": "zustimmungAm", "--aktenzeichen": "aktenzeichen",
  "--bestaetigung": "bestaetigung" };
const NUR_AUSFUEHREN = ["kanal", "zustimmungAm", "aktenzeichen", "bestaetigung"];

/** Argumente streng lesen: Unbekanntes wird abgewiesen (auch, damit nie ein Geheimnis als Argument stehen bleibt). */
function argumente(argv) {
  const [befehl, ...rest] = argv;
  if (befehl !== "vorschau" && befehl !== "ausfuehren") throw new Abgewiesen("Erstes Wort: vorschau oder ausfuehren.");
  /** @type {Record<string, any>} */ const a = { befehl, austrittAufheben: false, sperreUebergehen: false };
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === "--austritt-aufheben") { a.austrittAufheben = true; continue; }
    if (rest[i] === "--sperre-uebergehen") { a.sperreUebergehen = true; continue; }
    const name = WERTE[rest[i]];
    if (!name || i + 1 >= rest.length || rest[i + 1].startsWith("--") || a[name] !== undefined)
      throw new Abgewiesen("Unbekanntes, doppeltes oder unvollständiges Argument (Stelle " + (i + 2) + ").");
    a[name] = rest[++i];
  }
  for (const n of ["raum", "mandantId", "personId", "art", "anfrageAm"])
    if (!a[n]) throw new Abgewiesen("Pflichtangaben: --raum --betrieb --person --art --anfrage-am.");
  for (const n of NUR_AUSFUEHREN)
    if (befehl === "ausfuehren" ? !a[n] : a[n] !== undefined)
      throw new Abgewiesen("--kanal --zustimmung-am --aktenzeichen --bestaetigung gehören zu ausfuehren, alle vier.");
  return a;
}

/** Namen stammen aus Eingaben der Betriebe: keine Steuerzeichen aufs Terminal. */
const rein = (t) => String(t).replace(/\p{C}/gu, "?");

/** Betreibercode und App-Code abfragen, ohne sie anzuzeigen. */
async function abfragen() {
  let stumm = false;
  const aus = new Writable({ write(teil, _k, fertig) { if (!stumm) process.stderr.write(teil); fertig(); } });
  const rl = createInterface({ input: process.stdin, output: aus, terminal: !!process.stdin.isTTY });
  const zeilen = rl[Symbol.asyncIterator]();
  const eine = async (frage) => {
    process.stderr.write(frage);
    stumm = true;
    const { value } = await zeilen.next();
    stumm = false;
    process.stderr.write("\n");
    return String(value || "");
  };
  try { return { code: await eine("Betreibercode: "), totp: await eine("Code aus der App: ") }; }
  finally { rl.close(); }
}

function planText(p) {
  const z = p.ziel;
  return [
    `Raum ${p.raum} · Betrieb ${p.mandantId} „${rein(p.anzeige.betrieb)}“ · Person ${p.personId} „${rein(p.anzeige.person)}“`,
    `Beleg: ${p.beleg.art === "konto" ? "Konto-Zugang" : "Zugangscode"} `
      + (p.beleg.ruhend ? "ruht seit dem Austritt, endet mit dessen Aufhebung"
        : `beendet am ${p.beleg.am}${p.beleg.durch ? ` (${rein(p.beleg.durch)})` : ""}`),
    ...(p.sperreUebergangen ? ["ACHTUNG: Nicht durch eine Rückkehr beendet — neu nur, weil --sperre-uebergehen gesetzt ist."] : []),
    `Umfang wie zuvor: Rolle ${p.rolle}${p.einheit ? `, Einheit ${rein(p.einheit)}` : ""}`,
    ...(p.austrittAufheben ? [`Personendatensatz: Status „${p.person.status ?? "aktiv"}“, Austritt „${p.person.austritt ?? "-"}“ `
      + "-> aktiv, ohne Austritt (alle alten Zugänge dieser Person bleiben beendet)"] : []),
    p.art === "code" ? "Neu: ein Zugangscode; der zweite Faktor wird bei der ersten Anmeldung eingerichtet."
      : `Neu: Zuordnung des Kontos ${rein(z.email)}${z.selbesKonto ? " (dasselbe wie zuvor)" : " (anderes als zuvor)"}; `
        + (z.einrichtung === "faktor-uebergeben" ? "neuer zweiter Faktor, persönliche Übergabe, alle Sitzungen des Kontos enden."
          : z.einrichtung === "ersteinrichtungscode" ? "Ersteinrichtungscode für den zweiten Faktor."
            : "für diese Rolle ist kein zweiter Faktor vorgesehen."),
    ...(p.ersetzteCodes.length ? [`${p.ersetzteCodes.length} früher vom Werkzeug ausgestellter, ungenutzter Code wird gesperrt.`] : []),
    "",
    p.kanaele.length ? "Zustimmung einholen über genau einen dieser Wege (--kanal):" : "Kein zulässiger Kontaktweg: Es wird nichts erteilt.",
    ...p.kanaele.map((k) => `  ${k.id}  ${rein(k.anzeige)}`),
  ];
}

/**
 * Das Werkzeug als Funktion (für die Prüfung).
 * @param {string[]} argv
 * @param {NodeJS.ProcessEnv} env  die Ablage liest CENTRIC_* aus process.env — beides muss übereinstimmen
 * @param {{eingabe: () => Promise<{code: string, totp: string}>, terminal: boolean}} o
 * @returns {Promise<{ok: boolean, text: string}>}
 */
export async function ausfuehren(argv, env, { eingabe, terminal }) {
  const nein = (text) => ({ ok: false, text: `FEHLER: ${text}\n` });
  let sperre = null;
  try {
    const a = argumente(argv);
    if (!env.CENTRIC_DATEN || !env.CENTRIC_ZUSTAND || !env.CENTRIC_PFEFFER)
      return nein("CENTRIC_DATEN, CENTRIC_ZUSTAND und CENTRIC_PFEFFER müssen gesetzt sein.");
    if (a.befehl === "ausfuehren" && !terminal)
      return nein("Ausführen nur an einem Terminal (neue Codes erscheinen nur dort). Nichts geschehen.");
    const geheim = await eingabe();
    /* Vor jedem Lesen und Schreiben: Die Ablage gehört diesem Prozess, oder nichts geschieht. */
    const s = await ablageBelegen(env.CENTRIC_DATEN, { wartenMs: 0 });
    if (!s.ok) return nein(`${s.grund} Den Server zuerst stoppen.`);
    sperre = s;
    const store = getStore({ name: "centric", consistency: "strong" });
    const betreiber = await betreiberNachweis(store, geheim);
    const wunsch = { raum: a.raum, mandantId: a.mandantId, personId: a.personId, art: a.art, email: a.email || null,
      anfrageAm: a.anfrageAm, austrittAufheben: a.austrittAufheben, sperreUebergehen: a.sperreUebergehen };
    if (a.befehl === "vorschau") {
      const p = await planErmitteln(store, wunsch);
      return { ok: true, text: ["VORSCHAU — nichts geändert.", ...planText(p), "",
        `Abdruck für --bestaetigung: ${p.abdruck}`, ""].join("\n") };
    }
    const r = await wiedererteilen(store, { wunsch, bestaetigung: a.bestaetigung, kanal: a.kanal,
      zustimmungAm: a.zustimmungAm, aktenzeichen: a.aktenzeichen, betreiber });
    const x = /** @type {any} */ (r);
    return { ok: true, text: ["ERTEILT.", ...planText(r.plan).slice(0, r.plan.sperreUebergangen ? 4 : 3),
      ...(x.code ? ["", "Neuer Zugangscode (nur hier, einmal; nicht per E-Mail schicken):", `  ${x.code}`] : []),
      ...(x.ersteinrichtung ? ["", `Ersteinrichtungscode (nur hier, einmal; gültig bis ${x.ersteinrichtung.bis}):`,
        `  ${x.ersteinrichtung.code}`] : []),
      ...(x.faktor ? ["", "Neuer zweiter Faktor (nur hier, einmal; nur persönlich übergeben; danach Gerätewechsel):",
        `  Geheimnis: ${x.faktor.geheimnis}`, `  ${x.faktor.otpauth}`, "  Wiederherstellungscodes:",
        ...x.faktor.wiederherstellung.map((c) => `    ${c}`)] : []),
      ...(r.protokolliert ? [] : ["WARNUNG: Protokollzeile nicht geschrieben (das Vorgangsbuch ist vollständig)."]),
      "", "Danach: Server starten.", ""].join("\n") };
  } catch (e) {
    if (e instanceof Abgewiesen) return nein(e.message);
    /* Keine Einzelheiten aus tieferen Schichten: Sie könnten Werte enthalten. */
    return nein(`Abgebrochen (${/** @type {any} */ (e).code || /** @type {any} */ (e).name || "Fehler"}). `
      + "Vor einem neuen Versuch die Vorschau aufrufen.");
  } finally {
    if (sperre) await sperre.freigeben();
  }
}

const direkt = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (direkt) {
  ausfuehren(process.argv.slice(2), process.env, { eingabe: abfragen, terminal: !!process.stdout.isTTY }).then((r) => {
    (r.ok ? process.stdout : process.stderr).write(r.text, () => process.exit(r.ok ? 0 : 1));
  });
}
