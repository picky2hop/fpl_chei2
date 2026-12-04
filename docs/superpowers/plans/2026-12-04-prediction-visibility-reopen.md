# Prediction Visibility Reopen Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use native execution in the current session and follow the TDD steps below task-by-task.

**Goal:** คืนคำทายของเพื่อนและเปอร์เซ็นต์ของคู่สุดท้ายหลัง fixture เป็น `finished` ให้สอดคล้องกันทุกหน้าของเกมทายผล

**Architecture:** คง `prediction_visibility` เป็น state สำหรับเลือกคู่ที่ถูกซ่อน แต่ย้ายจุดตัดสินใจว่า “ยังต้อง redact หรือไม่” ไปอยู่ที่ `redactPredictionBook` โดยใช้ fixture status จาก dashboard เป็น source เดียวกับ marker ที่ใช้แสดงผล จากนั้นเพิ่ม regression tests ให้ leaderboard และ player detail ไม่ได้รับ prediction book ที่ค้างการ redact หลังแข่งจบ

**Tech Stack:** Next.js 16.2.12, React 19, TypeScript, Node test runner ผ่าน `npm.cmd`, Supabase read-only verification

**Spec:** `docs/superpowers/specs/2026-12-04-prediction-visibility-reopen-design.md`

## Global Constraints

- ไม่แก้ Production data และไม่เพิ่ม migration
- ไม่เปลี่ยน `is_current`, กฎการสุ่มคู่สุดท้าย หรือความถี่ sync
- รักษาการ fail-closed เมื่อ visibility state เป็น `unavailable`
- ใช้ `npm.cmd` บน Windows
- ห้ามแตะไฟล์ modified/untracked เดิมนอก scope
- ห้าม commit/push จนกว่าจะได้รับอนุมัติแยกต่างหาก

## Review Focus

- Fixture ที่ถูกเลือกและยังไม่จบต้องซ่อนคำทายเพื่อน — ทดสอบใน Task 1
- Fixture ที่ถูกเลือกและจบแล้วต้องคืนคำทายเพื่อน — ทดสอบใน Task 1
- Visibility state unavailable ต้องยังซ่อนข้อมูล — ทดสอบใน Task 1
- Leaderboard ต้องไม่กรองผู้เล่นที่มีคำทายครบเพียงเพราะคู่สุดท้ายถูก redact — ทดสอบใน Task 2
- การแก้ต้องไม่กระทบ percentages/fixture marker ที่เปิดหลัง `finished` — ทดสอบใน Task 2

---

### Task 1: Make prediction-book redaction status-aware

**Files:**
- Modify: `lib/data/prediction-visibility.ts`
- Modify: `lib/data/dashboard.ts`
- Test: `tests/data/prediction-visibility.test.mts`

**Interfaces:**
- `redactPredictionBook` จะรับข้อมูล fixture status ของ gameweek เพิ่มจาก `dashboard.ts`
- ฟังก์ชันจะคง prediction ของ peer ถ้า hidden fixture มีสถานะ `finished`

- [ ] **Step 1: Write the failing tests**

  เพิ่ม test ที่ยืนยันว่า peer prediction ของ `hidden-fixture` ถูกซ่อนเมื่อ fixture เป็น `scheduled` และถูกคืนกลับเมื่อเป็น `finished`; คง test unavailable fail-closed เดิมไว้

- [ ] **Step 2: Run tests to verify RED**

  Run: `npm.cmd test`

  Expected: test ใหม่ที่ตรวจ `finished` fail เพราะ implementation ปัจจุบันลบ hidden fixture จาก peer เสมอ

- [ ] **Step 3: Implement the minimal status-aware redaction**

  เพิ่ม input map ของ fixtures ต่อ gameweek หรือโครงสร้างเทียบเท่าที่ชัดเจน แล้วให้ฟังก์ชัน redact เฉพาะเมื่อ selected hidden fixture ยังไม่ `finished`; แก้ call site ใน `getDashboardData` ให้ส่ง status ที่มาจาก `fixtureRows` โดยไม่แก้ query หรือ schema

- [ ] **Step 4: Run focused tests to verify GREEN**

  Run: `npm.cmd test`

  Expected: test ใหม่และ test เดิมทั้งหมดผ่าน

### Task 2: Verify dashboard consumers use the restored prediction book

**Files:**
- Test: `tests/data/dashboard-prediction-visibility.test.mts`
- Test: `tests/predictions.test.mts`
- Inspect only unless a minimal assertion-driven change is required: `app/components/prediction-app-final.tsx`, `lib/data/dashboard-core.ts`

**Interfaces:**
- ใช้ `redactPredictionBook` output ที่คืน peer prediction หลัง fixture finished
- ไม่เพิ่ม alternate visibility rule ใน component

- [ ] **Step 1: Write failing consumer regression tests**

  เพิ่ม test ที่ยืนยัน fixture finished ยังคืน percentages และเพิ่ม test เชิง helper ว่า entry ที่มี prediction ครบทุกคู่รวมถึงคู่ที่เพิ่งเปิดกลับมาไม่ถูกกรองออกจาก leaderboard

- [ ] **Step 2: Run focused tests to verify RED**

  Run: `npm.cmd test`

  Expected: test ใหม่ที่จำลอง redacted peer book ก่อนแก้ fail; marker/percentage tests เดิมต้องยังผ่าน

- [ ] **Step 3: Make only the minimal consumer adjustment if tests identify one**

  หาก test พบว่า component ยังส่ง hidden fixture id หรือใช้ map ผิดชุด ให้แก้เฉพาะ call site ที่จำเป็น; ห้ามสร้าง visibility logic ซ้ำใน UI

- [ ] **Step 4: Run the full suite**

  Run: `npm.cmd test`

  Expected: all tests pass with no unrelated failures

### Task 3: Final verification and handoff

**Files:**
- Inspect: `git diff`, `git status`, relevant changed files

- [ ] **Step 1: Run static and production checks**

  Run: `npm.cmd run lint`, `npm.cmd run build`, `git diff --check`

- [ ] **Step 2: Re-run read-only Production verification**

  Query GW13 fixture statuses, selected visibility row, and active prediction counts only; do not write data

- [ ] **Step 3: Review scope and report**

  ยืนยันว่าไม่มี migration, ไม่มี Production mutation, ไม่มี commit/push และแยกผล automated tests, read-only database verification, live deployment limitation และ remaining risks
