import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';

export default function PulsePage() {
  return (
    <div className="w-full">
      <div className="border-b border-white/[0.14] px-5 sm:px-8 py-10">
        <div className="inline-block px-2.5 py-1 bg-[#FF5500] text-black text-[12px] font-bold mb-4">
          Coming next
        </div>
        <h1 className="font-pixel text-[34px] sm:text-[48px] tracking-[-0.03em] leading-none text-white mb-4">
          Market Pulse
        </h1>
        <p className="text-[15px] text-[#a8adb8] leading-relaxed max-w-[54ch]">
          Plain-English market summaries and live price-gap alerts for US stocks, ETFs, treasuries, and gold on Solana.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 border-b border-white/[0.14] divide-y sm:divide-y-0 sm:divide-x divide-white/[0.14]">
        <div className="p-6 sm:p-8">
          <h2 className="text-[18px] font-semibold text-white mb-2">
            Daily market briefings
          </h2>
          <p className="text-[15px] text-[#a8adb8] leading-relaxed max-w-[44ch]">
            Short recaps of what moved today across tokenized US stocks, treasury yields, and gold.
          </p>
        </div>
        <div className="p-6 sm:p-8">
          <h2 className="text-[18px] font-semibold text-white mb-2">
            Price-gap alerts
          </h2>
          <p className="text-[15px] text-[#a8adb8] leading-relaxed max-w-[44ch]">
            Get notified when one Solana provider trades noticeably cheaper than another for the same stock.
          </p>
        </div>
      </div>

      <div className="p-5 sm:p-8">
        <Link
          href="/"
          className="te-btn-orange inline-flex items-center gap-2 px-6 py-3.5 text-[15px] font-bold"
        >
          <span>Explore live markets</span>
          <ArrowUpRight className="w-4 h-4" />
        </Link>
      </div>
    </div>
  );
}
