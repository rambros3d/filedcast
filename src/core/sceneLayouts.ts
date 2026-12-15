import type {
  ComputedSlotRect,
  MediaSourceItem,
  PipCorner,
  SceneTemplateSpec,
  WireframeRect,
} from './types';

const GAP = 0.012;
const PAD = 0.016;

interface ScreenCamPair {
  screen: MediaSourceItem;
  camera: MediaSourceItem | null;
}

/**
 * Pairs each Screen feed with its owner's Camera feed (`ownerPeerId`) automatically.
 * Falls back cleanly to pairing remaining cameras by order if counts/owners differ.
 */
function pairScreensWithOwnerCameras(sources: MediaSourceItem[]): {
  pairs: ScreenCamPair[];
  unpairedCameras: MediaSourceItem[];
} {
  const screens = sources.filter((s) => s.kind === 'screen' || s.kind === 'chat');
  const cameras = sources.filter((s) => s.kind === 'camera');
  const usedCamIds = new Set<string>();

  const pairs: ScreenCamPair[] = screens.map((screen) => {
    const ownerCam = cameras.find(
      (c) => c.ownerPeerId === screen.ownerPeerId && !usedCamIds.has(c.sourceId)
    );
    if (ownerCam) {
      usedCamIds.add(ownerCam.sourceId);
      return { screen, camera: ownerCam };
    }
    return { screen, camera: null };
  });

  // If any screen had no same-owner camera and cameras remain, pair gracefully by order
  for (const pair of pairs) {
    if (!pair.camera) {
      const nextUnused = cameras.find((c) => !usedCamIds.has(c.sourceId));
      if (nextUnused) {
        usedCamIds.add(nextUnused.sourceId);
        pair.camera = nextUnused;
      }
    }
  }

  const unpairedCameras = cameras.filter((c) => !usedCamIds.has(c.sourceId));
  return { pairs, unpairedCameras };
}

function pipRectInside(
  parent: { x: number; y: number; w: number; h: number },
  corner: PipCorner,
  wFraction = 0.26,
  hFraction = 0.28
): { x: number; y: number; w: number; h: number } {
  const insetX = Math.min(0.018, parent.w * 0.035);
  const insetY = Math.min(0.024, parent.h * 0.045);
  const w = parent.w * wFraction;
  const h = parent.h * hFraction;
  const x = corner === 'br' || corner === 'tr' ? parent.x + parent.w - w - insetX : parent.x + insetX;
  const y = corner === 'br' || corner === 'bl' ? parent.y + parent.h - h - insetY : parent.y + insetY;
  return { x, y, w, h };
}

function makeGridRects(
  count: number,
  cols: number,
  bounds: { x: number; y: number; w: number; h: number }
): Array<{ x: number; y: number; w: number; h: number }> {
  const rows = Math.max(1, Math.ceil(count / cols));
  const cellH = (bounds.h - GAP * (rows - 1)) / rows;
  const out: Array<{ x: number; y: number; w: number; h: number }> = [];

  for (let r = 0; r < rows; r++) {
    const startIdx = r * cols;
    const inRow = Math.min(cols, count - startIdx);
    const cellW = (bounds.w - GAP * (inRow - 1)) / inRow;
    for (let c = 0; c < inRow; c++) {
      out.push({
        x: bounds.x + c * (cellW + GAP),
        y: bounds.y + r * (cellH + GAP),
        w: cellW,
        h: cellH,
      });
    }
  }
  return out;
}

function makeWireframe(
  templateId: string,
  camCount: number,
  scrCount: number,
  pipCorner: PipCorner
): WireframeRect[] {
  // Synthesize dummy typed sources to compute exact miniature rects from the SAME math
  const mockSources: MediaSourceItem[] = [];
  for (let i = 0; i < scrCount; i++) {
    mockSources.push({
      sourceId: `scr-${i}`,
      streamId: `s-${i}`,
      ownerPeerId: `u-${i}`,
      ownerName: `U${i + 1}`,
      ownerRole: i === 0 ? 'host' : 'guest',
      kind: 'screen',
      label: `Screen ${i + 1}`,
      stream: null as unknown as MediaStream,
      isLocal: i === 0,
    });
  }
  for (let i = 0; i < camCount; i++) {
    mockSources.push({
      sourceId: `cam-${i}`,
      streamId: `c-${i}`,
      ownerPeerId: `u-${i}`,
      ownerName: `U${i + 1}`,
      ownerRole: i === 0 ? 'host' : 'guest',
      kind: 'camera',
      label: `Cam ${i + 1}`,
      stream: null as unknown as MediaStream,
      isLocal: i === 0,
    });
  }
  return computeSceneGeometry(mockSources, templateId, pipCorner).map((r) => ({
    x: r.x,
    y: r.y,
    w: r.w,
    h: r.h,
    kind: r.kind,
    isPip: r.isPip,
  }));
}

/**
 * Returns ONLY the tailored Scene Templates designed for the exact `(camCount, scrCount)` composition.
 * Supports 1 through 8 total streams across pure cameras, pure screens, and owner-paired hybrids.
 */
export function getTemplatesForComposition(
  camCount: number,
  scrCount: number,
  pipCorner: PipCorner = 'br'
): SceneTemplateSpec[] {
  const total = camCount + scrCount;
  if (total === 0) return [];

  const build = (
    defs: Array<{ id: string; name: string; shortDesc: string; hasPip: boolean; ownerPaired: boolean }>
  ): SceneTemplateSpec[] =>
    defs.map((d) => ({
      ...d,
      wireframe: makeWireframe(d.id, camCount, scrCount, pipCorner),
    }));

  // --- CASE A: MIXED SCREENS + CAMERAS (Owner-Paired Intelligence!) ---
  if (scrCount > 0 && camCount > 0) {
    if (scrCount === 1 && camCount === 1) {
      return build([
        {
          id: 'mix-1s1c-pip',
          name: 'Screen + Owner PiP',
          shortDesc: 'Full 16:9 screen with speaker camera docked in corner',
          hasPip: true,
          ownerPaired: true,
        },
        {
          id: 'mix-1s1c-side',
          name: '75/25 Side-by-Side',
          shortDesc: 'Zero-overlap screen left with speaker column right',
          hasPip: false,
          ownerPaired: true,
        },
        {
          id: 'mix-1s1c-stack',
          name: 'Screen Top + Cam Below',
          shortDesc: 'Wide screen above centered speaker panel',
          hasPip: false,
          ownerPaired: true,
        },
        {
          id: 'mix-1s1c-cinema',
          name: 'Framed Cinema + PiP',
          shortDesc: 'Padded studio backdrop with floating owner PiP',
          hasPip: true,
          ownerPaired: true,
        },
      ]);
    }

    if (scrCount === 1 && camCount >= 2) {
      return build([
        {
          id: 'mix-1sNc-pip-rail',
          name: 'Screen + Owner PiP + Rail',
          shortDesc: 'Presenter cam over screen, other cameras stacked right',
          hasPip: true,
          ownerPaired: true,
        },
        {
          id: 'mix-1sNc-rail',
          name: 'Screen + Side Cam Rail',
          shortDesc: 'Zero-overlap 72% screen with all cameras on right',
          hasPip: false,
          ownerPaired: false,
        },
        {
          id: 'mix-1sNc-strip',
          name: 'Screen + Bottom Filmstrip',
          shortDesc: '75% hero screen with balanced bottom camera row',
          hasPip: false,
          ownerPaired: false,
        },
        {
          id: 'mix-1sNc-float',
          name: 'Full Screen + Floating Cams',
          shortDesc: 'Maximum screen size with compact floating cam bar',
          hasPip: true,
          ownerPaired: false,
        },
      ]);
    }

    if (scrCount === 2 && camCount === 2) {
      return build([
        {
          id: 'mix-2s2c-paired-side',
          name: 'Dual Paired PiP Split',
          shortDesc: 'Each screen paired with its owner camera as corner PiP',
          hasPip: true,
          ownerPaired: true,
        },
        {
          id: 'mix-2s2c-paired-stack',
          name: 'Dual Paired PiP Stack',
          shortDesc: 'Top/bottom workstations, each with matched owner PiP',
          hasPip: true,
          ownerPaired: true,
        },
        {
          id: 'mix-2s2c-paired-cols',
          name: 'Paired Columns (No Overlap)',
          shortDesc: 'Each user screen cleanly above their own camera',
          hasPip: false,
          ownerPaired: true,
        },
        {
          id: 'mix-2s2c-spotlight',
          name: 'Spotlight Pair + Side Pair',
          shortDesc: '68% hero Screen+Cam PiP with secondary pair on right',
          hasPip: true,
          ownerPaired: true,
        },
      ]);
    }

    if (scrCount === 2 && camCount === 1) {
      return build([
        {
          id: 'mix-2s1c-paired-pip',
          name: 'Dual Screens + Owner PiP',
          shortDesc: '50/50 screens with host cam docked on primary screen',
          hasPip: true,
          ownerPaired: true,
        },
        {
          id: 'mix-2s1c-trio',
          name: '2 Screens + Side Cam',
          shortDesc: 'Stacked dual monitors left + speaker camera right',
          hasPip: false,
          ownerPaired: true,
        },
        {
          id: 'mix-2s1c-top-cam',
          name: 'Dual Screens Top + Cam',
          shortDesc: 'Side-by-side screens above centered presenter view',
          hasPip: false,
          ownerPaired: false,
        },
      ]);
    }

    // General multi-screen + multi-camera (2 screens + 3..6 cams, OR 3..7 screens + 1..5 cams)
    return build([
      {
        id: 'mix-multi-paired-grid',
        name: 'Paired Workstation Grid',
        shortDesc: 'Every screen carries its owner cam PiP; extra cams below',
        hasPip: true,
        ownerPaired: true,
      },
      {
        id: 'mix-multi-paired-hero',
        name: 'Hero Paired + Side Pairs',
        shortDesc: 'Spotlight main Screen+Cam PiP with remaining pairs right',
        hasPip: true,
        ownerPaired: true,
      },
      {
        id: 'mix-multi-clean-bar',
        name: 'Screens Wall + Cam Strip',
        shortDesc: 'Zero overlap — all screens grid above dedicated cam bar',
        hasPip: false,
        ownerPaired: false,
      },
      {
        id: 'mix-multi-clean-rail',
        name: 'Screens Grid + Cam Rail',
        shortDesc: 'Zero overlap — screens left, cameras stacked right',
        hasPip: false,
        ownerPaired: false,
      },
    ]);
  }

  // --- CASE B: PURE SCREENS (0 Cameras, 1..8 Screens) ---
  if (scrCount > 0 && camCount === 0) {
    if (scrCount === 1) {
      return build([
        { id: 'scr-1-full', name: 'Full Screen', shortDesc: 'Edge-to-edge uncropped 16:9 screen', hasPip: false, ownerPaired: false },
        { id: 'scr-1-framed', name: 'Framed Screen', shortDesc: 'Clean studio margin around screen', hasPip: false, ownerPaired: false },
      ]);
    }
    if (scrCount === 2) {
      return build([
        { id: 'scr-2-side', name: 'Dual Screens 50/50', shortDesc: 'Two uncropped screens side by side', hasPip: false, ownerPaired: false },
        { id: 'scr-2-7030', name: 'Primary + Secondary', shortDesc: '68% main screen with 32% reference screen', hasPip: false, ownerPaired: false },
        { id: 'scr-2-stack', name: 'Stacked Monitors', shortDesc: 'Top and bottom dual screen stack', hasPip: false, ownerPaired: false },
      ]);
    }
    return build([
      { id: 'scr-N-grid', name: `${scrCount}-Screen Wall`, shortDesc: 'Balanced uncropped multi-screen wall', hasPip: false, ownerPaired: false },
      { id: 'scr-N-hero-rail', name: `Hero + ${scrCount - 1} Side Screens`, shortDesc: 'Main screen left with secondary monitor rail', hasPip: false, ownerPaired: false },
      { id: 'scr-N-hero-strip', name: `Hero + ${scrCount - 1} Bottom Strip`, shortDesc: 'Main screen top with monitor strip below', hasPip: false, ownerPaired: false },
    ]);
  }

  // --- CASE C: PURE CAMERAS (1..8 Cameras, 0 Screens) ---
  switch (camCount) {
    case 1:
      return build([
        { id: 'cam-1-full', name: 'Full Frame', shortDesc: 'Edge-to-edge solo camera', hasPip: false, ownerPaired: false },
        { id: 'cam-1-cinema', name: 'Framed Cinema', shortDesc: 'Subtle studio frame margin', hasPip: false, ownerPaired: false },
        { id: 'cam-1-pillar', name: 'Focus Pillar', shortDesc: 'Centered 4:3 portrait framing', hasPip: false, ownerPaired: false },
      ]);
    case 2:
      return build([
        { id: 'cam-2-split', name: '50/50 Interview', shortDesc: 'Balanced side-by-side duo', hasPip: false, ownerPaired: false },
        { id: 'cam-2-pip', name: 'Main + Corner PiP', shortDesc: 'Full primary cam with corner PiP', hasPip: true, ownerPaired: false },
        { id: 'cam-2-7030', name: '70/30 Spotlight', shortDesc: 'Dominant speaker left, co-host right', hasPip: false, ownerPaired: false },
        { id: 'cam-2-stack', name: 'Top / Bottom Stack', shortDesc: 'Horizontal split stack', hasPip: false, ownerPaired: false },
        { id: 'cam-2-duo-pad', name: 'Cinema Duo', shortDesc: '16:9 letterboxed side-by-side cards', hasPip: false, ownerPaired: false },
      ]);
    case 3:
      return build([
        { id: 'cam-3-hero-right', name: 'Hero + 2 Stacked', shortDesc: 'Main cam left, 2 guests stacked right', hasPip: false, ownerPaired: false },
        { id: 'cam-3-top-hero', name: 'Top Hero + 2 Below', shortDesc: 'Wide main speaker above 2 guests', hasPip: false, ownerPaired: false },
        { id: 'cam-3-cols', name: '3-Column Panels', shortDesc: 'Three equal vertical broadcast panels', hasPip: false, ownerPaired: false },
        { id: 'cam-3-pyramid', name: '2 Top + 1 Centered', shortDesc: 'Balanced broadcast triangle layout', hasPip: false, ownerPaired: false },
        { id: 'cam-3-pip-duo', name: 'Full Cam + 2 PiPs', shortDesc: 'Main camera with 2 compact overlays', hasPip: true, ownerPaired: false },
      ]);
    case 4:
      return build([
        { id: 'cam-4-quad', name: '2x2 Equal Quad', shortDesc: 'Classic 4-person equal grid', hasPip: false, ownerPaired: false },
        { id: 'cam-4-hero-rail', name: '1 Hero + 3 Right Rail', shortDesc: 'Spotlight speaker with 3-guest rail', hasPip: false, ownerPaired: false },
        { id: 'cam-4-hero-strip', name: '1 Hero + 3 Bottom', shortDesc: 'Top speaker with 3-camera strip', hasPip: false, ownerPaired: false },
        { id: 'cam-4-newsroom', name: '3 Top + 1 Wide Host', shortDesc: 'Panel above wide anchor desk cam', hasPip: false, ownerPaired: false },
        { id: 'cam-4-cols', name: '4-Column Strip', shortDesc: 'Four tall side-by-side portraits', hasPip: false, ownerPaired: false },
      ]);
    case 5:
      return build([
        { id: 'cam-5-hero-grid', name: '1 Hero + 4 Right Grid', shortDesc: 'Main speaker left, 2x2 guest grid right', hasPip: false, ownerPaired: false },
        { id: 'cam-5-hero-strip', name: '1 Hero + 4 Bottom', shortDesc: 'Hero top with 4-cam filmstrip below', hasPip: false, ownerPaired: false },
        { id: 'cam-5-2-3', name: '2 Top + 3 Bottom', shortDesc: 'Co-hosts above 3-guest row', hasPip: false, ownerPaired: false },
        { id: 'cam-5-3-2', name: '3 Top + 2 Bottom', shortDesc: '3-guest row above 2 featured cams', hasPip: false, ownerPaired: false },
      ]);
    case 6:
      return build([
        { id: 'cam-6-3x2', name: '3x2 Balanced Grid', shortDesc: 'Six equal broadcast tiles', hasPip: false, ownerPaired: false },
        { id: 'cam-6-hero-strip', name: '1 Hero + 5 Filmstrip', shortDesc: 'Spotlight speaker above 5-cam row', hasPip: false, ownerPaired: false },
        { id: 'cam-6-2-4', name: '2 Main + 4 Lower Row', shortDesc: 'Dual hosts above 4-guest strip', hasPip: false, ownerPaired: false },
        { id: 'cam-6-hero-rail', name: '1 Hero + 5 Right Rail', shortDesc: 'Hero left with compact 2-col guest rail', hasPip: false, ownerPaired: false },
      ]);
    case 7:
      return build([
        { id: 'cam-7-hero-rail', name: '1 Hero + 6 Right Grid', shortDesc: 'Hero left + 2x3 camera grid right', hasPip: false, ownerPaired: false },
        { id: 'cam-7-3-4', name: '3 Top + 4 Bottom', shortDesc: 'Balanced 7-person panel grid', hasPip: false, ownerPaired: false },
        { id: 'cam-7-hero-strip', name: '1 Hero + 6 Filmstrip', shortDesc: 'Spotlight top with 6-cam strip below', hasPip: false, ownerPaired: false },
      ]);
    default: // 8 cameras
      return build([
        { id: 'cam-8-4x2', name: '4x2 Broadcast Wall', shortDesc: 'Eight equal studio tiles', hasPip: false, ownerPaired: false },
        { id: 'cam-8-hero-strip', name: '1 Hero + 7 Filmstrip', shortDesc: 'Main speaker above 7-cam bar', hasPip: false, ownerPaired: false },
        { id: 'cam-8-2-6', name: '2 Main + 6 Lower Row', shortDesc: 'Two hosts above 6-guest grid', hasPip: false, ownerPaired: false },
        { id: 'cam-8-2x4', name: '2x4 Tall Grid', shortDesc: 'Two wide columns of 4 stacked tiles', hasPip: false, ownerPaired: false },
      ]);
  }
}

export function getDefaultLayoutIdForSources(sources: MediaSourceItem[]): string {
  const cams = sources.filter((s) => s.kind === 'camera').length;
  const scrs = sources.filter((s) => s.kind === 'screen' || s.kind === 'chat').length;
  const templates = getTemplatesForComposition(cams, scrs);
  return templates[0]?.id || 'cam-1-full';
}

/**
 * Pure normalized geometry engine shared identically by React Live Stage and 1080p Canvas Compositor.
 */
export function computeSceneGeometry(
  sources: MediaSourceItem[],
  layoutId: string,
  pipCorner: PipCorner = 'br'
): ComputedSlotRect[] {
  const capped = sources.slice(0, 8);
  if (capped.length === 0) return [];

  const full = { x: PAD, y: PAD, w: 1 - PAD * 2, h: 1 - PAD * 2 };
  const bleed = { x: 0, y: 0, w: 1, h: 1 };

  const screens = capped.filter((s) => s.kind === 'screen' || s.kind === 'chat');
  const cameras = capped.filter((s) => s.kind === 'camera');
  const { pairs, unpairedCameras } = pairScreensWithOwnerCameras(capped);

  const slot = (
    src: MediaSourceItem,
    box: { x: number; y: number; w: number; h: number },
    isPip = false,
    pairedOwnerName?: string
  ): ComputedSlotRect => ({
    sourceId: src.sourceId,
    kind: src.kind,
    x: box.x,
    y: box.y,
    w: box.w,
    h: box.h,
    zIndex: isPip ? 10 : 0,
    fit: src.kind === 'screen' || src.kind === 'chat' ? 'contain' : 'cover',
    isPip,
    pairedOwnerName,
  });

  // --- MIXED: 1 SCREEN + 1 CAMERA ---
  if (layoutId === 'mix-1s1c-pip' && pairs[0]) {
    const out = [slot(pairs[0].screen, bleed, false)];
    if (pairs[0].camera) {
      out.push(slot(pairs[0].camera, pipRectInside(bleed, pipCorner, 0.24, 0.27), true, pairs[0].screen.ownerName));
    }
    return out;
  }
  if (layoutId === 'mix-1s1c-cinema' && pairs[0]) {
    const frame = { x: 0.04, y: 0.05, w: 0.92, h: 0.9 };
    const out = [slot(pairs[0].screen, frame, false)];
    if (pairs[0].camera) {
      out.push(slot(pairs[0].camera, pipRectInside(frame, pipCorner, 0.25, 0.28), true, pairs[0].screen.ownerName));
    }
    return out;
  }
  if (layoutId === 'mix-1s1c-side' && pairs[0]) {
    const leftW = (full.w - GAP) * 0.74;
    const rightW = full.w - GAP - leftW;
    const out = [slot(pairs[0].screen, { x: full.x, y: full.y, w: leftW, h: full.h })];
    if (pairs[0].camera) {
      out.push(slot(pairs[0].camera, { x: full.x + leftW + GAP, y: full.y + full.h * 0.16, w: rightW, h: full.h * 0.68 }));
    }
    return out;
  }
  if (layoutId === 'mix-1s1c-stack' && pairs[0]) {
    const topH = (full.h - GAP) * 0.72;
    const botH = full.h - GAP - topH;
    const out = [slot(pairs[0].screen, { x: full.x, y: full.y, w: full.w, h: topH })];
    if (pairs[0].camera) {
      const camW = Math.min(full.w * 0.42, botH * 1.9);
      out.push(slot(pairs[0].camera, { x: 0.5 - camW / 2, y: full.y + topH + GAP, w: camW, h: botH }));
    }
    return out;
  }

  // --- MIXED: 1 SCREEN + N CAMERAS ---
  if (layoutId === 'mix-1sNc-pip-rail' && pairs[0]) {
    const others = unpairedCameras;
    if (others.length === 0) {
      const out = [slot(pairs[0].screen, full)];
      if (pairs[0].camera) out.push(slot(pairs[0].camera, pipRectInside(full, pipCorner, 0.24, 0.27), true, pairs[0].screen.ownerName));
      return out;
    }
    const leftW = (full.w - GAP) * 0.74;
    const rightW = full.w - GAP - leftW;
    const scrBox = { x: full.x, y: full.y, w: leftW, h: full.h };
    const out: ComputedSlotRect[] = [slot(pairs[0].screen, scrBox)];
    if (pairs[0].camera) {
      out.push(slot(pairs[0].camera, pipRectInside(scrBox, pipCorner, 0.26, 0.27), true, pairs[0].screen.ownerName));
    }
    const railCols = others.length > 3 ? 2 : 1;
    const railBoxes = makeGridRects(others.length, railCols, {
      x: full.x + leftW + GAP,
      y: full.y,
      w: rightW,
      h: full.h,
    });
    others.forEach((cam, idx) => out.push(slot(cam, railBoxes[idx])));
    return out;
  }

  if (layoutId === 'mix-1sNc-rail' && screens[0]) {
    const leftW = (full.w - GAP) * (cameras.length > 3 ? 0.66 : 0.73);
    const rightW = full.w - GAP - leftW;
    const out: ComputedSlotRect[] = [slot(screens[0], { x: full.x, y: full.y, w: leftW, h: full.h })];
    const railCols = cameras.length > 3 ? 2 : 1;
    const railBoxes = makeGridRects(cameras.length, railCols, {
      x: full.x + leftW + GAP,
      y: full.y,
      w: rightW,
      h: full.h,
    });
    cameras.forEach((cam, idx) => out.push(slot(cam, railBoxes[idx])));
    return out;
  }

  if (layoutId === 'mix-1sNc-strip' && screens[0]) {
    const topH = (full.h - GAP) * 0.73;
    const botH = full.h - GAP - topH;
    const out: ComputedSlotRect[] = [slot(screens[0], { x: full.x, y: full.y, w: full.w, h: topH })];
    const stripBoxes = makeGridRects(cameras.length, cameras.length, {
      x: full.x,
      y: full.y + topH + GAP,
      w: full.w,
      h: botH,
    });
    cameras.forEach((cam, idx) => out.push(slot(cam, stripBoxes[idx])));
    return out;
  }

  if (layoutId === 'mix-1sNc-float' && screens[0]) {
    const out: ComputedSlotRect[] = [slot(screens[0], bleed)];
    const stripW = Math.min(0.92, cameras.length * 0.175);
    const stripH = 0.21;
    const y = pipCorner === 'tr' || pipCorner === 'tl' ? 0.03 : 1 - stripH - 0.03;
    const x = pipCorner === 'br' || pipCorner === 'tr' ? 1 - stripW - 0.025 : 0.025;
    const boxes = makeGridRects(cameras.length, cameras.length, { x, y, w: stripW, h: stripH });
    cameras.forEach((cam, idx) => out.push(slot(cam, boxes[idx], true)));
    return out;
  }

  // --- MIXED: 2 SCREENS + 2 CAMERAS (OWNER-PAIRED!) ---
  if (layoutId === 'mix-2s2c-paired-side' && pairs.length >= 2) {
    const halfW = (full.w - GAP) / 2;
    const out: ComputedSlotRect[] = [];
    pairs.slice(0, 2).forEach((pair, idx) => {
      const box = { x: full.x + idx * (halfW + GAP), y: full.y, w: halfW, h: full.h };
      out.push(slot(pair.screen, box));
      if (pair.camera) {
        out.push(slot(pair.camera, pipRectInside(box, pipCorner, 0.34, 0.25), true, pair.screen.ownerName));
      }
    });
    return out;
  }

  if (layoutId === 'mix-2s2c-paired-stack' && pairs.length >= 2) {
    const halfH = (full.h - GAP) / 2;
    const out: ComputedSlotRect[] = [];
    pairs.slice(0, 2).forEach((pair, idx) => {
      const box = { x: full.x, y: full.y + idx * (halfH + GAP), w: full.w, h: halfH };
      out.push(slot(pair.screen, box));
      if (pair.camera) {
        out.push(slot(pair.camera, pipRectInside(box, pipCorner, 0.22, 0.42), true, pair.screen.ownerName));
      }
    });
    return out;
  }

  if (layoutId === 'mix-2s2c-paired-cols' && pairs.length >= 2) {
    const halfW = (full.w - GAP) / 2;
    const scrH = (full.h - GAP) * 0.64;
    const camH = full.h - GAP - scrH;
    const out: ComputedSlotRect[] = [];
    pairs.slice(0, 2).forEach((pair, idx) => {
      const x = full.x + idx * (halfW + GAP);
      out.push(slot(pair.screen, { x, y: full.y, w: halfW, h: scrH }));
      if (pair.camera) {
        out.push(slot(pair.camera, { x, y: full.y + scrH + GAP, w: halfW, h: camH }, false, pair.screen.ownerName));
      }
    });
    return out;
  }

  if (layoutId === 'mix-2s2c-spotlight' && pairs.length >= 2) {
    const leftW = (full.w - GAP) * 0.67;
    const rightW = full.w - GAP - leftW;
    const leftBox = { x: full.x, y: full.y, w: leftW, h: full.h };
    const rightBox = { x: full.x + leftW + GAP, y: full.y + full.h * 0.14, w: rightW, h: full.h * 0.72 };
    const out: ComputedSlotRect[] = [slot(pairs[0].screen, leftBox)];
    if (pairs[0].camera) {
      out.push(slot(pairs[0].camera, pipRectInside(leftBox, pipCorner, 0.27, 0.26), true, pairs[0].screen.ownerName));
    }
    out.push(slot(pairs[1].screen, rightBox));
    if (pairs[1].camera) {
      out.push(slot(pairs[1].camera, pipRectInside(rightBox, pipCorner, 0.4, 0.3), true, pairs[1].screen.ownerName));
    }
    return out;
  }

  // --- MIXED: 2 SCREENS + 1 CAMERA ---
  if (layoutId === 'mix-2s1c-paired-pip' && pairs.length >= 2) {
    const halfW = (full.w - GAP) / 2;
    const box0 = { x: full.x, y: full.y, w: halfW, h: full.h };
    const box1 = { x: full.x + halfW + GAP, y: full.y, w: halfW, h: full.h };
    const out = [slot(pairs[0].screen, box0), slot(pairs[1].screen, box1)];
    const cam = pairs[0].camera || pairs[1].camera || cameras[0];
    if (cam) {
      const targetBox = pairs[1].camera === cam ? box1 : box0;
      out.push(slot(cam, pipRectInside(targetBox, pipCorner, 0.34, 0.25), true, cam.ownerName));
    }
    return out;
  }
  if (layoutId === 'mix-2s1c-trio' && screens.length >= 2) {
    const leftW = (full.w - GAP) * 0.68;
    const rightW = full.w - GAP - leftW;
    const halfH = (full.h - GAP) / 2;
    const out = [
      slot(screens[0], { x: full.x, y: full.y, w: leftW, h: halfH }),
      slot(screens[1], { x: full.x, y: full.y + halfH + GAP, w: leftW, h: halfH }),
    ];
    if (cameras[0]) {
      out.push(slot(cameras[0], { x: full.x + leftW + GAP, y: full.y + full.h * 0.16, w: rightW, h: full.h * 0.68 }));
    }
    return out;
  }
  if (layoutId === 'mix-2s1c-top-cam' && screens.length >= 2) {
    const topH = (full.h - GAP) * 0.65;
    const botH = full.h - GAP - topH;
    const halfW = (full.w - GAP) / 2;
    const out = [
      slot(screens[0], { x: full.x, y: full.y, w: halfW, h: topH }),
      slot(screens[1], { x: full.x + halfW + GAP, y: full.y, w: halfW, h: topH }),
    ];
    if (cameras[0]) {
      const w = Math.min(full.w * 0.42, botH * 1.9);
      out.push(slot(cameras[0], { x: 0.5 - w / 2, y: full.y + topH + GAP, w, h: botH }));
    }
    return out;
  }

  // --- MIXED: MULTI-WORKSTATION (2..7 SCREENS + 1..6 CAMERAS) ---
  if (layoutId === 'mix-multi-paired-grid' && pairs.length > 0) {
    const hasExtra = unpairedCameras.length > 0;
    const mainH = hasExtra ? (full.h - GAP) * 0.74 : full.h;
    const cols = pairs.length <= 2 ? pairs.length : pairs.length <= 4 ? 2 : 3;
    const scrBoxes = makeGridRects(pairs.length, cols, { x: full.x, y: full.y, w: full.w, h: mainH });
    const out: ComputedSlotRect[] = [];
    pairs.forEach((pair, idx) => {
      const box = scrBoxes[idx];
      out.push(slot(pair.screen, box));
      if (pair.camera) {
        out.push(slot(pair.camera, pipRectInside(box, pipCorner, 0.32, 0.3), true, pair.screen.ownerName));
      }
    });
    if (hasExtra) {
      const botH = full.h - GAP - mainH;
      const camBoxes = makeGridRects(unpairedCameras.length, unpairedCameras.length, {
        x: full.x,
        y: full.y + mainH + GAP,
        w: full.w,
        h: botH,
      });
      unpairedCameras.forEach((cam, idx) => out.push(slot(cam, camBoxes[idx])));
    }
    return out;
  }

  if (layoutId === 'mix-multi-paired-hero' && pairs.length > 0) {
    const hasExtra = unpairedCameras.length > 0;
    const stageH = hasExtra ? (full.h - GAP) * 0.76 : full.h;
    const restPairs = pairs.slice(1);
    const leftW = restPairs.length > 0 ? (full.w - GAP) * 0.66 : full.w;
    const heroBox = { x: full.x, y: full.y, w: leftW, h: stageH };
    const out: ComputedSlotRect[] = [slot(pairs[0].screen, heroBox)];
    if (pairs[0].camera) {
      out.push(slot(pairs[0].camera, pipRectInside(heroBox, pipCorner, 0.27, 0.27), true, pairs[0].screen.ownerName));
    }
    if (restPairs.length > 0) {
      const rightW = full.w - GAP - leftW;
      const railBoxes = makeGridRects(restPairs.length, 1, {
        x: full.x + leftW + GAP,
        y: full.y,
        w: rightW,
        h: stageH,
      });
      restPairs.forEach((pair, idx) => {
        const b = railBoxes[idx];
        out.push(slot(pair.screen, b));
        if (pair.camera) {
          out.push(slot(pair.camera, pipRectInside(b, pipCorner, 0.36, 0.34), true, pair.screen.ownerName));
        }
      });
    }
    if (hasExtra) {
      const botH = full.h - GAP - stageH;
      const camBoxes = makeGridRects(unpairedCameras.length, unpairedCameras.length, {
        x: full.x,
        y: full.y + stageH + GAP,
        w: full.w,
        h: botH,
      });
      unpairedCameras.forEach((cam, idx) => out.push(slot(cam, camBoxes[idx])));
    }
    return out;
  }

  if (layoutId === 'mix-multi-clean-bar' && screens.length > 0) {
    const topH = (full.h - GAP) * 0.7;
    const botH = full.h - GAP - topH;
    const scrCols = screens.length <= 3 ? screens.length : screens.length <= 4 ? 2 : 3;
    const scrBoxes = makeGridRects(screens.length, scrCols, { x: full.x, y: full.y, w: full.w, h: topH });
    const camBoxes = makeGridRects(cameras.length, Math.min(cameras.length, 6), {
      x: full.x,
      y: full.y + topH + GAP,
      w: full.w,
      h: botH,
    });
    return [
      ...screens.map((s, i) => slot(s, scrBoxes[i])),
      ...cameras.map((c, i) => slot(c, camBoxes[i])),
    ];
  }

  if (layoutId === 'mix-multi-clean-rail' && screens.length > 0) {
    const leftW = (full.w - GAP) * 0.7;
    const rightW = full.w - GAP - leftW;
    const scrCols = screens.length <= 2 ? 1 : 2;
    const scrBoxes = makeGridRects(screens.length, scrCols, { x: full.x, y: full.y, w: leftW, h: full.h });
    const camCols = cameras.length > 3 ? 2 : 1;
    const camBoxes = makeGridRects(cameras.length, camCols, {
      x: full.x + leftW + GAP,
      y: full.y,
      w: rightW,
      h: full.h,
    });
    return [
      ...screens.map((s, i) => slot(s, scrBoxes[i])),
      ...cameras.map((c, i) => slot(c, camBoxes[i])),
    ];
  }

  // --- PURE SCREENS ---
  if (layoutId === 'scr-1-full') return [slot(capped[0], bleed)];
  if (layoutId === 'scr-1-framed') return [slot(capped[0], { x: 0.04, y: 0.05, w: 0.92, h: 0.9 })];
  if (layoutId === 'scr-2-side') {
    const boxes = makeGridRects(2, 2, full);
    return capped.slice(0, 2).map((s, i) => slot(s, boxes[i]));
  }
  if (layoutId === 'scr-2-7030') {
    const lw = (full.w - GAP) * 0.68;
    const rw = full.w - GAP - lw;
    return [
      slot(capped[0], { x: full.x, y: full.y, w: lw, h: full.h }),
      slot(capped[1], { x: full.x + lw + GAP, y: full.y, w: rw, h: full.h }),
    ];
  }
  if (layoutId === 'scr-2-stack') {
    const boxes = makeGridRects(2, 1, full);
    return capped.slice(0, 2).map((s, i) => slot(s, boxes[i]));
  }
  if (layoutId === 'scr-N-hero-rail' && capped.length >= 2) {
    const lw = (full.w - GAP) * 0.68;
    const rw = full.w - GAP - lw;
    const railBoxes = makeGridRects(capped.length - 1, capped.length > 4 ? 2 : 1, {
      x: full.x + lw + GAP,
      y: full.y,
      w: rw,
      h: full.h,
    });
    return [
      slot(capped[0], { x: full.x, y: full.y, w: lw, h: full.h }),
      ...capped.slice(1).map((s, i) => slot(s, railBoxes[i])),
    ];
  }
  if (layoutId === 'scr-N-hero-strip' && capped.length >= 2) {
    const th = (full.h - GAP) * 0.7;
    const bh = full.h - GAP - th;
    const stripBoxes = makeGridRects(capped.length - 1, capped.length - 1, {
      x: full.x,
      y: full.y + th + GAP,
      w: full.w,
      h: bh,
    });
    return [
      slot(capped[0], { x: full.x, y: full.y, w: full.w, h: th }),
      ...capped.slice(1).map((s, i) => slot(s, stripBoxes[i])),
    ];
  }
  if (layoutId === 'scr-N-grid') {
    const cols = capped.length <= 2 ? capped.length : capped.length <= 4 ? 2 : capped.length <= 6 ? 3 : 4;
    const boxes = makeGridRects(capped.length, cols, full);
    return capped.map((s, i) => slot(s, boxes[i]));
  }

  // --- PURE CAMERAS (1..8) ---
  if (layoutId === 'cam-1-full') return [slot(capped[0], bleed)];
  if (layoutId === 'cam-1-cinema') return [slot(capped[0], { x: 0.05, y: 0.06, w: 0.9, h: 0.88 })];
  if (layoutId === 'cam-1-pillar') return [slot(capped[0], { x: 0.18, y: 0.04, w: 0.64, h: 0.92 })];

  if (layoutId === 'cam-2-split') {
    const boxes = makeGridRects(2, 2, full);
    return capped.slice(0, 2).map((s, i) => slot(s, boxes[i]));
  }
  if (layoutId === 'cam-2-pip' && capped.length >= 2) {
    return [
      slot(capped[0], bleed),
      slot(capped[1], pipRectInside(bleed, pipCorner, 0.25, 0.28), true),
    ];
  }
  if (layoutId === 'cam-2-7030' && capped.length >= 2) {
    const lw = (full.w - GAP) * 0.68;
    const rw = full.w - GAP - lw;
    return [
      slot(capped[0], { x: full.x, y: full.y, w: lw, h: full.h }),
      slot(capped[1], { x: full.x + lw + GAP, y: full.y, w: rw, h: full.h }),
    ];
  }
  if (layoutId === 'cam-2-stack') {
    const boxes = makeGridRects(2, 1, full);
    return capped.slice(0, 2).map((s, i) => slot(s, boxes[i]));
  }
  if (layoutId === 'cam-2-duo-pad') {
    const boxes = makeGridRects(2, 2, { x: 0.03, y: 0.14, w: 0.94, h: 0.72 });
    return capped.slice(0, 2).map((s, i) => slot(s, boxes[i]));
  }

  if (layoutId === 'cam-3-hero-right' && capped.length >= 3) {
    const lw = (full.w - GAP) * 0.66;
    const rw = full.w - GAP - lw;
    const rightBoxes = makeGridRects(2, 1, { x: full.x + lw + GAP, y: full.y, w: rw, h: full.h });
    return [
      slot(capped[0], { x: full.x, y: full.y, w: lw, h: full.h }),
      slot(capped[1], rightBoxes[0]),
      slot(capped[2], rightBoxes[1]),
    ];
  }
  if (layoutId === 'cam-3-top-hero' && capped.length >= 3) {
    const th = (full.h - GAP) * 0.58;
    const bh = full.h - GAP - th;
    const botBoxes = makeGridRects(2, 2, { x: full.x, y: full.y + th + GAP, w: full.w, h: bh });
    return [
      slot(capped[0], { x: full.x, y: full.y, w: full.w, h: th }),
      slot(capped[1], botBoxes[0]),
      slot(capped[2], botBoxes[1]),
    ];
  }
  if (layoutId === 'cam-3-cols') {
    const boxes = makeGridRects(3, 3, full);
    return capped.slice(0, 3).map((s, i) => slot(s, boxes[i]));
  }
  if (layoutId === 'cam-3-pyramid' && capped.length >= 3) {
    const hh = (full.h - GAP) / 2;
    const topBoxes = makeGridRects(2, 2, { x: full.x, y: full.y, w: full.w, h: hh });
    const w = (full.w - GAP) / 2;
    return [
      slot(capped[0], topBoxes[0]),
      slot(capped[1], topBoxes[1]),
      slot(capped[2], { x: 0.5 - w / 2, y: full.y + hh + GAP, w, h: hh }),
    ];
  }
  if (layoutId === 'cam-3-pip-duo' && capped.length >= 3) {
    const p1 = pipRectInside(bleed, pipCorner, 0.22, 0.24);
    const secondCorner: PipCorner =
      pipCorner === 'br' ? 'bl' : pipCorner === 'bl' ? 'br' : pipCorner === 'tr' ? 'tl' : 'tr';
    const p2 = pipRectInside(bleed, secondCorner, 0.22, 0.24);
    return [slot(capped[0], bleed), slot(capped[1], p1, true), slot(capped[2], p2, true)];
  }

  if (layoutId === 'cam-4-quad') {
    const boxes = makeGridRects(4, 2, full);
    return capped.slice(0, 4).map((s, i) => slot(s, boxes[i]));
  }
  if (layoutId === 'cam-4-hero-rail' && capped.length >= 4) {
    const lw = (full.w - GAP) * 0.72;
    const rw = full.w - GAP - lw;
    const railBoxes = makeGridRects(3, 1, { x: full.x + lw + GAP, y: full.y, w: rw, h: full.h });
    return [
      slot(capped[0], { x: full.x, y: full.y, w: lw, h: full.h }),
      ...capped.slice(1, 4).map((s, i) => slot(s, railBoxes[i])),
    ];
  }
  if (layoutId === 'cam-4-hero-strip' && capped.length >= 4) {
    const th = (full.h - GAP) * 0.68;
    const bh = full.h - GAP - th;
    const botBoxes = makeGridRects(3, 3, { x: full.x, y: full.y + th + GAP, w: full.w, h: bh });
    return [
      slot(capped[0], { x: full.x, y: full.y, w: full.w, h: th }),
      ...capped.slice(1, 4).map((s, i) => slot(s, botBoxes[i])),
    ];
  }
  if (layoutId === 'cam-4-newsroom' && capped.length >= 4) {
    const th = (full.h - GAP) * 0.44;
    const bh = full.h - GAP - th;
    const topBoxes = makeGridRects(3, 3, { x: full.x, y: full.y, w: full.w, h: th });
    return [
      slot(capped[1], topBoxes[0]),
      slot(capped[2], topBoxes[1]),
      slot(capped[3], topBoxes[2]),
      slot(capped[0], { x: full.x, y: full.y + th + GAP, w: full.w, h: bh }),
    ];
  }
  if (layoutId === 'cam-4-cols') {
    const boxes = makeGridRects(4, 4, full);
    return capped.slice(0, 4).map((s, i) => slot(s, boxes[i]));
  }

  // 5-8 Camera Layouts
  if (layoutId === 'cam-5-hero-grid' && capped.length >= 5) {
    const lw = (full.w - GAP) * 0.54;
    const rw = full.w - GAP - lw;
    const rightBoxes = makeGridRects(4, 2, { x: full.x + lw + GAP, y: full.y, w: rw, h: full.h });
    return [
      slot(capped[0], { x: full.x, y: full.y, w: lw, h: full.h }),
      ...capped.slice(1, 5).map((s, i) => slot(s, rightBoxes[i])),
    ];
  }
  if (layoutId === 'cam-5-hero-strip' || layoutId === 'cam-6-hero-strip' || layoutId === 'cam-7-hero-strip' || layoutId === 'cam-8-hero-strip') {
    const th = (full.h - GAP) * 0.7;
    const bh = full.h - GAP - th;
    const rest = capped.slice(1);
    const botBoxes = makeGridRects(rest.length, rest.length, { x: full.x, y: full.y + th + GAP, w: full.w, h: bh });
    return [
      slot(capped[0], { x: full.x, y: full.y, w: full.w, h: th }),
      ...rest.map((s, i) => slot(s, botBoxes[i])),
    ];
  }
  if (layoutId === 'cam-5-2-3' && capped.length >= 5) {
    const hh = (full.h - GAP) / 2;
    const top = makeGridRects(2, 2, { x: full.x, y: full.y, w: full.w, h: hh });
    const bot = makeGridRects(3, 3, { x: full.x, y: full.y + hh + GAP, w: full.w, h: hh });
    return [
      ...capped.slice(0, 2).map((s, i) => slot(s, top[i])),
      ...capped.slice(2, 5).map((s, i) => slot(s, bot[i])),
    ];
  }
  if (layoutId === 'cam-5-3-2' && capped.length >= 5) {
    const hh = (full.h - GAP) / 2;
    const top = makeGridRects(3, 3, { x: full.x, y: full.y, w: full.w, h: hh });
    const bot = makeGridRects(2, 2, { x: full.x, y: full.y + hh + GAP, w: full.w, h: hh });
    return [
      ...capped.slice(0, 3).map((s, i) => slot(s, top[i])),
      ...capped.slice(3, 5).map((s, i) => slot(s, bot[i])),
    ];
  }
  if (layoutId === 'cam-6-3x2') {
    const boxes = makeGridRects(capped.length, 3, full);
    return capped.map((s, i) => slot(s, boxes[i]));
  }
  if (layoutId === 'cam-6-2-4' || layoutId === 'cam-8-2-6') {
    const th = (full.h - GAP) * 0.56;
    const bh = full.h - GAP - th;
    const top = makeGridRects(2, 2, { x: full.x, y: full.y, w: full.w, h: th });
    const rest = capped.slice(2);
    const bot = makeGridRects(rest.length, rest.length, { x: full.x, y: full.y + th + GAP, w: full.w, h: bh });
    return [
      ...capped.slice(0, 2).map((s, i) => slot(s, top[i])),
      ...rest.map((s, i) => slot(s, bot[i])),
    ];
  }
  if (layoutId === 'cam-6-hero-rail' || layoutId === 'cam-7-hero-rail') {
    const lw = (full.w - GAP) * 0.56;
    const rw = full.w - GAP - lw;
    const rest = capped.slice(1);
    const railBoxes = makeGridRects(rest.length, 2, { x: full.x + lw + GAP, y: full.y, w: rw, h: full.h });
    return [
      slot(capped[0], { x: full.x, y: full.y, w: lw, h: full.h }),
      ...rest.map((s, i) => slot(s, railBoxes[i])),
    ];
  }
  if (layoutId === 'cam-7-3-4' && capped.length >= 7) {
    const hh = (full.h - GAP) / 2;
    const top = makeGridRects(3, 3, { x: full.x, y: full.y, w: full.w, h: hh });
    const bot = makeGridRects(4, 4, { x: full.x, y: full.y + hh + GAP, w: full.w, h: hh });
    return [
      ...capped.slice(0, 3).map((s, i) => slot(s, top[i])),
      ...capped.slice(3, 7).map((s, i) => slot(s, bot[i])),
    ];
  }
  if (layoutId === 'cam-8-4x2') {
    const boxes = makeGridRects(capped.length, 4, full);
    return capped.map((s, i) => slot(s, boxes[i]));
  }
  if (layoutId === 'cam-8-2x4') {
    const boxes = makeGridRects(capped.length, 2, full);
    return capped.map((s, i) => slot(s, boxes[i]));
  }

  // Fallback smart balanced grid
  const fallbackCols = capped.length <= 2 ? capped.length : capped.length <= 4 ? 2 : capped.length <= 6 ? 3 : 4;
  const fallbackBoxes = makeGridRects(capped.length, fallbackCols, full);
  return capped.map((s, i) => slot(s, fallbackBoxes[i]));
}
