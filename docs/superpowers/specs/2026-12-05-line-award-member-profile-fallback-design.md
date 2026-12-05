# LINE Award Member Profile Fallback Design

## Intent

ทำให้คำสั่ง `แชมป์บ๊วยทายผล` และ `แชมป์บ๊วยเชย` mention ผู้เล่นที่อยู่ใน group/room ได้ แม้ LINE Official Account จะไม่ใช่ Verified/Premium และแสดงชื่อธรรมดาสำหรับผู้เล่นที่อยู่นอกกลุ่ม เช่น Mark

## Confirmed constraint

LINE จำกัด endpoint รายชื่อสมาชิกทั้งกลุ่ม (`members/ids`) ไว้สำหรับ Verified/Premium accounts จึงใช้เป็น source สำหรับบัญชีปัจจุบันไม่ได้

## Approaches

1. Verify หรือ upgrade LINE Official Account เป็น Premium — ใช้ code เดิมได้ แต่เป็นการเปลี่ยน account configuration และผู้ใช้ไม่ได้เลือกแนวทางนี้
2. ตรวจสมาชิกแบบรายคนด้วย group/room member profile endpoint — ใช้ `lineUserId` ที่มีอยู่ใน award recipients, `200` หมายถึงอยู่ใน chat และ `404` หมายถึงไม่อยู่; เป็นแนวทางที่เลือกเพราะไม่ต้องเปลี่ยน account plan หรือ schema
3. สะสมสมาชิกจาก webhook join/message/leave — ไม่ได้ authoritative สำหรับสมาชิกที่ไม่เคยส่ง event และต้องเพิ่ม state/schema จึงไม่เลือก

## Behavior

- ตรวจเฉพาะ unique `lineUserId` ของ recipients ที่จะถูกประกาศ ไม่ดึงรายชื่อสมาชิกทั้งกลุ่ม
- ตรวจแบบขนานเฉพาะตอนสร้าง announcement ของ prediction awards หรือ Fantasy Chei awards
- `200` → เพิ่ม ID เข้า `mentionableLineUserIds`
- `404` → ไม่เพิ่ม ID และ render เป็น display name
- `403`, timeout, network error หรือ malformed response → ไม่เพิ่ม ID ของรายนั้น และยังส่งข้อความต่อได้
- ผู้ใช้ที่ไม่มี `lineUserId` แสดงเป็น display name
- คงเพดาน mention เดิม 20 คน
- Fantasy Khao ยังคงส่ง Flex อย่างเดียว ไม่มี announcement

## Non-goals

- ไม่เปลี่ยน Supabase schema/data
- ไม่เปลี่ยนข้อความหรือกติกา award
- ไม่เปลี่ยน account plan ของ LINE
- ไม่ mention ผู้ใช้โดยเดา membership เมื่อ API ตรวจไม่ได้

## Verification

- Unit tests สำหรับ profile endpoint: group/room, `200`, `404`, `403`, network failure
- Service tests สำหรับ mixed recipients: member ถูก mention, non-member เป็นชื่อ
- Webhook/command integration test ยืนยันว่า chat ID และ recipient IDs ถูกส่งเข้า resolver
- รัน `npm.cmd run test`, `npm.cmd run lint`, `npm.cmd run build`, `git diff --check`
