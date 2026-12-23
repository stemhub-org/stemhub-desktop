// The switch's two icons, as drawn in the mockup (icon/laptop and icon/globe).
import type { ReactNode } from "react";

function Icon({ children }: { children: ReactNode }) {
    return (
        <svg width={14} height={14} viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            {children}
        </svg>
    );
}

export function LaptopIcon() {
    return (
        <Icon>
            <path d="M2.33333 2.91667H11.6667V9.33333H2.33333V2.91667Z" />
            <path d="M1.16667 11.0833H12.8333" />
        </Icon>
    );
}

export function GlobeIcon() {
    return (
        <Icon>
            <path d="M12.25 7C12.25 9.89949 9.89949 12.25 7 12.25C4.1005 12.25 1.75 9.89949 1.75 7C1.75 4.1005 4.1005 1.75 7 1.75C9.89949 1.75 12.25 4.1005 12.25 7Z" />
            <path d="M1.75 7H12.25M7 1.75C8.75 3.5 8.75 10.5 7 12.25C5.25 10.5 5.25 3.5 7 1.75Z" />
        </Icon>
    );
}
