// Stock per supplier: the screen logic (contract in ../CONTRACT.md). No runtime imports, so plain `node` (24+) can load it.
export const NO_SUPPLIER = '__none__';

const num = (v: any): number => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
/** A sum or remainder of quantities, rounded to 3 decimals (never -0): use it before a figure is compared or shown. */
export const round3 = (v: any): number => Math.round(num(v) * 1000) / 1000 || 0;
const text = (v: any): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');

/** The filter value a lot belongs to. */
export function lotKey(lot: any): string { return text(lot?.supplierId) || NO_SUPPLIER; }

export function lotsOf(item: any): any[] {
  if (Array.isArray(item?.supplierLots)) return item.supplierLots.filter((l: any) => l && typeof l === 'object');
  const quantity = num(item?.quantityInStock);
  if (!quantity) return [];
  return [{ supplierId: null, supplierName: '', quantity, reserved: num(item?.quantityReserved) }];
}

/** The lots of an item that the supplier filter shows ('' = all). */
export function lotsForView(item: any, filter: string): any[] {
  const lots = lotsOf(item);
  return filter ? lots.filter(l => lotKey(l) === filter) : lots;
}

export function viewForSupplier(items: any[], filter: string): any[] {
  if (!filter) return items;
  const out: any[] = [];
  (Array.isArray(items) ? items : []).forEach(item => {
    const lots = lotsForView(item, filter);
    const quantity = lots.reduce((s, l) => s + num(l.quantity), 0);
    const reserved = lots.reduce((s, l) => s + num(l.reserved), 0);
    if (quantity > 0 || reserved > 0) out.push({ ...item, quantityInStock: quantity, quantityReserved: reserved });
  });
  return out;
}

export function matchesSearch(item: any, query: string): boolean {
  const q = text(query).trim().toLowerCase();
  if (!q) return true;
  const values = [item?.sku, item?.description, item?.category, item?.unit, item?.location, item?.poNumber, item?.orderRef, item?.supplierName,
    ...lotsOf(item).map(l => l.supplierName)];
  return values.some(v => text(v).toLowerCase().includes(q));
}

/** One supplier's on hand and reserved of a stock record; null when the record is not at hand (never the whole stock). */
export function supplierStock(item: any, filter: string): { onHand: number; reserved: number } | null {
  if (!item) return null;
  const lots = lotsForView(item, filter);
  return { onHand: lots.reduce((s, l) => s + num(l.quantity), 0), reserved: lots.reduce((s, l) => s + num(l.reserved), 0) };
}

// what has arrived of a bought part: its received quantity; a part stored without one counts only when its status says so
const arrived = (part: any): number => {
  if (part.receivedQty !== undefined && part.receivedQty !== null && part.receivedQty !== '') return num(part.receivedQty);
  return part.status === 'RECEIVED' || part.status === 'RESERVED' ? num(part.quantity) : 0;
};

type Supply = { key: string; name: string; units: number };

const supplyOf = (from: any, units: number): Supply => {
  const key = lotKey(from);
  return { key, name: key === NO_SUPPLIER ? '' : text(from?.supplierName), units };
};

const mergeSupply = (list: Supply[]): Supply[] => {
  const out: Supply[] = [];
  list.forEach(p => {
    if (!(p.units > 0)) return;
    const same = out.find(o => o.key === p.key);
    if (same) { same.units += p.units; same.name = same.name || p.name; } else out.push({ ...p });
  });
  return out;
};

// TODO from here to showOpeningFallback: bought parts are read wrongly, and nothing is rounded (TASK.md)
// what was taken from stock for a part and from whom (takenSupplierLots, from the server), never more than the part's quantity
const takenOf = (part: any): Supply[] => {
  let left = num(part?.quantity);
  return (Array.isArray(part?.takenSupplierLots) ? part.takenSupplierLots : []).filter((l: any) => l && typeof l === 'object').map((l: any) => {
    const units = Math.max(0, Math.min(left, num(l.quantity)));
    left -= units;
    return supplyOf(l, units);
  });
};

// the units of one part by supplier; `bought` says how many of the units not taken from stock count
const partSupply = (part: any, bought: (rest: number) => number): Supply[] => {
  const taken = takenOf(part);
  const sum = taken.reduce((n, p) => n + p.units, 0);
  const rest = Math.max(0, num(part?.quantity) - sum);
  if (part?.source === 'STOCK') return mergeSupply([...taken, { key: NO_SUPPLIER, name: '', units: rest }]);
  return mergeSupply([...taken, supplyOf(part, taken.length ? Math.min(bought(rest), rest) : bought(rest))]);
};

/**
 * Who supplied the units number `from`..`to` out of a supply. The data does not say which unit is which, so no supplier is
 * assumed to go first: the whole is split as recorded, a supply with a single origin keeps it, and any other portion of a
 * mixed supply has no recorded supplier. Units beyond the recorded supply have no recorded supplier either.
 */
const splitRange = (supply: Supply[], from: number, to: number): Supply[] => {
  const start = Math.max(0, num(from));
  const units = num(to) - start;
  if (!(units > 0)) return [];
  const known = supply.reduce((n, p) => n + p.units, 0);
  const all = mergeSupply([...supply, { key: NO_SUPPLIER, name: '', units: num(to) - known }]);
  const total = Math.max(known, num(to));
  if (units >= total) return all;
  if (all.length === 1) return [{ ...all[0], units }];
  return [{ key: NO_SUPPLIER, name: '', units }];
};

const asLot = (p: Supply, reserved: boolean) => ({ supplierId: p.key === NO_SUPPLIER ? null : p.key, supplierName: p.name, quantity: p.units, reserved: reserved ? p.units : 0 });

/** The suppliers of one order part: what was taken from stock, then what is bought for the rest of its quantity. */
export function partLots(part: any): any[] {
  return partSupply(part, rest => rest).map(p => asLot(p, false));
}

/** How many of `units` of one order part belong to the supplier filter ('' = all of them). */
export function partShare(part: any, filter: string, units: number): number {
  if (!filter) return num(units);
  const supply = partSupply(part, rest => rest);
  if (supply.length < 2) return (supply.length ? supply[0].key : lotKey(part)) === filter ? num(units) : 0;
  return splitRange(supply, 0, units).filter(p => p.key === filter).reduce((n, p) => n + p.units, 0);
}

/**
 * The filter's share of the received units of one order part. What was taken from stock is never received, so for a part
 * that is not from stock they count against the bought supply, as in orderItemLots.
 */
export function partReceived(part: any, filter: string, units: number): number {
  if (!filter || part?.source === 'STOCK') return partShare(part, filter, units);
  if (lotKey(part) !== filter) return 0;
  const taken = takenOf(part);
  if (!taken.length) return num(units);
  return Math.min(num(units), Math.max(0, num(part?.quantity) - taken.reduce((n, p) => n + p.units, 0)));
}

/**
 * The filter's share of the consumed units of one order part. The data does not say whose units were used, so a partly
 * consumed part of mixed origin has no recorded supplier; once it is all consumed, or it has one origin, each has its own.
 */
export function partConsumed(part: any, filter: string, units: number): number {
  return partShare(part, filter, units);
}

/**
 * True when one order part belongs to the history shown under the supplier filter: the supplier is one of its origins, or
 * some of its received or consumed units are counted under the filter.
 */
export function partInView(part: any, filter: string): boolean {
  if (!filter) return true;
  const lots = partLots(part);
  if (lots.length ? lots.some(l => lotKey(l) === filter) : lotKey(part) === filter) return true;
  return partReceived(part, filter, num(part?.receivedQty)) > 0 || partConsumed(part, filter, num(part?.consumedQty)) > 0;
}

// the parts that make up a trading line; a part bought for stock goes to stock, not to this line
const lineParts = (orderItem: any): any[] => (orderItem?.productionType === 'TRADING' && Array.isArray(orderItem.components)
  ? orderItem.components.filter((c: any) => c && !c.forStock && c.status !== 'ORDERED_FOR_STOCK') : []);

/**
 * Lots of the units number `from`..`to` of a customer order line (finished goods carry no supplierLots of their own).
 * Only a trading line's parts name a supplier; a bought part supplies no more units than have arrived.
 */
export function orderItemLots(orderItem: any, from: number, to: number, reserved = false): any[] {
  const supply = mergeSupply(lineParts(orderItem).flatMap(c => partSupply(c, () => (c.source === 'STOCK' ? 0 : arrived(c)))));
  return splitRange(supply, from, to).map(p => asLot(p, reserved));
}

/** True when every unit of the line is known to be the filter's: only then does the line's history belong to that filter. */
export function lineBelongsTo(orderItem: any, filter: string, lineQuantity: number): boolean {
  const supply = mergeSupply(lineParts(orderItem).flatMap(c => partSupply(c, rest => rest)));
  const known = supply.reduce((n, p) => n + p.units, 0);
  const keys = new Set(supply.map(p => p.key));
  if (!keys.size || num(lineQuantity) > known) keys.add(NO_SUPPLIER);
  return keys.size === 1 && keys.has(filter);
}

/** Hub intake row under a supplier filter: the three quantities are computed together, manufactured = in hub + ready. */
export function intakeView(orderItem: any, hub: number, manufactured: number, filter: string): { lots: any[]; inHub: number; ready: number; manufactured: number } {
  const sum = (lots: any[]) => lots.reduce((n, l) => n + num(l.quantity), 0);
  const inHubLots = lotsForView({ supplierLots: orderItemLots(orderItem, 0, hub) }, filter);
  const lots = lotsForView({ supplierLots: orderItemLots(orderItem, hub, manufactured) }, filter);
  const inHub = sum(inHubLots);
  const ready = sum(lots);
  return { lots, inHub, ready, manufactured: inHub + ready };
}

/** The "Stock Opening Balance" entry of a stock card: under a supplier filter only for a record with no movement log at all. */
export function showOpeningFallback(movements: number, onHand: number, record: any, filter: string): boolean {
  if (movements > 0 || !(num(onHand) > 0)) return false;
  return !filter || !(Array.isArray(record?.logs) && record.logs.length > 0);
}

/** The opening line the server would refuse to add again: same part number and same supplier. */
export function openingLineFor(lines: any[], partNumber: string, supplierId: string): any {
  const part = text(partNumber).trim().toLowerCase();
  if (!part || !supplierId) return undefined;
  return (Array.isArray(lines) ? lines : []).find(l => l && text(l.partNumber).trim().toLowerCase() === part && l.supplierId === supplierId);
}

/** A name isolated from the direction of the text around it, for places that take plain text only (select options). */
export function isolate(name: any): string { return '\u2068' + text(name) + '\u2069'; }

/** Labels the screens show, English and Arabic, so that a search finds them in either language. */
export const SHOWN_LABELS = {
  linked: ['PO Linked', 'مرتبط بأمر شراء'],
  stocked: ['Stocked', 'مخزون عام'],
  component: ['Component', 'مكون'],
  product: ['Product', 'منتج'],
  trading: ['TRADING', 'تجارة'],
  manufacturing: ['MANUFACTURING', 'تصنيع'],
  tradeReceived: ['Trade Received', 'تم استلام البضاعة التجارية'],
  internalStock: ['Internal Stock', 'مخزون داخلي'],
};

/** A number as typed raw and as the screens format it ("1250.5", "1,250.5", "1,250.50"). */
export function numberForms(value: any): string[] {
  if (value === null || value === undefined || value === '') return [];
  const n = Number(value);
  if (!Number.isFinite(n)) return [String(value)];
  const two = { minimumFractionDigits: 2, maximumFractionDigits: 2 };
  return Array.from(new Set([String(value), n.toLocaleString(), n.toLocaleString('en-US'), n.toLocaleString(undefined, two), n.toLocaleString('en-US', two)]));
}

/** A quantity with its unit, as shown. */
export function qtyForms(value: any, unit: any): string[] {
  return numberForms(value).flatMap(f => [f, `${f} ${text(unit)}`]);
}

/** An amount of money, with the currency as shown in either language. */
export function amountForms(value: any): string[] {
  return numberForms(value).flatMap(f => [`${f} L.E.`, `${f} ج.م.`, `L.E. ${f}`]);
}

/** True for an empty query, else when a shown value holds it. Numbers are tried in every shown format. */
export function matchesShown(query: string, values: any[]): boolean {
  const q = text(query).trim().toLowerCase();
  if (!q) return true;
  return values.flat(Infinity).some((v: any) => (typeof v === 'number' ? numberForms(v) : [String(v ?? '')]).some(f => f.toLowerCase().includes(q)));
}
