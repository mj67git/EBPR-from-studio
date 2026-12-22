import type { ReactNode } from 'react';
import { Users } from 'lucide-react';
import { PageHeader } from './ui/PageHeader';

export function UsersPageHeader({ actions }: { actions: ReactNode }) {
  return (
    <PageHeader
      title="مدیریت کاربران و نقش‌ها"
      icon={Users}
      description="کاربران حذف نمی‌شوند؛ برای قطع دسترسی، حساب را غیرفعال کنید. همهٔ تغییرات در سابقهٔ ممیزی ثبت می‌شود."
      actions={actions}
    />
  );
}
