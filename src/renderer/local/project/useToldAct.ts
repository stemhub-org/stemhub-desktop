import { useState } from "react";
import type { ProjectAction } from "../../../shared/projects";
import { ask } from "../useAct";

/** What a dialog asks for and has to tell the end of: it stays open until then, and after a problem. */
export function useToldAct({ onClose, onDone, onRefused }: { onClose: () => void; onDone: () => void; onRefused?: () => void }) {
    const [isBusy, setIsBusy] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    const run = async (action: ProjectAction) => {
        if (isBusy) return;
        setIsBusy(true);
        setProblem(null);
        const refused = await ask(action);
        setIsBusy(false);
        if (refused === null) return onDone();
        setProblem(refused);
        onRefused?.();
    };
    const close = () => {
        if (!isBusy) onClose();
    };
    return { isBusy, problem, run, close };
}
