#!/usr/bin/env node
/* ==========================================================================
   BEENDETEN ZUGANG NEU ERTEILEN — Betreiberwerkzeug ohne Netz (Stabilisierung S1)

   Anleitung: docs/BETRIEBSHANDBUCH.md, „Beendeten Zugang neu erteilen“. Regeln: server/lib/betreiber-wiedererteilung.mjs.

   Liegt unter server/, damit es im Produktionsbild steht. Nur bei gestopptem Server (Prozesssperre), Aufruf im Bild:

     docker compose run --rm --no-deps centric-dp-web node server/werkzeug/zugang-neu-erteilen.mjs vorschau \
       --raum t-… --betrieb … --person … --art code|konto [--email …] --anfrage-am JJJJ-MM-TT [--sperre-uebergehen]
     … ausfuehren (dieselben Angaben) --kanal … --zustimmung-am JJJJ-MM-TT --aktenzeichen … --bestaetigung …

   Das Werkzeug erteilt nur für Personen, die laut Daten und Widerrufbuch gelten. Ein eingetragener Austritt und jeder
   Status bleiben, wie sie sind (Betreiberentscheidung 15.12.2026 Nr. 10); eine Wiedereinstellung trägt die Leitung des
   Betriebs selbst im Programm ein. `--austritt-aufheben` gibt es nicht mehr und wird abgewiesen.

   Ruhende Zugänge nach einer bloßen Statussperre entsperren (ohne --art, --email und --sperre-uebergehen):

     … entsperren-vorschau --raum … --betrieb … --person … --anfrage-am JJJJ-MM-TT
     … entsperren (dieselben Angaben) --kanal … --zustimmung-am … --aktenzeichen … --bestaetigung …

   Betriebe nur mit Zugangscodes: den bekannten Kundenkontakt VORAB vermerken (zählt ab sieben Tagen):

     … kontakt-hinterlegen --raum … --betrieb … --bezug <Fundstelle Vertragsunterlagen>
     … kontakt-widerrufen --raum … --betrieb … --kontakt kontakt:K-…

   Beim Kanal kontakt:… verlangen ausfuehren und entsperren zusätzlich --rueckruf-am und --nachweis.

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
import { betreiberNachweis, planErmitteln, wiedererteilen, kontaktHinterlegen, kontaktWiderrufen, zielraumAbgleichen, Abgewiesen,
  AUSTRITT_BLEIBT } from "../lib/betreiber-wiedererteilung.mjs";

const WERTE = { "--raum": "raum", "--betrieb": "mandantId", "--person": "personId", "--art": "art", "--email": "email",
  "--anfrage-am": "anfrageAm", "--kanal": "kanal", "--zustimmung-am": "zustimmungAm", "--aktenzeichen": "aktenzeichen",
  "--bestaetigung": "bestaetigung", "--rueckruf-am": "rueckrufAm", "--nachweis": "nachweis", "--bezug": "bezug",
  "--kontakt": "kontakt" };
const NUR_AUSFUEHREN = ["kanal", "zustimmungAm", "aktenzeichen", "bestaetigung"];

/** Argumente streng lesen: Unbekanntes wird abgewiesen (auch, damit nie ein Geheimnis als Argument stehen bleibt). */
function argumente(argv) {
  const [wort, ...rest] = argv;
  const entsperren = wort === "entsperren" || wort === "entsperren-vorschau";
  const kontakt = wort === "kontakt-hinterlegen" ? "bezug" : wort === "kontakt-widerrufen" ? "kontakt" : null;
  if (!entsperren && !kontakt && wort !== "vorschau" && wort !== "ausfuehren")
    throw new Abgewiesen("Erstes Wort: vorschau, ausfuehren, entsperren-vorschau, entsperren, kontakt-hinterlegen oder kontakt-widerrufen.");
  const befehl = wort === "ausfuehren" || wort === "entsperren" ? "ausfuehren" : "vorschau";
  /** @type {Record<string, any>} */ const a = { befehl, sperreUebergehen: false };
  for (let i = 0; i < rest.length; i++) {
    /* Vor jedem Zugriff auf die Ablage und vor der Abfrage der Codes: Das Werkzeug hebt keinen Austritt auf. */
    if (rest[i] === "--austritt-aufheben") throw new Abgewiesen(AUSTRITT_BLEIBT);
    if (rest[i] === "--sperre-uebergehen") { a.sperreUebergehen = true; continue; }
    const name = WERTE[rest[i]];
    if (!name || i + 1 >= rest.length || rest[i + 1].startsWith("--") || a[name] !== undefined)
      throw new Abgewiesen("Unbekanntes, doppeltes oder unvollständiges Argument (Stelle " + (i + 2) + ").");
    a[name] = rest[++i];
  }
  if (kontakt) {
    const erlaubt = ["befehl", "sperreUebergehen", "raum", "mandantId", kontakt];
    if (a.sperreUebergehen || Object.keys(a).some((n) => !erlaubt.includes(n))
      || !a.raum || !a.mandantId || !a[kontakt])
      throw new Abgewiesen(`Genau: --raum --betrieb --${kontakt}.`);
    a.befehl = wort;
    return a;
  }
  if (a.bezug !== undefined || a.kontakt !== undefined) throw new Abgewiesen("--bezug und --kontakt gehören zu den kontakt-Befehlen.");
  if (entsperren) {
    if (a.art !== undefined || a.email !== undefined || a.sperreUebergehen)
      throw new Abgewiesen("Entsperren kennt weder --art noch --email noch --sperre-uebergehen.");
    a.art = "entsperren";
  } else if (a.art === "entsperren") throw new Abgewiesen("--art ist code oder konto.");
  for (const n of ["raum", "mandantId", "personId", "art", "anfrageAm"])
    if (!a[n]) throw new Abgewiesen("Pflichtangaben: --raum --betrieb --person --art --anfrage-am.");
  if (befehl !== "ausfuehren" && (a.rueckrufAm !== undefined || a.nachweis !== undefined))
    throw new Abgewiesen("--rueckruf-am und --nachweis gehören zu ausfuehren.");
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

const kanalZeilen = (p) => [
  "",
  p.kanaele.length ? "Zustimmung einholen über genau einen dieser Wege (--kanal):" : "Kein zulässiger Kontaktweg: Es wird nichts erteilt.",
  ...p.kanaele.map((k) => `  ${k.id}  ${rein(k.anzeige)}`),
];

function planText(p) {
  const z = p.ziel;
  if (p.art === "entsperren") return [
    `Raum ${p.raum} · Betrieb ${p.mandantId} „${rein(p.anzeige.betrieb)}“ · Person ${p.personId} „${rein(p.anzeige.person)}“`,
    "Zugang ruht nach einer Sperre. Wieder nutzbar werden:",
    ...p.zugaenge.map((x) => `  ${x.art === "konto" ? "Konto-Zugang" : "Zugangscode"} ${x.kennung}, Rolle ${x.rolle}`
      + (x.einheit ? `, Einheit ${rein(x.einheit)}` : "")),
    ...(p.einladungen.length || p.ersteinrichtung.length ? ["Dabei werden widerrufen (sonst wären sie wieder einlösbar):",
      ...p.einladungen.map((x) => `  offene Einladung ${x.kennung}, Rolle ${rein(x.rolle)}, gültig bis ${x.bis.slice(0, 10)}`),
      ...p.ersteinrichtung.map((x) => `  offener Ersteinrichtungscode ${x.kennung}, Rolle ${rein(x.rolle)}, gültig bis ${x.bis.slice(0, 10)}`),
    ] : []),
    "Alle Sitzungen und Push-Anmeldungen dieser Person enden; die Anmeldung ist mit allen Faktoren neu. Beendetes bleibt beendet.",
    ...kanalZeilen(p),
  ];
  return [
    `Raum ${p.raum} · Betrieb ${p.mandantId} „${rein(p.anzeige.betrieb)}“ · Person ${p.personId} „${rein(p.anzeige.person)}“`,
    `Beleg: ${p.beleg.art === "konto" ? "Konto-Zugang" : "Zugangscode"} `
      + (p.beleg.ruhend ? (p.ohneWiderrufstand ? "ruht seit einem Lauf ohne Widerrufstand, endet mit der Neuerteilung"
        : "ruht, endet mit der Neuerteilung")
        : `beendet am ${p.beleg.am}${p.beleg.durch ? ` (${rein(p.beleg.durch)})` : ""}`),
    ...(p.sperreUebergangen ? ["ACHTUNG: Nicht durch eine Rückkehr beendet — neu nur, weil --sperre-uebergehen gesetzt ist."] : []),
    `Umfang wie zuvor: Rolle ${p.rolle}${p.einheit ? `, Einheit ${rein(p.einheit)}` : ""}`,
    p.art === "code" ? "Neu: ein Zugangscode; der zweite Faktor wird bei der ersten Anmeldung eingerichtet."
      : `Neu: Zuordnung des Kontos ${rein(z.email)}${z.selbesKonto ? " (dasselbe wie zuvor)" : " (anderes als zuvor)"}; `
        + (z.einrichtung === "faktor-uebergeben" ? "neuer zweiter Faktor, persönliche Übergabe, alle Sitzungen des Kontos enden."
          : z.einrichtung === "ersteinrichtungscode" ? "Ersteinrichtungscode für den zweiten Faktor."
            : "für diese Rolle ist kein zweiter Faktor vorgesehen."),
    ...(p.ersetzteCodes.length ? [`${p.ersetzteCodes.length} früher vom Werkzeug ausgestellter, ungenutzter Code wird gesperrt.`] : []),
    ...(p.verfristeteCodes.length ? [`${p.verfristeteCodes.length} verfristeter, nie benutzter Code wird mitgesperrt.`] : []),
    ...kanalZeilen(p),
  ];
}

/**
 * Das Werkzeug als Funktion (für die Prüfung).
 * @param {string[]} argv
 * @param {NodeJS.ProcessEnv} env  die Ablage liest CENTRIC_* aus process.env — beides muss übereinstimmen
 * @param {{eingabe: () => Promise<{code: string, totp: string}>, terminal: boolean}} o
 * @returns {Promise<{ok: boolean, text: string, code?: number}>}
 */
export async function ausfuehren(argv, env, { eingabe, terminal }) {
  let abgeglichen = "";
  const nein = (text) => ({ ok: false, text: `${abgeglichen}FEHLER: ${text}\n` });
  let sperre = null;
  try {
    const a = argumente(argv);
    if (!env.CENTRIC_DATEN || !env.CENTRIC_ZUSTAND || typeof env.CENTRIC_PFEFFER !== "string" || !env.CENTRIC_PFEFFER.trim())
      return nein("CENTRIC_DATEN, CENTRIC_ZUSTAND und CENTRIC_PFEFFER müssen gesetzt sein.");
    if (a.befehl === "ausfuehren" && !terminal)
      return nein("Ausführen nur an einem Terminal (neue Codes erscheinen nur dort). Nichts geschehen.");
    const geheim = await eingabe();
    /* Vor jedem Lesen und Schreiben: Die Ablage gehört diesem Prozess, oder nichts geschieht. */
    const s = await ablageBelegen(env.CENTRIC_DATEN, { wartenMs: 0 });
    if (!s.ok) return nein(`${s.grund} Den Server zuerst stoppen.`);
    sperre = s;
    const store = getStore({ name: "centric", consistency: "strong" });
    /* P0 (Delta-Review b): Bei offener Rücksprungsperre oder einem Befund der Startprüfung (lesend) wird nichts erteilt
       oder entsperrt — ein Widerruf, der nur im verlorenen Buch stand, sähe sonst „geltend“ aus. */
    if (!a.befehl.startsWith("kontakt-")) {
      const { widerrufstandLesendPruefen } = await import("../lib/widerrufstand.mjs");
      const b = await widerrufstandLesendPruefen(store, path.resolve(env.CENTRIC_ZUSTAND));
      if (b) return { ...nein(`Widerrufstand gesperrt (Rücksprungsperre, Quelle ${b.quelle}): Keine Wiedererteilung und kein `
        + "Entsperren, bis ablage-sicherung.mjs widerrufstand-freigeben gelaufen ist (BETRIEBSHANDBUCH.md §5.2a). Nichts geschehen."), code: 2 };
    }
    const betreiber = await betreiberNachweis(store, geheim);
    if (a.befehl === "kontakt-hinterlegen") {
      const k = await kontaktHinterlegen(store, { raum: a.raum, mandantId: a.mandantId, bezug: a.bezug, betreiber });
      return { ok: true, text: ["VERMERKT.", `  ${k.id}`,
        "Zählt für Anfragen, die mindestens sieben Tage später liegen.", "", "Danach: Server starten.", ""].join("\n") };
    }
    if (a.befehl === "kontakt-widerrufen") {
      await kontaktWiderrufen({ raum: a.raum, mandantId: a.mandantId, kontakt: a.kontakt, betreiber });
      return { ok: true, text: ["WIDERRUFEN.", "", "Danach: Server starten.", ""].join("\n") };
    }
    const n = await zielraumAbgleichen(store, a.raum, a.mandantId);
    if (n.ruht || n.beendet)
      abgeglichen = `Zuvor den Widerrufstand des Raums angewandt: ${n.ruht} Zugänge ruhend gesetzt, `
        + `${n.beendet} Personen mit Austritt beendet.\n`;
    const wunsch = { raum: a.raum, mandantId: a.mandantId, personId: a.personId, art: a.art, email: a.email || null,
      anfrageAm: a.anfrageAm, sperreUebergehen: a.sperreUebergehen };
    if (a.befehl === "vorschau") {
      const p = await planErmitteln(store, wunsch);
      return { ok: true, text: [abgeglichen ? `${abgeglichen}VORSCHAU — nichts erteilt.` : "VORSCHAU — nichts geändert.", ...planText(p), "",
        `Abdruck für --bestaetigung: ${p.abdruck}`, ""].join("\n") };
    }
    const r = await wiedererteilen(store, { wunsch, bestaetigung: a.bestaetigung, kanal: a.kanal,
      zustimmungAm: a.zustimmungAm, aktenzeichen: a.aktenzeichen, betreiber,
      rueckrufAm: a.rueckrufAm || null, nachweis: a.nachweis || null });
    const x = /** @type {any} */ (r);
    if (r.plan.art === "entsperren")
      return { ok: true, text: [`${abgeglichen}ENTSPERRT.`, planText(r.plan)[0],
        ...(r.protokolliert ? [] : ["WARNUNG: Protokollzeile nicht geschrieben (das Vorgangsbuch ist vollständig)."]),
        "", "Danach: Server starten.", ""].join("\n") };
    return { ok: true, text: [`${abgeglichen}ERTEILT.`, ...planText(r.plan).slice(0, r.plan.sperreUebergangen ? 4 : 3),
      ...(x.code ? ["", "Neuer Zugangscode (nur hier, einmal; nicht per E-Mail schicken; erste Anmeldung binnen 72 Stunden):", `  ${x.code}`] : []),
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
    (r.ok ? process.stdout : process.stderr).write(r.text, () => process.exit(r.ok ? 0 : (/** @type {any} */ (r).code || 1)));
  });
}
