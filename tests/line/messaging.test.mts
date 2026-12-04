import assert from "node:assert/strict";
import test from "node:test";
import { getLineChatMemberIds } from "../../lib/line/messaging.ts";

test("loads paginated group member IDs", async () => {
  const requests: Array<{ url: string; authorization: string | null }> = [];
  const responses = [
    new Response(JSON.stringify({ memberIds: ["line-1"], next: "cursor-1" }), { status: 200 }),
    new Response(JSON.stringify({ memberIds: ["line-2", "line-1"] }), { status: 200 }),
  ];

  const members = await getLineChatMemberIds({
    accessToken: "access-token-for-test-only",
    chatType: "group",
    chatId: "group/with-slash",
    fetchImpl: async (input, init) => {
      requests.push({ url: String(input), authorization: new Headers(init?.headers).get("authorization") });
      return responses.shift()!;
    },
  });

  assert.deepEqual([...members!], ["line-1", "line-2"]);
  assert.match(requests[0].url, /\/v2\/bot\/group\/group%2Fwith-slash\/members\/ids$/);
  assert.match(requests[1].url, /[?&]start=cursor-1$/);
  assert.deepEqual(requests.map((request) => request.authorization), [
    "Bearer access-token-for-test-only",
    "Bearer access-token-for-test-only",
  ]);
});

test("uses the room member endpoint", async () => {
  let requestedUrl = "";
  const members = await getLineChatMemberIds({
    accessToken: "access-token-for-test-only",
    chatType: "room",
    chatId: "room-id",
    fetchImpl: async (input) => {
      requestedUrl = String(input);
      return new Response(JSON.stringify({ memberIds: ["line-1"] }), { status: 200 });
    },
  });

  assert.deepEqual([...members!], ["line-1"]);
  assert.equal(requestedUrl, "https://api.line.me/v2/bot/room/room-id/members/ids");
});

test("returns null when member lookup is unavailable or malformed", async () => {
  const unavailable = await getLineChatMemberIds({
    accessToken: "access-token-for-test-only",
    chatType: "group",
    chatId: "group-id",
    fetchImpl: async () => new Response("forbidden", { status: 403 }),
  });
  const malformed = await getLineChatMemberIds({
    accessToken: "access-token-for-test-only",
    chatType: "group",
    chatId: "group-id",
    fetchImpl: async () => new Response(JSON.stringify({ memberIds: "not-an-array" }), { status: 200 }),
  });
  const networkFailure = await getLineChatMemberIds({
    accessToken: "access-token-for-test-only",
    chatType: "group",
    chatId: "group-id",
    fetchImpl: async () => { throw new Error("network details must stay private"); },
  });

  assert.equal(unavailable, null);
  assert.equal(malformed, null);
  assert.equal(networkFailure, null);
});
