// The one call made without a session: it gives one.
import { z } from "zod";
import { ANSWER_TIMEOUT_MS, APP_VERSION_HEADER } from "./client";
import { answerError, foreignAnswerError, networkError, parseJson } from "./errors";

const answerSchema = z.object({ access_token: z.string().min(1) });

/** The session's token, for the code the browser gave (stemhub/backend/src/stemhub/app_sign_in.py). */
export async function exchangeCode(options: { baseUrl: string; appVersion: string }, code: string, verifier: string): Promise<string> {
    const { status, text } = await ask(`${options.baseUrl.replace(/\/+$/, "")}/auth/app/token`, {
        method: "POST",
        headers: { "Content-Type": "application/json", [APP_VERSION_HEADER]: options.appVersion },
        body: JSON.stringify({ code, verifier }),
        signal: AbortSignal.timeout(ANSWER_TIMEOUT_MS),
    });
    if (status < 200 || status > 299) throw answerError(status, text);
    const answer = answerSchema.safeParse(parseJson(text));
    if (!answer.success) throw foreignAnswerError(status, answer.error);
    return answer.data.access_token;
}

async function ask(url: string, init: RequestInit): Promise<{ status: number; text: string }> {
    try {
        const response = await fetch(url, init);
        return { status: response.status, text: await response.text() };
    } catch (cause) {
        throw networkError(cause);
    }
}
