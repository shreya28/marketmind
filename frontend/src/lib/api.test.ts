import { afterEach, describe, expect, it, vi } from "vitest";

import { api, ApiError, errorMessage, fieldErrors } from "./api";

afterEach(() => vi.unstubAllGlobals());

describe("api client", () => {
  it("sends the CSRF header on writes but not on reads", async () => {
    const fetchMock = vi.fn().mockImplementation(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await api.get("/x", { a: 1, empty: "", list: [1, 2] });
    await api.post("/y", { b: 2 });
    const [getUrl, getInit] = fetchMock.mock.calls[0];
    const [, postInit] = fetchMock.mock.calls[1];
    expect(getUrl).toBe("/api/v1/x?a=1&list=1&list=2");
    expect(getInit.headers["x-mm-csrf"]).toBeUndefined();
    expect(postInit.headers["x-mm-csrf"]).toBe("1");
    expect(postInit.body).toBe('{"b":2}');
  });

  it("turns the uniform error body into ApiError", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(
      JSON.stringify({ error: { code: "validation_error", message: "Some fields need attention.", details: [{ field: "name", message: "Value error, Too short" }] } }),
      { status: 422 },
    )));
    const err = (await api.post("/businesses", {}).catch((e: unknown) => e)) as ApiError;
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(422);
    expect(errorMessage(err)).toBe("Some fields need attention.");
    expect(fieldErrors(err)).toEqual({ name: "Too short" });
  });
});
