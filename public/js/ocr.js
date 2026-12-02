// Reads screenshots in the browser with Tesseract (WebAssembly).
// The images never leave the device; only the extracted text is used.

let workerPromise = null;

function loadScript(src) {
  return new Promise((resolve, reject) => {
    if (window.Tesseract) return resolve();
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error('Could not load the text reader.'));
    document.head.append(s);
  });
}

async function getWorker() {
  if (!workerPromise) {
    workerPromise = (async () => {
      await loadScript('/vendor/tesseract/tesseract.min.js');
      return window.Tesseract.createWorker('eng', 1, {
        workerPath: '/vendor/tesseract/worker.min.js',
        corePath: '/vendor/tesseract-core',
        langPath: '/vendor/tessdata',
        workerBlobURL: false,
        gzip: true,
      });
    })().catch((err) => {
      workerPromise = null;
      throw err;
    });
  }
  return workerPromise;
}

// Start downloading the engine early (e.g. when the form opens).
export function warmUp() {
  getWorker().catch(() => {});
}

// Decode with the browser (handles PNG, JPEG, WebP and, on iPhones, HEIC),
// then hand Tesseract a grayscale canvas, which it reads most reliably.
async function toCanvas(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    // Very large screenshots are slow to read and don't help accuracy.
    const scale = Math.min(1, 1600 / img.naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.filter = 'grayscale(1) contrast(1.2)';
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas;
  } catch {
    throw new Error(`Couldn't open ${file.name || 'that image'}.`);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function readImages(files, onProgress = () => {}) {
  const worker = await getWorker();
  const texts = [];
  const failed = [];
  for (let i = 0; i < files.length; i++) {
    onProgress(i, files.length);
    try {
      const { data } = await worker.recognize(await toCanvas(files[i]));
      texts.push(data.text);
    } catch {
      failed.push(files[i].name || `image ${i + 1}`);
    }
  }
  onProgress(files.length, files.length);
  return { texts, failed };
}
