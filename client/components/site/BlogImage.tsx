import type { MediaImage } from "@shared/api";

/**
 * Optimized blog image: WebP sizes from the media library (srcset), real width/height so nothing jumps
 * while it loads, lazy unless it's the first thing on screen. Old posts may only have a plain URL.
 */
export function BlogImage({ image, fallbackSrc, alt, sizes, className, priority = false }: { image: MediaImage | null; fallbackSrc?: string | null; alt: string; sizes: string; className?: string; priority?: boolean }) {
  const loading = priority ? "eager" : "lazy";
  const fetchPriority = priority ? { fetchpriority: "high" } : {};
  if (image) return <img src={image.src} srcSet={image.srcset} sizes={sizes} width={image.width} height={image.height} alt={alt} loading={loading} decoding="async" className={className} {...fetchPriority} />;
  if (fallbackSrc) return <img src={fallbackSrc} alt={alt} loading={loading} decoding="async" className={className} {...fetchPriority} />;
  return null;
}
