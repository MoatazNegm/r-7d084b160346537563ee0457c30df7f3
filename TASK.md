# Task: whose units are ordered, received and used (`utils/lotView.ts`)

`utils/lotView.ts` works, except for two things: it reads `takenSupplierLots` of a BOUGHT part wrongly, and it does not round.
Correct both. Change only `utils/lotView.ts` and `test/`. Keep every exported name and signature. CONTRACT.md is fixed.
Nothing here is about screens.

An order part may carry `takenSupplierLots?: {supplierId, supplierName, quantity}[]` (from the server, read only): units that
were taken from stock for this part, and from whom.

## 1. Bought parts and parts from stock
A part is BOUGHT when its `source` is not `'STOCK'` and it has a `supplierId` or has received units. Every other part is a part from
stock. A fully used part has `source` `'CONSUMED'` either way, so `source` alone does not tell the two apart. Its `status` does not
either: a fully used part from stock can still have `status` `'RESERVED'`. For a `'CONSUMED'` part only a `receivedQty` above 0 means
that it has received units.

For a bought part `takenSupplierLots` only says whose units were USED. Those units are part of the quantity bought, not in addition
to it. So:
- ordered and received units belong to the part's own supplier, in full, also after some or all were used (`partLots`, `partShare`,
  `partReceived`, `lineBelongsTo`). Without a `supplierId` they have no recorded supplier;
- used units (`partConsumed`) follow `takenSupplierLots` only. Used units that it does not name, or all of them when there is no such
  list, have no recorded supplier. Never take the part's own supplier for them (never guess). If the list holds more than the used
  units: one supplier in it = theirs, several = no recorded supplier;
- `orderItemLots` and `intakeView`: a bought part supplies the units that have arrived, under its own supplier. Never add taken units.
  A part that was only ordered (nothing arrived, not from stock) supplies nothing to a line yet, as now;
- `partInView`: true for its own supplier, and for every filter that has some of its used units.

For a part from stock nothing changes: all its units follow `takenSupplierLots`, the rest has no recorded supplier.

A part of 10 ordered from Alpha, all 10 received (`partShare`, `partReceived`, `partConsumed`, `partLots`):

| | 3 used, Alpha's | 3 used, Beta's older stock | 10 used, Alpha's | 10 used, Beta's |
|---|---|---|---|---|
| ordered and received, filter Alpha | 10 and 10 | 10 and 10 | 10 and 10 | 10 and 10 |
| ordered and received, filter Beta | 0 | 0 | 0 | 0 |
| used, filter Alpha | 3 | 0 | 10 | 0 |
| used, filter Beta | 0 | 3 | 0 | 10 |
| supplier of the ordered units (`partLots`) | Alpha | Alpha | Alpha | Alpha |
| in Alpha's history (`partInView`) | yes | yes | yes | yes |

The same part with no `takenSupplierLots`, 4 used: ordered and received Alpha 10; used: Alpha 0, no recorded supplier 4.
A trading line with 2 units arrived from Alpha and 4 from Beta, all 6 delivered (both parts CONSUMED): still Alpha 2, Beta 4.

## 2. Decimal quantities
Round every sum and every remainder to 3 decimals before you compare it or return it. `round3` in the file does that and never gives
-0. This holds for the whole file: lots, views, shares, ranges, the three intake figures. No entry of 0, -0 or 1e-16 comes out;
`lotsForView` gives rounded lots and leaves out a lot whose quantity and reserved are both 0 after rounding.
- Trading line of 2.2 from Alpha and 1.1 from Delta, 3.3 arrived: 2.2 and 1.1, nothing without a recorded supplier.
- Bought part, 3.3 used, `takenSupplierLots` 2.2 Alpha and 1.1 Beta: used 2.2 and 1.1.
- 0.1 and 0.7 of two suppliers: exactly these two entries. A line of 0.8, units 0.1 to 0.8: one entry of 0.7.

## What must stay
All 18 scenarios in `test/lotView.test.mjs`. For any part and any number of units the figures of all filters add up to the figure
without a filter. No input is changed. Missing or odd fields never crash.

## Success
`node test/lotView.test.mjs` (node 24) passes with new scenarios for: the table; no list, and a list that is too short; the delivered
trading line; a fully used part from stock; each of the three decimal cases.
