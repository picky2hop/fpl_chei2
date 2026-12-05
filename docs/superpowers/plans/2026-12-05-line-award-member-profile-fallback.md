# LINE Award Member Profile Fallback Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use native execution in this session and implement task-by-task with TDD.

**Goal:** ตรวจสมาชิกผู้ได้รับรางวัลรายคนด้วย LINE group/room member profile API เพื่อให้สมาชิกในกลุ่มถูก mention และผู้ที่อยู่นอกกลุ่มแสดงชื่อธรรมดา

**Architecture:** เปลี่ยนจากการ resolve รายชื่อสมาชิกทั้งกลุ่มก่อนเรียก command service เป็นการส่ง `chatId` เข้า command service แล้วให้ service resolve หลังโหลด award recipients ซึ่งทำให้รู้ `lineUserId` ที่ต้องตรวจจริง ใช้ resolver แบบขนานและ fail-safe รายคน

**Tech Stack:** TypeScript, Next.js 16 App Router, Node test runner, LINE Messaging API

**Spec:** `docs/superpowers/specs/2026-12-05-line-award-member-profile-fallback-design.md`

## Global Constraints

- ห้ามแสดงหรือบันทึก channel access token, reply token หรือ secret
- ห้ามแก้ Supabase schema/data และห้ามใช้ Production data เพื่อทดสอบ
- ใช้ `npm.cmd` บน Windows
- ห้ามเปลี่ยนกติกา award หรือ Fantasy Khao announcement behavior
- คง maximum 20 mentions ต่อข้อความ

## Review Focus

- LINE returns `404` for Mark: only Mark becomes plain text
- LINE returns `403` for one or all profile checks: reply remains successful and affected names are plain
- Group and room use distinct API paths and IDs
- Direct command callers without resolver preserve existing mention behavior
- Duplicate/null recipient IDs do not create duplicate requests or invalid mentions

### Task 1: Add per-recipient profile membership resolver

**Files:**
- Modify: `lib/line/messaging.ts`
- Test: `tests/line/messaging.test.mts`

**Interfaces:**
- Produce `getLineChatMemberProfile(input: { accessToken: string; chatType: "group" | "room"; chatId: string; lineUserId: string; fetchImpl?: typeof fetch }): Promise<boolean | null>`
- Produce `getLineChatMentionableMemberIds(input: { accessToken: string; chatType: "group" | "room"; chatId: string; lineUserIds: readonly string[]; fetchImpl?: typeof fetch }): Promise<Set<string>>`
- `true` means HTTP 200, `false` means HTTP 404, `null` means other failure

- [ ] Write failing tests for group/room URLs, 200 member, 404 non-member, and mixed recipient resolution
- [ ] Run focused messaging tests and confirm RED because new exports are missing
- [ ] Implement the two resolver functions with encoded path parameters, no response-body logging, parallel unique checks, and per-recipient fail-safe behavior
- [ ] Run focused messaging tests and confirm GREEN

### Task 2: Resolve mentions after award data is loaded

**Files:**
- Modify: `lib/line/webhook.ts`
- Modify: `app/api/line/webhook/route.ts`
- Test: `tests/line/webhook.test.mts`

**Interfaces:**
- `LineMentionMemberResolver` accepts `{ chatType, chatId, lineUserIds }` and returns `Promise<ReadonlySet<string>>`
- `createLineBotCommandService(data, { getMentionableLineUserIds? })` resolves recipients after `getPredictionAwards`/`getFantasyAwards`
- Webhook command input carries `chatId` only for relevant award commands so existing non-award callers remain compatible

- [ ] Write failing service tests for prediction and Fantasy mixed membership
- [ ] Run focused webhook tests and confirm RED because service does not yet invoke a recipient-aware resolver
- [ ] Implement service options and pass the resolved set into announcement builders
- [ ] Update default route service wiring to use the per-recipient resolver and stop calling the group member-ID endpoint
- [ ] Update webhook plumbing to pass group/room `chatId` without pre-resolving the whole group
- [ ] Run focused webhook tests and confirm GREEN

### Task 3: Regression and release verification

**Files:**
- Modify: `docs/superpowers/specs/2026-12-05-line-award-member-profile-fallback-design.md`
- Modify: `docs/superpowers/plans/2026-12-05-line-award-member-profile-fallback.md`

- [ ] Run `npm.cmd run test`
- [ ] Run `npm.cmd run lint`
- [ ] Run `npm.cmd run build`
- [ ] Run `git diff --check`
- [ ] Inspect `git status --short --branch` and confirm unrelated dirty/untracked files were not staged
- [ ] Report production impact and remaining risk; do not commit/push without explicit approval
