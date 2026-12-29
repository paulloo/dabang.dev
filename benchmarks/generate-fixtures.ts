#!/usr/bin/env bun
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PDFDocument, StandardFonts, degrees } from "pdf-lib";

const here = path.dirname(fileURLToPath(import.meta.url));
export const FIXTURES_ROOT = path.join(here, "fixtures", "pdf-suite");

async function saveDoc(doc: PDFDocument, targetPath: string): Promise<void> {
  await mkdir(path.dirname(targetPath), { recursive: true });
  const bytes = await doc.save();
  await writeFile(targetPath, bytes);
}

/** T1: 12 synthetic invoices, 2 with 90/270 rotation and Author/Creator metadata. */
async function generateT1(): Promise<void> {
  const dir = path.join(FIXTURES_ROOT, "t1-invoices");
  for (let i = 1; i <= 12; i++) {
    const doc = await PDFDocument.create();
    doc.setTitle(`Invoice INV-2026-${String(i).padStart(3, "0")}`);
    doc.setAuthor(`Finance Bot ${i}`);
    doc.setCreator("SyntheticERP 4.2");
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const page = doc.addPage(i % 4 === 0 ? [842, 595] : [595, 842]);
    if (i === 3) page.setRotation(degrees(90));
    if (i === 9) page.setRotation(degrees(270));
    page.drawText(`INVOICE INV-2026-${String(i).padStart(3, "0")}`, {
      x: 50,
      y: 500,
      size: 16,
      font,
    });
    page.drawText(`Amount Due: USD ${(i * 125.5).toFixed(2)}`, {
      x: 50,
      y: 470,
      size: 12,
      font,
    });
    await saveDoc(doc, path.join(dir, `inv-${String(i).padStart(2, "0")}.pdf`));
  }
}

/** T2: 10-page synthetic report with structured columnar table + 2 empty/scanned pages (pages 9 & 10). */
async function generateT2(): Promise<void> {
  const dir = path.join(FIXTURES_ROOT, "t2-report");
  const doc = await PDFDocument.create();
  doc.setTitle("Q4 Operations Specification Report");
  const font = await doc.embedFont(StandardFonts.Helvetica);

  for (let p = 1; p <= 8; p++) {
    const page = doc.addPage([595, 842]);
    page.drawText(`Q4 Operations Report - Section ${p}`, {
      x: 48,
      y: 780,
      size: 15,
      font,
    });
    page.drawText(
      `Narrative paragraph for page ${p}: local execution reduces cloud token overhead and keeps sensitive documents private.`,
      { x: 48, y: 745, size: 10, font },
    );
    if (p === 2 || p === 4) {
      const rows = [
        ["SKU", "Region", "Units", "RevenueUSD"],
        [`DB-0${p}1`, "US-West", String(120 * p), String(2280 * p)],
        [`DB-0${p}2`, "EU-Central", String(85 * p), String(1615 * p)],
        [`DB-0${p}3`, "AP-East", String(64 * p), String(1216 * p)],
      ];
      rows.forEach((cols, rIdx) => {
        const y = 680 - rIdx * 22;
        cols.forEach((cell, cIdx) => {
          page.drawText(cell, { x: 48 + cIdx * 125, y, size: 10, font });
        });
      });
    }
  }
  // 2 simulated scan-only pages (no text layer)
  doc.addPage([595, 842]);
  doc.addPage([595, 842]);
  await saveDoc(doc, path.join(dir, "spec-report.pdf"));
}

/** T3: 3 contracts containing 15 synthetic PII tokens (email, phone, ID, card). */
async function generateT3(): Promise<void> {
  const dir = path.join(FIXTURES_ROOT, "t3-contracts");
  const contracts = [
    {
      name: "contract-a.pdf",
      lines: [
        "SERVICE AGREEMENT A",
        "Primary Contact Email: alice.chen@example.com",
        "Backup Email: legal.ops@acme-test.org",
        "Mobile Phone: 13800138001",
        "National ID: 110105199003071234",
        "Settlement Card: 6222021001123456789",
      ],
    },
    {
      name: "contract-b.pdf",
      lines: [
        "SERVICE AGREEMENT B",
        "Client Email: bob.wang@example.net",
        "Contact Phone: 13912345678",
        "Emergency Phone: 18600001111",
        "ID Card: 31010119881212432X",
        "Account Email: billing@sample-corp.io",
      ],
    },
    {
      name: "contract-c.pdf",
      lines: [
        "NDA AGREEMENT C",
        "Signatory Email: carol.li@example.org",
        "Signatory Phone: 13588889999",
        "Witness Email: dave.zhao@testmail.com",
        "Witness ID: 440304199506152211",
        "Backup Phone: 15011112222",
      ],
    },
  ];
  for (const c of contracts) {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const page = doc.addPage([595, 842]);
    c.lines.forEach((line, idx) => {
      page.drawText(line, { x: 48, y: 760 - idx * 28, size: 11, font });
    });
    await saveDoc(doc, path.join(dir, c.name));
  }
}

/** T5: Two versions of an agreement (v1 vs v2) with clause edits + 1 added page + metadata change. */
async function generateT5(): Promise<void> {
  const dir = path.join(FIXTURES_ROOT, "t5-diff");
  const makeVersion = async (v: 1 | 2) => {
    const doc = await PDFDocument.create();
    doc.setTitle(v === 1 ? "Master License v1.0" : "Master License v2.0");
    doc.setAuthor("Dabang Legal");
    const font = await doc.embedFont(StandardFonts.Helvetica);

    const p1 = doc.addPage([595, 842]);
    p1.drawText(`MASTER LICENSE AGREEMENT v${v}.0`, {
      x: 48,
      y: 780,
      size: 16,
      font,
    });
    p1.drawText(
      v === 1
        ? "1. Fee: One-time payment of USD 19 for up to 3 devices."
        : "1. Fee: One-time payment of USD 29 for up to 5 devices.",
      { x: 48, y: 730, size: 11, font },
    );
    p1.drawText("2. Privacy: All document processing runs strictly offline.", {
      x: 48,
      y: 700,
      size: 11,
      font,
    });

    const p2 = doc.addPage([595, 842]);
    p2.drawText(
      v === 1
        ? "3. Support Window: 12 months of minor updates included."
        : "3. Support Window: 24 months of minor updates included.",
      { x: 48, y: 760, size: 11, font },
    );

    if (v === 2) {
      const p3 = doc.addPage([595, 842]);
      p3.drawText(
        "4. Addendum: Enterprise offline bundle redistribution terms.",
        {
          x: 48,
          y: 760,
          size: 11,
          font,
        },
      );
    }
    await saveDoc(doc, path.join(dir, `agreement-v${v}.pdf`));
  };

  await makeVersion(1);
  await makeVersion(2);
}

export async function generateAllBenchFixtures(): Promise<string> {
  await generateT1();
  await generateT2();
  await generateT3();
  await generateT5();
  return FIXTURES_ROOT;
}

if (import.meta.main) {
  generateAllBenchFixtures()
    .then((root) => {
      console.log(`Generated synthetic PDF benchmark fixtures in ${root}`);
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
