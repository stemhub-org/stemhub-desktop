import { StatusLed } from "@/components/ui/StatusLed";

/** StemHub couldn't be asked: what is shown is what was known before. */
export function NotUpToDate({ problem }: { problem: string }) {
    return (
        <div role="status" className="flex flex-wrap items-center gap-x-4 gap-y-1 border border-line px-5 py-3.5 text-sm">
            <StatusLed status="failed" label="Not up to date" />
            <p className="text-foreground-muted">{problem} Your saves still get versions: they go to StemHub as soon as possible.</p>
        </div>
    );
}
