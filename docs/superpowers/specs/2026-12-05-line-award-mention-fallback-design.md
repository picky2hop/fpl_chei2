# LINE Award Mention Fallback Design

> Superseded for the current non-Verified/non-Premium Production account by `2026-12-05-line-award-member-profile-fallback-design.md`. The member-list endpoint is not available for the current account, so the implementation now checks known award recipients one by one.

## Intent

ป้องกันคำสั่ง `แชมป์บ๊วยทายผล` และ `แชมป์บ๊วยเชย` ไม่ตอบกลับเมื่อมีผู้ได้รับรางวัลที่ไม่ได้อยู่ใน group/room โดย mention เฉพาะสมาชิกที่ตรวจสอบได้ และใช้ชื่อ LINE แทนสำหรับคนที่ mention ไม่ได้

## Goals

- ตรวจสมาชิก group/room ก่อนสร้าง mention
- คนที่เป็นสมาชิกยังถูก mention ตามเดิม
- คนที่ไม่เป็นสมาชิกหรือไม่มี `lineUserId` แสดงเป็น `displayName`
- ถ้าตรวจสมาชิกไม่ได้ ให้ใช้ชื่อธรรมดาทุกคนเพื่อให้ Bot ตอบกลับได้
- ใช้ logic เดียวกันกับ prediction awards และ Fantasy Chei awards

## Non-goals

- ไม่แก้รางวัลหรือข้อมูล Supabase
- ไม่เปลี่ยน Fantasy Khao command ที่ส่งเฉพาะ Flex
- ไม่ retry reply token ด้วยข้อความชุดที่สอง
- ไม่เพิ่มตารางเก็บประวัติสมาชิก group

## Design

Webhook จะส่ง `groupId` หรือ `roomId` และ resolver สำหรับสมาชิกเข้า command service เฉพาะ award commands ที่ต้อง mention ระบบจะเรียก LINE member IDs endpoint แบบ read-only หากตรวจสำเร็จจะส่ง set ของ user IDs เข้า announcement builders; หาก endpoint ตอบ error หรือใช้ไม่ได้ จะส่ง set ว่าง ทำให้ทุก recipient ถูก render เป็นชื่อธรรมดาแทน mention

Announcement builders จะรับ `mentionableLineUserIds` เพิ่มเติม และใช้ mention เฉพาะ `lineUserId` ที่อยู่ใน set นี้ ส่วนการเรียก builder โดยตรงที่ไม่มี set จะคง behavior เดิมไว้เพื่อไม่ทำลาย caller/tests เดิม

## Verification

- เพิ่ม tests สำหรับสมาชิก/ไม่เป็นสมาชิก/ไม่มีสิทธิ์ตรวจสมาชิก
- ตรวจทั้ง prediction และ Fantasy announcement
- ตรวจ group และ room source IDs
- รัน `npm.cmd test`, `npm.cmd run lint`, `npm.cmd run build` และ `git diff --check`
