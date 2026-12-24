import { useEffect, type ReactNode } from 'react';
import axios from 'axios';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { LIST_SEARCH_THRESHOLD, ListSelect, Modal } from '@/components/ui';
import { toast } from '@/components/ui/Toast';
import { PasswordStrength } from '@/components/auth/PasswordStrength';
import { authErrorMessage, createStaffAccount, wardStatusOf, type StaffAccountRole, type WardDto } from '@/lib/api';

const roleOptions: Array<{ value: StaffAccountRole; label: string }> = [
  { value: 'FRONT_DESK_OFFICER', label: 'Cán bộ Một cửa' },
  { value: 'MANAGER', label: 'Quản lý cán bộ' },
  { value: 'PROCEDURE_MANAGER', label: 'Quản lý thủ tục' },
];

// Phường bắt buộc với vai trò làm việc theo phường; admin không có phường để BE tự suy ra.
const wardRequiredRoles: StaffAccountRole[] = ['FRONT_DESK_OFFICER', 'MANAGER'];

const staffSchema = z.object({
  role: z.enum(['FRONT_DESK_OFFICER', 'MANAGER', 'PROCEDURE_MANAGER']),
  fullName: z.string().trim().min(1, 'Vui lòng nhập họ và tên.').max(255, 'Họ và tên tối đa 255 ký tự.'),
  username: z.string().trim().min(1, 'Vui lòng nhập tên đăng nhập.').max(100, 'Tên đăng nhập tối đa 100 ký tự.')
    .regex(/^[a-zA-Z0-9_.-]+$/, 'Tên đăng nhập không được có khoảng trắng hay chữ có dấu. Chỉ dùng chữ a-z, số, dấu chấm (.), gạch dưới (_) hoặc gạch ngang (-), ví dụ: anh.duc'),
  email: z.string().trim().min(1, 'Vui lòng nhập email.').email('Email không hợp lệ.').max(255, 'Email tối đa 255 ký tự.'),
  password: z.string()
    .min(8, 'Mật khẩu phải có ít nhất 8 ký tự.')
    .refine(value => new TextEncoder().encode(value).length <= 72, 'Mật khẩu quá dài. Vui lòng dùng mật khẩu ngắn hơn.')
    .refine(value => /\p{Lu}/u.test(value), 'Mật khẩu phải có ít nhất một chữ hoa.')
    .refine(value => /\p{Ll}/u.test(value), 'Mật khẩu phải có ít nhất một chữ thường.')
    .refine(value => /\d/.test(value), 'Mật khẩu phải có ít nhất một chữ số.')
    .refine(value => /[\p{P}\p{S}]/u.test(value), 'Mật khẩu phải có ít nhất một ký tự đặc biệt.'),
  wardId: z.string(),
}).refine(value => !wardRequiredRoles.includes(value.role) || value.wardId !== '', {
  message: 'Vui lòng chọn phường/xã công tác.', path: ['wardId'],
});

type StaffFormValues = z.infer<typeof staffSchema>;
const defaultValues: StaffFormValues = { role: 'FRONT_DESK_OFFICER', fullName: '', username: '', email: '', password: '', wardId: '' };

const inputClass = 'w-full min-h-11 rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-red-600 focus:outline-none focus:ring-4 focus:ring-red-100 aria-[invalid=true]:border-red-700';

export function CreateStaffAccountModal({ open, wards, onOpenChange, onCreated }: {
  open: boolean;
  wards: WardDto[];
  onOpenChange: (open: boolean) => void;
  onCreated: () => void;
}) {
  const { control, register, handleSubmit, reset, setError, watch, formState: { errors, isSubmitting } } = useForm<StaffFormValues>({
    resolver: zodResolver(staffSchema),
    defaultValues,
  });
  const role = watch('role');
  const password = watch('password');
  const roleOption = roleOptions.find(option => option.value === role);

  useEffect(() => { if (!open) reset(defaultValues); }, [open, reset]);

  async function submit(values: StaffFormValues) {
    try {
      await createStaffAccount(values.role, {
        username: values.username,
        email: values.email,
        password: values.password,
        fullName: values.fullName,
        wardId: values.wardId || null,
      });
      toast.success(`Đã tạo tài khoản ${roleOption?.label ?? ''} cho ${values.fullName}.`);
      onOpenChange(false);
      onCreated();
    } catch (error) {
      // Lỗi validation của BE gắn vào đúng trường; còn lại hiện toast.
      const serverErrors: unknown = axios.isAxiosError(error) ? error.response?.data?.errors : null;
      const fields: Record<string, keyof StaffFormValues> = { username: 'username', email: 'email', password: 'password', fullname: 'fullName', wardid: 'wardId' };
      let mapped = false;
      if (serverErrors && typeof serverErrors === 'object') {
        for (const [key, messages] of Object.entries(serverErrors)) {
          const name = fields[key.toLowerCase()];
          if (name && Array.isArray(messages) && typeof messages[0] === 'string') {
            setError(name, { type: 'server', message: messages[0] }, { shouldFocus: !mapped });
            mapped = true;
          }
        }
      }
      if (!mapped) toast.error(authErrorMessage(error));
    }
  }

  const field = (name: keyof StaffFormValues, label: string, input: ReactNode) => (
    <div>
      <label htmlFor={`staff-${name}`} className="block text-xs font-bold text-slate-700 mb-1">{label}</label>
      {input}
      {errors[name] && <p id={`staff-${name}-error`} role="alert" className="mt-1 text-[11px] text-red-700">{errors[name]?.message}</p>}
    </div>
  );
  const aria = (name: keyof StaffFormValues) => ({
    id: `staff-${name}`,
    'aria-invalid': Boolean(errors[name]),
    'aria-describedby': errors[name] ? `staff-${name}-error` : undefined,
  });

  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Tạo tài khoản cán bộ">
      <form onSubmit={handleSubmit(submit)} className="space-y-4 py-2" noValidate>
        {field('role', 'Vai trò *', (
          <select {...register('role')} {...aria('role')} className={inputClass}>
            {roleOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        ))}
        {field('wardId', wardRequiredRoles.includes(role) ? 'Phường / Xã công tác *' : 'Phường / Xã công tác (không bắt buộc)', (
          <Controller control={control} name="wardId" render={({ field: ward }) => (
            <ListSelect id="staff-wardId" value={ward.value} onChange={ward.onChange} onBlur={ward.onBlur} className="min-h-11"
              invalid={Boolean(errors.wardId)} describedBy={errors.wardId ? 'staff-wardId-error' : undefined}
              placeholder={wards.length ? '— Chọn phường / xã —' : 'Chưa có phường / xã nào'}
              searchable={wards.length > LIST_SEARCH_THRESHOLD} searchPlaceholder="Tìm phường / xã…"
              options={[
                ...(!wardRequiredRoles.includes(role) && wards.length ? [{ value: '', label: 'Không gán phường / xã' }] : []),
                // WARD-LIFECYCLE-1223: không tạo tài khoản vào phường đã ngừng hoạt động.
                ...wards.map(item => ({ value: item.id, label: item.name, ...(wardStatusOf(item) === 'INACTIVE' ? { disabled: true, description: 'Đã ngừng hoạt động' } : {}) })),
              ]} />
          )} />
        ))}
        {field('fullName', 'Họ và tên *', <input {...register('fullName')} {...aria('fullName')} autoComplete="off" placeholder="Ví dụ: Trần Minh Hoàng" className={inputClass} />)}
        {field('username', 'Tên đăng nhập *', <input {...register('username')} {...aria('username')} autoComplete="off" placeholder="Ví dụ: hoang.tm" className={inputClass} />)}
        {field('email', 'Email công vụ *', <input {...register('email')} {...aria('email')} type="email" autoComplete="off" placeholder="hoang.tm@phuong.gov.vn" className={inputClass} />)}
        {field('password', 'Mật khẩu khởi tạo *', (
          <input {...register('password')} {...aria('password')} type="password" autoComplete="new-password" placeholder="••••••••" className={inputClass} />
        ))}
        <PasswordStrength value={password} strict />
        <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
          <button type="button" onClick={() => onOpenChange(false)} className="px-4 py-2 text-xs font-bold text-slate-600 rounded-lg border border-slate-200 hover:bg-slate-50">
            Hủy
          </button>
          <button type="submit" disabled={isSubmitting} className="admin-primary-action">
            {isSubmitting ? 'Đang tạo...' : 'Tạo tài khoản'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
