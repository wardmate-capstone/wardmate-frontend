// Local validation only: no login, tokens, response fixtures or network requests.
// Run: node tests/staffing-validation-check.mjs
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const server = await createServer({
  configFile: false, logLevel: 'error',
  cacheDir: 'test-results/.vite-staffing-validation',
  optimizeDeps: { noDiscovery: true, include: [] },
  resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } },
  server: { middlewareMode: true, watch: null, hmr: false },
});
let checks = 0;
const check = (label, actual, expected) => { assert.equal(actual, expected, label); checks++; };
try {
  const { staffingFormSchema, validStaffingRange, validatePeriod, vietnamIso } = await server.ssrLoadModule('/src/lib/staffingValidation.ts');
  const hours = await server.ssrLoadModule('/src/lib/scheduleHours.ts');
  const { scheduleConflictText, scheduleHoursRuleText } = await server.ssrLoadModule('/src/lib/api/staffingError.ts');
  const { defaultStaffSchedule } = await server.ssrLoadModule('/src/lib/defaultStaffSchedule.ts');
  const { closureInputSchema, closureReasonSchema, calendarClosuresApi } = await server.ssrLoadModule('/src/lib/api/calendarClosures.ts');
  const { api } = await server.ssrLoadModule('/src/lib/api/index.ts');
  const { vietnamToday, addCalendarDays } = await server.ssrLoadModule('/src/lib/calendarRules.ts');
  let networkAttempts = 0;
  api.interceptors.request.use(() => { networkAttempts++; throw new Error('Network is forbidden in validation checks.'); });

  const now = Date.parse('2026-11-01T00:00:00Z');
  // WF-WS-03/04 (STAFFING-LEAVE-AND-SHIFT-RULES-1207): phút nguyên, giờ Việt Nam, tuần Thứ Hai–Chủ nhật.
  const vn = (day, time) => vietnamIso(`${day}T${time}`);
  const shift = (day, start, end, endDay = day) => ({ startsAt: vn(day, start), endsAt: vn(endDay, end) });
  check('one 4h shift below daily minimum', hours.periodMinutes(shift('2026-12-10', '08:00', '12:00')) < hours.MIN_DAILY_MINUTES, true);
  check('two 4h shifts reach 8h', [shift('2026-12-10', '08:00', '12:00'), shift('2026-12-10', '13:00', '17:00')].reduce((s, p) => s + hours.periodMinutes(p), 0), 480);
  check('9h shift minutes', hours.periodMinutes(shift('2026-12-10', '07:30', '16:30')), 540);
  check('clock minutes overnight', hours.clockMinutes('22:00', '06:00', true), 480);
  check('clock minutes invalid', hours.clockMinutes('12:00', '08:00', false), 0);
  check('week starts Monday (Sunday)', hours.weekStartOf('2026-12-13'), '2026-12-07');
  check('week starts Monday (Monday)', hours.weekStartOf('2026-12-07'), '2026-12-07');
  check('cross-month week', hours.weekStartOf('2027-01-01'), '2026-12-28');
  check('Sunday overnight covers two weeks', hours.coveredWeeks(shift('2026-12-13', '22:00', '06:00', '2026-12-14')).join(','), '2026-12-07,2026-12-14');
  const days = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12'];
  check('6 x 8h = 48h allowed', hours.weekMinutes(days.map(d => shift(d, '08:00', '16:00')), '2026-12-07') <= hours.MAX_WEEKLY_MINUTES, true);
  check('6 x 9h = 54h blocked', hours.weekMinutes(days.map(d => shift(d, '07:30', '16:30')), '2026-12-07') > hours.MAX_WEEKLY_MINUTES, true);
  check('overnight only counts overlap in week', hours.weekMinutes([shift('2026-12-13', '22:00', '06:00', '2026-12-14')], '2026-12-14'), 360);
  check('format minutes', hours.formatMinutes(510), '8 giờ 30 phút');
  const officerId = '11111111-1111-4111-8111-111111111111';
  const named = id => id === officerId ? 'Nguyễn Văn A' : id;
  check('daily code text', scheduleHoursRuleText(`DAILY_HOURS_INSUFFICIENT:${officerId}:2026-12-10`, named), 'Cán bộ Nguyễn Văn A: Tổng thời lượng làm việc ngày 10/12/2026 phải đạt ít nhất 8 giờ.');
  check('weekly code text', scheduleHoursRuleText(`WEEKLY_HOURS_EXCEEDED:${officerId}:2026-12-07`, named), 'Cán bộ Nguyễn Văn A: Tổng thời lượng làm việc trong tuần từ 07/12/2026 đến 13/12/2026 không được vượt quá 48 giờ.');
  check('unknown officer falls back to id', scheduleHoursRuleText('DAILY_HOURS_INSUFFICIENT:abc:2026-12-10', named).startsWith('Cán bộ (mã abc)'), true);
  check('hours-only conflict list', scheduleConflictText([`DAILY_HOURS_INSUFFICIENT:${officerId}:2026-12-10`, `WEEKLY_HOURS_EXCEEDED:${officerId}:2026-12-07`]).hoursOnly, true);
  check('mixed conflicts keep old handling', scheduleConflictText(['SHIFT_OVERLAP:x', `DAILY_HOURS_INSUFFICIENT:${officerId}:2026-12-10`]).hoursOnly, false);
  check('old conflict label unchanged', scheduleConflictText(['SHIFT_OVERLAP:x']).detail, 'Ca trùng thời gian (x)');
  // Lịch mặc định (07/12/2026): hai ca riêng 07:30–11:30 và 13:00–17:00, 8 giờ/ngày, 40 giờ/tuần, nghỉ trưa không tính.
  const { DEFAULT_SHIFTS, DEFAULT_DAILY_MINUTES, DEFAULT_WEEKLY_MINUTES, defaultWorkingHours } = await server.ssrLoadModule('/src/lib/defaultStaffSchedule.ts');
  check('default shifts are morning and afternoon', DEFAULT_SHIFTS.map(s => `${s.start}-${s.end}`).join(','), '07:30-11:30,13:00-17:00');
  check('default daily minutes', DEFAULT_DAILY_MINUTES, 480);
  check('default weekly minutes', DEFAULT_WEEKLY_MINUTES, 2400);
  check('default hours text has no 16:30', defaultWorkingHours.includes('16:30'), false);
  const full = defaultStaffSchedule('2026-12-01', [officerId], [], [], [], { now });
  const fullDay = full.filter(s => s.startsAt.startsWith('2026-12-08')).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  check('default day has exactly two shifts', fullDay.length, 2);
  check('default morning shift', `${fullDay[0].startsAt}|${fullDay[0].endsAt}`, `${vn('2026-12-08', '07:30')}|${vn('2026-12-08', '11:30')}`);
  check('default afternoon shift', `${fullDay[1].startsAt}|${fullDay[1].endsAt}`, `${vn('2026-12-08', '13:00')}|${vn('2026-12-08', '17:00')}`);
  check('default shifts have distinct ids', fullDay[0].shiftId !== fullDay[1].shiftId, true);
  check('default day total 8h (lunch excluded)', fullDay.reduce((sum, s) => sum + hours.periodMinutes(s), 0), 480);
  check('no default shift in lunch break', full.some(s => Date.parse(s.startsAt) < Date.parse(vn(s.startsAt.slice(0, 10), '13:00')) && Date.parse(s.endsAt) > Date.parse(vn(s.startsAt.slice(0, 10), '11:30'))), false);
  check('full default week has 10 shifts', full.filter(s => hours.weekStartOf(s.startsAt.slice(0, 10)) === '2026-12-07').length, 10);
  check('full default week is 40h', hours.weekMinutes(full, '2026-12-07'), 2400);
  check('no weekend default shifts', full.some(s => [0, 6].includes(new Date(Date.parse(s.startsAt) + 7 * 3600000).getUTCDay())), false);
  check('second fill adds no duplicates', defaultStaffSchedule('2026-12-01', [officerId], full, [], [], { now }).length, 0);
  // Nghỉ phép trùng một ca (kể cả 1 giờ) → ngày còn 4 giờ < 8 giờ nên để trống cả ngày; không cắt ca.
  const leaveDay = '2026-12-10';
  const generated = defaultStaffSchedule('2026-12-01', [officerId], [], [{ officerId, startsAtUtc: vn(leaveDay, '07:30'), endsAtUtc: vn(leaveDay, '12:00') }, { officerId, startsAtUtc: vn('2026-12-11', '14:00'), endsAtUtc: vn('2026-12-11', '15:00') }], [], { now });
  check('default schedule skips day below 8h after leave', generated.some(s => s.startsAt.startsWith('2026-12-10')), false);
  check('default schedule skips day with short afternoon leave', generated.some(s => s.startsAt.startsWith('2026-12-11')), false);
  check('default schedule keeps full days', generated.some(s => s.startsAt === vn('2026-12-09', '07:30')), true);
  // Lịch mặc định không vượt 48 giờ/tuần: tuần 07–13/12 đã có ca Thứ Bảy 10 giờ → Thứ Hai–Năm (42 giờ) được tạo, Thứ Sáu (50 giờ) bị bỏ.
  const saturday = { shiftId: 'sat', shiftVersion: 1, officerId, ...shift('2026-12-12', '07:00', '17:00') };
  const capped = defaultStaffSchedule('2026-12-01', [officerId], [saturday], [], [], { now });
  check('default schedule keeps Thursday under 48h', capped.some(s => s.startsAt === vn('2026-12-10', '13:00')), true);
  check('default schedule skips Friday over 48h', capped.some(s => s.startsAt.startsWith('2026-12-11')), false);
  check('default schedule weekly total within 48h', hours.weekMinutes([saturday, ...capped], '2026-12-07'), 42 * 60);
  // Saturday 8h + 40h mặc định = đúng 48 giờ → vẫn tạo đủ.
  const exact = defaultStaffSchedule('2026-12-01', [officerId], [{ ...saturday, ...shift('2026-12-12', '07:00', '15:00') }], [], [], { now });
  check('default schedule allows exactly 48h', exact.filter(s => hours.weekStartOf(s.startsAt.slice(0, 10)) === '2026-12-07').length, 10);
  // Tuần giao thoa 30/11–06/12: ca tháng trước 17 giờ + 3 × 8 = 41 giờ; thêm Thứ Sáu 04/12 thành 49 giờ nên bỏ.
  const carried = defaultStaffSchedule('2026-12-01', [officerId], [], [], [], { now, carry: [{ shiftId: 'carry', shiftVersion: 1, officerId, ...shift('2026-11-30', '05:00', '22:00') }] });
  check('default schedule counts carry shifts in week', carried.some(s => s.startsAt === vn('2026-12-03', '13:00')) && !carried.some(s => s.startsAt.startsWith('2026-12-04')), true);
  const period = (start, end, shift = false) => validatePeriod({ startsAt: start, endsAt: end }, shift, now);
  check('valid future shift', period('2026-11-02T08:00', '2026-11-02T16:30', true), undefined);
  check('24-hour shift allowed', period('2026-11-02T08:00', '2026-11-03T08:00', true), undefined);
  check('shift longer than 24 hours blocked', Boolean(period('2026-11-02T08:00', '2026-11-03T08:01', true)), true);
  check('shift in past blocked', Boolean(period('2026-10-31T08:00', '2026-11-01T10:00', true)), true);
  check('ongoing leave allowed', period('2026-10-31T08:00', '2026-11-02T10:00'), undefined);
  check('finished leave blocked', Boolean(period('2026-10-30T08:00', '2026-10-31T10:00')), true);
  check('equal times blocked', Boolean(period('2026-11-02T08:00', '2026-11-02T08:00')), true);
  check('reversed times blocked', Boolean(period('2026-11-02T09:00', '2026-11-02T08:00')), true);
  check('93-day leave allowed', period('2026-11-02T08:00', '2027-02-03T08:00'), undefined);
  check('leave over 93 days blocked', Boolean(period('2026-11-02T08:00', '2027-02-03T08:01')), true);
  for (const invalid of ['2026-02-30T08:00', '2026-04-31T08:00', '0000-01-01T08:00', '2026-11-02T24:00', '2026-11-02T08:60', '2026-11-02', '2026-11-02T08:00Z', '']) {
    check(`invalid datetime rejected: ${invalid}`, Boolean(period(invalid, '2026-11-03T08:00')), true);
    assert.throws(() => vietnamIso(invalid)); checks++;
  }
  for (const timezone of ['UTC', 'America/Los_Angeles', 'Asia/Tokyo']) {
    process.env.TZ = timezone;
    check(`Vietnam ISO independent of ${timezone}`, vietnamIso('2026-11-02T08:00'), '2026-11-02T01:00:00.000Z');
  }
  check('one-day staffing range', validStaffingRange('2026-11-01', '2026-11-01'), true);
  check('93 inclusive staffing days', validStaffingRange('2026-11-01', '2027-02-01'), true);
  check('94 inclusive staffing days blocked', validStaffingRange('2026-11-01', '2027-02-02'), false);
  check('normalized nonexistent date blocked', validStaffingRange('2026-02-30', '2026-03-01'), false);

  const select = options => staffingFormSchema([{ name: 'officerId', type: 'select', options }]);
  check('enabled selection allowed', select([{ value: 'enabled' }]).safeParse({ officerId: 'enabled' }).success, true);
  check('disabled selection blocked', select([{ value: 'disabled', disabled: true }]).safeParse({ officerId: 'disabled' }).success, false);
  check('missing selection blocked', select([]).safeParse({ officerId: 'old' }).success, false);
  check('selection removed after refresh blocked', select([{ value: 'new' }]).safeParse({ officerId: 'old' }).success, false);
  check('empty selection blocked', select([{ value: 'enabled' }]).safeParse({ officerId: '' }).success, false);
  check('assignment reason trim', staffingFormSchema([{ name: 'reason', max: 470 }]).parse({ reason: '  Lý do  ' }).reason, 'Lý do');
  check('assignment reason boundary', staffingFormSchema([{ name: 'reason', max: 470 }]).safeParse({ reason: 'a'.repeat(470) }).success, true);
  check('assignment reason overflow', staffingFormSchema([{ name: 'reason', max: 470 }]).safeParse({ reason: 'a'.repeat(471) }).success, false);
  check('empty reason blocked', closureReasonSchema.safeParse(' \n\t ').success, false);
  check('closure reason 500 allowed', closureReasonSchema.safeParse('a'.repeat(500)).success, true);
  check('closure reason 501 blocked', closureReasonSchema.safeParse('a'.repeat(501)).success, false);
  check('trim before closure length', closureReasonSchema.parse(`  ${'a'.repeat(500)}  `).length, 500);
  const today = vietnamToday();
  check('closure date today allowed', closureInputSchema.safeParse({ date: today, reason: 'Ngày nghỉ' }).success, true);
  check('closure date +366 allowed', closureInputSchema.safeParse({ date: addCalendarDays(today, 366), reason: 'Ngày nghỉ' }).success, true);
  check('closure date +367 blocked', closureInputSchema.safeParse({ date: addCalendarDays(today, 367), reason: 'Ngày nghỉ' }).success, false);
  check('closure date yesterday blocked', closureInputSchema.safeParse({ date: addCalendarDays(today, -1), reason: 'Ngày nghỉ' }).success, false);
  check('closure date impossible blocked', closureInputSchema.safeParse({ date: '2027-02-29', reason: 'Ngày nghỉ' }).success, false);
  for (const call of [
    () => calendarClosuresApi.list('2026-02-30', '2026-03-01'),
    () => calendarClosuresApi.create({ date: today, reason: ' ' }, false),
    () => calendarClosuresApi.create({ date: addCalendarDays(today, 367), reason: 'Ngày nghỉ' }, true),
    () => calendarClosuresApi.cancel('not-a-uuid', 'Lý do'),
    () => calendarClosuresApi.cancel('00000000-0000-0000-0000-000000000000', ' '),
  ]) { await assert.rejects(call); checks++; }
  check('invalid API input never reached HTTP transport', networkAttempts, 0);
  console.log(`${checks}/${checks} staffing/form validation checks passed; 0 network requests.`);
} finally {
  await server.close();
}
