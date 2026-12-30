import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { DEFAULT_SETTINGS } from '../src/config.js';
import {
  parseLocaleNumber,
  parseSalesDate,
  parseRawPayload,
  buildInventoryModel,
  getBestSellingRankings,
  getTransferComparisonRows,
  getDosDistributionByCategory,
  getRecommendedRotationForStore,
} from '../src/data-engine.js';
import { buildDataFingerprint, compareFingerprints } from '../src/sync-log-store.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const snapshotPath = path.resolve(__dirname, '../data/sheets.json');
const rawPayload = JSON.parse(fs.readFileSync(snapshotPath, 'utf8'));
const parsed = parseRawPayload(rawPayload);
const model = buildInventoryModel(parsed, DEFAULT_SETTINGS, { periodMode: 'mtd' });

test('Indonesian locale numbers & DD/MM/YY sales dates parse accurately', () => {
  assert.equal(parseLocaleNumber('2.031'), 2031);
  assert.equal(parseLocaleNumber('14.863.964'), 14863964);
  assert.equal(parseLocaleNumber('0'), 0);
  assert.equal(parseLocaleNumber(''), null);
  assert.equal(parseSalesDate('01/07/26'), '2026-07-01');
  assert.equal(parseSalesDate('27/12/26'), '2026-12-27');
});

test('Main Store (X089), Other Stores (X148, X235), and DCs (BI07, BI42) are strictly separated', () => {
  const byCode = Object.fromEntries(model.locationSummaries.map((l) => [l.code, l]));
  assert.equal(byCode['X089'].type, 'main_store');
  assert.equal(byCode['X148'].type, 'other_store');
  assert.equal(byCode['X235'].type, 'other_store');
  assert.equal(byCode['BI07'].type, 'dc');
  assert.equal(byCode['BI42'].type, 'dc');

  // Rule #1, #4, #5: Other stores & DC MUST have null (N/A) for sales and DOS — NEVER 0!
  assert.ok(byCode['X089'].salesPeriodQty > 0);
  for (const code of ['X148', 'X235', 'BI07', 'BI42']) {
    assert.equal(byCode[code].salesPeriodQty, null, `${code} sales must be null (N/A)`);
    assert.equal(byCode[code].avgDos, null, `${code} avgDos must be null (N/A)`);
  }
});

test('Rule #6 & #7: Device (iPhone, iPad, MacBook, Apple Watch) and Accessories are strictly separated', () => {
  const watchItems = model.products.filter((p) => p.category === 'Apple Watch');
  assert.ok(watchItems.length > 0, 'Expected Apple Watch SKUs');
  for (const w of watchItems) {
    assert.equal(w.productGroup, 'Device', `Apple Watch ${w.name} must be classified as Device`);
  }

  const rankings = getBestSellingRankings(model, 'monthly');
  assert.ok(rankings.devices.length > 0 && rankings.devices.length <= 10);
  assert.ok(rankings.accessories.length > 0 && rankings.accessories.length <= 10);
  for (const d of rankings.devices) {
    assert.equal(d.productGroup, 'Device');
  }
  for (const a of rankings.accessories) {
    assert.equal(a.productGroup, 'Accessories');
  }
});

test('Rule #3, #5, #8: DOS is null (N/A) when ADS is 0/unavailable, and Stockout means actual stock === 0', () => {
  for (const p of model.mainProducts) {
    if (p.avgDailySales === null || p.avgDailySales === 0) {
      assert.equal(p.dos, null, `SKU ${p.sku} with no ADS must have DOS = null (N/A)`);
    } else {
      const expected = p.mainStock / p.avgDailySales;
      assert.ok(Math.abs(p.dos - expected) < 1e-9);
    }
    if (p.status === 'Stockout') {
      assert.equal(p.mainStock, 0, `Stockout SKU ${p.sku} must have mainStock === 0`);
    }
    if (p.mainStock === 0) {
      assert.equal(p.status, 'Stockout', `Zero-stock Main Store SKU ${p.sku} must be Stockout`);
    }
  }
});

test('Rule #4: Stock Request transfer table enforces null (N/A) for Other Stores & DC sales and DOS', () => {
  const sample = model.mainProducts.find((p) => p.availableSources.length > 0);
  assert.ok(sample, 'Expected at least one SKU with area/DC availability');

  const storeRows = getTransferComparisonRows(model, sample, 'store_to_store');
  const dcRows = getTransferComparisonRows(model, sample, 'dc_to_store');

  for (const row of [...storeRows, ...dcRows]) {
    if (row.isMain) {
      assert.equal(row.code, 'X089');
      assert.equal(typeof row.sales, 'number');
    } else {
      assert.equal(row.sales, null, `Non-main location ${row.code} sales must be null (N/A)`);
      assert.equal(row.dos, null, `Non-main location ${row.code} DOS must be null (N/A)`);
    }
  }
});

test('Configurable DOS thresholds dynamically change Stock Health classification', () => {
  const strictSettings = {
    ...DEFAULT_SETTINGS,
    dosThresholds: { critical: 20, low: 40, target: 60, overstock: 120, overstockNoSalesUnits: 25 },
  };
  const strictModel = buildInventoryModel(parsed, strictSettings, { periodMode: 'mtd' });
  assert.notEqual(
    strictModel.kpis.totalShortage + strictModel.kpis.totalLowStock,
    model.kpis.totalShortage + model.kpis.totalLowStock,
  );
  const dist = getDosDistributionByCategory(strictModel.mainProducts);
  assert.equal(dist.length, 5);
});

test('Auto-recommended rotation for X235 returns at least 3 urgent items with N/A for X235 sales/DOS', () => {
  const rec = getRecommendedRotationForStore(model, 'X235', { minCount: 3, defaultCount: 5 });
  assert.equal(rec.sourceLoc.code, 'X235');
  assert.ok(rec.defaultItems.length >= 3, 'Must recommend at least 3 items from X235');
  for (const item of rec.defaultItems) {
    assert.ok(item.sourceStock > 0, `X235 stock for ${item.sku} must be > 0`);
    assert.equal(item.sourceSales, null, 'X235 sales must be null (N/A)');
    assert.equal(item.sourceDos, null, 'X235 DOS must be null (N/A)');
    assert.ok(item.suggestedReq >= 1 && item.suggestedReq <= item.sourceStock);
  }
});

test('Top 10 Best Selling rankings include cross-store stock breakdown for monitoring', () => {
  const rankings = getBestSellingRankings(model, 'monthly');
  assert.ok(rankings.devices.length > 0 && rankings.accessories.length > 0);
  for (const item of [...rankings.devices, ...rankings.accessories]) {
    assert.ok(item.byLocation && typeof item.byLocation === 'object');
  }
});

test('Refresh log fingerprinting detects identical data as No Change and stock edits as Data Updated with SKU diff', () => {
  const fp1 = buildDataFingerprint(parsed, 'X089');
  const fpSame = buildDataFingerprint(parsed, 'X089');
  const noDiff = compareFingerprints(fp1, fpSame);
  assert.equal(noDiff.changed, false);

  const mutated = {
    ...parsed,
    stockRecords: parsed.stockRecords.map((r, i) =>
      i === 0 ? { ...r, actual: (r.actual ?? 0) + 5 } : r,
    ),
  };
  const fp2 = buildDataFingerprint(mutated, 'X089');
  const diff = compareFingerprints(fp1, fp2);
  assert.equal(diff.changed, true);
  assert.notEqual(fp1.combinedHash, fp2.combinedHash);
});


