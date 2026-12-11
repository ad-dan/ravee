'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { RefreshCw, ArrowLeft } from 'lucide-react';
import { HardwareEmptyState } from '@/components/ui/Primitives';

export default function GlobalRouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('[ravee] route error:', error);
  }, [error]);

  return (
    <div className="min-h-[65vh] flex items-center justify-center px-6 py-16">
      <HardwareEmptyState
        variant="signal"
        title="Something went wrong"
        action={
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={reset}
              className="te-btn-orange px-5 py-2.5 text-[13.5px] font-bold inline-flex items-center gap-2 cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Try again</span>
            </button>
            <Link
              href="/markets"
              className="te-btn-outline px-4 py-2.5 text-[13.5px] font-semibold inline-flex items-center gap-1.5"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back to Markets</span>
            </Link>
          </div>
        }
      />
    </div>
  );
}
