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
  releaseStandErzeugen,
  tiefBereinigen,
} from "../werkzeug/release-stand.mjs";

const D_AKTIV = "sha256:" + "c".repeat(64);
const D_VORHER = "sha256:" + "d".repeat(64);
const D_GESPERRT = "sha256:" + "e".repeat(64);
const ENV = {
  ...process.env,
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.invalid",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.invalid",
  GIT_AUTHOR_DATE: "2026-12-10T10:00:00Z",
  GIT_COMMITTER_DATE: "2026-12-10T10:00:00Z",
};
const g = (cwd, ...args) => execFileSync("git", args, { cwd, env: ENV, encoding: "utf8" }).trim();
const schreibe = (w, rel, inhalt) => {
  mkdirSync(path.join(w, rel, ".."), { recursive: true });
  writeFileSync(path.join(w, rel), typeof inhalt === "string" ? inhalt : JSON.stringify(inhalt, null, 2));
};
const zeile = (digest, commit, datum, status, grund) =>
  `| \`${digest}\` | \`${commit}\` | ${datum} | docs/bericht.md | ${status} | ${grund} |`;

const SYNTH_GH = ["ghp", "_"].join("") + "Y".repeat(36);
const SYNTH_PW = ["geheimes", "-", "wort", "-", "123456"].join("");

const SSOT_MIT_BLOCKERN = {
  pakete: [
    {
      id: "WP-1",
      prio: "P2",
      status: "IN_PROGRESS",
      strang: "acc45",
      pr: [],
      stufen: {
        implementiert: { wert: true, beleg: "b1" },
        integriert: { wert: false, beleg: null },
        stagingGeprueft: { wert: false, beleg: null },
        produktiv: { wert: false, beleg: null },
        fachlichFreigegeben: { wert: false, beleg: null },
      },
    },
    {
      id: "WP-2",
      prio: "P2",
      status: "INTEGRATED",
      strang: "acc45",
      pr: ["#40"],
      stufen: {
        implementiert: { wert: true, beleg: "b2" },
        integriert: { wert: true, beleg: "b2" },
        stagingGeprueft: { wert: false, beleg: null },
        produktiv: { wert: false, beleg: null },
        fachlichFreigegeben: { wert: false, beleg: null },
      },
    },
    {
      id: "WP-3",
      prio: "P2",
      status: "INTEGRATED",
      strang: "acc45",
      pr: [],
      stufen: {
        implementiert: { wert: true, beleg: "b3" },
        integriert: { wert: true, beleg: "b3" },
        stagingGeprueft: { wert: true, beleg: "s3" },
        produktiv: { wert: false, beleg: null },
        fachlichFreigegeben: { wert: false, beleg: null },
      },
    },
    {
      id: "WP-4",
      prio: "P2",
      status: "DONE",
      strang: "acc45",
      pr: [],
      stufen: {
        implementiert: { wert: true, beleg: "b4" },
        integriert: { wert: true, beleg: "b4" },
        stagingGeprueft: { wert: true, beleg: "s4" },
        produktiv: { wert: true, beleg: "p4" },
        fachlichFreigegeben: { wert: false, beleg: null },
      },
    },
    {
      id: "WP-5",
      prio: "P2",
      status: "VERIFIED",
      strang: "acc45",
      pr: [],
      stufen: {
        implementiert: { wert: true, beleg: "b5" },
        integriert: { wert: true, beleg: "b5" },
        stagingGeprueft: { wert: true, beleg: "s5" },
        produktiv: { wert: true, beleg: "p5" },
        fachlichFreigegeben: { wert: true, beleg: "f5" },
      },
    },
    { id: "WP-9", prio: "P1", status: "REVIEW", strang: "acc45", pr: ["#40"], titel: "Offenes P1-Paket" },
    { id: "F-1", prio: "P1", status: "BLOCKED", strang: "folge", pr: [], titel: "Offener P1-Befund" },
  ],
};

let tmp;
let repo;
let basis;
let kandidatCommit;
let intCommit;
let ohneAktivRepo;
let multiRcRepo;
let kaputtRepo;
let sauberRepo;
let sauberBasis;
let sauberKopf;
let stagingDatei;
let deployDatei;
let gatesDatei;

beforeAll(() => {
  tmp = mkdtempSync(path.join(tmpdir(), "rst9-"));

  // Haupt-Fixture mit aktiv, vorherig, gesperrt, RC-Zweig, Delta und Blockern
  repo = path.join(tmp, "repo");
  mkdirSync(repo);
  g(repo, "init", "-q", "-b", "integration/release-v4");
  schreibe(repo, "README.md", "basis\n");
  g(repo, "add", "-A");
  g(repo, "commit", "-q", "-m", "Basis");
  basis = g(repo, "rev-parse", "HEAD");

  schreibe(repo, "server/lib/schreibhalt.mjs", "export const w2 = 1;\n");
  schreibe(repo, "deploy/FREIGEGEBENE-IMAGES.md", [
    "# Liste",
    "",
    zeile(D_AKTIV, basis, "2026-12-01", "aktiv", "Produktion"),
    zeile(D_VORHER, basis, "2026-11-20", "vorherig", "Rücksprung"),
    zeile(D_GESPERRT, "1".repeat(40), "2026-10-01", "gesperrt", "Alt"),
    "",
  ].join("\n"));
  schreibe(repo, "docs/acc45/work-packages.json", SSOT_MIT_BLOCKERN);
  g(repo, "add", "-A");
  g(repo, "commit", "-q", "-m", "feat(kern): Änderung (#40)");
  kandidatCommit = g(repo, "rev-parse", "HEAD");
  g(repo, "branch", "release/rc-v4-r1", kandidatCommit);

  schreibe(repo, "src/app.js", "export const a = 1;\n");
  g(repo, "add", "-A");
  g(repo, "commit", "-q", "-m", "fix(ui): Nachzug (#41)");
  intCommit = g(repo, "rev-parse", "HEAD");

  // Optionale JSON-Eingaben mit absichtlich eingestreuten Geheimnissen
  stagingDatei = path.join(tmp, "staging.json");
  writeFileSync(stagingDatei, JSON.stringify({
    ergebnis: "bestanden",
    digest: D_AKTIV,
    zeitpunkt: "2026-12-18T12:00:00Z",
    apiToken: SYNTH_PW,
    notiz: `Prüfprotokoll mit ${SYNTH_GH} und https://user:secretpass@example.invalid/hook`,
  }));

  deployDatei = path.join(tmp, "deployment.json");
  writeFileSync(deployDatei, JSON.stringify({
    ergebnis: "erfolgreich",
    datum: "2026-12-01",
    password: SYNTH_PW,
    CENTRIC_PFEFFER: SYNTH_PW,
  }));

  gatesDatei = path.join(tmp, "gates.json");
  writeFileSync(gatesDatei, JSON.stringify({
    gates: [
      { id: "G1", ergebnis: "NO-GO", gruende: [`CI-Token fehlt (${SYNTH_GH})`] },
      { id: "G2", ergebnis: "GO", gruende: [] },
    ],
    privateKey: "nicht-ausgeben",
  }));

  // Repo ohne aktiven Eintrag (entspricht realem Zustand ohne aktiv)
  ohneAktivRepo = path.join(tmp, "ohne-aktiv");
  mkdirSync(ohneAktivRepo);
  g(ohneAktivRepo, "init", "-q", "-b", "main");
  schreibe(ohneAktivRepo, "deploy/FREIGEGEBENE-IMAGES.md", [
    "# Liste",
    "",
    zeile(D_GESPERRT, "2".repeat(40), "2026-10-01", "gesperrt", "Alt"),
    "",
  ].join("\n"));
  schreibe(ohneAktivRepo, "docs/acc45/work-packages.json", { pakete: [] });
  g(ohneAktivRepo, "add", "-A");
  g(ohneAktivRepo, "commit", "-q", "-m", "Ohne aktiv");

  // Repo mit mehreren RC-Zweigen (mehrdeutig)
  multiRcRepo = path.join(tmp, "multi-rc");
  mkdirSync(multiRcRepo);
  g(multiRcRepo, "init", "-q", "-b", "main");
  schreibe(multiRcRepo, "README.md", "start\n");
  g(multiRcRepo, "add", "-A");
  g(multiRcRepo, "commit", "-q", "-m", "Start");
  const mBasis = g(multiRcRepo, "rev-parse", "HEAD");
  schreibe(multiRcRepo, "deploy/FREIGEGEBENE-IMAGES.md", `# Liste\n\n${zeile(D_AKTIV, mBasis, "2026-12-01", "aktiv", "Aktiv")}\n`);
  schreibe(multiRcRepo, "docs/acc45/work-packages.json", { pakete: [] });
  g(multiRcRepo, "add", "-A");
  g(multiRcRepo, "commit", "-q", "-m", "Stand");
  g(multiRcRepo, "branch", "release/rc-v4-a");
  g(multiRcRepo, "branch", "release/rc-v4-b");

  // Kaputte Freigabeliste
  kaputtRepo = path.join(tmp, "kaputt");
  mkdirSync(kaputtRepo);
  g(kaputtRepo, "init", "-q", "-b", "main");
  schreibe(kaputtRepo, "deploy/FREIGEGEBENE-IMAGES.md", "| `sha256:kaputt` | nicht-hex |\n");
  schreibe(kaputtRepo, "docs/acc45/work-packages.json", { pakete: [] });
  g(kaputtRepo, "add", "-A");
  g(kaputtRepo, "commit", "-q", "-m", "Kaputt");

  // Sauberes Repo ohne Blocker (sowohl kein-delta als auch delta-ohne-g8-g9-blocker)
  sauberRepo = path.join(tmp, "sauber");
  mkdirSync(sauberRepo);
  g(sauberRepo, "init", "-q", "-b", "main");
  schreibe(sauberRepo, "README.md", "s\n");
  g(sauberRepo, "add", "-A");
  g(sauberRepo, "commit", "-q", "-m", "Basis");
  sauberBasis = g(sauberRepo, "rev-parse", "HEAD");
  schreibe(sauberRepo, "deploy/FREIGEGEBENE-IMAGES.md", `# Liste\n\n${zeile(D_AKTIV, sauberBasis, "2026-12-01", "aktiv", "Aktiv")}\n`);
  schreibe(sauberRepo, "docs/acc45/work-packages.json", { pakete: [] });
  g(sauberRepo, "add", "-A");
  g(sauberRepo, "commit", "-q", "-m", "feat: Saubere Änderung (#55)");
  sauberKopf = g(sauberRepo, "rev-parse", "HEAD");
}, 60_000);

afterAll(() => {
  rmSync(tmp, { recursive: true, force: true });
});

describe("release-stand: Allowlist und Secret-Schutz", () => {
  it("lässt ausschließlich lesende git-Befehle zu", () => {
    expect(aufrufErlaubt("git", ["for-each-ref", "refs/heads/release/rc-*"])).toBeNull();
    expect(aufrufErlaubt("git", ["ls-tree", "--name-only", "HEAD", "docs/acc45/releases/"])).toBeNull();
    for (const [cmd, args] of [
      ["git", ["branch", "neu"]],
      ["git", ["push", "origin", "main"]],
      ["git", ["checkout", "main"]],
      ["git", ["fetch"]],
      ["git", ["show", "--output=/tmp/x"]],
      ["git", ["-c", "x=y", "log"]],
      ["gh", ["pr", "list"]],
    ]) {
      expect(aufrufErlaubt(cmd, args), `${cmd} ${args.join(" ")}`).not.toBeNull();
    }
  });

  it("entfernt geheime Schlüssel und maskiert Geheimnismuster in verschachtelten Objekten", () => {
    const bereinigt = tiefBereinigen({
      ok: "wert",
      apiToken: SYNTH_PW,
      nested: { password: "x", text: `hier ${SYNTH_GH} und https://a:b123456@example.invalid` },
    });
    expect(bereinigt.ok).toBe("wert");
    expect(bereinigt.apiToken).toBe("[ENTFERNT]");
    expect(bereinigt.nested.password).toBe("[ENTFERNT]");
    expect(bereinigt.nested.text).not.toContain(SYNTH_GH);
    expect(bereinigt.nested.text).not.toContain("b123456");
    expect(geheimnisMaskieren("fix(auth): token: expired session")).toBe("fix(auth): token: expired session");
  });
});

describe("release-stand: Fixture-Bericht (Pflichtfelder, Stufen, Secrets, Determinismus)", () => {
  it("füllt alle Pflichtfelder, trennt die fünf Stufen strikt und leakt keine Secrets", () => {
    const e = releaseStandErzeugen({
      wurzel: repo,
      stagingStandDatei: stagingDatei,
      letztesDeploymentDatei: deployDatei,
      gatesDatei,
      jetzt: "2026-12-20T12:00:00Z",
    });
    expect(e.status).toBe("erstellt");
    expect(e.freigabeBereit).toBe(false);
    expect(e.erstelltAm).toBe("2026-12-20T12:00:00Z");

    expect(e.integrationsCommit.commit).toBe(intCommit);
    expect(e.integrationsCommit.zweig).toBe("integration/release-v4");

    expect(e.kandidat.status).toBe("gefunden");
    expect(e.kandidat.zweig).toBe("release/rc-v4-r1");
    expect(e.kandidat.commit).toBe(kandidatCommit);
    expect(e.kandidat.istVorfahrVonIntegration).toBe(true);
    expect(e.kandidat.abstandZuIntegration).toEqual({ commitsHinterIntegration: 1, commitsVorIntegration: 0 });
    expect(e.kandidat.alterTage).toBe(10.1);

    expect(e.stagingStand.status).toBe("bekannt");
    expect(e.stagingStand.alterTage).toBe(2);
    expect(e.stagingStand.daten.apiToken).toBe("[ENTFERNT]");

    expect(e.produktionsStand.status).toBe("aktiv");
    expect(e.produktionsStand.aktiv.commit).toBe(basis);
    expect(e.produktionsStand.vorherig.commit).toBe(basis);
    expect(e.produktionsStand.gesperrtAnzahl).toBe(1);

    expect(e.seitLetztemReleaseIntegrierteAenderungen.status).toBe("ermittelt");
    expect(e.seitLetztemReleaseIntegrierteAenderungen.commitsGesamt).toBe(2);
    expect(e.seitLetztemReleaseIntegrierteAenderungen.prs).toEqual([40, 41]);
    expect(e.seitLetztemReleaseIntegrierteAenderungen.startschreibvorgaengeBetroffen).toEqual(["W-2"]);

    expect(e.naechstesFreigabefaehigesInkrement.status).toBe("delta-mit-blockern");
    expect(e.naechstesFreigabefaehigesInkrement.freigabeUrteil).toBe(false);

    expect(e.releaseBlockaden.some((b) => b.id === "G8-BLOCKER")).toBe(true);
    expect(e.releaseBlockaden.some((b) => b.id === "G9-BEFUND")).toBe(true);
    expect(e.releaseBlockaden.some((b) => b.id === "G1")).toBe(true);
    expect(e.betreiberhandlungen.length).toBeGreaterThan(0);

    expect(e.prognoseNaechsterRelease.status).toBe("blockiert");
    expect(e.prognoseNaechsterRelease.geschaetztesDatum).toBeNull();
    expect(e.ergebnisLetztesDeployment.status).toBe("bekannt");
    expect(e.ergebnisLetztesDeployment.ergebnis).toBe("erfolgreich");

    // Stufen strikt getrennt: 5 -> 4 -> 3 -> 2 -> 1
    expect(e.stufen.entwickelt.implementiertTrue).toBe(5);
    expect(e.stufen.integriert.integriertTrue).toBe(4);
    expect(e.stufen.staging.anzahlPaketeStagingGeprueft).toBe(3);
    expect(e.stufen.produktiv.anzahlPaketeProduktiv).toBe(2);
    expect(e.stufen.fachlichFreigegeben.anzahlPaketeFachlichFreigegeben).toBe(1);

    const jsonText = JSON.stringify(e);
    for (const geheim of [SYNTH_GH, SYNTH_PW, "secretpass", "nicht-ausgeben"]) {
      expect(jsonText).not.toContain(geheim);
      expect(e.markdown).not.toContain(geheim);
    }
    expect(e.markdown).toContain("# Release-Stand-Bericht");
    expect(e.markdown).toContain("## Getrennte Stufen");
    expect(e.markdown).toContain("## Release-Blockaden");
    expect(e.markdown).toContain("## Betreiberhandlungen");
  });

  it("ist ohne --jetzt deterministisch byte-gleich und verändert das Repository nie", () => {
    const vorher = { refs: g(repo, "for-each-ref"), status: g(repo, "status", "--porcelain"), kopf: g(repo, "rev-parse", "HEAD") };
    const orig = lauf.exec;
    const spy = vi.spyOn(lauf, "exec").mockImplementation((cmd, args, opt) => {
      expect(aufrufErlaubt(cmd, args)).toBeNull();
      return orig(cmd, args, opt);
    });
    let r1;
    let r2;
    try {
      r1 = releaseStandErzeugen({ wurzel: repo });
      r2 = releaseStandErzeugen({ wurzel: repo });
    } finally {
      spy.mockRestore();
    }
    expect(r1.erstelltAm).toBeNull();
    expect(r1.kandidat.alterTage).toBeNull();
    expect(r1.stagingStand.status).toBe("nicht-vorhanden");
    expect(r1.ergebnisLetztesDeployment.status).toBe("unbekannt");
    expect(JSON.stringify(r1)).toBe(JSON.stringify(r2));
    expect(r1.markdown).toBe(r2.markdown);
    expect({ refs: g(repo, "for-each-ref"), status: g(repo, "status", "--porcelain"), kopf: g(repo, "rev-parse", "HEAD") }).toEqual(vorher);
  });

  it("behandelt fehlenden aktiv-Eintrag, mehrere RC-Zweige und blockerfreies Delta ehrlich", () => {
    const ohneAktiv = releaseStandErzeugen({ wurzel: ohneAktivRepo });
    expect(ohneAktiv.status).toBe("erstellt");
    expect(ohneAktiv.produktionsStand.status).toBe("kein-aktiver-eintrag");
    expect(ohneAktiv.seitLetztemReleaseIntegrierteAenderungen.status).toBe("nicht-ermittelbar");
    expect(ohneAktiv.releaseBlockaden.some((b) => b.id === "FREIGABELISTE-OHNE-AKTIV")).toBe(true);
    expect(ohneAktiv.prognoseNaechsterRelease.geschaetztesDatum).toBeNull();

    const multi = releaseStandErzeugen({ wurzel: multiRcRepo });
    expect(multi.kandidat.status).toBe("mehrdeutig");
    expect(multi.kandidat.kandidatenGefunden).toEqual(["release/rc-v4-a", "release/rc-v4-b"]);

    const sauberDelta = releaseStandErzeugen({ wurzel: sauberRepo });
    expect(sauberDelta.naechstesFreigabefaehigesInkrement.status).toBe("delta-ohne-g8-g9-blocker");
    expect(sauberDelta.naechstesFreigabefaehigesInkrement.freigabeUrteil).toBe(false);
    expect(sauberDelta.prognoseNaechsterRelease.status).toBe("vorpruefung-moeglich");
    expect(sauberDelta.prognoseNaechsterRelease.geschaetztesDatum).toBeNull();

    const keinDelta = releaseStandErzeugen({ wurzel: sauberRepo, basisRef: sauberKopf, integrationRef: sauberKopf });
    expect(keinDelta.naechstesFreigabefaehigesInkrement.status).toBe("kein-delta");
  });
});

describe("release-stand: CLI, Negativfälle und Fail-Closed", () => {
  it("liefert Exit 0 mit Markdown/JSON-Ausgabe und Exit 1 bei fehlerhaften Pflicht-/Eingabedateien", () => {
    const out = [];
    const writeSpy = vi.spyOn(process.stdout, "write").mockImplementation((s) => { out.push(String(s)); return true; });
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(main(["--wurzel", repo, "--format", "markdown"])).toBe(0);
      expect(out.join("")).toContain("# Release-Stand-Bericht");
      expect(main(["--wurzel", kaputtRepo])).toBe(1);
      expect(main(["--wurzel", repo, "--staging-stand", path.join(tmp, "fehlt.json")])).toBe(1);
      expect(main(["--wurzel", repo, "--kandidat", "gibt-es-nicht"])).toBe(1);
    } finally {
      writeSpy.mockRestore();
      logSpy.mockRestore();
      errSpy.mockRestore();
    }
  });

  it("meldet Exit 1 bei flachem Klon und Exit 2 bei ungültigen Argumenten", () => {
    const orig = lauf.exec;
    const spy = vi.spyOn(lauf, "exec").mockImplementation((cmd, args, opt) => {
      if (cmd === "git" && args[0] === "rev-parse" && args[1] === "--is-shallow-repository") return "true\n";
      return orig(cmd, args, opt);
    });
    let shallowErg;
    try {
      shallowErg = releaseStandErzeugen({ wurzel: repo });
    } finally {
      spy.mockRestore();
    }
    expect(shallowErg.status).toBe("nicht-bewertbar");

    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(main(["--wurzel", repo, "--format", "html"])).toBe(2);
      expect(main(["--wurzel", repo, "--jetzt", "morgen"])).toBe(2);
      expect(main(["--wurzel", repo, "--release-id", "BAD"])).toBe(2);
      expect(main(["--wurzel", repo, "--unbekannt"])).toBe(2);
      expect(main(["--wurzel", repo, "--integration", "gibt-es-nicht"])).toBe(2);
    } finally {
      errSpy.mockRestore();
    }
  });
});
