// @vitest-environment node
import { Agent, createServer, request, type Server } from "node:http";
import { connect, type AddressInfo } from "node:net";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { followSystemProxy, PROXY_CHECK_MS, proxyIn } from "./proxy";

const listen = (server: Server) => new Promise<number>((resolve) => server.listen(0, "127.0.0.1", () => resolve((server.address() as AddressInfo).port)));

let api: Server;
let proxy: Server;
let through: string[];
let url: string;
let answer: string;
let stop: (() => void) | undefined;
beforeEach(async () => {
    through = [];
    api = createServer((_request, response) => response.end("hello"));
    // As a real one: asked for a page (Node 26, for http), or for a tunnel (Node 24, and https).
    proxy = createServer(({ url: target }, response) => {
        through.push(new URL(target!).host);
        // Its own agent: the global one goes through the proxy.
        request(target!, { agent: new Agent() }, (answered) => answered.pipe(response)).end();
    }).on("connect", ({ url: target }, socket) => {
        through.push(target!);
        const [host, port] = target!.split(":");
        const upstream = connect(Number(port), host, () => {
            socket.write("HTTP/1.1 200 OK\r\n\r\n");
            upstream.pipe(socket).pipe(upstream);
        });
        for (const one of [upstream, socket]) one.on("error", () => undefined);
    });
    url = `http://127.0.0.1:${await listen(api)}/`;
    answer = `PROXY 127.0.0.1:${await listen(proxy)}`;
});
afterEach(() => {
    stop?.();
    vi.useRealTimers();
    vi.restoreAllMocks();
    for (const server of [api, proxy]) {
        server.closeAllConnections();
        server.close();
    }
});

it("reads the system's answer", () => {
    expect(proxyIn("DIRECT")).toBeNull();
    expect(proxyIn("")).toBeNull();
    expect(proxyIn("PROXY proxy.school:3128; DIRECT")).toBe("http://proxy.school:3128");
    expect(proxyIn("HTTPS proxy.school:443")).toBe("https://proxy.school:443");
    // Node can't use these.
    expect(proxyIn("SOCKS5 proxy.school:1080; PROXY other:80")).toBe("http://other:80");
    expect(proxyIn("PROXY proxy.school:none; PROXY other:80")).toBe("http://other:80");
    // The first that is asked for: no proxy.
    expect(proxyIn("DIRECT; PROXY other:80")).toBeNull();
});

it("reaches the server as the system says, and follows it when it changes", async () => {
    const resolve = vi.fn(async () => answer);
    const follow = followSystemProxy(url, resolve);
    stop = follow.stop;
    await follow.check();
    expect(await (await fetch(url)).text()).toBe("hello");
    expect(through).toEqual([new URL(url).host]);
    answer = "DIRECT";
    await follow.check();
    expect(await (await fetch(url)).text()).toBe("hello");
    expect(through).toHaveLength(1);
    expect(resolve).toHaveBeenCalledWith(url);
});

it("looks again regularly, and goes on without the system's answer", async () => {
    vi.useFakeTimers();
    const logged = vi.spyOn(console, "error").mockReturnValue();
    const resolve = vi.fn(async () => Promise.reject(new Error("no answer")));
    stop = followSystemProxy(url, resolve).stop;
    await vi.advanceTimersByTimeAsync(PROXY_CHECK_MS);
    expect(resolve).toHaveBeenCalledTimes(2);
    expect(logged).toHaveBeenCalled();
});
