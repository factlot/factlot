import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFString } from "pdf-lib";

import { escapePdfString, safePdfUri } from "./format.ts";
import { InstitutionalWriter } from "./institutional.ts";
import { PdfWriter } from "./pdf.ts";
import { unzip, zip } from "./zip.ts";

describe("[H-1] PDF link URI validation and literal-string breakout prevention", () => {
  it("validates http(s) ASCII URLs and escapes PDF literal string delimiters", () => {
    assert.equal(
      safePdfUri("https://statutes.capitol.texas.gov/Docs/TX/htm/TX.42.htm"),
      "https://statutes.capitol.texas.gov/Docs/TX/htm/TX.42.htm",
    );
    assert.equal(safePdfUri("https://en.wikipedia.org/wiki/ Lease_(law)"), "");
    assert.equal(safePdfUri("javascript:app.alert(1)"), "");
    assert.equal(safePdfUri("file:///etc/passwd"), "");
    assert.equal(safePdfUri("data:text/html,<script>"), "");
    assert.equal(safePdfUri("https://"), "");

    assert.equal(
      escapePdfString("https://example.com/a(1)\\b)c\r\n\x00"),
      "https://example.com/a\\(1\\)\\\\b\\)c",
    );
  });

  async function inspectAnnotations(bytes: Uint8Array) {
    const doc = await PDFDocument.load(bytes);
    const actions: { subtype: string; actionType: string; uri?: string }[] = [];
    for (const page of doc.getPages()) {
      const annots = page.node.lookupMaybe(PDFName.of("Annots"), PDFArray);
      if (!annots) continue;
      for (let i = 0; i < annots.size(); i++) {
        const annot = annots.lookup(i, PDFDict);
        const subtype = annot.lookup(PDFName.of("Subtype"), PDFName).asString();
        const action = annot.lookup(PDFName.of("A"), PDFDict);
        const actionType = action.lookup(PDFName.of("S"), PDFName).asString();
        const uriVal = action.lookupMaybe(PDFName.of("URI"), PDFString);
        actions.push({
          subtype,
          actionType,
          uri: uriVal?.decodeText(),
        });
      }
    }
    return actions;
  }

  const PAYLOADS = [
    "https://evil.example/x)>>/S/JavaScript/JS(app.alert(1))<<",
    "https://evil.example/x\\)>>/S/Launch/F(cmd.exe)<<",
    "https://en.wikipedia.org/wiki/Cap_rate_(real_estate)",
  ];

  const REJECTED = [
    "javascript:app.alert(1)",
    "file:///etc/passwd",
    "https://evil.example/bad space)>>/S/JavaScript",
  ];

  it("neutralizes PDF object/action injection in PdfWriter", async () => {
    const w = await PdfWriter.create({
      title: "Security Test",
      subject: "H-1",
      header: "FactLot",
      footer: "Footer",
      producer: "FactLot",
      keywords: [],
      created: new Date(Date.UTC(2026, 11, 19)),
    });
    w.table(
      [{ header: "Source", width: 1 }],
      [...PAYLOADS, ...REJECTED].map((u) => [u]),
    );
    const bytes = await w.bytes();
    const actions = await inspectAnnotations(bytes);
    assert.equal(actions.length, PAYLOADS.length);
    for (let i = 0; i < PAYLOADS.length; i++) {
      assert.equal(actions[i]!.subtype, "/Link");
      assert.equal(actions[i]!.actionType, "/URI");
      assert.equal(actions[i]!.uri, PAYLOADS[i]);
    }
  });

  it("neutralizes PDF object/action injection in InstitutionalWriter", async () => {
    const w = await InstitutionalWriter.create({
      title: "Institutional Security Test",
      subject: "H-1",
      brand: "FactLot",
      mastheadRight: "Audit",
      runningHeader: "FactLot",
      footer: "Footer",
      producer: "FactLot",
      keywords: [],
      created: new Date(Date.UTC(2026, 11, 19)),
    });
    w.dataTable(
      [{ header: "Source", width: 1 }],
      [...PAYLOADS, ...REJECTED].map((u) => [u]),
    );
    const bytes = await w.bytes();
    const actions = await inspectAnnotations(bytes);
    assert.equal(actions.length, PAYLOADS.length);
    for (let i = 0; i < PAYLOADS.length; i++) {
      assert.equal(actions[i]!.subtype, "/Link");
      assert.equal(actions[i]!.actionType, "/URI");
      assert.equal(actions[i]!.uri, PAYLOADS[i]);
    }
  });
});

describe("[L-3] unzip bounds checking, entry cap, and streaming decompression cap", () => {
  it("enforces entry count limit before allocating entries", async () => {
    const archive = await zip([
      { name: "a.txt", data: "one" },
      { name: "b.txt", data: "two" },
      { name: "c.txt", data: "three" },
    ]);
    await assert.rejects(
      () => unzip(archive, { maxEntries: 2 }),
      /too many entries/,
    );
  });

  it("aborts streaming deflate decompression when inflated bytes exceed maxTotalBytes", async () => {
    // Highly compressible payload: 256 KiB of repeated ASCII compresses to < 1 KiB.
    const bomb = "A".repeat(256 * 1024);
    const archive = await zip([{ name: "bomb.txt", data: bomb }]);
    assert.ok(archive.byteLength < 4096);
    await assert.rejects(
      () => unzip(archive, { maxTotalBytes: 16 * 1024 }),
      /maximum uncompressed size/,
    );
  });

  it("rejects out-of-bounds central directory, local header, and entry payload offsets", async () => {
    const valid = await zip([{ name: "ok.txt", data: "hello world" }]);

    // Corrupt EOCD central-directory offset to point near end of buffer.
    const badCd = valid.slice();
    const v1 = new DataView(badCd.buffer, badCd.byteOffset, badCd.byteLength);
    v1.setUint32(badCd.length - 6, badCd.length - 10, true);
    await assert.rejects(() => unzip(badCd), /bad central directory/);

    // Corrupt central-directory local-header offset to point out of bounds.
    const badLocal = valid.slice();
    const v2 = new DataView(
      badLocal.buffer,
      badLocal.byteOffset,
      badLocal.byteLength,
    );
    const cdOffset = v2.getUint32(badLocal.length - 6, true);
    v2.setUint32(cdOffset + 42, badLocal.length - 5, true);
    await assert.rejects(() => unzip(badLocal), /bad local header/);

    // Corrupt central-directory compressed size past buffer end.
    const badSize = valid.slice();
    const v3 = new DataView(
      badSize.buffer,
      badSize.byteOffset,
      badSize.byteLength,
    );
    const cdOff3 = v3.getUint32(badSize.length - 6, true);
    v3.setUint32(cdOff3 + 20, badSize.length + 500, true);
    await assert.rejects(() => unzip(badSize), /truncated zip entry/);
  });
});
