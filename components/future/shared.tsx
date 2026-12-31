import Link from "next/link";
import type { ReactNode } from "react";

export const card = "rounded-2xl border border-border bg-card text-card-foreground p-5 sm:p-8 shadow-sm";
export const field =
  "w-full h-11 px-4 rounded-xl border border-input bg-background/50 focus:bg-background text-foreground text-sm font-medium focus:ring-2 focus:ring-primary focus:outline-none placeholder:text-muted-foreground";
export const primaryButton =
  "h-11 px-5 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 font-semibold text-sm flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed";
export const quietButton =
  "h-11 px-4 rounded-xl border border-input bg-background hover:bg-muted text-sm font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed";

export const inr = (v: number) =>
  `${v < 0 ? "-" : ""}₹${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(Math.abs(v))}`;

export function CardHeading({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="flex items-start gap-3">
      <div className="p-2 rounded-lg bg-primary/10 text-primary flex-shrink-0">{icon}</div>
      <div>
        <h2 className="text-lg sm:text-xl font-bold tracking-tight">{title}</h2>
        {children && <p className="text-sm text-muted-foreground mt-0.5">{children}</p>}
      </div>
    </div>
  );
}

const MESSAGES = {
  loading: ["Loading your money...", ""],
  signin: ["Log in to see your own future", "Or look around with a made-up person's six months of spending."],
  setup: ["Set up your wallet first", "The forecast starts from your balance, salary and monthly bills."],
  error: ["Your data could not be loaded", "The database may be offline. You can still look around with sample data."],
} as const;

/** Shown when there is no real data to work with. */
export function NoData({ status, onSample }: { status: keyof typeof MESSAGES; onSample: () => void }) {
  const [title, text] = MESSAGES[status];
  if (status === "loading") return <p className="py-16 text-center text-sm text-muted-foreground">{title}</p>;
  return (
    <div className={`${card} max-w-xl mx-auto text-center space-y-5`}>
      <div>
        <h2 className="text-xl font-bold tracking-tight">{title}</h2>
        <p className="text-sm text-muted-foreground mt-1">{text}</p>
      </div>
      <div className="flex flex-wrap justify-center gap-3">
        {status === "signin" && <Link href="/auth/login" className={primaryButton}>Log in</Link>}
        {status === "setup" && <Link href="/dashboard" className={primaryButton}>Set up wallet</Link>}
        <button type="button" onClick={onSample} className={quietButton}>Try sample data</button>
      </div>
    </div>
  );
}

export function SampleBanner({ onExit }: { onExit: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/50 px-4 py-2.5 text-sm">
      <span>You are looking at a made-up person, not your own money.</span>
      <button type="button" onClick={onExit} className="font-semibold underline underline-offset-2 cursor-pointer">
        Exit sample data
      </button>
    </div>
  );
}
