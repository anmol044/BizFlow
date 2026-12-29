import PDFDocument from "pdfkit";
import { createRequire } from "node:module";
import type { Invoice } from "./invoices.js";
const resolve = createRequire(import.meta.url).resolve;
export function invoicePdf(
  bill: Invoice,
  format: "A4" | "58" | "80" = "A4",
): Promise<Buffer> {
  return new Promise((done, reject) => {
    const doc = new PDFDocument({
      autoFirstPage: format === "A4",
      size: "A4",
      margin: 36,
      info: { Title: bill.number },
    });
    const chunks: Buffer[] = [];
    doc
      .on("data", (b) => chunks.push(b))
      .on("end", () => done(Buffer.concat(chunks)))
      .on("error", reject);
    for (const [key, weight] of [
      ["normal", "400"],
      ["bold", "700"],
    ])
      doc.registerFont(
        key,
        resolve(
          "@fontsource/noto-sans/files/noto-sans-latin-" +
            weight +
            "-normal.woff",
        ),
      );
    if (format !== "A4") {
      thermal(doc, bill, Number(format));
      doc.end();
      return;
    }
    const ink = "#20271c",
      muted = "#516047";
    let y = 0,
      page = 0;
    function header() {
      if (page++) doc.addPage();
      doc.roundedRect(36, 32, 523, 52, 10).fill("#e5efcf");
      doc
        .font("bold")
        .fontSize(17)
        .fillColor(ink)
        .text("Sales invoice", 50, 47);
      doc.fontSize(13).text(bill.number + "   ·   " + bill.status, 270, 50, {
        align: "right",
        width: 274,
      });
      doc
        .font("normal")
        .fontSize(9)
        .fillColor(muted)
        .text("Amounts in INR  ·  Page " + page, 36, 781);
      y = 99;
    }
    function block(text: string, size = 10, bold = false) {
      doc.font(bold ? "bold" : "normal").fontSize(size);
      if (y + doc.heightOfString(text, { width: 523 }) > 760) {
        header();
        doc.font(bold ? "bold" : "normal").fontSize(size);
      }
      doc.fillColor(ink).text(text, 36, y, { width: 523 });
      y = doc.y + 6;
    }
    header();
    block(bill.seller, 14, true);
    if (bill.receiptTagline) block(bill.receiptTagline);
    if (bill.address) block(bill.address);
    if (bill.sellerPhone) block("Phone " + bill.sellerPhone);
    if (bill.sellerGstin) block("GSTIN " + bill.sellerGstin);
    const stamp = (d: Date) =>
      d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });
    block(
      stamp(bill.createdAt) +
        " IST   ·   Customer: " +
        (bill.customer || "Walk-in"),
    );
    const widths = [146, 77, 77, 71, 73, 79];
    function row(values: string[], head = false) {
      const options = (i: number) => ({
        width: widths[i] - 10,
        align: i ? ("right" as const) : ("left" as const),
      });
      doc.font(head ? "bold" : "normal").fontSize(9);
      const height =
        14 +
        Math.max(...values.map((s, i) => doc.heightOfString(s, options(i))));
      if (y + height > 760 && !head) {
        header();
        tableHead();
        doc.font("normal").fontSize(9);
      }
      if (head) doc.rect(36, y, 523, height).fill("#edf0fa");
      let x = 41;
      values.forEach((s, i) => {
        doc.fillColor(ink).text(s, x, y + 6, options(i));
        x += widths[i];
      });
      y += height;
      doc.moveTo(36, y).lineTo(559, y).strokeColor("#e3e8dc").stroke();
    }
    function tableHead() {
      row(
        [
          "Product / SKU",
          "Quantity",
          "Unit price",
          "Discount",
          "Tax",
          "Amount",
        ],
        true,
      );
    }
    tableHead();
    for (const i of bill.items)
      row([
        i.name + "\n" + i.sku,
        i.quantity + " " + i.unit,
        i.price,
        i.discount,
        i.tax + "\n" + i.taxRate + "%",
        i.amount,
      ]);
    if (y > 650) header();
    y += 15;
    if (bill.originalTotal) block("Original INR " + bill.originalTotal);
    for (const n of bill.notes)
      block(
        n.number +
          "  Credit INR " +
          n.amount +
          " | Due reduction " +
          n.reduced +
          " | Store credit " +
          n.restored +
          " | Exchange " +
          n.applied +
          " | Refund " +
          n.method +
          " " +
          n.refund,
      );
    block("Invoice total   INR " + bill.total, 14, true);
    block(
      "Net paid   " + bill.paid + "     ·     Balance due   " + bill.due,
      11,
      true,
    );
    block(bill.amountWords, 10, true);
    if (bill.dueDate && bill.due !== "0.00") block("Due by " + bill.dueDate);
    if (bill.cancelledAt)
      block("Cancelled " + stamp(bill.cancelledAt) + " IST · " + bill.reason);
    block("Payment records", 10, true);
    if (bill.cashTendered && bill.cashTendered !== "0.00")
      block(
        "Cash tendered INR " +
          bill.cashTendered +
          "   Change INR " +
          bill.cashChange,
      );
    if (!bill.payments.length)
      block(
        bill.total === "0.00"
          ? "No payment required"
          : "Credit · No payment collected",
      );
    for (const p of bill.payments)
      block(
        stamp(p.createdAt) +
          " IST   " +
          (p.reversalOf ? "Reversal · " : "") +
          p.method +
          "   " +
          p.amount,
      );
    if (bill.cancelledAt)
      block("Reversals are accounting entries. Verify any refunds separately.");
    if (bill.receiptFooter && !bill.cancelledAt) block(bill.receiptFooter);
    doc.end();
  });
}

function thermal(doc: PDFKit.PDFDocument, b: Invoice, mm: number) {
  const paper = (mm * 72) / 25.4,
    margin = 9,
    width = paper - 2 * margin;
  const lines: {
    text: string;
    bold: boolean;
    size: number;
    align: "left" | "center" | "right";
    height: number;
  }[] = [];
  doc.x = 0;
  doc.y = 0;
  function line(
    text: string | null | undefined,
    bold = false,
    align: "left" | "center" | "right" = "left",
    size = mm === 58 ? 8 : 9,
  ) {
    if (!text) return;
    doc.font(bold ? "bold" : "normal").fontSize(size);
    lines.push({
      text,
      bold,
      size,
      align,
      height: Math.ceil(doc.heightOfString(text, { width, align })) + 3,
    });
  }
  line(b.seller, true, "center", 12);
  line(b.receiptTagline, false, "center");
  line(b.address, false, "center");
  line(b.sellerPhone, false, "center");
  if (b.sellerGstin) line("GSTIN " + b.sellerGstin, false, "center");
  line(b.number + " / " + b.status, true, "center");
  line(
    b.createdAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) + " IST",
    false,
    "center",
  );
  line("Customer: " + (b.customer || "Walk-in"));
  line("ITEMS / INR", true);
  for (const i of b.items) {
    line(i.name + " / " + i.sku, true);
    line(
      i.quantity + " " + i.unit + " x " + i.price + "    " + i.amount,
      true,
      "right",
    );
    if (i.discount !== "0.00" || i.tax !== "0.00")
      line("Discount " + i.discount + "   Tax " + i.taxRate + "% " + i.tax);
  }
  if (b.originalTotal) line("Original " + b.originalTotal);
  for (const n of b.notes)
    line(
      n.number +
        " Credit " +
        n.amount +
        " Refund " +
        n.method +
        " " +
        n.refund +
        " Restored " +
        n.restored +
        " Exchange " +
        n.applied,
    );
  line("TOTAL INR " + b.total, true, "right", 11);
  line(b.amountWords);
  line("Paid " + b.paid + "   Due " + b.due, true);
  if (b.dueDate && b.due !== "0.00") line("Due by " + b.dueDate);
  for (const p of b.payments)
    line((p.reversalOf ? "Reversal " : "") + p.method + "   " + p.amount);
  if (b.cashTendered && b.cashTendered !== "0.00")
    line("Cash tendered " + b.cashTendered + "   Change " + b.cashChange);
  if (b.cancelledAt) {
    line("CANCELLED / " + b.reason, true);
    line("Verify refunds separately.");
  } else line(b.receiptFooter, false, "center");
  // Measure each strip before adding its page. Limit long rolls below the PDF page-size ceiling.
  while (lines.length) {
    let height = 0,
      count = 0;
    while (count < lines.length && height + lines[count].height < 12000) {
      height += lines[count++].height;
    }
    if (!count) throw Error("Receipt block exceeds page size");
    doc.addPage({ size: [paper, height + 2 * margin], margin: 0 });
    let y = margin;
    for (const row of lines.splice(0, count)) {
      doc
        .font(row.bold ? "bold" : "normal")
        .fontSize(row.size)
        .text(row.text, margin, y, { width, align: row.align });
      y += row.height;
    }
  }
}
