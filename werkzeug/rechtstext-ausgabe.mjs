// Erst nach persönlicher Abzeichnung beider Pakete in der Redaktionskopie.
// Kein Zugriff auf Produktionsfreigaben, Konten oder Server.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { RECHTSTEXT_DATEIEN, findeRechtstextPlatzhalter, sha256Hex } from "../server/lib/rechtstext-integritaet.mjs";
const ort = name => fileURLToPath(new URL("../" + name, import.meta.url));
const lesen = name => readFileSync(ort(name), "utf8");
const schreiben = (name, inhalt) => writeFileSync(ort(name), inhalt, "utf8");
const [revision, b2, b3] = process.argv.slice(2);
if (!/^R4\.\d{1,12}$/.test(revision ?? "")) throw Error("Revisionsnummer fehlt");
const angezeigt = ["impressum", "datenschutz", "agb", "avv"];
const dokumente = {}, texte = {};
for (const [id, name] of Object.entries(RECHTSTEXT_DATEIEN)) {
  const datei = "rechtliches/" + name;
  const text = lesen(datei);
  const fundstellen = findeRechtstextPlatzhalter(text);
  if (angezeigt.includes(id) && (!text.trim() || fundstellen.length ||
    /nicht rechtlich geprüft|interner Entwurf|Prüfliste vor Veröffentlichung|docs\/legal\/|nicht zur Veröffentlichung/i.test(text))) {
    throw Error("Nicht veröffentlichungsfähig: " + name);
  }
  dokumente[id] = { id, datei, bytes: Buffer.byteLength(text), sha256: sha256Hex(text),
    platzhalterFrei: !!text.trim() && !fundstellen.length, offeneMarkenAnzahl: fundstellen.length, fundstellen };
  if (angezeigt.includes(id)) texte[id] = text;
}
// Hash der kanonischen Folge von genau zwei vollständigen SHA-256-Werten je Paket.
const paket = (a,b) => sha256Hex(dokumente[a].sha256 + dokumente[b].sha256);
if (paket("impressum","datenschutz") !== b2 || paket("agb","avv") !== b3) {
  throw Error("Abgezeichnete Paketprüfsummen fehlen oder weichen ab.");
}
const angezeigtSha256 = sha256Hex(angezeigt.map(id => texte[id]).join(""));
const pruefsummeAngezeigt = angezeigtSha256.slice(0,8);
const stand = revision + "-" + pruefsummeAngezeigt;
const dateien = Object.fromEntries(angezeigt.map(id => [id, {sha256:dokumente[id].sha256}]));
const archiv = "rechtliches/fassungen/" + stand;
if (existsSync(ort(archiv))) throw Error("Fassung existiert bereits. Alte Fassungen nicht überschreiben.");
const ziel = "server/lib/rechtstext-build-manifest.mjs";
const kopf = lesen(ziel).split("export const RECHTSTEXT_BUILD_MANIFEST =")[0];
const manifest = {revision, pruefsummeAngezeigt, angezeigtSha256, rechtstextStand:stand,
  angezeigt, pflichtEinwilligung:["agb","datenschutz"], pflichtUnterlagen:["agb","avv"], dokumente};
const json = x => JSON.stringify(x,null,2);
mkdirSync(ort(archiv),{recursive:true});
for (const id of angezeigt) schreiben(archiv + "/" + id + ".md",texte[id]);
schreiben(archiv + "/stand.json",json({stand,dateien,angezeigtSha256})+"\n");
schreiben(ziel,kopf+"export const RECHTSTEXT_BUILD_MANIFEST = tiefEinfrieren("+json(manifest)+");\n");
schreiben("src/lib/rechtstext-ausgabe.json",json({stand,dateien,agb:texte.agb,avv:texte.avv})+"\n");
schreiben("src/rechtstexte-anzeige.js","// OP-09 Öffentliche Texte. VVT bleibt intern.\nexport const RECHTSTEXTE_ANGEZEIGT = Object.freeze("+JSON.stringify(angezeigt)+");\n");
schreiben("src/lib/rechtstext-stand.js",lesen("src/lib/rechtstext-stand.js")
  .replace(/RECHTSTEXT_REVISION = "[^"]+"/,"RECHTSTEXT_REVISION = "+json(revision))
  .replace(/RECHTSTEXT_PRUEFSUMME = "[^"]+"/,"RECHTSTEXT_PRUEFSUMME = "+json(pruefsummeAngezeigt)));
