const ONES = [
  "",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
  "Eleven",
  "Twelve",
  "Thirteen",
  "Fourteen",
  "Fifteen",
  "Sixteen",
  "Seventeen",
  "Eighteen",
  "Nineteen",
];

const TENS = [
  "",
  "",
  "Twenty",
  "Thirty",
  "Forty",
  "Fifty",
  "Sixty",
  "Seventy",
  "Eighty",
  "Ninety",
];

function twoDigits(n: number): string {
  if (n < 20) return ONES[n];
  const t = Math.floor(n / 10);
  const o = n % 10;
  return o === 0 ? TENS[t] : `${TENS[t]} ${ONES[o]}`;
}

function threeDigits(n: number): string {
  const h = Math.floor(n / 100);
  const rem = n % 100;
  if (h === 0) return twoDigits(rem);
  if (rem === 0) return `${ONES[h]} Hundred`;
  return `${ONES[h]} Hundred ${twoDigits(rem)}`;
}

function integerToIndianWords(num: bigint): string {
  if (num === 0n) return "Zero";
  const parts: string[] = [];
  let n = num;

  const crore = n / 10000000n;
  if (crore > 0n) {
    parts.push(`${integerToIndianWords(crore)} Crore`);
    n %= 10000000n;
  }

  const lakh = n / 100000n;
  if (lakh > 0n) {
    parts.push(`${twoDigits(Number(lakh))} Lakh`);
    n %= 100000n;
  }

  const thousand = n / 1000n;
  if (thousand > 0n) {
    parts.push(`${twoDigits(Number(thousand))} Thousand`);
    n %= 1000n;
  }

  if (n > 0n) {
    parts.push(threeDigits(Number(n)));
  }

  return parts.join(" ");
}

export function amountToIndianWords(paise: bigint): string {
  const abs = paise < 0n ? -paise : paise;
  const rupees = abs / 100n;
  const cents = Number(abs % 100n);
  const rupeePart =
    rupees === 1n ? "Rupee One" : `Rupees ${integerToIndianWords(rupees)}`;
  if (cents === 0) return `${rupeePart} Only`;
  return `${rupeePart} and ${twoDigits(cents)} ${cents === 1 ? "Paisa" : "Paise"} Only`;
}
