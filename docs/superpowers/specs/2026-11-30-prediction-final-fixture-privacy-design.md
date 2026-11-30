# Prediction Final-Fixture Privacy Design

วันที่: 2026-11-30
สถานะ: รอผู้ใช้อนุมัติ Design
ขอบเขต: เกมทายผลเท่านั้น ไม่เปลี่ยนระบบ Fantasy

## Intent

ป้องกันการเห็นคำทายของผู้เล่นคนอื่นในคู่ที่ระบบเลือกให้เป็น “คู่ปิดคำทาย” ของแต่ละเกมวีค จนกว่าคู่นั้นจะแข่งขันจบ โดยเจ้าของคำทายยังเห็นคำทายของตัวเองได้ตามปกติ เป้าหมายคือป้องกันการเดาคำทายจากแอป, popup, Flex และเปอร์เซ็นต์รวม ไม่ใช่เพียงซ่อนข้อความด้วย CSS

## Goals

- เลือกคู่ปิดคำทายเพียง 1 คู่ต่อ GW จากกลุ่ม fixture ที่มีเวลา kickoff ท้ายสุดของ GW
- สุ่มและบันทึกเฉพาะ GW ถัดไปทีละ GW ไม่เตรียมค่าล่วงหน้าสำหรับทุก GW
- เมื่อเลือกแล้ว คู่ปิดคำทายต้องคงที่ตลอด GW และใช้ค่าร่วมกันทุกผู้ใช้ ทุก refresh และทุก Vercel instance
- ผู้ใช้เห็นคำทายของตัวเองในคู่ปิดคำทายได้ แต่ห้ามเห็นคำทายของผู้ใช้อื่น
- Popup ดูคำทายของเพื่อนและข้อมูลผู้ทายของคู่ปิดคำทายต้องไม่เปิดเผยคำทาย/รายชื่อ/เปอร์เซ็นต์ก่อนจบ
- Flex ผลทายของเจ้าของคำทายต้องแสดงคู่ปิดคำทายแบบไม่มี choice highlight และไม่มีเปอร์เซ็นต์คำทายก่อนจบ
- แท็บผลแข่งต้องซ่อนเปอร์เซ็นต์ของคู่ปิดคำทายก่อนจบ และเปิดกลับหลัง fixture เป็น `finished`
- หลัง fixture ที่ถูกปิดมีสถานะ `finished` ให้ข้อมูลกลับมาแสดงตามปกติในการโหลดข้อมูลรอบถัดไป

## Non-goals

- ไม่เปลี่ยน scoring, คะแนน, ranking, `is_current`, fixture status หรือกฎการล็อกการทาย
- ไม่ลบหรือแก้ prediction data เดิม
- ไม่เพิ่มความถี่ auto sync
- ไม่ซ่อนผลการแข่งขันจริง, ทีม, เวลาแข่ง หรือสกอร์ที่ระบบอนุญาตให้แสดงอยู่แล้ว
- คำสั่ง Bot `ผลทาย`, Flex จากแอป และ endpoint/consumer อื่นที่แสดงคำทาย ต้องใช้กฎ privacy เดียวกัน เพื่อไม่ให้ bypass การซ่อนผ่านช่องทางอื่น

## Current evidence

- `getDashboardData()` อ่าน active predictions ทั้งหมดแล้วสร้าง `predictionBookByGameweek` ส่งไปยัง browser
- `PredictionApp` ใช้ prediction book ชุดนี้กับ leaderboard, popup เพื่อน, popup ผลแข่ง และการสร้าง Flex
- `buildPredictionResultFlex()` รับ choice ของทุก fixture และใช้ choice นั้นสร้าง highlight
- `Results` แสดง `predictionPercentages` จาก dashboard โดยตรง
- Fixture status ใน schema มี `scheduled`, `live`, `finished`, `postponed`; `finished_provisional` จาก FPL ถูก normalize เป็น `finished` ก่อนบันทึก
- Production read-only ณ วันที่ตรวจพบ GW18 มี fixture kickoff ท้ายสุดพร้อมกัน 2 คู่ และ GW24 เป็นต้นไปมีหลาย GW ที่ 10 คู่ kickoff พร้อมกัน จึงต้องรองรับ tie จริง

## Approaches considered

### Chosen: persisted selection in a dedicated visibility table

เพิ่มตารางเฉพาะสำหรับ state ของ privacy ต่อ GW เช่น `prediction_visibility` โดยมีความสัมพันธ์กับ season/gameweek และ `hidden_fixture_id` พร้อมเวลาที่เลือก/ล็อก สร้างหรือเติม state เฉพาะ GW ถัดไปใน transaction ฝั่ง server/sync ที่กำหนดไว้ และไม่แก้ `gameweeks.is_current`.

เหตุผลที่เลือก: state คงที่ข้ามผู้ใช้และ deployment, audit ได้, ไม่พึ่ง memory/cache และสามารถกำหนดพฤติกรรมกรณี fixture ถูกย้ายหรือยกเลิกได้อย่างชัดเจน

### Rejected: column บน `gameweeks`

ทำได้และ migration เล็กกว่า แต่เอาสถานะ privacy ไปปนกับ domain state ของ gameweek และทำให้การ audit/ขยายกติกาในอนาคตยากกว่า

### Rejected: deterministic hash โดยไม่เก็บฐานข้อมูล

ไม่ต้อง migration แต่ถ้า candidate fixture หรือเวลา kickoff เปลี่ยน ค่า selection อาจเปลี่ยนตาม ทำให้ไม่รับประกันว่าคู่ปิดจะคงที่ตลอด GW

## Proposed behavior

### Selecting the hidden fixture

1. หา “GW ถัดไปที่เปิดให้ทาย” ตามกฎ default prediction gameweek ที่มีอยู่ โดยไม่สร้าง state ให้ GW อนาคตทั้งหมด
2. เลือก fixture ที่ไม่ใช่ `postponed` และมี `kickoff_at` สูงสุดใน GW นั้น
3. ถ้ามีหลาย fixture ที่ `kickoff_at` เท่ากัน ให้สุ่ม 1 fixture ด้วย database-side randomness ในการสร้าง state ครั้งแรก
4. บันทึก `hidden_fixture_id` แบบ unique ต่อ season + gameweek และไม่สุ่มใหม่เมื่อมีการเรียก dashboard ซ้ำ
5. การสร้าง state ต้อง idempotent และต้องไม่ทำให้ผู้ใช้สอง request ได้คนละ fixture

### Schedule changes

การเลือกจะเกิดเฉพาะเมื่อ GW นั้นยังไม่มี state ปิดคำทาย ดังนั้นการเปลี่ยน schedule ก่อนการสร้าง state จะถูกนำมาพิจารณาในการเลือกครั้งแรก ส่วนหลังจากบันทึกแล้วต้องคง fixture เดิมเพื่อรักษากติกา “คงที่ตลอด GW” หาก fixture ถูกเลื่อน/ย้ายก่อน kickoff ให้ล้างหรือแทนที่ state เดิมอย่าง atomic แล้วเลือกใหม่จาก candidate ล่าสุด

ถ้า deploy ตอน GW กำลังเปิดอยู่และยังไม่มี visibility row ให้สร้าง state ย้อนหลังสำหรับ GW นั้นทันที โดยไม่แก้ prediction rows เดิม

หาก fixture ถูกเลื่อน/ย้ายหลัง kickoff หรือสถานะผิดปกติที่ไม่เข้าเงื่อนไข replacement ให้คงการซ่อน fixture เดิมไว้จนกว่าจะได้สถานะ `finished` หรือมี runbook/decision ใหม่รองรับ

### Server-side redaction

สร้าง metadata จาก server เช่น `hiddenFixtureByGameweek` และ redaction ต่อผู้ร้องขอ:

- predictions ของผู้ใช้ปัจจุบัน: ส่งคำทายของตัวเองได้ รวมถึงคู่ปิดคำทาย
- prediction book ของผู้เล่นอื่น: ตัด entry ของคู่ปิดคำทายออกก่อนส่ง browser
- fixture detail ของคู่ปิด: ไม่ส่ง predictors และไม่ส่ง percentage ก่อนจบ
- หลัง fixture status เป็น `finished`: ยกเลิก redaction และส่งข้อมูลปกติ
- หากอ่านหรือสร้าง privacy state ไม่สำเร็จ หรือไม่พบ eligible fixture ให้ fail closed: ไม่ส่งรายละเอียดคำทายของผู้เล่นอื่นและไม่ส่ง percentage ของ GW นั้น พร้อมส่งสถานะข้อมูลไม่พร้อมให้ client แสดงแบบปลอดภัย

การซ่อนต้องเกิดก่อน response JSON เพื่อไม่ให้ผู้ใช้เปิด DevTools แล้วเห็นข้อมูลที่ UI ซ่อนอยู่

### App behavior

- แท็บ `ทายผล`: เจ้าของเห็น choice ของตัวเองตามปกติและยังแก้ไขได้ตามกฎ kickoff เดิม
- Popup ชื่อเพื่อน: คู่ปิดแสดงทีม/เวลา/สถานะได้ แต่ไม่แสดง choice ของเพื่อน
- หากผู้ใช้เปิด popup ของตัวเอง ต้องเห็น choice ของตัวเองในคู่ปิด
- แท็บ `ผลแข่ง`: ซ่อน percentage และ progress bars ของคู่ปิดก่อนจบ แสดง placeholder ที่ไม่สื่อจำนวนคำทาย
- Leaderboard: คงรายชื่อและคะแนนตาม server-provided leaderboard ไม่ให้ผู้เล่นหายเพียงเพราะ prediction book ถูก redact

### Flex behavior

- Flex ของเจ้าของคำทาย: คู่ปิดแสดงทีม/เวลา/สกอร์/สถานะตามที่อนุญาต แต่ไม่มี selected highlight, choice pill หรือ percentage
- Flex ที่แชร์ผลทายรายคู่ของคู่ปิด: ไม่แสดง percentage และรายชื่อผู้ทายก่อนจบ
- หลังจบ: ใช้ payload ปกติ รวม highlight, choice และ percentage ตามกติกาปัจจุบัน
- ไม่ใช้ค่า default `draw` แทน choice ที่ถูก redact เพราะจะทำให้เกิดข้อมูลเท็จหรือ highlight ผิดฝั่ง

Bot `ผลทาย` ต้อง redaction แบบเดียวกับ Flex ของแอป: ผู้ขอเห็นคำทายของตัวเองได้ แต่คู่ปิดของผู้ใช้อื่นต้องไม่มี choice/highlight/percentage จนกว่าจะจบ

## Data and migration proposal

ตารางใหม่ควรมีอย่างน้อย:

- `id`
- `season_id`
- `gameweek_id`
- `hidden_fixture_id`
- `selected_at`
- `locked_at` หรือสถานะที่บอกว่า selection ถูกยืนยันแล้ว
- unique constraint ต่อ `season_id, gameweek_id`
- foreign keys และ index สำหรับ gameweek/fixture

ชื่อจริงของตาราง/column และจังหวะการเขียนจะถูกกำหนดใน implementation plan หลัง Design ได้รับอนุมัติ โดยต้องไม่แก้ Production data เพื่อทดสอบ

## Test matrix

### Domain/server

- GW มีเวลา kickoff ท้ายสุด 1 คู่: เลือกคู่นั้น
- GW มีเวลา kickoff ท้ายสุดหลายคู่: เลือก 1 คู่และผลคงที่เมื่อเรียกซ้ำ
- ไม่สร้าง selection ให้ GW อนาคตทั้งหมด
- concurrent request สร้างได้ state เดียว
- selected fixture ถูก redacted สำหรับผู้ใช้อื่น แต่คำทายของเจ้าของยังอยู่
- fixture `finished`: redaction หายและข้อมูลกลับมาครบ
- fixture `live`, `scheduled`, `postponed`: ยังไม่เปิดข้อมูล
- selected fixture ถูก postponed/moved ก่อน kickoff: replacement selection ถูกสร้างแบบ atomic และ state ยังคงมีเพียง 1 คู่
- selected fixture ถูก postponed หลัง kickoff: คงการซ่อน fixture เดิม
- prediction ที่ไม่มี choice หลัง redaction ต้องไม่ถูกแปลงเป็น `draw`
- leaderboard ไม่หายจากการ redact prediction detail
- privacy state อ่าน/สร้างไม่ได้: response fail closed และไม่ส่ง peer prediction detail/percentage
- deployment ระหว่าง GW เปิด: สร้าง state ย้อนหลังสำหรับ GW นั้น

### UI/Flex

- friend popup ไม่แสดง choice/predictor ของคู่ปิด
- own prediction popup แสดง choice ของคู่ปิด
- results tab ซ่อน percentage และ bar ของคู่ปิด
- Flex คู่ปิดไม่มี highlight/choice/percentage
- Flex หลัง finished แสดงข้อมูลเดิมครบ
- fixture tie หลายคู่ยัง render และซ่อนเพียงคู่ที่เลือก 1 คู่

### Verification

- focused unit/integration tests
- `npm.cmd run test`
- `npm.cmd run lint`
- `npm.cmd run build`
- `git diff --check`
- read-only database verification ของ selection/state/constraints
- live smoke check หลัง deployment โดยไม่แก้ Production data เพื่อทดสอบ

## Production and deployment impact

- มี Supabase migration และ server/API behavior change
- ต้อง deploy migration ก่อนหรือพร้อม application code ตาม rollout plan
- ไม่มีการเปลี่ยน scoring หรือ existing prediction rows
- ต้องตรวจ permission/RLS และไม่เปิด prediction data ให้ client โดยอ้อม
- ต้องอัปเดตเอกสารสถานะหลัง migration/deployment ผ่านจริงเท่านั้น

## Decisions recorded from user

1. ใช้ตารางใหม่ `prediction_visibility` แยกจาก `gameweeks`
2. ถ้าคู่ถูกเลื่อน/ย้ายก่อน kickoff ให้เลือก replacement จาก schedule ล่าสุด; หลัง kickoff ให้คงคู่เดิม
3. ถ้า deploy ระหว่าง GW ที่เปิดอยู่และยังไม่มี row ให้สร้าง state ย้อนหลังทันที
4. ถ้า privacy state อ่าน/สร้างไม่ได้หรือไม่มี eligible fixture ให้ fail closed
5. คง leaderboard และคะแนนตามเดิม
6. Bot `ผลทาย` ใช้ privacy rule เดียวกับแอปและ Flex

## Approval needed

โปรดยืนยัน Design ฉบับนี้ก่อนเริ่มเขียน implementation plan และแก้ไข code/schema
