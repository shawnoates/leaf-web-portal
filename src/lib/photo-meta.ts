/**
 * What a photo's ORIGINAL file says about itself, read before the upload path
 * converts and shrinks it (image-utils.ts), which strips all of this.
 *
 * Used by the host's "I hosted this" step. The server keeps it next to the
 * photo so the payouts page can tell a photo taken at the plan from a
 * screenshot or one taken another day (leaflets-server host-photo-check.js).
 * It is evidence for a person to weigh, never a gate: a file with nothing to
 * read uploads exactly as before.
 *
 * No library: the handful of EXIF fields wanted are found by locating the
 * "Exif" block (same bytes in a JPEG and a HEIC) and reading its first two
 * directories.
 */

export type PhotoMeta = {
  type: string | null;
  name: string | null;
  exif: {
    description?: string;
    userComment?: string;
    make?: string;
    model?: string;
    software?: string;
    /** The camera's wall clock, "2026:12:05 10:14:02". No time zone. */
    takenAt?: string;
    /** The file's own date tag; all a screenshot has. */
    fileDate?: string;
  };
};

const TAG = {
  imageDescription: 0x010e,
  make: 0x010f,
  model: 0x0110,
  software: 0x0131,
  dateTime: 0x0132,
  exifIfd: 0x8769,
  dateTimeOriginal: 0x9003,
  userComment: 0x9286,
};

/** Where EXIF usually sits: the head of the file, or (some HEICs) its tail. */
const HEAD_BYTES = 768 * 1024;
const TAIL_BYTES = 256 * 1024;

function findTiff(bytes: Uint8Array): number {
  // "Exif\0\0" then a TIFF header: "II*\0" or "MM\0*".
  for (let i = 0; i + 10 < bytes.length; i++) {
    if (bytes[i] !== 0x45 || bytes[i + 1] !== 0x78 || bytes[i + 2] !== 0x69 || bytes[i + 3] !== 0x66) continue;
    if (bytes[i + 4] !== 0 || bytes[i + 5] !== 0) continue;
    const a = bytes[i + 6], b = bytes[i + 7], c = bytes[i + 8], d = bytes[i + 9];
    if ((a === 0x49 && b === 0x49 && c === 0x2a && d === 0) || (a === 0x4d && b === 0x4d && c === 0 && d === 0x2a)) {
      return i + 6;
    }
  }
  return -1;
}

function readIfd(view: DataView, offset: number, little: boolean, wanted: number[]): Record<number, string | number> {
  const out: Record<number, string | number> = {};
  if (offset <= 0 || offset + 2 > view.byteLength) return out;
  const count = view.getUint16(offset, little);
  for (let i = 0; i < count; i++) {
    const entry = offset + 2 + i * 12;
    if (entry + 12 > view.byteLength) break;
    const tag = view.getUint16(entry, little);
    if (!wanted.includes(tag)) continue;
    const type = view.getUint16(entry + 2, little);
    const n = view.getUint32(entry + 4, little);
    if (type === 4) { out[tag] = view.getUint32(entry + 8, little); continue; }
    if (type === 3) { out[tag] = view.getUint16(entry + 8, little); continue; }
    if (type !== 2 && type !== 7) continue; // ASCII, or UNDEFINED (UserComment)
    if (n === 0 || n > 4096) continue;
    let at = n <= 4 ? entry + 8 : view.getUint32(entry + 8, little);
    let len = n;
    if (at + len > view.byteLength) continue;
    // UserComment opens with an 8-byte character-code marker.
    if (type === 7 && tag === TAG.userComment && len > 8) { at += 8; len -= 8; }
    let text = "";
    for (let j = 0; j < len; j++) {
      const ch = view.getUint8(at + j);
      if (ch === 0) break;
      text += ch >= 0x20 && ch < 0x7f ? String.fromCharCode(ch) : " ";
    }
    text = text.trim().slice(0, 120);
    if (text) out[tag] = text;
  }
  return out;
}

/** The EXIF fields we want out of a chunk of a JPEG or HEIC file. Pure; exported for tests. */
export function readExifFrom(bytes: Uint8Array): PhotoMeta["exif"] {
  try {
    const start = findTiff(bytes);
    if (start < 0) return {};
    const view = new DataView(bytes.buffer, bytes.byteOffset + start, bytes.byteLength - start);
    const little = view.getUint8(0) === 0x49;
    const ifd0 = readIfd(view, view.getUint32(4, little), little,
      [TAG.imageDescription, TAG.make, TAG.model, TAG.software, TAG.dateTime, TAG.exifIfd]);
    const subAt = ifd0[TAG.exifIfd];
    const sub = typeof subAt === "number" ? readIfd(view, subAt, little, [TAG.dateTimeOriginal, TAG.userComment]) : {};
    const str = (v: string | number | undefined) => (typeof v === "string" ? v : undefined);
    const out: PhotoMeta["exif"] = {
      description: str(ifd0[TAG.imageDescription]),
      userComment: str(sub[TAG.userComment]),
      make: str(ifd0[TAG.make]),
      model: str(ifd0[TAG.model]),
      software: str(ifd0[TAG.software]),
      takenAt: str(sub[TAG.dateTimeOriginal]),
      fileDate: str(ifd0[TAG.dateTime]),
    };
    for (const k of Object.keys(out) as (keyof typeof out)[]) if (out[k] === undefined) delete out[k];
    return out;
  } catch {
    return {};
  }
}

/** Read the original file's type, name and EXIF. Never throws. */
export async function readPhotoMeta(file: File): Promise<PhotoMeta> {
  const meta: PhotoMeta = { type: file.type || null, name: file.name || null, exif: {} };
  try {
    const head = new Uint8Array(await file.slice(0, HEAD_BYTES).arrayBuffer());
    meta.exif = readExifFrom(head);
    if (Object.keys(meta.exif).length === 0 && file.size > HEAD_BYTES) {
      const tail = new Uint8Array(await file.slice(Math.max(HEAD_BYTES, file.size - TAIL_BYTES)).arrayBuffer());
      meta.exif = readExifFrom(tail);
    }
  } catch {
    // Nothing readable: the upload carries on without it.
  }
  return meta;
}
