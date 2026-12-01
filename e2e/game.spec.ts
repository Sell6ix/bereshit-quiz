import { readFileSync } from 'node:fs';
import { expect, test, type Browser, type Page } from '@playwright/test';
import type { Quiz } from '../shared/protocol';

const quiz = JSON.parse(readFileSync('server/quizzes/bereshit.json', 'utf8')) as Quiz;
/** set SHOTS=/some/dir to save screenshots of the new screens */
const SHOTS = process.env.SHOTS;
const phone = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };

async function joinAs(browser: Browser, pin: string, nick: string): Promise<Page> {
  const page = await (await browser.newContext(phone)).newPage();
  await page.goto(`/?pin=${pin}`);
  await page.fill('#nick', nick);
  await page.getByRole('button', { name: 'המשך' }).click();
  await page.getByRole('button', { name: 'זה אני!' }).click();
  await expect(page.getByText('בפנים')).toBeVisible();
  return page;
}

test('a full classroom game: lobby → every question → podium', async ({ browser }) => {
  const errors: string[] = [];
  const host = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  host.on('pageerror', (e) => errors.push(`host: ${e.message}`));

  await host.goto('/host');
  await host.getByRole('button', { name: 'פתיחת לובי' }).click();
  await host.waitForURL(/\/host\/\d{6}$/);
  const pin = host.url().split('/').pop()!;

  const players = [await joinAs(browser, pin, 'נועה'), await joinAs(browser, pin, 'איתי'), await joinAs(browser, pin, '=SUM(1)')];
  for (const p of players) p.on('pageerror', (e) => errors.push(`player: ${e.message}`));
  await expect(host.getByText('3 מתוך 3')).toBeVisible();

  // a player loses the phone and comes back under the same nickname
  await players[1].context().close();
  await expect(host.getByText('2 מתוך 3')).toBeVisible();
  players[1] = await joinAs(browser, pin, 'איתי');
  await expect(host.getByText('3 מתוך 3')).toBeVisible();

  await host.getByRole('button', { name: 'התחל משחק' }).click();

  for (const [i, q] of quiz.questions.entries()) {
    const last = i === quiz.questions.length - 1;
    await expect(host.getByText('ענו')).toBeVisible({ timeout: 10_000 });

    if (q.type === 'order') {
      if (SHOTS) {
        await players[0].getByRole('button', { name: q.answers[0], exact: true }).click();
        await players[0].screenshot({ path: `${SHOTS}/order-phone.png` });
        await players[0].getByRole('button', { name: 'ניקוי' }).click();
      }
      for (const [p, page] of players.entries()) {
        const seq = p === 1 ? [...q.answers].reverse() : q.answers;
        for (const item of seq) await page.getByRole('button', { name: item, exact: true }).click();
        await page.getByRole('button', { name: 'שליחה' }).click();
      }
      await expect(host.getByText('סידרו נכון')).toBeVisible();
      if (SHOTS) await host.screenshot({ path: `${SHOTS}/order-host-results.png` });
    } else {
      const right = q.answers[q.correct!];
      const wrong = q.answers.find((a) => a !== right)!;
      await players[0].getByRole('button', { name: right, exact: true }).click();
      await players[1].getByRole('button', { name: wrong, exact: true }).click();
      await players[2].getByRole('button', { name: right, exact: true }).click();
    }

    await expect(players[0].getByText('נכון!', { exact: true })).toBeVisible();
    await expect(players[1].getByText('לא הפעם')).toBeVisible();
    await host.getByRole('button', { name: 'המשך' }).click();
    if (!last) {
      await expect(host.getByText('טבלת מובילים')).toBeVisible();
      await host.getByRole('button', { name: 'המשך' }).click();
    }
    if (q.reveal) {
      await expect(host.locator('.verse')).toHaveText(q.reveal.verse);
      if (SHOTS && q.reveal.stage === 8) {
        await host.waitForTimeout(2000);
        await host.screenshot({ path: `${SHOTS}/eden-reveal.png` });
      }
      await host.getByRole('button', { name: last ? 'לתוצאות הסופיות' : 'לשאלה הבאה' }).click();
    }
  }

  await expect(host.getByRole('button', { name: 'הורדת תוצאות (CSV)' })).toBeVisible();
  await expect(players[1].getByText('מקום 3 מתוך 3', { exact: false })).toBeVisible();

  // CSV: Hebrew header, and a formula-like nickname stays text
  const download = host.waitForEvent('download');
  await host.getByRole('button', { name: 'הורדת תוצאות (CSV)' }).click();
  const csv = readFileSync(await (await download).path(), 'utf8');
  expect(csv).toContain('"כינוי"');
  expect(csv).toContain(`"'=SUM(1)"`);

  // refreshing a phone after the game still shows the result
  await players[2].reload();
  await expect(players[2].getByText('נקודות')).toBeVisible();

  expect(errors).toEqual([]);
});
