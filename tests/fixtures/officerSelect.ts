import type { Locator } from '@playwright/test';

/** Chọn cán bộ trong ô OfficerSelect/ListSelect theo tên hiển thị. */
export async function pickOfficer(combobox: Locator, name: string | RegExp) {
  await combobox.click();
  await combobox.page().getByRole('listbox').getByRole('option', { name, exact: true }).click();
}
