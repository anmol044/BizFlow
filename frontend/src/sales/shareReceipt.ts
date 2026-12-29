import type { Invoice } from "./History";
import { price } from "./draft";
export function stamp(time: string) {
  return (
    new Date(time).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }) + " IST"
  );
}
const clean = (text: string) => text.replace(/\s+/g, " ").trim();
export function shareText(s: Invoice) {
  const header = [
    clean(s.seller),
    s.number + " · " + s.status,
    stamp(s.createdAt),
  ];
  const tail = [
    ...(s.originalTotal
      ? [
          "Original " + price(s.originalTotal),
          "After returns " + price(s.total),
        ]
      : ["Total " + price(s.total)]),
    "Paid " + price(s.paid),
    "Due " + price(s.due),
  ];
  if (s.cancelledAt) tail.push("Cancelled. Verify refunds separately.");
  else if (s.dueDate && s.due !== "0.00") tail.push("Due by " + s.dueDate);
  const items: string[] = [];
  for (const item of s.items) {
    const line =
      clean(item.name) +
      " · " +
      item.quantity +
      " " +
      clean(item.unit) +
      " · " +
      price(item.amount);
    if (
      encodeURIComponent([...header, ...items, line, ...tail].join("\n"))
        .length > 1550
    )
      break;
    items.push(line);
  }
  if (items.length < s.items.length)
    items.push(
      "+" + (s.items.length - items.length) + " more items. See full invoice.",
    );
  return [...header, "", ...items, "", ...tail].join("\n");
}
export function whatsappLink(text: string) {
  return "https://wa.me/?text=" + encodeURIComponent(text);
}
