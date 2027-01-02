// Eine App-Instanz wie bei unterRaumsperre. Vor dem Transport persistieren,
// auch bei fehlender Rückmeldung keine automatische Zweitzustellung.
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import { join } from "node:path";
import { zustandsVerzeichnis } from "./schluesselepoche.mjs";
import { unterRaumsperre } from "./raumsperre.mjs";

const start = "0".repeat(64);
const voll = /^[a-f0-9]{40}$/;
const datei = "op09-zustellreferenz.jsonl";
function fordere(ok) {
  if (!ok) throw new Error("Zustellreferenz gesperrt");
}
function eigen(s, modus) {
  return s.uid === process.getuid() && (s.mode & 0o7777) === modus;
}

// Beim ersten Versand muss der unabhängige Stand exakt passen. Danach
// gilt der zuletzt von dieser Instanz per fsync fortgeschriebene Stand.
let fortschritt;
// Nur Zustände, keine Empfänger oder Vertragsdaten. Ein unklarer
// Ausgang bleibt bis zur belegten Übernahme im Folgeprozess sichtbar.
let referenzFehlt = false;
let ausgangUnklar = false;
let grenzeNahe = false;
export function op09Zustelllage() {
  if (referenzFehlt || ausgangUnklar || grenzeNahe) {
    return { op09zustellung: { stufe: "warnung", text: ausgangUnklar
      ? "Zustellung ungeklärt. Vor Wiederanlauf extern abgleichen."
      : referenzFehlt ? "Zustellreferenz und Übernahme abgleichen."
        : "Aufbewahrung und Folgeabschnitt vor Erreichen der Referenzgrenze klären." } };
  }
  return {};
}

// Einmal beim Start der vorhandenen Überwachung. Keine Zeitgeber,
// keine Änderung der Referenz und kein eigenes Senden.
export function op09Uebernahme() {
  if (!process.env.CENTRIC_OP09_RELEASE && !process.env.CENTRIC_OP09_HOECHSTSTAND &&
      process.env.CENTRIC_SLA_WARTUNGSMAIL !== "true" &&
      process.env.CENTRIC_VERTRAGSBENACHRICHTIGUNG !== "true") return;
  void zustellreferenzBereit().catch(() => {
    console.error("OP-09: Übernahme der Zustellreferenz ausstehend.");
  });
}
function sollstand(release) {
  if (fortschritt) {
    fordere(fortschritt.app === release);
    return fortschritt;
  }
  const h = JSON.parse(process.env.CENTRIC_OP09_HOECHSTSTAND || "null");
  fordere(h?.version === 1 && Object.keys(h).length === 5 &&
    typeof h.release === "string" && voll.test(h.release) &&
    Number.isSafeInteger(h.zeilen) && h.zeilen >= 1 &&
    typeof h.kette === "string" && /^[a-f0-9]{64}$/.test(h.kette) &&
    h.unbekannterAusgang === 0);
  return h;
}

// Alphabetische Feldfolge für dieselbe Projektion wie zustellstand auf Lenovo.
function weiter(kette, {kennung, release, status, version, zeitpunkt}) {
  return createHash("sha256").update(JSON.stringify([kette,
    {kennung, release, status, version, zeitpunkt}])).digest("hex");
}

async function vermerken(kennung, status, release) {
  return unterRaumsperre("op09:zustellreferenz", async () => {
    fordere(typeof release === "string" && voll.test(release) && !/^0+$/.test(release));
    fordere(process.env.CENTRIC_ZUSTAND?.trim());
    const soll = sollstand(release);
    const pfad = zustandsVerzeichnis();
    const ordner = await lstat(pfad);
    fordere(ordner.isDirectory() && eigen(ordner, 0o700) && await realpath(pfad) === pfad);
    const modus = status === "lesen" ? constants.O_RDONLY : constants.O_RDWR | constants.O_APPEND;
    const f = await open(join(pfad, datei), modus |
      constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const s = await f.stat();
      fordere(s.isFile() && s.nlink === 1 && eigen(s, 0o600) && s.size > 0 && s.size < 16777216);
      const alt = new TextDecoder("utf-8", { fatal: true }).decode(await f.readFile());
      fordere(alt.endsWith("\n"));
      const stand = new Map();
      let letzteZeit = -Infinity;
      let kette = start, zeilen = 0, letzteFassung, unbekannterAusgang = 0;
      function uebernehmen(z) {
        const zeit = Date.parse(z.zeitpunkt);
        fordere(zeit >= letzteZeit);
        letzteZeit = zeit;
        const vorher = stand.get(z.kennung);
        if (!stand.size) fordere(z.kennung === start && z.status === "bestaetigt");
        else if (z.status === "reserviert") fordere(!vorher);
        else fordere(z.status === "bestaetigt" && vorher?.status === "reserviert" &&
          vorher.release === z.release);
        if (z.kennung !== start) unbekannterAusgang += z.status === "reserviert" ? 1 : -1;
        stand.set(z.kennung, {status:z.status, release:z.release});
        kette = weiter(kette, z);
        zeilen++;
        letzteFassung = z.release;
      }
      for (const zeile of alt.slice(0, -1).split("\n")) {
        const z = JSON.parse(zeile);
        fordere(z?.version === 1 && Object.keys(z).length === 5 &&
          typeof z.release === "string" && voll.test(z.release) && !/^0+$/.test(z.release) &&
          typeof z.kennung === "string" && /^[a-f0-9]{64}$/.test(z.kennung) &&
          new Date(z.zeitpunkt).toISOString() === z.zeitpunkt);
        // Nur das kanonische Format des Schreibers zulassen, keine doppelten Schlüssel.
        fordere(JSON.stringify(z) === zeile);
        uebernehmen(z);
      }
      fordere(zeilen === soll.zeilen && letzteFassung === soll.release &&
        kette === soll.kette && unbekannterAusgang === soll.unbekannterAusgang);
      if (s.size >= 15 * 1024 * 1024) grenzeNahe = true;
      if (status === "lesen") {
        // Platz für eine weitere Reservierung und ihre Bestätigung, bevor
        // der Auftrag im Fachspeicher als übernommen markiert wird.
        fordere(s.size + (unbekannterAusgang + 2) * 256 < 16777216);
        referenzFehlt = false;
        return;
      }
      const neu = {version: 1, release, kennung, status, zeitpunkt: new Date().toISOString()};
      uebernehmen(neu);
      const daten = Buffer.from(JSON.stringify(neu) + "\n");
      // Vor dem ersten Transport auch für bereits parallel reservierte
      // Meldungen je eine vollständige Bestätigungszeile freihalten.
      fordere(daten.length <= 256 && s.size + daten.length + unbekannterAusgang * 256 < 16777216 &&
        (await f.stat()).size === s.size);
      fordere((await f.write(daten)).bytesWritten === daten.length);
      await f.sync();
      if (s.size + daten.length >= 15 * 1024 * 1024) grenzeNahe = true;
      const aktuell = await lstat(join(pfad, datei));
      fordere(aktuell.isFile() && aktuell.dev === s.dev && aktuell.ino === s.ino &&
        aktuell.nlink === 1 && aktuell.size === s.size + daten.length);
      fortschritt = {app:release, release:letzteFassung, kette, zeilen, unbekannterAusgang};
    } finally { await f.close(); }
  });
}

// Bei unvollständiger Übernahme den Auftrag im Ursprungsspeicher
// unberührt lassen. Jede tatsächliche Reservierung prüft erneut.
export async function zustellreferenzBereit() {
  try {
    await vermerken(null, "lesen", process.env.CENTRIC_OP09_RELEASE);
  } catch {
    referenzFehlt = true;
    throw new Error("Unabhängige Zustellreferenz und Betriebsstand abgleichen");
  }
}

export async function einmalZustellen(teile, senden) {
  const release = process.env.CENTRIC_OP09_RELEASE;
  try {
    fordere(teile.length > 1 && teile.every(x => (typeof x === "string" && x.length) || Number.isSafeInteger(x)));
    // Release bewusst außerhalb des Schlüssels. Ein Versionswechsel eröffnet keinen zweiten Versuch.
    const id = createHash("sha256").update(JSON.stringify(teile)).digest("hex");
    await vermerken(id, "reserviert", release);
    const ergebnis = await senden();
    if (ergebnis?.ok === true && !ergebnis.trocken) {
      await vermerken(id, "bestaetigt", release);
      return ergebnis;
    }
  } catch {
    console.error("OP-09: Zustellreferenz, Release und Versandstatus abgleichen.");
  }
  ausgangUnklar = true;
  return {ok:false, grund:"Zustellung persönlich abgleichen"};
}
