/**
 * Costruzione delle risposte MCP. Separato da index.js per poterlo testare senza
 * avviare il server.
 */
import { ArgoError } from "./argo.js";

/** Marca una risposta gia' in formato MCP, da non serializzare di nuovo come JSON. */
const GREZZA = Symbol("rispostaMcp");

/** Risposta JSON leggibile. */
export const reply = (data) => ({ content: [{ type: "text", text: JSON.stringify(data, null, 1) }] });

/**
 * Risposta MCP costruita a mano (es. testo + risorsa binaria): `run` la restituisce
 * cosi' com'e' invece di trasformarla in testo JSON.
 */
export const mcp = (content) => ({ [GREZZA]: true, content });

/** Esegue un tool: dati -> JSON, risposta `mcp()` -> invariata, errori -> isError. */
export async function run(fn) {
  try {
    const out = await fn();
    if (out?.[GREZZA]) return { content: out.content };
    return reply(out);
  } catch (e) {
    const message = e instanceof ArgoError ? e.message : (e?.message ?? String(e));
    return { isError: true, content: [{ type: "text", text: `Errore: ${message}` }] };
  }
}

/** Risposta di `allegato`: riepilogo testuale + PDF come risorsa embedded (base64). */
export function risorsaPdf(buffer, { url, pk }) {
  return mcp([
    { type: "text", text: `Allegato: ${(buffer.length / 1024).toFixed(0)} KB\nURL firmato: ${url}` },
    {
      type: "resource",
      resource: {
        uri: `argo://allegato/${encodeURIComponent(pk)}`,
        mimeType: "application/pdf",
        blob: buffer.toString("base64"),
      },
    },
  ]);
}
