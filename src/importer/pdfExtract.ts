/**
 * Extração de texto posicionado e de regiões de imagem de um PDF usando pdf.js.
 * Funciona no navegador e no Node (o módulo pdf.js é injetado por quem chama).
 */
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { buildLines, detectTwoColumns, type Line, type PageContent, type PageImage, type TextItem } from './layout';
import { assignImages, parseQuestions, type ParseResult } from './parseQuestions';

type PdfjsLib = typeof import('pdfjs-dist');
type Matrix = [number, number, number, number, number, number];

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

function mul(m1: Matrix, m2: number[]): Matrix {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

function apply(m: Matrix, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

export interface ExtractedPdf {
  doc: PDFDocumentProxy;
  pages: PageContent[];
  lines: Line[];
}

export async function extractPdf(pdfjs: PdfjsLib, data: Uint8Array, onProgress?: (done: number, total: number) => void): Promise<ExtractedPdf> {
  const doc = await pdfjs.getDocument({ data }).promise;
  const pages: PageContent[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const vp = page.getViewport({ scale: 1 });
    const items: TextItem[] = [];
    const tc = await page.getTextContent();
    for (const raw of tc.items) {
      if (!('str' in raw)) continue;
      const [vx, vy] = vp.convertToViewportPoint(raw.transform[4], raw.transform[5]);
      const h = raw.height || Math.hypot(raw.transform[2], raw.transform[3]);
      items.push({ str: raw.str, x: vx, y: vp.height - vy, width: raw.width, height: h });
    }
    const images: PageImage[] = [];
    try {
      const ops = await page.getOperatorList();
      const O = pdfjs.OPS;
      const stack: Matrix[] = [];
      let ctm: Matrix = IDENTITY;
      for (let i = 0; i < ops.fnArray.length; i++) {
        const fn = ops.fnArray[i];
        const args = ops.argsArray[i];
        if (fn === O.save) stack.push(ctm);
        else if (fn === O.restore) ctm = stack.pop() ?? IDENTITY;
        else if (fn === O.transform) ctm = mul(ctm, args as number[]);
        else if (fn === O.paintFormXObjectBegin) {
          stack.push(ctm);
          if (Array.isArray(args?.[0])) ctm = mul(ctm, args[0] as number[]);
        } else if (fn === O.paintFormXObjectEnd) ctm = stack.pop() ?? IDENTITY;
        else if (fn === O.paintImageXObject || fn === O.paintInlineImageXObject || fn === O.paintImageXObjectRepeat) {
          const pts = [apply(ctm, 0, 0), apply(ctm, 1, 0), apply(ctm, 0, 1), apply(ctm, 1, 1)].map(([x, y]) => vp.convertToViewportPoint(x, y));
          const xs = pts.map((p) => p[0]);
          const ys = pts.map((p) => p[1]);
          const x = Math.max(0, Math.min(...xs));
          const top = Math.max(0, Math.min(...ys));
          const width = Math.min(vp.width, Math.max(...xs)) - x;
          const height = Math.min(vp.height, Math.max(...ys)) - top;
          if (width >= 30 && height >= 30) images.push({ page: n, x, top, width, height });
        }
      }
    } catch {
      // Sem lista de operadores (PDF incomum): segue apenas com o texto
    }
    pages.push({ page: n, width: vp.width, height: vp.height, items, images });
    onProgress?.(n, doc.numPages);
  }
  return { doc, pages, lines: buildLines(pages) };
}

/** Remove imagens que se repetem no topo de várias páginas (logotipos de cabeçalho). */
export function filterImages(pages: PageContent[]): PageImage[] {
  const all = pages.flatMap((p) => p.images);
  const key = (i: PageImage) => `${Math.round(i.x)}:${Math.round(i.top)}:${Math.round(i.width)}:${Math.round(i.height)}`;
  const counts = new Map<string, number>();
  for (const i of all) counts.set(key(i), (counts.get(key(i)) ?? 0) + 1);
  return all.filter((i) => {
    const p = pages[i.page - 1];
    const header = i.top < p.height * 0.12 || i.top > p.height * 0.9;
    return !(header && pages.length >= 2 && (counts.get(key(i)) ?? 0) >= 2);
  });
}

export function parseExtracted(ex: Pick<ExtractedPdf, 'pages' | 'lines'>): ParseResult & { images: PageImage[] } {
  const result = parseQuestions(ex.lines);
  const images = filterImages(ex.pages);
  assignImages(
    result.questions,
    images,
    (p) => ex.pages[p - 1].width,
    (p) => detectTwoColumns(ex.pages[p - 1]),
  );
  return { ...result, images };
}

/** Recorta regiões de páginas em PNG (somente no navegador). */
export async function cropRegions(doc: PDFDocumentProxy, regions: PageImage[], scale = 2): Promise<(Blob | null)[]> {
  const byPage = new Map<number, HTMLCanvasElement>();
  const out: (Blob | null)[] = [];
  for (const r of regions) {
    let canvas = byPage.get(r.page);
    if (!canvas) {
      const page = await doc.getPage(r.page);
      const vp = page.getViewport({ scale });
      canvas = document.createElement('canvas');
      canvas.width = Math.ceil(vp.width);
      canvas.height = Math.ceil(vp.height);
      await page.render({ canvas, canvasContext: canvas.getContext('2d')!, viewport: vp }).promise;
      byPage.set(r.page, canvas);
    }
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(r.width * scale));
    c.height = Math.max(1, Math.round(r.height * scale));
    c.getContext('2d')!.drawImage(canvas, r.x * scale, r.top * scale, r.width * scale, r.height * scale, 0, 0, c.width, c.height);
    out.push(await new Promise<Blob | null>((res) => c.toBlob(res, 'image/png')));
  }
  return out;
}

/** Renderiza uma página inteira (para o recorte manual de imagens/tabelas). */
export async function renderPage(doc: PDFDocumentProxy, pageNumber: number, scale = 1.5): Promise<HTMLCanvasElement> {
  const page = await doc.getPage(pageNumber);
  const vp = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(vp.width);
  canvas.height = Math.ceil(vp.height);
  await page.render({ canvas, canvasContext: canvas.getContext('2d')!, viewport: vp }).promise;
  return canvas;
}
