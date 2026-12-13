import { test, expect, loadSheet, answerConfirm } from '../fixtures';
import type { Page } from '@playwright/test';

// Several characters in one browser (issue #27): the open one is saved under "sheet" as before, and the others
// wait under "characters". A sheet saved before this feature simply becomes the open character.
const heading = (page: Page) => page.getByRole('heading', { level: 1 });
// The names in the list under Characters.
const others = (page: Page) => page.getByRole('list', { name: 'Other characters', exact: true }).locator('li > span');
const characterSwitch = (page: Page) => page.getByLabel('Switch character', { exact: true });

test.beforeEach(async ({ page, seedSheet }) => {
  await seedSheet(loadSheet('fighter-5'));
  await page.goto('/');
  await expect(heading(page)).toHaveText('Brakka');
});

test('Add character puts the open one away, and Open brings it back unchanged', async ({ page, savedSheet }) => {
  await expect(characterSwitch(page)).toBeHidden();

  await test.step('add a character', async () => {
    await page.getByRole('button', { name: 'Add character', exact: true }).click();
    await expect(heading(page)).toHaveText('New Hero');
    await expect(others(page)).toHaveText(['Brakka']);
  });
  await test.step('after a reload, both are still there', async () => {
    await page.reload();
    await expect(heading(page)).toHaveText('New Hero');
    await expect(others(page)).toHaveText(['Brakka']);
  });
  await test.step('open Brakka again', async () => {
    await page.getByRole('button', { name: 'Open Brakka', exact: true }).click();
    await expect(heading(page)).toHaveText('Brakka');
    await expect(others(page)).toHaveText(['New Hero']);
    await expect.poll(savedSheet).toMatchObject(loadSheet('fighter-5'));
  });
});

test('the switch at the top opens another character', async ({ page }) => {
  await page.getByRole('button', { name: 'Add character', exact: true }).click();
  await expect(characterSwitch(page)).toHaveValue('-1');
  await characterSwitch(page).selectOption({ label: 'Brakka' });
  await expect(heading(page)).toHaveText('Brakka');
  await expect(characterSwitch(page).locator('option')).toHaveText(['Brakka', 'New Hero']);
});

test('Import as another character keeps the open one', async ({ page }) => {
  await page.getByLabel('Backup JSON').fill(JSON.stringify(loadSheet('wizard-full')));
  await page.getByRole('button', { name: 'Import as another character', exact: true }).click();
  await expect(heading(page)).toHaveText('Ilsa Vane');
  await expect(page.getByRole('status')).toHaveText('Imported "Ilsa Vane". "Brakka" is under Characters.');
  await expect(others(page)).toHaveText(['Brakka']);
});

test('Import as another character refuses what is not a sheet, and changes nothing', async ({ page }) => {
  await page.getByLabel('Backup JSON').fill('not a sheet');
  await page.getByRole('button', { name: 'Import as another character', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('That is not a valid exported sheet.');
  await expect(heading(page)).toHaveText('Brakka');
  await expect(page.getByRole('list', { name: 'Other characters', exact: true })).toBeHidden();
});

test('Delete asks first, and a deleted character can be restored from history', async ({ page }) => {
  await page.getByRole('button', { name: 'Add character', exact: true }).click();
  const deleteBrakka = page.getByRole('button', { name: 'Delete Brakka', exact: true });

  await test.step('cancel keeps it', async () => {
    const asked = answerConfirm(page, 'cancel');
    await deleteBrakka.click();
    expect(await asked).toBe('Delete "Brakka"? It can be brought back from "Restore an earlier version".');
    await expect(others(page)).toHaveText(['Brakka']);
  });
  await test.step('accept deletes it', async () => {
    answerConfirm(page, 'accept');
    await deleteBrakka.click();
    await expect(page.getByRole('list', { name: 'Other characters', exact: true })).toBeHidden();
  });
  await test.step('Restore an earlier version brings it back', async () => {
    // The history keeps Brakka: as opened, or as deleted if it changed since (an identical version isn't kept twice).
    const earlier = page.getByLabel('Earlier version');
    const brakka = earlier.locator('option', { hasText: 'Brakka' }).first();
    await earlier.selectOption(await brakka.getAttribute('value') ?? '');
    answerConfirm(page, 'accept');
    await page.getByRole('button', { name: 'Restore an earlier version', exact: true }).click();
    await expect(heading(page)).toHaveText('Brakka');
  });
});
