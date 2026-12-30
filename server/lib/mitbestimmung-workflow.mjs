/* ==========================================================================
   MITBESTIMMUNG-WORKFLOW — Formales BR-/PR-/MAV-Zustimmungs- und Freigabeverfahren

   Rein, client- und serverfähig (kein node:crypto, keine Ablage, keine Uhr).
   Standardmäßig dunkel; geschaltet wird ausschließlich über die Umgebungsvariable
   process.env.CENTRIC_MITBESTIMMUNG_WORKFLOW === "true" (mitbestimmungWorkflowAktiv /
   mitbestimmungWorkflowSchalterAn). Die exportierte Konstante CENTRIC_MITBESTIMMUNG_WORKFLOW = false
   dokumentiert nur die Vorgabe und wird zur Laufzeit nicht ausgewertet.

   Statusmaschine:
     entwurf → vorgelegt → stellungnahme → (zugestimmt | mit_auflagen | abgelehnt)
     zugestimmt   → (wirksam | widerrufen)
     mit_auflagen → (wirksam | widerrufen)   (wirksam erst nach dokumentiertem Erfüllungsvermerk je Auflage!)
     abgelehnt    → (Endzustand — nie wirksam)
     wirksam      → widerrufen

   Sicherheitsinvarianten (fail-closed):
     - Keine stillschweigende Zustimmung bei Fristablauf (GENEHMIGT_DURCH_ZEITABLAUF = false).
     - Hash-Drift (snapshotHash weicht nach Vorlage ab) erzwingt einen neuen Vorgang.
     - Strikte Rollentrennung: org.edit / plan.publish dürfen niemals eine BR-/PR-/MAV-
       Zustimmung, Stellungnahme, Ablehnung oder einen Widerruf setzen.
     - Geltungsbereich: `einheit:<id>` gilt ausschließlich für dieselbe Einheit; unklarer
       oder mehrdeutiger Geltungsbereich wird fail-closed abgewiesen.
     - Hash-verkettetes append-only `verlauf[]` (SHA-256, analog regelregister.mjs).
   ========================================================================== */
import { sha256Hex } from "./monatsabschluss.mjs";

/** Gepinnte Vorgabe-Konstante (AUS); zur Laufzeit ungenutzt — aktiv schaltet nur process.env.CENTRIC_MITBESTIMMUNG_WORKFLOW === "true". */
export const CENTRIC_MITBESTIMMUNG_WORKFLOW = false;
/** Keine Genehmigungsfiktion durch Fristablauf. */
export const GENEHMIGT_DURCH_ZEITABLAUF = false;

export const WORKFLOW_STATUS = Object.freeze([
  "entwurf",
  "vorgelegt",
  "stellungnahme",
  "zugestimmt",
  "mit_auflagen",
  "abgelehnt",
  "wirksam",
  "widerrufen",
]);

export const WORKFLOW_GEGENSTAENDE = Object.freeze([
  "monatsplan",
  "regelwerk",
  "tarifvorlage",
  "branchenmodul",
  "vereinbarung",
]);

export const VERTRETUNGS_ROLLEN = Object.freeze(["betriebsrat", "personalrat", "mav"]);
const LEITUNGS_ROLLEN = Object.freeze(["leitung", "planer"]);
const LEITUNGS_RECHTE = Object.freeze([
  "org.edit",
  "plan.publish",
  "roles.assign",
  "plan.edit.all",
  "plan.edit.unit",
  "req.approve.all",
  "req.approve.unit",
  "shift.edit",
  "pattern.edit",
  "staff.edit",
  "*",
]);
const VORLAGE_RECHTE = Object.freeze(["org.edit", "plan.publish"]);
const VERTRETUNG_PFLICHT_ZIELE = Object.freeze(["stellungnahme", "zugestimmt", "mit_auflagen", "abgelehnt", "widerrufen"]);

export const WORKFLOW_UEBERGAENGE = Object.freeze({
  entwurf: Object.freeze(["vorgelegt"]),
  vorgelegt: Object.freeze(["stellungnahme"]),
  stellungnahme: Object.freeze(["zugestimmt", "mit_auflagen", "abgelehnt"]),
  zugestimmt: Object.freeze(["wirksam", "widerrufen"]),
  mit_auflagen: Object.freeze(["wirksam", "widerrufen"]),
  abgelehnt: Object.freeze([]),
  wirksam: Object.freeze(["widerrufen"]),
  widerrufen: Object.freeze([]),
});

const NULL_HASH = "0".repeat(64);
const HEX64 = /^[0-9a-f]{64}$/;
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const voll = (s) => typeof s === "string" && s.trim().length > 0;
const tagGueltig = (t) => typeof t === "string" && TAG.test(t)
  && !Number.isNaN(Date.parse(`${t}T00:00:00Z`))
  && new Date(`${t}T00:00:00Z`).toISOString().slice(0, 10) === t;

/** Kanonische Serialisierung (Schlüssel sortiert) für deterministische SHA-256-Hashes. */
function kanonisch(x) {
  if (x === undefined) return "null";
  if (x === null || typeof x !== "object") return JSON.stringify(x);
  if (Array.isArray(x)) return `[${x.map(kanonisch).join(",")}]`;
  return `{${Object.keys(x).filter((k) => x[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${kanonisch(x[k])}`).join(",")}}`;
}

/**
 * Prüft den dunklen Schalter CENTRIC_MITBESTIMMUNG_WORKFLOW (nur genau "true").
 * Sicher in Browser- und Server-Umgebung.
 * @param {Record<string, string | undefined>} [env]
 */
export function mitbestimmungWorkflowAktiv(env) {
  const quelle = env !== undefined
    ? env
    : (typeof globalThis !== "undefined" && globalThis.process && globalThis.process.env ? globalThis.process.env : undefined);
  return !!(quelle && quelle.CENTRIC_MITBESTIMMUNG_WORKFLOW === "true");
}

/** SHA-256-Prüfsumme des Gegenstand-Schnappschusses. */
export function gegenstandSnapshotHash(snapshot) {
  return sha256Hex(kanonisch(snapshot));
}

const absage = (code, grund, extra = {}) => ({ ok: false, code, grund, ...extra });

/** Normalisiert und prüft den Geltungsbereich ("ALLE" oder "einheit:<id>"). */
function parseGeltung(w) {
  if (typeof w !== "string") return null;
  const s = w.trim();
  if (s === "ALLE") return { art: "alle", einheitId: null, kanonisch: "ALLE" };
  if (s.startsWith("einheit:")) {
    const id = s.slice("einheit:".length).trim();
    if (!id || id === "ALLE" || id.includes(":")) return null;
    return { art: "einheit", einheitId: id, kanonisch: `einheit:${id}` };
  }
  return null;
}

/** Normalisiert den Geltungsbereich eines Akteurs ("ALLE", "einheit:<id>" oder reine Einheits-ID). */
function parseAkteurGeltung(w) {
  if (typeof w !== "string") return null;
  const s = w.trim();
  if (!s) return null;
  if (s === "ALLE") return { art: "alle", einheitId: null };
  if (s.startsWith("einheit:")) {
    const id = s.slice("einheit:".length).trim();
    if (!id || id === "ALLE" || id.includes(":")) return null;
    return { art: "einheit", einheitId: id };
  }
  if (s.includes(":")) return null;
  return { art: "einheit", einheitId: s };
}

/** Prüft akteur.rechte streng: undefined/null erlaubt, sonst Array aus Zeichenketten (sonst fail-closed false). */
function rechteListeOk(akteur) {
  if (!istObjekt(akteur)) return false;
  if (akteur.rechte === undefined || akteur.rechte === null) return true;
  return Array.isArray(akteur.rechte) && akteur.rechte.every((r) => typeof r === "string");
}

const normRecht = (r) => r.trim().toLowerCase();
const normRolle = (r) => (typeof r === "string" ? r.trim().toLowerCase() : "");

/** Hat der Akteur Leitungs-/Freigaberechte (org.edit / plan.publish)? */
function hatVorlageRecht(akteur) {
  if (!istObjekt(akteur) || !rechteListeOk(akteur)) return false;
  if (Array.isArray(akteur.rechte) && akteur.rechte.some((r) => VORLAGE_RECHTE.includes(normRecht(r)))) return true;
  return LEITUNGS_ROLLEN.includes(normRolle(akteur.rolle));
}

/** Darf der Akteur als Arbeitnehmer-/Mitarbeitervertretung handeln? Fail-closed bei Mischrollen/Leitungsrechten/ungültigen Rechten! */
export function istVertretungsAkteur(akteur) {
  if (!istObjekt(akteur) || !rechteListeOk(akteur)) return false;
  if (!VERTRETUNGS_ROLLEN.includes(normRolle(akteur.rolle))) return false;
  if (Array.isArray(akteur.rechte) && akteur.rechte.some((r) => LEITUNGS_RECHTE.includes(normRecht(r)))) return false;
  return true;
}

/** Darf der Akteur eine Vorlage einbringen / Erfüllung dokumentieren (Leitung/Planung, keine Vertretung)? */
export function istVorlageBerechtigt(akteur) {
  if (!istObjekt(akteur) || !rechteListeOk(akteur)) return false;
  if (VERTRETUNGS_ROLLEN.includes(normRolle(akteur.rolle))) return false;
  return hatVorlageRecht(akteur);
}

/** Prüft den Geltungsbereich eines Akteurs gegen den Vorgang (fail-closed bei Unklarheit). */
export function geltungsbereichPruefen(vorgang, akteur) {
  if (!istObjekt(vorgang) || !istObjekt(akteur)) {
    return absage("GELTUNGSBEREICH_UNKLAR", "Vorgang oder Akteur fehlt — Geltungsbereich nicht prüfbar.");
  }
  const vg = parseGeltung(vorgang.geltungsbereich);
  if (!vg) {
    return absage("GELTUNGSBEREICH_UNKLAR", "Geltungsbereich des Vorgangs ist unklar oder ungültig (erwartet „ALLE“ oder „einheit:<id>“).");
  }
  const ag = parseAkteurGeltung(akteur.einheit);
  if (!ag) {
    return absage("GELTUNGSBEREICH_UNKLAR", "Geltungsbereich des Akteurs fehlt oder ist unklar — fail-closed abgewiesen.");
  }
  if (ag.art === "alle") return { ok: true, geltungsbereich: vg.kanonisch };
  if (vg.art === "einheit" && vg.einheitId === ag.einheitId) return { ok: true, geltungsbereich: vg.kanonisch };
  return absage("GELTUNGSBEREICH_FREMD", `Akteur (${ag.einheitId}) ist nicht für Geltungsbereich „${vg.kanonisch}“ zuständig.`);
}

const hashVerlaufEintrag = (e) => {
  const { hash: _h, ...rest } = e;
  void _h;
  return sha256Hex(kanonisch(rest));
};

/** @returns {{ ok: true, auflagen: readonly any[] } | { ok: false, code: string, grund: string }} */
function auflagenNormalisieren(auflagen) {
  if (!Array.isArray(auflagen) || auflagen.length === 0) {
    return /** @type {{ ok: false, code: string, grund: string }} */ (absage("AUFLAGEN_FEHLEN", "Status „mit_auflagen“ verlangt mindestens eine konkrete Auflage."));
  }
  const ids = new Set();
  const norm = [];
  for (const [i, a] of auflagen.entries()) {
    if (!istObjekt(a) || !voll(a.id) || !voll(a.text)) {
      return /** @type {{ ok: false, code: string, grund: string }} */ (absage("AUFLAGE_UNGUELTIG", `Auflage ${i + 1}: id und text sind Pflicht.`));
    }
    const id = a.id.trim();
    if (ids.has(id)) return /** @type {{ ok: false, code: string, grund: string }} */ (absage("AUFLAGE_DOPPELT", `Auflagen-ID „${id}“ ist doppelt.`));
    ids.add(id);
    norm.push(Object.freeze({ id, text: a.text.trim().slice(0, 500), erfuellt: false, erfuellung: null }));
  }
  return { ok: true, auflagen: Object.freeze(norm) };
}

/**
 * Prüft die Frist eines Vorgangs — ausdrücklich OHNE Genehmigungsfiktion.
 * @param {any} vorgang
 * @param {{ heute?: string }} [opt]
 */
export function fristStatusPruefen(vorgang, { heute } = {}) {
  const fristBis = istObjekt(vorgang) && tagGueltig(vorgang.fristBis) ? vorgang.fristBis : null;
  const offen = istObjekt(vorgang) && (vorgang.status === "vorgelegt" || vorgang.status === "stellungnahme");
  const fristUeberschritten = !!(offen && fristBis && tagGueltig(heute) && heute > fristBis);
  return {
    fristBis,
    fristUeberschritten,
    genehmigtDurchZeitablauf: GENEHMIGT_DURCH_ZEITABLAUF,
    automatischWirksam: false,
    status: istObjekt(vorgang) ? vorgang.status : null,
    hinweis: fristUeberschritten
      ? "Frist überschritten — keine stillschweigende Zustimmung (ausdrückliche Entscheidung erforderlich)."
      : null,
  };
}

const auflagenHashVon = (auflagen) => sha256Hex(kanonisch(auflagen));
const LEERE_AUFLAGEN_HASH = auflagenHashVon([]);
const auflageErfuellungGueltig = (a) => istObjekt(a) && a.erfuellt === true && istObjekt(a.erfuellung)
  && voll(a.erfuellung.nachweis) && voll(a.erfuellung.am) && voll(a.erfuellung.durch)
  && voll(a.erfuellung.rolle) && !VERTRETUNGS_ROLLEN.includes(normRolle(a.erfuellung.rolle));
const auflagenAlleErfuellt = (auflagen) => Array.isArray(auflagen) && auflagen.length > 0
  && auflagen.every(auflageErfuellungGueltig);

/**
 * Prüft die Hash-Kette des append-only `verlauf[]` und dessen vollständige Bindung an den Vorgang
 * (id, gegenstand, fristBis, geltungsbereich, snapshotHash, auflagenHash sowie Übergangs-Kontinuität).
 * @param {any} vorgang
 * @returns {{ ok: true } | { ok: false, grund: string }}
 */
export function pruefeWorkflowVerlauf(vorgang) {
  if (!istObjekt(vorgang)) return { ok: false, grund: "Vorgang ist kein Objekt." };
  if (!voll(vorgang.id)) return { ok: false, grund: "Vorgang-ID fehlt." };
  if (!WORKFLOW_GEGENSTAENDE.includes(vorgang.gegenstand)) return { ok: false, grund: "Gegenstand ungültig." };
  if (!WORKFLOW_STATUS.includes(vorgang.status)) return { ok: false, grund: "Status ungültig." };
  if (!parseGeltung(vorgang.geltungsbereich)) return { ok: false, grund: "Geltungsbereich ungültig." };
  if (vorgang.fristBis !== null && vorgang.fristBis !== undefined && !tagGueltig(vorgang.fristBis)) {
    return { ok: false, grund: "fristBis ungültig." };
  }
  if (typeof vorgang.snapshotHash !== "string" || !HEX64.test(vorgang.snapshotHash)) {
    return { ok: false, grund: "snapshotHash ungültig." };
  }
  if (!Array.isArray(vorgang.auflagen)) {
    return { ok: false, grund: "auflagen muss eine Liste sein." };
  }
  if (!Array.isArray(vorgang.verlauf) || vorgang.verlauf.length === 0) {
    return { ok: false, grund: "Verlauf fehlt oder ist leer." };
  }
  const erwarteteFrist = vorgang.fristBis ?? null;
  let vorher = NULL_HASH;
  let vorgelegtGesehen = false;
  let vorlageSnapshotHash = null;
  let prev = null;
  for (let i = 0; i < vorgang.verlauf.length; i++) {
    const e = vorgang.verlauf[i];
    if (!istObjekt(e)) return { ok: false, grund: `Verlaufseintrag ${i + 1} ist kein Objekt.` };
    if (e.nr !== i + 1) return { ok: false, grund: `Verlaufseintrag ${i + 1}: unerwartete Nummer ${String(e.nr)}.` };
    if (e.vorher !== vorher) return { ok: false, grund: `Verlaufseintrag ${i + 1}: Vorgänger-Hash stimmt nicht.` };
    if (typeof e.snapshotHash !== "string" || !HEX64.test(e.snapshotHash)) {
      return { ok: false, grund: `Verlaufseintrag ${i + 1}: snapshotHash ungültig.` };
    }
    if (typeof e.auflagenHash !== "string" || !HEX64.test(e.auflagenHash)) {
      return { ok: false, grund: `Verlaufseintrag ${i + 1}: auflagenHash ungültig.` };
    }
    if (e.vorgangId !== vorgang.id) {
      return { ok: false, grund: `Verlaufseintrag ${i + 1}: vorgangId weicht vom Vorgang ab.` };
    }
    if (e.gegenstand !== vorgang.gegenstand) {
      return { ok: false, grund: `Verlaufseintrag ${i + 1}: gegenstand weicht vom Vorgang ab.` };
    }
    if ((e.fristBis ?? null) !== erwarteteFrist) {
      return { ok: false, grund: `Verlaufseintrag ${i + 1}: fristBis weicht vom Vorgang ab.` };
    }
    if (e.geltungsbereich !== vorgang.geltungsbereich) {
      return { ok: false, grund: `Verlaufseintrag ${i + 1}: geltungsbereich weicht vom Vorgang ab.` };
    }
    if (i === 0) {
      if (e.art !== "erstellt" || e.vonStatus !== null || e.nachStatus !== "entwurf" || !voll(e.rolle) || VERTRETUNGS_ROLLEN.includes(normRolle(e.rolle))) {
        return { ok: false, grund: "Verlaufseintrag 1 muss Erstellung im Status „entwurf“ durch eine nicht-vertretende Rolle sein." };
      }
    } else {
      if (e.vonStatus !== prev.nachStatus) {
        return { ok: false, grund: `Verlaufseintrag ${i + 1}: Statuskette unterbrochen (${String(e.vonStatus)} ≠ ${String(prev.nachStatus)}).` };
      }
      if (e.art === "auflage-erfuellt") {
        if (e.vonStatus !== "mit_auflagen" || e.nachStatus !== "mit_auflagen") {
          return { ok: false, grund: `Verlaufseintrag ${i + 1}: auflage-erfuellt nur im Status „mit_auflagen“ zulässig.` };
        }
        if (!voll(e.rolle) || VERTRETUNGS_ROLLEN.includes(normRolle(e.rolle))) {
          return { ok: false, grund: `Verlaufseintrag ${i + 1}: auflage-erfuellt verlangt eine nicht-vertretende Rolle.` };
        }
        if (e.auflagenHash === prev.auflagenHash) {
          return { ok: false, grund: `Verlaufseintrag ${i + 1}: auflage-erfuellt hat keine Auflage verändert.` };
        }
      } else if (e.art === "status") {
        const erlaubt = Object.hasOwn(WORKFLOW_UEBERGAENGE, e.vonStatus) ? WORKFLOW_UEBERGAENGE[e.vonStatus] : [];
        if (!erlaubt.includes(e.nachStatus)) {
          return { ok: false, grund: `Verlaufseintrag ${i + 1}: unzulässiger Übergang (${String(e.vonStatus)} → ${String(e.nachStatus)}).` };
        }
        if (e.nachStatus === "vorgelegt" && (!voll(e.rolle) || VERTRETUNGS_ROLLEN.includes(normRolle(e.rolle)))) {
          return { ok: false, grund: `Verlaufseintrag ${i + 1}: Vorlage verlangt eine nicht-vertretende Rolle.` };
        }
        if (VERTRETUNG_PFLICHT_ZIELE.includes(e.nachStatus) && !VERTRETUNGS_ROLLEN.includes(normRolle(e.rolle))) {
          return { ok: false, grund: `Verlaufseintrag ${i + 1}: Status „${e.nachStatus}“ verlangt eine Vertretungsrolle.` };
        }
        if (e.nachStatus === "wirksam" && e.vonStatus === "mit_auflagen" && !VERTRETUNGS_ROLLEN.includes(normRolle(e.rolle))) {
          return { ok: false, grund: `Verlaufseintrag ${i + 1}: Wirksamkeit nach „mit_auflagen“ verlangt eine Vertretungsrolle.` };
        }
        if (e.nachStatus === "mit_auflagen" && e.auflagenHash === LEERE_AUFLAGEN_HASH) {
          return { ok: false, grund: `Verlaufseintrag ${i + 1}: Status „mit_auflagen“ verlangt mindestens eine Auflage.` };
        }
        if (e.nachStatus !== "mit_auflagen" && e.auflagenHash !== prev.auflagenHash) {
          return { ok: false, grund: `Verlaufseintrag ${i + 1}: auflagenHash darf sich beim Übergang „${e.vonStatus}“ → „${e.nachStatus}“ nicht ändern.` };
        }
      } else {
        return { ok: false, grund: `Verlaufseintrag ${i + 1}: unbekannte Art „${String(e.art)}“.` };
      }
    }
    if (vorgelegtGesehen && e.snapshotHash !== vorlageSnapshotHash) {
      return { ok: false, grund: `Verlaufseintrag ${i + 1}: snapshotHash nach Vorlage verändert.` };
    }
    if (!vorgelegtGesehen && e.nachStatus !== "entwurf") {
      vorgelegtGesehen = true;
      vorlageSnapshotHash = e.snapshotHash;
    }
    if (typeof e.hash !== "string" || e.hash !== hashVerlaufEintrag(e)) {
      return { ok: false, grund: `Verlaufseintrag ${i + 1}: Prüfsumme (hash) weicht ab.` };
    }
    vorher = e.hash;
    prev = e;
  }
  const letzter = vorgang.verlauf[vorgang.verlauf.length - 1];
  if (letzter.nachStatus !== vorgang.status) {
    return { ok: false, grund: "Letzter Verlaufseintrag stimmt nicht mit dem aktuellen Status überein." };
  }
  if (letzter.snapshotHash !== vorgang.snapshotHash) {
    return { ok: false, grund: "Verlauf-Snapshot-Hash weicht vom Vorgang ab." };
  }
  if (letzter.auflagenHash !== auflagenHashVon(vorgang.auflagen)) {
    return { ok: false, grund: "Verlauf-Auflagen-Hash weicht vom Vorgang ab." };
  }
  if (vorgang.status === "mit_auflagen" && vorgang.auflagen.length === 0) {
    return { ok: false, grund: "Status „mit_auflagen“ erfordert mindestens eine Auflage." };
  }
  if (vorgang.auflagen.some((a) => istObjekt(a) && a.erfuellt === true && !auflageErfuellungGueltig(a))) {
    return { ok: false, grund: "Erfüllungsvermerk einer Auflage ist unvollständig oder stammt von einer Vertretungsrolle." };
  }
  const kamVonMitAuflagen = vorgang.verlauf.some((e) => e.art === "status" && e.vonStatus === "mit_auflagen" && e.nachStatus === "wirksam");
  if (kamVonMitAuflagen && !auflagenAlleErfuellt(vorgang.auflagen)) {
    return { ok: false, grund: "Wirksamkeit nach „mit_auflagen“ erfordert dokumentierte Erfüllung aller Auflagen." };
  }
  return { ok: true };
}

/**
 * Legt einen neuen Mitbestimmungsvorgang im Status „entwurf“ an (hinter Default-Schalter).
 * @param {{ id: string, gegenstand: string, titel: string, geltungsbereich: string, snapshot: any, fristBis?: string|null, am: string, akteur: any, begruendung?: string }} angaben
 * @param {{ aktiviert?: boolean }} [opt]
 */
export function vorgangErstellen(angaben, { aktiviert = mitbestimmungWorkflowAktiv() } = {}) {
  if (aktiviert !== true) {
    return absage("WORKFLOW_DEAKTIVIERT", "Mitbestimmungs-Workflow ist deaktiviert (CENTRIC_MITBESTIMMUNG_WORKFLOW=false).");
  }
  if (!istObjekt(angaben)) return absage("ANGABEN", "Angaben fehlen.");
  if (!voll(angaben.id) || !voll(angaben.titel) || !voll(angaben.am)) {
    return absage("ANGABEN", "id, titel und am sind Pflicht.");
  }
  if (angaben.snapshot === undefined || angaben.snapshot === null) {
    return absage("SNAPSHOT_FEHLT", "snapshot darf nicht fehlen (undefined/null).");
  }
  if (!WORKFLOW_GEGENSTAENDE.includes(angaben.gegenstand)) {
    return absage("GEGENSTAND_UNGUELTIG", `Unbekannter Gegenstand (erwartet: ${WORKFLOW_GEGENSTAENDE.join(", ")}).`);
  }
  const vg = parseGeltung(angaben.geltungsbereich);
  if (!vg) {
    return absage("GELTUNGSBEREICH_UNKLAR", "Geltungsbereich muss „ALLE“ oder „einheit:<id>“ sein.");
  }
  if (!istVorlageBerechtigt(angaben.akteur)) {
    return absage("ROLLENTRENNUNG", "Nur vorlageberechtigte Rollen (Leitung/Planung) dürfen einen Vorgang anlegen.");
  }
  const gPr = geltungsbereichPruefen({ geltungsbereich: vg.kanonisch }, angaben.akteur);
  if (!gPr.ok) return gPr;
  if (angaben.fristBis !== undefined && angaben.fristBis !== null && !tagGueltig(angaben.fristBis)) {
    return absage("FRIST_UNGUELTIG", "fristBis muss JJJJ-MM-TT oder null sein.");
  }

  const snapshotHash = gegenstandSnapshotHash(angaben.snapshot);
  const auflagen = Object.freeze([]);
  const fristBis = angaben.fristBis ?? null;
  const vorgangId = angaben.id.trim();
  const rolle = normRolle(angaben.akteur.rolle);
  const durch = voll(angaben.akteur.person) ? angaben.akteur.person.trim() : rolle;
  const e0 = {
    nr: 1,
    art: "erstellt",
    vorgangId,
    gegenstand: angaben.gegenstand,
    fristBis,
    vonStatus: null,
    nachStatus: "entwurf",
    am: angaben.am.trim(),
    durch,
    rolle,
    geltungsbereich: vg.kanonisch,
    snapshotHash,
    auflagenHash: auflagenHashVon(auflagen),
    begruendung: voll(angaben.begruendung) ? angaben.begruendung.trim().slice(0, 500) : null,
    vorher: NULL_HASH,
  };
  const eintrag = Object.freeze({ ...e0, hash: hashVerlaufEintrag(e0) });
  const vorgang = Object.freeze({
    id: vorgangId,
    gegenstand: angaben.gegenstand,
    titel: angaben.titel.trim(),
    geltungsbereich: vg.kanonisch,
    status: "entwurf",
    snapshotHash,
    fristBis,
    auflagen,
    verlauf: Object.freeze([eintrag]),
  });
  return { ok: true, vorgang, eintrag };
}

/**
 * Dokumentiert den Erfüllungsvermerk zu einer einzelnen Auflage im Status „mit_auflagen“.
 * Bleibt im Status „mit_auflagen“ und verlängert die Hash-Kette.
 * @param {any} vorgang
 * @param {{ auflageId: string, nachweis: string, am: string, akteur: any, aktuellerSnapshotHash?: string }} angaben
 * @param {{ aktiviert?: boolean }} [opt]
 */
export function auflageErfuellen(vorgang, angaben, { aktiviert = mitbestimmungWorkflowAktiv() } = {}) {
  if (aktiviert !== true) {
    return absage("WORKFLOW_DEAKTIVIERT", "Mitbestimmungs-Workflow ist deaktiviert (CENTRIC_MITBESTIMMUNG_WORKFLOW=false).");
  }
  const vPr = pruefeWorkflowVerlauf(vorgang);
  if (vPr.ok === false) return absage("VERLAUF_UNGUELTIG", vPr.grund);
  if (vorgang.status !== "mit_auflagen") {
    return absage("STATUS_UNGUELTIG", "Auflagenerfüllung ist nur im Status „mit_auflagen“ möglich.");
  }
  if (!istObjekt(angaben) || !voll(angaben.auflageId) || !voll(angaben.nachweis) || !voll(angaben.am)) {
    return absage("ANGABEN", "auflageId, nachweis und am sind Pflicht.");
  }
  if (!istVorlageBerechtigt(angaben.akteur)) {
    return absage("ROLLENTRENNUNG", "Nur die vorlageberechtigte Stelle (Leitung) darf einen Erfüllungsvermerk setzen.");
  }
  const gPr = geltungsbereichPruefen(vorgang, angaben.akteur);
  if (!gPr.ok) return gPr;
  if (!Array.isArray(vorgang.auflagen)) {
    return absage("VERLAUF_UNGUELTIG", "auflagen muss eine Liste sein.");
  }
  if (typeof angaben.aktuellerSnapshotHash !== "string" || !HEX64.test(angaben.aktuellerSnapshotHash)
    || angaben.aktuellerSnapshotHash !== vorgang.snapshotHash) {
    return absage("HASH_DRIFT", "Gegenstand wurde nach Vorlage verändert oder aktuellerSnapshotHash fehlt — ein neuer Vorgang ist erforderlich.", { neuerVorgangErforderlich: true });
  }

  const idx = vorgang.auflagen.findIndex((a) => istObjekt(a) && a.id === angaben.auflageId.trim());
  if (idx < 0) return absage("AUFLAGE_UNBEKANNT", `Auflage „${angaben.auflageId}“ gibt es nicht.`);
  if (vorgang.auflagen[idx].erfuellt === true) {
    return absage("AUFLAGE_BEREITS_ERFUELLT", `Auflage „${angaben.auflageId.trim()}“ ist bereits dokumentiert erfüllt.`);
  }
  const rolle = normRolle(angaben.akteur.rolle);
  const durch = voll(angaben.akteur.person) ? angaben.akteur.person.trim() : rolle;
  const neueAuflagen = Object.freeze(vorgang.auflagen.map((a, i) => (i === idx
    ? Object.freeze({
      ...a,
      erfuellt: true,
      erfuellung: Object.freeze({
        nachweis: angaben.nachweis.trim().slice(0, 500),
        am: angaben.am.trim(),
        durch,
        rolle,
      }),
    })
    : a)));

  const vorher = vorgang.verlauf[vorgang.verlauf.length - 1].hash;
  const e0 = {
    nr: vorgang.verlauf.length + 1,
    art: "auflage-erfuellt",
    vorgangId: vorgang.id,
    gegenstand: vorgang.gegenstand,
    fristBis: vorgang.fristBis ?? null,
    vonStatus: vorgang.status,
    nachStatus: vorgang.status,
    am: angaben.am.trim(),
    durch,
    rolle,
    geltungsbereich: vorgang.geltungsbereich,
    snapshotHash: vorgang.snapshotHash,
    auflagenHash: auflagenHashVon(neueAuflagen),
    begruendung: `${angaben.auflageId.trim()}: ${angaben.nachweis.trim().slice(0, 450)}`,
    vorher,
  };
  const eintrag = Object.freeze({ ...e0, hash: hashVerlaufEintrag(e0) });
  return {
    ok: true,
    vorgang: Object.freeze({
      ...vorgang,
      auflagen: neueAuflagen,
      verlauf: Object.freeze([...vorgang.verlauf, eintrag]),
    }),
    eintrag,
  };
}

/**
 * Führt einen geprüften Statusübergang aus (rein, unveränderlich, Hash-verkettet).
 * @param {any} vorgang
 * @param {{ zielStatus: string, am: string, akteur: any, begruendung?: string, aktuellerSnapshotHash?: string, auflagen?: any[] }} angaben
 * @param {{ aktiviert?: boolean }} [opt]
 */
export function workflowUebergang(vorgang, angaben, { aktiviert = mitbestimmungWorkflowAktiv() } = {}) {
  if (aktiviert !== true) {
    return absage("WORKFLOW_DEAKTIVIERT", "Mitbestimmungs-Workflow ist deaktiviert (CENTRIC_MITBESTIMMUNG_WORKFLOW=false).");
  }
  const vPr = pruefeWorkflowVerlauf(vorgang);
  if (vPr.ok === false) return absage("VERLAUF_UNGUELTIG", vPr.grund);
  if (!istObjekt(angaben) || !voll(angaben.zielStatus) || !voll(angaben.am)) {
    return absage("ANGABEN", "zielStatus und am sind Pflicht.");
  }
  const ziel = angaben.zielStatus.trim();
  if (!WORKFLOW_STATUS.includes(ziel)) {
    return absage("STATUS_UNBEKANNT", `Unbekannter Zielstatus „${ziel}“.`);
  }
  const erlaubt = WORKFLOW_UEBERGAENGE[vorgang.status] || [];
  if (!erlaubt.includes(ziel)) {
    return absage("UEBERGANG_UNZULAESSIG", `Übergang von „${vorgang.status}“ nach „${ziel}“ ist nicht zulässig.`);
  }

  // Geltungsbereich (fail-closed bei unklarer/fremder Einheit)
  const gPr = geltungsbereichPruefen(vorgang, angaben.akteur);
  if (!gPr.ok) return gPr;

  // Strikte Rollentrennung
  if (ziel === "vorgelegt") {
    if (!istVorlageBerechtigt(angaben.akteur)) {
      return absage("ROLLENTRENNUNG", "Nur vorlageberechtigte Rollen (Leitung/Planung) dürfen vorlegen.");
    }
  } else if (VERTRETUNG_PFLICHT_ZIELE.includes(ziel)) {
    if (!istVertretungsAkteur(angaben.akteur)) {
      return absage("ROLLENTRENNUNG", `Status „${ziel}“ darf ausschließlich von der Vertretung (${VERTRETUNGS_ROLLEN.join("/")}) ohne Leitungsrechte (org.edit/plan.publish) gesetzt werden.`);
    }
  } else if (ziel === "wirksam") {
    if (vorgang.status === "mit_auflagen") {
      if (!istVertretungsAkteur(angaben.akteur)) {
        return absage("ROLLENTRENNUNG", "Nach „mit_auflagen“ darf nur die Vertretung die Wirksamkeit bestätigen.");
      }
    } else if (!istVertretungsAkteur(angaben.akteur) && !istVorlageBerechtigt(angaben.akteur)) {
      return absage("ROLLENTRENNUNG", "Akteur ist nicht zur Inkraftsetzung berechtigt.");
    }
  }

  // Hash-Drift-Schutz nach Vorlage: aktuellerSnapshotHash ist verpflichtend und jede Abweichung erzwingt einen neuen Vorgang
  if (vorgang.status !== "entwurf") {
    if (typeof angaben.aktuellerSnapshotHash !== "string" || !HEX64.test(angaben.aktuellerSnapshotHash)
      || angaben.aktuellerSnapshotHash !== vorgang.snapshotHash) {
      return absage("HASH_DRIFT", "Gegenstand wurde nach Vorlage verändert oder aktuellerSnapshotHash fehlt — ein neuer Vorgang ist erforderlich.", { neuerVorgangErforderlich: true });
    }
  } else if (angaben.aktuellerSnapshotHash !== undefined) {
    if (typeof angaben.aktuellerSnapshotHash !== "string" || !HEX64.test(angaben.aktuellerSnapshotHash)) {
      return absage("SNAPSHOT_HASH_UNGUELTIG", "aktuellerSnapshotHash muss ein gültiger SHA-256-Hexwert (64 Zeichen) sein.");
    }
  }

  // Auflagen prüfen (defensiv gegen fehlendes Array)
  let auflagen = Array.isArray(vorgang.auflagen) ? vorgang.auflagen : [];
  if (ziel === "mit_auflagen") {
    const ap = auflagenNormalisieren(angaben.auflagen);
    if (ap.ok === false) return ap;
    auflagen = ap.auflagen;
  }
  if (ziel === "wirksam" && vorgang.status === "mit_auflagen") {
    const offen = auflagen.filter((a) => !auflageErfuellungGueltig(a));
    if (auflagen.length === 0 || offen.length > 0) {
      return absage("AUFLAGEN_OFFEN", `Alle Auflagen müssen vor „wirksam“ dokumentiert erfüllt sein (${offen.length} offen).`, { offeneAuflagen: offen.map((a) => (istObjekt(a) ? a.id : "?")) });
    }
  }

  // Aktualisierter Hash im Entwurf erlaubt, solange noch nicht vorgelegt und Format gültig
  const snapshotHash = (vorgang.status === "entwurf" && typeof angaben.aktuellerSnapshotHash === "string" && HEX64.test(angaben.aktuellerSnapshotHash))
    ? angaben.aktuellerSnapshotHash
    : vorgang.snapshotHash;

  const rolle = normRolle(angaben.akteur.rolle);
  const durch = voll(angaben.akteur.person) ? angaben.akteur.person.trim() : rolle;
  const vorher = vorgang.verlauf[vorgang.verlauf.length - 1].hash;
  const e0 = {
    nr: vorgang.verlauf.length + 1,
    art: "status",
    vorgangId: vorgang.id,
    gegenstand: vorgang.gegenstand,
    fristBis: vorgang.fristBis ?? null,
    vonStatus: vorgang.status,
    nachStatus: ziel,
    am: angaben.am.trim(),
    durch,
    rolle,
    geltungsbereich: vorgang.geltungsbereich,
    snapshotHash,
    auflagenHash: auflagenHashVon(auflagen),
    begruendung: voll(angaben.begruendung) ? angaben.begruendung.trim().slice(0, 500) : null,
    vorher,
  };
  const eintrag = Object.freeze({ ...e0, hash: hashVerlaufEintrag(e0) });
  return {
    ok: true,
    vorgang: Object.freeze({
      ...vorgang,
      status: ziel,
      snapshotHash,
      auflagen,
      verlauf: Object.freeze([...vorgang.verlauf, eintrag]),
    }),
    eintrag,
  };
}
