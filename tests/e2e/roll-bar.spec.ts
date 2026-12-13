import { test, expect, loadSheet } from './fixtures';
import type { Page } from '@playwright/test';

// The roll bar: Advantage and Disadvantage modes, chat formats for virtual tabletops, and custom rolls.
// Outside rules/, because the options panel and saved format can behave differently by browser.
// Brakka (fighter-5): Str 16 (+3), level 5 (proficiency +3), proficient in Athletics (+6).
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const command = (page: Page) => page.getByLabel('Chat command', { exact: true });

async function roll(page: Page, name: string, formula: string) {
  await button(page, name).click();
  await expect(command(page)).toHaveValue(formula);
}

// Opens "VTT format and custom roll". The app remembers the panel is open in a toggle event handler,
// and the browser fires that event a moment after the click; a re-render before then draws the panel
// closed. So this waits for the event (the app's own handler, registered first, has run by then).
async function openRollOptions(page: Page) {
  await page.evaluate(() => {
    (window as unknown as { e2eToggled: Promise<unknown> }).e2eToggled =
      new Promise(resolve => document.addEventListener('toggle', resolve, { capture: true, once: true }));
  });
  await page.getByText('VTT format and custom roll', { exact: true }).click();
  await page.evaluate(() => (window as unknown as { e2eToggled: Promise<unknown> }).e2eToggled);
}

test.beforeEach(async ({ page, seedSheet }) => {
  await seedSheet(loadSheet('fighter-5'));
  await page.goto('/');
});

test('Advantage and Disadvantage modes roll two d20s until set back to Normal', async ({ page }) => {
  // PHB 2024, Advantage/Disadvantage: roll two d20s and use the higher (Advantage) or lower one.
  const mode = page.getByRole('group', { name: 'Roll mode', exact: true });
  const pressed = mode.getByRole('button', { pressed: true });
  await expect(pressed).toHaveText('Normal');
  await test.step('Advantage, for every roll until changed', async () => {
    await mode.getByRole('button', { name: 'Adv', exact: true }).click();
    await expect(pressed).toHaveText('Adv');
    await roll(page, 'Athletics +6', '/r 2d20kh1+6 # Athletics');
    await roll(page, 'Strength check +3', '/r 2d20kh1+3 # Strength check');
  });
  await test.step('Disadvantage', async () => {
    await mode.getByRole('button', { name: 'Dis', exact: true }).click();
    await expect(pressed).toHaveText('Dis');
    await roll(page, 'Athletics +6', '/r 2d20kl1+6 # Athletics');
  });
  await test.step('Normal', async () => {
    await mode.getByRole('button', { name: 'Normal', exact: true }).click();
    await expect(pressed).toHaveText('Normal');
    await roll(page, 'Athletics +6', '/r 1d20+6 # Athletics');
  });
});

test('the chat command follows the chosen virtual tabletop format, which is saved', async ({ page, savedSheet }) => {
  await roll(page, 'Athletics +6', '/r 1d20+6 # Athletics'); // Foundry, the default
  await openRollOptions(page);
  const format = page.getByLabel('Chat format', { exact: true });
  await test.step('Roll20 (/roll)', async () => {
    await format.selectOption('Roll20 (/roll)');
    await expect(command(page)).toHaveValue('/roll 1d20+6');
  });
  await test.step('Roll20 template', async () => {
    await format.selectOption('Roll20 template');
    await expect(command(page)).toHaveValue('&{template:default} {{name=Athletics}} {{Roll=[[1d20+6]]}}');
    await expect.poll(savedSheet).toMatchObject({ vtt: 'roll20t' });
  });
  await test.step('after a reload, the saved format is still chosen', async () => {
    await page.reload();
    await openRollOptions(page);
    await expect(format).toHaveValue('roll20t');
  });
});

test.describe('the plain result format, with the d20s rolling 14, then 3 and 20', () => {
  // A d20 rolls 1 + floor(value × 20): 0.65 rolls 14, 0.1 rolls 3 and 0.99 rolls 20.
  test.use({ dice: [0.65, 0.1, 0.99] });

  test('gives the character, the dice as they fell and the total, and is saved', async ({ page, savedSheet }) => {
    await openRollOptions(page);
    await page.getByLabel('Chat format', { exact: true }).selectOption('Plain result (for chat)');
    await expect.poll(savedSheet).toMatchObject({ vtt: 'plain' });
    await roll(page, 'Athletics +6', 'Brakka: Athletics [14] + 6 = 20');
    // PHB 2024: with Advantage, roll two d20s and use the higher.
    const mode = page.getByRole('group', { name: 'Roll mode', exact: true });
    await mode.getByRole('button', { name: 'Adv', exact: true }).click();
    await roll(page, 'Athletics +6', 'Brakka: Athletics [3, 20] take 20 + 6 = 26 (Natural 20)');
  });
});

test.describe('the roll log, with the d20s rolling 14 and then 3', () => {
  // A d20 rolls 1 + floor(value × 20): 0.65 rolls 14 and 0.1 rolls 3.
  test.use({ dice: [0.65, 0.1] });

  test('lists each roll as plain text, newest first, keeps it after a reload, and clears', async ({ page }) => {
    await roll(page, 'Athletics +6', '/r 1d20+6 # Athletics');
    await roll(page, 'Strength check +3', '/r 1d20+3 # Strength check');
    await openRollOptions(page);
    const log = page.getByRole('list', { name: 'Roll log', exact: true }).getByRole('listitem');
    const expected = ['Brakka: Strength check [3] + 3 = 6', 'Brakka: Athletics [14] + 6 = 20'];
    await expect(log).toHaveText(expected);
    await test.step('after a reload, the log is still there', async () => {
      await page.reload();
      await openRollOptions(page);
      await expect(log).toHaveText(expected);
    });
    await test.step('Clear empties it, and Copy all goes off', async () => {
      await button(page, 'Clear').click();
      await expect(log).toHaveCount(0);
      await expect(button(page, 'Copy all')).toBeDisabled();
    });
  });

  test('Copy all copies the rolls oldest first, one a line', async ({ page, context, browserName }) => {
    test.skip(browserName !== 'chromium', 'Only Chromium can grant clipboard access here');
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await roll(page, 'Athletics +6', '/r 1d20+6 # Athletics');
    await roll(page, 'Strength check +3', '/r 1d20+3 # Strength check');
    await openRollOptions(page);
    await button(page, 'Copy all').click();
    await expect(button(page, 'Copied all')).toBeVisible();
    // The system clipboard may hand back Windows line endings, so they are read as plain newlines.
    const copied = () => page.evaluate(() => navigator.clipboard.readText()).then(text => text.replace(/\r\n/g, '\n'));
    await expect.poll(copied)
      .toBe('Brakka: Athletics [14] + 6 = 20\nBrakka: Strength check [3] + 3 = 6');
  });
});

test('a custom roll accepts dice and numbers, and refuses anything else', async ({ page }) => {
  await openRollOptions(page);
  const custom = page.getByLabel('Custom dice', { exact: true });
  const rollButton = button(page, 'Roll');
  const customRoll = async (text: string) => {
    await custom.fill(text);
    await rollButton.click();
  };
  // Each refused roll comes after a good one, so the test shows the old command is cleared each time.
  const refused = async (text: string, error: string) => {
    await test.step(`"${text}" is refused`, async () => {
      await customRoll('1d4');
      await expect(command(page)).toHaveValue('/r 1d4 # Roll');
      await customRoll(text);
      await expect(page.getByRole('alert')).toHaveText(error);
      await expect(command(page)).toHaveValue('');
    });
  };

  await test.step('2d6 + 1d4 - 1 is accepted, and stays in the box to roll again', async () => {
    await customRoll('2d6 + 1d4 - 1');
    await expect(command(page)).toHaveValue('/r 2d6+1d4-1 # Roll');
    await expect(custom).toHaveValue('2d6 + 1d4 - 1');
  });
  await test.step('100 dice, the most allowed, is accepted', async () => {
    await customRoll('100d6');
    await expect(command(page)).toHaveValue('/r 100d6 # Roll');
  });
  await refused('fireball', '"fireball" is not a roll. Use dice like 2d6+3 or 1d20+1d4.');
  await refused('101d6', 'That roll is too big. Use up to 100 dice, each with up to 1000 sides.');
  await refused('1d1001', 'That roll is too big. Use up to 100 dice, each with up to 1000 sides.');
  await refused('', 'Type a roll first, like 2d6+3.');
});

test.describe('a custom roll of 1d4-1d6-2 where the d4 rolls 1 and the d6 rolls 6', () => {
  // A die with n sides rolls 1 + floor(value × n): 1 + floor(0 × 4) = 1 and 1 + floor(0.99 × 6) = 6.
  test.use({ dice: [0, 0.99] });

  test('subtracts dice, and its total can go below 0', async ({ page }) => {
    await openRollOptions(page);
    await page.getByLabel('Custom dice', { exact: true }).fill('1d4-1d6-2');
    await button(page, 'Roll').click();
    await expect(command(page)).toHaveValue('/r 1d4-1d6-2 # Roll');
    await expect(page.getByText('Roll [1] - [6] - 2', { exact: true })).toBeVisible();
    // 1 - 6 - 2. Unlike damage, a custom roll isn't held at 0.
    await expect(page.getByRole('status', { name: 'Roll total', exact: true })).toHaveText('-7');
  });
});

test('Copy is off until there is a roll, and says Copied once the roll is copied', async ({ page }) => {
  const copy = button(page, 'Copy');
  await expect(copy).toBeDisabled();

  await roll(page, 'Athletics +6', '/r 1d20+6 # Athletics');
  await expect(button(page, 'Copied')).toBeEnabled();
});

test('hiding the roll options keeps the result, and stays hidden after a reload', async ({ page }) => {
  const hide = button(page, 'Hide roll options');
  const show = button(page, 'Show roll options');
  const mode = page.getByRole('group', { name: 'Roll mode', exact: true });
  await roll(page, 'Athletics +6', '/r 1d20+6 # Athletics');
  await expect(hide).toHaveAttribute('aria-expanded', 'true');

  await test.step('hide the options', async () => {
    await hide.click();
    await expect(show).toHaveAttribute('aria-expanded', 'false');
    await expect(mode).toBeHidden();
    await expect(command(page)).toBeHidden();
    await expect(page.getByRole('status', { name: 'Roll total', exact: true })).toBeVisible();
  });
  await test.step('reload, and they are still hidden', async () => {
    await page.reload();
    await expect(show).toHaveAttribute('aria-expanded', 'false');
    await expect(mode).toBeHidden();
  });
  await test.step('show them again', async () => {
    await show.click();
    await expect(hide).toHaveAttribute('aria-expanded', 'true');
    await expect(mode).toBeVisible();
  });
});

test('a roll that fails clears the last one, so Copy goes back to off and says Copy', async ({ page }) => {
  await roll(page, 'Athletics +6', '/r 1d20+6 # Athletics');
  await expect(button(page, 'Copied')).toBeEnabled();

  await openRollOptions(page);
  await page.getByLabel('Custom dice', { exact: true }).fill('fireball');
  await button(page, 'Roll').click();
  await expect(page.getByRole('alert')).toHaveText('"fireball" is not a roll. Use dice like 2d6+3 or 1d20+1d4.');
  await expect(button(page, 'Copy')).toBeDisabled();
});

test('a roll copies its chat command in the chosen format', async ({ page, context, browserName }) => {
  // Reading the clipboard needs a permission that only Chromium lets a test grant.
  test.skip(browserName !== 'chromium', 'Only Chromium can grant clipboard access here');
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openRollOptions(page);
  await page.getByLabel('Chat format', { exact: true }).selectOption('Roll20 (/roll)');

  await roll(page, 'Athletics +6', '/roll 1d20+6');
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('/roll 1d20+6');
});
