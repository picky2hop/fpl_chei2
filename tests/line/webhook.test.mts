import test from "node:test";
import assert from "node:assert/strict";
import { createLineBotCommandService, handleLineWebhookPayload, type LineBotCommandService } from "../../lib/line/webhook.ts";
import { replyToLine } from "../../lib/line/messaging.ts";
import type { FantasyMyTeamData } from "../../lib/data/line-bot-core.ts";

function fakeCommandService(
  result: Awaited<ReturnType<LineBotCommandService["replyForText"]>>,
  calls: Array<{ text: string; lineUserId?: string; chatType?: "group" | "room" | "user"; chatId?: string }>,
): LineBotCommandService {
  return {
    async replyForText(input) {
      calls.push(input);
      return result;
    },
  };
}

test("replies to an approved command and passes the sender LINE user ID", async () => {
  const replies: unknown[] = [];
  const calls: Array<{ text: string; lineUserId?: string; chatType?: "group" | "room" | "user" }> = [];
  const result = await handleLineWebhookPayload(
    {
      destination: "channel",
      events: [{
        type: "message",
        replyToken: "reply-token",
        source: { type: "group", groupId: "group-id", userId: "line-user-id" },
        message: { type: "text", text: "ผลทาย" },
      }],
    },
    async (reply) => { replies.push(reply); },
    fakeCommandService([{ type: "flex", altText: "prediction", contents: { type: "bubble" } }], calls),
  );

  assert.deepEqual(result, { processed: 1, replied: 1 });
  assert.deepEqual(calls, [{ text: "ผลทาย", lineUserId: "line-user-id", chatType: "group" }]);
  assert.deepEqual(replies, [{
    replyToken: "reply-token",
    messages: [{ type: "flex", altText: "prediction", contents: { type: "bubble" } }],
  }]);
});

test("does not reply to unsupported text", async () => {
  const replies: unknown[] = [];
  const calls: Array<{ text: string; lineUserId?: string; chatType?: "group" | "room" | "user" }> = [];
  const result = await handleLineWebhookPayload(
    {
      destination: "channel",
      events: [{
        type: "message",
        replyToken: "reply-token",
        source: { type: "group", groupId: "group-id" },
        message: { type: "text", text: "ข้อความทั่วไป" },
      }],
    },
    async (reply) => { replies.push(reply); },
    fakeCommandService(null, calls),
  );

  assert.deepEqual(result, { processed: 1, replied: 0 });
  assert.deepEqual(calls, [{ text: "ข้อความทั่วไป", lineUserId: undefined, chatType: "group" }]);
  assert.deepEqual(replies, []);
});

test("passes the group chat ID to award commands", async () => {
  const replies: unknown[] = [];
  const calls: Array<{ text: string; lineUserId?: string; chatType?: "group" | "room" | "user"; chatId?: string }> = [];
  const result = await handleLineWebhookPayload(
    {
      destination: "channel",
      events: [{
        type: "message",
        replyToken: "reply-token",
        source: { type: "group", groupId: "group-id", userId: "line-user-id" },
        message: { type: "text", text: "แชมป์บ๊วยทายผล" },
      }],
    },
    async (reply) => { replies.push(reply); },
    fakeCommandService([{ type: "text", text: "ok" }], calls),
  );

  assert.deepEqual(result, { processed: 1, replied: 1 });
  assert.deepEqual(calls, [{ text: "แชมป์บ๊วยทายผล", lineUserId: "line-user-id", chatType: "group", chatId: "group-id" }]);
  assert.deepEqual(replies, [{ replyToken: "reply-token", messages: [{ type: "text", text: "ok" }] }]);
});

test("passes the room chat ID to Fantasy award commands", async () => {
  const calls: Array<{ text: string; lineUserId?: string; chatType?: "group" | "room" | "user"; chatId?: string }> = [];
  const result = await handleLineWebhookPayload(
    {
      destination: "channel",
      events: [{
        type: "message",
        replyToken: "reply-token",
        source: { type: "room", roomId: "room-id" },
        message: { type: "text", text: "แชมป์บ๊วยเชย" },
      }],
    },
    async () => undefined,
    fakeCommandService([{ type: "text", text: "ok" }], calls),
  );

  assert.deepEqual(result, { processed: 1, replied: 1 });
  assert.deepEqual(calls, [{ text: "แชมป์บ๊วยเชย", lineUserId: undefined, chatType: "room", chatId: "room-id" }]);
});

test("resolves prediction award mentions after loading recipient IDs", async () => {
  const resolverCalls: Array<{ chatType: "group" | "room"; chatId: string; lineUserIds: readonly string[] }> = [];
  const service = createLineBotCommandService({
    async getCurrentStandings() { throw new Error("must not load standings"); },
    async getTodayFixtures() { throw new Error("must not load fixtures"); },
    async getUserPredictions() { throw new Error("must not load predictions"); },
    async getPredictionAwards() {
      return {
        gameweek: 5,
        champions: [{ userId: "u1", lineUserId: "line-member", displayName: "Member", avatarUrl: "", points: 18 }],
        woodenSpoons: [],
        nonChampions: [{ userId: "u2", lineUserId: "line-outside", displayName: "Mark", avatarUrl: "", points: 3 }],
      };
    },
    async getFantasyAwards() { throw new Error("must not load fantasy awards"); },
    async getFantasyTopBottom() { throw new Error("must not load fantasy leaderboard"); },
    async getFantasyTeam() { throw new Error("must not load fantasy team"); },
  }, {
    getMentionableLineUserIds: async (input) => {
      resolverCalls.push(input);
      return new Set(["line-member"]);
    },
  });

  const messages = await service.replyForText({ text: "แชมป์บ๊วยทายผล", chatType: "group", chatId: "group-id" });
  assert.deepEqual(resolverCalls, [{ chatType: "group", chatId: "group-id", lineUserIds: ["line-member", "line-outside"] }]);
  assert.equal(messages?.[1]?.type, "textV2");
  assert.match(JSON.stringify(messages), /\{champion_1\}|Member/);
  assert.match(JSON.stringify(messages), /Mark/);
  assert.doesNotMatch(JSON.stringify(messages), /non_champion_1/);
});

test("resolves Fantasy award mentions after loading recipient IDs", async () => {
  const service = createLineBotCommandService({
    async getCurrentStandings() { throw new Error("must not load standings"); },
    async getTodayFixtures() { throw new Error("must not load fixtures"); },
    async getUserPredictions() { throw new Error("must not load predictions"); },
    async getPredictionAwards() { throw new Error("must not load prediction awards"); },
    async getFantasyAwards() {
      return {
        leagueFplId: 819498,
        leagueName: "เชยเชย Cup",
        gameweek: 1,
        champions: [{ entryId: 1, lineUserId: "line-member", displayName: "Member", avatarUrl: "", teamName: "Member FC", managerName: "Member", points: 70 }],
        woodenSpoons: [{ entryId: 2, lineUserId: "line-outside", displayName: "Mark", avatarUrl: "", teamName: "Mark FC", managerName: "Mark", points: 35 }],
      };
    },
    async getFantasyTopBottom() { throw new Error("must not load fantasy leaderboard"); },
    async getFantasyTeam() { throw new Error("must not load fantasy team"); },
  }, {
    getMentionableLineUserIds: async () => new Set(["line-member"]),
  });

  const messages = await service.replyForText({ text: "แชมป์บ๊วยเชย", chatType: "group", chatId: "group-id" });
  const announcement = messages?.[1];
  assert.equal(announcement?.type, "textV2");
  if (announcement?.type !== "textV2") return;
  assert.match(announcement.text, /\{champion_1\}/);
  assert.match(announcement.text, /Mark/);
  assert.doesNotMatch(announcement.text, /\{wooden_spoon_1\}/);
});

test("returns a safe reply when an approved data command cannot load data", async () => {
  const service = createLineBotCommandService({
    async getCurrentStandings() { throw new Error("database details must stay private"); },
    async getTodayFixtures() { throw new Error("database details must stay private"); },
    async getUserPredictions() { throw new Error("database details must stay private"); },
    async getPredictionAwards() { throw new Error("database details must stay private"); },
    async getFantasyAwards() { throw new Error("database details must stay private"); },
    async getFantasyTopBottom() { throw new Error("database details must stay private"); },
  });

  const messages = await service.replyForText({ text: "บอลวันนี้" });
  assert.equal(messages?.[0]?.type, "text");
  assert.match(messages?.[0]?.type === "text" ? messages[0].text : "", /ลองใหม่|ยังโหลดข้อมูล/);
  assert.doesNotMatch(JSON.stringify(messages), /database details|secret|token/i);
});

test("returns the interactive Flex command menu for the menu command", async () => {
  const service = createLineBotCommandService({
    async getCurrentStandings() { throw new Error("must not load standings for menu"); },
    async getTodayFixtures() { throw new Error("must not load fixtures for menu"); },
    async getUserPredictions() { throw new Error("must not load predictions for menu"); },
    async getPredictionAwards() { throw new Error("must not load awards for menu"); },
    async getFantasyAwards() { throw new Error("must not load fantasy awards for menu"); },
    async getFantasyTopBottom() { throw new Error("must not load fantasy leaderboard for menu"); },
  });

  const messages = await service.replyForText({ text: "เมนู" });
  assert.equal(messages?.length, 1);
  assert.equal(messages?.[0]?.type, "flex");
  assert.match(JSON.stringify(messages), /"label":"ขอตารางทายผล","text":"ขอตาราง"/);
});

test("returns awards Flex and a decorated group announcement", async () => {
  const service = createLineBotCommandService({
    async getCurrentStandings() { throw new Error("must not load standings"); },
    async getTodayFixtures() { throw new Error("must not load fixtures"); },
    async getUserPredictions() { throw new Error("must not load predictions"); },
    async getPredictionAwards() {
      return {
        gameweek: 5,
        champions: [{ userId: "u1", lineUserId: "line-1", displayName: "Ar Tao", avatarUrl: "", points: 18 }],
        woodenSpoons: [{ userId: "u2", lineUserId: "line-2", displayName: "สำรอง", avatarUrl: "", points: 3 }],
        nonChampions: [{ userId: "u2", lineUserId: "line-2", displayName: "สำรอง", avatarUrl: "", points: 3 }],
      };
    },
    async getFantasyAwards() { throw new Error("must not load fantasy awards"); },
    async getFantasyTopBottom() { throw new Error("must not load fantasy leaderboard"); },
  });

  const messages = await service.replyForText({ text: "แชมป์บ๊วยทายผล", chatType: "group" });

  assert.equal(messages?.length, 2);
  assert.equal(messages?.[0]?.type, "flex");
  assert.equal(messages?.[1]?.type, "textV2");
  assert.match(JSON.stringify(messages), /Ar Tao|สำรอง|champion_1|non_champion_1|โอนเงินให้แชมป์/);
  assert.doesNotMatch(JSON.stringify(messages), /wooden_spoon/);
});

test("returns Fantasy Chei Flex and a group announcement with mentions", async () => {
  const service = createLineBotCommandService({
    async getCurrentStandings() { throw new Error("must not load standings"); },
    async getTodayFixtures() { throw new Error("must not load fixtures"); },
    async getUserPredictions() { throw new Error("must not load predictions"); },
    async getPredictionAwards() { throw new Error("must not load prediction awards"); },
    async getFantasyAwards(leagueFplId) {
      assert.equal(leagueFplId, 819498);
      return {
        leagueFplId,
        leagueName: "เชยเชย Cup",
        gameweek: 1,
        champions: [{ entryId: 1, lineUserId: "line-1", displayName: "Champion", avatarUrl: "", teamName: "Champion FC", managerName: "Champion", points: 70 }],
        woodenSpoons: [{ entryId: 2, lineUserId: "line-2", displayName: "Spoon", avatarUrl: "", teamName: "Spoon FC", managerName: "Spoon", points: 35 }],
      };
    },
  });

  const messages = await service.replyForText({ text: "แชมป์บ๊วยเชย", chatType: "group" });
  assert.equal(messages?.length, 2);
  assert.equal(messages?.[0]?.type, "flex");
  assert.equal(messages?.[1]?.type, "textV2");
  assert.match(JSON.stringify(messages), /เชยเชย Cup|Champion FC|Spoon FC|champion_1|wooden_spoon_1/);
});

test("returns only one Fantasy Khao Flex without an announcement", async () => {
  const service = createLineBotCommandService({
    async getCurrentStandings() { throw new Error("must not load standings"); },
    async getTodayFixtures() { throw new Error("must not load fixtures"); },
    async getUserPredictions() { throw new Error("must not load predictions"); },
    async getPredictionAwards() { throw new Error("must not load prediction awards"); },
    async getFantasyAwards(leagueFplId) {
      assert.equal(leagueFplId, 819502);
      return {
        leagueFplId,
        leagueName: "เขาค้อ inLove",
        gameweek: 1,
        champions: [{ entryId: 3, lineUserId: "line-3", displayName: "Champion", avatarUrl: "", teamName: "Champion FC", managerName: "Champion", points: 70 }],
        woodenSpoons: [],
      };
    },
  });

  const messages = await service.replyForText({ text: "แชมป์บ๊วยเขาค้อ", chatType: "group" });
  assert.equal(messages?.length, 1);
  assert.equal(messages?.[0]?.type, "flex");
  assert.doesNotMatch(JSON.stringify(messages), /textV2|mention/);
});

test("returns the Chei Fantasy Top/Bottom Flex for the new bot command", async () => {
  const service = createLineBotCommandService({
    async getCurrentStandings() { throw new Error("must not load prediction standings"); },
    async getTodayFixtures() { throw new Error("must not load fixtures"); },
    async getUserPredictions() { throw new Error("must not load predictions"); },
    async getPredictionAwards() { throw new Error("must not load prediction awards"); },
    async getFantasyAwards() { throw new Error("must not load fantasy awards"); },
    async getFantasyTopBottom(leagueFplId) {
      assert.equal(leagueFplId, 819498);
      return {
        leagueFplId,
        leagueName: "เชยเชย Cup",
        gameweek: 1,
        rows: [
          { rank: 1, managerName: "Top Manager", teamName: "Top FC", avatarUrl: "https://example.test/top.png", points: 70 },
          { rank: 6, managerName: "Bottom Manager", teamName: "Bottom FC", avatarUrl: null, points: 10 },
        ],
      };
    },
  });

  const messages = await service.replyForText({ text: "Top 5 + บ๊วย 5", chatType: "group" });
  assert.equal(messages?.length, 1);
  assert.equal(messages?.[0]?.type, "flex");
  assert.match(JSON.stringify(messages), /เชยเชย Cup|Top Manager|Bottom Manager|Top 5|Bottom 5/);
  assert.doesNotMatch(JSON.stringify(messages), /textV2|mention/);
});

const myFantasyTeam: FantasyMyTeamData = {
  leagueFplId: 819498,
  leagueName: "เชยเชย Cup",
  entryId: 498,
  displayName: "Picky",
  avatarUrl: "https://example.test/avatar.png",
  teamName: "Chei FC",
  managerName: "Picky Manager",
  squad: {
    gameweekNumber: 1,
    formation: "4-4-2",
    captainPlayerId: 1,
    viceCaptainPlayerId: 2,
    starters: [],
    bench: [],
  },
};

test("returns the mapped Fantasy team Flex for the my-team command", async () => {
  const service = createLineBotCommandService({
    async getCurrentStandings() { throw new Error("must not load standings"); },
    async getTodayFixtures() { throw new Error("must not load fixtures"); },
    async getUserPredictions() { throw new Error("must not load predictions"); },
    async getPredictionAwards() { throw new Error("must not load prediction awards"); },
    async getFantasyAwards() { throw new Error("must not load fantasy awards"); },
    async getFantasyTopBottom() { throw new Error("must not load fantasy leaderboard"); },
    async getFantasyTeam(lineUserId) {
      assert.equal(lineUserId, "line-user-1");
      return myFantasyTeam;
    },
  });

  const messages = await service.replyForText({ text: "ทีมของฉัน", lineUserId: "line-user-1" });
  assert.equal(messages?.length, 1);
  assert.equal(messages?.[0]?.type, "flex");
  assert.match(JSON.stringify(messages), /Chei FC|Picky/);
});

test("returns the requested no-team message when my-team has no Fantasy mapping", async () => {
  const service = createLineBotCommandService({
    async getCurrentStandings() { throw new Error("must not load standings"); },
    async getTodayFixtures() { throw new Error("must not load fixtures"); },
    async getUserPredictions() { throw new Error("must not load predictions"); },
    async getPredictionAwards() { throw new Error("must not load prediction awards"); },
    async getFantasyAwards() { throw new Error("must not load fantasy awards"); },
    async getFantasyTopBottom() { throw new Error("must not load fantasy leaderboard"); },
    async getFantasyTeam() { return null; },
  });

  const messages = await service.replyForText({ text: "ทีมของฉัน", lineUserId: "line-user-1" });
  assert.deepEqual(messages, [{ type: "text", text: "ไม่พบทีมของคุณ กรุณาติดต่อ admin" }]);
});

test("ignores LINE verification payloads and non-text events", async () => {
  const replies: unknown[] = [];
  const calls: Array<{ text: string; lineUserId?: string; chatType?: "group" | "room" | "user" }> = [];
  const result = await handleLineWebhookPayload(
    { destination: "channel", events: [{ type: "follow", replyToken: "unused" }] },
    async (reply) => { replies.push(reply); },
    fakeCommandService(null, calls),
  );

  assert.deepEqual(result, { processed: 1, replied: 0 });
  assert.deepEqual(calls, []);
  assert.deepEqual(replies, []);
});

test("sends a reply through the LINE Messaging API endpoint", async () => {
  let request: { url: string; init?: RequestInit } | undefined;
  const response = await replyToLine({
    accessToken: "access-token-for-test-only",
    replyToken: "reply-token",
    messages: [{ type: "text", text: "hello" }],
    fetchImpl: async (input, init) => {
      request = { url: String(input), init };
      return new Response(null, { status: 200 });
    },
  });

  assert.equal(response.ok, true);
  assert.equal(request?.url, "https://api.line.me/v2/bot/message/reply");
  assert.equal(request?.init?.method, "POST");
  assert.equal(request?.init?.headers && new Headers(request.init.headers).get("authorization"), "Bearer access-token-for-test-only");
  assert.deepEqual(JSON.parse(String(request?.init?.body)), {
    replyToken: "reply-token",
    messages: [{ type: "text", text: "hello" }],
  });
});

test("exposes only allow-listed LINE API diagnostics when a reply is rejected", async () => {
  await assert.rejects(
    replyToLine({
      accessToken: "access-token-for-test-only",
      replyToken: "reply-token",
      messages: [{ type: "text", text: "hello" }],
      fetchImpl: async () => new Response(JSON.stringify({
        message: "The reply-token request has 1 error(s)",
        details: [{
          message: "Bearer access-token-for-test-only may not be empty",
          property: "messages[0].contents.body.contents[1].text",
          ignored: "reply-token",
        }],
        accessToken: "access-token-for-test-only",
        requestBody: "channel-secret",
      }), {
        status: 400,
        headers: { "content-type": "application/json" },
      }),
    }),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.equal(error.name, "LineMessagingApiError");
      const diagnostic = (error as Error & { diagnostic?: unknown }).diagnostic;
      assert.deepEqual(diagnostic, {
        status: 400,
        message: "The [REDACTED] request has 1 error(s)",
        details: [{
          message: "Bearer [REDACTED] may not be empty",
          property: "messages[0].contents.body.contents[1].text",
        }],
      });
      assert.doesNotMatch(JSON.stringify(diagnostic), /access-token-for-test-only|reply-token|channel-secret|ignored|requestBody/);
      return true;
    },
  );
});

test("falls back to a status-only diagnostic for a non-JSON LINE error response", async () => {
  await assert.rejects(
    replyToLine({
      accessToken: "access-token-for-test-only",
      replyToken: "reply-token",
      messages: [{ type: "text", text: "hello" }],
      fetchImpl: async () => new Response("upstream response is not JSON", { status: 502 }),
    }),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.equal(error.name, "LineMessagingApiError");
      assert.deepEqual((error as Error & { diagnostic?: unknown }).diagnostic, { status: 502 });
      return true;
    },
  );
});
