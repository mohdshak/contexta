import { useEffect, useRef, useState } from "react";
import { compressImageDataUrl } from "../lib/image";
import type { CropSnapshotPayload } from "../types";

interface DragRect {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
}

export function CropOverlay() {
  const [snapshot, setSnapshot] = useState<CropSnapshotPayload | null>(null);
  const [drag, setDrag] = useState<DragRect | null>(null);
  const [busy, setBusy] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    let active = true;
    const unsub = window.contexta.onCropSnapshot((payload) => {
      if (active) setSnapshot(payload);
    });

    void window.contexta.getCropSnapshot().then((existing) => {
      if (active && existing) setSnapshot(existing);
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        void window.contexta.cancelRegionCrop();
      }
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      active = false;
      unsub();
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  const rect = drag
    ? {
        x: Math.min(drag.startX, drag.endX),
        y: Math.min(drag.startY, drag.endY),
        w: Math.abs(drag.endX - drag.startX),
        h: Math.abs(drag.endY - drag.startY),
      }
    : null;

  async function finalizeSelection(sel: { x: number; y: number; w: number; h: number }) {
    if (!snapshot || busy) return;
    if (sel.w < 12 || sel.h < 12) {
      setDrag(null);
      return;
    }

    setBusy(true);
    try {
      const imgEl = imgRef.current;
      const naturalW = imgEl?.naturalWidth || snapshot.displayWidth;
      const naturalH = imgEl?.naturalHeight || snapshot.displayHeight;
      const scaleX = naturalW / window.innerWidth;
      const scaleY = naturalH / window.innerHeight;

      const compressed = await compressImageDataUrl(snapshot.dataUrl, {
        maxWidth: 1440,
        quality: 0.75,
        crop: {
          sx: sel.x * scaleX,
          sy: sel.y * scaleY,
          sw: sel.w * scaleX,
          sh: sel.h * scaleY,
        },
      });

      await window.contexta.submitRegionCrop(compressed);
    } catch (err) {
      console.error("Crop failed:", err);
      await window.contexta.cancelRegionCrop();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="relative w-screen h-screen overflow-hidden cursor-crosshair select-none bg-black"
      onMouseDown={(e) => {
        if (e.button !== 0 || busy) return;
        setDrag({
          startX: e.clientX,
          startY: e.clientY,
          endX: e.clientX,
          endY: e.clientY,
        });
      }}
      onMouseMove={(e) => {
        if (!drag || busy) return;
        setDrag((prev) => (prev ? { ...prev, endX: e.clientX, endY: e.clientY } : null));
      }}
      onMouseUp={() => {
        if (!rect || busy) return;
        void finalizeSelection(rect);
      }}
    >
      {snapshot && (
        <img
          ref={imgRef}
          src={snapshot.dataUrl}
          alt="Screen capture"
          draggable={false}
          className="absolute inset-0 w-full h-full object-fill pointer-events-none"
        />
      )}

      {/* Dimmed backdrop */}
      <div className="absolute inset-0 bg-slate-950/45 pointer-events-none" />

      {/* Selection cutout highlight */}
      {rect && rect.w > 2 && rect.h > 2 && (
        <div
          className="absolute border-2 border-indigo-400 bg-indigo-400/10 shadow-[0_0_0_9999px_rgba(2,6,23,0.45)] pointer-events-none"
          style={{
            left: rect.x,
            top: rect.y,
            width: rect.w,
            height: rect.h,
          }}
        >
          <span className="absolute -top-7 left-0 rounded-md bg-slate-900/90 border border-slate-700 px-2 py-0.5 text-[11px] font-mono text-indigo-200 whitespace-nowrap">
            {Math.round(rect.w)} × {Math.round(rect.h)}
          </span>
        </div>
      )}

      {/* Instruction pill */}
      <div className="fixed top-5 left-1/2 -translate-x-1/2 flex items-center gap-3 rounded-full border border-white/15 bg-slate-950/85 backdrop-blur-xl px-4 py-1.5 text-xs text-slate-200 shadow-2xl pointer-events-auto">
        <span className="h-2 w-2 rounded-full bg-indigo-400 animate-pulse" />
        <span>Drag to capture a region</span>
        <span className="text-slate-500">·</span>
        <button
          type="button"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={() => void window.contexta.cancelRegionCrop()}
          className="text-slate-400 hover:text-white transition"
        >
          Esc to cancel
        </button>
      </div>
    </div>
  );
}

