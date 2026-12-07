/* Byte-genauer Vergleich mit einem Stand aus dem Verlauf, auch ohne Verlauf (flache CI-Kopie, actions/checkout Tiefe 1).
   blobKennung(text) = `git hash-object` des Textes; basisAusVerlauf liefert den Text der Basis oder null, wenn der Commit
   lokal fehlt (dann trägt die gepinnte Blob-Kennung den Vergleich allein). */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";

export function blobKennung(text) {
  const b = Buffer.from(text, "utf8");
  return createHash("sha1").update(`blob ${b.length}\0`).update(b).digest("hex");
}

export function basisAusVerlauf(basis, datei) {
  try {
    return execFileSync("git", ["show", `${basis}:${datei}`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch { return null; }
}
