// Run: node test/lotView.test.mjs (node 24). Made-up data only.
import assert from 'node:assert/strict';
import {
  NO_SUPPLIER, lotsOf, lotsForView, viewForSupplier, matchesSearch, orderItemLots, supplierStock, partLots, partShare, partReceived, partConsumed, partInView, lineBelongsTo, intakeView,
  showOpeningFallback, openingLineFor, isolate, SHOWN_LABELS, numberForms, qtyForms, amountForms, matchesShown,
} from '../utils/lotView.ts';

let count = 0;
const scenario = (name, fn) => { fn(); count++; console.log('ok - ' + name); };

const bolt = {
  id: '1', sku: 'BLT-10', description: 'Hex bolt', category: 'Mechanical', unit: 'pcs', location: 'Rack A', poNumber: 'PO-77', orderRef: 'STOCK',
  quantityInStock: 10, quantityReserved: 3,
  supplierLots: [
    { supplierId: 's1', supplierName: 'Alpha Trading', quantity: 6, reserved: 2 },
    { supplierId: 's2', supplierName: 'Beta Metals', quantity: 4, reserved: 1 },
  ],
};
const old = { id: '2', sku: 'OLD-1', description: 'Old cable', category: 'Electrical', unit: 'm', quantityInStock: 5 };
const empty = { id: '3', sku: 'EMP-1', description: 'Empty shelf', category: 'Other', unit: 'pcs', quantityInStock: 0 };
const items = [bolt, old, empty];

scenario('normal: no filter returns all items unchanged', () => {
  assert.equal(viewForSupplier(items, ''), items);
  assert.equal(lotsOf(bolt).length, 2);
});

scenario('two suppliers of one part: quantities and reserved follow the filter, input untouched', () => {
  const before = JSON.stringify(items);
  assert.deepEqual(viewForSupplier(items, 's1').map(i => [i.sku, i.quantityInStock, i.quantityReserved]), [['BLT-10', 6, 2]]);
  assert.deepEqual(viewForSupplier(items, 's2').map(i => [i.sku, i.quantityInStock, i.quantityReserved]), [['BLT-10', 4, 1]]);
  assert.deepEqual(viewForSupplier(items, 'nobody'), []);
  assert.equal(JSON.stringify(items), before);
});

scenario('old stock without supplier belongs to "No supplier recorded"', () => {
  assert.deepEqual(lotsOf(old), [{ supplierId: null, supplierName: '', quantity: 5, reserved: 0 }]);
  assert.deepEqual(viewForSupplier(items, NO_SUPPLIER).map(i => [i.sku, i.quantityInStock]), [['OLD-1', 5]]);
});

scenario('missing fields never crash', () => {
  assert.deepEqual(lotsOf(empty), []);
  assert.deepEqual(lotsOf({}), []);
  assert.deepEqual(lotsOf(undefined), []);
  assert.deepEqual(lotsOf({ supplierLots: [null] }), []);
  assert.deepEqual(viewForSupplier([{}, null], NO_SUPPLIER), []);
  assert.equal(matchesSearch({}, 'x'), false);
  assert.equal(matchesSearch({ description: 12 }, '1'), true);
});

scenario('search: every listed field and every supplier name, any letter case', () => {
  for (const q of ['', '   ', 'blt-10', 'HEX', 'mechan', 'pcs', 'rack a', 'po-77', 'stock', 'alpha', 'BETA']) assert.equal(matchesSearch(bolt, q), true, q);
  assert.equal(matchesSearch(bolt, 'gamma'), false);
  assert.equal(matchesSearch(old, 'alpha'), false);
});

scenario('search and filter together', () => {
  const shown = viewForSupplier(items, 's2').filter(i => matchesSearch(i, 'bolt'));
  assert.equal(shown.length, 1);
  assert.equal(shown[0].quantityInStock, 4);
  assert.equal(viewForSupplier(items, 's2').filter(i => matchesSearch(i, 'cable')).length, 0);
  assert.deepEqual(lotsForView(shown[0], 's2').map(l => l.supplierName), ['Beta Metals']);
});

const split = (line, from, to) => Object.fromEntries(orderItemLots(line, from, to).map(l => [l.supplierId ?? 'none', l.quantity]));
const s1 = (more) => ({ supplierId: 's1', supplierName: 'Alpha Trading', ...more });
const trade = (...components) => ({ productionType: 'TRADING', components });

scenario('order line mixed from stock and one supplier: the stock units are not the supplier\'s', () => {
  const mixed = trade(s1({ quantity: 6, receivedQty: 6 }), { source: 'STOCK', quantity: 4 });
  assert.deepEqual(split(mixed, 0, 10), { none: 4, s1: 6 });
  assert.deepEqual(split(mixed, 0, 3), { none: 3 });
  assert.deepEqual(split(mixed, 3, 7), { none: 4 });
  assert.deepEqual(split(mixed, 4, 10), { none: 6 });
  // the same line as a product stock row under each filter: the two views add up to the row
  const row = { quantityInStock: 10, quantityReserved: 10, supplierLots: orderItemLots(mixed, 0, 10, true) };
  assert.deepEqual(viewForSupplier([row], 's1').map(r => [r.quantityInStock, r.quantityReserved]), [[6, 6]]);
  assert.deepEqual(viewForSupplier([row], NO_SUPPLIER).map(r => [r.quantityInStock, r.quantityReserved]), [[4, 4]]);
});

scenario('order line: a supplier is never credited with more than arrived from it', () => {
  assert.deepEqual(split(trade(s1({ quantity: 6, receivedQty: 6 })), 0, 10), { none: 4, s1: 6 });
  assert.deepEqual(split(trade(s1({ quantity: 10, receivedQty: 3 })), 0, 5), { none: 2, s1: 3 });
  assert.deepEqual(split(trade(s1({ quantity: 6, receivedQty: 0, status: 'ORDERED' })), 0, 6), { none: 6 });
  assert.deepEqual(split(trade(s1({ quantity: 6, status: 'ORDERED' })), 0, 6), { none: 6 });
  assert.deepEqual(split(trade(s1({ quantity: 6 })), 0, 6), { none: 6 });
  assert.deepEqual(split(trade(s1({ quantity: 6, status: 'RECEIVED' })), 0, 6), { s1: 6 });
  assert.deepEqual(split(trade(s1({ quantity: 6, receivedQty: 0 }), { supplierId: 's2', receivedQty: 4 }), 0, 4), { s2: 4 });
  assert.deepEqual(split(trade(s1({ quantity: 6, receivedQty: 6, forStock: true })), 0, 6), { none: 6 });
});

scenario('order line: a name without a supplier id never names units taken from stock', () => {
  const line = trade({ source: 'STOCK', quantity: 2 }, { supplierName: 'Gamma Parts', quantity: 2, receivedQty: 2 });
  assert.deepEqual(orderItemLots(line, 0, 4), [{ supplierId: null, supplierName: '', quantity: 4, reserved: 0 }]);
});

scenario('one supplier\'s stock of a record; unknown (not the whole stock) when the record is missing', () => {
  assert.deepEqual(supplierStock(bolt, 's1'), { onHand: 6, reserved: 2 });
  assert.deepEqual(supplierStock(bolt, NO_SUPPLIER), { onHand: 0, reserved: 0 });
  assert.deepEqual(supplierStock(old, 's1'), { onHand: 0, reserved: 0 });
  assert.equal(supplierStock(undefined, 's1'), null);
});

scenario('order line: one supplier, two suppliers, none', () => {
  const one = { productionType: 'TRADING', components: [{ supplierId: 's1', supplierName: 'Alpha Trading', quantity: 8, receivedQty: 8 }] };
  assert.deepEqual(orderItemLots(one, 0, 8, true), [{ supplierId: 's1', supplierName: 'Alpha Trading', quantity: 8, reserved: 8 }]);
  const two = { productionType: 'TRADING', components: [{ supplierId: 's1', receivedQty: 3 }, { supplierId: 's2', receivedQty: 2 }] };
  assert.deepEqual(orderItemLots(two, 0, 6).map(l => [l.supplierId, l.quantity]), [['s1', 3], ['s2', 2], [null, 1]]);
  assert.deepEqual(orderItemLots(two, 2, 5).map(l => [l.supplierId, l.quantity]), [[null, 3]]);
  const made = { productionType: 'MANUFACTURING', components: [{ supplierId: 's1', quantity: 4 }] };
  assert.deepEqual(orderItemLots(made, 0, 4).map(l => l.supplierId), [null]);
  assert.deepEqual(orderItemLots(undefined, 0, 0), []);
});

scenario('point 1: formatted numbers and shown labels are found, in both languages', () => {
  assert.equal(matchesShown('1,250.50', [1250.5]), true);
  assert.equal(matchesShown('1250.5', [1250.5]), true);
  assert.equal(matchesShown('35.00', [35]), true);
  assert.equal(matchesShown('35.00 l.e.', [amountForms(35)]), true);
  assert.equal(matchesShown('35.00 ج.م.', [amountForms(35)]), true);
  assert.equal(matchesShown('1,250 pcs', [qtyForms(1250, 'pcs')]), true);
  for (const q of ['Trade Received', 'stocked', 'po linked', 'component', 'product']) assert.equal(matchesShown(q, Object.values(SHOWN_LABELS)), true, q);
  for (const pair of Object.values(SHOWN_LABELS)) assert.equal(matchesShown(pair[1], pair), true);
  assert.equal(matchesShown('', []), true);
  assert.equal(matchesShown('35.01', [35, amountForms(35)]), false);
  assert.deepEqual(numberForms(undefined), []);
});

scenario('point 2: the edit advice only for the same supplier', () => {
  const lines = [{ partNumber: 'AB-1 ', supplierId: 's1' }, { partNumber: 'OLD', supplierId: '' }];
  assert.equal(openingLineFor(lines, 'ab-1', 's1'), lines[0]);
  assert.equal(openingLineFor(lines, 'ab-1', 's2'), undefined);
  assert.equal(openingLineFor(lines, 'OLD', 's1'), undefined);
  assert.equal(openingLineFor(lines, 'ab-1', ''), undefined);
});

scenario('point 3: a name is isolated from the direction around it', () => {
  assert.equal(isolate('Delta Co.'), '\u2068Delta Co.\u2069');
});

const takenPart = { source: 'STOCK', quantity: 4, takenSupplierLots: [{ supplierId: 's2', supplierName: 'Beta Metals', quantity: 3 }] };

scenario('point 4: units taken from stock are named only by takenSupplierLots', () => {
  assert.deepEqual(split(trade(takenPart), 0, 4), { s2: 3, none: 1 });
  assert.deepEqual(split(trade({ source: 'STOCK', quantity: 4 }), 0, 4), { none: 4 });
  assert.deepEqual(partLots(takenPart).map(l => [l.supplierId, l.quantity]), [['s2', 3], [null, 1]]);
  assert.equal(partShare(takenPart, 's2', 4), 3);
  assert.equal(partShare(takenPart, 's1', 4), 0);
  assert.equal(partShare(takenPart, 's2', 2), 0);
  assert.equal(partShare(takenPart, NO_SUPPLIER, 2), 2);
  assert.deepEqual(split(trade(s1({ quantity: 6, receivedQty: 6 }), takenPart), 0, 10), { s1: 6, s2: 3, none: 1 });
  assert.equal(lineBelongsTo(trade(s1({ quantity: 6 })), 's1', 6), true);
  assert.equal(lineBelongsTo(trade(s1({ quantity: 6 })), 's1', 10), false);
  assert.equal(lineBelongsTo(trade(takenPart), 's2', 4), false);
});

const twoSuppliers = trade(s1({ quantity: 6, receivedQty: 6 }), { supplierId: 's2', supplierName: 'Beta Metals', quantity: 4, receivedQty: 4 });
const boughtAndTaken = trade(s1({ quantity: 6, receivedQty: 6 }), { source: 'STOCK', quantity: 4 });

scenario('point 5: a partly sent line of two suppliers does not say whose units are left', () => {
  assert.deepEqual(split(twoSuppliers, 0, 10), { s1: 6, s2: 4 });
  assert.deepEqual(split(twoSuppliers, 3, 10), { none: 7 });
  assert.deepEqual(split(twoSuppliers, 0, 3), { none: 3 });
  assert.deepEqual(split(trade(s1({ quantity: 10, receivedQty: 10 })), 3, 10), { s1: 7 });
});

scenario('point 6: manufactured = in hub + ready for intake, for every filter', () => {
  const view = (line, hub, mfd, f) => { const v = intakeView(line, hub, mfd, f); return [v.manufactured, v.inHub, v.ready]; };
  assert.deepEqual(view(twoSuppliers, 5, 10, NO_SUPPLIER), [10, 5, 5]);
  assert.deepEqual(view(twoSuppliers, 5, 10, 's1'), [0, 0, 0]);
  assert.deepEqual(view(twoSuppliers, 5, 10, 's2'), [0, 0, 0]);
  assert.deepEqual(view(twoSuppliers, 0, 10, 's1'), [6, 0, 6]);
  const partlySent = { ...twoSuppliers, dispatchedQty: 3 };
  for (const line of [twoSuppliers, boughtAndTaken, partlySent, trade(takenPart, s1({ quantity: 6, receivedQty: 2 }))]) {
    for (const hub of [0, 1, 4, 5, 6, 9]) for (const mfd of [hub + 1, 10]) {
      let total = 0;
      for (const f of ['', 's1', 's2', NO_SUPPLIER]) {
        const [m, h, r] = view(line, hub, mfd, f);
        assert.equal(m, h + r, `${hub}/${mfd}/${f}`);
        if (f) total += m; else assert.equal(m, mfd);
      }
      assert.equal(total, mfd);
    }
  }
});

scenario('point 7: no invented opening balance entry under a filter', () => {
  const logged = { logs: [{ message: 'Received 5' }] };
  assert.equal(showOpeningFallback(0, 5, logged, 's1'), false);
  assert.equal(showOpeningFallback(0, 5, {}, 's1'), true);
  assert.equal(showOpeningFallback(0, 5, logged, ''), true);
  assert.equal(showOpeningFallback(1, 5, {}, ''), false);
  assert.equal(showOpeningFallback(0, 0, {}, ''), false);
});

console.log(count + ' scenarios passed');
