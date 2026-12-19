/**
 * Reconstrução de linhas de texto a partir dos itens posicionados que o pdf.js devolve.
 * Trata provas em uma ou duas colunas e remove cabeçalhos/rodapés repetidos.
 */

export interface TextItem {
  str: string;
  x: number;
  y: number; // coordenada PDF (origem embaixo)
  width: number;
  height: number;
}

export interface PageImage {
  page: number;
  x: number;
  /** Distância do topo da página até o topo da imagem. */
  top: number;
  width: number;
  height: number;
}

export interface PageContent {
  page: number; // 1-based
  width: number;
  height: number;
  items: TextItem[];
  images: PageImage[];
}

export interface Line {
  text: string;
  page: number;
  column: 0 | 1;
  /** Posição vertical a partir do topo da página (0 = topo). */
  top: number;
  x: number;
  /** Ordem global de leitura. */
  order: number;
  fontSize: number;
}

function groupLines(items: TextItem[], page: number, pageHeight: number, column: 0 | 1): Omit<Line, 'order'>[] {
  const sorted = items.filter((i) => i.str.trim() !== '' || i.width > 0).slice().sort((a, b) => b.y - a.y || a.x - b.x);
  const rows: { y: number; items: TextItem[] }[] = [];
  for (const it of sorted) {
    const tol = Math.max(2, it.height * 0.45);
    const row = rows.find((r) => Math.abs(r.y - it.y) <= tol);
    if (row) row.items.push(it);
    else rows.push({ y: it.y, items: [it] });
  }
  rows.sort((a, b) => b.y - a.y);
  return rows
    .map((r) => {
      const its = r.items.sort((a, b) => a.x - b.x);
      let text = '';
      let lastEnd = -Infinity;
      for (const it of its) {
        const gap = it.x - lastEnd;
        if (text && gap > Math.max(1, it.height * 0.18) && !text.endsWith(' ') && !it.str.startsWith(' ')) text += ' ';
        text += it.str;
        lastEnd = it.x + it.width;
      }
      const fontSize = Math.max(...its.map((i) => i.height));
      return { text: text.replace(/\s+/g, ' ').trim(), page, column, top: pageHeight - r.y, x: its[0].x, fontSize };
    })
    .filter((l) => l.text !== '');
}

/** Decide se a página está em duas colunas: poucos itens cruzam o meio e ambos os lados têm conteúdo. */
export function detectTwoColumns(p: PageContent): boolean {
  const mid = p.width / 2;
  const items = p.items.filter((i) => i.str.trim().length > 1);
  if (items.length < 20) return false;
  const crossing = items.filter((i) => i.x < mid - 4 && i.x + i.width > mid + 4).length;
  const left = items.filter((i) => i.x + i.width <= mid + 4).length;
  const right = items.filter((i) => i.x >= mid - 4).length;
  return crossing / items.length < 0.04 && left / items.length > 0.2 && right / items.length > 0.2;
}

export function pageLines(p: PageContent): Omit<Line, 'order'>[] {
  if (!detectTwoColumns(p)) return groupLines(p.items, p.page, p.height, 0);
  const mid = p.width / 2;
  // Itens que cruzam o meio (títulos centrais) ficam na coluna da esquerda, no topo
  const leftItems = p.items.filter((i) => i.x < mid - 4);
  const rightItems = p.items.filter((i) => i.x >= mid - 4);
  return [...groupLines(leftItems, p.page, p.height, 0), ...groupLines(rightItems, p.page, p.height, 1)];
}

const norm = (s: string) => s.toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ').trim();

/** Linhas repetidas em muitas páginas (cabeçalho/rodapé) e numeração de página são removidas. */
export function buildLines(pages: PageContent[]): Line[] {
  const perPage = pages.map((p) => pageLines(p));
  const counts = new Map<string, number>();
  for (const lines of perPage) {
    const seen = new Set<string>();
    for (const l of lines) {
      const k = norm(l.text);
      if (!seen.has(k)) {
        seen.add(k);
        counts.set(k, (counts.get(k) ?? 0) + 1);
      }
    }
  }
  const threshold = Math.max(3, Math.ceil(pages.length * 0.5));
  const out: Line[] = [];
  let order = 0;
  perPage.forEach((lines, pi) => {
    const h = pages[pi].height;
    for (const l of lines) {
      const k = norm(l.text);
      // Só remove repetições na faixa de cabeçalho/rodapé (10% superior/inferior da página)
      const inMargin = l.top < h * 0.1 || l.top > h * 0.9;
      if (inMargin && pages.length >= 3 && (counts.get(k) ?? 0) >= threshold) continue;
      if (inMargin && /^(p[aá]gina\s*)?#(\s*(de|\/)\s*#)?$/i.test(k)) continue;
      out.push({ ...l, order: order++ });
    }
  });
  return out;
}
