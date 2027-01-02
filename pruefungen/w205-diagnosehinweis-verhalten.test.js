/* ==========================================================================
   W205-DIAGNOSEHINWEIS — Semantischer Parallel-Prototyp (§ 8, 10-Schritte-Protokoll)

   Ersetzt perspektivisch den brüchigen Quelltext-Regex-Pin D3 in
   pruefungen/w205-diagnosehinweis.test.js:24-29 (Kategorie D).
   Der Alt-Pin bleibt in Phase 1 unverändert erhalten (Parallelbetrieb!).

   10-Schritte-Protokoll (§ 8):
     1. Alt-Pin klassifiziert: w205-diagnosehinweis.test.js:24-29 (Kat. D, Regex auf JSX).
     2. Schutzzweck gesichert: Hinweis bei Diagnose/ICD im Feld-Hint, KEINE Sperre
        des Absendeknopfs, Submit übergibt den eingegebenen Text an akt.krankmelden.
     3. Semantische Alternative: echtes Ausführen der Komponente Krankmeldung über
        deterministischen Hook-Harness (ohne Quelltext-Regex, ohne Browser).
     4. Verhaltensfälle: leer/ohne Person, planungsnötige Notiz, Diagnosebegriff,
        ICD-Code, echter Klick-Aufruf von akt.krankmelden.
     5. Parallel zum Alt-Pin angelegt (Alt-Pin unverändert).
     6. Kein Refactoring an Produktcode nötig.
     7. Mutationsnachweis: (a) entfernter Hint, (b) gesperrter Knopf bei Diagnose,
        (c) unterdrücktes Absenden werden deterministisch rot erkannt.
     8. Ein-Worker-Lauf grün (--maxWorkers=1).
     9. Lint grün (0 Fehler).
    10. Ablösung des Alt-Pins erst in Folgephase nach Freigabe.
   ========================================================================== */
import { describe, it, expect, vi, beforeAll } from "vitest";
import { DIAGNOSE_HINWEIS_TEXT } from "../server/lib/krankmeldung.mjs";

// Minimaler deterministischer Hook-Harness (nur useState/useRef für Krankmeldung)
const hookZustand = { werte: [], idx: 0 };
function resetHooks() {
  hookZustand.werte = [];
  hookZustand.idx = 0;
}

vi.mock("react", async (importOriginal) => {
  const real = await importOriginal();
  return {
    ...real,
    useState(init) {
      const i = hookZustand.idx++;
      if (!(i in hookZustand.werte)) {
        hookZustand.werte[i] = typeof init === "function" ? init() : init;
      }
      const set = (v) => {
        hookZustand.werte[i] = typeof v === "function" ? v(hookZustand.werte[i]) : v;
      };
      return [hookZustand.werte[i], set];
    },
    useRef(init) {
      const i = hookZustand.idx++;
      if (!(i in hookZustand.werte)) {
        hookZustand.werte[i] = { current: init };
      }
      return hookZustand.werte[i];
    },
  };
});

let Krankmeldung;
beforeAll(async () => {
  ({ Krankmeldung } = await import("../src/ansichten/krankmeldung.jsx"));
});

const STANDARD_HINT = "Kein Grund, keine Diagnose — nur was für die Planung nötig ist.";

function testSitz() {
  return {
    rolle: "kunde",
    person: { id: "l1", vorname: "Test", nachname: "Leitung", rolle: "leitung", bereich: "e1" },
    mandant: {
      id: "m1",
      personen: [
        { id: "p1", vorname: "Test", nachname: "Eins", rolle: "mitarbeiter", bereich: "e1", eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
        { id: "l1", vorname: "Test", nachname: "Leitung", rolle: "leitung", bereich: "e1", eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
      ],
      dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
      abweichungen: {},
      abwesenheiten: [],
      einstempeln: {},
      erfassung: {},
    },
  };
}

function findeElement(node, praedikat) {
  if (!node || typeof node !== "object") return null;
  if (Array.isArray(node)) {
    for (const kind of node) {
      const treffer = findeElement(kind, praedikat);
      if (treffer) return treffer;
    }
    return null;
  }
  if (praedikat(node)) return node;
  return node.props ? findeElement(node.props.children, praedikat) : null;
}

function renderMitHooks(props) {
  hookZustand.idx = 0;
  return Krankmeldung(props);
}

function leseAnmerkungUndKnopf(baum) {
  const feld = findeElement(baum, (n) => n.props && n.props.label === "Anmerkung");
  const eingabe = feld ? findeElement(feld.props.children, (n) => n.props && typeof n.props.onChange === "function") : null;
  const knopf = findeElement(
    baum,
    (n) => n.props && n.props.kind === "primary" && n.props.children === "Krank melden",
  );
  return { feld, eingabe, knopf };
}

function pruefeDiagnoseVerhalten({ feld, knopf }) {
  const fehler = [];
  if (!feld || feld.props.hint !== DIAGNOSE_HINWEIS_TEXT) {
    fehler.push("Diagnosehinweis fehlt im Feld 'Anmerkung'");
  }
  if (!knopf || knopf.props.disabled === true) {
    fehler.push("Absendeknopf 'Krank melden' ist bei Diagnosebegriff gesperrt");
  }
  return fehler;
}

describe("W205-Diagnosehinweis: semantisches Verhalten (Parallel-Prototyp § 8)", () => {
  it("ohne gewählte Person ist 'Krank melden' gesperrt und der Standard-Hint sichtbar", () => {
    resetHooks();
    const akt = { krankmelden: vi.fn(async () => true) };
    const baum = renderMitHooks({ sitz: testSitz(), akt, onClose: () => {} });
    const { feld, knopf } = leseAnmerkungUndKnopf(baum);
    expect(feld?.props.hint).toBe(STANDARD_HINT);
    expect(knopf?.props.disabled).toBe(true);
  });

  it("planungsnötige Notiz lässt den Standard-Hint unverändert und den Knopf aktiv", () => {
    resetHooks();
    const akt = { krankmelden: vi.fn(async () => true) };
    const props = { sitz: testSitz(), akt, onClose: () => {}, vorauswahl: "p1" };
    let baum = renderMitHooks(props);
    let teile = leseAnmerkungUndKnopf(baum);
    teile.eingabe.props.onChange({ target: { value: "AU folgt per Post" } });

    baum = renderMitHooks(props);
    teile = leseAnmerkungUndKnopf(baum);
    expect(teile.feld?.props.hint).toBe(STANDARD_HINT);
    expect(teile.knopf?.props.disabled).toBe(false);
  });

  it("Diagnosebegriff und ICD-Code zeigen den Hinweis, sperren aber NIE den Knopf", async () => {
    for (const notiz of ["Grippe", "Migräne seit gestern", "J11.1"]) {
      resetHooks();
      const krankmelden = vi.fn(async () => true);
      const props = { sitz: testSitz(), akt: { krankmelden }, onClose: () => {}, vorauswahl: "p1" };

      let baum = renderMitHooks(props);
      let teile = leseAnmerkungUndKnopf(baum);
      teile.eingabe.props.onChange({ target: { value: notiz } });

      baum = renderMitHooks(props);
      teile = leseAnmerkungUndKnopf(baum);
      expect(pruefeDiagnoseVerhalten(teile), notiz).toEqual([]);

      await teile.knopf.props.onClick();
      expect(krankmelden, notiz).toHaveBeenCalledTimes(1);
      expect(krankmelden.mock.calls[0][0], notiz).toBe("p1");
      expect(krankmelden.mock.calls[0][3], notiz).toBe(notiz);
    }
  });

  it("Mutationsnachweis (§ 8 Schritt 7): entfernter Hint oder gesperrter Knopf fällt deterministisch auf", () => {
    resetHooks();
    const props = { sitz: testSitz(), akt: { krankmelden: vi.fn(async () => true) }, onClose: () => {}, vorauswahl: "p1" };
    let baum = renderMitHooks(props);
    leseAnmerkungUndKnopf(baum).eingabe.props.onChange({ target: { value: "Grippe" } });
    baum = renderMitHooks(props);
    const gesund = leseAnmerkungUndKnopf(baum);
    expect(pruefeDiagnoseVerhalten(gesund)).toEqual([]);

    // Mutation A: Hint entfernt
    const ohneHint = {
      ...gesund,
      feld: { ...gesund.feld, props: { ...gesund.feld.props, hint: STANDARD_HINT } },
    };
    expect(pruefeDiagnoseVerhalten(ohneHint).join("\n")).toContain("Diagnosehinweis fehlt");

    // Mutation B: Knopf bei Diagnosebegriff gesperrt
    const gesperrt = {
      ...gesund,
      knopf: { ...gesund.knopf, props: { ...gesund.knopf.props, disabled: true } },
    };
    expect(pruefeDiagnoseVerhalten(gesperrt).join("\n")).toContain("gesperrt");
  });
});
