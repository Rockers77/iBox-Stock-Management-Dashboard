/**
 * Stock Request History Persistence Store (localStorage)
 * Starts empty (zero dummy requests). Supports Pending -> Approved / Rejected -> Completed workflow.
 */
import { STORAGE_KEYS } from './config.js';

export const REQUEST_STATUSES = ['Pending', 'Approved', 'Rejected', 'Completed'];

export function loadStockRequests() {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(STORAGE_KEYS.REQUESTS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveStockRequests(list) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEYS.REQUESTS, JSON.stringify(list));
    }
  } catch {
    // Ignore storage quota errors
  }
  return list;
}

export function createStockRequest(payload) {
  const list = loadStockRequests();
  const id = `REQ-${Date.now().toString(36).toUpperCase().slice(-6)}-${Math.random().toString(36).slice(2, 4).toUpperCase()}`;
  const record = {
    id,
    batchId: payload.batchId || null,
    transferMode: payload.transferMode || 'store_to_store',
    requestingStoreCode: payload.requestingStoreCode,
    requestingStoreName: payload.requestingStoreName,
    sourceStoreCode: payload.sourceStoreCode,
    sourceStoreName: payload.sourceStoreName,
    sku: payload.sku,
    productName: payload.productName,
    category: payload.category || '',
    availableStock: Number(payload.availableStock) || 0,
    requestedQty: Math.max(1, Number(payload.requestedQty) || 1),
    mainStock: payload.mainStock ?? null,
    mainSales: payload.mainSales ?? null,
    mainDos: payload.mainDos ?? null,
    sourceStock: payload.sourceStock ?? (Number(payload.availableStock) || 0),
    sourceSales: payload.sourceSales ?? null,
    sourceDos: payload.sourceDos ?? null,
    requestDate: payload.requestDate || new Date().toISOString().slice(0, 10),
    notes: String(payload.notes || '').trim(),
    status: 'Pending',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  const next = [record, ...list];
  saveStockRequests(next);
  return { record, list: next };
}

export function updateStockRequestStatus(id, status) {
  if (!REQUEST_STATUSES.includes(status)) return loadStockRequests();
  const list = loadStockRequests().map((item) =>
    item.id === id ? { ...item, status, updatedAt: new Date().toISOString() } : item,
  );
  return saveStockRequests(list);
}

export function deleteStockRequest(id) {
  const list = loadStockRequests().filter((item) => item.id !== id);
  return saveStockRequests(list);
}

const MANUAL_QUEUE_KEY = 'ibox_stock_dashboard_manual_queues_v1';

export function loadManualQueues() {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(MANUAL_QUEUE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function saveManualQueues(queues) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(MANUAL_QUEUE_KEY, JSON.stringify(queues || {}));
    }
  } catch {
    // Ignore storage quota errors
  }
  return queues || {};
}
