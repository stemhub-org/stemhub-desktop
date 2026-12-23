import { useEffect, useRef, useState } from "react";

/** What opens under a button: a click elsewhere, Escape, or going out of it with the keyboard closes it. */
export function usePopover() {
    const [isOpen, setIsOpen] = useState(false);
    /** Around the button and what it opens. */
    const root = useRef<HTMLDivElement>(null);
    const button = useRef<HTMLButtonElement>(null);

    useEffect(() => {
        if (!isOpen) return;
        const onOutside = (event: Event) => {
            if (!root.current?.contains(event.target as Node)) setIsOpen(false);
        };
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== "Escape") return;
            setIsOpen(false);
            button.current?.focus();
        };
        document.addEventListener("pointerdown", onOutside);
        document.addEventListener("focusin", onOutside);
        document.addEventListener("keydown", onKeyDown);
        return () => {
            document.removeEventListener("pointerdown", onOutside);
            document.removeEventListener("focusin", onOutside);
            document.removeEventListener("keydown", onKeyDown);
        };
    }, [isOpen]);

    return { isOpen, setIsOpen, root, button };
}
