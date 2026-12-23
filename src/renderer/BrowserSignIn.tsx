// Replaces the web app's components/GoogleSignIn.tsx (renderer.config.ts): Google refuses to
// sign in inside an app, so the app signs in through the browser, with Google or not.
import { useRef, useState } from "react";
import { Globe } from "lucide-react";
import { Button } from "@/components/ui/Button";

export function GoogleSignIn(_: { label: string }) {
    const [isOpened, setIsOpened] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    const tries = useRef(0);

    const signIn = async () => {
        const mine = (tries.current += 1);
        setProblem(null);
        setIsOpened(true);
        const answer = await window.stemhub.session.signInWithBrowser();
        // Once signed in, the app core leads to the app's home.
        if (mine !== tries.current) return;
        setProblem(answer);
        setIsOpened(false);
    };

    return (
        <div className="flex flex-col gap-2">
            <Button variant="secondary" icon={<Globe size={16} aria-hidden="true" />} onClick={() => void signIn()} className="w-full">
                Sign in with your browser
            </Button>
            {problem ? (
                <p role="alert" className="text-center text-sm text-signal-text">
                    {problem}
                </p>
            ) : (
                <p role="status" className="text-center text-xs text-foreground-muted">
                    {isOpened
                        ? "Finish in your browser, then click \"Open StemHub\" there. Nothing opened? Click again."
                        : "For accounts made with Google, or to use your password manager. You come back here once signed in."}
                </p>
            )}
        </div>
    );
}
