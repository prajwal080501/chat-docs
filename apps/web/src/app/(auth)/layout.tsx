import { Icons } from "@/components/icons";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-slate-50 p-4">
      <div className="relative w-full max-w-md animate-slide-up">
        <div className="mb-6 flex flex-col items-center text-center">
          <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-600 ring-1 ring-brand-100">
            <Icons.Logo className="h-6 w-6" />
          </span>
          <p className="text-sm text-slate-500">Ask your documents. Get answers with sources.</p>
        </div>
        {children}
      </div>
    </div>
  );
}
