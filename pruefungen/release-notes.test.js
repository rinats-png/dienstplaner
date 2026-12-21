import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  aufrufErlaubt,
  geheimnisMaskieren,
  lauf,
  main,
  prGruppeBestimmen,
  releaseNotesErzeugen,
} from "../werkzeug/release-notes.mjs";

const ID = "v4-r1";
const D = "sha256:" + "b".repeat(64);
const ENV = {
  ...process.env,
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.invalid",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.invalid",
  GIT_AUTHOR_DATE: "2026-12-01T10:00:00Z",
  GIT_COMMITTER_DATE: "2026-12-01T10:00:00Z",
};
const g = (cwd, ...args) => execFileSync("git", args, { cwd, env: ENV, encoding: "utf8" }).trim();
const schreibe = (w, rel, inhalt) => {
  mkdirSync(path.join(w, rel, ".."), { recursive: true });
  writeFileSync(path.join(w, rel), typeof inhalt === "string" ? inhalt : JSON.stringify(inhalt, null, 2));
};
const zeile = (commit, status) => `| \`${D}\` | \`${commit}\` | 2026-11-20 | docs/bericht.md | ${status} | Basis |`;

const SYNTH_GH = ["ghp", "_"].join("") + "Z".repeat(36);
const SYNTH_PW = ["CENTRIC", "_PFEFFER="].join("") + "k9mQ2xL8pR4vW7nB";

const BASIS_SCHALTER = {
  schema: 1,
  variablen: {
    CENTRIC_ALT: { klasse: "schalter-aus" },
    CENTRIC_WECHSEL: { klasse: "schalter-aus" },
    CENTRIC_WEG: { klasse: "konfiguration" },
  },
};
const KOPF_SCHALTER = {
  schema: 1,
  variablen: {
    CENTRIC_ALT: { klasse: "schalter-aus" },
    CENTRIC_WECHSEL: { klasse: "standard-an" },
    CENTRIC_NEU: { klasse: "schalter-aus" },
  },
};
const BASIS_UNFERTIG = {
  schema: 1,
  funktionen: [{ id: "alt-f", name: "Alte Funktion", variablen: ["CENTRIC_ALT"] }],
};
const KOPF_UNFERTIG = {
  schema: 1,
  funktionen: [
    { id: "alt-f", name: "Alte Funktion", variablen: ["CENTRIC_ALT"] },
    { id: "neu-f", name: "Neue Funktion", variablen: ["CENTRIC_NEU"], ssotPakete: ["WP-20"] },
  ],
};
const SSOT = {
  pakete: [
    { id: "WP-10", prio: "P2", status: "INTEGRATED", strang: "acc45", pr: ["#10"], titel: "Planvorschlag" },
    { id: "ABN-S2", prio: "P1", status: "REVIEW", strang: "folge", pr: ["#12"], titel: "Sicherheitsbefund" },
    { id: "WP-20", prio: "P1", status: "IN_PROGRESS", strang: "acc45", pr: ["#13"], titel: "Migration offen" },
    { id: "F-9", prio: "P1", status: "BLOCKED", strang: "folge", pr: [], titel: "Offener Befund" },
  ],
};

let tmp;
let repo;
let basis;
let schnitt;
let seitenCommit;
let ohneSchalterRepo;
let ohneSchalterBasis;
let ohneSchalterKopf;
let ohneSsotRepo;
let ohneSsotBasis;
let ohneSsotKopf;

beforeAll(() => {
  tmp = mkdtempSync(path.join(tmpdir(), "rst4-"));
  repo = path.join(tmp, "repo");
  mkdirSync(repo);
  g(repo, "init", "-q", "-b", "main");
  schreibe(repo, "README.md", "basis\n");
  schreibe(repo, "docs/acc45/RELEASE-SCHALTER.json", BASIS_SCHALTER);
  schreibe(repo, "docs/acc45/RELEASE-UNFERTIG.json", BASIS_UNFERTIG);
  schreibe(repo, "docs/acc45/work-packages.json", { pakete: [] });
  g(repo, "add", "-A");
  g(repo, "commit", "-q", "-m", "Basis");
  basis = g(repo, "rev-parse", "HEAD");

  // PR #10 (squash feat with app + server switch)
  schreibe(repo, "src/planer.js", "export const p = 1;\n");
  schreibe(repo, "server/lib/neu.mjs", "export const n = process.env.CENTRIC_NEU;\n");
  g(repo, "add", "-A");
  g(repo, "commit", "-q", "-m", "feat(planer): Planvorschlag ergänzen (#10)");

  // PR #11 (direct fix without SSOT link)
  schreibe(repo, "src/ansicht.js", "export const a = 2;\n");
  g(repo, "add", "-A");
  g(repo, "commit", "-q", "-m", `fix(ui): Anzeige korrigieren ${SYNTH_GH} (#11)`);

  // PR #12 (merge commit with body title, security path & SSOT ABN-S2)
  g(repo, "checkout", "-q", "-b", "pr-12");
  schreibe(repo, "werkzeug/sicherheit/regel.mjs", "export const r = 1;\n");
  g(repo, "add", "-A");
  g(repo, "commit", "-q", "-m", "Sicherheitsregel");
  g(repo, "checkout", "-q", "main");
  g(repo, "merge", "-q", "--no-ff", "pr-12", "-m", "Merge pull request #12 from org/pr-12\n\nfix(security): Regelprüfung härten");
  g(repo, "branch", "-q", "-D", "pr-12");

  // PR #13 (migration start write source W-2 + server.mjs + deploy)
  schreibe(repo, "server/lib/schreibhalt.mjs", "export const w2 = 1;\n");
  schreibe(repo, "server.mjs", "export const start = 1;\n");
  schreibe(repo, "deploy/compose.yml", "services: {}\n");
  g(repo, "add", "-A");
  g(repo, "commit", "-q", "-m", "chore: Startpfad und Compose anpassen (PR #13)");

  // Direct commit without PR number + updated metadata
  schreibe(repo, "docs/acc45/RELEASE-SCHALTER.json", KOPF_SCHALTER);
  schreibe(repo, "docs/acc45/RELEASE-UNFERTIG.json", KOPF_UNFERTIG);
  schreibe(repo, "docs/acc45/work-packages.json", SSOT);
  schreibe(repo, "deploy/FREIGEGEBENE-IMAGES.md", `# Liste\n\n${zeile(basis, "aktiv")}\n`);
  g(repo, "add", "-A");
  g(repo, "commit", "-q", "-m", `Direkter Commit ohne PR\u001b[31m ${SYNTH_PW}`);
  schnitt = g(repo, "rev-parse", "HEAD");

  // Diverged commit (not descendant of basis)
  g(repo, "checkout", "-q", "--orphan", "seitenlinie");
  g(repo, "rm", "-rf", "-q", ".");
  schreibe(repo, "anderer.txt", "fremd\n");
  g(repo, "add", "-A");
  g(repo, "commit", "-q", "-m", "Fremde Linie");
  seitenCommit = g(repo, "rev-parse", "HEAD");
  g(repo, "checkout", "-q", "main");

  // Repo without optional switch/unfertig files
  ohneSchalterRepo = path.join(tmp, "ohne-schalter");
  mkdirSync(ohneSchalterRepo);
  g(ohneSchalterRepo, "init", "-q", "-b", "main");
  schreibe(ohneSchalterRepo, "README.md", "start\n");
  g(ohneSchalterRepo, "add", "-A");
  g(ohneSchalterRepo, "commit", "-q", "-m", "Start");
  ohneSchalterBasis = g(ohneSchalterRepo, "rev-parse", "HEAD");
  schreibe(ohneSchalterRepo, "docs/info.md", "info\n");
  schreibe(ohneSchalterRepo, "docs/acc45/work-packages.json", { pakete: [] });
  g(ohneSchalterRepo, "add", "-A");
  g(ohneSchalterRepo, "commit", "-q", "-m", "docs: Hinweis (#21)");
  ohneSchalterKopf = g(ohneSchalterRepo, "rev-parse", "HEAD");

  // Repo without SSOT
  ohneSsotRepo = path.join(tmp, "ohne-ssot");
  mkdirSync(ohneSsotRepo);
  g(ohneSsotRepo, "init", "-q", "-b", "main");
  schreibe(ohneSsotRepo, "README.md", "start\n");
  g(ohneSsotRepo, "add", "-A");
  g(ohneSsotRepo, "commit", "-q", "-m", "Start");
  ohneSsotBasis = g(ohneSsotRepo, "rev-parse", "HEAD");
  schreibe(ohneSsotRepo, "docs/a.md", "a\n");
  g(ohneSsotRepo, "add", "-A");
  g(ohneSsotRepo, "commit", "-q", "-m", "docs: A (#30)");
  ohneSsotKopf = g(ohneSsotRepo, "rev-parse", "HEAD");
}, 60_000);

afterAll(() => {
  rmSync(tmp, { recursive: true, force: true });
});

describe("release-notes: Allowlist und Maskierung", () => {
  it("erlaubt nur lesende git-Unterbefehle ohne Dateiausgabe oder Fremdprogramm", () => {
    expect(aufrufErlaubt("git", ["log", "-z", "a..b"])).toBeNull();
    expect(aufrufErlaubt("git", ["diff", "--name-only", "-z", "a", "b"])).toBeNull();
    expect(aufrufErlaubt("git", ["diff-tree", "--no-commit-id", "--name-only", "-r", "-z", "a"])).toBeNull();
    for (const [cmd, args] of [
      ["gh", ["pr", "list"]],
      ["curl", ["https://example.invalid"]],
      ["git", ["push", "origin", "main"]],
      ["git", ["branch", "release/rc-x"]],
      ["git", ["commit", "-m", "x"]],
      ["git", ["fetch", "origin"]],
      ["git", ["log", "--output=/tmp/x"]],
      ["git", ["diff", "--ext-diff"]],
      ["git", ["-c", "core.pager=cat", "log"]],
      ["git", ["show", "--git-dir=/tmp"]],
      ["git", ["diff", "--no-index", "a", "b"]],
    ]) {
      expect(aufrufErlaubt(cmd, args), `${cmd} ${args.join(" ")}`).not.toBeNull();
    }
  });

  it("maskiert Geheimnismuster, aber lässt normale Commit-Titel unverändert", () => {
    expect(geheimnisMaskieren(`Token ${SYNTH_GH} geleakt`)).not.toContain(SYNTH_GH);
    expect(geheimnisMaskieren(`Konfig ${SYNTH_PW} aktiv`)).not.toContain("k9mQ2xL8pR4vW7nB");
    expect(geheimnisMaskieren("fix(auth): token: expired session")).toBe("fix(auth): token: expired session");
    const digest = "sha256:" + "a".repeat(64);
    expect(geheimnisMaskieren(`Digest ${digest}`)).toContain(digest);
  });
});

describe("release-notes: Pfadklassen und Gruppierung", () => {
  it("gruppiert deterministisch nach Sicherheit, Migration, Präfix und Pfadklasse", () => {
    expect(prGruppeBestimmen({
      titel: "fix(security): CSRF-Schutz",
      pfade: ["src/a.js"],
      pfadklassen: { app: 1 },
    }).gruppe).toBe("sicherheit");

    expect(prGruppeBestimmen({
      titel: "Anpassung",
      pfade: ["src/a.js"],
      pfadklassen: { app: 1 },
      ssotPakete: [{ id: "ABN-S2" }],
    }).gruppe).toBe("sicherheit");

    expect(prGruppeBestimmen({
      titel: "chore: Schema",
      pfade: ["server/lib/schreibhalt.mjs"],
      pfadklassen: { server: 1 },
      migrationenBetroffen: ["W-2"],
    }).gruppe).toBe("migrationen-und-betrieb");

    expect(prGruppeBestimmen({
      titel: "feat(planer): Neu",
      pfade: ["src/a.js"],
      pfadklassen: { app: 1 },
    }).gruppe).toBe("funktionen");

    expect(prGruppeBestimmen({
      titel: "fix: Korrektur",
      pfade: ["server/a.mjs"],
      pfadklassen: { server: 1 },
    }).gruppe).toBe("fehlerbehebungen");

    expect(prGruppeBestimmen({
      titel: "Umbau",
      pfade: ["server/a.mjs", "server/b.mjs", "src/c.js"],
      pfadklassen: { server: 2, app: 1 },
    }).gruppe).toBe("server-und-kern");

    expect(prGruppeBestimmen({
      titel: "Umbau",
      pfade: ["pruefungen/a.test.js", "werkzeug/b.mjs"],
      pfadklassen: { pruefungen: 1, werkzeug: 1 },
    }).gruppe).toBe("tests-und-werkzeuge");

    expect(prGruppeBestimmen({
      titel: "Texte",
      pfade: ["docs/a.md", "website/index.html"],
      pfadklassen: { docs: 1, "website-marketing": 1 },
    }).gruppe).toBe("dokumentation");

    expect(prGruppeBestimmen({
      titel: "Ohne Dateien",
      pfade: [],
      pfadklassen: {},
    }).gruppe).toBe("sonstiges");
  });
});

describe("release-notes: Fixture-Lauf (Vollständigkeit, Determinismus, Nur-Lesen)", () => {
  it("erfasst alle PRs vollständig samt Gruppen, Schaltern, Migrationen und bekannten Grenzen", () => {
    const e = releaseNotesErzeugen({ wurzel: repo, kandidat: schnitt, basis, releaseId: ID });
    expect(e.status).toBe("erzeugt");
    expect(e.freigabeBereit).toBe(false);
    expect(e.basisCommit).toBe(basis);
    expect(e.kandidatCommit).toBe(schnitt);
    expect(e.basisListenstatus).toBe("aktiv");

    expect(e.vollstaendigkeit.vollstaendig).toBe(true);
    expect(e.vollstaendigkeit.erwartetePrs).toBe(4);
    expect(e.vollstaendigkeit.erfasstePrs).toBe(4);
    expect(e.vollstaendigkeit.gruppiertePrs).toBe(4);
    expect(e.vollstaendigkeit.fehlendePrs).toEqual([]);
    expect(e.vollstaendigkeit.doppeltePrs).toEqual([]);
    expect(e.prs.map((p) => p.pr)).toEqual([10, 11, 12, 13]);

    const pr10 = e.prs.find((p) => p.pr === 10);
    expect(pr10.titel).toBe("feat(planer): Planvorschlag ergänzen");
    expect(pr10.titelQuelle).toBe("squash-betreff");
    expect(pr10.gruppe).toBe("funktionen");
    expect(pr10.ssotPakete.map((s) => s.id)).toEqual(["WP-10"]);
    expect(pr10.schalterBetroffen).toContain("CENTRIC_NEU");

    const pr11 = e.prs.find((p) => p.pr === 11);
    expect(pr11.gruppe).toBe("fehlerbehebungen");
    expect(pr11.titel).not.toContain(SYNTH_GH);
    expect(pr11.titel).toContain("[ENTFERNT]");

    const pr12 = e.prs.find((p) => p.pr === 12);
    expect(pr12.titel).toBe("fix(security): Regelprüfung härten");
    expect(pr12.titelQuelle).toBe("merge-text");
    expect(pr12.gruppe).toBe("sicherheit");
    expect(pr12.ssotPakete.map((s) => s.id)).toEqual(["ABN-S2"]);

    const pr13 = e.prs.find((p) => p.pr === 13);
    expect(pr13.gruppe).toBe("migrationen-und-betrieb");
    expect(pr13.migrationenBetroffen).toEqual(["STARTBLOCK", "W-2"]);

    expect(e.commitsOhnePr).toHaveLength(1);
    expect(e.commitsOhnePr[0].betreff).not.toContain("\u001b");
    expect(e.commitsOhnePr[0].betreff).not.toContain("k9mQ2xL8pR4vW7nB");

    expect(e.schalter.vergleichMoeglich).toBe(true);
    expect(e.schalter.neu).toEqual([{ name: "CENTRIC_NEU", klasse: "schalter-aus" }]);
    expect(e.schalter.entfernt).toEqual([{ name: "CENTRIC_WEG", klasse: "konfiguration" }]);
    expect(e.schalter.klasseGeaendert).toEqual([{ name: "CENTRIC_WECHSEL", vorher: "schalter-aus", nachher: "standard-an" }]);
    expect(e.schalter.unfertigNeu).toEqual(["neu-f"]);
    expect(e.schalter.unfertigEntfernt).toEqual([]);

    expect(e.migrationen.startblockBetroffen).toBe(true);
    expect(e.migrationen.startschreibvorgaenge.map((s) => s.id)).toEqual(["W-2"]);
    expect(e.migrationen.deployVorlagenGeaendert).toContain("deploy/compose.yml");

    expect(e.bekannteGrenzen.g8Vorschau.ergebnis).toBe("NO-GO");
    expect(e.bekannteGrenzen.g8Vorschau.gruende.join(" ")).toContain("WP-20");
    expect(e.bekannteGrenzen.g9Vorschau.ergebnis).toBe("NO-GO");
    expect(e.bekannteGrenzen.g9Vorschau.gruende.join(" ")).toContain("F-9");
    expect(e.bekannteGrenzen.prsOhneSsotZuordnung).toEqual([11]);

    expect(e.markdown).toContain(`# Release-Notes ${ID}`);
    expect(e.markdown).toContain("## Übersicht nach Pfadklassen");
    expect(e.markdown).toContain("## Änderungen nach Gruppen");
    expect(e.markdown).toContain("## Schalter");
    expect(e.markdown).toContain("## Migrationen & Startschreibvorgänge");
    expect(e.markdown).toContain("## Bekannte Grenzen");
    expect(e.markdown).not.toContain(SYNTH_GH);
    expect(e.markdown).not.toContain("k9mQ2xL8pR4vW7nB");
  });

  it("ist byte-gleich über zwei Läufe und führt ausschließlich lesende git-Befehle aus", () => {
    const vorher = { refs: g(repo, "for-each-ref"), status: g(repo, "status", "--porcelain"), kopf: g(repo, "rev-parse", "HEAD") };
    const orig = lauf.exec;
    const aufrufe = [];
    const spy = vi.spyOn(lauf, "exec").mockImplementation((cmd, args, opt) => {
      aufrufe.push([cmd, args]);
      expect(aufrufErlaubt(cmd, args)).toBeNull();
      return orig(cmd, args, opt);
    });
    let r1;
    let r2;
    try {
      r1 = releaseNotesErzeugen({ wurzel: repo, kandidat: schnitt, basis, releaseId: ID });
      r2 = releaseNotesErzeugen({ wurzel: repo, kandidat: schnitt, basis, releaseId: ID });
    } finally {
      spy.mockRestore();
    }
    expect(aufrufe.length).toBeGreaterThan(5);
    expect(JSON.stringify(r1)).toBe(JSON.stringify(r2));
    expect(r1.markdown).toBe(r2.markdown);
    expect({ refs: g(repo, "for-each-ref"), status: g(repo, "status", "--porcelain"), kopf: g(repo, "rev-parse", "HEAD") }).toEqual(vorher);
  });

  it("übernimmt optionale lokale PR-Titel-Datei deterministisch", () => {
    const f = path.join(tmp, "pr-titel.json");
    writeFileSync(f, JSON.stringify({ "#13": "chore(deploy): Compose und Startpfad", 11: { titel: "fix(ui): Ansicht korrigiert" } }));
    const stdout = [];
    const logSpy = vi.spyOn(console, "log").mockImplementation((s) => stdout.push(s));
    let code;
    try {
      code = main(["--wurzel", repo, "--basis", basis, "--kandidat", schnitt, "--release-id", ID, "--pr-titel", f]);
    } finally {
      logSpy.mockRestore();
    }
    expect(code).toBe(0);
    const j = JSON.parse(stdout.join(""));
    expect(j.prs.find((p) => p.pr === 13).titel).toBe("chore(deploy): Compose und Startpfad");
    expect(j.prs.find((p) => p.pr === 13).titelQuelle).toBe("eingabe-datei");
    expect(j.prs.find((p) => p.pr === 11).titel).toBe("fix(ui): Ansicht korrigiert");
  });

  it("meldet fehlende optionale Schalter-/Unfertig-Dateien ehrlich ohne Halluzination", () => {
    const e = releaseNotesErzeugen({ wurzel: ohneSchalterRepo, kandidat: ohneSchalterKopf, basis: ohneSchalterBasis, releaseId: ID });
    expect(e.status).toBe("erzeugt");
    expect(e.schalter.vergleichMoeglich).toBe(false);
    expect(e.schalter.kandidatUnfertigDateiGelesen).toBe(false);
    expect(e.basisListenstatus).toBe("datei-fehlt");
    expect(e.markdown).toContain("Schalter-Delta nicht vergleichbar");
    expect(e.markdown).toContain("RELEASE-UNFERTIG.json im Kandidaten nicht vorhanden");
  });
});

describe("release-notes: Negativfälle und Fail-Closed", () => {
  it("liefert nicht-bewertbar (Exit 1) bei leerem Bereich, fehlendem Vorfahren, fehlender SSOT oder flachem Klon", () => {
    expect(releaseNotesErzeugen({ wurzel: repo, kandidat: basis, basis, releaseId: ID }).status).toBe("nicht-bewertbar");
    expect(releaseNotesErzeugen({ wurzel: repo, kandidat: seitenCommit, basis, releaseId: ID }).status).toBe("nicht-bewertbar");
    expect(releaseNotesErzeugen({ wurzel: ohneSsotRepo, kandidat: ohneSsotKopf, basis: ohneSsotBasis, releaseId: ID }).status).toBe("nicht-bewertbar");

    const orig = lauf.exec;
    const spy = vi.spyOn(lauf, "exec").mockImplementation((cmd, args, opt) => {
      if (cmd === "git" && args[0] === "rev-parse" && args[1] === "--is-shallow-repository") return "true\n";
      return orig(cmd, args, opt);
    });
    let shallowErg;
    try {
      shallowErg = releaseNotesErzeugen({ wurzel: repo, kandidat: schnitt, basis, releaseId: ID });
    } finally {
      spy.mockRestore();
    }
    expect(shallowErg.status).toBe("nicht-bewertbar");
    expect(shallowErg.fehler.join(" ")).toContain("Flacher");
  });

  it("liefert Exit 2 bei ungültigen CLI-Optionen oder fehlerhafter --pr-titel-Datei", () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const badTitel = path.join(tmp, "bad-titel.json");
    writeFileSync(badTitel, JSON.stringify({ abc: "ungültig" }));
    try {
      expect(main([])).toBe(2);
      expect(main(["--wurzel", repo, "--basis", basis, "--kandidat", schnitt, "--release-id", "UNGUELTIG"])).toBe(2);
      expect(main(["--wurzel", repo, "--basis", basis, "--kandidat", schnitt, "--release-id", ID, "--format", "xml"])).toBe(2);
      expect(main(["--wurzel", repo, "--basis", basis, "--kandidat", schnitt, "--release-id", ID, "--unbekannt"])).toBe(2);
      expect(main(["--wurzel", repo, "--basis", basis, "--kandidat", schnitt, "--release-id", ID, "--pr-titel", badTitel])).toBe(2);
      expect(main(["--wurzel", repo, "--basis", "gibt-es-nicht", "--kandidat", schnitt, "--release-id", ID])).toBe(2);
    } finally {
      errSpy.mockRestore();
    }
  });
});
