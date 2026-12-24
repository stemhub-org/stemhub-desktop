import { AccountMenu } from "@/components/AccountMenu";
import { Avatar } from "@/components/ui/Avatar";
import { useCurrentUser } from "@/lib/queries";
import { usePopover } from "../usePopover";

/** The website's account menu, behind the user's picture. */
export function AccountButton() {
    const { data: user } = useCurrentUser();
    const { isOpen, setIsOpen, root, button } = usePopover();

    return (
        <div ref={root} className="relative [app-region:no-drag]">
            <button ref={button} type="button" aria-expanded={isOpen} aria-label={user ? `Compte : ${user.username}` : "Compte"} onClick={() => setIsOpen(!isOpen)} className="block rounded-full!">
                {user ? (
                    <Avatar src={user.avatar_url} alt="" name={user.username} className="size-8 rounded-full object-cover" />
                ) : (
                    <span aria-hidden="true" className="block size-8 rounded-full bg-foreground/10" />
                )}
            </button>
            {isOpen && (
                <div className="floating under-button absolute top-[calc(100%+0.75rem)] right-0 w-72">
                    <AccountMenu inAdmin={false} onNavigate={() => setIsOpen(false)} />
                </div>
            )}
        </div>
    );
}
