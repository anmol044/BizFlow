import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Barcode,
  History,
  PackagePlus,
  Pencil,
  Plus,
  Scale,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import {
  adjustProduct,
  errorMessage,
  listMovements,
  listProducts,
  searchCatalog,
  stockIn,
  updateProduct,
  type BaseUnit,
  type CatalogProduct,
  type CatalogVariant,
  type ItemType,
  type Role,
  type StoreProduct,
} from "./api";
import {
  computeGstPreview,
  formatGstRate,
  formatInrString,
  formatQty,
} from "./gst";

const GST_SLABS = ["0", "5", "18", "40"] as const;

type FilterChip = "ALL" | "PACKAGED" | "LOOSE" | "LOW";
type DrawerTab = "CATALOG" | "LOOSE" | "NEW_PACKAGED";

function GstPreviewBox({
  sellingPrice,
  gstRatePct,
  priceIsTaxInclusive,
}: {
  sellingPrice: string;
  gstRatePct: string;
  priceIsTaxInclusive: boolean;
}) {
  const preview = computeGstPreview(
    sellingPrice,
    gstRatePct,
    priceIsTaxInclusive,
  );
  if (!preview) return null;
  return (
    <div className="gst-preview" aria-live="polite">
      {preview.inclusive ? (
        <span>
          Base <strong>{preview.base}</strong> · Incl.{" "}
          <strong>{preview.tax}</strong> GST (CGST {preview.cgst} + SGST{" "}
          {preview.sgst})
        </span>
      ) : (
        <span>
          Adds <strong>{preview.tax}</strong> GST (CGST {preview.cgst} + SGST{" "}
          {preview.sgst}) · Final <strong>{preview.final}</strong>
        </span>
      )}
    </div>
  );
}

function GstRateField({
  value,
  onChange,
}: {
  value: string;
  onChange: (next: string) => void;
}) {
  return (
    <div className="field field-full">
      <span>GST %</span>
      <div className="gst-row">
        <div className="chip-group" role="group" aria-label="Quick GST rates">
          {GST_SLABS.map((slab) => (
            <button
              key={slab}
              type="button"
              className={`chip ${value === slab ? "chip-active" : ""}`}
              onClick={() => onChange(slab)}
            >
              {slab}%
            </button>
          ))}
        </div>
        <input
          type="text"
          inputMode="decimal"
          aria-label="Custom GST percent"
          className="gst-custom"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="0"
        />
      </div>
    </div>
  );
}

function productStatus(p: StoreProduct) {
  if (!p.isActive) return { label: "Inactive", cls: "status-muted" };
  const qty = Number(p.currentQty);
  if (qty <= 0) return { label: "Out of stock", cls: "Credit" };
  if (p.isLowStock) return { label: "Low stock", cls: "Pending" };
  return { label: "In stock", cls: "Paid" };
}

function AddStockDrawer({
  businessId,
  initialLooseProduct,
  initialCatalogVariantId,
  onClose,
  onSaved,
}: {
  businessId: string;
  initialLooseProduct?: StoreProduct | null;
  initialCatalogVariantId?: string | null;
  onClose: () => void;
  onSaved: (message: string) => Promise<void>;
}) {
  const [tab, setTab] = useState<DrawerTab>(
    initialLooseProduct ? "LOOSE" : "CATALOG",
  );
  const [searchText, setSearchText] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [scanMessage, setScanMessage] = useState("");
  const [selectedProduct, setSelectedProduct] = useState<CatalogProduct | null>(
    null,
  );
  const [selectedVariant, setSelectedVariant] = useState<CatalogVariant | null>(
    null,
  );

  // Common form state
  const [qty, setQty] = useState("");
  const [mrp, setMrp] = useState("");
  const [sellingPrice, setSellingPrice] = useState("");
  const [purchasePrice, setPurchasePrice] = useState("");
  const [purchaseInclusive, setPurchaseInclusive] = useState(false);
  const [gstRatePct, setGstRatePct] = useState(
    initialLooseProduct ? initialLooseProduct.gstRatePct : "5",
  );
  const [priceInclusive, setPriceInclusive] = useState(true);
  const [lowStockThreshold, setLowStockThreshold] = useState("");
  const [trackExpiry, setTrackExpiry] = useState(false);
  const [expiryDate, setExpiryDate] = useState("");
  const [note, setNote] = useState("");

  // Loose fields
  const looseProductId = initialLooseProduct?.id;
  const [looseName, setLooseName] = useState(initialLooseProduct?.name ?? "");
  const [looseBrand, setLooseBrand] = useState(
    initialLooseProduct?.brand ?? "",
  );
  const [looseUnit, setLooseUnit] = useState<BaseUnit>(
    initialLooseProduct?.baseUnit ?? "kg",
  );

  // New packaged fields
  const [newBrand, setNewBrand] = useState("");
  const [newName, setNewName] = useState("");
  const [newPackLabel, setNewPackLabel] = useState("");
  const [newBarcode, setNewBarcode] = useState("");
  const [newCategory, setNewCategory] = useState("");
  const [newBaseUnit, setNewBaseUnit] = useState<BaseUnit>("pcs");

  const [formError, setFormError] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQ(searchText.trim()), 200);
    return () => clearTimeout(timer);
  }, [searchText]);

  const catalogQuery = useQuery({
    queryKey: ["catalog-search", debouncedQ],
    queryFn: () => searchCatalog({ q: debouncedQ || undefined }),
    enabled: tab === "CATALOG",
  });

  const loosePresetsQuery = useQuery({
    queryKey: ["catalog-loose-presets"],
    queryFn: () => searchCatalog({ looseOnly: true }),
    enabled: tab === "LOOSE",
  });

  const existingProductsQuery = useQuery({
    queryKey: ["store-products-by-variant", businessId],
    queryFn: () => listProducts(businessId, { includeInactive: true }),
    enabled: Boolean(initialCatalogVariantId),
  });

  useEffect(() => {
    if (!initialCatalogVariantId || !existingProductsQuery.data) return;
    const match = existingProductsQuery.data.find(
      (p) => p.catalogVariantId === initialCatalogVariantId,
    );
    if (!match) return;
    setSelectedProduct({
      id: match.id,
      brand: match.brand ?? "",
      name: match.name,
      category: match.category ?? "",
      isLoosePreset: match.itemType === "LOOSE",
      defaultGstRatePct: match.gstRatePct,
      hsnCode: match.hsnCode,
      variants: [
        {
          id: initialCatalogVariantId,
          packLabel: match.packLabel ?? "",
          unit: "pcs",
          barcode: match.barcode,
          referenceMrp: match.mrp,
        },
      ],
    });
    setSelectedVariant({
      id: initialCatalogVariantId,
      packLabel: match.packLabel ?? "",
      unit: "pcs",
      barcode: match.barcode,
      referenceMrp: match.mrp,
    });
    setMrp(match.mrp ?? "");
    setSellingPrice(match.sellingPrice);
    setPurchasePrice(match.lastPurchasePrice ?? "");
    setPurchaseInclusive(Boolean(match.purchasePriceIsTaxInclusive));
    setGstRatePct(match.gstRatePct);
    setPriceInclusive(match.priceIsTaxInclusive);
    setLowStockThreshold(match.lowStockThreshold ?? "");
    setTrackExpiry(match.trackExpiry);
  }, [initialCatalogVariantId, existingProductsQuery.data]);

  function applyVariant(product: CatalogProduct, variant: CatalogVariant) {
    setSelectedProduct(product);
    setSelectedVariant(variant);
    setScanMessage("");
    setFormError("");
    setMrp(variant.referenceMrp ?? "");
    setSellingPrice(variant.referenceMrp ?? "");
    setGstRatePct(product.defaultGstRatePct);
    setPriceInclusive(true);
    setPurchaseInclusive(false);
    setPurchasePrice("");
  }

  function openNewPackagedWithPrefill(prefill: string) {
    setTab("NEW_PACKAGED");
    setFormError("");
    setScanMessage("");
    if (/^\d{8,14}$/.test(prefill)) {
      setNewBarcode(prefill);
    } else if (prefill) {
      setNewName(prefill);
    }
    setGstRatePct("5");
    setPriceInclusive(true);
    setPurchaseInclusive(false);
  }

  async function handleSearchSubmit(e: FormEvent) {
    e.preventDefault();
    const raw = searchText.trim();
    if (!raw) return;
    setScanMessage("");
    setFormError("");
    if (/^\d{6,14}$/.test(raw)) {
      try {
        const result = await searchCatalog({ barcode: raw });
        if (result.barcodeMatch && result.barcodeMatch.variants[0]) {
          applyVariant(result.barcodeMatch, result.barcodeMatch.variants[0]);
          setScanMessage(`Barcode matched: ${result.barcodeMatch.brand} ${result.barcodeMatch.name} (${result.barcodeMatch.variants[0].packLabel})`);
        } else {
          setScanMessage(`No catalog item found for barcode ${raw}. Add it as a new store product.`);
          openNewPackagedWithPrefill(raw);
        }
      } catch (err) {
        setFormError(errorMessage(err));
      }
      return;
    }
    setDebouncedQ(raw);
  }

  const mutation = useMutation({
    mutationFn: () => {
      if (tab === "CATALOG") {
        if (!selectedVariant) throw new Error("Choose a product and pack size first.");
        return stockIn(businessId, {
          mode: "CATALOG",
          catalogVariantId: selectedVariant.id,
          qty: qty.trim(),
          sellingPrice: sellingPrice.trim(),
          mrp: mrp.trim() || null,
          lastPurchasePrice: purchasePrice.trim() || null,
          purchasePriceIsTaxInclusive: purchaseInclusive,
          gstRatePct: gstRatePct.trim() || "0",
          priceIsTaxInclusive: priceInclusive,
          lowStockThreshold: lowStockThreshold.trim() || null,
          trackExpiry,
          expiryDate: trackExpiry && expiryDate ? expiryDate : null,
          note: note.trim() || null,
        });
      }
      if (tab === "LOOSE") {
        return stockIn(businessId, {
          mode: "LOOSE",
          storeProductId: looseProductId,
          name: looseProductId ? undefined : looseName.trim(),
          brand: looseBrand.trim() || null,
          baseUnit: looseUnit,
          qty: qty.trim(),
          sellingPrice: sellingPrice.trim(),
          lastPurchasePrice: purchasePrice.trim() || null,
          purchasePriceIsTaxInclusive: purchaseInclusive,
          gstRatePct: gstRatePct.trim() || "0",
          priceIsTaxInclusive: priceInclusive,
          lowStockThreshold: lowStockThreshold.trim() || null,
          trackExpiry,
          expiryDate: trackExpiry && expiryDate ? expiryDate : null,
          note: note.trim() || null,
        });
      }
      return stockIn(businessId, {
        mode: "NEW_PACKAGED",
        brand: newBrand.trim(),
        name: newName.trim(),
        packLabel: newPackLabel.trim(),
        barcode: newBarcode.trim() || null,
        category: newCategory.trim() || null,
        baseUnit: newBaseUnit,
        qty: qty.trim(),
        mrp: mrp.trim() || null,
        sellingPrice: sellingPrice.trim(),
        lastPurchasePrice: purchasePrice.trim() || null,
        purchasePriceIsTaxInclusive: purchaseInclusive,
        gstRatePct: gstRatePct.trim() || "0",
        priceIsTaxInclusive: priceInclusive,
        lowStockThreshold: lowStockThreshold.trim() || null,
        trackExpiry,
        expiryDate: trackExpiry && expiryDate ? expiryDate : null,
        note: note.trim() || null,
      });
    },
    onSuccess: async (res) => {
      const label = res.product.brand
        ? `${res.product.brand} ${res.product.name}`
        : res.product.name;
      await onSaved(
        res.created
          ? `Added ${label} (${formatQty(res.product.currentQty, res.product.baseUnit)}).`
          : `Updated stock for ${label}. New qty: ${formatQty(res.product.currentQty, res.product.baseUnit)}.`,
      );
      onClose();
    },
    onError: (err) => setFormError(errorMessage(err)),
  });

  function handleSave(e: FormEvent) {
    e.preventDefault();
    setFormError("");
    if (!qty.trim() || Number(qty) <= 0) {
      return setFormError("Enter a quantity greater than 0.");
    }
    if (!sellingPrice.trim()) {
      return setFormError("Enter a selling price.");
    }
    mutation.mutate();
  }

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <section
        className="modal-card modal-wide"
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-stock-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="row mb-3">
          <div>
            <h2 id="add-stock-title">Add Stock</h2>
            <small>Scan a barcode, search the catalog, add loose staples, or create a store-only item.</small>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            aria-label="Close Add Stock"
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>

        <form className="search-bar mb-3" onSubmit={handleSearchSubmit}>
          <Barcode size={18} aria-hidden />
          <input
            type="search"
            aria-label="Search catalog or scan barcode"
            placeholder="Scan barcode + Enter, or search brand / product…"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            autoFocus={!initialLooseProduct && !initialCatalogVariantId}
          />
          <button className="btn btn-secondary btn-sm" type="submit">
            Lookup
          </button>
        </form>

        <div className="tab-row mb-3" role="tablist" aria-label="Add stock mode">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "CATALOG"}
            className={`chip ${tab === "CATALOG" ? "chip-active" : ""}`}
            onClick={() => {
              setTab("CATALOG");
              setFormError("");
            }}
          >
            <PackagePlus size={14} aria-hidden /> Universal Catalog
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "LOOSE"}
            className={`chip ${tab === "LOOSE" ? "chip-active" : ""}`}
            onClick={() => {
              setTab("LOOSE");
              setGstRatePct(initialLooseProduct?.gstRatePct ?? "0");
              setFormError("");
            }}
          >
            <Scale size={14} aria-hidden /> Loose Item
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "NEW_PACKAGED"}
            className={`chip ${tab === "NEW_PACKAGED" ? "chip-active" : ""}`}
            onClick={() => openNewPackagedWithPrefill(searchText.trim())}
          >
            <Plus size={14} aria-hidden /> + Add new product
          </button>
        </div>

        {scanMessage && (
          <p className="alert alert-ok mb-3" role="status">
            {scanMessage}
          </p>
        )}

        {tab === "CATALOG" && !selectedVariant && (
          <div className="catalog-results">
            {catalogQuery.isLoading ? (
              <p>Searching catalog…</p>
            ) : catalogQuery.isError ? (
              <p className="alert alert-error">Could not load catalog.</p>
            ) : !catalogQuery.data?.items.length ? (
              <div className="empty-box">
                <p>No catalog match for “{debouncedQ}”.</p>
                <button
                  type="button"
                  className="btn btn-primary btn-sm mt-2"
                  onClick={() => openNewPackagedWithPrefill(debouncedQ)}
                >
                  + Add new product
                </button>
              </div>
            ) : (
              catalogQuery.data.items.map((product) => (
                <article
                  key={product.id}
                  className={`catalog-item ${selectedProduct?.id === product.id ? "catalog-item-active" : ""}`}
                >
                  <div className="row">
                    <div>
                      <strong>
                        {product.brand} — {product.name}
                      </strong>
                      <div className="meta-line">
                        {product.category} · GST {formatGstRate(product.defaultGstRatePct)}
                        {product.isLoosePreset ? " · Loose preset" : ""}
                      </div>
                    </div>
                  </div>
                  <div className="variant-pills">
                    {product.variants.map((variant) => (
                      <button
                        key={variant.id}
                        type="button"
                        className="chip"
                        onClick={() => applyVariant(product, variant)}
                      >
                        {variant.packLabel}
                        {variant.referenceMrp ? ` · ${formatInrString(variant.referenceMrp)}` : ""}
                      </button>
                    ))}
                  </div>
                </article>
              ))
            )}
            <div className="mt-3">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => openNewPackagedWithPrefill(searchText.trim())}
              >
                Can’t find it? + Add new product
              </button>
            </div>
          </div>
        )}

        {tab === "LOOSE" && !looseProductId && loosePresetsQuery.data?.items.length ? (
          <div className="preset-strip mb-3">
            <small>Quick presets:</small>
            <div className="chip-group">
              {loosePresetsQuery.data.items.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className={`chip ${looseName === preset.name ? "chip-active" : ""}`}
                  onClick={() => {
                    setLooseName(preset.name);
                    setLooseBrand("");
                    setLooseUnit(
                      preset.variants[0]?.unit === "L" ||
                        (!preset.variants.length &&
                          /\boil\b|\bmilk\b|\bliquid\b/i.test(preset.name))
                        ? "L"
                        : preset.variants[0]?.unit === "pcs"
                          ? "pcs"
                          : "kg",
                    );
                    setGstRatePct(preset.defaultGstRatePct);
                    setSellingPrice(preset.variants[0]?.referenceMrp ?? "");
                  }}
                >
                  {preset.name}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {(tab !== "CATALOG" || selectedVariant) && (
          <form className="inv-form" onSubmit={handleSave}>
            {tab === "CATALOG" && selectedProduct && selectedVariant && (
              <div className="selected-banner field-full">
                <div>
                  <strong>
                    {selectedProduct.brand} {selectedProduct.name} · {selectedVariant.packLabel}
                  </strong>
                  <div className="meta-line">
                    {selectedVariant.barcode ? `Barcode ${selectedVariant.barcode} · ` : ""}
                    Universal Catalog Item
                  </div>
                </div>
                {!initialCatalogVariantId && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setSelectedVariant(null)}
                  >
                    Change
                  </button>
                )}
              </div>
            )}

            {tab === "LOOSE" && (
              <>
                <label className="field">
                  <span>Item name</span>
                  <input
                    required
                    readOnly={Boolean(looseProductId)}
                    value={looseName}
                    onChange={(e) => setLooseName(e.target.value)}
                    placeholder="Toor Dal"
                  />
                </label>
                <label className="field">
                  <span>Brand / Grade (optional)</span>
                  <input
                    value={looseBrand}
                    onChange={(e) => setLooseBrand(e.target.value)}
                    placeholder="Unpolished / Premium"
                  />
                </label>
                <label className="field">
                  <span>Unit</span>
                  <select
                    aria-label="Loose item unit"
                    value={looseUnit}
                    disabled={Boolean(looseProductId)}
                    onChange={(e) => setLooseUnit(e.target.value as BaseUnit)}
                  >
                    <option value="kg">kg</option>
                    <option value="L">L</option>
                    <option value="pcs">pcs</option>
                  </select>
                </label>
              </>
            )}

            {tab === "NEW_PACKAGED" && (
              <>
                <label className="field">
                  <span>Brand name</span>
                  <input
                    required
                    value={newBrand}
                    onChange={(e) => setNewBrand(e.target.value)}
                    placeholder="Local Brand"
                  />
                </label>
                <label className="field">
                  <span>Product name</span>
                  <input
                    required
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="Masala Khakhra"
                  />
                </label>
                <label className="field">
                  <span>Pack size / label</span>
                  <input
                    required
                    value={newPackLabel}
                    onChange={(e) => setNewPackLabel(e.target.value)}
                    placeholder="200 g"
                  />
                </label>
                <label className="field">
                  <span>Barcode (optional)</span>
                  <input
                    value={newBarcode}
                    onChange={(e) => setNewBarcode(e.target.value)}
                    placeholder="890..."
                  />
                </label>
                <label className="field">
                  <span>Category (optional)</span>
                  <input
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value)}
                    placeholder="Snacks"
                  />
                </label>
                <label className="field">
                  <span>Stock unit</span>
                  <select
                    aria-label="Stock unit"
                    value={newBaseUnit}
                    onChange={(e) => setNewBaseUnit(e.target.value as BaseUnit)}
                  >
                    <option value="pcs">pcs</option>
                    <option value="kg">kg</option>
                    <option value="L">L</option>
                  </select>
                </label>
              </>
            )}

            <label className="field">
              <span>{tab === "LOOSE" ? `Qty added (${looseUnit})` : "Qty added"}</span>
              <input
                required
                type="text"
                inputMode="decimal"
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                placeholder={tab === "LOOSE" ? "25.5" : "10"}
              />
            </label>

            {tab !== "LOOSE" && (
              <label className="field">
                <span>MRP (optional)</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={mrp}
                  onChange={(e) => setMrp(e.target.value)}
                  placeholder="100.00"
                />
              </label>
            )}

            <label className="field">
              <span>
                {tab === "LOOSE" ? `Selling price / ${looseUnit}` : "Selling price (₹)"}
              </span>
              <input
                required
                type="text"
                inputMode="decimal"
                value={sellingPrice}
                onChange={(e) => setSellingPrice(e.target.value)}
                placeholder="100.00"
              />
            </label>

            <label className="field">
              <span>
                {tab === "LOOSE"
                  ? `Purchase price / ${looseUnit} (optional)`
                  : "Purchase price (optional)"}
              </span>
              <input
                type="text"
                inputMode="decimal"
                value={purchasePrice}
                onChange={(e) => setPurchasePrice(e.target.value)}
                placeholder="85.00"
              />
            </label>

            <div className="field">
              <span>Purchase price tax mode</span>
              <div className="chip-group">
                <button
                  type="button"
                  className={`chip ${!purchaseInclusive ? "chip-active" : ""}`}
                  onClick={() => setPurchaseInclusive(false)}
                >
                  Excl. GST
                </button>
                <button
                  type="button"
                  className={`chip ${purchaseInclusive ? "chip-active" : ""}`}
                  onClick={() => setPurchaseInclusive(true)}
                >
                  Incl. GST
                </button>
              </div>
            </div>

            <GstRateField value={gstRatePct} onChange={setGstRatePct} />

            <label className="toggle-row field-full">
              <input
                type="checkbox"
                checked={priceInclusive}
                onChange={(e) => setPriceInclusive(e.target.checked)}
              />
              <span>Selling price includes GST (recommended for MRP / retail)</span>
            </label>

            <div className="field-full">
              <GstPreviewBox
                sellingPrice={sellingPrice}
                gstRatePct={gstRatePct}
                priceIsTaxInclusive={priceInclusive}
              />
            </div>

            <label className="field">
              <span>Low-stock alert (optional)</span>
              <input
                type="text"
                inputMode="decimal"
                value={lowStockThreshold}
                onChange={(e) => setLowStockThreshold(e.target.value)}
                placeholder="5"
              />
            </label>

            <label className="toggle-row">
              <input
                type="checkbox"
                checked={trackExpiry}
                onChange={(e) => setTrackExpiry(e.target.checked)}
              />
              <span>Track expiry?</span>
            </label>

            {trackExpiry && (
              <label className="field">
                <span>Expiry date (optional)</span>
                <input
                  type="date"
                  value={expiryDate}
                  onChange={(e) => setExpiryDate(e.target.value)}
                />
              </label>
            )}

            <label className="field field-full">
              <span>Note (optional)</span>
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Supplier bill # or batch note"
              />
            </label>

            {formError && (
              <p className="alert alert-error field-full" role="alert">
                {formError}
              </p>
            )}

            <div className="field-full modal-actions">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={onClose}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={mutation.isPending}
              >
                {mutation.isPending ? "Saving…" : "Save stock entry"}
              </button>
            </div>
          </form>
        )}
      </section>
    </div>
  );
}

function EditProductModal({
  businessId,
  product,
  onClose,
  onSaved,
}: {
  businessId: string;
  product: StoreProduct;
  onClose: () => void;
  onSaved: (message: string) => Promise<void>;
}) {
  const [name, setName] = useState(product.name);
  const [brand, setBrand] = useState(product.brand ?? "");
  const [packLabel, setPackLabel] = useState(product.packLabel ?? "");
  const [category, setCategory] = useState(product.category ?? "");
  const [barcode, setBarcode] = useState(product.barcode ?? "");
  const [mrp, setMrp] = useState(product.mrp ?? "");
  const [sellingPrice, setSellingPrice] = useState(product.sellingPrice);
  const [purchasePrice, setPurchasePrice] = useState(
    product.lastPurchasePrice ?? "",
  );
  const [purchaseInclusive, setPurchaseInclusive] = useState(
    Boolean(product.purchasePriceIsTaxInclusive),
  );
  const [gstRatePct, setGstRatePct] = useState(product.gstRatePct);
  const [priceInclusive, setPriceInclusive] = useState(
    product.priceIsTaxInclusive,
  );
  const [lowStockThreshold, setLowStockThreshold] = useState(
    product.lowStockThreshold ?? "",
  );
  const [trackExpiry, setTrackExpiry] = useState(product.trackExpiry);
  const [isActive, setIsActive] = useState(product.isActive);
  const [error, setError] = useState("");

  const mutation = useMutation({
    mutationFn: () =>
      updateProduct(businessId, product.id, {
        name: name.trim(),
        brand: brand.trim() || null,
        packLabel: packLabel.trim() || null,
        category: category.trim() || null,
        barcode: barcode.trim() || null,
        mrp: mrp.trim() || null,
        sellingPrice: sellingPrice.trim(),
        lastPurchasePrice: purchasePrice.trim() || null,
        purchasePriceIsTaxInclusive: purchaseInclusive,
        gstRatePct: gstRatePct.trim() || "0",
        priceIsTaxInclusive: priceInclusive,
        lowStockThreshold: lowStockThreshold.trim() || null,
        trackExpiry,
        isActive,
      }),
    onSuccess: async () => {
      await onSaved(`Updated ${name.trim()}.`);
      onClose();
    },
    onError: (err) => setError(errorMessage(err)),
  });

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <section
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="edit-product-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="row mb-3">
          <h2 id="edit-product-title">Edit Product</h2>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <small className="block mb-3">
          Current stock is {formatQty(product.currentQty, product.baseUnit)}. Use + Stock or Adjust to change quantity.
        </small>
        <form
          className="inv-form"
          onSubmit={(e) => {
            e.preventDefault();
            setError("");
            mutation.mutate();
          }}
        >
          <label className="field">
            <span>Brand</span>
            <input value={brand} onChange={(e) => setBrand(e.target.value)} />
          </label>
          <label className="field">
            <span>Product name</span>
            <input required value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="field">
            <span>Pack label</span>
            <input value={packLabel} onChange={(e) => setPackLabel(e.target.value)} />
          </label>
          <label className="field">
            <span>Category</span>
            <input value={category} onChange={(e) => setCategory(e.target.value)} />
          </label>
          <label className="field">
            <span>Barcode</span>
            <input value={barcode} onChange={(e) => setBarcode(e.target.value)} />
          </label>
          <label className="field">
            <span>MRP (optional)</span>
            <input
              type="text"
              inputMode="decimal"
              value={mrp}
              onChange={(e) => setMrp(e.target.value)}
            />
          </label>
          <label className="field">
            <span>Selling price (₹)</span>
            <input
              required
              type="text"
              inputMode="decimal"
              value={sellingPrice}
              onChange={(e) => setSellingPrice(e.target.value)}
            />
          </label>
          <label className="field">
            <span>Purchase price (optional)</span>
            <input
              type="text"
              inputMode="decimal"
              value={purchasePrice}
              onChange={(e) => setPurchasePrice(e.target.value)}
            />
          </label>
          <div className="field field-full">
            <span>Purchase price tax mode</span>
            <div className="chip-group">
              <button
                type="button"
                className={`chip ${!purchaseInclusive ? "chip-active" : ""}`}
                onClick={() => setPurchaseInclusive(false)}
              >
                Excl. GST
              </button>
              <button
                type="button"
                className={`chip ${purchaseInclusive ? "chip-active" : ""}`}
                onClick={() => setPurchaseInclusive(true)}
              >
                Incl. GST
              </button>
            </div>
          </div>
          <GstRateField value={gstRatePct} onChange={setGstRatePct} />
          <label className="toggle-row field-full">
            <input
              type="checkbox"
              checked={priceInclusive}
              onChange={(e) => setPriceInclusive(e.target.checked)}
            />
            <span>Selling price includes GST</span>
          </label>
          <div className="field-full">
            <GstPreviewBox
              sellingPrice={sellingPrice}
              gstRatePct={gstRatePct}
              priceIsTaxInclusive={priceInclusive}
            />
          </div>
          <label className="field">
            <span>Low-stock alert</span>
            <input
              type="text"
              inputMode="decimal"
              value={lowStockThreshold}
              onChange={(e) => setLowStockThreshold(e.target.value)}
            />
          </label>
          <label className="toggle-row">
            <input
              type="checkbox"
              checked={trackExpiry}
              onChange={(e) => setTrackExpiry(e.target.checked)}
            />
            <span>Track expiry?</span>
          </label>
          <label className="toggle-row field-full">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
            />
            <span>Active (visible in store stock list)</span>
          </label>
          {error && (
            <p className="alert alert-error field-full" role="alert">
              {error}
            </p>
          )}
          <div className="field-full modal-actions">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={mutation.isPending}
            >
              {mutation.isPending ? "Saving…" : "Save changes"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}

function AdjustModal({
  businessId,
  product,
  onClose,
  onSaved,
}: {
  businessId: string;
  product: StoreProduct;
  onClose: () => void;
  onSaved: (message: string) => Promise<void>;
}) {
  const [reason, setReason] = useState<"ADJUSTMENT" | "DAMAGE">("ADJUSTMENT");
  const [deltaQty, setDeltaQty] = useState("");
  const [note, setNote] = useState("");
  const [allowNegative, setAllowNegative] = useState(false);
  const [error, setError] = useState("");

  const mutation = useMutation({
    mutationFn: () =>
      adjustProduct(businessId, product.id, {
        reason,
        deltaQty: deltaQty.trim(),
        note: note.trim(),
        allowNegative,
      }),
    onSuccess: async (res) => {
      await onSaved(
        `Adjusted ${res.product.name}. New qty: ${formatQty(res.product.currentQty, res.product.baseUnit)}.`,
      );
      onClose();
    },
    onError: (err) => setError(errorMessage(err)),
  });

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <section
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="adjust-stock-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="row mb-3">
          <h2 id="adjust-stock-title">Adjust Stock</h2>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <p className="mb-3">
          <strong>{product.name}</strong> · Current:{" "}
          {formatQty(product.currentQty, product.baseUnit)}
        </p>
        <form
          className="auth-form"
          onSubmit={(e) => {
            e.preventDefault();
            setError("");
            mutation.mutate();
          }}
        >
          <label className="field">
            <span>Reason</span>
            <select
              value={reason}
              onChange={(e) =>
                setReason(e.target.value as "ADJUSTMENT" | "DAMAGE")
              }
            >
              <option value="ADJUSTMENT">Stock adjustment / count correction</option>
              <option value="DAMAGE">Damage / spoilage / wastage</option>
            </select>
          </label>
          <label className="field">
            <span>Quantity change (use minus sign to reduce, e.g. -2 or -0.5)</span>
            <input
              required
              type="text"
              inputMode="decimal"
              value={deltaQty}
              onChange={(e) => setDeltaQty(e.target.value)}
              placeholder="-1"
            />
          </label>
          <label className="field">
            <span>Note (required)</span>
            <input
              required
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Damaged pack during unloading"
            />
          </label>
          <label className="toggle-row">
            <input
              type="checkbox"
              checked={allowNegative}
              onChange={(e) => setAllowNegative(e.target.checked)}
            />
            <span>Allow negative stock</span>
          </label>
          {error && (
            <p className="alert alert-error" role="alert">
              {error}
            </p>
          )}
          <div className="modal-actions">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={mutation.isPending}
            >
              {mutation.isPending ? "Saving…" : "Apply adjustment"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}

function MovementsModal({
  businessId,
  product,
  onClose,
}: {
  businessId: string;
  product: StoreProduct;
  onClose: () => void;
}) {
  const { data, isLoading, isError } = useQuery({
    queryKey: ["movements", businessId, product.id],
    queryFn: () => listMovements(businessId, product.id),
  });

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <section
        className="modal-card modal-wide"
        role="dialog"
        aria-modal="true"
        aria-labelledby="history-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="row mb-3">
          <div>
            <h2 id="history-title">Stock History</h2>
            <small>
              {product.brand ? `${product.brand} ` : ""}
              {product.name} ({product.packLabel ?? product.baseUnit})
            </small>
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        {isLoading ? (
          <p>Loading history…</p>
        ) : isError ? (
          <p className="alert alert-error">Could not load movement history.</p>
        ) : !data?.length ? (
          <p>No stock movements yet.</p>
        ) : (
          <div className="overflow-auto" tabIndex={0}>
            <table aria-label="Stock movement history">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Reason</th>
                  <th>Qty Change</th>
                  <th>Unit Cost</th>
                  <th>Expiry</th>
                  <th>By</th>
                  <th>Note</th>
                </tr>
              </thead>
              <tbody>
                {data.map((m) => (
                  <tr key={m.id}>
                    <td>{new Date(m.createdAt).toLocaleString("en-IN")}</td>
                    <td>
                      <span className={m.reason === "DAMAGE" ? "Credit" : m.reason === "STOCK_IN" ? "Paid" : "Pending"}>
                        {m.reason}
                      </span>
                    </td>
                    <td>
                      {!m.deltaQty.startsWith("-") ? "+" : ""}
                      {formatQty(m.deltaQty, product.baseUnit)}
                    </td>
                    <td>
                      {m.unitCost
                        ? `${formatInrString(m.unitCost)} ${m.costIsTaxInclusive ? "(Incl.)" : "(Excl.)"}`
                        : "—"}
                    </td>
                    <td>
                      {m.expiryDate
                        ? new Date(m.expiryDate).toLocaleDateString("en-IN")
                        : "—"}
                    </td>
                    <td>{m.createdBy.name}</td>
                    <td>{m.note ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

export default function Inventory({
  businessId,
  businessName,
  role,
}: {
  businessId: string;
  businessName: string;
  role: Role;
}) {
  const isStaff = role === "EMPLOYEE";
  const queryClient = useQueryClient();
  const [searchText, setSearchText] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [filter, setFilter] = useState<FilterChip>("ALL");
  const [includeInactive, setIncludeInactive] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerLoose, setDrawerLoose] = useState<StoreProduct | null>(null);
  const [drawerVariantId, setDrawerVariantId] = useState<string | null>(null);
  const [editTarget, setEditTarget] = useState<StoreProduct | null>(null);
  const [adjustTarget, setAdjustTarget] = useState<StoreProduct | null>(null);
  const [historyTarget, setHistoryTarget] = useState<StoreProduct | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQ(searchText.trim()), 200);
    return () => clearTimeout(timer);
  }, [searchText]);

  const itemType: ItemType | undefined =
    filter === "PACKAGED"
      ? "PACKAGED"
      : filter === "LOOSE"
        ? "LOOSE"
        : undefined;

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: [
      "products",
      businessId,
      debouncedQ,
      filter,
      !isStaff && includeInactive,
    ],
    queryFn: () =>
      listProducts(businessId, {
        q: debouncedQ || undefined,
        type: itemType,
        lowStock: filter === "LOW",
        includeInactive: !isStaff && includeInactive,
      }),
  });

  const handleSaved = async (msg: string) => {
    setStatusMessage(msg);
    await queryClient.invalidateQueries({ queryKey: ["products", businessId] });
    await queryClient.invalidateQueries({ queryKey: ["movements", businessId] });
  };

  return (
    <div className="stack">
      <section aria-labelledby="inventory-heading">
        <div className="row flex-wrap mb-3">
          <div>
            <h2 id="inventory-heading">
              {isStaff ? "Stock Check" : "Store Inventory"}
            </h2>
            <small>
              {businessName} ·{" "}
              {isStaff
                ? "View available stock, selling prices, and GST details."
                : "Universal catalog + loose staples + store-only products."}
            </small>
          </div>
          {!isStaff && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setDrawerLoose(null);
                setDrawerVariantId(null);
                setDrawerOpen(true);
              }}
            >
              <Plus size={16} aria-hidden /> Add Stock
            </button>
          )}
        </div>

        <div className="inv-toolbar mb-3">
          <div className="search-bar">
            <Search size={16} aria-hidden />
            <input
              type="search"
              aria-label="Search store products"
              placeholder="Search name, brand, barcode…"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
            />
          </div>
          <div className="chip-group" role="group" aria-label="Filter stock">
            {(
              [
                ["ALL", "All"],
                ["PACKAGED", "Packaged"],
                ["LOOSE", "Loose"],
                ["LOW", "Low Stock"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`chip ${filter === key ? "chip-active" : ""}`}
                onClick={() => setFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>
          {!isStaff && (
            <label className="toggle-row">
              <input
                type="checkbox"
                checked={includeInactive}
                onChange={(e) => setIncludeInactive(e.target.checked)}
              />
              <span>Show inactive</span>
            </label>
          )}
        </div>

        {statusMessage && (
          <p className="alert alert-ok mb-3" role="status">
            {statusMessage}
          </p>
        )}

        {isLoading ? (
          <p>Loading inventory…</p>
        ) : isError ? (
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => void refetch()}
          >
            Couldn’t load inventory. Retry
          </button>
        ) : !data?.length ? (
          <div className="empty-box">
            <p>No products found in this view.</p>
            {!isStaff && (
              <button
                type="button"
                className="btn btn-primary btn-sm mt-2"
                onClick={() => {
                  setDrawerLoose(null);
                  setDrawerVariantId(null);
                  setDrawerOpen(true);
                }}
              >
                + Add your first stock entry
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-auto" tabIndex={0}>
            <table aria-label={isStaff ? "Stock check" : "Store inventory"}>
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Size / Unit</th>
                  <th>Stock Qty</th>
                  <th>Selling Price</th>
                  <th>GST%</th>
                  <th>Status</th>
                  {!isStaff && <th>Actions</th>}
                </tr>
              </thead>
              <tbody>
                {data.map((product) => {
                  const status = productStatus(product);
                  return (
                    <tr key={product.id}>
                      <td>
                        <strong>
                          {product.brand ? `${product.brand} ` : ""}
                          {product.name}
                        </strong>
                        {product.category && (
                          <div className="meta-line">{product.category}</div>
                        )}
                      </td>
                      <td>{product.packLabel ?? product.baseUnit}</td>
                      <td>
                        <strong>
                          {formatQty(product.currentQty, product.baseUnit)}
                        </strong>
                      </td>
                      <td>
                        <div>{formatInrString(product.sellingPrice)}</div>
                        <span
                          className={`tax-badge ${product.priceIsTaxInclusive ? "tax-incl" : "tax-excl"}`}
                        >
                          {product.priceIsTaxInclusive ? "Incl. GST" : "+GST"}
                        </span>
                      </td>
                      <td>{formatGstRate(product.gstRatePct)}</td>
                      <td>
                        <span className={status.cls}>{status.label}</span>
                      </td>
                      {!isStaff && (
                        <td>
                          <div className="table-actions">
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => {
                                if (product.itemType === "LOOSE") {
                                  setDrawerLoose(product);
                                  setDrawerVariantId(null);
                                } else if (product.catalogVariantId) {
                                  setDrawerLoose(null);
                                  setDrawerVariantId(product.catalogVariantId);
                                } else {
                                  setAdjustTarget(product);
                                  return;
                                }
                                setDrawerOpen(true);
                              }}
                            >
                              + Stock
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => setAdjustTarget(product)}
                            >
                              <SlidersHorizontal size={13} aria-hidden /> Adjust
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => setEditTarget(product)}
                            >
                              <Pencil size={13} aria-hidden /> Edit
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => setHistoryTarget(product)}
                            >
                              <History size={13} aria-hidden /> History
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {!isStaff && drawerOpen && (
        <AddStockDrawer
          businessId={businessId}
          initialLooseProduct={drawerLoose}
          initialCatalogVariantId={drawerVariantId}
          onClose={() => {
            setDrawerOpen(false);
            setDrawerLoose(null);
            setDrawerVariantId(null);
          }}
          onSaved={handleSaved}
        />
      )}

      {!isStaff && editTarget && (
        <EditProductModal
          businessId={businessId}
          product={editTarget}
          onClose={() => setEditTarget(null)}
          onSaved={handleSaved}
        />
      )}

      {!isStaff && adjustTarget && (
        <AdjustModal
          businessId={businessId}
          product={adjustTarget}
          onClose={() => setAdjustTarget(null)}
          onSaved={handleSaved}
        />
      )}

      {!isStaff && historyTarget && (
        <MovementsModal
          businessId={businessId}
          product={historyTarget}
          onClose={() => setHistoryTarget(null)}
        />
      )}
    </div>
  );
}
