import assert from "node:assert/strict";
import test from "node:test";
import { getLineChatMemberIds, getLineChatMemberProfile, getLineChatMentionableMemberIds } from "../../lib/line/messaging.ts";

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

test("checks a known group or room member by profile endpoint", async () => {
  const requestedUrls: string[] = [];
  const groupMember = await getLineChatMemberProfile({
    accessToken: "access-token-for-test-only",
    chatType: "group",
    chatId: "group-id",
    lineUserId: "line-user/1",
    fetchImpl: async (input) => {
      requestedUrls.push(String(input));
      return new Response(JSON.stringify({ displayName: "Member" }), { status: 200 });
    },
  });
  const roomMember = await getLineChatMemberProfile({
    accessToken: "access-token-for-test-only",
    chatType: "room",
    chatId: "room-id",
    lineUserId: "line-2",
    fetchImpl: async (input) => {
      requestedUrls.push(String(input));
      return new Response(JSON.stringify({ displayName: "Room member" }), { status: 200 });
    },
  });

  assert.equal(groupMember, true);
  assert.equal(roomMember, true);
  assert.deepEqual(requestedUrls, [
    "https://api.line.me/v2/bot/group/group-id/member/line-user%2F1",
    "https://api.line.me/v2/bot/room/room-id/member/line-2",
  ]);
});

test("treats a profile 404 as a non-member and keeps only confirmed recipients", async () => {
  const profile = await getLineChatMemberProfile({
    accessToken: "access-token-for-test-only",
    chatType: "group",
    chatId: "group-id",
    lineUserId: "line-outside",
    fetchImpl: async () => new Response(null, { status: 404 }),
  });
  const requestedIds: string[] = [];
  const mentionable = await getLineChatMentionableMemberIds({
    accessToken: "access-token-for-test-only",
    chatType: "group",
    chatId: "group-id",
    lineUserIds: ["line-member", "line-outside", "line-member", "", "line-unknown"],
    fetchImpl: async (input) => {
      const lineUserId = decodeURIComponent(String(input).split("/member/")[1] ?? "");
      requestedIds.push(lineUserId);
      if (lineUserId === "line-member") return new Response(null, { status: 200 });
      if (lineUserId === "line-outside") return new Response(null, { status: 404 });
      return new Response(null, { status: 403 });
    },
  });

  assert.equal(profile, false);
  assert.deepEqual([...mentionable], ["line-member"]);
  assert.deepEqual(requestedIds.sort(), ["line-member", "line-outside", "line-unknown"]);
});
