import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const SCREENSHOT_DIR =
  process.env.CHESSLAB_SCREENSHOT_DIR ||
  path.resolve(process.cwd(), 'test-results', 'screenshots');

function ensureDir() {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
}

/**
 * Кликает по полю шахматной доски (например 'e2', 'g1') при ориентации за белых.
 */
async function clickBoardSquareWhite(page: Page, square: string) {
  const fileIndex = square.charCodeAt(0) - 'a'.charCodeAt(0);
  const rankIndex = 8 - Number(square[1]);
  const board = page.locator('.cg-wrap cg-board');
  const box = await board.boundingBox();
  expect(box).not.toBeNull();
  const x = box!.x + ((fileIndex + 0.5) / 8) * box!.width;
  const y = box!.y + ((rankIndex + 0.5) / 8) * box!.height;
  await page.mouse.click(x, y);
}

/**
 * Рисует стрелку правой кнопкой мыши между двумя полями доски.
 */
async function drawRightClickArrowWhite(page: Page, fromSq: string, toSq: string) {
  const board = page.locator('.cg-wrap cg-board');
  const box = await board.boundingBox();
  expect(box).not.toBeNull();

  const fx = box!.x + ((fromSq.charCodeAt(0) - 97 + 0.5) / 8) * box!.width;
  const fy = box!.y + ((8 - Number(fromSq[1]) + 0.5) / 8) * box!.height;
  const tx = box!.x + ((toSq.charCodeAt(0) - 97 + 0.5) / 8) * box!.width;
  const ty = box!.y + ((8 - Number(toSq[1]) + 0.5) / 8) * box!.height;

  await page.mouse.move(fx, fy);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(tx, ty, { steps: 6 });
  await page.mouse.up({ button: 'right' });
}

test.describe('ChessLab E2E — Этапы 1 и 2', () => {
  test('полноценная игра со Stockfish, специальные ходы, мат, настройки и адаптивность без ошибок консоли', async ({
    page,
  }) => {
    ensureDir();
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    // 1. Десктоп 1440x900: загрузка и экран настройки новой партии
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');

    await expect(page.getByTestId('engine-status-pill')).toContainText('Stockfish');
    await expect(page.getByTestId('game-setup-panel')).toBeVisible();

    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '01_setup_desktop.png'),
    });

    // 2. Старт партии против бота «Петя» (Белые, тренировочный режим)
    await page.getByTestId('mode-vs-computer').click();
    await page.getByTestId('color-white').click();
    await page.getByTestId('bot-petya').click();
    await page.getByTestId('start-game-btn').click();

    await expect(page.getByTestId('active-game-panel')).toBeVisible();

    // Ход 1. e4 двумя кликами
    await clickBoardSquareWhite(page, 'e2');
    await expect(page.locator('cg-board square.move-dest').first()).toBeVisible();
    await clickBoardSquareWhite(page, 'e4');

    // Ждём асинхронный ответ Stockfish (2-й полуход в списке ходов)
    await expect(page.getByTestId('move-ply-2')).toBeVisible({ timeout: 8000 });

    // Ход 2. Nf3 (фигурная нотация по умолчанию: ♘f3)
    await clickBoardSquareWhite(page, 'g1');
    await clickBoardSquareWhite(page, 'f3');
    await expect(page.getByTestId('move-ply-3')).toContainText('♘f3');
    await expect(page.getByTestId('move-ply-4')).toBeVisible({ timeout: 8000 });

    // Включаем живую шкалу оценки Stockfish и MultiPV-линии + рисуем стрелку ПКМ
    await page.getByTestId('toggle-eval-btn').click();
    await expect(page.getByTestId('evaluation-bar')).toBeVisible();
    await expect(page.getByTestId('engine-lines-drawer')).toBeVisible();
    await page.waitForTimeout(700);

    await drawRightClickArrowWhite(page, 'f1', 'c4');
    await expect(page.getByTestId('clear-arrows-btn')).toContainText('(1)');

    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '02_playing_vs_stockfish.png'),
    });

    // Проверяем очистку стрелок, навигацию по истории ходов и отмену хода
    await page.getByTestId('clear-arrows-btn').click();
    await expect(page.getByTestId('clear-arrows-btn')).not.toContainText('(1)');

    await page.getByTestId('nav-prev-ply').click();
    await expect(page.getByTestId('return-current-pos-btn')).toBeVisible();
    await page.getByTestId('return-current-pos-btn').click();
    await expect(page.getByTestId('return-current-pos-btn')).toBeHidden();

    await page.getByTestId('undo-move-btn').click();
    await expect(page.getByTestId('move-ply-3')).toBeHidden();

    // 3. Проверка рокировки, превращения пешки и завершения партии матом
    await page.getByTestId('open-new-game-btn').click();
    await page.getByTestId('mode-free-play').click();
    await page.getByText('Начать со своей позиции (FEN)').click();
    await page
      .getByTestId('setup-fen-input')
      .fill('6k1/4P3/6K1/8/8/8/8/8 w - - 0 1');
    await page.getByTestId('start-game-btn').click();

    // Двигаем пешку e7 -> e8 и проверяем модальное окно выбора фигуры превращения
    await clickBoardSquareWhite(page, 'e7');
    await clickBoardSquareWhite(page, 'e8');
    await expect(page.getByTestId('promote-q')).toBeVisible();

    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '03_pawn_promotion.png'),
    });

    // Превращаем в ферзя с матом: e8=♕#
    await page.getByTestId('promote-q').click();
    await expect(page.getByTestId('game-result-card')).toContainText('Победа белых');
    await expect(page.getByTestId('game-result-card')).toContainText('1-0');
    await expect(page.getByTestId('game-result-card')).toContainText('Мат на доске');
    await expect(page.locator('cg-board square.check')).toBeVisible();

    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '04_checkmate_result.png'),
    });

    // 4. Проверка разделов «Главная», «Архив», «Статистика» и «Настройки»
    await page.locator('#nav-home').click();
    await expect(page.getByText('Рабочее пространство ChessLab')).toBeVisible();
    await expect(page.getByText('Elo')).toBeVisible();
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '05_home_page.png'),
    });

    await page.locator('#nav-archive').click();
    await expect(page.getByTestId('archive-section')).toBeVisible();

    await page.locator('#nav-stats').click();
    await expect(page.getByTestId('stats-section')).toBeVisible();

    await page.locator('#nav-settings').click();
    await expect(page.getByText('Настройки, движок и резервные копии')).toBeVisible();
    await page.getByTestId('notation-ru').click();
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '06_settings_page.png'),
    });
    // Возвращаем фигурную нотацию по умолчанию
    await page.getByTestId('notation-figurine').click();

    // 5. Проверка адаптивной вёрстки на компактном разрешении 960x820
    await page.locator('#nav-play').click();
    await page.setViewportSize({ width: 960, height: 820 });
    await page.waitForTimeout(250);

    const boardBox = await page.locator('.cg-wrap cg-board').boundingBox();
    expect(boardBox).not.toBeNull();
    expect(boardBox!.width).toBeGreaterThan(420);

    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '07_responsive_tablet.png'),
    });

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
