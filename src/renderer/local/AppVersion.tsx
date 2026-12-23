// The app's version, and the next one.
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { useUpdate } from "../useUpdate";

export function AppVersion({ version }: { version: string }) {
    const update = useUpdate();
    const [isChecking, setIsChecking] = useState(false);
    const [answer, setAnswer] = useState<string | null>(null);
    const check = async () => {
        setIsChecking(true);
        setAnswer(null);
        try {
            setAnswer(await window.stemhub.updates.check());
        } finally {
            setIsChecking(false);
        }
    };
    const { updates } = window.stemhub;
    return (
        <section className="flex min-w-0 flex-col items-start gap-3">
            <h2 className="text-lg font-bold">Updates</h2>
            <p className="text-sm text-foreground-muted">You have StemHub {version}.</p>
            {update ? (
                <>
                    <p className="text-sm">
                        {update.isReady ? `StemHub ${update.version} is ready. It installs when you quit StemHub, or now.` : `StemHub ${update.version} is out. Download it, then replace this one.`}
                    </p>
                    <Button size="sm" onClick={() => updates.install()}>{update.isReady ? "Restart to update" : "Download"}</Button>
                </>
            ) : (
                <Button variant="secondary" size="sm" loading={isChecking} onClick={() => void check()}>Check for updates</Button>
            )}
            <p role="status" className="text-sm text-foreground-muted empty:hidden">{!update && answer}</p>
        </section>
    );
}
