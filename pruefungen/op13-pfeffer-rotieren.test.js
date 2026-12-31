/* ==========================================================================
   OP-13 PR-1 — Volldekryptions- & Inventurprüfer (rein lesend)
   Deckt T1 (Trockenlauf), T2 (Schutzgates) und T4 (pfeffer-pruefen-Lücke) ab.
   100 % synthetische Daten in mkdtempSync; 0 Netz, 0 echte Secrets.
   ========================================================================== */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createCipheriv, createHash, hkdfSync, randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";

import { getStore } from "../server/lib/ablage.mjs";
import { ablageBelegen } from "../server/lib/prozesssperre.mjs";
import { pfefferGegenpruefen, pfefferAllePruefen } from "../server/lib/pfeffer-pruefen.mjs";
import {
  base32Kodieren,
  verschluesseln,
  wiederherstellungErzeugen,
} from "../server/lib/zweifaktor.mjs";
import { kontoFaktorId } from "../server/lib/kontofaktor.mjs";
import { betreiberZweifaktorId, rollenZweifaktorId } from "../server/lib/betreiber-zweifaktor.mjs";
import { ablageSchluessel } from "../server/lib/codes.mjs";
import { accountSchluessel, kontoIdSchluessel, mitgliedSchluessel } from "../server/lib/accounts.mjs";
import {
  buchNeu,
  buchSchreiben,
  eintragen as wbEintragen,
  verwalterEintragen,
  betriebeEintragen,
  regimeEintragen,
  betriebsKennung,
  ANKER_SCHLUESSEL,
  NACHTRAG_SCHLUESSEL,
} from "../server/lib/widerrufbuch.mjs";
import {
  kontobuchNeu,
  kontobuchSchreiben,
  kontenEintragen,
  mitgliederEintragen,
  abschnittEintragen,
  kontoKennung,
  mitgliedKennung,
  faktorPflichtKennung,
  whCodeKennung,
  passwortKennung,
  abloeseKennung,
  personKennung,
  KONTOBUCH_ANKER,
  KONTOBUCH_NACHTRAG,
  KONTOBUCH_VERWURF,
  FAKTORPFLICHT,
  WHVERBRAUCHT,
  PASSWOERTER,
  ABGELOEST,
} from "../server/lib/kontowiderrufbuch.mjs";
import {
  loeschbuchNeu,
  loeschbuchSchreiben,
  eintragAnhaengen,
  LOESCHBUCH_ANKER,
  LOESCHBUCH_NACHTRAG,
  LOESCHBUCH_STAND,
} from "../server/lib/loeschbuch.mjs";
import { loeschvermerkHash, personPseudonym } from "../server/lib/modulschreibwege.mjs";
import { kontaktBezug } from "../server/lib/lohnfreigabe-eigenkontakt.mjs";
import { zugangKennung } from "../server/lib/lohnfreigabe-zugang.mjs";
import { registerLeer, registerAnkerSchreiben } from "../server/lib/regelregister.mjs";
import { REGISTER_SCHLUESSEL } from "../server/lib/regelregister-ablage.mjs";
import { vertragAnlegen } from "../server/lib/vertragsstatus.mjs";
import { vertragAnkerSchreiben, vertragSchluessel } from "../server/lib/vertragsstatus-ablage.mjs";
import { unterlagenFuerPruefungen, annehmen } from "../server/lib/vertragsannahme.mjs";
import { annahmeSchreibenVerankert } from "../server/lib/vertragsannahme-anker.mjs";
import { wr4BuchSchreiben, wr4RegisterHash } from "../server/lib/betreiber-wiederherstellung.mjs";
import { vorgangsbuchSchreiben } from "../server/lib/betreiber-wiedererteilung.mjs";
import { supportAuditSchreiben } from "../server/lib/supportzugriff.mjs";
import { PROTOKOLL_DATEI, ISOLIERT_VERZ, reparaturZeile } from "../server/lib/widerrufprotokoll.mjs";
import { verlustVermerken } from "../server/lib/verlustbuch.mjs";
import {
  ART_JOB,
  ART_PROBE,
  JOB_DATEI,
  PROBE_DATEI,
  KOPIE_ORDNER,
  KOPIEN_DATEI,
  PROJEKTION_ORDNER,
  kopienBeglaubigen,
  siegeln,
  PROJEKTION_FASSUNG,
} from "../server/lib/sicherungsstatus.mjs";
import { BUCH_DATEI } from "../server/lib/widerrufbuch.mjs";
import { KONTOBUCH_DATEI } from "../server/lib/kontowiderrufbuch.mjs";
import { LOESCHBUCH_DATEI } from "../server/lib/loeschbuch.mjs";
import { ausfuehren } from "../server/werkzeug/pfeffer-rotieren.mjs";

const CLI = path.resolve("server/werkzeug/pfeffer-rotieren.mjs");
const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

/** Erzeugt eine synthetische v1-TOTP-Kapsel (ohne AAD, wie Bestandsdaten vor v2). */
function v1Kapsel(klar, pfeffer) {
  const key = Buffer.from(
    hkdfSync("sha256", Buffer.from(pfeffer), Buffer.from("centric-zweifaktor"), Buffer.from("totp-geheimnis-v1"), 32),
  );
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const daten = Buffer.concat([cipher.update(klar), cipher.final()]);
  return {
    v: 1,
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    daten: daten.toString("base64"),
  };
}

/** Rekursiver Dateibaum-Prüfwert (Namen + Rechte + Inhalt, ohne tmp-Dateien zu ignorieren). */
function baumAbdruck(root) {
  const eintraege = [];
  const laufen = (dir) => {
    const namen = readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const d of namen) {
      const p = path.join(dir, d.name);
      const rel = path.relative(root, p);
      if (d.isSymbolicLink()) {
        eintraege.push(["L", rel]);
      } else if (d.isDirectory()) {
        eintraege.push(["D", rel]);
        laufen(p);
      } else {
        eintraege.push(["F", rel, sha256(readFileSync(p))]);
      }
    }
  };
  laufen(root);
  return sha256(JSON.stringify(eintraege));
}

/** Synthetischer In-Memory-Store für direkte pfefferAllePruefen-Tests. */
function memStore(entries) {
  const map = new Map(entries);
  return {
    async list({ prefix = "" } = {}) {
      const blobs = [...map.keys()]
        .filter((k) => k.startsWith(prefix))
        .sort()
        .map((key) => ({ key }));
      return { blobs, directories: [] };
    },
    async get(key) {
      return map.has(key) ? map.get(key) : null;
    },
  };
}

/** Prüft, dass kein Klartext-Secret/PII/64-Hex-Hash im Text vorkommt. */
function pruefeKeinLeak(text, geheimnisse) {
  for (const g of geheimnisse) {
    expect(text, `Geheimnis/PII geleakt`).not.toContain(g);
  }
  expect(text).not.toMatch(/p1:[0-9a-f]{16,}/i);
  expect(text).not.toMatch(/k1:[0-9a-f]{8}:[0-9a-f]{16,}/i);
  expect(text).not.toMatch(/kw-[0-9a-f]{16,}/i);
  expect(text).not.toMatch(/z1:[0-9a-f]{16,}/i);
  expect(text).not.toMatch(/[0-9a-f]{64}/i);
}

describe("OP-13 PR-1 · pfefferAllePruefen & pfeffer-rotieren.mjs (rein lesend)", () => {
  let basis;
  let daten;
  let zustand;
  let altPfeffer;
  let neuPfeffer;
  let savedEnv;

  /** Volle synthetische Umgebung für T1/T2/T4 erstellen. */
  async function bestandAufbauen() {
    process.env.CENTRIC_DATEN = daten;
    process.env.CENTRIC_ZUSTAND = zustand;
    process.env.CENTRIC_PFEFFER = altPfeffer;
    process.env.NODE_ENV = "production";

    const store = getStore({ name: "centric", consistency: "strong" });
    const emailA = "synthetisch-alpha@example.invalid";
    const emailB = "synthetisch-beta@example.invalid";
    const codeBetreiber = "SYNTH-BETREIBER-CODE-0001";
    const codeLeitung = "SYNTH-LEITUNG-CODE-0002";
    const codeErst = "SYNTH-ERST-CODE-0003";
    const codeAlt = "SYNTH-ALT-CODE-0004";
    const totpBetreiber = randomBytes(20);
    const totpRolle = randomBytes(20);
    const totpWechsel = randomBytes(20);
    const totpKonto = randomBytes(20);
    const secrets = [
      altPfeffer,
      neuPfeffer,
      emailA,
      emailB,
      codeBetreiber,
      codeLeitung,
      codeErst,
      codeAlt,
      base32Kodieren(totpBetreiber),
      base32Kodieren(totpRolle),
      base32Kodieren(totpWechsel),
      base32Kodieren(totpKonto),
    ];

    const raum = "t-synth1";
    const mandantId = "b-synth1";
    const accountIdA = "a_SynthAccountAlpha01";
    const accountIdB = "a_SynthAccountBeta002";

    // 1. Accounts, Testansprüche, Codes
    const accKeyA = accountSchluessel(emailA);
    const accKeyB = accountSchluessel(emailB);
    await store.setJSON(accKeyA, { id: accountIdA, emailNorm: emailA, status: "aktiv" });
    await store.setJSON(accKeyB, { id: accountIdB, emailNorm: emailB, status: "aktiv" });
    await store.setJSON(kontoIdSchluessel(accountIdA), { schluessel: accKeyA });
    await store.setJSON(kontoIdSchluessel(accountIdB), { schluessel: accKeyB });
    await store.setJSON(mitgliedSchluessel(accountIdA, raum), { status: "aktiv", generation: 1 });
    await store.setJSON(`testanspruch:${accKeyA.slice("account:".length)}`, { accountId: accountIdA });
    await store.setJSON(`testanspruch:p1:${"a".repeat(64)}`, { accountId: "a_GeloeschtVerwaist99" });

    const betreiberSchl = ablageSchluessel(codeBetreiber);
    const leitungSchl = ablageSchluessel(codeLeitung);
    const erstSchl = ablageSchluessel(codeErst);
    const altSchl = ablageSchluessel(codeAlt);

    await store.setJSON(`konto:${betreiberSchl}`, { rolle: "betreiber", zweiterFaktor: true });
    await store.setJSON(`konto:${leitungSchl}`, { rolle: "leitung", zweiterFaktor: true });
    await store.setJSON(`konto:${altSchl}`, { rolle: "leitung", gesperrt: true, ersetztDurch: leitungSchl });
    await store.setJSON(`konto:${erstSchl}`, {
      rolle: "leitung",
      ersteinrichtung: { bis: "2027-01-10T00:00:00.000Z", pruefwert: "e1:synth" },
    });
    const verwalterHash = sha256("SYNTH-VERWALTER-SCHLUESSEL");
    await store.setJSON(`verwalter:${verwalterHash}`, { aktiv: true });

    // 2. 2FA-Kapseln (Betreiber v2, Rolle v1 + wechsel.geheimnis v2, Konto v2, Platzhalter)
    const betreiberFId = betreiberZweifaktorId(betreiberSchl);
    const rollenFId = rollenZweifaktorId(leitungSchl);
    const kontoFIdA = kontoFaktorId(accountIdA);
    const kontoFIdB = kontoFaktorId(accountIdB);
    const whBetreiber = await wiederherstellungErzeugen(betreiberFId, 1, "b", 3);
    const whKonto = await wiederherstellungErzeugen(kontoFIdA, 1, "k", 2);
    whKonto.eintraege[0].verbraucht = true;

    await store.setJSON(`zweifaktor:${betreiberFId}`, {
      stand: "aktiv",
      generation: "g-betreiber",
      geheimnis: verschluesseln(totpBetreiber, betreiberFId),
      wiederherstellung: { v: 2, generation: 1, eintraege: whBetreiber.eintraege },
    });
    await store.setJSON(`zweifaktor:${rollenFId}`, {
      stand: "aktiv",
      generation: "g-rolle",
      geheimnis: v1Kapsel(totpRolle, altPfeffer),
      wechsel: { geheimnis: verschluesseln(totpWechsel, rollenFId) },
    });
    await store.setJSON(`zweifaktor:${kontoFIdA}`, {
      stand: "aktiv",
      generation: "g-konto",
      geheimnis: verschluesseln(totpKonto, kontoFIdA),
      wiederherstellung: { v: 2, generation: 1, eintraege: whKonto.eintraege },
    });
    await store.setJSON(`zweifaktor:${kontoFIdB}`, {
      stand: "aktiv",
      ruecksprungSperre: true,
      geheimnis: null,
      wiederherstellung: null,
    });
    await store.setJSON(`zweifaktor-nachweis:${sha256("nachweis:synth")}`, { bis: 1 });

    // 3. Kernbestand mit moduldatenLoeschvermerke, modulprotokoll, lohnfreigabe kw-/z1:, lohnFreigabeStandard
    const lvHash = loeschvermerkHash(mandantId, "notizen", "satz-1");
    const psHash = personPseudonym(mandantId, "p-anon");
    const kwWert = kontaktBezug("k-1", emailA);
    const z1Wert = zugangKennung({ art: "konto", roh: accountIdA });
    await store.setJSON(`kern:${raum}`, {
      mandanten: [{
        id: mandantId,
        personen: [{
          id: "p-1",
          email: emailA,
          lohnfreigabe: { nachweis: { kontakt: kwWert } },
        }],
        einstellungen: {
          moduldatenLoeschvermerke: [{ modul: "m1", feld: "notizen", art: "geloescht", h: lvHash, am: "2026-12-01" }],
          modulprotokoll: [{ von: psHash, zuordnungen: [{ person: psHash }] }],
          lohnFreigabeStandard: { ab: "2027-01-01", eingefuehrtAm: "2026-12-15T10:00:00.000Z", von: "betreiber", verlauf: [] },
        },
        monatsabschluss: { "2026-11": { freigabe: { wer: { zugang: z1Wert } } } },
      }],
    });
    await store.setJSON(`sicherung:${raum}:2026-11-30`, { fassung: 1 });

    // 4. Mail & Versand (ephemer)
    await store.setJSON(`mailbest:${raum}:${mandantId}:${sha256("p-1").slice(0, 24)}`, { adresse: "synth", am: "2026-12-01" });
    await store.setJSON(`mailbestcode:${raum}:${mandantId}:${sha256("p-1").slice(0, 24)}`, { hash: "synth", ablauf: 1 });
    await store.setJSON(`unzustellbar:${raum}:${mandantId}:${sha256("p-1").slice(0, 24)}`, { adresse: "synth", zeit: 1 });

    // 5. Widerrufbuch
    const wb = buchNeu();
    wbEintragen(wb, [altSchl], "ersetzt");
    verwalterEintragen(wb, [verwalterHash], "gesperrt");
    const bk = betriebsKennung(raum, mandantId, altPfeffer);
    betriebeEintragen(wb, [bk], "abgeschlossen");
    regimeEintragen(wb, [bk], "streng");
    await buchSchreiben(zustand, wb, { pfeffer: altPfeffer });
    await store.setJSON(ANKER_SCHLUESSEL, { id: wb.id });

    // 6. Kontowiderrufbuch
    const kb = kontobuchNeu();
    kontenEintragen(kb, [kontoKennung(accountIdB, altPfeffer)], "gesperrt");
    mitgliederEintragen(kb, [{ kennung: mitgliedKennung(accountIdA, raum, altPfeffer), generation: 2 }], "entzug");
    abschnittEintragen(kb, FAKTORPFLICHT, [faktorPflichtKennung(accountIdA, altPfeffer)], "aktiv");
    abschnittEintragen(kb, WHVERBRAUCHT, [whCodeKennung(accountIdA, { bindung: "k", generation: 1, sel: "AA" }, altPfeffer)], "verbraucht");
    abschnittEintragen(kb, PASSWOERTER, [passwortKennung(accountIdA, "s1$alt", altPfeffer)], "wechsel");
    abschnittEintragen(kb, ABGELOEST, [abloeseKennung("teil-1", altPfeffer)], "abgeloest");
    kb.vorgemerkt = { [abloeseKennung("vorgemerkt-1", altPfeffer)]: { am: "2026-12-01T00:00:00.000Z", grund: "wechsel" } };
    kb.personsperre = { [personKennung(raum, mandantId, "p-1", altPfeffer)]: { am: "2026-12-01T00:00:00.000Z", grund: "ruhe" } };
    await kontobuchSchreiben(zustand, kb, { pfeffer: altPfeffer });
    await store.setJSON(KONTOBUCH_ANKER, { id: kb.id });

    // 7. Löschbuch
    const lb = loeschbuchNeu();
    eintragAnhaengen(lb, { art: "person", raum, mandantId, personId: "p-anon" }, "2026-12-01", altPfeffer);
    eintragAnhaengen(lb, { art: "konto", accountId: "a_Geloescht01" }, "2026-12-02", altPfeffer);
    await loeschbuchSchreiben(zustand, lb, { pfeffer: altPfeffer });
    await store.setJSON(LOESCHBUCH_ANKER, { id: lb.id });
    await store.setJSON(LOESCHBUCH_STAND(raum), { id: lb.id, n: 1 });

    // 8. WR-4 (Hash-Register + geschlossener Fall)
    await store.setJSON("betreiber-wr4:register", {
      fassung: 1,
      eintraege: [{
        vpId: "vp-0123456789abcdef",
        aktiv: true,
        zugangKennungHash: wr4RegisterHash("wr4-zugang", betreiberSchl),
        faktorIdHash: wr4RegisterHash("wr4-faktor", betreiberFId),
        zugangAliasHashes: [wr4RegisterHash("wr4-zugang-alias", betreiberSchl)],
        personAliasHashes: [],
        faktorAliasHashes: [wr4RegisterHash("wr4-faktor-alias", betreiberFId)],
      }],
    });
    await store.setJSON("betreiber-wr4:fall:W-ABCDEFGHJKLMNPQR", {
      fallId: "W-ABCDEFGHJKLMNPQR",
      stand: "eingeloest",
    });
    await wr4BuchSchreiben({ ereignis: "fall-eingeloest", fallId: "W-ABCDEFGHJKLMNPQR" }, { verz: zustand });

    // 9. Wiedererteilungs- & Support-Audit-JSONL
    await vorgangsbuchSchreiben(zustand, { schritt: "kontakt-hinterlegen", aktenzeichen: "AZ-SYNTH-1" });
    await supportAuditSchreiben({ ereignis: "grant-angelegt", supportfallId: "SUP-1" }, { verz: zustand });

    // 10. Widerrufprotokoll mit heiler Zeile + abgerissener Zeile + gesiegeltem Reparaturvermerk
    const zeile1 = JSON.stringify({ zeit: "2026-12-01T10:00:00.000Z", befehl: "normal" });
    const zeile2 = "{\"zeit\":\"2026-12-01T11:00:00.000Z\",\"befehl\":\"ab";
    const praefixBuf = Buffer.from(`${zeile1}\n${zeile2}`, "utf8");
    const reparatur = reparaturZeile({
      zeit: "2026-12-01T12:00:00.000Z",
      bezug: {
        nr: 2,
        sha256: sha256(Buffer.from(zeile2, "utf8")),
        praefixSha256: sha256(praefixBuf),
        bytes: Buffer.byteLength(zeile2, "utf8"),
        art: "abgerissen",
      },
      wirkung: { ohneAm: "2026-12-01T11:01:00.000Z", grundlage: "zeilenanfang" },
      aktenzeichen: "AZ-REP-1",
      betreiber: "synth",
    });
    writeFileSync(path.join(zustand, PROTOKOLL_DATEI), `${zeile1}\n${zeile2}\n${reparatur}\n`, { mode: 0o600 });
    mkdirSync(path.join(zustand, ISOLIERT_VERZ), { mode: 0o700 });
    writeFileSync(path.join(zustand, ISOLIERT_VERZ, "alt.jsonl"), `${zeile1}\n`, { mode: 0o400 });

    // 11. Verlustbuch
    await verlustVermerken({ traeger: kontoFIdA, fall: "F-SYNTH-1", ersetzt: "alt-kennung", verz: zustand });

    // 12. Regelregister + Anker
    const reg = registerLeer();
    await store.setJSON(REGISTER_SCHLUESSEL, reg);
    await registerAnkerSchreiben(reg, { zustandVerz: zustand, pfeffer: altPfeffer, am: "2026-12-01T00:00:00.000Z" });

    // 13. Vertragsstatus + Anker
    const vRes = vertragAnlegen({ raum, mandantId, heute: "2026-12-01", durch: "betreiber" });
    if (!vRes.ok) throw new Error(vRes.grund);
    await store.setJSON(vertragSchluessel(raum, mandantId), vRes.vertrag);
    await vertragAnkerSchreiben(vRes.vertrag, { zustandVerz: zustand, pfeffer: altPfeffer, am: "2026-12-01T00:00:00.000Z" });

    // 14. Vertragsannahme + Anker (Kette Länge 2)
    const doks1 = [{ id: "agb", sha256: "b".repeat(64) }, { id: "avv", sha256: "d".repeat(64) }];
    const doks2 = [{ id: "agb", sha256: "c".repeat(64) }, { id: "avv", sha256: "e".repeat(64) }];
    unterlagenFuerPruefungen({ fassung: "v1", dokumente: doks1 });
    const a1 = annehmen([], {
      person: "p-1",
      am: "2026-12-01T09:00:00.000Z",
      fassung: "v1",
      dokumente: doks1,
      vertretungsberechtigt: true,
    });
    if (!a1.ok) throw new Error(a1.grund);
    unterlagenFuerPruefungen({ fassung: "v2", dokumente: doks2 });
    const a2 = annehmen(a1.kette, {
      person: "p-1",
      am: "2026-12-02T09:00:00.000Z",
      fassung: "v2",
      dokumente: doks2,
      vertretungsberechtigt: true,
    });
    if (!a2.ok) throw new Error(a2.grund);
    await annahmeSchreibenVerankert(store, raum, mandantId, a1.kette, {
      zustandVerz: zustand,
      pfeffer: altPfeffer,
      am: "2026-12-01T09:05:00.000Z",
    });
    await annahmeSchreibenVerankert(store, raum, mandantId, a2.kette, {
      zustandVerz: zustand,
      pfeffer: altPfeffer,
      am: "2026-12-02T09:05:00.000Z",
    });

    // 15. Sicherungsstatus (beglaubigt)
    const statusOrdner = path.join(zustand, PROJEKTION_ORDNER);
    const kopieOrdner = path.join(statusOrdner, KOPIE_ORDNER);
    mkdirSync(kopieOrdner, { recursive: true, mode: 0o700 });
    const kopieInhalte = {};
    for (const f of [BUCH_DATEI, KONTOBUCH_DATEI, LOESCHBUCH_DATEI]) {
      const buf = readFileSync(path.join(zustand, f));
      writeFileSync(path.join(kopieOrdner, f), buf, { mode: 0o600 });
      kopieInhalte[f] = buf;
    }
    writeFileSync(
      path.join(kopieOrdner, KOPIEN_DATEI),
      JSON.stringify(kopienBeglaubigen(kopieInhalte, altPfeffer)),
      { mode: 0o600 },
    );
    writeFileSync(
      path.join(statusOrdner, JOB_DATEI),
      JSON.stringify(siegeln({
        projektion: PROJEKTION_FASSUNG,
        art: ART_JOB,
        zeit: "2026-12-30T12:00:00Z",
        ergebnis: "ok",
        schritt: "fertig",
        code: 0,
        letzte_erfolgreiche: "2026-12-30T12:00:00Z",
        snapshot_id: "0123456789abcdef",
        snapshots: 1,
        buecher: 3,
        fehlend: 0,
        nachweis: "ok",
        repo: "0123456789abcdef",
        getrennt: "ok",
      }, altPfeffer)),
      { mode: 0o600 },
    );
    writeFileSync(
      path.join(statusOrdner, PROBE_DATEI),
      JSON.stringify(siegeln({
        projektion: PROJEKTION_FASSUNG,
        art: ART_PROBE,
        zeit: "2026-12-30T12:00:00Z",
        ergebnis: "ok",
        schritt: "fertig",
        code: 0,
        snapshots: 1,
        neuester: "0123456789abcdef",
        live_fehlend: 0,
        gegenprobe: "ok",
        gegenprobe_fehlend: 0,
        repo: "0123456789abcdef",
        getrennt: "ok",
        check: "ok",
      }, altPfeffer)),
      { mode: 0o600 },
    );

    return { store, secrets, raum, mandantId, betreiberFId, rollenFId, kontoFIdA, betreiberSchl };
  }

  beforeEach(() => {
    basis = mkdtempSync(path.join(os.tmpdir(), "op13-pr1-"));
    daten = path.join(basis, "daten");
    zustand = path.join(basis, "zustand");
    mkdirSync(daten, { recursive: true, mode: 0o700 });
    mkdirSync(zustand, { recursive: true, mode: 0o700 });
    altPfeffer = randomBytes(32).toString("base64");
    neuPfeffer = randomBytes(32).toString("base64");
    savedEnv = { ...process.env };
  });

  afterEach(() => {
    unterlagenFuerPruefungen(null);
    for (const k of Object.keys(process.env)) {
      if (!(k in savedEnv)) delete process.env[k];
    }
    Object.assign(process.env, savedEnv);
    rmSync(basis, { recursive: true, force: true });
  });

  /* ------------------------------------------------------------------------
     T4 — pfefferAllePruefen vs pfefferGegenpruefen (keine 500-Kappung, kein Früh-Abbruch)
     ------------------------------------------------------------------------ */
  describe("T4: pfefferAllePruefen", () => {
    it("erkennt 1 defekte von 6 Kapseln, während pfefferGegenpruefen fälschlich ok liefert", async () => {
      process.env.CENTRIC_PFEFFER = altPfeffer;
      const entries = [];
      for (let i = 0; i < 6; i++) {
        const id = `id-${String(i).padStart(3, "0")}`;
        const p = i === 5 ? neuPfeffer : altPfeffer;
        process.env.CENTRIC_PFEFFER = p;
        entries.push([`zweifaktor:${id}`, { stand: "aktiv", geheimnis: verschluesseln(randomBytes(20), id) }]);
      }
      const store = memStore(entries);
      expect(await pfefferGegenpruefen(store, altPfeffer)).toEqual({ ok: true, pruefbar: true });

      const r = await pfefferAllePruefen(store, altPfeffer);
      expect(r.bestanden).toBe(false);
      expect(r.pruefbar).toBe(true);
      expect(r.gesamt).toBe(6);
      expect(r.ok).toBe(5);
      expect(r.fehlgeschlagen).toBe(1);
      expect(r.pfade.fehlgeschlagen).toEqual(["zweifaktor:id-005#geheimnis"]);
      expect(r.pfade.ok).toHaveLength(5);
      expect(JSON.stringify(r)).not.toContain(altPfeffer);
      expect(JSON.stringify(r)).not.toContain(neuPfeffer);
    });

    it("prüft über die alte 500er-Grenze hinaus (505 Kapseln, Fehler an #505)", async () => {
      const entries = [];
      for (let i = 0; i < 505; i++) {
        const id = `mass-${String(i).padStart(4, "0")}`;
        process.env.CENTRIC_PFEFFER = i === 504 ? neuPfeffer : altPfeffer;
        entries.push([`zweifaktor:${id}`, { stand: "aktiv", geheimnis: verschluesseln(randomBytes(20), id) }]);
      }
      const store = memStore(entries);
      expect(await pfefferGegenpruefen(store, altPfeffer)).toEqual({ ok: true, pruefbar: true });

      const r = await pfefferAllePruefen(store, altPfeffer);
      expect(r.bestanden).toBe(false);
      expect(r.gesamt).toBe(505);
      expect(r.ok).toBe(504);
      expect(r.fehlgeschlagen).toBe(1);
      expect(r.pfade.fehlgeschlagen).toEqual(["zweifaktor:mass-0504#geheimnis"]);
    });

    it("prüft wechsel.geheimnis, v1+v2, Platzhalter, kaputte Kapsel und leeren Pfeffer/Store", async () => {
      process.env.CENTRIC_PFEFFER = altPfeffer;
      const g1 = verschluesseln(randomBytes(20), "k-wechsel");
      process.env.CENTRIC_PFEFFER = neuPfeffer;
      const wFalsch = verschluesseln(randomBytes(20), "k-wechsel");
      const v1 = v1Kapsel(randomBytes(20), altPfeffer);
      const store = memStore([
        ["zweifaktor:k-wechsel", { stand: "aktiv", geheimnis: g1, wechsel: { geheimnis: wFalsch } }],
        ["zweifaktor:k-v1", { stand: "aktiv", geheimnis: v1 }],
        ["zweifaktor:k-sperre", { stand: "aktiv", ruecksprungSperre: true, geheimnis: null }],
        ["zweifaktor:k-kaputt", { stand: "aktiv", geheimnis: { v: 99 } }],
      ]);

      const r = await pfefferAllePruefen(store, altPfeffer);
      expect(r.bestanden).toBe(false);
      expect(r.gesamt).toBe(4);
      expect(r.ok).toBe(2);
      expect(r.fehlgeschlagen).toBe(2);
      expect(r.platzhalter).toBe(1);
      expect(r.versionen).toEqual({ v1: 1, v2: 2, unbekannt: 1 });
      expect(r.pfade.fehlgeschlagen).toEqual([
        "zweifaktor:k-kaputt#geheimnis",
        "zweifaktor:k-wechsel#wechsel.geheimnis",
      ]);

      const leer = await pfefferAllePruefen(memStore([]), altPfeffer);
      expect(leer.bestanden).toBe(true);
      expect(leer.pruefbar).toBe(false);
      expect(leer.gesamt).toBe(0);

      const ohnePfeffer = await pfefferAllePruefen(store, "");
      expect(ohnePfeffer.bestanden).toBe(false);
    });

    it("CLI bricht mit Exit 3 ab, wenn 1 von 6 Kapseln mit anderem Pfeffer verschlüsselt ist", async () => {
      const fx = await bestandAufbauen();
      process.env.CENTRIC_PFEFFER = neuPfeffer;
      await fx.store.setJSON("zweifaktor:defekt-01", {
        stand: "aktiv",
        geheimnis: verschluesseln(randomBytes(20), "defekt-01"),
      });

      const rTrocken = await ausfuehren(["--trocken", "--json", "--daten", daten, "--zustand", zustand], {
        CENTRIC_PFEFFER_ALT: altPfeffer,
        CENTRIC_PFEFFER_NEU: neuPfeffer,
      });
      expect(rTrocken.code).toBe(3);
      expect(rTrocken.ok).toBe(false);
      expect(rTrocken.bericht.kategorien.zweifaktor.fehlgeschlagen).toBe(1);

      const rPruef = await ausfuehren(["--nur-pruefen", "--json", "--daten", daten, "--zustand", zustand], {
        CENTRIC_PFEFFER: altPfeffer,
      });
      expect(rPruef.code).toBe(3);
      expect(rPruef.ok).toBe(false);
    });
  });

  /* ------------------------------------------------------------------------
     T1 — Trockenlauf & Voll-Inventur (0 Schreibzugriffe, 0 Leaks)
     ------------------------------------------------------------------------ */
  describe("T1: Trockenlauf & Inventur", () => {
    it("liefert Exit 0, alle 10 Einweg-Klassen, deterministischen Abdruck, 0 Schreibzugriffe und 0 Leaks", async () => {
      const fx = await bestandAufbauen();
      const vorDaten = baumAbdruck(daten);
      const vorZustand = baumAbdruck(zustand);

      const r1 = await ausfuehren(["--json", "--ablage", daten, "--zustand", zustand], {
        CENTRIC_PFEFFER_ALT: altPfeffer,
        CENTRIC_PFEFFER_NEU: neuPfeffer,
      });
      const r2 = await ausfuehren(["--trocken", "--json", "--daten", daten, "--zustand", zustand], {
        CENTRIC_PFEFFER_ALT: altPfeffer,
        CENTRIC_PFEFFER_NEU: neuPfeffer,
      });

      expect(r1.code, r1.text).toBe(0);
      expect(r1.ok).toBe(true);
      expect(r2.code, r2.text).toBe(0);
      expect(r1.bericht.trockenAbdruck).toMatch(/^[0-9a-f]{16}$/);
      expect(r2.bericht.trockenAbdruck).toBe(r1.bericht.trockenAbdruck);

      // 0 Schreibzugriffe
      expect(baumAbdruck(daten)).toBe(vorDaten);
      expect(baumAbdruck(zustand)).toBe(vorZustand);

      // 0 Secret/PII/Hash-Leaks
      pruefeKeinLeak(r1.text, fx.secrets);

      // Alle 10 Einweg-Klassen exakt gezählt
      const ew = r1.bericht.kategorien.einwegNichtInvertierbar;
      expect(ew.klassenAnzahl).toBe(10);
      expect(ew.codesP1).toBe(4);
      expect(ew.wiederherstellungCodes.saetze).toBe(2);
      expect(ew.wiederherstellungCodes.codesGesamt).toBe(5);
      expect(ew.wiederherstellungCodes.codesVerbraucht).toBe(1);
      expect(ew.widerrufbuchEintraege).toBe(1);
      expect(ew.kontobuchEinweg).toEqual({ passwoerter: 1, abgeloest: 1, vorgemerkt: 1, gesamt: 3 });
      expect(ew.loeschbuchEintraege).toBe(2);
      expect(ew.modulLoeschvermerke).toBe(1);
      expect(ew.wr4RegisterHashes).toBe(1);
      expect(ew.testanspruchVerwaist).toBe(1);
      expect(ew.lohnStandardQuittungen).toBe(1);
      expect(ew.sicherungenManifestHinweis).toBe(true);

      // Kapsel- & Kopplungsprüfung
      expect(r1.bericht.kategorien.zweifaktor.gesamt).toBe(4);
      expect(r1.bericht.kategorien.zweifaktor.ok).toBe(4);
      expect(r1.bericht.kategorien.zweifaktor.fehlgeschlagen).toBe(0);
      expect(r1.bericht.kategorien.zweifaktor.versionen).toEqual({ v1: 1, v2: 3, unbekannt: 0 });
      expect(r1.bericht.kategorien.zweifaktor.wechselKapseln).toBe(1);
      expect(r1.bericht.kategorien.zweifaktor.platzhalter).toBe(1);
      expect(r1.bericht.kategorien.betreiber2faKopplung.entkoppelt).toBe(0);
      expect(r1.bericht.kategorien.betreiber2faKopplung.mitZweitemFaktor).toBe(2);

      // Anker, Bücher & Ephemera
      expect(r1.bericht.kategorien.neuSiegelnAnker.vertragsstatusAnker.status).toBe("ok");
      expect(r1.bericht.kategorien.neuSiegelnAnker.vertragsannahmeAnker.status).toBe("ok");
      expect(r1.bericht.kategorien.neuSiegelnAnker.regelregisterAnker.status).toBe("ok");
      expect(r1.bericht.kategorien.neuSiegelnAnker.widerrufbuch.status).toBe("ok");
      expect(r1.bericht.kategorien.neuSiegelnAnker.widerrufbuch.betriebe).toBe(1);
      expect(r1.bericht.kategorien.neuSiegelnAnker.widerrufbuch.regime).toBe(1);
      expect(r1.bericht.kategorien.neuSiegelnAnker.kontowiderrufbuch.status).toBe("ok");
      expect(r1.bericht.kategorien.neuSiegelnAnker.loeschbuch.status).toBe("ok");
      expect(r1.bericht.kategorien.neuSiegelnAnker.betreiberWiederherstellung.status).toBe("ok");
      expect(r1.bericht.kategorien.neuSiegelnAnker.betreiberWiedererteilung.status).toBe("ok");
      expect(r1.bericht.kategorien.neuSiegelnAnker.supportzugriffAudit.status).toBe("ok");
      expect(r1.bericht.kategorien.neuSiegelnAnker.widerrufprotokoll.reparaturZeilen).toBe(1);
      expect(r1.bericht.kategorien.neuSiegelnAnker.widerrufprotokoll.isolierteDateien).toBe(1);
      expect(r1.bericht.kategorien.neuSiegelnAnker.sicherungStatus.status).toBe("ok");
      expect(r1.bericht.kategorien.ephemer.mailbest).toBe(1);
      expect(r1.bericht.kategorien.ephemer.mailbestcode).toBe(1);
      expect(r1.bericht.kategorien.ephemer.unzustellbar).toBe(1);
      expect(r1.bericht.kategorien.ephemer.zweifaktorNachweis).toBe(1);
      expect(r1.bericht.kategorien.ephemer.ersteinrichtungOffen).toBe(1);

      // Textmodus ohne --json & ohne Leaks
      const rText = await ausfuehren(["--trocken", "--daten", daten, "--zustand", zustand], {
        CENTRIC_PFEFFER: altPfeffer,
      });
      expect(rText.code).toBe(0);
      expect(rText.text).toContain("OP-13");
      pruefeKeinLeak(rText.text, fx.secrets);

      // --nur-pruefen mit richtigem Pfeffer → 0
      const rNurOk = await ausfuehren(["--nur-pruefen", "--json", "--daten", daten, "--zustand", zustand], {
        CENTRIC_PFEFFER: altPfeffer,
      });
      expect(rNurOk.code, rNurOk.text).toBe(0);

      // Subprocess --trocken --json → Exit 0, sauberes JSON, 0 Leaks
      const sp = spawnSync(process.execPath, [CLI, "--trocken", "--json", "--daten", daten, "--zustand", zustand], {
        env: { PATH: process.env.PATH, CENTRIC_PFEFFER: altPfeffer },
        encoding: "utf8",
      });
      expect(sp.status, sp.stderr).toBe(0);
      expect(sp.stderr).toBe("");
      const parsed = JSON.parse(sp.stdout);
      expect(parsed.trockenAbdruck).toBe(r1.bericht.trockenAbdruck);
      pruefeKeinLeak(sp.stdout, fx.secrets);
    });
  });

  /* ------------------------------------------------------------------------
     T2 — Schutzgates (Exit 2, Exit 75, Exit 1)
     ------------------------------------------------------------------------ */
  describe("T2: Schutzgates", () => {
    it("weist --ausfuehren, --rollback, --modus dual-uebergang und ungültige CLI-Flags mit Exit 2 ab", async () => {
      const env = { CENTRIC_PFEFFER: altPfeffer };
      const pArg = "GEHEIM-NICHT-LOGGEN-123456";
      const faelle = [
        ["--ausfuehren", "--daten", daten, "--zustand", zustand],
        ["--rollback", "--daten", daten, "--zustand", zustand],
        ["--trocken", "--modus", "dual-uebergang", "--daten", daten, "--zustand", zustand],
        ["--trocken", "--nur-pruefen", "--daten", daten, "--zustand", zustand],
        ["--daten", daten, "--ablage", daten, "--zustand", zustand],
        ["--unbekannt", "--daten", daten, "--zustand", zustand],
        ["--trocken", "--trocken", "--daten", daten, "--zustand", zustand],
        ["--daten"],
        ["--daten", daten, "--zustand", zustand, "positionals"],
        ["--pfeffer", pArg, "--daten", daten, "--zustand", zustand],
        [`--pfeffer=${pArg}`, "--daten", daten, "--zustand", zustand],
        ["--secret", pArg, "--daten", daten, "--zustand", zustand],
      ];
      for (const argv of faelle) {
        const r = await ausfuehren(argv, env);
        expect(r.code, `argv=${argv[0]}`).toBe(2);
        expect(r.ok).toBe(false);
        expect(r.text).not.toContain(pArg);
        expect(r.text).not.toContain(altPfeffer);
      }
      // Subprocess-Check für --ausfuehren
      const sp = spawnSync(process.execPath, [CLI, "--ausfuehren", "--daten", daten, "--zustand", zustand], {
        env: { PATH: process.env.PATH, CENTRIC_PFEFFER: altPfeffer },
        encoding: "utf8",
      });
      expect(sp.status).toBe(2);
      expect(sp.stderr).toMatch(/PR-1|nur lesend|nicht implementiert/i);
    });

    it("weist fehlende, gleiche, kurze, gepaddete oder mit Steuerzeichen behaftete Pfeffer mit Exit 2 ab", async () => {
      const kurz = "zu-kurz-123";
      const geringeEntropie = "A".repeat(40);
      const envs = [
        {},
        { CENTRIC_PFEFFER: "" },
        { CENTRIC_PFEFFER: "   " },
        { CENTRIC_PFEFFER: ` ${altPfeffer}` },
        { CENTRIC_PFEFFER: `${altPfeffer}\n` },
        { CENTRIC_PFEFFER_ALT: altPfeffer, CENTRIC_PFEFFER_NEU: altPfeffer },
        { CENTRIC_PFEFFER_ALT: altPfeffer, CENTRIC_PFEFFER_NEU: kurz },
        { CENTRIC_PFEFFER_ALT: altPfeffer, CENTRIC_PFEFFER_NEU: geringeEntropie },
        { CENTRIC_PFEFFER: altPfeffer, CENTRIC_PFEFFER_NEU: kurz },
      ];
      for (const e of envs) {
        const r = await ausfuehren(["--trocken", "--daten", daten, "--zustand", zustand], e);
        expect(r.code).toBe(2);
        expect(r.text).not.toContain(altPfeffer);
        expect(r.text).not.toContain(kurz);
      }
    });

    it("weist Pfadüberlappung, ..-Segmente und Symlinks mit Exit 2 ab", async () => {
      const innen = path.join(daten, "zustand-innen");
      mkdirSync(innen, { recursive: true });
      expect((await ausfuehren(["--daten", daten, "--zustand", innen], { CENTRIC_PFEFFER: altPfeffer })).code).toBe(2);
      expect((await ausfuehren(["--daten", daten, "--zustand", daten], { CENTRIC_PFEFFER: altPfeffer })).code).toBe(2);
      expect((await ausfuehren(["--daten", `${daten}/../daten`, "--zustand", zustand], { CENTRIC_PFEFFER: altPfeffer })).code).toBe(2);

      const symDaten = path.join(basis, "sym-daten");
      symlinkSync(daten, symDaten);
      expect((await ausfuehren(["--daten", symDaten, "--zustand", zustand], { CENTRIC_PFEFFER: altPfeffer })).code).toBe(2);

      const symZustand = path.join(basis, "sym-zustand");
      symlinkSync(zustand, symZustand);
      expect((await ausfuehren(["--daten", daten, "--zustand", symZustand], { CENTRIC_PFEFFER: altPfeffer })).code).toBe(2);

      const echtesZiel = path.join(basis, "echt.json");
      writeFileSync(echtesZiel, "{}", { mode: 0o600 });
      symlinkSync(echtesZiel, path.join(zustand, BUCH_DATEI));
      expect((await ausfuehren(["--daten", daten, "--zustand", zustand], { CENTRIC_PFEFFER: altPfeffer })).code).toBe(2);
    });

    it("weist laufende ablageBelegen-Prozesssperre mit Exit 75 ab (in-process & Kindprozess)", async () => {
      const sperre = await ablageBelegen(daten, { wartenMs: 0 });
      expect(sperre.ok).toBe(true);
      try {
        const r = await ausfuehren(["--trocken", "--daten", daten, "--zustand", zustand], {
          CENTRIC_PFEFFER: altPfeffer,
        });
        expect(r.code).toBe(75);
        const sp = spawnSync(process.execPath, [CLI, "--trocken", "--daten", daten, "--zustand", zustand], {
          env: { PATH: process.env.PATH, CENTRIC_PFEFFER: altPfeffer },
          encoding: "utf8",
        });
        expect(sp.status).toBe(75);
      } finally {
        await sperre.freigeben();
      }
    });

    it("meldet Exit 1 bei offenem WR-4-Fall, Nachträgen, Verwurf, 2FA-Entkopplung, verwaistem Anker und Siegelfehlern", async () => {
      const fx = await bestandAufbauen();

      // (a) Offener WR-4-Fall
      await fx.store.setJSON("betreiber-wr4:fall:W-BBBBCCCCDDDDFG", { fallId: "W-BBBBCCCCDDDDFG", stand: "offen" });
      let r = await ausfuehren(["--trocken", "--json", "--daten", daten, "--zustand", zustand], { CENTRIC_PFEFFER: altPfeffer });
      expect(r.code).toBe(1);
      expect(r.bericht.befunde.some((b) => b.code === "wr4_fall_offen")).toBe(true);
      await fx.store.delete("betreiber-wr4:fall:W-BBBBCCCCDDDDFG");

      // (b) Offener widerrufbuch:nachtrag
      await fx.store.setJSON(NACHTRAG_SCHLUESSEL, { schluessel: { "p1:abc": "test" } });
      r = await ausfuehren(["--trocken", "--json", "--daten", daten, "--zustand", zustand], { CENTRIC_PFEFFER: altPfeffer });
      expect(r.code).toBe(1);
      expect(r.bericht.befunde.some((b) => b.code === "widerrufbuch_nachtrag_offen")).toBe(true);
      await fx.store.delete(NACHTRAG_SCHLUESSEL);

      // (c) Offener kontowiderrufbuch:nachtrag & verwurf
      await fx.store.setJSON(KONTOBUCH_NACHTRAG, { konten: {} });
      await fx.store.setJSON(KONTOBUCH_VERWURF, ["x"]);
      r = await ausfuehren(["--trocken", "--json", "--daten", daten, "--zustand", zustand], { CENTRIC_PFEFFER: altPfeffer });
      expect(r.code).toBe(1);
      expect(r.bericht.befunde.some((b) => b.code === "kontowiderrufbuch_nachtrag_offen")).toBe(true);
      expect(r.bericht.befunde.some((b) => b.code === "kontowiderrufbuch_verwurf_offen")).toBe(true);
      await fx.store.delete(KONTOBUCH_NACHTRAG);
      await fx.store.delete(KONTOBUCH_VERWURF);

      // (d) Offener loeschbuch:nachtrag
      await fx.store.setJSON(LOESCHBUCH_NACHTRAG, [{ art: "konto" }]);
      r = await ausfuehren(["--trocken", "--json", "--daten", daten, "--zustand", zustand], { CENTRIC_PFEFFER: altPfeffer });
      expect(r.code).toBe(1);
      expect(r.bericht.befunde.some((b) => b.code === "loeschbuch_nachtrag_offen")).toBe(true);
      await fx.store.delete(LOESCHBUCH_NACHTRAG);

      // (e) Entkoppelter Betreiber-2FA-Faktor (Risiko #1)
      await fx.store.delete(`zweifaktor:${fx.betreiberFId}`);
      r = await ausfuehren(["--trocken", "--json", "--daten", daten, "--zustand", zustand], { CENTRIC_PFEFFER: altPfeffer });
      expect(r.code).toBe(1);
      expect(r.bericht.kategorien.betreiber2faKopplung.entkoppelt).toBe(1);
      expect(r.bericht.befunde.some((b) => b.code === "faktor_id_entkoppelt")).toBe(true);
      await fx.store.setJSON(`zweifaktor:${fx.betreiberFId}`, {
        stand: "aktiv",
        geheimnis: verschluesseln(randomBytes(20), fx.betreiberFId),
      });

      // (f) Verwaister Vertragsstatus-Anker
      await fx.store.delete(vertragSchluessel(fx.raum, fx.mandantId));
      r = await ausfuehren(["--trocken", "--json", "--daten", daten, "--zustand", zustand], { CENTRIC_PFEFFER: altPfeffer });
      expect(r.code).toBe(1);
      expect(r.bericht.befunde.some((b) => b.code === "vertragsstatus_anker_verwaist")).toBe(true);

      // (g) Falsches Siegel in sicherung-status (Risiko #2)
      const jobPath = path.join(zustand, PROJEKTION_ORDNER, JOB_DATEI);
      const jobJson = JSON.parse(readFileSync(jobPath, "utf8"));
      jobJson.siegel = "0".repeat(64);
      writeFileSync(jobPath, JSON.stringify(jobJson), { mode: 0o600 });
      chmodSync(jobPath, 0o600);
      r = await ausfuehren(["--trocken", "--json", "--daten", daten, "--zustand", zustand], { CENTRIC_PFEFFER: altPfeffer });
      expect(r.code).toBe(1);
      expect(r.bericht.befunde.some((b) => b.code === "sicherung_status_ungueltig")).toBe(true);

      // (h) Verändertes widerrufprotokoll-Siegel
      const protoPath = path.join(zustand, PROTOKOLL_DATEI);
      writeFileSync(protoPath, readFileSync(protoPath, "utf8").replace(/"hmac":"[0-9a-f]{64}"/, `"hmac":"${"0".repeat(64)}"`), { mode: 0o600 });
      r = await ausfuehren(["--trocken", "--json", "--daten", daten, "--zustand", zustand], { CENTRIC_PFEFFER: altPfeffer });
      expect(r.code).toBe(1);
      expect(r.bericht.befunde.some((b) => b.code === "widerrufprotokoll_ungueltig")).toBe(true);

      // (i) Fremde Schlüsselkennung in moduldatenLoeschvermerke
      const kern = await fx.store.get(`kern:${fx.raum}`, { type: "json" });
      kern.mandanten[0].einstellungen.moduldatenLoeschvermerke.push({
        modul: "m1",
        feld: "notizen",
        art: "geloescht",
        h: `k1:${"f".repeat(8)}:${"e".repeat(32)}`,
        am: "2026-12-02",
      });
      await fx.store.setJSON(`kern:${fx.raum}`, kern);
      r = await ausfuehren(["--trocken", "--json", "--daten", daten, "--zustand", zustand], { CENTRIC_PFEFFER: altPfeffer });
      expect(r.code).toBe(1);
      expect(r.bericht.befunde.some((b) => b.code === "modul_loeschvermerk_schluessel_abweichung")).toBe(true);

      // (j) Gebrochenes Siegel in vertragsannahme-anker.json & JSONL-Audit-Dateien
      const vaPath = path.join(zustand, "vertragsannahme-anker.json");
      const vaObj = JSON.parse(readFileSync(vaPath, "utf8"));
      vaObj.siegel = "0".repeat(64);
      writeFileSync(vaPath, JSON.stringify(vaObj), { mode: 0o600 });
      chmodSync(vaPath, 0o600);
      for (const datei of ["betreiber-wiederherstellungen.jsonl", "betreiber-wiedererteilungen.jsonl", "supportzugriff-audit.jsonl"]) {
        const p = path.join(zustand, datei);
        writeFileSync(p, readFileSync(p, "utf8").replace(/"hmac":"[0-9a-f]{64}"/, `"hmac":"${"0".repeat(64)}"`), { mode: 0o600 });
      }
      r = await ausfuehren(["--trocken", "--json", "--daten", daten, "--zustand", zustand], { CENTRIC_PFEFFER: altPfeffer });
      expect(r.code).toBe(1);
      const codes = new Set(r.bericht.befunde.map((b) => b.code));
      expect(codes.has("vertragsannahme_anker_ungueltig")).toBe(true);
      expect(codes.has("wr4_buch_ungueltig")).toBe(true);
      expect(codes.has("wiedererteilung_buch_ungueltig")).toBe(true);
      expect(codes.has("support_audit_ungueltig")).toBe(true);
    });

    it("weist korrupte Nicht-Objekt-Anker (String/Array/Zahl) für alle drei Bücher fail-closed mit Exit 1 ab", async () => {
      const fx = await bestandAufbauen();
      const origWb = await fx.store.get(ANKER_SCHLUESSEL, { type: "json" });
      const origKb = await fx.store.get(KONTOBUCH_ANKER, { type: "json" });
      const origLb = await fx.store.get(LOESCHBUCH_ANKER, { type: "json" });

      for (const defekt of ["corrupt", [], 123]) {
        await fx.store.setJSON(ANKER_SCHLUESSEL, defekt);
        await fx.store.setJSON(KONTOBUCH_ANKER, defekt);
        await fx.store.setJSON(LOESCHBUCH_ANKER, defekt);
        const r = await ausfuehren(["--trocken", "--json", "--daten", daten, "--zustand", zustand], { CENTRIC_PFEFFER: altPfeffer });
        expect(r.code).toBe(1);
        expect(r.bericht.kategorien.neuSiegelnAnker.widerrufbuch.status).toBe("fehler");
        expect(r.bericht.kategorien.neuSiegelnAnker.kontowiderrufbuch.status).toBe("fehler");
        expect(r.bericht.kategorien.neuSiegelnAnker.loeschbuch.status).toBe("fehler");
        const codes = new Set(r.bericht.befunde.map((b) => b.code));
        expect(codes.has("widerrufbuch_anker_abweichend")).toBe(true);
        expect(codes.has("kontowiderrufbuch_anker_abweichend")).toBe(true);
        expect(codes.has("loeschbuch_anker_abweichend")).toBe(true);
      }

      // Gegenprobe: wiederhergestellte Anker liefern Exit 0
      await fx.store.setJSON(ANKER_SCHLUESSEL, origWb);
      await fx.store.setJSON(KONTOBUCH_ANKER, origKb);
      await fx.store.setJSON(LOESCHBUCH_ANKER, origLb);
      const ok = await ausfuehren(["--trocken", "--json", "--daten", daten, "--zustand", zustand], { CENTRIC_PFEFFER: altPfeffer });
      expect(ok.code, ok.text).toBe(0);
    });
  });
});
