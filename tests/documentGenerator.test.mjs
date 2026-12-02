import test from "node:test";
import assert from "node:assert/strict";
import {
  DocumentGeneratorService,
  TaskDocumentExtractor,
  normalizeDocumentFormat,
  sanitizeDocumentFileName
} from "../src/intelligence/documentGenerator.js";
import { PromptModuleRegistry, MODULE_IDS } from "../src/intelligence/tokenOptimizer.js";
import { serializeTableToken } from "../src/cardTable.js";

function bytesToAscii(bytes) {
  return Buffer.from(bytes).toString("latin1");
}

function assertValidZip(bytes) {
  assert.ok(bytes instanceof Uint8Array);
  assert.equal(bytes[0], 0x50); // P
  assert.equal(bytes[1], 0x4b); // K
  assert.equal(bytes[2], 0x03);
  assert.equal(bytes[3], 0x04);
}

test("normalizeDocumentFormat and sanitizeDocumentFileName handle aliases and extensions", () => {
  assert.equal(normalizeDocumentFormat("excel"), "xlsx");
  assert.equal(normalizeDocumentFormat("powerpoint"), "pptx");
  assert.equal(normalizeDocumentFormat("word"), "docx");
  assert.equal(normalizeDocumentFormat("", "relatorio.pdf"), "pdf");
  assert.equal(sanitizeDocumentFileName("Fluxo: Task / 1", "pdf"), "Fluxo- Task - 1.pdf");
  assert.equal(sanitizeDocumentFileName("orcamento.xlsx", "xlsx"), "orcamento.xlsx");
});

test("DocumentGeneratorService generates valid PDF with flowchart, table, and accents", () => {
  const service = new DocumentGeneratorService();
  const out = service.generate({
    format: "pdf",
    fileName: "fluxo-projeto.pdf",
    title: "Planejamento de Produção",
    subtitle: "Organização em fluxo",
    flow: [
      { title: "Início", description: "Levantar requisitos", status: "complete", color: "emerald", next: ["Execução"] },
      { title: "Execução", description: "Implementar solução", status: "ongoing", color: "blue", next: [] }
    ],
    table: {
      title: "Custos",
      headers: ["Item", "Valor"],
      rows: [["Design", "1500"], ["Dev", "3500"]]
    }
  });

  assert.equal(out.format, "pdf");
  assert.equal(out.fileName, "fluxo-projeto.pdf");
  assert.equal(out.mimeType, "application/pdf");
  const ascii = bytesToAscii(out.bytes);
  assert.ok(ascii.startsWith("%PDF-1.4\n"));
  assert.ok(ascii.includes("%%EOF"));
  assert.ok(ascii.includes("/WinAnsiEncoding"));
  assert.ok(ascii.includes("Fluxo"));
});

test("DocumentGeneratorService generates valid XLSX with formulas and multiple sheets", () => {
  const service = new DocumentGeneratorService();
  const out = service.generate({
    format: "xlsx",
    title: "Orçamento",
    sheets: [
      {
        name: "Custos",
        headers: ["Item", "Valor"],
        rows: [["Servidor", 200], ["Domínio", 50], ["Total", "=SUM(B2:B3)"]]
      }
    ]
  });

  assertValidZip(out.bytes);
  assert.equal(out.format, "xlsx");
  const text = Buffer.from(out.bytes).toString("utf8");
  assert.ok(text.includes("xl/workbook.xml"));
  assert.ok(text.includes("xl/worksheets/sheet1.xml"));
  assert.ok(text.includes("<f>SUM(B2:B3)</f>"));
});

test("DocumentGeneratorService generates valid PPTX and DOCX OpenXML packages", () => {
  const service = new DocumentGeneratorService();

  const pptx = service.generate({
    format: "pptx",
    title: "Apresentação Q1",
    slides: [
      { title: "Apresentação Q1", subtitle: "Resumo executivo", isCover: true },
      { title: "Próximos Passos", bullets: ["Finalizar API", "Publicar versão"] }
    ]
  });
  assertValidZip(pptx.bytes);
  const pptxStr = Buffer.from(pptx.bytes).toString("utf8");
  assert.ok(pptxStr.includes("ppt/presentation.xml"));
  assert.ok(pptxStr.includes("ppt/slides/slide1.xml"));
  assert.ok(pptxStr.includes("ppt/slides/slide2.xml"));

  const docx = service.generate({
    format: "docx",
    title: "Relatório Técnico",
    sections: [
      { heading: "Resumo", body: "Documento gerado automaticamente.", bullets: ["Item A", "Item B"] }
    ]
  });
  assertValidZip(docx.bytes);
  const docxStr = Buffer.from(docx.bytes).toString("utf8");
  assert.ok(docxStr.includes("word/document.xml"));
  assert.ok(docxStr.includes("Relatório Técnico"));
});

test("TaskDocumentExtractor extracts topological card flow and embedded tables from active task", () => {
  const tableToken = serializeTableToken({
    rows: [["Tarefa", "Horas"], ["Backend", "8"], ["Frontend", "6"]]
  });
  const taskContext = {
    user: { id: "u1", name: "Rafael" },
    task: { id: "t1", title: "Lançamento App", status: "ongoing", priority: "high" },
    board: {
      title: "Lançamento App",
      nodes: [
        { id: "root", isRoot: true, title: "Lançamento App" },
        { id: "c2", title: "Testes", body: "[ ] Testar fluxo", status: "ongoing", color: "amber", x: 300, y: 100 },
        { id: "c1", title: "Desenvolvimento", body: "[x] Criar API", status: "complete", color: "emerald", x: 100, y: 100 },
        { id: "c3", title: "Estimativa", body: tableToken, type: "table", x: 500, y: 100 }
      ],
      links: [
        { from: "c1", to: "c2" }
      ]
    }
  };

  const doc = TaskDocumentExtractor.fromTask(taskContext);
  assert.equal(doc.title, "Lançamento App");
  assert.equal(doc.flow.length, 2);
  assert.equal(doc.flow[0].title, "Desenvolvimento");
  assert.deepEqual(doc.flow[0].next, ["Testes"]);
  assert.equal(doc.flow[1].title, "Testes");
  assert.equal(doc.sheets.length, 1);
  assert.deepEqual(doc.sheets[0].headers, ["Tarefa", "Horas"]);

  const service = new DocumentGeneratorService();
  const pdf = service.generate({ format: "pdf", fromTaskCards: true }, taskContext);
  assert.ok(bytesToAscii(pdf.bytes).startsWith("%PDF-1.4\n"));
});

test("TaskDocumentExtractor strips HTML tags, markdown markers, token counts, root node and empty tables", () => {
  const emptyTableToken = serializeTableToken({
    rows: [["", "", ""], ["", "", ""]]
  });
  const doc = TaskDocumentExtractor.fromTask({
    user: { id: "u1", name: "Rafael" },
    task: { id: "t1", title: "video", status: "ongoing" },
    board: {
      title: "video",
      nodes: [
        { id: "root-1", title: "video", body: "" },
        {
          id: "c1",
          title: "### Resumo do Vídeo",
          body: "**Personagem:** Virgil\n<b>Pergunta:</b> teste <i>· 827 tok</i>",
          status: "ongoing"
        },
        { id: "c2", title: emptyTableToken, body: "", type: "table" }
      ],
      links: [{ from: "root-1", to: "c1" }]
    }
  });

  assert.equal(doc.flow.length, 1);
  assert.equal(doc.flow[0].title, "Resumo do Vídeo");
  assert.equal(doc.flow[0].status, "Em andamento");
  assert.ok(!doc.flow[0].description.includes("<b>"));
  assert.ok(!doc.flow[0].description.includes("**"));
  assert.ok(!doc.flow[0].description.includes("827 tok"));
  assert.equal(doc.sections.length, 0);
});

test("PdfDocumentBuilder renders real 2D Landscape A4 diagram with branching links from canvas", () => {
  const service = new DocumentGeneratorService();
  const taskContext = {
    user: { id: "u1", name: "Rafael" },
    task: { id: "t-flow", title: "Manutenção", status: "ongoing", priority: "normal" },
    board: {
      title: "Manutenção",
      nodes: [
        { id: "root", title: "Nova task", x: 0, y: 0, w: 384, h: 96 },
        { id: "n1", title: "spart part?", x: 450, y: 300, w: 384, h: 192, status: "ongoing" },
        { id: "n2", title: "Is it avail in our stock?", x: 900, y: 300, w: 384, h: 192, status: "ongoing" },
        { id: "n3", title: "to shop", x: 1350, y: 60, w: 384, h: 192, status: "ongoing" },
        { id: "n4", title: "ALT solution (yes)", x: 1350, y: 540, w: 384, h: 192, status: "ongoing" },
        { id: "n5", title: "Compile file", x: 2250, y: 0, w: 384, h: 192, status: "complete", color: "emerald" }
      ],
      links: [
        { from: "root", to: "n1", fromPort: "bottom", toPort: "in" },
        { from: "n1", to: "n2", fromPort: "out", toPort: "in" },
        { from: "n2", to: "n3", fromPort: "out", toPort: "in" },
        { from: "n2", to: "n4", fromPort: "bottom", toPort: "top" },
        { from: "n3", to: "n5", fromPort: "out", toPort: "in" }
      ]
    }
  };

  const pdf = service.generate({ format: "pdf", fromTaskCards: true }, taskContext);
  const ascii = bytesToAscii(pdf.bytes);
  // Page 1 must be Landscape A4 (841.89 x 595.28)
  assert.ok(ascii.includes("/MediaBox [0 0 841.89 595.28]"));
  // Page 2 must be Portrait A4 (595.28 x 841.89) with branch details
  assert.ok(ascii.includes("/MediaBox [0 0 595.28 841.89]"));
  assert.ok(ascii.includes("Ramifica para: to shop || ALT solution \\(yes\\)"));
});

test("PromptModuleRegistry activates DOCUMENTS module for PDF, Excel, PPTX, Word requests", () => {
  const registry = new PromptModuleRegistry();
  const modsPdf = registry.detectModules({ userPrompt: "organize essa task em um fluxo em pdf" });
  const modsXlsx = registry.detectModules({ userPrompt: "crie um excel com os custos" });
  const modsPptx = registry.detectModules({ userPrompt: "gere uma apresentação pptx dessa task" });

  assert.ok(modsPdf.includes(MODULE_IDS.DOCUMENTS));
  assert.ok(modsXlsx.includes(MODULE_IDS.DOCUMENTS));
  assert.ok(modsPptx.includes(MODULE_IDS.DOCUMENTS));
});
