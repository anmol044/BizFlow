export const names = ["Tea|चाय|ચા", "Milk|दूध|દૂધ", "Biscuits|बिस्कुट|બિસ્કિટ"],
  price = [120, 32, 25],
  cost = [90, 25, 18],
  channels = ["Cash|नकद|રોકડ", "UPI", "Udhaar|उधार|ઉધાર"],
  labels = [
    "Sales|बिक्री|વેચાણ",
    "Est. profit|अनुमानित लाभ|અંદાજિત નફો",
    "Udhaar|उधार|ઉધાર",
    "Expenses|खर्च|ખર્ચ",
  ];
export const journey = [
  [
    "08:00",
    "Open the shop|दुकान खोलें|દુકાન ખોલો",
    "Confirm the opening float before billing.|बिलिंग से पहले शुरुआती नकद जाँचें।|બિલિંગ પહેલાં શરૂઆતની રોકડ તપાસો.",
    "Opening cash|शुरुआती नकद|શરૂઆતની રોકડ",
    "₹1,250",
  ],
  [
    "11:30",
    "Make a sale|बिक्री करें|વેચાણ કરો",
    "Collect cash and update stock together.|नकद लें और स्टॉक अपडेट करें।|રોકડ લો અને સ્ટોક અપડેટ કરો.",
    "Cash sale|नकद बिक्री|રોકડ વેચાણ",
    "+ ₹209",
  ],
  [
    "15:00",
    "Track Udhaar|उधार का हिसाब|ઉધારનો હિસાબ",
    "Add a credit sale to the customer ledger.|उधार बिक्री ग्राहक के खाते में जोड़ें।|ઉધાર વેચાણ ગ્રાહકના ખાતામાં ઉમેરો.",
    "Outstanding|बकाया|બાકી",
    "₹320",
  ],
  [
    "21:00",
    "Count the drawer|गल्ला गिनें|ગલ્લો ગણો",
    "Compare counted cash with the expected total. Udhaar stays separate.|नकद को अपेक्षित राशि से मिलाएँ। उधार अलग रहता है।|રોકડ સરખાવો. ઉધાર અલગ રહે છે.",
    "Expected cash|अपेक्षित नकद|અપેક્ષિત રોકડ",
    "₹1,459",
  ],
] as const;
export const sliderData = [
  ["Bills per day|रोज़ के बिल|દૈનિક બિલ", 1, 300, 60],
  ["Seconds saved per bill|प्रति बिल बचाए सेकंड|દર બિલે બચેલી સેકન્ડ", 0, 120, 30],
  ["Workdays per month|महीने में काम के दिन|મહિનામાં કામના દિવસ", 1, 31, 26],
] as const;
export type Demo = {
  cart: number[];
  method: number;
  bills: { items: number[]; method: number }[];
  paid: boolean;
  closed: boolean;
  expenses: number;
};
export function initial(): Demo {
  return {
    cart: [1, 2, 1],
    method: 0,
    bills: [],
    paid: false,
    closed: false,
    expenses: 0,
  };
}
function amount(items: number[], rates: number[]) {
  return items.reduce((a, v, i) => a + v * rates[i], 0);
}
export function summary(state: Demo) {
  const amounts = [1250 - state.expenses, 850, 0],
    stock = [8, 12, 9];
  let sales = 850,
    profit = 210 - state.expenses;
  for (const bill of state.bills) {
    const value = amount(bill.items, price);
    sales += value;
    profit += value - amount(bill.items, cost);
    amounts[bill.method] += value;
    bill.items.forEach((v, i) => (stock[i] -= v));
  }
  return { amounts, stock, sales, profit, total: amount(state.cart, price) };
}
type Action =
  | { type: "reset" | "close" | "expense" | "refund" | "pay" }
  | { type: "method"; index: number }
  | { type: "change"; index: number; delta: 1 | -1 };
export function simulate(state: Demo, action: Action): Demo {
  if (action.type === "reset") return initial();
  if (state.closed) return state;
  const { amounts, stock, total } = summary(state);
  switch (action.type) {
    case "close":
      return { ...state, closed: true };
    case "expense":
      return amounts[0] >= 50
        ? { ...state, expenses: state.expenses + 50 }
        : state;
    case "refund":
      return state.bills.length
        ? { ...state, bills: state.bills.slice(0, -1), paid: false }
        : state;
    case "pay":
      if (state.paid)
        return {
          ...state,
          paid: false,
          cart: initial().cart.map((v, i) => Math.min(v, stock[i])),
        };
      if (!total || state.cart.some((v, i) => v > stock[i])) return state;
      return {
        ...state,
        paid: true,
        bills: [...state.bills, { items: state.cart, method: state.method }],
      };
    case "method":
      return !state.paid && channels[action.index]
        ? { ...state, method: action.index }
        : state;
    case "change": {
      const next = state.cart[action.index] + action.delta;
      if (state.paid || !(next >= 0 && next <= stock[action.index]))
        return state;
      return {
        ...state,
        cart: state.cart.map((v, i) => (i === action.index ? next : v)),
      };
    }
  }
  return state;
}
export function hoursSaved(values: number[]) {
  return (values.reduce((a, b) => a * b, 1) / 3600).toFixed(1);
}
export const weekly = [590, 870, 710, 1020, 920, 780];
