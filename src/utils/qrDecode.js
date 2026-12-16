import jsQR from 'jsqr';

let cachedBarcodeDetector = null;
let barcodeDetectorChecked = false;

async function getBarcodeDetector() {
  if (barcodeDetectorChecked) return cachedBarcodeDetector;
  barcodeDetectorChecked = true;

  if (typeof window === 'undefined' || !('BarcodeDetector' in window)) {
    return null;
  }

  try {
    if (typeof window.BarcodeDetector.getSupportedFormats === 'function') {
      const formats = await window.BarcodeDetector.getSupportedFormats();
      if (!Array.isArray(formats) || !formats.includes('qr_code')) {
        return null;
      }
    }
    cachedBarcodeDetector = new window.BarcodeDetector({ formats: ['qr_code'] });
    return cachedBarcodeDetector;
  } catch {
    return null;
  }
}

function runJsQrOnImageData(imageData) {
  const result = jsQR(imageData.data, imageData.width, imageData.height, {
    inversionAttempts: 'attemptBoth',
  });
  return result?.data ? result.data.trim() : null;
}

function tryJsQrWithThresholds(ctx, width, height) {
  const baseData = ctx.getImageData(0, 0, width, height);
  const direct = runJsQrOnImageData(baseData);
  if (direct) return direct;

  // Compute adaptive average luminance to handle dark monitor backgrounds or glare
  const src = baseData.data;
  let lumSum = 0;
  const pixelCount = width * height;
  for (let i = 0; i < src.length; i += 4) {
    lumSum += src[i] * 0.299 + src[i + 1] * 0.587 + src[i + 2] * 0.114;
  }
  const avgLum = Math.round(lumSum / Math.max(1, pixelCount));
  const thresholds = [avgLum, 128, 95, 165];

  const work = new Uint8ClampedArray(src.length);
  for (const thresh of thresholds) {
    for (let i = 0; i < src.length; i += 4) {
      const lum = src[i] * 0.299 + src[i + 1] * 0.587 + src[i + 2] * 0.114;
      const val = lum >= thresh ? 255 : 0;
      work[i] = val;
      work[i + 1] = val;
      work[i + 2] = val;
      work[i + 3] = 255;
    }
    const result = jsQR(work, width, height, { inversionAttempts: 'attemptBoth' });
    if (result?.data) return result.data.trim();
  }

  return null;
}

function decodeRegion(source, srcW, srcH, sx, sy, sw, sh, maxDim, canvas, ctx) {
  const scale = Math.min(1, maxDim / Math.max(sw, sh));
  const w = Math.max(1, Math.round(sw * scale));
  const h = Math.max(1, Math.round(sh * scale));
  canvas.width = w;
  canvas.height = h;
  ctx.imageSmoothingEnabled = true;
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, w, h);
  return tryJsQrWithThresholds(ctx, w, h);
}

async function loadImageSource(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => bitmap.close?.(),
      };
    } catch {
      // Fallback to <img> below
    }
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('تعذر قراءة ملف الصورة'));
      el.src = objectUrl;
    });
    return {
      source: img,
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      cleanup: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

/**
 * Multi-pass mobile QR decoder:
 * 1) Hardware BarcodeDetector when supported (Android Chrome/MLKit)
 * 2) Multi-scale jsQR + adaptive binarization (handles glare, dark screens, LCD moire)
 * 3) Multi-region crops (center, upper half, lower half) for small QRs inside tall phone photos
 */
export async function decodeQrFromImageFile(file) {
  const { source, width, height, cleanup } = await loadImageSource(file);

  try {
    const detector = await getBarcodeDetector();
    if (detector) {
      try {
        const detected = await detector.detect(source);
        const match = detected?.find((item) => item?.rawValue?.trim());
        if (match?.rawValue) {
          return match.rawValue.trim();
        }
      } catch {
        // Fall through to canvas/jsQR passes
      }
    }

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx || width <= 0 || height <= 0) return null;

    // Pass 1: full image at multiple resolutions (large for distant QRs, medium/small to smooth LCD moire)
    for (const maxDim of [1400, 960, 640]) {
      const hit = decodeRegion(source, width, height, 0, 0, width, height, maxDim, canvas, ctx);
      if (hit) return hit;
    }

    // Pass 2: zoomed crops for tall vertical phone photos where QR covers a smaller portion
    const minSide = Math.min(width, height);
    const regions = [
      // Center 65%
      [
        Math.round((width - minSide * 0.65) / 2),
        Math.round((height - minSide * 0.65) / 2),
        Math.round(minSide * 0.65),
        Math.round(minSide * 0.65),
      ],
      // Center 42%
      [
        Math.round((width - minSide * 0.42) / 2),
        Math.round((height - minSide * 0.42) / 2),
        Math.round(minSide * 0.42),
        Math.round(minSide * 0.42),
      ],
      // Upper half
      [0, 0, width, Math.round(height * 0.6)],
      // Lower half
      [0, Math.round(height * 0.4), width, Math.round(height * 0.6)],
    ];

    for (const [sx, sy, sw, sh] of regions) {
      if (sw <= 20 || sh <= 20) continue;
      const hit = decodeRegion(source, width, height, sx, sy, sw, sh, 960, canvas, ctx);
      if (hit) return hit;
    }

    return null;
  } finally {
    cleanup();
  }
}

export function decodeQrFromVideoFrame(videoEl, canvas) {
  if (!videoEl || videoEl.readyState < 2 || !videoEl.videoWidth || !videoEl.videoHeight) {
    return null;
  }
  const maxDim = 900;
  const scale = Math.min(1, maxDim / Math.max(videoEl.videoWidth, videoEl.videoHeight));
  const w = Math.max(1, Math.round(videoEl.videoWidth * scale));
  const h = Math.max(1, Math.round(videoEl.videoHeight * scale));
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(videoEl, 0, 0, w, h);
  const imgData = ctx.getImageData(0, 0, w, h);
  return runJsQrOnImageData(imgData);
}
