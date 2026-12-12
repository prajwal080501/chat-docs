import { Icons } from "@/components/icons";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-slate-50 p-4">
      {/* Soft background glow */}
      <div className="pointer-events-none absolute -top-40 left-1/2 h-[32rem] w-[48rem] -translate-x-1/2 rounded-full bg-gradient-to-br from-indigo-200/60 via-violet-200/40 to-sky-200/40 blur-3xl" />
      <div className="relative w-full max-w-md animate-slide-up">
        <div className="mb-6 flex flex-col items-center text-center">
          <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-lg shadow-indigo-500/30">
            <Icons.Logo className="h-6 w-6" />
          </span>
          <p className="text-sm text-slate-500">Ask your documents. Get answers with sources.</p>
        </div>
        {children}
      </div>
    </div>
  );
}
