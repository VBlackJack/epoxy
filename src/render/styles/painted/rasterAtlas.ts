/*
 * Copyright 2026 Julien Bombled
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import type { AtlasManifest, PaintedAtlas, RasterCells, RasterDrawOptions, RasterTint } from './atlasTypes';

/** Something the loader can fetch and decode: an HTMLImageElement, or a stand-in in tests. */
export interface AtlasImage {
  src: string;
  decode(): Promise<void>;
}

/** Creates an empty image to load; undefined where images do not exist (node). */
export type AtlasImageFactory = () => AtlasImage | undefined;

/** Creates a canvas of the given size; undefined where no canvas exists. */
export type CellCanvasFactory = (width: number, height: number) => HTMLCanvasElement | undefined;

/** Scaled cells kept for reuse; the oldest one leaves first. */
export const RASTER_CELL_CACHE_LIMIT = 512;

/** Cells of the hero sheet start with this and are usable as soon as that sheet is, whatever the ground does. */
export const HERO_CELL_PREFIX = 'hero_';

/** Developer log text for a sheet that failed to fetch or decode. */
const ATLAS_LOAD_FAILED_REPORT = 'Painted sheet failed to load; the plain drawing is used until a later attempt:';

const defaultImageFactory: AtlasImageFactory = () => (typeof Image === 'undefined' ? undefined : new Image());

const defaultCanvasFactory: CellCanvasFactory = (width, height) => {
  if (typeof document === 'undefined') return undefined;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
};

/**
 * Preloads one sheet. It never throws: when images are unavailable or the file fails to load, `ready` stays false.
 * A failed load is logged and retried the next time `load()` is called; where images do not exist at all, the
 * loader gives up for good.
 */
export class RasterAtlasLoader {
  private loaded: CanvasImageSource | null = null;
  private loadVersion = 0;
  private attempt: Promise<void> | null = null;

  constructor(
    private readonly url: string,
    public readonly manifest: AtlasManifest,
    private readonly createImage: AtlasImageFactory = defaultImageFactory,
    private readonly onReady: (() => void) | null = null
  ) {}

  public get ready(): boolean {
    return this.loaded !== null;
  }

  /** Bumps when the sheet arrives. */
  public get version(): number {
    return this.loadVersion;
  }

  /** The decoded sheet, or null while it is not usable. */
  public get image(): CanvasImageSource | null {
    return this.loaded;
  }

  /** Starts loading unless an attempt is running or succeeded; resolves when done, whether or not it worked. */
  public load(): Promise<void> {
    this.attempt ??= this.run();
    return this.attempt;
  }

  private async run(): Promise<void> {
    const img = this.createImage();
    // Images missing altogether is permanent: the settled attempt stays, so nothing is retried.
    if (!img) return;
    try {
      img.src = this.url;
      await img.decode();
    } catch (error) {
      // A failed fetch may be transient, so a later call tries again.
      this.attempt = null;
      console.warn(ATLAS_LOAD_FAILED_REPORT, this.url, error);
      return;
    }
    this.loaded = img as unknown as CanvasImageSource;
    this.loadVersion += 1;
    this.onReady?.();
  }
}

/** Remainder that stays positive for a negative position (a paste preview hanging over the map edge). */
function wrap(value: number, span: number): number {
  return ((value % span) + span) % span;
}

/**
 * The cells of several sheets, each drawn once per pixel size into its own canvas and blitted from there. The key
 * holds the part of the texture, never the map position, so a large map reuses a handful of canvases.
 */
export class RasterCellCache implements RasterCells {
  private readonly scaled = new Map<string, HTMLCanvasElement>();

  constructor(
    private readonly sheets: readonly RasterAtlasLoader[],
    private readonly createCanvas: CellCanvasFactory = defaultCanvasFactory,
    private readonly limit: number = RASTER_CELL_CACHE_LIMIT
  ) {}

  public get version(): string {
    return this.sheets.map((sheet) => sheet.version).join('.');
  }

  /** Frees the scaled canvases; they are made again when next drawn. */
  public clear(): void {
    this.scaled.clear();
  }

  public has(name: string): boolean {
    return this.sheetOf(name) !== undefined;
  }

  public draw(
    ctx: CanvasRenderingContext2D,
    name: string,
    x: number,
    y: number,
    size: number,
    options: RasterDrawOptions = {}
  ): boolean {
    const sheet = this.sheetOf(name);
    const image = sheet?.image;
    if (!sheet || !image) return false;
    const [left, top, span = 1] = sheet.manifest.cells[name];
    const { cell } = sheet.manifest;
    const column = wrap(options.column ?? 0, span);
    const row = wrap(options.row ?? 0, span);
    const sourceX = left + column * cell;
    const sourceY = top + row * cell;
    const pixels = Math.max(1, Math.round(size));
    const canvas = this.scaledCell(`${name}|${column}|${row}|${pixels}`, image, sourceX, sourceY, cell, pixels, options.tint);
    if (canvas) ctx.drawImage(canvas, x, y, size, size);
    else ctx.drawImage(image, sourceX, sourceY, cell, cell, x, y, size, size);
    return true;
  }

  private sheetOf(name: string): RasterAtlasLoader | undefined {
    return this.sheets.find((sheet) => sheet.ready && Object.prototype.hasOwnProperty.call(sheet.manifest.cells, name));
  }

  private scaledCell(
    plainKey: string,
    image: CanvasImageSource,
    sourceX: number,
    sourceY: number,
    cell: number,
    pixels: number,
    tint: RasterTint | undefined
  ): HTMLCanvasElement | undefined {
    const key = tint ? `${plainKey}|${tint.color}|${tint.amount}` : plainKey;
    const cached = this.scaled.get(key);
    if (cached) return cached;
    const canvas = this.createCanvas(pixels, pixels);
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return undefined;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, sourceX, sourceY, cell, cell, 0, 0, pixels, pixels);
    if (tint) {
      ctx.globalCompositeOperation = 'source-atop';
      ctx.globalAlpha = tint.amount;
      ctx.fillStyle = tint.color;
      ctx.fillRect(0, 0, pixels, pixels);
    }
    if (this.scaled.size >= this.limit) {
      const oldest = this.scaled.keys().next().value;
      if (oldest !== undefined) this.scaled.delete(oldest);
    }
    this.scaled.set(key, canvas);
    return canvas;
  }
}

/** Where each sheet is and what it holds. */
export interface SheetSource {
  readonly url: string;
  readonly manifest: AtlasManifest;
}

export interface PaintedSheets {
  readonly terrain: SheetSource;
  /** Absent for a style whose board is the same in every theme. */
  readonly biomes?: SheetSource;
  /** The textures of the slimes, kept apart so adding one leaves the pixels of the other sheets alone. */
  readonly slimes?: SheetSource;
  /** Pieces painted after the terrain sheet, kept apart for the same reason as the slimes. */
  readonly extras?: SheetSource;
  readonly heroes: SheetSource;
}

/**
 * The painted art of one style over its sheets. The board waits for the terrain sheet and for the biome sheet, where
 * there is one, to be settled, so it never changes biome art under the player; without the biome sheet every theme
 * shows the default biome, and a later load tries it again. The heroes wait for their own sheet only: they also stand
 * on boards that are not painted.
 */
export function createPaintedAtlasFrom(
  sheets: PaintedSheets,
  createImage?: AtlasImageFactory,
  createCanvas?: CellCanvasFactory
): PaintedAtlas {
  const loader = (source: SheetSource): RasterAtlasLoader => new RasterAtlasLoader(source.url, source.manifest, createImage);
  const terrain = loader(sheets.terrain);
  const biomes = sheets.biomes ? loader(sheets.biomes) : null;
  const slimes = sheets.slimes ? loader(sheets.slimes) : null;
  const extras = sheets.extras ? loader(sheets.extras) : null;
  const heroes = loader(sheets.heroes);
  const cache = new RasterCellCache([terrain, biomes, slimes, extras, heroes].filter((sheet) => sheet !== null), createCanvas);
  let settled = false;
  let announced = '';
  let onArrival: (() => void) | null = null;
  const usable = (name: string): boolean => settled || name.startsWith(HERO_CELL_PREFIX);
  const announce = (): void => {
    // Settling also changes what the board shows, even when every sheet had already arrived.
    const state = `${cache.version}|${settled}`;
    if (state === announced) return;
    announced = state;
    onArrival?.();
  };
  const cells: RasterCells = {
    get version() {
      return cache.version;
    },
    has: (name) => usable(name) && cache.has(name),
    draw: (ctx, name, x, y, size, options) => usable(name) && cache.draw(ctx, name, x, y, size, options)
  };
  return {
    cells,
    get ready() {
      return settled && terrain.ready;
    },
    async load() {
      await Promise.all([terrain.load(), biomes?.load(), slimes?.load(), extras?.load()]);
      settled = true;
      if (terrain.ready) announce();
      return terrain.ready && biomes?.ready !== false && slimes?.ready !== false && extras?.ready !== false;
    },
    async loadHeroes() {
      await heroes.load();
      if (heroes.ready) announce();
      return heroes.ready;
    },
    releaseCells() {
      cache.clear();
    },
    setOnArrival(listener) {
      onArrival = listener;
    }
  };
}
