import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import type { Quiz } from '../shared/protocol';

const quiz = JSON.parse(readFileSync('server/quizzes/bereshit.json', 'utf8')) as Quiz;
const SHOTS = process.env.SHOTS;
const phone = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };

test('landing explains the three ways in', async ({ browser }) => {
  const page = await (await browser.newContext(phone)).newPage();
  await page.goto('/');
  await expect(page.getByText('תלמידים: הכניסו את הקוד')).toBeVisible();
  await expect(page.getByRole('link', { name: /אני מורה/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /לשחק לבד/ })).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/landing.png` });
});

test('solo practice on one phone, no PIN', async ({ browser }) => {
  const page = await (await browser.newContext(phone)).newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.getByRole('link', { name: /לשחק לבד/ }).click();
  await page.getByRole('button', { name: 'התחלה' }).click();
  for (const q of quiz.questions) {
    await expect(page.locator('.qtext')).toHaveText(q.text, { timeout: 6000 });
    if (q.type === 'order') {
      for (const a of q.answers) await page.getByRole('button', { name: a, exact: true }).click();
      await page.getByRole('button', { name: 'שליחה' }).click();
    } else {
      await page.getByRole('button', { name: q.answers[q.correct!], exact: true }).click();
    }
    await expect(page.getByText('נכון!', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'המשך' }).click();
    if (q.reveal) {
      await expect(page.locator('.verse')).toHaveText(q.reveal.verse);
      if (SHOTS && q.reveal.stage === 3) await page.screenshot({ path: `${SHOTS}/solo-reveal.png` });
      await page.getByRole('button', { name: /לשאלה הבאה|לתוצאות/ }).click();
    }
  }
  await expect(page.getByText(`${quiz.questions.length}/${quiz.questions.length}`)).toBeVisible();
  expect(errors).toEqual([]);
});

test('teacher: sign in, build a quiz, run it, find the report', async ({ browser }) => {
  const t = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  await t.goto('/teacher');
  await t.getByLabel('שם לכניסת פיתוח').fill('רינה');
  await t.getByRole('button', { name: 'כניסה' }).click();
  await expect(t.getByText('שלום, רינה')).toBeVisible();

  await t.getByRole('link', { name: '+ חידון חדש' }).click();
  await t.locator('#title').fill('פרשת נח');
  await t.locator('#text0').fill('כמה ימים ירד המבול?');
  await t.getByLabel('תשובה 1').fill('7');
  await t.getByLabel('תשובה 2').fill('40');
  await t.getByLabel('זו התשובה הנכונה').nth(1).click();
  await t.locator('#stage0').selectOption({ label: 'יום א׳ · אור' });
  await t.locator('#verse0').fill('וַיְהִי הַגֶּשֶׁם עַל הָאָרֶץ');
  await t.locator('#label0').fill('גשם');
  await t.getByRole('button', { name: '+ הוספת שאלה' }).click();
  await t.locator('#type1').selectOption('order');
  await t.locator('#text1').fill('סדרו: מה קרה קודם?');
  const second = t.locator('.box').nth(2);
  for (const [i, a] of ['תיבה', 'מבול', 'קשת'].entries()) await second.getByLabel(`תשובה ${i + 1}`).fill(a);
  // a validation error is shown before saving an empty title
  await t.locator('#title').fill('');
  await t.getByRole('button', { name: 'שמירה' }).click();
  await expect(t.getByRole('alert')).toHaveText('חסר שם לחידון');
  await t.locator('#title').fill('פרשת נח');
  await t.getByRole('button', { name: 'שמירה' }).click();
  await expect(t.getByText('נשמר')).toBeVisible();
  await expect(t).toHaveURL(/\/teacher\/quiz\/u-/);
  if (SHOTS) await t.screenshot({ path: `${SHOTS}/editor.png`, fullPage: true });

  await t.getByRole('link', { name: /החידונים שלי/ }).click();
  await expect(t.getByText('פרשת נח')).toBeVisible();
  await t.getByRole('link', { name: 'הפעלה לכיתה' }).click();
  await expect(t.getByRole('button', { name: /פרשת נח/ })).toHaveAttribute('aria-pressed', 'true');
  await t.getByRole('button', { name: 'פתיחת לובי' }).click();
  await t.waitForURL(/\/host\/\d{6}$/);
  const pin = t.url().split('/').pop()!;

  const p = await (await browser.newContext(phone)).newPage();
  await p.goto(`/?pin=${pin}`);
  await p.fill('#nick', 'יואב');
  await p.getByRole('button', { name: 'המשך' }).click();
  await p.getByRole('button', { name: 'זה אני!' }).click();
  await t.getByRole('button', { name: 'התחל משחק' }).click();

  await p.getByRole('button', { name: '40', exact: true }).click();
  await t.getByRole('button', { name: 'המשך' }).click(); // results → leaderboard
  await t.getByRole('button', { name: 'המשך' }).click(); // leaderboard → reveal
  await expect(t.locator('.verse')).toHaveText('וַיְהִי הַגֶּשֶׁם עַל הָאָרֶץ');
  await t.getByRole('button', { name: 'לשאלה הבאה' }).click();
  for (const a of ['תיבה', 'מבול', 'קשת']) await p.getByRole('button', { name: a, exact: true }).click();
  await p.getByRole('button', { name: 'שליחה' }).click();
  await expect(t.getByText('סידרו נכון')).toBeVisible();
  await t.getByRole('button', { name: 'המשך' }).click();
  await expect(t.getByRole('button', { name: 'הורדת תוצאות (CSV)' })).toBeVisible();

  await t.goto('/teacher');
  await t.getByRole('tab', { name: 'דוחות' }).click();
  await expect(t.getByText('1 שחקנים · ממוצע 100% נכונות')).toBeVisible();
  await t.getByRole('button', { name: 'פרטים' }).click();
  await expect(t.getByRole('cell', { name: 'יואב' })).toBeVisible();
  if (SHOTS) await t.screenshot({ path: `${SHOTS}/reports.png` });
});

test('host screen fits a phone', async ({ browser }) => {
  const h = await (await browser.newContext(phone)).newPage();
  await h.goto('/host');
  await expect(h.getByText('נראה שזה טלפון')).toBeVisible();
  await h.getByRole('button', { name: 'פתיחת לובי' }).click();
  await h.waitForURL(/\/host\/\d{6}$/);
  await expect(h.locator('.pin')).toBeVisible();
  // nothing sticks out sideways
  const overflow = await h.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  if (SHOTS) await h.screenshot({ path: `${SHOTS}/host-phone.png` });
});
