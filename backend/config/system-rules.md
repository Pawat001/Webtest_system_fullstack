# System operating rules

This file is the runtime policy source for account access and evaluation limits.
The application reads the JSON block below at startup. Edit the values in that
block only, keep the required keys, and restart the server to apply changes.
Invalid or missing settings stop startup instead of silently falling back.

## Enforced behavior

- Users sign in with an email and password belonging to an active database account.
- Passwords are stored as scrypt hashes; the raw password is never saved or returned.
- The selected login role must match the role assigned to the account.
- Account-management endpoints are restricted to Admin accounts.
- Admins cannot disable/demote themselves, and the final active Admin is protected.
- Email uniqueness and final-Admin protection are mandatory security invariants; keep both values true.
- A user submits at least the configured number of topics, with scores within the configured range.
- Clearing all evaluations requires the exact configured confirmation phrase.
- Topic approval, audit logging, and role-based API access remain enforced by the server.

## Evaluation Form (แบบที่ ๓) attachment & leveling rules

- The evaluation form (แบบฟอร์มการประเมินผลการปฏิบัติราชการ แบบที่ ๓) accepts only the configured
  document and image MIME types when uploading attachments.
- Uploaded files must not exceed `evaluation.maxDocumentSizeBytes` (PDF) or `evaluation.maxImageSizeBytes`
  (image), and each form may hold at most `evaluation.maxImagesPerForm` work images.
- Weighted components use the configured default weights and must total 100.
- The overall performance level is derived from `totalScore` using `evaluation.performanceLevels`
  (ดีเด่น / ดีมาก / ดี / พอใช้ / ต้องปรับปรุง); level labels and score bands are configurable here.
- Evaluation rounds and their periods are defined in `evaluation.rounds`.

```json
{
  "authentication": {
    "passwordMinLength": 8,
    "passwordMaxLength": 128,
    "sessionHours": 12
  },
  "accounts": {
    "roles": ["user", "admin"],
    "requireUniqueEmail": true,
    "protectLastActiveAdmin": true
  },
  "evaluation": {
    "minTopics": 1,
    "minScore": 1,
    "maxScore": 5,
    "resetConfirmation": "RESET",
    "rounds": [
      { "round": 1, "label": "รอบที่ 1", "period": "1 ต.ค. - 31 มี.ค." },
      { "round": 2, "label": "รอบที่ 2", "period": "1 เม.ย. - 30 ก.ย." }
    ],
    "componentWeights": { "achievement": 70, "behavior": 30 },
    "allowedDocumentTypes": ["application/pdf"],
    "allowedImageTypes": ["image/jpeg"],
    "maxDocumentSizeBytes": 10485760,
    "maxImageSizeBytes": 5242880,
    "maxImagesPerForm": 10,
    "performanceLevels": [
      { "code": "excellent", "label": "ดีเด่น", "minScore": 90, "maxScore": 100 },
      { "code": "veryGood", "label": "ดีมาก", "minScore": 80, "maxScore": 89.99 },
      { "code": "good", "label": "ดี", "minScore": 70, "maxScore": 79.99 },
      { "code": "fair", "label": "พอใช้", "minScore": 60, "maxScore": 69.99 },
      { "code": "needsImprovement", "label": "ต้องปรับปรุง", "minScore": 0, "maxScore": 59.99 }
    ]
  }
}
```

> หมายเหตุ: คีย์ใหม่ทั้งหมดอยู่ภายใน section `evaluation` เพื่อให้ `backend/config/rules.js`
> (ที่ spread ออกมาเป็น frozen object อยู่แล้ว) ส่งค่าออกมาใช้ได้ทันทีโดยไม่ต้องแก้โค้ด validator
> และไม่ทำให้ startup ล้มเหลว
