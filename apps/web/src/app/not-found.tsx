import React from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { HardwareEmptyState } from '@/components/ui/Primitives';

export default function NotFound() {
  return (
    <div className="min-h-[65vh] flex items-center justify-center px-6 py-16">
      <HardwareEmptyState
        variant="search"
        title="Page not found"
        action={
          <Link
            href="/markets"
            className="te-btn-orange px-5 py-2.5 text-[13.5px] font-bold inline-flex items-center gap-2"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Markets</span>
          </Link>
        }
      />
    </div>
  );
}
