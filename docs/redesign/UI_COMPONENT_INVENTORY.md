# فهرست کامپوننت‌های رابط (پیش از نوسازی)

شمار استفاده‌ها با `grep` در `src/` (بی فرم‌های چاپی و آزمون‌ها) در خط مبنا. ستون «نوسازی» می‌گوید در کدام مرحلهٔ `DESIGN_MIGRATION_PLAN.md` و چگونه عوض می‌شود.

## کلاس‌های مشترک (`src/index.css`, `@layer components`)

| کلاس | استفاده | امروز | نوسازی |
|---|---|---|---|
| `.btn` + `btn-primary` / `btn-secondary` / `btn-ghost` / `btn-danger` / `btn-icon` / `btn-sm` | ۳۶ / ۵۸ / ۷۹ / ۱ / ۲۵ | ۳۶px، گوشهٔ ۸، اصلی سرمه‌ای `brand-800` | ۱: رنگ‌ها به توکن‌های تازه؛ شکل همان (کلاس‌ها نام عوض نمی‌کنند، پس همهٔ صفحه‌ها با هم عوض می‌شوند) |
| `.chip` + neutral/info/success/warning/danger/reprocess/blend | ۱۳۷ در ۲۶ فایل | ۲۴px، گوشهٔ ۸، رنگ‌های emerald/amber/red | ۱: برچسب وضعیت با رنگ‌های وضعیت تازه، متن تیره‌تر برای کنتراست |
| `.card` | ۸۴ در ۳۰ فایل | سفید، حاشیهٔ slate-200، گوشهٔ ۱۲، سایهٔ ملایم | ۱: حاشیهٔ `#E2E8F0`، همان سایه |
| `.field` | ۱۷۶ در ۵۷ فایل | ۳۶px، فوکوس brand-600 | ۱: فقط رنگ حاشیه و فوکوس |
| `.table-ui` | ۱۸ در ۶ فایل | سرستون slate-50 | ۴: همهٔ جدول‌های فهرست به این کلاس (۲۳ `<table>` در ۱۷ فایل، بخشی بی‌کلاس) |
| `.glass` / `.glass-bar` / `.app-backdrop` / `.section-glow` | ۱۵ در ۶ فایل | پوستهٔ شیشه‌ای با هالهٔ رنگ بخش | ۲: پوستهٔ تازه (نوار کناری سرمه‌ای، سربرگ سفید مات) جای این‌ها را می‌گیرد؛ زمینه `#F5F7FA` ساده |
| `.page` / `.page-title` / `.section-title` / `.label` / `.muted` | همه‌جا | تمام‌عرض کنار نوار کناری، گاتر ۱۶/۳۲ | سقف max-w-7xl برداشته شد (پس از مرحلهٔ ۸) |
| `.skeleton`, `.kbd`, `.touch-hit`, `.skip-link`, `.field-error` | — | — | بی‌تغییر (فقط رنگ) |

## کامپوننت‌های `src/components/ui`

| کامپوننت | استفاده | نوسازی |
|---|---|---|
| `PageHeader` (عنوان، آیکون در هالهٔ رنگ بخش، `SectionTrail`) | ۱۳ فایل | ۲: هم‌سبک با سربرگ تازه، آیکون در دایرهٔ سرمه‌ای کم‌رنگ |
| `Dialog` (فوکوس، تله، بازگرداندن) | ۲۰ دیالوگ | ۶: فقط ظاهر (سربرگ، پانویس دکمه‌ها)؛ رفتار دست نمی‌خورد |
| `Menu` (منوی «⋯» و گروه‌های منو، `floating`) | ۴ فایل | ۲: در نوار کناری به‌جای منوی کشویی، گروه باز و بسته‌شو |
| `Tabs` | ۳ | ۱ |
| `SortableTable`, `Pager` | ۶، ۸ | ۴ |
| `StatTile`, `TodayTile`, `StatGroup` | ۱، ۲، … | ۱ و ۳: کارت شاخص تصویر مرجع (آیکون در دایره، عدد درشت، پیوند «مشاهده …») |
| `EmptyState` | ۱۳ | ۱ |
| `Toast` | سراسری | ۱ |
| `SearchField`, `StatusFilterBar`, `YearFilter` | ۱۰، ۳، … | ۴ |
| `FormSectionNav`, `RichTextField`, `DirectionInput`, `TextTools`, `useRowDrag` | ویرایشگر | ۵ (پرخطر) |
| `Timeline`, `DocCode`, `ErrorNotice`, `FieldErrors`, `SectionTrail` | — | ۶ |
| `sectionColors` (رنگ هر بخش: داشبورد teal، بچ‌ها indigo، کیفیت amber، …) | پوسته و سربرگ صفحه | ۲: در پوستهٔ تازه رنگ بخش فقط نشانهٔ کوچک است (یا حذف)، چون نوار کناری سرمه‌ای یکدست است — تصمیم با تأیید شما |

## پوسته و صفحه‌ها

| بخش | فایل | نوسازی |
|---|---|---|
| نوار برنامه (منوی افقی با گروه‌ها، منوی کاربر، نوار پایین موبایل) | `AppHeader.tsx` (۴۵۸ خط) | ۲: نوار کناری راست + سربرگ سفید؛ نوار پایین موبایل می‌ماند |
| جستجوی سراسری | `GlobalSearch.tsx` | ۲: جای آن در سربرگ |
| صفحهٔ ورود | `src/auth/LoginScreen.tsx` | ۲ (رنگ‌ها) |
| داشبورد | `DashboardView.tsx` (۱۱۱۱) + `charts/Charts.tsx` | ۳ |
| کارتابل | `InboxView.tsx` | ۴ |
| میز کار بچ و MBR | `workspace/LineWorkspace.tsx` (۱۰۶۷)، `BatchTree`, `DocumentStickyBar`, `MbrStatusRow`, `LifecycleStepper`, `IssuancePanel` | ۴ |
| فهرست بچ‌ها | `BprStatisticsDashboard.tsx` | ۴ |
| شکایات، درخواست‌های تغییر | `ComplaintsView`, `ChangeRequestsView` (+ دیالوگ‌ها) | ۴ و ۶ |
| پایش، گزارش تغییرات | `BatchMonitorView`, `ChangeDashboard` | ۴ و ۷ |
| ورود از Word و ویرایشگر | `ImportWordView` (۱۰۸۷)، `ImportPageEditor`, `BprEditorDrawer` (۱۵۵۸)، `StepTableEditor`, `RecipeFields`, `FindReplacePanel`, `PageNavigator` | ۵ |
| دیالوگ‌های کیفیت و بچ | `SignatureDialog`, `QaReviewDialog`, `ReturnCheckDialog`, `ReconciliationDialog`, `IssueBatchDialog`, `RetentionDialogs`, `ReprocessSetupDialog`, `BatchHeaderDialog`, `MoveLineDialog`, `RenameProductDialog`, `DeleteProductDialog`, `PasteMaterialsDialog`, `ChangeRequestPicker`, `ShamsiDatePicker` | ۶ |
| مدیریت | `UsersAdminView`, `SettingsView`, `RoleMatrixView`, `FormCodesSetting`, `StageAlertSetting`, `QualityAlertSetting`, `InitialLoadSetting`, `AuditTrailView` | ۷ |

## دست‌نخورده (چاپ)

`BprPageRenderer.tsx`، `components/bpr-pages/*`، `GmpHeader.tsx`، `ComplaintFormPrint.tsx`، `PrintRenderView`، `server/pdf.ts`، `utils/pagination.ts`، `utils/pageFit.ts`، `hooks/useFittedPagination.tsx`، و در `index.css` همهٔ قاعده‌های `.a4-page`، `.gmp-*`، `.bpr-*`، `.complaint-form-print` و بلوک‌های `@media print`.

## رنگ‌های سخت‌نوشته

۸۵ کد hex در ۸ فایل غیرچاپی: `charts/Charts.tsx` (رنگ سری‌ها، خط‌های شبکه)، `StatTile`, `StatGroup`, `StatusFilterBar`, `PageHeader`, `DashboardView`, `BprStatisticsDashboard`, `LoginScreen`. در مرحلهٔ ۱ به توکن‌ها (`var(--color-…)`) برده می‌شوند؛ رنگ سری‌های نمودار جدا می‌ماند (پالت داده، نه برند) مگر کنتراست با پالت تازه بشکند.
