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
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";

import { getStore } from "../server/lib/ablage.mjs";
import { ablageBelegen } from "../server/lib/prozesssperre.mjs";
import {
  pfefferGegenpruefen,
  pfefferAllePruefen,
  pfefferAltFuerLesen,
  pfefferLesekandidaten,
  hmacMitUebergang,
  pfefferAllePruefenMitUebergang,
} from "../server/lib/pfeffer-pruefen.mjs";
import {
  base32Kodieren,
  entschluesseln,
  totp,
  verschluesseln,
  wiederherstellungErzeugen,
  zweifaktorPruefen,
  zweifaktorStand,
} from "../server/lib/zweifaktor.mjs";
import { kontoFaktorId } from "../server/lib/kontofaktor.mjs";
import { betreiberZweifaktorId, rollenZweifaktorId } from "../server/lib/betreiber-zweifaktor.mjs";
import { ablageSchluessel, findeKonto, neuHash } from "../server/lib/codes.mjs";
import { accountSchluessel, accountLesenPerMail, accountLesenPerMailStreng, kontoIdSchluessel, mitgliedSchluessel } from "../server/lib/accounts.mjs";
import {
  buchLesen,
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
  kontobuchLesen,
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
  loeschbuchLesen,
  loeschbuchNeu,
  loeschbuchSchreiben,
  eintragAnhaengen,
  LOESCHBUCH_ANKER,
  LOESCHBUCH_NACHTRAG,
  LOESCHBUCH_STAND,
} from "../server/lib/loeschbuch.mjs";
import { loeschvermerkHash, loeschvermerkeAnwenden, personPseudonym } from "../server/lib/modulschreibwege.mjs";
import { kontaktBezug } from "../server/lib/lohnfreigabe-eigenkontakt.mjs";
import { zugangKennung } from "../server/lib/lohnfreigabe-zugang.mjs";
import { quittungAusstellen, standardWiederherstellen } from "../server/lib/lohn-standard.mjs";
import { anspruchsAdresse } from "../server/lib/provisionierung.mjs";
import { adressWert, adresseBestaetigt, bestaetigtSchluessel } from "../server/lib/mailbestaetigung.mjs";
import { registerLeer, registerAnkerLesen, registerAnkerPruefen, registerAnkerSchreiben } from "../server/lib/regelregister.mjs";
import { REGISTER_SCHLUESSEL } from "../server/lib/regelregister-ablage.mjs";
import { vertragAnlegen } from "../server/lib/vertragsstatus.mjs";
import { vertragAnkerLesen, vertragAnkerPruefen, vertragAnkerSchreiben, vertragSchluessel } from "../server/lib/vertragsstatus-ablage.mjs";
import { unterlagenFuerPruefungen, annehmen } from "../server/lib/vertragsannahme.mjs";
import {
  annahmeAnkerKennung,
  annahmeAnkerSelbstpruefungMitStand,
  annahmeSchreibenVerankert,
} from "../server/lib/vertragsannahme-anker.mjs";
import { wr4BuchLesen, wr4BuchSchreiben, wr4RegisterHash } from "../server/lib/betreiber-wiederherstellung.mjs";
import { vorgangsbuchLesen, vorgangsbuchSchreiben } from "../server/lib/betreiber-wiedererteilung.mjs";
import { supportAuditLesen, supportAuditSchreiben } from "../server/lib/supportzugriff.mjs";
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
    it("weist --ausfuehren, --rollback, unbekanntes --modus und ungültige CLI-Flags mit Exit 2 ab", async () => {
      const env = { CENTRIC_PFEFFER: altPfeffer };
      const pArg = "GEHEIM-NICHT-LOGGEN-123456";
      const faelle = [
        ["--ausfuehren", "--daten", daten, "--zustand", zustand],
        ["--rollback", "--daten", daten, "--zustand", zustand],
        ["--trocken", "--modus", "unbekannt-modus", "--daten", daten, "--zustand", zustand],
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
      // Subprocess-Check für --ausfuehren ohne Pflicht-Flags und unbekannten --modus
      const sp = spawnSync(process.execPath, [CLI, "--ausfuehren", "--daten", daten, "--zustand", zustand], {
        env: { PATH: process.env.PATH, CENTRIC_PFEFFER: altPfeffer },
        encoding: "utf8",
      });
      expect(sp.status).toBe(2);
      expect(sp.stderr).toMatch(/hart-schnitt|dual-uebergang|bestaetigung|backup-dir/i);

      const spBadModus = spawnSync(process.execPath, [CLI, "--trocken", "--modus", "unbekannt-modus", "--daten", daten, "--zustand", zustand], {
        env: { PATH: process.env.PATH, CENTRIC_PFEFFER: altPfeffer },
        encoding: "utf8",
      });
      expect(spBadModus.status).toBe(2);
      expect(spBadModus.stderr).toMatch(/hart-schnitt|dual-uebergang|Unbekannter Wert/i);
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

  /* ------------------------------------------------------------------------
     Hilfsfunktion für T3/T5/T6/T7: erweiterter Bestand mit anonymisierter Person,
     Lohnfreigabe-Kennung, Löschlauf, .env-Datei & TOTP-Klartexten zum Vergleich.
     ------------------------------------------------------------------------ */
  async function vollstaendigeUmgebungAufbauen() {
    const fx = await bestandAufbauen();
    const envPfad = path.join(basis, "app.env");
    writeFileSync(envPfad, `NODE_ENV=production\nCENTRIC_PFEFFER="${altPfeffer}"\nANDERER_WERT=bleibt\n`, { mode: 0o600 });

    const emailA = "synthetisch-alpha@example.invalid";
    const emailB = "synthetisch-beta@example.invalid";
    const codeBetreiber = "SYNTH-BETREIBER-CODE-0001";
    const codeLeitung = "SYNTH-LEITUNG-CODE-0002";
    const accountIdA = "a_SynthAccountAlpha01";
    const nowMs = Date.parse("2026-12-31T06:00:00.000Z");

    // Mitgliedschaft mit mandantId + person, damit kw- Zuordnung über bestätigtes Konto läuft
    await fx.store.setJSON(mitgliedSchluessel(accountIdA, fx.raum), {
      status: "aktiv",
      mandantId: fx.mandantId,
      person: "p-1",
      generation: 1,
    });
    // Zusätzliche anonyme Person + Löschlauf + Lohnfreigabe-Kennung + Modulprotokoll-Pseudonym
    const kern = await fx.store.get(`kern:${fx.raum}`, { type: "json" });
    const m = kern.mandanten[0];
    const kwAlt = kontaktBezug("lf-synth-1", emailA, altPfeffer);
    m.personen[0].lohnfreigabe = { kennung: "lf-synth-1", nachweis: { kontakt: kwAlt } };
    m.personen.push({ id: "p-anon", anonym: true });
    m.aufbewahrung = { zuletztGeraeumt: "2026-12-10T02:00:00.000Z" };
    const psAnonAlt = personPseudonym(fx.mandantId, "p-anon");
    m.einstellungen.modulprotokoll.push({ art: "bereichsprotokoll", von: psAnonAlt, zuordnungen: [{ person: psAnonAlt, tag: "2026-12-01" }] });
    await fx.store.setJSON(`kern:${fx.raum}`, kern);

    // Löschlauf-Eintrag ins Löschbuch ergänzen
    const lb = await loeschbuchLesen(zustand, { pfeffer: altPfeffer });
    eintragAnhaengen(lb, { art: "loeschlauf", raum: fx.raum, mandantId: fx.mandantId, tag: "2026-12-10" }, "2026-12-10", altPfeffer);
    await loeschbuchSchreiben(zustand, lb, { pfeffer: altPfeffer });
    await fx.store.setJSON(LOESCHBUCH_ANKER, { id: lb.id });

    // Echte widerrufstand.mjs-personsperre-Zeile (mit `wer` + gepaarter `personfrei`) ergänzen
    const kb = await kontobuchLesen(zustand, { pfeffer: altPfeffer });
    const spKey = randomBytes(32).toString("hex");
    kb.personsperre[spKey] = {
      am: "2026-12-01T00:00:00.000Z",
      grund: "ruhe",
      wer: personKennung(fx.raum, fx.mandantId, "p-1", altPfeffer),
      art: "ruht",
      ab: "2026-12-01",
    };
    await kontobuchSchreiben(zustand, kb, { pfeffer: altPfeffer });
    await fx.store.setJSON(KONTOBUCH_ANKER, { id: kb.id });

    // Aktiver Testanspruch via anspruchsAdresse(emailA)
    const ansp = anspruchsAdresse(emailA);
    await fx.store.setJSON(`testanspruch:${accountSchluessel(ansp).slice("account:".length)}`, { accountId: accountIdA });

    // Vorherige Mail- & Unzustellbar-Werte mit echtem HMAC aus emailA
    const personHash = sha256("p-1").slice(0, 24);
    await fx.store.setJSON(`mailbest:${fx.raum}:${fx.mandantId}:${personHash}`, {
      adresse: adressWert(emailA),
      am: "2026-12-01",
    });
    const unzAlt = createHash("sha256");
    void unzAlt;
    const { createHmac: hmacFn } = await import("node:crypto");
    await fx.store.setJSON(`unzustellbar:${fx.raum}:${fx.mandantId}:${personHash}`, {
      adresse: hmacFn("sha256", altPfeffer).update(`unzustellbar:${emailA.toLowerCase()}`).digest("hex").slice(0, 32),
      ursache: "empfaenger",
      zeit: 1,
    });

    // TOTP-Codes vor Rotation erfassen
    const totpVorher = new Map();
    for (const [label, fId] of [
      ["betreiber", fx.betreiberFId],
      ["rolle", fx.rollenFId],
      ["konto", fx.kontoFIdA],
    ]) {
      const zf = await fx.store.get(`zweifaktor:${fId}`, { type: "json" });
      const klar = entschluesseln(zf.geheimnis, fId);
      expect(klar).not.toBeNull();
      totpVorher.set(label, totp(klar, nowMs));
      if (zf.wechsel?.geheimnis) {
        const wKlar = entschluesseln(zf.wechsel.geheimnis, fId);
        expect(wKlar).not.toBeNull();
        totpVorher.set(`${label}.wechsel`, totp(wKlar, nowMs));
      }
    }

    const quittungAlt = quittungAusstellen({
      mandantId: fx.mandantId,
      raum: fx.raum,
      ab: "2027-01",
      eingefuehrtAm: "2026-12-15T10:00:00.000Z",
    });

    return {
      ...fx,
      envPfad,
      emailA,
      emailB,
      codeBetreiber,
      codeLeitung,
      accountIdA,
      nowMs,
      totpVorher,
      quittungAlt,
      personHash,
    };
  }

  /* ------------------------------------------------------------------------
     T3 — Vollständiger Roundtrip hart-schnitt (CLI + gekoppelte Betreiber-2FA-ID)
     ------------------------------------------------------------------------ */
  describe("T3: Roundtrip hart-schnitt", () => {
    it("rotiert alle re-keybaren Artefakte, Anker, Bücher und JSONLs verlustfrei auf NEU (Exit 0, ALT ungültig, 0 Leaks)", async () => {
      const fx = await vollstaendigeUmgebungAufbauen();
      const backupDir = path.join(basis, "backup-t3");
      const trocken = await ausfuehren(["--trocken", "--json", "--daten", daten, "--zustand", zustand], {
        CENTRIC_PFEFFER_ALT: altPfeffer,
        CENTRIC_PFEFFER_NEU: neuPfeffer,
      });
      expect(trocken.code, trocken.text).toBe(0);

      const res = await ausfuehren([
        "--ausfuehren", "--modus", "hart-schnitt", "--bestaetigung", "JA", "--json",
        "--daten", daten, "--zustand", zustand,
        "--backup-dir", backupDir, "--env-datei", fx.envPfad,
        "--aktenzeichen", "OP13-T3-01",
        "--trocken-abdruck", trocken.bericht.trockenAbdruck,
      ], {
        CENTRIC_PFEFFER_ALT: altPfeffer,
        CENTRIC_PFEFFER_NEU: neuPfeffer,
      });
      expect(res.code, res.text).toBe(0);
      expect(res.ok).toBe(true);
      expect(res.bericht.status).toBe("COMMIT");
      expect(res.bericht.bereitsRotiert).toBe(false);

      // Dateirechte im Backup-Verzeichnis (0700 / 0600)
      expect(statSync(backupDir).mode & 0o777).toBe(0o700);
      for (const f of ["manifest.json", "manifest.env", "SHA256SUMS", "ROTATION-JOURNAL.json", "env.vor-rotation"]) {
        expect(statSync(path.join(backupDir, f)).mode & 0o777, f).toBe(0o600);
      }

      // 0-Leak-Prüfung auf Ausgabe, Manifest, Journal & neuem Zustand
      pruefeKeinLeak(res.text, fx.secrets);
      for (const f of ["manifest.json", "manifest.env", "ROTATION-JOURNAL.json"]) {
        const inhalt = readFileSync(path.join(backupDir, f), "utf8");
        for (const s of fx.secrets) expect(inhalt, `${f} leakt Geheimnis`).not.toContain(s);
      }
      for (const f of readdirSync(zustand, { withFileTypes: true })) {
        if (!f.isFile()) continue;
        const inhalt = readFileSync(path.join(zustand, f.name), "utf8");
        for (const s of fx.secrets) expect(inhalt, `zustand/${f.name} leakt Geheimnis`).not.toContain(s);
      }

      // pfefferAllePruefen: NEU PASS (100 % v2), ALT FAIL
      const prNeu = await pfefferAllePruefen(fx.store, neuPfeffer);
      const prAlt = await pfefferAllePruefen(fx.store, altPfeffer);
      expect(prNeu.bestanden).toBe(true);
      expect(prNeu.gesamt).toBe(4);
      expect(prNeu.ok).toBe(4);
      expect(prNeu.versionen).toEqual({ v1: 0, v2: 4, unbekannt: 0 });
      expect(prAlt.bestanden).toBe(false);

      // --nur-pruefen: NEU Exit 0, ALT Exit 3
      const nurNeu = await ausfuehren(["--nur-pruefen", "--json", "--daten", daten, "--zustand", zustand], {
        CENTRIC_PFEFFER: neuPfeffer,
      });
      expect(nurNeu.code, nurNeu.text).toBe(0);
      const nurAlt = await ausfuehren(["--nur-pruefen", "--json", "--daten", daten, "--zustand", zustand], {
        CENTRIC_PFEFFER: altPfeffer,
      });
      expect(nurAlt.code).toBe(3);

      // TOTP-Codes unter NEU identisch zu vor der Rotation + WH-Codes hart entwertet
      process.env.CENTRIC_PFEFFER = neuPfeffer;
      for (const [label, fId] of [
        ["betreiber", fx.betreiberFId],
        ["rolle", fx.rollenFId],
        ["konto", fx.kontoFIdA],
      ]) {
        const zf = await fx.store.get(`zweifaktor:${fId}`, { type: "json" });
        expect(zf.geheimnis.v).toBe(2);
        const klar = entschluesseln(zf.geheimnis, fId);
        expect(klar).not.toBeNull();
        expect(totp(klar, fx.nowMs)).toBe(fx.totpVorher.get(label));
        if (zf.wechsel?.geheimnis) {
          expect(zf.wechsel.geheimnis.v).toBe(2);
          const wKlar = entschluesseln(zf.wechsel.geheimnis, fId);
          expect(totp(wKlar, fx.nowMs)).toBe(fx.totpVorher.get(`${label}.wechsel`));
        }
        const st = await zweifaktorStand(fx.store, fId, fx.nowMs);
        expect(st.wiederherstellungUebrig).toBe(0);
        expect(st.wiederherstellungNeuNoetig).toBe(true);
      }

      // Accounts p1 unter NEU erreichbar, testanspruch migriert & verwaiste entfernt
      const neuAccKeyA = accountSchluessel(fx.emailA);
      const neuAccKeyB = accountSchluessel(fx.emailB);
      expect((await fx.store.get(neuAccKeyA, { type: "json" })).id).toBe(fx.accountIdA);
      expect((await fx.store.get(neuAccKeyB, { type: "json" })).status).toBe("aktiv");
      expect((await fx.store.get(kontoIdSchluessel(fx.accountIdA), { type: "json" })).schluessel).toBe(neuAccKeyA);
      expect((await fx.store.list({ prefix: "testanspruch:" })).blobs).toHaveLength(1);

      // Alte p1:-Codes gesperrt, Ephemera geräumt, mailbest & unzustellbar unter NEU gültig
      expect((await fx.store.get(`konto:${fx.betreiberSchl}`, { type: "json" })).gesperrt).toBe(true);
      expect((await fx.store.list({ prefix: "zweifaktor-nachweis:" })).blobs).toHaveLength(0);
      expect((await fx.store.list({ prefix: "mailbestcode:" })).blobs).toHaveLength(0);
      expect((await fx.store.get(`mailbest:${fx.raum}:${fx.mandantId}:${fx.personHash}`, { type: "json" })).adresse)
        .toBe(adressWert(fx.emailA));
      const { createHmac: hmacFn } = await import("node:crypto");
      expect((await fx.store.get(`unzustellbar:${fx.raum}:${fx.mandantId}:${fx.personHash}`, { type: "json" })).adresse)
        .toBe(hmacFn("sha256", neuPfeffer).update(`unzustellbar:${fx.emailA.toLowerCase()}`).digest("hex").slice(0, 32));

      // Lohnfreigabe kw-/z1:, Modulprotokoll ps:, Löschvermerk-Sperre (fail-closed 503!)
      const kernNeu = await fx.store.get(`kern:${fx.raum}`, { type: "json" });
      const mNeu = kernNeu.mandanten[0];
      expect(mNeu.personen[0].lohnfreigabe.nachweis.kontakt).toBe(kontaktBezug("lf-synth-1", fx.emailA, neuPfeffer));
      expect(mNeu.monatsabschluss["2026-11"].freigabe.wer.zugang).toBe(zugangKennung({ art: "konto", roh: fx.accountIdA }));
      expect(mNeu.einstellungen.modulprotokoll[1].von).toBe(personPseudonym(fx.mandantId, "p-anon"));
      expect(mNeu.einstellungen.loeschvermerkRotation?.altKeyId).toMatch(/^[0-9a-f]{8}$/);
      const lvCheck = loeschvermerkeAnwenden(mNeu, mNeu, undefined, { sicherungsZeit: "2026-11-30T00:00:00.000Z" });
      expect(lvCheck.unpruefbar).toBe(1);

      // Lohn-Standard-Quittung: ALT abgelehnt, NEU akzeptiert
      const mOhneStd = { ...mNeu, einstellungen: { ...mNeu.einstellungen } };
      delete mOhneStd.einstellungen.lohnFreigabeStandard;
      const wAlt = standardWiederherstellen(mOhneStd, { wiederherstellen: fx.quittungAlt }, fx.raum, new Date("2026-12-31T06:00:00Z"), "2026-12-31");
      expect(wAlt.code).toBe("STANDARD_QUITTUNG");
      const quittungNeu = quittungAusstellen({ mandantId: fx.mandantId, raum: fx.raum, ab: "2027-01", eingefuehrtAm: "2026-12-15T10:00:00.000Z" });
      const wNeu = standardWiederherstellen(mOhneStd, { wiederherstellen: quittungNeu }, fx.raum, new Date("2026-12-31T06:00:00Z"), "2026-12-31");
      expect(wNeu.code).not.toBe("STANDARD_QUITTUNG");

      // Alle 3 Anker (inkl. neu verkettetem Vertragsannahme-Anker) PASS mit NEU
      const regStand = await fx.store.get(REGISTER_SCHLUESSEL, { type: "json" });
      const regAnker = await registerAnkerLesen({ zustandVerz: zustand, pfeffer: neuPfeffer });
      expect(registerAnkerPruefen(regStand, regAnker, { pfeffer: neuPfeffer }).ok).toBe(true);
      const vs = await fx.store.get(vertragSchluessel(fx.raum, fx.mandantId), { type: "json" });
      const vsAnker = await vertragAnkerLesen({ zustandVerz: zustand, pfeffer: neuPfeffer });
      expect(vertragAnkerPruefen(vs, vsAnker, { pfeffer: neuPfeffer }).ok).toBe(true);
      const vaCheck = await annahmeAnkerSelbstpruefungMitStand({
        zustandVerz: zustand,
        pfeffer: neuPfeffer,
        erwarteDatei: true,
        store: fx.store,
      });
      expect(vaCheck.selbstpruefung.ok).toBe(true);
      expect(vaCheck.selbstpruefung.nachweise).toBe(2);
      const vaObj = JSON.parse(readFileSync(path.join(zustand, "vertragsannahme-anker.json"), "utf8"));
      const vaNeuKey = annahmeAnkerKennung(fx.raum, fx.mandantId, neuPfeffer);
      expect(vaObj.annahmen[vaNeuKey].nachweise.every((n) => n.vertragsId === vaNeuKey)).toBe(true);

      // Bücher & JSONLs mit NEU ok; WR-4-Register geleert; sicherung-status ehrlich entfernt
      const wbNeu = await buchLesen(zustand, { pfeffer: neuPfeffer });
      expect(Object.keys(wbNeu.verwalter)).toHaveLength(1);
      expect(Object.keys(wbNeu.betriebe)).toHaveLength(1);
      expect(Object.keys(wbNeu.regime)).toHaveLength(1);
      expect(res.bericht.zaehler.einwegUnmigrierbar.widerrufbuchEintraege).toBe(1);
      const kbNeu = await kontobuchLesen(zustand, { pfeffer: neuPfeffer });
      expect(Object.keys(kbNeu.konten)).toHaveLength(1);
      expect(Object.keys(kbNeu.mitglieder)).toHaveLength(1);
      expect(Object.keys(kbNeu.faktorpflicht)).toHaveLength(1);
      expect(Object.keys(kbNeu.personsperre)).toHaveLength(1);
      const spNeu = Object.values(kbNeu.personsperre)[0];
      expect(spNeu.wer).toBe(personKennung(fx.raum, fx.mandantId, "p-1", neuPfeffer));
      expect(res.bericht.zaehler.einwegUnmigrierbar.kontobuchPersonsperreVerwaist).toBe(1);
      expect(res.bericht.zaehler.einwegUnmigrierbar.kontobuchEinweg).toEqual({
        passwoerter: 1,
        abgeloest: 1,
        vorgemerkt: 1,
        verworfen: 0,
      });
      const lbNeu = await loeschbuchLesen(zustand, { pfeffer: neuPfeffer });
      expect(lbNeu.eintraege).toHaveLength(2);
      expect(res.bericht.zaehler.einwegUnmigrierbar.loeschbuchEintraegeNichtReKeybar).toBe(1);
      expect((await fx.store.get("betreiber-wr4:register", { type: "json" })).eintraege).toEqual([]);
      expect(res.bericht.zaehler.einwegUnmigrierbar.wr4RegisterHashes).toBe(1);
      expect((await wr4BuchLesen({ verz: zustand })).ok).toBe(true);
      expect(await vorgangsbuchLesen(zustand)).toHaveLength(1);
      expect(await supportAuditLesen({ verz: zustand })).toHaveLength(1);
      expect(nurNeu.bericht.kategorien.neuSiegelnAnker.sicherungStatus.status).toBe("fehlt");

      // .env atomar aktualisiert mit erhaltenem Quoting und Modus 0600
      expect(statSync(fx.envPfad).mode & 0o777).toBe(0o600);
      const envNeuText = readFileSync(fx.envPfad, "utf8");
      expect(envNeuText).toBe(`NODE_ENV=production\nCENTRIC_PFEFFER="${neuPfeffer}"\nANDERER_WERT=bleibt\n`);
    });

    it("migriert gekoppelte Betreiber- und Rollen-2FA-Faktor-IDs atomar mit AAD-Umbindung", async () => {
      const fx = await vollstaendigeUmgebungAufbauen();
      process.env.CENTRIC_PFEFFER = neuPfeffer;
      const betreiberSchlNeu = ablageSchluessel(fx.codeBetreiber);
      const leitungSchlNeu = ablageSchluessel(fx.codeLeitung);
      const betreiberFIdNeu = betreiberZweifaktorId(betreiberSchlNeu);
      const rollenFIdNeu = rollenZweifaktorId(leitungSchlNeu);
      const leitungSchlAlt = ablageSchluessel(fx.codeLeitung);
      // leitungSchlAlt mit ALT berechnen
      process.env.CENTRIC_PFEFFER = altPfeffer;
      const leitungAlt = ablageSchluessel(fx.codeLeitung);
      void leitungSchlAlt;

      const backupDir = path.join(basis, "backup-t3b");
      const codeZuordnung = new Map([
        [fx.betreiberSchl, betreiberSchlNeu],
        [leitungAlt, leitungSchlNeu],
      ]);
      const res = await ausfuehren([
        "--ausfuehren", "--modus", "hart-schnitt", "--bestaetigung", "JA", "--json",
        "--daten", daten, "--zustand", zustand, "--backup-dir", backupDir,
      ], {
        CENTRIC_PFEFFER_ALT: altPfeffer,
        CENTRIC_PFEFFER_NEU: neuPfeffer,
      }, { codeZuordnung });
      expect(res.code, res.text).toBe(0);
      expect(res.bericht.zaehler.betreiber2faUmgestellt).toBe(2);

      // Alte IDs entfernt, alte Konten gesperrt mit ersetztDurch & zweiterFaktor: false
      expect(await fx.store.get(`zweifaktor:${fx.betreiberFId}`, { type: "json" })).toBeNull();
      expect(await fx.store.get(`zweifaktor:${fx.rollenFId}`, { type: "json" })).toBeNull();
      const altBetrKonto = await fx.store.get(`konto:${fx.betreiberSchl}`, { type: "json" });
      expect(altBetrKonto.gesperrt).toBe(true);
      expect(altBetrKonto.ersetztDurch).toBe(betreiberSchlNeu);
      expect(altBetrKonto.zweiterFaktor).toBe(false);
      expect((await fx.store.get(`konto:${betreiberSchlNeu}`, { type: "json" })).zweiterFaktor).toBe(true);
      expect((await fx.store.get(`konto:${leitungSchlNeu}`, { type: "json" })).zweiterFaktor).toBe(true);

      // Neue Faktoren entschlüsseln NUR mit NEU + neuer ID (AAD-Prüfung!)
      process.env.CENTRIC_PFEFFER = neuPfeffer;
      const bZf = await fx.store.get(`zweifaktor:${betreiberFIdNeu}`, { type: "json" });
      const rZf = await fx.store.get(`zweifaktor:${rollenFIdNeu}`, { type: "json" });
      expect(bZf.geheimnis.v).toBe(2);
      expect(rZf.geheimnis.v).toBe(2);
      expect(rZf.wechsel.geheimnis.v).toBe(2);
      expect(entschluesseln(bZf.geheimnis, fx.betreiberFId)).toBeNull();
      expect(totp(entschluesseln(bZf.geheimnis, betreiberFIdNeu), fx.nowMs)).toBe(fx.totpVorher.get("betreiber"));
      expect(totp(entschluesseln(rZf.geheimnis, rollenFIdNeu), fx.nowMs)).toBe(fx.totpVorher.get("rolle"));
      expect(totp(entschluesseln(rZf.wechsel.geheimnis, rollenFIdNeu), fx.nowMs)).toBe(fx.totpVorher.get("rolle.wechsel"));
      expect((await pfefferAllePruefen(fx.store, neuPfeffer)).bestanden).toBe(true);
      expect((await pfefferAllePruefen(fx.store, altPfeffer)).bestanden).toBe(false);
    });
  });

  /* ------------------------------------------------------------------------
     T5 — Fehler-Injektion & automatischer Rollback
     ------------------------------------------------------------------------ */
  describe("T5: Fehler-Injektion & automatischer Rollback", () => {
    it("bricht bei manipulierter Staging-Kapsel mit Exit 3 ab, Produktivstand bleibt byte-identisch", async () => {
      const fx = await vollstaendigeUmgebungAufbauen();
      const vorDaten = baumAbdruck(daten);
      const vorZustand = baumAbdruck(zustand);
      const vorEnv = sha256(readFileSync(fx.envPfad));
      const backupDir = path.join(basis, "backup-t5a");

      const res = await ausfuehren([
        "--ausfuehren", "--modus", "hart-schnitt", "--bestaetigung", "JA", "--json",
        "--daten", daten, "--zustand", zustand, "--backup-dir", backupDir, "--env-datei", fx.envPfad,
      ], {
        CENTRIC_PFEFFER_ALT: altPfeffer,
        CENTRIC_PFEFFER_NEU: neuPfeffer,
      }, {
        onStage(phase) {
          if (phase !== "nach-rekeying") return;
          const staging = readdirSync(basis).find((n) => n.startsWith("daten.staging-"));
          const dir = path.join(basis, staging, "centric");
          const zfDateien = readdirSync(dir)
            .filter((n) => n.startsWith("zweifaktor%3A") && !n.includes("nachweis"))
            .sort();
          let manipuliert = false;
          for (const zfFile of zfDateien) {
            const p = path.join(dir, zfFile);
            const obj = JSON.parse(readFileSync(p, "utf8"));
            if (obj?.daten?.geheimnis?.tag) {
              obj.daten.geheimnis.tag = Buffer.alloc(16, 0).toString("base64");
              writeFileSync(p, JSON.stringify(obj), { mode: 0o600 });
              manipuliert = true;
              break;
            }
          }
          expect(manipuliert).toBe(true);
        },
      });
      expect(res.code).toBe(3);
      expect(res.ok).toBe(false);
      expect(baumAbdruck(daten)).toBe(vorDaten);
      expect(baumAbdruck(zustand)).toBe(vorZustand);
      expect(sha256(readFileSync(fx.envPfad))).toBe(vorEnv);
      expect((await pfefferAllePruefen(fx.store, altPfeffer)).bestanden).toBe(true);
    });

    it("rollt bei Fehler zwischen TAUSCH_DATEN und TAUSCH_ZUSTAND automatisch byte-identisch zurück", async () => {
      const fx = await vollstaendigeUmgebungAufbauen();
      const vorDaten = baumAbdruck(daten);
      const vorZustand = baumAbdruck(zustand);
      const vorEnv = sha256(readFileSync(fx.envPfad));
      const backupDir = path.join(basis, "backup-t5b");

      const res = await ausfuehren([
        "--ausfuehren", "--modus", "hart-schnitt", "--bestaetigung", "JA", "--json",
        "--daten", daten, "--zustand", zustand, "--backup-dir", backupDir, "--env-datei", fx.envPfad,
      ], {
        CENTRIC_PFEFFER_ALT: altPfeffer,
        CENTRIC_PFEFFER_NEU: neuPfeffer,
      }, {
        onStage(phase) {
          if (phase === "nach-tausch-daten") throw new Error("injizierter Fehler nach TAUSCH_DATEN");
        },
      });
      expect(res.code).not.toBe(0);
      expect(res.ok).toBe(false);
      expect(baumAbdruck(daten)).toBe(vorDaten);
      expect(baumAbdruck(zustand)).toBe(vorZustand);
      expect(sha256(readFileSync(fx.envPfad))).toBe(vorEnv);
      const journal = JSON.parse(readFileSync(path.join(backupDir, "ROTATION-JOURNAL.json"), "utf8"));
      expect(journal.status).toBe("ROLLBACK");
      const prAlt = await ausfuehren(["--nur-pruefen", "--json", "--daten", daten, "--zustand", zustand], {
        CENTRIC_PFEFFER: altPfeffer,
      });
      expect(prAlt.code, prAlt.text).toBe(0);
    });
  });

  /* ------------------------------------------------------------------------
     T6 — Manueller --rollback & Manipulationsabwehr (SHA256SUMS / Symlink)
     ------------------------------------------------------------------------ */
  describe("T6: Manueller Rollback", () => {
    it("stellt den Vorzustand byte-identisch wieder her und weist manipulierte Backups/SHA256SUMS/Symlinks ab", async () => {
      const fx = await vollstaendigeUmgebungAufbauen();
      const vorDaten = baumAbdruck(daten);
      const vorZustand = baumAbdruck(zustand);
      const vorEnv = sha256(readFileSync(fx.envPfad));
      const backupDir = path.join(basis, "backup-t6");

      const rot = await ausfuehren([
        "--ausfuehren", "--modus", "hart-schnitt", "--bestaetigung", "JA", "--json",
        "--daten", daten, "--zustand", zustand, "--backup-dir", backupDir, "--env-datei", fx.envPfad,
      ], {
        CENTRIC_PFEFFER_ALT: altPfeffer,
        CENTRIC_PFEFFER_NEU: neuPfeffer,
      });
      expect(rot.code, rot.text).toBe(0);
      expect(baumAbdruck(daten)).not.toBe(vorDaten);

      const rb = await ausfuehren([
        "--rollback", backupDir, "--bestaetigung", "JA", "--json",
        "--daten", daten, "--zustand", zustand, "--env-datei", fx.envPfad,
      ], {
        CENTRIC_PFEFFER_ALT: altPfeffer,
      });
      expect(rb.code, rb.text).toBe(0);
      expect(rb.bericht.altPruefung).toBe("ok");
      expect(baumAbdruck(daten)).toBe(vorDaten);
      expect(baumAbdruck(zustand)).toBe(vorZustand);
      expect(sha256(readFileSync(fx.envPfad))).toBe(vorEnv);

      // Manipulierte SHA256SUMS → Exit 1, nichts geändert
      const summenPfad = path.join(backupDir, "SHA256SUMS");
      const summenOrig = readFileSync(summenPfad, "utf8");
      const summenDefekt = summenOrig.replace(/^[0-9a-f]/, (c) => (c === "0" ? "1" : "0"));
      writeFileSync(summenPfad, summenDefekt, { mode: 0o600 });
      const rbTamperSum = await ausfuehren([
        "--rollback", backupDir, "--bestaetigung", "JA", "--json",
      ], { CENTRIC_PFEFFER_ALT: altPfeffer });
      expect(rbTamperSum.code).toBe(1);
      expect(baumAbdruck(daten)).toBe(vorDaten);
      writeFileSync(summenPfad, summenOrig, { mode: 0o600 });

      // Manipulierte Datei im Backup → Exit 1
      const manifestPfad = path.join(backupDir, "manifest.env");
      const manifestOrig = readFileSync(manifestPfad, "utf8");
      writeFileSync(manifestPfad, `${manifestOrig}TAMPER=1\n`, { mode: 0o600 });
      const rbTamperFile = await ausfuehren([
        "--rollback", backupDir, "--bestaetigung", "JA", "--json",
      ], { CENTRIC_PFEFFER_ALT: altPfeffer });
      expect(rbTamperFile.code).toBe(1);
      writeFileSync(manifestPfad, manifestOrig, { mode: 0o600 });

      // Symlink im Backup → Exit 2
      const ziel = path.join(basis, "sym-ziel.txt");
      writeFileSync(ziel, "x", { mode: 0o600 });
      symlinkSync(ziel, path.join(backupDir, "evil-link"));
      const rbSym = await ausfuehren([
        "--rollback", backupDir, "--bestaetigung", "JA", "--json",
      ], { CENTRIC_PFEFFER_ALT: altPfeffer });
      expect(rbSym.code).toBe(2);
    });
  });

  /* ------------------------------------------------------------------------
     T7 — Idempotenz, Pflicht-Flags, Doppel-Schutz & .prozess-Sperre
     ------------------------------------------------------------------------ */
  describe("T7: Idempotenz & Doppel-Schutz", () => {
    it("meldet beim zweiten --ausfuehren bereits-rotiert (Exit 0, 0 Writes) und erzwingt alle Schutzgates", async () => {
      const fx = await vollstaendigeUmgebungAufbauen();
      const backupDir = path.join(basis, "backup-t7");

      // Fehlende Pflicht-Flags / falsche Bestätigung / fehlende Env-Pfeffer / Schlüsselkonflikt → Exit 2
      const dritterPfeffer = randomBytes(32).toString("base64");
      const ungueltig = [
        { argv: ["--ausfuehren", "--bestaetigung", "JA", "--daten", daten, "--zustand", zustand, "--backup-dir", backupDir], env: { CENTRIC_PFEFFER_ALT: altPfeffer, CENTRIC_PFEFFER_NEU: neuPfeffer } },
        { argv: ["--ausfuehren", "--modus", "hart-schnitt", "--daten", daten, "--zustand", zustand, "--backup-dir", backupDir], env: { CENTRIC_PFEFFER_ALT: altPfeffer, CENTRIC_PFEFFER_NEU: neuPfeffer } },
        { argv: ["--ausfuehren", "--modus", "hart-schnitt", "--bestaetigung", "ja", "--daten", daten, "--zustand", zustand, "--backup-dir", backupDir], env: { CENTRIC_PFEFFER_ALT: altPfeffer, CENTRIC_PFEFFER_NEU: neuPfeffer } },
        { argv: ["--ausfuehren", "--modus", "hart-schnitt", "--bestaetigung", "JA", "--daten", daten, "--zustand", zustand], env: { CENTRIC_PFEFFER_ALT: altPfeffer, CENTRIC_PFEFFER_NEU: neuPfeffer } },
        { argv: ["--ausfuehren", "--modus", "dual-uebergang", "--bestaetigung", "JA", "--daten", daten, "--zustand", zustand, "--backup-dir", backupDir], env: { CENTRIC_PFEFFER: dritterPfeffer, CENTRIC_PFEFFER_ALT: altPfeffer, CENTRIC_PFEFFER_NEU: neuPfeffer } },
        { argv: ["--ausfuehren", "--modus", "dual-uebergang", "--bestaetigung", "ja", "--daten", daten, "--zustand", zustand, "--backup-dir", backupDir], env: { CENTRIC_PFEFFER_ALT: altPfeffer, CENTRIC_PFEFFER_NEU: neuPfeffer } },
        { argv: ["--ausfuehren", "--modus", "dual-uebergang", "--bestaetigung", "JA", "--daten", daten, "--zustand", zustand, "--backup-dir", backupDir], env: { CENTRIC_PFEFFER: altPfeffer, CENTRIC_PFEFFER_NEU: neuPfeffer } },
        { argv: ["--ausfuehren", "--modus", "hart-schnitt", "--bestaetigung", "JA", "--daten", daten, "--zustand", zustand, "--backup-dir", backupDir], env: { CENTRIC_PFEFFER: altPfeffer, CENTRIC_PFEFFER_NEU: neuPfeffer } },
        { argv: ["--rollback", backupDir, "--daten", daten, "--zustand", zustand], env: { CENTRIC_PFEFFER_ALT: altPfeffer } },
      ];
      for (const f of ungueltig) {
        const r = await ausfuehren(f.argv, f.env);
        expect(r.code, f.argv.join(" ")).toBe(2);
      }

      // Falscher trocken-abdruck → Exit 1, 0 Writes
      const falschAbdruck = await ausfuehren([
        "--ausfuehren", "--modus", "hart-schnitt", "--bestaetigung", "JA",
        "--daten", daten, "--zustand", zustand, "--backup-dir", backupDir,
        "--trocken-abdruck", "0123456789abcdef",
      ], { CENTRIC_PFEFFER_ALT: altPfeffer, CENTRIC_PFEFFER_NEU: neuPfeffer });
      expect(falschAbdruck.code).toBe(1);

      // Nicht-leeres backup-dir auf unrotiertem Bestand → Exit 2
      const vollDir = path.join(basis, "backup-voll");
      mkdirSync(vollDir, { mode: 0o700 });
      writeFileSync(path.join(vollDir, "alt.txt"), "belegt", { mode: 0o600 });
      const nichtLeer = await ausfuehren([
        "--ausfuehren", "--modus", "hart-schnitt", "--bestaetigung", "JA",
        "--daten", daten, "--zustand", zustand, "--backup-dir", vollDir,
      ], { CENTRIC_PFEFFER_ALT: altPfeffer, CENTRIC_PFEFFER_NEU: neuPfeffer });
      expect(nichtLeer.code).toBe(2);

      // Aktive .prozess-Sperre → Exit 75
      const sperre = await ablageBelegen(daten, { wartenMs: 0 });
      expect(sperre.ok).toBe(true);
      try {
        const lockRes = await ausfuehren([
          "--ausfuehren", "--modus", "hart-schnitt", "--bestaetigung", "JA",
          "--daten", daten, "--zustand", zustand, "--backup-dir", backupDir,
        ], { CENTRIC_PFEFFER_ALT: altPfeffer, CENTRIC_PFEFFER_NEU: neuPfeffer });
        expect(lockRes.code).toBe(75);
      } finally {
        await sperre.freigeben();
      }

      // Erster Lauf → COMMIT
      const r1 = await ausfuehren([
        "--ausfuehren", "--modus", "hart-schnitt", "--bestaetigung", "JA", "--json",
        "--daten", daten, "--zustand", zustand, "--backup-dir", backupDir, "--env-datei", fx.envPfad,
      ], { CENTRIC_PFEFFER_ALT: altPfeffer, CENTRIC_PFEFFER_NEU: neuPfeffer });
      expect(r1.code, r1.text).toBe(0);
      const nach1Daten = baumAbdruck(daten);
      const nach1Zustand = baumAbdruck(zustand);

      // Zweiter Lauf mit identischem (ALT, NEU) → Exit 0, bereits-rotiert, 0 Änderungen
      const r2 = await ausfuehren([
        "--ausfuehren", "--modus", "hart-schnitt", "--bestaetigung", "JA", "--json",
        "--daten", daten, "--zustand", zustand, "--backup-dir", backupDir, "--env-datei", fx.envPfad,
      ], { CENTRIC_PFEFFER_ALT: altPfeffer, CENTRIC_PFEFFER_NEU: neuPfeffer });
      expect(r2.code, r2.text).toBe(0);
      expect(r2.bericht.bereitsRotiert).toBe(true);
      expect(r2.bericht.status).toBe("bereits-rotiert");
      expect(baumAbdruck(daten)).toBe(nach1Daten);
      expect(baumAbdruck(zustand)).toBe(nach1Zustand);
    });

    it("weist Ziel-ID-Kollisionen, Shell-Sonderzeichen in doppelten .env-Quotes und verkürztes GCM-Auth-Tag fail-closed ab", async () => {
      const fx = await vollstaendigeUmgebungAufbauen();
      const vorDaten = baumAbdruck(daten);
      const vorZustand = baumAbdruck(zustand);
      const vorEnv = sha256(readFileSync(fx.envPfad));

      // (1) Ziel-Kollision in konto:* (zwei Codes auf denselben Zielschlüssel) → Exit 1
      process.env.CENTRIC_PFEFFER = altPfeffer;
      const leitungAlt = ablageSchluessel(fx.codeLeitung);
      const zielGemeinsam = `p1:${"c".repeat(64)}`;
      const kontoKoll = await ausfuehren([
        "--ausfuehren", "--modus", "hart-schnitt", "--bestaetigung", "JA", "--json",
        "--daten", daten, "--zustand", zustand, "--backup-dir", path.join(basis, "backup-koll-konto"),
      ], { CENTRIC_PFEFFER_ALT: altPfeffer, CENTRIC_PFEFFER_NEU: neuPfeffer }, {
        codeZuordnung: new Map([
          [fx.betreiberSchl, zielGemeinsam],
          [leitungAlt, zielGemeinsam],
        ]),
      });
      expect(kontoKoll.code).toBe(1);
      expect(kontoKoll.text).toMatch(/Kollision/);
      expect(baumAbdruck(daten)).toBe(vorDaten);

      // (1b) Ziel-Kollision in zweifaktor:* (Betreiber-Faktor auf bestehende Konto-Faktor-ID?)
      // Zwei verschiedene Ziel-Codes mit zweiterFaktor:true vs. bereits bestehender ungemappter zweifaktor-ID:
      const zielAufExist = `p1:${"d".repeat(64)}`;
      const kIdExist = betreiberZweifaktorId(zielAufExist);
      await fx.store.setJSON(`zweifaktor:${kIdExist}`, {
        stand: "aktiv",
        geheimnis: verschluesseln(randomBytes(20), kIdExist),
      });
      const zfKoll = await ausfuehren([
        "--ausfuehren", "--modus", "hart-schnitt", "--bestaetigung", "JA", "--json",
        "--daten", daten, "--zustand", zustand, "--backup-dir", path.join(basis, "backup-koll-zf"),
      ], { CENTRIC_PFEFFER_ALT: altPfeffer, CENTRIC_PFEFFER_NEU: neuPfeffer }, {
        codeZuordnung: new Map([[fx.betreiberSchl, zielAufExist]]),
      });
      expect(zfKoll.code).toBe(1);
      expect(zfKoll.text).toMatch(/Kollision/);
      await fx.store.delete(`zweifaktor:${kIdExist}`);
      expect(baumAbdruck(daten)).toBe(vorDaten);

      // (2) `$` (und Backtick / Backslash) in doppelten Anführungszeichen von --env-datei → Exit 2
      for (const zeichen of ["$", "`", "\\"]) {
        const schlechtNeu = `${neuPfeffer.slice(0, 20)}${zeichen}${neuPfeffer.slice(21)}`;
        const rEnv = await ausfuehren([
          "--ausfuehren", "--modus", "hart-schnitt", "--bestaetigung", "JA", "--json",
          "--daten", daten, "--zustand", zustand,
          "--backup-dir", path.join(basis, `backup-env-${zeichen.charCodeAt(0)}`),
          "--env-datei", fx.envPfad,
        ], { CENTRIC_PFEFFER_ALT: altPfeffer, CENTRIC_PFEFFER_NEU: schlechtNeu });
        expect(rEnv.code, `zeichen=${zeichen}`).toBe(2);
        expect(rEnv.text).not.toContain(schlechtNeu);
      }
      expect(sha256(readFileSync(fx.envPfad))).toBe(vorEnv);

      // (3) Verkürztes GCM-Auth-Tag (12 B statt 16 B) in Staging-Gegenprobe → Exit 3
      const rTag = await ausfuehren([
        "--ausfuehren", "--modus", "hart-schnitt", "--bestaetigung", "JA", "--json",
        "--daten", daten, "--zustand", zustand, "--backup-dir", path.join(basis, "backup-short-tag"),
      ], { CENTRIC_PFEFFER_ALT: altPfeffer, CENTRIC_PFEFFER_NEU: neuPfeffer }, {
        onStage(phase) {
          if (phase !== "nach-rekeying") return;
          const staging = readdirSync(basis).find((n) => n.startsWith("daten.staging-"));
          const dir = path.join(basis, staging, "centric");
          const zfDateien = readdirSync(dir)
            .filter((n) => n.startsWith("zweifaktor%3A") && !n.includes("nachweis"))
            .sort();
          let gekuerzt = false;
          for (const zfFile of zfDateien) {
            const p = path.join(dir, zfFile);
            const obj = JSON.parse(readFileSync(p, "utf8"));
            if (obj?.daten?.geheimnis?.tag) {
              obj.daten.geheimnis.tag = Buffer.from(obj.daten.geheimnis.tag, "base64").subarray(0, 12).toString("base64");
              writeFileSync(p, JSON.stringify(obj), { mode: 0o600 });
              gekuerzt = true;
              break;
            }
          }
          expect(gekuerzt).toBe(true);
        },
      });
      expect(rTag.code).toBe(3);
      expect(baumAbdruck(daten)).toBe(vorDaten);
      expect(baumAbdruck(zustand)).toBe(vorZustand);
    });
  });

  /* ------------------------------------------------------------------------
     T8 — OP-13 PR-3: `dual-uebergang` (Laufzeit-Lesepfade + CLI Roundtrip)
     ------------------------------------------------------------------------ */
  describe("T8: OP-13 PR-3 dual-uebergang", () => {
    it("pfefferAltFuerLesen, pfefferLesekandidaten, hmacMitUebergang und pfefferAllePruefenMitUebergang arbeiten fail-closed", async () => {
      // Ungesetzt: 0 Änderung
      expect(pfefferAltFuerLesen({ CENTRIC_PFEFFER: neuPfeffer })).toBeNull();
      expect(pfefferLesekandidaten({ CENTRIC_PFEFFER: neuPfeffer })).toEqual([neuPfeffer]);
      expect(hmacMitUebergang("wert", (p) => (p === neuPfeffer ? "wert" : "anderer"), { CENTRIC_PFEFFER: neuPfeffer }))
        .toEqual({ ok: true, quelle: "aktiv" });
      expect(hmacMitUebergang("alt-wert", (p) => (p === altPfeffer ? "alt-wert" : "anderer"), { CENTRIC_PFEFFER: neuPfeffer }))
        .toEqual({ ok: false, quelle: null });

      // Gültig gesetzt: aktiv zuerst, dann alt (rein lesend)
      const dualEnv = { CENTRIC_PFEFFER: neuPfeffer, CENTRIC_PFEFFER_ALT: altPfeffer };
      expect(pfefferAltFuerLesen(dualEnv)).toBe(altPfeffer);
      expect(pfefferLesekandidaten(dualEnv)).toEqual([neuPfeffer, altPfeffer]);
      expect(hmacMitUebergang("alt-wert", (p) => (p === altPfeffer ? "alt-wert" : "neu-wert"), dualEnv))
        .toEqual({ ok: true, quelle: "alt" });
      expect(hmacMitUebergang("neu-wert", (p) => (p === neuPfeffer ? "neu-wert" : "alt-wert"), dualEnv))
        .toEqual({ ok: true, quelle: "aktiv" });

      // Gleich / leer / Steuerzeichen: fail-closed
      expect(() => pfefferAltFuerLesen({ CENTRIC_PFEFFER: neuPfeffer, CENTRIC_PFEFFER_ALT: neuPfeffer })).toThrow(/CENTRIC_PFEFFER_ALT/);
      expect(() => pfefferAltFuerLesen({ CENTRIC_PFEFFER: neuPfeffer, CENTRIC_PFEFFER_ALT: "" })).toThrow(/CENTRIC_PFEFFER_ALT/);
      expect(() => pfefferAltFuerLesen({ CENTRIC_PFEFFER: neuPfeffer, CENTRIC_PFEFFER_ALT: `${altPfeffer}\n` })).toThrow(/CENTRIC_PFEFFER_ALT/);

      // Gemischter Kapselbestand: aktiv + alt ok, defekte Kapsel schlägt fehl
      process.env.CENTRIC_PFEFFER = neuPfeffer;
      const kNeu = verschluesseln(randomBytes(20), "dual-neu");
      process.env.CENTRIC_PFEFFER = altPfeffer;
      const kAlt = verschluesseln(randomBytes(20), "dual-alt");
      const fremd = randomBytes(32).toString("base64");
      process.env.CENTRIC_PFEFFER = fremd;
      const kFremd = verschluesseln(randomBytes(20), "dual-fremd");

      const storeGemischt = memStore([
        ["zweifaktor:dual-neu", { stand: "aktiv", geheimnis: kNeu }],
        ["zweifaktor:dual-alt", { stand: "aktiv", geheimnis: kAlt }],
      ]);
      const okDual = await pfefferAllePruefenMitUebergang(storeGemischt, neuPfeffer, altPfeffer);
      expect(okDual.bestanden).toBe(true);
      expect(okDual.okAktiv).toBe(1);
      expect(okDual.okAlt).toBe(1);

      const failIdent = await pfefferAllePruefenMitUebergang(storeGemischt, neuPfeffer, neuPfeffer);
      expect(failIdent.bestanden).toBe(false);

      const storeDefekt = memStore([
        ["zweifaktor:dual-neu", { stand: "aktiv", geheimnis: kNeu }],
        ["zweifaktor:dual-alt", { stand: "aktiv", geheimnis: kAlt }],
        ["zweifaktor:dual-fremd", { stand: "aktiv", geheimnis: kFremd }],
      ]);
      const failDual = await pfefferAllePruefenMitUebergang(storeDefekt, neuPfeffer, altPfeffer);
      expect(failDual.bestanden).toBe(false);
      expect(failDual.fehlgeschlagen).toBe(1);
      expect(failDual.pfade.fehlgeschlagen).toEqual(["zweifaktor:dual-fremd#geheimnis"]);
    });

    it("Laufzeit-Lesepfade fallen nur bei gesetztem CENTRIC_PFEFFER_ALT zurück; Schreibpfade nutzen strikt CENTRIC_PFEFFER", async () => {
      const fx = await vollstaendigeUmgebungAufbauen();
      const nowMs = fx.nowMs;

      // Unter ALT erzeugte Daten lesen, während aktiv = NEU und ALT gesetzt
      const codeAlt = "SYNTH-BETREIBER-CODE-0001";
      const altKontoKey = neuHash(codeAlt);
      const kontenMap = { [altKontoKey]: { rolle: "betreiber", zweiterFaktor: true } };
      const altMailKey = accountSchluessel(fx.emailA);
      const altZf = await fx.store.get(`zweifaktor:${fx.betreiberFId}`, { type: "json" });
      const altLv = loeschvermerkHash(fx.mandantId, "notizen", "satz-alt");

      process.env.CENTRIC_PFEFFER = neuPfeffer;
      delete process.env.CENTRIC_PFEFFER_ALT;

      // Ohne CENTRIC_PFEFFER_ALT: kein Rückfall (0 Regression)
      expect(findeKonto(kontenMap, codeAlt).eintrag).toBeNull();
      expect(await accountLesenPerMail(fx.store, fx.emailA)).toBeNull();
      expect(entschluesseln(altZf.geheimnis, fx.betreiberFId)).toBeNull();
      expect(await adresseBestaetigt(fx.store, fx.raum, fx.mandantId, "p-1", fx.emailA)).toBe(false);
      const mAltLv = {
        id: fx.mandantId,
        einstellungen: { moduldatenLoeschvermerke: [{ modul: "m1", feld: "notizen", art: "loeschung", h: altLv, am: "2026-12-01" }] },
      };
      expect(loeschvermerkeAnwenden(mAltLv, mAltLv).unpruefbar).toBe(1);

      // Mit CENTRIC_PFEFFER_ALT: rein lesender Rückfall funktioniert, Schreiben bleibt strikt NEU
      process.env.CENTRIC_PFEFFER_ALT = altPfeffer;
      const fund = findeKonto(kontenMap, codeAlt);
      expect(fund.eintrag).not.toBeNull();
      expect(fund.schluessel).toBe(altKontoKey);
      expect(fund.umschluesseln).toBe(false);
      expect(fund.ausUebergang).toBe(true);
      expect(ablageSchluessel(codeAlt)).not.toBe(altKontoKey);

      expect((await accountLesenPerMail(fx.store, fx.emailA)).id).toBe(fx.accountIdA);
      expect((await accountLesenPerMailStreng(fx.store, fx.emailA)).id).toBe(fx.accountIdA);
      expect(accountSchluessel(fx.emailA)).not.toBe(altMailKey);

      expect(await adresseBestaetigt(fx.store, fx.raum, fx.mandantId, "p-1", fx.emailA)).toBe(true);
      expect(adressWert(fx.emailA)).not.toBe((await fx.store.get(bestaetigtSchluessel(fx.raum, fx.mandantId, "p-1"), { type: "json" })).adresse);

      expect(loeschvermerkeAnwenden(mAltLv, mAltLv).unpruefbar).toBe(0);

      // 2FA: Prüfung per ALT-Rückfall hebt Kapsel auf v2 unter aktivem NEU
      const zfPr = await zweifaktorPruefen(fx.store, fx.betreiberFId, { code: fx.totpVorher.get("betreiber"), nachweisErlaubt: false, ms: nowMs });
      expect(zfPr.ok).toBe(true);
      const zfNach = await fx.store.get(`zweifaktor:${fx.betreiberFId}`, { type: "json" });
      delete process.env.CENTRIC_PFEFFER_ALT;
      expect(zfNach.geheimnis.v).toBe(2);
      expect(entschluesseln(zfNach.geheimnis, fx.betreiberFId)).not.toBeNull();

      // Lohn-Standard-Quittung: mit ALT akzeptiert, ohne ALT abgelehnt
      const mOhneStd = { id: fx.mandantId, personen: [], einstellungen: {} };
      expect(standardWiederherstellen(mOhneStd, { wiederherstellen: fx.quittungAlt }, fx.raum, new Date(nowMs), "2026-12-31").code).toBe("STANDARD_QUITTUNG");
      process.env.CENTRIC_PFEFFER_ALT = altPfeffer;
      expect(standardWiederherstellen(mOhneStd, { wiederherstellen: fx.quittungAlt }, fx.raum, new Date(nowMs), "2026-12-31").code).not.toBe("STANDARD_QUITTUNG");
    });

    it("CLI --trocken / --ausfuehren / --nur-pruefen / --rollback im Modus dual-uebergang (0 Leaks, offene Alt-Codes erhalten)", async () => {
      const fx = await vollstaendigeUmgebungAufbauen();
      const backupDir = path.join(basis, "backup-t8-dual");

      const trocken = await ausfuehren(["--trocken", "--modus", "dual-uebergang", "--json", "--daten", daten, "--zustand", zustand], {
        CENTRIC_PFEFFER_ALT: altPfeffer,
        CENTRIC_PFEFFER_NEU: neuPfeffer,
      });
      expect(trocken.code, trocken.text).toBe(0);
      expect(trocken.bericht.modus).toBe("dual-uebergang");
      pruefeKeinLeak(trocken.text, fx.secrets);

      const res = await ausfuehren([
        "--ausfuehren", "--modus", "dual-uebergang", "--bestaetigung", "JA", "--json",
        "--daten", daten, "--zustand", zustand, "--backup-dir", backupDir, "--env-datei", fx.envPfad,
        "--aktenzeichen", "OP13-T8-DUAL",
        "--trocken-abdruck", trocken.bericht.trockenAbdruck,
      ], {
        CENTRIC_PFEFFER_ALT: altPfeffer,
        CENTRIC_PFEFFER_NEU: neuPfeffer,
      });
      expect(res.code, res.text).toBe(0);
      expect(res.bericht.modus).toBe("dual-uebergang");
      expect(res.bericht.zaehler.codesEntwertet).toBe(0);
      expect(res.bericht.zaehler.uebergangCodesOffen).toBe(2);
      pruefeKeinLeak(res.text, fx.secrets);

      // Unmapped p1:-Betreibercode bleibt im dual-uebergang offen; offene Ersteinrichtung wird fail-closed gesperrt
      expect((await fx.store.get(`konto:${fx.betreiberSchl}`, { type: "json" })).gesperrt).not.toBe(true);
      expect((await fx.store.get("betreiber-wr4:register", { type: "json" })).eintraege).toEqual([]);
      expect((await fx.store.get("betreiber-wr4:register", { type: "json" })).v).toBe(1);

      // Idempotenz & --nur-pruefen im dual-uebergang
      const wieder = await ausfuehren([
        "--ausfuehren", "--modus", "dual-uebergang", "--bestaetigung", "JA", "--json",
        "--daten", daten, "--zustand", zustand, "--backup-dir", backupDir, "--env-datei", fx.envPfad,
      ], { CENTRIC_PFEFFER_ALT: altPfeffer, CENTRIC_PFEFFER_NEU: neuPfeffer });
      expect(wieder.code, wieder.text).toBe(0);
      expect(wieder.bericht.bereitsRotiert).toBe(true);

      const nurDual = await ausfuehren(["--nur-pruefen", "--modus", "dual-uebergang", "--json", "--daten", daten, "--zustand", zustand], {
        CENTRIC_PFEFFER: neuPfeffer,
        CENTRIC_PFEFFER_ALT: altPfeffer,
      });
      expect(nurDual.code, nurDual.text).toBe(0);
      expect(nurDual.bericht.kategorien.zweifaktor.okAktiv).toBe(4);
      expect(nurDual.bericht.kategorien.zweifaktor.okAlt).toBe(0);

      // Rollback akzeptiert manifest.modus === "dual-uebergang"
      const rb = await ausfuehren([
        "--rollback", backupDir, "--bestaetigung", "JA", "--json",
        "--daten", daten, "--zustand", zustand, "--env-datei", fx.envPfad,
      ], { CENTRIC_PFEFFER_ALT: altPfeffer });
      expect(rb.code, rb.text).toBe(0);
      expect(rb.bericht.modus).toBe("dual-uebergang");
      expect(rb.bericht.altPruefung).toBe("ok");
    });
  });
});
