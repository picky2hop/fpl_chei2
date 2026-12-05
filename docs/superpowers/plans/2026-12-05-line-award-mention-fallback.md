# LINE Award Mention Fallback Implementation Plan

> Superseded by `2026-12-05-line-award-member-profile-fallback.md` after confirming that the Production LINE Official Account is not Verified/Premium.

> **For agentic workers:** REQUIRED SUB-SKILL: Use native execution in the current session and follow the TDD steps below task-by-task.

**Goal:** ให้คำสั่งแชมป์บ๊วยส่งข้อความได้เสมอ โดย mention เฉพาะสมาชิก group/room และใช้ชื่อ LINE แทนเมื่อ mention ไม่ได้

**Architecture:** เพิ่ม read-only LINE group/room member resolver ใน messaging layer แล้วส่งผลตรวจเป็น `mentionableLineUserIds` ผ่าน webhook เข้า common announcement builders การตรวจล้มเหลวจะ fail-safe เป็น set ว่าง จึงไม่สร้าง mention ใด ๆ แต่ยังส่งข้อความชื่อธรรมดาได้

**Tech Stack:** Next.js 16.2.12 Route Handler, TypeScript, LINE Messaging API, Node test runner ผ่าน `npm.cmd`

**Spec:** `docs/superpowers/specs/2026-12-05-line-award-mention-fallback-design.md`

## Global Constraints

- ไม่แก้ Production data, Supabase schema หรือ award records
- ใช้ `npm.cmd` บน Windows
- เก็บ access token ฝั่ง serverเท่านั้น และห้ามแสดง secret ใน logs/tests
- ไม่ retry reply token ด้วย message ชุดใหม่
- รักษา Fantasy Khao command เป็น Flex อย่างเดียว
- ห้ามแตะไฟล์ modified/untracked เดิมนอก scope
- ห้าม commit/push จนกว่าจะได้รับอนุมัติแยกต่างหาก

## Review Focus

- สมาชิก group ที่มี `lineUserId` ต้องยังถูก mention — Task 1/2
- ผู้ได้รับรางวัลที่ไม่อยู่ใน group ต้องเป็นชื่อธรรมดา — Task 1/2
- LINE member API ตอบ 403/timeout ต้อง fallback เป็นชื่อทุกคนและไม่ทำให้ reply ล้ม — Task 1/3
- room ต้องใช้ room endpoint และ roomId ไม่ใช่ groupId — Task 1/3
- จำกัด mention สูงสุด 20 คนเดิม — Task 2

---

### Task 1: Add read-only group/room member resolver

**Files:**
- Modify: `lib/line/messaging.ts`
- Modify: `lib/line/webhook.ts`
- Modify: `app/api/line/webhook/route.ts`
- Test: `tests/line/messaging.test.mts` or existing messaging tests
- Test: `tests/line/webhook.test.mts`

**Interfaces:**
- Produce `getLineChatMemberIds({ accessToken, chatType, chatId, fetchImpl? }): Promise<Set<string> | null>`
- Extend webhook source with `roomId?: string`
- Extend command input with optional `mentionableLineUserIds?: ReadonlySet<string>`

- [ ] **Step 1: Write failing tests**

  Test group URL `/v2/bot/group/{groupId}/members/ids`, room URL `/v2/bot/room/{roomId}/members/ids`, pagination, and null fallback on non-OK response. Test webhook forwards the resolved set only for award commands.

- [ ] **Step 2: Run tests to verify RED**

  Run: `npm.cmd test`

  Expected: new resolver/webhook tests fail because the resolver and new input are not implemented.

- [ ] **Step 3: Implement the minimal resolver and webhook plumbing**

  Use server-side `fetch` with Authorization header, follow `next` pagination, return `null` on API failure, and convert `null` to an empty mentionable set in the award command path.

- [ ] **Step 4: Run focused tests to verify GREEN**

  Run: `npm.cmd test`

  Expected: resolver and webhook tests pass without exposing access tokens or group IDs in diagnostics.

### Task 2: Filter mention substitutions in common award announcements

**Files:**
- Modify: `lib/line/announcement.ts`
- Test: `tests/line/announcement.test.mts`

**Interfaces:**
- Add optional `mentionableLineUserIds?: ReadonlySet<string>` to prediction and Fantasy announcement inputs.

- [ ] **Step 1: Write failing tests**

  Add prediction and Fantasy cases where one recipient is absent from the mentionable set; assert the member remains a substitution and the absent recipient appears as a plain display name. Add empty-set fallback asserting no `textV2` mention substitutions.

- [ ] **Step 2: Run tests to verify RED**

  Run: `npm.cmd test`

  Expected: the new tests fail because any non-null `lineUserId` is currently mentioned.

- [ ] **Step 3: Implement the minimal mention filter**

  Treat an omitted set as legacy/default behavior for direct builder callers; when a set is provided, require membership in that set before adding a substitution. Preserve the existing 20-mention chunking and plain-name formatting.

- [ ] **Step 4: Run focused tests to verify GREEN**

  Run: `npm.cmd test`

  Expected: prediction and Fantasy announcement tests pass.

### Task 3: Final verification

**Files:**
- Review: all files changed by Tasks 1–2

- [ ] **Step 1: Run full verification**

  Run: `npm.cmd test`, `npm.cmd run lint`, `npm.cmd run build`, `git diff --check`

- [ ] **Step 2: Review scope**

  Confirm no Supabase mutation, no migration, no secrets, no unrelated files staged, and no commit/push without separate approval.
