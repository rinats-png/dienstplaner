/* F32: Hinweisband für einen Betriebsratszugang ohne Person (Text und Regeln: src/lib/br-geltung.js). Nichts, wenn es nichts zu sagen gibt. */
import { Card } from "../ui/bausteine.jsx";
import { C } from "../farben.js";
import { brGeltungHinweis } from "../lib/br-geltung.js";

export function BrGeltungHinweis({ sitz, gemeldet }) {
  const text = brGeltungHinweis(sitz, gemeldet);
  if (!text) return null;
  return (
    <Card style={{ padding: 16, marginBottom: 20, background: C.warnLight, fontSize: 13.5, lineHeight: 1.5 }} data-br-geltung-hinweis="">
      <div role="status">{text}</div>
    </Card>);
}
