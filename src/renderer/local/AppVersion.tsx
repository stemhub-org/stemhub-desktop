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
        <section className="preference-panel">
            <h2>Mises à jour</h2>
            <p className="text-sm text-foreground-muted">Tu as StemHub {version}.</p>
            {update ? (
                <>
                    <p className="text-sm">
                        {update.isReady ? `StemHub ${update.version} est prêt. Il s’installe quand tu quittes StemHub, ou maintenant.` : `StemHub ${update.version} est sorti. Télécharge-le, puis remplace celui-ci.`}
                    </p>
                    <Button size="sm" className="self-start" onClick={() => updates.install()}>{update.isReady ? "Redémarrer et installer" : "Télécharger"}</Button>
                </>
            ) : (
                <Button variant="secondary" size="sm" loading={isChecking} className="self-start" onClick={() => void check()}>Chercher une mise à jour</Button>
            )}
            <p role="status" className="text-sm text-foreground-muted empty:hidden">{!update && answer}</p>
        </section>
    );
}
