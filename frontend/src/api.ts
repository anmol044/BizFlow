export type Role = "OWNER" | "MANAGER" | "EMPLOYEE";

export interface BusinessSummary {
  id: string;
  name: string;
  role: Role;
}

export interface AuthUser {
  id: string;
  name: string;
  email: string | null;
  loginId: string | null;
  businesses: BusinessSummary[];
}

export interface MemberRow {
  role: Role;
  isActive: boolean;
  user: {
    id: string;
    name: string;
    email: string | null;
    loginId: string | null;
  };
}

export interface StaffAccount {
  id: string;
  name: string;
  email: string | null;
  loginId: string | null;
  role: Role;
  isActive: boolean;
}

interface ApiEnvelope<T> {
  success: boolean;
  data?: T;
  error?: { code?: string };
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

const API_BASE = (import.meta.env.VITE_API_URL ?? "").replace(/\/$/, "");

const MESSAGES: Record<string, string> = {
  INVALID_CREDENTIALS: "Wrong email, username, or password.",
  INVALID_SESSION: "Your session has ended. Please sign in again.",
  ACCOUNT_DISABLED: "This account has been turned off. Contact your shop owner.",
  FORBIDDEN: "You do not have permission to do that.",
  ORIGIN_DENIED: "Open the app using http://localhost:5173 and try again.",
  CONFLICT: "That email or username is already in use.",
  INVALID_INPUT: "Please check the form details and try again.",
  RATE_LIMITED: "Too many attempts. Please wait a minute and try again.",
  NOT_FOUND: "That item could not be found.",
  INSUFFICIENT_STOCK: "That would make stock negative. Lower the quantity or allow negative stock.",
  MAIL_UNAVAILABLE: "Email service is not set up right now.",
  DATABASE_UNAVAILABLE: "The server cannot reach the database right now.",
};

export function errorMessage(err: unknown, fallback = "Something went wrong. Please try again.") {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body !== undefined && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const response = await fetch(API_BASE + path, {
    ...init,
    headers,
    credentials: "include",
  });
  let payload: ApiEnvelope<T> | null = null;
  try {
    payload = (await response.json()) as ApiEnvelope<T>;
  } catch {
    payload = null;
  }
  if (!response.ok || !payload?.success) {
    const code = payload?.error?.code ?? "REQUEST_FAILED";
    const serverMessage = (payload?.error as { message?: string } | undefined)
      ?.message;
    const msg =
      serverMessage ??
      MESSAGES[code] ??
      (response.status === 401
        ? MESSAGES.INVALID_SESSION
        : "Request failed. Please try again.");
    throw new ApiError(response.status, code, msg);
  }
  return payload.data as T;
}

export function getMe() {
  return apiFetch<AuthUser>("/api/v1/auth/me");
}

export function refreshSession() {
  return apiFetch<{ userId: string }>("/api/v1/auth/refresh", {
    method: "POST",
  });
}

export async function loadSession(): Promise<AuthUser | null> {
  try {
    return await getMe();
  } catch (err) {
    if (!(err instanceof ApiError) || err.status !== 401) throw err;
  }
  try {
    await refreshSession();
    return await getMe();
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) return null;
    throw err;
  }
}

export function login(identifier: string, password: string) {
  return apiFetch<{ userId: string }>("/api/v1/auth/login", {
    method: "POST",
    body: JSON.stringify({ identifier, password }),
  });
}

export function register(name: string, email: string, password: string) {
  return apiFetch<{ id: string; name: string; email: string }>(
    "/api/v1/auth/register",
    {
      method: "POST",
      body: JSON.stringify({ name, email, password }),
    },
  );
}

export function logout() {
  return apiFetch<null>("/api/v1/auth/logout", { method: "POST" });
}

export function createBusiness(input: {
  name: string;
  phone?: string;
  address?: string;
  gstin?: string;
}) {
  return apiFetch<{ id: string; name: string }>("/api/v1/businesses", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function listMembers(businessId: string, page = 1, limit = 100) {
  return apiFetch<MemberRow[]>(
    `/api/v1/businesses/${businessId}/members?page=${page}&limit=${limit}`,
  );
}

export function createStaff(
  businessId: string,
  input: {
    name: string;
    username: string;
    password: string;
    role: "MANAGER" | "EMPLOYEE";
  },
) {
  return apiFetch<StaffAccount>(`/api/v1/businesses/${businessId}/staff`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateStaff(
  businessId: string,
  userId: string,
  input: { isActive?: boolean; password?: string },
) {
  return apiFetch<StaffAccount>(
    `/api/v1/businesses/${businessId}/staff/${userId}`,
    {
      method: "PATCH",
      body: JSON.stringify(input),
    },
  );
}

export type ItemType = "PACKAGED" | "LOOSE";
export type BaseUnit = "pcs" | "kg" | "L";
export type PackUnit = "g" | "kg" | "ml" | "L" | "pcs" | "pack";
export type StockReason = "STOCK_IN" | "SALE" | "ADJUSTMENT" | "DAMAGE";

export interface CatalogVariant {
  id: string;
  packLabel: string;
  unit: PackUnit;
  barcode: string | null;
  referenceMrp: string | null;
}

export interface CatalogProduct {
  id: string;
  brand: string;
  name: string;
  category: string;
  isLoosePreset: boolean;
  defaultGstRatePct: string;
  hsnCode: string | null;
  variants: CatalogVariant[];
}

export interface CatalogSearchResponse {
  barcodeMatch: CatalogProduct | null;
  items: CatalogProduct[];
}

export interface StoreProduct {
  id: string;
  businessId: string;
  catalogVariantId: string | null;
  itemType: ItemType;
  brand: string | null;
  name: string;
  packLabel: string | null;
  category: string | null;
  barcode: string | null;
  hsnCode: string | null;
  baseUnit: BaseUnit;
  currentQty: string;
  mrp: string | null;
  sellingPrice: string;
  lastPurchasePrice?: string | null;
  purchasePriceIsTaxInclusive?: boolean;
  gstRatePct: string;
  priceIsTaxInclusive: boolean;
  lowStockThreshold: string | null;
  isLowStock: boolean;
  trackExpiry: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StockMovement {
  id: string;
  businessId: string;
  storeProductId: string;
  deltaQty: string;
  unitCost: string | null;
  costIsTaxInclusive: boolean | null;
  reason: StockReason;
  note: string | null;
  expiryDate: string | null;
  createdAt: string;
  createdBy: { id: string; name: string; loginId: string | null };
}

export type StockInInput =
  | {
      mode: "CATALOG";
      catalogVariantId: string;
      qty: string;
      sellingPrice: string;
      mrp?: string | null;
      lastPurchasePrice?: string | null;
      purchasePriceIsTaxInclusive?: boolean;
      gstRatePct?: string;
      priceIsTaxInclusive?: boolean;
      lowStockThreshold?: string | null;
      trackExpiry?: boolean;
      expiryDate?: string | null;
      note?: string | null;
    }
  | {
      mode: "LOOSE";
      storeProductId?: string;
      name?: string;
      brand?: string | null;
      category?: string | null;
      baseUnit: BaseUnit;
      qty: string;
      sellingPrice: string;
      lastPurchasePrice?: string | null;
      purchasePriceIsTaxInclusive?: boolean;
      gstRatePct?: string;
      priceIsTaxInclusive?: boolean;
      lowStockThreshold?: string | null;
      trackExpiry?: boolean;
      expiryDate?: string | null;
      note?: string | null;
    }
  | {
      mode: "NEW_PACKAGED";
      brand: string;
      name: string;
      packLabel: string;
      baseUnit: BaseUnit;
      barcode?: string | null;
      hsnCode?: string | null;
      category?: string | null;
      mrp?: string | null;
      qty: string;
      sellingPrice: string;
      lastPurchasePrice?: string | null;
      purchasePriceIsTaxInclusive?: boolean;
      gstRatePct?: string;
      priceIsTaxInclusive?: boolean;
      lowStockThreshold?: string | null;
      trackExpiry?: boolean;
      expiryDate?: string | null;
      note?: string | null;
    };

export function searchCatalog(params: {
  q?: string;
  barcode?: string;
  looseOnly?: boolean;
}) {
  const sp = new URLSearchParams();
  if (params.q) sp.set("q", params.q);
  if (params.barcode) sp.set("barcode", params.barcode);
  if (params.looseOnly) sp.set("looseOnly", "true");
  const qs = sp.toString();
  return apiFetch<CatalogSearchResponse>(
    `/api/v1/catalog/search${qs ? `?${qs}` : ""}`,
  );
}

export function listProducts(
  businessId: string,
  params: {
    q?: string;
    type?: ItemType;
    lowStock?: boolean;
    includeInactive?: boolean;
  } = {},
) {
  const sp = new URLSearchParams();
  if (params.q) sp.set("q", params.q);
  if (params.type) sp.set("type", params.type);
  if (params.lowStock) sp.set("lowStock", "true");
  if (params.includeInactive) sp.set("includeInactive", "true");
  const qs = sp.toString();
  return apiFetch<StoreProduct[]>(
    `/api/v1/businesses/${businessId}/products${qs ? `?${qs}` : ""}`,
  );
}

export function stockIn(businessId: string, input: StockInInput) {
  return apiFetch<{
    created: boolean;
    product: StoreProduct;
    movement: StockMovement;
  }>(`/api/v1/businesses/${businessId}/inventory/stock-in`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateProduct(
  businessId: string,
  productId: string,
  input: Partial<{
    brand: string | null;
    name: string;
    packLabel: string | null;
    category: string | null;
    barcode: string | null;
    hsnCode: string | null;
    mrp: string | null;
    sellingPrice: string;
    lastPurchasePrice: string | null;
    purchasePriceIsTaxInclusive: boolean;
    gstRatePct: string;
    priceIsTaxInclusive: boolean;
    lowStockThreshold: string | null;
    trackExpiry: boolean;
    isActive: boolean;
  }>,
) {
  return apiFetch<StoreProduct>(
    `/api/v1/businesses/${businessId}/products/${productId}`,
    {
      method: "PATCH",
      body: JSON.stringify(input),
    },
  );
}

export function adjustProduct(
  businessId: string,
  productId: string,
  input: {
    reason: "ADJUSTMENT" | "DAMAGE";
    deltaQty: string;
    note: string;
    allowNegative?: boolean;
  },
) {
  return apiFetch<{ product: StoreProduct; movement: StockMovement }>(
    `/api/v1/businesses/${businessId}/products/${productId}/adjust`,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
}

export function listMovements(businessId: string, productId: string) {
  return apiFetch<StockMovement[]>(
    `/api/v1/businesses/${businessId}/products/${productId}/movements`,
  );
}

export type PaymentMethod =
  | "CASH"
  | "UPI"
  | "DEBIT_CARD"
  | "CREDIT_CARD"
  | "UDHAAR";

export interface CustomerSummary {
  id: string;
  name: string;
  phone: string | null;
  currentBalance: string;
}

export type BillPaymentStatus = "PAID" | "PARTIAL" | "DUE";

export interface BillSummary {
  id: string;
  billNumber: string;
  status: "COMPLETED" | "VOIDED";
  grandTotal: string;
  amountPaid: string;
  amountDue: string;
  paymentStatus: BillPaymentStatus;
  discountAmount: string;
  itemCount: number;
  createdAt: string;
  customer: { id: string; name: string; phone: string | null } | null;
  createdBy: { id: string; name: string };
  billedBy: { id: string; name: string; role: Role };
  paymentMethods: PaymentMethod[];
  payments: Array<{ method: PaymentMethod; amount: string }>;
}

export interface BillListResponse {
  bills: BillSummary[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  summary: {
    billCount: number;
    totalBilled: string;
    totalCollected: string;
    totalDue: string;
    totalGst: string;
    estimatedMargin?: string;
    marginPartial?: boolean;
  };
}

export interface BillSettlementRow {
  id: string;
  amount: string;
  createdAt: string;
  ledgerEntryId: string;
  paymentMethod: ExpenseMethod | null;
  note: string | null;
  collectedAt: string;
  collectedBy: { id: string; name: string };
}

export interface BillDetail {
  idempotent: boolean;
  id: string;
  businessId: string;
  business: {
    name: string;
    address: string | null;
    phone: string | null;
    gstin: string | null;
  };
  billNumber: string;
  clientRequestId: string;
  status: "COMPLETED" | "VOIDED";
  subtotal: string;
  discountType: "FLAT" | "NONE";
  discountAmount: string;
  taxableValue: string;
  totalGst: string;
  grandTotal: string;
  amountPaid: string;
  amountDue: string;
  paymentStatus: BillPaymentStatus;
  cashTendered: string | null;
  changeReturned: string | null;
  note: string | null;
  createdAt: string;
  createdBy: { id: string; name: string; loginId: string | null };
  billedBy: { id: string; name: string; role: Role };
  customer: CustomerSummary | null;
  items: Array<{
    id: string;
    storeProductId: string;
    productNameSnapshot: string;
    brandSnapshot: string | null;
    packLabelSnapshot: string | null;
    baseUnitSnapshot: BaseUnit;
    hsnCodeSnapshot: string | null;
    gstRatePctSnapshot: string;
    priceIsTaxInclusiveSnapshot: boolean;
    unitPriceSnapshot: string;
    unitCostSnapshot?: string | null;
    qty: string;
    lineDiscountAmount: string;
    lineBaseAmount: string;
    lineGstAmount: string;
    lineTotal: string;
  }>;
  payments: Array<{
    id: string;
    method: PaymentMethod;
    amount: string;
    reference: string | null;
    createdAt: string;
  }>;
  settlements: BillSettlementRow[];
  estimatedMargin?: string;
  marginPartial?: boolean;
}

export interface StaffSummaryRow {
  staffId: string;
  name: string;
  role: Role;
  billCount: number;
  totalBilled: string;
  collectedAtBilling: string;
  settledLater: string;
  totalCollected: string;
  totalDue: string;
  cashTotal: string;
  upiTotal: string;
  debitCardTotal: string;
  creditCardTotal: string;
  udhaarIssued: string;
}

export interface TimeSummaryRow {
  bucketKey: string;
  label: string;
  billCount: number;
  totalBilled: string;
  totalCollected: string;
  totalDue: string;
  cashTotal: string;
  upiTotal: string;
  cardTotal: string;
  udhaarIssued: string;
}

export interface SettledBillResult {
  billId: string;
  billNumber: string;
  allocatedAmount: string;
  newPaymentStatus: BillPaymentStatus;
  newAmountDue: string;
}

export interface CreateBillInput {
  clientRequestId: string;
  items: Array<{ storeProductId: string; qty: string }>;
  discountAmount?: string;
  customerId?: string | null;
  payments: Array<{
    method: PaymentMethod;
    amount: string;
    reference?: string | null;
  }>;
  cashTendered?: string | null;
  note?: string | null;
}

export interface CustomerListResponse {
  customers: CustomerSummary[];
  summary: {
    totalPending: string;
    debtorsCount: number;
  };
}

export interface CustomerLedgerEntry {
  id: string;
  entryType: "CREDIT_SALE" | "PAYMENT_RECEIVED";
  amount: string;
  paymentMethod: Exclude<PaymentMethod, "UDHAAR"> | null;
  note: string | null;
  billId: string | null;
  billNumber: string | null;
  createdBy: { id: string; name: string; loginId: string | null };
  createdAt: string;
}

export interface CustomerDetailResponse {
  customer: CustomerSummary & {
    isActive: boolean;
    createdAt: string;
    updatedAt: string;
  };
  ledger: CustomerLedgerEntry[];
}

export type ExpenseCategory =
  | "TEA_SNACKS"
  | "UTILITIES"
  | "DELIVERY"
  | "SUPPLIES"
  | "MAINTENANCE"
  | "STAFF_ADVANCE"
  | "OTHER";

export type ExpenseMethod = "CASH" | "UPI" | "DEBIT_CARD" | "CREDIT_CARD";

export interface ExpenseRecord {
  id: string;
  businessId: string;
  amount: string;
  category: ExpenseCategory;
  paymentMethod: ExpenseMethod;
  note: string | null;
  incurredAt: string;
  isVoided: boolean;
  voidReason: string | null;
  voidedAt: string | null;
  createdBy: { id: string; name: string; loginId: string | null };
  voidedBy: { id: string; name: string; loginId: string | null } | null;
  createdAt: string;
}

export interface ExpenseListResponse {
  expenses: ExpenseRecord[];
  summary: {
    totalAmount: string;
    cashTotal: string;
    digitalTotal: string;
    count: number;
  };
}

export function searchCustomers(
  businessId: string,
  q = "",
  opts: { hasBalance?: boolean; sort?: "balance_desc" | "name" } = {},
) {
  const sp = new URLSearchParams();
  if (q.trim()) sp.set("q", q.trim());
  if (opts.hasBalance) sp.set("hasBalance", "true");
  if (opts.sort) sp.set("sort", opts.sort);
  const qs = sp.toString();
  return apiFetch<CustomerListResponse>(
    `/api/v1/businesses/${businessId}/customers${qs ? `?${qs}` : ""}`,
  );
}

export function getCustomer(businessId: string, customerId: string) {
  return apiFetch<CustomerDetailResponse>(
    `/api/v1/businesses/${businessId}/customers/${customerId}`,
  );
}

export function collectCustomerPayment(
  businessId: string,
  customerId: string,
  input: {
    clientRequestId: string;
    amount: string;
    paymentMethod: ExpenseMethod;
    note?: string | null;
  },
) {
  return apiFetch<{
    idempotent: boolean;
    customer: CustomerSummary & { isActive: boolean };
    entry: CustomerLedgerEntry;
  }>(`/api/v1/businesses/${businessId}/customers/${customerId}/payments`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateCustomer(
  businessId: string,
  customerId: string,
  input: Partial<{ name: string; phone: string | null; isActive: boolean }>,
) {
  return apiFetch<CustomerSummary & { isActive: boolean }>(
    `/api/v1/businesses/${businessId}/customers/${customerId}`,
    {
      method: "PATCH",
      body: JSON.stringify(input),
    },
  );
}

export function listExpenses(
  businessId: string,
  params: {
    from?: string;
    to?: string;
    category?: ExpenseCategory;
    includeVoided?: boolean;
  } = {},
) {
  const sp = new URLSearchParams();
  if (params.from) sp.set("from", params.from);
  if (params.to) sp.set("to", params.to);
  if (params.category) sp.set("category", params.category);
  if (params.includeVoided) sp.set("includeVoided", "true");
  const qs = sp.toString();
  return apiFetch<ExpenseListResponse>(
    `/api/v1/businesses/${businessId}/expenses${qs ? `?${qs}` : ""}`,
  );
}

export function createExpense(
  businessId: string,
  input: {
    clientRequestId?: string;
    amount: string;
    category: ExpenseCategory;
    paymentMethod: ExpenseMethod;
    note?: string | null;
    incurredAt?: string;
  },
) {
  return apiFetch<ExpenseRecord>(`/api/v1/businesses/${businessId}/expenses`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function voidExpense(
  businessId: string,
  expenseId: string,
  reason: string,
) {
  return apiFetch<ExpenseRecord>(
    `/api/v1/businesses/${businessId}/expenses/${expenseId}/void`,
    {
      method: "POST",
      body: JSON.stringify({ reason }),
    },
  );
}

export function createCustomer(
  businessId: string,
  input: { name: string; phone?: string | null },
) {
  return apiFetch<CustomerSummary>(`/api/v1/businesses/${businessId}/customers`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function createBill(businessId: string, input: CreateBillInput) {
  return apiFetch<BillDetail>(`/api/v1/businesses/${businessId}/bills`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function listBills(
  businessId: string,
  params: {
    from?: string;
    to?: string;
    staffId?: string;
    paymentStatus?: BillPaymentStatus;
    method?: PaymentMethod;
    q?: string;
    page?: number;
    limit?: number;
  } = {},
) {
  const sp = new URLSearchParams();
  if (params.from) sp.set("from", params.from);
  if (params.to) sp.set("to", params.to);
  if (params.staffId) sp.set("staffId", params.staffId);
  if (params.paymentStatus) sp.set("paymentStatus", params.paymentStatus);
  if (params.method) sp.set("method", params.method);
  if (params.q?.trim()) sp.set("q", params.q.trim());
  if (params.page) sp.set("page", String(params.page));
  sp.set("limit", String(params.limit ?? 50));
  return apiFetch<BillListResponse>(
    `/api/v1/businesses/${businessId}/bills?${sp.toString()}`,
  );
}

export function collectBillPayment(
  businessId: string,
  billId: string,
  input: {
    clientRequestId: string;
    amount: string;
    paymentMethod: ExpenseMethod;
    note?: string | null;
  },
) {
  return apiFetch<{
    idempotent: boolean;
    customer: CustomerSummary & { isActive: boolean };
    entry: CustomerLedgerEntry;
    settledBills: SettledBillResult[];
  }>(`/api/v1/businesses/${businessId}/bills/${billId}/collect`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function getInvoiceSummaryByStaff(
  businessId: string,
  params: { from?: string; to?: string; paymentStatus?: BillPaymentStatus } = {},
) {
  const sp = new URLSearchParams();
  if (params.from) sp.set("from", params.from);
  if (params.to) sp.set("to", params.to);
  if (params.paymentStatus) sp.set("paymentStatus", params.paymentStatus);
  const qs = sp.toString();
  return apiFetch<{ rows: StaffSummaryRow[] }>(
    `/api/v1/businesses/${businessId}/invoices/summary/by-staff${qs ? `?${qs}` : ""}`,
  );
}

export function getInvoiceSummaryByTime(
  businessId: string,
  params: {
    from?: string;
    to?: string;
    groupBy: "day" | "week" | "month" | "slot";
    staffId?: string;
  },
) {
  const sp = new URLSearchParams({ groupBy: params.groupBy });
  if (params.from) sp.set("from", params.from);
  if (params.to) sp.set("to", params.to);
  if (params.staffId) sp.set("staffId", params.staffId);
  return apiFetch<{ groupBy: string; rows: TimeSummaryRow[] }>(
    `/api/v1/businesses/${businessId}/invoices/summary/by-time?${sp.toString()}`,
  );
}

export function invoiceExportUrl(
  businessId: string,
  params: {
    from?: string;
    to?: string;
    staffId?: string;
    paymentStatus?: BillPaymentStatus;
    method?: PaymentMethod;
    q?: string;
  },
) {
  const sp = new URLSearchParams();
  if (params.from) sp.set("from", params.from);
  if (params.to) sp.set("to", params.to);
  if (params.staffId) sp.set("staffId", params.staffId);
  if (params.paymentStatus) sp.set("paymentStatus", params.paymentStatus);
  if (params.method) sp.set("method", params.method);
  if (params.q?.trim()) sp.set("q", params.q.trim());
  const qs = sp.toString();
  return `${API_BASE}/api/v1/businesses/${businessId}/invoices/export${qs ? `?${qs}` : ""}`;
}

export function getBill(businessId: string, billId: string) {
  return apiFetch<BillDetail>(
    `/api/v1/businesses/${businessId}/bills/${billId}`,
  );
}

// --- Suppliers & Purchases ---
export type PurchasePaymentMethod =
  | "CASH"
  | "UPI"
  | "DEBIT_CARD"
  | "CREDIT_CARD"
  | "CREDIT";

export interface SupplierSummary {
  id: string;
  name: string;
  phone: string | null;
  gstin: string | null;
  address: string | null;
  currentPayable: string;
  isActive: boolean;
}

export interface SupplierLedgerEntry {
  id: string;
  entryType: "CREDIT_PURCHASE" | "PAYMENT_MADE";
  amount: string;
  paymentMethod: ExpenseMethod | null;
  note: string | null;
  purchaseId: string | null;
  purchaseNumber: string | null;
  createdBy: { id: string; name: string };
  createdAt: string;
}

export interface PurchaseSummary {
  id: string;
  purchaseNumber: string;
  supplierInvoiceNo: string | null;
  purchaseDate: string;
  paymentStatus: BillPaymentStatus;
  grandTotal: string;
  amountPaid: string;
  amountDue: string;
  supplier: { id: string; name: string } | null;
  createdBy: { id: string; name: string };
  paymentMethods: PurchasePaymentMethod[];
}

export interface PurchaseDetail {
  idempotent: boolean;
  id: string;
  purchaseNumber: string;
  supplierInvoiceNo: string | null;
  purchaseDate: string;
  status: "COMPLETED" | "VOIDED";
  paymentStatus: BillPaymentStatus;
  subtotalExTax: string;
  totalInputGst: string;
  freightAmount: string;
  grandTotal: string;
  amountPaid: string;
  amountDue: string;
  note: string | null;
  createdAt: string;
  createdBy: { id: string; name: string };
  supplier: {
    id: string;
    name: string;
    phone: string | null;
    currentPayable: string;
  } | null;
  items: Array<{
    id: string;
    storeProductId: string;
    productNameSnapshot: string;
    qty: string;
    unitCostEntered: string;
    costIsTaxInclusive: boolean;
    gstRatePct: string;
    taxableLineAmount: string;
    gstLineAmount: string;
    allocatedFreight: string;
    landedUnitCost: string;
    lineTotal: string;
    expiryDate: string | null;
  }>;
  payments: Array<{
    id: string;
    method: PurchasePaymentMethod;
    amount: string;
    reference: string | null;
    createdAt: string;
  }>;
  settlements: Array<{
    id: string;
    amount: string;
    createdAt: string;
    paymentMethod: ExpenseMethod | null;
    note: string | null;
    paidAt: string;
    paidBy: { id: string; name: string };
  }>;
}

export function listSuppliers(
  businessId: string,
  params: { q?: string; hasPayable?: boolean } = {},
) {
  const sp = new URLSearchParams();
  if (params.q?.trim()) sp.set("q", params.q.trim());
  if (params.hasPayable) sp.set("hasPayable", "true");
  const qs = sp.toString();
  return apiFetch<{
    suppliers: SupplierSummary[];
    summary: { totalPayable: string; creditorsCount: number };
  }>(`/api/v1/businesses/${businessId}/suppliers${qs ? `?${qs}` : ""}`);
}

export function createSupplier(
  businessId: string,
  input: {
    name: string;
    phone?: string | null;
    gstin?: string | null;
    address?: string | null;
  },
) {
  return apiFetch<SupplierSummary>(`/api/v1/businesses/${businessId}/suppliers`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function getSupplier(businessId: string, supplierId: string) {
  return apiFetch<{
    supplier: SupplierSummary;
    ledger: SupplierLedgerEntry[];
  }>(`/api/v1/businesses/${businessId}/suppliers/${supplierId}`);
}

export function updateSupplier(
  businessId: string,
  supplierId: string,
  input: Partial<{
    name: string;
    phone: string | null;
    gstin: string | null;
    address: string | null;
    isActive: boolean;
  }>,
) {
  return apiFetch<SupplierSummary>(
    `/api/v1/businesses/${businessId}/suppliers/${supplierId}`,
    {
      method: "PATCH",
      body: JSON.stringify(input),
    },
  );
}

export function paySupplier(
  businessId: string,
  supplierId: string,
  input: {
    clientRequestId: string;
    amount: string;
    paymentMethod: ExpenseMethod;
    purchaseId?: string;
    note?: string | null;
  },
) {
  return apiFetch<{
    idempotent: boolean;
    supplier: { id: string; name: string; currentPayable: string };
    entry: SupplierLedgerEntry;
    settledPurchases: Array<{
      purchaseId: string;
      purchaseNumber: string;
      allocatedAmount: string;
      newPaymentStatus: BillPaymentStatus;
      newAmountDue: string;
    }>;
  }>(`/api/v1/businesses/${businessId}/suppliers/${supplierId}/payments`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function listPurchases(
  businessId: string,
  params: {
    from?: string;
    to?: string;
    supplierId?: string;
    paymentStatus?: BillPaymentStatus;
    q?: string;
  } = {},
) {
  const sp = new URLSearchParams();
  if (params.from) sp.set("from", params.from);
  if (params.to) sp.set("to", params.to);
  if (params.supplierId) sp.set("supplierId", params.supplierId);
  if (params.paymentStatus) sp.set("paymentStatus", params.paymentStatus);
  if (params.q?.trim()) sp.set("q", params.q.trim());
  const qs = sp.toString();
  return apiFetch<PurchaseSummary[]>(
    `/api/v1/businesses/${businessId}/purchases${qs ? `?${qs}` : ""}`,
  );
}

export function getPurchase(businessId: string, purchaseId: string) {
  return apiFetch<PurchaseDetail>(
    `/api/v1/businesses/${businessId}/purchases/${purchaseId}`,
  );
}

export function createPurchase(
  businessId: string,
  input: {
    clientRequestId: string;
    supplierId?: string | null;
    supplierInvoiceNo?: string | null;
    purchaseDate?: string;
    freightAmount?: string;
    note?: string | null;
    items: Array<{
      storeProductId: string;
      qty: string;
      unitCost: string;
      costIsTaxInclusive: boolean;
      gstRatePct: string;
      expiryDate?: string | null;
    }>;
    payments: Array<{
      method: PurchasePaymentMethod;
      amount: string;
      reference?: string | null;
    }>;
  },
) {
  return apiFetch<PurchaseDetail>(`/api/v1/businesses/${businessId}/purchases`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

// --- Double-Entry Accounting ---
export type AccountType =
  | "ASSET"
  | "LIABILITY"
  | "EQUITY"
  | "INCOME"
  | "EXPENSE";

export type JournalSourceType =
  | "OPENING_BALANCE"
  | "PURCHASE"
  | "SUPPLIER_PAYMENT"
  | "SALE"
  | "COGS"
  | "CUSTOMER_PAYMENT"
  | "EXPENSE"
  | "EXPENSE_VOID"
  | "STOCK_ADJUSTMENT"
  | "OWNER_CAPITAL"
  | "OWNER_DRAWING"
  | "TRANSFER"
  | "TAX_PAYMENT"
  | "REVERSAL";

export interface AccountingLineItem {
  code: string;
  name: string;
  amount: string;
}

export interface ReconciliationCheck {
  bookBalance: string;
  subledgerBalance: string;
  variance: string;
}

export interface BalanceSheetResponse {
  assets: AccountingLineItem[];
  totalAssets: string;
  liabilities: AccountingLineItem[];
  totalLiabilities: string;
  equity: AccountingLineItem[];
  totalEquity: string;
  totalLiabilitiesAndEquity: string;
  balanceDiff: string;
  isBalanced: boolean;
  reconciliation: {
    stockValuationCheck: ReconciliationCheck;
    arCheck: ReconciliationCheck;
    apCheck: ReconciliationCheck;
  };
  warnings: string[];
}

export interface ProfitAndLossResponse {
  revenueItems: AccountingLineItem[];
  revenue: string;
  cogs: string;
  grossProfit: string;
  grossMarginPct: string;
  operatingExpenses: AccountingLineItem[];
  totalOperatingExpenses: string;
  netProfit: string;
  unpricedSaleItemsCount: number;
}

export interface TrialBalanceResponse {
  rows: Array<{
    code: string;
    name: string;
    type: AccountType;
    debit: string;
    credit: string;
  }>;
  totalDebits: string;
  totalCredits: string;
  isBalanced: boolean;
}

export interface JournalEntryRecord {
  id: string;
  entryDate: string;
  sourceType: JournalSourceType;
  sourceId: string | null;
  description: string;
  reversalOfId: string | null;
  createdBy: { id: string; name: string };
  createdAt: string;
  lines: Array<{
    id: string;
    accountCode: string;
    accountName: string;
    accountType: AccountType;
    debit: string;
    credit: string;
    memo: string | null;
  }>;
}

export type ManualEntryInput =
  | {
      type: "OWNER_CAPITAL";
      account: "CASH" | "BANK";
      amount: string;
      entryDate?: string;
      description?: string;
    }
  | {
      type: "OWNER_DRAWING";
      account: "CASH" | "BANK";
      amount: string;
      entryDate?: string;
      description?: string;
    }
  | {
      type: "TRANSFER";
      fromAccount: "CASH" | "BANK";
      toAccount: "CASH" | "BANK";
      amount: string;
      entryDate?: string;
      description?: string;
    }
  | {
      type: "TAX_PAYMENT";
      account: "CASH" | "BANK";
      cashPaid: string;
      inputGstOffset: string;
      entryDate?: string;
      description?: string;
    }
  | {
      type: "OPENING_BALANCE";
      cash: string;
      bank: string;
      ar: string;
      stock: string;
      ap: string;
      entryDate?: string;
      description?: string;
    };

export function getAccountingSettings(businessId: string) {
  return apiFetch<{
    isGstRegistered: boolean;
    hasPostedGstEntries: boolean;
  }>(`/api/v1/businesses/${businessId}/accounting/settings`);
}

export function updateAccountingSettings(
  businessId: string,
  input: { isGstRegistered: boolean; confirmOverride?: boolean },
) {
  return apiFetch<{ isGstRegistered: boolean }>(
    `/api/v1/businesses/${businessId}/accounting/settings`,
    {
      method: "PATCH",
      body: JSON.stringify(input),
    },
  );
}

export function postManualEntry(businessId: string, input: ManualEntryInput) {
  return apiFetch<JournalEntryRecord>(
    `/api/v1/businesses/${businessId}/accounting/entries`,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
}

export function getProfitAndLoss(
  businessId: string,
  params: { from?: string; to?: string } = {},
) {
  const sp = new URLSearchParams();
  if (params.from) sp.set("from", params.from);
  if (params.to) sp.set("to", params.to);
  const qs = sp.toString();
  return apiFetch<ProfitAndLossResponse>(
    `/api/v1/businesses/${businessId}/accounting/profit-and-loss${qs ? `?${qs}` : ""}`,
  );
}

export function getBalanceSheet(businessId: string, asOf?: string) {
  const qs = asOf ? `?asOf=${encodeURIComponent(asOf)}` : "";
  return apiFetch<BalanceSheetResponse>(
    `/api/v1/businesses/${businessId}/accounting/balance-sheet${qs}`,
  );
}

export function getTrialBalance(businessId: string, asOf?: string) {
  const qs = asOf ? `?asOf=${encodeURIComponent(asOf)}` : "";
  return apiFetch<TrialBalanceResponse>(
    `/api/v1/businesses/${businessId}/accounting/trial-balance${qs}`,
  );
}

export function getJournal(
  businessId: string,
  params: {
    from?: string;
    to?: string;
    sourceType?: JournalSourceType;
    page?: number;
    limit?: number;
  } = {},
) {
  const sp = new URLSearchParams();
  if (params.from) sp.set("from", params.from);
  if (params.to) sp.set("to", params.to);
  if (params.sourceType) sp.set("sourceType", params.sourceType);
  if (params.page) sp.set("page", String(params.page));
  if (params.limit) sp.set("limit", String(params.limit));
  const qs = sp.toString();
  return apiFetch<{
    entries: JournalEntryRecord[];
    pagination: {
      page: number;
      limit: number;
      total: number;
      totalPages: number;
    };
  }>(`/api/v1/businesses/${businessId}/accounting/journal${qs ? `?${qs}` : ""}`);
}

// --- Direct-Method Cash Flow & Live Home Dashboard ---
export interface CashFlowResponse {
  from: string;
  to: string;
  openingLiquidCash: string;
  openingDrawerCash: string;
  openingBankCash: string;
  operating: {
    cashAndDigitalSales: string;
    udhaarCollected: string;
    purchasesPaid: string;
    suppliersPaid: string;
    operatingExpensesPaid: string;
    staffAdvancesNet: string;
    gstTaxPaid: string;
    otherOperating: string;
    netOperatingCashFlow: string;
  };
  financing: {
    ownerCapitalIn: string;
    ownerDrawingsOut: string;
    netFinancingCashFlow: string;
  };
  openingAdjustments: string;
  drawerNetTransfer: string;
  bankNetTransfer: string;
  netCashChange: string;
  expectedDrawerCash: string;
  closingLiquidCash: string;
  closingDrawerCash: string;
  closingBankCash: string;
  isReconciled: boolean;
  drawerReconciled: boolean;
}

export interface RatioMetric {
  value: string | null;
  unit: "pct" | "ratio" | "days" | "currency";
  statusNote?: string;
  usesFallback?: boolean;
}

export interface DashboardTrendPoint {
  dateKey: string;
  label: string;
  netSales: string;
  cogsAndOpex: string;
  netProfit: string;
  operatingCashFlow: string;
}

export interface DashboardHomeResponse {
  range: {
    from: string;
    to: string;
    daysInPeriod: number;
    granularity: "day" | "week";
  };
  pulse: {
    netSales: string;
    totalRevenue: string;
    totalBilled: string;
    billCount: number;
    paymentSplit: {
      cash: string;
      upi: string;
      debitCard: string;
      creditCard: string;
      udhaar: string;
    };
    cogs: string;
    grossProfit: string;
    operatingCost: string;
    operatingExpensesOnly: string;
    stockLoss: string;
    netProfit: string;
    netCashFlow: string;
    operatingCashFlow: string;
    expectedDrawerCash: string;
    bankDigitalBalance: string;
  };
  profitAndLoss: {
    netSales: string;
    otherIncome: string;
    revenue: string;
    cogs: string;
    grossProfit: string;
    operatingCost: string;
    operatingExpensesOnly: string;
    stockLoss: string;
    netProfit: string;
    unpricedSaleItemsCount: number;
  };
  cashFlow: CashFlowResponse;
  operatingCostBreakdown: Array<{
    code: string;
    name: string;
    amount: string;
    pctOfOpex: string;
    pctOfNetSales: string | null;
  }>;
  trend: DashboardTrendPoint[];
  ratios: {
    grossMarginPct: RatioMetric;
    netProfitMarginPct: RatioMetric;
    operatingCostRatioPct: RatioMetric;
    dsoDays: RatioMetric;
    dioDays: RatioMetric;
    currentRatio: RatioMetric;
    quickRatio: RatioMetric;
    cogsRatioPct: RatioMetric;
    shrinkageRatioPct: RatioMetric;
    cashRealizationPct: RatioMetric;
    inventoryTurnoverAnnualized: RatioMetric;
    dpoDays: RatioMetric;
    cashConversionCycleDays: RatioMetric;
    breakEvenSales: RatioMetric;
    udhaarSharePct: RatioMetric;
    avgBillValue: RatioMetric;
  };
  balanceSheetHealthy: {
    isBalanced: boolean;
    balanceDiff: string;
    unpricedSaleItemsCount: number;
  };
  alerts: {
    pendingUdhaarTotal: string;
    pendingUdhaarCustomers: number;
    overdueUdhaarTotal: string;
    supplierPayableTotal: string;
    supplierPayableCount: number;
    lowStockCount: number;
    deadStockCount: number;
    deadStockValue: string;
    unpricedSaleItemsCount: number;
    unpricedStockCount: number;
  };
}

export interface DashboardOperationsResponse {
  date: string;
  todayBilled: string;
  billCount: number;
  paymentSplit: {
    cash: string;
    upi: string;
    debitCard: string;
    creditCard: string;
    udhaar: string;
  };
  expectedDrawerCash: string;
  todayExpensesTotal: string;
  lowStockCount: number;
  pendingUdhaarTotal: string;
  pendingUdhaarCustomers: number;
  supplierPayableCount: number;
}

export interface StaffHomeResponse {
  myBillsTodayCount: number;
  myBilledTodayTotal: string;
  lowStockCount: number;
}

export function getCashFlow(
  businessId: string,
  params: { from?: string; to?: string } = {},
) {
  const sp = new URLSearchParams();
  if (params.from) sp.set("from", params.from);
  if (params.to) sp.set("to", params.to);
  const qs = sp.toString();
  return apiFetch<CashFlowResponse>(
    `/api/v1/businesses/${businessId}/accounting/cash-flow${qs ? `?${qs}` : ""}`,
  );
}

export function getDashboardHome(
  businessId: string,
  params: { from?: string; to?: string; granularity?: "day" | "week" } = {},
) {
  const sp = new URLSearchParams();
  if (params.from) sp.set("from", params.from);
  if (params.to) sp.set("to", params.to);
  if (params.granularity) sp.set("granularity", params.granularity);
  const qs = sp.toString();
  return apiFetch<DashboardHomeResponse>(
    `/api/v1/businesses/${businessId}/dashboard/home${qs ? `?${qs}` : ""}`,
  );
}

export function getDashboardOperations(businessId: string, date?: string) {
  const qs = date ? `?date=${encodeURIComponent(date)}` : "";
  return apiFetch<DashboardOperationsResponse>(
    `/api/v1/businesses/${businessId}/dashboard/operations${qs}`,
  );
}

export function getStaffHome(businessId: string) {
  return apiFetch<StaffHomeResponse>(
    `/api/v1/businesses/${businessId}/dashboard/staff-home`,
  );
}

export const USERNAME_PATTERN = /^[a-z0-9._-]{3,32}$/;

export function validatePassword(value: string): string | null {
  if (value.length < 12) return "Use at least 12 characters for the password.";
  if (new TextEncoder().encode(value).length > 72) {
    return "Use a password of at most 72 bytes.";
  }
  return null;
}
