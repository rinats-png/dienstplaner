/* ==========================================================================
   W175: docs/acc45/E8-SMARTPHONE-ANLEITUNG.md, die Anleitung für den Betreiber am Smartphone (E-8 am 07.12.2026).

   Gepinnt:
   - Prüfsummen: Sie werden aus dem Repo neu berechnet (sha256 der Dateien; das Tor der Inventur-Konsole wie
     `printf %s "$s"`, also ohne abschließende Zeilenumbrüche) und mit der Anleitung und den Quellen (E8, INVENTUR-KONSOLE,
     Entscheidung) verglichen. Die Fassung `aef7f09e…` der Kontrolle und der Tag-Commit werden aus Git neu berechnet, wenn
     die Objekte da sind. In einem flachen Checkout ohne diese Objekte gilt der Vergleich mit den Quellen.
   - Jede Betreiberhandlung des Blatts kommt vor: die Abschnitte mit Rolle BE, die Eingaben der E8-Tabelle und die
     tmux-Befehle, die Befehle B1 bis B5 aus S6 §B samt Kontrollzeilen, die BE-Zeilen aus §13 und aus der Live-Prüfliste.
   - Smartphonegerecht: Codezeilen bis 60 Zeichen außer den begründeten Ausnahmen, kein Geheimnis im Befehl, jede Zeile
     des Koordinators mit „Warten auf ‚weiter‘“, und am Ende die Rückmeldung.
   Keine Uhr, kein Netz.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import path from "node:path";

const WURZEL = path.resolve(import.meta.dirname, "..");
const lies = (...p) => readFileSync(path.join(WURZEL, ...p), "utf8");
const roh = (...p) => readFileSync(path.join(WURZEL, ...p));
const sha = (b) => createHash("sha256").update(b).digest("hex");
const anl = lies("docs", "acc45", "E8-SMARTPHONE-ANLEITUNG.md");
const blatt = lies("docs", "acc45", "ABLAUF-E8-DEPLOY.md");
const e8 = lies("docs", "acc45", "E8-ZUGANGSERNEUERUNG-ABLAUF.md");
const s6 = lies("docs", "acc45", "S6-WIDERRUFBUCH-BETREIBERSCHRITTE.md");
const lp = lies("docs", "acc45", "LIVE-PRUEFLISTE-NACH-E8.md");
// INVENTUR-KONSOLE.md wird aus dem Bündel-Commit gelesen (siehe Prüfsummen-Test).
const ent = lies("docs", "acc45", "ENTSCHEIDUNG-BETREIBER-2026-12-05-0700.md");

/** Git-Ausgabe oder null, wenn das Objekt fehlt (flacher Checkout). */
function git(...a) {
  try { return execFileSync("git", a, { cwd: WURZEL, stdio: ["ignore", "pipe", "ignore"] }); } catch { return null; }
}
/** Zeile der Prüfsummentabelle der Anleitung: der Wert in Backticks der zweiten Spalte. */
function wert(was) {
  const z = anl.split("\n").find((l) => l.startsWith(`| ${was} |`));
  expect(z, was).toBeTruthy();
  return [...z.split("|")[2].matchAll(/`([^`]+)`/g)].map((m) => m[1]);
}
const codezeilen = (text = anl) => [...text.matchAll(/```\n([^]*?)```/g)].flatMap((m) => m[1].split("\n").filter((z) => z.length));
/** Befehle mit aufgelösten Fortsetzungszeilen („\“ am Zeilenende). */
const befehle = (text = anl) => [...text.matchAll(/```\n([^]*?)```/g)].flatMap((m) => m[1].replace(/\\\n\s*/g, "").split("\n").filter((z) => z.length));
const zellen = (z) => z.replace(/^\||\|$/g, "").split("|").map((c) => c.trim());

describe("W175 Prüfsummen, aus dem Repo neu berechnet", () => {
  it("zugaenge-erneuern.py: Datei = Anleitung = E8", () => {
    const ist = sha(roh("deploy", "betreiber", "zugaenge-erneuern.py"));
    expect(wert("`~/zugaenge-erneuern.py`")).toEqual([ist]);
    expect(e8).toContain(`zugaenge-erneuern.py\`: \`${ist}\``);
    expect(anl).toMatch(new RegExp(`beginnt mit \`${ist.slice(0, 8)}\``));
  });
  it("zugaenge-kontrolle.mjs: Repo-Fassung und die Fassung für E-8 (aus Git, sonst Quelle E8)", () => {
    const repo = sha(roh("deploy", "betreiber", "zugaenge-kontrolle.mjs"));
    expect(wert("`zugaenge-kontrolle.mjs` (Repo, Tausch erst nach Blatt §4)")).toEqual([repo]);
    expect(e8).toContain(repo);
    const [alt] = wert("`~/zugaenge-kontrolle.mjs` (Fassung für E-8)");
    expect(e8).toContain(`zugaenge-kontrolle.mjs\`: \`${alt}\``);
    expect(blatt).toContain(`\`${alt.slice(0, 8)}…\``);
    const a = git("show", "1e96cb04:deploy/betreiber/zugaenge-kontrolle.mjs");
    if (a) expect(sha(a)).toBe(alt);
    expect(alt).not.toBe(repo);
  });
  it("geheimnis-anlegen.sh: Datei = Anleitung", () => {
    const ist = sha(roh("deploy", "sicherung", "geheimnis-anlegen.sh"));
    expect(wert("`~/centric-sicherung/geheimnis-anlegen.sh`")).toEqual([ist]);
    expect(anl).toMatch(new RegExp(`beginnt mit \`${ist.slice(0, 8)}\``));
  });
  it("Inventur-Konsole: Tor, Zeilen und Bytes wie `printf %s \"$s\"` = Anleitung = INVENTUR-KONSOLE §3", () => {
    // Die Anleitung lädt die Konsole aus dem Bündel-Commit (Befehl 1). Maßgeblich ist darum die Fassung im Bündel,
    // nicht der Arbeitsstand: Spätere Änderungen (z. B. W179, neuer Schalter nach E-8) gehören nicht zu E-8.
    const [, commit] = wert("Bündel");
    const imBuendel = git("show", `${commit}:deploy/inventur-konsole.sh`);
    const invBuendel = git("show", `${commit}:docs/acc45/INVENTUR-KONSOLE.md`);
    const befehle = codezeilen().filter((z) => z.includes("sha256sum | grep"));
    expect(befehle.length).toBe(2);
    const [torAnl] = wert("Inventur-Konsole, Tor (32 Hex)");
    expect(torAnl).toMatch(/^[0-9a-f]{32}$/);
    for (const b of befehle) expect(b).toContain(`'^${torAnl}'`);
    if (!imBuendel || !invBuendel) return; // flacher Checkout ohne Bündel-Objekte: nur die innere Stimmigkeit oben
    const s = imBuendel.toString("utf8").replace(/\n+$/, "");
    const tor = sha(Buffer.from(s, "utf8")).slice(0, 32);
    expect(torAnl).toBe(tor);
    const zeilen = (s.match(/\n/g) || []).length, bytes = Buffer.byteLength(s, "utf8");
    expect(wert("Inventur-Konsole, Zeilen und Bytes")).toEqual([String(zeilen), String(bytes)]);
    const ib = invBuendel.toString("utf8");
    expect(ib).toContain(`| 32-Hex im Tor (Befehl 2, Kontrolle K1) | \`${tor}\` |`);
    expect(ib).toContain(`| Zeilen: \`${zeilen}\` |`);
    expect(ib).toContain(`| Bytes: \`${bytes}\` |`);
    const zwei = befehle.find((b) => b.includes("bash -c"));
    expect(zwei.length).toBe(88);
  });
  it("Bündel: Tag-Commit = Entscheidung (aus Git, wenn der Tag da ist); Inventur-<ref> = Bündel-Commit", () => {
    const [tag, commit] = wert("Bündel");
    expect(tag).toBe("e8-buendel-2026-12-05");
    expect(commit).toMatch(/^[0-9a-f]{40}$/);
    const kurz = ent.match(/Tag `e8-buendel-2026-12-05` = `([0-9a-f]{8})`/)[1];
    expect(commit.startsWith(kurz)).toBe(true);
    const g = git("rev-parse", "e8-buendel-2026-12-05^{commit}");
    if (g) expect(g.toString().trim()).toBe(commit);
    const eins = codezeilen().find((z) => z.startsWith("s=$(curl"));
    expect(eins).toBe(`s=$(curl -fsSL https://raw.githubusercontent.com/rinats-png/dienstplaner/${commit.slice(0, 12)}/deploy/inventur-konsole.sh)`);
    expect(eins.length).toBe(113);
    expect(anl).toContain(`muss mit \`${kurz}\` beginnen`);
  });
});

describe("W175 jede Betreiberhandlung des Blatts", () => {
  it("jeder Blattabschnitt mit Rolle BE kommt vor (Blatt §n)", () => {
    const be = [...blatt.matchAll(/^## (\d+)\. [^\n]*\(([^)]*)\)/gm)].filter((m) => /\bBE\b/.test(m[2])).map((m) => m[1]);
    expect(be).toEqual(["1", "6", "7", "8"]);
    for (const n of be) expect(anl, `Blatt §${n}`).toMatch(new RegExp(`Blatt §${n}\\b`));
  });
  it("E-8: jede Eingabe der Tabelle E8 §B steht in der Anleitung; tmux-Befehle aus §B und §C", () => {
    const b = e8.slice(e8.indexOf("## B."), e8.indexOf("## C."));
    const links = b.split("\n").filter((z) => /^\| /.test(z)).slice(1).map((z) => zellen(z)[0]);
    expect(links.length).toBe(11);
    const tabelle = anl.split("\n").filter((z) => /^\| /.test(z)).map((z) => zellen(z)[0]);
    for (const l of links) expect(tabelle, l).toContain(l);
    for (const c of ["tmux new -A -s e8", "python3 ~/zugaenge-erneuern.py", "tmux kill-session -t e8", "tmux attach -t e8"])
      expect(codezeilen(), c).toContain(c);
    expect(anl).toMatch(/Sitzungsprotokoll \(Logging[^)]*\) ausschalten/);
    expect(anl).toMatch(/In der Authenticator-App \*\*noch nichts löschen\*\*/);
  });
  it("S6 §B: B1 bis B7 kommen vor; die Befehle B2 bis B5 wörtlich, B1 je Anweisung; die Kontrollzeilen von B5 genau", () => {
    const b = s6.slice(s6.indexOf("## B."), s6.indexOf("## C."));
    for (const n of ["B1", "B2", "B3", "B4", "B5", "B6", "B7"]) expect(anl, n).toMatch(new RegExp(`\\*\\*\\d+\\. ${n}\\b`));
    const befehle_s6 = b.split("\n").filter((z) => /^ {5}\S/.test(z)).map((z) => z.slice(4));
    expect(befehle_s6.length).toBe(8);
    const code = befehle();
    const [b1, ...rest] = befehle_s6;
    for (const t of b1.trim().split(/; | && /)) expect(code.some((z) => z.includes(t)), t).toBe(true);
    for (const z of rest.flatMap((x) => (x.includes("geheimnis-anlegen.sh pruefen;") ? x.split("; ").map((y, i) => (i ? ` ${y}` : y)) : [x])))
      expect(code, z).toContain(z);
    const kontrolle = b.match(/Erwartet, genau so:\n\n((?: {4}.+\n)+)/)[1].split("\n").filter(Boolean).map((z) => z.trim());
    for (const z of kontrolle) expect(code, z).toContain(z);
    expect(code).toContain(" set +o noclobber");
  });
  it("BE-Zeilen aus §13 und aus der Live-Prüfliste (§2, §3, §6) sind genannt", () => {
    const ab13 = blatt.slice(blatt.indexOf("## 13."), blatt.indexOf("## 14.") > 0 ? blatt.indexOf("## 14.") : undefined);
    const nr13 = ab13.split("\n").filter((z) => /^\| [^|]+ \| [^|]+ \| [^|]*\bBE\b/.test(z)).map((z) => zellen(z)[0]);
    expect(nr13).toEqual(["F1", "Z11", "13.1"]);
    const nrLp = [...new Set(lp.split("\n").filter((z) => /^\| /.test(z) && zellen(z).length === 5 && /\bBE\b/.test(zellen(z)[3]))
      .map((z) => zellen(z)[0]))];
    expect(nrLp.length).toBeGreaterThan(5);
    const teil6 = anl.slice(anl.indexOf("## Teil 6"));
    for (const n of [...nr13, ...nrLp]) expect(teil6, n).toMatch(new RegExp(`\\*\\*(\\d+\\. )?[^*]*\\b${n.replace(".", "\\.")}\\b`));
  });
  it("Modulprüfung (Blatt §7): Werkzeug, verdeckter Schlüssel, Aufräumen, 0 FEHLGESCHLAGEN", () => {
    const code = codezeilen().join("\n");
    expect(code).toContain("node werkzeug/modulpruefung.mjs \\\n  --basis https://app.centric-dienstplanung.de \\\n  --schluessel-stdin");
    expect(code).toContain("--aufraeumen ~/modulpruefung-");
    expect(anl).toMatch(/\*\*0\*\* `FEHLGESCHLAGEN`/);
    expect(anl).toMatch(/W-5/);
    expect(anl).toMatch(/\*\*18\. Überspringen, solange kein festgelegter verdeckter Nachweisweg existiert\.\*\*/);
    expect(code).not.toMatch(/curl[^\n]*-H/);
    /* W178: TOTP und Code je in EINEM Block, mit sichtbarer Aufforderung, dann export, dann direkt node. */
    const bloecke = [...anl.matchAll(/```\n([^]*?)```/g)].map((m) => m[1]);
    for (const was of ["--schluessel-stdin", "--aufraeumen"]) {
      const bl = bloecke.filter((x) => x.includes(was));
      expect(bl.length, was).toBe(1);
      expect(bl[0], was).toMatch(/^read -rsp '>>> [^]*export [^]*node werkzeug\/modulpruefung\.mjs/);
      expect(bl[0].trimEnd().split("\n").slice(0, -1).every((z) => z.endsWith("\\")), was).toBe(true);
    }
  });
});

describe("W175 smartphonegerecht und ohne Geheimnisse", () => {
  /** Bewusst lang: S6-Zeilen mit verdeckter Abfrage (ein Einfügen am Stück, sonst läse `read` die Folgezeilen) und die
   *  Inventur-Befehle, deren Zeichenzahl selbst eine Kontrolle ist (INVENTUR-KONSOLE §2). */
  const LANG = [/^ if grep -q '\^AWS_'/, /^ IFS= read -rs -p '>>> JETZT S-Geheimnis/, /^s=\$\(curl /, /^printf %s "\$s" \| sha256sum/];
  it("Codezeilen höchstens 60 Zeichen, außer den begründeten Ausnahmen (die Rückmeldung ist kein Befehl)", () => {
    const lang = codezeilen(anl.slice(0, anl.indexOf("## Rückmeldung"))).filter((z) => z.length > 60);
    for (const z of lang) expect(LANG.some((r) => r.test(z)), z).toBe(true);
    expect(lang.length).toBe(5);   // B4, Gegenprobe S, Inventur 1, K1 und 2
  });
  it("W178: absolute Pfade, kein Verzeichniswechsel; „keine Liste oder ein Fehler ⇒ STOPP“", () => {
    const code = befehle();
    expect(code.filter((z) => !/^\d+ /.test(z) && /(^|[\s'(])widerrufbuch\.env(?!')/.test(z))).toEqual([]);   // Ausgabezeile „600 …“ ist kein Befehl
    expect(code.filter((z) => /(^|[\s;])cd\b/.test(z))).toEqual([]);
    expect(code.filter((z) => z.includes("~/.config/centric-sicherung/widerrufbuch.env")).length).toBeGreaterThanOrEqual(4);
    expect(anl).toMatch(/Erscheint keine Liste oder ein Fehler: STOPP/);
  });
  it("W178: Z9 ohne TOTP abgewiesen; „CENTRIC Verwalter alt“ erst optional am Ende; Inventur 1–4 mit grep -c und exit", () => {
    expect(anl).toMatch(/\*\*Z9:\*\*[^]*\*\*ohne\*\* TOTP[^]*Ohne TOTP wird die Anmeldung abgewiesen/);
    /* Schritt 6 löscht nichts (nicht mehr als das Blatt); das Löschen steht nur optional ganz am Ende, nach dem letzten „weiter“. */
    const s6 = anl.slice(anl.indexOf("**6.**"), anl.indexOf("**7.**"));
    expect(s6).toMatch(/\*\*noch nichts löschen\*\*/);
    expect(s6).not.toMatch(/löschen Sie/);
    const n = [...anl.matchAll(/^\*\*(\d+)\./gm)].map((m) => Number(m[1]));
    const letzt = anl.slice(anl.indexOf(`**${Math.max(...n)}.`));
    expect(letzt).toMatch(/^\*\*\d+\. Optional, erst nach allen Kontrollzeilen und dem „weiter“/);
    expect(letzt.slice(0, letzt.indexOf("\n\n"))).toMatch(/„CENTRIC Verwalter alt“[^]*erst, wenn der Koordinator bestätigt hat, dass alle neuen\s+Zugänge funktionieren\. Sonst behalten Sie sie\./);
    expect(anl.indexOf("Damit ist E-8 für")).toBeLessThan(anl.indexOf(letzt));
    const inv2 = anl.slice(anl.indexOf("## Nur auf Bitte"));
    for (const n of [1, 2, 3, 4]) expect(inv2).toMatch(new RegExp(`\\*\\*Inventur ${n} – `));
    expect(inv2).toMatch(/\*\*Inventur 2 – Kontrolle K1 \(`grep -c`/);
    expect(codezeilen(inv2.slice(0, inv2.indexOf("## Rückmeldung")))).toContain("exit");
  });
  it("nummerierte Schritte mit Erwartung und Abbruch, gekürzt auf höchstens 25", () => {
    const n = [...anl.matchAll(/^\*\*(\d+)\./gm)].map((m) => Number(m[1]));
    expect(n).toEqual(Array.from({ length: n.length }, (_, i) => i + 1));
    expect(n.length).toBeLessThanOrEqual(25);
    expect((anl.match(/Sie sehen/g) || []).length).toBeGreaterThan(20);
    expect((anl.match(/STOPP/g) || []).length).toBeGreaterThan(15);
  });
  it("jede Zeile des Koordinators endet mit „Warten auf ‚weiter‘“", () => {
    const ko = anl.split(/\n\s*\n/).filter((a) => /Jetzt\s+\S+\s+der\s+Koordinator/.test(a));
    expect(ko.length).toBeGreaterThanOrEqual(4);
    for (const a of ko) expect(a, a).toMatch(/Warten auf\s+„weiter“/);
  });
  it("kein Geheimnis im Befehl: keine Codes, kein Wert hinter einem Schlüsselnamen, verdeckte Eingaben gekennzeichnet", () => {
    const code = codezeilen();
    expect(anl).not.toMatch(/\b[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}\b/);
    expect(code.join("\n")).not.toMatch(/CENTRIC_ADMIN/);
    const alle = befehle().join("\n");
    for (const v of ["CENTRIC_ZWEIFAKTOR_NACHWEIS", "MODULPRUEFUNG_BETREIBERCODE", "MODULPRUEFUNG_ZWEIFAKTOR"])
      for (const m of alle.matchAll(new RegExp(`${v}=(\\S+)`, "g"))) expect(m[1], v).toMatch(/^"\$[A-Z]"$/);
    /* W178: jede Abfrage verdeckt und mit sichtbarer Aufforderung (-p '>>> …'). */
    const reads = befehle().flatMap((z) => [...z.matchAll(/\bread\b[^;]*/g)].map((m) => m[0]));
    expect(reads.length).toBeGreaterThanOrEqual(5);
    for (const x of reads) expect(x, x).toMatch(/^read -rs(p| -p) '>>> JETZT /);
    expect(anl).toMatch(/\*\*Nie in den Chat tippen\*\*/);
    expect(anl).toMatch(/`\[sudo\] password for admin:`[^]*STOPP/);
    expect((anl.match(/\*\*verdeckt\*\*/gi) || []).length).toBeGreaterThanOrEqual(8);
  });
  it("Rückmeldung am Ende: Kontrollzeilen ohne Werte, B2/B3 wie S6", () => {
    const r = anl.slice(anl.indexOf("## Rückmeldung"));
    expect(anl.indexOf("## Rückmeldung")).toBeGreaterThan(anl.indexOf("## Nur auf Bitte"));
    for (const z of ["B2 KONTROLLE K: GESCHRIEBEN 600 40 kopien.schluessel", "B3 KONTROLLE W: GESCHRIEBEN 600 40 widerrufbuch-restic-passwort"]) {
      expect(s6).toContain(z);
      expect(r).toContain(z);
    }
    for (const z of ["E8 JA Verwalter: 1 aktiv, mit Faktor", "E8 OFFEN Ursprungsschlüssel gesetzt", "S8 Quellcommit beginnt mit"])
      expect(r).toContain(z);
    expect(r).toMatch(/nie einen Screenshot/);
  });
});
