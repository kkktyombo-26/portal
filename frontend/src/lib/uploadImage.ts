// lib/uploadImage.ts
//
// Thin wrapper over R2UploadService for editor image fields. It exists to do
// three things the raw service does not:
//
// 1. Guard type and size in the browser, before a 40 MB HEIC starts a ten
//    minute upload that the public site could not display anyway.
//
// 2. Give the file a unique name. R2UploadService asks the backend to sign
//    `<prefix>/<originalName>`, so two people uploading `photo.jpg` to the same
//    folder produce the same key and the second silently overwrites the first —
//    including on a story that is already published. Renaming client-side fixes
//    it without touching the service or the presign endpoint.
//
// 3. Pin an explicit MIME type. The service signs `file.type || 'application/
//    octet-stream'`, but XHR sends Content-Type from the Blob, so a file whose
//    type the browser could not detect is signed as octet-stream and sent with
//    no Content-Type at all — which a presigned PUT rejects with 403
//    SignatureDoesNotMatch. Rebuilding the File with a definite type keeps the
//    signed value and the sent value in step.

import R2UploadService from './r2UploadService';

export const IMAGE_MAX_BYTES = 8 * 1024 * 1024; // 8 MB

export const ALLOWED_IMAGE_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
];

export const UPLOAD_FOLDERS = {
  stories:  'church_portal/stories',
  landing:  'church_portal/landing',
  profiles: 'church_portal/profile_photos',
} as const;

export interface UploadedImage {
  /** Permanent public URL — store this in coverImage / imageUrl. */
  url: string;
  /** R2 object key — store alongside so the object can be deleted later. */
  key: string;
  mimeType: string;
}

export class ImageUploadError extends Error {
  code: 'BAD_TYPE' | 'TOO_LARGE' | 'UPLOAD_FAILED';
  constructor(code: ImageUploadError['code'], message: string) {
    super(message);
    this.name = 'ImageUploadError';
    this.code = code;
  }
}

function extensionFor(file: File): string {
  const fromName = /\.([a-z0-9]{2,5})$/i.exec(file.name)?.[1]?.toLowerCase();
  if (fromName) return fromName;
  const fromType = file.type.split('/')[1]?.toLowerCase();
  return fromType === 'jpeg' ? 'jpg' : (fromType || 'bin');
}

/** `1k3j5h-7f2a91-harvest-festival.jpg` — unique, ASCII, readable in a bucket listing. */
function uniqueName(file: File): string {
  const base = file.name
    .replace(/\.[^.]+$/, '')
    .normalize('NFKD')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase()
    .slice(0, 48) || 'image';
  const stamp = Date.now().toString(36);
  const rand  = Math.random().toString(36).slice(2, 8);
  return `${stamp}-${rand}-${base}.${extensionFor(file)}`;
}

export function describeImageLimits(lang: string): string {
  return lang === 'sw'
    ? 'JPG, PNG, WEBP, GIF au AVIF — hadi 8 MB'
    : 'JPG, PNG, WEBP, GIF or AVIF — up to 8 MB';
}

export async function uploadImage(
  file: File,
  opts: { folder?: string; onProgress?: (percent: number) => void; lang?: string } = {},
): Promise<UploadedImage> {
  const { folder = UPLOAD_FOLDERS.stories, onProgress, lang = 'en' } = opts;

  if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
    throw new ImageUploadError(
      'BAD_TYPE',
      lang === 'sw'
        ? `Aina ya faili hairuhusiwi. ${describeImageLimits(lang)}.`
        : `That file type isn't supported. ${describeImageLimits(lang)}.`,
    );
  }

  if (file.size > IMAGE_MAX_BYTES) {
    const mb = (file.size / 1024 / 1024).toFixed(1);
    throw new ImageUploadError(
      'TOO_LARGE',
      lang === 'sw'
        ? `Faili ni kubwa mno (${mb} MB). Kikomo ni 8 MB.`
        : `That image is too large (${mb} MB). The limit is 8 MB.`,
    );
  }

  const renamed = new File([file], uniqueName(file), { type: file.type });

  try {
    const res = await R2UploadService.uploadFromFile({ file: renamed, folder, onProgress });
    return { url: res.secureUrl, key: res.publicId, mimeType: res.mimeType };
  } catch (err) {
    throw new ImageUploadError(
      'UPLOAD_FAILED',
      err instanceof Error && err.message
        ? err.message
        : (lang === 'sw' ? 'Kupakia picha kumeshindikana.' : 'Image upload failed.'),
    );
  }
}

export default uploadImage;
