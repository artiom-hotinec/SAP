'use client';

import { useEffect, useRef, useState } from 'react';
import { baseScale, clampOffset } from '../model/crop-image';
import type { CropState } from '../model/crop-image';

const FRAME_W = 320;
const FRAME_H = 240;
export const CIRCLE = 176;

export interface PhotoCropperProps {
  /** Object URL of the chosen photo. */
  src: string;
  state: CropState;
  onStateChange: (state: CropState) => void;
  /** The decoded photo (for cropping), or `null` if the browser can't show it (e.g. TIFF). */
  onImage: (image: HTMLImageElement | null) => void;
}

/** Photo in a frame with a round window: drag to reposition, slider to zoom (Figma 4036-31434). */
export function PhotoCropper({
  src,
  state,
  onStateChange,
  onImage,
}: PhotoCropperProps) {
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [failed, setFailed] = useState(false);
  const drag = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const img = new Image();

    img.onload = () => {
      setImage(img);
      onImage(img);
    };
    img.onerror = () => {
      setFailed(true);
      onImage(null);
    };
    img.src = src;
  }, [src, onImage]);

  if (failed) {
    return (
      <p className="rounded-lg border border-grey-500 p-6 text-center text-body-sm text-grey-700">
        This format can’t be previewed. The photo will be centered.
      </p>
    );
  }
  if (!image)
    return <div className="h-60 animate-pulse rounded-lg bg-grey-200" />;

  const scale = baseScale(image, CIRCLE) * state.zoom;

  return (
    <div className="flex flex-col gap-5">
      <div
        role="img"
        aria-label="Drag to reposition the photo"
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { x: event.clientX, y: event.clientY };
        }}
        onPointerMove={(event) => {
          if (!drag.current) return;
          const dx = event.clientX - drag.current.x;
          const dy = event.clientY - drag.current.y;

          drag.current = { x: event.clientX, y: event.clientY };
          onStateChange(
            clampOffset(
              {
                ...state,
                offsetX: state.offsetX + dx,
                offsetY: state.offsetY + dy,
              },
              image,
              CIRCLE,
            ),
          );
        }}
        onPointerUp={() => (drag.current = null)}
        className="relative mx-auto cursor-grab touch-none overflow-hidden rounded-lg active:cursor-grabbing"
        style={{ width: FRAME_W, height: FRAME_H }}
      >
        <img
          src={src}
          alt=""
          draggable={false}
          className="absolute max-w-none select-none"
          style={{
            width: image.width * scale,
            height: image.height * scale,
            left: FRAME_W / 2 + state.offsetX - (image.width * scale) / 2,
            top: FRAME_H / 2 + state.offsetY - (image.height * scale) / 2,
          }}
        />
        {/* Dim everything outside the round window. */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute rounded-full border border-dashed border-white"
          style={{
            width: CIRCLE,
            height: CIRCLE,
            left: (FRAME_W - CIRCLE) / 2,
            top: (FRAME_H - CIRCLE) / 2,
            boxShadow: '0 0 0 999px rgba(17, 24, 39, 0.35)',
          }}
        />
        <p className="pointer-events-none absolute right-0 bottom-3 left-0 text-center text-body-sm font-bold text-white">
          Drag to reposition photo
        </p>
      </div>
      <div className="mx-auto w-80">
        <label
          htmlFor="photo-zoom"
          className="text-body-sm font-light text-grey-500"
        >
          Zoom
        </label>
        <input
          id="photo-zoom"
          type="range"
          min={1}
          max={3}
          step={0.01}
          value={state.zoom}
          onChange={(event) =>
            onStateChange(
              clampOffset(
                { ...state, zoom: Number(event.target.value) },
                image,
                CIRCLE,
              ),
            )
          }
          className="mt-2 w-full accent-red-brand"
        />
      </div>
    </div>
  );
}
