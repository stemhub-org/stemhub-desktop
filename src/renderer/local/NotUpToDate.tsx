import { StatusLed } from "@/components/ui/StatusLed";

/** StemHub couldn't be asked: what is shown is what was known before. */
export function NotUpToDate({ problem }: { problem: string }) {
    return (
        <div role="status" className="card flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3.5 text-[13px]">
            <StatusLed status="failed" label="Pas à jour" />
            <p className="text-foreground-muted">{problem} Tes sauvegardes ont quand même leurs versions : elles iront sur StemHub dès que possible.</p>
        </div>
    );
}
