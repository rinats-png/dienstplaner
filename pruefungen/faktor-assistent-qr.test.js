/* ==========================================================================
   Geführte 2FA-Einrichtung (Nr. 47): QR-Code im Browser (src/lib/qr.js)

   Der Code entsteht ohne Bibliothek und ohne Netz. Einmalig außerhalb des Repositorys wurde er gegen einen unabhängigen
   Kodierer verglichen: 25 Textlängen (1 bis 271 Byte, Version 1 bis 10, Stufen M und L) mal alle acht Masken, jedes
   Modul, 200 von 200 Gittern gleich. Die Festwerte unten sind Abdrücke solcher Gitter; sie fangen jede spätere
   Änderung des Kodierers ab. Dazu Eigenschaften, die jedes gültige Gitter hat (Suchmuster, Zeitlinien, Formatbits).
   Keine Uhr, keine Zufallswerte, kein Geheimnis.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import { qrMatrix, qrSvgPfad } from "../src/lib/qr.js";

const fest = (n) => Array.from({ length: n }, (_, i) => String.fromCharCode(65 + ((i * 7 + n) % 26))).join("");
const abdruck = (q) => createHash("sha256").update(q.modul.map((z) => z.map((x) => (x ? "1" : "0")).join("")).join("\n")).digest("hex");

const OTPAUTH = "otpauth://totp/CENTRIC:test%40example.org?secret=ABCDEFGHIJKLMNOPQRSTUVWXYZ234567&issuer=CENTRIC&algorithm=SHA1&digits=6&period=30";
const FAELLE = [
  { name: "kurz (Version 1, M)", text: "HELLO", v: 1, stufe: "M", n: 21, h: "71bc9ab3ffcaa0d281e4873d98c839634768a360dd4020111d405a3c41752367" },
  { name: "otpauth-Adresse (Version 8, M)", text: OTPAUTH, v: 8, stufe: "M", n: 49, h: "a8e479f5371ab8389ec28f344e62a0c21d5557c309a4f0ec47dea7994264be23" },
  { name: "213 Byte (Version 10, M, größte Menge bei M)", text: fest(213), v: 10, stufe: "M", n: 57, h: "9a911f12acac6373a2e2d6bbe5c1cdedfc8cf0a99242748dca3236402d083db1" },
  { name: "214 Byte (Ausweichen auf L, Version 9)", text: fest(214), v: 9, stufe: "L", n: 53, h: "882df3bda2e699947929be57f73fece45fade655e48bfe4099297b86160def1d" },
  { name: "271 Byte (Version 10, L, Obergrenze)", text: fest(271), v: 10, stufe: "L", n: 57, h: "58ad6c5e3d99dffaad7cb7cdf7413166ebd2df9b3ffe8ea52a24b06e8dd15683" },
];

describe("QR-Code: Festwerte (gegen einen unabhängigen Kodierer geprüft)", () => {
  for (const f of FAELLE) it(f.name, () => {
    const q = qrMatrix(f.text);
    expect([q.version, q.stufe, q.groesse]).toEqual([f.v, f.stufe, f.n]);
    expect(abdruck(q)).toBe(f.h);
  });
  it("ist deterministisch", () => {
    expect(abdruck(qrMatrix(OTPAUTH))).toBe(abdruck(qrMatrix(OTPAUTH)));
  });
  it("272 Byte passen nicht: null (die Oberfläche zeigt dann nur den Schlüssel)", () => {
    expect(qrMatrix(fest(272))).toBeNull();
    expect(qrSvgPfad(fest(272))).toBeNull();
  });
  it("UTF-8 zählt in Byte, nicht in Zeichen", () => {
    const q = qrMatrix("ä".repeat(110));   // 220 Byte
    expect(q.stufe).toBe("L");
  });
});

describe("QR-Code: Eigenschaften jedes gültigen Gitters", () => {
  const q = qrMatrix(OTPAUTH);
  const n = q.groesse, m = q.modul;

  it("drei Suchmuster mit heller Trennlinie, Zeitlinien wechseln, festes dunkles Modul", () => {
    const sucher = (z0, s0) => {
      for (let z = 0; z < 7; z++) for (let s = 0; s < 7; s++) {
        const rand = z === 0 || z === 6 || s === 0 || s === 6;
        const kern = z >= 2 && z <= 4 && s >= 2 && s <= 4;
        expect(m[z0 + z][s0 + s], `${z0 + z}/${s0 + s}`).toBe(rand || kern);
      }
    };
    sucher(0, 0); sucher(0, n - 7); sucher(n - 7, 0);
    for (let i = 0; i < 8; i++) { expect(m[7][i]).toBe(false); expect(m[i][7]).toBe(false); }
    for (let i = 8; i < n - 8; i++) { expect(m[6][i]).toBe(i % 2 === 0); expect(m[i][6]).toBe(i % 2 === 0); }
    expect(m[n - 8][8]).toBe(true);
  });

  it("beide Kopien der Formatbits sind gleich und eine gültige BCH-Folge der Stufe M", () => {
    const a = [], b = [];
    for (let i = 0; i < 15; i++) {
      a.push(i < 6 ? m[i][8] : i < 8 ? m[i + 1][8] : m[n - 15 + i][8]);
      b.push(i < 8 ? m[8][n - 1 - i] : i < 9 ? m[8][15 - i] : m[8][14 - i]);
    }
    expect(a).toEqual(b);
    const wert = a.reduce((s, x, i) => s | ((x ? 1 : 0) << i), 0) ^ 0x5412;
    // Rest der Division durch das Erzeugerpolynom 0x537 muss null sein
    let r = wert;
    for (let k = 14; k >= 10; k--) if ((r >> k) & 1) r ^= 0x537 << (k - 10);
    expect(r).toBe(0);
    expect(wert >> 13).toBe(0);   // Stufe M = 00
    expect((wert >> 10) & 7).toBe(q.maske);
  });

  it("jede erzwungene Maske ergibt ein anderes Gitter mit gültigem Format", () => {
    const abdr = new Set();
    for (let k = 0; k < 8; k++) { const x = qrMatrix(OTPAUTH, { maske: k }); abdr.add(abdruck(x)); expect(x.maske).toBe(k); }
    expect(abdr.size).toBe(8);
  });

  it("Version 7 und höher tragen die Versionsbits (beide Kopien gleich, gültige BCH-Folge)", () => {
    const x = qrMatrix(fest(150));
    expect(x.version).toBeGreaterThanOrEqual(7);
    const nn = x.groesse;
    let wert = 0;
    for (let i = 0; i < 18; i++) {
      const d = x.modul[Math.floor(i / 3)][(i % 3) + nn - 11];
      expect(x.modul[(i % 3) + nn - 11][Math.floor(i / 3)]).toBe(d);
      if (d) wert |= 1 << i;
    }
    expect(wert >> 12).toBe(x.version);
    let r = wert;
    for (let k = 17; k >= 12; k--) if ((r >> k) & 1) r ^= 0x1f25 << (k - 12);
    expect(r).toBe(0);
  });
});

describe("QR-Code: SVG-Pfad", () => {
  it("Ruhezone vier Module, Pfad nur aus Waagerechten, Größe = Gitter + 8", () => {
    const q = qrMatrix("HELLO");
    const p = qrSvgPfad("HELLO");
    expect(p.groesse).toBe(q.groesse + 8);
    expect(p.pfad).toMatch(/^(M\d+ \d+h\d+v1h-\d+z)+$/);
    // Fläche des Pfades = Zahl der dunklen Module
    let flaeche = 0;
    for (const t of p.pfad.matchAll(/h(\d+)v1/g)) flaeche += Number(t[1]);
    expect(flaeche).toBe(q.modul.flat().filter(Boolean).length);
  });
});
