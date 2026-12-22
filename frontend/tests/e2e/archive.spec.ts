import { expect, test } from '@playwright/test';

test('партия сохраняется при смене разделов, видна в архиве и статистике', async ({ page, request }) => {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const g = await (await request.post('/api/v1/games', { data: { mode: 'free_play' } })).json();
  for (const [f, t] of [['e2', 'e4'], ['e7', 'e5']]) {
    await request.post(`/api/v1/games/${g.game_id}/moves`, { data: { from_square: f, to_square: t } });
  }
  await page.goto('/');
  await expect(page.getByTestId('move-list-container')).toContainText('e4');
  await page.getByRole('button', { name: /Настройки/ }).first().click();
  await page.getByRole('button', { name: /Играть/ }).first().click();
  await expect(page.getByTestId('move-list-container')).toContainText('e4');
  await page.getByRole('button', { name: /Архив/ }).first().click();
  await page.getByTestId('archive-item').first().click();
  await expect(page.getByTestId('archive-moves')).toContainText('e4');
  await expect(page.getByTestId('resume-btn')).toBeVisible();
  await page.getByTestId('backup-btn').click();
  await expect(page.getByTestId('archive-msg')).toContainText('Резервная копия создана');
  await page.getByRole('button', { name: /Статистика/ }).first().click();
  await expect(page.getByTestId('stats-section')).toBeVisible();
  expect(errors).toEqual([]);
});
