# Contract (fixed; the server side is done separately)

## Data from the server
- stock record: `supplierLots?: {supplierId: string|null, supplierName: string, quantity: number, reserved: number}[]`
  absent = all stock has no recorded supplier. Read only.
- not-yet-arrived (incoming) entries and opening lines carry `supplierId` and `supplierName` (empty when unknown).
- opening balance add: send `supplierId` (required); edit may send a new `supplierId`. Manual add of a stock record
  with quantity > 0: send `supplierId` (required). Refusals arrive as `error` / `errorAr`: show them.
- supplier list: `dataService.getSuppliers()` -> `{id, name}[]`.

## Helper `utils/lotView.ts`
- `lotsOf(item)`: item.supplierLots, or one `{supplierId:null, supplierName:'', quantity: quantityInStock,
  reserved: quantityReserved||0}` when absent (empty array when stock is 0).
- `viewForSupplier(items, filter)`: filter '' = all items unchanged; a supplier id or NO_SUPPLIER = copies of only
  the items holding stock of it, with quantityInStock and quantityReserved set to that lot's quantity and reserved.
  Never changes the input.
- `matchesSearch(item, query)`: case-insensitive; true for an empty query; looks in sku, description, category,
  unit, location, poNumber, orderRef and every supplier name of the item.

## Outside this part (already there, do not write it)
`services/dataService` (methods as called now; they pass objects through), `contexts/LanguageContext`
(`useLanguage().language` is 'en' or 'ar'), `components/SortableTable` (props: columns {key,label,render,
sortValue?}, data, rowKey), `components/LanguageToggle`, `utils` (the imported names). `types.ts` is an extract:
edit only inside the markers.
