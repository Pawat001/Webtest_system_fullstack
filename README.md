# Evaluation & Audit Log System (RBAC + Approval Workflow + Reset + Document Report)

ระบบประเมินผลและบันทึก Audit Log แบบแยกชั้น (Frontend + Node.js Express Backend) ครบชุดฟีเจอร์:
1. **สิทธิ์ 2 ระดับ (`user` และ `admin`)**
2. **ระบบแจ้งเตือน Admin อนุมัติเมื่อ User เสนอขอเพิ่มหัวข้อใหม่ (`Approval Workflow`)**
3. **ระบบล้างผลการประเมินทั้งหมด (`Reset Evaluations`)**
4. **ระบบออกรายงานสรุปผลการประเมินในรูปแบบเอกสาร (`Document Report Export`)**:
   - ออกรายงานได้ทั้ง **แบบสรุปภาพรวมทุกการประเมิน** และ **แบบใบสรุปผลการประเมินรายครั้ง**
   - รองรับการสั่งพิมพ์ / บันทึกเป็น **PDF** (จัดหน้ากระดาษ A4 พร้อมหัวเอกสาร ตารางสรุป และช่องลงนาม) และดาวน์โหลดเป็นไฟล์เอกสาร **Microsoft Word (`.doc`)**
   - บันทึกประวัติการออกเอกสารลงใน **Audit Log** อัตโนมัติ

## วิธีเริ่มต้นใช้งาน
```powershell
copy .env.example .env
npm install
npm start
```
เปิดเบราว์เซอร์ไปที่ `http://localhost:3000`

### บัญชีผู้ใช้สำหรับโหมดทดสอบ
ระบบตรวจสอบอีเมลและรหัสผ่านจากข้อมูลผู้ใช้ในฐานข้อมูล โดยเก็บรหัสผ่านเป็น `scrypt` hash ไม่เก็บรหัสผ่านดิบ

1. กำหนด `BOOTSTRAP_ADMIN_EMAIL` และ `BOOTSTRAP_ADMIN_PASSWORD` ในไฟล์ `.env` เพื่อสร้างบัญชี Admin เริ่มต้นเมื่อเริ่มระบบครั้งแรก รหัสผ่านต้องเป็นไปตาม `authentication` ในกฎ runtime หากไม่มี Admin ที่ใช้งานได้และไม่ได้กำหนดค่านี้ ระบบจะแจ้งข้อผิดพลาดและหยุดเริ่มทำงาน
2. เข้าสู่ระบบด้วยบัญชี Admin ดังกล่าว แล้วใช้แท็บ **จัดการระบบ & อนุมัติคำขอ (Admin)** เพื่อสร้าง แก้ไข ปิดใช้งาน หรือลบบัญชี User/Admin การลบบัญชีจะเพิกถอน session แต่คงผลประเมินและ Audit Log เดิมไว้
3. ผู้ใช้เดิมใน `data/database.json` ที่ยังไม่มีอีเมลหรือ password hash จะยังเข้าสู่ระบบไม่ได้ ให้ Admin เพิ่ม/แก้ไขข้อมูลบัญชีและกำหนดรหัสผ่านก่อน

คู่มือการตั้งค่าและใช้งานฉบับเต็มอยู่ที่ [docs/user-guide.md](docs/user-guide.md)

### กฎการทำงานแบบ Runtime
ข้อกำหนดบัญชีและการประเมินอยู่ใน [config/system-rules.md](config/system-rules.md) ซึ่งแอปอ่านและตรวจสอบตอนเริ่มระบบ การแก้ค่าที่รองรับใน JSON block จะมีผลกับการตรวจสอบฝั่งเซิร์ฟเวอร์และ UI หลัง restart; ถ้าไฟล์ผิดรูปแบบ ระบบจะหยุดเริ่มทำงานพร้อม error

### การเชื่อมต่อฐานข้อมูลจริง
ขณะนี้แอปใช้ `repositories/jsonStore.js` และ `data/database.json` สำหรับทดสอบเท่านั้น ค่า `DB_DRIVER`, `DB_HOST`, `DB_NAME`, `DB_USER` และ `DB_PASSWORD` ยังไม่เปิดการเชื่อมต่อ SQL จริง

เมื่อต้องเชื่อมฐานจริง ให้เพิ่ม SQL repository แทน `readStore()`/`writeStore()` ใน `repositories/jsonStore.js`, อ่านค่าการเชื่อมต่อจาก `config/env.js`, และปรับ service ให้เรียก repository แบบ asynchronous จากนั้นใช้ `database/schema.sql` เป็นโครงสร้างตั้งต้น โดยตารางผู้ใช้ต้องมี `email`, `password_hash`, `role`, `is_active` และตาราง `auth_sessions` สำหรับ session token ที่เก็บเป็น hash
