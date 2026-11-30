// Detects the real type of an uploaded image from its leading bytes (spec
// 0018). The file name and the client-provided type are never trusted. SVG is
// deliberately not recognized: it can carry script.

export type ImageType = {
  mime: "image/png" | "image/jpeg" | "image/webp" | "image/gif";
  ext: "png" | "jpg" | "webp" | "gif";
};

function startsWith(bytes: Uint8Array, signature: number[], offset = 0) {
  return (
    bytes.length >= offset + signature.length &&
    signature.every((value, i) => bytes[offset + i] === value)
  );
}

const ascii = (text: string) => [...text].map((c) => c.charCodeAt(0));

/** Returns the image type, or `null` when the bytes are not a PNG/JPEG/WebP/GIF. */
export function sniffImageType(bytes: Uint8Array): ImageType | null {
  // PNG: signature followed by the IHDR chunk.
  if (
    startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) &&
    startsWith(bytes, ascii("IHDR"), 12)
  ) {
    return { mime: "image/png", ext: "png" };
  }
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) {
    return { mime: "image/jpeg", ext: "jpg" };
  }
  if (
    startsWith(bytes, ascii("GIF87a")) ||
    startsWith(bytes, ascii("GIF89a"))
  ) {
    return { mime: "image/gif", ext: "gif" };
  }
  if (startsWith(bytes, ascii("RIFF")) && startsWith(bytes, ascii("WEBP"), 8)) {
    return { mime: "image/webp", ext: "webp" };
  }
  return null;
}
