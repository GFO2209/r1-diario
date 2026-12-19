import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { db } from '../../data/db';
import { AREAS } from '../../domain/catalog';
import type { AreaId } from '../../domain/types';
import { uid } from '../../domain/util';
import { DuplicateIndex } from '../../importer/dedupe';
import { draftsFromParsed, type AreaRange, type Draft, type DraftImage, type ExamMeta } from '../../importer/drafts';
import { parseAnswerKey, type KeyValue } from '../../importer/parseAnswerKey';
import { cropRegions, extractPdf, parseExtracted, renderPage } from '../../importer/pdfExtract';
import { Button, Field, inputCls, Notice, NumberInput, Page, Progress, SectionTitle, Sheet } from '../../ui/components';
import { DraftReview, emptyMeta, ExamMetaForm, metaProblems } from './shared';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

type Step = 'meta' | 'extracting' | 'review' | 'done';

export default function ImportPdf() {
  const nav = useNavigate();
  const [step, setStep] = useState<Step>('meta');
  const [meta, setMeta] = useState<ExamMeta>(emptyMeta());
  const [file, setFile] = useState<File | null>(null);
  const [keyFile, setKeyFile] = useState<File | null>(null);
  const [keyText, setKeyText] = useState('');
  const [ranges, setRanges] = useState<AreaRange[]>([]);
  const [progress, setProgress] = useState(0);
  const [info, setInfo] = useState<{ pages: number; found: number; warnings: string[]; keyWarnings: string[]; keyCount: number } | null>(null);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [cropFor, setCropFor] = useState<string | null>(null);
  const [result, setResult] = useState<{ published: number; drafted: number } | null>(null);

  const run = async () => {
    if (!file) return;
    setError(null);
    setStep('extracting');
    setProgress(0);
    try {
      const ex = await extractPdf(pdfjs, new Uint8Array(await file.arrayBuffer()), (d, t) => setProgress(d / t));
      setDoc(ex.doc);
      const parsed = parseExtracted(ex);

      let key: Map<number, KeyValue> | null = null;
      let keyWarnings: string[] = [];
      let text = keyText.trim();
      if (keyFile) {
        const kx = await extractPdf(pdfjs, new Uint8Array(await keyFile.arrayBuffer()));
        text = kx.lines.map((l) => l.text).join('\n');
        void kx.doc.loadingTask.destroy();
      }
      if (text) {
        const r = parseAnswerKey(text);
        key = r.key.size ? r.key : null;
        keyWarnings = r.warnings;
        if (!r.key.size) keyWarnings.push('Não foi possível ler o gabarito. Informe as respostas manualmente na revisão.');
      }

      const blobs = parsed.images.length ? await cropRegions(ex.doc, parsed.images) : [];
      const images: (DraftImage | null)[] = blobs.map((b) => (b ? { id: uid(), blob: b, mime: 'image/png' } : null));
      const existing = await db.questions.toArray();
      const index = new DuplicateIndex(existing);
      const ds = draftsFromParsed(parsed.questions, key, meta, ranges, images, index);
      setDrafts(ds);
      setInfo({ pages: ex.pages.length, found: ds.length, warnings: parsed.warnings, keyWarnings, keyCount: key?.size ?? 0 });
      setStep('review');
    } catch (e) {
      setError(`Falha ao ler o PDF: ${(e as Error).message}`);
      setStep('meta');
    }
  };

  useEffect(() => () => void doc?.loadingTask.destroy(), [doc]);

  if (step === 'done' && result)
    return (
      <Page title="Importação concluída" back="/admin">
        <Notice tone="ok" className="mt-2">
          {result.published} questão(ões) publicadas{result.drafted ? ` e ${result.drafted} salvas como rascunho` : ''}.
        </Notice>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <Button variant="secondary" onClick={() => nav('/admin')}>
            Voltar ao painel
          </Button>
          <Button onClick={() => nav('/questoes')}>Ver no banco</Button>
        </div>
      </Page>
    );

  return (
    <Page title="Importar prova em PDF" back="/admin">
      {step === 'meta' && (
        <>
          <Notice className="mt-1">
            Use apenas provas oficiais publicadas pela instituição/banca ou material com autorização. O PDF precisa ter texto selecionável; provas escaneadas exigem OCR antes da
            importação. Nada é publicado sem a sua revisão.
          </Notice>
          <SectionTitle>1. Dados da prova</SectionTitle>
          <ExamMetaForm meta={meta} onChange={setMeta} />

          <SectionTitle>2. Arquivos</SectionTitle>
          <div className="space-y-3">
            <Field label="Caderno de questões (PDF)">
              <input type="file" accept="application/pdf" className={inputCls} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </Field>
            <Field label="Gabarito oficial (PDF, opcional)">
              <input type="file" accept="application/pdf" className={inputCls} onChange={(e) => setKeyFile(e.target.files?.[0] ?? null)} />
            </Field>
            <Field label="…ou cole o gabarito" hint="Formatos aceitos: “01 - A”, “1) B”, “01 A 02 C 03 ANULADA”, ou tabela com números numa linha e letras na outra.">
              <textarea className={`${inputCls} min-h-20`} value={keyText} onChange={(e) => setKeyText(e.target.value)} placeholder="01 A 02 C 03 B …" />
            </Field>
          </div>

          <SectionTitle>3. Áreas por numeração (opcional)</SectionTitle>
          <p className="mb-2 text-[13px] text-muted">Se a prova não tiver títulos de seção, informe as faixas. Ex.: 1 a 20 = Clínica Médica.</p>
          <RangesEditor ranges={ranges} onChange={setRanges} />

          {error && (
            <Notice tone="bad" className="mt-3">
              {error}
            </Notice>
          )}
          <div className="pb-safe sticky bottom-16 mt-6 bg-bg py-3">
            {metaProblems(meta).length > 0 && <p className="mb-2 text-center text-[13px] text-bad">{metaProblems(meta)[0]}</p>}
            <Button block size="lg" disabled={!file || metaProblems(meta).length > 0} onClick={run}>
              Extrair questões
            </Button>
          </div>
        </>
      )}

      {step === 'extracting' && (
        <div className="mt-10 text-center">
          <p className="text-[15px]">Lendo o PDF…</p>
          <Progress value={progress} className="mx-auto mt-3 max-w-xs" />
          <p className="mt-2 text-[13px] text-muted">{Math.round(progress * 100)}%</p>
        </div>
      )}

      {step === 'review' && info && (
        <>
          <Notice tone={info.found ? 'info' : 'bad'} className="mt-1">
            {info.pages} página(s) · {info.found} questão(ões) identificadas · gabarito: {info.keyCount ? `${info.keyCount} respostas lidas` : 'não informado'}
            {[...info.warnings, ...info.keyWarnings].map((w) => (
              <div key={w} className="mt-1 text-[13px]">
                • {w}
              </div>
            ))}
          </Notice>
          <div className="mt-3">
            <DraftReview
              drafts={drafts}
              setDrafts={setDrafts}
              meta={meta}
              onCrop={(id) => setCropFor(id)}
              onPublished={(r) => {
                setResult(r);
                setStep('done');
              }}
            />
          </div>
          {doc && cropFor && (
            <CropSheet
              doc={doc}
              onClose={() => setCropFor(null)}
              onCrop={(img) => {
                setDrafts(drafts.map((d) => (d.tempId === cropFor ? { ...d, images: [...d.images, img] } : d)));
                setCropFor(null);
              }}
            />
          )}
        </>
      )}
    </Page>
  );
}

function RangesEditor({ ranges, onChange }: { ranges: AreaRange[]; onChange: (r: AreaRange[]) => void }) {
  return (
    <div className="space-y-2">
      {ranges.map((r, i) => (
        <div key={i} className="flex items-center gap-2">
          <NumberInput className="w-20" value={r.from} max={999} onChange={(n) => onChange(ranges.map((x, j) => (j === i ? { ...x, from: n ?? 1 } : x)))} aria-label="De" />
          <span className="text-muted">a</span>
          <NumberInput className="w-20" value={r.to} max={999} onChange={(n) => onChange(ranges.map((x, j) => (j === i ? { ...x, to: n ?? 1 } : x)))} aria-label="Até" />
          <select className={inputCls} value={r.area} onChange={(e) => onChange(ranges.map((x, j) => (j === i ? { ...x, area: e.target.value as AreaId } : x)))}>
            {AREAS.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
              </option>
            ))}
          </select>
          <button className="px-2 text-faint hover:text-bad" aria-label="Remover faixa" onClick={() => onChange(ranges.filter((_, j) => j !== i))}>
            ×
          </button>
        </div>
      ))}
      <Button
        size="sm"
        variant="secondary"
        onClick={() => {
          const last = ranges[ranges.length - 1];
          const from = last ? last.to + 1 : 1;
          onChange([...ranges, { from, to: from + 19, area: AREAS[Math.min(ranges.length, 4)].id }]);
        }}
      >
        + Faixa
      </Button>
    </div>
  );
}

/** Recorte manual de uma região da página (imagens, tabelas, gráficos que a extração não separou). */
function CropSheet({ doc, onClose, onCrop }: { doc: PDFDocumentProxy; onClose: () => void; onCrop: (img: DraftImage) => void }) {
  const [page, setPage] = useState(1);
  const [src, setSrc] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const [sel, setSel] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const drag = useRef(false);

  useEffect(() => {
    let alive = true;
    setSrc(null);
    setSel(null);
    renderPage(doc, page, 2).then((c) => {
      if (!alive) return;
      canvasRef.current = c;
      setSrc(c.toDataURL('image/png'));
    });
    return () => {
      alive = false;
    };
  }, [doc, page]);

  const pos = (e: React.PointerEvent) => {
    const r = imgRef.current!.getBoundingClientRect();
    return { x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)) };
  };
  const box = sel && { left: Math.min(sel.x0, sel.x1), top: Math.min(sel.y0, sel.y1), w: Math.abs(sel.x1 - sel.x0), h: Math.abs(sel.y1 - sel.y0) };

  const use = () => {
    const c = canvasRef.current;
    if (!c || !box || box.w < 0.02 || box.h < 0.02) return;
    const out = document.createElement('canvas');
    out.width = Math.round(box.w * c.width);
    out.height = Math.round(box.h * c.height);
    out.getContext('2d')!.drawImage(c, box.left * c.width, box.top * c.height, out.width, out.height, 0, 0, out.width, out.height);
    out.toBlob((b) => b && onCrop({ id: uid(), blob: b, mime: 'image/png' }), 'image/png');
  };

  return (
    <Sheet open onClose={onClose} title="Recortar da página">
      <div className="mb-2 flex items-center justify-between gap-2">
        <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>
          Anterior
        </Button>
        <span className="text-[13px] text-muted">
          Página {page} de {doc.numPages}
        </span>
        <Button size="sm" variant="secondary" disabled={page >= doc.numPages} onClick={() => setPage(page + 1)}>
          Próxima
        </Button>
      </div>
      <p className="mb-2 text-[12px] text-muted">Arraste sobre a imagem ou tabela para selecionar.</p>
      <div className="relative touch-none select-none overflow-hidden rounded-lg border border-line bg-white">
        {src ? (
          <img
            ref={imgRef}
            src={src}
            alt={`Página ${page}`}
            className="w-full"
            draggable={false}
            onPointerDown={(e) => {
              (e.target as HTMLElement).setPointerCapture(e.pointerId);
              drag.current = true;
              const p = pos(e);
              setSel({ x0: p.x, y0: p.y, x1: p.x, y1: p.y });
            }}
            onPointerMove={(e) => {
              if (!drag.current || !sel) return;
              const p = pos(e);
              setSel({ ...sel, x1: p.x, y1: p.y });
            }}
            onPointerUp={() => (drag.current = false)}
          />
        ) : (
          <div className="py-20 text-center text-sm text-muted">Renderizando…</div>
        )}
        {box && (
          <div
            className="pointer-events-none absolute border-2 border-accent bg-accent/10"
            style={{ left: `${box.left * 100}%`, top: `${box.top * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` }}
          />
        )}
      </div>
      <Button block className="mt-3" disabled={!box || box.w < 0.02 || box.h < 0.02} onClick={use}>
        Usar recorte
      </Button>
    </Sheet>
  );
}
