# فهرست کارکردها (آنچه نوسازی نباید عوض کند)

برای هر صفحه: نشانی، مجوز دیدن، کارهای کاربر، APIها و حالت‌ها. جزئیات بیشتر در `docs/CODEMAP.md`. پس از هر مرحله همین فهرست با دست و با آزمون‌ها مرور می‌شود؛ هر سطری که دیگر درست نیست رگرسیون است.

## قاعده‌های سراسری

- **دسترسی:** `domain/access.ts` → `accessOf(can)` = `{home, mayOpen}`. منو (`navEntries(mayOpen)`)، جستجو، پیوندهای داشبورد و نشانی‌ها فقط صفحه‌های مجاز. صفحهٔ اصلی: داشبورد ← کارتابل ← بچ‌رکوردها.
- **بخش‌ها (API / شربت):** سرور هر فهرست و رکورد را به خطوط بخش کاربر محدود می‌کند (`server/auth/divisions.ts`)؛ مرورگر خطوط قابل‌دید را از `useVisibleUnits` می‌گیرد. کلید API/Finish تازه فقط نمایش را فیلتر می‌کند.
- **نشانی:** `domain/route.ts` و `domain/navigation.ts` (رفت‌وبرگشت نشانی، عنوان برگه)، `hooks/useAddressSync.ts`.
- **جلسه:** ورود، تغییر رمز اجباری، پایان جلسه (`SESSION_EXPIRED_EVENT`)، خروج.
- **امضای الکترونیک:** هر تأیید با رمز (`SignatureDialog`)؛ سابقهٔ ممیزی تغییرناپذیر.
- **پیام‌ها:** `Toast` (موفق، خطا، «واگرد»)؛ `ErrorNotice` روی صفحه.
- **صفحه‌کلید:** Ctrl+K جستجو، پیوند پرش به محتوا، تله و بازگرداندن فوکوس دیالوگ، Ctrl+Z/Y در ویرایشگر، Alt+↑/↓ جابه‌جایی ردیف.
- **عنوان برگه** برای هر صفحه (`placeTitle`)، و اعلام تغییر صفحه به صفحه‌خوان.

## صفحه‌ها

| صفحه | نشانی | مجوز | کارها | API | حالت‌ها |
|---|---|---|---|---|---|
| ورود | — | — | ورود، تغییر رمز اول | `POST /auth/login`, `/auth/change-password`, `GET /auth/me` | خطای رمز، قفل |
| داشبورد | `#/?p=&y=&line=&product=` | `dashboard.view` | فیلتر دوره/سال/خط/محصول؛ «نیازمند توجه» با پیوند؛ کاشی‌های امروز؛ بخش‌های جمع‌شو (حالت در localStorage)؛ نمودارها با کلیک و کلید؛ خروجی اکسل و چاپ گزارش مدیریت | `GET /catalog`, `/reports/audit-summary`, `/reports/issuances`, `POST /reports/export` | نمودار بی‌داده، بارگذاری |
| کارتابل | `#/inbox?line=&section=` | `inbox.view` | بخش‌های کار (بیشترین دیرکرد اول)؛ ردیف → سند؛ جدول خطوط جمع‌شو | `GET /catalog`, `/issuances/active` | کارتابل خالی |
| میز کار بچ و MBR | `#/batches` · `#/batch/:no` · `#/mbr/:code/v:n` | `catalog.view` | انتخاب محصول و بچ از سایدبار و درخت؛ نوار ابزار سند (اقدام اصلی + منوی «⋯»: صدور بچ، صدور ری‌پروسس و مخلوطی، اصلاح مشخصات، ارسال برای QA، تأیید و لازم‌الاجرا، برگشت به پیش‌نویس، نسخهٔ جدید MBR، صدور و چاپ نسخهٔ کنترل‌شده، درخواست چاپ مجدد، تحویل و تطبیق، تطبیق با بارکد، تصمیم QA، بایگانی، امحا، تأیید/رد ری‌پروسس، انتقال خط، اصلاح نام، حذف پیش‌نویس، حذف کامل)؛ پیش‌نمایش A4 و `PageNavigator`؛ ویرایشگر کنار برگه در ۱۲۸۰+؛ سوابق بچ؛ پنل نسخه‌های چاپی | `GET /mbrs/:id`, `/batches/:id`, `/batches/:id/issuances`, `/signatures`؛ `PUT /mbrs/:id`؛ `POST /mbrs/:id/{submit,return,batches,blend,lots}`؛ `POST /batches/:id/{return,reconciliation,reconciliation/check,qa-review,reprocess,reprocess/approve,reprocess/reject,blend,destruction,issuances/reprint-requests}`؛ `PATCH /batches/:id/{header,tracking}`؛ `POST /products/:id/{versions,move,rename,delete}`؛ `POST /issuances/:id/{approve,reject}`؛ `DELETE /mbrs/:id`؛ PDF: `/mbrs/:id/pdf`, `/batches/:id/issuances/original`, `/issuances/:id/print` | بی‌انتخاب: انتخاب محصول؛ پیش‌نویس با فهرست مشکلات و دکمهٔ غیرفعال با دلیل؛ تعارض نسخه |
| فهرست بچ‌ها | `#/batches/list?year=` | `batchList.view` | سال؛ خطوط ← مواد ← بچ‌ها؛ فیلتر وضعیت؛ صدور ری‌پروسس؛ خروجی اکسل | `GET /catalog`, `/reports/issuances` | سال بی‌بچ |
| شکایات | `#/complaints/:no?status=&sort=&batch=` | `complaints.view` (+ `complaint.manage`/`close`) | فیلتر وضعیت، ترتیب، جستجو؛ ثبت، ویرایش، بستن؛ چاپ فرم؛ سوابق | `POST /complaints`, `PUT /complaints/:id`, `POST /complaints/:id/close` | فهرست خالی |
| درخواست‌های تغییر | `#/changes/:no?status=&sort=` | `changeRequests.view` (+ `changeRequest.manage`) | همان الگو؛ پیوند به محصول ساخته‌شده | `POST /change-requests`, `PUT /change-requests/:id`, `POST …/close` | — |
| پایش و نگهداری | `#/reports/monitor` | `reports.view` | مراحل، هشدارها، اقدام ردیف (بایگانی…)، دونات نگهداری | `GET /catalog`, `/reports/issuances` | — |
| گزارش تغییرات | `#/reports/changes` | `reports.view` | شاخص‌ها و نمودار تغییرات | `GET /catalog` | — |
| سابقهٔ ممیزی | `#/audit?type=&record=&action=&user=&from=&to=` | `audit.view` | فیلترها، صفحه‌بندی سرور (۲۵ تایی)، بررسی زنجیرهٔ هش، اکسل | `GET /audit`, `/audit/verify` | زنجیرهٔ شکسته |
| کاربران | `#/users?role=&state=` | `users.manage` | ساخت، ویرایش نقش، فعال/غیرفعال، بازنشانی رمز | `GET/POST /users`, `PATCH /users/:id`, `POST /users/:id/reset-password` | جلوگیری از قفل کردن خود |
| تنظیمات | `#/settings?tab=` | `users.manage` | ماتریس دسترسی (با `roleMatrixProblems`)، کدهای فرم، مهلت مراحل، مهلت کیفیت، بارگذاری اولیه | `GET/PUT /settings/*` | — |
| ورود از Word | `#/import` | `mbr.import` | انتخاب فایل(ها)، رد فایل تکراری با SHA-256، هشدار فایل واردشده، انتخاب درخواست تغییر، ویرایش صفحه‌به‌صفحه، فهرست زندهٔ موارد بررسی، ذخیره به پیش‌نویس؛ حفظ فایل‌ها با رفتن به صفحهٔ دیگر | `POST /products/import`, `GET /products/import/source/:sha256` | خطای خواندن Word، موارد بررسی |

## ویرایشگر (`BprEditorDrawer` و ورود از Word)

زبانه‌ها (مشخصات، مواد اولیه، مراحل تولید، تطبیق، بسته‌بندی، مواد بسته‌بندی) با الگوی ARIA tabs؛ یک مرحلهٔ باز؛ منوی «⋯» ردیف (درج بالا/پایین، تکثیر، جدول، سرفصل، انتقال، حذف)؛ کشیدن ⋮⋮ و Alt+↑/↓؛ واگرد/ازنو؛ جستجو و جایگزینی؛ چسباندن از اکسل؛ ابزار متن (زیر/بالانویس، جهت، نمادها)؛ مقایسه با نسخهٔ لازم‌الاجرا؛ برداشتن «صفحهٔ جدید»؛ کلیک روی برگهٔ A4 ردیف را باز می‌کند؛ ذخیرهٔ خودکار با قفل نسخه.

## چاپ (محافظت‌شده)

PDF فقط از سرور (`server/pdf.ts` با `PrintRenderView`)؛ صفحه‌بندی با اندازه‌گیری (`useFittedPagination`)؛ واترمارک SPECIMEN؛ خط ردیابی؛ فرم چاپی شکایت. نوسازی هیچ‌کدام را لمس نمی‌کند.
