import { useEffect, useRef, useState } from "react";
type Detector = new () => {
  detect(video: HTMLVideoElement): Promise<{ rawValue: string }[]>;
};
const DetectorAPI = (window as Window & { BarcodeDetector?: Detector })
  .BarcodeDetector;
export function Camera({ onRead }: { onRead: (code: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!open || !DetectorAPI) return;
    const detector = DetectorAPI;
    let disposed = false,
      stream: MediaStream | undefined,
      timer: number | undefined;
    function stop() {
      stream?.getTracks().forEach((t) => t.stop());
    }
    function failed() {
      if (!disposed) {
        setOpen(false);
        setError("Camera unavailable. Type a barcode or use a USB scanner.");
      }
    }
    async function start() {
      const reader = new detector();
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
      const element = video.current;
      if (disposed || !element) {
        stop();
        return;
      }
      element.srcObject = stream;
      await element.play();
      async function scan() {
        if (disposed || !element) return;
        const [hit] = await reader.detect(element);
        if (disposed) return;
        if (hit?.rawValue.trim() && hit.rawValue.length <= 100) {
          setOpen(false);
          onRead(hit.rawValue.trim());
          return;
        }
        timer = window.setTimeout(() => void scan().catch(failed), 250);
      }
      await scan();
    }
    void start().catch(failed);
    return () => {
      disposed = true;
      window.clearTimeout(timer);
      stop();
    };
  }, [open, onRead]);
  if (!DetectorAPI || !navigator.mediaDevices?.getUserMedia) return null;
  return (
    <div>
      <button
        type="button"
        onClick={() => {
          setError("");
          setOpen(!open);
        }}
      >
        {open ? "Stop camera" : "Scan with camera"}
      </button>
      {open && (
        <video
          className="w-full max-w-sm mt-2 rounded-lg"
          aria-label="Barcode camera"
          ref={video}
          muted
          playsInline
        />
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
export function BarcodeLookup({ find }: { find: (value: string) => void }) {
  const [value, setValue] = useState("");
  return (
    <form
      className="mb-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (value.trim()) find(value.trim());
      }}
    >
      <label>
        Exact barcode
        <input
          type="text"
          placeholder="Scan or enter a barcode"
          required
          maxLength={100}
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <button>Look up barcode</button>
        <Camera onRead={setValue} />
      </div>
    </form>
  );
}
