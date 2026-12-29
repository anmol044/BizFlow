import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useMutation } from "@tanstack/react-query";
import { Printer, Download, Copy, MessageCircle } from "lucide-react";
import type { Invoice } from "./History";
import { price } from "./draft";
import { api } from "../inventory/api";
import { shareText, stamp, whatsappLink } from "./shareReceipt";
import "./receipts.css";

const sizes = ["A4", "80", "58"] as const;
type Size = (typeof sizes)[number];
function Paper({ bill: s, format }: { bill: Invoice; format: Size }) {
  return (
    <article
      className="receipt-paper"
      data-paper={format}
      aria-label="Invoice preview"
    >
      <div className="receipt-brand">
        <strong>{s.seller}</strong>
        {s.receiptTagline && <div>{s.receiptTagline}</div>}
        {s.address && <div>{s.address}</div>}
        {s.sellerPhone && <div>Phone {s.sellerPhone}</div>}
        {s.sellerGstin && <div>GSTIN {s.sellerGstin}</div>}
      </div>
      <div className="receipt-between">
        <strong>{s.number}</strong>
        <strong>{s.status}</strong>
      </div>
      <div>{stamp(s.createdAt)}</div>
      <div>Customer · {s.customer || "Walk-in"}</div>
      {s.cancelledAt && (
        <p className="receipt-void">
          CANCELLED · {stamp(s.cancelledAt)} · {s.reason}. Verify refunds
          separately.
        </p>
      )}
      <div className="receipt-items">
        <div className="receipt-between">
          <b>Items</b>
          <b>Amount</b>
        </div>
        {s.items.map((i) => (
          <div className="receipt-line" key={i.sku}>
            <div>
              <strong>{i.name}</strong> · {i.sku}
            </div>
            <div className="receipt-between">
              <span>
                {i.quantity} {i.unit} × {price(i.price)}
              </span>
              <b>{price(i.amount)}</b>
            </div>
            {(i.discount !== "0.00" || i.tax !== "0.00") && (
              <div>
                Discount {price(i.discount)} · Tax {i.taxRate}% {price(i.tax)}
              </div>
            )}
          </div>
        ))}
      </div>
      <div className="receipt-totals">
        {s.originalTotal && <div>Original {price(s.originalTotal)}</div>}
        {s.notes?.map((n) => (
          <div key={n.number}>
            {n.number} · Credit {price(n.amount)} · Refund {price(n.refund)} ·
            Restored {price(n.restored)} · Exchange {price(n.applied)}
          </div>
        ))}
        <div className="receipt-between receipt-total">
          <b>{s.cancelledAt ? "Original total" : "Invoice total"}</b>
          <b>{price(s.total)}</b>
        </div>
        <div>{s.amountWords}</div>
        <div className="receipt-between">
          <b>Net paid</b>
          <b>{price(s.paid)}</b>
        </div>
        <div className="receipt-between">
          <b>Balance due</b>
          <b>{price(s.due)}</b>
        </div>
        {s.dueDate && s.due !== "0.00" && <div>Due by {s.dueDate}</div>}
      </div>
      {s.payments.map((p) => (
        <div className="receipt-between" key={p.id}>
          <span>
            {p.amount.startsWith("-") ? "Reversal · " : ""}
            {p.method} · {stamp(p.createdAt)}
          </span>
          <b>
            {p.amount.startsWith("-") ? "−" : ""}
            {price(p.amount.replace("-", ""))}
          </b>
        </div>
      ))}
      {s.cashTendered && s.cashTendered !== "0.00" && (
        <div>
          Cash tendered {price(s.cashTendered)} · Change {price(s.cashChange)}
        </div>
      )}
      {!s.cancelledAt && s.receiptFooter && (
        <div className="receipt-footer">{s.receiptFooter}</div>
      )}
    </article>
  );
}

export function ReceiptTools({ bill, path }: { bill: Invoice; path: string }) {
  const [format, setFormat] = useState<Size>("A4");
  const dialog = useRef<HTMLDialogElement>(null);
  const [copy, setCopy] = useState("");
  const text = shareText(bill);
  const pdf = useMutation({
    mutationFn: async (size: Size) => {
      await api(path);
      const r = await fetch(
        (import.meta.env.VITE_API_URL ?? "http://localhost:4000") +
          "/api/v1" +
          path +
          "/pdf?format=" +
          size,
        { credentials: "include" },
      );
      if (!r.ok || !r.headers.get("content-type")?.includes("application/pdf"))
        throw Error("Unable to download invoice");
      const url = URL.createObjectURL(await r.blob()),
        link = document.createElement("a");
      link.href = url;
      link.download =
        bill.number + (size === "A4" ? "" : "-" + size + "mm") + ".pdf";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    },
  });
  return (
    <>
      <div className="receipt-controls">
        <div className="receipt-actions" role="group" aria-label="Paper size">
          {sizes.map((size) => (
            <button
              key={size}
              type="button"
              aria-pressed={format === size}
              onClick={() => setFormat(size)}
            >
              {size === "A4" ? size : size + " mm"}
            </button>
          ))}
        </div>
        <div className="receipt-actions">
          <button
            type="button"
            className="primary"
            onClick={() => window.print()}
          >
            <Printer size={16} />
            Print
          </button>
          <button
            type="button"
            disabled={pdf.isPending}
            onClick={() => pdf.mutate(format)}
          >
            <Download size={16} />
            Download PDF
          </button>
          <button
            type="button"
            onClick={() => {
              setCopy("");
              dialog.current?.showModal();
            }}
          >
            <MessageCircle size={16} />
            Share receipt
          </button>
        </div>
      </div>
      {pdf.error && <p role="alert">{pdf.error.message}</p>}
      <p className="receipt-tip">
        Print preview ·{" "}
        {format === "A4"
          ? "A4"
          : "Select " +
            format +
            " mm roll paper and 100% scale in the printer settings."}
      </p>
      <div className="receipt-stage">
        <Paper bill={bill} format={format} />
      </div>
      <dialog ref={dialog} aria-label="Share receipt">
        <div className="row">
          <h2>Share receipt</h2>
          <button onClick={() => dialog.current?.close()}>Close</button>
        </div>
        <p>
          Review this summary before sharing. Opening WhatsApp passes the text
          to WhatsApp. Choose the recipient and send it there.
        </p>
        <textarea
          readOnly
          aria-label="Receipt message"
          rows={10}
          value={text}
        />
        <div className="receipt-actions">
          <button
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(text);
                setCopy("Receipt copied.");
              } catch {
                setCopy("Select and copy the message above.");
              }
            }}
          >
            <Copy size={16} />
            Copy text
          </button>
          <button
            className="primary"
            onClick={() =>
              window.open(whatsappLink(text), "_blank", "noopener,noreferrer")
            }
          >
            Open WhatsApp
          </button>
        </div>
        <p role="status">{copy}</p>
      </dialog>
      {createPortal(
        <div className="receipt-print" aria-hidden="true">
          <style>
            {format === "A4"
              ? "@page {size:A4;margin:12mm}"
              : "@page {size:auto;margin:0}"}
          </style>
          <Paper bill={bill} format={format} />
        </div>,
        document.body,
      )}
    </>
  );
}
