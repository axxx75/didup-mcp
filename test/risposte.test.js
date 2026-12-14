import test from "node:test";
import assert from "node:assert/strict";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import { run, mcp, risorsaPdf } from "../src/risposte.js";
import { ArgoError } from "../src/argo.js";

const PDF = Buffer.from("%PDF-1.4\n% finto\n%%EOF\n");

test("run: i dati diventano JSON, gli errori isError", async () => {
  const ok = await run(async () => ({ totale: 1 }));
  assert.deepEqual(JSON.parse(ok.content[0].text), { totale: 1 });
  const ko = await run(async () => {
    throw new ArgoError("portale giù");
  });
  assert.equal(ko.isError, true);
  assert.equal(ko.content[0].text, "Errore: portale giù");
});

test("run: una risposta mcp() passa invariata, senza essere serializzata", async () => {
  const out = await run(async () => mcp([{ type: "text", text: "ciao" }]));
  assert.deepEqual(out, { content: [{ type: "text", text: "ciao" }] });
});

test("allegato: il PDF arriva al client come risorsa embedded, non come testo", async () => {
  const server = new McpServer({ name: "t", version: "0" });
  server.registerTool("allegato", { inputSchema: {} }, () =>
    run(async () => risorsaPdf(PDF, { url: "https://esempio/firmato", pk: "abc/1" })),
  );
  const [lato1, lato2] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "t", version: "0" });
  await Promise.all([server.connect(lato1), client.connect(lato2)]);

  const res = await client.callTool({ name: "allegato", arguments: {} });
  assert.equal(res.isError, undefined);
  assert.equal(res.content.length, 2);
  assert.equal(res.content[0].type, "text");
  assert.match(res.content[0].text, /URL firmato: https:\/\/esempio\/firmato/);
  assert.equal(res.content[1].type, "resource");
  assert.equal(res.content[1].resource.mimeType, "application/pdf");
  assert.equal(res.content[1].resource.uri, "argo://allegato/abc%2F1");
  assert.deepEqual(Buffer.from(res.content[1].resource.blob, "base64"), PDF);
  // nessun testo contiene il base64: prima finiva tutto in content[0].text
  assert.ok(!res.content[0].text.includes(PDF.toString("base64")));
  await client.close();
});
