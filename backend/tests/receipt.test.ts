import { it, expect } from "vitest";
import { amountToIndianWords } from "../src/amountToWords.js";
it("spells exact INR totals with Indian grouping and paise", () => {
  expect(amountToIndianWords(0n)).toBe("Rupees Zero Only");
  expect(amountToIndianWords(101n)).toBe("Rupee One and One Paisa Only");
  expect(amountToIndianWords(123456789n)).toBe(
    "Rupees Twelve Lakh Thirty Four Thousand Five Hundred Sixty Seven and Eighty Nine Paise Only",
  );
  expect(amountToIndianWords(1000000000n)).toBe("Rupees One Crore Only");
  expect(amountToIndianWords(900719925474099301n)).toMatch(
    /Ninety Three and One Paisa Only$/,
  );
});
