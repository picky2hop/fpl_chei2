# Prediction Visibility Reopen Design

## Intent

เปิดคำทายของเพื่อนและเปอร์เซ็นต์ของคู่สุดท้ายกลับมาอัตโนมัติทันทีที่ fixture มีสถานะ `finished` โดยไม่แก้ข้อมูล Production หรือเปลี่ยนกติกาการสุ่มคู่ที่ถูกซ่อนก่อนการแข่งขันจบ

## Goals

- ซ่อนคำทายของเพื่อนในคู่สุดท้ายระหว่าง `scheduled` และ `live`
- เปิดคำทายของทุกคนหลัง fixture เป็น `finished`
- ทำให้ตารางคะแนน, popup ผลทาย, ผลการแข่งขัน และ Flex ใช้สถานะ visibility เดียวกัน
- คงการ fail-closed เมื่อ visibility state อ่านไม่ได้

## Non-goals

- ไม่เปลี่ยน schema, migration หรือข้อมูลใน Supabase
- ไม่เปลี่ยน `is_current`
- ไม่เปลี่ยนกฎการเลือกคู่สุดท้ายหรือความถี่ sync
- ไม่ refactor ระบบ dashboard ขนาดใหญ่

## Approaches Considered

1. ลบหรือเปลี่ยนแถว `prediction_visibility` เมื่อ fixture จบ — ไม่เลือก เพราะเพิ่ม state transition ในฐานข้อมูลและเสี่ยง race กับ sync
2. ส่ง `hiddenFixtureId` ต่อไปยัง UI แม้ fixture จบ — ไม่เลือก เพราะยังทำให้ prediction book ถูก redact และเปิดโอกาสให้แต่ละหน้าตีความไม่ตรงกัน
3. ทำให้การ redact ตรวจสถานะ fixture และคืนข้อมูลเมื่อ `finished` — เลือก เพราะแก้ root cause ที่ data flow จุดเดียว ใช้ state เดิม และรองรับ refresh/sync โดยไม่แตะ Production data

## Design

`getDashboardData` จะส่ง fixture status ของแต่ละ gameweek ให้ `redactPredictionBook` เพื่อให้ฟังก์ชัน redact เฉพาะ hidden fixture ที่ยังไม่ finished เมื่อจบแล้วจะคง prediction map เดิมของ peer ไว้ ข้อมูล fixture visibility และ prediction book จึงสอดคล้องกันทั้ง dashboard

## Verification

- เพิ่ม regression tests สำหรับ scheduled/live, finished และ unavailable state
- ตรวจ leaderboard ให้คืนผู้เล่นที่ทายครบหลัง fixture จบ
- ตรวจ friend detail และ result view ผ่าน source-level/UI tests ที่มีอยู่
- รัน `npm.cmd test`, `npm.cmd run lint`, `npm.cmd run build` และ `git diff --check`
