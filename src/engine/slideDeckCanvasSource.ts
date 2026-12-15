import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { SlideFitMode, SlideItem } from '../core/types';

// Configure bundled offline PDF.js worker (zero external CDN requests)
if (typeof window !== 'undefined') {
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
}

const MAX_PDF_PAGES = 40;
const MAX_SLIDE_WIDTH = 1280;

function readImageDimensions(url: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth || 1280, height: img.naturalHeight || 720 });
    img.onerror = () => reject(new Error('Could not decode image file.'));
    img.src = url;
  });
}

async function rasterizePdfToSlides(
  file: File,
  onProgress?: (label: string) => void
): Promise<SlideItem[]> {
  const bytes = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(bytes) });
  const pdf = await loadingTask.promise;
  const total = Math.min(pdf.numPages, MAX_PDF_PAGES);
  const baseName = file.name.replace(/\.pdf$/i, '').slice(0, 36);
  const results: SlideItem[] = [];

  const renderCanvas = document.createElement('canvas');
  const renderCtx = renderCanvas.getContext('2d', { alpha: false });
  if (!renderCtx) {
    throw new Error('Canvas 2D context unavailable for PDF import.');
  }

  for (let pageNum = 1; pageNum <= total; pageNum++) {
    onProgress?.(`Rendering PDF slide ${pageNum} of ${total}...`);
    const page = await pdf.getPage(pageNum);
    const unscaled = page.getViewport({ scale: 1 });
    const scale = Math.min(2, MAX_SLIDE_WIDTH / Math.max(1, unscaled.width));
    const viewport = page.getViewport({ scale });

    renderCanvas.width = Math.max(1, Math.round(viewport.width));
    renderCanvas.height = Math.max(1, Math.round(viewport.height));
    renderCtx.fillStyle = '#FFFFFF';
    renderCtx.fillRect(0, 0, renderCanvas.width, renderCanvas.height);

    await page.render({
      canvasContext: renderCtx,
      canvas: renderCanvas,
      viewport,
    }).promise;

    const blob = await new Promise<Blob | null>((resolve) =>
      renderCanvas.toBlob(resolve, 'image/jpeg', 0.9)
    );
    if (!blob) continue;

    const previewUrl = URL.createObjectURL(blob);
    results.push({
      id: `sl-${crypto.randomUUID().slice(0, 8)}`,
      title: `${baseName} — Page ${pageNum}`,
      previewUrl,
      width: renderCanvas.width,
      height: renderCanvas.height,
      sourceType: 'pdf',
    });
  }

  await loadingTask.destroy();
  return results;
}

/**
 * Imports user-selected local images (PNG, JPG, WebP, SVG) and/or multi-page PDF decks
 * completely on-device into crisp ready-to-present SlideItem objects.
 */
export async function importSlideFiles(
  files: FileList | File[],
  onProgress?: (label: string) => void
): Promise<SlideItem[]> {
  const list = Array.from(files);
  const slides: SlideItem[] = [];

  for (const file of list) {
    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
    if (isPdf) {
      const pdfSlides = await rasterizePdfToSlides(file, onProgress);
      slides.push(...pdfSlides);
      continue;
    }

    if (file.type.startsWith('image/') || /\.(png|jpe?g|webp|svg|gif)$/i.test(file.name)) {
      onProgress?.(`Loading ${file.name}...`);
      const previewUrl = URL.createObjectURL(file);
      try {
        const dims = await readImageDimensions(previewUrl);
        slides.push({
          id: `sl-${crypto.randomUUID().slice(0, 8)}`,
          title: file.name.replace(/\.[^.]+$/, '').slice(0, 48),
          previewUrl,
          width: dims.width,
          height: dims.height,
          sourceType: 'image',
        });
      } catch {
        URL.revokeObjectURL(previewUrl);
      }
    }
  }

  return slides;
}

/**
 * On-demand Image & PDF Slide Deck Broadcast Source (`kind: 'slides'`):
 * Paints the active slide onto a 1280x720 matte broadcast canvas (`captureStream(8)`).
 * Zero idle CPU: only repaints when active slide, fit mode, or slide counter toggle changes.
 */
export class SlideDeckCanvasSource {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private stream: MediaStream | null = null;
  private imageCache = new Map<string, HTMLImageElement>();
  private renderToken = 0;

  constructor(width = 1280, height = 720) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = width;
    this.canvas.height = height;
    this.ctx = this.canvas.getContext('2d', { alpha: false })!;
    this.paintEmpty();
  }

  public getStream(): MediaStream {
    if (!this.stream) {
      this.stream = this.canvas.captureStream(8);
    }
    return this.stream;
  }

  public update(
    slides: SlideItem[],
    activeIndex: number,
    fitMode: SlideFitMode,
    showSlideNumber: boolean
  ): void {
    // Prune stale images from cache
    const validIds = new Set(slides.map((s) => s.id));
    for (const key of this.imageCache.keys()) {
      if (!validIds.has(key)) this.imageCache.delete(key);
    }

    const slide = slides[activeIndex];
    if (!slide) {
      this.paintEmpty();
      return;
    }

    const token = ++this.renderToken;
    const cached = this.imageCache.get(slide.id);
    if (cached && cached.complete && cached.naturalWidth > 0) {
      this.paintSlide(cached, activeIndex, slides.length, fitMode, showSlideNumber);
      return;
    }

    const img = new Image();
    img.onload = () => {
      this.imageCache.set(slide.id, img);
      if (token === this.renderToken) {
        this.paintSlide(img, activeIndex, slides.length, fitMode, showSlideNumber);
      }
    };
    img.onerror = () => {
      if (token === this.renderToken) {
        this.paintEmpty('Could not render slide image');
      }
    };
    img.src = slide.previewUrl;
  }

  private paintEmpty(subtitle = 'Import images or a PDF deck in the Sources tab'): void {
    const W = this.canvas.width;
    const H = this.canvas.height;
    const ctx = this.ctx;
    ctx.fillStyle = '#0F1217';
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = '#E2E8F0';
    ctx.font = '600 28px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Slide Deck Ready', W / 2, H / 2 - 10);
    ctx.fillStyle = '#8B95A5';
    ctx.font = '400 16px "JetBrains Mono", monospace';
    ctx.fillText(subtitle, W / 2, H / 2 + 24);
    ctx.textAlign = 'left';
  }

  private paintSlide(
    img: HTMLImageElement,
    activeIndex: number,
    total: number,
    fitMode: SlideFitMode,
    showSlideNumber: boolean
  ): void {
    const W = this.canvas.width;
    const H = this.canvas.height;
    const ctx = this.ctx;
    ctx.fillStyle = '#0B0D11';
    ctx.fillRect(0, 0, W, H);

    const iw = img.naturalWidth || W;
    const ih = img.naturalHeight || H;
    const scale = fitMode === 'cover' ? Math.max(W / iw, H / ih) : Math.min(W / iw, H / ih);
    const drawW = iw * scale;
    const drawH = ih * scale;
    const dx = (W - drawW) / 2;
    const dy = (H - drawH) / 2;
    ctx.drawImage(img, dx, dy, drawW, drawH);

    if (showSlideNumber && total > 0) {
      const label = `${activeIndex + 1} / ${total}`;
      ctx.font = '600 15px "JetBrains Mono", monospace';
      const tw = ctx.measureText(label).width;
      const boxW = tw + 24;
      const boxH = 32;
      const bx = W - boxW - 22;
      const by = H - boxH - 20;

      ctx.fillStyle = 'rgba(14, 16, 19, 0.82)';
      ctx.beginPath();
      ctx.roundRect(bx, by, boxW, boxH, 6);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = '#F2F4F8';
      ctx.textAlign = 'center';
      ctx.fillText(label, bx + boxW / 2, by + 21);
      ctx.textAlign = 'left';
    }
  }

  public dispose(): void {
    this.imageCache.clear();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
  }
}
