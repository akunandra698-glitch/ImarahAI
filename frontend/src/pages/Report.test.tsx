// @vitest-environment jsdom
import { render, screen, waitFor, fireEvent, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import axios from 'axios';
import Report from './Report';
import { ReportFormProvider } from '../context/ReportFormContext';
import { ToastProvider } from '../components/ui/Toast';

vi.mock('axios');
const mockedAxios = axios as unknown as {
  get: ReturnType<typeof vi.fn>;
  post: ReturnType<typeof vi.fn>;
};

const renderReport = () =>
  render(
    <ToastProvider>
      <ReportFormProvider>
        <MemoryRouter>
          <Report />
        </MemoryRouter>
      </ReportFormProvider>
    </ToastProvider>
  );

describe('Report Multi-Step Form (Step 1: Kategori Gangguan)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('shows skeleton loader while categories are loading and disables Selanjutnya button', async () => {
    let resolvePromise: (value: any) => void;
    mockedAxios.get = vi.fn().mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvePromise = resolve;
        })
    );

    renderReport();

    expect(screen.getByTestId('category-skeleton')).toBeInTheDocument();
    const nextButton = screen.getByTestId('step1-next-button');
    expect(nextButton).toBeDisabled();

    resolvePromise!({
      data: {
        categories: [
          { id: 'ROAD', name: 'Infrastruktur Jalan', description: 'Kerusakan jalan' },
          { id: 'DRAINAGE', name: 'Sistem Drainase', description: 'Saluran air' },
          { id: 'PUBLIC_FACILITY', name: 'Fasilitas Publik', description: 'Fasilitas umum' },
        ],
      },
    });

    await waitFor(() => {
      expect(screen.queryByTestId('category-skeleton')).not.toBeInTheDocument();
    });

    expect(screen.getByText('Infrastruktur Jalan')).toBeInTheDocument();
    expect(screen.getByText('Sistem Drainase')).toBeInTheDocument();
    expect(screen.getByText('Fasilitas Publik')).toBeInTheDocument();
    expect(nextButton).toBeDisabled();
  });

  it('displays fallback error alert and renders fallback categories when API fails', async () => {
    mockedAxios.get = vi.fn().mockRejectedValue(new Error('Network Error'));

    renderReport();

    await waitFor(() => {
      expect(screen.getByTestId('category-fallback-alert')).toBeInTheDocument();
    });

    expect(screen.getByText('Infrastruktur Jalan')).toBeInTheDocument();
    expect(screen.getByText('Sistem Drainase')).toBeInTheDocument();
    expect(screen.getByText('Fasilitas Publik')).toBeInTheDocument();
  });

  it('applies active visual state on category selection, enables Next button, and persists category to Step 2', async () => {
    mockedAxios.get = vi.fn().mockRejectedValue(new Error('Offline fallback'));

    renderReport();

    await waitFor(() => {
      expect(screen.getByTestId('category-card-ROAD')).toBeInTheDocument();
    });

    const roadCard = screen.getByTestId('category-card-ROAD');
    const drainageCard = screen.getByTestId('category-card-DRAINAGE');
    const nextButton = screen.getByTestId('step1-next-button');

    // Initially unselected & Next button disabled
    expect(roadCard).toHaveAttribute('aria-checked', 'false');
    expect(nextButton).toBeDisabled();

    // Click Infrastruktur Jalan
    fireEvent.click(roadCard);

    expect(roadCard).toHaveAttribute('aria-checked', 'true');
    expect(roadCard).toHaveAttribute('data-state', 'checked');
    expect(roadCard.className).toContain('border-primary');
    expect(drainageCard).toHaveAttribute('aria-checked', 'false');
    expect(nextButton).toBeEnabled();

    // Move to Step 2
    fireEvent.click(nextButton);

    await waitFor(() => {
      expect(screen.getByText('Informasi Tambahan')).toBeInTheDocument();
    });

    // Verify selected category persisted in Step 2
    const summary = screen.getByTestId('selected-category-summary');
    expect(summary).toHaveTextContent('Infrastruktur Jalan');

    // Navigate back to Step 1 and verify selection still persists
    const backButton = screen.getByRole('button', { name: /Kembali/i });
    fireEvent.click(backButton);

    await waitFor(() => {
      expect(screen.getByTestId('category-card-ROAD')).toHaveAttribute('aria-checked', 'true');
    });
  });
});
