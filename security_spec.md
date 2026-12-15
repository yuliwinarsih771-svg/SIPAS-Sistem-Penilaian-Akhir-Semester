# Security Specification — RaporSAS

## 1. Data Invariants
1. **Subject Ownership**: Every `subjectScores` document MUST reference an existing `studentId` and `subjectId`, store `teacherEmail` matching the assigned subject's `teacherEmail`, and mirror the student's `allowedWaliEmails`.
2. **Teacher Isolation**: A subject teacher (`request.auth.token.email_verified == true`) can ONLY read and update `subjectScores` belonging to their assigned `teacherEmail`, and can ONLY update `['scores', 'updatedAt', 'updatedByUid']`.
3. **Wali Kelas Class Isolation**: A Wali Kelas (`waliEmail == authEmail()`) can ONLY read `students`, `subjectScores`, and `subjects` scoped to their assigned class, and can ONLY update `['sakit', 'izin', 'tanpaKeterangan', 'catatan', 'updatedAt']` on students in their assigned class.
4. **Admin Authority**: Only the bootstrapped admin (`yuliwinarsih771@guru.sma.belajar.id` with verified email) or users in `/admins/{uid}` can create/delete students, create/delete subjects, manage `/waliKelasAccounts`, reassign `teacherEmail` or `waliEmail`, or modify `/settings/school`.
5. **No Unverified Emails**: Every read/write requires `request.auth != null && request.auth.token.email_verified == true`.
6. **Bounded Arrays & Strings**: `scores` list is capped at 20 items (`0..100`), `allowedTeacherEmails`, `allowedViewerEmails`, and `enrolledSubjectIds` capped at 40 items, `allowedWaliEmails` capped at 10 items, `classes` capped at 60 items, and all string lengths strictly bounded.
7. **Temporal Integrity**: `updatedAt` MUST equal `request.time` on writes.
8. **Google Sheets Integration Isolation**: Only verified Admins (`isAdmin()`) can read (`get`), create, update, or delete `/integrations/googleSheet`. Listing `/integrations` is forbidden (`allow list: if false`). `spreadsheetUrl` must start with `https://docs.google.com/spreadsheets/`, `linkedByEmail` must match `authEmail()`, and `updatedByUid` must match `request.auth.uid`.
9. **Delegated Admin Email Isolation**: Only the bootstrapped primary admin (`isBootstrappedAdmin()`) can list, create, update, or delete `/adminEmails/{adminEmail}`. A signed-in user can only `get` their own `/adminEmails/{authEmail()}` record to confirm admin status, preventing email enumeration.
10. **Teacher Credential Isolation**: `/teacherCredentials/{username}` stores only salted PBKDF2 password hashes and `subjectIds` (no PII), blocks `list` (`allow list: if false`), allows `get` only on valid usernames (`3..40` lowercase chars), and restricts `create`, `update`, and `delete` strictly to `isAdmin()`.

## 2. Dirty Dozen Payloads (Must Return PERMISSION_DENIED)
1. Unauthenticated read/write to `/students/stu-florean`.
2. Authenticated user with `email_verified: false` attempting to read `/subjects/mtk`.
3. Teacher A (`guru.fisika@school.id`) attempting to update `subjectScores/stu-florean__mtk`.
4. Teacher attempting to create a `subjectScores` doc with a forged `teacherEmail` or forged `allowedWaliEmails`.
5. Teacher attempting to add a ghost field `isApproved: true` during `subjectScores` update.
6. Teacher attempting to modify `studentId` or `subjectId` on an existing `subjectScores` doc.
7. Wali Kelas attempting to modify a student's `name`, `nis`, or `kelas` instead of attendance/notes.
8. Wali Kelas from class `X-8` attempting to read or update a student in class `X-7`.
9. Non-admin user attempting to read/write `/waliKelasAccounts/{waliId}` for another teacher/wali.
10. Non-admin user attempting to modify `/settings/school` or `/subjects/{subjectId}`.
11. Client sending `updatedAt` with a forged client timestamp instead of `request.time`.
12. Client sending an oversized 5,000-char document ID (`isValidId` guard) or > 20 scores.
13. Non-admin Guru Mapel or Wali Kelas attempting to read or overwrite `/integrations/googleSheet`.
14. Admin or user attempting to write a non-Google-Sheets `spreadsheetUrl` (e.g., `javascript:...`) or ghost field into `/integrations/googleSheet`.
15. Non-primary user attempting to list `/adminEmails` or grant themselves admin access via `/adminEmails/{email}`.

