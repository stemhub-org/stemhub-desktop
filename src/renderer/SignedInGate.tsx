import type { ReactNode } from "react";
import { Navigate } from "react-router";
import { getAccessToken } from "./authToken";

/** Signed out, leads to signing in at once. The web's pages wait for the server to say so, which it can't offline. */
export function SignedInGate({ children }: { children: ReactNode }) {
    return getAccessToken() === null ? <Navigate to="/login" replace /> : children;
}
