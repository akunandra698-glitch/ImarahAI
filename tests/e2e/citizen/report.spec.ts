import { test, expect } from '@playwright/test';

test.describe('Citizen Reporting Workflow', () => {
  test('should validate Step 1 category selection and persist state to Step 2', async ({ page }) => {
    await page.goto('/report');

    // Step 1: Kategori Gangguan
    const nextBtnStep1 = page.getByRole('button', { name: /Selanjutnya/i });
    await expect(nextBtnStep1).toBeDisabled();

    // Select a category card (e.g., Sistem Drainase)
    const drainageCard = page.getByRole('radio', { name: /Sistem Drainase/i });
    await expect(drainageCard).toBeVisible();
    await drainageCard.click();

    await expect(drainageCard).toHaveAttribute('aria-checked', 'true');
    await expect(nextBtnStep1).toBeEnabled();
    await nextBtnStep1.click();

    // Step 2: Informasi Tambahan
    await expect(page.getByTestId('selected-category-summary')).toContainText('Sistem Drainase');
    const nextBtnStep2 = page.getByRole('button', { name: /Selanjutnya/i });
    await expect(nextBtnStep2).toBeDisabled();

    await page.fill('textarea', 'Test laporan kerusakan drainase');
    await expect(nextBtnStep2).toBeEnabled();
    await nextBtnStep2.click();

    // Step 3: Bukti Visual
    const nextBtnStep3 = page.getByRole('button', { name: /Selanjutnya/i });
    await expect(nextBtnStep3).toBeDisabled();
  });
});
