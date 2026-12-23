import { useEffect, useRef, useState } from "react";
import { AccountMenu } from "@/components/AccountMenu";
import { Avatar } from "@/components/ui/Avatar";
import { useCurrentUser } from "@/lib/queries";

/** The website's account menu, behind the user's picture. */
export function AccountButton() {
    const { data: user } = useCurrentUser();
    const [isOpen, setIsOpen] = useState(false);
    const root = useRef<HTMLDivElement>(null);
    const button = useRef<HTMLButtonElement>(null);

    useEffect(() => {
        if (!isOpen) return;
        const onPointerDown = (event: PointerEvent) => {
            if (!root.current?.contains(event.target as Node)) setIsOpen(false);
        };
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== "Escape") return;
            setIsOpen(false);
            button.current?.focus();
        };
        document.addEventListener("pointerdown", onPointerDown);
        document.addEventListener("keydown", onKeyDown);
        return () => {
            document.removeEventListener("pointerdown", onPointerDown);
            document.removeEventListener("keydown", onKeyDown);
        };
    }, [isOpen]);

    return (
        <div ref={root} className="relative [app-region:no-drag]">
            <button ref={button} type="button" aria-expanded={isOpen} aria-label={user ? `Account: ${user.username}` : "Account"} onClick={() => setIsOpen(!isOpen)} className="relative block focus-corners">
                {user ? (
                    <Avatar src={user.avatar_url} alt="" name={user.username} className="size-7 bg-primary! object-cover text-primary-foreground!" />
                ) : (
                    <span aria-hidden="true" className="block size-7 bg-foreground/10" />
                )}
            </button>
            {isOpen && (
                <div className="absolute top-[calc(100%+0.75rem)] right-0 w-72 border border-line bg-background-secondary shadow-[5px_5px_0_var(--panel-shadow)]">
                    <AccountMenu inAdmin={false} onNavigate={() => setIsOpen(false)} />
                </div>
            )}
        </div>
    );
}
