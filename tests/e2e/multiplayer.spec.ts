import { expect, test, type Page } from '@playwright/test';

async function takeTurnIfActive(page: Page): Promise<boolean> {
  const turnHeading = page.getByRole('heading', { level: 1 });
  const text = (await turnHeading.textContent()) ?? '';
  if (!/Your move|Draw .* or stack|Play a card or pass|No match/i.test(text)) {
    return false;
  }

  const playableCard = page
    .locator('[data-hand-card] button.uno-card[aria-label^="Play "]')
    .first();
  if (await playableCard.isVisible().catch(() => false)) {
    await playableCard.click();
    // Handle multi-card choice dialog if triggered.
    const pairButton = page.locator('.card-play-option').first();
    if (await pairButton.isVisible({ timeout: 500 }).catch(() => false)) {
      await pairButton.click();
    }
    // Handle wild color picker if triggered.
    const colorDialog = page.locator('.color-picker-modal .color-choice').first();
    if (await colorDialog.isVisible({ timeout: 500 }).catch(() => false)) {
      await colorDialog.click();
    }
    // Handle target player dialog/buttons if 7/0 or swap triggered.
    const targetSeat = page.locator('[data-target]').first();
    if (await targetSeat.isVisible({ timeout: 500 }).catch(() => false)) {
      await targetSeat.click();
    }
    return true;
  }

  const drawPile = page.locator('[data-draw-pile]');
  if (await drawPile.isEnabled().catch(() => false)) {
    await drawPile.click();
    const passBtn = page.getByRole('button', { name: /Pass/i });
    if (await passBtn.isVisible({ timeout: 800 }).catch(() => false)) {
      await passBtn.click();
    }
    return true;
  }

  const passBtn = page.getByRole('button', { name: /Pass/i });
  if (await passBtn.isVisible().catch(() => false)) {
    await passBtn.click();
    return true;
  }

  return false;
}

test('two-browser online room: create, join, play turns, react, and reconnect', async ({
  browser,
}) => {
  const hostContext = await browser.newContext();
  const guestContext = await browser.newContext();
  await hostContext.addInitScript(() => {
    window.localStorage.setItem('uno.playerName', 'Alice');
    window.localStorage.setItem('uno.onboarding.dismissed', '1');
  });
  await guestContext.addInitScript(() => {
    window.localStorage.setItem('uno.playerName', 'Bob');
    window.localStorage.setItem('uno.onboarding.dismissed', '1');
  });

  const hostPage = await hostContext.newPage();
  const guestPage = await guestContext.newPage();

  try {
    // 1. Host creates a room
    await hostPage.goto('/');
    await hostPage.getByRole('button', { name: 'Create a room' }).click();
    const createButton = hostPage.getByRole('button', { name: 'Create room' });
    await expect(createButton).toBeEnabled();
    await createButton.click();

    const roomCodeLocator = hostPage.locator('.room-code-panel strong');
    await expect(roomCodeLocator).toBeVisible();
    const roomCode = (await roomCodeLocator.textContent())?.trim() ?? '';
    expect(roomCode).toMatch(/^[A-Z0-9]{6}$/);

    // 2. Guest joins using the room code
    await guestPage.goto('/');
    await guestPage.getByRole('button', { name: 'Join a room' }).click();
    await guestPage.locator('#room-code').fill(roomCode);
    const joinButton = guestPage.getByRole('button', { name: 'Join the room' });
    await expect(joinButton).toBeEnabled();
    await joinButton.click();

    await expect(hostPage.getByText('2 / 6 seats')).toBeVisible();
    await expect(guestPage.getByText('2 / 6 seats')).toBeVisible();

    // 3. Host deals everyone in
    const dealButton = hostPage.getByRole('button', {
      name: 'Deal everyone in',
    });
    await expect(dealButton).toBeEnabled();
    await dealButton.click();

    const hostTable = hostPage.getByRole('region', { name: 'Playing table' });
    const guestTable = guestPage.getByRole('region', { name: 'Playing table' });
    await expect(hostTable).toBeVisible();
    await expect(guestTable).toBeVisible();
    await expect(hostPage.locator('.online-status-pill')).toContainText(
      'Connected',
    );
    await expect(guestPage.locator('.online-status-pill')).toContainText(
      'Connected',
    );
    await expect(hostPage.locator('[data-hand-card]')).toHaveCount(7);
    await expect(guestPage.locator('[data-hand-card]')).toHaveCount(7);

    // 4. Send quick reaction and verify peer sees it
    await hostPage.getByRole('button', { name: 'Quick reactions' }).click();
    await hostPage.getByRole('button', { name: 'Nice!' }).click();
    await expect(guestPage.getByText('Nice!')).toBeVisible();

    // 5. Play at least 2 real turns across the connected browsers
    let turnsPlayed = 0;
    for (let attempt = 0; attempt < 8 && turnsPlayed < 2; attempt += 1) {
      const hostActed = await takeTurnIfActive(hostPage);
      if (hostActed) {
        turnsPlayed += 1;
        await hostPage.waitForTimeout(300);
        continue;
      }
      const guestActed = await takeTurnIfActive(guestPage);
      if (guestActed) {
        turnsPlayed += 1;
        await guestPage.waitForTimeout(300);
        continue;
      }
      await hostPage.waitForTimeout(250);
    }
    expect(turnsPlayed).toBeGreaterThanOrEqual(2);

    // 6. Guest refreshes and automatically restores their seat via reconnectToken
    await guestPage.reload();
    await expect(guestTable).toBeVisible();
    await expect(guestPage.locator('.online-status-pill')).toContainText(
      'Connected',
    );
    expect(
      await guestPage.locator('[data-hand-card]').count(),
    ).toBeGreaterThan(0);
  } finally {
    await hostContext.close();
    await guestContext.close();
  }
});
