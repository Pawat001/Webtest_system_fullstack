# DIRECTORY_PLAN.md — แผนจัดระเบียบโฟลเดอร์ (Project Manager View)

> เป้าหมาย: ทำให้โครงสร้างโปรเจกต์รองรับการรื้อ/ปรับแต่ง/ขยายฟีเจอร์อีก ~90% โดยไม่ทำลายระบบที่รันอยู่
> เอกสารที่เกี่ยวข้อง: [../AI_CONTEXT.md](../AI_CONTEXT.md) • [ARCHITECTURE.md](ARCHITECTURE.md)

---

## 1. โครงสร้างปัจจุบัน (ของจริง ณ ตอนสำรวจ)

```
Webtest_system_fullstack/
├── .env.example
├── .gitignore
├── .vscode/settings.json
├── package.json
├── package-lock.json
├── README.md
├── backend/
│   ├── server.js
│   ├── config/        env.js  rules.js  system-rules.md
│   ├── controllers/   systemController.js
│   ├── middleware/    authMiddleware.js  errorHandler.js
│   ├── repositories/  jsonStore.js
│   ├── routes/        api.js
│   ├── services/      systemService.js
│   ├── database/      schema.sql
│   └── data/          database.json   (runtime, gitignored)
├── frontend/
│   ├── index.html
│   ├── app.js                         ← โค้ดรุ่นเก่า ไม่ถูกใช้งาน (dead code)
│   ├── js/            apiClient.js  app.js  reportGenerator.js
│   ├── css/           custom.css
│   └── images/        rmutp-logo.png
└── docs/
    └── user-guide.md
```

### การประเมิน
- โครงสร้างพื้นฐาน **ถูกต้องตามมาตรฐานแล้ว** (แยกชั้น backend ชัดเจน, frontend แยก js/css/images, มี docs/)
- จุดที่ต้องจัด: (1) dead code `frontend/app.js` ปนอยู่ ทำให้สับสนว่าตัวไหนคือแอปจริง (2) ยังไม่มีที่เตรียมสำหรับ migration/seed ของ SQL (3) ยังไม่มีไฟล์บริบท AI และเอกสารสถาปัตยกรรม

---

## 2. ผังโฟลเดอร์เป้าหมาย (Target Tree)

```
Webtest_system_fullstack/
├── AI_CONTEXT.md                      # [ใหม่] กฎเหล็กสำหรับ AI
├── README.md
├── package.json / package-lock.json / .env.example / .gitignore
├── .vscode/
│
├── backend/
│   ├── server.js
│   ├── config/                        # ค่า config + กฎ runtime
│   │   ├── env.js
│   │   ├── rules.js
│   │   └── system-rules.md
│   ├── routes/                        # ผูก path + middleware
│   │   └── api.js
│   ├── controllers/                   # HTTP layer (อนาคตแยกตามโดเมน)
│   │   └── systemController.js
│   ├── services/                      # business logic (อนาคตแยกเป็น module)
│   │   └── systemService.js
│   ├── repositories/                  # data access (อนาคตเพิ่ม sql/)
│   │   └── jsonStore.js
│   ├── middleware/
│   │   ├── authMiddleware.js
│   │   └── errorHandler.js
│   ├── database/
│   │   ├── schema.sql                 # พิมพ์เขียว SQL
│   │   ├── migrations/                # [ใหม่] เก็บ migration (มี .gitkeep)
│   │   └── seeds/                     # [ใหม่] เก็บ seed data (มี .gitkeep)
│   └── data/                          # runtime JSON (gitignored)
│       └── database.json
│
├── frontend/
│   ├── index.html
│   ├── js/                            # โค้ดแอปจริง (อนาคตเพิ่ม modules/)
│   │   ├── apiClient.js
│   │   ├── app.js
│   │   └── reportGenerator.js
│   ├── css/
│   │   └── custom.css
│   └── images/
│       └── rmutp-logo.png
│
├── docs/
│   ├── user-guide.md
│   ├── ARCHITECTURE.md                # [ใหม่]
│   └── DIRECTORY_PLAN.md              # [ใหม่] (ไฟล์นี้)
│
└── legacy/                            # [ใหม่] เก็บโค้ดรุ่นเก่าที่ไม่ใช้แล้ว
    └── frontend/
        └── app.legacy.js
```

---

## 3. เหตุผลของแต่ละโฟลเดอร์

| โฟลเดอร์ | เหตุผล / บทบาท |
|---|---|
| `backend/config/` | รวมค่าตั้งต้นและกฎ runtime; เป็นที่เดียวที่อ่าน `.env` และ `system-rules.md` |
| `backend/routes/` | ประกาศ endpoint + middleware เท่านั้น เปิดทางแยกไฟล์ต่อโดเมนได้ในอนาคต |
| `backend/controllers/` | แปลง HTTP <-> service ทำให้ service ไม่ผูกกับ express |
| `backend/services/` | business logic ทั้งหมด เป็นจุดที่ต้องมี test มากที่สุด |
| `backend/repositories/` | ชั้นเดียวที่แตะ storage — สลับ JSON -> SQL ได้โดยไม่แตะ service มาก |
| `backend/middleware/` | auth/error ที่ใช้ร่วมทุก route |
| `backend/database/` | เก็บ schema + migrations + seeds; แยก "โครงสร้างฐานข้อมูล" ออกจาก "ข้อมูล runtime" (`data/`) |
| `backend/data/` | ข้อมูล runtime (ถูก gitignore) ไม่ควรมีโค้ด |
| `frontend/js/` | โค้ดแอปจริงแบบ module เปิดทางแยก `modules/<feature>.js` |
| `frontend/css/`, `frontend/images/` | แยก asset ชัดเจน |
| `docs/` | เอกสารทั้งหมด (คู่มือ + สถาปัตยกรรม + แผนผัง) |
| `legacy/` | เก็บโค้ดรุ่นเก่าที่ไม่ใช้ เพื่ออ้างอิงประวัติโดยไม่ปนกับโค้ดจริง |

---

## 4. สิ่งที่ดำเนินการแล้ว (Executed in Phase 2)

ไม่กระทบการรันของแอป (ไม่มีไฟล์ที่แอปใช้ถูกย้าย):
1. ย้าย `frontend/app.js` (dead code, index.html โหลดแค่ `js/app.js`) -> `legacy/frontend/app.legacy.js`
2. เพิ่มโฟลเดอร์ placeholder: `backend/database/migrations/` และ `backend/database/seeds/` (มี `.gitkeep`)
3. เพิ่มเอกสาร: `AI_CONTEXT.md`, `docs/ARCHITECTURE.md`, `docs/DIRECTORY_PLAN.md`

## 5. สิ่งที่ยังไม่ทำ และเหตุผล (Deferred)

| รายการ | เหตุผลที่ยังไม่ทำตอนนี้ |
|---|---|
| ย้ายไฟล์ backend เป็น sub-folder ตามโดเมน (เช่น `services/auth/`) | โครงสร้างปัจจุบันเป็นไปตามมาตรฐาน Routes->Controllers->Services->Repositories แล้ว และการย้ายจะต้องแก้ `require()` หลายจุดโดยไม่มีผลเชิงฟังก์ชัน — ควรทำ**พร้อมตอนแยก service เป็น module** (Roadmap ลำดับ 2) |
| ย้าย/เปลี่ยนที่ `backend/data/` | `config/env.js` มี logic fallback path กับ legacy default; การย้ายเสี่ยงทำ bootstrap พัง |
| แยก frontend เป็น bundler/build | ยังใช้ CDN ไม่มี build step; แยกเมื่อ UI โตขึ้นจริง |
| ตัด `cloudflare`/`tunnel` ออกจาก dependencies | ต้องยืนยันก่อนว่าไม่ได้ใช้ tunnel สำหรับ dev; บันทึกเป็นข้อเสนอใน [ARCHITECTURE.md](ARCHITECTURE.md) ข้อ 8.2(6) |

---

## 6. หมายเหตุการย้าย/ย้อนกลับ

- การย้าย dead code เป็นแบบ **reversible**: ย้าย `legacy/frontend/app.legacy.js` กลับเป็น `frontend/app.js` ได้ทันทีถ้าต้องการ
- ไม่มีไฟล์ที่ถูก `require()` หรือ `<script src>` อ้างถึงถูกย้าย จึงไม่ต้องแก้ path ใดๆ
- หลังย้ายให้รัน `npm start` และตรวจ `GET /api/health` ว่าแอปยังทำงานปกติ (ดูขั้นตอนในหัวข้อ verify)
