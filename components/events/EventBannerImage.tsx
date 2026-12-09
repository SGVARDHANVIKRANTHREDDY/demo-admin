'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import { CalendarRange, ImagePlus } from 'lucide-react';

interface EventBannerImageProps {
  bannerImageUrl?: string;
  title: string;
  hostingClub: string;
  departmentCode: string;
  heightClass?: string;
  sizes?: string;
  priority?: boolean;
}

export function EventBannerImage({
  bannerImageUrl,
  title,
  hostingClub,
  departmentCode,
  heightClass = 'h-48 sm:h-52',
  sizes = '(max-width: 1024px) 100vw, 560px',
  priority = false,
}: EventBannerImageProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const effectiveUrl =
    bannerImageUrl && bannerImageUrl !== failedUrl ? bannerImageUrl : undefined;

  if (effectiveUrl) {
    const isStaticAsset = effectiveUrl.startsWith('/images/');
    return (
      <div
        className={`relative w-full overflow-hidden border-b border-slate-200 bg-slate-100 ${heightClass}`}
      >
        {isStaticAsset ? (
          <Image
            src={effectiveUrl}
            alt={`${title} event banner`}
            fill
            priority={priority}
            sizes={sizes}
            referrerPolicy="no-referrer"
            onError={() => setFailedUrl(effectiveUrl)}
            className="object-cover transition-transform duration-300 group-hover:scale-[1.02]"
          />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={effectiveUrl}
            alt={`${title} event banner`}
            referrerPolicy="no-referrer"
            onError={() => setFailedUrl(effectiveUrl)}
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
          />
        )}
      </div>
    );
  }

  return (
    <div
      className={`relative flex w-full flex-col justify-between overflow-hidden border-b border-slate-200 bg-gradient-to-br from-[#fdf4ff] via-[#faf5ff] to-slate-100 p-5 ${heightClass}`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--bx-accent-soft-text)]">
          {departmentCode} · {hostingClub || 'Campus Club'}
        </span>
        <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--bx-accent-border)] bg-white text-[var(--bx-accent)]">
          <CalendarRange className="h-4 w-4" />
        </span>
      </div>

      <div className="flex items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="truncate font-display text-base font-bold tracking-tight text-slate-900">
            {title}
          </p>
          <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500">
            <ImagePlus className="h-3.5 w-3.5 text-[var(--bx-accent)]" />
            <span>Upload an event banner image to showcase it here</span>
          </p>
        </div>
      </div>
    </div>
  );
}
