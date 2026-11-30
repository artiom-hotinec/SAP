/** Size of the square the API stores (it re-encodes to 512x512 anyway). */
export const OUTPUT_SIZE = 512;

export interface CropState {
  /** Slider value, 1 = the photo just covers the circle. */
  zoom: number;
  /** Photo center relative to the frame center, in frame pixels. */
  offsetX: number;
  offsetY: number;
}

/** Display scale at zoom 1: the shorter side of the photo exactly covers the circle. */
export const baseScale = (
  image: { width: number; height: number },
  circle: number,
) => Math.max(circle / image.width, circle / image.height);

/** Keeps the circle inside the photo: the offset can't move the photo past the circle's edge. */
export function clampOffset(
  state: CropState,
  image: { width: number; height: number },
  circle: number,
): CropState {
  const scale = baseScale(image, circle) * state.zoom;
  const maxX = Math.max((image.width * scale - circle) / 2, 0);
  const maxY = Math.max((image.height * scale - circle) / 2, 0);

  return {
    ...state,
    offsetX: Math.min(Math.max(state.offsetX, -maxX), maxX),
    offsetY: Math.min(Math.max(state.offsetY, -maxY), maxY),
  };
}

/** Draws the part of the photo inside the circle into a square JPEG. */
export function cropToBlob(
  image: HTMLImageElement,
  state: CropState,
  circle: number,
): Promise<Blob | null> {
  const scale = baseScale(image, circle) * state.zoom;
  // Circle top-left corner in photo coordinates.
  const sx = (image.width * scale - circle) / 2 / scale - state.offsetX / scale;
  const sy =
    (image.height * scale - circle) / 2 / scale - state.offsetY / scale;
  const size = circle / scale;
  const canvas = document.createElement('canvas');

  canvas.width = OUTPUT_SIZE;
  canvas.height = OUTPUT_SIZE;
  canvas
    .getContext('2d')
    ?.drawImage(image, sx, sy, size, size, 0, 0, OUTPUT_SIZE, OUTPUT_SIZE);

  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92));
}
