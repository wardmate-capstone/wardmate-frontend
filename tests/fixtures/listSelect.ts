import type { Locator } from '@playwright/test';

/** Chọn một mục trong ô ListSelect/OfficerSelect theo nhãn hiển thị. */
export async function pickOption(combobox: Locator, name: string | RegExp) {
  await combobox.click();
  await combobox.page().getByRole('listbox').getByRole('option', { name, exact: true }).click();
}
