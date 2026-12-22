import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Loader2, Minus, Plus, RotateCcw, Check, X } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';

interface AvatarCropModalProps {
  file: File | null;
  saving?: boolean;
  onCancel: () => void;
  onConfirm: (croppedFile: File) => void | Promise<void>;
}

const VIEW_PX = 260;
const OUTPUT_PX = 512;
const MIN_ZOOM = 1;
const MAX_ZOOM = 3;

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function getCroppedDimensions(natW: number, natH: number, zoom: number) {
  const baseScale = Math.max(VIEW_PX / natW, VIEW_PX / natH);
  const dispW = natW * baseScale * zoom;
  const dispH = natH * baseScale * zoom;
  const maxX = Math.max(0, (dispW - VIEW_PX) / 2);
  const maxY = Math.max(0, (dispH - VIEW_PX) / 2);
  return { dispW, dispH, maxX, maxY };
}

export function AvatarCropModal({ file, saving = false, onCancel, onConfirm }: AvatarCropModalProps) {
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const imgRef = useRef<HTMLImageElement | null>(null);
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  useEffect(() => {
    if (!file) {
      setImageUrl(null);
      setNatural(null);
      setZoom(1);
      setOffset({ x: 0, y: 0 });
      return;
    }
    const url = URL.createObjectURL(file);
    setImageUrl(url);
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const dims = natural ? getCroppedDimensions(natural.w, natural.h, zoom) : null;
  const clampedOffset = dims
    ? {
        x: clamp(offset.x, -dims.maxX, dims.maxX),
        y: clamp(offset.y, -dims.maxY, dims.maxY),
      }
    : { x: 0, y: 0 };

  const handleZoomChange = (nextZoomRaw: number) => {
    const nextZoom = clamp(Number(nextZoomRaw.toFixed(2)), MIN_ZOOM, MAX_ZOOM);
    setZoom(nextZoom);
    if (natural) {
      const nextDims = getCroppedDimensions(natural.w, natural.h, nextZoom);
      setOffset((prev) => ({
        x: clamp(prev.x, -nextDims.maxX, nextDims.maxX),
        y: clamp(prev.y, -nextDims.maxY, nextDims.maxY),
      }));
    }
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dims || saving) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: clampedOffset.x,
      origY: clampedOffset.y,
    };
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragRef.current || !dims) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    setOffset({
      x: clamp(dragRef.current.origX + dx, -dims.maxX, dims.maxX),
      y: clamp(dragRef.current.origY + dy, -dims.maxY, dims.maxY),
    });
  };

  const handlePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (dragRef.current) {
      e.currentTarget.releasePointerCapture?.(e.pointerId);
      dragRef.current = null;
    }
  };

  const handleSave = async () => {
    if (!file || !imgRef.current || !dims) return;

    const canvas = document.createElement('canvas');
    canvas.width = OUTPUT_PX;
    canvas.height = OUTPUT_PX;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      await onConfirm(file);
      return;
    }

    const left = (VIEW_PX - dims.dispW) / 2 + clampedOffset.x;
    const top = (VIEW_PX - dims.dispH) / 2 + clampedOffset.y;
    const ratio = OUTPUT_PX / VIEW_PX;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, OUTPUT_PX, OUTPUT_PX);
    ctx.drawImage(
      imgRef.current,
      left * ratio,
      top * ratio,
      dims.dispW * ratio,
      dims.dispH * ratio,
    );

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.92),
    );
    if (!blob) {
      await onConfirm(file);
      return;
    }
    const baseName = file.name.replace(/\.[^.]+$/, '') || 'avatar';
    const croppedFile = new File([blob], `${baseName}.jpg`, { type: 'image/jpeg' });
    await onConfirm(croppedFile);
  };

  const left = dims ? (VIEW_PX - dims.dispW) / 2 + clampedOffset.x : 0;
  const top = dims ? (VIEW_PX - dims.dispH) / 2 + clampedOffset.y : 0;

  return (
    <Dialog open={Boolean(file)} onOpenChange={(open) => !open && !saving && onCancel()}>
      <DialogContent className="w-[calc(100vw-2rem)] max-w-sm rounded-3xl p-5 sm:p-6">
        <DialogHeader className="text-center sm:text-center space-y-1 px-7">
          <DialogTitle className="text-base sm:text-lg font-semibold">Adjust Profile Photo</DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            Drag to position and use the slider to crop inside the circle grid.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col items-center gap-4 py-1 w-full min-w-0">
          {/* Interactive Crop Viewport */}
          <div
            data-testid="avatar-crop-viewport"
            style={{ width: VIEW_PX, height: VIEW_PX }}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className="relative rounded-2xl overflow-hidden bg-black/90 border border-border touch-none select-none cursor-grab active:cursor-grabbing shrink-0"
          >
            {imageUrl && (
              <img
                ref={imgRef}
                src={imageUrl}
                alt="Crop preview"
                draggable={false}
                onLoad={(e) => {
                  const target = e.currentTarget;
                  if (target.naturalWidth && target.naturalHeight) {
                    setNatural({ w: target.naturalWidth, h: target.naturalHeight });
                  }
                }}
                style={
                  dims
                    ? {
                        width: dims.dispW,
                        height: dims.dispH,
                        transform: `translate(${left}px, ${top}px)`,
                      }
                    : { width: VIEW_PX, height: VIEW_PX, objectFit: 'cover' }
                }
                className="max-w-none pointer-events-none select-none block"
              />
            )}

            {/* Circular Crop Mask + Rule-of-Thirds Alignment Grid */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-full border-2 border-white/90"
              style={{ boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.58)' }}
            >
              <div className="absolute inset-x-0 top-1/3 h-px bg-white/30" />
              <div className="absolute inset-x-0 top-2/3 h-px bg-white/30" />
              <div className="absolute inset-y-0 left-1/3 w-px bg-white/30" />
              <div className="absolute inset-y-0 left-2/3 w-px bg-white/30" />
            </div>
          </div>

          {/* Zoom Controls (- / slider / + / reset) */}
          <div className="w-full max-w-[260px] flex items-center gap-2">
            <button
              type="button"
              aria-label="Zoom out"
              onClick={() => handleZoomChange(zoom - 0.2)}
              disabled={zoom <= MIN_ZOOM || saving}
              className="h-8 w-8 rounded-lg border border-border bg-background flex items-center justify-center text-foreground hover:bg-muted disabled:opacity-40 shrink-0"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <input
              type="range"
              aria-label="Zoom photo"
              min={MIN_ZOOM}
              max={MAX_ZOOM}
              step={0.05}
              value={zoom}
              disabled={saving}
              onChange={(e) => handleZoomChange(Number(e.target.value))}
              className="flex-1 accent-primary cursor-pointer"
            />
            <button
              type="button"
              aria-label="Zoom in"
              onClick={() => handleZoomChange(zoom + 0.2)}
              disabled={zoom >= MAX_ZOOM || saving}
              className="h-8 w-8 rounded-lg border border-border bg-background flex items-center justify-center text-foreground hover:bg-muted disabled:opacity-40 shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              aria-label="Reset crop"
              title="Reset framing"
              disabled={saving}
              onClick={() => {
                setZoom(1);
                setOffset({ x: 0, y: 0 });
              }}
              className="h-8 w-8 rounded-lg border border-border bg-background flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="flex flex-col-reverse sm:flex-row gap-2 pt-1 w-full">
          <Button
            type="button"
            variant="outline"
            onClick={onCancel}
            disabled={saving}
            className="w-full sm:flex-1 h-10 rounded-xl gap-1.5"
          >
            <X className="w-4 h-4" /> Cancel
          </Button>
          <Button
            type="button"
            onClick={handleSave}
            disabled={saving || !dims}
            className="w-full sm:flex-1 h-10 rounded-xl gap-1.5 font-semibold"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
            {saving ? 'Uploading…' : 'Apply & Save'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
