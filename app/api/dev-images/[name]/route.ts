// Serves images from the local-disk fallback of lib/image-storage.ts (spec
// 0018). Development and CI only: it answers 404 whenever VERCEL is set.
import { readLocalImage } from "@/lib/image-storage";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ name: string }> },
) {
  const { name } = await params;
  const image = await readLocalImage(name);
  if (!image) {
    return new Response("Not found", { status: 404 });
  }
  return new Response(new Uint8Array(image.bytes), {
    headers: {
      "Content-Type": image.mime,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'",
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
