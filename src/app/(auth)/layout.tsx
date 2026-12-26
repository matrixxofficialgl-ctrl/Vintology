import { Logo } from "@/components/layout/logo";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-1 min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <aside className="relative hidden overflow-hidden bg-ink p-12 text-paper lg:flex lg:flex-col lg:justify-between">
        <div className="pointer-events-none absolute inset-0 opacity-[0.14]" style={{ backgroundImage: "radial-gradient(circle at 25% 25%, var(--color-gold) 0, transparent 45%), radial-gradient(circle at 80% 85%, var(--color-gold-2) 0, transparent 35%)" }} />
        {/* Logo is itself a link home: don't wrap it in another <a> (nested links break hydration) */}
        <Logo dark className="relative" />
        <div className="relative">
          <p className="text-xs font-semibold uppercase tracking-[0.3em] text-gold-2">Discover · Bargain · Buy · Sell</p>
          <p className="mt-4 max-w-md font-display text-5xl font-semibold leading-tight">A marketplace where every price can start a conversation.</p>
        </div>
        <p className="relative text-[13px] text-paper/50">Buyer protection on eligible orders · Seller verification badges · Private, fair bargaining</p>
      </aside>
      <main className="flex items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-md">
          <Logo className="mb-8 lg:hidden" />
          {children}
        </div>
      </main>
    </div>
  );
}
