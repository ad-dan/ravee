'use client';

import React from 'react';

export default function Template({ children }: { children: React.ReactNode }) {
  return <div className="te-page-enter min-w-0 flex-1">{children}</div>;
}
