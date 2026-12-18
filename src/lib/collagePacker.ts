export interface CollageInputItem {
  id: string;
  aspectRatio: number; // width / height
  busyness: number; // 0..100 (0 = calm/minimalist, 100 = very busy/detailed)
}

export interface CollagePlacedBox {
  id: string;
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
}

export interface CollageBoxBounds {
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
}

interface PlacedMm {
  itemIdx: number;
  xMm: number;
  yMm: number;
  wMm: number;
  hMm: number;
}

type ColSpec = number[]; // leaf indices stacked vertically inside a column of a row
type RowSpec = ColSpec[]; // columns placed horizontally inside a row
type RowMajorPlan = RowSpec[]; // rows stacked vertically inside the page

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function estimateFallbackBusyness(aspectRatio: number): number {
  return aspectRatio > 1.35 || aspectRatio < 0.72 ? 55 : 48;
}

/**
 * Compute relative target area weights for each collage item from its visual busyness.
 * Detail-rich / busy photos receive larger target areas; calm / minimalist photos get smaller frames.
 */
function computeTargetWeights(items: CollageInputItem[]): number[] {
  const scores = items.map((it) =>
    Number.isFinite(it.busyness) ? clamp(it.busyness, 0, 100) : estimateFallbackBusyness(it.aspectRatio)
  );
  const minB = Math.min(...scores);
  const maxB = Math.max(...scores);
  const span = maxB - minB;

  const rawWeights = scores.map((b) => {
    const rel = span >= 4 ? (b - minB) / span : 0.5;
    const abs = clamp((b - 15) / 70, 0, 1);
    const blended = span >= 4 ? 0.75 * rel + 0.25 * abs : abs;
    return 0.42 + 1.95 * Math.pow(blended, 1.25);
  });

  const total = rawWeights.reduce((acc, v) => acc + v, 0) || 1;
  return rawWeights.map((w) => w / total);
}

/**
 * Exact O(N) closed-form 3-level Row-Major solver:
 * Page = vertical stack of Rows; Row = horizontal strip of Columns; Column = vertical stack of Leaves.
 * Every leaf keeps its exact aspect ratio with uniform physical gap `gMm` between every neighbor.
 */
function solveRowMajorMm(
  plan: RowMajorPlan,
  ratios: number[],
  maxWMm: number,
  maxHMm: number,
  gMm: number
): { widthMm: number; heightMm: number; boxes: PlacedMm[] } | null {
  if (plan.length === 0) return null;

  const rowEqs: Array<{ p: number; q: number; cols: Array<{ a: number; b: number; leaves: number[] }> }> = [];

  for (const row of plan) {
    if (row.length === 0) return null;
    let sumA = 0;
    let sumB = 0;
    const cols: Array<{ a: number; b: number; leaves: number[] }> = [];

    for (const col of row) {
      if (col.length === 0) return null;
      let invSum = 0;
      for (const idx of col) {
        const r = clamp(ratios[idx] || 1, 0.35, 3.2);
        invSum += 1 / r;
      }
      if (invSum <= 0) return null;
      const a = 1 / invSum;
      const b = -((col.length - 1) * gMm) / invSum;
      sumA += a;
      sumB += b;
      cols.push({ a, b, leaves: col });
    }

    const rowB = sumB + (row.length - 1) * gMm;
    if (sumA <= 0) return null;
    const p = 1 / sumA;
    const q = -rowB / sumA;
    rowEqs.push({ p, q, cols });
  }

  const pageP = rowEqs.reduce((s, r) => s + r.p, 0);
  const pageQ = rowEqs.reduce((s, r) => s + r.q, 0) + (rowEqs.length - 1) * gMm;
  if (pageP <= 0) return null;

  let W = maxWMm;
  let H = pageP * W + pageQ;
  if (H > maxHMm) {
    H = maxHMm;
    W = (H - pageQ) / pageP;
  }
  if (W <= 4 || H <= 4) return null;

  const boxes: PlacedMm[] = [];
  let curY = 0;

  for (let rIdx = 0; rIdx < rowEqs.length; rIdx++) {
    const rEq = rowEqs[rIdx];
    const rowH = rEq.p * W + rEq.q;
    if (rowH <= 2) return null;

    let curX = 0;
    for (let cIdx = 0; cIdx < rEq.cols.length; cIdx++) {
      const col = rEq.cols[cIdx];
      const colW = col.a * rowH + col.b;
      if (colW <= 2) return null;

      let leafY = curY;
      for (let lIdx = 0; lIdx < col.leaves.length; lIdx++) {
        const itemIdx = col.leaves[lIdx];
        const r = clamp(ratios[itemIdx] || 1, 0.35, 3.2);
        const leafH = colW / r;
        if (leafH <= 2) return null;

        boxes.push({
          itemIdx,
          xMm: curX,
          yMm: leafY,
          wMm: colW,
          hMm: leafH,
        });
        leafY += leafH + gMm;
      }
      curX += colW + gMm;
    }
    curY += rowH + gMm;
  }

  return { widthMm: W, heightMm: H, boxes };
}

/**
 * Dual Column-Major solver using the exact same closed-form engine with transposed axes.
 */
function solveColumnMajorMm(
  plan: RowMajorPlan,
  ratios: number[],
  maxWMm: number,
  maxHMm: number,
  gMm: number
): { widthMm: number; heightMm: number; boxes: PlacedMm[] } | null {
  const invRatios = ratios.map((r) => 1 / clamp(r || 1, 0.35, 3.2));
  const transposed = solveRowMajorMm(plan, invRatios, maxHMm, maxWMm, gMm);
  if (!transposed) return null;

  return {
    widthMm: transposed.heightMm,
    heightMm: transposed.widthMm,
    boxes: transposed.boxes.map((b) => ({
      itemIdx: b.itemIdx,
      xMm: b.yMm,
      yMm: b.xMm,
      wMm: b.hMm,
      hMm: b.wMm,
    })),
  };
}

/**
 * Generate diverse candidate slicing plans over item indices sorted by busyness descending
 * (index 0 = busiest, index N-1 = calmest), putting busiest photos in large slots and calmer photos in compact slots.
 */
function buildCandidatePlans(n: number, flipFlags: number): RowMajorPlan[] {
  const candidates: RowMajorPlan[] = [];
  const flipTop = (flipFlags & 1) === 1;
  const flipCols = ((flipFlags >> 1) & 1) === 1;

  const pushPlan = (p: RowMajorPlan) => {
    candidates.push(p);
    if (p.length >= 2) {
      candidates.push([...p].reverse());
    }
    // Also mirror column order inside rows for rhythmic alternating compositions
    candidates.push(p.map((row) => (row.length >= 2 ? [...row].reverse() : row)));
  };

  if (n === 3) {
    pushPlan([[[0]], [[1], [2]]]);
    pushPlan([[[0], [1, 2]]]);
    pushPlan([[[0], [1], [2]]]);
  } else if (n === 4) {
    pushPlan([[[0]], [[1], [2], [3]]]);
    pushPlan([[[0]], [[1], [2, 3]]]);
    pushPlan([[[0], [1, 2]], [[3]]]);
    pushPlan([[[0], [1]], [[2], [3]]]);
    pushPlan([[[0], [1, 2, 3]]]);
  } else if (n === 5) {
    pushPlan([[[0]], [[1], [2]], [[3], [4]]]);
    pushPlan([[[0]], [[1], [2, 3, 4]]]);
    pushPlan([[[0], [1]], [[2], [3], [4]]]);
    pushPlan([[[0], [1, 2]], [[3], [4]]]);
    pushPlan([[[0]], [[1], [2], [3, 4]]]);
  } else if (n === 6) {
    // Tiered hierarchy: 0 largest -> 1,2 medium -> 3,4,5 compact
    pushPlan([[[0]], [[1], [2]], [[3], [4], [5]]]);
    pushPlan([[[0], [1]], [[2], [3], [4, 5]]]);
    pushPlan([[[0], [1, 2]], [[3], [4], [5]]]);
    pushPlan([[[0]], [[1, 2], [3, 4]], [[5]]]);
    pushPlan([[[0], [1]], [[2, 3], [4, 5]]]);
    pushPlan([[[0]], [[1], [2, 3], [4, 5]]]);
  } else if (n === 7) {
    pushPlan([[[0]], [[1], [2]], [[3], [4], [5], [6]]]);
    pushPlan([[[0], [1]], [[2], [3], [4]], [[5, 6]]]);
    pushPlan([[[0], [1, 2]], [[3], [4], [5, 6]]]);
    pushPlan([[[0]], [[1, 2], [3, 4]], [[5], [6]]]);
    pushPlan([[[0], [1]], [[2, 3], [4, 5, 6]]]);
  } else if (n === 8) {
    pushPlan([[[0]], [[1], [2]], [[3], [4], [5]], [[6], [7]]]);
    pushPlan([[[0], [1]], [[2], [3], [4]], [[5], [6], [7]]]);
    pushPlan([[[0], [1]], [[2, 3], [4, 5]], [[6], [7]]]);
    pushPlan([[[0], [1, 2]], [[3, 4], [5, 6], [7]]]);
  } else if (n === 9) {
    pushPlan([[[0]], [[1], [2]], [[3], [4], [5]], [[6], [7], [8]]]);
    pushPlan([[[0], [1]], [[2], [3], [4]], [[5], [6], [7], [8]]]);
    pushPlan([[[0], [1, 2]], [[3], [4], [5]], [[6], [7], [8]]]);
  } else {
    const rest = Array.from({ length: n - 2 }, (_, k) => k + 2);
    const mid = Math.ceil(rest.length / 2);
    const r2a = rest.slice(0, mid);
    const r2b = rest.slice(mid);
    const singleCols = (arr: number[]): ColSpec[] => arr.map((x) => [x]);
    const chunkCols = (arr: number[], size: number): ColSpec[] => {
      const cols: ColSpec[] = [];
      for (let i = 0; i < arr.length; i += size) {
        cols.push(arr.slice(i, i + size));
      }
      return cols;
    };
    pushPlan([[[0]], [[1], [2]], singleCols(rest.slice(1, Math.min(rest.length, 5))), singleCols(rest.slice(5))].filter((r) => r.length > 0));
    pushPlan([[[0], [1]], singleCols(r2a), singleCols(r2b)]);
    pushPlan([[[0], [1]], chunkCols(r2a, 1), chunkCols(r2b, 2)]);
    pushPlan([[[0], chunkCols(r2a, 2)[0] || [2]], singleCols(r2a.slice(2)), singleCols(r2b)].filter((r) => r.length > 0));
  }

  // Filter valid plans that include every index 0..n-1 once
  const valid: RowMajorPlan[] = [];
  const seenSig = new Set<string>();
  for (const plan of candidates) {
    const flat = plan.flat(2);
    if (flat.length !== n) continue;
    const set = new Set(flat);
    if (set.size !== n) continue;
    const orderedPlan =
      flipTop && plan.length >= 2
        ? [...plan.slice(1), plan[0]]
        : flipCols
        ? plan.map((row) => (row.length > 1 ? [...row].reverse() : row))
        : plan;
    const sig = JSON.stringify(orderedPlan);
    if (!seenSig.has(sig)) {
      seenSig.add(sig);
      valid.push(orderedPlan);
    }
  }
  return valid;
}

/**
 * Pack 2..N photographs tightly into `bounds` with minimal physical spacing (`gapMm`)
 * and different frame sizes driven by each photo's `busyness` (0..100).
 */
export function packBusynessCollage(params: {
  items: CollageInputItem[];
  bounds: CollageBoxBounds;
  spreadWMm: number;
  spreadHMm: number;
  gapMm?: number;
  variantSeed?: number;
}): CollagePlacedBox[] {
  const { items, bounds, spreadWMm, spreadHMm, variantSeed = 0 } = params;
  const gMm = clamp(params.gapMm ?? 1.5, 0.6, 6);
  const n = items.length;
  if (n === 0) return [];

  const boxXMmm = (bounds.xPct / 100) * spreadWMm;
  const boxYMm = (bounds.yPct / 100) * spreadHMm;
  const boxWMm = Math.max(10, (bounds.wPct / 100) * spreadWMm);
  const boxHMm = Math.max(10, (bounds.hPct / 100) * spreadHMm);

  const toPctBox = (id: string, xMm: number, yMm: number, wMm: number, hMm: number): CollagePlacedBox => ({
    id,
    xPct: Number(((xMm / spreadWMm) * 100).toFixed(2)),
    yPct: Number(((yMm / spreadHMm) * 100).toFixed(2)),
    wPct: Number(((wMm / spreadWMm) * 100).toFixed(2)),
    hPct: Number(((hMm / spreadHMm) * 100).toFixed(2)),
  });

  if (n === 1) {
    const ph = items[0];
    const r = clamp(ph.aspectRatio || 1, 0.35, 3.2);
    const boxR = boxWMm / boxHMm;
    const wMm = r > boxR ? boxWMm : boxHMm * r;
    const hMm = r > boxR ? boxWMm / r : boxHMm;
    const xMm = boxXMmm + (boxWMm - wMm) / 2;
    const yMm = boxYMm + (boxHMm - hMm) / 2;
    return [toPctBox(ph.id, xMm, yMm, wMm, hMm)];
  }

  // Sort items by busyness descending (busiest photo at rank 0)
  const ranked = items
    .map((item, origIdx) => ({
      item,
      origIdx,
      busy: Number.isFinite(item.busyness)
        ? clamp(item.busyness, 0, 100)
        : estimateFallbackBusyness(item.aspectRatio),
      ratio: clamp(item.aspectRatio || 1, 0.35, 3.2),
    }))
    .sort((a, b) => (b.busy !== a.busy ? b.busy - a.busy : a.origIdx - b.origIdx));

  const targetWeights = computeTargetWeights(ranked.map((r) => r.item));
  const ratios = ranked.map((r) => r.ratio);

  // Special tight asymmetric packing for 2 photos on one page/region
  if (n === 2) {
    const [big, small] = ranked;
    const ratioWeight = clamp(targetWeights[1] / Math.max(0.05, targetWeights[0]), 0.32, 0.92);
    const smallScale = clamp(Math.sqrt(ratioWeight), 0.56, 0.94);

    const buildTwoOption = (vertical: boolean, bigFirst: boolean, alignEnd: boolean) => {
      let bigW = 0;
      let bigH = 0;
      let smW = 0;
      let smH = 0;

      if (vertical) {
        bigW = boxWMm;
        bigH = bigW / big.ratio;
        smW = boxWMm * smallScale;
        smH = smW / small.ratio;
        const totalH = bigH + gMm + smH;
        if (totalH > boxHMm) {
          const factor = (boxHMm - gMm) / Math.max(1, bigH + smH);
          bigW *= factor;
          bigH *= factor;
          smW *= factor;
          smH *= factor;
        }
        const usedH = bigH + gMm + smH;
        const startY = boxYMm + (boxHMm - usedH) / 2;
        const bigX = boxXMmm + (boxWMm - bigW) / 2;
        const smX = alignEnd ? bigX + (bigW - smW) : bigX;
        const bigY = bigFirst ? startY : startY + smH + gMm;
        const smY = bigFirst ? startY + bigH + gMm : startY;
        return {
          totalArea: bigW * bigH + smW * smH,
          areaRatioDiff: Math.abs((smW * smH) / (bigW * bigH) - ratioWeight),
          placed: [
            { itemIdx: 0, xMm: bigX, yMm: bigY, wMm: bigW, hMm: bigH },
            { itemIdx: 1, xMm: smX, yMm: smY, wMm: smW, hMm: smH },
          ],
        };
      } else {
        bigH = boxHMm;
        bigW = bigH * big.ratio;
        smH = boxHMm * smallScale;
        smW = smH * small.ratio;
        const totalW = bigW + gMm + smW;
        if (totalW > boxWMm) {
          const factor = (boxWMm - gMm) / Math.max(1, bigW + smW);
          bigW *= factor;
          bigH *= factor;
          smW *= factor;
          smH *= factor;
        }
        const usedW = bigW + gMm + smW;
        const startX = boxXMmm + (boxWMm - usedW) / 2;
        const bigY = boxYMm + (boxHMm - bigH) / 2;
        const smY = alignEnd ? bigY + (bigH - smH) : bigY;
        const bigX = bigFirst ? startX : startX + smW + gMm;
        const smX = bigFirst ? startX + bigW + gMm : startX;
        return {
          totalArea: bigW * bigH + smW * smH,
          areaRatioDiff: Math.abs((smW * smH) / (bigW * bigH) - ratioWeight),
          placed: [
            { itemIdx: 0, xMm: bigX, yMm: bigY, wMm: bigW, hMm: bigH },
            { itemIdx: 1, xMm: smX, yMm: smY, wMm: smW, hMm: smH },
          ],
        };
      }
    };

    const opts = [
      buildTwoOption(true, variantSeed % 2 === 0, variantSeed % 3 === 0),
      buildTwoOption(false, variantSeed % 2 === 0, variantSeed % 3 === 1),
    ];
    const best2 = opts.sort(
      (a, b) => b.totalArea / (boxWMm * boxHMm) - a.totalArea / (boxWMm * boxHMm)
    )[0];

    const outMap = new Map<number, CollagePlacedBox>();
    for (const b of best2.placed) {
      const r = ranked[b.itemIdx];
      outMap.set(r.origIdx, toPctBox(r.item.id, b.xMm, b.yMm, b.wMm, b.hMm));
    }
    return items.map((_, i) => outMap.get(i)!).filter(Boolean);
  }

  // N >= 3: Evaluate Row-Major and Column-Major 3-level slicing trees
  const plans = buildCandidatePlans(n, variantSeed);
  const boxArea = boxWMm * boxHMm;
  const minDimFloor = Math.max(8, Math.min(boxWMm, boxHMm) * (n >= 8 ? 0.1 : 0.14));

  let bestScore = -Infinity;
  let bestLayout: { widthMm: number; heightMm: number; boxes: PlacedMm[] } | null = null;

  const evaluateSolution = (
    sol: { widthMm: number; heightMm: number; boxes: PlacedMm[] } | null,
    planBias: number
  ) => {
    if (!sol || sol.boxes.length !== n) return;
    let totalItemArea = 0;
    let minSide = Infinity;
    const actualAreas = new Array<number>(n).fill(0);

    for (const b of sol.boxes) {
      const a = b.wMm * b.hMm;
      actualAreas[b.itemIdx] = a;
      totalItemArea += a;
      minSide = Math.min(minSide, b.wMm, b.hMm);
    }
    if (totalItemArea <= 0) return;

    const fillRatio = totalItemArea / boxArea;
    if (fillRatio < 0.25) return;

    // 1. Busyness weight alignment error + rank monotonicity
    let weightErr = 0;
    for (let i = 0; i < n; i++) {
      const actualFrac = actualAreas[i] / totalItemArea;
      weightErr += Math.abs(actualFrac - targetWeights[i]);
    }

    let rankInversions = 0;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const busyDiff = ranked[i].busy - ranked[j].busy;
        if (busyDiff >= 2 && actualAreas[i] < actualAreas[j] * 0.96) {
          const deficitRatio = (actualAreas[j] - actualAreas[i]) / Math.max(1, actualAreas[j]);
          rankInversions += (1 + busyDiff / 10) * (1 + deficitRatio * 3);
        }
      }
    }

    // 2. Reward visible size variety when images have different busyness
    const maxBusySpread = ranked[0].busy - ranked[n - 1].busy;
    const minArea = Math.min(...actualAreas);
    const maxArea = Math.max(...actualAreas);
    const areaSpreadRatio = maxArea / Math.max(1, minArea);
    const targetSpreadRatio = targetWeights[0] / Math.max(0.01, targetWeights[n - 1]);
    const varietyBonus =
      maxBusySpread >= 6
        ? 16 - Math.min(16, Math.abs(areaSpreadRatio - targetSpreadRatio) * 3.5)
        : 0;

    const smallPenalty = minSide < minDimFloor ? (minDimFloor - minSide) * 2.2 : 0;

    const score =
      fillRatio * 62 -
      weightErr * 48 -
      rankInversions * 24 +
      varietyBonus -
      smallPenalty +
      planBias;

    if (score > bestScore) {
      bestScore = score;
      bestLayout = sol;
    }
  };

  plans.forEach((plan, idx) => {
    const jitter = ((idx + variantSeed) % 3) * 0.15;
    evaluateSolution(solveRowMajorMm(plan, ratios, boxWMm, boxHMm, gMm), jitter);
    evaluateSolution(solveColumnMajorMm(plan, ratios, boxWMm, boxHMm, gMm), jitter);
  });

  if (!bestLayout) {
    // Ultra-safe single-strip fallback (should practically never trigger)
    let curX = boxXMmm;
    const sumR = ratios.reduce((s, r) => s + r, 0) || 1;
    const hMm = Math.min(boxHMm, (boxWMm - (n - 1) * gMm) / sumR);
    const yMm = boxYMm + (boxHMm - hMm) / 2;
    const outMap = new Map<number, CollagePlacedBox>();
    ranked.forEach((r) => {
      const wMm = hMm * r.ratio;
      outMap.set(r.origIdx, toPctBox(r.item.id, curX, yMm, wMm, hMm));
      curX += wMm + gMm;
    });
    return items.map((_, i) => outMap.get(i)!).filter(Boolean);
  }

  const resolved = bestLayout as { widthMm: number; heightMm: number; boxes: PlacedMm[] };
  const offsetX = boxXMmm + (boxWMm - resolved.widthMm) / 2;
  const offsetY = boxYMm + (boxHMm - resolved.heightMm) / 2;

  const outMap = new Map<number, CollagePlacedBox>();
  for (const b of resolved.boxes) {
    const r = ranked[b.itemIdx];
    outMap.set(r.origIdx, toPctBox(r.item.id, offsetX + b.xMm, offsetY + b.yMm, b.wMm, b.hMm));
  }
  return items.map((_, i) => outMap.get(i)!).filter(Boolean);
}
