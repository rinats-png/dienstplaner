/* wh-seed.mjs — baut eine synthetische Ablage mit Widerrufbüchern (Schritt 1 der Wiederherstellungsprobe "wh").
   Läuft als eigener Prozess, spricht über stdin/stdout mit dem Treiber (wh-lauf.mjs):
     stdout  "WH-SEED <phase> <json>"      eine Zeile je abgeschlossener Phase
     stdin   Zeile "widerrufe" | "spaet" | "ende"   weiter zur nächsten Phase
   Alles synthetisch: Räume, Namen, Codes, Adressen (example.org). Kein Netz, kein Server (Handler im Prozess).
   Umgebung: WH_REPO (Worktree), TMPDIR (Arbeitsordner), CENTRIC_PFEFFER (synthetisch, vom Treiber). */
import os from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { writeFile } from "node:fs/promises";

const WURZEL = process.env.WH_REPO;
const imp = (p) => import(path.join(WURZEL, p));
const { aufbauen, adresse, GUT } = await imp("pruefungen/hilfen/szenario.mjs");
const kopie = (x) => JSON.parse(JSON.stringify(x));
const sage = (phase, daten) => process.stdout.write(`WH-SEED ${phase} ${JSON.stringify(daten)}\n`);
const zeilen = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
const warte = async (erwartet) => {
  const { value, done } = await zeilen.next();
  if (done || String(value).trim() !== erwartet) throw new Error(`Treiber sendete "${value}", erwartet "${erwartet}"`);
};
const muss = (bed, text) => { if (!bed) throw new Error(`Seed: ${text}`); };

const Z = await aufbauen("wh");
const S = await imp("server/lib/widerrufbuch.mjs");
const KB = await imp("server/lib/kontowiderrufbuch.mjs");
const einladung = (await imp("server/funktionen/einladung.mjs")).default;
const { kontoSchreiben } = await imp("server/lib/konten.mjs");
const { ablageSchluessel } = await imp("server/lib/codes.mjs");
const zustand = `${Z.wurzel}-zustand`;
const F = { daten: Z.wurzel, zustand, passwort: GUT };

/* Betrieb A (mit allen Widerrufsfällen) und Betrieb B (bleibt unberührt, Gegenprobe der Trennung). */
const l = await Z.arbeitsbereich("wha", { rolle: "leitung" });
F.raum = l.raum;
const speichern = async (aendern) => {
  const g = await Z.bearer(Z.daten, "/api/bestand", l.token);
  const b = kopie(g.daten.bestand);
  aendern(b.mandanten[0]);
  const w = await Z.bearer(Z.daten, "/api/bestand", l.token, { methode: "PUT", rumpf: { bestand: b, etag: g.daten.etag } });
  muss(w.status === 200, `Bestand speichern ${w.status} ${JSON.stringify(w.daten)}`);
};
await speichern((m) => {
  for (const [id, vorname] of [["p_3", "Kim"], ["p_4", "Ali"], ["p_5", "Mia"], ["p_6", "Noa"]])
    m.personen.push({ ...kopie(m.personen.find((p) => p.id === "p_2")), id, vorname, nachname: "Probe", status: "aktiv" });
});
const code = async (raum, name, felder) => {
  const c = `wh-synth-${name}-code-7741`;
  await kontoSchreiben(Z.laden(), ablageSchluessel(c), { name, bestand: raum, betrieb: 0, mandantId: "m1", ...felder });
  return c;
};
F.leitung = await code(l.raum, "leitung", { rolle: "leitung", person: "p_1" });
F.widerrufen = await code(l.raum, "widerrufen", { rolle: "mitarbeiter", person: "p_2" });   // R1
F.ausgeschieden = await code(l.raum, "ausgeschieden", { rolle: "mitarbeiter", person: "p_3" }); // R3
F.spaet = await code(l.raum, "spaet", { rolle: "mitarbeiter", person: "p_6" });              // R6 (spätere Sperre)
F.email = adresse("wh-ma");
const k = await Z.kontoAnlegen(F.email);                                                       // R2
await Z.mitgliedAnlegen(k.id, l.raum, "mitarbeiter", "p_4");

const lb = await Z.arbeitsbereich("whb", { rolle: "leitung" });
F.raumB = lb.raum;
F.leitungB = await code(lb.raum, "leitungb", { rolle: "leitung", person: "p_1" });

await S.widerrufbuchStart(Z.laden());
await KB.kontobuchStart(Z.laden());

const anm = await Z.bearer(Z.daten, "/api/anmelden", null, { methode: "POST", rumpf: { zugangscode: F.widerrufen } });
muss(anm.status === 200, `Anmeldung R1 ${anm.status}`);
F.sitzung = anm.daten.token;
const feed = async () => {
  const f = await Z.bearer(Z.kalender, "/kalender/einrichten", l.token, { methode: "POST" });
  muss(f.status === 200, `Feed ${f.status}`);
  return f.daten.geheim;
};
F.feed = await feed();                                                                          // R4
const e = await Z.bearer(einladung, "/api/einladung", l.token, { methode: "POST", rumpf: { personId: "p_5", bestaetigung: { passwort: GUT } } });
muss(e.status === 200, `Einladung ${e.status} ${JSON.stringify(e.daten)}`);
F.einladung = e.daten.einladung;                                                                // R5
const einladungId = e.daten.id;

await new Promise((r) => setTimeout(r, 1500));                                                  // nachlaufende Schreibvorgänge
sage("stand0", F);

await warte("widerrufe");
const sperren = await Z.bearer(Z.daten, "/api/zugang-sperren", l.token, { methode: "POST", rumpf: { code: F.widerrufen } });
muss(sperren.status === 200, `Sperren R1 ${sperren.status} ${JSON.stringify(sperren.daten)}`);
const entzug = await Z.A.mitgliedschaftEntziehen(Z.laden(), k.id, l.raum);
muss(entzug.ok, "Mitgliedschaft entziehen R2");
await speichern((m) => { m.personen.find((p) => p.id === "p_3").austritt = "2024-03-31"; });   // R3
await feed();                                                                                   // neuer Feed: der alte ist widerrufen (R4)
const w = await Z.bearer(einladung, "/api/einladung/widerrufen", l.token, { methode: "POST", rumpf: { id: einladungId } });
muss(w.status === 200, `Einladung widerrufen ${w.status}`);                                    // R5
await new Promise((r) => setTimeout(r, 1500));
sage("stand1", {});

await warte("spaet");
const s6 = await Z.bearer(Z.daten, "/api/zugang-sperren", l.token, { methode: "POST", rumpf: { code: F.spaet } });
muss(s6.status === 200, `Sperren R6 ${s6.status} ${JSON.stringify(s6.daten)}`);
await new Promise((r) => setTimeout(r, 1500));
sage("stand2", {});

await warte("ende");
await writeFile(path.join(process.env.TMPDIR || os.tmpdir(), "wh-seed-ende"), "ok");
process.exit(0);
